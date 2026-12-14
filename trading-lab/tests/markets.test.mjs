import { test } from 'node:test';
import assert from 'node:assert/strict';
import { baseName, epicCandidates, existingEpics, matchMarkets } from '../lib/markets.js';
import { normalizeMarketList } from '../lib/capital.js';
import { normalizeCopy, manualCopy, runCopy, planCopy, DEFAULT_COPY } from '../lib/server.js';
import { scanStrategy } from '../js/backtest.js';
import { demoCandles } from '../js/data.js';

const LEADER = '0x' + 'ab'.repeat(20);

test('noms Hyperliquid -> epics candidats', () => {
  assert.equal(baseName('kPEPE'), 'PEPE');
  assert.equal(baseName('xyz:TSLA'), 'TSLA');
  assert.deepEqual(epicCandidates('ETH'), ['ETHUSD', 'ETH']);
  assert.deepEqual(epicCandidates('xyz:TSLA'), ['TSLA', 'TSLAUSD']);
  assert.equal(epicCandidates('xyz:CL')[0], 'OIL_CRUDE');
  assert.equal(epicCandidates('xyz:GOLD')[0], 'GOLD');
  assert.equal(epicCandidates('xyz:XYZ100')[0], 'US100');
});

// faux Capital.com : refuse tout lot contenant un epic inconnu (pire cas)
function fakeClient(known) {
  const calls = [];
  return {
    calls,
    async marketsByEpics(epics) {
      calls.push(epics.length);
      if (epics.some((e) => !known.includes(e))) throw new Error('404 epic not found');
      return epics.map((e) => ({ epic: e, name: e, type: 'X', status: 'TRADEABLE' }));
    },
  };
}

test('existingEpics isole les epics inconnus par découpage', async () => {
  const c = fakeClient(['BTCUSD', 'GOLD', 'TSLA']);
  const epics = ['BTCUSD', 'NOPE1', 'GOLD', 'NOPE2', 'TSLA', 'NOPE3'];
  const { found, partial } = await existingEpics(c, epics, { pause: 0 });
  assert.deepEqual([...found.keys()].sort(), ['BTCUSD', 'GOLD', 'TSLA']);
  assert.equal(partial, false);
});

test('matchMarkets : premier candidat existant par actif', async () => {
  const c = fakeClient(['BTCUSD', 'OIL_CRUDE', 'TSLA', 'PEPEUSD']);
  const { matches } = await matchMarkets(c, ['BTC', 'xyz:CL', 'xyz:TSLA', 'kPEPE', 'FOO'], { pause: 0 });
  assert.deepEqual(matches.map((m) => [m.coin, m.epic]), [['BTC', 'BTCUSD'], ['xyz:CL', 'OIL_CRUDE'], ['xyz:TSLA', 'TSLA'], ['kPEPE', 'PEPEUSD']]);
});

test('normalizeMarketList : formats epics et recherche', () => {
  assert.deepEqual(normalizeMarketList({ marketDetails: [{ instrument: { epic: 'GOLD', name: 'Gold', type: 'COMMODITIES' }, snapshot: { marketStatus: 'TRADEABLE' } }] }),
    [{ epic: 'GOLD', name: 'Gold', type: 'COMMODITIES', status: 'TRADEABLE' }]);
  assert.deepEqual(normalizeMarketList({ markets: [{ epic: 'TSLA', instrumentName: 'Tesla', instrumentType: 'SHARES', marketStatus: 'CLOSED' }] }),
    [{ epic: 'TSLA', name: 'Tesla', type: 'SHARES', status: 'CLOSED' }]);
});

test('normalizeCopy / manualCopy : validation des réglages envoyés par la page', () => {
  const c = normalizeCopy({ markets: { BTC: 'btcusd', 'bad coin': 'X', ETH: 'ET H' }, maxPositions: 999 });
  assert.deepEqual(c.markets, { BTC: 'BTCUSD' });
  assert.equal(c.maxPositions, 50);
  assert.equal(c.dryRun, true);
  assert.throws(() => manualCopy({ copy: { leader: 'x', markets: { BTC: 'BTCUSD' } } }), /leader/);
  assert.throws(() => manualCopy({ copy: { leader: LEADER, markets: {} } }), /marché/);
  const base = { leader: LEADER, markets: { BTC: 'BTCUSD' } };
  // plafond absolu de 100 000 $, même si COPY_MAX_USD est plus haut ou capUsd trafiqué
  assert.throws(() => manualCopy({ copy: { ...base, amountUsd: 100001 } }, {}), /plafond/);
  assert.throws(() => manualCopy({ copy: { ...base, amountUsd: 150000, capUsd: 1e9 } }, { COPY_MAX_USD: '1e9' }), /100000 \$/);
  assert.equal(manualCopy({ copy: { ...base, amountUsd: 100000 } }, {}).capUsd, 100000);
  // plafond choisi dans l'application
  assert.throws(() => manualCopy({ copy: { ...base, amountUsd: 5000, capUsd: 1000 } }, {}), /plafond choisi de 1000/);
  // plafond serveur plus bas
  assert.throws(() => manualCopy({ copy: { ...base, amountUsd: 5000 } }, { COPY_MAX_USD: '2000' }), /COPY_MAX_USD/);
  const ok = manualCopy({ copy: { ...base, amountUsd: 5000, capUsd: 10000, dryRun: false } }, {});
  assert.equal(ok.enabled, true);
  assert.equal(ok.dryRun, false);
});

test('runCopy : positions HIP-3 lues sur leur plateforme', async () => {
  const asked = [];
  const r = await runCopy({ copy: { ...DEFAULT_COPY, enabled: true, leader: LEADER, joinExisting: true, markets: { 'xyz:GOLD': 'GOLD' } } }, {
    env: {}, now: Date.now(),
    deps: {
      hlOrders: async () => [],
      hlState: async (_a, dex = '') => { asked.push(dex); return { positions: dex === 'xyz' ? [{ coin: 'xyz:GOLD', size: 2, value: 8000 }] : [] }; },
      hlFills: async () => [],
    },
  });
  assert.deepEqual(asked.sort(), ['', 'xyz']);
  assert.deepEqual(r.actions.map((a) => [a.type, a.epic, a.dir]), [['open', 'GOLD', 1]]);
});

test('scanStrategy : score hors échantillon, avec et sans optimisation', () => {
  const c = demoCandles(800);
  const tuned = scanStrategy(c, 'maCross', {}, false, { tune: true, steps: 3 });
  assert.ok(Number.isFinite(tuned.oos.sharpe) && Number.isFinite(tuned.ins.sharpe));
  assert.ok(tuned.params.fast < tuned.params.slow);
  const plain = scanStrategy(c, 'rsiReversion', {}, true, { tune: false });
  assert.equal(plain.params.period, 14);
});

import { buildJob, CronJobClient } from '../lib/scheduler.js';
import { parseConfig } from '../lib/server.js';

test('parseConfig : config envoyée par le planificateur, nettoyée', () => {
  const c = parseConfig({
    alerts: { minNotional: '5000', wallets: [{ address: LEADER, platform: 'x', label: 'a'.repeat(99) }, { address: 'bad' }] },
    copy: { enabled: true, dryRun: false, leader: LEADER, markets: { BTC: 'BTCUSD' } },
  });
  assert.equal(c.alerts.minNotional, 5000);
  assert.equal(c.alerts.wallets.length, 1);
  assert.equal(c.alerts.wallets[0].platform, 'hyperliquid');
  assert.equal(c.alerts.wallets[0].label.length, 40);
  assert.equal(c.copy.dryRun, false);
});

test('buildJob : POST chaque minute, secret et contournement en en-têtes, config dans le corps', () => {
  const j = buildJob({ url: 'https://x.app/api/cron', secret: 'S'.repeat(32), bypass: 'B', config: { copy: { enabled: true } } });
  assert.equal(j.requestMethod, 1);
  assert.deepEqual(j.schedule.minutes, [-1]);
  assert.equal(j.extendedData.headers.Authorization, `Bearer ${'S'.repeat(32)}`);
  assert.equal(j.extendedData.headers['x-vercel-protection-bypass'], 'B');
  assert.deepEqual(JSON.parse(j.extendedData.body), { scheduled: true, config: { copy: { enabled: true } } });
  assert.equal(buildJob({ url: 'u', secret: 's', config: {} }).extendedData.headers['x-vercel-protection-bypass'], undefined);
});

test('CronJobClient : création puis mise à jour de la même tâche', async () => {
  const calls = [];
  const jobs = [];
  const fake = async (url, init) => {
    calls.push([init.method, url.replace('https://api.cron-job.org', ''), init.headers.Authorization]);
    const body = init.body ? JSON.parse(init.body) : null;
    let out = {};
    if (init.method === 'GET') out = { jobs };
    if (init.method === 'PUT') { jobs.push({ jobId: 7, url: body.job.url, title: body.job.title }); out = { jobId: 7 }; }
    return { ok: true, status: 200, text: async () => JSON.stringify(out) };
  };
  const c = new CronJobClient('KEY', fake);
  const job = buildJob({ url: 'https://x.app/api/cron', secret: 's', config: {} });
  assert.deepEqual(await c.upsert(job, (await c.find(job.url))?.jobId), { jobId: 7, created: true });
  assert.deepEqual(await c.upsert(job, (await c.find(job.url))?.jobId), { jobId: 7, created: false });
  assert.deepEqual(calls.map((x) => `${x[0]} ${x[1]}`), ['GET /jobs', 'PUT /jobs', 'GET /jobs', 'PATCH /jobs/7']);
  assert.equal(calls[0][2], 'Bearer KEY');
  const bad = new CronJobClient('K', async () => ({ ok: false, status: 401, text: async () => '' }));
  await assert.rejects(bad.find('u'), /clé API refusée/);
});

test('runCopy : la valeur de l\'ordre envoyé reste sous le plafond', async () => {
  const log = [];
  const r = await runCopy({ copy: { ...DEFAULT_COPY, enabled: true, dryRun: false, leader: LEADER, joinExisting: true, amountUsd: 100, capUsd: 100, markets: { BTC: 'BTCUSD' } } }, {
    env: { CAPITAL_API_KEY: 'k', CAPITAL_IDENTIFIER: 'i', CAPITAL_PASSWORD: 'p' }, now: Date.now(),
    deps: {
      hlOrders: async () => [],
      hlState: async () => ({ positions: [{ coin: 'BTC', size: 1, value: 1e5 }] }),
      hlFills: async () => [],
      capital: { positions: async () => [], market: async () => ({ status: 'TRADEABLE', bid: 5e4, offer: 5e4, minSize: 0.001, maxSize: 10 }), open: async (o) => { log.push(o); return {}; } },
    },
  });
  assert.equal(log.length, 1);
  assert.ok(log[0].size * 5e4 <= 100);
  assert.ok(!r.actions[0].error);
});

import { simulateCopy, tradeAmount, copyScore } from '../js/copysim.js';
import { stopLevels } from '../lib/server.js';
import { buildJournal } from '../lib/journal.js';
import { normalizeTransaction } from '../lib/capital.js';

const F = (time, coin, side, px, sz, start, closedPnl = 0) => ({ time, coin, side, px, sz, start, closedPnl, fee: 0 });

test('simulateCopy : entrées/sorties sur les changements de sens, coûts inclus', () => {
  const fills = [
    F(1, 'BTC', 'BUY', 100, 1, 0), // ouverture long
    F(2, 'BTC', 'BUY', 105, 1, 1), // renforcement : pas de nouveau trade
    F(3, 'BTC', 'SELL', 110, 2, 2, 15), // clôture
    F(4, 'ETH', 'SELL', 50, 1, 2), // ETH déjà ouvert avant : ignoré tant que pas à plat
    F(5, 'ETH', 'SELL', 50, 2, 1), // retournement en short : nouvelle entrée
    F(6, 'ETH', 'BUY', 55, 1, -1), // clôture du short
  ];
  const s = simulateCopy(fills, { amountUsd: 100, spreadBps: 0, delayBps: 0, financingApr: 0 });
  assert.equal(s.n, 2);
  assert.ok(Math.abs(s.trades[0].pnl - 10) < 1e-9); // +10 % sur 100 $
  assert.ok(Math.abs(s.trades[1].pnl + 10) < 1e-9); // short de 50 à 55 : -10 %
  const withCost = simulateCopy(fills, { amountUsd: 100, spreadBps: 10, delayBps: 0, financingApr: 0 });
  assert.ok(Math.abs(withCost.pnl - (0 - 4 * 0.1)) < 1e-9); // 4 passages × 0,1 %
  const onlyBtc = simulateCopy(fills, { amountUsd: 100, markets: new Set(['BTC']) });
  assert.deepEqual(onlyBtc.trades.map((t) => t.coin), ['BTC']);
});

test('tradeAmount : fixe ou selon la conviction, borné', () => {
  assert.equal(tradeAmount({ amountUsd: 100 }, { leaderValue: 5e5, leaderAccount: 1e6 }), 100);
  const c = { amountUsd: 100, sizing: 'conviction', maxMult: 3 };
  assert.equal(tradeAmount(c, { leaderValue: 1e5, leaderAccount: 1e6 }), 100); // 10 % = base
  assert.equal(tradeAmount(c, { leaderValue: 2e5, leaderAccount: 1e6 }), 200);
  assert.equal(tradeAmount(c, { leaderValue: 9e5, leaderAccount: 1e6 }), 300); // plafonné à ×3
  assert.equal(tradeAmount(c, { leaderValue: 1e3, leaderAccount: 1e6 }), 25); // plancher ×0,25
  assert.equal(tradeAmount(c, { leaderValue: 1e5, leaderAccount: 0 }), 100); // compte inconnu : base
});

test('copyScore : perdant signalé, trop peu de trades', () => {
  assert.equal(copyScore({ n: 2 }).score, null);
  const losing = copyScore({ n: 10, pnl: -50, avgAmount: 100, profitFactor: 0.5, winRate: 0.3, maxDD: -80 });
  assert.match(losing.verdict, /Perdant/);
  const good = copyScore({ n: 30, pnl: 400, avgAmount: 100, profitFactor: 2.5, winRate: 0.65, maxDD: -60 });
  assert.ok(good.score > losing.score);
});

test('stopLevels : stop et objectif dans le bon sens, stop suiveur', () => {
  assert.deepEqual(stopLevels({ dir: 1, price: 100, slPct: 5, tpPct: 10, decimals: 2 }), { stopLevel: 95, profitLevel: 110 });
  assert.deepEqual(stopLevels({ dir: -1, price: 100, slPct: 5, tpPct: 10, decimals: 2 }), { stopLevel: 105, profitLevel: 90 });
  assert.deepEqual(stopLevels({ dir: 1, price: 100, slPct: 3, trailing: true, decimals: 2 }), { trailingStop: true, stopDistance: 3 });
  assert.deepEqual(stopLevels({ dir: 1, price: 100 }), {});
});

test('runCopy : stop-loss envoyé avec l\'ordre et taille selon la conviction', async () => {
  const sent = [];
  await runCopy({ copy: { ...DEFAULT_COPY, enabled: true, dryRun: false, leader: LEADER, joinExisting: true, amountUsd: 100, sizing: 'conviction', slPct: 5, markets: { BTC: 'BTCUSD' } } }, {
    env: { CAPITAL_API_KEY: 'k', CAPITAL_IDENTIFIER: 'i', CAPITAL_PASSWORD: 'p' }, now: Date.now(),
    deps: {
      hlOrders: async () => [],
      hlState: async () => ({ accountValue: 1e6, positions: [{ coin: 'BTC', size: 4, value: 2e5 }] }),
      hlFills: async () => [],
      capital: { positions: async () => [], market: async () => ({ status: 'TRADEABLE', bid: 5e4, offer: 5e4, minSize: 0.001, maxSize: 10, decimals: 1 }), open: async (o) => { sent.push(o); return {}; } },
    },
  });
  assert.equal(sent[0].size, 0.004); // 20 % du compte → ×2 → 200 $ / 50 000 $
  assert.equal(sent[0].stopLevel, 47500);
});

test('journal : gains réalisés, frais de nuit, dépôts ignorés', () => {
  const tx = [
    { dateUtc: '2026-12-01T10:00:00', transactionType: 'TRADE', instrumentName: 'Bitcoin', size: '25.5', currency: 'EUR' },
    { dateUtc: '2026-12-02T10:00:00', transactionType: 'TRADE', instrumentName: 'Bitcoin', size: '-10' },
    { dateUtc: '2026-12-02T22:00:00', transactionType: 'SWAP', instrumentName: 'Bitcoin', size: '-1.5' },
    { dateUtc: '2026-12-03T10:00:00', transactionType: 'DEPOSIT', size: '1000' },
  ].map(normalizeTransaction);
  const j = buildJournal(tx);
  assert.equal(j.trades, 2);
  assert.equal(j.realized, 15.5);
  assert.equal(j.costs, -1.5);
  assert.equal(j.net, 14);
  assert.equal(j.winRate, 0.5);
  assert.equal(j.currency, 'EUR');
  assert.deepEqual(j.curve.map((c) => c.v), [25.5, 14]);
});

const L2 = '0x' + 'cd'.repeat(20);
const L3 = '0x' + 'ef'.repeat(20);

test('normalizeCopy : liste de leaders dédoublonnée, accord minimum borné', () => {
  const c = normalizeCopy({ leader: LEADER, leaders: [L2, LEADER.toUpperCase().replace('0X', '0x'), 'bad', L3], minAgree: 9 });
  assert.deepEqual(c.leaders, [L2, LEADER.toUpperCase().replace('0X', '0x'), L3]);
  assert.equal(c.minAgree, 3);
  assert.equal(normalizeCopy({ leader: LEADER }).leaders.length, 1); // ancien format accepté
});

test('planCopy multi-leaders : majorité, égalité, accord minimum', () => {
  const now = Date.now();
  const copy = { ...DEFAULT_COPY, leaders: [LEADER, L2, L3], joinExisting: true, maxPositions: 10, markets: { BTC: 'BTCUSD', ETH: 'ETHUSD', SOL: 'SOLUSD' } };
  const P = (leader, coin, size) => ({ leader, coin, size, value: Math.abs(size) * 1e4, account: 1e6 });
  const pos = [
    P(LEADER, 'BTC', 1), P(L2, 'BTC', 1), P(L3, 'BTC', -1), // 2 long contre 1 short → long
    P(LEADER, 'ETH', 1), P(L2, 'ETH', -1), // égalité → rien
    P(L3, 'SOL', -1), // un seul leader
  ];
  const plan = (o) => planCopy({ copy: { ...copy, ...o }, leaderPositions: pos, leaderFills: [], mine: [], now });
  const a = plan({ minAgree: 1 });
  assert.deepEqual(a.filter((x) => x.type === 'open').map((x) => [x.epic, x.dir, x.leaders.length]), [['BTCUSD', 1, 2], ['SOLUSD', -1, 1]]);
  assert.match(a.find((x) => x.epic === 'ETHUSD').reason, /désaccord/);
  const b = plan({ minAgree: 2 });
  assert.deepEqual(b.filter((x) => x.type === 'open').map((x) => x.epic), ['BTCUSD']);
  assert.match(b.find((x) => x.epic === 'SOLUSD').reason, /2 requis/);
  // égalité alors qu'on est déjà en position : on garde, pas de clôture
  const c = planCopy({ copy, leaderPositions: pos, leaderFills: [], mine: [{ epic: 'ETHUSD', dir: 1, dealId: 'X' }], now });
  assert.equal(c.filter((x) => x.epic === 'ETHUSD').length, 0);
});

test('runCopy multi-leaders : fraîcheur par leader, leader illisible sans clôture', async () => {
  const now = Date.now();
  const sent = [];
  const closed = [];
  const r = await runCopy({ copy: { ...DEFAULT_COPY, enabled: true, dryRun: false, leaders: [LEADER, L2], markets: { BTC: 'BTCUSD', ETH: 'ETHUSD' } } }, {
    env: { CAPITAL_API_KEY: 'k', CAPITAL_IDENTIFIER: 'i', CAPITAL_PASSWORD: 'p' }, now,
    deps: {
      hlOrders: async () => [],
      hlState: async (addr) => {
        if (addr === L2) throw new Error('timeout');
        return { accountValue: 1e6, positions: [{ coin: 'BTC', size: 1, value: 5e4 }] };
      },
      hlFills: async (addr) => (addr === LEADER ? [{ coin: 'BTC', dir: 'Open Long', time: now - 60e3 }] : []),
      capital: {
        positions: async () => [{ epic: 'ETHUSD', dir: 1, dealId: 'E1', size: 1 }],
        market: async () => ({ status: 'TRADEABLE', bid: 5e4, offer: 5e4, minSize: 0.001, maxSize: 10 }),
        open: async (o) => { sent.push(o.epic); return {}; },
        close: async (id) => { closed.push(id); return true; },
      },
    },
  });
  assert.deepEqual(sent, ['BTCUSD']); // ouverture récente d'un leader lisible
  assert.deepEqual(closed, []); // L2 illisible : ETH n'est pas fermé par erreur
  assert.equal(r.diag.leaderErrors.length, 1);
});

test('CronJobClient : repère les autres tâches actives qui appellent /api/cron', async () => {
  const jobs = [
    { jobId: 1, url: 'https://x.app/api/cron', title: 'Trading Lab — alertes et copy-trading', enabled: true },
    { jobId: 2, url: 'https://x.app/api/cron?dry=0', title: 'ancienne', enabled: true },
    { jobId: 3, url: 'https://old.vercel.app/api/cron', title: 'vieux déploiement', enabled: false },
    { jobId: 4, url: 'https://autre.site/ping', title: 'autre', enabled: true },
  ];
  const c = new CronJobClient('K', async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ jobs }) }));
  const r = await c.findAll('https://x.app/api/cron');
  assert.equal(r.job.jobId, 1);
  assert.deepEqual(r.duplicates.map((j) => j.jobId), [2]);
});

test('scheduler : gardien horaire, réactivation et pause des deux tâches', async () => {
  const { default: handler } = await import('../api/scheduler.js');
  const { buildWatchdog, WATCHDOG_TITLE, JOB_TITLE } = await import('../lib/scheduler.js');
  const w = buildWatchdog({ url: 'https://x.app/api/scheduler', secret: 's', key: 'K', minute: 42 });
  assert.deepEqual(w.schedule.minutes, [42]);
  assert.deepEqual(w.schedule.hours, [-1]);
  assert.equal(w.extendedData.headers['x-cronjob-key'], 'K');
  assert.deepEqual(JSON.parse(w.extendedData.body), { action: 'watchdog' });

  const jobs = [
    { jobId: 1, url: 'https://x.app/api/cron', title: JOB_TITLE, enabled: false },
    { jobId: 2, url: 'https://x.app/api/scheduler', title: WATCHDOG_TITLE, enabled: true },
  ];
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const path = url.replace('https://api.cron-job.org', '');
    calls.push(`${init.method} ${path}`);
    let out = {};
    if (init.method === 'GET' && path === '/jobs') out = { jobs };
    if (init.method === 'GET' && path === '/jobs/1') out = { jobDetails: { enabled: false, extendedData: { body: JSON.stringify({ scheduled: true, config: { copy: { enabled: true, dryRun: false, leader: '0x' + 'ab'.repeat(20), markets: { BTC: 'BTCUSD' } } } }) } } };
    if (init.method === 'PATCH') { const id = +path.split('/')[2]; Object.assign(jobs.find((j) => j.jobId === id), JSON.parse(init.body).job); }
    return { ok: true, status: 200, text: async () => JSON.stringify(out) };
  };
  const env = { ...process.env };
  process.env.CRON_SECRET = 'x'.repeat(32);
  const call = async (body) => {
    let status = 0;
    let json = null;
    await handler({ method: 'POST', headers: { authorization: `Bearer ${'x'.repeat(32)}`, 'x-cronjob-key': 'K', host: 'x.app' }, body }, {
      setHeader() {}, status(c) { status = c; return this; }, json(j) { json = j; return this; },
    });
    return { status, json };
  };
  try {
    // le gardien réactive la tâche désactivée par cron-job.org
    let r = await call({ action: 'watchdog' });
    assert.deepEqual(r.json, { ok: true, job: true, revived: true });
    assert.equal(jobs[0].enabled, true);
    // l'application relit les réglages enregistrés dans la tâche
    jobs[0].enabled = false;
    r = await call({ action: 'config', resume: true });
    assert.equal(r.json.resumed, true);
    assert.equal(r.json.config.copy.markets.BTC, 'BTCUSD');
    // pause volontaire : la tâche ET le gardien sont désactivés
    r = await call({ action: 'pause' });
    assert.equal(jobs[0].enabled, false);
    assert.equal(jobs[1].enabled, false);
    assert.ok(calls.includes('PATCH /jobs/2'));
  } finally {
    globalThis.fetch = realFetch;
    process.env.CRON_SECRET = env.CRON_SECRET;
    if (env.CRON_SECRET === undefined) delete process.env.CRON_SECRET;
  }
});
