// Fonction serveur Vercel : bouton marche / arrêt du robot et état du compte.
// GET  /api/robot            -> état du robot, réglages, positions ouvertes
// POST /api/robot {actif}    -> met le robot en marche (true) ou l'arrête (false)
// Protégé par l'en-tête  x-robot-key: <CRON_SECRET>  (saisi une fois dans l'application).

import { timingSafeEqual } from 'node:crypto';
import { readConfig, connect, robotSwitch, setRobot } from './autotrade.js';

function sameSecret(a, b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const secret = process.env.CRON_SECRET;
  if (!secret || !process.env.CAPITAL_API_KEY) return res.status(503).json({ error: 'Robot non configuré sur Vercel (CRON_SECRET, identifiants Capital.com).' });
  if (!sameSecret(req.headers['x-robot-key'], secret)) return res.status(401).json({ error: 'Clé du robot invalide.' });
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ error: 'GET ou POST uniquement' });

  const cfg = readConfig();
  try {
    const { cap, sess } = await connect(process.env, cfg);
    let actif;
    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
      if (typeof body.actif !== 'boolean') return res.status(400).json({ error: '« actif » doit valoir true ou false' });
      actif = await setRobot(cap, body.actif);
      console.log(JSON.stringify({ robot: actif ? 'mis en marche' : 'arrêté', at: new Date().toISOString() }));
    } else {
      actif = !!(await robotSwitch(cap));
    }
    const { j: pos } = await cap.req('GET', '/positions');
    return res.status(200).json({
      actif,
      mode: cfg.live ? 'RÉEL' : 'démo',
      ordres: cfg.enabled, // AUTOTRADE_ENABLED : interrupteur général côté Vercel
      risque: cfg.riskPct,
      maxMarches: cfg.maxOpen,
      timeframe: cfg.tf,
      marches: cfg.markets.length,
      compte: { devise: sess.currencyIsoCode, solde: sess.accountInfo?.balance, disponible: sess.accountInfo?.available, pnl: sess.accountInfo?.profitLoss },
      positions: (pos.positions || []).map((p) => ({
        marche: p.market?.instrumentName || p.market?.epic,
        epic: p.market?.epic,
        sens: p.position?.direction,
        taille: p.position?.size,
        entree: p.position?.level,
        stop: p.position?.stopLevel,
        objectif: p.position?.profitLevel,
        pnl: p.position?.upl,
        devise: p.position?.currency,
        ouverte: p.position?.createdDateUTC,
      })),
    });
  } catch (e) {
    return res.status(502).json({ error: e.message });
  }
}
