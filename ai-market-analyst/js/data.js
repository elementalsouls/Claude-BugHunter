// Sources de données de marché (bougies OHLCV).
//  - Crypto : API publique Binance, appelée directement depuis le navigateur ; si elle est
//    injoignable, relais serveur /api/forex (miroir data-api.binance.vision).
//  - Forex / or : fonction serveur /api/forex (Yahoo Finance ; or en temps réel via Capital.com
//    quand les identifiants sont configurés) ; à défaut,
//    taux journaliers BCE via Frankfurter ; à défaut, série de démonstration.
// Aucune clé n'est nécessaire.

export const MARKETS = [
  { id: 'BTCUSDT', label: 'BTC/USDT', type: 'crypto', name: 'Bitcoin' },
  { id: 'ETHUSDT', label: 'ETH/USDT', type: 'crypto', name: 'Ethereum' },
  { id: 'SOLUSDT', label: 'SOL/USDT', type: 'crypto', name: 'Solana' },
  { id: 'BNBUSDT', label: 'BNB/USDT', type: 'crypto', name: 'BNB' },
  { id: 'XRPUSDT', label: 'XRP/USDT', type: 'crypto', name: 'XRP' },
  { id: 'ADAUSDT', label: 'ADA/USDT', type: 'crypto', name: 'Cardano' },
  { id: 'DOGEUSDT', label: 'DOGE/USDT', type: 'crypto', name: 'Dogecoin' },
  { id: 'AVAXUSDT', label: 'AVAX/USDT', type: 'crypto', name: 'Avalanche' },
  { id: 'LINKUSDT', label: 'LINK/USDT', type: 'crypto', name: 'Chainlink' },
  { id: 'DOTUSDT', label: 'DOT/USDT', type: 'crypto', name: 'Polkadot' },
  { id: 'EURUSD', label: 'EUR/USD', type: 'forex', name: 'Euro / Dollar' },
  { id: 'GBPUSD', label: 'GBP/USD', type: 'forex', name: 'Livre / Dollar' },
  { id: 'USDJPY', label: 'USD/JPY', type: 'forex', name: 'Dollar / Yen' },
  { id: 'USDCHF', label: 'USD/CHF', type: 'forex', name: 'Dollar / Franc suisse' },
  { id: 'AUDUSD', label: 'AUD/USD', type: 'forex', name: 'Dollar australien / Dollar' },
  { id: 'USDCAD', label: 'USD/CAD', type: 'forex', name: 'Dollar / Dollar canadien' },
  { id: 'NZDUSD', label: 'NZD/USD', type: 'forex', name: 'Dollar néo-zélandais / Dollar' },
  { id: 'EURGBP', label: 'EUR/GBP', type: 'forex', name: 'Euro / Livre' },
  { id: 'EURJPY', label: 'EUR/JPY', type: 'forex', name: 'Euro / Yen' },
  { id: 'GBPJPY', label: 'GBP/JPY', type: 'forex', name: 'Livre / Yen' },
  { id: 'XAUUSD', label: 'XAU/USD', type: 'forex', name: 'Or / Dollar' },
];

export const TIMEFRAMES = ['1m', '15m', '1h', '4h', '1d'];
export const TF_MS = { '1m': 60e3, '15m': 15 * 60e3, '1h': 3600e3, '4h': 4 * 3600e3, '1d': 86400e3 };

export const market = (id) => MARKETS.find((m) => m.id === id);

const cache = new Map(); // `${id}|${tf}` -> { at, data }
const TTL = 60e3;

function timeout(ms) {
  return typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined;
}

/**
 * Renvoie { candles, source, demo } pour un marché et une unité de temps.
 * `candles` est trié par temps croissant, `time` en secondes UNIX.
 */
export async function getCandles(id, tf, { fetchImpl = fetch } = {}) {
  const key = `${id}|${tf}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < (tf === '1m' ? 20e3 : TTL)) return hit.data;
  const m = market(id);
  if (!m) throw new Error(`Marché inconnu : ${id}`);
  let data;
  const errors = [];
  const tries = m.type === 'crypto'
    ? [() => fetchBinance(m.id, tf, fetchImpl), () => fetchForexProxy(m.id, tf, fetchImpl)]
    : [() => fetchForexProxy(m.id, tf, fetchImpl), () => fetchFrankfurter(m.id, tf, fetchImpl)];
  for (const t of tries) {
    try {
      data = await t();
      if (data && data.candles.length >= 60) break;
      data = null;
    } catch (e) {
      errors.push(e.message);
    }
  }
  if (!data) {
    data = { candles: demoCandles(id, tf), source: 'Démo (données simulées)', demo: true, errors };
  }
  cache.set(key, { at: Date.now(), data });
  return data;
}

export async function fetchBinance(symbol, tf, fetchImpl = fetch) {
  const url = `https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=${tf}&limit=500`;
  const r = await fetchImpl(url, { signal: timeout(8000) });
  if (!r.ok) throw new Error(`Binance ${r.status}`);
  const rows = await r.json();
  return {
    source: 'Binance',
    demo: false,
    candles: rows.map((k) => ({
      time: Math.floor(k[0] / 1000),
      open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[5],
    })),
  };
}

export async function fetchForexProxy(symbol, tf, fetchImpl = fetch) {
  const r = await fetchImpl(`/api/forex?symbol=${symbol}&tf=${tf}`, { signal: timeout(10000) });
  if (!r.ok) throw new Error(`Relais forex ${r.status}`);
  const j = await r.json();
  if (!Array.isArray(j.candles)) throw new Error('Réponse forex invalide');
  return { source: j.source || 'Yahoo Finance', demo: false, candles: j.candles };
}

// Taux de référence BCE (journaliers, jours ouvrés). Uniquement pour le 1d.
export async function fetchFrankfurter(symbol, tf, fetchImpl = fetch) {
  if (tf !== '1d' || symbol === 'XAUUSD') throw new Error('Frankfurter : journalier uniquement');
  const from = symbol.slice(0, 3);
  const to = symbol.slice(3);
  const start = new Date(Date.now() - 730 * 86400e3).toISOString().slice(0, 10);
  const r = await fetchImpl(`https://api.frankfurter.app/${start}..?from=${from}&to=${to}`, { signal: timeout(8000) });
  if (!r.ok) throw new Error(`Frankfurter ${r.status}`);
  const j = await r.json();
  const days = Object.keys(j.rates).sort();
  const candles = [];
  let prev = null;
  for (const d of days) {
    const close = j.rates[d][to];
    const open = prev ?? close;
    candles.push({
      time: Math.floor(Date.parse(d) / 1000),
      open, close,
      high: Math.max(open, close), low: Math.min(open, close), volume: 0,
    });
    prev = close;
  }
  return { source: 'BCE via Frankfurter (clôtures journalières)', demo: false, candles };
}

/** Regroupe des bougies en unités plus longues (ex. 1h -> 4h). */
export function resample(candles, ms) {
  const out = [];
  const step = ms / 1000;
  for (const c of candles) {
    const t = Math.floor(c.time / step) * step;
    const cur = out[out.length - 1];
    if (cur && cur.time === t) {
      cur.high = Math.max(cur.high, c.high);
      cur.low = Math.min(cur.low, c.low);
      cur.close = c.close;
      cur.volume += c.volume || 0;
    } else {
      out.push({ time: t, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume || 0 });
    }
  }
  return out;
}

// --- Série de démonstration déterministe (marche aléatoire avec régimes) ----

const BASE = {
  BTCUSDT: 95000, ETHUSDT: 3400, SOLUSDT: 190, BNBUSDT: 690, XRPUSDT: 2.3, ADAUSDT: 0.95,
  DOGEUSDT: 0.38, AVAXUSDT: 42, LINKUSDT: 24, DOTUSDT: 7.5, EURUSD: 1.08, GBPUSD: 1.27,
  USDJPY: 151, USDCHF: 0.89, AUDUSD: 0.66, USDCAD: 1.36, NZDUSD: 0.6, EURGBP: 0.85,
  EURJPY: 163, GBPJPY: 192, XAUUSD: 2650,
};

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Série simulée cohérente entre unités de temps : une seule marche aléatoire en
 * 15 minutes par marché, générée à rebours depuis maintenant (le prix récent est
 * donc le même quel que soit l'historique demandé), puis regroupée.
 * Le 1m a sa propre marche (pas d'une minute, volatilité réduite d'autant).
 */
export function demoCandles(id, tf, n = 500) {
  const base = tf === '1m' ? 60 : 15 * 60;
  const ratio = TF_MS[tf] / 1000 / base;
  const total = n * ratio;
  const rnd = seeded([...id].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7));
  const vol = (id.endsWith('USDT') ? 0.0045 : 0.0009) * Math.sqrt(base / 900);
  const end = Math.floor(Date.now() / 1000 / base) * base;
  let price = BASE[id] || 100;
  let drift = 0;
  const rev = [];
  for (let k = 0; k < total; k++) {
    if (k % 300 === 0) drift = (rnd() - 0.5) * vol * 0.35; // changement de régime
    const close = price;
    const open = close / (1 + drift + (rnd() - 0.5) * 2 * vol);
    const high = Math.max(open, close) * (1 + rnd() * vol * 0.6);
    const low = Math.min(open, close) * (1 - rnd() * vol * 0.6);
    rev.push({ time: end - k * base, open, high, low, close, volume: 100 + rnd() * 500 });
    price = open;
  }
  const out = rev.reverse();
  return tf === '15m' || tf === '1m' ? out : resample(out, TF_MS[tf]);
}

export function fmtPrice(v, id = '') {
  if (!Number.isFinite(v)) return '—';
  const jpy = id.endsWith('JPY');
  const fx = !id.endsWith('USDT') && id !== 'XAUUSD';
  const d = fx ? (jpy ? 3 : 5) : v >= 1000 ? 2 : v >= 10 ? 3 : v >= 1 ? 4 : 6;
  return v.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
}
