// Fonction serveur Vercel : copie automatique du meilleur trader du jour (Hyperliquid → Capital.com).
// GET  /api/copy                 -> état de la copie, trader copié, podium officiel, historique, positions copiées
// POST /api/copy {actif}         -> met la copie en marche (true) ou l'arrête (false)
// POST /api/copy {rechercher}    -> lance tout de suite une recherche du meilleur trader du jour
// POST /api/copy {testTelegram}  -> message test Telegram
// Protégé par l'en-tête  x-robot-key: <CRON_SECRET>  (saisi une fois dans l'application).

import { sameSecret } from './robot.js';
import { readConfig, telegramSend } from './autotrade.js';
import { copyConfig, sbConf, loadState, saveState, loadCopies, loadHistory, runCopy, podiumFrom, leaderboard } from './_copy.js';

const body = (req) => (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {});

export async function copyStatus(env = process.env, now = Date.now()) {
  const cfg = copyConfig(env);
  const acfg = readConfig(env);
  const base = {
    mode: acfg.live ? 'RÉEL' : 'démo', ordres: acfg.enabled, actif_vercel: cfg.enabled,
    reglages: { exposition_max: cfg.maxExposurePct, stop_pct: cfg.stopPct, compte_min: cfg.minAccount },
    telegram: !!(env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID),
  };
  const conf = sbConf(env);
  if (conf.error) return { ...base, erreur: conf.error };
  let st;
  try { st = (await loadState(env)) || {}; } catch (e) {
    return { ...base, erreur: /42P01|does not exist|PGRST205/.test(e.message) ? 'tables de copie absentes dans Supabase : exécutez le fichier supabase/copy-trading.sql dans Supabase > SQL Editor' : e.message };
  }
  let podium = st.podium; let candidates = st.candidates;
  if (!podium) { const p = podiumFrom(await leaderboard(now), cfg.minAccount); podium = p.podium; candidates = p.candidates; }
  const [copies, history] = await Promise.all([loadCopies(env), loadHistory(env)]);
  return {
    ...base,
    actif: st.active !== false && cfg.enabled,
    trader: st.trader ? { adresse: st.trader, nom: st.trader_name, stats: st.trader_stats, depuis: st.selected_at, raison: st.reason } : null,
    derniere_erreur: st.last_error || null,
    mis_a_jour: st.updated_at || null,
    podium_officiel: podium, podium_date: st.podium_at || new Date(now).toISOString(),
    candidats: (candidates || []).slice(0, 10),
    positions: copies,
    historique: history,
  };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const secret = process.env.CRON_SECRET;
  if (!secret) return res.status(503).json({ error: 'Copie non configurée sur Vercel (CRON_SECRET).' });
  if (!sameSecret(req.headers['x-robot-key'], secret)) return res.status(401).json({ error: 'Clé du robot invalide.' });
  try {
    if (req.method === 'POST') {
      const b = body(req);
      if (b.testTelegram === true) {
        const t = await telegramSend(process.env, '✅ AI Market Analyst : TEST, aucun ordre passé. Vous serez prévenu à chaque nouveau trader copié et à chaque position ouverte ou fermée par la copie.');
        return res.status(t.ok ? 200 : 502).json(t.ok ? { telegram: 'message envoyé' } : { error: t.error });
      }
      if (typeof b.actif === 'boolean') {
        const st = (await loadState(process.env)) || {};
        await saveState(process.env, { ...st, active: b.actif });
        console.log(JSON.stringify({ copie: b.actif ? 'mise en marche' : 'arrêtée', at: new Date().toISOString() }));
      } else if (b.rechercher === true) {
        const r = await runCopy(process.env, { reselect: true });
        const status = await copyStatus();
        return res.status(200).json({ ...status, passage: r });
      } else if (b.verifier === true) {
        const r = await runCopy(process.env, { dry: true, reselect: true });
        return res.status(200).json({ passage: r, verification: 'simulation : aucun ordre envoyé, rien enregistré' });
      } else {
        return res.status(400).json({ error: '« actif » (true/false), « rechercher » ou « verifier » attendu' });
      }
    } else if (req.method !== 'GET') return res.status(405).json({ error: 'GET ou POST uniquement' });
    return res.status(200).json(await copyStatus());
  } catch (e) {
    console.error(e);
    return res.status(502).json({ error: e.message });
  }
}
