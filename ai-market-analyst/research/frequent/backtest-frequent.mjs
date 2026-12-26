// Robot plus fréquent : rejoue les règles EXACTES du robot (js/robotBacktest.js) en 1h sur les
// 21 marchés, avec des seuils d'entrée plus bas pour trader plus souvent, frais compris.
// Usage : node research/frequent/backtest-frequent.mjs <dossier des fichiers /api/history JSON>
//
// Contrôles :
//  - deux périodes séparées (avant / après SPLIT) : une version n'est retenue que si elle gagne sur les deux ;
//  - témoin : entrées au HASARD (même nombre par marché, sens au hasard, même plan stop/objectifs,
//    même simulateur). Le simulateur avantage légèrement toute entrée (biais intrabougie connu) :
//    une stratégie n'a d'intérêt que si elle fait nettement mieux que ce témoin.
import fs from 'node:fs';
import path from 'node:path';
import { MARKETS } from '../../js/data.js';
import { computeSeries, scoreAt, tradePlan } from '../../js/engine.js';
import { robotCandidates, robotPortfolio, robotStats, defaultCostPct, simulate } from '../../js/robotBacktest.js';

const dir = process.argv[2];
const SPLIT = Date.parse('2025-12-01T00:00:00Z') / 1000;
const RISK = 1; const MAX_OPEN = 5; // vos réglages actuels
const VARIANTS = [
  { name: 'Actuel : signaux forts (|score| ≥ 55)', strong: 55, rearm: 25 },
  { name: 'Plus fréquent : |score| ≥ 40', strong: 40, rearm: 25 },
  { name: 'Très fréquent : |score| ≥ 25 (tous les signaux)', strong: 25, rearm: 15 },
];

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

const data = [];
for (const m of MARKETS) {
  const f = path.join(dir, `${m.id}.json`);
  if (!fs.existsSync(f)) continue;
  const c = JSON.parse(fs.readFileSync(f, 'utf8')).candles;
  if (c?.length > 1000) data.push({ m, c, s: computeSeries(c) });
}
const first = Math.max(...data.map((d) => d.c[210].time));
const last = Math.min(...data.map((d) => d.c[d.c.length - 1].time));

function randomControl(d, count, costPct, seed, from) {
  const r = rng(seed); const out = []; const n = d.c.length;
  let tries = 0;
  while (out.length < count && tries++ < count * 50) {
    const i = 200 + Math.floor(r() * (n - 202));
    if (d.c[i + 1].time < from) continue;
    const sc = scoreAt(d.s, i);
    const dirn = r() < 0.5 ? 1 : -1;
    const plan = tradePlan(dirn > 0 ? 'BUY' : 'SELL', sc.price, sc.snapshot.atr, sc.levels);
    out.push(simulate(d.c, i, dirn, { ...sc, score: dirn * 60, plan }, d.m.label, costPct));
  }
  return out;
}

function summarize(cands, from, to) {
  const pf = robotPortfolio(cands, { riskPct: RISK, maxOpen: MAX_OPEN });
  const st = robotStats(pf, { from, to });
  return { ...st, perDay: st.trades / ((to - from) / 86400) };
}

const fmt = (v, d = 2) => (v >= 0 ? '+' : '') + v.toFixed(d);
const lines = [];
const log = (s = '') => { console.log(s); lines.push(s); };
log(`Robot plus fréquent — 1h, ${data.length} marchés, ${new Date(first * 1000).toISOString().slice(0, 10)} → ${new Date(last * 1000).toISOString().slice(0, 10)}`);
log(`Risque ${RISK} % par trade, ${MAX_OPEN} marchés ouverts au plus, spread déduit (or 0,03 %, forex 0,01 %, crypto 0,1 %), financement overnight NON déduit.`);
log(`Période 1 : avant ${new Date(SPLIT * 1000).toISOString().slice(0, 10)} · Période 2 : après.`);

for (const v of VARIANTS) {
  const all = []; const ctl = [[], [], []];
  for (const d of data) {
    const cost = defaultCostPct(d.m);
    const cs = robotCandidates(d.c, { market: d.m.label, costPct: cost, from: first, strong: v.strong, rearm: v.rearm });
    all.push(...cs);
    for (let k = 0; k < 3; k++) ctl[k].push(...randomControl(d, cs.length, cost, 1000 * k + d.c.length + v.strong, first));
  }
  log(`\n=== ${v.name} ===`);
  const res = {};
  for (const [label, a, b] of [['Période 1', first, SPLIT], ['Période 2', SPLIT, last], ['Total', first, last]]) {
    const st = summarize(all.filter((x) => x.entryTime >= a && x.entryTime < b), a, b);
    const ctlR = ctl.map((cc) => { const sub = cc.filter((x) => x.entryTime >= a && x.entryTime < b); return sub.reduce((s, x) => s + x.R, 0) / Math.max(1, sub.length); });
    const ctlAvg = ctlR.reduce((s, x) => s + x, 0) / ctlR.length;
    res[label] = { st, ctlAvg };
    log(`${label.padEnd(10)} trades ${String(st.trades).padStart(5)} (${st.perDay.toFixed(1)}/jour) · réussite ${st.winRate.toFixed(0)} % · espérance ${fmt(st.avgR)} R (hasard ${fmt(ctlAvg)} R) · PF ${st.profitFactor.toFixed(2)} · rendement ${fmt(st.returnPct, 1)} % · baisse max −${st.maxDD.toFixed(1)} % · pertes d'affilée ${st.maxLossStreak}`);
  }
  const ok = ['Période 1', 'Période 2'].every((k) => res[k].st.avgR > 0 && res[k].st.avgR > res[k].ctlAvg + 0.05);
  log(`Verdict : ${ok ? 'gagne sur les deux périodes ET bat le hasard' : 'NON RETENU (perd sur une période ou ne bat pas des entrées au hasard)'}`);
  const bm = robotStats(robotPortfolio(all.filter((x) => x.entryTime >= first), { riskPct: RISK, maxOpen: 50 }), {}).byMarket;
  log(`Par marché (sans limite de positions) : ${bm.map((x) => `${x.market} ${fmt(x.R, 0)} R/${x.n}`).join(' · ')}`);
}
fs.writeFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'rapport-robot-frequent.txt'), lines.join('\n') + '\n');
