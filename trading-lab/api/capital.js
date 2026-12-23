// /api/capital — protégé par CRON_SECRET, lecture seule.
//   (sans action)            état du compte Capital.com et réglages du serveur
//   ?action=markets&coins=…  quels actifs Hyperliquid ont un epic Capital.com
//   ?action=search&q=…       recherche libre de marchés Capital.com
//   ?action=perps            liste des perps Hyperliquid (principal + HIP-3)
//   ?action=journal&days=30  journal de performance (transactions réalisées)
//   ?action=activity&hours=1 ordres réellement passés sur le compte (ouvertures, clôtures),
//                            avec positions ouvertes et solde : utilisé pour les notifications

import { checkAuth, loadConfig, tradingMode, maxAmount } from '../lib/server.js';
import { CapitalClient, capitalConfigured, capitalEnv } from '../lib/capital.js';
import { hlAllPerps, matchMarkets } from '../lib/markets.js';
import { buildJournal } from '../lib/journal.js';

export default async function handler(req, res) {
  const auth = checkAuth(req);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }
  res.setHeader('Cache-Control', 'no-store');
  const action = req.query?.action || '';
  try {
    if (action === 'perps') {
      res.status(200).json({ perps: await hlAllPerps() });
      return;
    }
    if (action === 'markets' || action === 'search' || action === 'journal' || action === 'activity') {
      if (!capitalConfigured()) throw new Error('Capital.com non configuré : définis CAPITAL_API_KEY, CAPITAL_IDENTIFIER et CAPITAL_PASSWORD sur Vercel.');
      const c = new CapitalClient();
      if (action === 'activity') {
        const hours = Math.min(24, Math.max(0.25, +req.query.hours || 1));
        const to = Date.now();
        const [acts, positions, accounts] = await Promise.all([
          c.activity(to - hours * 3600e3, to),
          c.positions().catch(() => []),
          c.accounts().catch(() => []),
        ]);
        const acc = accounts.find((a) => a.preferred) || accounts[0] || null;
        res.status(200).json({
          env: capitalEnv(), hours, from: new Date(to - hours * 3600e3).toISOString(), to: new Date(to).toISOString(),
          opened: acts.filter((a) => a.opened), closed: acts.filter((a) => a.closed),
          activities: acts.slice(0, 200), positions, account: acc,
        });
        return;
      }
      if (action === 'journal') {
        const days = Math.min(90, Math.max(1, Math.floor(+req.query.days || 30)));
        const to = Date.now();
        const tx = await c.transactions(to - days * 864e5, to);
        res.status(200).json({ env: capitalEnv(), days, ...buildJournal(tx) });
        return;
      }
      if (action === 'search') {
        const q = String(req.query.q || '').trim().slice(0, 60);
        if (q.length < 2) throw new Error('Tape au moins 2 caractères.');
        res.status(200).json({ results: await c.search(q) });
        return;
      }
      const coins = String(req.query.coins || '').split(',').map((s) => s.trim())
        .filter((s) => /^[A-Za-z0-9:_.-]{1,40}$/.test(s)).slice(0, 60);
      res.status(200).json(await matchMarkets(c, coins, { deadline: Date.now() + 40e3 }));
      return;
    }
  } catch (e) {
    res.status(400).json({ error: e.message });
    return;
  }

  const out = {
    env: capitalEnv(),
    configured: capitalConfigured(),
    telegram: Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID),
    maxUsd: maxAmount(),
  };
  try {
    const cfg = loadConfig();
    out.copy = { ...cfg.copy, mode: cfg.copy.enabled ? tradingMode(cfg.copy) : 'désactivé' };
    out.alertWallets = cfg.alerts.wallets.length;
    if (out.configured) {
      const c = new CapitalClient();
      out.accounts = await c.accounts();
      out.positions = await c.positions();
    }
    res.status(200).json(out);
  } catch (e) {
    res.status(200).json({ ...out, error: e.message });
  }
}
