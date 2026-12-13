// Returns and refunds for orders paid any way except the restaurant's online card checkout (that one
// already refunds through Stripe: src/payments). Cash, JazzCash, Easypaisa, bank transfer and card on
// delivery money goes straight to the restaurant, so the owner gives it back and records it here.
//
//   Owner:    "Return / refund" on an order: full or part of the amount, a reason and how the money went
//             back. Refunds never add up to more than the order total.
//   Customer: asks on WhatsApp ("mera order galat tha, refund chahiye"): the AI files a request on the
//             customer's own recent order; the owner approves (full or part) or declines it.
//   Both:     the customer gets a WhatsApp message when the refund is made or declined (inside
//             WhatsApp's 24-hour window), and the order shows "Refunded" / "Partly refunded".
// No express import: testable with mock pools. Additive table, created on first use.

export const REFUNDS_SQL = `CREATE TABLE IF NOT EXISTS order_refunds (
 id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 restaurant_id BIGINT UNSIGNED NOT NULL,
 order_id BIGINT UNSIGNED NOT NULL,
 status ENUM('requested','refunded','declined') NOT NULL,
 amount_minor BIGINT UNSIGNED NOT NULL DEFAULT 0,
 reason VARCHAR(40) NOT NULL,
 note VARCHAR(500) NULL,
 method VARCHAR(20) NULL,
 requested_by ENUM('owner','customer') NOT NULL,
 actor_user_id BIGINT UNSIGNED NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 decided_at TIMESTAMP NULL DEFAULT NULL,
 KEY ix_refunds_restaurant (restaurant_id, status, created_at),
 KEY ix_refunds_order (order_id),
 FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;

export const REASONS = Object.freeze({
  wrong_item: 'Wrong or missing item',
  quality: 'Food quality',
  late: 'Late delivery',
  not_delivered: 'Not delivered',
  cancelled: 'Customer cancelled',
  overcharged: 'Charged too much',
  other: 'Other',
});
export const METHODS = Object.freeze({
  cash: 'Cash',
  jazzcash: 'JazzCash',
  easypaisa: 'Easypaisa',
  bank: 'Bank transfer',
  card: 'Card',
  credit: 'Store credit / next order',
});
// How long after an order a customer may ask on WhatsApp.
export const REQUEST_DAYS = 14;

const fail = (message, status = 400) => ({ status, body: { error: message } });
let ready = false;
export async function ensureRefundTable(pool) {
  if (ready) return;
  await pool.execute(REFUNDS_SQL);
  ready = true;
}
export function resetRefundTable() { ready = false; }

async function loadOrder(pool, restaurantId, orderId) {
  const [rows] = await pool.execute('SELECT o.id,o.total_minor,o.status,f.payment_method,f.payment_status FROM orders o LEFT JOIN order_fulfillment f ON f.order_id=o.id AND f.restaurant_id=o.restaurant_id WHERE o.id=? AND o.restaurant_id=? LIMIT 1', [orderId, restaurantId]);
  return rows[0] || null;
}
async function refundedSoFar(pool, restaurantId, orderId) {
  const [rows] = await pool.execute("SELECT COALESCE(SUM(amount_minor),0) AS done FROM order_refunds WHERE restaurant_id=? AND order_id=? AND status='refunded'", [restaurantId, orderId]);
  return Number(rows[0]?.done) || 0;
}
const cleanNote = note => (typeof note === 'string' && note.trim() ? note.trim().slice(0, 500) : null);

/** Amount check shared by owner refunds and approvals. null amount = everything still refundable. */
async function checkedAmount(pool, restaurantId, order, amountMinor) {
  if (order.payment_method === 'stripe') return { error: fail('This order was paid online by card: use "Refund payment" on the order, which refunds through Stripe.', 409) };
  const left = Number(order.total_minor) - await refundedSoFar(pool, restaurantId, order.id);
  if (left <= 0) return { error: fail('This order is already fully refunded.', 409) };
  const amount = amountMinor === null || amountMinor === undefined ? left : Number(amountMinor);
  if (!Number.isSafeInteger(amount) || amount < 1) return { error: fail('Enter an amount above zero.') };
  if (amount > left) return { error: fail('A refund cannot be more than what is left on the order.', 409) };
  return { amount, left };
}
async function afterRefund(pool, restaurantId, order) {
  const done = await refundedSoFar(pool, restaurantId, order.id);
  if (done >= Number(order.total_minor)) await pool.execute("UPDATE order_fulfillment SET payment_status='refunded' WHERE order_id=? AND restaurant_id=?", [order.id, restaurantId]).catch(() => {});
  return { refunded_minor: done, fully_refunded: done >= Number(order.total_minor) };
}

/** Owner: refund (all or part of) an order now. */
export async function createRefund(pool, { restaurantId, orderId, amountMinor = null, reason, method, note, userId = null }) {
  if (!REASONS[reason]) return fail('Choose a reason.');
  if (!METHODS[method]) return fail('Choose how the money goes back.');
  await ensureRefundTable(pool);
  const order = await loadOrder(pool, restaurantId, orderId);
  if (!order) return fail('Order not found', 404);
  const checked = await checkedAmount(pool, restaurantId, order, amountMinor);
  if (checked.error) return checked.error;
  const [result] = await pool.execute("INSERT INTO order_refunds(restaurant_id,order_id,status,amount_minor,reason,note,method,requested_by,actor_user_id,decided_at) VALUES (?,?,'refunded',?,?,?,?,'owner',?,NOW())",
    [restaurantId, orderId, checked.amount, reason, cleanNote(note), method, userId]);
  return { status: 200, body: { refund: { id: Number(result.insertId), order_id: orderId, status: 'refunded', amount_minor: checked.amount, reason, method }, ...await afterRefund(pool, restaurantId, order) } };
}

/** Owner: approve (full or part) or decline a customer's request. */
export async function decideRefund(pool, { restaurantId, refundId, action, amountMinor = null, method, note, userId = null }) {
  if (action !== 'approve' && action !== 'decline') return fail('Invalid decision');
  await ensureRefundTable(pool);
  const [rows] = await pool.execute("SELECT id,order_id,reason FROM order_refunds WHERE id=? AND restaurant_id=? AND status='requested' LIMIT 1", [refundId, restaurantId]);
  if (!rows.length) return fail('This request was already handled or does not exist.', 404);
  const request = rows[0];
  if (action === 'decline') {
    await pool.execute("UPDATE order_refunds SET status='declined',note=COALESCE(?,note),actor_user_id=?,decided_at=NOW() WHERE id=? AND restaurant_id=? AND status='requested'", [cleanNote(note), userId, refundId, restaurantId]);
    return { status: 200, body: { refund: { id: Number(refundId), order_id: Number(request.order_id), status: 'declined' } } };
  }
  if (!METHODS[method]) return fail('Choose how the money goes back.');
  const order = await loadOrder(pool, restaurantId, request.order_id);
  if (!order) return fail('Order not found', 404);
  const checked = await checkedAmount(pool, restaurantId, order, amountMinor);
  if (checked.error) return checked.error;
  const [updated] = await pool.execute("UPDATE order_refunds SET status='refunded',amount_minor=?,method=?,note=COALESCE(?,note),actor_user_id=?,decided_at=NOW() WHERE id=? AND restaurant_id=? AND status='requested'",
    [checked.amount, method, cleanNote(note), userId, refundId, restaurantId]);
  if (!updated.affectedRows) return fail('This request was already handled.', 409);
  return { status: 200, body: { refund: { id: Number(refundId), order_id: Number(request.order_id), status: 'refunded', amount_minor: checked.amount, method }, ...await afterRefund(pool, restaurantId, order) } };
}

/** Customer on WhatsApp: file a request on one of their own recent WhatsApp orders. */
export async function requestRefundFromWhatsApp(pool, { restaurantId, customer, orderId = null, reason, note }) {
  await ensureRefundTable(pool);
  const [orders] = await pool.execute(
    'SELECT w.order_id,o.total_minor FROM whatsapp_orders w JOIN orders o ON o.id=w.order_id AND o.restaurant_id=w.restaurant_id WHERE w.restaurant_id=? AND w.customer=? AND o.created_at>=NOW()-INTERVAL ' + REQUEST_DAYS + ' DAY ORDER BY w.order_id DESC LIMIT 10',
    [restaurantId, String(customer)]);
  if (!orders.length) return { error: 'No recent order from this customer on WhatsApp. Ask for the order number, or offer to connect them with staff.' };
  const wanted = orderId === null || orderId === undefined || orderId === '' ? null : Number(orderId);
  const order = wanted ? orders.find(o => Number(o.order_id) === wanted) : orders[0];
  if (!order) return { error: 'That order number is not one of this customer\'s recent orders.', recent_orders: orders.map(o => Number(o.order_id)) };
  const [open] = await pool.execute("SELECT id FROM order_refunds WHERE restaurant_id=? AND order_id=? AND status='requested' LIMIT 1", [restaurantId, order.order_id]);
  if (open.length) return { ok: true, order_id: Number(order.order_id), already_requested: true, say: 'Tell the customer their refund request for order #' + order.order_id + ' is already with the business, who will reply soon.' };
  const [result] = await pool.execute("INSERT INTO order_refunds(restaurant_id,order_id,status,amount_minor,reason,note,requested_by) VALUES (?,?,'requested',0,?,?,'customer')",
    [restaurantId, order.order_id, REASONS[reason] ? reason : 'other', cleanNote(note)]);
  return { ok: true, request_id: Number(result.insertId), order_id: Number(order.order_id), say: 'Tell the customer the refund request for order #' + order.order_id + ' was sent to the business, who will check it and reply here. Do not promise an amount.' };
}

/** Owner dashboard: requests waiting for a decision, and recent refunds. */
export async function listRefunds(pool, restaurantId, { status = 'requested' } = {}) {
  await ensureRefundTable(pool);
  const where = status === 'all' ? '' : " AND r.status='requested'";
  const [rows] = await pool.execute('SELECT r.id,r.order_id,r.status,r.amount_minor,r.reason,r.note,r.method,r.requested_by,r.created_at,r.decided_at,o.total_minor,o.customer_name FROM order_refunds r JOIN orders o ON o.id=r.order_id AND o.restaurant_id=r.restaurant_id WHERE r.restaurant_id=?' + where + ' ORDER BY r.id DESC LIMIT 100', [restaurantId]);
  return rows.map(r => ({ ...r, id: Number(r.id), order_id: Number(r.order_id), amount_minor: Number(r.amount_minor), total_minor: Number(r.total_minor), reason_label: REASONS[r.reason] || r.reason, method_label: METHODS[r.method] || r.method || null }));
}

/** Refund totals per order, for the order cards. Never throws. */
export async function refundsByOrder(pool, restaurantId, orderIds) {
  const map = new Map();
  if (!orderIds.length) return map;
  try {
    await ensureRefundTable(pool);
    const [rows] = await pool.query("SELECT order_id,SUM(CASE WHEN status='refunded' THEN amount_minor ELSE 0 END) AS refunded,SUM(status='requested') AS open FROM order_refunds WHERE restaurant_id=? AND order_id IN (" + orderIds.map(() => '?').join(',') + ') GROUP BY order_id', [restaurantId, ...orderIds]);
    for (const r of rows) map.set(Number(r.order_id), { refunded_minor: Number(r.refunded) || 0, refund_requested: Number(r.open) > 0 });
  } catch { /* table not there yet */ }
  return map;
}

// ---- WhatsApp message to the customer ----
const TEXT = {
  en: { done: (id, amount) => 'Your refund of ' + amount + ' for order #' + id + ' has been made. Sorry for the trouble.', no: id => 'About your refund request for order #' + id + ': the business could not approve it. Reply here if you want to talk to them.' },
  roman: { done: (id, amount) => 'Aap ke order #' + id + ' ka ' + amount + ' refund kar diya gaya hai. Takleef ke liye maazrat.', no: id => 'Order #' + id + ' ke refund ki request business approve nahi kar saka. Baat karni ho to yahan reply karein.' },
  ur: { done: (id, amount) => 'آپ کے آرڈر #' + id + ' کا ' + amount + ' ریفنڈ کر دیا گیا ہے۔ تکلیف کے لیے معذرت۔', no: id => 'آرڈر #' + id + ' کے ریفنڈ کی درخواست منظور نہیں ہو سکی۔ بات کرنی ہو تو یہاں جواب دیں۔' },
  ar: { done: (id, amount) => 'تم رد مبلغ ' + amount + ' للطلب #' + id + '. نعتذر عن الإزعاج.', no: id => 'بخصوص طلب الاسترداد للطلب #' + id + ': لم يتمكن المطعم من الموافقة عليه. رد هنا إذا أردت التحدث معهم.' },
};
export function refundText(kind, orderId, amountText, language) {
  const t = TEXT[language] || TEXT.en;
  return kind === 'done' ? t.done(orderId, amountText) : t.no(orderId);
}

/** Sends the refund result to a WhatsApp customer while the 24-hour window is open. Never throws. */
export async function notifyRefund(pool, { restaurantId, orderId, kind, amountText = '' }, { tokenFor, sendText, log = console } = {}) {
  try {
    const [rows] = await pool.execute('SELECT phone_number_id,customer,language FROM whatsapp_orders WHERE order_id=? AND restaurant_id=? LIMIT 1', [orderId, restaurantId]);
    if (!rows.length) return { sent: false, reason: 'not_whatsapp' };
    const o = rows[0];
    const [recent] = await pool.execute('SELECT 1 FROM whatsapp_inbound_messages WHERE restaurant_id=? AND phone_number_id=? AND sender=? AND received_at>=NOW()-INTERVAL 23 HOUR LIMIT 1', [restaurantId, o.phone_number_id, o.customer]);
    if (!recent.length) return { sent: false, reason: 'window_closed' };
    const token = tokenFor ? await tokenFor(o.phone_number_id) : null;
    if (!token) return { sent: false, reason: 'no_token' };
    const text = refundText(kind, orderId, amountText, o.language);
    const id = await sendText(token, o.phone_number_id, o.customer, text);
    await pool.execute('INSERT INTO whatsapp_outbound_messages(message_id,restaurant_id,phone_number_id,recipient,text_body) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE message_id=message_id', [id, restaurantId, o.phone_number_id, o.customer, text]);
    return { sent: true };
  } catch (error) {
    log.warn?.('Refund message not sent for order #' + orderId + ': ' + String(error?.message || error).slice(0, 120));
    return { sent: false, reason: 'error' };
  }
}

/** The AI tool customers use on WhatsApp. */
export const REQUEST_REFUND_TOOL = { type: 'function', function: {
  name: 'request_refund',
  description: 'File a return/refund request when the customer clearly asks for their money back or to return a recent order (wrong item, bad quality, late, not delivered...). The business decides; never promise an amount.',
  parameters: { type: 'object', properties: {
    order_id: { type: 'integer', description: 'Order number if the customer gave one; leave out to use their latest order' },
    reason: { type: 'string', enum: Object.keys(REASONS) },
    details: { type: 'string', description: 'Short summary of what went wrong, in the customer\'s words' },
  }, required: ['reason'] },
} };
