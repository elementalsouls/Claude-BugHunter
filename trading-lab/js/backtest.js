// Moteur de backtest — fonctions pures, sans DOM, testables avec `node --test`.
//
// Règles anti-biais :
//  * le signal est calculé à la CLÔTURE de la barre i et exécuté à l'OUVERTURE
//    de la barre i+1 (pas de regard vers le futur) ;
//  * frais et slippage appliqués à chaque entrée et sortie ;
//  * stop-loss / take-profit testés sur le plus haut / plus bas de la barre ;
//    si les deux sont touchés dans la même barre, on suppose le pire (stop).

import { sma, ema, rsi, bollinger, highestPrev, lowestPrev, macd } from './indicators.js';

// ---------------------------------------------------------------- stratégies

export const STRATEGIES = {
  buyhold: {
    label: 'Achat et conservation (référence)',
    params: {},
    signals(c) { return c.map(() => 1); },
  },
  maCross: {
    label: 'Croisement de moyennes mobiles',
    params: {
      type: { label: 'Type', default: 'ema', options: ['sma', 'ema'] },
      fast: { label: 'Rapide', default: 20, min: 2, max: 200, step: 1 },
      slow: { label: 'Lente', default: 50, min: 5, max: 400, step: 1 },
    },
    signals(c, p, allowShort) {
      const close = c.map((x) => x.c);
      const f = (p.type === 'sma' ? sma : ema)(close, p.fast);
      const s = (p.type === 'sma' ? sma : ema)(close, p.slow);
      return close.map((_, i) => {
        if (Number.isNaN(f[i]) || Number.isNaN(s[i])) return 0;
        if (f[i] > s[i]) return 1;
        return allowShort ? -1 : 0;
      });
    },
  },
  rsiReversion: {
    label: 'RSI — retour à la moyenne',
    params: {
      period: { label: 'Période', default: 14, min: 2, max: 50, step: 1 },
      oversold: { label: 'Survente', default: 30, min: 5, max: 50, step: 1 },
      overbought: { label: 'Surachat', default: 70, min: 50, max: 95, step: 1 },
    },
    signals(c, p, allowShort) {
      const r = rsi(c.map((x) => x.c), p.period);
      const out = [];
      let pos = 0;
      for (let i = 0; i < c.length; i++) {
        const v = r[i];
        if (!Number.isNaN(v)) {
          if (pos === 0 && v < p.oversold) pos = 1;
          else if (pos === 0 && allowShort && v > p.overbought) pos = -1;
          else if (pos === 1 && v > p.overbought) pos = allowShort ? -1 : 0;
          else if (pos === -1 && v < p.oversold) pos = 1;
        }
        out.push(pos);
      }
      return out;
    },
  },
  bollinger: {
    label: 'Bandes de Bollinger — retour à la moyenne',
    params: {
      period: { label: 'Période', default: 20, min: 5, max: 100, step: 1 },
      k: { label: 'Écarts-types', default: 2, min: 1, max: 4, step: 0.1 },
    },
    signals(c, p, allowShort) {
      const close = c.map((x) => x.c);
      const b = bollinger(close, p.period, p.k);
      const out = [];
      let pos = 0;
      for (let i = 0; i < c.length; i++) {
        if (!Number.isNaN(b.mid[i])) {
          const x = close[i];
          if (pos === 0 && x < b.lower[i]) pos = 1;
          else if (pos === 0 && allowShort && x > b.upper[i]) pos = -1;
          else if (pos === 1 && x >= b.mid[i]) pos = 0;
          else if (pos === -1 && x <= b.mid[i]) pos = 0;
        }
        out.push(pos);
      }
      return out;
    },
  },
  donchian: {
    label: 'Cassure de Donchian (suivi de tendance)',
    params: {
      entry: { label: 'Canal d\'entrée', default: 20, min: 5, max: 200, step: 1 },
      exit: { label: 'Canal de sortie', default: 10, min: 2, max: 100, step: 1 },
    },
    signals(c, p, allowShort) {
      const hi = highestPrev(c.map((x) => x.h), p.entry);
      const lo = lowestPrev(c.map((x) => x.l), p.entry);
      const xhi = highestPrev(c.map((x) => x.h), p.exit);
      const xlo = lowestPrev(c.map((x) => x.l), p.exit);
      const out = [];
      let pos = 0;
      for (let i = 0; i < c.length; i++) {
        const x = c[i].c;
        if (pos === 1 && x < xlo[i]) pos = 0;
        if (pos === -1 && x > xhi[i]) pos = 0;
        if (pos === 0 && x > hi[i]) pos = 1;
        else if (pos === 0 && allowShort && x < lo[i]) pos = -1;
        out.push(pos);
      }
      return out;
    },
  },
  macd: {
    label: 'MACD — croisement de la ligne de signal',
    params: {
      fast: { label: 'Rapide', default: 12, min: 2, max: 50, step: 1 },
      slow: { label: 'Lente', default: 26, min: 5, max: 100, step: 1 },
      signal: { label: 'Signal', default: 9, min: 2, max: 50, step: 1 },
    },
    signals(c, p, allowShort) {
      const m = macd(c.map((x) => x.c), p.fast, p.slow, p.signal);
      return c.map((_, i) => {
        if (Number.isNaN(m.signal[i])) return 0;
        if (m.line[i] > m.signal[i]) return 1;
        return allowShort ? -1 : 0;
      });
    },
  },
};

export function defaultParams(key) {
  const out = {};
  for (const [k, d] of Object.entries(STRATEGIES[key].params)) out[k] = d.default;
  return out;
}

export function computeSignals(candles, key, params, allowShort) {
  return STRATEGIES[key].signals(candles, params, allowShort);
}

// ---------------------------------------------------------------- simulation

export const DEFAULT_OPTIONS = {
  capital: 10000,
  feeBps: 5, // 0,05 % par exécution (ordre taker typique)
  slippageBps: 2,
  positionPct: 100, // % du capital engagé par position
  stopLossPct: 0, // 0 = désactivé
  takeProfitPct: 0,
  // Funding des perps : 'none', 'real' (taux historiques attachés aux bougies
  // dans `candle.f`, somme des taux horaires de la barre) ou 'fixed' (APR constant).
  fundingMode: 'none',
  fundingApr: 10, // % annuel, utilisé en mode 'fixed'
};

/**
 * Simule une liste de signaux (+1 long, -1 short, 0 neutre) sur des bougies
 * `{t, o, h, l, c}`. `start`/`end` permettent de ne simuler qu'une fenêtre
 * (les signaux restent calculés sur tout l'historique, pour la chauffe).
 */
export function simulate(candles, signals, opts = {}, start = 0, end = candles.length) {
  const o = { ...DEFAULT_OPTIONS, ...opts };
  const fee = o.feeBps / 1e4;
  const slip = o.slippageBps / 1e4;
  const frac = o.positionPct / 100;
  const fixedRate = o.fundingMode === 'fixed' ? o.fundingApr / 100 / barsPerYear(candles) : 0;
  let fundingPaid = 0; // > 0 : payé par la stratégie, < 0 : encaissé

  let cash = o.capital;
  let qty = 0; // quantité signée
  let entry = null; // { i, t, price, dir, equityBefore }
  let blockedDir = 0; // direction coupée par un stop/TP : pas de ré-entrée tant que le signal ne change pas
  let barsInMarket = 0;
  const trades = [];
  const equity = [];

  const fill = (side, price) => (side > 0 ? price * (1 + slip) : price * (1 - slip));

  const open = (i, dir, ref) => {
    const eq = cash; // à plat : equity = cash
    const px = fill(dir, ref);
    qty = (dir * eq * frac) / px;
    cash -= qty * px + Math.abs(qty) * px * fee;
    entry = { i, t: candles[i].t, price: px, dir, equityBefore: eq };
  };

  const close = (i, ref, reason) => {
    const dir = Math.sign(qty);
    const px = fill(-dir, ref);
    cash += qty * px - Math.abs(qty) * px * fee;
    const pnl = cash - entry.equityBefore;
    trades.push({
      dir: entry.dir,
      entryTime: entry.t,
      entryPrice: entry.price,
      exitTime: candles[i].t,
      exitPrice: px,
      bars: i - entry.i,
      pnl,
      returnPct: (pnl / entry.equityBefore) * 100,
      reason,
    });
    qty = 0;
    entry = null;
  };

  for (let i = start; i < end; i++) {
    const bar = candles[i];
    const want = i > start ? signals[i - 1] || 0 : 0;
    if (want !== blockedDir) blockedDir = 0;
    const target = blockedDir !== 0 ? 0 : want;
    const cur = Math.sign(qty);

    // 1) exécution à l'ouverture
    if (cur !== 0 && cur !== target) close(i, bar.o, 'signal');
    if (Math.sign(qty) === 0 && target !== 0) open(i, target, bar.o);

    // 2) stop-loss / take-profit intra-barre
    if (entry) {
      const d = entry.dir;
      const sl = o.stopLossPct > 0 ? entry.price * (1 - (d * o.stopLossPct) / 100) : null;
      const tp = o.takeProfitPct > 0 ? entry.price * (1 + (d * o.takeProfitPct) / 100) : null;
      const slHit = sl !== null && (d > 0 ? bar.l <= sl : bar.h >= sl);
      const tpHit = tp !== null && (d > 0 ? bar.h >= tp : bar.l <= tp);
      if (slHit) {
        // si l'ouverture a déjà franchi le stop (gap), on sort à l'ouverture
        const px = d > 0 ? Math.min(sl, bar.o) : Math.max(sl, bar.o);
        close(i, entry.i === i ? sl : px, 'stop-loss');
        blockedDir = d;
      } else if (tpHit) {
        const px = d > 0 ? Math.max(tp, entry.i === i ? tp : bar.o) : Math.min(tp, entry.i === i ? tp : bar.o);
        close(i, px, 'take-profit');
        blockedDir = d;
      }
    }

    // 3) funding : un long paie quand le taux est positif, un short encaisse.
    // Approximation : la position détenue à la clôture paie le funding de la barre.
    if (qty !== 0 && o.fundingMode !== 'none') {
      const rate = o.fundingMode === 'real' ? bar.f || 0 : fixedRate;
      const pay = qty * bar.c * rate;
      cash -= pay;
      fundingPaid += pay;
    }

    if (qty !== 0) barsInMarket++;
    equity.push({ t: bar.t, v: cash + qty * bar.c });
  }

  // clôture forcée en fin de période pour comptabiliser le dernier trade
  if (qty !== 0) {
    const last = end - 1;
    close(last, candles[last].c, 'fin de période');
    equity[equity.length - 1].v = cash;
  }

  return {
    equity,
    trades,
    metrics: {
      ...computeMetrics(equity, trades, candles, start, end, o.capital, barsInMarket),
      fundingPaid,
    },
  };
}

// ---------------------------------------------------------------- métriques

export function barsPerYear(candles) {
  if (candles.length < 2) return 365;
  const dts = [];
  for (let i = 1; i < Math.min(candles.length, 500); i++) dts.push(candles[i].t - candles[i - 1].t);
  dts.sort((a, b) => a - b);
  const dt = dts[Math.floor(dts.length / 2)];
  return (365 * 24 * 3600 * 1000) / dt; // marchés crypto : 24 h/24, 7 j/7
}

export function computeMetrics(equity, trades, candles, start, end, capital, barsInMarket) {
  const n = equity.length;
  const final = n ? equity[n - 1].v : capital;
  const rets = [];
  for (let i = 1; i < n; i++) rets.push(equity[i].v / equity[i - 1].v - 1);
  const mean = rets.reduce((a, b) => a + b, 0) / (rets.length || 1);
  const sd = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / (rets.length || 1));
  const downside = Math.sqrt(rets.reduce((a, b) => a + Math.min(b, 0) ** 2, 0) / (rets.length || 1));
  const ann = barsPerYear(candles);

  let peak = -Infinity;
  let maxDD = 0;
  for (const e of equity) {
    peak = Math.max(peak, e.v);
    maxDD = Math.min(maxDD, e.v / peak - 1);
  }

  const years = n > 1 ? (equity[n - 1].t - equity[0].t) / (365 * 24 * 3600 * 1000) : 0;
  const totalReturn = final / capital - 1;
  const cagr = years > 0 && final > 0 ? (final / capital) ** (1 / years) - 1 : NaN;
  const wins = trades.filter((t) => t.pnl > 0);
  const losses = trades.filter((t) => t.pnl <= 0);
  const grossWin = wins.reduce((a, t) => a + t.pnl, 0);
  const grossLoss = -losses.reduce((a, t) => a + t.pnl, 0);
  const bh = end - start > 0 ? candles[end - 1].c / candles[start].o - 1 : 0;

  return {
    finalEquity: final,
    totalReturn,
    cagr,
    maxDrawdown: maxDD,
    sharpe: sd > 0 ? (mean / sd) * Math.sqrt(ann) : 0,
    sortino: downside > 0 ? (mean / downside) * Math.sqrt(ann) : 0,
    calmar: maxDD < 0 && Number.isFinite(cagr) ? cagr / -maxDD : NaN,
    trades: trades.length,
    winRate: trades.length ? wins.length / trades.length : 0,
    profitFactor: grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? Infinity : 0,
    avgTradePct: trades.length ? trades.reduce((a, t) => a + t.returnPct, 0) / trades.length : 0,
    exposure: n ? barsInMarket / n : 0,
    buyHoldReturn: bh,
    years,
  };
}

export function drawdownSeries(equity) {
  let peak = -Infinity;
  return equity.map((e) => {
    peak = Math.max(peak, e.v);
    return { t: e.t, v: (e.v / peak - 1) * 100 };
  });
}

// ---------------------------------------------------------------- optimisation

function range(def, from, to, steps) {
  const lo = from ?? def.min;
  const hi = to ?? def.max;
  const out = [];
  for (let k = 0; k < steps; k++) {
    let v = lo + ((hi - lo) * k) / Math.max(steps - 1, 1);
    v = def.step >= 1 ? Math.round(v) : Math.round(v * 10) / 10;
    if (!out.includes(v)) out.push(v);
  }
  return out;
}

/**
 * Recherche en grille sur deux paramètres, classée par Sharpe IN-SAMPLE,
 * puis vérifiée OUT-OF-SAMPLE sur la fin de l'historique jamais vue.
 * C'est la colonne « hors échantillon » qui compte : un bon score in-sample
 * qui s'effondre ensuite = surapprentissage.
 */
export function optimize(candles, key, baseParams, options, allowShort, cfg) {
  const { p1, p2, steps = 8, trainPct = 70 } = cfg;
  const defs = STRATEGIES[key].params;
  const split = Math.floor((candles.length * trainPct) / 100);
  const v1 = range(defs[p1], cfg.p1From, cfg.p1To, steps);
  const v2 = p2 ? range(defs[p2], cfg.p2From, cfg.p2To, steps) : [null];
  const rows = [];
  for (const a of v1) {
    for (const b of v2) {
      const params = { ...baseParams, [p1]: a };
      if (p2) params[p2] = b;
      if (key === 'maCross' && params.fast >= params.slow) continue;
      if (key === 'macd' && params.fast >= params.slow) continue;
      const sig = computeSignals(candles, key, params, allowShort);
      const ins = simulate(candles, sig, options, 0, split).metrics;
      const oos = simulate(candles, sig, options, split, candles.length).metrics;
      rows.push({ params, ins, oos });
    }
  }
  rows.sort((x, y) => y.ins.sharpe - x.ins.sharpe);
  return { rows, split, splitTime: candles[split]?.t };
}

// ---------------------------------------------------------------- scanner

/**
 * Évalue une stratégie sur un actif pour le scanner automatique.
 * Avec `tune`, les deux premiers paramètres numériques sont optimisés en grille
 * sur la partie in-sample uniquement ; le score retenu est celui HORS échantillon.
 */
export function scanStrategy(candles, key, options, allowShort, { tune = true, steps = 5, trainPct = 70 } = {}) {
  const split = Math.floor((candles.length * trainPct) / 100);
  const numeric = Object.entries(STRATEGIES[key].params).filter(([, d]) => !d.options).map(([k]) => k);
  let params = defaultParams(key);
  let ins;
  let oos;
  if (tune && numeric.length) {
    const res = optimize(candles, key, params, options, allowShort, { p1: numeric[0], p2: numeric[1] || null, steps, trainPct });
    if (res.rows.length) ({ params, ins, oos } = res.rows[0]);
  }
  if (!ins) {
    const sig = computeSignals(candles, key, params, allowShort);
    ins = simulate(candles, sig, options, 0, split).metrics;
    oos = simulate(candles, sig, options, split, candles.length).metrics;
  }
  return { key, params, ins, oos };
}
