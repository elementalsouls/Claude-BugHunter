// Indicateurs techniques. Chaque fonction renvoie un tableau de même longueur
// que l'entrée, avec `NaN` tant que la période de chauffe n'est pas atteinte.

export function sma(values, period) {
  const out = new Array(values.length).fill(NaN);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

export function ema(values, period) {
  const out = new Array(values.length).fill(NaN);
  const k = 2 / (period + 1);
  let prev = NaN;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (Number.isNaN(v)) continue;
    if (Number.isNaN(prev)) {
      if (i >= period - 1 && !Number.isNaN(values[i - period + 1])) {
        // amorçage par la SMA des `period` premières valeurs valides
        let s = 0;
        for (let j = i - period + 1; j <= i; j++) s += values[j];
        prev = s / period;
        out[i] = prev;
      }
      continue;
    }
    prev = v * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

// RSI de Wilder
export function rsi(values, period) {
  const out = new Array(values.length).fill(NaN);
  if (values.length <= period) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = values[i] - values[i - 1];
    if (d >= 0) gain += d; else loss -= d;
  }
  gain /= period;
  loss /= period;
  out[period] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  for (let i = period + 1; i < values.length; i++) {
    const d = values[i] - values[i - 1];
    gain = (gain * (period - 1) + Math.max(d, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-d, 0)) / period;
    out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  }
  return out;
}

export function stdev(values, period) {
  const out = new Array(values.length).fill(NaN);
  const m = sma(values, period);
  for (let i = period - 1; i < values.length; i++) {
    let s = 0;
    for (let j = i - period + 1; j <= i; j++) s += (values[j] - m[i]) ** 2;
    out[i] = Math.sqrt(s / period);
  }
  return out;
}

export function bollinger(values, period, k) {
  const mid = sma(values, period);
  const sd = stdev(values, period);
  return {
    mid,
    upper: mid.map((m, i) => m + k * sd[i]),
    lower: mid.map((m, i) => m - k * sd[i]),
  };
}

// Plus haut / plus bas des `period` barres PRÉCÉDENTES (barre courante exclue).
export function highestPrev(values, period) {
  const out = new Array(values.length).fill(NaN);
  for (let i = period; i < values.length; i++) {
    let h = -Infinity;
    for (let j = i - period; j < i; j++) h = Math.max(h, values[j]);
    out[i] = h;
  }
  return out;
}

export function lowestPrev(values, period) {
  const out = new Array(values.length).fill(NaN);
  for (let i = period; i < values.length; i++) {
    let l = Infinity;
    for (let j = i - period; j < i; j++) l = Math.min(l, values[j]);
    out[i] = l;
  }
  return out;
}

export function macd(values, fast, slow, signal) {
  const f = ema(values, fast);
  const s = ema(values, slow);
  const line = f.map((v, i) => v - s[i]);
  const sig = ema(line, signal);
  return { line, signal: sig, hist: line.map((v, i) => v - sig[i]) };
}

// ---------------------------------------------------------------------------
// Indicateurs supplémentaires utilisés par le moteur de signaux.
// Ils prennent un tableau de bougies { time, open, high, low, close, volume }.

// Average True Range (lissage de Wilder)
export function atr(candles, period = 14) {
  const out = new Array(candles.length).fill(NaN);
  if (candles.length <= period) return out;
  const tr = (i) => {
    const c = candles[i];
    const pc = candles[i - 1].close;
    return Math.max(c.high - c.low, Math.abs(c.high - pc), Math.abs(c.low - pc));
  };
  let a = 0;
  for (let i = 1; i <= period; i++) a += tr(i);
  a /= period;
  out[period] = a;
  for (let i = period + 1; i < candles.length; i++) {
    a = (a * (period - 1) + tr(i)) / period;
    out[i] = a;
  }
  return out;
}

// Stochastique %K / %D
export function stochastic(candles, period = 14, smoothD = 3) {
  const k = new Array(candles.length).fill(NaN);
  for (let i = period - 1; i < candles.length; i++) {
    let h = -Infinity;
    let l = Infinity;
    for (let j = i - period + 1; j <= i; j++) {
      h = Math.max(h, candles[j].high);
      l = Math.min(l, candles[j].low);
    }
    k[i] = h === l ? 50 : ((candles[i].close - l) / (h - l)) * 100;
  }
  return { k, d: sma(k.map((v) => (Number.isNaN(v) ? 0 : v)), smoothD).map((v, i) => (i < period + smoothD - 2 ? NaN : v)) };
}

// ADX avec +DI / -DI (Wilder)
export function adx(candles, period = 14) {
  const n = candles.length;
  const out = { adx: new Array(n).fill(NaN), plusDI: new Array(n).fill(NaN), minusDI: new Array(n).fill(NaN) };
  if (n <= period * 2) return out;
  let trS = 0, pS = 0, mS = 0;
  const dx = new Array(n).fill(NaN);
  for (let i = 1; i < n; i++) {
    const c = candles[i], p = candles[i - 1];
    const up = c.high - p.high;
    const down = p.low - c.low;
    const pDM = up > down && up > 0 ? up : 0;
    const mDM = down > up && down > 0 ? down : 0;
    const tr = Math.max(c.high - c.low, Math.abs(c.high - p.close), Math.abs(c.low - p.close));
    if (i <= period) {
      trS += tr; pS += pDM; mS += mDM;
      if (i < period) continue;
    } else {
      trS = trS - trS / period + tr;
      pS = pS - pS / period + pDM;
      mS = mS - mS / period + mDM;
    }
    const pdi = trS ? (100 * pS) / trS : 0;
    const mdi = trS ? (100 * mS) / trS : 0;
    out.plusDI[i] = pdi;
    out.minusDI[i] = mdi;
    dx[i] = pdi + mdi ? (100 * Math.abs(pdi - mdi)) / (pdi + mdi) : 0;
  }
  let a = 0;
  for (let i = period; i < n; i++) {
    if (i < period * 2) { a += dx[i]; if (i === period * 2 - 1) { a /= period; out.adx[i] = a; } continue; }
    a = (a * (period - 1) + dx[i]) / period;
    out.adx[i] = a;
  }
  return out;
}

// Commodity Channel Index
export function cci(candles, period = 20) {
  const tp = candles.map((c) => (c.high + c.low + c.close) / 3);
  const m = sma(tp, period);
  const out = new Array(candles.length).fill(NaN);
  for (let i = period - 1; i < candles.length; i++) {
    let md = 0;
    for (let j = i - period + 1; j <= i; j++) md += Math.abs(tp[j] - m[i]);
    md /= period;
    out[i] = md ? (tp[i] - m[i]) / (0.015 * md) : 0;
  }
  return out;
}

// Williams %R
export function williamsR(candles, period = 14) {
  const out = new Array(candles.length).fill(NaN);
  for (let i = period - 1; i < candles.length; i++) {
    let h = -Infinity, l = Infinity;
    for (let j = i - period + 1; j <= i; j++) { h = Math.max(h, candles[j].high); l = Math.min(l, candles[j].low); }
    out[i] = h === l ? -50 : ((h - candles[i].close) / (h - l)) * -100;
  }
  return out;
}

// Momentum (rate of change en %)
export function roc(values, period = 10) {
  return values.map((v, i) => (i < period ? NaN : ((v - values[i - period]) / values[i - period]) * 100));
}

// Points pivots classiques à partir de la bougie précédente
export function pivots(prev) {
  const p = (prev.high + prev.low + prev.close) / 3;
  return {
    p,
    r1: 2 * p - prev.low,
    s1: 2 * p - prev.high,
    r2: p + (prev.high - prev.low),
    s2: p - (prev.high - prev.low),
  };
}

export const last = (arr) => {
  for (let i = arr.length - 1; i >= 0; i--) if (!Number.isNaN(arr[i])) return arr[i];
  return NaN;
};
