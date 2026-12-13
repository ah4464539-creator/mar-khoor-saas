// Connect WhatsApp through Kapso (a Meta Tech Provider): the business clicks "Connect WhatsApp",
// finishes Kapso's hosted setup page with its own number (it may keep using the WhatsApp Business
// app), and the number is linked to that business with AI replies on. Mar-Khoor itself needs no
// Meta Tech Provider status, business verification or NTN for this.
//
// After linking, Kapso forwards the number's raw Meta webhooks to /integrations/webhooks/kapso/whatsapp
// (signed with KAPSO_WEBHOOK_SECRET), and replies go out through Kapso's Meta proxy (see
// kapso-fetch.js). The existing AI worker, orders, bookings and inbox are unchanged.
//
// Env: KAPSO_API_KEY, KAPSO_PROJECT_ID, KAPSO_WEBHOOK_SECRET (any long random string you choose),
// optional KAPSO_API_BASE_URL (default https://api.kapso.ai), PUBLIC_BASE_URL.
// Tenant identity always comes from our own kapso_customers mapping, never from redirect query
// parameters or webhook bodies alone. Additive tables only. No express import.
import crypto from 'node:crypto';

export const KAPSO_SQL = [
  `CREATE TABLE IF NOT EXISTS kapso_customers (
 restaurant_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
 customer_id VARCHAR(64) NOT NULL,
 setup_link_id VARCHAR(64) NULL,
 setup_link_created_at TIMESTAMP NULL DEFAULT NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 UNIQUE KEY uq_kapso_customer (customer_id),
 FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS whatsapp_kapso_numbers (
 phone_number_id VARCHAR(64) NOT NULL PRIMARY KEY,
 restaurant_id BIGINT UNSIGNED NOT NULL,
 customer_id VARCHAR(64) NOT NULL,
 display_phone_number VARCHAR(40) NULL,
 verified_name VARCHAR(200) NULL,
 webhook_id VARCHAR(64) NULL,
 connected_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 KEY ix_wkn_restaurant (restaurant_id),
 FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
];

const PHONE_ID = /^[0-9]{5,64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (message, status) => Object.assign(Error(message), { status });

export function kapsoConfigured(env = process.env) {
  return Boolean(env.KAPSO_API_KEY && UUID.test(env.KAPSO_PROJECT_ID || '') && String(env.KAPSO_WEBHOOK_SECRET || '').length >= 24);
}
export const kapsoApiBase = (env = process.env) => {
  const base = String(env.KAPSO_API_BASE_URL || 'https://api.kapso.ai').replace(/\/+$/, '');
  return /^https:\/\//.test(base) ? base : 'https://api.kapso.ai';
};
const publicBase = (env = process.env) => String(env.PUBLIC_BASE_URL || 'https://mar-khoor.com').replace(/\/+$/, '');
export const kapsoWebhookUrl = (env = process.env) => publicBase(env) + '/integrations/webhooks/kapso/whatsapp';

let ready = false;
export async function ensureKapsoTables(pool) {
  if (ready) return;
  for (const sql of KAPSO_SQL) await pool.query(sql);
  ready = true;
}

async function kapso(fetcher, env, path, { method = 'GET', body } = {}) {
  const response = await fetcher(kapsoApiBase(env) + '/platform/v1' + path, {
    method, redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: { 'X-API-Key': env.KAPSO_API_KEY, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw fail('Kapso ' + response.status + ': ' + String(data?.error || data?.message || 'request failed').slice(0, 160), 502);
  return data;
}

/** The business's Kapso customer (created once, keyed by our restaurant id). */
async function customerFor(pool, restaurantId, { env, fetcher }) {
  const [rows] = await pool.execute('SELECT customer_id FROM kapso_customers WHERE restaurant_id=? LIMIT 1', [restaurantId]);
  if (rows.length) return rows[0].customer_id;
  const [[restaurant]] = await pool.execute('SELECT name FROM restaurants WHERE id=? LIMIT 1', [restaurantId]);
  if (!restaurant) throw fail('Business not found', 404);
  const created = await kapso(fetcher, env, '/customers', { method: 'POST', body: { customer: { name: String(restaurant.name).slice(0, 160), external_customer_id: 'markhoor-' + restaurantId } } });
  const id = String(created?.data?.id || '');
  if (!UUID.test(id)) throw fail('Kapso did not return a customer id', 502);
  await pool.execute('INSERT INTO kapso_customers(restaurant_id,customer_id) VALUES (?,?) ON DUPLICATE KEY UPDATE restaurant_id=restaurant_id', [restaurantId, id]);
  const [again] = await pool.execute('SELECT customer_id FROM kapso_customers WHERE restaurant_id=? LIMIT 1', [restaurantId]);
  return again[0]?.customer_id || id;
}

/** Step 1: a fresh hosted setup link for this business. Returns { url }. */
export async function createSetupLink(pool, restaurantId, { env = process.env, fetcher = fetch } = {}) {
  if (!kapsoConfigured(env)) throw fail('WhatsApp connection is not set up on the server yet', 503);
  await ensureKapsoTables(pool);
  const customerId = await customerFor(pool, restaurantId, { env, fetcher });
  const back = publicBase(env) + '/restaurant.html';
  const link = await kapso(fetcher, env, '/customers/' + customerId + '/setup_links', { method: 'POST', body: { setup_link: {
    success_redirect_url: back + '?wa=connected',
    failure_redirect_url: back + '?wa=failed',
    // Coexistence lets a small business keep using the WhatsApp Business app on the same number.
    allowed_connection_types: ['coexistence', 'dedicated'],
    theme_config: { primary_color: '#0f766e', primary_foreground_color: '#ffffff' },
  } } });
  const url = String(link?.data?.url || ''), linkId = String(link?.data?.id || '');
  if (!/^https:\/\//.test(url) || !UUID.test(linkId)) throw fail('Kapso did not return a setup link', 502);
  await pool.execute('UPDATE kapso_customers SET setup_link_id=?,setup_link_created_at=NOW() WHERE restaurant_id=?', [linkId, restaurantId]);
  // Kapso links last 30 days, and a new link replaces the business's previous one.
  const expiresAt = String(link?.data?.expires_at || '');
  return expiresAt ? { url, expires_at: expiresAt } : { url };
}

/** Kapso's own record of a number, only if it belongs to this customer in our project. */
async function verifiedNumber(customerId, phoneNumberId, { env, fetcher }) {
  const data = await kapso(fetcher, env, '/whatsapp/phone_numbers?' + new URLSearchParams({ customer_id: customerId, phone_number_id: phoneNumberId }));
  return (Array.isArray(data?.data) ? data.data : []).find(n => String(n.phone_number_id) === phoneNumberId && (!n.customer_id || n.customer_id === customerId)) || null;
}

/** Kapso forwards this number's raw Meta webhooks to us (one "meta" webhook per number). */
async function ensureForwarding(phoneNumberId, { env, fetcher }) {
  const url = kapsoWebhookUrl(env);
  const list = await kapso(fetcher, env, '/whatsapp/phone_numbers/' + phoneNumberId + '/webhooks');
  const existing = (Array.isArray(list?.data) ? list.data : []).find(w => w.kind === 'meta' && w.url === url);
  if (existing) {
    // Make sure it is on and signs with our current secret.
    await kapso(fetcher, env, '/whatsapp/phone_numbers/' + phoneNumberId + '/webhooks/' + existing.id, { method: 'PATCH', body: { whatsapp_webhook: { active: true, secret_key: env.KAPSO_WEBHOOK_SECRET } } });
    return String(existing.id);
  }
  const created = await kapso(fetcher, env, '/whatsapp/phone_numbers/' + phoneNumberId + '/webhooks', { method: 'POST', body: { whatsapp_webhook: { url, kind: 'meta', secret_key: env.KAPSO_WEBHOOK_SECRET, active: true } } });
  return String(created?.data?.id || '') || null;
}

/** Links a Kapso-connected number to the business that owns the Kapso customer. Safe to repeat. */
export async function linkNumber(pool, { customerId, phoneNumberId }, { env = process.env, fetcher = fetch } = {}) {
  if (!UUID.test(String(customerId || '')) || !PHONE_ID.test(String(phoneNumberId || ''))) throw fail('Missing connection details', 400);
  await ensureKapsoTables(pool);
  const [owners] = await pool.execute('SELECT restaurant_id FROM kapso_customers WHERE customer_id=? LIMIT 1', [customerId]);
  if (!owners.length) throw fail('Unknown Kapso customer', 404);
  const restaurantId = Number(owners[0].restaurant_id);
  const [taken] = await pool.execute('SELECT restaurant_id FROM whatsapp_numbers WHERE phone_number_id=? AND active=1 LIMIT 1', [phoneNumberId]);
  if (taken.length && Number(taken[0].restaurant_id) !== restaurantId) throw fail('This WhatsApp number is already connected to another business.', 409);
  const number = await verifiedNumber(customerId, phoneNumberId, { env, fetcher });
  if (!number) throw Object.assign(fail('Kapso has not confirmed this number yet. Please wait a minute and refresh.', 409), { retry: true });
  const webhookId = await ensureForwarding(phoneNumberId, { env, fetcher });
  const display = String(number.display_phone_number || '').slice(0, 40) || null, name = String(number.verified_name || number.name || '').slice(0, 200) || null;
  await pool.execute('INSERT INTO whatsapp_kapso_numbers(phone_number_id,restaurant_id,customer_id,display_phone_number,verified_name,webhook_id) VALUES (?,?,?,?,?,?) ON DUPLICATE KEY UPDATE restaurant_id=VALUES(restaurant_id),customer_id=VALUES(customer_id),display_phone_number=VALUES(display_phone_number),verified_name=VALUES(verified_name),webhook_id=VALUES(webhook_id)',
    [phoneNumberId, restaurantId, customerId, display, name, webhookId]);
  await pool.execute('INSERT INTO whatsapp_numbers(phone_number_id,restaurant_id,active) VALUES (?,?,1) ON DUPLICATE KEY UPDATE restaurant_id=VALUES(restaurant_id),active=1', [phoneNumberId, restaurantId]);
  await pool.execute('INSERT INTO whatsapp_ai_settings(restaurant_id,enabled) VALUES (?,TRUE) ON DUPLICATE KEY UPDATE enabled=TRUE', [restaurantId]);
  // The dashboard's setup box ("Business WhatsApp: Pending") follows the link.
  try { await pool.execute("UPDATE restaurant_integrations SET status='connected',detail=? WHERE restaurant_id=? AND kind='whatsapp' AND status<>'connected'", [('WhatsApp ' + (display || '') + ' is linked to your AI Assistant.').replace(/  +/g, ' '), restaurantId]); } catch { /* setup table may not exist */ }
  return { restaurantId, connected: true, phone_number_id: phoneNumberId, display_phone_number: display, verified_name: name };
}

/** The owner disconnects a number (to stop the AI on it, or to change to another number).
 *  Mar-Khoor stops using it at once; Kapso's forwarding webhook is switched off (not deleted), so
 *  connecting the same number again later turns it back on. The number itself stays the business's. */
export async function unlinkNumber(pool, restaurantId, phoneNumberId, { env = process.env, fetcher = fetch } = {}) {
  const id = String(phoneNumberId || '');
  if (!PHONE_ID.test(id)) throw fail('Missing WhatsApp number', 400);
  await ensureKapsoTables(pool);
  const [rows] = await pool.execute('SELECT webhook_id,display_phone_number FROM whatsapp_kapso_numbers WHERE phone_number_id=? AND restaurant_id=? LIMIT 1', [id, restaurantId]);
  if (!rows.length) throw fail('This WhatsApp number is not connected to your business.', 404);
  await pool.execute('UPDATE whatsapp_numbers SET active=0 WHERE phone_number_id=? AND restaurant_id=?', [id, restaurantId]);
  await pool.execute('DELETE FROM whatsapp_kapso_numbers WHERE phone_number_id=? AND restaurant_id=?', [id, restaurantId]);
  const webhookId = String(rows[0].webhook_id || '');
  if (webhookId && kapsoConfigured(env)) {
    try { await kapso(fetcher, env, '/whatsapp/phone_numbers/' + id + '/webhooks/' + encodeURIComponent(webhookId), { method: 'PATCH', body: { whatsapp_webhook: { active: false } } }); }
    catch (error) { console.warn('Kapso: could not switch off forwarding for …' + id.slice(-4) + ': ' + String(error.message).slice(0, 120)); }
  }
  const [left] = await pool.execute('SELECT phone_number_id FROM whatsapp_numbers WHERE restaurant_id=? AND active=1', [restaurantId]);
  if (!left.length) {
    try { await pool.execute('UPDATE restaurant_integrations SET status=?,detail=? WHERE restaurant_id=? AND kind=?', ['pending', 'No WhatsApp number connected. Open WhatsApp inbox and click "Connect your WhatsApp number".', restaurantId, 'whatsapp']); } catch { /* setup table may not exist */ }
  }
  return { unlinked: true, phone_number_id: id, display_phone_number: rows[0].display_phone_number || null, remaining: left.length };
}

/** Step 2a (browser): the owner lands back on the dashboard. The query string only says which number to
 *  look at; we link it only if the setup link is the one we made for this business and Kapso confirms it. */
export async function confirmFromRedirect(pool, restaurantId, query, options = {}) {
  const linkId = String(query?.setup_link_id || ''), phoneNumberId = String(query?.phone_number_id || '');
  if (!UUID.test(linkId) || !PHONE_ID.test(phoneNumberId)) throw fail('Missing connection details', 400);
  await ensureKapsoTables(pool);
  const [rows] = await pool.execute('SELECT customer_id,setup_link_id FROM kapso_customers WHERE restaurant_id=? LIMIT 1', [restaurantId]);
  if (!rows.length || rows[0].setup_link_id !== linkId) throw fail('This connection does not belong to your business. Start again from your dashboard.', 403);
  const result = await linkNumber(pool, { customerId: rows[0].customer_id, phoneNumberId }, options);
  if (result.restaurantId !== Number(restaurantId)) throw fail('This connection does not belong to your business.', 403);
  return result;
}

/** Step 2b (server): Kapso's signed project webhook `whatsapp.phone_number.created`. */
export async function handleProjectEvent(pool, { event, data }, options = {}) {
  const env = options.env || process.env;
  if (event !== 'whatsapp.phone_number.created') return { ignored: true };
  if (data?.project?.id !== env.KAPSO_PROJECT_ID) throw fail('Unexpected Kapso project', 403);
  return linkNumber(pool, { customerId: data?.customer?.id, phoneNumberId: String(data?.phone_number_id || '') }, options);
}

/** HMAC-SHA256 hex of the raw body with KAPSO_WEBHOOK_SECRET, compared in constant time. */
export function verifyKapsoSignature(rawBody, signature, env = process.env) {
  const secret = env.KAPSO_WEBHOOK_SECRET;
  if (!secret || !Buffer.isBuffer(rawBody) || !/^[a-f0-9]{64}$/i.test(String(signature || ''))) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest();
  return crypto.timingSafeEqual(expected, Buffer.from(String(signature), 'hex'));
}

/** Numbers this business connected through Kapso (for the dashboard). */
export async function kapsoStatus(pool, restaurantId) {
  try {
    await ensureKapsoTables(pool);
    // Two plain queries instead of a JOIN: the two tables can have different collations on
    // phone_number_id, and MariaDB rejects that JOIN (which made a linked number look unlinked).
    const [rows] = await pool.execute('SELECT phone_number_id,display_phone_number,verified_name,connected_at FROM whatsapp_kapso_numbers WHERE restaurant_id=? ORDER BY connected_at DESC LIMIT 5', [restaurantId]);
    if (!rows.length) return [];
    const [active] = await pool.execute('SELECT phone_number_id FROM whatsapp_numbers WHERE restaurant_id=? AND active=1', [restaurantId]);
    const on = new Set(active.map(r => String(r.phone_number_id)));
    return rows.filter(r => on.has(String(r.phone_number_id)));
  } catch { return []; }
}

/** Is this number connected through Kapso? Used to route sending through Kapso's Meta proxy. */
export async function isKapsoNumber(pool, phoneNumberId) {
  try {
    const [rows] = await pool.execute('SELECT 1 FROM whatsapp_kapso_numbers WHERE phone_number_id=? LIMIT 1', [String(phoneNumberId)]);
    return rows.length > 0;
  } catch { return false; }
}
