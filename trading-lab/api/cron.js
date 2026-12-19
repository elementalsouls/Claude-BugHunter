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
  checkAuth, loadConfig, parseConfig, runAlerts, runCopy, telegram, describeAction, manualCopy, normalizeCopy,
} from '../lib/server.js';
import { hlPassWeight } from '../js/smartmoney.js';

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
    totalMs: report.ms || null,
    alerts: (report.alerts || []).length,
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

const HARD_MS = 25000;

/** Résultat de la promesse, ou `fallback` si elle n'a pas abouti à temps. */
const HL_BUDGET = 800; // points Hyperliquid par minute qu'on s'autorise (sur 1 200)

/** Nombre de passages de copie qui tiennent dans le budget Hyperliquid de la minute. */
export function hlPasses(cfg, manual = false) {
  const alerts = manual ? 0 : (cfg.alerts?.wallets || []).filter((w) => w.platform !== 'polymarket').length * 21;
  const pass = hlPassWeight(normalizeCopy(cfg.copy || {}));
  if (!pass) return 3;
  return Math.max(1, Math.min(3, Math.floor((HL_BUDGET - alerts) / pass)));
}

export function withTimeout(promise, ms, fallback) {
  let timer;
  return Promise.race([
    promise,
    new Promise((resolve) => { timer = setTimeout(() => resolve(fallback), Math.max(0, ms)); }),
  ]).finally(() => clearTimeout(timer));
}

export default async function handler(req, res) {
  const t0 = Date.now();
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
    // Tout l'appel tient en 25 s, comptées dès la réception : cron-job.org abandonne à 30 s
    // (« Échec (délai d'attente) ») et désactive la tâche après une série d'échecs.
    const deadline = t0 + HARD_MS;
    const left = () => deadline - Date.now();
    const notifyAll = (texts) => (dry || !texts.length ? null
      : Promise.allSettled(texts.map((t) => telegram(t))));
    const pending = [];

    // alertes en parallèle de la première passe, jamais plus de 12 s
    const alertsP = manual ? Promise.resolve([])
      : withTimeout(runAlerts(cfg, { deadline: t0 + 12000 }), 12500, []).catch(() => []);

    // limite de débit Hyperliquid (1 200 points / minute / IP, IP Vercel partagée) : on garde
    // une marge et on réduit le nombre de passages si les leaders et alertes coûtent trop
    const wanted = scheduled ? Math.min(3, Math.max(1, Math.floor(+cfg.copy?.passes || 1))) : 1;
    const passes = Math.min(wanted, hlPasses(cfg, manual));
    report.hlWeight = { passes, wanted };
    let last = 0;
    const remind = manual || new Date().getUTCMinutes() % 30 === 0;
    report.passes = [];
    for (let i = 0; i < passes; i++) {
      if (i > 0) {
        // passes suivantes (toutes les 30 / 20 s) seulement si elles finissent à temps
        const at = (i * 30000) / passes;
        const wait = Math.max(0, at - (Date.now() - t0));
        if (wait + Math.max(last, 4000) > left() - 2000) break;
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      }
      const p0 = Date.now();
      // Hyperliquid : 12 s au plus après le début de la passe ; ordres : jusqu'à 21 s
      const copy = await runCopy(cfg, { forceDry: dry, deadline: t0 + 21000, readDeadline: Math.min(p0 + 12000, t0 + 17000) });
      last = Date.now() - p0;
      const messages = copy.actions.map((x) => describeAction(x, copy.mode));
      if (copy.error) messages.push(`⚠️ Copy-trading : ${copy.error}`);
      if (i === 0) report.copy = { ...copy, messages };
      else {
        // seules les actions réelles des passes suivantes sont ajoutées au rapport
        const acts = copy.actions.filter((x) => x.type !== 'skip');
        report.copy.actions.push(...acts);
        report.copy.messages.push(...acts.map((x) => describeAction(x, copy.mode)));
      }
      report.passes.push({ at: Date.now() - t0, actions: copy.actions.filter((x) => x.type !== 'skip').length });

      // une erreur persistante se répète à chaque minute : en automatique, on ne la signale
      // qu'à :00 et :30 (et une seule fois) ; les ordres réussis partent toujours.
      const acts = copy.actions.filter((x) => x.type !== 'skip' && (!x.error || (remind && i === 0)));
      const notify = acts.map((x) => describeAction(x, copy.mode));
      if (copy.error && remind && i === 0) notify.push(`⚠️ Copy-trading : ${copy.error}`);
      const n = notifyAll(notify);
      if (n) pending.push(n);
      if (copy.error || copy.status !== 'ok') break;
    }
    report.alerts = (await withTimeout(alertsP, Math.max(0, left() - 2500), [])).map((x) => x.text);
    const na = notifyAll(report.alerts);
    if (na) pending.push(na);
    // les messages Telegram partent en parallèle, sans dépasser l'échéance
    await withTimeout(Promise.allSettled(pending), Math.max(0, left() - 500), null);
    report.ms = Date.now() - t0;
    report.summary = summarize(report);
    res.status(200).json(report);
  } catch (e) {
    report.summary = { error: e.message };
    if (!dry && !manual && new Date().getUTCMinutes() % 30 === 0) await withTimeout(telegram(`⚠️ Trading Lab : ${e.message}`).catch(() => false), 4000, false);
    // en automatique, une erreur passagère ne doit pas compter comme un échec pour cron-job.org
    // (qui désactive la tâche après une série d'échecs) : elle figure dans le rapport et Telegram
    res.status(manual ? 400 : scheduled ? 200 : 500).json({ ...report, error: e.message });
  }
}
