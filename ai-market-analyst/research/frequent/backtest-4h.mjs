// Robot en 4h et stratégie 55/20 en 4h / journalier, sur les mêmes 2 ans de données 1h regroupées.
// Usage : node research/frequent/backtest-4h.mjs <dossier des fichiers /api/history JSON>
import fs from 'node:fs';
import path from 'node:path';
import { MARKETS, resample } from '../../js/data.js';
import { computeSeries, scoreAt, tradePlan } from '../../js/engine.js';
import { robotCandidates, robotPortfolio, robotStats, defaultCostPct, simulate } from '../../js/robotBacktest.js';
import { breakout5520 } from '../../js/strategy5520.js';

const dir = process.argv[2];
const SPLIT = Date.parse('2025-12-01T00:00:00Z') / 1000;
const H4 = 4 * 3600e3; const D1 = 86400e3;
const RATE = { 2024: 5.14, 2025: 4.2, 2026: 3.6 }; // taux directeur USD moyen (financement CFD = taux + 2,5 %/an)
const lines = []; const log = (s = '') => { console.log(s); lines.push(s); };
const fmt = (v, d = 2) => (v >= 0 ? '+' : '') + v.toFixed(d);
const day = (t) => new Date(t * 1000).toISOString().slice(0, 10);
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

const data = [];
for (const m of MARKETS) {
  const f = path.join(dir, `${m.id}.json`);
  if (!fs.existsSync(f)) continue;
  const h1 = JSON.parse(fs.readFileSync(f, 'utf8')).candles;
  // bougie 4h retenue seulement si complète (au moins 3 bougies 1h)
  const h4 = resample(h1, H4).filter((c, i, a) => i < a.length - 1);
  data.push({ m, h1, h4 });
}

// ---------------- 1. Robot en 4h ----------------
const first4 = Math.max(...data.map((d) => d.h4[210]?.time ?? Infinity));
const last4 = Math.min(...data.map((d) => d.h4[d.h4.length - 1].time));
log(`=== Robot en 4h — ${data.length} marchés, ${day(first4)} → ${day(last4)} ===`);
log('Risque 1 % par trade, 5 marchés ouverts au plus, spread déduit, financement overnight NON déduit.');
for (const v of [{ name: 'Signaux forts (≥ 55)', strong: 55, rearm: 25 }, { name: 'Plus fréquent (≥ 40)', strong: 40, rearm: 25 }]) {
  const all = []; const ctl = [];
  for (const d of data) {
    const cost = defaultCostPct(d.m);
    const cs = robotCandidates(d.h4, { market: d.m.label, costPct: cost, from: first4, strong: v.strong, rearm: v.rearm });
    all.push(...cs);
    const s = computeSeries(d.h4); const r = rng(d.h4.length + v.strong);
    for (let k = 0; k < cs.length * 3; k++) {
      const i = 200 + Math.floor(r() * (d.h4.length - 202));
      if (d.h4[i + 1].time < first4) continue;
      const sc = scoreAt(s, i); const dn = r() < 0.5 ? 1 : -1;
      ctl.push(simulate(d.h4, i, dn, { ...sc, score: dn * 60, plan: tradePlan(dn > 0 ? 'BUY' : 'SELL', sc.price, sc.snapshot.atr, sc.levels) }, d.m.label, cost));
    }
  }
  log(`\n-- ${v.name} --`);
  const res = {};
  for (const [label, a, b] of [['Période 1', first4, SPLIT], ['Période 2', SPLIT, last4], ['Total', first4, last4]]) {
    const sub = all.filter((x) => x.entryTime >= a && x.entryTime < b);
    const st = robotStats(robotPortfolio(sub, { riskPct: 1, maxOpen: 5 }), { from: a, to: b });
    const c = ctl.filter((x) => x.entryTime >= a && x.entryTime < b);
    const ctlR = c.reduce((s, x) => s + x.R, 0) / Math.max(1, c.length);
    res[label] = { st, ctlR };
    log(`${label.padEnd(10)} trades ${String(st.trades).padStart(4)} (${(st.trades / ((b - a) / 86400)).toFixed(1)}/jour) · réussite ${st.winRate.toFixed(0)} % · espérance ${fmt(st.avgR)} R (hasard ${fmt(ctlR)} R) · PF ${st.profitFactor.toFixed(2)} · rendement ${fmt(st.returnPct, 1)} % · baisse max −${st.maxDD.toFixed(1)} %`);
  }
  const ok = ['Période 1', 'Période 2'].every((k) => res[k].st.avgR > 0 && res[k].st.avgR > res[k].ctlR + 0.05);
  log(`Verdict : ${ok ? 'gagne sur les deux périodes ET bat le hasard' : 'NON RETENU'}`);
}

// ---------------- 2. Stratégie 55/20 (achat seul) ----------------
// Signal sur la clôture d'une bougie, exécution à l'ouverture de la suivante, 100 % du capital
// (sans levier, comme le robot), spread aller-retour et financement CFD par jour de détention.
function run5520(c, costPct, from, to) {
  let eq = 1; let peak = 1; let dd = 0; let pos = null; const trades = []; let inv = 0;
  // état voulu à chaque clôture, calculé une seule fois sur tout l'historique
  const evs = breakout5520(c)?.events || [];
  const posAt = new Array(c.length).fill(false);
  let k = 0; let on = false;
  for (let i = 0; i < c.length; i++) { while (k < evs.length && evs[k].time === c[i].time) { on = evs[k].type === 'entry'; k++; } posAt[i] = on; }
  for (let i = 56; i < c.length - 1; i++) {
    if (c[i + 1].time < from || c[i + 1].time >= to) { if (!pos) continue; }
    const want = posAt[i];
    const nxt = c[i + 1];
    if (pos) {
      const mtm = eq * (c[i].close / pos.price);
      peak = Math.max(peak, mtm); dd = Math.max(dd, 1 - mtm / peak); inv++;
    }
    if (!pos && want && nxt.time >= from && nxt.time < to) pos = { price: nxt.open, time: nxt.time };
    else if (pos && (!want || nxt.time >= to)) {
      const days = (nxt.time - pos.time) / 86400;
      const fin = (((RATE[new Date(pos.time * 1000).getUTCFullYear()] ?? 4) + 2.5) / 100 / 365) * days;
      const r = nxt.open / pos.price - 1 - costPct / 100 - fin;
      eq *= 1 + r; trades.push({ r, days, time: pos.time }); pos = null;
      peak = Math.max(peak, eq); dd = Math.max(dd, 1 - eq / peak);
    }
  }
  const years = (to - from) / (365.25 * 86400);
  return { ret: (eq - 1) * 100, cagr: (eq ** (1 / years) - 1) * 100, dd: dd * 100, n: trades.length, perYear: trades.length / years, win: trades.filter((t) => t.r > 0).length / Math.max(1, trades.length) * 100 };
}
function hold(c, from, to) {
  const a = c.find((x) => x.time >= from); const b = [...c].reverse().find((x) => x.time < to);
  let peak = 0; let dd = 0;
  for (const x of c) if (x.time >= from && x.time < to) { peak = Math.max(peak, x.close); dd = Math.max(dd, 1 - x.close / peak); }
  return { ret: (b.close / a.open - 1) * 100, dd: dd * 100 };
}

const gold = data.find((d) => d.m.id === 'XAUUSD');
const g1d = resample(gold.h1, D1).filter((c, i, a) => i < a.length - 1);
const gFrom = Math.max(gold.h4[60].time, g1d[60].time);
const gTo = gold.h4[gold.h4.length - 1].time;
log(`\n=== Stratégie 55/20 sur l'or (achat seul, 100 % du capital, financement CFD déduit) — ${day(gFrom)} → ${day(gTo)} ===`);
for (const [label, a, b] of [['Période 1', gFrom, SPLIT], ['Période 2', SPLIT, gTo], ['Total', gFrom, gTo]]) {
  const r4 = run5520(gold.h4, 0.03, a, b); const rd = run5520(g1d, 0.03, a, b); const bh = hold(g1d, a, b);
  log(`${label.padEnd(10)} 4h : ${fmt(r4.ret, 1)} % (${r4.n} trades, ${r4.perYear.toFixed(0)}/an, réussite ${r4.win.toFixed(0)} %, baisse max −${r4.dd.toFixed(1)} %) · journalier : ${fmt(rd.ret, 1)} % (${rd.n} trades, baisse max −${rd.dd.toFixed(1)} %) · or acheté et gardé (sans frais CFD) : ${fmt(bh.ret, 1)} % (baisse max −${bh.dd.toFixed(1)} %)`);
}

log('\n=== 55/20 en 4h sur les 21 marchés (achat seul) — total ===');
const rows = data.map((d) => ({ m: d.m.label, r: run5520(d.h4, defaultCostPct(d.m), d.h4[60].time, d.h4[d.h4.length - 1].time), bh: hold(d.h4, d.h4[60].time, d.h4[d.h4.length - 1].time) }));
log(rows.sort((a, b) => b.r.ret - a.r.ret).map((x) => `${x.m} ${fmt(x.r.ret, 0)} % (garder ${fmt(x.bh.ret, 0)} %)`).join(' · '));
fs.writeFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'rapport-4h.txt'), lines.join('\n') + '\n');
