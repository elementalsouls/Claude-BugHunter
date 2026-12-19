// Stratégie de cassure 55/20 en journalier, achat uniquement (pas de vente à découvert).
// - Entrée : la clôture du jour dépasse le plus haut des 55 jours précédents.
// - Sortie : la clôture du jour passe sous le plus bas des 20 jours précédents.
// Testée sur l'or de 2006 à 2026 (research/m1/rapport-or-journalier-20ans.txt) :
// environ +3,9 %/an après frais de financement CFD, pire baisse −20 %. Pas une garantie.

export const ENTRY_DAYS = 55;
export const EXIT_DAYS = 20;
const DAY = 86400;

// Garde seulement les bougies journalières terminées (la bougie du jour est en cours).
export function closedDaily(candles, nowSec = Date.now() / 1000) {
  return candles.filter((c) => c.time + DAY <= nowSec);
}

// Rejoue la stratégie sur tout l'historique fourni (bougies terminées, de la plus ancienne à la plus récente).
export function breakout5520(candles, { entry = ENTRY_DAYS, exit = EXIT_DAYS } = {}) {
  if (!candles || candles.length <= entry) return null;
  let pos = false;
  let entryPrice = null;
  let entryTime = null;
  const events = [];
  for (let i = entry; i < candles.length; i++) {
    const c = candles[i];
    let hi = -Infinity;
    for (let j = i - entry; j < i; j++) hi = Math.max(hi, candles[j].high);
    let lo = Infinity;
    for (let j = i - exit; j < i; j++) lo = Math.min(lo, candles[j].low);
    if (!pos && c.close > hi) {
      pos = true; entryPrice = c.close; entryTime = c.time;
      events.push({ type: 'entry', time: c.time, price: c.close, level: hi });
    } else if (pos && c.close < lo) {
      pos = false;
      events.push({ type: 'exit', time: c.time, price: c.close, level: lo, pnlPct: (c.close / entryPrice - 1) * 100 });
      entryPrice = null; entryTime = null;
    }
  }
  // Niveaux à surveiller pour la prochaine clôture (calculés avec le dernier jour terminé inclus).
  const n = candles.length;
  const last = candles[n - 1];
  let nextEntry = -Infinity;
  for (let j = n - entry; j < n; j++) nextEntry = Math.max(nextEntry, candles[j].high);
  let nextExit = Infinity;
  for (let j = n - exit; j < n; j++) nextExit = Math.min(nextExit, candles[j].low);
  return {
    pos, entryPrice, entryTime, events,
    lastTime: last.time, lastClose: last.close,
    nextEntry, nextExit,
    lastEvent: events[events.length - 1] || null,
  };
}

// Compare l'état mémorisé dans l'alerte avec le nouvel état ; renvoie l'événement à notifier ou null.
// Au premier passage (prev indéfini), rien n'est notifié : l'alerte mémorise seulement l'état actuel.
export function newEvent5520(prev, st) {
  if (!st || !prev || prev.lastTime === undefined) return null;
  if (st.lastTime <= prev.lastTime) return null;
  const fresh = st.events.filter((e) => e.time > prev.lastTime);
  if (!fresh.length) return null;
  return fresh[fresh.length - 1];
}

// --- Exécution par le robot (serveur) ---
export const STOP_BUFFER = 0.03; // stop de protection 3 % sous le plus bas 20 jours (krach, gap)

/** Niveau du stop de protection pour un état donné (plus bas 20 jours − 3 %). */
export const protectiveStop = (st) => +(st.nextExit * (1 - STOP_BUFFER)).toFixed(2);

/**
 * Taille pour une exposition de `exposurePct` % du solde (100 % = sans effet de levier,
 * comme dans le test sur 20 ans). valeur = taille × lotSize × prix × conversion.
 */
export function exposureSize({ balance, exposurePct, price, lotSize = 1, quoteToAccount = 1, step = 0.01, min, max }) {
  const unit = price * lotSize * quoteToAccount;
  if (!(balance > 0 && exposurePct > 0 && unit > 0)) return { size: 0, reason: 'données de taille invalides' };
  const dec = (String(step).split('.')[1] || '').length;
  let size = +(Math.floor((balance * exposurePct) / 100 / unit / step + 1e-9) * step).toFixed(dec);
  if (max && size > max) size = max;
  if (min && size < min) return { size: 0, reason: `taille ${size} sous le minimum du courtier (${min})` };
  return { size, value: size * unit };
}

/**
 * Décision du robot : compare l'état voulu par la stratégie à la position réellement tenue.
 * holding : la position 55/20 ouverte ({ dealId, stopLevel }) ou null.
 * Renvoie { action: 'open' | 'close' | 'trail' | 'hold' | 'wait', ... }.
 */
export function decide5520(st, holding) {
  if (!st) return { action: 'wait', reason: 'historique journalier insuffisant' };
  const stop = protectiveStop(st);
  if (st.pos && !holding) return { action: 'open', stop };
  if (!st.pos && holding) return { action: 'close' };
  if (st.pos && holding && (!holding.stopLevel || stop > holding.stopLevel)) return { action: 'trail', stop };
  return { action: st.pos ? 'hold' : 'wait' };
}

/** Le dernier jour terminé contient-il un nouvel événement, et sommes-nous dans l'heure qui suit sa clôture ? */
export function freshEvent(st, nowSec = Date.now() / 1000) {
  const ev = st?.lastEvent;
  if (!ev || ev.time !== st.lastTime) return null;
  const since = nowSec - (st.lastTime + DAY);
  return since >= 0 && since < 3600 ? ev : null;
}
