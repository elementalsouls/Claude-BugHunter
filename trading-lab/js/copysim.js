// Simulation d'une copie réaliste d'un portefeuille Hyperliquid, et règles de taille
// partagées entre le navigateur et le serveur. Fonctions pures, sans réseau.
//
// Modèle : on copie la DIRECTION du leader avec un montant par trade, comme le serveur.
//  * on entre quand le leader passe de « à plat » à une position (ou retourne sa position) ;
//  * on sort quand il revient à plat ou change de sens ;
//  * les positions déjà ouvertes au début de l'historique sont ignorées (règle de fraîcheur) ;
//  * coûts : spread Capital.com + retard d'exécution (en points de base, à chaque entrée et sortie)
//    et frais de financement de nuit (taux annuel sur la durée de détention).

/** Montant d'un trade : fixe, ou modulé par la part du compte que le leader engage. */
export function tradeAmount(copy, { leaderValue = 0, leaderAccount = 0 } = {}) {
  const base = Math.max(0, +copy.amountUsd || 0);
  if (copy.sizing !== 'conviction' || !(leaderAccount > 0)) return base;
  const weight = Math.abs(leaderValue) / leaderAccount; // part du compte du leader dans cette position
  const ref = (+copy.refWeight || 10) / 100; // 10 % du compte = montant de base
  const maxMult = Math.min(10, Math.max(1, +copy.maxMult || 3));
  const mult = Math.min(maxMult, Math.max(0.25, weight / ref));
  return Math.round(base * mult * 100) / 100;
}

export const DEFAULT_COSTS = { spreadBps: 10, delayBps: 5, financingApr: 10 };

/**
 * @param fills exécutions du leader (normalizeHlFill : time, coin, side, px, sz, start)
 * @param opts { amountUsd, markets: Set|null, spreadBps, delayBps, financingApr, sizing, maxMult, leaderAccount }
 */
export function simulateCopy(fills, opts = {}) {
  const o = { amountUsd: 100, markets: null, ...DEFAULT_COSTS, ...opts };
  const sorted = fills.slice().sort((a, b) => a.time - b.time);
  const pos = new Map(); // coin -> position du leader (en unités)
  const open = new Map(); // coin -> trade copié en cours
  const trades = [];
  let leaderPnl = 0;
  const costRate = (o.spreadBps + o.delayBps) / 1e4;

  const closeCopy = (coin, f) => {
    const t = open.get(coin);
    if (!t) return;
    open.delete(coin);
    const exit = f.px;
    const gross = t.amount * t.dir * (exit / t.entry - 1);
    const days = (f.time - t.time) / 864e5;
    const fees = t.amount * costRate * 2 + t.amount * (o.financingApr / 100) * (days / 365);
    trades.push({ coin, dir: t.dir, entryTime: t.time, exitTime: f.time, entry: t.entry, exit, amount: t.amount, gross, fees, pnl: gross - fees });
  };

  for (const f of sorted) {
    if (!(f.px > 0) || !(f.sz > 0)) continue;
    if (Number.isFinite(f.closedPnl)) leaderPnl += f.closedPnl - (f.fee || 0);
    const before = pos.has(f.coin) ? pos.get(f.coin) : (Number.isFinite(f.start) ? f.start : 0);
    const after = before + (f.side === 'BUY' ? f.sz : -f.sz);
    pos.set(f.coin, Math.abs(after) < 1e-12 ? 0 : after);
    const sb = Math.sign(before);
    const sa = Math.sign(after);
    if (sb === sa) continue;
    if (sb !== 0) closeCopy(f.coin, f);
    if (sa !== 0 && (!o.markets || o.markets.has(f.coin))) {
      const value = Math.abs(after) * f.px;
      const amount = tradeAmount({ amountUsd: o.amountUsd, sizing: o.sizing, maxMult: o.maxMult }, { leaderValue: value, leaderAccount: o.leaderAccount });
      if (amount > 0) open.set(f.coin, { dir: sa, entry: f.px, time: f.time, amount });
    }
  }

  // métriques
  let equity = 0;
  let peak = 0;
  let maxDD = 0;
  for (const t of trades) {
    equity += t.pnl;
    peak = Math.max(peak, equity);
    maxDD = Math.min(maxDD, equity - peak);
  }
  const wins = trades.filter((t) => t.pnl > 0);
  const grossWin = wins.reduce((a, t) => a + t.pnl, 0);
  const grossLoss = -trades.filter((t) => t.pnl <= 0).reduce((a, t) => a + t.pnl, 0);
  const byCoin = {};
  for (const t of trades) {
    byCoin[t.coin] ??= { coin: t.coin, n: 0, pnl: 0, wins: 0 };
    byCoin[t.coin].n++;
    byCoin[t.coin].pnl += t.pnl;
    if (t.pnl > 0) byCoin[t.coin].wins++;
  }
  const first = sorted[0]?.time ?? null;
  const last = sorted[sorted.length - 1]?.time ?? null;
  return {
    trades,
    n: trades.length,
    open: open.size,
    pnl: equity,
    fees: trades.reduce((a, t) => a + t.fees, 0),
    winRate: trades.length ? wins.length / trades.length : 0,
    profitFactor: grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? Infinity : 0,
    maxDD,
    avgAmount: trades.length ? trades.reduce((a, t) => a + t.amount, 0) / trades.length : 0,
    leaderPnl,
    byCoin: Object.values(byCoin).sort((a, b) => b.pnl - a.pnl),
    from: first,
    to: last,
  };
}

/** Note de 0 à 100 et verdict, pour classer les leaders. */
export function copyScore(sim) {
  if (sim.n < 5) return { score: null, verdict: 'Trop peu de trades copiables pour juger.' };
  const ret = sim.avgAmount > 0 ? sim.pnl / (sim.avgAmount * Math.max(1, Math.sqrt(sim.n))) : 0;
  const pf = Math.min(sim.profitFactor, 3);
  const dd = sim.avgAmount > 0 ? -sim.maxDD / (sim.avgAmount * 3) : 0;
  const raw = 50 + 20 * Math.tanh(ret) + 15 * (pf - 1) + 15 * (sim.winRate - 0.5) * 2 - 10 * Math.min(dd, 2);
  const score = Math.round(Math.max(0, Math.min(100, raw)));
  const verdict = sim.pnl <= 0
    ? 'Perdant une fois copié (retard et coûts inclus) : à éviter.'
    : score >= 65 ? 'Bon candidat : rentable une fois copié, coûts inclus.'
      : 'Légèrement rentable une fois copié : à surveiller.';
  return { score, verdict };
}
