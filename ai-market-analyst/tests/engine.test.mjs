import test from 'node:test';
import assert from 'node:assert/strict';
import { demoCandles, resample, MARKETS, TIMEFRAMES, TF_MS } from '../js/data.js';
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

// --- Analyste local et choix du fournisseur d'IA -----------------------------
import { localAnalysis, localChat, normalizeAnalysis } from '../js/localAnalyst.js';
import { pickProvider, extractJson } from '../api/ai.js';

function ctxFor(candles, extra = {}) {
  const r = analyze(candles);
  const pick = (x) => ({
    score: x.score, note: x.rating, confiance: x.confidence, regime: x.regime.label,
    indicateurs: x.snapshot, plan: x.plan,
    supports: x.levels.supports.map((l) => ({ prix: l.price, contacts: l.touches })),
    resistances: x.levels.resistances.map((l) => ({ prix: l.price, contacts: l.touches })),
    figures: x.patterns.map((p) => p.name),
  });
  return { marche: 'TEST', type: 'crypto', unite_principale: '1h', prix: r.price, donnees_simulees: false, analyse: pick(r), autres_unites: {}, ...extra };
}
const trend = (k) => Array.from({ length: 300 }, (_, i) => {
  const p = 100 * k ** i * (1 + 0.004 * Math.sin(i / 3));
  return { time: i * 3600, open: p * (k > 1 ? 0.999 : 1.001), high: p * 1.004, low: p * 0.996, close: p, volume: 1 };
});

test('analyste local : verdict cohérent avec le moteur', () => {
  const up = localAnalysis(ctxFor(trend(1.003)));
  assert.ok(['ACHAT', 'ATTENDRE'].includes(up.verdict));
  assert.ok(up.conviction >= 0 && up.conviction <= 100);
  assert.ok(up.summary.includes('TEST'));
  const down = localAnalysis(ctxFor(trend(0.997)));
  assert.ok(['VENTE', 'ATTENDRE'].includes(down.verdict));
  const demo = localAnalysis(ctxFor(trend(1.003), { donnees_simulees: true }));
  assert.ok(demo.conviction <= 10);
  assert.match(demo.risks[0], /simulées/);
});

test('analyste local : répond aux questions sur le stop', () => {
  const ctx = ctxFor(trend(1.003));
  assert.match(localChat(ctx, 'Où placer mon stop ?'), /Stop proposé|Pas de plan/);
});

test('normalisation d\'une réponse de modèle approximative', () => {
  const n = normalizeAnalysis({ verdict: 'achat', conviction: '120', bull_case: 'un seul', key_levels: [{ label: 'S', price: '1.1' }, { price: 'x' }] });
  assert.equal(n.verdict, 'ACHAT');
  assert.equal(n.conviction, 100);
  assert.deepEqual(n.bull_case, ['un seul']);
  assert.deepEqual(n.key_levels, [{ label: 'S', price: 1.1 }]);
  assert.equal(normalizeAnalysis({ verdict: '??' }).verdict, 'ATTENDRE');
  assert.deepEqual(extractJson('```json\n{"a":1}\n```'), { a: 1 });
});

test('choix du fournisseur d\'IA selon les variables d\'environnement', () => {
  assert.equal(pickProvider({}).name, 'local');
  assert.equal(pickProvider({ GROQ_API_KEY: 'k' }).name, 'groq');
  assert.equal(pickProvider({ GEMINI_API_KEY: 'k' }).name, 'gemini');
  assert.equal(pickProvider({ OPENROUTER_API_KEY: 'k' }).name, 'openrouter');
  assert.equal(pickProvider({ ANTHROPIC_API_KEY: 'k' }).name, 'anthropic');
  assert.equal(pickProvider({ GROQ_API_KEY: 'k', ANTHROPIC_API_KEY: 'k' }).name, 'groq'); // le gratuit d'abord
  assert.equal(pickProvider({ GROQ_API_KEY: 'k', AI_PROVIDER: 'local' }).name, 'local');
  assert.equal(pickProvider({ GROQ_API_KEY: 'k', AI_MODEL: 'autre' }).model, 'autre');
  const c = pickProvider({ AI_API_KEY: 'k', AI_BASE_URL: 'http://localhost:11434/v1/', AI_MODEL: 'llama3' });
  assert.equal(c.name, 'custom');
  assert.equal(c.baseUrl, 'http://localhost:11434/v1');
});

test('découverte du modèle quand celui par défaut est retiré', async () => {
  const { pickModel } = await import('../api/ai.js');
  const gemini = ['models/gemini-2.0-flash-lite', 'models/gemini-3.0-flash', 'models/gemini-3.0-pro-preview', 'models/text-embedding-004', 'models/gemini-3.0-flash-image', 'models/gemini-2.5-flash'];
  assert.equal(pickModel(gemini, 'gemini'), 'gemini-3.0-flash');
  assert.equal(pickModel(['whisper-large-v3', 'llama-3.1-8b-instant', 'openai/gpt-oss-120b', 'llama-guard-4'], 'groq'), 'openai/gpt-oss-120b');
  assert.equal(pickModel(['a/b', 'meta/llama-4:free'], 'openrouter'), 'meta/llama-4:free');
  assert.equal(pickModel([], 'groq'), null);
});

test('modèle de secours léger quand le principal est saturé', async () => {
  const { pickFastModel } = await import('../api/ai.js');
  const gemini = ['models/gemini-3.8-flash', 'models/gemini-3.8-flash-lite', 'models/gemini-3.5-pro', 'models/text-embedding-004'];
  assert.equal(pickFastModel(gemini, 'gemini', 'gemini-3.8-flash'), 'gemini-3.8-flash-lite');
  assert.equal(pickFastModel(['gemini-3.8-flash', 'gemini-3.5-flash'], 'gemini', 'gemini-3.8-flash'), 'gemini-3.5-flash');
  assert.equal(pickFastModel(['gemini-3.8-flash'], 'gemini', 'gemini-3.8-flash'), null);
});

test('trading auto : bougies Capital.com, bougie en cours retirée', async () => {
  const { capitalToCandles, closedOnly } = await import('../js/autotrade.js');
  const pt = (t, v) => ({ snapshotTimeUTC: t, openPrice: { bid: v, ask: v + 2 }, closePrice: { bid: v, ask: v + 2 }, highPrice: { bid: v + 1, ask: v + 3 }, lowPrice: { bid: v - 1, ask: v + 1 } });
  const c = capitalToCandles({ prices: [pt('2026-12-17T10:00:00', 100), pt('2026-12-17T11:00:00', 102)] });
  assert.equal(c.length, 2);
  assert.equal(c[0].close, 101);
  assert.equal(c[0].time, Date.parse('2026-12-17T10:00:00Z') / 1000);
  assert.equal(closedOnly(c, '1h', Date.parse('2026-12-17T11:30:00Z')).length, 1);
  assert.equal(closedOnly(c, '1h', Date.parse('2026-12-17T12:00:00Z')).length, 2);
});

test('trading auto : taille selon le risque et deux positions TP1 / TP2', async () => {
  const { positionSize, buildOrders, minStopDistance } = await import('../js/autotrade.js');
  // 10 000 de solde, 1 % => 100 risqués ; stop à 0,0050 => 20 000 unités
  const s = positionSize({ balance: 10000, riskPct: 1, stopDistance: 0.005, step: 100, min: 100 });
  assert.equal(s.size, 20000);
  assert.ok(Math.abs(s.risk - 100) < 1e-6);
  assert.equal(positionSize({ balance: 100, riskPct: 1, stopDistance: 50, step: 0.01, min: 0.1 }).size, 0);
  const sig = { side: 'BUY', plan: { entry: 1.1, stop: 1.095, tp1: 1.1075, tp2: 1.115 } };
  const { orders } = buildOrders({ epic: 'EURUSD', signal: sig, size: 20000, step: 100, min: 100, priceDecimals: 5 });
  assert.equal(orders.length, 2);
  assert.deepEqual(orders.map((o) => [o.size, o.stopDistance, o.profitDistance, o.direction]), [[10000, 0.005, 0.0075, 'BUY'], [10000, 0.005, 0.015, 'BUY']]);
  assert.equal(buildOrders({ epic: 'X', signal: sig, size: 150, step: 100, min: 100 }).orders.length, 1);
  assert.equal(buildOrders({ epic: 'X', signal: sig, size: 20000, step: 100, min: 100, minDistance: 0.01 }).orders.length, 0);
  assert.equal(minStopDistance({ minStopOrProfitDistance: { unit: 'PERCENTAGE', value: 1 } }, 200), 2);
});

test('trading auto : un signal fort n\'est exécuté qu\'à son apparition', async () => {
  const { newStrongSignal } = await import('../js/autotrade.js');
  const candles = [];
  let p = 100;
  for (let i = 0; i < 400; i++) { const d = i < 300 ? Math.sin(i / 5) * 0.3 : 0.6 + Math.sin(i) * 0.1; const o = p; p += d; candles.push({ time: i * 3600, open: o, high: Math.max(o, p) + 0.2, low: Math.min(o, p) - 0.2, close: p, volume: 1 }); }
  let fired = 0;
  for (let n = 290; n <= 400; n++) { const s = newStrongSignal(candles.slice(0, n)); if (s?.side) { fired++; assert.equal(s.side, 'BUY'); assert.ok(s.plan.stop < s.plan.entry); } }
  assert.equal(fired, 1, `déclenchements : ${fired}`);
});

test('trading auto : configuration sûre par défaut', async () => {
  const { readConfig } = await import('../api/autotrade.js');
  const c = readConfig({});
  assert.equal(c.live, false);
  assert.equal(c.enabled, false);
  assert.equal(c.riskPct, 1);
  // robot : or uniquement, 1h, 0,5 % de risque par trade
  assert.deepEqual(c.markets.map((m) => m.id), ['XAUUSD']);
  assert.equal(c.tf, '1h');
  assert.equal(c.robotRiskPct, 0.5);
  assert.equal(c.robot1h, true);
  assert.equal(readConfig({ ROBOT_1H_ENABLED: 'false' }).robot1h, false);
  assert.equal(readConfig({ RISK_PERCENT: '40' }).riskPct, 5);
  assert.equal(readConfig({ ROBOT_RISK_PERCENT: '0,8' }).robotRiskPct, 0.8);
});

test('fournisseurs : Groq puis Gemini en secours', async () => {
  const { pickProviders } = await import('../api/ai.js');
  assert.deepEqual(pickProviders({ GROQ_API_KEY: 'k', GEMINI_API_KEY: 'g' }).map((p) => p.name), ['groq', 'gemini']);
  assert.deepEqual(pickProviders({ GEMINI_API_KEY: 'g' }).map((p) => p.name), ['gemini']);
  assert.deepEqual(pickProviders({ GROQ_API_KEY: 'k', GEMINI_API_KEY: 'g', AI_PROVIDER: 'groq' }).map((p) => p.name), ['groq']);
  const [g, m] = pickProviders({ GROQ_API_KEY: 'k', GEMINI_API_KEY: 'g', AI_MODEL: 'x', AI_BASE_URL: 'http://h/v1' });
  assert.equal(g.model, 'x'); assert.equal(g.baseUrl, 'http://h/v1'); assert.equal(g.fixedModel, true);
  assert.equal(m.model, 'gemini-2.5-flash'); assert.match(m.baseUrl, /googleapis/); assert.equal(m.fixedModel, false);
});

test('trading auto : RISK_PERCENT accepte la virgule', async () => {
  const { readConfig } = await import('../api/autotrade.js');
  assert.equal(readConfig({ RISK_PERCENT: '0,5' }).riskPct, 0.5);
  assert.equal(readConfig({ RISK_PERCENT: ' 0.5 ' }).riskPct, 0.5);
  assert.equal(readConfig({ MAX_OPEN_MARKETS: '3' }).maxOpen, 3);
});

test('robot : analyse seulement juste après une clôture de bougie', async () => {
  const { inAnalysisWindow } = await import('../api/autotrade.js');
  const h = Date.parse('2026-12-18T10:00:00Z');
  assert.equal(inAnalysisWindow('1h', h + 30e3), true);
  assert.equal(inAnalysisWindow('1h', h + 5 * 60e3), true);
  assert.equal(inAnalysisWindow('1h', h + 7 * 60e3), false);
  assert.equal(inAnalysisWindow('15m', h + 16 * 60e3), true);
  assert.equal(inAnalysisWindow('15m', h + 22 * 60e3), false);
  assert.equal(inAnalysisWindow('4h', h + 2 * 60e3), true);
});

test('backtest du robot : issues TP1 / TP2 / stop et contraintes du portefeuille', async () => {
  const { robotPortfolio, robotStats } = await import('../js/robotBacktest.js');
  const T = (h) => 1_700_000_000 + h * 3600;
  const c = (market, h0, h1, R, score = 60) => ({ market, entryTime: T(h0), exitTime: T(h1), R, score, tp1Hit: R > 0, tp2Hit: R > 1 });
  const pf = robotPortfolio([
    c('A', 0, 5, 2.25), c('A', 2, 4, 1), // A déjà ouvert : ignoré
    c('B', 1, 3, -1), c('C', 1, 9, 0.75), c('D', 2, 6, 1), // D : 3 marchés déjà ouverts -> ignoré
    c('D', 6, 8, -1),
  ], { riskPct: 1, maxOpen: 3 });
  assert.equal(pf.trades.length, 4);
  assert.equal(pf.skippedBusy, 1);
  assert.equal(pf.skippedFull, 1);
  const st = robotStats(pf);
  assert.equal(st.trades, 4);
  assert.equal(st.winRate, 50);
  // B -1 (risque 1) -> 99 ; A +2,25 -> 101,25 ; D risque 1,0125 x -1 -> 100,2375 ; C +0,75 -> 100,9875
  assert.ok(Math.abs(pf.finalEquity - 100.9875) < 1e-9);
});

test('backtest du robot : rejoue les signaux forts sans regarder le futur', async () => {
  const { robotCandidates } = await import('../js/robotBacktest.js');
  const candles = []; let p = 100;
  for (let i = 0; i < 600; i++) { const d = i < 300 ? Math.sin(i / 5) * 0.3 : 0.6 + Math.sin(i) * 0.1; const o = p; p += d; candles.push({ time: i * 3600, open: o, high: Math.max(o, p) + 0.2, low: Math.min(o, p) - 0.2, close: p, volume: 1 }); }
  const all = robotCandidates(candles, { market: 'X', costPct: 0 });
  assert.ok(all.length >= 1);
  for (const t of all) {
    assert.ok(t.exitTime >= t.entryTime);
    if (t.side === 'Achat fort') assert.ok(t.stop < t.entry && t.tp1 > t.entry && t.tp2 >= t.tp1);
  }
  // causalité : tronquer la fin ne change pas les signaux déjà émis
  const part = robotCandidates(candles.slice(0, 400), { market: 'X', costPct: 0 });
  assert.deepEqual(part.map((t) => t.entryTime), all.filter((t) => t.entryTime < 399 * 3600).map((t) => t.entryTime));
});

test('unité de temps 1m : série de démonstration au pas d\'une minute, analysable', () => {
  assert.ok(TIMEFRAMES.includes('1m'));
  const c = demoCandles('XAUUSD', '1m', 500);
  assert.equal(c.length, 500);
  assert.ok(c.every((x, i) => i === 0 || x.time - c[i - 1].time === TF_MS['1m'] / 1000));
  const r = analyze(c);
  assert.ok(Number.isFinite(r.score) && r.score >= -100 && r.score <= 100);
  const m = multiTimeframe({ '1m': { score: 100, decision: 'BUY' }, '1d': { score: 0, decision: 'NEUTRAL' } });
  assert.ok(m.score > 0 && m.score < 50, 'le 1m pèse peu dans la synthèse');
});

test('resample fusionne la bougie « en direct » non alignée de Yahoo', () => {
  const c = [
    { time: 120, open: 1, high: 2, low: 1, close: 2, volume: 1 },
    { time: 140, open: 2, high: 3, low: 1.5, close: 2.5, volume: 1 },
  ];
  const r = resample(c, TF_MS['1m']);
  assert.equal(r.length, 1);
  assert.deepEqual(r[0], { time: 120, open: 1, high: 3, low: 1, close: 2.5, volume: 2 });
});

test('plan : l\'objectif 2 n\'est jamais plus proche que l\'objectif 1 (obstacle juste après TP1)', async () => {
  const { tradePlan } = await import('../js/engine.js');
  // vente à 100, ATR 2 : stop 103, TP1 95,5 ; support à 95,4 → TP2 brut 95,6, avant TP1
  const p = tradePlan('SELL', 100, 2, { supports: [{ price: 95.4 }], resistances: [] });
  assert.ok(p.tp2 <= p.tp1, `tp1 ${p.tp1} tp2 ${p.tp2}`);
  const q = tradePlan('BUY', 100, 2, { supports: [], resistances: [{ price: 104.6 }] });
  assert.ok(q.tp2 >= q.tp1, `tp1 ${q.tp1} tp2 ${q.tp2}`);
});
