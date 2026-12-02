// Sources de données de marché (bougies OHLCV). Tout passe par des API
// publiques appelées depuis le navigateur : aucune clé n'est nécessaire.

export const HL_INFO = 'https://api.hyperliquid.xyz/info';

const INTERVAL_MS = {
  '15m': 15 * 60e3,
  '1h': 3600e3,
  '4h': 4 * 3600e3,
  '1d': 24 * 3600e3,
};
export const INTERVALS = Object.keys(INTERVAL_MS);

export async function hlPost(body) {
  const r = await fetch(HL_INFO, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`Hyperliquid ${r.status} : ${await r.text()}`);
  return r.json();
}

/** Bougies perp Hyperliquid (ex. coin = "BTC", "ETH", "SOL"). */
export async function fetchHyperliquid(coin, interval, days) {
  const step = INTERVAL_MS[interval];
  const end = Date.now();
  let start = end - days * 24 * 3600e3;
  const all = new Map();
  // l'API renvoie au plus ~5000 bougies par appel : on pagine
  for (let guard = 0; guard < 20 && start < end; guard++) {
    const rows = await hlPost({
      type: 'candleSnapshot',
      req: { coin: coin.toUpperCase(), interval, startTime: start, endTime: end },
    });
    if (!Array.isArray(rows) || rows.length === 0) break;
    for (const k of rows) {
      all.set(k.t, { t: k.t, o: +k.o, h: +k.h, l: +k.l, c: +k.c, v: +k.v });
    }
    const last = rows[rows.length - 1].t;
    if (last <= start) break;
    start = last + step;
  }
  return finish(all, `Hyperliquid ${coin}`);
}

/** Bougies spot Binance (ex. symbol = "BTCUSDT"). */
export async function fetchBinance(symbol, interval, days) {
  const end = Date.now();
  let start = end - days * 24 * 3600e3;
  const all = new Map();
  for (let guard = 0; guard < 60 && start < end; guard++) {
    const url = `https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(symbol.toUpperCase())}` +
      `&interval=${interval}&startTime=${start}&limit=1000`;
    const r = await fetch(url);
    if (!r.ok) throw new Error(`Binance ${r.status} : ${await r.text()}`);
    const rows = await r.json();
    if (!rows.length) break;
    for (const k of rows) all.set(k[0], { t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] });
    const last = rows[rows.length - 1][0];
    if (rows.length < 1000 || last <= start) break;
    start = last + 1;
  }
  return finish(all, `Binance ${symbol}`);
}

/**
 * CSV avec en-tête. Colonnes reconnues (insensible à la casse) :
 * date|time|timestamp|datetime, open, high, low, close, [volume].
 * Le temps peut être une date ISO, un timestamp en secondes ou en ms.
 */
export function parseCSV(text) {
  const lines = text.trim().split(/\r?\n/);
  const sep = lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',';
  const head = lines[0].split(sep).map((h) => h.trim().toLowerCase().replace(/"/g, ''));
  const find = (...names) => head.findIndex((h) => names.includes(h));
  const ti = find('date', 'time', 'timestamp', 'datetime', 'open_time', 'open time');
  const oi = find('open', 'o');
  const hi = find('high', 'h');
  const li = find('low', 'l');
  const ci = find('close', 'c', 'adj close', 'price');
  const vi = find('volume', 'vol', 'v');
  if ([ti, oi, hi, li, ci].some((x) => x < 0)) {
    throw new Error('Colonnes attendues : date, open, high, low, close (volume optionnel).');
  }
  const all = new Map();
  for (const line of lines.slice(1)) {
    if (!line.trim()) continue;
    const f = line.split(sep).map((x) => x.trim().replace(/"/g, ''));
    const raw = f[ti];
    let t = Number(raw);
    if (Number.isNaN(t)) t = Date.parse(raw);
    else if (t < 1e12) t *= 1000; // secondes -> ms
    if (Number.isNaN(t)) continue;
    const row = { t, o: +f[oi], h: +f[hi], l: +f[li], c: +f[ci], v: vi >= 0 ? +f[vi] : 0 };
    if ([row.o, row.h, row.l, row.c].some(Number.isNaN)) continue;
    all.set(t, row);
  }
  return finish(all, 'CSV');
}

function finish(map, label) {
  const out = [...map.values()].sort((a, b) => a.t - b.t);
  if (out.length < 50) throw new Error(`${label} : seulement ${out.length} bougies, il en faut au moins 50.`);
  return out;
}

/** Série de démonstration hors ligne (marche aléatoire à graine fixe). */
export function demoCandles(n = 1500, seed = 42) {
  let s = seed;
  const rnd = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
  const out = [];
  let p = 30000;
  const t0 = Date.UTC(2022, 0, 1);
  for (let i = 0; i < n; i++) {
    const drift = Math.sin(i / 120) * 0.004;
    const o = p;
    const c = o * (1 + drift + (rnd() - 0.5) * 0.05);
    const h = Math.max(o, c) * (1 + rnd() * 0.015);
    const l = Math.min(o, c) * (1 - rnd() * 0.015);
    out.push({ t: t0 + i * 864e5, o, h, l, c, v: 1000 + rnd() * 500 });
    p = c;
  }
  return out;
}
