// Fonction serveur Vercel : GET /api/hl-leaderboard?window=month&minAccount=…
//
// Le classement public Hyperliquid pèse plusieurs dizaines de Mo et n'est pas
// servi avec les en-têtes CORS : un navigateur (surtout mobile) ne peut pas le
// charger directement. On le télécharge ici, on le garde en cache quelques
// minutes et on ne renvoie que les portefeuilles filtrés (quelques Ko).

import { HL_LEADERBOARD, normalizeLeaderboard, filterSmartMoney } from '../js/smartmoney.js';

const TTL = 5 * 60 * 1000;
let cache = { at: 0, rows: null };

async function leaderboard() {
  if (cache.rows && Date.now() - cache.at < TTL) return cache.rows;
  const r = await fetch(HL_LEADERBOARD, { headers: { 'User-Agent': 'trading-lab/1.0' } });
  if (!r.ok) throw new Error(`Hyperliquid a répondu ${r.status}`);
  cache = { at: Date.now(), rows: normalizeLeaderboard(await r.json()) };
  return cache.rows;
}

const num = (v, d) => (v === undefined || v === '' || Number.isNaN(+v) ? d : +v);

export default async function handler(req, res) {
  try {
    const q = req.query || {};
    const all = await leaderboard();
    const rows = filterSmartMoney(all, {
      window: ['day', 'week', 'month', 'allTime'].includes(q.window) ? q.window : 'month',
      minAccount: num(q.minAccount, 100000),
      minRoi: num(q.minRoi, 0.1),
      minVolume: num(q.minVolume, 1e6),
      consistent: q.consistent !== '0',
      sortBy: ['pnl', 'roi', 'vlm', 'account'].includes(q.sortBy) ? q.sortBy : 'pnl',
      limit: Math.min(200, num(q.limit, 100)),
    });
    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
    res.status(200).json({ total: all.length, rows });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
}
