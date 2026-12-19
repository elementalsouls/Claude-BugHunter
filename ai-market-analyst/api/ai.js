// Fonction serveur Vercel : analyste IA.
// POST /api/ai  { mode: 'analysis' | 'chat', context, messages? }
//  - analysis : avis structuré (JSON) sur l'analyse technique calculée dans le navigateur
//  - chat     : assistant de trading qui répond en s'appuyant sur le contexte de marché
//
// Fournisseur choisi par les variables d'environnement (les clés restent côté serveur) :
//  - GROQ_API_KEY        -> Groq (offre gratuite, modèles open source)
//  - GEMINI_API_KEY      -> Google Gemini (offre gratuite)
//  - OPENROUTER_API_KEY  -> OpenRouter (modèles « :free »)
//  - AI_API_KEY + AI_BASE_URL -> tout autre service compatible OpenAI (y compris Ollama en local)
//  - ANTHROPIC_API_KEY   -> Claude (payant)
//  - aucune clé          -> analyste local, gratuit et sans appel réseau
// AI_PROVIDER force un choix, AI_MODEL remplace le modèle par défaut.
// Si le fournisseur échoue (quota, panne), l'analyste local prend le relais.

import Anthropic from '@anthropic-ai/sdk';
import { localAnalysis, localChat, normalizeAnalysis } from '../js/localAnalyst.js';

// Modèles par défaut : à ajuster avec AI_MODEL si le fournisseur les renomme.
export const PRESETS = {
  groq: { baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile', keyVar: 'GROQ_API_KEY' },
  gemini: { baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.5-flash', keyVar: 'GEMINI_API_KEY' },
  openrouter: { baseUrl: 'https://openrouter.ai/api/v1', model: 'meta-llama/llama-3.3-70b-instruct:free', keyVar: 'OPENROUTER_API_KEY' },
  custom: { baseUrl: '', model: '', keyVar: 'AI_API_KEY' },
};

/** Choisit le fournisseur à partir des variables d'environnement. */
/**
 * Fournisseurs à essayer, dans l'ordre : le premier configuré est le principal, les autres
 * (gratuits et configurés) servent de secours s'il échoue. AI_MODEL et AI_BASE_URL ne
 * s'appliquent qu'au principal. AI_PROVIDER impose un fournisseur unique, sans secours.
 */
export function pickProviders(env = process.env) {
  const forced = (env.AI_PROVIDER || '').toLowerCase();
  if (forced === 'local') return [{ name: 'local' }];
  if (forced === 'anthropic' || (!forced && !env.GROQ_API_KEY && !env.GEMINI_API_KEY && !env.OPENROUTER_API_KEY && !env.AI_API_KEY && env.ANTHROPIC_API_KEY)) {
    return [env.ANTHROPIC_API_KEY ? { name: 'anthropic', model: env.AI_MODEL || 'claude-opus-5-5' } : { name: 'local' }];
  }
  const order = forced ? [forced] : ['groq', 'gemini', 'openrouter', 'custom'];
  const list = [];
  for (const name of order) {
    const pr = PRESETS[name];
    if (!pr) continue;
    const key = env[pr.keyVar];
    const first = list.length === 0;
    const baseUrl = ((first && env.AI_BASE_URL) || pr.baseUrl || '').replace(/\/$/, '');
    const fixedModel = first && !!env.AI_MODEL;
    const model = (first && env.AI_MODEL) || pr.model;
    if (key && baseUrl && model) list.push({ name, key, baseUrl, model, fixedModel });
  }
  return list.length ? list : [{ name: 'local' }];
}

export function pickProvider(env = process.env) {
  return pickProviders(env)[0];
}

const MAX_BODY = 60_000; // caractères

export const SYSTEM = `Tu es un analyste de marchés (forex et crypto) prudent et factuel.
Tu reçois une analyse technique déjà calculée : score du moteur (-100 à +100), régime de marché,
indicateurs, supports et résistances, figures de chandeliers, plan de trade, et les scores des autres unités de temps.
Raisonne uniquement à partir de ces données : n'invente ni prix, ni actualité, ni événement.
« unite_principale » est l'unité de temps choisie par l'utilisateur (ex. 1m pour du scalping) : prends l'entrée, le stop,
les objectifs et les niveaux proches dans « analyse » (son plan, ses supports et résistances), jamais dans le plan d'une autre unité ;
les « autres_unites » servent à situer le biais de fond.
Signale les contradictions (ex. unités de temps opposées, prix contre une résistance) et réduis la conviction en conséquence.
Tu n'es pas un conseiller financier : tu aides l'utilisateur à structurer sa décision, et tu rappelles le risque quand c'est utile.
Réponds en français.`;

const ANALYSIS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['verdict', 'conviction', 'summary', 'bull_case', 'bear_case', 'key_levels', 'plan', 'invalidation', 'risks'],
  properties: {
    verdict: { type: 'string', enum: ['ACHAT', 'VENTE', 'ATTENDRE'] },
    conviction: { type: 'integer', description: 'De 0 à 100' },
    summary: { type: 'string', description: 'Synthèse en 2 à 4 phrases' },
    bull_case: { type: 'array', items: { type: 'string' } },
    bear_case: { type: 'array', items: { type: 'string' } },
    key_levels: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['label', 'price'],
        properties: { label: { type: 'string' }, price: { type: 'number' } },
      },
    },
    plan: { type: 'string', description: 'Plan d\'action concret : entrée, stop, objectifs, ou conditions pour agir' },
    invalidation: { type: 'string', description: 'Ce qui invaliderait le scénario' },
    risks: { type: 'array', items: { type: 'string' } },
  },
};

let client;
const getClient = () => (client ??= new Anthropic());

function textOf(msg) {
  return msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
}

/** Extrait le premier objet JSON d'un texte (certains modèles l'entourent de ```json). */
export function extractJson(text) {
  const t = String(text).replace(/```(?:json)?/gi, '');
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('Réponse de l\'IA sans JSON');
  return JSON.parse(t.slice(start, end + 1));
}

// --- Fournisseurs compatibles OpenAI (Groq, Gemini, OpenRouter, Ollama…) ---

// Modèle retenu après une découverte automatique (conservé tant que la fonction reste chaude)
const resolvedModels = new Map();

const EXCLUDE = /(embed|tts|image|imagen|veo|audio|speech|whisper|transcribe|live|guard|moderation|aqa|robotics|computer-use|search|deep-research|vision-only)/i;
const PREFER = {
  gemini: /flash/i,
  groq: /(gpt-oss-120b|llama-3\.3-70b|llama-4|qwen|kimi)/i,
  openrouter: /:free$/i,
};

/**
 * Choisit le meilleur modèle de discussion dans une liste d'identifiants
 * (réponse de GET /models). Préfère la famille adaptée au fournisseur,
 * la version la plus récente, évite « lite », « preview » et « exp ».
 */
export function pickModel(ids, provider) {
  const score = (id) => {
    let sc = 0;
    if (PREFER[provider]?.test(id)) sc += 100;
    const v = id.match(/(\d+(?:\.\d+)?)/);
    if (v) sc += Math.min(+v[1], 50);
    if (/lite|mini|nano|8b|1b|3b/i.test(id)) sc -= 20;
    if (/preview|exp|beta/i.test(id)) sc -= 5;
    return sc;
  };
  const ok = ids.map((x) => String(x).replace(/^models\//, '')).filter((id) => id && !EXCLUDE.test(id));
  return ok.sort((a, b) => score(b) - score(a))[0] || null;
}

/**
 * Modèle de secours rapide quand le modèle principal est saturé (503) ou trop lent :
 * même famille préférée, mais les versions légères (« lite », « mini »…) passent devant.
 */
export function pickFastModel(ids, provider, exclude) {
  const score = (id) => {
    let sc = 0;
    if (PREFER[provider]?.test(id)) sc += 100;
    if (/lite|mini|nano|instant|8b/i.test(id)) sc += 30;
    const v = id.match(/(\d+(?:\.\d+)?)/);
    if (v) sc += Math.min(+v[1], 50);
    if (/preview|exp|beta/i.test(id)) sc -= 5;
    return sc;
  };
  const ok = ids.map((x) => String(x).replace(/^models\//, '')).filter((id) => id && id !== exclude && !EXCLUDE.test(id));
  return ok.sort((a, b) => score(b) - score(a))[0] || null;
}

const modelLists = new Map();
async function listModels(pv) {
  if (modelLists.has(pv.name)) return modelLists.get(pv.name);
  const r = await fetch(`${pv.baseUrl}/models`, { headers: { Authorization: `Bearer ${pv.key}` }, signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`liste des modèles ${r.status}`);
  const j = await r.json();
  const ids = (j.data || j.models || []).map((m) => m.id || m.name);
  modelLists.set(pv.name, ids);
  return ids;
}

// Budget total sous la limite de 60 s de la fonction Vercel (vercel.json), pour laisser
// à l'analyste local le temps de répondre en secours. Le premier modèle a 32 s ; s'il est
// saturé ou trop lent, un modèle plus léger utilise le temps restant.
const TOTAL_BUDGET_MS = 54000;
const FIRST_TRY_MS = 32000;
const SPARE_MS = 22000; // temps laissé au fournisseur de secours

async function chatCompletion(pv, model, payload, timeoutMs = FIRST_TRY_MS) {
  const r = await fetch(`${pv.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pv.key}` },
    body: JSON.stringify({ ...payload, model }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const txt = await r.text();
  // Réglage de réflexion refusé par ce modèle : on réessaie une fois sans lui.
  if (r.status === 400 && payload.reasoning_effort && /reason|thinking/i.test(txt)) {
    const { reasoning_effort: _drop, ...rest } = payload;
    return chatCompletion(pv, model, rest, timeoutMs);
  }
  if (!r.ok) {
    const e = new Error(`${pv.name} ${r.status} : ${txt.slice(0, 200)}`);
    e.status = r.status;
    e.overloaded = r.status === 503 || r.status === 429 || r.status === 529;
    e.modelProblem = !e.overloaded && (r.status === 404 || /model/i.test(txt));
    throw e;
  }
  const choice = JSON.parse(txt).choices?.[0] || {};
  const content = (choice.message?.content ?? '').trim();
  // Les modèles qui « réfléchissent » (gpt-oss…) comptent leur réflexion dans max_tokens :
  // une réponse vide signifie que tout le budget y est passé -> on traite comme une saturation
  // (modèle plus léger, puis fournisseur de secours).
  if (!content) {
    const e = new Error(`${pv.name} : réponse vide (${choice.finish_reason || 'raison inconnue'})`);
    e.overloaded = true;
    throw e;
  }
  if (choice.finish_reason === 'length' && payload.response_format == null) {
    return `${content}\n\n(Réponse coupée car trop longue : demandez « continue » ou une réponse plus courte.)`;
  }
  return content;
}

async function openAiCompatible(pv, body, context, deadline = Date.now() + TOTAL_BUDGET_MS) {
  const messages = [{ role: 'system', content: SYSTEM }];
  const payload = { temperature: 0.3, max_tokens: 4000 };
  // Les modèles Gemini récents réfléchissent longuement par défaut (plus de 40 s mesurées
  // en production) : on demande une réflexion courte pour rester sous le délai. Chez Groq,
  // gpt-oss consommait sinon tout le budget de jetons en réflexion (réponses vides ou coupées
  // sur les questions longues). Un modèle qui refuse ce réglage est rappelé sans lui.
  if (pv.name === 'gemini' || pv.name === 'groq') payload.reasoning_effort = 'low';
  if (body.mode === 'analysis') {
    messages.push({
      role: 'user',
      content: `${context}\n\nDonne ton avis structuré sur ce marché. Réponds UNIQUEMENT par un objet JSON conforme à ce schéma (textes en français) :\n${JSON.stringify(ANALYSIS_SCHEMA)}`,
    });
    payload.response_format = { type: 'json_object' };
  } else {
    const ms = body.messages.map((m) => ({ role: m.role, content: m.content }));
    ms[0] = { role: 'user', content: `${context}\n\n${ms[0].content}` };
    messages.push(...ms);
  }
  payload.messages = messages;

  const left = () => deadline - Date.now();
  let model = resolvedModels.get(pv.name) || pv.model;
  let content;
  try {
    content = await chatCompletion(pv, model, payload, Math.min(FIRST_TRY_MS, left()));
  } catch (e) {
    // Un modèle choisi explicitement avec AI_MODEL n'est pas remplacé.
    if (pv.fixedModel) throw e;
    const timedOut = e.name === 'TimeoutError' || e.name === 'AbortError';
    if (e.modelProblem) {
      // Modèle retiré ou renommé : on demande au fournisseur ses modèles et on réessaie une fois.
      const alt = pickModel(await listModels(pv), pv.name);
      if (!alt || alt === model) throw e;
      model = alt;
      content = await chatCompletion(pv, model, payload, Math.max(left(), 5000));
      resolvedModels.set(pv.name, model);
    } else if (e.overloaded || timedOut) {
      // Modèle saturé ou trop lent : un modèle plus léger, pour ce seul appel.
      const alt = pickFastModel(await listModels(pv), pv.name, model);
      if (!alt || left() < 8000) throw e;
      model = alt;
      content = await chatCompletion(pv, model, payload, left());
    } else {
      throw e;
    }
  }
  if (body.mode === 'analysis') return { analysis: normalizeAnalysis(extractJson(content)), model };
  return { reply: content.trim(), model };
}

// --- Claude (Anthropic) ---
async function anthropic(pv, body, context) {
  const common = {
    model: pv.model,
    max_tokens: 16000,
    system: SYSTEM,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
  };
  let msg;
  if (body.mode === 'analysis') {
    msg = await getClient().beta.messages.create({
      ...common,
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: ANALYSIS_SCHEMA } },
      messages: [{ role: 'user', content: `${context}\n\nDonne ton avis structuré sur ce marché.` }],
    });
  } else {
    const messages = body.messages.map((m) => ({ role: m.role, content: m.content }));
    messages[0] = { role: 'user', content: `${context}\n\n${messages[0].content}` };
    msg = await getClient().beta.messages.create({ ...common, output_config: { effort: 'low' }, messages });
  }
  if (msg.stop_reason === 'refusal') throw new Error('L\'IA a refusé de répondre à cette demande.');
  const text = textOf(msg);
  return body.mode === 'analysis' ? { analysis: JSON.parse(text), model: msg.model } : { reply: text, model: msg.model };
}

function local(body) {
  const ctx = body.context;
  if (body.mode === 'analysis') return { analysis: localAnalysis(ctx) };
  return { reply: localChat(ctx, body.messages[body.messages.length - 1].content) };
}

export function validateBody(body) {
  if (!body || typeof body !== 'object') return 'Corps JSON attendu';
  if (!['analysis', 'chat'].includes(body.mode)) return 'mode doit valoir analysis ou chat';
  if (JSON.stringify(body).length > MAX_BODY) return 'Requête trop volumineuse';
  if (body.mode === 'chat') {
    const m = body.messages;
    if (!Array.isArray(m) || !m.length || m.length > 30) return 'messages invalide';
    if (!m.every((x) => ['user', 'assistant'].includes(x.role) && typeof x.content === 'string' && x.content.length <= 4000)) return 'messages invalide';
    if (m[0].role !== 'user' || m[m.length - 1].role !== 'user') return 'La conversation doit commencer et finir par un message utilisateur';
  }
  return null;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'POST uniquement' });
    return;
  }
  // Protection facultative : si APP_TOKEN est défini, le client doit l'envoyer.
  if (process.env.APP_TOKEN && req.headers['x-app-token'] !== process.env.APP_TOKEN) {
    res.status(401).json({ error: 'Jeton d\'accès invalide' });
    return;
  }
  let body;
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body;
  } catch {
    res.status(400).json({ error: 'JSON invalide' });
    return;
  }
  const err = validateBody(body);
  if (err || !body.context?.analyse) {
    res.status(400).json({ error: err || 'Contexte d\'analyse manquant' });
    return;
  }

  const providers = pickProviders();
  const context = `Contexte de marché (JSON calculé par l'application) :\n${JSON.stringify(body.context, null, 1)}`;
  if (providers[0].name === 'local') {
    res.status(200).json({ provider: 'local', model: 'Analyste local (gratuit, sans IA générative)', ...local(body) });
    return;
  }
  // Chaque fournisseur est essayé tour à tour (ex. Groq puis Gemini) dans le budget total ;
  // un fournisseur suivi d'un secours lui laisse au moins SPARE_MS.
  const deadline = Date.now() + TOTAL_BUDGET_MS;
  const failures = [];
  for (const [k, pv] of providers.entries()) {
    const until = k < providers.length - 1 ? deadline - SPARE_MS : deadline;
    if (until - Date.now() < 5000) continue;
    try {
      const out = pv.name === 'anthropic' ? await anthropic(pv, body, context) : await openAiCompatible(pv, body, context, until);
      const warning = failures.length ? `${failures.join(' ; ')}. Réponse de ${pv.name} en secours.` : undefined;
      res.status(200).json({ provider: pv.name, model: out.model || pv.model, ...(warning && { warning }), ...out });
      return;
    } catch (e) {
      failures.push(`${pv.name} n'a pas répondu (${String(e.message).slice(0, 120)})`);
    }
  }
  // quota gratuit épuisé, modèle renommé, panne… : l'analyste local prend le relais
  res.status(200).json({
    provider: 'local',
    model: 'Analyste local (secours)',
    warning: `${failures.join(' ; ') || 'Aucun fournisseur n\'a eu le temps de répondre'}. Réponse de l'analyste local.`,
    ...local(body),
  });
}
