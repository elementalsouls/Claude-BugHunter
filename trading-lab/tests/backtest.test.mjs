import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sma, ema, rsi, highestPrev } from '../js/indicators.js';
import { simulate, computeSignals, optimize, STRATEGIES, defaultParams } from '../js/backtest.js';
import { demoCandles, parseCSV, matchHlCoin, attachFunding } from '../js/data.js';
import { filterSmartMoney, normalizeLeaderboard, fillStats, diffNew, normalizeHlFill, normalizePmLeaderboard } from '../js/smartmoney.js';

const bar = (t, o, h, l, c) => ({ t: t * 864e5, o, h, l, c, v: 1 });

test('indicateurs de base', () => {
  assert.deepEqual(sma([1, 2, 3, 4], 2).slice(1), [1.5, 2.5, 3.5]);
  assert.ok(Number.isNaN(sma([1, 2, 3], 2)[0]));
  const e = ema([1, 2, 3, 4, 5], 3);
  assert.equal(e[2], 2); // amorçage SMA
  assert.equal(e[3], 3);
  assert.equal(rsi([1, 2, 3, 4, 5, 6], 3)[5], 100);
  assert.deepEqual(highestPrev([1, 5, 2, 3], 2).slice(2), [5, 5]); // barre courante exclue
});

test('exécution à l\'ouverture suivante, sans frais', () => {
  const c = [bar(0, 10, 10, 10, 10), bar(1, 11, 12, 11, 12), bar(2, 12, 13, 12, 13)];
  const r = simulate(c, [1, 1, 1], { feeBps: 0, slippageBps: 0, capital: 1000 });
  // signal de la barre 0 exécuté à l'ouverture de la barre 1 (11), clôturé en fin de période (13)
  assert.equal(r.trades.length, 1);
  assert.equal(r.trades[0].entryPrice, 11);
  assert.equal(r.trades[0].exitPrice, 13);
  assert.ok(Math.abs(r.metrics.finalEquity - 1000 * 13 / 11) < 1e-9);
});

test('les frais réduisent le résultat des deux côtés', () => {
  const c = [bar(0, 10, 10, 10, 10), bar(1, 10, 10, 10, 10), bar(2, 10, 10, 10, 10)];
  const r = simulate(c, [1, 1, 1], { feeBps: 10, slippageBps: 0, capital: 1000 });
  // 0,1 % du notionnel (1000 $) à l'entrée et à la sortie
  assert.ok(Math.abs(r.metrics.finalEquity - 998) < 1e-9);
});

test('short : gagne quand le prix baisse', () => {
  const c = [bar(0, 10, 10, 10, 10), bar(1, 10, 10, 8, 8), bar(2, 8, 8, 8, 8)];
  const r = simulate(c, [-1, -1, -1], { feeBps: 0, slippageBps: 0, capital: 1000 });
  assert.ok(Math.abs(r.metrics.finalEquity - 1200) < 1e-9);
});

test('stop-loss déclenché intra-barre puis pas de ré-entrée avant changement de signal', () => {
  const c = [bar(0, 100, 100, 100, 100), bar(1, 100, 101, 90, 95), bar(2, 95, 96, 94, 95), bar(3, 95, 96, 94, 95)];
  const r = simulate(c, [1, 1, 1, 1], { feeBps: 0, slippageBps: 0, stopLossPct: 5, capital: 1000 });
  assert.equal(r.trades.length, 1);
  assert.equal(r.trades[0].reason, 'stop-loss');
  assert.equal(r.trades[0].exitPrice, 95);
  assert.ok(Math.abs(r.metrics.finalEquity - 950) < 1e-9);
});

test('stop-loss sur gap : sortie à l\'ouverture', () => {
  const c = [bar(0, 100, 100, 100, 100), bar(1, 100, 100, 99, 100), bar(2, 80, 81, 79, 80)];
  const r = simulate(c, [1, 1, 1], { feeBps: 0, slippageBps: 0, stopLossPct: 5, capital: 1000 });
  assert.equal(r.trades[0].exitPrice, 80);
});

test('toutes les stratégies tournent sans NaN', () => {
  const c = demoCandles(600);
  for (const key of Object.keys(STRATEGIES)) {
    for (const short of [false, true]) {
      const s = computeSignals(c, key, defaultParams(key), short);
      const r = simulate(c, s, {});
      assert.ok(Number.isFinite(r.metrics.finalEquity), key);
      assert.equal(r.equity.length, c.length);
    }
  }
});

test('optimisation : séparation in/out-of-sample', () => {
  const c = demoCandles(800);
  const out = optimize(c, 'maCross', defaultParams('maCross'), {}, false, { p1: 'fast', p2: 'slow', steps: 4, trainPct: 70 });
  assert.equal(out.split, 560);
  assert.ok(out.rows.length > 0);
  assert.ok(out.rows.every((r) => r.params.fast < r.params.slow));
  for (let i = 1; i < out.rows.length; i++) assert.ok(out.rows[i - 1].ins.sharpe >= out.rows[i].ins.sharpe);
});

test('CSV : secondes, ISO et point-virgule', () => {
  const rows = Array.from({ length: 60 }, (_, i) => `${1700000000 + i * 86400},1,2,0.5,1.5,10`);
  const c = parseCSV(`timestamp,open,high,low,close,volume\n${rows.join('\n')}`);
  assert.equal(c.length, 60);
  assert.equal(c[0].t, 1700000000000);
  const iso = Array.from({ length: 60 }, (_, i) => `${new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10)};1;2;0,5;1`);
  assert.throws(() => parseCSV('foo,bar\n1,2'));
  const c2 = parseCSV(`Date;Open;High;Low;Close\n${iso.map((l) => l.replace('0,5', '0.5')).join('\n')}`);
  assert.equal(c2.length, 60);
});

test('smart money : filtre de régularité', () => {
  const rows = normalizeLeaderboard({
    leaderboardRows: [
      { ethAddress: '0xa', accountValue: '500000', windowPerformances: [['day', { pnl: '1', roi: '0', vlm: '1' }], ['week', { pnl: '10', roi: '0.1', vlm: '2e6' }], ['month', { pnl: '100000', roi: '0.3', vlm: '5e6' }], ['allTime', { pnl: '1e6', roi: '2', vlm: '1e8' }]] },
      { ethAddress: '0xb', accountValue: '500000', windowPerformances: [['week', { pnl: '-10', roi: '-0.1', vlm: '2e6' }], ['month', { pnl: '200000', roi: '0.5', vlm: '5e6' }], ['allTime', { pnl: '1e6', roi: '2', vlm: '1e8' }]] },
      { ethAddress: '0xc', accountValue: '5000', windowPerformances: [['week', { pnl: '10', roi: '1', vlm: '2e6' }], ['month', { pnl: '9e5', roi: '9', vlm: '5e6' }], ['allTime', { pnl: '1e6', roi: '9', vlm: '1e8' }]] },
    ],
  });
  assert.deepEqual(filterSmartMoney(rows, {}).map((r) => r.address), ['0xa']);
  assert.deepEqual(filterSmartMoney(rows, { consistent: false }).map((r) => r.address), ['0xb', '0xa']);
});

test('smart money : stats et détection des nouveautés', () => {
  const raw = [
    { coin: 'BTC', px: '100', sz: '2', side: 'B', time: 1, hash: 'h1', tid: 1, dir: 'Open Long', closedPnl: '0', fee: '1' },
    { coin: 'BTC', px: '110', sz: '2', side: 'A', time: 2, hash: 'h2', tid: 2, dir: 'Close Long', closedPnl: '20', fee: '1' },
    { coin: 'ETH', px: '10', sz: '1', side: 'A', time: 3, hash: 'h3', tid: 3, dir: 'Close Long', closedPnl: '-5', fee: '0' },
  ];
  const fills = raw.map(normalizeHlFill);
  const st = fillStats(fills);
  assert.equal(st.winRate, 0.5);
  assert.equal(st.net, 13);
  assert.equal(st.coins[0].coin, 'BTC');
  assert.deepEqual(diffNew(fills, new Set([fills[0].id])).map((f) => f.time), [2, 3]);
});

test('Hyperliquid : résolution du nom exact, insensible à la casse', () => {
  const main = ['BTC', 'ETH', 'kPEPE', 'HYPE'];
  assert.equal(matchHlCoin('btc', main).name, 'BTC');
  assert.equal(matchHlCoin('KPEPE', main).name, 'kPEPE');
  assert.equal(matchHlCoin('BTC-USDC', main).name, 'BTC');
  assert.equal(matchHlCoin('PEPE', main).name, null);
  assert.deepEqual(matchHlCoin('PEPE', main).suggestions, ['kPEPE']);
  const xyz = ['xyz:CL', 'xyz:XYZ100', 'xyz:GOLD'];
  assert.equal(matchHlCoin('XYZ:CL', xyz).name, 'xyz:CL');
  assert.equal(matchHlCoin('xyz:gold', xyz).name, 'xyz:GOLD');
});

test('funding : le long paie un taux positif, le short l\'encaisse', () => {
  const c = [bar(0, 100, 100, 100, 100), bar(1, 100, 100, 100, 100), bar(2, 100, 100, 100, 100)];
  attachFunding(c, [{ t: 1 * 864e5 + 3600e3, rate: 0.001 }, { t: 2 * 864e5 + 3600e3, rate: 0.001 }, { t: -5, rate: 9 }]);
  assert.deepEqual(c.map((k) => k.f), [0, 0.001, 0.001]);
  const opts = { feeBps: 0, slippageBps: 0, capital: 1000, fundingMode: 'real' };
  const long = simulate(c, [1, 1, 1], opts);
  // position de 10 unités à 100 $ ouverte en barre 1 : 2 × 0,1 % de 1000 $ = 2 $
  assert.ok(Math.abs(long.metrics.fundingPaid - 2) < 1e-9);
  assert.ok(Math.abs(long.metrics.finalEquity - 998) < 1e-9);
  const short = simulate(c, [-1, -1, -1], opts);
  assert.ok(Math.abs(short.metrics.finalEquity - 1002) < 1e-9);
  const none = simulate(c, [1, 1, 1], { ...opts, fundingMode: 'none' });
  assert.equal(none.metrics.finalEquity, 1000);
  const fixed = simulate(c, [1, 1, 1], { ...opts, fundingMode: 'fixed', fundingApr: 36.5 });
  assert.ok(fixed.metrics.fundingPaid > 0);
});

test('Polymarket : classement v1 et v2 lus de façon tolérante', () => {
  const v1 = normalizePmLeaderboard([{ rank: '1', proxyWallet: '0xaa', userName: 'A', pnl: 10, vol: 20 }]);
  assert.deepEqual(v1[0], { address: '0xaa', name: 'A', pnl: 10, volume: 20, rank: 1 });
  const v2 = normalizePmLeaderboard({ data: [{ user_id: '0xbb', username: 'B', pnl: '5.5', volume: '9' }] });
  assert.deepEqual(v2[0], { address: '0xbb', name: 'B', pnl: 5.5, volume: 9, rank: 1 });
  assert.deepEqual(normalizePmLeaderboard({ error: 'x' }), []);
});

test('Polymarket API v2 : positions, ordres et noms par défaut', async () => {
  const { normalizePmPosition, normalizePmTrade, pmName } = await import('../js/smartmoney.js');
  // formats réels de data-api.polymarket.com/v2 (la v1 répond 410 « retired »)
  const pos = normalizePmPosition({ title: 'Will X win?', outcome: 'No', current_size: 100, avg_price: 0.5, current_price: 0.8, current_value: 80, unrealized_pnl: 30, percent_pnl: 60, event_slug: 'x' });
  assert.deepEqual(pos, { title: 'Will X win?', outcome: 'No', size: 100, avg: 0.5, cur: 0.8, value: 80, pnl: 30, pnlPct: 60, slug: 'x' });
  const t = normalizePmTrade({ transaction_hash: '0xh', token_id: '7', side: 'BUY', size: 10, price: 0.4, timestamp: 1797456234, title: 'T', outcome: 'Yes', event_slug: 'e' });
  assert.equal(t.id, '0xh-7-BUY');
  assert.equal(t.time, 1797456234000);
  assert.equal(t.notional, 4);
  assert.equal(pmName('0x2c335066FE58fe9237c3d3Dc7b275C2a034a0563-1759935795465'), '');
  assert.equal(pmName('xtxpleasecallme'), 'xtxpleasecallme');
  assert.equal(normalizePmLeaderboard({ data: [{ user_id: '0xcc', user_name: '0x2c335066FE58fe9237c3d3Dc7b275C2a034a0563-1759935795465' }] })[0].name, '');
});
