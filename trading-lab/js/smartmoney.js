// Suivi des portefeuilles « smart money » : Hyperliquid (perps) et Polymarket
// (marchés de prédiction). Données publiques on-chain, sans clé API.

import { hlPost } from './data.js';

export const HL_LEADERBOARD = 'https://stats-data.hyperliquid.xyz/Mainnet/leaderboard';
export const PM_DATA = 'https://data-api.polymarket.com';

export const isAddress = (a) => /^0x[0-9a-fA-F]{40}$/.test((a || '').trim());
export const short = (a) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : '');

// ------------------------------------------------------------ Hyperliquid

let lbCache = null;

/** Classement complet, téléchargé directement (navigateur de bureau, ou repli). */
export async function hlLeaderboard() {
  if (lbCache) return lbCache;
  const r = await fetch(HL_LEADERBOARD);
  if (!r.ok) throw new Error(`Classement Hyperliquid indisponible (${r.status})`);
  lbCache = normalizeLeaderboard(await r.json());
  return lbCache;
}

/**
 * Classement filtré. Passe d'abord par la fonction serveur /api/hl-leaderboard
 * (indispensable sur mobile : fichier énorme et sans CORS), puis, si elle
 * n'existe pas (serveur local), télécharge et filtre dans le navigateur.
 */
export async function hlSmartMoney(filters) {
  const qs = new URLSearchParams({
    window: filters.window,
    minAccount: filters.minAccount,
    minRoi: filters.minRoi,
    minVolume: filters.minVolume,
    consistent: filters.consistent ? '1' : '0',
    sortBy: filters.sortBy,
  });
  try {
    const r = await fetch(`api/hl-leaderboard?${qs}`);
    if (r.ok && (r.headers.get('content-type') || '').includes('json')) return await r.json();
    if (r.status !== 404) {
      const j = await r.json().catch(() => ({}));
      throw new Error(j.error || `Serveur ${r.status}`);
    }
  } catch (e) {
    if (!(e instanceof TypeError) && !(e instanceof SyntaxError)) throw e;
  }
  const all = await hlLeaderboard();
  return { total: all.length, rows: filterSmartMoney(all, filters) };
}

export function normalizeLeaderboard(json) {
  const rows = json.leaderboardRows || json || [];
  return rows.map((row) => {
    const perf = {};
    for (const [win, p] of row.windowPerformances || []) {
      perf[win] = { pnl: +p.pnl, roi: +p.roi, vlm: +p.vlm };
    }
    return {
      address: row.ethAddress,
      name: row.displayName || '',
      accountValue: +row.accountValue,
      perf,
    };
  });
}

/**
 * Filtre « smart money » : on cherche des comptes rentables sur PLUSIEURS
 * horizons (pas seulement un coup de chance), avec une taille minimale et un
 * volume réel (pas un compte dormant).
 */
export function filterSmartMoney(rows, f) {
  const {
    window = 'month',
    minAccount = 100000,
    minRoi = 0.1,
    minVolume = 1e6,
    consistent = true,
    sortBy = 'pnl',
    limit = 100,
  } = f;
  return rows
    .filter((r) => {
      const p = r.perf[window];
      if (!p || r.accountValue < minAccount) return false;
      if (p.roi < minRoi || p.vlm < minVolume) return false;
      if (consistent) {
        // positif sur la semaine, le mois ET depuis le début
        for (const w of ['week', 'month', 'allTime']) if (!(r.perf[w]?.pnl > 0)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (sortBy === 'account') return b.accountValue - a.accountValue;
      return (b.perf[window]?.[sortBy] ?? 0) - (a.perf[window]?.[sortBy] ?? 0);
    })
    .slice(0, limit);
}

/** État d'un compte. `dex` : plateforme HIP-3 (ex. 'xyz'), vide = perps principaux. */
export async function hlState(address, dex = '') {
  const s = await hlPost(dex ? { type: 'clearinghouseState', user: address, dex } : { type: 'clearinghouseState', user: address });
  return {
    accountValue: +(s.marginSummary?.accountValue ?? 0),
    totalNotional: +(s.marginSummary?.totalNtlPos ?? 0),
    positions: (s.assetPositions || []).map(({ position: p }) => ({
      coin: dex && !p.coin.includes(':') ? `${dex}:${p.coin}` : p.coin,
      size: +p.szi,
      side: +p.szi > 0 ? 'LONG' : 'SHORT',
      entry: +p.entryPx,
      value: +p.positionValue,
      upnl: +p.unrealizedPnl,
      roe: +p.returnOnEquity,
      leverage: p.leverage?.value ?? null,
      liq: p.liquidationPx ? +p.liquidationPx : null,
    })),
  };
}

/**
 * Ordres déclencheurs ouverts d'un compte (take-profit / stop-loss attachés aux positions).
 * `side` : sens de l'ordre (1 achat, -1 vente) ; `kind` : 'tp', 'sl' ou '' si non précisé.
 */
export async function hlTriggerOrders(address, dex = '') {
  const rows = await hlPost(dex ? { type: 'frontendOpenOrders', user: address, dex } : { type: 'frontendOpenOrders', user: address });
  return (Array.isArray(rows) ? rows : [])
    .filter((o) => o.isTrigger || +o.triggerPx > 0)
    .map((o) => ({
      coin: dex && !String(o.coin).includes(':') ? `${dex}:${o.coin}` : o.coin,
      side: o.side === 'B' ? 1 : -1,
      triggerPx: +o.triggerPx,
      kind: /take profit/i.test(o.orderType || '') ? 'tp' : /stop/i.test(o.orderType || '') ? 'sl' : '',
    }))
    .filter((o) => o.triggerPx > 0);
}

/**
 * Take-profit et stop-loss d'une position du leader, exprimés en rapport au prix actuel
 * (ex. slRatio 0,95 = stop 5 % sous le prix), pour les transposer sur Capital.com.
 */
export function leaderStops(position, orders) {
  const dir = Math.sign(position.size);
  const mark = Math.abs(position.value / position.size);
  if (!dir || !(mark > 0)) return {};
  const closing = orders.filter((o) => o.coin === position.coin && o.side === -dir);
  const below = closing.filter((o) => o.triggerPx < mark && o.kind !== (dir > 0 ? 'tp' : 'sl'));
  const above = closing.filter((o) => o.triggerPx > mark && o.kind !== (dir > 0 ? 'sl' : 'tp'));
  const nearestBelow = below.sort((a, b) => b.triggerPx - a.triggerPx)[0];
  const nearestAbove = above.sort((a, b) => a.triggerPx - b.triggerPx)[0];
  const sl = dir > 0 ? nearestBelow : nearestAbove;
  const tp = dir > 0 ? nearestAbove : nearestBelow;
  return {
    slRatio: sl ? sl.triggerPx / mark : undefined,
    tpRatio: tp ? tp.triggerPx / mark : undefined,
  };
}

export async function hlFills(address, startTime) {
  // Coût Hyperliquid : 20 points + 1 par tranche de 20 exécutions renvoyées, sur 1 200 par
  // minute et par IP (partagée sur Vercel). `userFills` renvoie toujours les 2 000 dernières
  // (≈ 120 points par leader) : 14 leaders lus 3 fois par minute dépassaient la limite (429).
  // On lit donc seulement la période utile avec `userFillsByTime`, page par page si un leader
  // très actif dépasse 2 000 exécutions dans la fenêtre (les plus récentes ne sont pas perdues).
  if (!startTime) {
    const rows = await hlPost({ type: 'userFills', user: address, aggregateByTime: true });
    return (Array.isArray(rows) ? rows : []).map(normalizeHlFill).sort((a, b) => b.time - a.time);
  }
  const seen = new Map();
  let from = startTime;
  // historique long (journal, diagnostic sur 7 jours) : une seule page, comme avant
  const pages = Date.now() - startTime > 3600e3 ? 1 : 5;
  for (let page = 0; page < pages; page++) {
    const rows = await hlPost({ type: 'userFillsByTime', user: address, startTime: from, aggregateByTime: true });
    const list = Array.isArray(rows) ? rows : [];
    for (const r of list) { const f = normalizeHlFill(r); seen.set(f.id, f); }
    if (list.length < 2000) break;
    const lastT = Math.max(...list.map((r) => +r.time || 0));
    if (!(lastT > from)) break;
    from = lastT; // la même milliseconde est relue : les doublons sont écartés par identifiant
  }
  return [...seen.values()].filter((f) => f.time >= startTime).sort((a, b) => b.time - a.time);
}

/** Coût Hyperliquid estimé d'un passage de copy-trading (points de limite de débit). */
export function hlPassWeight(copy) {
  const leaders = (copy?.leaders || []).length;
  const dexes = new Set(Object.keys(copy?.markets || {}).filter((c) => c.includes(':')).map((c) => c.split(':')[0])).size;
  const perLeader = 2 * (1 + dexes) + 21 + (copy?.stopsMode === 'leader' ? 20 : 0);
  return leaders * perLeader;
}

export function normalizeHlFill(f) {
  return {
    id: `${f.hash}-${f.tid ?? f.oid}`,
    time: f.time,
    coin: f.coin,
    dir: f.dir || (f.side === 'B' ? 'Achat' : 'Vente'),
    side: f.side === 'B' ? 'BUY' : 'SELL',
    px: +f.px,
    sz: +f.sz,
    notional: +f.px * +f.sz,
    closedPnl: +(f.closedPnl ?? 0),
    fee: +(f.fee ?? 0),
    start: f.startPosition !== undefined ? +f.startPosition : undefined, // position avant l'exécution
  };
}

/** Statistiques sur l'historique d'exécutions d'un portefeuille. */
export function fillStats(fills) {
  const closing = fills.filter((f) => f.closedPnl !== 0);
  const wins = closing.filter((f) => f.closedPnl > 0);
  const byCoin = {};
  for (const f of fills) {
    byCoin[f.coin] ??= { coin: f.coin, n: 0, notional: 0, pnl: 0 };
    byCoin[f.coin].n++;
    byCoin[f.coin].notional += f.notional;
    byCoin[f.coin].pnl += f.closedPnl;
  }
  const realized = closing.reduce((a, f) => a + f.closedPnl, 0);
  const fees = fills.reduce((a, f) => a + f.fee, 0);
  const first = fills.length ? Math.min(...fills.map((f) => f.time)) : null;
  return {
    fills: fills.length,
    closes: closing.length,
    winRate: closing.length ? wins.length / closing.length : 0,
    realized,
    fees,
    net: realized - fees,
    since: first,
    coins: Object.values(byCoin).sort((a, b) => b.notional - a.notional),
  };
}

// ------------------------------------------------------------ Polymarket

/** Message d'erreur lisible (l'API v2 renvoie { error, code }). */
async function pmError(r) {
  const j = await r.json().catch(() => ({}));
  return `Polymarket ${r.status}${j.error ? ` : ${String(j.error).slice(0, 160)}` : ''}`;
}

async function pmGet(path, params) {
  const qs = new URLSearchParams(params).toString();
  // 1) relais Vercel (évite les blocages CORS), 2) appel direct en repli
  try {
    const r = await fetch(`api/polymarket?${new URLSearchParams({ path, ...params })}`);
    if (r.ok && (r.headers.get('content-type') || '').includes('json')) return await r.json();
    if (r.status !== 404) throw new Error(await pmError(r));
  } catch (e) {
    if (!(e instanceof TypeError) && !(e instanceof SyntaxError)) throw e;
  }
  const r = await fetch(`${PM_DATA}${path}?${qs}`);
  if (!r.ok) throw new Error(await pmError(r));
  return r.json();
}

/**
 * Classement Polymarket (API v2 : /v2/leaderboard, paramètres time_period / sort_by).
 * La v1 est retirée (HTTP 410). Réponse lue de façon tolérante (noms de champs variables).
 */
export async function pmLeaderboard(period = 'MONTH', limit = 50) {
  const v2period = { DAY: 'day', WEEK: 'week', MONTH: 'month', ALL: 'all' }[period] || 'month';
  // la v1 de l'API Polymarket est retirée (HTTP 410 « Data API v1 has been retired »)
  const attempts = [
    ['/v2/leaderboard', { time_period: v2period, sort_by: 'PNL', category: 'overall', limit }],
  ];
  let lastErr;
  for (const [path, params] of attempts) {
    try {
      const rows = normalizePmLeaderboard(await pmGet(path, params));
      if (rows.length) return rows;
      lastErr = new Error('Classement Polymarket vide');
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(`Classement Polymarket indisponible (${lastErr?.message || 'erreur inconnue'}). L'analyse d'une adresse précise reste possible.`);
}

const pick = (o, keys) => {
  for (const k of keys) if (o?.[k] !== undefined && o[k] !== null && o[k] !== '') return o[k];
  return undefined;
};

export function normalizePmLeaderboard(json) {
  const list = Array.isArray(json) ? json
    : pick(json, ['data', 'leaderboard', 'results', 'rows', 'users', 'traders']) || [];
  if (!Array.isArray(list)) return [];
  return list.map((r, i) => {
    const user = r.user && typeof r.user === 'object' ? r.user : {};
    return {
      address: String(pick(r, ['proxyWallet', 'proxy_wallet', 'user_id', 'userId', 'wallet', 'address']) ?? pick(user, ['proxyWallet', 'proxy_wallet', 'address', 'id']) ?? ''),
      name: pmName(pick(r, ['userName', 'username', 'user_name', 'name', 'pseudonym', 'display_name']) ?? pick(user, ['username', 'name', 'pseudonym'])),
      pnl: +(pick(r, ['pnl', 'profit', 'amount', 'pnl_usd']) ?? 0),
      volume: +(pick(r, ['vol', 'volume', 'volume_usd']) ?? 0),
      rank: +(pick(r, ['rank', 'position']) ?? i + 1),
    };
  }).filter((r) => r.address);
}

/** Nom affichable : Polymarket donne par défaut « 0xAdresse-horodatage », illisible. */
export function pmName(n) {
  const v = String(n ?? '').trim();
  return /^0x[0-9a-f]{40}(-\d+)?$/i.test(v) ? '' : v;
}

/** Liste d'une réponse de l'API v2 ({ data: [...], pagination }) ou d'un tableau brut. */
const pmList = (j) => (Array.isArray(j) ? j : Array.isArray(j?.data) ? j.data : []);

export async function pmPositions(address) {
  // v2 : positions ouvertes triées par valeur actuelle (tri par défaut), 100 au plus
  const rows = pmList(await pmGet('/v2/positions', { user: address, limit: 100 }));
  return rows.map(normalizePmPosition).filter((p) => p.size > 0);
}

export function normalizePmPosition(p) {
  const num = (...k) => +(pick(p, k) ?? 0);
  return {
    title: p.title,
    outcome: p.outcome,
    size: num('current_size', 'size'),
    avg: num('avg_price', 'avgPrice'),
    cur: num('current_price', 'curPrice'),
    value: num('current_value', 'currentValue'),
    pnl: num('unrealized_pnl', 'total_pnl', 'cashPnl'),
    pnlPct: num('percent_pnl', 'percentPnl'),
    slug: p.event_slug || p.eventSlug || p.slug,
  };
}

export async function pmTrades(address, limit = 100) {
  const rows = pmList(await pmGet('/v2/trades', { user: address, limit }));
  return rows.map(normalizePmTrade).sort((a, b) => b.time - a.time);
}

export function normalizePmTrade(t) {
  const hash = t.transaction_hash || t.transactionHash;
  const asset = t.token_id || t.asset;
  return {
    id: `${hash}-${asset}-${t.side}`,
    time: +t.timestamp * 1000,
    title: t.title,
    outcome: t.outcome,
    side: t.side,
    px: +t.price,
    sz: +t.size,
    notional: +t.price * +t.size,
    slug: t.event_slug || t.eventSlug || t.slug,
  };
}

// ------------------------------------------------------------ surveillance

/** Nouveaux évènements = ceux dont l'id n'a jamais été vu. */
export function diffNew(events, seenIds) {
  return events.filter((e) => !seenIds.has(e.id));
}

export function formatAlert(wallet, e) {
  const who = wallet.label || short(wallet.address);
  const usd = `$${Math.round(e.notional).toLocaleString('fr-FR')}`;
  if (wallet.platform === 'polymarket') {
    return `🎯 ${who} — ${e.side} « ${e.outcome} » sur ${e.title} @ ${e.px.toFixed(3)} (${usd})`;
  }
  const pnl = e.closedPnl ? ` · PnL réalisé ${e.closedPnl >= 0 ? '+' : ''}${Math.round(e.closedPnl)} $` : '';
  return `🐋 ${who} — ${e.dir} ${e.coin} ${e.sz} @ ${e.px} (${usd})${pnl}`;
}

export async function fetchWalletEvents(wallet, since) {
  if (wallet.platform === 'polymarket') return pmTrades(wallet.address, 50);
  return hlFills(wallet.address, since);
}

/** Envoi Telegram. `no-cors` : la requête part même si la réponse est illisible. */
export async function sendTelegram(token, chatId, text) {
  if (!token || !chatId) return;
  const body = new URLSearchParams({ chat_id: chatId, text, disable_web_page_preview: 'true' });
  await fetch(`https://api.telegram.org/bot${token}/sendMessage`, { method: 'POST', body, mode: 'no-cors' });
}
