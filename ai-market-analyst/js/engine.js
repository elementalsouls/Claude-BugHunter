// Moteur de décision : un ensemble de « votants » techniques pondérés, adapté au
// régime de marché, produit un score de -100 (vente forte) à +100 (achat fort),
// un niveau de confiance, et un plan de trade (entrée, stop, objectifs).
//
// Tout est causal : le score de la barre i n'utilise que les barres 0..i,
// ce qui permet de backtester exactement ce que l'application aurait affiché.

import {
  sma, ema, rsi, macd, bollinger, atr, stochastic, adx, cci, williamsR, roc, last,
} from './indicators.js';

export const SIGNAL_THRESHOLD = 25;

/** Calcule une fois toutes les séries d'indicateurs d'un historique. */
export function computeSeries(candles) {
  const close = candles.map((c) => c.close);
  const vol = candles.map((c) => c.volume || 0);
  const bb = bollinger(close, 20, 2);
  const m = macd(close, 12, 26, 9);
  const st = stochastic(candles, 14, 3);
  const dmi = adx(candles, 14);
  const a = atr(candles, 14);
  return {
    candles,
    close,
    ema9: ema(close, 9),
    ema20: ema(close, 20),
    ema50: ema(close, 50),
    ema200: ema(close, 200),
    sma50: sma(close, 50),
    rsi: rsi(close, 14),
    macd: m.line,
    macdSignal: m.signal,
    macdHist: m.hist,
    bbUpper: bb.upper,
    bbMid: bb.mid,
    bbLower: bb.lower,
    stochK: st.k,
    stochD: st.d,
    adx: dmi.adx,
    plusDI: dmi.plusDI,
    minusDI: dmi.minusDI,
    cci: cci(candles, 20),
    willR: williamsR(candles, 14),
    roc: roc(close, 10),
    atr: a,
    volSma: sma(vol, 20),
    swings: findSwings(candles, 3),
  };
}

/** Sommets / creux fractals. `confirmedAt` = index où le point devient connu. */
export function findSwings(candles, k = 3) {
  const out = [];
  for (let i = k; i < candles.length - k; i++) {
    let hi = true;
    let lo = true;
    for (let j = i - k; j <= i + k; j++) {
      if (j === i) continue;
      if (candles[j].high >= candles[i].high) hi = false;
      if (candles[j].low <= candles[i].low) lo = false;
    }
    if (hi) out.push({ index: i, confirmedAt: i + k, price: candles[i].high, kind: 'high' });
    if (lo) out.push({ index: i, confirmedAt: i + k, price: candles[i].low, kind: 'low' });
  }
  return out;
}

/** Regroupe les points pivots connus à l'index i en niveaux de support / résistance. */
export function levelsAt(series, i, maxLevels = 4) {
  const price = series.close[i];
  const tol = (Number.isFinite(series.atr[i]) ? series.atr[i] : price * 0.005) * 0.6;
  const pts = series.swings.filter((s) => s.confirmedAt <= i && s.index >= i - 300);
  const clusters = [];
  for (const p of pts.sort((x, y) => x.price - y.price)) {
    const c = clusters[clusters.length - 1];
    if (c && p.price - c.max <= tol) {
      c.max = p.price;
      c.sum += p.price;
      c.n += 1;
      c.lastIndex = Math.max(c.lastIndex, p.index);
    } else {
      clusters.push({ min: p.price, max: p.price, sum: p.price, n: 1, lastIndex: p.index });
    }
  }
  const lv = clusters.map((c) => ({ price: c.sum / c.n, touches: c.n, lastIndex: c.lastIndex }));
  const supports = lv.filter((l) => l.price < price).sort((a, b) => b.price - a.price).slice(0, maxLevels);
  const resistances = lv.filter((l) => l.price > price).sort((a, b) => a.price - b.price).slice(0, maxLevels);
  return { supports, resistances };
}

/** Figures de chandeliers japonais sur la (les) dernière(s) bougie(s) à l'index i. */
export function patternsAt(candles, i) {
  const out = [];
  if (i < 2) return out;
  const c = candles[i];
  const p = candles[i - 1];
  const pp = candles[i - 2];
  const body = (x) => Math.abs(x.close - x.open);
  const range = (x) => x.high - x.low || 1e-12;
  const bull = (x) => x.close > x.open;
  const bear = (x) => x.close < x.open;
  const upper = (x) => x.high - Math.max(x.open, x.close);
  const lower = (x) => Math.min(x.open, x.close) - x.low;

  if (bear(p) && bull(c) && c.close >= p.open && c.open <= p.close && body(c) > body(p)) {
    out.push({ name: 'Avalement haussier', bias: 1, weight: 1 });
  }
  if (bull(p) && bear(c) && c.close <= p.open && c.open >= p.close && body(c) > body(p)) {
    out.push({ name: 'Avalement baissier', bias: -1, weight: 1 });
  }
  if (lower(c) >= 2 * body(c) && upper(c) <= body(c) * 0.6 && body(c) / range(c) > 0.08) {
    out.push({ name: 'Marteau', bias: 1, weight: 0.7 });
  }
  if (upper(c) >= 2 * body(c) && lower(c) <= body(c) * 0.6 && body(c) / range(c) > 0.08) {
    out.push({ name: 'Étoile filante', bias: -1, weight: 0.7 });
  }
  if (body(c) / range(c) < 0.1) out.push({ name: 'Doji (indécision)', bias: 0, weight: 0 });
  if (bear(pp) && body(p) / range(p) < 0.3 && bull(c) && c.close > (pp.open + pp.close) / 2) {
    out.push({ name: 'Étoile du matin', bias: 1, weight: 1.2 });
  }
  if (bull(pp) && body(p) / range(p) < 0.3 && bear(c) && c.close < (pp.open + pp.close) / 2) {
    out.push({ name: 'Étoile du soir', bias: -1, weight: 1.2 });
  }
  if (c.high < p.high && c.low > p.low) out.push({ name: 'Inside bar (compression)', bias: 0, weight: 0 });
  if ([pp, p, c].every(bull) && c.close > p.close && p.close > pp.close) {
    out.push({ name: 'Trois soldats blancs', bias: 1, weight: 0.8 });
  }
  if ([pp, p, c].every(bear) && c.close < p.close && p.close < pp.close) {
    out.push({ name: 'Trois corbeaux noirs', bias: -1, weight: 0.8 });
  }
  return out;
}

/** Régime de marché : tendance, range, ou forte volatilité. */
export function regimeAt(s, i) {
  const a = s.adx[i];
  const atrPct = s.atr[i] / s.close[i];
  // percentile de volatilité sur 100 barres
  let below = 0;
  let n = 0;
  for (let j = Math.max(15, i - 100); j <= i; j++) {
    const v = s.atr[j] / s.close[j];
    if (Number.isFinite(v)) { n++; if (v <= atrPct) below++; }
  }
  const volPct = n ? below / n : 0.5;
  let kind = 'range';
  if (a >= 25) kind = s.plusDI[i] >= s.minusDI[i] ? 'trend_up' : 'trend_down';
  else if (a >= 20) kind = 'transition';
  if (volPct > 0.9) kind = kind.startsWith('trend') ? kind : 'volatile';
  const labels = {
    trend_up: 'Tendance haussière',
    trend_down: 'Tendance baissière',
    range: 'Range (sans tendance)',
    transition: 'Transition',
    volatile: 'Volatilité extrême',
  };
  return { kind, label: labels[kind], adx: a, volPercentile: volPct };
}

const clamp = (v, lo = -1, hi = 1) => Math.max(lo, Math.min(hi, v));
const fin = (...v) => v.every(Number.isFinite);

/**
 * Score à l'index i. Renvoie les votes détaillés, le score, la confiance,
 * la décision et un plan de trade.
 */
export function scoreAt(s, i) {
  const c = s.candles[i];
  const price = s.close[i];
  const regime = regimeAt(s, i);
  const votes = [];
  const vote = (group, name, value, weight, why) => votes.push({ group, name, value: clamp(value), weight, why });

  // --- Tendance (moyennes mobiles) -----------------------------------------
  if (fin(s.ema20[i], s.ema50[i])) {
    vote('trend', 'EMA 20 / 50', s.ema20[i] > s.ema50[i] ? 1 : -1, 1.2,
      s.ema20[i] > s.ema50[i] ? 'EMA 20 au-dessus de l\'EMA 50' : 'EMA 20 sous l\'EMA 50');
  }
  if (fin(s.ema50[i], s.ema200[i])) {
    vote('trend', 'EMA 50 / 200', s.ema50[i] > s.ema200[i] ? 1 : -1, 1.0,
      s.ema50[i] > s.ema200[i] ? 'Structure de fond haussière (golden cross)' : 'Structure de fond baissière (death cross)');
  }
  if (fin(s.ema200[i])) {
    vote('trend', 'Prix / EMA 200', price > s.ema200[i] ? 1 : -1, 0.8,
      price > s.ema200[i] ? 'Prix au-dessus de l\'EMA 200' : 'Prix sous l\'EMA 200');
  }
  if (fin(s.ema9[i], s.ema20[i])) {
    vote('trend', 'EMA 9 / 20', s.ema9[i] > s.ema20[i] ? 1 : -1, 0.6, 'Momentum court terme');
  }
  if (fin(s.adx[i])) {
    const dir = s.plusDI[i] > s.minusDI[i] ? 1 : -1;
    const strength = clamp((s.adx[i] - 15) / 25, 0, 1);
    vote('trend', 'ADX / DMI', dir * strength, 1.0,
      `ADX ${s.adx[i].toFixed(0)} : ${dir > 0 ? '+DI' : '-DI'} domine${strength < 0.3 ? ' (tendance faible)' : ''}`);
  }

  // --- Momentum -------------------------------------------------------------
  if (fin(s.macdHist[i], s.macdHist[i - 1])) {
    const crossUp = s.macd[i] > s.macdSignal[i] && s.macd[i - 1] <= s.macdSignal[i - 1];
    const crossDn = s.macd[i] < s.macdSignal[i] && s.macd[i - 1] >= s.macdSignal[i - 1];
    let v = s.macdHist[i] > 0 ? 0.6 : -0.6;
    if (s.macdHist[i] > s.macdHist[i - 1]) v += 0.3; else v -= 0.3;
    if (crossUp) v = 1;
    if (crossDn) v = -1;
    vote('momentum', 'MACD', v, 1.2, crossUp ? 'Croisement haussier du MACD' : crossDn ? 'Croisement baissier du MACD'
      : `Histogramme MACD ${s.macdHist[i] > 0 ? 'positif' : 'négatif'}, ${s.macdHist[i] > s.macdHist[i - 1] ? 'en hausse' : 'en baisse'}`);
  }
  if (fin(s.roc[i])) {
    const scale = s.atr[i] / price * 100 * 3 || 1;
    vote('momentum', 'ROC 10', s.roc[i] / scale, 0.6, `Variation sur 10 barres : ${s.roc[i].toFixed(2)} %`);
  }
  if (fin(s.rsi[i])) {
    // en tendance, RSI > 50 confirme ; en range, on joue les extrêmes (oscillateurs)
    vote('momentum', 'RSI tendance', (s.rsi[i] - 50) / 20, 0.8, `RSI ${s.rsi[i].toFixed(1)}`);
  }

  // --- Oscillateurs (retour à la moyenne) -------------------------------------
  if (fin(s.rsi[i])) {
    let v = 0;
    if (s.rsi[i] < 30) v = 1; else if (s.rsi[i] > 70) v = -1;
    vote('oscillator', 'RSI extrêmes', v, 1.0,
      v > 0 ? 'RSI en survente (< 30)' : v < 0 ? 'RSI en surachat (> 70)' : 'RSI neutre');
  }
  if (fin(s.stochK[i], s.stochD[i])) {
    let v = 0;
    if (s.stochK[i] < 20 && s.stochK[i] > s.stochD[i]) v = 1;
    else if (s.stochK[i] > 80 && s.stochK[i] < s.stochD[i]) v = -1;
    else if (s.stochK[i] < 20) v = 0.5;
    else if (s.stochK[i] > 80) v = -0.5;
    vote('oscillator', 'Stochastique', v, 0.8, `%K ${s.stochK[i].toFixed(0)} / %D ${s.stochD[i].toFixed(0)}`);
  }
  if (fin(s.bbUpper[i], s.bbLower[i])) {
    const pb = (price - s.bbLower[i]) / (s.bbUpper[i] - s.bbLower[i] || 1);
    vote('oscillator', 'Bollinger %B', (0.5 - pb) * 2, 0.8, `%B = ${pb.toFixed(2)}${pb > 1 ? ' (au-dessus de la bande haute)' : pb < 0 ? ' (sous la bande basse)' : ''}`);
  }
  if (fin(s.cci[i])) vote('oscillator', 'CCI 20', -s.cci[i] / 200, 0.5, `CCI ${s.cci[i].toFixed(0)}`);
  if (fin(s.willR[i])) vote('oscillator', 'Williams %R', s.willR[i] < -80 ? 1 : s.willR[i] > -20 ? -1 : 0, 0.5, `%R ${s.willR[i].toFixed(0)}`);

  // --- Structure : supports / résistances et figures --------------------------
  const levels = levelsAt(s, i);
  const a = Number.isFinite(s.atr[i]) ? s.atr[i] : price * 0.01;
  const ns = levels.supports[0];
  const nr = levels.resistances[0];
  if (ns && price - ns.price < a * 0.8) vote('structure', 'Support proche', 0.7, 1.0, `Prix sur un support (${ns.touches} contacts)`);
  if (nr && nr.price - price < a * 0.8) vote('structure', 'Résistance proche', -0.7, 1.0, `Prix sous une résistance (${nr.touches} contacts)`);
  // cassure : clôture au-delà d'une résistance de la barre précédente
  if (i > 0) {
    const prevLv = levelsAt(s, i - 1);
    const r0 = prevLv.resistances[0];
    const s0 = prevLv.supports[0];
    const volOk = !(s.volSma[i] > 0) || (c.volume || 0) > s.volSma[i];
    if (r0 && price > r0.price && s.close[i - 1] <= r0.price) vote('structure', 'Cassure', volOk ? 1 : 0.6, 1.3, `Cassure de résistance${volOk ? ' avec volume' : ''}`);
    if (s0 && price < s0.price && s.close[i - 1] >= s0.price) vote('structure', 'Cassure', volOk ? -1 : -0.6, 1.3, `Cassure de support${volOk ? ' avec volume' : ''}`);
  }
  const patterns = patternsAt(s.candles, i);
  for (const p of patterns) if (p.bias) vote('structure', p.name, p.bias, p.weight, `Figure : ${p.name}`);

  // --- Agrégation adaptée au régime ---------------------------------------------
  const groupWeights = {
    trend_up: { trend: 0.45, momentum: 0.3, oscillator: 0.1, structure: 0.15 },
    trend_down: { trend: 0.45, momentum: 0.3, oscillator: 0.1, structure: 0.15 },
    range: { trend: 0.15, momentum: 0.2, oscillator: 0.4, structure: 0.25 },
    transition: { trend: 0.3, momentum: 0.3, oscillator: 0.2, structure: 0.2 },
    volatile: { trend: 0.25, momentum: 0.25, oscillator: 0.2, structure: 0.3 },
  }[regime.kind];
  const groups = {};
  for (const g of Object.keys(groupWeights)) {
    const vs = votes.filter((v) => v.group === g);
    const w = vs.reduce((t, v) => t + v.weight, 0);
    groups[g] = w ? vs.reduce((t, v) => t + v.value * v.weight, 0) / w : 0;
  }
  let score = 0;
  for (const [g, w] of Object.entries(groupWeights)) score += groups[g] * w;
  score = Math.round(clamp(score) * 100);

  // Confiance : intensité du score x accord entre groupes x pénalité de volatilité
  const signs = Object.values(groups).filter((g) => Math.abs(g) > 0.1).map(Math.sign);
  const agree = signs.length ? Math.abs(signs.reduce((t, x) => t + x, 0)) / signs.length : 0;
  let confidence = Math.min(1, Math.abs(score) / 60) * (0.55 + 0.45 * agree);
  if (regime.kind === 'volatile') confidence *= 0.8;
  confidence = Math.round(confidence * 100);

  const decision = score >= SIGNAL_THRESHOLD ? 'BUY' : score <= -SIGNAL_THRESHOLD ? 'SELL' : 'NEUTRAL';
  const plan = decision === 'NEUTRAL' ? null : tradePlan(decision, price, a, levels);

  return {
    index: i,
    time: c.time,
    price,
    score,
    confidence,
    decision,
    rating: ratingLabel(score),
    regime,
    groups,
    votes,
    levels,
    patterns,
    plan,
    snapshot: {
      rsi: s.rsi[i], macdHist: s.macdHist[i], adx: s.adx[i], stochK: s.stochK[i], cci: s.cci[i],
      atr: s.atr[i], atrPct: (s.atr[i] / price) * 100, ema20: s.ema20[i], ema50: s.ema50[i], ema200: s.ema200[i],
      bbUpper: s.bbUpper[i], bbLower: s.bbLower[i],
    },
  };
}

export function ratingLabel(score) {
  if (score >= 55) return 'Achat fort';
  if (score >= SIGNAL_THRESHOLD) return 'Achat';
  if (score <= -55) return 'Vente forte';
  if (score <= -SIGNAL_THRESHOLD) return 'Vente';
  return 'Neutre';
}

/** Stop au-delà de la structure (et au moins 1,2 ATR), objectifs à 1,5 R et 3 R. */
export function tradePlan(decision, entry, a, levels) {
  const dir = decision === 'BUY' ? 1 : -1;
  let stop = entry - dir * 1.5 * a;
  const guard = dir > 0 ? levels.supports[0] : levels.resistances[0];
  if (guard) {
    const beyond = guard.price - dir * 0.3 * a;
    const dist = Math.abs(entry - beyond);
    if (dist >= 1.2 * a && dist <= 3 * a) stop = beyond;
  }
  const risk = Math.abs(entry - stop);
  const tp1 = entry + dir * 1.5 * risk;
  let tp2 = entry + dir * 3 * risk;
  const obstacle = dir > 0 ? levels.resistances.find((l) => l.price > tp1) : levels.supports.find((l) => l.price < tp1);
  if (obstacle && Math.abs(obstacle.price - entry) < Math.abs(tp2 - entry)) tp2 = obstacle.price - dir * 0.1 * a;
  if ((tp2 - tp1) * dir < 0) tp2 = tp1; // l'objectif 2 n'est jamais plus proche que l'objectif 1
  return {
    side: decision === 'BUY' ? 'long' : 'short',
    entry,
    stop,
    tp1,
    tp2,
    risk,
    rr1: Math.abs(tp1 - entry) / risk,
    rr2: Math.abs(tp2 - entry) / risk,
  };
}

/** Analyse complète de la dernière bougie. */
export function analyze(candles) {
  if (!candles || candles.length < 60) throw new Error('Historique trop court pour l\'analyse (60 bougies minimum).');
  const s = computeSeries(candles);
  const res = scoreAt(s, candles.length - 1);
  res.series = s;
  res.reasons = topReasons(res);
  return res;
}

export function topReasons(res, n = 6) {
  const dir = Math.sign(res.score) || 1;
  return res.votes
    .map((v) => ({ ...v, impact: v.value * v.weight * dir }))
    .sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact))
    .slice(0, n)
    .map((v) => ({ text: v.why, supports: v.value * dir > 0, name: v.name }));
}

/** Synthèse multi-unités de temps : moyenne pondérée vers les unités longues. */
export function multiTimeframe(byTf) {
  const w = { '1m': 0.05, '15m': 0.15, '1h': 0.25, '4h': 0.3, '1d': 0.3 };
  let sum = 0;
  let tw = 0;
  for (const [tf, r] of Object.entries(byTf)) {
    if (!r) continue;
    sum += r.score * (w[tf] ?? 0.25);
    tw += w[tf] ?? 0.25;
  }
  const score = tw ? Math.round(sum / tw) : 0;
  const decisions = Object.values(byTf).filter(Boolean).map((r) => r.decision);
  const aligned = decisions.length > 1 && decisions.every((d) => d === decisions[0] && d !== 'NEUTRAL');
  return { score, rating: ratingLabel(score), aligned };
}

/**
 * Backtest des signaux : entrée à l'ouverture de la barre suivante le signal,
 * sortie au stop, à l'objectif choisi (tp1 ou tp2) ou au signal opposé.
 * Résultats en multiples de R (risque initial), frais en % aller-retour.
 */
export function backtestSignals(candles, { target = 'tp2', minConfidence = 40, feePct = 0.05, warmup = 210 } = {}) {
  const s = computeSeries(candles);
  const trades = [];
  let pos = null;
  let pending = null;
  for (let i = Math.min(warmup, candles.length - 2); i < candles.length; i++) {
    const c = candles[i];
    if (pending && !pos) {
      const entry = c.open;
      const shift = entry - pending.plan.entry;
      pos = { ...pending.plan, entry, stop: pending.plan.stop + shift, tp: pending.plan[target] + shift, openIndex: i, openTime: c.time, score: pending.score };
      pos.risk = Math.abs(pos.entry - pos.stop);
      pending = null;
    }
    if (pos) {
      const long = pos.side === 'long';
      const hitStop = long ? c.low <= pos.stop : c.high >= pos.stop;
      const hitTp = long ? c.high >= pos.tp : c.low <= pos.tp;
      let exit = null;
      let reason = '';
      if (hitStop) { exit = long ? Math.min(c.open, pos.stop) : Math.max(c.open, pos.stop); reason = 'Stop'; } // le stop l'emporte si les deux sont touchés
      else if (hitTp) { exit = pos.tp; reason = 'Objectif'; }
      if (exit === null && i > pos.openIndex) {
        const r = scoreAt(s, i);
        if ((long && r.decision === 'SELL') || (!long && r.decision === 'BUY')) { exit = c.close; reason = 'Signal opposé'; }
      }
      if (exit !== null) {
        const gross = long ? exit - pos.entry : pos.entry - exit;
        const fees = (pos.entry * feePct) / 100;
        trades.push({
          side: pos.side, openTime: pos.openTime, closeTime: c.time, entry: pos.entry, exit, reason,
          r: (gross - fees) / pos.risk, pct: ((gross - fees) / pos.entry) * 100, score: pos.score,
        });
        pos = null;
      }
      continue;
    }
    if (i >= candles.length - 1) break;
    const r = scoreAt(s, i);
    if (r.plan && r.confidence >= minConfidence) pending = r;
  }
  return { trades, stats: tradeStats(trades) };
}

export function tradeStats(trades) {
  const n = trades.length;
  const wins = trades.filter((t) => t.r > 0);
  const gw = wins.reduce((t, x) => t + x.r, 0);
  const gl = trades.filter((t) => t.r <= 0).reduce((t, x) => t - x.r, 0);
  let eq = 0;
  let peak = 0;
  let maxDD = 0;
  const equity = [];
  for (const t of trades) {
    eq += t.r;
    peak = Math.max(peak, eq);
    maxDD = Math.max(maxDD, peak - eq);
    equity.push({ time: t.closeTime, value: eq });
  }
  return {
    trades: n,
    winRate: n ? wins.length / n : 0,
    totalR: eq,
    avgR: n ? eq / n : 0,
    profitFactor: gl ? gw / gl : gw > 0 ? Infinity : 0,
    maxDrawdownR: maxDD,
    equity,
  };
}

export { last };
