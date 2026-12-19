// /api/scheduler — protégé par CRON_SECRET. Crée, met à jour, met en pause et
// surveille la tâche cron-job.org qui fait tourner le serveur chaque minute,
// même navigateur fermé et téléphone éteint.
//
// Clé API cron-job.org : en-tête `x-cronjob-key` envoyé par l'application
// (mémorisée dans le navigateur), ou variable Vercel CRONJOB_API_KEY.
// POST { action: 'status' }                     état et dernières exécutions
// POST { action: 'setup', config, bypass? }     crée ou met à jour la tâche (active)
// POST { action: 'pause' }                      désactive la tâche
// POST { action: 'watchdog' }                   (gardien horaire) réactive la tâche désactivée
// POST { action: 'config', resume? }            réglages enregistrés dans la tâche ;
//                                               resume: réactive une tâche désactivée par cron-job.org

import { checkAuth, parseConfig, tradingMode, capError, effectiveCap } from '../lib/server.js';
import { capitalConfigured, capitalEnv } from '../lib/capital.js';
import { CronJobClient, buildJob, buildWatchdog, extractSummary } from '../lib/scheduler.js';

function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  try { return JSON.parse(req.body || '{}'); } catch { return {}; }
}

/** Historique des exécutions et rapport du dernier passage arrivé au serveur. */
async function lastRun(cj, jobId) {
  const history = await cj.history(jobId).catch(() => []);
  const h = history.find((x) => x.httpStatus) || null;
  let report = null;
  if (h?.id) {
    const body = await cj.detail(jobId, h.id).catch(() => '');
    report = extractSummary(body);
    if (!report && body) report = { raw: body.slice(0, 300) };
    if (report) report.at = h.at;
  }
  return { history, report };
}

export default async function handler(req, res) {
  const auth = checkAuth(req);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'POST attendu.' });
    return;
  }
  const body = readBody(req);
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const url = `https://${host}/api/cron`;
  const server = {
    url,
    env: capitalEnv(),
    capital: capitalConfigured(),
    telegram: Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID),
  };
  try {
    const cronKey = req.headers['x-cronjob-key'] || process.env.CRONJOB_API_KEY;
    const cj = new CronJobClient(cronKey);
    const { job, duplicates, watchdog } = await cj.findAll(url);

    if (body.action === 'watchdog') {
      // appelé chaque heure par le gardien : la tâche principale doit rester active
      const revive = Boolean(job && !job.enabled);
      if (revive) await cj.upsert({ enabled: true }, job.jobId);
      res.status(200).json({ ok: true, job: Boolean(job), revived: revive });
      return;
    }

    if (body.action === 'setup') {
      const config = parseConfig(body.config || {});
      if (config.copy.enabled && !config.copy.leaders.length) throw new Error('Aucun portefeuille leader valide.');
      if (config.copy.enabled && !Object.keys(config.copy.markets).length) throw new Error('Aucun marché copié.');
      if (config.copy.enabled && tradingMode(config.copy) !== 'simulation' && !server.capital) {
        throw new Error('Identifiants Capital.com absents sur Vercel : impossible de trader en arrière-plan.');
      }
      if (config.copy.enabled) {
        const err = capError(config.copy);
        if (err) throw new Error(err);
      }
      const bypass = String(body.bypass || process.env.VERCEL_AUTOMATION_BYPASS_SECRET || '').trim();
      const def = buildJob({ url, secret: process.env.CRON_SECRET, bypass, config, enabled: true });
      if (def.extendedData.body.length > 60000) throw new Error('Configuration trop volumineuse : réduis le nombre de marchés ou de portefeuilles.');
      const r = await cj.upsert(def, job?.jobId);
      // une seule tâche doit piloter le copy-trading : les doublons sont mis en pause
      // gardien : réactive la tâche si cron-job.org la désactive après des échecs
      let guard = false;
      try {
        const minute = (Number(String(r.jobId).slice(-2)) || 7) % 60;
        await cj.upsert(buildWatchdog({ url: url.replace(/\/api\/cron$/, '/api/scheduler'), secret: process.env.CRON_SECRET, key: cronKey, bypass, minute }), watchdog?.jobId);
        guard = true;
      } catch { guard = false; }
      const paused = [];
      for (const d of duplicates) {
        if (await cj.upsert({ enabled: false }, d.jobId).then(() => true, () => false)) paused.push(d.title || d.url);
      }
      res.status(200).json({
        ...server, ...r, enabled: true, bypass: Boolean(bypass), pausedDuplicates: paused, watchdog: guard, passes: config.copy.passes, stopsMode: config.copy.stopsMode,
        mode: config.copy.enabled ? tradingMode(config.copy) : 'désactivé',
        leaders: config.copy.leaders.length, markets: Object.keys(config.copy.markets).length, capUsd: effectiveCap(config.copy), wallets: config.alerts.wallets.length,
      });
      return;
    }
    // au démarrage de l'application : réglages réellement utilisés par la tâche, et
    // réactivation si cron-job.org l'a désactivée après des échecs (resume: true)
    if (body.action === 'config') {
      if (!job) { res.status(200).json({ ...server, job: null, duplicates: duplicates.map((d) => d.title || d.url) }); return; }
      const { enabled, config } = await cj.config(job.jobId);
      let resumed = false;
      if (!enabled && body.resume === true) {
        await cj.upsert({ enabled: true }, job.jobId);
        resumed = true;
      }
      const cfg = config ? parseConfig(config) : null;
      res.status(200).json({
        ...server, jobId: job.jobId, enabled: enabled || resumed, resumed, config,
        mode: cfg?.copy.enabled ? tradingMode(cfg.copy) : 'désactivé',
        duplicates: duplicates.map((d) => d.title || d.url),
      });
      return;
    }
    if (body.action === 'pause') {
      if (!job) throw new Error('Aucune tâche Trading Lab sur ce compte cron-job.org.');
      await cj.upsert({ enabled: false }, job.jobId);
      // sinon le gardien la réactiverait dans l'heure
      if (watchdog) await cj.upsert({ enabled: false }, watchdog.jobId).catch(() => {});
      res.status(200).json({ ...server, jobId: job.jobId, enabled: false });
      return;
    }
    // status
    if (!job) {
      res.status(200).json({ ...server, job: null, duplicates: duplicates.map((d) => d.title || d.url) });
      return;
    }
    res.status(200).json({
      ...server,
      duplicates: duplicates.map((d) => d.title || d.url),
      job: { jobId: job.jobId, enabled: job.enabled, lastStatus: job.lastStatus, lastExecution: (job.lastExecution || 0) * 1000, nextExecution: (job.nextExecution || 0) * 1000 },
      ...(await lastRun(cj, job.jobId)),
    });
  } catch (e) {
    res.status(400).json({ ...server, error: e.message });
  }
}
