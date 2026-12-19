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
