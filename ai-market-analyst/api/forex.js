// Fonction serveur Vercel : bougies forex / or depuis Yahoo Finance (lecture seule).
// GET /api/forex?symbol=EURUSD&tf=1h
// Seuls les symboles de la liste MARKETS sont acceptés (pas un proxy ouvert).

import { MARKETS, resample, TF_MS } from '../js/data.js';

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

export default async function handler(req, res) {
  const { symbol, tf } = req.query || {};
  const m = MARKETS.find((x) => x.id === symbol && x.type === 'forex');
  if (!m || !PARAMS[tf]) {
    res.status(400).json({ error: 'Symbole ou unité de temps non autorisé' });
    return;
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
    res.status(200).json({ symbol, tf, source: 'Yahoo Finance', candles });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
}
