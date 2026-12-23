// Backtest qui rejoue EXACTEMENT les règles du robot Capital.com :
//  - signal : nouvelle note « Achat fort » / « Vente forte » (|score| ≥ 55) sur une bougie close,
//    réarmée seulement quand le score est repassé sous ±25 (comme newStrongSignal) ;
//  - entrée à l'ouverture de la bougie suivante (le robot agit juste après la clôture) ;
//  - deux demi-positions, même stop, l'une vise TP1, l'autre TP2 (distances du plan) ;
//  - si stop et objectif sont touchés dans la même bougie, le stop l'emporte (prudent) ;
//  - portefeuille : une position par marché, au plus `maxOpen` marchés ouverts,
//    `riskPct` % du capital risqué par signal (intérêts composés), coût de spread déduit.
// Non simulé : frais de financement overnight des CFD, glissement au-delà du spread.

import { computeSeries, scoreAt, SIGNAL_THRESHOLD } from './engine.js';
import { STRONG } from './autotrade.js';

/** Coût aller-retour (spread) en % du prix, selon le type de marché. */
export function defaultCostPct(market) {
  if (market.id === 'XAUUSD') return 0.03;
  return market.type === 'crypto' ? 0.1 : 0.01;
}

/** Tous les signaux forts d'un marché et leur issue, indépendamment du portefeuille. */
export function robotCandidates(candles, { market = '', costPct = 0.01, from = 0, strong = STRONG, rearm = SIGNAL_THRESHOLD } = {}) {
  const n = candles.length;
  if (n < 260) return [];
  const s = computeSeries(candles);
  const armed = { 1: true, '-1': true };
  const out = [];
  for (let i = 200; i < n - 1; i++) {
    const r = scoreAt(s, i);
    for (const dir of [1, -1]) {
      const sc = r.score * dir;
      if (sc < rearm) armed[dir] = true;
      if (sc >= strong) {
        if (armed[dir] && r.plan && candles[i + 1].time >= from) out.push(simulate(candles, i, dir, r, market, costPct));
        armed[dir] = false;
      }
    }
  }
  return out;
}

export function simulate(candles, i, dir, r, market, costPct) {
  const p = r.plan;
  const entry = candles[i + 1].open;
  const stopDist = Math.abs(p.entry - p.stop);
  const stop = entry - dir * stopDist;
  const legs = [entry + dir * Math.abs(p.tp1 - p.entry), entry + dir * Math.abs(p.tp2 - p.entry)].map((tp) => ({ tp, exit: null, at: null, how: null }));
  let k = i + 1;
  for (; k < candles.length && legs.some((l) => l.exit === null); k++) {
    const c = candles[k];
    const hitStop = dir > 0 ? c.low <= stop : c.high >= stop;
    for (const l of legs) {
      if (l.exit !== null) continue;
      const hitTp = dir > 0 ? c.high >= l.tp : c.low <= l.tp;
      if (hitStop) {
        // ouverture au-delà du stop (gap) : sortie à l'ouverture
        l.exit = dir > 0 ? Math.min(c.open, stop) : Math.max(c.open, stop);
        l.how = 'stop';
      } else if (hitTp) {
        l.exit = l.tp;
        l.how = 'objectif';
      }
      if (l.exit !== null) l.at = c.time;
    }
  }
  const last = candles[candles.length - 1];
  for (const l of legs) if (l.exit === null) { l.exit = last.close; l.at = last.time; l.how = 'ouverte'; }
  const rOf = (l) => (dir * (l.exit - entry)) / stopDist;
  const cost = (entry * costPct) / 100 / stopDist;
  const R = 0.5 * rOf(legs[0]) + 0.5 * rOf(legs[1]) - cost;
  return {
    market, side: dir > 0 ? 'Achat fort' : 'Vente forte', score: r.score,
    entryTime: candles[i + 1].time, exitTime: Math.max(legs[0].at, legs[1].at),
    entry, stop, tp1: legs[0].tp, tp2: legs[1].tp,
    tp1Hit: legs[0].how === 'objectif', tp2Hit: legs[1].how === 'objectif',
    still: legs.some((l) => l.how === 'ouverte'), R, cost,
  };
}

/** Rejoue le portefeuille du robot sur les signaux de tous les marchés. */
export function robotPortfolio(candidates, { riskPct = 0.5, maxOpen = 3 } = {}) {
  const cands = [...candidates].sort((a, b) => a.entryTime - b.entryTime || Math.abs(b.score) - Math.abs(a.score));
  let equity = 100;
  const open = [];
  const taken = [];
  const curve = [];
  let skippedBusy = 0;
  let skippedFull = 0;
  const realize = (until) => {
    open.sort((a, b) => a.exitTime - b.exitTime);
    while (open.length && open[0].exitTime <= until) {
      const t = open.shift();
      equity += t.riskAmt * t.R;
      t.equityAfter = equity;
      curve.push({ time: t.exitTime, value: equity });
    }
  };
  for (const c of cands) {
    realize(c.entryTime);
    if (open.some((t) => t.market === c.market)) { skippedBusy++; continue; }
    if (open.length >= maxOpen) { skippedFull++; continue; }
    const t = { ...c, riskAmt: (equity * riskPct) / 100 };
    open.push(t);
    taken.push(t);
  }
  realize(Infinity);
  return { trades: taken, curve, finalEquity: equity, skippedBusy, skippedFull };
}

/** Statistiques du backtest. */
export function robotStats(pf, { from, to } = {}) {
  const t = pf.trades;
  const n = t.length;
  const wins = t.filter((x) => x.R > 0);
  const gw = wins.reduce((a, x) => a + x.R, 0);
  const gl = t.filter((x) => x.R <= 0).reduce((a, x) => a - x.R, 0);
  let peak = 100;
  let maxDD = 0;
  for (const p of pf.curve) { peak = Math.max(peak, p.value); maxDD = Math.max(maxDD, ((peak - p.value) / peak) * 100); }
  let streak = 0;
  let maxLossStreak = 0;
  for (const x of [...t].sort((a, b) => a.exitTime - b.exitTime)) { streak = x.R <= 0 ? streak + 1 : 0; maxLossStreak = Math.max(maxLossStreak, streak); }
  const months = from && to ? (to - from) / (30.44 * 86400) : null;
  const byMarket = {};
  for (const x of t) {
    const m = (byMarket[x.market] ||= { market: x.market, n: 0, wins: 0, R: 0 });
    m.n++; m.R += x.R; if (x.R > 0) m.wins++;
  }
  return {
    trades: n,
    winRate: n ? (wins.length / n) * 100 : 0,
    tp1Rate: n ? (t.filter((x) => x.tp1Hit).length / n) * 100 : 0,
    tp2Rate: n ? (t.filter((x) => x.tp2Hit).length / n) * 100 : 0,
    avgR: n ? t.reduce((a, x) => a + x.R, 0) / n : 0,
    totalR: t.reduce((a, x) => a + x.R, 0),
    profitFactor: gl ? gw / gl : (gw ? Infinity : 0),
    returnPct: pf.finalEquity - 100,
    maxDD,
    maxLossStreak,
    perMonth: months ? n / months : null,
    skippedBusy: pf.skippedBusy,
    skippedFull: pf.skippedFull,
    byMarket: Object.values(byMarket).sort((a, b) => b.R - a.R),
  };
}
