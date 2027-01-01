// Stratégie 55/20 exécutée par le robot, contre un faux Capital.com (aucun réseau).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run, find5520, in5520Window } from '../api/autotrade.js';

const DAY = 86400e3;
const NOW = Date.parse('2026-12-17T00:02:30Z'); // minute 2, juste après la clôture du 16/12
function prices(closes) {
  const start = NOW - closes.length * DAY;
  return { prices: closes.map((c, i) => {
    const t = new Date(start + i * DAY).toISOString().slice(0, 19);
    const p = (v) => ({ bid: v - 0.2, ask: v + 0.2 });
    return { snapshotTimeUTC: t, openPrice: p(c), highPrice: p(c + 1), lowPrice: p(c - 1), closePrice: p(c) };
  }) };
}

function fakeCapital({ closes, positions = [], watchlists = ['Strategie 5520'], gsl = false }) {
  const calls = [];
  const fetchImpl = async (url, opt = {}) => {
    const u = new URL(url); const m = opt.method || 'GET'; const path = u.pathname.replace('/api/v1', '');
    calls.push({ m, path, body: opt.body ? JSON.parse(opt.body) : undefined, host: u.host });
    const json = (j, h = {}) => new Response(JSON.stringify(j), { status: 200, headers: h });
    if (u.host === 'api.telegram.org') return json({ ok: true });
    if (path === '/session' && m === 'POST') return json({ currentAccountId: 'A', currencyIsoCode: 'USD', accountInfo: { balance: 10000 } }, { cst: 'c', 'x-security-token': 't' });
    if (path === '/watchlists' && m === 'POST') {
      const name = JSON.parse(opt.body).name;
      if (name.length > 20) return new Response(JSON.stringify({ errorCode: 'error.size.createwatchlistrequest.name' }), { status: 400 });
      watchlists.push(name);
      return json({ watchlistId: 'w' });
    }
    if (path === '/watchlists') return json({ watchlists: watchlists.map((name, i) => ({ id: String(i), name })) });
    if (path === '/accounts') return json({ accounts: [{ accountId: 'A', currency: 'USD', balance: { balance: 10000 } }] });
    if (path === '/positions' && m === 'GET') return json({ positions });
    if (path.startsWith('/prices/GOLD')) return json(prices(closes));
    if (path === '/markets/GOLD') return json({ snapshot: { marketStatus: 'TRADEABLE', bid: 3999.8, offer: 4000.2, decimalPlacesFactor: 2 }, instrument: { currency: 'USD', lotSize: 1 }, dealingRules: { minSizeIncrement: { value: 0.01 }, minDealSize: { value: 0.01 } } });
    if (gsl && path === '/positions' && m === 'POST' && !JSON.parse(opt.body).guaranteedStop) return new Response(JSON.stringify({ errorCode: 'error.vallidation.guaranteed-stop-loss.required' }), { status: 400 });
    if (path.startsWith('/positions')) return json({ dealReference: 'ref' });
    if (path.startsWith('/confirms/')) return json({ dealStatus: 'ACCEPTED', level: 4000 });
    return new Response('{}', { status: 404 });
  };
  return { calls, fetchImpl };
}

async function withFetch(f, fn) { const old = globalThis.fetch; globalThis.fetch = f; try { return await fn(); } finally { globalThis.fetch = old; } }
const ENV = { CAPITAL_API_KEY: 'k', CAPITAL_IDENTIFIER: 'i', CAPITAL_PASSWORD: 'p', AUTOTRADE_ENABLED: 'true', TELEGRAM_BOT_TOKEN: 'b', TELEGRAM_CHAT_ID: '1' };
const BREAKOUT = [...Array(80).fill(3900), 4000]; // dernière clôture au-dessus du plus haut 55 jours

test('interrupteur 55/20 : nom accepté par Capital.com (court) et mise en marche', async () => {
  const { setRobot, STRATEGY_SWITCH, ROBOT_SWITCH, Capital } = await import('../api/autotrade.js');
  assert.ok(STRATEGY_SWITCH.length <= ROBOT_SWITCH.length);
  const f = fakeCapital({ closes: BREAKOUT, watchlists: [] });
  const on = await withFetch(f.fetchImpl, () => setRobot(new Capital('https://x'), true, STRATEGY_SWITCH));
  assert.equal(on, true);
});

test('fenêtre 55/20 : minute 2 de chaque heure', () => {
  assert.equal(in5520Window(NOW), true);
  assert.equal(in5520Window(NOW + 60e3), false);
});

test('robot 55/20 : ouvre un achat sans objectif avec stop de protection, et prévient sur Telegram', async () => {
  const f = fakeCapital({ closes: BREAKOUT });
  const r = await withFetch(f.fetchImpl, () => run(ENV, { now: NOW }));
  assert.equal(r.robot, 'arrêté (bouton de l\'application)');
  assert.equal(r.strategie5520.statut, 'position ouverte');
  const order = f.calls.find((c) => c.m === 'POST' && c.path === '/positions');
  assert.equal(order.body.direction, 'BUY');
  assert.equal(order.body.size, 2.49); // 100 % de 10 000 USD au prix de 4 000,2
  assert.equal(order.body.profitLevel, undefined);
  assert.ok(order.body.stopLevel < 3899 && order.body.stopLevel > 3700);
  assert.ok(f.calls.some((c) => c.host === 'api.telegram.org' && /ENTRÉE ACHAT/.test(c.body.text)));
  assert.equal(r.signaux.length, 0); // robot 1h arrêté : aucun autre marché analysé
});

test('robot 55/20 : ferme sa position quand la clôture passe sous le plus bas 20 jours', async () => {
  const pos = [{ market: { epic: 'GOLD' }, position: { dealId: 'D1', direction: 'BUY', size: 2, level: 3950, stopLevel: 3700 } }];
  const f = fakeCapital({ closes: [...Array(60).fill(3900), 4000, 4010, 3990, 3800], positions: pos });
  const r = await withFetch(f.fetchImpl, () => run(ENV, { now: NOW }));
  assert.equal(r.strategie5520.statut, 'position fermée');
  assert.ok(f.calls.some((c) => c.m === 'DELETE' && c.path === '/positions/D1'));
  assert.ok(f.calls.some((c) => c.host === 'api.telegram.org' && /SORTIE/.test(c.body.text)));
});

test('robot 55/20 : ne touche pas une position du robot 1h (avec objectif)', () => {
  assert.equal(find5520([{ market: { epic: 'GOLD' }, position: { dealId: 'X', direction: 'BUY', profitLevel: 4100 } }]), null);
});

test('robot 55/20 : simulation sans AUTOTRADE_ENABLED, aucun ordre', async () => {
  const f = fakeCapital({ closes: BREAKOUT });
  const r = await withFetch(f.fetchImpl, () => run({ ...ENV, AUTOTRADE_ENABLED: 'false' }, { now: NOW }));
  assert.equal(r.strategie5520.statut, 'simulation : ordre non envoyé');
  assert.ok(!f.calls.some((c) => c.m === 'POST' && c.path === '/positions'));
  assert.ok(f.calls.some((c) => c.host === 'api.telegram.org' && /simulation/.test(c.body.text)));
});

test('robot 55/20 : interrupteur arrêté, rien n\'est fait', async () => {
  const f = fakeCapital({ closes: BREAKOUT, watchlists: [] });
  const r = await withFetch(f.fetchImpl, () => run(ENV, { now: NOW }));
  assert.equal(r.strategie5520, 'arrêtée');
  assert.ok(!f.calls.some((c) => c.path.startsWith('/prices')));
});

test('robot 55/20 : en dehors de la minute 2, pas de vérification', async () => {
  const f = fakeCapital({ closes: BREAKOUT });
  const r = await withFetch(f.fetchImpl, () => run(ENV, { now: NOW + 120e3 }));
  assert.match(r.strategie5520, /minute 2/);
  assert.ok(!f.calls.some((c) => c.path.startsWith('/prices')));
});

test('robot or 1h : analyse l\'or même avec la 55/20 en marche, sans trader si une position or est ouverte', async () => {
  const f = fakeCapital({ closes: BREAKOUT, watchlists: ['Robot IA actif', 'Strategie 5520'] });
  const r = await withFetch(f.fetchImpl, () => run(ENV, { now: NOW + 120e3 }));
  assert.equal(r.robot, 'en marche');
  assert.ok(f.calls.some((c) => c.path.startsWith('/prices/GOLD')));
  assert.equal(r.risque, '0.5 %');
  const held = [{ market: { epic: 'GOLD' }, position: { dealId: 'D1', direction: 'BUY', size: 2, level: 3950, stopLevel: 3700 } }];
  const g = fakeCapital({ closes: BREAKOUT, positions: held, watchlists: ['Robot IA actif', 'Strategie 5520'] });
  await withFetch(g.fetchImpl, () => run(ENV, { now: NOW + 120e3 }));
  assert.ok(!g.calls.some((c) => c.m === 'POST' && c.path === '/positions'));
});

test('cron /api/autotrade : lance uniquement la copie de trader (simulation : aucun ordre ni message)', async () => {
  const { default: handler } = await import('../api/autotrade.js');
  const f = fakeCapital({ closes: BREAKOUT });
  const old = { ...process.env };
  Object.assign(process.env, ENV, { CRON_SECRET: 's' });
  const res = { code: 0, body: null, setHeader() {}, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
  try {
    await withFetch(f.fetchImpl, () => handler({ headers: { authorization: 'Bearer s' }, query: { force: '1', dry: '1' } }, res));
  } finally { process.env = old; }
  assert.equal(res.code, 200);
  assert.equal(res.body.verification, 'simulation : aucun ordre envoyé');
  assert.match(res.body.statut, /non configurée : SUPABASE_URL/); // robot or 1h et 55/20 ne sont plus lancés
  assert.ok(Number.isFinite(res.body.duree_ms));
  assert.ok(!f.calls.some((c) => c.m === 'POST' && c.path === '/positions'));
  assert.ok(!f.calls.some((c) => c.host === 'api.telegram.org'));
});

test('Telegram : message test et raison d\'un échec, sans jamais renvoyer le jeton', async () => {
  const { telegramSend } = await import('../api/autotrade.js');
  assert.match((await telegramSend({}, 'x')).error, /absent/);
  const ok = await withFetch(async () => new Response('{"ok":true}', { status: 200 }), () => telegramSend({ TELEGRAM_BOT_TOKEN: 'SECRET123', TELEGRAM_CHAT_ID: ' 42 ' }, 'x'));
  assert.equal(ok.ok, true);
  const nf = await withFetch(async () => new Response('{"ok":false,"description":"Bad Request: chat not found"}', { status: 400 }), () => telegramSend({ TELEGRAM_BOT_TOKEN: 'SECRET123', TELEGRAM_CHAT_ID: '1' }, 'x'));
  assert.match(nf.error, /Démarrer/);
  const bad = await withFetch(async () => new Response('{"ok":false}', { status: 401 }), () => telegramSend({ TELEGRAM_BOT_TOKEN: 'SECRET123', TELEGRAM_CHAT_ID: '1' }, 'x'));
  assert.match(bad.error, /jeton/);
  assert.ok(!JSON.stringify([nf, bad]).includes('SECRET123'));
});

test('robot or 1h : ROBOT_1H_ENABLED=false le désactive, même interrupteur allumé ; la 55/20 continue', async () => {
  const OFF = { ...ENV, ROBOT_1H_ENABLED: 'false' };
  const f = fakeCapital({ closes: BREAKOUT, watchlists: ['Robot IA actif'] });
  const r = await withFetch(f.fetchImpl, () => run(OFF, { now: NOW + 120e3 }));
  assert.equal(r.robot, 'désactivé (ROBOT_1H_ENABLED=false)');
  assert.ok(!f.calls.some((c) => c.path.startsWith('/prices')));
  assert.ok(!f.calls.some((c) => c.m === 'POST' && c.path === '/positions'));
  const g = fakeCapital({ closes: BREAKOUT, watchlists: ['Robot IA actif', 'Strategie 5520'] });
  const r2 = await withFetch(g.fetchImpl, () => run(OFF, { now: NOW }));
  assert.equal(r2.strategie5520.statut, 'position ouverte');
  assert.equal(r2.signaux.length, 0);
});

test('robot 55/20 : compte à stop garanti obligatoire → entrée avec stop garanti, stop remonté en garanti', async () => {
  const f = fakeCapital({ closes: BREAKOUT, gsl: true });
  const r = await withFetch(f.fetchImpl, () => run(ENV, { now: NOW }));
  assert.equal(r.strategie5520.statut, 'position ouverte');
  assert.equal(r.strategie5520.ordre.stop_garanti, true);
  const posts = f.calls.filter((c) => c.m === 'POST' && c.path === '/positions');
  assert.deepEqual(posts.map((c) => c.body.guaranteedStop), [false, true]);
  assert.ok(f.calls.some((c) => c.host === 'api.telegram.org' && /\(garanti\)/.test(c.body.text)));
  assert.equal(find5520([{ market: { epic: 'GOLD' }, position: { dealId: 'D', direction: 'BUY', guaranteedStop: true } }]).guaranteedStop, true);
});

test('robot 55/20 : aucun achat tant qu\'une vente sur l\'or est ouverte, puis achat après sa fermeture', async () => {
  const sell = [{ market: { epic: 'GOLD' }, position: { dealId: 'S1', direction: 'SELL', size: 1, level: 3600, stopLevel: 3700, profitLevel: 3500 } }];
  const f = fakeCapital({ closes: BREAKOUT, positions: sell });
  const r = await withFetch(f.fetchImpl, () => run(ENV, { now: NOW }));
  assert.match(r.strategie5520.statut, /vente sur l'or ouverte/);
  assert.ok(!f.calls.some((c) => c.m === 'POST' && c.path === '/positions'));
  assert.ok(f.calls.some((c) => c.host === 'api.telegram.org' && /NON exécuté/.test(c.body.text)));
  // la vente fermée : l'achat est passé au passage suivant
  const g = fakeCapital({ closes: BREAKOUT });
  const r2 = await withFetch(g.fetchImpl, () => run(ENV, { now: NOW + 3600e3 }));
  assert.equal(r2.strategie5520.statut, 'position ouverte');
});

test('journal Supabase : chaque ordre est enregistré pour la notification Claude (clé jamais exposée)', async () => {
  const f = fakeCapital({ closes: BREAKOUT });
  const SB = { ...ENV, SUPABASE_URL: 'https://projet.supabase.co/', SUPABASE_SECRET_KEY: 'sb_secret_XYZ' };
  const rows = [];
  const fetchImpl = async (url, opt = {}) => {
    const u = new URL(url);
    if (u.host === 'projet.supabase.co') { rows.push({ path: u.pathname, headers: opt.headers, body: JSON.parse(opt.body) }); return new Response('', { status: 201 }); }
    return f.fetchImpl(url, opt);
  };
  const r = await withFetch(fetchImpl, () => run(SB, { now: NOW }));
  assert.equal(r.strategie5520.statut, 'position ouverte');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].path, '/rest/v1/ama_robot_orders');
  assert.equal(rows[0].body.source, 'stratégie 55/20');
  assert.match(rows[0].body.message, /ENTRÉE ACHAT exécutée/);
  assert.equal(rows[0].headers.apikey, 'sb_secret_XYZ');
  assert.equal(rows[0].headers.Authorization, undefined);
  assert.ok(!JSON.stringify(r).includes('sb_secret_XYZ'));
  // Supabase injoignable : l'ordre passe quand même
  const g = fakeCapital({ closes: BREAKOUT });
  const r2 = await withFetch(async (url, opt) => (new URL(url).host === 'projet.supabase.co' ? Promise.reject(new Error('réseau')) : g.fetchImpl(url, opt)), () => run(SB, { now: NOW }));
  assert.equal(r2.strategie5520.statut, 'position ouverte');
});

test('bouton « Envoyer un message test » : Telegram + ligne de test Supabase, sans ordre', async () => {
  const { default: robotHandler } = await import('../api/robot.js');
  const calls = [];
  const fetchImpl = async (url, opt = {}) => {
    const u = new URL(url); calls.push({ host: u.host, path: u.pathname, body: opt.body ? JSON.parse(opt.body) : undefined, headers: opt.headers });
    if (u.host === 'api.telegram.org') return new Response('{"ok":true}', { status: 200 });
    if (u.host === 'projet.supabase.co') return new Response('', { status: opt.headers.apikey === 'sb_secret_OK' ? 201 : 401 });
    return new Response('{}', { status: 404 });
  };
  async function press(env) {
    const old = { ...process.env };
    Object.assign(process.env, ENV, { CRON_SECRET: 's', SUPABASE_URL: 'https://projet.supabase.co' }, env);
    const res = { code: 0, body: null, setHeader() {}, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
    try { await withFetch(fetchImpl, () => robotHandler({ method: 'POST', headers: { 'x-robot-key': 's' }, body: { testTelegram: true } }, res)); } finally { process.env = old; }
    return res;
  }
  const ok = await press({ SUPABASE_SECRET_KEY: 'sb_secret_OK' });
  assert.equal(ok.code, 200);
  assert.equal(ok.body.telegram_ok, true);
  assert.equal(ok.body.notification_claude_ok, true);
  const row = calls.find((c) => c.host === 'projet.supabase.co');
  assert.equal(row.body.source, 'test');
  assert.match(row.body.message, /TEST, aucun ordre/);
  assert.ok(!calls.some((c) => c.path.includes('/positions') || c.path.includes('/session')));
  const bad = await press({ SUPABASE_SECRET_KEY: 'sb_secret_FAUX' });
  assert.equal(bad.code, 200);
  assert.equal(bad.body.notification_claude_ok, false);
  assert.match(bad.body.notification_claude, /refuse la clé/);
  assert.ok(!JSON.stringify(bad.body).includes('sb_secret_FAUX'));
});

test('clé Supabase : diagnostic précis du type de clé, sans jamais la renvoyer', async () => {
  const { supabaseKeyProblem, journalSend } = await import('../api/autotrade.js');
  const jwt = (o) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify(o)).toString('base64url')}.sig`;
  const URL_ = 'https://abc123.supabase.co';
  assert.match(supabaseKeyProblem('sb_publishable_XYZ', URL_), /PUBLIQUE/);
  assert.match(supabaseKeyProblem(jwt({ role: 'anon', ref: 'abc123' }), URL_), /PUBLIQUE « anon »/);
  assert.match(supabaseKeyProblem(jwt({ role: 'service_role', ref: 'autre' }), URL_), /autre projet/);
  assert.equal(supabaseKeyProblem(jwt({ role: 'service_role', ref: 'abc123' }), URL_), null);
  assert.equal(supabaseKeyProblem('sb_secret_ABC', URL_), null);
  assert.match(supabaseKeyProblem('n-importe-quoi', URL_), /sb_secret_/);
  // clé publique : refus avant tout appel réseau
  let called = 0;
  const r = await withFetch(async () => { called++; return new Response('', { status: 201 }); }, () => journalSend({ SUPABASE_URL: URL_, SUPABASE_SECRET_KEY: 'sb_publishable_XYZ' }, 'x'));
  assert.equal(called, 0); assert.match(r.error, /PUBLIQUE/); assert.ok(!r.error.includes('XYZ'));
  // guillemets / « Bearer » collés par erreur : nettoyés
  const seen = [];
  const ok = await withFetch(async (u, o) => { seen.push(o.headers.apikey); return new Response('', { status: 201 }); }, () => journalSend({ SUPABASE_URL: `"${URL_}/rest/v1"`, SUPABASE_SECRET_KEY: ' "Bearer sb_secret_ABC" ' }, 'x'));
  assert.equal(ok.ok, true); assert.equal(seen[0], 'sb_secret_ABC');
  // réponses Supabase réelles : droits insuffisants / clé invalide
  const perm = await withFetch(async () => new Response('{"code":"42501","message":"permission denied for table ama_robot_orders"}', { status: 401 }), () => journalSend({ SUPABASE_URL: URL_, SUPABASE_SECRET_KEY: 'sb_secret_ABC' }, 'x'));
  assert.match(perm.error, /n'a pas le droit/);
  const inv = await withFetch(async () => new Response('{"message":"Invalid API key"}', { status: 401 }), () => journalSend({ SUPABASE_URL: URL_, SUPABASE_SECRET_KEY: 'sb_secret_ABC' }, 'x'));
  assert.match(inv.error, /invalide, révoquée/);
  assert.ok(![perm, inv].some((x) => x.error.includes('sb_secret_ABC')));
});
