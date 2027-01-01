// Copie automatique du meilleur trader du jour : logique pure et passage complet contre de faux
// Hyperliquid, Supabase et Capital.com (aucun réseau).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeRow, ranking, copyablePositions, targetNotionals, firstLoss, reconcile, parisDay } from '../js/copytrade.js';
import { runCopy, resetLeaderboardCache } from '../api/_copy.js';

const row = (addr, day, month = 1000, acct = 50000, week = 0) => ({
  ethAddress: addr, accountValue: String(acct), displayName: null,
  windowPerformances: [['day', { pnl: String(day), roi: String(day / acct) }], ['week', { pnl: String(week), roi: '0' }], ['month', { pnl: String(month), roi: '0' }], ['allTime', { pnl: '5', roi: '0' }]],
});
const pos = (coin, szi, value) => ({ position: { coin, szi: String(szi), positionValue: String(value), entryPx: '1', unrealizedPnl: '0', leverage: { value: 5 } } });

test('classement du jour : gains du jour, compte minimum, gagnant aussi sur le mois', () => {
  const rows = [row('0xA', 500), row('0xB', 900, -50), row('0xC', 700, 10, 5000), row('0xD', 300), row('0xE', -10)];
  assert.deepEqual(ranking(rows, 'day', { minAccount: 10000 }).map((t) => t.address), ['0xa', '0xd']);
  assert.deepEqual(ranking(rows, 'month', { minAccount: 0, n: 2 }).map((t) => t.address), ['0xa', '0xd']);
  assert.equal(normalizeRow(rows[0]).day.pnl, 500);
});

test('positions copiables : seulement les marchés disponibles chez Capital.com', () => {
  const cp = copyablePositions({ marginSummary: { accountValue: '100000' }, assetPositions: [pos('BTC', 0.5, 50000), pos('FARTCOIN', 100, 900), pos('ETH', -2, 8000)] });
  assert.equal(cp.accountValue, 100000);
  assert.deepEqual(cp.positions.map((p) => [p.epic, p.direction]), [['BTCUSD', 'BUY'], ['ETHUSD', 'SELL']]);
});

test('montants : même poids que le trader, plafonnés à l\'exposition maximale', () => {
  const p = [{ coin: 'BTC', notional: 150000 }, { coin: 'ETH', notional: 50000 }];
  const t = targetNotionals(p, 100000, 1000, { maxExposurePct: 100 }); // 200 % chez le trader -> ramené à 100 %
  assert.deepEqual(t.map((x) => Math.round(x.amount)), [750, 250]);
  const t2 = targetNotionals([{ coin: 'BTC', notional: 20000 }], 100000, 1000, { maxExposurePct: 100 });
  assert.equal(Math.round(t2[0].amount), 200);
});

test('trade perdant : première fermeture négative après la sélection', () => {
  const fills = [
    { time: 5, coin: 'BTC', dir: 'Close Long', closedPnl: '-50', fee: '1' },
    { time: 20, coin: 'ETH', dir: 'Open Long', closedPnl: '0', fee: '1' },
    { time: 30, coin: 'SOL', dir: 'Close Short', closedPnl: '40', fee: '1' },
    { time: 40, coin: 'ETH', dir: 'Close Long', closedPnl: '-3', fee: '1' },
  ];
  assert.deepEqual(firstLoss(fills, 10), { time: 40, coin: 'ETH', pnl: -4 });
  assert.equal(firstLoss(fills.slice(0, 3), 10), null);
});

test('rapprochement : ferme ce que le trader n\'a plus, ouvre ce qui manque', () => {
  const ours = [{ coin: 'BTC', direction: 'BUY' }, { coin: 'ETH', direction: 'BUY' }, { coin: 'SOL', direction: 'SELL' }];
  const targets = [{ coin: 'BTC', direction: 'BUY' }, { coin: 'ETH', direction: 'SELL' }, { coin: 'XRP', direction: 'BUY' }];
  const r = reconcile(ours, targets);
  assert.deepEqual(r.close.map((x) => x.coin), ['ETH', 'SOL']);
  assert.deepEqual(r.open.map((x) => `${x.coin}:${x.direction}`), ['ETH:SELL', 'XRP:BUY']);
});

// ---------- passage complet ----------
function world({ state = null, copies = [], capPositions = [], traders, fills = {}, available = 5000 }) {
  const db = { ama_copy_state: state ? [{ id: 1, ...state }] : [], ama_copy_positions: [...copies], ama_copy_history: [] };
  const calls = [];
  const filt = (rows, q) => rows.filter((r) => [...q].every(([k, v]) => {
    if (['select', 'order', 'limit'].includes(k)) return true;
    if (v === 'is.null') return r[k] == null;
    return String(r[k]) === v.replace(/^eq\./, '');
  }));
  const fetchImpl = async (url, opt = {}) => {
    const u = new URL(url); const m = opt.method || 'GET'; const b = opt.body ? JSON.parse(opt.body) : undefined;
    calls.push({ host: u.host, m, path: u.pathname, body: b });
    const json = (j, h = {}) => new Response(JSON.stringify(j), { status: 200, headers: h });
    if (u.host === 'stats-data.hyperliquid.xyz') return json({ leaderboardRows: traders.map((t) => t.row) });
    if (u.host === 'api.hyperliquid.xyz') {
      if (b.type === 'clearinghouseState') { const t = traders.find((x) => x.row.ethAddress.toLowerCase() === b.user); return json({ marginSummary: { accountValue: String(t.acct) }, assetPositions: t.positions }); }
      if (b.type === 'userFillsByTime') {
        const t = traders.find((x) => x.row.ethAddress.toLowerCase() === b.user);
        const all = fills[b.user] || (t?.lastTrade ? [{ time: t.lastTrade, coin: 'BTC', dir: 'Open Long', closedPnl: '0', fee: '0' }] : []);
        return json(all.filter((f) => f.time >= b.startTime));
      }
    }
    if (u.host === 'db.test') {
      const table = u.pathname.split('/').pop(); const q = u.searchParams;
      if (m === 'GET') return json(filt(db[table], q));
      if (m === 'POST') {
        if (table === 'ama_copy_state') db[table] = [{ ...(db[table][0] || {}), ...b }];
        else db[table].push({ id: db[table].length + 1, ...b });
        return new Response(null, { status: 201 });
      }
      if (m === 'PATCH') { filt(db[table], q).forEach((r) => Object.assign(r, b)); return new Response(null, { status: 204 }); }
      if (m === 'DELETE') { const del = filt(db[table], q); db[table] = db[table].filter((r) => !del.includes(r)); return new Response(null, { status: 204 }); }
    }
    if (u.host === 'api.telegram.org') return json({ ok: true });
    const path = u.pathname.replace('/api/v1', '');
    if (path === '/session' && m === 'POST') return json({ currentAccountId: 'A', currencyIsoCode: 'USD', accountInfo: { balance: 1000 } }, { cst: 'c', 'x-security-token': 't' });
    if (path === '/accounts') return json({ accounts: [{ accountId: 'A', currency: 'USD', balance: { balance: 1000, available } }] });
    if (path === '/positions' && m === 'GET') return json({ positions: capPositions });
    if (path.startsWith('/markets/')) return json({ snapshot: { marketStatus: 'TRADEABLE', bid: 99.9, offer: 100, decimalPlacesFactor: 2 }, instrument: { currency: 'USD', lotSize: 1, marginFactor: 50, marginFactorUnit: 'PERCENTAGE' }, dealingRules: { minSizeIncrement: { value: 0.01 }, minDealSize: { value: 0.01 } } });
    if (path === '/positions' && m === 'POST') return json({ dealReference: `ref-${b.epic}` });
    if (path.startsWith('/positions/') && m === 'DELETE') return json({ dealReference: 'refc' });
    if (path.startsWith('/confirms/')) return json({ dealStatus: 'ACCEPTED', level: 100, affectedDeals: [{ dealId: `D-${path.split('-').pop()}` }] });
    return new Response('{}', { status: 404 });
  };
  return { db, calls, fetchImpl };
}
async function withFetch(f, fn) { const old = globalThis.fetch; globalThis.fetch = f; try { return await fn(); } finally { globalThis.fetch = old; } }
const ENV = { CAPITAL_API_KEY: 'k', CAPITAL_IDENTIFIER: 'i', CAPITAL_PASSWORD: 'p', CAPITAL_BASE_URL: 'https://cap.test', AUTOTRADE_ENABLED: 'true', TELEGRAM_BOT_TOKEN: 'b', TELEGRAM_CHAT_ID: '1', SUPABASE_URL: 'https://db.test', SUPABASE_SECRET_KEY: 'sb_secret_x' };
const NOW = Date.parse('2027-01-02T10:00:30Z');
const TRADERS = [
  { row: row('0xAAA', 9000, 20000, 100000), acct: 100000, lastTrade: NOW - 10 * 60e3, positions: [pos('FARTCOIN', 10, 5000)] }, // 1er du jour mais rien de copiable
  { row: row('0xBBB', 7000, 15000, 100000), acct: 100000, lastTrade: NOW - 30 * 60e3, positions: [pos('BTC', 1, 30000), pos('ETH', -1, 10000)] },
];

test('premier passage : choisit le meilleur trader du jour copiable et copie ses positions', async () => {
  resetLeaderboardCache();
  const w = world({ traders: TRADERS });
  const r = await withFetch(w.fetchImpl, () => runCopy(ENV, { now: NOW }));
  assert.equal(r.trader, '0xbbb');
  assert.equal(r.recherche.raison, 'premier choix');
  const orders = w.calls.filter((c) => c.host === 'cap.test' && c.m === 'POST' && c.path.endsWith('/positions'));
  assert.deepEqual(orders.map((o) => [o.body.epic, o.body.direction, o.body.size]), [['BTCUSD', 'BUY', 3], ['ETHUSD', 'SELL', 1]]);
  assert.ok(orders.every((o) => o.body.stopLevel)); // stop de protection
  assert.equal(w.db.ama_copy_positions.length, 2);
  assert.equal(w.db.ama_copy_history[0].trader, '0xbbb');
  assert.equal(w.db.ama_copy_state[0].selected_day, parisDay(NOW));
  assert.ok(w.calls.some((c) => c.host === 'api.telegram.org' && /NOUVEAU trader copié/.test(c.body.text)));
});

test('trade perdant du trader copié : nouvelle recherche, même trader reconduit', async () => {
  resetLeaderboardCache();
  const state = { active: true, trader: '0xbbb', selected_at: new Date(NOW - 3600e3).toISOString(), selected_day: parisDay(NOW), last_fill_ms: NOW - 3600e3, signature: 'BTC:BUY,ETH:SELL', podium_at: new Date(NOW).toISOString(), candidates_at: new Date(NOW - 20 * 60e3).toISOString(), candidates: [] };
  const fills = { '0xbbb': [{ time: NOW - 60e3, coin: 'SOL', dir: 'Close Long', closedPnl: '-500', fee: '2' }] };
  const w = world({ state, traders: TRADERS, fills });
  const r = await withFetch(w.fetchImpl, () => runCopy(ENV, { now: NOW }));
  assert.match(r.recherche.raison, /trade perdant/);
  assert.equal(r.recherche.reconduit, true);
  assert.ok(w.calls.some((c) => c.host === 'api.telegram.org' && /RECONDUIT/.test(c.body.text)));
});

test('positions inchangées : aucune connexion à Capital.com', async () => {
  resetLeaderboardCache();
  const state = { active: true, trader: '0xbbb', selected_at: new Date(NOW - 3600e3).toISOString(), selected_day: parisDay(NOW), last_fill_ms: NOW - 3600e3, signature: 'BTC:BUY,ETH:SELL', podium_at: new Date(NOW).toISOString() };
  const w = world({ state, traders: TRADERS });
  const r = await withFetch(w.fetchImpl, () => runCopy(ENV, { now: NOW + 60e3 }));
  assert.match(r.statut, /aucune position à modifier/);
  assert.ok(!w.calls.some((c) => c.host === 'cap.test'));
});

test('le trader ferme une position : la copie est fermée, les autres positions du compte ne sont jamais touchées', async () => {
  resetLeaderboardCache();
  const traders = [TRADERS[0], { ...TRADERS[1], positions: [pos('BTC', 1, 30000)] }];
  const state = { active: true, trader: '0xbbb', selected_at: new Date(NOW - 3600e3).toISOString(), selected_day: parisDay(NOW), last_fill_ms: NOW, signature: 'BTC:BUY,ETH:SELL', podium_at: new Date(NOW).toISOString() };
  const copies = [{ deal_id: 'C1', coin: 'BTC', epic: 'BTCUSD', direction: 'BUY', trader: '0xbbb' }, { deal_id: 'C2', coin: 'ETH', epic: 'ETHUSD', direction: 'SELL', trader: '0xbbb' }];
  const capPositions = [{ position: { dealId: 'C1', upl: 5 } }, { position: { dealId: 'C2', upl: -3 } }, { position: { dealId: 'MINE', upl: 1 } }];
  const w = world({ state, copies, capPositions, traders });
  w.db.ama_copy_history.push({ id: 1, trader: '0xbbb', ended_at: null, copy_pnl: 0, trades: 0 });
  const r = await withFetch(w.fetchImpl, () => runCopy(ENV, { now: NOW + 60e3 }));
  const dels = w.calls.filter((c) => c.host === 'cap.test' && c.m === 'DELETE').map((c) => c.path.split('/').pop());
  assert.deepEqual(dels, ['C2']);
  assert.deepEqual(w.db.ama_copy_positions.map((p) => p.deal_id), ['C1']);
  assert.equal(w.db.ama_copy_history[0].copy_pnl, -3);
});

test('marge insuffisante : aucun ordre, raison expliquée', async () => {
  resetLeaderboardCache();
  const w = world({ traders: TRADERS, available: -4 });
  const r = await withFetch(w.fetchImpl, () => runCopy(ENV, { now: NOW }));
  assert.ok(!w.calls.some((c) => c.host === 'cap.test' && c.m === 'POST' && c.path.endsWith('/positions')));
  assert.ok(r.actions.every((a) => /marge disponible insuffisante/.test(a.erreur)));
});

test('copie arrêtée par le bouton ou par COPY_ENABLED=false : rien ne se passe', async () => {
  const w = world({ state: { active: false, trader: '0xbbb' }, traders: TRADERS });
  const r = await withFetch(w.fetchImpl, () => runCopy(ENV, { now: NOW }));
  assert.match(r.statut, /arrêtée/);
  assert.equal(w.calls.filter((c) => c.host !== 'db.test').length, 0);
  const r2 = await runCopy({ ...ENV, COPY_ENABLED: 'false' });
  assert.match(r2.statut, /COPY_ENABLED=false/);
});

test('simulation (dry) : aucun ordre, rien enregistré', async () => {
  resetLeaderboardCache();
  const w = world({ traders: TRADERS });
  const r = await withFetch(w.fetchImpl, () => runCopy(ENV, { now: NOW, dry: true }));
  assert.equal(r.trader, '0xbbb');
  assert.ok(r.actions.every((a) => a.statut === 'simulation'));
  assert.ok(!w.calls.some((c) => c.m !== 'GET' && (c.host === 'cap.test' || c.host === 'db.test' || c.host === 'api.telegram.org') && !c.path.endsWith('/session')));
});

test('recherche : un trader inactif depuis plus de 2 h n\'est jamais choisi', async () => {
  resetLeaderboardCache();
  const traders = [
    { row: row('0xCCC', 20000, 30000, 100000), acct: 100000, lastTrade: NOW - 2 * 3600e3 - 60e3, positions: [pos('BTC', 1, 30000)] }, // meilleur, mais inactif depuis 2 h 01
    { row: row('0xDDD', 15000, 30000, 100000), acct: 100000, positions: [pos('SOL', 10, 2000)] }, // aucune exécution récente
    ...TRADERS,
  ];
  const w = world({ traders });
  const r = await withFetch(w.fetchImpl, () => runCopy(ENV, { now: NOW, dry: true }));
  assert.equal(r.trader, '0xbbb');
  assert.equal(r.recherche.inactifs_ecartes, 2);
  // actif il y a 1 h 59 : choisi
  resetLeaderboardCache();
  traders[0].lastTrade = NOW - 2 * 3600e3 + 60e3;
  const r2 = await withFetch(world({ traders }).fetchImpl, () => runCopy(ENV, { now: NOW, dry: true }));
  assert.equal(r2.trader, '0xccc');
});

test('recherche : aucun trader actif -> personne n\'est choisi, nouvelle recherche au passage suivant', async () => {
  resetLeaderboardCache();
  const traders = TRADERS.map((t) => ({ ...t, lastTrade: NOW - 5 * 3600e3 }));
  const r = await withFetch(world({ traders }).fetchImpl, () => runCopy(ENV, { now: NOW, dry: true }));
  assert.match(r.statut, /aucun trader actif/);
  assert.equal(r.trader, undefined);
});

test('trader copié inactif depuis plus de 2 h : retiré, nouvelle recherche, ses copies sont fermées', async () => {
  resetLeaderboardCache();
  const traders = [
    { row: row('0xOLD', 30000, 40000, 100000), acct: 100000, lastTrade: NOW - 3 * 3600e3, positions: [pos('ETH', 1, 10000)] },
    ...TRADERS,
  ];
  const state = { active: true, trader: '0xold', selected_at: new Date(NOW - 4 * 3600e3).toISOString(), selected_day: parisDay(NOW), last_fill_ms: NOW - 3600e3, last_trade_ms: NOW - 2 * 3600e3 - 60e3, signature: 'ETH:BUY', podium_at: new Date(NOW).toISOString() };
  const copies = [{ deal_id: 'E1', coin: 'ETH', epic: 'ETHUSD', direction: 'BUY', trader: '0xold' }];
  const w = world({ state, copies, capPositions: [{ position: { dealId: 'E1', upl: 2 } }], traders });
  w.db.ama_copy_history.push({ id: 1, trader: '0xold', ended_at: null, copy_pnl: 0, trades: 0 });
  const r = await withFetch(w.fetchImpl, () => runCopy(ENV, { now: NOW }));
  assert.match(r.recherche.raison, /inactif depuis plus de 2 h/);
  assert.equal(r.trader, '0xbbb'); // l'ancien, inactif, ne peut pas être reconduit
  assert.equal(w.db.ama_copy_history[0].reason_end, r.recherche.raison);
  assert.ok(w.db.ama_copy_history[0].ended_at);
  // position ETH achat de l'ancien trader fermée (le nouveau est vendeur d'ETH), BTC et ETH vente ouverts
  assert.ok(w.calls.some((c) => c.host === 'cap.test' && c.m === 'DELETE' && c.path.endsWith('/E1')));
  assert.equal(w.db.ama_copy_state[0].last_trade_ms, NOW - 30 * 60e3);
});

test('trader copié actif depuis moins de 2 h : il reste copié', async () => {
  resetLeaderboardCache();
  const state = { active: true, trader: '0xbbb', selected_at: new Date(NOW - 5 * 3600e3).toISOString(), selected_day: parisDay(NOW), last_fill_ms: NOW - 3 * 3600e3, last_trade_ms: NOW - 3 * 3600e3, signature: 'BTC:BUY,ETH:SELL', podium_at: new Date(NOW).toISOString() };
  const fills = { '0xbbb': [{ time: NOW - 90 * 60e3, coin: 'BTC', dir: 'Open Long', closedPnl: '0', fee: '0' }] };
  const w = world({ state, traders: TRADERS, fills });
  const r = await withFetch(w.fetchImpl, () => runCopy(ENV, { now: NOW + 60e3 }));
  assert.equal(r.recherche, undefined);
  assert.match(r.statut, /aucune position à modifier/);
  assert.equal(w.db.ama_copy_state[0].last_trade_ms, NOW - 90 * 60e3);
});
