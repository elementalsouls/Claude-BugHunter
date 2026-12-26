// Analyste « local » : gratuit, sans clé ni appel réseau.
// Il rédige un avis structuré à partir du contexte calculé par le moteur
// (même format que l'avis rendu par un modèle d'IA), et répond aux questions
// courantes de l'assistant. Il sert par défaut et en secours quand aucune API
// d'IA n'est configurée ou qu'elle ne répond pas.

const fmt = (v) => (Number.isFinite(v) ? +v.toPrecision(6) : v);

function frames(ctx) {
  const out = [];
  if (ctx?.analyse) out.push({ tf: ctx.unite_principale, ...ctx.analyse });
  for (const [tf, a] of Object.entries(ctx?.autres_unites || {})) if (a) out.push({ tf, ...a });
  return out;
}

/** Avis structuré : { verdict, conviction, summary, bull_case, bear_case, key_levels, plan, invalidation, risks } */
export function localAnalysis(ctx) {
  const a = ctx?.analyse;
  if (!a) throw new Error('Contexte d\'analyse manquant');
  const all = frames(ctx);
  const ups = all.filter((f) => f.score >= 25);
  const downs = all.filter((f) => f.score <= -25);
  const avg = all.reduce((t, f) => t + f.score, 0) / (all.length || 1);
  const ind = a.indicateurs || {};
  const s0 = a.supports?.[0];
  const r0 = a.resistances?.[0];
  const atr = ind.atr || 0;

  let verdict = 'ATTENDRE';
  if (a.score >= 25 && downs.length === 0) verdict = 'ACHAT';
  if (a.score <= -25 && ups.length === 0) verdict = 'VENTE';
  // prix collé à un obstacle dans le sens du trade : on attend
  if (verdict === 'ACHAT' && r0 && atr && r0.prix - ctx.prix < atr * 0.5) verdict = 'ATTENDRE';
  if (verdict === 'VENTE' && s0 && atr && ctx.prix - s0.prix < atr * 0.5) verdict = 'ATTENDRE';

  const aligned = verdict === 'ACHAT' ? ups.length : verdict === 'VENTE' ? downs.length : 0;
  let conviction = Math.round(Math.min(95, (a.confiance || 0) * 0.6 + (aligned / (all.length || 1)) * 40));
  if (verdict === 'ATTENDRE') conviction = Math.round(Math.max(10, 50 - Math.abs(avg) / 2));
  if (ctx.donnees_simulees) conviction = Math.min(conviction, 10);

  const bull = [];
  const bear = [];
  for (const f of all) {
    const line = `${f.tf} : ${f.note} (score ${f.score > 0 ? '+' : ''}${f.score}, ${String(f.regime).toLowerCase()})`;
    if (f.score > 10) bull.push(line);
    else if (f.score < -10) bear.push(line);
  }
  if (ind.rsi < 30) bull.push(`RSI en survente (${ind.rsi.toFixed(0)}) : rebond technique possible`);
  if (ind.rsi > 70) bear.push(`RSI en surachat (${ind.rsi.toFixed(0)}) : risque de repli`);
  if (s0) bull.push(`Support à ${fmt(s0.prix)} (${s0.contacts} contact${s0.contacts > 1 ? 's' : ''})`);
  if (r0) bear.push(`Résistance à ${fmt(r0.prix)} (${r0.contacts} contact${r0.contacts > 1 ? 's' : ''})`);
  for (const fig of a.figures || []) (/(haussier|marteau|matin|soldats)/i.test(fig) ? bull : /(baissier|filante|soir|corbeaux)/i.test(fig) ? bear : []).push(`Figure : ${fig}`);
  if (!bull.length) bull.push('Peu d\'arguments haussiers sur les données actuelles');
  if (!bear.length) bear.push('Peu d\'arguments baissiers sur les données actuelles');

  const key = [];
  if (r0) key.push({ label: 'Résistance', price: fmt(r0.prix) });
  if (s0) key.push({ label: 'Support', price: fmt(s0.prix) });
  if (a.plan) {
    key.push({ label: 'Stop', price: fmt(a.plan.stop) });
    key.push({ label: 'Objectif 2', price: fmt(a.plan.tp2) });
  }

  const p = a.plan;
  let plan;
  let invalidation;
  if (verdict !== 'ATTENDRE' && p) {
    plan = `${verdict === 'ACHAT' ? 'Achat' : 'Vente'} vers ${fmt(p.entry)}, stop à ${fmt(p.stop)}, objectif 1 à ${fmt(p.tp1)} (${p.rr1.toFixed(1)} R) puis ${fmt(p.tp2)} (${p.rr2.toFixed(1)} R). Alléger à l'objectif 1 et remonter le stop au point d'entrée.`;
    invalidation = `Clôture ${verdict === 'ACHAT' ? 'sous' : 'au-dessus de'} ${fmt(p.stop)}, ou bascule des unités de temps supérieures dans l'autre sens.`;
  } else {
    const trig = [];
    if (r0) trig.push(`une clôture au-dessus de ${fmt(r0.prix)} pour envisager un achat`);
    if (s0) trig.push(`une clôture sous ${fmt(s0.prix)} pour envisager une vente`);
    plan = `Pas d'entrée maintenant : les signaux ne sont pas assez nets ou se contredisent entre unités de temps. Attendre ${trig.join(', ou ') || 'un signal plus franc'}.`;
    invalidation = 'Sans position, pas d\'invalidation : réévaluer à la prochaine bougie de l\'unité de temps principale.';
  }

  const risks = [];
  if (ups.length && downs.length) risks.push('Unités de temps contradictoires');
  if (/volatilit/i.test(a.regime)) risks.push('Volatilité extrême : stops plus facilement touchés');
  if (/range/i.test(a.regime)) risks.push('Marché sans tendance : faux signaux fréquents');
  if (ind.atrPct > 3) risks.push(`ATR élevé (${ind.atrPct.toFixed(1)} % du prix) : réduire la taille de position`);
  if (ctx.type === 'forex') risks.push('Annonces macroéconomiques (banques centrales, emploi, inflation) non prises en compte');
  if (ctx.type === 'crypto') risks.push('Actualité et liquidations non prises en compte, marché ouvert 24 h/24');
  if (ctx.donnees_simulees) risks.unshift('Données simulées : cet avis ne vaut rien pour trader');

  const tfList = all.map((f) => `${f.tf} ${f.score > 0 ? '+' : ''}${f.score}`).join(', ');
  const summary = `${ctx.marche} en ${ctx.unite_principale} : ${String(a.note).toLowerCase()} (score ${a.score > 0 ? '+' : ''}${a.score}, confiance ${a.confiance} %), régime « ${String(a.regime).toLowerCase()} ». `
    + `Scores par unité de temps : ${tfList}. `
    + (verdict === 'ATTENDRE' ? 'Le contexte ne justifie pas d\'entrer maintenant.' : `Les unités de temps ne s'opposent pas au ${verdict === 'ACHAT' ? 'scénario haussier' : 'scénario baissier'}.`);

  return { verdict, conviction, summary, bull_case: bull.slice(0, 5), bear_case: bear.slice(0, 5), key_levels: key, plan, invalidation, risks };
}

/** Réponse de l'assistant sans IA : reconnaît les questions courantes par mots-clés. */
export function localChat(ctx, question) {
  const q = question.toLowerCase();
  const an = localAnalysis(ctx);
  const a = ctx.analyse;
  const p = a.plan;
  const parts = [];
  if (/stop|sl\b|perte/.test(q)) {
    parts.push(p ? `Stop proposé : ${fmt(p.stop)}, placé derrière ${p.side === 'long' ? 'le support' : 'la résistance'} le plus proche, à au moins 1,2 ATR de l'entrée.`
      : 'Pas de plan de trade en cours, donc pas de stop à proposer.');
  }
  if (/objectif|tp\b|cible|take/.test(q)) parts.push(p ? `Objectifs : ${fmt(p.tp1)} (${p.rr1.toFixed(1)} R) puis ${fmt(p.tp2)} (${p.rr2.toFixed(1)} R).` : 'Pas d\'objectif : aucun signal actif.');
  if (/unit|timeframe|\b(m1|1m|15m|1h|4h|1d)\b|scalp|horizon/.test(q)) {
    parts.push(`Par unité de temps : ${frames(ctx).map((f) => `${f.tf} ${f.note} (${f.score > 0 ? '+' : ''}${f.score})`).join(' ; ')}. On privilégie le sens des unités longues (4h, 1d).`);
  }
  if (/risque|taille|lot|levier/.test(q)) parts.push(`Risques : ${an.risks.join(' ; ') || 'aucun signalé'}. Pour la taille, risquez 0,5 à 1 % du capital par trade (onglet Calculateur).`);
  if (/r[ée]gime|tendance|range/.test(q)) parts.push(`Régime : ${a.regime}. ADX ${a.indicateurs?.adx?.toFixed?.(0) ?? '?'} (au-dessus de 25 = tendance).`);
  if (!parts.length || /ach|vend|entrer|trade|avis|que faire|position/.test(q)) parts.unshift(`Verdict : ${an.verdict} (conviction ${an.conviction}/100). ${an.summary}\nPlan : ${an.plan}`);
  parts.push('(Réponse de l\'analyste local, sans IA générative. Configurez une clé d\'API gratuite pour une conversation libre.)');
  return parts.join('\n\n');
}

/** Ramène une réponse JSON de modèle au format attendu (champs manquants, types). */
export function normalizeAnalysis(x) {
  const arr = (v) => (Array.isArray(v) ? v.map(String).slice(0, 8) : v ? [String(v)] : []);
  const verdict = String(x?.verdict || '').toUpperCase();
  return {
    verdict: ['ACHAT', 'VENTE', 'ATTENDRE'].includes(verdict) ? verdict : 'ATTENDRE',
    conviction: Math.max(0, Math.min(100, Math.round(+x?.conviction || 0))),
    summary: String(x?.summary || ''),
    bull_case: arr(x?.bull_case),
    bear_case: arr(x?.bear_case),
    key_levels: (Array.isArray(x?.key_levels) ? x.key_levels : [])
      .filter((l) => l && Number.isFinite(+l.price)).map((l) => ({ label: String(l.label || 'Niveau'), price: +l.price })).slice(0, 8),
    plan: String(x?.plan || ''),
    invalidation: String(x?.invalidation || ''),
    risks: arr(x?.risks),
  };
}
