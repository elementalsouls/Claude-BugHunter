// /api/cron — protégé par `Authorization: Bearer <CRON_SECRET>`.
//
// Passe automatique (alertes Telegram + copy-trading), chaque minute :
//   GET                                   réglages lus dans TL_CONFIG
//   POST { scheduled: true, config }      réglages envoyés par le planificateur
//                                         (tâche cron-job.org créée depuis l'application)
//   `?dry=1` force la simulation (aucun ordre, aucune alerte Telegram).
// Lancement manuel depuis l'application (bouton « Lancer le copy-trading ») :
//   POST { copy, execute: false }  aperçu, aucun ordre envoyé
//   POST { copy, execute: true }   exécution (simulation, démo ou réel selon le mode)

import {
  checkAuth, loadConfig, parseConfig, runAlerts, runCopy, telegram, describeAction, manualCopy,
} from '../lib/server.js';

function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  return {};
}

/** Résumé court du passage : lisible même si la réponse est tronquée. */
export function summarize(report) {
  const c = report.copy || {};
  const acts = c.actions || [];
  const d = c.diag || {};
  const count = (t) => acts.filter((a) => a.type === t && !a.error).length;
  const reasons = {};
  for (const a of acts.filter((x) => x.type === 'skip')) {
    const k = String(a.reason || '').replace(/\d+(?:[.,]\d+)?/g, 'N').slice(0, 90);
    reasons[k] = reasons[k] || { reason: a.reason, n: 0, epics: [] };
    reasons[k].n++;
    if (a.epic && a.epic !== '—' && reasons[k].epics.length < 4) reasons[k].epics.push(a.epic);
  }
  return {
    status: c.status || 'désactivé',
    mode: c.mode || null,
    error: c.error || null,
    passes: (report.passes || []).length,
    ms: (report.passes || []).map((p) => p.at),
    leaders: c.leaders ? `${c.leaders.length - (d.leaderErrors || []).filter((x) => !x.partial).length}/${c.leaders.length}` : null,
    leaderErrors: (d.leaderErrors || []).slice(0, 3).map((x) => `${String(x.leader).slice(0, 8)}… ${String(x.error).slice(0, 120)}`),
    leaderPositions: (d.leaderPositions || []).length,
    mapped: (d.leaderPositions || []).filter((p) => p.epic).length,
    fresh: (d.leaderPositions || []).filter((p) => p.fresh).length,
    mine: (d.mine || []).length,
    timing: d.timing || null,
    opened: count('open'),
    closed: count('close'),
    stops: count('stops'),
    failed: acts.filter((a) => a.error).slice(0, 4).map((a) => `${a.type} ${a.epic} : ${String(a.error).slice(0, 140)}`),
    skips: Object.values(reasons).sort((a, b) => b.n - a.n).slice(0, 5),
  };
}

export default async function handler(req, res) {
  const auth = checkAuth(req);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }
  res.setHeader('Cache-Control', 'no-store');
  const body = req.method === 'POST' ? readBody(req) : {};
  const scheduled = req.method === 'POST' && body.scheduled === true;
  const manual = req.method === 'POST' && !scheduled;
  const execute = manual && body.execute === true;
  const dry = manual ? !execute : req.query?.dry === '1';
  // « summary » en tête : cron-job.org conserve le début de la réponse, l'application
  // l'affiche dans « Vérifier les exécutions ».
  const report = { summary: null, at: new Date().toISOString(), dry, manual, scheduled };
  try {
    let cfg;
    if (scheduled) {
      cfg = parseConfig(body.config || {});
    } else {
      cfg = loadConfig();
      if (manual) cfg.copy = manualCopy(body);
    }
    report.alerts = manual ? [] : (await runAlerts(cfg)).map((a) => a.text);
    if (!dry) for (const text of report.alerts) await telegram(text).catch(() => false);

    // Plusieurs passes par appel (cron-job.org n'appelle qu'une fois par minute) : un trade
    // du leader est copié en ~10-20 s au lieu d'une minute. Le tout tient dans les 30 s
    // accordées par cron-job.org.
    const passes = scheduled ? Math.min(3, Math.max(1, Math.floor(+cfg.copy?.passes || 1))) : 1;
    const start = Date.now();
    // cron-job.org abandonne après 30 s et désactive la tâche après trop d'échecs :
    // une passe supplémentaire n'est lancée que si elle se termine avant 24 s.
    const BUDGET = 24000;
    let last = 0;
    const remind = manual || new Date().getUTCMinutes() % 30 === 0;
    report.passes = [];
    for (let i = 0; i < passes; i++) {
      if (i > 0) {
        const at = (i * 30000) / passes; // 2 passes : 0 s et 15 s ; 3 passes : 0, 10 et 20 s
        const wait = Math.max(0, at - (Date.now() - start));
        if (Date.now() - start + wait + Math.max(last, 3000) > BUDGET) break;
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      }
      const t0 = Date.now();
      // les ordres non encore envoyés à 22 s attendent le passage suivant (cron-job.org : 30 s)
      const copy = await runCopy(cfg, { forceDry: dry, deadline: start + 22000 });
      last = Date.now() - t0;
      const messages = copy.actions.map((a) => describeAction(a, copy.mode));
      if (copy.error) messages.push(`⚠️ Copy-trading : ${copy.error}`);
      if (i === 0) report.copy = { ...copy, messages };
      else {
        // seules les actions réelles des passes suivantes sont ajoutées au rapport
        const acts = copy.actions.filter((a) => a.type !== 'skip');
        report.copy.actions.push(...acts);
        report.copy.messages.push(...acts.map((a) => describeAction(a, copy.mode)));
      }
      report.passes.push({ at: Date.now() - start, actions: copy.actions.filter((a) => a.type !== 'skip').length });

      if (!dry) {
        // une erreur persistante se répète à chaque minute : en automatique, on ne la signale
        // qu'à :00 et :30 (et une seule fois) ; les ordres réussis partent toujours.
        const acts = copy.actions.filter((a) => a.type !== 'skip' && (!a.error || (remind && i === 0)));
        const notify = acts.map((a) => describeAction(a, copy.mode));
        if (copy.error && remind && i === 0) notify.push(`⚠️ Copy-trading : ${copy.error}`);
        for (const text of notify) await telegram(text).catch(() => false);
      }
      if (copy.error || copy.status !== 'ok') break;
    }
    report.summary = summarize(report);
    res.status(200).json(report);
  } catch (e) {
    report.summary = { error: e.message };
    if (!dry && !manual && new Date().getUTCMinutes() % 30 === 0) await telegram(`⚠️ Trading Lab : ${e.message}`).catch(() => false);
    res.status(manual ? 400 : 500).json({ ...report, error: e.message });
  }
}
