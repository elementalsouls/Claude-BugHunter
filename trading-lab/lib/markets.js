// Correspondance entre les perps Hyperliquid et les marchés (epics) Capital.com.
//
// Le copy-trading recopie un portefeuille Hyperliquid : seuls les actifs présents
// sur les DEUX plateformes peuvent être copiés. On liste donc tous les perps
// Hyperliquid (y compris les marchés HIP-3 : actions, matières premières…),
// puis on demande à Capital.com lesquels de leurs epics candidats existent.

import { hlAllPerps } from '../js/data.js';

export { hlAllPerps };

// Noms Hyperliquid -> epics Capital.com connus (le reste est deviné).
const ALIASES = {
  BTC: ['BTCUSD'],
  CL: ['OIL_CRUDE'],
  WTI: ['OIL_CRUDE'],
  OIL: ['OIL_CRUDE'],
  BRENTOIL: ['OIL_BRENT'],
  BRENT: ['OIL_BRENT'],
  NATGAS: ['NATURALGAS'],
  NG: ['NATURALGAS'],
  GOLD: ['GOLD'],
  PAXG: ['GOLD'],
  XAU: ['GOLD'],
  SILVER: ['SILVER'],
  XAG: ['SILVER'],
  COPPER: ['COPPER'],
  PLATINUM: ['PLATINUM'],
  PALLADIUM: ['PALLADIUM'],
  XYZ100: ['US100'],
  NDX: ['US100'],
  NASDAQ: ['US100'],
  SP500: ['US500'],
  SPX: ['US500'],
  US500: ['US500'],
  DJI: ['US30'],
  DOW: ['US30'],
  EUR: ['EURUSD'],
  GBP: ['GBPUSD'],
  JPY: ['USDJPY'],
  DXY: ['DXY'],
};

/** Nom de base d'un actif Hyperliquid : sans préfixe HIP-3 ni préfixe « k » (×1000). */
export function baseName(coin) {
  let b = String(coin).split(':').pop();
  if (/^k[A-Z0-9]{2,}$/.test(b)) b = b.slice(1); // kPEPE -> PEPE
  b = b.replace(/^1000+/, '');
  return b.toUpperCase();
}

/** Epics Capital.com plausibles pour un actif Hyperliquid, du plus probable au moins probable. */
export function epicCandidates(coin) {
  const b = baseName(coin);
  const out = [...(ALIASES[b] || [])];
  const hip3 = String(coin).includes(':');
  // HIP-3 : surtout des actions (ticker tel quel) ; principal : des cryptos (XXXUSD)
  const guesses = hip3 ? [b, `${b}USD`] : [`${b}USD`, b];
  for (const g of guesses) if (!out.includes(g)) out.push(g);
  return out.filter((e) => /^[A-Z0-9_.-]{1,40}$/.test(e));
}

export const isEpic = (e) => typeof e === 'string' && /^[A-Za-z0-9_.-]{1,40}$/.test(e);

/**
 * Vérifie auprès de Capital.com quels epics existent. Requêtes par lots de 50 ;
 * si un lot est refusé (epic inconnu), on le coupe en deux jusqu'à isoler les fautifs.
 * Renvoie Map(epic -> { epic, name, type, status }).
 */
export async function existingEpics(client, epics, { deadline = Date.now() + 40e3, pause = 110 } = {}) {
  const found = new Map();
  const queue = [];
  for (let i = 0; i < epics.length; i += 50) queue.push(epics.slice(i, i + 50));
  let partial = false;
  while (queue.length) {
    if (Date.now() > deadline) { partial = true; break; }
    const batch = queue.shift();
    try {
      for (const m of await client.marketsByEpics(batch)) found.set(m.epic, m);
    } catch {
      if (batch.length > 1) {
        const h = Math.ceil(batch.length / 2);
        queue.unshift(batch.slice(0, h), batch.slice(h));
      }
    }
    if (pause) await new Promise((r) => setTimeout(r, pause));
  }
  return { found, partial };
}

/** Associe chaque actif Hyperliquid à son premier epic candidat existant. */
export async function matchMarkets(client, coins, opts) {
  const cands = new Map(coins.map((c) => [c, epicCandidates(c)]));
  const all = [...new Set([...cands.values()].flat())];
  const { found, partial } = await existingEpics(client, all, opts);
  const matches = [];
  for (const [coin, list] of cands) {
    const epic = list.find((e) => found.has(e));
    if (epic) matches.push({ coin, ...found.get(epic) });
  }
  return { matches, partial, checked: coins.length };
}
