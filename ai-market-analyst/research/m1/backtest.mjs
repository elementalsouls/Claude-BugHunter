// Recherche d'une stratégie de scalping M1 sur 2 ans, sans biais du futur ni sur-ajustement :
//  - réglages choisis sur la 1re année (in-sample), puis jugés tels quels sur la 2e (out-of-sample) ;
//  - entrée à l'ouverture de la bougie suivant le signal, stop prioritaire si stop et objectif sont
//    touchés dans la même bougie, sortie à l'ouverture en cas de gap au-delà du stop ;
//  - coût aller-retour (spread Capital.com estimé) déduit de chaque trade.
// Usage : node backtest.mjs [dossier des CSV]   (CSV produits par download.sh)

import fs from 'node:fs';
import path from 'node:path';

const DIR = process.argv[2] || '.';
const SPLIT = Date.UTC(2025, 11, 1) / 1000; // 1er déc. 2025 : début de la 2e année
// Coût aller-retour estimé (spread Capital.com) : absolu (prix) ou en fraction du prix.
const MARKETS = {
  XAUUSD: { abs: 0.3 },
  EURUSD: { abs: 0.00007 },
  BTCUSDT: { pct: 0.0008 },
  ETHUSDT: { pct: 0.001 },
};

// ---------- Données ----------
function load(file) {
  const txt = fs.readFileSync(file, 'utf8');
  const rows = [];
  for (const line of txt.split('\n')) {
    const p = line.split(',');
    if (p.length < 5 || !/^\d/.test(p[0])) continue;
    let t = +p[0];
    if (t > 1e14) t /= 1e6; else if (t > 1e11) t /= 1e3; // µs (Binance 2025+), ms, ou s
    const o = +p[1], h = +p[2], l = +p[3], c = +p[4];
    if ([o, h, l, c].every(Number.isFinite) && h >= l) rows.push([Math.floor(t), o, h, l, c]);
  }
  rows.sort((a, b) => a[0] - b[0]);
  const n = rows.length;
  const d = { t: new Float64Array(n), o: new Float64Array(n), h: new Float64Array(n), l: new Float64Array(n), c: new Float64Array(n) };
  let k = 0;
  for (const r of rows) {
    if (k && r[0] === d.t[k - 1]) continue; // doublons
    d.t[k] = r[0]; d.o[k] = r[1]; d.h[k] = r[2]; d.l[k] = r[3]; d.c[k] = r[4]; k++;
  }
  for (const key of Object.keys(d)) d[key] = d[key].subarray(0, k);
  d.n = k;
  return d;
}

// ---------- Indicateurs (causaux) ----------
function ema(src, n) {
  const out = new Float64Array(src.length); const a = 2 / (n + 1);
  out[0] = src[0];
  for (let i = 1; i < src.length; i++) out[i] = out[i - 1] + a * (src[i] - out[i - 1]);
  return out;
}
function atr(d, n = 14) {
  const out = new Float64Array(d.n); let v = d.h[0] - d.l[0];
  for (let i = 0; i < d.n; i++) {
    const tr = i ? Math.max(d.h[i] - d.l[i], Math.abs(d.h[i] - d.c[i - 1]), Math.abs(d.l[i] - d.c[i - 1])) : d.h[i] - d.l[i];
    v = i ? v + (tr - v) / n : tr; out[i] = v;
  }
  return out;
}
function rsi(c, n) {
  const out = new Float64Array(c.length).fill(50); let up = 0, dn = 0;
  for (let i = 1; i < c.length; i++) {
    const ch = c[i] - c[i - 1];
    up += ((ch > 0 ? ch : 0) - up) / n; dn += ((ch < 0 ? -ch : 0) - dn) / n;
    out[i] = dn === 0 ? 100 : 100 - 100 / (1 + up / dn);
  }
  return out;
}
function bands(c, n = 20) {
  const mid = new Float64Array(c.length), sd = new Float64Array(c.length); let s = 0, s2 = 0;
  for (let i = 0; i < c.length; i++) {
    s += c[i]; s2 += c[i] * c[i];
    if (i >= n) { s -= c[i - n]; s2 -= c[i - n] * c[i - n]; }
    const m = Math.min(i + 1, n); const mu = s / m;
    mid[i] = mu; sd[i] = Math.sqrt(Math.max(0, s2 / m - mu * mu));
  }
  return { mid, sd };
}
// plus haut / plus bas des N bougies PRÉCÉDENTES (la bougie i exclue)
function donchian(d, n) {
  const hi = new Float64Array(d.n).fill(NaN), lo = new Float64Array(d.n).fill(NaN);
  const qh = [], ql = [];
  for (let i = 0; i < d.n; i++) {
    while (qh.length && qh[0] < i - n) qh.shift();
    while (ql.length && ql[0] < i - n) ql.shift();
    if (i >= n) { hi[i] = d.h[qh[0]]; lo[i] = d.l[ql[0]]; }
    while (qh.length && d.h[qh[qh.length - 1]] <= d.h[i]) qh.pop(); qh.push(i);
    while (ql.length && d.l[ql[ql.length - 1]] >= d.l[i]) ql.pop(); ql.push(i);
  }
  return { hi, lo };
}

// ---------- Moteur ----------
const hourOf = (t) => Math.floor((t % 86400) / 3600);
const minOfDay = (t) => Math.floor((t % 86400) / 60);

/**
 * signal(i) -> null | { side, stopDist, tpDist, maxBars, exit?(j, side) } ; décidé sur la bougie i close.
 */
function simulate(d, cost, signal, warm = 800) {
  const trades = [];
  let i = warm;
  while (i < d.n - 2) {
    const s = signal(i);
    if (!s || !(s.stopDist > 0)) { i++; continue; }
    const e = i + 1; const entry = d.o[e]; const side = s.side;
    const stop = entry - side * s.stopDist; const tp = s.tpDist ? entry + side * s.tpDist : NaN;
    let exit = NaN, j = e;
    for (; j < d.n; j++) {
      if (j > e && (side > 0 ? d.o[j] <= stop : d.o[j] >= stop)) { exit = d.o[j]; break; } // gap
      if (side > 0 ? d.l[j] <= stop : d.h[j] >= stop) { exit = stop; break; }
      if (tp === tp && (side > 0 ? d.h[j] >= tp : d.l[j] <= tp)) { exit = tp; break; }
      if ((s.exit && s.exit(j, side)) || j - e + 1 >= s.maxBars) { exit = d.c[j]; break; }
    }
    if (!(exit === exit)) break;
    const c = cost.abs ?? cost.pct * entry;
    trades.push({ t: d.t[e], R: (side * (exit - entry) - c) / s.stopDist, R0: (side * (exit - entry)) / s.stopDist });
    i = j; // pas de nouvelle position avant la sortie
  }
  return trades;
}

function stats(tr, key = 'R', risk = 0.005) {
  const n = tr.length; if (!n) return { n: 0, pf: 0, exp: 0, win: 0, ret: 0, dd: 0 };
  let gp = 0, gl = 0, w = 0, eq = 1, peak = 1, dd = 0, s2 = 0;
  for (const x of tr) {
    const r = x[key]; s2 += r * r;
    if (r > 0) { gp += r; w++; } else gl -= r;
    eq *= 1 + risk * r; peak = Math.max(peak, eq); dd = Math.max(dd, 1 - eq / peak);
  }
  const exp = (gp - gl) / n; const sd = Math.sqrt(Math.max(1e-12, s2 / n - exp * exp));
  return { n, pf: gl ? gp / gl : Infinity, exp, win: w / n, ret: eq - 1, dd, t: exp / (sd / Math.sqrt(n)) };
}

// ---------- Stratégies ----------
function strategies(d) {
  const A = atr(d), e20 = ema(d.c, 20), e200 = ema(d.c, 200), e750 = ema(d.c, 750);
  const r14 = rsi(d.c, 14), r7 = rsi(d.c, 7), bb = bands(d.c, 20);
  const dc = { 30: donchian(d, 30), 60: donchian(d, 60), 240: donchian(d, 240) };
  const sessOk = (sess, i) => sess === 'all' || (hourOf(d.t[i]) >= 7 && hourOf(d.t[i]) < 20);
  const trendOk = (f, i, side) => !f || (side > 0 ? d.c[i] > e750[i] : d.c[i] < e750[i]);
  const list = [];

  for (const sess of ['all', '7-20h']) {
    // A. Retour à la moyenne sur les bandes de Bollinger
    for (const k of [2, 2.5, 3]) for (const rf of [0, 1]) for (const sl of [1.5, 3]) for (const tf of [0, 1]) {
      list.push({ name: `BB-rev k${k} rsi${rf} sl${sl}atr trend${tf} ${sess}`, fn: (i) => {
        if (!sessOk(sess, i)) return null;
        const up = bb.mid[i] + k * bb.sd[i], lo = bb.mid[i] - k * bb.sd[i];
        let side = 0;
        if (d.c[i] < lo && (!rf || r14[i] < 30)) side = 1; else if (d.c[i] > up && (!rf || r14[i] > 70)) side = -1;
        if (!side || !trendOk(tf, i, side)) return null;
        return { side, stopDist: sl * A[i], maxBars: 60, exit: (j, s) => (s > 0 ? d.c[j] >= bb.mid[j] : d.c[j] <= bb.mid[j]) };
      } });
    }
    // B. Repli sur l'EMA 20 dans la tendance
    for (const slow of [200, 750]) for (const sl of [1, 2]) for (const tp of [1, 2, 3]) {
      const es = slow === 200 ? e200 : e750;
      list.push({ name: `EMA-pullback slow${slow} sl${sl}atr tp${tp}R ${sess}`, fn: (i) => {
        if (!sessOk(sess, i)) return null;
        let side = 0;
        if (e20[i] > es[i] && d.c[i] > es[i] && d.l[i] <= e20[i] && d.c[i] > e20[i] && d.c[i] > d.o[i]) side = 1;
        else if (e20[i] < es[i] && d.c[i] < es[i] && d.h[i] >= e20[i] && d.c[i] < e20[i] && d.c[i] < d.o[i]) side = -1;
        if (!side) return null;
        return { side, stopDist: sl * A[i], tpDist: tp * sl * A[i], maxBars: 120 };
      } });
    }
    // C. Cassure de canal de Donchian
    for (const N of [30, 60, 240]) for (const tf of [0, 1]) for (const sl of [1, 2]) for (const tp of [1.5, 3]) {
      list.push({ name: `Donchian${N} trend${tf} sl${sl}atr tp${tp}R ${sess}`, fn: (i) => {
        if (!sessOk(sess, i)) return null;
        let side = 0;
        if (d.c[i] > dc[N].hi[i]) side = 1; else if (d.c[i] < dc[N].lo[i]) side = -1;
        if (!side || !trendOk(tf, i, side)) return null;
        return { side, stopDist: sl * A[i], tpDist: tp * sl * A[i], maxBars: 240 };
      } });
    }
    // E. RSI(7) extrême dans le sens de la tendance
    for (const th of [10, 20]) for (const sl of [2, 3]) {
      list.push({ name: `RSI7-rev ${th} sl${sl}atr ${sess}`, fn: (i) => {
        if (!sessOk(sess, i)) return null;
        let side = 0;
        if (r7[i] < th && d.c[i] > e750[i]) side = 1; else if (r7[i] > 100 - th && d.c[i] < e750[i]) side = -1;
        if (!side) return null;
        return { side, stopDist: sl * A[i], maxBars: 30, exit: (j, s) => (s > 0 ? r7[j] > 50 : r7[j] < 50) };
      } });
    }
  }
  // D. Cassure du range d'ouverture (Londres 7h00, New York 13h30 UTC)
  for (const start of [420, 810]) for (const rm of [15, 30]) for (const tp of [1, 2]) for (const tf of [0, 1]) {
    let day = -1, hi = -Infinity, lo = Infinity, done = false;
    list.push({ name: `ORB ${start === 420 ? 'Londres' : 'NewYork'} ${rm}min tp${tp}R trend${tf}`, fn: (i) => {
      const t = d.t[i]; const dd = Math.floor(t / 86400); const m = minOfDay(t);
      if (dd !== day) { day = dd; hi = -Infinity; lo = Infinity; done = false; }
      if (m >= start && m < start + rm) { hi = Math.max(hi, d.h[i]); lo = Math.min(lo, d.l[i]); return null; }
      if (done || m < start + rm || m > start + 240 || !(hi > lo)) return null;
      let side = 0;
      if (d.c[i] > hi) side = 1; else if (d.c[i] < lo) side = -1;
      if (!side || !trendOk(tf, i, side)) return null;
      done = true;
      return { side, stopDist: hi - lo, tpDist: tp * (hi - lo), maxBars: 240 };
    } });
  }
  return list;
}

// Témoin : mêmes bougies dans un ordre aléatoire (même volatilité, aucune structure temporelle).
// Toute stratégie « rentable » sur le témoin l'est par pur hasard : cela mesure les faux positifs.
function shuffled(d, seed = 12345) {
  let r = seed >>> 0; const rnd = () => { r = (r * 1664525 + 1013904223) >>> 0; return r / 4294967296; };
  const idx = Array.from({ length: d.n - 1 }, (_, k) => k + 1);
  for (let k = idx.length - 1; k > 0; k--) { const j = Math.floor(rnd() * (k + 1)); [idx[k], idx[j]] = [idx[j], idx[k]]; }
  const s = { t: d.t, o: new Float64Array(d.n), h: new Float64Array(d.n), l: new Float64Array(d.n), c: new Float64Array(d.n), n: d.n };
  s.o[0] = d.o[0]; s.h[0] = d.h[0]; s.l[0] = d.l[0]; s.c[0] = d.c[0];
  for (let k = 1; k < d.n; k++) {
    const i = idx[k - 1]; const base = d.c[i - 1]; const p = s.c[k - 1];
    s.o[k] = p * d.o[i] / base; s.h[k] = p * d.h[i] / base; s.l[k] = p * d.l[i] / base; s.c[k] = p * d.c[i] / base;
  }
  return s;
}

function search(d, cost) {
  const res = [];
  for (const s of strategies(d)) {
    const tr = simulate(d, cost, s.fn);
    const is = tr.filter((x) => x.t < SPLIT), oos = tr.filter((x) => x.t >= SPLIT);
    res.push({ name: s.name, is: stats(is), oos: stats(oos), oosGross: stats(oos, 'R0'), isGross: stats(is, 'R0') });
  }
  return res;
}
const robust = (r) => r.is.n >= 200 && r.oos.n >= 100 && r.is.exp > 0 && r.oos.exp > 0 && r.is.t > 2 && r.oos.t > 2;

// ---------- Recherche ----------
const fmt = (s) => `${String(s.n).padStart(6)} trades | PF ${s.pf.toFixed(2)} | t ${s.t?.toFixed(1)} | ${s.exp >= 0 ? '+' : ''}${s.exp.toFixed(3)} R/trade | gain ${(s.win * 100).toFixed(1)} % | rendement ${(s.ret * 100).toFixed(1)} % | DD max ${(s.dd * 100).toFixed(1)} %`;
const out = {};
for (const [sym, cost] of Object.entries(MARKETS)) {
  const file = path.join(DIR, `${sym}.csv`);
  if (!fs.existsSync(file)) { console.log(`\n### ${sym} : données absentes`); continue; }
  const d = load(file);
  console.log(`\n### ${sym} : ${d.n} bougies M1, ${new Date(d.t[0] * 1000).toISOString().slice(0, 10)} → ${new Date(d.t[d.n - 1] * 1000).toISOString().slice(0, 10)}`);
  const res = search(d, cost);
  const ctrl = search(shuffled(d), cost);
  const eligible = res.filter((r) => r.is.n >= 200);
  const posIS = eligible.filter((r) => r.is.exp > 0);
  const posOOS = eligible.filter((r) => r.oos.exp > 0);
  const grossPos = eligible.filter((r) => r.isGross.exp > 0);
  console.log(`${res.length} configurations testées, ${eligible.length} avec ≥ 200 trades en année 1.`);
  console.log(`Rentables APRÈS coûts : année 1 ${posIS.length}, année 2 ${posOOS.length}. Avant coûts (année 1) : ${grossPos.length}.`);
  const top = [...eligible].sort((a, b) => b.is.exp - a.is.exp).slice(0, 5);
  console.log('Top 5 choisis sur l\'année 1, puis jugés sur l\'année 2 :');
  for (const r of top) {
    console.log(`- ${r.name}\n    année 1 : ${fmt(r.is)}\n    année 2 : ${fmt(r.oos)}\n    année 2 sans coûts : ${fmt(r.oosGross)}`);
  }
  const both = eligible.filter((r) => r.is.exp > 0 && r.oos.exp > 0 && r.oos.n >= 100).sort((a, b) => b.oos.exp - a.oos.exp);
  console.log(`Rentables les DEUX années après coûts (≥ 100 trades en année 2) : ${both.length}`);
  for (const r of both.slice(0, 5)) console.log(`- ${r.name}\n    année 1 : ${fmt(r.is)}\n    année 2 : ${fmt(r.oos)}`);
  const rob = res.filter(robust);
  console.log(`ROBUSTES (rentables les 2 années, t > 2 chaque année) : ${rob.length} | sur le témoin aléatoire : ${ctrl.filter(robust).length} | témoin rentable les 2 années (sans exigence de t) : ${ctrl.filter((r) => r.is.n >= 200 && r.oos.n >= 100 && r.is.exp > 0 && r.oos.exp > 0).length}`);
  for (const r of rob) console.log(`- ${r.name}\n    année 1 : ${fmt(r.is)}\n    année 2 : ${fmt(r.oos)}`);
  out[sym] = { bars: d.n, res, ctrl };
}
fs.writeFileSync(path.join(DIR, 'results.json'), JSON.stringify(out));
