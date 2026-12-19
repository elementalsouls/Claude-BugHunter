// Fonction serveur Vercel : bougies forex / or (lecture seule).
// GET /api/forex?symbol=EURUSD&tf=1h
// Seuls les symboles de la liste MARKETS sont acceptés (pas un proxy ouvert).
//  - Or (XAUUSD) : prix au comptant Capital.com en temps réel (« GOLD ») quand les identifiants
//    Capital.com sont configurés dans Vercel ; sinon, ou en cas d'échec, Yahoo Finance (GC=F,
//    contrat à terme diffusé avec environ 10 minutes de retard).
//  - Forex : Yahoo Finance.
//  - Crypto : relais de secours quand le navigateur n'atteint pas api.binance.com (réseau ou pays
//    qui bloque Binance) : miroir public data-api.binance.vision, interrogé depuis le serveur.

import { MARKETS, resample, TF_MS } from '../js/data.js';
import { capitalToCandles } from '../js/autotrade.js';
import { connect } from './autotrade.js';

const YAHOO = 'https://query1.finance.yahoo.com/v8/finance/chart/';
const PARAMS = {
  '1m': { interval: '1m', range: '2d' }, // les 1000 dernières minutes sont gardées
  '15m': { interval: '15m', range: '5d' },
  '1h': { interval: '60m', range: '1mo' },
  '4h': { interval: '60m', range: '3mo' }, // regroupé en 4h ci-dessous
  '1d': { interval: '1d', range: '2y' },
};

export function yahooTicker(symbol) {
  return symbol === 'XAUUSD' ? 'GC=F' : `${symbol}=X`;
}

export function parseYahoo(json) {
  const r = json?.chart?.result?.[0];
  if (!r) throw new Error(json?.chart?.error?.description || 'Réponse Yahoo vide');
  const q = r.indicators.quote[0];
  const out = [];
  r.timestamp.forEach((t, i) => {
    const o = q.open[i], h = q.high[i], l = q.low[i], c = q.close[i];
    if ([o, h, l, c].some((v) => v == null || !Number.isFinite(v))) return;
    out.push({ time: t, open: o, high: h, low: l, close: c, volume: q.volume?.[i] || 0 });
  });
  return out;
}

// --- Or en temps réel via Capital.com ---
export const CAPITAL_LIVE = { XAUUSD: 'GOLD' };
const CAP_RES = { '1m': 'MINUTE', '15m': 'MINUTE_15', '1h': 'HOUR', '4h': 'HOUR_4', '1d': 'DAY' };
const SESSION_MS = 8 * 60e3; // une session Capital.com expire après 10 min d'inactivité
const PRICE_TTL = { '1m': 10e3 }; // cache mémoire (défaut 30 s) : limite les appels à Capital.com
let session = null; // { cap, at } réutilisée entre appels tant que l'instance reste chaude
const priceCache = new Map();

export function capitalConfigured(env = process.env) {
  return !!(env.CAPITAL_API_KEY && env.CAPITAL_IDENTIFIER && env.CAPITAL_PASSWORD);
}

export function resetCapitalCache() { session = null; priceCache.clear(); }

export async function capitalCandles(symbol, tf, env = process.env, nowMs = Date.now()) {
  const key = `${symbol}|${tf}`;
  const hit = priceCache.get(key);
  if (hit && nowMs - hit.at < (PRICE_TTL[tf] ?? 30e3)) return hit.candles;
  const path = `/prices/${CAPITAL_LIVE[symbol]}?resolution=${CAP_RES[tf]}&max=${tf === '1m' ? 1000 : 500}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!session || nowMs - session.at > SESSION_MS) session = { cap: (await connect(env)).cap, at: nowMs };
    try {
      const { j } = await session.cap.req('GET', path);
      const candles = capitalToCandles(j);
      if (candles.length < 60) throw new Error('Capital.com : historique trop court');
      priceCache.set(key, { at: nowMs, candles });
      session.at = nowMs;
      return candles;
    } catch (e) {
      session = null; // session expirée ou refusée : une nouvelle connexion, une seule fois
      if (attempt || (e.status !== 401 && e.status !== 403)) throw e;
    }
  }
  throw new Error('Capital.com indisponible');
}

const BINANCE_MIRROR = 'https://data-api.binance.vision/api/v3/klines';

export async function binanceMirror(symbol, tf) {
  const r = await fetch(`${BINANCE_MIRROR}?symbol=${symbol}&interval=${tf}&limit=500`, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`Binance ${r.status}`);
  return (await r.json()).map((k) => ({
    time: Math.floor(k[0] / 1000), open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[5],
  }));
}

export default async function handler(req, res) {
  const { symbol, tf } = req.query || {};
  const m = MARKETS.find((x) => x.id === symbol);
  if (!m || !PARAMS[tf]) {
    res.status(400).json({ error: 'Symbole ou unité de temps non autorisé' });
    return;
  }
  if (m.type === 'crypto') {
    try {
      const candles = await binanceMirror(symbol, tf);
      res.setHeader('Cache-Control', tf === '1m' ? 's-maxage=10, stale-while-revalidate=20' : 's-maxage=30, stale-while-revalidate=60');
      res.status(200).json({ symbol, tf, source: 'Binance (via le serveur)', candles });
    } catch (e) {
      res.status(502).json({ error: e.message });
    }
    return;
  }
  if (CAPITAL_LIVE[symbol] && capitalConfigured()) {
    try {
      const candles = await capitalCandles(symbol, tf);
      res.setHeader('Cache-Control', tf === '1m' ? 's-maxage=10, stale-while-revalidate=20' : 's-maxage=30, stale-while-revalidate=60');
      res.status(200).json({ symbol, tf, source: 'Capital.com (temps réel, or au comptant)', candles });
      return;
    } catch (e) {
      console.warn(`Or via Capital.com indisponible, repli sur Yahoo : ${String(e.message).slice(0, 120)}`);
    }
  }
  try {
    const p = PARAMS[tf];
    const r = await fetch(`${YAHOO}${encodeURIComponent(yahooTicker(symbol))}?interval=${p.interval}&range=${p.range}`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (ai-market-analyst)' },
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw new Error(`Yahoo ${r.status}`);
    let candles = parseYahoo(await r.json());
    // Yahoo ajoute une dernière bougie « en direct » horodatée à la seconde près (ex. 01:47:20) :
    // on cale chaque bougie sur le début de sa période, ce qui la fusionne avec la bougie en cours.
    if (tf !== '1d') candles = resample(candles, TF_MS[tf]);
    if (tf === '1m') candles = candles.slice(-1000);
    res.setHeader('Cache-Control', tf === '1m' ? 's-maxage=20, stale-while-revalidate=40' : 's-maxage=60, stale-while-revalidate=120');
    res.status(200).json({ symbol, tf, source: symbol === 'XAUUSD' ? 'Yahoo Finance (contrat à terme GC=F, environ 10 min de retard)' : 'Yahoo Finance', candles });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
}
