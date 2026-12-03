// Automatic AI Caller number for paid subscriptions (no express import; testable with mocks).
//
// Runs when the super admin confirms a subscription payment (status -> active) for a plan that
// includes a dedicated number (Premium, Enterprise). Steps, each safe to repeat:
//   1. make sure the restaurant has exactly one active Vapi assistant (copy the template if none);
//   2. if the restaurant has no number yet AND the owner confirmed the local-number price
//      (src/local-numbers.js), search Telnyx in the restaurant's own country only (the number type the
//      owner was quoted) and pick the first number whose provider cost is known, within the caps and
//      not above the cost the owner confirmed. No confirmation = nothing is bought;
//   3. claim it in restaurant_numbers (one subscription number per restaurant, enforced by a unique
//      key), order it from Telnyx, and import it into Vapi bound to the assistant.
// Countries that need documents leave the number "pending provider"; the retry job finishes it.
// This spends real money: it only runs for an active, paid subscription, never twice per restaurant.
import { hasNumberAddon } from './stripe-billing.js';
import { hasToolNumber } from './tools.js';
import { randomUUID } from 'node:crypto';
import { searchNumbers, orderNumber, E164 } from './providers/telnyx.js';
import { importTelnyxNumber, findTelnyxCredential } from './providers/vapi-numbers.js';
import { cloneAssistant } from './providers/vapi-assistants.js';
import { femaleVoice } from './vapi-voice.js';
import { retryNumber } from './provisioning.js';
import { planCatalog } from './subscriptions.js';
import { confirmedLocalRequest, LOCAL_UNAVAILABLE_MESSAGE } from './local-numbers.js';
import { isTestRestaurant, numberSalesAllowedIn } from './launch-mode.js';

export function autoProvisionDeps(env = process.env) {
  const cap = (value, fallback) => {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? number : fallback;
  };
  return {
    fetcher: fetch,
    // Explicit opt-in is required for any number purchase or provider-number retry.
    // Keep this OFF for four-business demos using existing forwarding/number mappings.
    allowPurchases: env.VOICE_AUTOPROVISION_ENABLED === '1',
    telnyxKey: env.TELNYX_API_KEY,
    vapiKey: env.VAPI_API_KEY,
    credentialId: env.VAPI_TELNYX_CREDENTIAL_ID,
    templateAssistantId: env.VAPI_TEMPLATE_ASSISTANT_ID,
    maxMonthlyUsd: cap(env.TELNYX_MAX_MONTHLY_USD, 50),
    maxUpfrontUsd: cap(env.TELNYX_MAX_UPFRONT_USD, 50),
    requirementGroup: country => env['TELNYX_REQUIREMENT_GROUP_' + country],
  };
}

export function missingConfig(deps) {
  const missing = [];
  if (!deps.telnyxKey) missing.push('TELNYX_API_KEY');
  if (!deps.vapiKey) missing.push('VAPI_API_KEY');
  if (!deps.templateAssistantId) missing.push('VAPI_TEMPLATE_ASSISTANT_ID');
  return missing;
}

export function includesNumber(planKey) {
  return Boolean(planCatalog('USD').find(plan => plan.key === planKey)?.dedicated_number?.included);
}

// Picks the first candidate whose cost is known, in USD and within the caps. Unknown cost = skip.
export function pickNumber(candidates, { maxMonthlyUsd, maxUpfrontUsd }) {
  for (const item of candidates) {
    if (!E164.test(item.phone_number || '')) continue;
    if (item.currency !== 'USD') continue;
    const known = value => (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) && Number.isFinite(Number(value));
    if (!known(item.monthly_cost)) continue; // a number whose monthly cost Telnyx does not state is never bought
    if (item.upfront_cost != null && !known(item.upfront_cost)) continue;
    const monthly = Number(item.monthly_cost), upfront = Number(item.upfront_cost ?? 0);
    if (monthly < 0 || upfront < 0) continue;
    if (monthly <= maxMonthlyUsd && upfront <= maxUpfrontUsd) return item;
  }
  return null;
}

const result = (status, detail, extra = {}) => ({ status, detail, ...extra });

async function markCaller(pool, restaurantId, status, detail) {
  // Reflect the outcome in the restaurant's setup box (only if they chose the AI Caller).
  await pool.execute("UPDATE restaurant_integrations SET status=?,detail=? WHERE restaurant_id=? AND kind='ai_caller' AND status<>'skipped'",
    [status, detail.slice(0, 500), restaurantId]).catch(() => {});
}

export async function ensureAssistant(pool, restaurant, deps) {
  const [rows] = await pool.execute('SELECT assistant_id FROM voice_assistants WHERE restaurant_id=? AND active=1 LIMIT 2', [restaurant.id]);
  if (rows.length === 1) return rows[0].assistant_id;
  if (rows.length > 1) throw Object.assign(Error('This restaurant has more than one active voice assistant; keep one in Voice integrations'), { needsReview: true });
  const created = await cloneAssistant({ apiKey: deps.vapiKey, templateId: deps.templateAssistantId, name: 'MarKhoor ' + restaurant.id + ' ' + restaurant.name, restaurantId: restaurant.id, restaurantName: restaurant.name, voice: femaleVoice(restaurant.country_code), fetcher: deps.fetcher });
  await pool.execute('INSERT INTO voice_assistants(assistant_id,restaurant_id,active) VALUES (?,?,TRUE)', [created.id, restaurant.id]);
  // A clinic, salon or hotel gets its booking tools and type rules on the new assistant right away.
  import('./voice-bookings.js').then(m => m.syncCallBookingTools(pool, restaurant.id)).catch(() => {});
  return created.id;
}

// VAPI_TELNYX_CREDENTIAL_ID is optional: without it the Telnyx credential saved in the Vapi
// dashboard is looked up once and reused.
let discoveredCredential = null;
async function withCredential(deps) {
  if (deps.credentialId) return deps;
  if (!discoveredCredential) discoveredCredential = await findTelnyxCredential({ apiKey: deps.vapiKey, fetcher: deps.fetcher });
  return { ...deps, credentialId: discoveredCredential };
}
export function resetDiscoveredCredential() { discoveredCredential = null; }

export async function provisionSubscriptionNumber(pool, restaurantId, baseDeps = autoProvisionDeps()) {
  // Do not start Telnyx/Vapi provisioning when automatic purchases are disabled.
  // A manually linked existing number and its assistant can still be used elsewhere.
  if (baseDeps.allowPurchases !== true)
    return result('disabled', 'Automatic phone-number purchases are disabled. Use an existing verified number and call forwarding.');
  const missing = missingConfig(baseDeps);
  if (missing.length) return result('not_configured', 'Automatic numbers are off until these server settings are added: ' + missing.join(', ') + '.');
  let deps;
  try { deps = await withCredential(baseDeps); }
  catch (error) { return result('not_configured', error.message); }

  const [subs] = await pool.execute('SELECT plan_key,status FROM restaurant_subscriptions WHERE restaurant_id=? LIMIT 1', [restaurantId]);
  const sub = subs[0];
  // A paid AI Calling tool with a new number counts like a plan that includes one.
  const toolNumber = await hasToolNumber(pool, restaurantId);
  // Businesses in AI_CALLING_TEST_RESTAURANT_IDS may test without a paid plan (the owner still confirms the price).
  const testBusiness = (deps.isTestRestaurant ?? isTestRestaurant)(restaurantId);
  if (!toolNumber && !testBusiness) {
    if (!sub || sub.status !== 'active') return result('skipped', 'The subscription is not active (payment not confirmed).');
    if (!includesNumber(sub.plan_key) && !(await hasNumberAddon(pool, restaurantId))) return result('skipped', 'This plan does not include a dedicated AI number.');
  }

  const [restaurants] = await pool.execute('SELECT id,name,country_code FROM restaurants WHERE id=? LIMIT 1', [restaurantId]);
  const restaurant = restaurants[0];
  if (!restaurant) return result('failed', 'Restaurant not found.');

  // Already has a number (inventory, earlier purchase, or one in progress)? Never buy a second one.
  const [inventory] = await pool.execute('SELECT phone_number FROM registration_voice_inventory WHERE restaurant_id=? LIMIT 1', [restaurantId]);
  if (inventory.length) return result('active', 'AI Caller number ' + inventory[0].phone_number + ' is already assigned.', { phone_number: inventory[0].phone_number });
  const [existing] = await pool.execute("SELECT id,phone_number,status FROM restaurant_numbers WHERE restaurant_id=? AND status<>'failed' ORDER BY id DESC LIMIT 1", [restaurantId]);
  if (existing.length) {
    const row = existing[0];
    if (row.status === 'active') return result('active', 'AI Caller number ' + row.phone_number + ' is active.', { phone_number: row.phone_number });
    if (['pending_provider', 'import_failed'].includes(row.status)) return finishPending(pool, restaurantId, row, deps);
    return result('needs_review', 'A purchase for ' + row.phone_number + ' is in progress or its outcome is unknown. Check the Telnyx portal before doing anything else.');
  }

  // NUMBER_SALES_COUNTRIES (e.g. GR while testing) limits where new numbers are sold.
  if (!(deps.salesAllowedIn ?? numberSalesAllowedIn)(restaurant.country_code))
    return result('unavailable', LOCAL_UNAVAILABLE_MESSAGE + '.');
  // A route that names another provider (or "unavailable") blocks automatic purchase; no route = Telnyx.
  const [routes] = await pool.execute('SELECT provider,mode FROM number_routes WHERE country_code=? LIMIT 1', [restaurant.country_code]);
  if (routes.length && (routes[0].provider !== 'telnyx' || routes[0].mode === 'unavailable'))
    return result('unavailable', LOCAL_UNAVAILABLE_MESSAGE + '.');

  // Never buy without the owner confirming the price of a number in their own country.
  let request;
  try { request = await confirmedLocalRequest(pool, restaurantId); }
  catch { return result('failed', 'Database unavailable.'); }
  if (!request || request.country_code !== restaurant.country_code) {
    const detail = 'Check and confirm the monthly price of your local AI Caller number (Setup → AI Caller). Nothing is bought before you confirm.';
    await markCaller(pool, restaurantId, 'pending', detail);
    return result('needs_confirmation', detail);
  }
  if (request.requirements_status === 'declined') {
    const detail = 'The phone company declined the documents for your local number. Send new documents in Setup → AI Caller, or use Connect my own number.';
    await markCaller(pool, restaurantId, 'pending', detail);
    return result('needs_documents', detail);
  }

  let assistantId;
  try { assistantId = await ensureAssistant(pool, restaurant, deps); }
  catch (error) { return result(error.needsReview ? 'needs_review' : 'failed', 'Could not prepare the voice assistant: ' + error.message); }

  let candidates;
  try { candidates = await searchNumbers({ apiKey: deps.telnyxKey, country: restaurant.country_code, type: request.number_type || 'local', limit: 10, fetcher: deps.fetcher }); }
  catch (error) { return result('failed', 'Telnyx search failed: ' + error.message + '. It will be retried.'); }
  candidates = candidates.filter(item => item.country_code === restaurant.country_code);
  if (!candidates.length) {
    await pool.execute("UPDATE local_number_requests SET status='unavailable',last_error=? WHERE restaurant_id=? AND status='confirmed'", ['No local number left in ' + restaurant.country_code + '.', restaurantId]).catch(() => {});
    await markCaller(pool, restaurantId, 'pending', LOCAL_UNAVAILABLE_MESSAGE + '.');
    return result('unavailable', LOCAL_UNAVAILABLE_MESSAGE + '.');
  }
  // Never pay the provider more than the cost behind the price the owner confirmed.
  const confirmedMonthly = Number(request.provider_monthly_usd_cents) / 100, confirmedUpfront = Number(request.provider_upfront_usd_cents ?? 0) / 100;
  const choice = pickNumber(candidates, { maxMonthlyUsd: Math.min(deps.maxMonthlyUsd, confirmedMonthly), maxUpfrontUsd: Math.min(deps.maxUpfrontUsd, confirmedUpfront) });
  if (!choice) {
    // The price went up: send the owner back to confirm the new price (the old quote is expired).
    await pool.execute("UPDATE local_number_requests SET status='quoted',quote_expires_at=NOW(),last_error=? WHERE restaurant_id=? AND status='confirmed'", ['The local number price changed. Check the new price and confirm again.', restaurantId]).catch(() => {});
    const detail = 'The local number price changed. Check the new price and confirm again (Setup → AI Caller).';
    await markCaller(pool, restaurantId, 'pending', detail);
    return result('needs_confirmation', detail);
  }

  let rowId;
  try {
    const [claim] = await pool.execute(
      "INSERT INTO restaurant_numbers(restaurant_id,plan_order_id,subscription_restaurant_id,country_code,phone_number,provider,status) VALUES (?,NULL,?,?,?,'telnyx','ordering')",
      [restaurantId, restaurantId, restaurant.country_code, choice.phone_number]);
    rowId = claim.insertId;
  } catch (error) {
    if (error?.code === 'ER_DUP_ENTRY') return result('needs_review', 'A subscription number already exists for this restaurant or that number is taken.');
    return result('failed', 'Database unavailable.');
  }

  const reference = 'mar-khoor-sub-' + restaurantId + '-' + randomUUID();
  let ordered;
  try {
    ordered = await orderNumber({ apiKey: deps.telnyxKey, phoneNumber: choice.phone_number, requirementGroupId: request.requirement_group_id || deps.requirementGroup(restaurant.country_code), customerReference: reference, fetcher: deps.fetcher });
  } catch (error) {
    if (error.providerStatus) {
      // Telnyx answered with an error: nothing was bought. Free the slot so a later run can try again.
      await pool.execute("UPDATE restaurant_numbers SET status='failed',subscription_restaurant_id=NULL,last_error=? WHERE id=?", [String(error.message).slice(0, 255), rowId]);
      return result('failed', 'Telnyx did not sell ' + choice.phone_number + ': ' + error.message);
    }
    // No answer: the purchase may exist. Keep the claim so nothing is bought twice.
    await pool.execute('UPDATE restaurant_numbers SET last_error=? WHERE id=?', [('Outcome unknown. Check Telnyx for reference ' + reference).slice(0, 255), rowId]);
    console.warn(JSON.stringify({ event: 'telnyx_auto_purchase_needs_review', restaurant_id: restaurantId }));
    return result('needs_review', 'Telnyx did not answer; check the Telnyx portal for reference ' + reference + '.', { customer_reference: reference });
  }
  await pool.execute('UPDATE restaurant_numbers SET provider_order_id=? WHERE id=?', [ordered.orderId, rowId]);
  await pool.execute("UPDATE local_number_requests SET status='ordered' WHERE restaurant_id=? AND status='confirmed'", [restaurantId]).catch(() => {});
  const row = { id: rowId, restaurant_id: restaurantId, plan_order_id: null, phone_number: choice.phone_number };
  if (ordered.status !== 'success') {
    await pool.execute("UPDATE restaurant_numbers SET status='pending_provider' WHERE id=?", [rowId]);
    const detail = 'Number ' + choice.phone_number + ' is reserved; the phone company is still activating it (documents may be needed). It connects automatically when ready.';
    await markCaller(pool, restaurantId, 'pending', detail);
    return result('pending_provider', detail, { phone_number: choice.phone_number });
  }
  try {
    const imported = await importTelnyxNumber({ apiKey: deps.vapiKey, credentialId: deps.credentialId, number: choice.phone_number, assistantId, name: 'MarKhoor ' + restaurantId, fetcher: deps.fetcher });
    await pool.execute("UPDATE restaurant_numbers SET status='active',vapi_phone_id=?,last_error=NULL WHERE id=?", [imported.id, rowId]);
  } catch (error) {
    await pool.execute("UPDATE restaurant_numbers SET status='import_failed',last_error=? WHERE id=?", [String(error.message).slice(0, 255), rowId]);
    return result('import_failed', 'Number ' + choice.phone_number + ' was bought but connecting it to the AI failed: ' + error.message + '. It will be retried.', { phone_number: row.phone_number });
  }
  const detail = 'AI Caller is answering on ' + choice.phone_number + '. Forward your restaurant calls to it, or share it with customers.';
  await markCaller(pool, restaurantId, 'connected', detail);
  return result('active', detail, { phone_number: choice.phone_number });
}

async function finishPending(pool, restaurantId, row, deps) {
  const outcome = await retryNumber(pool, row.id, { fetcher: deps.fetcher, telnyxKey: deps.telnyxKey, vapiKey: deps.vapiKey, credentialId: deps.credentialId });
  if (outcome.status === 200) {
    const detail = 'AI Caller is answering on ' + row.phone_number + '. Forward your restaurant calls to it, or share it with customers.';
    await markCaller(pool, restaurantId, 'connected', detail);
    return result('active', detail, { phone_number: row.phone_number });
  }
  if (outcome.status === 202) return result('pending_provider', 'Number ' + row.phone_number + ' is still being activated by the phone company.', { phone_number: row.phone_number });
  return result('failed', outcome.body?.error || 'Retry failed.', { phone_number: row.phone_number });
}

// Background job: finishes subscription numbers that were waiting on the phone company or the
// Vapi import. Small batches; never buys anything new.
export async function retryPendingSubscriptionNumbers(pool, baseDeps = autoProvisionDeps(), limit = 10) {
  if (baseDeps.allowPurchases !== true) return [];
  if (missingConfig(baseDeps).length) return [];
  let deps;
  try { deps = await withCredential(baseDeps); } catch { return []; }
  const [rows] = await pool.execute(
    "SELECT id,restaurant_id,phone_number,status FROM restaurant_numbers WHERE subscription_restaurant_id IS NOT NULL AND status IN ('pending_provider','import_failed') ORDER BY updated_at LIMIT " + Math.min(Math.max(Number(limit) || 10, 1), 50));
  const outcomes = [];
  for (const row of rows) {
    try { outcomes.push({ id: row.id, ...(await finishPending(pool, row.restaurant_id, row, deps)) }); }
    catch { outcomes.push({ id: row.id, status: 'failed' }); }
  }
  return outcomes;
}
