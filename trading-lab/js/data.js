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

export async function hlPost(body, tries = 3) {
  let r;
  for (let k = 0; k < tries; k++) {
    r = await fetch(HL_INFO, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      // une requête bloquée ne doit pas faire dépasser les 30 s de cron-job.org
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined,
    });
    if (r.status !== 429 || k === tries - 1) break;
    await new Promise((res) => setTimeout(res, 800 * (k + 1))); // limite de débit : on patiente
  }
  if (!r.ok) {
    const txt = (await r.text()).trim();
    throw new Error(`Hyperliquid a refusé la requête (${r.status}${txt && txt !== 'null' ? ` : ${txt.slice(0, 200)}` : ''}).`);
  }
  return r.json();
}

/**
 * Retrouve le nom exact d'un actif Hyperliquid, insensible à la casse.
 * Les noms sont sensibles à la casse côté API : `kPEPE`, et les perps HIP-3
 * déployés par des tiers ont un préfixe en minuscules (`xyz:CL`). Un nom
 * inexact renvoie une erreur 500 sans explication.
 */
export function matchHlCoin(input, names) {
  const q = input.trim().toLowerCase().replace(/[-/](usdc?|usdt|perp)$/, '');
  const exact = names.find((n) => n.toLowerCase() === q);
  if (exact) return { name: exact };
  // "CL" saisi seul alors que l'actif s'appelle "xyz:CL"
  const bare = names.filter((n) => n.includes(':') && n.split(':')[1].toLowerCase() === q);
  if (bare.length === 1) return { name: bare[0] };
  const close = names.filter((n) => n.toLowerCase().includes(q.split(':').pop())).slice(0, 8);
  return { name: null, suggestions: bare.length ? bare : close };
}

const hlUniverse = new Map(); // dex ('' = principal) -> noms des actifs

async function hlNames(dex) {
  if (!hlUniverse.has(dex)) {
    const meta = await hlPost(dex ? { type: 'meta', dex } : { type: 'meta' });
    hlUniverse.set(dex, (meta.universe || []).map((u) => u.name));
  }
  return hlUniverse.get(dex);
}

export async function resolveHlCoin(input) {
  const raw = input.trim();
  if (!raw) throw new Error('Indique un symbole, par ex. BTC, ETH, SOL, kPEPE ou xyz:CL.');
  const dex = raw.includes(':') ? raw.split(':')[0].toLowerCase() : '';
  let names;
  try {
    names = await hlNames(dex);
  } catch {
    throw new Error(`Plateforme « ${dex} » inconnue sur Hyperliquid.`);
  }
  if (dex) names = names.map((n) => (n.includes(':') ? n : `${dex}:${n}`));
  const m = matchHlCoin(raw, names);
  if (m.name) return m.name;
  const hint = m.suggestions.length ? ` Actifs proches : ${m.suggestions.join(', ')}.` : '';
  const hip3 = dex ? '' : ' Pour un marché HIP-3, préfixe la plateforme (ex. xyz:CL).';
  throw new Error(`Actif « ${raw} » introuvable sur Hyperliquid.${hint || hip3}`);
}

/** Tous les perps Hyperliquid tradables (principal + HIP-3), triés par volume 24 h. */
export async function hlAllPerps(post = hlPost) {
  let dexes = [''];
  try {
    const list = await post({ type: 'perpDexs' });
    dexes = ['', ...(list || []).filter((d) => d && d.name).map((d) => d.name)];
  } catch { /* principal seulement */ }
  const out = [];
  await Promise.all(dexes.map(async (dex) => {
    try {
      const [meta, ctxs] = await post(dex ? { type: 'metaAndAssetCtxs', dex } : { type: 'metaAndAssetCtxs' });
      (meta.universe || []).forEach((u, i) => {
        if (u.isDelisted) return;
        const name = dex && !u.name.includes(':') ? `${dex}:${u.name}` : u.name;
        out.push({ coin: name, dex, volume: +(ctxs?.[i]?.dayNtlVlm ?? 0) });
      });
    } catch { /* une plateforme HIP-3 indisponible ne bloque pas les autres */ }
  }));
  return out.sort((a, b) => b.volume - a.volume);
}

/** Paires Binance spot cotées en USDT, triées par volume 24 h (hors jetons à levier). */
export async function binanceSymbols() {
  const r = await fetch('https://api.binance.com/api/v3/ticker/24hr?type=MINI');
  if (!r.ok) throw new Error(`Binance ${r.status}`);
  const rows = await r.json();
  return rows
    .filter((t) => /USDT$/.test(t.symbol) && !/(UP|DOWN|BULL|BEAR)USDT$/.test(t.symbol) && +t.quoteVolume > 0)
    .map((t) => ({ symbol: t.symbol, volume: +t.quoteVolume }))
    .sort((a, b) => b.volume - a.volume);
}

/** Bougies perp Hyperliquid (ex. coin = "BTC", "kPEPE", "xyz:CL"). */
export async function fetchHyperliquid(input, interval, days, { funding = true } = {}) {
  const coin = await resolveHlCoin(input);
  const step = INTERVAL_MS[interval];
  const end = Date.now();
  let start = end - days * 24 * 3600e3;
  const all = new Map();
  // l'API renvoie au plus ~5000 bougies par appel : on pagine
  for (let guard = 0; guard < 20 && start < end; guard++) {
    const rows = await hlPost({
      type: 'candleSnapshot',
      req: { coin, interval, startTime: start, endTime: end },
    });
    if (!Array.isArray(rows) || rows.length === 0) break;
    for (const k of rows) {
      all.set(k.t, { t: k.t, o: +k.o, h: +k.h, l: +k.l, c: +k.c, v: +k.v });
    }
    const last = rows[rows.length - 1].t;
    if (last <= start) break;
    start = last + step;
  }
  const out = finish(all, `Hyperliquid ${coin}`);
  out.coin = coin; // nom exact résolu, pour l'affichage
  out.hasFunding = false;
  if (funding) try {
    attachFunding(out, await fetchHlFunding(coin, out[0].t, end));
    out.hasFunding = true;
  } catch {
    out.hasFunding = false; // le backtest reste possible sans funding
  }
  return out;
}

/** Historique des taux de funding horaires d'un perp Hyperliquid. */
export async function fetchHlFunding(coin, startTime, endTime) {
  const rows = [];
  let start = startTime;
  for (let guard = 0; guard < 200 && start < endTime; guard++) {
    const page = await hlPost({ type: 'fundingHistory', coin, startTime: start, endTime });
    if (!Array.isArray(page) || page.length === 0) break;
    for (const f of page) rows.push({ t: f.time, rate: +f.fundingRate });
    const last = page[page.length - 1].time;
    if (last <= start) break;
    start = last + 1;
  }
  return rows;
}

/** Ajoute à chaque bougie `f` = somme des taux de funding tombant dans la barre. */
export function attachFunding(candles, rates) {
  let j = 0;
  const sorted = rates.slice().sort((a, b) => a.t - b.t);
  for (let i = 0; i < candles.length; i++) {
    const from = candles[i].t;
    const to = i + 1 < candles.length ? candles[i + 1].t : Infinity;
    let sum = 0;
    while (j < sorted.length && sorted[j].t < from) j++;
    while (j < sorted.length && sorted[j].t < to) sum += sorted[j++].rate;
    candles[i].f = sum;
  }
  return candles;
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
