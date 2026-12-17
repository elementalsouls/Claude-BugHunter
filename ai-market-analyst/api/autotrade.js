// Fonction serveur Vercel : trading automatique sur Capital.com.
// GET ou POST /api/autotrade  (en-tête  Authorization: Bearer <CRON_SECRET>)
//
// À chaque appel (planifié toutes les 5 minutes, voir README) :
//  1. ouvre une session Capital.com avec la clé d'API du compte ;
//  2. lit les bougies Capital.com de chaque marché et calcule le signal avec le même moteur
//     que l'application ;
//  3. pour chaque NOUVEAU signal « Achat fort » / « Vente forte » sur la dernière bougie close,
//     ouvre deux positions de demi-taille avec le stop et les objectifs TP1 / TP2 du plan,
//     dimensionnées pour risquer RISK_PERCENT % du solde.
//
// Sécurités : compte DÉMO par défaut (CAPITAL_ENV=live pour le compte réel), aucun ordre
// tant que AUTOTRADE_ENABLED n'est pas « true » (simulation : le rapport dit ce qui serait fait),
// une seule exposition par marché, nombre maximal de marchés ouverts, risque plafonné à 5 %.
//
// Variables d'environnement (réglées dans Vercel, jamais dans le code) :
//  CAPITAL_API_KEY, CAPITAL_IDENTIFIER (e-mail du compte), CAPITAL_PASSWORD (mot de passe de la clé d'API)
//  CAPITAL_ENV=demo|live, CAPITAL_ACCOUNT_ID (facultatif), CRON_SECRET
//  AUTOTRADE_ENABLED=true, RISK_PERCENT (1), MAX_OPEN_MARKETS (5), TRADE_TIMEFRAME (1h),
//  TRADE_MARKETS (liste séparée par des virgules, défaut : tous)

import { MARKETS } from '../js/data.js';
import {
  EPICS, RESOLUTION, capitalToCandles, closedOnly, newStrongSignal, positionSize, buildOrders, minStopDistance,
} from '../js/autotrade.js';

const BASE = { demo: 'https://demo-api-capital.backend-capital.com', live: 'https://api-capital.backend-capital.com' };

export function readConfig(env = process.env) {
  const tf = RESOLUTION[env.TRADE_TIMEFRAME] ? env.TRADE_TIMEFRAME : '1h';
  const wanted = (env.TRADE_MARKETS || '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
  return {
    live: env.CAPITAL_ENV === 'live',
    enabled: env.AUTOTRADE_ENABLED === 'true',
    riskPct: Math.min(Math.max(num(env.RISK_PERCENT) || 1, 0.1), 5), // « 0,5 » accepté comme « 0.5 »
    maxOpen: Math.max(1, Math.floor(num(env.MAX_OPEN_MARKETS) || 5)),
    tf,
    markets: MARKETS.filter((m) => EPICS[m.id] && (!wanted.length || wanted.includes(m.id))),
    accountId: env.CAPITAL_ACCOUNT_ID || '',
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const num = (v) => parseFloat(String(v ?? '').replace(',', '.'));

export class Capital {
  constructor(base) { this.base = base; this.h = {}; }
  async req(method, path, body, attempt = 0) {
    const r = await fetch(`${this.base}/api/v1${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...this.h },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    });
    const txt = await r.text();
    let j; try { j = txt ? JSON.parse(txt) : {}; } catch { j = { raw: txt }; }
    // Limite de requêtes Capital.com (429) : on patiente puis on réessaie (2 fois au plus).
    if (r.status === 429 && attempt < 2) {
      await sleep(1000 * (attempt + 1));
      return this.req(method, path, body, attempt + 1);
    }
    if (!r.ok) {
      const e = new Error(`Capital.com ${method} ${path.split('?')[0]} ${r.status} : ${j.errorCode || txt.slice(0, 150)}`);
      e.status = r.status;
      throw e;
    }
    return { j, r };
  }
  async login(key, identifier, password) {
    const r = await fetch(`${this.base}/api/v1/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CAP-API-KEY': key },
      body: JSON.stringify({ identifier, password, encryptedPassword: false }),
      signal: AbortSignal.timeout(15000),
    });
    const txt = await r.text();
    if (!r.ok) throw new Error(`Connexion Capital.com refusée (${r.status}) : ${txt.slice(0, 150)}`);
    this.h = { CST: r.headers.get('cst'), 'X-SECURITY-TOKEN': r.headers.get('x-security-token') };
    return JSON.parse(txt);
  }
}

async function pool(items, n, fn) {
  const out = new Array(items.length);
  let k = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (k < items.length) { const i = k++; out[i] = await fn(items[i]); }
  }));
  return out;
}

// --- Interrupteur du robot ---
// L'état marche / arrêt est gardé dans votre compte Capital.com lui-même, sous la forme d'une
// liste de suivi nommée ROBOT_SWITCH (visible dans l'application Capital.com) : aucune base de
// données à créer. Liste présente = robot en marche ; absente = robot arrêté.
export const ROBOT_SWITCH = 'Robot IA actif';

export async function robotSwitch(cap) {
  const { j } = await cap.req('GET', '/watchlists');
  return (j.watchlists || []).find((w) => w.name === ROBOT_SWITCH) || null;
}

export async function setRobot(cap, on) {
  const w = await robotSwitch(cap);
  if (on && !w) await cap.req('POST', '/watchlists', { name: ROBOT_SWITCH });
  if (!on && w) await cap.req('DELETE', `/watchlists/${w.id}`);
  return !!(await robotSwitch(cap));
}

/** Ouvre une session Capital.com (et choisit le sous-compte si CAPITAL_ACCOUNT_ID). */
export async function connect(env = process.env, cfg = readConfig(env)) {
  const cap = new Capital(env.CAPITAL_BASE_URL || (cfg.live ? BASE.live : BASE.demo)); // CAPITAL_BASE_URL : tests uniquement
  const sess = await cap.login(env.CAPITAL_API_KEY, env.CAPITAL_IDENTIFIER, env.CAPITAL_PASSWORD);
  if (cfg.accountId && sess.currentAccountId !== cfg.accountId) await cap.req('PUT', '/session', { accountId: cfg.accountId });
  return { cap, sess };
}

/**
 * Un signal ne change qu'à la clôture d'une bougie : l'analyse complète n'a lieu que dans
 * les 6 minutes qui suivent une clôture (toutes les clôtures tombent sur une heure ronde, ou
 * un quart d'heure en 15m). Le reste du temps, l'appel répond aussitôt, sans session Capital.com,
 * ce qui permet un appel chaque minute 24 h/24 sans épuiser les quotas.
 */
export function inAnalysisWindow(tf, nowMs = Date.now(), windowMin = 6) {
  const step = tf === '15m' ? 15 * 60e3 : 3600e3;
  return nowMs % step < windowMin * 60e3;
}

/** Taux devise de cotation -> devise du compte, via les paires Capital.com. */
async function conversion(cap, from, to) {
  if (!from || from === to) return 1;
  for (const [epic, inv] of [[`${from}${to}`, false], [`${to}${from}`, true]]) {
    try {
      const { j } = await cap.req('GET', `/markets/${epic}`);
      const m = (j.snapshot.bid + j.snapshot.offer) / 2;
      if (m > 0) return inv ? 1 / m : m;
    } catch { /* paire suivante */ }
  }
  throw new Error(`conversion ${from} -> ${to} introuvable`);
}

export async function run(env = process.env, { force = false, now = Date.now() } = {}) {
  const cfg = readConfig(env);
  const report = {
    mode: cfg.live ? 'RÉEL' : 'démo', ordres: cfg.enabled ? 'activés' : 'simulation (AUTOTRADE_ENABLED≠true)',
    timeframe: cfg.tf, risque: `${cfg.riskPct} %`, at: new Date(now).toISOString(), signaux: [], trades: [], erreurs: [],
  };
  if (!force && !inAnalysisWindow(cfg.tf, now)) return { ...report, robot: 'en attente de la prochaine clôture de bougie' };
  const { cap, sess } = await connect(env, cfg);
  // Robot arrêté par le bouton de l'application : rien n'est analysé ni tradé.
  if (!(await robotSwitch(cap))) return { ...report, robot: 'arrêté (bouton de l\'application)', ordres: 'aucun' };
  report.robot = 'en marche';
  const { j: accs } = await cap.req('GET', '/accounts');
  const acc = (accs.accounts || []).find((a) => a.accountId === (cfg.accountId || sess.currentAccountId)) || accs.accounts?.[0];
  const balance = acc?.balance?.balance ?? sess.accountInfo?.balance;
  const currency = acc?.currency || sess.currencyIsoCode;
  report.compte = { id: acc?.accountId, devise: currency, solde: balance };

  const { j: pos } = await cap.req('GET', '/positions');
  const openEpics = new Set((pos.positions || []).map((p) => p.market?.epic));
  report.marches_ouverts = [...openEpics];

  // 1. Signaux sur bougies closes
  // Un marché à la fois, espacés de 150 ms : sous la limite de Capital.com (429 sinon).
  const signals = (await pool(cfg.markets, 1, async (m) => {
    const epic = EPICS[m.id];
    await sleep(150);
    try {
      const { j } = await cap.req('GET', `/prices/${epic}?resolution=${RESOLUTION[cfg.tf]}&max=500`);
      const sig = newStrongSignal(closedOnly(capitalToCandles(j), cfg.tf));
      if (!sig) return null;
      report.signaux.push({ marche: m.label, note: sig.rating, score: sig.score, nouveau: !!sig.side });
      return sig.side ? { m, epic, sig } : null;
    } catch (e) {
      report.erreurs.push(`${m.label} : ${e.message}`);
      return null;
    }
  })).filter(Boolean).sort((a, b) => Math.abs(b.sig.score) - Math.abs(a.sig.score));

  // 2. Exécution
  for (const { m, epic, sig } of signals) {
    const t = { marche: m.label, epic, sens: sig.side === 'BUY' ? 'Achat fort' : 'Vente forte', score: sig.score };
    report.trades.push(t);
    if (openEpics.has(epic)) { t.statut = 'ignoré : une position est déjà ouverte sur ce marché'; continue; }
    if (openEpics.size >= cfg.maxOpen) { t.statut = `ignoré : ${cfg.maxOpen} marchés déjà ouverts (MAX_OPEN_MARKETS)`; continue; }
    try {
      const { j: md } = await cap.req('GET', `/markets/${epic}`);
      if (md.snapshot?.marketStatus !== 'TRADEABLE') { t.statut = `ignoré : marché ${md.snapshot?.marketStatus}`; continue; }
      const rules = md.dealingRules || {};
      const price = (md.snapshot.bid + md.snapshot.offer) / 2;
      const conv = await conversion(cap, md.instrument?.currency, currency);
      const stopDistance = Math.abs(sig.plan.entry - sig.plan.stop);
      const sz = positionSize({
        balance, riskPct: cfg.riskPct, stopDistance, lotSize: md.instrument?.lotSize || 1, quoteToAccount: conv,
        step: rules.minSizeIncrement?.value, min: rules.minDealSize?.value, max: rules.maxDealSize?.value,
      });
      if (!sz.size) { t.statut = `ignoré : ${sz.reason}`; continue; }
      const { orders, reason } = buildOrders({
        epic, signal: sig, size: sz.size, step: rules.minSizeIncrement?.value, min: rules.minDealSize?.value,
        priceDecimals: md.snapshot.decimalPlacesFactor ?? 5, minDistance: minStopDistance(rules, price),
      });
      if (!orders.length) { t.statut = `ignoré : ${reason}`; continue; }
      t.risque_compte = +sz.risk.toFixed(2);
      t.plan = { entree: sig.plan.entry, stop: sig.plan.stop, tp1: sig.plan.tp1, tp2: sig.plan.tp2 };
      t.ordres = orders.map(({ label, size, stopDistance: sd, profitDistance: pd }) => ({ objectif: label, taille: size, distance_stop: sd, distance_objectif: pd }));
      if (!cfg.enabled) { t.statut = 'simulation : ordres non envoyés'; continue; }
      t.confirmations = [];
      for (const { label, ...body } of orders) {
        const { j: o } = await cap.req('POST', '/positions', body);
        const { j: c } = await cap.req('GET', `/confirms/${o.dealReference}`);
        t.confirmations.push({ objectif: label, statut: c.dealStatus, niveau: c.level, raison: c.reason });
      }
      t.statut = t.confirmations.every((c) => c.statut === 'ACCEPTED') ? 'exécuté' : 'rejeté en partie (voir confirmations)';
      openEpics.add(epic);
    } catch (e) {
      t.statut = `erreur : ${e.message}`;
    }
  }
  return report;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const secret = process.env.CRON_SECRET;
  if (!secret) return res.status(503).json({ error: 'Trading automatique non configuré : définissez CRON_SECRET.' });
  if (req.headers.authorization !== `Bearer ${secret}`) return res.status(401).json({ error: 'Non autorisé.' });
  if (!process.env.CAPITAL_API_KEY || !process.env.CAPITAL_IDENTIFIER || !process.env.CAPITAL_PASSWORD) {
    return res.status(503).json({ error: 'Identifiants Capital.com manquants (CAPITAL_API_KEY, CAPITAL_IDENTIFIER, CAPITAL_PASSWORD).' });
  }
  try {
    const report = await run(process.env, { force: req.query?.force === '1' });
    if (report.signaux.length || report.erreurs.length || report.robot !== 'en attente de la prochaine clôture de bougie') console.log(JSON.stringify(report));
    return res.status(200).json(report);
  } catch (e) {
    console.error(e);
    return res.status(502).json({ error: e.message });
  }
}
