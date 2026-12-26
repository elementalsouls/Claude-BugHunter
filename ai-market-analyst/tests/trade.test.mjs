// « Suivre le plan analyste IA » : ordre du plan affiché, contre un faux Capital.com (aucun réseau).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import handler, { checkPlan } from '../api/trade.js';

const PLAN = { market: 'EURUSD', tf: '1h', side: 'long', entry: 1.1000, stop: 1.0950, tp1: 1.1075, tp2: 1.1150 };

function fake({ positions = [], status = 'TRADEABLE', bid = 1.1001, offer = 1.1002, gsl = false, minG } = {}) {
  const calls = [];
  globalThis.fetch = async (url, opt = {}) => {
    const u = new URL(url); const m = opt.method || 'GET'; const path = u.pathname.replace('/api/v1', '');
    calls.push({ m, path, body: opt.body ? JSON.parse(opt.body) : undefined });
    const json = (j, h = {}) => new Response(JSON.stringify(j), { status: 200, headers: h });
    if (path === '/session' && m === 'POST') return json({ currentAccountId: 'A', currencyIsoCode: 'USD', accountInfo: { balance: 1000 } }, { cst: 'c', 'x-security-token': 't' });
    if (path === '/positions' && m === 'GET') return json({ positions });
    if (path === '/accounts') return json({ accounts: [{ accountId: 'A', currency: 'USD', balance: { balance: 1000 } }] });
    if (path === '/markets/EURUSD') return json({ snapshot: { marketStatus: status, bid, offer, decimalPlacesFactor: 5 }, instrument: { currency: 'USD', lotSize: 1 }, dealingRules: { minSizeIncrement: { value: 1 }, minDealSize: { value: 100 }, ...(minG ? { minGuaranteedStopDistance: { unit: 'POINTS', value: minG } } : {}) } });
    if (path === '/positions' && m === 'POST') {
      if (gsl && !JSON.parse(opt.body).guaranteedStop) return new Response(JSON.stringify({ errorCode: 'error.vallidation.guaranteed-stop-loss.required' }), { status: 400 });
      return json({ dealReference: 'r' });
    }
    if (path.startsWith('/confirms/')) return json({ dealStatus: 'ACCEPTED', level: offer });
    return new Response('{}', { status: 404 });
  };
  return calls;
}

async function call(body, env = {}, key = 's') {
  const old = { ...process.env };
  Object.assign(process.env, { CRON_SECRET: 's', CAPITAL_API_KEY: 'k', CAPITAL_IDENTIFIER: 'i', CAPITAL_PASSWORD: 'p', AUTOTRADE_ENABLED: 'true', RISK_PERCENT: '1' }, env);
  const res = { code: 0, body: null, setHeader() {}, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
  try { await handler({ method: 'POST', headers: { 'x-robot-key': key }, body }, res); } finally { process.env = old; }
  return res;
}

test('plan : contrôles de cohérence et de péremption', () => {
  assert.equal(checkPlan(PLAN, 1.1002), null);
  assert.match(checkPlan({ ...PLAN, stop: 1.11 }), /incohérents/);
  assert.match(checkPlan(PLAN, 1.0940), /stop/);
  assert.match(checkPlan(PLAN, 1.1080), /objectif 1/);
  assert.equal(checkPlan({ ...PLAN, side: 'short', stop: 1.105, tp1: 1.0925, tp2: 1.085 }, 1.0999), null);
});

test('ordre : deux demi-positions aux niveaux du plan, taille selon le risque', async () => {
  const calls = fake();
  const r = await call(PLAN);
  assert.equal(r.code, 200);
  assert.equal(r.body.statut, 'exécuté');
  const orders = calls.filter((c) => c.m === 'POST' && c.path === '/positions').map((c) => c.body);
  assert.equal(orders.length, 2);
  assert.deepEqual(orders.map((o) => o.profitLevel), [1.1075, 1.115]);
  assert.ok(orders.every((o) => o.direction === 'BUY' && o.stopLevel === 1.095));
  // 1 % de 1 000 USD = 10 USD au stop ; distance 1,1002 − 1,0950 = 0,0052 → 1 923 unités
  assert.equal(orders[0].size + orders[1].size, 1923);
});

test('ordre : simulation sans AUTOTRADE_ENABLED', async () => {
  const calls = fake();
  const r = await call(PLAN, { AUTOTRADE_ENABLED: 'false' });
  assert.equal(r.code, 200);
  assert.match(r.body.statut, /simulation/);
  assert.ok(!calls.some((c) => c.m === 'POST' && c.path === '/positions'));
});

test('ordre refusé : clé invalide, position déjà ouverte, marché fermé, plan périmé', async () => {
  fake();
  assert.equal((await call(PLAN, {}, 'x')).code, 401);
  fake({ positions: [{ market: { epic: 'EURUSD' } }] });
  assert.equal((await call(PLAN)).code, 409);
  fake({ status: 'CLOSED' });
  assert.match((await call(PLAN)).body.error, /CLOSED/);
  const calls = fake({ bid: 1.1080, offer: 1.1081 });
  const r = await call(PLAN);
  assert.equal(r.code, 409);
  assert.match(r.body.error, /périmé/);
  assert.ok(!calls.some((c) => c.m === 'POST' && c.path === '/positions'));
  fake();
  assert.equal((await call({ ...PLAN, market: 'NOPE' })).code, 400);
});

test('ordre : compte à stop garanti obligatoire → ordres renvoyés avec stop garanti', async () => {
  const calls = fake({ gsl: true });
  const r = await call(PLAN);
  assert.equal(r.code, 200);
  assert.equal(r.body.statut, 'exécuté');
  const posts = calls.filter((c) => c.m === 'POST' && c.path === '/positions').map((c) => c.body.guaranteedStop);
  assert.deepEqual(posts, [false, true, true]); // un seul essai refusé, puis les deux demi-positions garanties
});

test('ordre : stop garanti obligatoire mais stop trop proche → refus clair, aucun ordre', async () => {
  const calls = fake({ gsl: true, minG: 0.01 });
  const r = await call(PLAN);
  assert.equal(r.code, 409);
  assert.match(r.body.error, /stop garanti/);
  assert.ok(!calls.some((c) => c.m === 'POST' && c.path === '/positions' && c.body.guaranteedStop));
});
