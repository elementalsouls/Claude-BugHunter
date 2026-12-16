// Fonction serveur Vercel : relais en lecture seule vers data-api.polymarket.com
// GET /api/polymarket?path=/trades&user=0x…&limit=50
// Seuls quelques chemins publics sont autorisés (pas un proxy ouvert).

import { PM_DATA } from '../js/smartmoney.js';

// API v2 uniquement : la v1 est retirée par Polymarket (HTTP 410)
const ALLOWED = new Set(['/v2/leaderboard', '/v2/positions', '/v2/trades']);

export default async function handler(req, res) {
  const { path, ...params } = req.query || {};
  if (!ALLOWED.has(path)) {
    res.status(400).json({ error: 'Chemin non autorisé' });
    return;
  }
  try {
    const qs = new URLSearchParams(params).toString();
    const r = await fetch(`${PM_DATA}${path}?${qs}`, { headers: { 'User-Agent': 'trading-lab/1.0' } });
    const body = await r.text();
    res.setHeader('Cache-Control', path.endsWith('/leaderboard') ? 's-maxage=300' : 's-maxage=15');
    res.status(r.status).setHeader('Content-Type', 'application/json').send(body);
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
}
