// Copie automatique du meilleur trader du jour (classement officiel Hyperliquid) — logique pure, testable.
// Aucune donnée de compte ici : uniquement des calculs sur les données publiques et les positions.

/** Marchés Hyperliquid (perpétuels) → épics Capital.com. Seuls ceux-ci sont copiés. */
export const COIN_EPICS = {
  BTC: 'BTCUSD', ETH: 'ETHUSD', SOL: 'SOLUSD', XRP: 'XRPUSD', DOGE: 'DOGEUSD', ADA: 'ADAUSD',
  AVAX: 'AVAXUSD', LINK: 'LINKUSD', DOT: 'DOTUSD', BNB: 'BNBUSD', LTC: 'LTCUSD', BCH: 'BCHUSD',
  TRX: 'TRXUSD', XLM: 'XLMUSD', UNI: 'UNIUSD', AAVE: 'AAVEUSD', NEAR: 'NEARUSD', ATOM: 'ATOMUSD',
  ETC: 'ETCUSD', FIL: 'FILUSD', APT: 'APTUSD', ARB: 'ARBUSD', OP: 'OPUSD', SUI: 'SUIUSD',
  HBAR: 'HBARUSD', ALGO: 'ALGOUSD', ICP: 'ICPUSD', INJ: 'INJUSD', TON: 'TONUSD', PAXG: 'GOLD',
};

export const WINDOWS = { day: 'Jour', week: 'Semaine', month: 'Mois', allTime: 'Depuis toujours' };

const num = (x) => (Number.isFinite(+x) ? +x : 0);

/** Ligne du classement officiel → trader normalisé. */
export function normalizeRow(row) {
  const wp = Object.fromEntries(row.windowPerformances || []);
  const win = (k) => ({ pnl: num(wp[k]?.pnl), roi: num(wp[k]?.roi), vlm: num(wp[k]?.vlm) });
  return {
    address: String(row.ethAddress || '').toLowerCase(), name: row.displayName || null,
    accountValue: num(row.accountValue), day: win('day'), week: win('week'), month: win('month'), allTime: win('allTime'),
  };
}

/**
 * Classement filtré : gains > 0 sur la fenêtre, compte d'au moins minAccount USD, et (pour le jour)
 * gagnant aussi sur le mois, pour écarter les comptes qui n'ont eu qu'un coup de chance.
 */
export function ranking(rows, window = 'day', { minAccount = 10000, n = 50 } = {}) {
  return rows.map((r) => (r.address ? r : normalizeRow(r)))
    .filter((t) => t.address && t.accountValue >= minAccount && t[window].pnl > 0 && (window !== 'day' || t.month.pnl > 0))
    .sort((a, b) => b[window].pnl - a[window].pnl)
    .slice(0, n);
}

/** Positions ouvertes d'un trader (réponse clearinghouseState) → positions copiables sur Capital.com. */
export function copyablePositions(state) {
  const accountValue = num(state?.marginSummary?.accountValue);
  const out = [];
  for (const { position: p } of state?.assetPositions || []) {
    const szi = num(p?.szi);
    const epic = COIN_EPICS[p?.coin];
    if (!szi || !epic) continue;
    out.push({
      coin: p.coin, epic, direction: szi > 0 ? 'BUY' : 'SELL', size: Math.abs(szi),
      notional: Math.abs(num(p.positionValue)), entry: num(p.entryPx), pnl: num(p.unrealizedPnl), leverage: num(p.leverage?.value),
    });
  }
  return { accountValue, positions: out, all: (state?.assetPositions || []).length };
}

/** Signature des positions copiées (marché + sens) : un changement déclenche une mise à jour. */
export const signature = (positions) => positions.map((p) => `${p.coin}:${p.direction}`).sort().join(',');

/**
 * Montant (devise du compte) à engager par position : même poids que chez le trader
 * (valeur de la position / valeur de son compte), plafonné au total à maxExposurePct % du solde.
 */
export function targetNotionals(positions, traderAccountValue, balance, { maxExposurePct = 100 } = {}) {
  if (!(traderAccountValue > 0) || !(balance > 0)) return [];
  const raw = positions.map((p) => ({ ...p, weight: p.notional / traderAccountValue }));
  const total = raw.reduce((s, p) => s + p.weight, 0);
  const cap = maxExposurePct / 100;
  const scale = total > cap ? cap / total : 1;
  return raw.map((p) => ({ ...p, amount: p.weight * scale * balance }));
}

/**
 * Premier trade perdant du trader depuis sinceMs (exécutions userFillsByTime) : une fermeture
 * dont le résultat réalisé, frais déduits, est négatif.
 */
export function firstLoss(fills, sinceMs) {
  for (const f of [...(fills || [])].sort((a, b) => a.time - b.time)) {
    if (f.time <= sinceMs) continue;
    const closed = num(f.closedPnl);
    if (/close/i.test(f.dir || '') && closed - num(f.fee) < 0) return { time: f.time, coin: f.coin, pnl: +(closed - num(f.fee)).toFixed(2) };
  }
  return null;
}

/**
 * Rapprochement : positions de copie à fermer (marché plus copié ou sens inversé) et positions à ouvrir
 * (marché copié sans position de copie). Les tailles ne sont pas réajustées en continu (frais).
 */
export function reconcile(ours, targets) {
  const want = new Map(targets.map((t) => [t.coin, t]));
  const close = ours.filter((o) => want.get(o.coin)?.direction !== o.direction);
  const kept = new Set(ours.filter((o) => !close.includes(o)).map((o) => o.coin));
  const open = targets.filter((t) => !kept.has(t.coin));
  return { close, open };
}

/** Date du jour à Paris (AAAA-MM-JJ) : le « meilleur trader du jour » change chaque jour à minuit. */
export const parisDay = (ms) => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));

/** Couleurs d'avatar déterministes à partir de l'adresse (identicône). */
export function avatarColors(address) {
  let h = 0;
  for (const ch of String(address)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return [h % 360, (h >> 9) % 360];
}

export const shortAddress = (a) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : '—');
