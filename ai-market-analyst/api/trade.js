// Fonction serveur Vercel : « Suivre le plan analyste IA » depuis l'onglet Analyse.
// POST /api/trade  (en-tête x-robot-key: <CRON_SECRET>)
// corps : { market, tf, side: 'long'|'short', entry, stop, tp1, tp2 }
//
// Passe le plan de trade affiché (stop et objectifs aux NIVEAUX du plan) sur le compte Capital.com
// réglé dans Vercel : deux positions de demi-taille (TP1 et TP2) comme le robot, taille pour risquer
// RISK_PERCENT % du solde au stop. Sécurités : AUTOTRADE_ENABLED=true requis (sinon simulation),
// refus si une position est déjà ouverte sur ce marché, si le marché est fermé, ou si le prix
// actuel est déjà sorti du plan (au-delà du stop ou de l'objectif 1).

import { readConfig, connect, conversion, telegram } from './autotrade.js';
import { sameSecret } from './robot.js';
import { EPICS, positionSize, minStopDistance, openPosition } from '../js/autotrade.js';
import { market } from '../js/data.js';

const decimals = (step) => (String(step).split('.')[1] || '').length;
const floorTo = (x, step) => +(Math.floor(x / step + 1e-9) * step).toFixed(decimals(step));

/** Vérifie le plan reçu et sa cohérence avec le prix actuel. Renvoie un message d'erreur ou null. */
export function checkPlan(p, price) {
  if (!['long', 'short'].includes(p.side)) return 'sens invalide';
  if (![p.entry, p.stop, p.tp1, p.tp2].every((v) => Number.isFinite(v) && v > 0)) return 'niveaux du plan invalides';
  const d = p.side === 'long' ? 1 : -1;
  if (!((p.entry - p.stop) * d > 0 && (p.tp1 - p.entry) * d > 0 && (p.tp2 - p.tp1) * d >= 0)) return 'stop et objectifs incohérents avec le sens';
  if (Number.isFinite(price)) {
    if ((price - p.stop) * d <= 0) return `le prix actuel (${price}) a déjà dépassé le stop du plan : plan périmé`;
    if ((p.tp1 - price) * d <= 0) return `le prix actuel (${price}) a déjà atteint l'objectif 1 : plan périmé, actualisez l'analyse`;
  }
  return null;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const secret = process.env.CRON_SECRET;
  if (!secret || !process.env.CAPITAL_API_KEY) return res.status(503).json({ error: 'Compte Capital.com non configuré sur Vercel (CRON_SECRET, identifiants).' });
  if (!sameSecret(req.headers['x-robot-key'], secret)) return res.status(401).json({ error: 'Clé du robot invalide : saisissez CRON_SECRET dans l\'onglet Robot.' });
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST uniquement' });

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const plan = { side: body.side, entry: +body.entry, stop: +body.stop, tp1: +body.tp1, tp2: +body.tp2 };
  const epic = EPICS[body.market];
  if (!epic) return res.status(400).json({ error: `marché non disponible sur Capital.com : ${body.market}` });
  const bad = checkPlan(plan);
  if (bad) return res.status(400).json({ error: bad });

  const cfg = readConfig();
  const out = { mode: cfg.live ? 'RÉEL' : 'démo', marche: market(body.market)?.label || body.market, epic, tf: body.tf, sens: plan.side === 'long' ? 'Achat' : 'Vente', risque: `${cfg.riskPct} %` };
  try {
    const { cap, sess } = await connect(process.env, cfg);
    const { j: pos } = await cap.req('GET', '/positions');
    if ((pos.positions || []).some((p) => p.market?.epic === epic)) return res.status(409).json({ ...out, error: 'une position est déjà ouverte sur ce marché : ordre non envoyé' });

    const { j: md } = await cap.req('GET', `/markets/${epic}`);
    if (md.snapshot?.marketStatus !== 'TRADEABLE') return res.status(409).json({ ...out, error: `marché ${md.snapshot?.marketStatus || 'indisponible'} : réessayez à l'ouverture` });
    const price = plan.side === 'long' ? md.snapshot.offer : md.snapshot.bid;
    const stale = checkPlan(plan, price);
    if (stale) return res.status(409).json({ ...out, prix: price, error: stale });

    const rules = md.dealingRules || {};
    const minD = minStopDistance(rules, price);
    if (minD && (Math.abs(price - plan.stop) < minD || Math.abs(plan.tp1 - price) < minD)) {
      return res.status(409).json({ ...out, prix: price, error: `stop ou objectif plus proche que le minimum du courtier (${minD})` });
    }
    const { j: accs } = await cap.req('GET', '/accounts');
    const acc = (accs.accounts || []).find((a) => a.accountId === (cfg.accountId || sess.currentAccountId)) || accs.accounts?.[0];
    const balance = acc?.balance?.balance ?? sess.accountInfo?.balance;
    const currency = acc?.currency || sess.currencyIsoCode;
    const conv = await conversion(cap, md.instrument?.currency, currency);
    const step = rules.minSizeIncrement?.value || 0.01;
    const sz = positionSize({
      balance, riskPct: cfg.riskPct, stopDistance: Math.abs(price - plan.stop), lotSize: md.instrument?.lotSize || 1,
      quoteToAccount: conv, step, min: rules.minDealSize?.value, max: rules.maxDealSize?.value,
    });
    if (!sz.size) return res.status(409).json({ ...out, prix: price, error: sz.reason });

    const dec = md.snapshot.decimalPlacesFactor ?? 5;
    const r = (x) => +x.toFixed(dec);
    const base = { epic, direction: plan.side === 'long' ? 'BUY' : 'SELL', stopLevel: r(plan.stop) };
    const half = floorTo(sz.size / 2, step);
    const orders = half > 0 && half >= (rules.minDealSize?.value || 0)
      ? [{ ...base, size: half, profitLevel: r(plan.tp1), label: 'TP1' }, { ...base, size: floorTo(sz.size - half, step), profitLevel: r(plan.tp2), label: 'TP2' }]
      : [{ ...base, size: sz.size, profitLevel: r(plan.tp2), label: 'TP2' }];
    Object.assign(out, {
      prix: price, solde: balance, devise: currency, taille: sz.size, risque_compte: +sz.risk.toFixed(2),
      ordres: orders.map(({ label, size, stopLevel, profitLevel }) => ({ objectif: label, taille: size, stop: stopLevel, niveau_objectif: profitLevel })),
    });
    if (!cfg.enabled) return res.status(200).json({ ...out, statut: 'simulation : AUTOTRADE_ENABLED n\'est pas « true », aucun ordre envoyé' });

    out.confirmations = [];
    let g = false;
    for (const { label, ...o } of orders) {
      let d;
      try { d = await openPosition(cap, o, { rules, price, guaranteed: g }); } catch (e) {
        if (!out.confirmations.length) return res.status(409).json({ ...out, error: e.message });
        out.confirmations.push({ objectif: label, statut: 'REJECTED', raison: e.message }); continue;
      }
      g = d.guaranteedStop;
      const { j: c } = await cap.req('GET', `/confirms/${d.dealReference}`);
      out.confirmations.push({ objectif: label, statut: c.dealStatus, niveau: c.level, raison: c.reason, stop_garanti: g });
    }
    out.statut = out.confirmations.every((c) => c.statut === 'ACCEPTED') ? 'exécuté' : 'rejeté en partie (voir confirmations)';
    await telegram(process.env, `Plan analyste IA — ${out.marche} ${out.tf || ''} : ${out.sens} ${out.statut}. Entrée ≈ ${out.confirmations[0]?.niveau ?? price}, stop ${r(plan.stop)}, objectifs ${r(plan.tp1)} / ${r(plan.tp2)}${g ? ' (stop garanti)' : ''}, risque ${out.risque_compte} ${currency} (compte ${out.mode}).`);
    console.log(JSON.stringify({ trade_manuel: out.marche, sens: out.sens, statut: out.statut, at: new Date().toISOString() }));
    return res.status(200).json(out);
  } catch (e) {
    return res.status(502).json({ ...out, error: e.message });
  }
}
