import test from 'node:test';
import assert from 'node:assert/strict';
import { realtimeInputAudio, VAPI_NOISE_SETTINGS, ensureNoiseFilter } from '../src/noise-filter.js';
import { assistantCopy } from '../src/providers/vapi-assistants.js';

test('website voice: noise reduction and a stricter speech threshold by default', () => {
  const a = realtimeInputAudio({});
  assert.deepEqual(a.noise_reduction, { type: 'near_field' });
  assert.equal(a.turn_detection.type, 'server_vad');
  assert.equal(a.turn_detection.threshold, 0.7);
  assert.equal(a.transcription.model, 'gpt-4o-mini-transcribe');
});

test('website voice: env can choose far field, switch it off, and the threshold stays in range', () => {
  assert.deepEqual(realtimeInputAudio({ OPENAI_REALTIME_NOISE: 'far_field' }).noise_reduction, { type: 'far_field' });
  assert.equal(realtimeInputAudio({ OPENAI_REALTIME_NOISE: 'off' }).noise_reduction, null);
  assert.equal(realtimeInputAudio({ OPENAI_REALTIME_VAD_THRESHOLD: '2' }).turn_detection.threshold, 0.95);
  assert.equal(realtimeInputAudio({ OPENAI_REALTIME_VAD_THRESHOLD: '0.1' }).turn_detection.threshold, 0.5);
  assert.equal(realtimeInputAudio({ OPENAI_REALTIME_VAD_THRESHOLD: 'abc' }).turn_detection.threshold, 0.7);
});

test('phone AI Caller: new assistants get Krisp + media denoising and a two-word interrupt rule', () => {
  const copy = assistantCopy({ model: { m: 1 } }, { name: 'A', restaurantId: 1 });
  assert.deepEqual(copy.backgroundSpeechDenoisingPlan, VAPI_NOISE_SETTINGS.backgroundSpeechDenoisingPlan);
  assert.equal(copy.stopSpeakingPlan.numWords, 2);
  copy.backgroundSpeechDenoisingPlan.smartDenoisingPlan.enabled = false;
  assert.equal(VAPI_NOISE_SETTINGS.backgroundSpeechDenoisingPlan.smartDenoisingPlan.enabled, true, 'copies do not share the constant');
});

function fakePool(assistants = ['as_1', 'as_2'], done = false) {
  const settings = new Map(done ? [['vapi_noise_filter_v1', '{}']] : []);
  return {
    settings,
    async query(sql, params) {
      if (/^CREATE TABLE/.test(sql)) return [[]];
      if (/SELECT setting_value/.test(sql)) return [settings.has(params[0]) ? [{ setting_value: settings.get(params[0]) }] : []];
      if (/FROM voice_assistants/.test(sql)) return [assistants.map(assistant_id => ({ assistant_id }))];
      if (/INSERT IGNORE INTO app_settings/.test(sql)) { settings.set(params[0], params[1]); return [{}]; }
      throw Error('unexpected ' + sql);
    },
  };
}

test('existing assistants: patched once, deleted ones skipped, marker only after success', async () => {
  const calls = [];
  const fetcher = async (url, init) => { calls.push([url, init.method, JSON.parse(init.body)]); return { ok: !url.endsWith('as_2'), status: url.endsWith('as_2') ? 404 : 200 }; };
  const pool = fakePool();
  const result = await ensureNoiseFilter(pool, { env: { VAPI_API_KEY: 'k', VAPI_TEMPLATE_ASSISTANT_ID: 'tpl' }, fetcher, log: {} });
  assert.deepEqual(result, { ok: 2, failed: 0, missing: 1 });
  assert.deepEqual(calls.map(c => c[0].split('/').pop()), ['tpl', 'as_1', 'as_2']);
  assert.equal(calls[0][1], 'PATCH');
  assert.deepEqual(calls[0][2], VAPI_NOISE_SETTINGS);
  assert.ok(pool.settings.has('vapi_noise_filter_v1'));
  assert.deepEqual(await ensureNoiseFilter(pool, { env: { VAPI_API_KEY: 'k' }, fetcher, log: {} }), { skipped: 'done' });
});

test('a Vapi error leaves the marker unset so the next start retries; no key does nothing', async () => {
  const pool = fakePool(['as_1']);
  const result = await ensureNoiseFilter(pool, { env: { VAPI_API_KEY: 'k' }, fetcher: async () => ({ ok: false, status: 500 }), log: {} });
  assert.deepEqual(result, { ok: 0, failed: 1, missing: 0 });
  assert.equal(pool.settings.size, 0);
  assert.deepEqual(await ensureNoiseFilter(pool, { env: {} }), { skipped: 'no key' });
});
