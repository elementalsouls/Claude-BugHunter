// Sonde des données publiques officielles de Hyperliquid (classement, positions, exécutions) :
// affiche seulement la forme des réponses et le haut du classement public, pour construire la copie de trader.
const LB = 'https://stats-data.hyperliquid.xyz/Mainnet/leaderboard';
const INFO = 'https://api.hyperliquid.xyz/info';
const info = async (body) => (await fetch(INFO, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
const keys = (o) => (o && typeof o === 'object' ? Object.keys(o).join(',') : typeof o);

const t0 = Date.now();
const r = await fetch(LB);
const txt = await r.text();
console.log('leaderboard HTTP', r.status, 'taille', (txt.length / 1e6).toFixed(1), 'Mo', 'durée', Date.now() - t0, 'ms', 'content-type', r.headers.get('content-type'), 'cors', r.headers.get('access-control-allow-origin'));
const lb = JSON.parse(txt);
console.log('clés racine', keys(lb));
const rows = lb.leaderboardRows || lb;
console.log('lignes', rows.length, '| clés ligne', keys(rows[0]));
console.log('exemple windowPerformances', JSON.stringify(rows[0].windowPerformances));
const w = (row, k) => Object.fromEntries(row.windowPerformances)[k];
const top = [...rows].sort((a, b) => +w(b, 'day').pnl - +w(a, 'day').pnl).slice(0, 8);
for (const x of top) console.log('TOP jour', x.ethAddress, x.displayName, 'valeur', Math.round(+x.accountValue), 'jour', Math.round(+w(x, 'day').pnl), 'roi', (+w(x, 'day').roi).toFixed(3), 'semaine', Math.round(+w(x, 'week').pnl), 'mois', Math.round(+w(x, 'month').pnl));
const addr = top[0].ethAddress;
const st = await info({ type: 'clearinghouseState', user: addr });
console.log('clearinghouseState clés', keys(st), '| marginSummary', JSON.stringify(st.marginSummary));
console.log('assetPositions[0]', JSON.stringify(st.assetPositions?.[0]));
console.log('positions', (st.assetPositions || []).map((p) => `${p.position.coin}:${p.position.szi}`).join(' '));
const fills = await info({ type: 'userFillsByTime', user: addr, startTime: Date.now() - 86400e3 });
console.log('fills 24 h', fills.length, '| exemple', JSON.stringify(fills[0]));
const meta = await info({ type: 'meta' });
console.log('univers perps', meta.universe.length, ':', meta.universe.map((u) => u.name).join(' '));
