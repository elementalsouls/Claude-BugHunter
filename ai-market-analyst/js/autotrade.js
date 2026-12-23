// Logique pure du trading automatique (testable sans réseau) : conversion des prix
// Capital.com en bougies, détection d'un NOUVEAU signal « Achat fort » / « Vente forte »,
// taille de position selon le risque, et ordres (deux positions : TP1 et TP2).

import { computeSeries, scoreAt, SIGNAL_THRESHOLD } from './engine.js';
import { TF_MS } from './data.js';

export const STRONG = 55; // même seuil que ratingLabel() : « Achat fort » / « Vente forte »

// Marchés de l'application -> « epic » Capital.com
export const EPICS = {
  BTCUSDT: 'BTCUSD', ETHUSDT: 'ETHUSD', SOLUSDT: 'SOLUSD', BNBUSDT: 'BNBUSD', XRPUSDT: 'XRPUSD',
  ADAUSDT: 'ADAUSD', DOGEUSDT: 'DOGEUSD', AVAXUSDT: 'AVAXUSD', LINKUSDT: 'LINKUSD', DOTUSDT: 'DOTUSD',
  EURUSD: 'EURUSD', GBPUSD: 'GBPUSD', USDJPY: 'USDJPY', USDCHF: 'USDCHF', AUDUSD: 'AUDUSD',
  USDCAD: 'USDCAD', NZDUSD: 'NZDUSD', EURGBP: 'EURGBP', EURJPY: 'EURJPY', GBPJPY: 'GBPJPY',
  XAUUSD: 'GOLD',
};

export const RESOLUTION = { '15m': 'MINUTE_15', '1h': 'HOUR', '4h': 'HOUR_4', '1d': 'DAY' };

const mid = (p) => (p?.bid != null && p?.ask != null ? (p.bid + p.ask) / 2 : p?.bid ?? p?.ask);

/** Réponse GET /prices/{epic} -> bougies (prix médian), temps en secondes. */
export function capitalToCandles(json) {
  return (json?.prices || [])
    .map((p) => ({
      time: Math.floor(Date.parse(`${p.snapshotTimeUTC}Z`) / 1000),
      open: mid(p.openPrice), high: mid(p.highPrice), low: mid(p.lowPrice), close: mid(p.closePrice),
      volume: p.lastTradedVolume || 0,
    }))
    .filter((c) => Number.isFinite(c.time) && [c.open, c.high, c.low, c.close].every(Number.isFinite));
}

/** Retire la bougie en cours de formation : on ne décide que sur des bougies closes. */
export function closedOnly(candles, tf, nowMs = Date.now()) {
  const span = TF_MS[tf];
  return candles.filter((c) => c.time * 1000 + span <= nowMs);
}

/**
 * Signal fort NOUVEAU sur la dernière bougie close : la note y est « Achat fort »
 * (ou « Vente forte »), et depuis le dernier signal fort du même sens le score est
 * repassé sous le seuil de signal (±25). Un signal qui faiblit un instant (de 56 à 53
 * puis 60) n'est donc pas réexécuté, et aucune base de données n'est nécessaire.
 */
export function newStrongSignal(candles, lookback = 120) {
  if (candles.length < 210) return null;
  const s = computeSeries(candles);
  const i = candles.length - 1;
  const now = scoreAt(s, i);
  const side = now.score >= STRONG ? 'BUY' : now.score <= -STRONG ? 'SELL' : null;
  const out = { side: null, score: now.score, rating: now.rating, time: now.time };
  if (!side || !now.plan) return out;
  const dir = side === 'BUY' ? 1 : -1;
  for (let k = i - 1; k >= Math.max(200, i - lookback); k--) {
    const sc = scoreAt(s, k).score * dir;
    if (sc < SIGNAL_THRESHOLD) break; // réarmé : le signal précédent s'était éteint
    if (sc >= STRONG) return out; // même signal fort, déjà vu
  }
  return { ...out, side, confidence: now.confidence, plan: now.plan };
}

const decimals = (step) => {
  const s = String(step);
  return s.includes('e-') ? +s.split('e-')[1] : (s.split('.')[1] || '').length;
};
const floorTo = (x, step) => +(Math.floor(x / step + 1e-9) * step).toFixed(decimals(step));

/**
 * Taille totale pour risquer `riskPct` % du solde si le stop est touché.
 * Perte au stop = taille x lotSize x distance du stop x conversion (devise de cotation -> compte).
 */
export function positionSize({ balance, riskPct, stopDistance, lotSize = 1, quoteToAccount = 1, step, min, max }) {
  const lossPerUnit = stopDistance * lotSize * quoteToAccount;
  if (!(balance > 0 && riskPct > 0 && lossPerUnit > 0)) return { size: 0, reason: 'données de taille invalides' };
  let size = floorTo((balance * riskPct) / 100 / lossPerUnit, step || 1e-6);
  if (max && size > max) size = floorTo(max, step || 1e-6);
  if (min && size < min) return { size: 0, reason: `taille ${size} sous le minimum du courtier (${min}) : risque trop faible pour ce stop` };
  return { size, risk: size * lossPerUnit };
}

/**
 * Ordres à envoyer : deux positions de demi-taille, même stop, objectifs TP1 et TP2.
 * Si la demi-taille est sous le minimum, une seule position visant TP2.
 * Les distances (et non des niveaux absolus) reprennent exactement le plan de l'application
 * à partir du prix d'exécution réel.
 */
export function buildOrders({ epic, signal, size, step, min, priceDecimals = 5, minDistance = 0 }) {
  const p = signal.plan;
  const round = (x) => +x.toFixed(priceDecimals);
  const stopDistance = round(Math.abs(p.entry - p.stop));
  const tp1 = round(Math.abs(p.tp1 - p.entry));
  const tp2 = round(Math.abs(p.tp2 - p.entry));
  if (minDistance && Math.min(stopDistance, tp1) < minDistance) {
    return { orders: [], reason: `stop ou objectif plus proche que le minimum du courtier (${minDistance})` };
  }
  const base = { epic, direction: signal.side, guaranteedStop: false, stopDistance };
  const half = floorTo(size / 2, step || 1e-6);
  if (half >= (min || 0) && half > 0) {
    return { orders: [{ ...base, size: half, profitDistance: tp1, label: 'TP1' }, { ...base, size: floorTo(size - half, step || 1e-6), profitDistance: tp2, label: 'TP2' }] };
  }
  return { orders: [{ ...base, size, profitDistance: tp2, label: 'TP2' }] };
}

/** Distance minimale (en prix) à partir des règles du marché Capital.com. */
/** Distance minimale d'un stop garanti (règle « minGuaranteedStopDistance » du marché). */
export function minGuaranteedDistance(rules, price) {
  const r = rules?.minGuaranteedStopDistance;
  if (!r) return 0;
  return r.unit === 'PERCENTAGE' ? (price * r.value) / 100 : r.value;
}

export const GUARANTEED_REQUIRED = /guaranteed-stop-loss\.required/i;

/**
 * Ouvre une position. Certains comptes Capital.com imposent un stop garanti sur chaque position
 * (erreur « error.validation.guaranteed-stop-loss.required ») : l'ordre est alors renvoyé avec
 * guaranteedStop: true, après contrôle de la distance minimale du stop garanti.
 * Renvoie la réponse de Capital.com (dealReference) et guaranteedStop utilisé.
 * guaranteed: true envoie directement un stop garanti (ordre suivant d'une même série).
 */
export async function openPosition(cap, body, { rules, price, guaranteed = false } = {}) {
  const send = async (g) => ({ ...(await cap.req('POST', '/positions', { ...body, guaranteedStop: g })).j, guaranteedStop: g });
  if (!guaranteed) {
    try { return await send(false); } catch (e) { if (!GUARANTEED_REQUIRED.test(e.message)) throw e; }
  }
  const minG = minGuaranteedDistance(rules, price);
  const dist = body.stopDistance ?? Math.abs(price - body.stopLevel);
  if (minG && dist < minG) {
    throw new Error(`votre compte Capital.com impose un stop garanti, et ce stop est trop proche (${+dist.toFixed(5)} < minimum ${+minG.toFixed(5)})`);
  }
  return send(true);
}

export function minStopDistance(rules, price) {
  const r = rules?.minStopOrProfitDistance;
  if (!r) return 0;
  return r.unit === 'PERCENTAGE' ? (price * r.value) / 100 : r.value;
}
