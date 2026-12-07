// Any language (owner request, 8 Dec 2026): customers may speak any language, and the AI must
// answer in the language the customer is using, not only Urdu. Used by the website / app live
// voice and added once to every phone AI Caller (Vapi) assistant.
export const LANGUAGE_RULE_MARKER = '[Mar-Khoor language rule v1]';
export const LANGUAGE_RULE = LANGUAGE_RULE_MARKER + ' Reply in the same language the customer is speaking, whatever it is (for example English, Urdu, Punjabi, Hindi, Arabic, Pashto, Sindhi, Greek, Spanish, French, Turkish). If they mix languages, as in Roman Urdu with English words, answer in the same mix. If they switch language, switch with them from your next reply. Do not change to Urdu or English on your own. Keep menu item names as they are written on the menu.';

/** Append the rule to a Vapi model's system message (idempotent). */
export function withLanguageRule(model) {
  if (!model || typeof model !== 'object') return model;
  const messages = Array.isArray(model.messages) ? model.messages.map(m => ({ ...m })) : [];
  const system = messages.find(m => m.role === 'system');
  if (system) {
    if (String(system.content || '').includes(LANGUAGE_RULE_MARKER)) return model;
    system.content = String(system.content || '').trimEnd() + '\n\n' + LANGUAGE_RULE;
  } else messages.unshift({ role: 'system', content: LANGUAGE_RULE });
  return { ...model, messages };
}

/** Which speech-to-text the assistant uses (no secrets): tells whether it can hear every language. */
export const transcriberSummary = t => t && typeof t === 'object'
  ? { provider: String(t.provider || ''), model: String(t.model || ''), language: String(t.language || '') }
  : null;

const SETTINGS_SQL = `CREATE TABLE IF NOT EXISTS app_settings (
 setting_key VARCHAR(80) NOT NULL PRIMARY KEY,
 setting_value TEXT NULL,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;
const MARKER = 'vapi_language_rule_v1';

/** One-time: add the language rule to the template and every business assistant's prompt. */
export async function ensureLanguageRule(pool, { env = process.env, fetcher = fetch, log = console } = {}) {
  const apiKey = env.VAPI_API_KEY;
  if (!apiKey) return { skipped: 'no key' };
  await pool.query(SETTINGS_SQL);
  const [done] = await pool.query('SELECT setting_value FROM app_settings WHERE setting_key=?', [MARKER]);
  if (done.length) return { skipped: 'done', result: String(done[0].setting_value || '').slice(0, 300) };
  const ids = [];
  if (env.VAPI_TEMPLATE_ASSISTANT_ID) ids.push(env.VAPI_TEMPLATE_ASSISTANT_ID);
  try { const [rows] = await pool.query('SELECT assistant_id FROM voice_assistants'); for (const r of rows) if (r.assistant_id) ids.push(String(r.assistant_id)); } catch { /* template only */ }
  let ok = 0, failed = 0, missing = 0, transcriber = null;
  const headers = { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' };
  for (const id of [...new Set(ids)]) {
    try {
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) throw Error('bad id');
      const got = await fetcher('https://api.vapi.ai/assistant/' + id, { headers, redirect: 'error', signal: AbortSignal.timeout(20000) });
      if (got.status === 404) { missing++; continue; }
      if (!got.ok) throw Error('Vapi ' + got.status);
      const assistant = await got.json();
      if (id === env.VAPI_TEMPLATE_ASSISTANT_ID) transcriber = transcriberSummary(assistant?.transcriber);
      if (!assistant?.model) { ok++; continue; }
      const model = withLanguageRule(assistant.model);
      if (model === assistant.model) { ok++; continue; }
      const res = await fetcher('https://api.vapi.ai/assistant/' + id, { method: 'PATCH', headers, redirect: 'error', signal: AbortSignal.timeout(20000), body: JSON.stringify({ model }) });
      if (!res.ok) throw Error('Vapi ' + res.status);
      ok++;
    } catch (error) { failed++; log.warn?.('AI Caller language rule failed for ' + String(id).slice(0, 8) + '…: ' + error.message); }
  }
  const result = { ok, failed, missing, template_transcriber: transcriber };
  if (!failed) await pool.query('INSERT IGNORE INTO app_settings (setting_key,setting_value) VALUES (?,?)', [MARKER, JSON.stringify({ ...result, at: new Date().toISOString() })]);
  return result;
}
