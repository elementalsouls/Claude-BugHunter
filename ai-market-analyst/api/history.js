// Fonction serveur Vercel : historique long en 1h pour le backtest du robot (lecture seule).
// GET /api/history?symbol=EURUSD&days=400
//  - crypto : Binance (miroir public data-api.binance.vision), pagination par 1000 bougies
//  - forex / or : Yahoo Finance, bougies 60 min sur 730 jours au plus
// Seuls les symboles de la liste MARKETS sont acceptés (pas un proxy ouvert).

import { MARKETS } from '../js/data.js';
import { yahooTicker, parseYahoo } from './forex.js';

const BINANCE = 'https://data-api.binance.vision/api/v3/klines';
const YAHOO = 'https://query1.finance.yahoo.com/v8/finance/chart/';
const H = 3600e3;

async function binance(symbol, days) {
  const want = days * 24;
  let end = Date.now();
  const out = [];
  while (out.length < want) {
    const r = await fetch(`${BINANCE}?symbol=${symbol}&interval=1h&limit=1000&endTime=${end}`, { signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error(`Binance ${r.status}`);
    const rows = await r.json();
    if (!rows.length) break;
    out.unshift(...rows.map((k) => ({ time: Math.floor(k[0] / 1000), open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[5] })));
    end = rows[0][0] - 1;
    if (rows.length < 1000) break;
  }
  // dédoublonnage et bougie en cours retirée
  const seen = new Set();
  return out.filter((c) => !seen.has(c.time) && seen.add(c.time) && c.time * 1000 + H <= Date.now());
}

async function yahoo(symbol, days) {
  const range = `${Math.min(days, 729)}d`;
  const r = await fetch(`${YAHOO}${encodeURIComponent(yahooTicker(symbol))}?interval=60m&range=${range}`, {
    headers: { 'User-Agent': 'Mozilla/5.0 (ai-market-analyst)' },
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new Error(`Yahoo ${r.status}`);
  // Yahoo aligne parfois les bougies horaires sur hh:30 : on garde l'heure de début telle quelle.
  return parseYahoo(await r.json()).filter((c) => c.time * 1000 + H <= Date.now());
}

export default async function handler(req, res) {
  const { symbol } = req.query || {};
  const days = Math.min(Math.max(parseInt(req.query?.days, 10) || 400, 30), 729);
  const m = MARKETS.find((x) => x.id === symbol);
  if (!m) return res.status(400).json({ error: 'Symbole non autorisé' });
  try {
    const candles = m.type === 'crypto' ? await binance(symbol, days) : await yahoo(symbol, days);
    res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=86400');
    return res.status(200).json({ symbol, tf: '1h', source: m.type === 'crypto' ? 'Binance' : 'Yahoo Finance', candles });
  } catch (e) {
    return res.status(502).json({ error: e.message });
  }
}
