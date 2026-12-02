// Suivi des portefeuilles « smart money » : Hyperliquid (perps) et Polymarket
// (marchés de prédiction). Données publiques on-chain, sans clé API.

import { hlPost } from './data.js';

export const HL_LEADERBOARD = 'https://stats-data.hyperliquid.xyz/Mainnet/leaderboard';
export const PM_DATA = 'https://data-api.polymarket.com';

export const isAddress = (a) => /^0x[0-9a-fA-F]{40}$/.test((a || '').trim());
export const short = (a) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : '');

// ------------------------------------------------------------ Hyperliquid

let lbCache = null;

/** Classement Hyperliquid normalisé. Le fichier est volumineux : mis en cache. */
export async function hlLeaderboard() {
  if (lbCache) return lbCache;
  const r = await fetch(HL_LEADERBOARD);
  if (!r.ok) throw new Error(`Classement Hyperliquid indisponible (${r.status})`);
  const json = await r.json();
  lbCache = normalizeLeaderboard(json);
  return lbCache;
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

export async function hlState(address) {
  const s = await hlPost({ type: 'clearinghouseState', user: address });
  return {
    accountValue: +(s.marginSummary?.accountValue ?? 0),
    totalNotional: +(s.marginSummary?.totalNtlPos ?? 0),
    positions: (s.assetPositions || []).map(({ position: p }) => ({
      coin: p.coin,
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

export async function hlFills(address, startTime) {
  const body = startTime
    ? { type: 'userFillsByTime', user: address, startTime, aggregateByTime: true }
    : { type: 'userFills', user: address, aggregateByTime: true };
  const rows = await hlPost(body);
  return rows.map(normalizeHlFill).sort((a, b) => b.time - a.time);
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

async function pmGet(path, params) {
  const qs = new URLSearchParams(params).toString();
  const r = await fetch(`${PM_DATA}${path}?${qs}`);
  if (!r.ok) throw new Error(`Polymarket ${r.status}`);
  return r.json();
}

export async function pmLeaderboard(period = 'MONTH', limit = 50) {
  const rows = await pmGet('/v1/leaderboard', { timePeriod: period, orderBy: 'PNL', limit });
  return rows.map((r) => ({
    address: r.proxyWallet,
    name: r.userName || r.pseudonym || '',
    pnl: +r.pnl,
    volume: +r.vol,
    rank: +r.rank,
  }));
}

export async function pmPositions(address) {
  const rows = await pmGet('/positions', { user: address, sizeThreshold: 1, limit: 100, sortBy: 'CURRENT' });
  return rows.map((p) => ({
    title: p.title,
    outcome: p.outcome,
    size: +p.size,
    avg: +p.avgPrice,
    cur: +p.curPrice,
    value: +p.currentValue,
    pnl: +p.cashPnl,
    pnlPct: +p.percentPnl,
    slug: p.eventSlug || p.slug,
  }));
}

export async function pmTrades(address, limit = 100) {
  const rows = await pmGet('/trades', { user: address, limit });
  return rows.map(normalizePmTrade).sort((a, b) => b.time - a.time);
}

export function normalizePmTrade(t) {
  return {
    id: `${t.transactionHash}-${t.asset}-${t.side}`,
    time: t.timestamp * 1000,
    title: t.title,
    outcome: t.outcome,
    side: t.side,
    px: +t.price,
    sz: +t.size,
    notional: +t.price * +t.size,
    slug: t.eventSlug || t.slug,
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
