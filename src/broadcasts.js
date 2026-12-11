// WhatsApp broadcasts: one approved template sent to many customers of a business (deals, news,
// "we are open on Eid"). Idea taken from wacrm (MIT, github.com/ArnasDon/wacrm), rebuilt for
// Express + MariaDB on top of Mar-Khoor's own template sender, consent list and delivery receipts.
//
// Safety:
// - Audience = customers who have written to this business's WhatsApp number themselves. Customers
//   who opted out (STOP / band karo) are left out when the broadcast is created AND checked again
//   right before each send.
// - Never sent twice: a recipient is claimed with a conditional UPDATE (pending -> sending) before Meta
//   is called. A recipient left in "sending" (crash, timeout, unknown answer) is marked failed, never
//   resent. Only a clear Meta "try later" (429 / 5xx) puts a recipient back in the queue.
// - Additive tables only, created on first use (Hostinger deploys do not run migrations) and in
//   db/migrations/2026-12-11-broadcasts.sql.
import { validateTemplate, templatePayload } from './whatsapp-templates.js';
import { postWhatsAppMessage } from './whatsapp-orders.js';
import { ensureReliabilityTables, isOptedOut } from './whatsapp-reliability.js';
import { tokenForNumber } from './whatsapp-signup-core.js';
import { registerWorker, heartbeat } from './observability.js';

export const BROADCAST_SQL = [
  `CREATE TABLE IF NOT EXISTS whatsapp_broadcasts (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 restaurant_id BIGINT UNSIGNED NOT NULL,
 name VARCHAR(120) NOT NULL,
 template_name VARCHAR(512) NOT NULL,
 template_language VARCHAR(10) NOT NULL,
 template_params TEXT NOT NULL,
 status ENUM('sending','done','cancelled') NOT NULL DEFAULT 'sending',
 total INT UNSIGNED NOT NULL DEFAULT 0,
 created_by BIGINT UNSIGNED NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 finished_at TIMESTAMP NULL DEFAULT NULL,
 FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE,
 INDEX (restaurant_id, id),
 INDEX (status)
) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS whatsapp_broadcast_recipients (
 broadcast_id BIGINT UNSIGNED NOT NULL,
 restaurant_id BIGINT UNSIGNED NOT NULL,
 customer VARCHAR(64) NOT NULL,
 phone_number_id VARCHAR(64) NOT NULL,
 status ENUM('pending','sending','sent','failed','skipped') NOT NULL DEFAULT 'pending',
 attempts INT UNSIGNED NOT NULL DEFAULT 0,
 next_attempt_at TIMESTAMP NULL DEFAULT NULL,
 claimed_at TIMESTAMP NULL DEFAULT NULL,
 message_id VARCHAR(255) NULL,
 error VARCHAR(255) NULL,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 PRIMARY KEY (broadcast_id, customer),
 FOREIGN KEY (broadcast_id) REFERENCES whatsapp_broadcasts(id) ON DELETE CASCADE,
 FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE,
 INDEX (status, next_attempt_at),
 INDEX (message_id)
) ENGINE=InnoDB`,
];

const ready = new WeakMap();
export function ensureBroadcastTables(pool) {
  if (typeof pool?.query !== 'function') return Promise.resolve();
  if (!ready.has(pool)) ready.set(pool, (async () => {
    await ensureReliabilityTables(pool); // whatsapp_contacts (opt-outs) is read by the audience query
    for (const sql of BROADCAST_SQL) await pool.query(sql);
  })().catch(error => { ready.delete(pool); throw error; }));
  return ready.get(pool);
}

export const LIMITS = Object.freeze({
  maxRecipients: 2000,   // per broadcast
  activeDaysDefault: 365, // customers who wrote in the last N days
  batch: 20,             // sends per worker run (about 40 a minute)
  maxAttempts: 3,        // only for Meta 429 / 5xx
  staleMinutes: 10,
});

const int = (value, fallback, min, max) => { const n = Number(value); return Number.isInteger(n) && n >= min && n <= max ? n : fallback; };
export const activeDays = value => int(value, LIMITS.activeDaysDefault, 1, 3650);

// Customers who wrote to one of this business's active numbers in the last `days` days and have not
// opted out. One row per customer, with the number they last wrote to (the broadcast is sent from it).
const AUDIENCE_FROM = ' FROM whatsapp_inbound_messages m'
  + ' JOIN whatsapp_numbers w ON w.phone_number_id=m.phone_number_id AND w.restaurant_id=m.restaurant_id AND w.active=1'
  + ' LEFT JOIN whatsapp_contacts c ON c.restaurant_id=m.restaurant_id AND c.customer=m.sender'
  + ' WHERE m.restaurant_id=? AND m.received_at>=NOW()-INTERVAL ? DAY AND COALESCE(c.opted_out,0)=0';

export async function audienceCount(pool, restaurantId, days = LIMITS.activeDaysDefault) {
  await ensureBroadcastTables(pool);
  const [[row]] = await pool.execute('SELECT COUNT(DISTINCT m.sender) AS customers' + AUDIENCE_FROM, [restaurantId, activeDays(days)]);
  return Number(row?.customers || 0);
}

/** Checks the owner's form. Returns { value } or { error }. */
export function validateBroadcast(body = {}) {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name || name.length > 120 || /[\n\t]/.test(name)) return { error: 'Give the broadcast a short name (up to 120 characters)' };
  const template = validateTemplate(body.template);
  if (template.error) return { error: template.error };
  if (!Number.isSafeInteger(body.confirm_count) || body.confirm_count < 1) return { error: 'Confirm how many customers will receive it' };
  return { value: { name, template: template.value, days: activeDays(body.days), confirmCount: body.confirm_count } };
}

/**
 * Creates a broadcast and queues one recipient per customer. confirm_count must match the audience
 * the owner was shown, so a changed audience is never messaged by surprise.
 */
export async function createBroadcast(pool, restaurantId, userId, input) {
  await ensureBroadcastTables(pool);
  const [running] = await pool.execute("SELECT id FROM whatsapp_broadcasts WHERE restaurant_id=? AND status='sending' LIMIT 1", [restaurantId]);
  if (running.length) return { status: 409, body: { error: 'A broadcast is still sending. Wait for it to finish or cancel it.' } };
  const count = await audienceCount(pool, restaurantId, input.days);
  if (!count) return { status: 409, body: { error: 'No customers to send to yet. Customers appear here after they message your WhatsApp number.' } };
  if (count > LIMITS.maxRecipients) return { status: 409, body: { error: 'Too many customers for one broadcast (' + count + '). Choose fewer days (at most ' + LIMITS.maxRecipients + ' customers).' } };
  if (count !== input.confirmCount) return { status: 409, body: { error: 'The number of customers changed to ' + count + '. Check and confirm again.', audience: count } };
  const t = input.template;
  const [created] = await pool.execute('INSERT INTO whatsapp_broadcasts(restaurant_id,name,template_name,template_language,template_params,created_by) VALUES (?,?,?,?,?,?)',
    [restaurantId, input.name, t.name, t.language, JSON.stringify(t.params), userId ?? null]);
  const id = created.insertId;
  // Latest number per customer: MAX(phone_number_id) of their newest message keeps one row each.
  const [queued] = await pool.execute('INSERT IGNORE INTO whatsapp_broadcast_recipients(broadcast_id,restaurant_id,customer,phone_number_id)'
    + ' SELECT ?,m.restaurant_id,m.sender,SUBSTRING_INDEX(GROUP_CONCAT(m.phone_number_id ORDER BY m.id DESC),\',\',1)'
    + AUDIENCE_FROM + ' GROUP BY m.restaurant_id,m.sender', [id, restaurantId, input.days]);
  await pool.execute('UPDATE whatsapp_broadcasts SET total=? WHERE id=? AND restaurant_id=?', [queued.affectedRows, id, restaurantId]);
  return { status: 201, body: { id, total: queued.affectedRows } };
}

export async function cancelBroadcast(pool, restaurantId, id) {
  await ensureBroadcastTables(pool);
  const [result] = await pool.execute("UPDATE whatsapp_broadcasts SET status='cancelled',finished_at=NOW() WHERE id=? AND restaurant_id=? AND status='sending'", [id, restaurantId]);
  if (!result.affectedRows) return { status: 409, body: { error: 'This broadcast is not sending' } };
  const [skipped] = await pool.execute("UPDATE whatsapp_broadcast_recipients SET status='skipped',error='Cancelled' WHERE broadcast_id=? AND restaurant_id=? AND status='pending'", [id, restaurantId]);
  return { status: 200, body: { cancelled: true, skipped: skipped.affectedRows } };
}

// Per-broadcast numbers: queue states plus Meta delivery receipts (from whatsapp_outbound_messages).
const STATS = 'SELECT r.broadcast_id,'
  + " SUM(r.status='pending') AS pending,SUM(r.status='sending') AS sending,SUM(r.status='sent') AS sent,"
  + " SUM(r.status='failed') AS failed,SUM(r.status='skipped') AS skipped,"
  + " SUM(o.status IN ('delivered','read')) AS delivered,SUM(o.status='read') AS `read`,SUM(o.status='failed') AS undelivered"
  + ' FROM whatsapp_broadcast_recipients r LEFT JOIN whatsapp_outbound_messages o ON o.message_id=r.message_id AND o.restaurant_id=r.restaurant_id';
const num = row => Object.fromEntries(['pending', 'sending', 'sent', 'failed', 'skipped', 'delivered', 'read', 'undelivered'].map(k => [k, Number(row?.[k] || 0)]));
const shape = (b, stats) => ({ id: b.id, name: b.name, status: b.status, total: b.total, created_at: b.created_at, finished_at: b.finished_at,
  template: { name: b.template_name, language: b.template_language, params: safeParams(b.template_params) }, stats: num(stats) });
function safeParams(text) { try { const p = JSON.parse(text); return Array.isArray(p) ? p.map(String) : []; } catch { return []; } }

export async function listBroadcasts(pool, restaurantId) {
  await ensureBroadcastTables(pool);
  const [rows] = await pool.execute('SELECT id,name,status,total,template_name,template_language,template_params,created_at,finished_at FROM whatsapp_broadcasts WHERE restaurant_id=? ORDER BY id DESC LIMIT 50', [restaurantId]);
  if (!rows.length) return [];
  const ids = rows.map(r => Number(r.id));
  const [stats] = await pool.execute(STATS + ' WHERE r.restaurant_id=? AND r.broadcast_id IN (' + ids.map(() => '?').join(',') + ') GROUP BY r.broadcast_id', [restaurantId, ...ids]);
  const byId = new Map(stats.map(s => [Number(s.broadcast_id), s]));
  return rows.map(b => shape(b, byId.get(Number(b.id))));
}

export async function broadcastDetail(pool, restaurantId, id) {
  await ensureBroadcastTables(pool);
  const [rows] = await pool.execute('SELECT id,name,status,total,template_name,template_language,template_params,created_at,finished_at FROM whatsapp_broadcasts WHERE id=? AND restaurant_id=? LIMIT 1', [id, restaurantId]);
  if (!rows.length) return null;
  const [[stats]] = await pool.execute(STATS + ' WHERE r.restaurant_id=? AND r.broadcast_id=? GROUP BY r.broadcast_id', [restaurantId, id]);
  const [recipients] = await pool.execute('SELECT r.customer,r.status,r.error,r.updated_at,o.status AS delivery FROM whatsapp_broadcast_recipients r LEFT JOIN whatsapp_outbound_messages o ON o.message_id=r.message_id AND o.restaurant_id=r.restaurant_id WHERE r.broadcast_id=? AND r.restaurant_id=? ORDER BY r.updated_at DESC LIMIT 500', [id, restaurantId]);
  return { ...shape(rows[0], stats), recipients };
}

// ---- Sending ------------------------------------------------------------------------------------
const clip = text => String(text ?? 'Failed').slice(0, 255);
export const retryDelaySeconds = attempt => Math.min(900, 60 * 2 ** Math.max(0, attempt - 1));

/** Recipients left in "sending" (worker stopped mid-send): Meta may have sent it, so never resend. */
export async function failStaleSends(pool) {
  const [result] = await pool.execute("UPDATE whatsapp_broadcast_recipients SET status='failed',error='Unknown: sending stopped midway (not resent, to avoid a double message)' WHERE status='sending' AND claimed_at<NOW()-INTERVAL " + Number(LIMITS.staleMinutes) + ' MINUTE');
  return result.affectedRows;
}

/**
 * Sends up to `batch` queued messages. Returns counts. `deps` lets tests replace Meta, tokens and env.
 */
export async function sendBroadcastBatch(pool, { batch = LIMITS.batch, fetcher = fetch, env = process.env, tokenFor = phoneId => tokenForNumber(pool, phoneId) } = {}) {
  await ensureBroadcastTables(pool);
  const out = { sent: 0, failed: 0, skipped: 0, retry: 0, stale: await failStaleSends(pool), finished: 0 };
  const [rows] = await pool.execute("SELECT r.broadcast_id,r.restaurant_id,r.customer,r.phone_number_id,r.attempts,b.template_name,b.template_language,b.template_params"
    + " FROM whatsapp_broadcast_recipients r JOIN whatsapp_broadcasts b ON b.id=r.broadcast_id AND b.restaurant_id=r.restaurant_id AND b.status='sending'"
    + " JOIN whatsapp_numbers w ON w.phone_number_id=r.phone_number_id AND w.restaurant_id=r.restaurant_id AND w.active=1"
    + " WHERE r.status='pending' AND (r.next_attempt_at IS NULL OR r.next_attempt_at<=NOW()) ORDER BY r.broadcast_id,r.customer LIMIT " + int(batch, LIMITS.batch, 1, 100));
  for (const row of rows) {
    const key = [row.broadcast_id, row.restaurant_id, row.customer];
    const [claim] = await pool.execute("UPDATE whatsapp_broadcast_recipients SET status='sending',claimed_at=NOW(),attempts=attempts+1 WHERE broadcast_id=? AND restaurant_id=? AND customer=? AND status='pending'", key);
    if (claim.affectedRows !== 1) continue; // another worker took it
    const finish = (status, extra = {}) => pool.execute('UPDATE whatsapp_broadcast_recipients SET status=?,message_id=?,error=?,next_attempt_at=? WHERE broadcast_id=? AND restaurant_id=? AND customer=?',
      [status, extra.messageId ?? null, extra.error ?? null, extra.nextAt ?? null, ...key]);
    if (!/^[0-9]{5,20}$/.test(String(row.customer)) || !/^[0-9]{1,64}$/.test(String(row.phone_number_id))) { await finish('skipped', { error: 'Invalid number' }); out.skipped++; continue; }
    if (await isOptedOut(pool, row.restaurant_id, row.customer)) { await finish('skipped', { error: 'Customer opted out (STOP)' }); out.skipped++; continue; }
    const token = await tokenFor(row.phone_number_id) || env.WHATSAPP_ACCESS_TOKEN;
    if (!token) { await finish('pending', { error: 'WhatsApp sending not configured', nextAt: new Date(Date.now() + 15 * 60000) }); out.retry++; continue; }
    const template = validateTemplate({ name: row.template_name, language: row.template_language, params: safeParams(row.template_params) });
    if (template.error) { await finish('failed', { error: template.error }); out.failed++; continue; }
    let messageId;
    try {
      messageId = await postWhatsAppMessage(fetcher, env, token, row.phone_number_id, templatePayload(String(row.customer), template.value));
    } catch (error) {
      const status = Number(error?.metaStatus);
      if (Number.isInteger(status) && (status === 429 || status >= 500) && Number(row.attempts) + 1 < LIMITS.maxAttempts) {
        await finish('pending', { error: clip(error.message), nextAt: new Date(Date.now() + retryDelaySeconds(Number(row.attempts) + 1) * 1000) });
        out.retry++;
      } else {
        // A Meta 4xx means it did not send; no Meta status means we do not know, so it is not retried either.
        await finish('failed', { error: clip(Number.isInteger(status) ? error.message : 'Unknown result (not resent): ' + error?.message) });
        out.failed++;
      }
      continue;
    }
    await finish('sent', { messageId });
    const shown = '[Broadcast] [Template ' + template.value.name + '] ' + template.value.params.join(' · ');
    // Outbound history drives delivered / read receipts (the WhatsApp webhook updates this table).
    await pool.execute('INSERT INTO whatsapp_outbound_messages(message_id,restaurant_id,phone_number_id,recipient,text_body) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE message_id=message_id',
      [messageId, row.restaurant_id, row.phone_number_id, row.customer, shown.slice(0, 1000)]).catch(() => {});
    out.sent++;
  }
  const [done] = await pool.execute("UPDATE whatsapp_broadcasts b SET b.status='done',b.finished_at=NOW() WHERE b.status='sending' AND NOT EXISTS (SELECT 1 FROM whatsapp_broadcast_recipients r WHERE r.broadcast_id=b.id AND r.status IN ('pending','sending'))");
  out.finished = done.affectedRows;
  return out;
}

export function startBroadcastWorker(pool) {
  registerWorker('whatsapp_broadcasts', { intervalMs: 60 * 1000 });
  let running = false;
  const run = () => {
    if (running) return;
    running = true;
    sendBroadcastBatch(pool)
      .then(out => { heartbeat('whatsapp_broadcasts'); if (out.sent || out.failed || out.stale || out.finished) console.log(JSON.stringify({ event: 'whatsapp_broadcast_batch', ...out })); })
      .catch(error => { console.warn('WhatsApp broadcasts failed:', String(error?.code || error?.message).slice(0, 80)); heartbeat('whatsapp_broadcasts', { ok: false, error }); })
      .finally(() => { running = false; });
  };
  setTimeout(run, 20000).unref();
  setInterval(run, 30 * 1000).unref();
}
