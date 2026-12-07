// Background noise (owner request, 8 Dec 2026): the AI must react to the caller's voice only,
// not to traffic, TV, music, fans or other people talking nearby.
//
// Website / app live voice (OpenAI Realtime): the browser already asks for noise suppression;
// on top of that the session turns on OpenAI's own input noise reduction and a stricter
// voice-activity threshold, so a short noise does not count as the customer speaking.
//   OPENAI_REALTIME_NOISE=near_field|far_field|off   (default near_field: a phone held close)
//   OPENAI_REALTIME_VAD_THRESHOLD=0.5…0.95           (default 0.7; higher = louder speech needed)
//
// Phone AI Caller (Vapi): Krisp smart denoising plus Fourier denoising with media detection
// (filters steady TV / music / radio), and the caller must say at least two words before the
// assistant stops talking, so a cough or a bang does not cut it off.

export const NOISE_INSTRUCTIONS = ' Listen only to the customer speaking to you. Ignore background sounds, music, TV, traffic and other people talking nearby; do not answer them or treat them as an order. If what you heard is unclear or might be background noise, politely ask the customer to repeat.';

const clamp = (value, min, max, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) && value !== '' && value != null ? Math.min(max, Math.max(min, n)) : fallback;
};

/** audio.input settings for an OpenAI Realtime session. */
export function realtimeInputAudio(env = process.env) {
  const mode = String(env.OPENAI_REALTIME_NOISE || 'near_field').toLowerCase();
  return {
    transcription: { model: 'gpt-4o-mini-transcribe' },
    noise_reduction: mode === 'off' ? null : { type: mode === 'far_field' ? 'far_field' : 'near_field' },
    turn_detection: {
      type: 'server_vad',
      threshold: clamp(env.OPENAI_REALTIME_VAD_THRESHOLD, 0.5, 0.95, 0.7),
      prefix_padding_ms: 300,
      silence_duration_ms: 600,
      create_response: true,
      interrupt_response: true,
    },
  };
}

/** Vapi assistant fields that filter background noise. */
export const VAPI_NOISE_SETTINGS = Object.freeze({
  backgroundSpeechDenoisingPlan: {
    smartDenoisingPlan: { enabled: true },
    fourierDenoisingPlan: { enabled: true, mediaDetectionEnabled: true },
  },
  stopSpeakingPlan: { numWords: 2, voiceSeconds: 0.3, backoffSeconds: 1 },
});

const MARKER = 'vapi_noise_filter_v1';
const SETTINGS_SQL = `CREATE TABLE IF NOT EXISTS app_settings (
 setting_key VARCHAR(80) NOT NULL PRIMARY KEY,
 setting_value TEXT NULL,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;

/** One-time: turn the noise filter on for the template and every existing business assistant. */
export async function ensureNoiseFilter(pool, { env = process.env, fetcher = fetch, log = console } = {}) {
  const apiKey = env.VAPI_API_KEY;
  if (!apiKey) return { skipped: 'no key' };
  await pool.query(SETTINGS_SQL);
  const [done] = await pool.query('SELECT setting_value FROM app_settings WHERE setting_key=?', [MARKER]);
  if (done.length) return { skipped: 'done' };
  const ids = [];
  if (env.VAPI_TEMPLATE_ASSISTANT_ID) ids.push(env.VAPI_TEMPLATE_ASSISTANT_ID);
  try {
    const [rows] = await pool.query('SELECT assistant_id FROM voice_assistants');
    for (const row of rows) if (row.assistant_id) ids.push(String(row.assistant_id));
  } catch { /* table missing: template only */ }
  let ok = 0, failed = 0, missing = 0;
  for (const id of [...new Set(ids)]) {
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) { failed++; continue; }
    try {
      const response = await fetcher('https://api.vapi.ai/assistant/' + id, {
        method: 'PATCH', redirect: 'error', signal: AbortSignal.timeout(20000),
        headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify(VAPI_NOISE_SETTINGS),
      });
      if (response.status === 404) { missing++; continue; }
      if (!response.ok) { failed++; log.warn?.('AI Caller noise filter failed for ' + id.slice(0, 8) + '…: Vapi ' + response.status); continue; }
      ok++;
    } catch (error) { failed++; log.warn?.('AI Caller noise filter failed for ' + id.slice(0, 8) + '…: ' + error.message); }
  }
  if (!failed) await pool.query('INSERT IGNORE INTO app_settings (setting_key,setting_value) VALUES (?,?)', [MARKER, JSON.stringify({ ok, missing, at: new Date().toISOString() })]);
  return { ok, failed, missing };
}
