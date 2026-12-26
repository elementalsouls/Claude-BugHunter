// Client minimal de l'API REST Capital.com (côté serveur uniquement).
//
// Identifiants lus dans les variables d'environnement Vercel, jamais envoyés
// au navigateur :
//   CAPITAL_API_KEY      clé API (Paramètres > API sur capital.com)
//   CAPITAL_IDENTIFIER   e-mail du compte
//   CAPITAL_PASSWORD     mot de passe personnalisé défini pour la clé API
//   CAPITAL_ENV          "demo" (par défaut) ou "live" pour le compte réel
//
// Flux : POST /session renvoie les en-têtes CST et X-SECURITY-TOKEN, valables
// 10 minutes ; chaque ouverture renvoie un dealReference à confirmer via
// GET /confirms/{dealReference}.

const HOSTS = {
  demo: 'https://demo-api-capital.backend-capital.com',
  live: 'https://api-capital.backend-capital.com',
};

export function capitalEnv(env = process.env) {
  return env.CAPITAL_ENV === 'live' ? 'live' : 'demo';
}

export function capitalConfigured(env = process.env) {
  return Boolean(env.CAPITAL_API_KEY && env.CAPITAL_IDENTIFIER && env.CAPITAL_PASSWORD);
}

export class CapitalClient {
  constructor(env = process.env, fetchImpl = globalThis.fetch) {
    if (!capitalConfigured(env)) {
      throw new Error('Capital.com non configuré : définis CAPITAL_API_KEY, CAPITAL_IDENTIFIER et CAPITAL_PASSWORD sur Vercel.');
    }
    this.env = capitalEnv(env);
    this.base = `${HOSTS[this.env]}/api/v1`;
    this.key = env.CAPITAL_API_KEY;
    this.identifier = env.CAPITAL_IDENTIFIER;
    this.password = env.CAPITAL_PASSWORD;
    this.fetch = fetchImpl;
    this.tokens = null;
  }

  async login() {
    const r = await this.fetch(`${this.base}/session`, {
      method: 'POST',
      headers: { 'X-CAP-API-KEY': this.key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: this.identifier, password: this.password, encryptedPassword: false }),
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) throw new Error(`Connexion Capital.com refusée (${r.status}) : ${await errorText(r)}`);
    const cst = r.headers.get('CST');
    const sec = r.headers.get('X-SECURITY-TOKEN');
    if (!cst || !sec) throw new Error('Capital.com n\'a pas renvoyé les jetons de session (CST / X-SECURITY-TOKEN).');
    this.tokens = { CST: cst, 'X-SECURITY-TOKEN': sec };
    return this;
  }

  async request(method, path, body) {
    if (!this.tokens) await this.login();
    const r = await this.fetch(`${this.base}${path}`, {
      method,
      headers: { ...this.tokens, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      // une réponse qui traîne ne doit pas faire dépasser les 30 s de cron-job.org
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) throw new Error(`Capital.com ${method} ${path} → ${r.status} : ${await errorText(r)}`);
    const txt = await r.text();
    return txt ? JSON.parse(txt) : {};
  }

  async accounts() {
    const j = await this.request('GET', '/accounts');
    return (j.accounts || []).map((a) => ({
      id: a.accountId,
      name: a.accountName,
      type: a.accountType,
      currency: a.currency,
      preferred: !!a.preferred,
      balance: +(a.balance?.balance ?? 0),
      available: +(a.balance?.available ?? 0),
      pnl: +(a.balance?.profitLoss ?? 0),
    }));
  }

  async positions() {
    const j = await this.request('GET', '/positions');
    return (j.positions || []).map(({ position: p = {}, market: m = {} }) => ({
      dealId: p.dealId,
      epic: m.epic,
      name: m.instrumentName,
      dir: p.direction === 'BUY' ? 1 : -1,
      size: +p.size,
      level: +p.level,
      upl: p.upl !== undefined ? +p.upl : null,
      stopLevel: p.stopLevel !== undefined && p.stopLevel !== null ? +p.stopLevel : null,
      profitLevel: p.profitLevel !== undefined && p.profitLevel !== null ? +p.profitLevel : null,
      trailing: !!p.trailingStop,
      bid: +m.bid,
      offer: +m.offer,
    }));
  }

  async market(epic) {
    const j = await this.request('GET', `/markets/${encodeURIComponent(epic)}`);
    return {
      epic,
      status: j.snapshot?.marketStatus,
      bid: +j.snapshot?.bid,
      offer: +j.snapshot?.offer,
      decimals: Number.isInteger(j.snapshot?.decimalPlacesFactor) ? j.snapshot.decimalPlacesFactor : undefined,
      minSize: +(j.dealingRules?.minDealSize?.value ?? 0),
      maxSize: +(j.dealingRules?.maxDealSize?.value ?? Infinity),
    };
  }

  /** Détails de plusieurs marchés (50 epics maximum par appel). */
  async marketsByEpics(epics) {
    const j = await this.request('GET', `/markets?epics=${epics.map(encodeURIComponent).join(',')}`);
    return normalizeMarketList(j);
  }

  /** Recherche libre (nom ou epic), ex. « gold », « tesla ». */
  async search(term) {
    const j = await this.request('GET', `/markets?searchTerm=${encodeURIComponent(term)}`);
    return normalizeMarketList(j).slice(0, 50);
  }

  /**
   * Historique des transactions (gains et pertes réalisés, frais de nuit…).
   * Interrogé par tranches de 7 jours, ou d'un jour si la tranche est refusée.
   */
  async transactions(fromMs, toMs, pause = 120) {
    const iso = (t) => new Date(t).toISOString().slice(0, 19);
    const out = [];
    const get = async (a, b) => {
      const j = await this.request('GET', `/history/transactions?from=${iso(a)}&to=${iso(b)}`);
      return j.transactions || [];
    };
    for (let a = fromMs; a < toMs; a += 7 * 864e5) {
      const b = Math.min(toMs, a + 7 * 864e5);
      try {
        out.push(...await get(a, b));
      } catch {
        for (let c = a; c < b; c += 864e5) out.push(...await get(c, Math.min(b, c + 864e5)));
      }
      if (pause) await new Promise((r) => setTimeout(r, pause));
    }
    return out.map(normalizeTransaction).filter((t) => t.time);
  }

  /**
   * Journal d'activité (ordres ouverts, modifiés, fermés) sur une période d'au plus 24 h,
   * avec le détail de chaque opération (taille, prix, stop, objectif).
   */
  async activity(fromMs, toMs) {
    const iso = (t) => new Date(t).toISOString().slice(0, 19);
    const j = await this.request('GET', `/history/activity?from=${iso(Math.max(fromMs, toMs - 864e5))}&to=${iso(toMs)}&detailed=true`);
    return (j.activities || []).map(normalizeActivity).filter((a) => a.time);
  }

  async confirm(dealReference, tries = 4) {
    for (let k = 0; k < tries; k++) {
      try {
        const c = await this.request('GET', `/confirms/${encodeURIComponent(dealReference)}`);
        if (c.dealStatus) return c;
      } catch (e) {
        if (k === tries - 1) throw e;
      }
      await new Promise((res) => setTimeout(res, 300 * (k + 1)));
    }
    throw new Error(`Confirmation introuvable pour ${dealReference}`);
  }

  async open({ epic, dir, size, stopLevel, stopDistance, trailingStop, profitLevel, guaranteedStop = false }) {
    const body = { epic, direction: dir > 0 ? 'BUY' : 'SELL', size, guaranteedStop: Boolean(guaranteedStop) };
    if (stopLevel) body.stopLevel = stopLevel;
    if (trailingStop && !guaranteedStop) { body.trailingStop = true; body.stopDistance = stopDistance; }
    if (profitLevel) body.profitLevel = profitLevel;
    const j = await this.request('POST', '/positions', body);
    const c = await this.confirm(j.dealReference);
    if (c.dealStatus !== 'ACCEPTED') throw new Error(`Ordre refusé par Capital.com : ${c.reason || c.dealStatus}`);
    return { dealId: c.affectedDeals?.[0]?.dealId || c.dealId, level: +c.level, size: +c.size };
  }

  /** Modifie le stop-loss et/ou le take-profit d'une position ouverte. */
  async updateStops(dealId, { stopLevel, profitLevel }) {
    const body = {};
    if (stopLevel) body.stopLevel = stopLevel;
    if (profitLevel) body.profitLevel = profitLevel;
    const j = await this.request('PUT', `/positions/${encodeURIComponent(dealId)}`, body);
    if (j.dealReference) {
      const c = await this.confirm(j.dealReference);
      if (c.dealStatus && c.dealStatus !== 'ACCEPTED') throw new Error(`Modification refusée : ${c.reason || c.dealStatus}`);
    }
    return true;
  }

  async close(dealId) {
    const j = await this.request('DELETE', `/positions/${encodeURIComponent(dealId)}`);
    if (j.dealReference) {
      const c = await this.confirm(j.dealReference);
      if (c.dealStatus !== 'ACCEPTED') throw new Error(`Clôture refusée : ${c.reason || c.dealStatus}`);
    }
    return true;
  }
}

/** Ligne de /history/transactions, lue de façon tolérante. */
export function normalizeTransaction(t) {
  const when = t.dateUtc || t.dateUTC || t.date;
  const time = when ? Date.parse(/Z|[+-]\d\d:?\d\d$/.test(when) ? when : `${when}Z`) : NaN;
  return {
    time: Number.isFinite(time) ? time : null,
    type: String(t.transactionType || t.type || '').toUpperCase(),
    name: t.instrumentName || t.epic || '',
    amount: +(t.size ?? t.amount ?? t.cashTransaction ?? 0),
    currency: t.currency || '',
    note: t.note || '',
    ref: t.reference || t.dealId || '',
  };
}

/** Réponse de /markets : `marketDetails` (avec epics) ou `markets` (recherche). */
export function normalizeMarketList(j) {
  const list = j.marketDetails || j.markets || [];
  return list.map((m) => {
    const ins = m.instrument || m;
    const snap = m.snapshot || m;
    return {
      epic: ins.epic,
      name: ins.name || ins.instrumentName || ins.epic,
      type: ins.type || ins.instrumentType || '',
      status: snap.marketStatus || '',
    };
  }).filter((m) => m.epic);
}

async function errorText(r) {
  const t = await r.text().catch(() => '');
  try {
    const j = JSON.parse(t);
    return j.errorCode || j.message || t.slice(0, 200);
  } catch {
    return t.slice(0, 200) || 'sans détail';
  }
}

/** Arrondit une taille au pas autorisé (déduit des décimales de la taille minimale). */
export function roundSize(size, minSize) {
  const decimals = minSize > 0 ? Math.max(0, (String(minSize).split('.')[1] || '').length) : 4;
  const f = 10 ** decimals;
  return Math.floor(size * f) / f;
}

/** Une ligne du journal d'activité Capital.com, ramenée à l'essentiel. */
export function normalizeActivity(a = {}) {
  const d = a.details || {};
  const actions = (d.actions || []).map((x) => x.actionType).filter(Boolean);
  const num = (v) => (v === undefined || v === null || v === '' ? null : +v);
  return {
    time: Date.parse(a.dateUTC ? `${a.dateUTC}Z` : a.date || '') || 0,
    epic: a.epic || d.epic || '',
    name: d.marketName || '',
    dealId: a.dealId || '',
    source: a.source || '',
    type: a.type || '',
    status: a.status || '',
    actions,
    opened: actions.includes('POSITION_OPENED') || (a.type === 'POSITION' && !actions.length && /OPEN/i.test(a.source || '')),
    closed: actions.some((x) => /POSITION_(CLOSED|PARTIALLY_CLOSED|DELETED)/.test(x)),
    dir: d.direction || '',
    size: num(d.size),
    level: num(d.level),
    stopLevel: num(d.stopLevel),
    stopDistance: num(d.stopDistance),
    trailing: !!d.trailingStop,
    guaranteed: !!d.guaranteedStop,
    profitLevel: num(d.profitLevel),
    currency: d.currency || '',
  };
}
