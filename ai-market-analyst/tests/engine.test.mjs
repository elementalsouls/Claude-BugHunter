import test from 'node:test';
import assert from 'node:assert/strict';
import { demoCandles, resample, MARKETS } from '../js/data.js';
import { atr, adx, stochastic } from '../js/indicators.js';
import { analyze, computeSeries, scoreAt, backtestSignals, tradePlan, multiTimeframe } from '../js/engine.js';
import { firstTouch, rMultiple } from '../js/outcome.js';
import { parseYahoo, yahooTicker } from '../api/forex.js';
import { validateBody } from '../api/ai.js';

const flat = (n, p = 100) => Array.from({ length: n }, (_, i) => ({ time: i * 3600, open: p, high: p + 1, low: p - 1, close: p, volume: 1 }));

test('ATR d\'une série constante = étendue de la bougie', () => {
  const a = atr(flat(50), 14);
  assert.ok(Number.isNaN(a[13]));
  assert.equal(a[14], 2);
  assert.equal(a[49], 2);
});

test('stochastique et ADX restent bornés', () => {
  const c = demoCandles('BTCUSDT', '1h');
  const st = stochastic(c);
  const d = adx(c);
  for (const v of st.k.filter(Number.isFinite)) assert.ok(v >= 0 && v <= 100);
  for (const v of d.adx.filter(Number.isFinite)) assert.ok(v >= 0 && v <= 100);
});

test('une tendance haussière régulière donne un signal d\'achat', () => {
  const c = Array.from({ length: 300 }, (_, i) => {
    const p = 100 * 1.003 ** i * (1 + 0.004 * Math.sin(i / 3));
    return { time: i * 3600, open: p * 0.999, high: p * 1.004, low: p * 0.996, close: p, volume: 1 };
  });
  const r = analyze(c);
  assert.equal(r.decision, 'BUY');
  assert.ok(r.score > 25);
  assert.ok(r.plan.stop < r.plan.entry && r.plan.tp1 > r.plan.entry && r.plan.tp2 >= r.plan.tp1);
});

test('une tendance baissière donne un signal de vente', () => {
  const c = Array.from({ length: 300 }, (_, i) => {
    const p = 100 * 0.997 ** i * (1 + 0.004 * Math.sin(i / 3));
    return { time: i * 3600, open: p * 1.001, high: p * 1.004, low: p * 0.996, close: p, volume: 1 };
  });
  const r = analyze(c);
  assert.equal(r.decision, 'SELL');
  assert.ok(r.plan.stop > r.plan.entry && r.plan.tp1 < r.plan.entry);
});

test('le score est causal : ajouter des bougies futures ne change pas le passé', () => {
  const c = demoCandles('ETHUSDT', '4h');
  const full = computeSeries(c);
  const cut = computeSeries(c.slice(0, 400));
  for (const i of [250, 320, 395]) {
    assert.equal(scoreAt(full, i).score, scoreAt(cut, i).score, `barre ${i}`);
  }
});

test('plan de trade : risque positif et R:R cohérents', () => {
  const p = tradePlan('SELL', 100, 2, { supports: [], resistances: [] });
  assert.equal(p.side, 'short');
  assert.equal(p.stop, 103);
  assert.equal(p.rr1, 1.5);
  assert.equal(p.rr2, 3);
});

test('backtest : statistiques cohérentes sur chaque marché de démo', () => {
  for (const m of MARKETS.slice(0, 5)) {
    const { trades, stats } = backtestSignals(demoCandles(m.id, '1h'));
    assert.equal(stats.trades, trades.length);
    assert.ok(stats.winRate >= 0 && stats.winRate <= 1);
    for (const t of trades) assert.ok(t.closeTime >= t.openTime);
  }
});

test('multi-unités : alignement détecté', () => {
  const mk = (score, decision) => ({ score, decision });
  assert.equal(multiTimeframe({ '1h': mk(40, 'BUY'), '4h': mk(60, 'BUY') }).aligned, true);
  assert.equal(multiTimeframe({ '1h': mk(40, 'BUY'), '4h': mk(-60, 'SELL') }).aligned, false);
});

test('firstTouch : stop prioritaire, objectif le plus lointain retenu', () => {
  const pos = { side: 'long', entry: 100, stop: 95, tp1: 105, tp2: 110 };
  const c = (low, high) => ({ time: 1, low, high });
  assert.equal(firstTouch(pos, [c(94, 111)], ['stop', 'tp1', 'tp2']).hit, 'stop');
  assert.equal(firstTouch(pos, [c(99, 106), c(98, 111)], ['stop', 'tp1', 'tp2']).hit, 'tp2');
  assert.equal(firstTouch(pos, [c(99, 106), c(94, 100)], ['stop', 'tp1', 'tp2']).hit, 'tp1');
  assert.equal(firstTouch(pos, [c(99, 101)], ['stop', 'tp1', 'tp2']).hit, null);
  assert.equal(rMultiple(pos, 110), 2);
  assert.equal(rMultiple({ side: 'short', entry: 100, stop: 105 }, 90), 2);
});

test('resample 1h -> 4h', () => {
  const c = flat(8).map((x, i) => ({ ...x, close: i, high: i + 1 }));
  const r = resample(c, 4 * 3600e3);
  assert.equal(r.length, 2);
  assert.equal(r[0].close, 3);
  assert.equal(r[1].high, 8);
});

test('relais forex : parsing Yahoo et tickers', () => {
  assert.equal(yahooTicker('EURUSD'), 'EURUSD=X');
  assert.equal(yahooTicker('XAUUSD'), 'GC=F');
  const j = { chart: { result: [{ timestamp: [1, 2], indicators: { quote: [{ open: [1, null], high: [2, 2], low: [0.5, 1], close: [1.5, 1.2], volume: [0, 0] }] } }] } };
  assert.deepEqual(parseYahoo(j), [{ time: 1, open: 1, high: 2, low: 0.5, close: 1.5, volume: 0 }]);
});

test('API IA : validation des requêtes', () => {
  assert.equal(validateBody({ mode: 'analysis', context: {} }), null);
  assert.match(validateBody({ mode: 'x' }), /mode/);
  assert.match(validateBody({ mode: 'chat', messages: [] }), /messages/);
  assert.match(validateBody({ mode: 'chat', messages: [{ role: 'assistant', content: 'a' }] }), /commencer/);
  assert.equal(validateBody({ mode: 'chat', messages: [{ role: 'user', content: 'Bonjour' }] }), null);
});
