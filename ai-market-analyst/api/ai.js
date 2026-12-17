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
export function pickProvider(env = process.env) {
  const forced = (env.AI_PROVIDER || '').toLowerCase();
  if (forced === 'local') return { name: 'local' };
  if (forced === 'anthropic' || (!forced && !env.GROQ_API_KEY && !env.GEMINI_API_KEY && !env.OPENROUTER_API_KEY && !env.AI_API_KEY && env.ANTHROPIC_API_KEY)) {
    return env.ANTHROPIC_API_KEY ? { name: 'anthropic', model: env.AI_MODEL || 'claude-opus-5-5' } : { name: 'local' };
  }
  const order = forced ? [forced] : ['groq', 'gemini', 'openrouter', 'custom'];
  for (const name of order) {
    const pr = PRESETS[name];
    if (!pr) continue;
    const key = env[pr.keyVar];
    const baseUrl = (env.AI_BASE_URL || pr.baseUrl).replace(/\/$/, '');
    const model = env.AI_MODEL || pr.model;
    if (key && baseUrl && model) return { name, key, baseUrl, model };
  }
  return { name: 'local' };
}
const MAX_BODY = 60_000; // caractères

export const SYSTEM = `Tu es un analyste de marchés (forex et crypto) prudent et factuel.
Tu reçois une analyse technique déjà calculée : score du moteur (-100 à +100), régime de marché,
indicateurs, supports et résistances, figures de chandeliers, plan de trade, et les scores des autres unités de temps.
Raisonne uniquement à partir de ces données : n'invente ni prix, ni actualité, ni événement.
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
async function openAiCompatible(pv, body, context) {
  const messages = [{ role: 'system', content: SYSTEM }];
  const payload = { model: pv.model, temperature: 0.3, max_tokens: 2000 };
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
  const r = await fetch(`${pv.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pv.key}` },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(45000),
  });
  const txt = await r.text();
  if (!r.ok) throw new Error(`${pv.name} ${r.status} : ${txt.slice(0, 200)}`);
  const content = JSON.parse(txt).choices?.[0]?.message?.content ?? '';
  if (body.mode === 'analysis') return { analysis: normalizeAnalysis(extractJson(content)) };
  return { reply: content.trim() };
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

  const pv = pickProvider();
  const context = `Contexte de marché (JSON calculé par l'application) :\n${JSON.stringify(body.context, null, 1)}`;
  if (pv.name === 'local') {
    res.status(200).json({ provider: 'local', model: 'Analyste local (gratuit, sans IA générative)', ...local(body) });
    return;
  }
  try {
    const out = pv.name === 'anthropic' ? await anthropic(pv, body, context) : await openAiCompatible(pv, body, context);
    res.status(200).json({ provider: pv.name, model: out.model || pv.model, ...out });
  } catch (e) {
    // quota gratuit épuisé, modèle renommé, panne… : l'analyste local prend le relais
    res.status(200).json({
      provider: 'local',
      model: 'Analyste local (secours)',
      warning: `Le fournisseur ${pv.name} n'a pas répondu (${String(e.message).slice(0, 160)}). Réponse de l'analyste local.`,
      ...local(body),
    });
  }
}
