import test from 'node:test';
import assert from 'node:assert/strict';
import { LANGUAGE_RULE, LANGUAGE_RULE_MARKER, withLanguageRule, ensureLanguageRule, transcriberSummary } from '../src/language-rule.js';
import { assistantCopy } from '../src/providers/vapi-assistants.js';
import { SPEECH_RULES_MARKER } from '../src/speech-rules.js';

test('the rule asks for the customer language, any language, and is added once', () => {
  assert.match(LANGUAGE_RULE, /same language the customer is speaking/);
  const model = { messages: [{ role: 'system', content: 'Cafe assistant' }] };
  const once = withLanguageRule(model);
  assert.match(once.messages[0].content, /Cafe assistant\n\n\[Mar-Khoor language rule v1\]/);
  assert.equal(withLanguageRule(once), once);
  assert.equal(withLanguageRule({}).messages[0].content, LANGUAGE_RULE);
});

test('new phone assistants get both the speech rules and the language rule', () => {
  const copy = assistantCopy({ model: { messages: [{ role: 'system', content: 'X' }] } }, { name: 'A', restaurantId: 1 });
  const text = copy.model.messages[0].content;
  assert.ok(text.includes(SPEECH_RULES_MARKER) && text.includes(LANGUAGE_RULE_MARKER));
});

test('existing assistants are patched once and the template transcriber is reported', async () => {
  const settings = new Map(); const patched = [];
  const pool = { async query(sql, p) {
    if (/^CREATE/.test(sql)) return [[]];
    if (/SELECT setting_value/.test(sql)) return [settings.has(p[0]) ? [{ setting_value: settings.get(p[0]) }] : []];
    if (/FROM voice_assistants/.test(sql)) return [[{ assistant_id: 'a1' }, { assistant_id: 'gone' }]];
    if (/INSERT IGNORE/.test(sql)) { settings.set(p[0], p[1]); return [{}]; }
    throw Error(sql);
  } };
  const fetcher = async (url, init = {}) => {
    const id = url.split('/').pop();
    if (id === 'gone') return { status: 404, ok: false };
    if (init.method === 'PATCH') { patched.push([id, JSON.parse(init.body)]); return { ok: true, status: 200 }; }
    return { ok: true, status: 200, json: async () => ({ transcriber: { provider: 'deepgram', model: 'nova-3', language: 'multi', apiKey: 'secret' }, model: { messages: [{ role: 'system', content: 'P' }] } }) };
  };
  const result = await ensureLanguageRule(pool, { env: { VAPI_API_KEY: 'k', VAPI_TEMPLATE_ASSISTANT_ID: 'tpl' }, fetcher, log: {} });
  assert.deepEqual(result, { ok: 2, failed: 0, missing: 1, template_transcriber: { provider: 'deepgram', model: 'nova-3', language: 'multi' } });
  assert.deepEqual(patched.map(p => p[0]), ['tpl', 'a1']);
  assert.ok(patched[0][1].model.messages[0].content.includes(LANGUAGE_RULE_MARKER));
  assert.equal((await ensureLanguageRule(pool, { env: { VAPI_API_KEY: 'k' }, fetcher, log: {} })).skipped, 'done');
  assert.equal(transcriberSummary(null), null);
});
