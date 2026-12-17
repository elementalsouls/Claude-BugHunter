// Fonction serveur Vercel : analyste IA (Claude).
// POST /api/ai  { mode: 'analysis' | 'chat', context, messages? }
//  - analysis : avis structuré (JSON) sur l'analyse technique calculée dans le navigateur
//  - chat     : assistant de trading qui répond en s'appuyant sur le contexte de marché
// La clé reste côté serveur : variable d'environnement ANTHROPIC_API_KEY.

import Anthropic from '@anthropic-ai/sdk';

const MODEL = process.env.AI_MODEL || 'claude-opus-5-5';
const MAX_BODY = 60_000; // caractères

const SYSTEM = `Tu es un analyste de marchés (forex et crypto) prudent et factuel.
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
  if (!process.env.ANTHROPIC_API_KEY) {
    res.status(503).json({ error: 'Analyste IA non configuré : ajoutez ANTHROPIC_API_KEY dans les variables d\'environnement.' });
    return;
  }
  // Protection facultative : si APP_TOKEN est défini, le client doit l'envoyer.
  if (process.env.APP_TOKEN && req.headers['x-app-token'] !== process.env.APP_TOKEN) {
    res.status(401).json({ error: 'Jeton d\'accès invalide' });
    return;
  }
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body;
  const err = validateBody(body);
  if (err) {
    res.status(400).json({ error: err });
    return;
  }

  const context = `Contexte de marché (JSON calculé par l'application) :\n${JSON.stringify(body.context ?? {}, null, 1)}`;
  try {
    const common = {
      model: MODEL,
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
      msg = await getClient().beta.messages.create({
        ...common,
        output_config: { effort: 'low' },
        messages,
      });
    }
    if (msg.stop_reason === 'refusal') {
      res.status(422).json({ error: 'L\'IA a refusé de répondre à cette demande.', category: msg.stop_details?.category ?? null });
      return;
    }
    const text = textOf(msg);
    if (body.mode === 'analysis') {
      res.status(200).json({ model: msg.model, analysis: JSON.parse(text) });
    } else {
      res.status(200).json({ model: msg.model, reply: text });
    }
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) {
      res.status(429).json({ error: 'Limite de débit de l\'API atteinte, réessayez dans un instant.' });
    } else if (e instanceof Anthropic.AuthenticationError) {
      res.status(503).json({ error: 'Clé API Anthropic invalide.' });
    } else if (e instanceof Anthropic.APIError) {
      res.status(502).json({ error: `Erreur de l'API (${e.status ?? '?'}) : ${e.message}` });
    } else {
      res.status(500).json({ error: e.message });
    }
  }
}
