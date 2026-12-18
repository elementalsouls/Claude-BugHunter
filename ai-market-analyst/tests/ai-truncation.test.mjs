import test from 'node:test';
import assert from 'node:assert/strict';
import handler, { PRESETS } from '../api/ai.js';

// Faux fournisseurs Groq et Gemini : fetch remplacé, aucune requête réseau.
function fake(groqReplies) {
  const seen = [];
  PRESETS.groq.baseUrl = 'https://groq.test/v1';
  PRESETS.gemini.baseUrl = 'https://gemini.test/v1';
  globalThis.fetch = async (url, opt = {}) => {
    const u = String(url);
    const who = u.includes('groq') ? 'groq' : 'gemini';
    if (u.endsWith('/models')) return new Response(JSON.stringify({ data: [{ id: 'openai/gpt-oss-120b' }, { id: 'llama-3.1-8b-instant' }] }));
    const body = JSON.parse(opt.body);
    seen.push({ who, model: body.model, max_tokens: body.max_tokens, effort: body.reasoning_effort });
    const r = who === 'groq' ? groqReplies.shift() : { content: 'Réponse Gemini', finish_reason: 'stop' };
    return new Response(JSON.stringify({ choices: [{ message: { content: r.content }, finish_reason: r.finish_reason }] }));
  };
  return seen;
}

function call() {
  process.env.GROQ_API_KEY = 'k'; process.env.GEMINI_API_KEY = 'g';
  return new Promise((resolve) => {
    const res = { status() { return this; }, json: resolve, setHeader() {} };
    handler({ method: 'POST', headers: {}, body: { mode: 'chat', context: { analyse: { score: 1 } }, messages: [{ role: 'user', content: 'Plan de scalping M1 ?' }] } }, res);
  });
}

test('Groq : réflexion courte demandée et budget de 4000 jetons', async () => {
  const seen = fake([{ content: 'Plan complet', finish_reason: 'stop' }]);
  const o = await call();
  assert.equal(o.reply, 'Plan complet');
  assert.deepEqual(seen[0], { who: 'groq', model: seen[0].model, max_tokens: 4000, effort: 'low' });
});

test('réponse vide (tout le budget en réflexion) : un autre modèle prend le relais', async () => {
  const seen = fake([{ content: '', finish_reason: 'length' }, { content: 'Réponse du modèle léger', finish_reason: 'stop' }]);
  const o = await call();
  assert.equal(o.reply, 'Réponse du modèle léger');
  assert.equal(seen.length, 2);
  assert.notEqual(seen[1].model, seen[0].model);
});

test('réponse coupée : elle est gardée et signalée', async () => {
  fake([{ content: '1. BIAIS…', finish_reason: 'length' }]);
  const o = await call();
  assert.match(o.reply, /^1\. BIAIS…/);
  assert.match(o.reply, /Réponse coupée/);
});
