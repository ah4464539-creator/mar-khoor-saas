// AI Caller "Forward my calls": a LOCAL number in the business's own country.
//
// Forwarding from the owner's phone to the AI number is charged by their phone company. A number in
// the same country keeps that a domestic call; a number abroad (for example a US number for a Greek
// restaurant) makes every forwarded call international. So:
//   1. quote:    search Telnyx in restaurants.country_code only (local first, then national numbers,
//                voice required), read the regulatory requirements (GET /requirements) and show the
//                monthly price in the owner's currency. Never another country: no silent US fallback.
//   2. document: owners upload each required document (ID, LOI, ...) before confirming.
//   3. confirm:  the owner confirms the exact price shown; textual (VAT, ...) and address values are
//                sent, a Telnyx requirement group is created and its review status tracked.
//   4. purchase: only src/voice-autoprovision.js buys, only for a paid plan and only with a confirmed
//                request whose provider cost has not gone up.
// No express import: testable with mock pools.
import { randomUUID } from 'node:crypto';
import { log } from './observability.js';
import { searchNumbers, listRequirements, createAddress, uploadDocument, createRequirementGroup, getRequirementGroup } from './providers/telnyx.js';
import { numberSalesEnabled, NUMBER_SALES_OFF_MESSAGE } from './number-sales.js';
import { getUsdRates } from './fx-rates.js';
import { numberSalesAllowedIn } from './launch-mode.js';

export const LOCAL_UNAVAILABLE_MESSAGE = 'A local AI number is not available in your country yet. Please check again later.';
export const PREFERRED_TYPES = Object.freeze(['local', 'national']);
export const QUOTE_TTL_MS = 15 * 60 * 1000; // Telnyx only sells numbers from a recent search
export const MAX_DOCUMENT_BYTES = 700 * 1024; // keeps the base64 upload under the 1 MB JSON limit
const DOCUMENT_TYPES = { 'application/pdf': '%PDF', 'image/jpeg': '\xff\xd8\xff', 'image/png': '\x89PNG' };

export const LOCAL_NUMBERS_SQL = `CREATE TABLE IF NOT EXISTS local_number_requests (
 restaurant_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
 country_code CHAR(2) NOT NULL,
 number_type VARCHAR(16) NOT NULL DEFAULT 'local',
 sample_number VARCHAR(20) NULL,
 provider_monthly_usd_cents INT UNSIGNED NULL,
 provider_upfront_usd_cents INT UNSIGNED NULL,
 price_monthly_usd_cents INT UNSIGNED NULL,
 price_upfront_usd_cents INT UNSIGNED NULL,
 display_currency CHAR(3) NULL,
 display_monthly_minor INT UNSIGNED NULL,
 display_upfront_minor INT UNSIGNED NULL,
 quote_expires_at DATETIME NULL,
 status VARCHAR(16) NOT NULL DEFAULT 'quoted',
 requirements_json TEXT NULL,
 documents_json TEXT NULL,
 requirement_group_id VARCHAR(64) NULL,
 requirements_status VARCHAR(20) NOT NULL DEFAULT 'none',
 confirmed_at DATETIME NULL,
 confirmed_by BIGINT UNSIGNED NULL,
 last_error VARCHAR(255) NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 KEY ix_lnr_review (requirements_status, updated_at),
 FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
) ENGINE=InnoDB`;

let tableReady = null;
export async function ensureLocalNumbersTable(pool) {
  if (!tableReady) tableReady = pool.execute(LOCAL_NUMBERS_SQL).catch(error => { tableReady = null; throw error; });
  return tableReady;
}
export function resetLocalNumbersTable() { tableReady = null; }

export function localNumberDeps(env = process.env) {
  const cap = (value, fallback) => { const n = Number(value); return Number.isFinite(n) && n > 0 ? n : fallback; };
  return {
    salesEnabled: numberSalesEnabled(env),
    salesAllowedIn: country => numberSalesAllowedIn(country, env),
    telnyxKey: env.TELNYX_API_KEY,
    fetcher: fetch,
    loadRates: getUsdRates,
    now: () => Date.now(),
    maxMonthlyUsd: cap(env.TELNYX_MAX_MONTHLY_USD, 50),
    maxUpfrontUsd: cap(env.TELNYX_MAX_UPFRONT_USD, 50),
    logger: log,
  };
}

// Telnyx's own reason (status + detail, never the key) so a failed quote can be diagnosed from the logs.
export function logTelnyxFailure(deps, step, country, error) {
  try {
    deps?.logger?.warn?.('telnyx_quote_failed', {
      step, country,
      provider_status: Number.isInteger(error?.providerStatus) ? error.providerStatus : null,
      detail: String(error?.message ?? error ?? 'unknown').slice(0, 200),
    });
  } catch { /* logging never breaks the quote */ }
}

const parse = text => { try { const v = JSON.parse(text || 'null'); return v && typeof v === 'object' ? v : null; } catch { return null; } };
const cents = value => {
  const n = Number(value);
  return (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) && Number.isFinite(n) && n >= 0 ? Math.ceil(n * 100 - 1e-9) : null;
};

/** USD cents -> the owner's currency (minor units, rounded up). Without a rate the price stays in USD. */
export function ownerPrice(usdCents, currency, fx) {
  if (usdCents == null) return null;
  if (currency === 'USD' || !/^[A-Z]{3}$/.test(currency || '')) return { currency: 'USD', minor: usdCents };
  const rate = fx?.rates?.[currency];
  if (!(typeof rate === 'number' && rate > 0)) return { currency: 'USD', minor: usdCents };
  return { currency, minor: Math.ceil(usdCents * rate - 1e-9) };
}

/** The first candidate whose provider cost is stated in USD and fits the caps. */
export function pickLocal(candidates, { maxMonthlyUsd, maxUpfrontUsd }) {
  for (const item of candidates) {
    if (item.currency !== 'USD') continue;
    const monthly = cents(item.monthly_cost), upfront = item.upfront_cost == null ? 0 : cents(item.upfront_cost);
    if (monthly == null || upfront == null) continue; // a number without a stated price is never offered
    if (monthly <= maxMonthlyUsd * 100 && upfront <= maxUpfrontUsd * 100) return { ...item, monthlyCents: monthly, upfrontCents: upfront };
  }
  return null;
}

const PK_ADVICE = 'In Pakistan a local number needs CNIC and address documents, and approval can take a few days. You see the monthly price before anything is bought.';

function publicView(row, extra = {}) {
  if (!row) return { status: 'none', ...extra };
  const requirements = parse(row.requirements_json) || [];
  const documents = parse(row.documents_json) || {};
  return {
    status: row.status,
    country: row.country_code,
    number_type: row.number_type,
    sample_number: row.status === 'quoted' ? row.sample_number : null,
    monthly: row.display_monthly_minor == null ? null : { currency: row.display_currency, minor: row.display_monthly_minor },
    upfront: row.display_upfront_minor == null ? null : { currency: row.display_currency, minor: row.display_upfront_minor },
    quote_expires_at: row.quote_expires_at ? new Date(row.quote_expires_at).toISOString() : null,
    requirements: requirements.map(item => ({ ...item, uploaded: item.type === 'document' ? Boolean(documents[item.id]) : undefined, filename: documents[item.id]?.filename })),
    requirements_status: row.requirements_status,
    message: row.status === 'unavailable' ? LOCAL_UNAVAILABLE_MESSAGE : row.last_error || null,
    own_number_recommended: row.country_code === 'PK',
    advice: row.country_code === 'PK' ? PK_ADVICE : null,
    ...extra,
  };
}

async function loadRow(pool, restaurantId) {
  await ensureLocalNumbersTable(pool);
  const [rows] = await pool.execute('SELECT * FROM local_number_requests WHERE restaurant_id=? LIMIT 1', [restaurantId]);
  return rows[0] ?? null;
}

/** Dashboard status: the request plus the number itself once it was ordered. */
export async function getLocalNumber(pool, restaurantId) {
  try {
    const row = await loadRow(pool, restaurantId);
    const [numbers] = await pool.execute("SELECT phone_number,status FROM restaurant_numbers WHERE restaurant_id=? AND status<>'failed' ORDER BY id DESC LIMIT 1", [restaurantId]);
    const number = numbers[0] ? { phone_number: numbers[0].phone_number, status: numbers[0].status } : null;
    return { status: 200, body: { local_number: publicView(row, { number }) } };
  } catch { return { status: 503, body: { error: 'Local number status unavailable' } }; }
}

async function markUnavailable(pool, restaurant, reason) {
  await pool.execute(
    "INSERT INTO local_number_requests(restaurant_id,country_code,status,last_error) VALUES (?,?,'unavailable',?) "
    + "ON DUPLICATE KEY UPDATE country_code=VALUES(country_code),status='unavailable',last_error=VALUES(last_error),sample_number=NULL,quote_expires_at=NULL",
    [restaurant.id, restaurant.country_code, String(reason).slice(0, 255)]);
  return { status: 200, body: { local_number: { status: 'unavailable', available: false, country: restaurant.country_code, message: LOCAL_UNAVAILABLE_MESSAGE,
    own_number_recommended: restaurant.country_code === 'PK', advice: restaurant.country_code === 'PK' ? PK_ADVICE : null } } };
}

/** Searches the restaurant's own country and stores a short-lived quote. Buys nothing. */
export async function quoteLocalNumber(pool, restaurantId, deps = localNumberDeps()) {
  if (!deps.salesEnabled) return { status: 409, body: { error: NUMBER_SALES_OFF_MESSAGE, code: 'sales_off', message: LOCAL_UNAVAILABLE_MESSAGE } };
  if (!deps.telnyxKey) return { status: 409, body: { error: LOCAL_UNAVAILABLE_MESSAGE, code: 'not_configured' } };
  let restaurant, existing, route;
  try {
    const [restaurants] = await pool.execute('SELECT id,country_code,currency FROM restaurants WHERE id=? LIMIT 1', [restaurantId]);
    restaurant = restaurants[0];
    if (!restaurant) return { status: 404, body: { error: 'Restaurant not found' } };
    existing = await loadRow(pool, restaurantId);
    const [routes] = await pool.execute('SELECT provider,mode,monthly_minor,setup_minor FROM number_routes WHERE country_code=? LIMIT 1', [restaurant.country_code]);
    route = routes[0] ?? null;
  } catch { return { status: 503, body: { error: 'Database unavailable' } }; }
  if (existing && ['confirmed', 'ordered'].includes(existing.status))
    return { status: 409, body: { error: 'You already confirmed a local number.', local_number: publicView(existing) } };
  const country = restaurant.country_code;
  if (!/^[A-Z]{2}$/.test(country || '')) return { status: 409, body: { error: LOCAL_UNAVAILABLE_MESSAGE } };
  // While testing, new numbers are sold only in NUMBER_SALES_COUNTRIES (e.g. GR).
  if (deps.salesAllowedIn && !deps.salesAllowedIn(country))
    return markUnavailable(pool, restaurant, 'New numbers are not offered in ' + country + ' yet.').catch(() => ({ status: 503, body: { error: 'Database unavailable' } }));
  if (route && (route.provider !== 'telnyx' || route.mode === 'unavailable'))
    return markUnavailable(pool, restaurant, 'No local numbers are offered in ' + country + '.').catch(() => ({ status: 503, body: { error: 'Database unavailable' } }));

  let choice = null;
  try {
    for (const type of PREFERRED_TYPES) {
      const found = await searchNumbers({ apiKey: deps.telnyxKey, country, type, limit: 10, fetcher: deps.fetcher });
      choice = pickLocal(found.filter(item => item.country_code === country), deps);
      if (choice) break;
    }
  } catch (error) {
    logTelnyxFailure(deps, 'search', country, error);
    // Telnyx sells no numbers at all in some countries (e.g. PK): that is "not offered here", not an outage.
    if (error?.providerStatus === 400 && /no coverage/i.test(String(error?.message ?? '')))
      return markUnavailable(pool, restaurant, 'No local numbers are offered in ' + country + '.').catch(() => ({ status: 503, body: { error: 'Database unavailable' } }));
    return { status: 502, body: { error: 'Could not check local numbers right now. Try again in a minute.' } };
  }
  if (!choice) return markUnavailable(pool, restaurant, 'No local number with voice in ' + country + '.').catch(() => ({ status: 503, body: { error: 'Database unavailable' } }));

  let requirements;
  try { requirements = await listRequirements({ apiKey: deps.telnyxKey, country, type: choice.phone_number_type, fetcher: deps.fetcher }); }
  catch (error) {
    logTelnyxFailure(deps, 'requirements', country, error);
    return { status: 502, body: { error: 'Could not check which documents ' + country + ' needs. Try again in a minute.' } };
  }
  if (requirements.some(item => item.type === 'action'))
    return markUnavailable(pool, restaurant, 'Numbers in ' + country + ' need a manual step with the phone company.').catch(() => ({ status: 503, body: { error: 'Database unavailable' } }));

  // What the owner pays: the price set for the country (never below the provider's cost).
  const monthlyUsd = Math.max(choice.monthlyCents, Number(route?.monthly_minor) || 0);
  const upfrontUsd = Math.max(choice.upfrontCents, Number(route?.setup_minor) || 0);
  let fx = null;
  try { fx = await deps.loadRates(); } catch { fx = null; }
  const monthly = ownerPrice(monthlyUsd, restaurant.currency, fx);
  const upfront = ownerPrice(upfrontUsd, monthly.currency === 'USD' ? 'USD' : restaurant.currency, fx);
  const expires = new Date(deps.now() + QUOTE_TTL_MS);
  // A new quote keeps documents already uploaded for the same requirements.
  const keepDocs = existing && existing.country_code === country && existing.number_type === choice.phone_number_type ? existing.documents_json : null;
  try {
    await pool.execute(
      'INSERT INTO local_number_requests(restaurant_id,country_code,number_type,sample_number,provider_monthly_usd_cents,provider_upfront_usd_cents,price_monthly_usd_cents,price_upfront_usd_cents,display_currency,display_monthly_minor,display_upfront_minor,quote_expires_at,status,requirements_json,documents_json,requirement_group_id,requirements_status,last_error) '
      + "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'quoted',?,?,NULL,'none',NULL) ON DUPLICATE KEY UPDATE country_code=VALUES(country_code),number_type=VALUES(number_type),sample_number=VALUES(sample_number),"
      + 'provider_monthly_usd_cents=VALUES(provider_monthly_usd_cents),provider_upfront_usd_cents=VALUES(provider_upfront_usd_cents),price_monthly_usd_cents=VALUES(price_monthly_usd_cents),price_upfront_usd_cents=VALUES(price_upfront_usd_cents),'
      + "display_currency=VALUES(display_currency),display_monthly_minor=VALUES(display_monthly_minor),display_upfront_minor=VALUES(display_upfront_minor),quote_expires_at=VALUES(quote_expires_at),status='quoted',"
      + "requirements_json=VALUES(requirements_json),documents_json=VALUES(documents_json),requirement_group_id=NULL,requirements_status='none',last_error=NULL",
      [restaurantId, country, choice.phone_number_type, choice.phone_number, choice.monthlyCents, choice.upfrontCents, monthlyUsd, upfrontUsd,
        monthly.currency, monthly.minor, upfront.minor, expires, JSON.stringify(requirements), keepDocs]);
    return { status: 200, body: { local_number: { ...publicView(await loadRow(pool, restaurantId)), available: true } } };
  } catch { return { status: 503, body: { error: 'Database unavailable' } }; }
}

function quoteOpen(row, deps) {
  if (!row || row.status !== 'quoted') return 'Get the local number price first.';
  if (!row.quote_expires_at || new Date(row.quote_expires_at).getTime() <= deps.now()) return 'This price has expired. Check the price again.';
  return null;
}

/** Uploads one required document (PDF, JPG or PNG) to Telnyx before the owner confirms. */
export async function uploadLocalNumberDocument(pool, restaurantId, body, deps = localNumberDeps()) {
  if (!deps.telnyxKey) return { status: 409, body: { error: LOCAL_UNAVAILABLE_MESSAGE } };
  const requirementId = typeof body?.requirement_id === 'string' ? body.requirement_id : '';
  const mime = typeof body?.mime === 'string' ? body.mime : '';
  const filename = String(body?.filename ?? '').replace(/[^\w .()-]/g, '').trim().slice(0, 120) || 'document';
  const content = typeof body?.content_base64 === 'string' ? body.content_base64.replace(/^data:[^,]*,/, '') : '';
  if (!DOCUMENT_TYPES[mime]) return { status: 400, body: { error: 'Upload a PDF, JPG or PNG file' } };
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(content)) return { status: 400, body: { error: 'Invalid file' } };
  const bytes = Buffer.from(content, 'base64');
  if (!bytes.length || bytes.length > MAX_DOCUMENT_BYTES) return { status: 413, body: { error: 'The file must be smaller than 700 KB' } };
  if (!bytes.subarray(0, 4).toString('latin1').startsWith(DOCUMENT_TYPES[mime])) return { status: 400, body: { error: 'The file does not look like a ' + mime.split('/')[1].toUpperCase() } };
  let row;
  try { row = await loadRow(pool, restaurantId); } catch { return { status: 503, body: { error: 'Database unavailable' } }; }
  const closed = quoteOpen(row, deps);
  if (closed) return { status: 409, body: { error: closed } };
  const requirement = (parse(row.requirements_json) || []).find(item => item.id === requirementId && item.type === 'document');
  if (!requirement) return { status: 400, body: { error: 'Unknown document' } };
  let documentId;
  try { documentId = await uploadDocument({ apiKey: deps.telnyxKey, filename, contentBase64: content, customerReference: 'mar-khoor-' + restaurantId, fetcher: deps.fetcher }); }
  catch (error) { return { status: 502, body: { error: 'The phone company did not accept the file: ' + String(error.message).slice(0, 150) } }; }
  const documents = parse(row.documents_json) || {};
  documents[requirementId] = { document_id: documentId, filename };
  try {
    await pool.execute("UPDATE local_number_requests SET documents_json=? WHERE restaurant_id=? AND status='quoted'", [JSON.stringify(documents), restaurantId]);
  } catch { return { status: 503, body: { error: 'Database unavailable' } }; }
  return { status: 200, body: { requirement_id: requirementId, filename, uploaded: true } };
}

const ADDRESS_FIELDS = ['business_name', 'first_name', 'last_name', 'street_address', 'extended_address', 'locality', 'administrative_area', 'postal_code'];
function cleanAddress(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const out = {};
  for (const key of ADDRESS_FIELDS) out[key] = String(value[key] ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!out.street_address || !out.locality || !out.postal_code) return null;
  if (!out.business_name && !(out.first_name && out.last_name)) return null;
  return out;
}

/**
 * The owner confirms the exact price they were shown and sends the remaining requirement values.
 * The number itself is bought by provisionSubscriptionNumber (deps.provision) once the plan is paid.
 */
export async function confirmLocalNumber(pool, restaurantId, body, deps = localNumberDeps(), actorUserId = null) {
  if (!deps.salesEnabled) return { status: 409, body: { error: NUMBER_SALES_OFF_MESSAGE } };
  if (!deps.telnyxKey) return { status: 409, body: { error: LOCAL_UNAVAILABLE_MESSAGE } };
  if (body?.confirm_price !== true) return { status: 400, body: { error: 'Confirm the monthly price first' } };
  let row;
  try { row = await loadRow(pool, restaurantId); } catch { return { status: 503, body: { error: 'Database unavailable' } }; }
  const closed = quoteOpen(row, deps);
  if (closed) return { status: 409, body: { error: closed } };
  if (body.monthly_minor !== row.display_monthly_minor || body.currency !== row.display_currency)
    return { status: 409, body: { error: 'The price changed. Check the new price and confirm again.', local_number: publicView(row) } };

  const requirements = parse(row.requirements_json) || [];
  const documents = parse(row.documents_json) || {};
  const values = body.values && typeof body.values === 'object' && !Array.isArray(body.values) ? body.values : {};
  const prepared = [];
  for (const item of requirements) {
    if (item.type === 'document') {
      if (!documents[item.id]?.document_id) return { status: 400, body: { error: 'Upload: ' + item.name } };
      prepared.push({ item, document: documents[item.id].document_id });
    } else if (item.type === 'address') {
      const address = cleanAddress(values[item.id]);
      if (!address) return { status: 400, body: { error: 'Enter the full address for: ' + item.name + ' (street, city, postal code and business or person name)' } };
      prepared.push({ item, address });
    } else if (item.type === 'textual') {
      const value = typeof values[item.id] === 'string' ? values[item.id].replace(/\s+/g, ' ').trim() : '';
      if (!value || value.length > 500) return { status: 400, body: { error: 'Fill in: ' + item.name } };
      prepared.push({ item, text: value });
    } else return { status: 409, body: { error: LOCAL_UNAVAILABLE_MESSAGE } };
  }

  let groupId = null, groupStatus = 'none';
  if (prepared.length) {
    const reference = 'mar-khoor-' + restaurantId + '-' + randomUUID().slice(0, 8);
    try {
      const fieldValues = [];
      for (const entry of prepared) {
        const value = entry.document ?? entry.text ?? await createAddress({ apiKey: deps.telnyxKey, country: row.country_code, address: entry.address, customerReference: reference, fetcher: deps.fetcher });
        fieldValues.push({ requirement_id: entry.item.id, field_value: value });
      }
      const group = await createRequirementGroup({ apiKey: deps.telnyxKey, country: row.country_code, type: row.number_type, values: fieldValues, customerReference: reference, fetcher: deps.fetcher });
      groupId = group.id; groupStatus = group.status;
    } catch (error) {
      return { status: 502, body: { error: 'The phone company did not accept the details: ' + String(error.message).slice(0, 150) } };
    }
  }

  try {
    const [updated] = await pool.execute(
      "UPDATE local_number_requests SET status='confirmed',confirmed_at=NOW(),confirmed_by=?,requirement_group_id=?,requirements_status=?,last_error=NULL WHERE restaurant_id=? AND status='quoted'",
      [actorUserId, groupId, groupStatus, restaurantId]);
    if (!updated.affectedRows) return { status: 409, body: { error: 'This price was already confirmed.' } };
  } catch { return { status: 503, body: { error: 'Database unavailable' } }; }

  // Buys now only when the plan is already paid; otherwise right after payment is confirmed.
  let provision = null;
  if (typeof deps.provision === 'function') {
    try { provision = await deps.provision(pool, restaurantId); } catch { provision = { status: 'failed', detail: 'Will retry after payment.' }; }
  }
  let fresh = row;
  try { fresh = await loadRow(pool, restaurantId) ?? row; } catch { /* keep the earlier view */ }
  return { status: 200, body: { local_number: publicView(fresh), provision: provision ? { status: provision.status, detail: provision.detail } : null } };
}

/** The confirmed request the purchase may use, or null. */
export async function confirmedLocalRequest(pool, restaurantId) {
  const row = await loadRow(pool, restaurantId);
  return row && row.status === 'confirmed' ? row : null;
}

/** Background job: refresh Telnyx review status (pending review / active / declined). Buys nothing. */
export async function refreshRequirementStatuses(pool, deps = localNumberDeps(), limit = 20) {
  if (!deps.telnyxKey) return [];
  await ensureLocalNumbersTable(pool);
  const [rows] = await pool.execute(
    "SELECT restaurant_id,requirement_group_id,requirements_status FROM local_number_requests WHERE requirement_group_id IS NOT NULL AND requirements_status IN ('pending_review','action_required') ORDER BY updated_at LIMIT "
    + Math.min(Math.max(Number(limit) || 20, 1), 50));
  const out = [];
  for (const row of rows) {
    try {
      const group = await getRequirementGroup({ apiKey: deps.telnyxKey, id: row.requirement_group_id, fetcher: deps.fetcher });
      if (group.status !== row.requirements_status)
        await pool.execute('UPDATE local_number_requests SET requirements_status=? WHERE restaurant_id=?', [group.status, row.restaurant_id]);
      out.push({ restaurant_id: row.restaurant_id, requirements_status: group.status });
    } catch { out.push({ restaurant_id: row.restaurant_id, requirements_status: row.requirements_status, error: true }); }
  }
  return out;
}
