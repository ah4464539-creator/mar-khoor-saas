import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import mysql from 'mysql2/promise';
import { validateBroadcast, retryDelaySeconds, activeDays, BROADCAST_SQL, LIMITS } from '../src/broadcasts.js';

test('broadcast form is validated before anything is queued', () => {
  const ok = { name: 'Eid deal', template: { name: 'weekend_deal', language: 'en', params: ['20% off'] }, confirm_count: 12 };
  assert.deepEqual(validateBroadcast(ok).value, { name: 'Eid deal', template: { name: 'weekend_deal', language: 'en', params: ['20% off'] }, days: 365, confirmCount: 12 });
  assert.match(validateBroadcast({ ...ok, name: '' }).error, /name/);
  assert.match(validateBroadcast({ ...ok, name: 'a\nb' }).error, /name/);
  assert.match(validateBroadcast({ ...ok, template: { name: 'Bad Name' } }).error, /Template name/);
  assert.match(validateBroadcast({ ...ok, template: { name: 'x', params: ['line\nbreak'] } }).error, /values/);
  assert.match(validateBroadcast({ ...ok, confirm_count: 0 }).error, /Confirm/);
  assert.match(validateBroadcast({ ...ok, confirm_count: '12' }).error, /Confirm/);
  assert.equal(validateBroadcast({ ...ok, days: 30 }).value.days, 30);
  assert.equal(activeDays('abc'), 365);
  assert.equal(activeDays(99999), 365);
});

test('retry delay grows and is capped', () => {
  assert.equal(retryDelaySeconds(1), 60);
  assert.equal(retryDelaySeconds(2), 120);
  assert.equal(retryDelaySeconds(20), 900);
});

test('migration file matches the tables the app creates on first use', () => {
  const sql = readFileSync('db/migrations/2026-12-11-broadcasts.sql', 'utf8').replace(/--.*\n/g, '');
  const norm = s => s.replace(/\s+/g, ' ').replace(/;/g, '').trim();
  for (const create of BROADCAST_SQL) assert.ok(norm(sql).includes(norm(create)), create.slice(0, 60));
});

test('dashboard has the broadcasts page, nav link and script', () => {
  const html = readFileSync('public/restaurant.html', 'utf8'), js = readFileSync('public/broadcasts.js', 'utf8');
  assert.match(html, /href="#broadcasts"/);
  assert.match(html, /id="broadcasts"[^>]*class|class="[^"]*owner-message-view" id="broadcasts"/);
  assert.match(html, /src="\/broadcasts\.js\?v=/);
  for (const id of ['bc-form', 'bc-name', 'bc-template', 'bc-language', 'bc-params', 'bc-days', 'bc-send', 'bc-list', 'bc-detail', 'bc-detail-body']) assert.ok(html.includes('id="' + id + '"'), id);
  assert.ok(!js.includes('innerHTML'), 'customer numbers and template values are inserted as text');
  assert.match(readFileSync('public/restaurant.js', 'utf8'), /mkBroadcasts\?\.init\(/);
  const server = readFileSync('src/server.js', 'utf8');
  assert.match(server, /app\.use\(broadcastsRouter\(pool\)\)/);
  assert.match(server, /startBroadcastWorker\(pool\)/);
});

test('only business admins can use the broadcasts API', async () => {
  const express = (await import('express')).default;
  const { broadcastsRouter } = await import('../src/broadcasts-routes.js');
  const { useSessionStore } = await import('../src/auth.js');
  const { hashToken } = await import('../src/sessions.js');
  const STAFF = 'b'.repeat(64), ADMIN = 'a'.repeat(64);
  const byHash = new Map([[hashToken(STAFF), { id: 2, platformRole: 'user', email: 's@x.test' }], [hashToken(ADMIN), { id: 1, platformRole: 'user', email: 'a@x.test' }]]);
  useSessionStore({ get: async hash => byHash.get(hash) || null });
  const calls = [];
  const pool = {
    async execute(sql, args) {
      calls.push(sql);
      if (sql.startsWith('SELECT role FROM restaurant_members')) return [[{ role: args[1] === 1 ? 'admin' : 'staff' }]];
      throw Object.assign(Error('no db in this test'), { code: 'TEST' });
    },
    async query() { throw Object.assign(Error('no db in this test'), { code: 'TEST' }); },
  };
  const app = express(); app.use(express.json()); app.use(broadcastsRouter(pool));
  const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
  const url = path => 'http://127.0.0.1:' + server.address().port + path;
  try {
    assert.equal((await fetch(url('/api/restaurants/7/broadcasts'))).status, 401);
    assert.equal((await fetch(url('/api/restaurants/7/broadcasts'), { headers: { Authorization: 'Bearer ' + STAFF } })).status, 403);
    assert.equal((await fetch(url('/api/restaurants/7/broadcasts/3/cancel'), { method: 'POST', headers: { Authorization: 'Bearer ' + STAFF } })).status, 403);
    assert.equal((await fetch(url('/api/restaurants/0/broadcasts'), { headers: { Authorization: 'Bearer ' + ADMIN } })).status, 400);
    const bad = await fetch(url('/api/restaurants/7/broadcasts'), { method: 'POST', headers: { Authorization: 'Bearer ' + ADMIN, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'x' }) });
    assert.equal(bad.status, 400, 'invalid form is refused before the database is touched');
    assert.equal((await fetch(url('/api/restaurants/7/broadcasts'), { headers: { Authorization: 'Bearer ' + ADMIN } })).status, 503, 'admin passes the access check');
  } finally { await new Promise(r => server.close(r)); }
});

const enabled = process.env.DB_INTEGRATION_TEST === '1';
test('broadcast end to end on MariaDB: audience, opt-out, never twice, retries and receipts', { skip: !enabled }, async () => {
  const b = await import('../src/broadcasts.js');
  const { setConsent } = await import('../src/whatsapp-reliability.js');
  // Same collation mismatch as production (see tests/sql-collation.test.js).
  const pool = mysql.createPool({ host: process.env.DB_HOST || '127.0.0.1', port: Number(process.env.DB_PORT || 3306), user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME, connectionLimit: 2, charset: 'UTF8MB4_UNICODE_CI' });
  pool.pool.on('connection', c => c.query("SET collation_connection='utf8mb4_general_ci'"));
  const tag = 'bc' + process.pid + Date.now(), phoneId = String(Date.now()).slice(-12) + '1', otherPhone = phoneId.slice(0, -1) + '2';
  let restaurantId, otherId;
  try {
    const [r] = await pool.execute("INSERT INTO restaurants(name,slug,country_code,currency,locale) VALUES ('Broadcast Cafe',?,'PK','PKR','en')", [tag]);
    restaurantId = r.insertId;
    const [o] = await pool.execute("INSERT INTO restaurants(name,slug,country_code,currency,locale) VALUES ('Other Cafe',?,'PK','PKR','en')", [tag + 'o']);
    otherId = o.insertId;
    await pool.execute('INSERT INTO whatsapp_numbers(phone_number_id,restaurant_id,active) VALUES (?,?,1),(?,?,1)', [phoneId, restaurantId, otherPhone, otherId]);
    const inbound = (n, rid, pid, sender, daysAgo = 0) => pool.execute('INSERT INTO whatsapp_inbound_messages(message_id,restaurant_id,phone_number_id,sender,message_type,text_body,received_at) VALUES (?,?,?,?,?,?,NOW()-INTERVAL ? DAY)', ['wamid.' + tag + n, rid, pid, sender, 'text', 'hi', daysAgo]);
    await inbound(1, restaurantId, phoneId, '923001110001');
    await inbound(2, restaurantId, phoneId, '923001110001'); // same customer twice -> one message
    await inbound(3, restaurantId, phoneId, '923001110002');
    await inbound(4, restaurantId, phoneId, '923001110003'); // will opt out
    await inbound(5, restaurantId, phoneId, '923001110004', 400); // too old for 365 days
    await inbound(6, otherId, otherPhone, '923001119999'); // another business's customer
    await setConsent(pool, restaurantId, '923001110003', true);

    assert.equal(await b.audienceCount(pool, restaurantId), 2);
    assert.equal(await b.audienceCount(pool, restaurantId, 500), 3);
    const input = { name: 'Eid', template: { name: 'weekend_deal', language: 'en', params: ['20% off'] }, days: 365 };
    const stale = await b.createBroadcast(pool, restaurantId, null, { ...input, confirmCount: 5 });
    assert.equal(stale.status, 409, 'audience changed since the owner looked: nothing queued');
    const created = await b.createBroadcast(pool, restaurantId, null, { ...input, confirmCount: 2 });
    assert.equal(created.status, 201);
    assert.equal(created.body.total, 2);
    assert.equal((await b.createBroadcast(pool, restaurantId, null, { ...input, confirmCount: 2 })).status, 409, 'one running broadcast at a time');

    // Customer 2 opts out after the broadcast was created: checked again before sending.
    await setConsent(pool, restaurantId, '923001110002', true);
    const sentTo = [];
    let n = 0;
    const fetcher = async (url, opts) => {
      const body = JSON.parse(opts.body);
      assert.ok(url.endsWith('/' + phoneId + '/messages'));
      assert.equal(body.type, 'template');
      assert.equal(body.template.name, 'weekend_deal');
      sentTo.push(body.to);
      return { ok: true, status: 200, json: async () => ({ messages: [{ id: 'wamid.out-' + tag + (++n) }] }) };
    };
    const env = { WHATSAPP_ACCESS_TOKEN: 'test-token' };
    const first = await b.sendBroadcastBatch(pool, { fetcher, env, tokenFor: async () => null });
    assert.equal(first.sent, 1); assert.equal(first.skipped, 1); assert.equal(first.finished, 1);
    assert.deepEqual(sentTo, ['923001110001']);
    const again = await b.sendBroadcastBatch(pool, { fetcher, env, tokenFor: async () => null });
    assert.equal(again.sent, 0, 'never sent twice');
    assert.deepEqual(sentTo, ['923001110001']);

    // Delivery receipt (as the WhatsApp webhook writes it) shows up in the numbers.
    await pool.execute("UPDATE whatsapp_outbound_messages SET status='read' WHERE message_id=?", ['wamid.out-' + tag + '1']);
    const [listed] = await b.listBroadcasts(pool, restaurantId);
    assert.equal(listed.status, 'done');
    assert.deepEqual(listed.stats, { pending: 0, sending: 0, sent: 1, failed: 0, skipped: 1, delivered: 1, read: 1, undelivered: 0 });
    const detail = await b.broadcastDetail(pool, restaurantId, created.body.id);
    assert.equal(detail.recipients.length, 2);
    assert.equal(await b.broadcastDetail(pool, otherId, created.body.id), null, 'another business cannot read it');
    assert.deepEqual(await b.listBroadcasts(pool, otherId), []);

    // Meta 429 is retried later; a Meta 4xx and an unknown network failure are never retried.
    await setConsent(pool, restaurantId, '923001110002', false);
    await setConsent(pool, restaurantId, '923001110003', false);
    assert.equal(await b.audienceCount(pool, restaurantId), 3);
    const second = await b.createBroadcast(pool, restaurantId, null, { ...input, confirmCount: 3 });
    assert.equal(second.status, 201);
    const answers = { '923001110001': 429, '923001110002': 400, '923001110003': 'network' };
    const flaky = async (_url, opts) => {
      const to = JSON.parse(opts.body).to, a = answers[to];
      if (a === 'network') throw Error('socket hang up');
      return { ok: false, status: a, json: async () => ({ error: { message: 'test ' + a } }) };
    };
    const third = await b.sendBroadcastBatch(pool, { fetcher: flaky, env, tokenFor: async () => null });
    assert.equal(third.retry, 1); assert.equal(third.failed, 2); assert.equal(third.finished, 0);
    const [rows] = await pool.execute('SELECT customer,status,attempts,next_attempt_at FROM whatsapp_broadcast_recipients WHERE broadcast_id=? ORDER BY customer', [second.body.id]);
    assert.deepEqual(rows.map(x => x.status), ['pending', 'failed', 'failed']);
    assert.ok(rows[0].next_attempt_at, 'retry waits');
    assert.equal((await b.sendBroadcastBatch(pool, { fetcher: flaky, env, tokenFor: async () => null })).retry, 0, 'not before its retry time');

    // Cancel: waiting recipients are skipped, the broadcast stops.
    assert.equal((await b.cancelBroadcast(pool, restaurantId, second.body.id)).status, 200);
    assert.equal((await b.cancelBroadcast(pool, restaurantId, second.body.id)).status, 409);
    const cancelled = await b.broadcastDetail(pool, restaurantId, second.body.id);
    assert.equal(cancelled.status, 'cancelled');
    assert.equal(cancelled.stats.skipped, 1);

    // A recipient stuck in "sending" (worker crashed) is failed, never resent.
    const third2 = await b.createBroadcast(pool, restaurantId, null, { ...input, confirmCount: 3 });
    await pool.execute("UPDATE whatsapp_broadcast_recipients SET status='sending',claimed_at=NOW()-INTERVAL 11 MINUTE WHERE broadcast_id=?", [third2.body.id]);
    const recovered = await b.sendBroadcastBatch(pool, { fetcher, env, tokenFor: async () => null });
    assert.equal(recovered.stale, 3); assert.equal(recovered.sent, 0); assert.equal(recovered.finished, 1);
  } finally {
    for (const id of [restaurantId, otherId].filter(Boolean)) {
      await pool.execute('DELETE FROM whatsapp_outbound_messages WHERE restaurant_id=?', [id]).catch(() => {});
      await pool.execute('DELETE FROM whatsapp_inbound_messages WHERE restaurant_id=?', [id]).catch(() => {});
      await pool.execute('DELETE FROM restaurants WHERE id=?', [id]).catch(() => {}); // cascades broadcasts, numbers, contacts
    }
    await pool.end();
  }
  assert.ok(LIMITS.maxRecipients >= 1000);
});
