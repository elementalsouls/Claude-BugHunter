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
