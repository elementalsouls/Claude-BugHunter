// Fonction serveur Vercel : bouton marche / arrêt du robot et état du compte.
// GET  /api/robot            -> état du robot, réglages, positions ouvertes
// POST /api/robot {actif}    -> met le robot en marche (true) ou l'arrête (false)
// POST /api/robot {strategie5520} -> met en marche / arrête la stratégie 55/20 sur l'or
// Protégé par l'en-tête  x-robot-key: <CRON_SECRET>  (saisi une fois dans l'application).

import { timingSafeEqual } from 'node:crypto';
import { readConfig, connect, setRobot, switches, find5520, STRATEGY_SWITCH, telegramSend, journalSend } from './autotrade.js';

export function sameSecret(a, b) {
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
  // Message test Telegram : aucun accès à Capital.com nécessaire.
  if (req.method === 'POST') {
    const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    if (b.testTelegram === true) {
      const msg = `✅ AI Market Analyst : TEST, aucun ordre passé (compte ${cfg.live ? 'RÉEL' : 'démo'}). Les messages du robot arrivent bien : vous serez prévenu à chaque ordre du robot or 1h, de la stratégie 55/20 et du bouton « Suivre le plan analyste IA ».`;
      const [t, j] = await Promise.all([telegramSend(process.env, msg), journalSend(process.env, msg, 'test')]);
      const out = { telegram: t.ok ? 'message envoyé' : t.error, notification_claude: j.ok ? 'ligne de test enregistrée dans Supabase' : j.error, telegram_ok: t.ok, notification_claude_ok: j.ok };
      return res.status(t.ok || j.ok ? 200 : 502).json(t.ok || j.ok ? out : { ...out, error: `${t.error} · ${j.error}` });
    }
  }
  try {
    const { cap, sess } = await connect(process.env, cfg);
    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
      if (typeof body.actif === 'boolean') {
        const on = await setRobot(cap, body.actif);
        console.log(JSON.stringify({ robot: on ? 'mis en marche' : 'arrêté', at: new Date().toISOString() }));
      } else if (typeof body.strategie5520 === 'boolean') {
        const on = await setRobot(cap, body.strategie5520, STRATEGY_SWITCH);
        console.log(JSON.stringify({ strategie5520: on ? 'mise en marche' : 'arrêtée', at: new Date().toISOString() }));
      } else {
        return res.status(400).json({ error: '« actif » ou « strategie5520 » doit valoir true ou false' });
      }
    }
    const sw = await switches(cap);
    const { j: pos } = await cap.req('GET', '/positions');
    const h = find5520(pos.positions);
    return res.status(200).json({
      actif: sw.robot && cfg.robot1h,
      robot1h: cfg.robot1h,
      strategie5520: { actif: sw.strat5520, exposition: cfg.exposure5520, position: h ? { taille: h.size, entree: h.level, stop: h.stopLevel } : null },
      telegram: !!(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID),
      mode: cfg.live ? 'RÉEL' : 'démo',
      ordres: cfg.enabled, // AUTOTRADE_ENABLED : interrupteur général côté Vercel
      risque: cfg.robotRiskPct,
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
