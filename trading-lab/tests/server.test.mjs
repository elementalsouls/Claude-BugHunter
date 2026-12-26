import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkAuth, loadConfig, alertWindow, planCopy, runCopy, runAlerts, DEFAULT_COPY, tradingMode } from '../lib/server.js';
import { CapitalClient, roundSize } from '../lib/capital.js';

const SECRET = 'x'.repeat(32);
const LEADER = '0x' + 'ab'.repeat(20);
const copyCfg = (o = {}) => ({ ...DEFAULT_COPY, enabled: true, leader: LEADER, ...o });

test('auth : refus sans secret, mauvais secret ; accepte le bon', () => {
  assert.equal(checkAuth({ headers: {} }, {}).status, 500);
  assert.equal(checkAuth({ headers: { authorization: 'Bearer nope' } }, { CRON_SECRET: SECRET }).status, 401);
  assert.equal(checkAuth({ headers: { authorization: `Bearer ${SECRET}` } }, { CRON_SECRET: SECRET }).ok, true);
});

test('config : valeurs sûres par défaut', () => {
  const c = loadConfig({});
  assert.equal(c.copy.enabled, false);
  assert.equal(c.copy.dryRun, true);
  assert.throws(() => loadConfig({ TL_CONFIG: '{oops' }));
  assert.equal(tradingMode({ dryRun: false }, { CAPITAL_ENV: 'live' }), 'réel');
  assert.equal(tradingMode({ dryRun: false }, {}), 'démo');
  assert.equal(tradingMode({ dryRun: false }, { CAPITAL_ENV: 'live' }, true), 'simulation');
});

test('fenêtre d\'alerte : minute précédente complète', () => {
  assert.deepEqual(alertWindow(Date.UTC(2026, 0, 1, 12, 1, 7)), { from: Date.UTC(2026, 0, 1, 12, 0), to: Date.UTC(2026, 0, 1, 12, 1) });
});

const now = Date.UTC(2026, 0, 1, 12, 0);
const fresh = [{ coin: 'BTC', time: now - 60e3, dir: 'Open Long' }];

test('copy : ouvre quand le leader vient d\'ouvrir', () => {
  const a = planCopy({ copy: copyCfg(), leaderPositions: [{ coin: 'BTC', size: 2, value: 2e5 }], leaderFills: fresh, mine: [], now });
  assert.deepEqual(a.map((x) => [x.type, x.epic, x.dir]), [['open', 'BTCUSD', 1]]);
});

test('copy : n\'entre pas sur une vieille position (sauf joinExisting)', () => {
  const args = { leaderPositions: [{ coin: 'BTC', size: 2, value: 2e5 }], leaderFills: [], mine: [], now };
  assert.equal(planCopy({ copy: copyCfg(), ...args })[0].type, 'skip');
  assert.equal(planCopy({ copy: copyCfg({ joinExisting: true }), ...args })[0].type, 'open');
});

test('copy : retournement et fermeture', () => {
  const mine = [{ dealId: 'D1', epic: 'BTCUSD', dir: 1, size: 0.01 }];
  const flip = planCopy({ copy: copyCfg(), leaderPositions: [{ coin: 'BTC', size: -2, value: 2e5 }], leaderFills: [{ coin: 'BTC', time: now - 1e3, dir: 'Long > Short' }], mine, now });
  assert.deepEqual(flip.map((x) => [x.type, x.dir]), [['close', 1], ['open', -1]]);
  // le leader a vraiment clôturé il y a 1 min : on ferme
  const flat = planCopy({ copy: copyCfg(), leaderPositions: [], leaderFills: [{ coin: 'BTC', time: now - 60e3, dir: 'Close Long' }], mine, now });
  assert.deepEqual(flat.map((x) => x.type), ['close']);
  // aucune position du leader mais aucune clôture récente (lecture manquée, trade manuel…) : on garde
  const keep = planCopy({ copy: copyCfg(), leaderPositions: [], leaderFills: [], mine, now });
  assert.deepEqual(keep.map((x) => x.type), ['skip']);
  assert.match(keep[0].reason, /conservée/);
  const old = planCopy({ copy: copyCfg(), leaderPositions: [], leaderFills: [{ coin: 'BTC', time: now - 10 * 60e3, dir: 'Close Long' }], mine, now });
  assert.deepEqual(old.map((x) => x.type), ['skip']);
  // une clôture d'un portefeuille qui n'est pas suivi ne compte pas
  const other = planCopy({ copy: copyCfg({ leaders: [LEADER] }), leaderPositions: [], leaderFills: [{ coin: 'BTC', time: now - 1e3, dir: 'Close Long', leader: '0x' + 'cd'.repeat(20) }], mine, now });
  assert.deepEqual(other.map((x) => x.type), ['skip']);
  const same = planCopy({ copy: copyCfg(), leaderPositions: [{ coin: 'BTC', size: 1, value: 1e5 }], leaderFills: [], mine, now });
  assert.equal(same.length, 0);
});

test('copy : limite de positions et petites positions du leader ignorées', () => {
  const mine = [{ dealId: 'D1', epic: 'BTCUSD', dir: 1, size: 0.01 }];
  const lp = [{ coin: 'BTC', size: 1, value: 1e5 }, { coin: 'ETH', size: 5, value: 2e4 }];
  const a = planCopy({ copy: copyCfg({ maxPositions: 1 }), leaderPositions: lp, leaderFills: [{ coin: 'ETH', time: now, dir: 'Open Long' }], mine, now });
  assert.deepEqual(a.map((x) => [x.type, x.epic]), [['skip', 'ETHUSD']]);
  const tiny = planCopy({ copy: copyCfg(), leaderPositions: [{ coin: 'BTC', size: 0.001, value: 100 }], leaderFills: fresh, mine: [], now });
  assert.equal(tiny.length, 0);
});

test('arrondi de taille au pas du marché', () => {
  assert.equal(roundSize(0.012345, 0.001), 0.012);
  assert.equal(roundSize(3.9, 1), 3);
});

function fakeCapital(log) {
  return {
    positions: async () => [{ dealId: 'D9', epic: 'ETHUSD', dir: -1, size: 1 }],
    market: async (epic) => ({ epic, status: 'TRADEABLE', bid: 49990, offer: 50000, minSize: 0.001, maxSize: 10 }),
    open: async (o) => { log.push(['open', o]); return { dealId: 'NEW' }; },
    close: async (id) => { log.push(['close', id]); return true; },
  };
}
const deps = (log) => ({
  hlState: async () => ({ positions: [{ coin: 'BTC', size: 1, value: 1e5 }] }),
  hlFills: async () => [...fresh, { coin: 'ETH', time: now - 30e3, dir: 'Close Short' }],
  hlOrders: async () => [],
  capital: fakeCapital(log),
});
const ENV = { CAPITAL_API_KEY: 'k', CAPITAL_IDENTIFIER: 'i', CAPITAL_PASSWORD: 'p' };

test('runCopy : simulation n\'envoie aucun ordre', async () => {
  const log = [];
  const r = await runCopy({ copy: copyCfg() }, { env: ENV, now, deps: deps(log) });
  assert.equal(r.mode, 'simulation');
  // les clôtures passent en premier : elles libèrent des places
  assert.deepEqual(r.actions.map((a) => [a.type, a.epic]), [['close', 'ETHUSD'], ['open', 'BTCUSD']]);
  assert.equal(r.actions[1].size, 0.002); // 100 $ / 50 000 $
  assert.equal(log.length, 0);
});

test('runCopy : mode démo envoie les ordres', async () => {
  const log = [];
  const r = await runCopy({ copy: copyCfg({ dryRun: false }) }, { env: ENV, now, deps: deps(log) });
  assert.equal(r.mode, 'démo');
  assert.deepEqual(log, [['close', 'D9'], ['open', { epic: 'BTCUSD', dir: 1, size: 0.002 }]]);
  const forced = [];
  await runCopy({ copy: copyCfg({ dryRun: false }) }, { env: ENV, now, forceDry: true, deps: deps(forced) });
  assert.equal(forced.length, 0);
});

test('runCopy : montant sous le minimum → erreur, pas d\'ordre', async () => {
  const log = [];
  const r = await runCopy({ copy: copyCfg({ dryRun: false, amountUsd: 10 }) }, { env: ENV, now, deps: deps(log) });
  assert.match(r.actions.find((a) => a.type === 'open').error, /minimum/);
  assert.equal(log.filter((l) => l[0] === 'open').length, 0);
});

test('runCopy : réel impossible sans identifiants', async () => {
  const r = await runCopy({ copy: copyCfg({ dryRun: false }) }, { env: {}, now, deps: deps([]) });
  assert.equal(r.status, 'erreur');
});

test('runAlerts : seuls les ordres de la minute écoulée et au-dessus du seuil', async () => {
  const cfg = { alerts: { minNotional: 1000, wallets: [{ address: LEADER, platform: 'hyperliquid', label: 'W' }] } };
  const t = Date.UTC(2026, 0, 1, 12, 1, 5);
  const ev = (time, notional) => ({ id: String(time), time, notional, coin: 'BTC', dir: 'Open Long', sz: 1, px: 1, closedPnl: 0 });
  const r = await runAlerts(cfg, { now: t, deps: { hlFills: async () => [ev(Date.UTC(2026, 0, 1, 11, 59, 59), 5e3), ev(Date.UTC(2026, 0, 1, 12, 0, 30), 5e3), ev(Date.UTC(2026, 0, 1, 12, 0, 40), 10), ev(Date.UTC(2026, 0, 1, 12, 1, 1), 5e3)] } });
  assert.equal(r.length, 1);
  assert.match(r[0].text, /W — Open Long BTC/);
});

test('CapitalClient : session, en-têtes et confirmation d\'ordre', async () => {
  const calls = [];
  const fake = async (url, init) => {
    calls.push([init.method, url.replace(/^https:\/\/[^/]+/, ''), init.headers]);
    const H = (h) => ({ get: (k) => h[k] ?? null });
    const json = (b, h = {}) => ({ ok: true, status: 200, headers: H(h), text: async () => JSON.stringify(b) });
    if (url.endsWith('/session')) return json({}, { CST: 'cst', 'X-SECURITY-TOKEN': 'sec' });
    if (url.endsWith('/positions') && init.method === 'POST') return json({ dealReference: 'o_1' });
    if (url.includes('/confirms/o_1')) return json({ dealStatus: 'ACCEPTED', affectedDeals: [{ dealId: 'DEAL' }], level: 50000, size: 0.002 });
    return { ok: false, status: 404, headers: H({}), text: async () => '{"errorCode":"error.not-found"}' };
  };
  const c = new CapitalClient(ENV, fake);
  assert.match(c.base, /demo-api-capital/);
  const r = await c.open({ epic: 'BTCUSD', dir: 1, size: 0.002 });
  assert.equal(r.dealId, 'DEAL');
  assert.equal(calls[0][2]['X-CAP-API-KEY'], 'k');
  assert.equal(calls[1][2].CST, 'cst');
  await assert.rejects(c.request('GET', '/nope'), /error.not-found/);
  assert.match(new CapitalClient({ ...ENV, CAPITAL_ENV: 'live' }, fake).base, /\/\/api-capital/);
});

test('TP/SL du leader : lecture des ordres et transposition', async () => {
  const { leaderStops } = await import('../js/smartmoney.js');
  const { copyStops } = await import('../lib/server.js');
  const pos = { coin: 'BTC', size: 1, value: 100000 };
  const orders = [
    { coin: 'BTC', side: -1, triggerPx: 95000, kind: 'sl' },
    { coin: 'BTC', side: -1, triggerPx: 110000, kind: 'tp' },
    { coin: 'ETH', side: -1, triggerPx: 1, kind: 'sl' },
  ];
  const r = leaderStops(pos, orders);
  assert.equal(r.slRatio, 0.95);
  assert.equal(r.tpRatio, 1.1);
  const lv = copyStops({ stopsMode: 'leader' }, { dir: 1, price: 50000, ...r, decimals: 1 });
  assert.deepEqual(lv, { stopLevel: 47500, profitLevel: 55000 });
  // short : stop au-dessus, objectif en dessous
  const s = leaderStops({ coin: 'BTC', size: -1, value: -100000 }, [{ coin: 'BTC', side: 1, triggerPx: 104000, kind: 'sl' }, { coin: 'BTC', side: 1, triggerPx: 90000, kind: 'tp' }]);
  assert.deepEqual(copyStops({ stopsMode: 'leader' }, { dir: -1, price: 100, ...s, decimals: 2 }), { stopLevel: 104, profitLevel: 90 });
  // pas d'ordres chez le leader : repli sur les % fixes ; mode 'none' : rien
  assert.deepEqual(copyStops({ stopsMode: 'leader', slPct: 2 }, { dir: 1, price: 100, decimals: 2 }), { stopLevel: 98 });
  assert.deepEqual(copyStops({ stopsMode: 'none', slPct: 2 }, { dir: 1, price: 100, ...r }), {});
});

test('runCopy : ouvre avec le TP/SL du leader et aligne les positions existantes', async () => {
  const log = [];
  const d = {
    hlState: async () => ({ positions: [{ coin: 'BTC', size: 1, value: 1e5 }, { coin: 'ETH', size: -10, value: -2e4 }] }),
    hlFills: async () => fresh,
    hlOrders: async () => [
      { coin: 'BTC', side: -1, triggerPx: 90000, kind: 'sl' },
      { coin: 'ETH', side: 1, triggerPx: 2100, kind: 'sl' },
    ],
    capital: {
      ...fakeCapital(log),
      positions: async () => [{ dealId: 'D9', epic: 'ETHUSD', dir: -1, size: 1, bid: 1999, offer: 2000, stopLevel: 2500 }],
      updateStops: async (id, s) => { log.push(['stops', id, s]); return true; },
    },
  };
  const r = await runCopy({ copy: copyCfg({ dryRun: false }) }, { env: ENV, now, deps: d });
  assert.deepEqual(log[0], ['open', { epic: 'BTCUSD', dir: 1, size: 0.002, stopLevel: 45000 }]);
  assert.deepEqual(log[1], ['stops', 'D9', { stopLevel: 2100 }]);
  assert.ok(r.actions.some((a) => a.type === 'stops' && a.done));
});

test('runCopy : TP/SL refusés → position ouverte quand même, sans eux', async () => {
  const log = [];
  let n = 0;
  const d = { ...deps(log), hlOrders: async () => [{ coin: 'BTC', side: -1, triggerPx: 90000, kind: 'sl' }] };
  d.capital = { ...d.capital, positions: async () => [], open: async (o) => { n++; if (o.stopLevel) throw new Error('invalid stop level distance'); log.push(['open', o]); return { dealId: 'X' }; } };
  const r = await runCopy({ copy: copyCfg({ dryRun: false }) }, { env: ENV, now, deps: d });
  assert.equal(n, 2);
  assert.match(r.actions.find((a) => a.type === 'open').note, /sans eux/);
});

test('runCopy : ménage Hyperliquid — au plus 4 requêtes simultanées, ordres TP/SL seulement là où ils servent', async () => {
  const { limiter } = await import('../lib/server.js');
  let active = 0;
  let peak = 0;
  const slow = async (v) => { active++; peak = Math.max(peak, active); await new Promise((r) => setTimeout(r, 5)); active--; return v; };
  const lim = limiter(4);
  await Promise.all(Array.from({ length: 20 }, (_, i) => lim(() => slow(i))));
  assert.equal(peak, 4);

  const orderCalls = [];
  const leaders = Array.from({ length: 6 }, (_, i) => '0x' + String(i + 1).repeat(40));
  await runCopy({ copy: copyCfg({ leaders, markets: { BTC: 'BTCUSD', 'xyz:GOLD': 'GOLD' } }) }, {
    env: ENV, now,
    deps: {
      ...deps([]),
      // seul le 1er leader a une position sur un marché copié, et seulement sur la plateforme principale
      hlState: async (addr, dex) => ({ positions: addr === leaders[0] && !dex ? [{ coin: 'BTC', size: 1, value: 1e5 }, { coin: 'DOGE', size: 1, value: 1e5 }] : [] }),
      hlOrders: async (addr, dex) => { orderCalls.push([addr, dex]); return []; },
    },
  });
  assert.deepEqual(orderCalls, [[leaders[0], '']]);
});

test('runCopy : plateforme HIP-3 illisible — les autres signaux sont copiés, seules ses clôtures attendent', async () => {
  const log = [];
  const r = await runCopy({ copy: copyCfg({ dryRun: false, markets: { BTC: 'BTCUSD', 'xyz:GOLD': 'GOLD', ETH: 'ETHUSD' } }) }, {
    env: ENV, now,
    deps: {
      hlState: async (_a, dex) => { if (dex === 'xyz') throw new Error('429'); return { positions: [{ coin: 'BTC', size: 1, value: 1e5 }] }; },
      hlFills: async () => [...fresh, { coin: 'ETH', time: now - 30e3, dir: 'Close Short' }, { coin: 'xyz:GOLD', time: now - 30e3, dir: 'Close Long' }],
      hlOrders: async () => [],
      capital: { ...fakeCapital(log), positions: async () => [{ dealId: 'D9', epic: 'ETHUSD', dir: -1, size: 1 }, { dealId: 'G1', epic: 'GOLD', dir: 1, size: 1 }] },
    },
  });
  assert.deepEqual(log.map((l) => l[0] === 'close' ? ['close', l[1]] : ['open', l[1].epic]), [['close', 'D9'], ['open', 'BTCUSD']]);
  assert.ok(r.diag.leaderErrors[0].partial);
  assert.match(r.actions.at(-1).reason, /1 clôture\(s\) reportée/);
});

test('cron : résumé du passage, relu depuis une réponse tronquée', async () => {
  const { summarize } = await import('../api/cron.js');
  const { extractSummary } = await import('../lib/scheduler.js');
  const log = [];
  const copy = await runCopy({ copy: copyCfg() }, { env: ENV, now, deps: deps(log) });
  const s = summarize({ copy, passes: [{ at: 900 }, { at: 15400 }] });
  assert.equal(s.mode, 'simulation');
  assert.equal(s.leaders, '1/1');
  assert.equal(s.opened, 1);
  assert.equal(s.closed, 1);
  assert.equal(s.passes, 2);
  const body = JSON.stringify({ summary: s, copy });
  assert.deepEqual(extractSummary(body.slice(0, body.length - 40)), s);
  assert.equal(extractSummary('<html>erreur</html>'), null);
});

test('runCopy : un ordre refusé ne bloque plus une place, la plus récente passe en premier', async () => {
  const log = [];
  const markets = { MELANIA: 'MELANIAUSD', APEX: 'APEX', BTC: 'BTCUSD', ETH: 'ETHUSD' };
  const lp = Object.keys(markets).map((coin) => ({ coin, size: 1, value: 5e5 }));
  const fills = [
    { coin: 'MELANIA', time: now - 60e3, dir: 'Open Long' },
    { coin: 'APEX', time: now - 50e3, dir: 'Open Long' },
    { coin: 'BTC', time: now - 300e3, dir: 'Open Long' },
    { coin: 'ETH', time: now - 400e3, dir: 'Open Long' },
  ];
  const r = await runCopy({ copy: copyCfg({ dryRun: false, maxPositions: 2, markets }) }, {
    env: ENV, now,
    deps: {
      hlState: async () => ({ positions: lp }), hlFills: async () => fills, hlOrders: async () => [],
      capital: {
        ...fakeCapital(log),
        positions: async () => [],
        market: async (epic) => ({ epic, status: epic === 'APEX' ? 'CLOSED' : 'TRADEABLE', bid: 99, offer: 100, minSize: 0.01, maxSize: 1e6 }),
        open: async (o) => { if (o.epic === 'MELANIAUSD') throw new Error('Capital.com POST /positions → 400 : error.invalid.size'); log.push(o.epic); return { dealId: o.epic }; },
      },
    },
  });
  // APEX (la plus récente) puis MELANIA échouent : BTC puis ETH prennent leurs places
  assert.deepEqual(r.actions.filter((a) => a.type === 'open').map((a) => [a.epic, a.error ? 'échec' : 'ok']),
    [['APEX', 'échec'], ['MELANIAUSD', 'échec'], ['BTCUSD', 'ok'], ['ETHUSD', 'ok']]);
  assert.deepEqual(log, ['BTCUSD', 'ETHUSD']);
});

test('runCopy : stop garanti exigé par le compte → nouvel essai avec un stop garanti', async () => {
  const sent = [];
  const d = { ...deps([]), hlOrders: async () => [] };
  d.capital = {
    ...d.capital,
    positions: async () => [],
    open: async (o) => { sent.push(o); if (!o.guaranteedStop) throw new Error('Capital.com POST /positions → 400 : error.vallidation.guaranteed-stop-loss.required'); return { dealId: 'G' }; },
  };
  const r = await runCopy({ copy: copyCfg({ dryRun: false }) }, { env: ENV, now, deps: d });
  const o = r.actions.find((a) => a.type === 'open');
  assert.equal(o.error, undefined);
  assert.equal(sent.length, 2);
  assert.equal(sent[1].guaranteedStop, true);
  assert.equal(sent[1].stopLevel, 45000); // 10 % sous 50 000 $ sans stop prévu
  assert.match(o.note, /stop garanti/);
});

test('runCopy : passé l\'échéance, les ouvertures attendent le passage suivant', async () => {
  const log = [];
  const r = await runCopy({ copy: copyCfg({ dryRun: false }) }, { env: ENV, now, deps: deps(log), deadline: Date.now() - 1 });
  assert.deepEqual(log, [['close', 'D9']]); // les clôtures passent toujours
  assert.match(r.actions.find((a) => a.epic === 'BTCUSD').reason, /reporté/);
  assert.ok(r.diag.timing.total >= 0);
});

test('runAlerts : portefeuilles lus en parallèle, échéance respectée', async () => {
  const wallets = Array.from({ length: 12 }, (_, i) => ({ address: '0x' + String(i % 10).repeat(40), platform: 'hyperliquid', label: `W${i}` }));
  let active = 0;
  let peak = 0;
  const slow = async () => { active++; peak = Math.max(peak, active); await new Promise((r) => setTimeout(r, 30)); active--; return []; };
  const t = Date.now();
  await runAlerts({ alerts: { minNotional: 0, wallets } }, { deps: { hlFills: slow } });
  assert.equal(peak, 4);
  assert.ok(Date.now() - t < 12 * 30); // bien plus rapide qu'un par un
  let calls = 0;
  await runAlerts({ alerts: { minNotional: 0, wallets } }, { deadline: Date.now() - 1, deps: { hlFills: async () => { calls++; return []; } } });
  assert.equal(calls, 0);
});

test('runCopy : un leader trop lent est reporté, les autres sont copiés', async () => {
  const slowLeader = '0x' + 'ee'.repeat(20);
  const log = [];
  const r = await runCopy({ copy: copyCfg({ dryRun: false, leaders: [LEADER, slowLeader] }) }, {
    env: ENV, now, readDeadline: Date.now() + 80,
    deps: {
      ...deps(log),
      hlState: async (addr) => { if (addr === slowLeader) await new Promise((res) => setTimeout(res, 2000)); return { positions: [{ coin: 'BTC', size: 1, value: 1e5 }] }; },
    },
  });
  assert.match(r.diag.leaderErrors[0].error, /trop lente/);
  assert.ok(log.some((l) => l[0] === 'open'));
  assert.ok(!log.some((l) => l[0] === 'close')); // aucune clôture tant qu'un leader est illisible
});

test('cron : withTimeout rend la main à l\'échéance', async () => {
  const { withTimeout } = await import('../api/cron.js');
  assert.equal(await withTimeout(new Promise(() => {}), 20, 'trop tard'), 'trop tard');
  assert.equal(await withTimeout(Promise.resolve('ok'), 1000, 'x'), 'ok');
});

test('hlFills : fenêtre courte lue par période (pas les 2 000 dernières), pages si besoin', async () => {
  const { hlFills } = await import('../js/smartmoney.js');
  const realFetch = globalThis.fetch;
  const calls = [];
  const t0 = Date.now() - 120e3;
  const fill = (i, time) => ({ hash: `h${i}`, tid: i, time, coin: 'BTC', px: '1', sz: '1', side: 'B', dir: 'Open Long' });
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push(body);
    const rows = body.startTime === t0
      ? Array.from({ length: 2000 }, (_, i) => fill(i, t0 + i)) // page pleine : il en reste
      : [fill(1999, t0 + 1999), fill(5000, t0 + 5000)];
    return new Response(JSON.stringify(rows), { status: 200 });
  };
  try {
    const f = await hlFills('0xabc', t0);
    assert.ok(calls.every((c) => c.type === 'userFillsByTime'));
    assert.equal(calls.length, 2);
    assert.equal(f.length, 2001); // doublon de la milliseconde charnière écarté
    assert.equal(f[0].time, t0 + 5000); // la plus récente est bien là
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('cron : nombre de passages limité par le budget Hyperliquid', async () => {
  const { hlPasses } = await import('../api/cron.js');
  const leaders = (n) => Array.from({ length: n }, (_, i) => `0x${String(i).padStart(40, '1')}`);
  const cfg = (n, wallets = 0) => ({ copy: { enabled: true, leaders: leaders(n), markets: { BTC: 'BTCUSD' }, stopsMode: 'leader' }, alerts: { wallets: Array.from({ length: wallets }, () => ({ platform: 'hyperliquid' })) } });
  assert.equal(hlPasses(cfg(2)), 3);
  assert.equal(hlPasses(cfg(14)), 1); // 14 leaders avec TP/SL : un seul passage par minute
  assert.equal(hlPasses(cfg(30, 40)), 1); // jamais moins d'un passage
});

test('runCopy : historique d\'un leader en 429 → ses positions restent copiées, aucune clôture', async () => {
  const log = [];
  const r = await runCopy({ copy: copyCfg({ dryRun: false }) }, {
    env: ENV, now,
    deps: {
      ...deps(log),
      hlFills: async () => { throw new Error('Hyperliquid a refusé la requête (429).'); },
    },
  });
  assert.notEqual(r.status, 'erreur');
  assert.match(r.diag.leaderErrors[0].error, /historique illisible/);
  assert.ok(!log.some((l) => l[0] === 'close'));
});

test('Capital.com : journal d\'activité normalisé (ouvertures et clôtures)', async () => {
  const { normalizeActivity } = await import('../lib/capital.js');
  const o = normalizeActivity({ dateUTC: '2026-12-23T10:00:00', epic: 'BTCUSD', dealId: 'D1', source: 'USER', type: 'POSITION', status: 'ACCEPTED',
    details: { marketName: 'Bitcoin', direction: 'BUY', size: 0.01, level: 95000, stopLevel: 93000, profitLevel: 99000, currency: 'USD', actions: [{ actionType: 'POSITION_OPENED' }] } });
  assert.equal(o.time, Date.UTC(2026, 11, 23, 10));
  assert.ok(o.opened && !o.closed);
  assert.deepEqual([o.dir, o.size, o.level, o.stopLevel, o.profitLevel], ['BUY', 0.01, 95000, 93000, 99000]);
  const c = normalizeActivity({ dateUTC: '2026-12-23T11:00:00', epic: 'BTCUSD', details: { actions: [{ actionType: 'POSITION_CLOSED' }] } });
  assert.ok(c.closed && !c.opened);
});
