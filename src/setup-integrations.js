// Post-registration setup box: Business WhatsApp, AI Caller number and Website.
// Every step is optional. "Finish" connects what can be connected automatically and reports
// an honest status per item: connected, pending (with the next action) or skipped.
// No express import: testable with mock pools.
import { normalizePhone } from './order-fulfillment.js';
import { numberSalesEnabled, NUMBER_SALES_OFF_MESSAGE } from './number-sales.js';
import { LOCAL_UNAVAILABLE_MESSAGE, ensureLocalNumbersTable } from './local-numbers.js';
import { ensureOwnLineTable, getOwnLine } from './own-line.js';
import { aiCallingPausedIn, AI_CALLING_PAUSED_MESSAGE } from './launch-mode.js';

export const KINDS = Object.freeze(['whatsapp', 'ai_caller', 'website']);
export const MODES = Object.freeze({
  whatsapp: ['meta_signup'],
  ai_caller: ['forward', 'import', 'new'],
  website: ['builder', 'domain', 'embed'],
});
const PLATFORM_HOSTS = /(^|\.)mar-khoor\.com$/;
const HOSTNAME = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export function normalizeDomain(value) {
  if (typeof value !== 'string') return null;
  let host = value.trim().toLowerCase();
  host = host.replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/\.$/, '');
  if (!HOSTNAME.test(host) || PLATFORM_HOSTS.test(host)) return null;
  return host;
}

/** Validates the setup box submission. Unknown kinds are rejected; missing kinds stay unchanged. */
export function validateSetup(body, env = process.env) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'Invalid setup' };
  const out = {};
  for (const [kind, entry] of Object.entries(body)) {
    if (!KINDS.includes(kind)) return { error: 'Unknown setup item' };
    if (!entry || typeof entry !== 'object') return { error: 'Invalid setup item' };
    if (entry.skip === true) { out[kind] = { mode: null, value: null, skipped: true }; continue; }
    if (!MODES[kind].includes(entry.mode)) return { error: 'Choose how to connect ' + label(kind) };
    if (kind === 'ai_caller' && entry.mode === 'new' && !numberSalesEnabled(env)) return { error: NUMBER_SALES_OFF_MESSAGE };
    let value = null;
    if (kind === 'whatsapp' || kind === 'ai_caller') {
      value = normalizePhone(entry.value);
      if (!value) return { error: 'Enter a valid ' + label(kind) + ' number' };
    } else if (entry.mode !== 'builder') {
      value = normalizeDomain(entry.value);
      if (!value) return { error: 'Enter your website domain, for example myrestaurant.com' };
    }
    out[kind] = { mode: entry.mode, value, skipped: false };
  }
  return { value: out };
}

const label = kind => ({ whatsapp: 'Business WhatsApp', ai_caller: 'AI Caller', website: 'website' })[kind];

export async function getIntegrations(pool, restaurantId) {
  const [rows] = await pool.execute('SELECT kind,mode,value,status,detail,updated_at FROM restaurant_integrations WHERE restaurant_id=?', [restaurantId]);
  // A number linked later (e.g. through Kapso) does not touch the setup row: show the number that is
  // actually linked, not the one typed at registration (they can differ).
  const wa = rows.find(row => row.kind === 'whatsapp' && row.status !== 'skipped');
  if (wa) {
    try {
      const [numbers] = await pool.execute('SELECT phone_number_id FROM whatsapp_numbers WHERE restaurant_id=? AND active=1 LIMIT 1', [restaurantId]);
      if (numbers.length) {
        let linked = null;
        try {
          const [kapso] = await pool.execute('SELECT display_phone_number FROM whatsapp_kapso_numbers WHERE restaurant_id=? ORDER BY connected_at DESC LIMIT 1', [restaurantId]);
          linked = kapso[0]?.display_phone_number || null;
        } catch { /* no Kapso table */ }
        const shown = linked || (wa.status === 'pending' ? 'number' : null);
        if (shown) {
          const detail = 'WhatsApp ' + shown + ' is linked to your AI Assistant.';
          if (wa.status !== 'connected' || wa.detail !== detail) {
            wa.status = 'connected';
            wa.detail = detail;
            await pool.execute('UPDATE restaurant_integrations SET status=?,detail=? WHERE restaurant_id=? AND kind=?', ['connected', detail.slice(0, 500), restaurantId, 'whatsapp']);
          }
        }
      }
    } catch { /* keep the stored status */ }
  }
  const byKind = Object.fromEntries(rows.map(row => [row.kind, row]));
  return KINDS.map(kind => byKind[kind]
    ? { kind, mode: byKind[kind].mode, value: byKind[kind].value, status: byKind[kind].status, detail: byKind[kind].detail, updated_at: byKind[kind].updated_at }
    : { kind, mode: null, value: null, status: 'not_started', detail: null, updated_at: null });
}

export async function saveSetup(pool, restaurantId, body) {
  const parsed = validateSetup(body);
  if (parsed.error) return { status: 400, body: { error: parsed.error } };
  try {
    for (const [kind, entry] of Object.entries(parsed.value)) {
      await pool.execute(
        'INSERT INTO restaurant_integrations(restaurant_id,kind,mode,value,status,detail) VALUES (?,?,?,?,?,NULL) '
        + 'ON DUPLICATE KEY UPDATE mode=VALUES(mode),value=VALUES(value),status=VALUES(status),detail=NULL',
        [restaurantId, kind, entry.mode, entry.value, entry.skipped ? 'skipped' : 'pending']);
    }
    return { status: 200, body: { integrations: await getIntegrations(pool, restaurantId) } };
  } catch {
    return { status: 503, body: { error: 'Setup unavailable' } };
  }
}

// Individual connectors: each returns {status, detail}. They read only this restaurant's rows.

async function connectWhatsApp(pool, restaurantId, entry) {
  const [numbers] = await pool.execute('SELECT phone_number_id FROM whatsapp_numbers WHERE restaurant_id=? AND active=1 LIMIT 1', [restaurantId]);
  if (numbers.length) {
    await pool.execute('INSERT INTO whatsapp_ai_settings(restaurant_id,enabled) VALUES (?,TRUE) ON DUPLICATE KEY UPDATE enabled=TRUE', [restaurantId]);
    return { status: 'connected', detail: 'WhatsApp ' + entry.value + ' is linked to your AI Assistant.' };
  }
  return { status: 'pending', detail: 'Verify ' + entry.value + ' with "Connect with Facebook" (Meta requires the business owner to confirm the number by code). AI replies start right after.' };
}

async function activeVoiceNumber(pool, restaurantId) {
  // A missing or broken number table must not fail the whole AI Caller step: treat it as "no number yet".
  try {
    const [inventory] = await pool.execute('SELECT phone_number FROM registration_voice_inventory WHERE restaurant_id=? LIMIT 1', [restaurantId]);
    if (inventory.length) return inventory[0].phone_number;
    const [numbers] = await pool.execute("SELECT phone_number FROM restaurant_numbers WHERE restaurant_id=? AND status='active' LIMIT 1", [restaurantId]);
    return numbers[0]?.phone_number ?? null;
  } catch (error) {
    console.error('[setup] AI number lookup failed for restaurant', restaurantId, error?.code || error?.message);
    return null;
  }
}

// "Connect my own number": the business's own SIM / landline / office line (src/own-line.js).
async function ownLineStatus(pool, restaurantId, entry, deps) {
  let line;
  try {
    await (deps.ensureOwnLineTable ?? ensureOwnLineTable)(pool);
    line = await (deps.getOwnLine ?? getOwnLine)(pool, restaurantId);
  } catch (error) {
    console.error('[setup] own line lookup failed for restaurant', restaurantId, error?.code || error?.message);
    line = null;
  }
  if (line && (line.status === 'connected' || line.first_call_at))
    return { status: 'connected', detail: 'AI Caller is answering on your own number ' + line.phone_number + '.' };
  const bought = await activeVoiceNumber(pool, restaurantId);
  if (bought) return { status: 'connected', detail: 'AI Caller is answering on ' + bought + '.' };
  if (line)
    return { status: 'pending', detail: 'Your own line ' + line.phone_number + ' is ready. Put the SIP settings (AI receptionist → Use your own number) into your gateway or phone system, then call the number once to test.' };
  return { status: 'pending', detail: 'Open AI receptionist → Use your own number to connect ' + entry.value + ' (spare SIM, landline or office phone system). No number to buy and no monthly number fee.' };
}

// The owner's local-number request (src/local-numbers.js) decides what the setup box says.
const REVIEW_TEXT = { pending_review: 'pending review', action_required: 'more information needed', declined: 'declined', active: 'active' };
async function localRequest(pool, restaurantId) {
  let row;
  try {
    await ensureLocalNumbersTable(pool);
    const [rows] = await pool.execute('SELECT status,requirements_status FROM local_number_requests WHERE restaurant_id=? LIMIT 1', [restaurantId]);
    row = rows[0];
  } catch { return null; }
  if (!row) return null;
  if (row.status === 'unavailable') return { status: 'pending', detail: LOCAL_UNAVAILABLE_MESSAGE + '.' };
  if (!['confirmed', 'ordered'].includes(row.status)) return null;
  const review = REVIEW_TEXT[row.requirements_status];
  if (row.requirements_status === 'declined')
    return { status: 'pending', detail: 'Local number documents: declined by the phone company. Send new documents (AI Caller → Local number) or use Connect my own number.' };
  return { status: 'pending', detail: 'Local number price confirmed' + (review ? ' · documents: ' + review : '') + '. The number is bought and connected right after your plan payment is confirmed.' };
}

async function connectAiCaller(pool, restaurantId, entry, deps) {
  const [countries] = await pool.execute('SELECT country_code FROM restaurants WHERE id=? LIMIT 1', [restaurantId]);
  if ((deps.aiCallingPausedIn ?? aiCallingPausedIn)(countries[0]?.country_code)) return { status: 'pending', detail: AI_CALLING_PAUSED_MESSAGE };
  if (entry.mode === 'import') return ownLineStatus(pool, restaurantId, entry, deps);
  let number = await activeVoiceNumber(pool, restaurantId);
  if (!number && entry.mode === 'forward' && deps.assignVoiceNumber) {
    const [restaurants] = await pool.execute('SELECT country_code FROM restaurants WHERE id=? LIMIT 1', [restaurantId]);
    if (restaurants.length) {
      const assigned = await deps.assignVoiceNumber(pool, restaurantId, restaurants[0].country_code);
      if (assigned?.status === 'active') number = assigned.number;
    }
  }
  if (number && entry.mode === 'forward')
    return { status: 'connected', detail: 'Your AI Caller number is ' + number + '. Forward calls from ' + entry.value + ' to it (ask your phone provider for "call forwarding").' };
  if (number) return { status: 'connected', detail: 'AI Caller is answering on ' + number + '.' };
  if (entry.mode === 'forward' || entry.mode === 'new') {
    const local = await localRequest(pool, restaurantId);
    if (local) return local;
  }
  if (entry.mode === 'forward') return { status: 'pending', detail: 'Check and confirm the monthly price of a local number in your country (AI Caller → Local number). Nothing is bought before you confirm.' };
  return { status: 'pending', detail: 'Confirm the monthly price of your new local number (AI Caller → Local number). It is bought only after you confirm and your plan payment is confirmed.' };
}

async function connectWebsite(pool, restaurantId, entry, deps) {
  const [sites] = await pool.execute('SELECT published FROM restaurant_sites WHERE restaurant_id=? LIMIT 1', [restaurantId]);
  const [restaurants] = await pool.execute('SELECT slug FROM restaurants WHERE id=? LIMIT 1', [restaurantId]);
  const slug = restaurants[0]?.slug;
  const siteUrl = (deps.baseUrl || 'https://mar-khoor.com') + '/r/' + slug;
  if (entry.mode === 'builder') {
    if (sites[0]?.published) return { status: 'connected', detail: 'Your website is live at ' + siteUrl + ' with the AI Assistant, WhatsApp and AI Caller.' };
    return { status: 'pending', detail: 'Open "My Website", write it with AI and press Publish. It goes live at ' + siteUrl + '.' };
  }
  if (entry.mode === 'domain')
    return { status: 'pending', detail: 'Domain ' + entry.value + ' saved. Domain verification and SSL are the next step; we will show the DNS record to add here.' };
  return { status: 'pending', detail: 'Saved ' + entry.value + '. Turn on the widget in AI Website → "Use Mar-Khoor on your own website" and paste its one-line code into your site to add the AI Assistant, WhatsApp and AI Caller buttons.' };
}

const CONNECTORS = { whatsapp: connectWhatsApp, ai_caller: connectAiCaller, website: connectWebsite };

/** Runs every saved, non-skipped item. One failing item never blocks the others. */
export async function finishSetup(pool, restaurantId, deps = {}) {
  let saved;
  try { saved = await getIntegrations(pool, restaurantId); }
  catch { return { status: 503, body: { error: 'Setup unavailable' } }; }
  for (const item of saved) {
    if (item.status === 'not_started' || item.status === 'skipped' || !item.mode) continue;
    let result;
    try { result = await CONNECTORS[item.kind](pool, restaurantId, item, deps); }
    catch (error) {
      console.error('[setup] connecting', item.kind, 'failed for restaurant', restaurantId, error?.code || error?.message);
      result = { status: 'failed', detail: 'Could not connect right now. Press Finish again in a few minutes.' };
    }
    try {
      await pool.execute('UPDATE restaurant_integrations SET status=?,detail=? WHERE restaurant_id=? AND kind=?', [result.status, result.detail.slice(0, 500), restaurantId, item.kind]);
    } catch { /* reported below from the fresh read */ }
  }
  try {
    await pool.execute("INSERT INTO restaurant_setup(restaurant_id,selected_services,skipped) VALUES (?,'[]',FALSE) ON DUPLICATE KEY UPDATE skipped=FALSE", [restaurantId]);
    return { status: 200, body: { integrations: await getIntegrations(pool, restaurantId) } };
  } catch {
    return { status: 503, body: { error: 'Setup unavailable' } };
  }
}
