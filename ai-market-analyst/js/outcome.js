// Issue d'une position (ou d'un signal) au fil des bougies suivantes.

/**
 * `levels[0]` est la clé du stop, les suivantes les objectifs, du plus proche au plus lointain.
 * Renvoie l'objectif le plus lointain atteint avant le stop, sinon le stop, sinon { hit: null }.
 * Si le stop et un objectif sont touchés dans la même bougie, on retient le stop (hypothèse prudente).
 */
export function firstTouch(pos, candles, levels = ['stop', 'tp']) {
  const long = pos.side === 'long' || pos.decision === 'BUY';
  const [stopKey, ...targets] = levels;
  let best = null;
  for (const c of candles) {
    const stopHit = long ? c.low <= pos[stopKey] : c.high >= pos[stopKey];
    if (stopHit) return best ?? { hit: stopKey, time: c.time, price: pos[stopKey] };
    for (let k = targets.length - 1; k >= 0; k--) {
      const key = targets[k];
      const hit = long ? c.high >= pos[key] : c.low <= pos[key];
      if (hit) {
        if (!best || targets.indexOf(best.hit) < k) best = { hit: key, time: c.time, price: pos[key] };
        break;
      }
    }
    if (best && best.hit === targets[targets.length - 1]) return best;
  }
  return best ?? { hit: null };
}

/** Résultat en multiples du risque initial. */
export function rMultiple(p, exit) {
  const dir = p.side === 'long' ? 1 : -1;
  return (dir * (exit - p.entry)) / Math.abs(p.entry - p.stop);
}
