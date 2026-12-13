import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRefund, decideRefund, requestRefundFromWhatsApp, listRefunds, refundsByOrder, notifyRefund, refundText, resetRefundTable, REQUEST_REFUND_TOOL } from '../src/order-refunds.js';

// In-memory stand-in for orders, fulfilment, WhatsApp orders and refunds.
function fakePool({ orders = [{ id: 11, restaurant_id: 4, total_minor: 42000, status: 'completed', payment_method: 'cod', customer_name: 'Hamza' }], whatsapp = [{ order_id: 11, restaurant_id: 4, customer: '923056114539', phone_number_id: '137', language: 'roman' }], recentInbound = true } = {}) {
  const db = { refunds: [], fulfilment: new Map(orders.map(o => [o.id, { payment_status: 'paid' }])), sent: [] };
  const run = async (sql, p = []) => {
    const q = sql.replace(/\s+/g, ' ').trim();
    if (q.startsWith('CREATE TABLE')) return [[]];
    if (q.startsWith('SELECT o.id,o.total_minor,o.status,f.payment_method')) { const o = orders.find(x => x.id === Number(p[0]) && x.restaurant_id === Number(p[1])); return [o ? [{ ...o, payment_status: db.fulfilment.get(o.id)?.payment_status }] : []]; }
    if (q.startsWith('SELECT COALESCE(SUM(amount_minor),0) AS done')) return [[{ done: db.refunds.filter(r => r.restaurant_id === Number(p[0]) && r.order_id === Number(p[1]) && r.status === 'refunded').reduce((s, r) => s + r.amount_minor, 0) }]];
    if (q.startsWith("INSERT INTO order_refunds(restaurant_id,order_id,status,amount_minor,reason,note,method,requested_by,actor_user_id,decided_at) VALUES (?,?,'refunded'")) { const id = db.refunds.length + 1; db.refunds.push({ id, restaurant_id: p[0], order_id: p[1], status: 'refunded', amount_minor: p[2], reason: p[3], note: p[4], method: p[5], requested_by: 'owner' }); return [{ insertId: id }]; }
    if (q.startsWith("INSERT INTO order_refunds(restaurant_id,order_id,status,amount_minor,reason,note,requested_by) VALUES (?,?,'requested'")) { const id = db.refunds.length + 1; db.refunds.push({ id, restaurant_id: p[0], order_id: Number(p[1]), status: 'requested', amount_minor: 0, reason: p[2], note: p[3], requested_by: 'customer' }); return [{ insertId: id }]; }
    if (q.startsWith("UPDATE order_fulfillment SET payment_status='refunded'")) { db.fulfilment.set(Number(p[0]), { payment_status: 'refunded' }); return [{ affectedRows: 1 }]; }
    if (q.startsWith("SELECT id,order_id,reason FROM order_refunds")) { const r = db.refunds.find(x => x.id === Number(p[0]) && x.restaurant_id === Number(p[1]) && x.status === 'requested'); return [r ? [r] : []]; }
    if (q.startsWith("UPDATE order_refunds SET status='declined'")) { const r = db.refunds.find(x => x.id === Number(p[2]) && x.status === 'requested'); if (r) r.status = 'declined'; return [{ affectedRows: r ? 1 : 0 }]; }
    if (q.startsWith("UPDATE order_refunds SET status='refunded'")) { const r = db.refunds.find(x => x.id === Number(p[4]) && x.status === 'requested'); if (r) Object.assign(r, { status: 'refunded', amount_minor: p[0], method: p[1] }); return [{ affectedRows: r ? 1 : 0 }]; }
    if (q.startsWith('SELECT w.order_id,o.total_minor FROM whatsapp_orders')) return [whatsapp.filter(w => w.restaurant_id === Number(p[0]) && w.customer === p[1]).map(w => ({ order_id: w.order_id, total_minor: orders.find(o => o.id === w.order_id)?.total_minor }))];
    if (q.startsWith("SELECT id FROM order_refunds WHERE restaurant_id=? AND order_id=? AND status='requested'")) return [db.refunds.filter(r => r.restaurant_id === Number(p[0]) && r.order_id === Number(p[1]) && r.status === 'requested')];
    if (q.startsWith('SELECT r.id,r.order_id,r.status')) return [db.refunds.filter(r => r.restaurant_id === Number(p[0]) && (q.includes("r.status='requested'") ? r.status === 'requested' : true)).map(r => ({ ...r, total_minor: orders.find(o => o.id === r.order_id).total_minor, customer_name: 'Hamza' }))];
    if (q.startsWith('SELECT order_id,SUM(CASE')) { const ids = p.slice(1).map(Number); return [ids.map(id => ({ order_id: id, refunded: db.refunds.filter(r => r.order_id === id && r.status === 'refunded').reduce((s, r) => s + r.amount_minor, 0), open: db.refunds.filter(r => r.order_id === id && r.status === 'requested').length }))]; }
    if (q.startsWith('SELECT phone_number_id,customer,language FROM whatsapp_orders')) return [whatsapp.filter(w => w.order_id === Number(p[0]))];
    if (q.startsWith('SELECT 1 FROM whatsapp_inbound_messages')) return [recentInbound ? [{ 1: 1 }] : []];
    if (q.startsWith('INSERT INTO whatsapp_outbound_messages')) { db.sent.push(p); return [{}]; }
    throw Error('unexpected SQL: ' + q.slice(0, 90));
  };
  return { db, execute: run, query: run };
}

test('owner refunds part, then the rest; never more than the order total', async () => {
  resetRefundTable();
  const pool = fakePool();
  assert.equal((await createRefund(pool, { restaurantId: 4, orderId: 11, amountMinor: 10000, reason: 'nope', method: 'cash' })).status, 400);
  assert.equal((await createRefund(pool, { restaurantId: 4, orderId: 11, amountMinor: 10000, reason: 'quality', method: 'cheque' })).status, 400);
  assert.equal((await createRefund(pool, { restaurantId: 9, orderId: 11, reason: 'quality', method: 'cash' })).status, 404);
  const part = await createRefund(pool, { restaurantId: 4, orderId: 11, amountMinor: 10000, reason: 'quality', method: 'jazzcash', note: 'Cold food' });
  assert.equal(part.status, 200);
  assert.deepEqual([part.body.refunded_minor, part.body.fully_refunded], [10000, false]);
  assert.equal((await createRefund(pool, { restaurantId: 4, orderId: 11, amountMinor: 40000, reason: 'quality', method: 'cash' })).status, 409);
  const rest = await createRefund(pool, { restaurantId: 4, orderId: 11, reason: 'quality', method: 'cash' });
  assert.equal(rest.body.refund.amount_minor, 32000);
  assert.equal(rest.body.fully_refunded, true);
  assert.equal(pool.db.fulfilment.get(11).payment_status, 'refunded');
  assert.equal((await createRefund(pool, { restaurantId: 4, orderId: 11, reason: 'quality', method: 'cash' })).status, 409);
  const map = await refundsByOrder(pool, 4, [11]);
  assert.deepEqual(map.get(11), { refunded_minor: 42000, refund_requested: false });
});

test('orders paid online by card are refunded through Stripe, not here', async () => {
  resetRefundTable();
  const pool = fakePool({ orders: [{ id: 12, restaurant_id: 4, total_minor: 5000, status: 'completed', payment_method: 'stripe' }] });
  const r = await createRefund(pool, { restaurantId: 4, orderId: 12, reason: 'late', method: 'card' });
  assert.equal(r.status, 409);
  assert.match(r.body.error, /Refund payment/);
});

test('customer asks on WhatsApp: request on their own recent order, then owner approves or declines', async () => {
  resetRefundTable();
  const pool = fakePool();
  assert.ok((await requestRefundFromWhatsApp(pool, { restaurantId: 4, customer: '920000000000', reason: 'late' })).error);
  assert.ok((await requestRefundFromWhatsApp(pool, { restaurantId: 4, customer: '923056114539', orderId: 99, reason: 'late' })).error);
  const filed = await requestRefundFromWhatsApp(pool, { restaurantId: 4, customer: '923056114539', reason: 'wrong_item', note: 'Burger nahi tha' });
  assert.deepEqual([filed.ok, filed.order_id], [true, 11]);
  assert.equal((await requestRefundFromWhatsApp(pool, { restaurantId: 4, customer: '923056114539', reason: 'late' })).already_requested, true);
  const open = await listRefunds(pool, 4);
  assert.equal(open.length, 1);
  assert.equal(open[0].reason_label, 'Wrong or missing item');
  assert.equal((await refundsByOrder(pool, 4, [11])).get(11).refund_requested, true);
  // Approve part of it.
  assert.equal((await decideRefund(pool, { restaurantId: 4, refundId: filed.request_id, action: 'approve', amountMinor: 50000, method: 'cash' })).status, 409);
  const ok = await decideRefund(pool, { restaurantId: 4, refundId: filed.request_id, action: 'approve', amountMinor: 15000, method: 'easypaisa' });
  assert.deepEqual([ok.status, ok.body.refund.amount_minor, ok.body.refunded_minor], [200, 15000, 15000]);
  assert.equal((await decideRefund(pool, { restaurantId: 4, refundId: filed.request_id, action: 'decline' })).status, 404);
  // A second request can be declined.
  const again = await requestRefundFromWhatsApp(pool, { restaurantId: 4, customer: '923056114539', reason: 'late' });
  const no = await decideRefund(pool, { restaurantId: 4, refundId: again.request_id, action: 'decline' });
  assert.equal(no.body.refund.status, 'declined');
});

test('the customer gets a WhatsApp message in their language while the 24-hour window is open', async () => {
  const pool = fakePool();
  const sent = [];
  const r = await notifyRefund(pool, { restaurantId: 4, orderId: 11, kind: 'done', amountText: 'Rs 150' }, { tokenFor: async () => 'tok', sendText: async (token, phone, to, text) => { sent.push([to, text]); return 'wamid.1'; } });
  assert.deepEqual(r, { sent: true });
  assert.match(sent[0][1], /order #11 ka Rs 150 refund kar diya gaya/);
  const closed = await notifyRefund(fakePool({ recentInbound: false }), { restaurantId: 4, orderId: 11, kind: 'declined' }, { tokenFor: async () => 'tok', sendText: async () => 'x' });
  assert.equal(closed.reason, 'window_closed');
  assert.match(refundText('declined', 7, '', 'en'), /could not approve/);
});

test('AI tool and dashboard wiring', () => {
  assert.equal(REQUEST_REFUND_TOOL.function.name, 'request_refund');
  const worker = readFileSync('src/whatsapp-ai-worker.js', 'utf8');
  assert.match(worker, /REQUEST_REFUND_TOOL/);
  assert.match(worker, /requestRefundFromWhatsApp/);
  const html = readFileSync('public/restaurant.html', 'utf8');
  assert.match(html, /id="refund-requests"/);
  assert.match(html, /order-refunds\.js\?v=/);
  const js = readFileSync('public/order-refunds.js', 'utf8');
  assert.match(js, /Return \/ refund/);
  assert.match(js, /\/refunds\/' \+ r\.id \+ '\/decision/);
});
