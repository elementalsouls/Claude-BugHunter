// Or : suivi de tendance en données journalières contre achat-conservation, sur ~20 ans.
// Signal sur la clôture du jour, exécution à l'ouverture du lendemain, exposition 1x (sans levier).
// Coûts : spread 0,30 $ à chaque entrée/sortie ; financement overnight d'un CFD Capital.com modélisé
// (position acheteuse : taux directeur USD + 2,5 %/an ; vendeuse : 2,5 % − taux, crédit possible).
// Usage : node backtest-d1.mjs [dossier contenant XAUUSD.csv en bougies journalières]

import fs from 'node:fs';
import path from 'node:path';

const DIR = process.argv[2] || '.';
const SPREAD = 0.3;
const ADMIN = 0.025;
// Taux directeur américain moyen par année (approximation, %/an). 2026 estimé.
const RATE = { 2006: 4.97, 2007: 5.02, 2008: 1.93, 2009: 0.16, 2010: 0.18, 2011: 0.1, 2012: 0.14, 2013: 0.11, 2014: 0.09, 2015: 0.13, 2016: 0.4, 2017: 1.0, 2018: 1.83, 2019: 2.16, 2020: 0.38, 2021: 0.08, 2022: 1.68, 2023: 5.02, 2024: 5.14, 2025: 4.2, 2026: 3.6 };

function load(file) {
  const rows = [];
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const p = line.split(',');
    if (p.length < 5 || !/^\d/.test(p[0])) continue;
    let t = +p[0]; if (t > 1e11) t /= 1e3;
    const o = +p[1], h = +p[2], l = +p[3], c = +p[4];
    if ([o, h, l, c].every(Number.isFinite) && c > 0) rows.push({ t, o, h, l, c, y: new Date(t * 1000).getUTCFullYear() });
  }
  return rows.sort((a, b) => a.t - b.t).filter((r, i, a) => !i || r.t !== a[i - 1].t);
}

const sma = (c, n) => c.map((_, i) => (i < n - 1 ? NaN : c.slice(i - n + 1, i + 1).reduce((a, b) => a + b, 0) / n));
const hiN = (d, n) => d.map((_, i) => (i < n ? NaN : Math.max(...d.slice(i - n, i).map((x) => x.h))));
const loN = (d, n) => d.map((_, i) => (i < n ? NaN : Math.min(...d.slice(i - n, i).map((x) => x.l))));

/**
 * pos(i, prev) -> -1 | 0 | 1 : position voulue après la clôture du jour i.
 * Rendement du jour i+1 : variation ouverture -> ouverture, financement par nuit calendaire, spread aux changements.
 */
function run(d, pos, { financing = true, fee = 0 } = {}) {
  let eq = 1, peak = 1, maxDD = 0, cur = 0, switches = 0, daysIn = 0;
  const curve = []; const yearly = {};
  let yStart = 1, yCur = d[0].y;
  for (let i = 0; i < d.length - 1; i++) {
    const want = pos(i, cur);
    const a = d[i + 1];
    if (want !== cur) { eq *= 1 - (SPREAD / 2) * Math.abs(want - cur) / a.o; switches++; cur = want; }
    // détention du jour i+1 à i+2 (ouverture à ouverture) ; dernier jour : jusqu'à la clôture
    const b = d[i + 2];
    const exitPx = b ? b.o : a.c;
    if (cur) {
      eq *= 1 + cur * (exitPx - a.o) / a.o;
      const nights = b ? Math.round((b.t - a.t) / 86400) : 1;
      const r = (RATE[a.y] ?? 3) / 100;
      const annual = financing ? (cur > 0 ? r + ADMIN : ADMIN - r) : 0;
      eq *= 1 - (annual + fee) * nights / 365;
      daysIn++;
    }
    if (a.y !== yCur) { yearly[yCur] = eq / yStart - 1; yStart = eq; yCur = a.y; }
    peak = Math.max(peak, eq); maxDD = Math.max(maxDD, 1 - eq / peak);
    curve.push(eq);
  }
  yearly[yCur] = eq / yStart - 1;
  const years = (d[d.length - 1].t - d[0].t) / (365.25 * 86400);
  const ys = Object.values(yearly);
  return { cagr: eq ** (1 / years) - 1, total: eq - 1, maxDD, switches, expo: daysIn / (d.length - 1), worst: Math.min(...ys), posYears: ys.filter((x) => x > 0).length, nYears: ys.length, yearly };
}

const file = path.join(DIR, 'XAUUSD.csv');
const all = load(file);
const c = all.map((x) => x.c);
const S = { 50: sma(c, 50), 100: sma(c, 100), 200: sma(c, 200) };
const H55 = hiN(all, 55), L20 = loN(all, 20), H20 = hiN(all, 20), L55 = loN(all, 55);
const L10 = loN(all, 10), H100 = hiN(all, 100), L50 = loN(all, 50);
// Positions des deux stratégies retenues, calculées une fois (état « en position » de la cassure 55/20).
const pos5520 = []; { let cur = 0; for (let i = 0; i < all.length; i++) { cur = all[i].c > H55[i] ? 1 : cur === 1 && all[i].c < L20[i] ? 0 : cur; pos5520.push(cur); } }
const posX = (i) => (S[50][i] > S[200][i] ? 1 : 0);
const WARM = 260; // un an de données pour amorcer les indicateurs
const strategies = {
  'Achat-conservation (CFD, financement inclus)': [() => 1, {}],
  'Achat-conservation (type ETF : 0,25 %/an, sans financement)': [() => 1, { financing: false, fee: 0.0025 }],
  'Moyenne 50 j, acheteur seulement': [(i) => (c[i] > S[50][i] ? 1 : 0), {}],
  'Moyenne 100 j, acheteur seulement': [(i) => (c[i] > S[100][i] ? 1 : 0), {}],
  'Moyenne 200 j, acheteur seulement': [(i) => (c[i] > S[200][i] ? 1 : 0), {}],
  'Moyenne 200 j, acheteur / vendeur': [(i) => (c[i] > S[200][i] ? 1 : -1), {}],
  'Croisement 50 / 200 j, acheteur seulement': [(i) => (S[50][i] > S[200][i] ? 1 : 0), {}],
  'Momentum 12 mois, acheteur seulement': [(i) => (i >= 252 && c[i] > c[i - 252] ? 1 : 0), {}],
  'Cassure 55 j / sortie 20 j, acheteur seulement': [(i, cur) => (all[i].c > H55[i] ? 1 : cur === 1 && all[i].c < L20[i] ? 0 : cur), {}],
  'Cassure 20 j / sortie 10 j, acheteur seulement': [(i, cur) => (all[i].c > H20[i] ? 1 : cur === 1 && all[i].c < L10[i] ? 0 : cur), {}],
  'Cassure 100 j / sortie 50 j, acheteur seulement': [(i, cur) => (all[i].c > H100[i] ? 1 : cur === 1 && all[i].c < L50[i] ? 0 : cur), {}],
  'Cassure 55/20 seulement au-dessus de la moyenne 200 j': [(i) => (pos5520[i] && c[i] > S[200][i] ? 1 : 0), {}],
  'COMBINÉ : 50 % cassure 55/20 + 50 % croisement 50/200': [(i) => 0.5 * pos5520[i] + 0.5 * posX(i), {}],
  'Cassure 55 j / 20 j, acheteur / vendeur': [(i, cur) => {
    if (all[i].c > H55[i]) return 1; if (all[i].c < L55[i]) return -1;
    if (cur === 1 && all[i].c < L20[i]) return 0; if (cur === -1 && all[i].c > H20[i]) return 0; return cur;
  }, {}],
};

const pct = (x) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)} %`;
const periods = [['Période complète', all[WARM].t, Infinity], ['1re moitié', all[WARM].t, Date.UTC(2016, 6, 1) / 1000], ['2e moitié', Date.UTC(2016, 6, 1) / 1000, Infinity]];
console.log(`XAUUSD : ${all.length} jours, ${new Date(all[0].t * 1000).toISOString().slice(0, 10)} → ${new Date(all[all.length - 1].t * 1000).toISOString().slice(0, 10)}`);
const out = {};
for (const [pname, from, to] of periods) {
  const idx0 = all.findIndex((x) => x.t >= from);
  const idx1 = to === Infinity ? all.length : all.findIndex((x) => x.t >= to);
  const d = all.slice(idx0, idx1);
  console.log(`\n### ${pname} : ${new Date(d[0].t * 1000).toISOString().slice(0, 10)} → ${new Date(d[d.length - 1].t * 1000).toISOString().slice(0, 10)}`);
  console.log('Stratégie | rendement/an | total | pire baisse | pire année | années positives | changements | temps investi');
  for (const [name, [fn, opt]] of Object.entries(strategies)) {
    const r = run(d, (i, cur) => fn(i + idx0, cur), opt);
    console.log(`${name} | ${pct(r.cagr)} | ${pct(r.total)} | −${(r.maxDD * 100).toFixed(1)} % | ${pct(r.worst)} | ${r.posYears}/${r.nYears} | ${r.switches} | ${(r.expo * 100).toFixed(0)} %`);
    if (pname === 'Période complète') out[name] = r;
  }
}
console.log('\n### Rendement par année (période complète)');
const names = Object.keys(out);
const yrs = Object.keys(out[names[0]].yearly);
console.log(`Année | ${names.map((n, k) => `S${k + 1}`).join(' | ')}`);
names.forEach((n, k) => console.log(`  S${k + 1} = ${n}`));
for (const y of yrs) console.log(`${y} | ${names.map((n) => pct(out[n].yearly[y] ?? 0)).join(' | ')}`);
fs.writeFileSync(path.join(DIR, 'results.json'), JSON.stringify(out));
