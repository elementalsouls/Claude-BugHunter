import test from 'node:test';
import assert from 'node:assert/strict';
import handler, { capitalCandles, resetCapitalCache } from '../api/forex.js';

const ENV = { CAPITAL_API_KEY: 'k', CAPITAL_IDENTIFIER: 'id', CAPITAL_PASSWORD: 'pw', CAPITAL_BASE_URL: 'https://fake.capital' };

function fakeCapital({ expireOnce = false } = {}) {
  const calls = [];
  let expired = expireOnce;
  const prices = Array.from({ length: 120 }, (_, i) => {
    const t = new Date(Date.UTC(2026, 11, 18, 0, i)).toISOString().slice(0, 19);
    const p = (v) => ({ bid: v - 0.2, ask: v + 0.2 });
    return { snapshotTimeUTC: t, openPrice: p(3700 + i), highPrice: p(3701 + i), lowPrice: p(3699 + i), closePrice: p(3700.5 + i), lastTradedVolume: 5 };
  });
  globalThis.fetch = async (url, opt = {}) => {
    const u = String(url);
    calls.push(`${opt.method || 'GET'} ${u.replace(ENV.CAPITAL_BASE_URL, '')}`);
    if (u.endsWith('/session')) return new Response('{"currentAccountId":"A"}', { status: 200, headers: { CST: 'c', 'X-SECURITY-TOKEN': 's' } });
    if (u.includes('/prices/GOLD')) {
      if (expired) { expired = false; return new Response('{"errorCode":"error.invalid.session.token"}', { status: 401 }); }
      return new Response(JSON.stringify({ prices }), { status: 200 });
    }
    return new Response('introuvable', { status: 404 });
  };
  return calls;
}

test('or en 1m via Capital.com : prix médian, session réutilisée, cache mémoire', async () => {
  resetCapitalCache();
  const calls = fakeCapital();
  const c = await capitalCandles('XAUUSD', '1m', ENV, 1e12);
  assert.equal(c.length, 120);
  assert.deepEqual(c[0], { time: Date.UTC(2026, 11, 18) / 1000, open: 3700, high: 3701, low: 3699, close: 3700.5, volume: 5 });
  assert.ok(calls.includes('GET /api/v1/prices/GOLD?resolution=MINUTE&max=1000'));
  await capitalCandles('XAUUSD', '1m', ENV, 1e12 + 5e3); // cache mémoire (< 10 s)
  await capitalCandles('XAUUSD', '1m', ENV, 1e12 + 15e3); // nouvelle lecture, même session
  assert.equal(calls.filter((x) => x.includes('/session')).length, 1);
  assert.equal(calls.filter((x) => x.includes('/prices/')).length, 2);
});

test('session Capital.com expirée : une reconnexion puis succès', async () => {
  resetCapitalCache();
  fakeCapital();
  await capitalCandles('XAUUSD', '1h', ENV, 2e12);
  const calls = fakeCapital({ expireOnce: true });
  const c = await capitalCandles('XAUUSD', '1h', ENV, 2e12 + 60e3);
  assert.equal(c.length, 120);
  assert.deepEqual(calls.map((x) => x.split('?')[0]), ['GET /api/v1/prices/GOLD', 'POST /api/v1/session', 'GET /api/v1/prices/GOLD']);
});

test('le relais sert l\'or Capital.com et retombe sur Yahoo sans identifiants', async () => {
  resetCapitalCache();
  const saved = { ...process.env };
  Object.assign(process.env, ENV);
  fakeCapital();
  const out = {};
  const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(c) { out.status = c; return this; }, json(j) { out.json = j; } };
  await handler({ query: { symbol: 'XAUUSD', tf: '1m' } }, res);
  assert.equal(out.status, 200);
  assert.match(out.json.source, /Capital\.com/);
  for (const k of Object.keys(ENV)) delete process.env[k];
  const urls = [];
  globalThis.fetch = async (u) => { urls.push(String(u)); return new Response('{}', { status: 500 }); };
  await handler({ query: { symbol: 'XAUUSD', tf: '1m' } }, res);
  assert.ok(urls[0].includes('finance.yahoo.com') && urls[0].includes('GC%3DF'));
  Object.assign(process.env, saved);
});

test('crypto : relais serveur via le miroir Binance quand le navigateur n\'atteint pas Binance', async () => {
  const urls = [];
  globalThis.fetch = async (u) => {
    urls.push(String(u));
    const rows = Array.from({ length: 3 }, (_, i) => [(1.8e9 + i * 60) * 1000, '100', '101', '99', '100.5', '7']);
    return new Response(JSON.stringify(rows));
  };
  const out = {};
  const res = { setHeader() {}, status(c) { out.status = c; return this; }, json(j) { out.json = j; } };
  await handler({ query: { symbol: 'BTCUSDT', tf: '1m' } }, res);
  assert.equal(out.status, 200);
  assert.equal(urls[0], 'https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=1m&limit=500');
  assert.deepEqual(out.json.candles[0], { time: 1.8e9, open: 100, high: 101, low: 99, close: 100.5, volume: 7 });
  await handler({ query: { symbol: 'PEPEUSDT', tf: '1m' } }, res);
  assert.equal(out.status, 400);
});
