// Pilotage de la tâche cron-job.org qui appelle /api/cron chaque minute,
// pour que les alertes et le copy-trading tournent sans navigateur ouvert.
//
// API REST cron-job.org : https://api.cron-job.org, en-tête
// `Authorization: Bearer <clé API>` (console cron-job.org → Settings → API).
// La configuration (portefeuilles, réglages du copy-trading) est stockée dans le
// corps de la requête de la tâche : rien à recopier dans les variables Vercel.

export const CRONJOB_API = 'https://api.cron-job.org';
export const JOB_TITLE = 'Trading Lab — alertes et copy-trading';
export const WATCHDOG_TITLE = 'Trading Lab — gardien (réactivation)';

const EVERY_MINUTE = { timezone: 'UTC', expiresAt: 0, hours: [-1], mdays: [-1], minutes: [-1], months: [-1], wdays: [-1] };

export class CronJobClient {
  constructor(key, fetchImpl = globalThis.fetch) {
    if (!key) throw new Error('Clé API cron-job.org manquante (cron-job.org → Settings → API).');
    this.key = key;
    this.fetch = fetchImpl;
  }

  async request(method, path, body) {
    const r = await this.fetch(`${CRONJOB_API}${path}`, {
      method,
      headers: { Authorization: `Bearer ${this.key}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const txt = await r.text();
    if (!r.ok) {
      const why = r.status === 401 ? 'clé API refusée'
        : r.status === 403 ? 'accès refusé (vérifie la liste d\'IP autorisées de la clé API, laisse-la vide)'
          : r.status === 429 ? 'trop de requêtes, réessaie dans quelques minutes (100 par jour maximum)'
            : txt.slice(0, 200) || 'sans détail';
      throw new Error(`cron-job.org ${r.status} : ${why}`);
    }
    return txt ? JSON.parse(txt) : {};
  }

  /** Tâche Trading Lab existante pour cette URL (ou null). */
  async find(url) {
    return (await this.findAll(url)).job;
  }

  /**
   * La tâche Trading Lab et les autres tâches actives qui appellent aussi /api/cron
   * (anciennes tâches manuelles…) : deux tâches avec des réglages différents se contredisent.
   */
  async findAll(url) {
    const { jobs = [] } = await this.request('GET', '/jobs');
    const job = jobs.find((j) => j.url === url && j.title === JOB_TITLE) || jobs.find((j) => j.url === url) || jobs.find((j) => j.title === JOB_TITLE) || null;
    const duplicates = jobs.filter((j) => j !== job && j.enabled && /\/api\/cron(\?|$)/.test(String(j.url || '')));
    const watchdog = jobs.find((j) => j.title === WATCHDOG_TITLE) || null;
    return { job, duplicates, watchdog };
  }

  async history(jobId) {
    const j = await this.request('GET', `/jobs/${jobId}/history`);
    return (j.history || []).slice(0, 15).map((h) => ({
      id: h.identifier,
      at: (h.date || 0) * 1000,
      httpStatus: h.httpStatus,
      ok: h.status === 1 && h.httpStatus >= 200 && h.httpStatus < 300,
      duration: h.duration,
      text: h.statusText || '',
    }));
  }

  /** Réglages enregistrés dans la tâche (corps de la requête), sans le secret. */
  async config(jobId) {
    const j = await this.request('GET', `/jobs/${jobId}`);
    const d = j.jobDetails || {};
    let config = null;
    try { config = JSON.parse(d.extendedData?.body || '{}').config || null; } catch { config = null; }
    return { enabled: d.enabled !== false, config };
  }

  /** Réponse du serveur pour une exécution (conservée grâce à saveResponses). */
  async detail(jobId, identifier) {
    const j = await this.request('GET', `/jobs/${jobId}/history/${encodeURIComponent(identifier)}`);
    return j.jobHistoryDetails?.body || '';
  }

  /** Crée ou met à jour la tâche. Renvoie { jobId, created }. */
  async upsert(job, existingId) {
    if (existingId) {
      await this.request('PATCH', `/jobs/${existingId}`, { job });
      return { jobId: existingId, created: false };
    }
    const j = await this.request('PUT', '/jobs', { job });
    return { jobId: j.jobId, created: true };
  }
}

/** Définition de la tâche : POST /api/cron chaque minute, configuration dans le corps. */
export function buildJob({ url, secret, bypass, config, enabled = true }) {
  const headers = { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' };
  if (bypass) headers['x-vercel-protection-bypass'] = bypass;
  return {
    url,
    title: JOB_TITLE,
    enabled,
    saveResponses: true,
    requestTimeout: 30,
    requestMethod: 1, // POST
    schedule: EVERY_MINUTE,
    notification: { onFailure: true, onSuccess: false, onDisable: true },
    extendedData: { headers, body: JSON.stringify({ scheduled: true, config }) },
  };
}

/**
 * Extrait le résumé du passage de la réponse du serveur, même tronquée
 * (« summary » est la première clé de la réponse de /api/cron).
 */
export function extractSummary(body) {
  if (!body) return null;
  try { return JSON.parse(body).summary || null; } catch { /* réponse tronquée */ }
  const i = body.indexOf('"summary":');
  if (i < 0) return null;
  const s = body.slice(i + 10);
  let depth = 0;
  let str = false;
  for (let k = 0; k < s.length; k++) {
    const ch = s[k];
    if (str) { if (ch === '\\') k++; else if (ch === '"') str = false; continue; }
    if (ch === '"') str = true;
    else if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) {
      try { return JSON.parse(s.slice(0, k + 1)); } catch { return null; }
    }
  }
  return null;
}

/**
 * Gardien : une fois par heure, POST /api/scheduler { action: 'watchdog' }, qui réactive la
 * tâche principale si cron-job.org l'a désactivée après des échecs. 1 à 2 appels à l'API
 * cron-job.org par heure. Mis en pause avec la tâche principale.
 */
export function buildWatchdog({ url, secret, key, bypass, enabled = true, minute = 7 }) {
  const headers = { Authorization: `Bearer ${secret}`, 'x-cronjob-key': key, 'Content-Type': 'application/json' };
  if (bypass) headers['x-vercel-protection-bypass'] = bypass;
  return {
    url,
    title: WATCHDOG_TITLE,
    enabled,
    saveResponses: false,
    requestTimeout: 30,
    requestMethod: 1,
    schedule: { ...EVERY_MINUTE, minutes: [minute] },
    notification: { onFailure: false, onSuccess: false, onDisable: true },
    extendedData: { headers, body: JSON.stringify({ action: 'watchdog' }) },
  };
}
