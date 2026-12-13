import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import express from 'express';
import { kapsoAwareFetch, kapsoMarker, isWhatsAppMediaUrl } from '../src/kapso-fetch.js';
import { createSetupLink, confirmFromRedirect, handleProjectEvent, linkNumber, verifyKapsoSignature, kapsoConfigured, kapsoStatus, unlinkNumber } from '../src/kapso.js';
import { tokenForNumber } from '../src/whatsapp-signup-core.js';
import { integrationRouter } from '../src/integrations.js';

const PROJECT = '11111111-2222-3333-4444-555555555555';
const CUSTOMER = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const LINK = '99999999-8888-7777-6666-555555555555';
const env = { KAPSO_API_KEY: 'kapso-key-123', KAPSO_PROJECT_ID: PROJECT, KAPSO_WEBHOOK_SECRET: 'a-long-random-kapso-webhook-secret', PUBLIC_BASE_URL: 'https://mar-khoor.com' };

// In-memory stand-in for the few tables this feature touches.
function fakePool({ restaurants = { 4: 'Urban Cafe', 9: 'Other Place' } } = {}) {
  const db = { customers: new Map(), kapsoNumbers: new Map(), numbers: new Map(), ai: new Set() };
  const run = async (sql, p = []) => {
    const q = sql.replace(/\s+/g, ' ').trim();
    if (q.startsWith('CREATE TABLE')) return [[]];
    if (q.startsWith('SELECT customer_id FROM kapso_customers WHERE restaurant_id')) { const c = db.customers.get(Number(p[0])); return [c ? [{ customer_id: c.customer_id }] : []]; }
    if (q.startsWith('SELECT customer_id,setup_link_id FROM kapso_customers')) { const c = db.customers.get(Number(p[0])); return [c ? [c] : []]; }
    if (q.startsWith('SELECT name FROM restaurants')) return [restaurants[p[0]] ? [{ name: restaurants[p[0]] }] : []];
    if (q.startsWith('INSERT INTO kapso_customers')) { if (!db.customers.has(Number(p[0]))) db.customers.set(Number(p[0]), { customer_id: p[1], setup_link_id: null }); return [{ affectedRows: 1 }]; }
    if (q.startsWith('UPDATE kapso_customers SET setup_link_id')) { db.customers.get(Number(p[1])).setup_link_id = p[0]; return [{ affectedRows: 1 }]; }
    if (q.startsWith('SELECT restaurant_id FROM kapso_customers WHERE customer_id')) { const hit = [...db.customers].find(([, c]) => c.customer_id === p[0]); return [hit ? [{ restaurant_id: hit[0] }] : []]; }
    if (q.startsWith('SELECT restaurant_id FROM whatsapp_numbers')) { const n = db.numbers.get(p[0]); return [n ? [{ restaurant_id: n }] : []]; }
    if (q.startsWith('INSERT INTO whatsapp_kapso_numbers')) { db.kapsoNumbers.set(p[0], { restaurant_id: p[1], display_phone_number: p[3], verified_name: p[4], webhook_id: p[5] }); return [{ affectedRows: 1 }]; }
    if (q.startsWith('INSERT INTO whatsapp_numbers')) { db.numbers.set(p[0], p[1]); return [{ affectedRows: 1 }]; }
    if (q.startsWith('INSERT INTO whatsapp_ai_settings')) { db.ai.add(p[0]); return [{ affectedRows: 1 }]; }
    if (q.startsWith('SELECT 1 FROM whatsapp_kapso_numbers')) return [db.kapsoNumbers.has(String(p[0])) ? [{ 1: 1 }] : []];
    if (q.startsWith('SELECT phone_number_id,display_phone_number')) return [[...db.kapsoNumbers].filter(([, n]) => n.restaurant_id === Number(p[0])).map(([id, n]) => ({ phone_number_id: id, display_phone_number: n.display_phone_number, verified_name: n.verified_name }))];
    if (q.startsWith('SELECT phone_number_id FROM whatsapp_numbers WHERE restaurant_id=? AND active=1')) return [[...db.numbers].filter(([, r]) => r === Number(p[0])).map(([id]) => ({ phone_number_id: id }))];
    if (q.startsWith('SELECT webhook_id,display_phone_number FROM whatsapp_kapso_numbers')) { const n = db.kapsoNumbers.get(p[0]); return [n && n.restaurant_id === Number(p[1]) ? [n] : []]; }
    if (q.startsWith('UPDATE whatsapp_numbers SET active=0')) { if (db.numbers.get(p[0]) === Number(p[1])) db.numbers.delete(p[0]); return [{ affectedRows: 1 }]; }
    if (q.startsWith('DELETE FROM whatsapp_kapso_numbers')) { const n = db.kapsoNumbers.get(p[0]); if (n && n.restaurant_id === Number(p[1])) db.kapsoNumbers.delete(p[0]); return [{ affectedRows: 1 }]; }
    if (q.startsWith('UPDATE restaurant_integrations')) { db.integration = { status: p[0], detail: p[1] }; return [{ affectedRows: 1 }]; }
    if (q.startsWith('SELECT token_enc')) return [[]];
    throw Error('unexpected SQL in test: ' + q.slice(0, 80));
  };
  return { db, query: run, execute: run };
}

// A fake Kapso API that records every call.
function fakeKapso({ numbers = [{ phone_number_id: '1234567890', customer_id: CUSTOMER, display_phone_number: '+92 300 1234567', verified_name: 'Urban Cafe' }], webhooks = [] } = {}) {
  const calls = [];
  const fetcher = async (url, init = {}) => {
    const u = new URL(url), method = init.method || 'GET', body = init.body ? JSON.parse(init.body) : null;
    calls.push({ method, path: u.pathname, search: u.search, body, key: init.headers?.['X-API-Key'] });
    let data = {};
    if (method === 'POST' && u.pathname === '/platform/v1/customers') data = { data: { id: CUSTOMER } };
    else if (method === 'POST' && u.pathname.endsWith('/setup_links')) data = { data: { id: LINK, url: 'https://app.kapso.ai/setup/abc' } };
    else if (u.pathname === '/platform/v1/whatsapp/phone_numbers') data = { data: numbers.filter(n => n.phone_number_id === u.searchParams.get('phone_number_id')) };
    else if (method === 'GET' && u.pathname.endsWith('/webhooks')) data = { data: webhooks };
    else if (method === 'POST' && u.pathname.endsWith('/webhooks')) data = { data: { id: 'wh-1' } };
    else if (method === 'PATCH') data = { data: { id: webhooks[0]?.id } };
    return { ok: true, status: 200, json: async () => data };
  };
  return { calls, fetcher };
}

test('needs all three Kapso settings', () => {
  assert.equal(kapsoConfigured(env), true);
  assert.equal(kapsoConfigured({ ...env, KAPSO_WEBHOOK_SECRET: 'short' }), false);
  assert.equal(kapsoConfigured({ ...env, KAPSO_PROJECT_ID: 'not-a-uuid' }), false);
  assert.equal(kapsoConfigured({ ...env, KAPSO_API_KEY: '' }), false);
});

test('setup link: one Kapso customer per business, redirects back to the dashboard', async () => {
  const pool = fakePool(), kapso = fakeKapso();
  assert.deepEqual(await createSetupLink(pool, 4, { env, fetcher: kapso.fetcher }), { url: 'https://app.kapso.ai/setup/abc' });
  await createSetupLink(pool, 4, { env, fetcher: kapso.fetcher });
  assert.equal(kapso.calls.filter(c => c.path === '/platform/v1/customers').length, 1);
  assert.deepEqual(kapso.calls[0].body, { customer: { name: 'Urban Cafe', external_customer_id: 'markhoor-4' } });
  const link = kapso.calls[1];
  assert.equal(link.path, '/platform/v1/customers/' + CUSTOMER + '/setup_links');
  assert.equal(link.key, 'kapso-key-123');
  assert.equal(link.body.setup_link.success_redirect_url, 'https://mar-khoor.com/restaurant.html?wa=connected');
  assert.equal(link.body.setup_link.failure_redirect_url, 'https://mar-khoor.com/restaurant.html?wa=failed');
  assert.deepEqual(link.body.setup_link.allowed_connection_types, ['coexistence', 'dedicated']);
  assert.equal(pool.db.customers.get(4).setup_link_id, LINK);
  await assert.rejects(createSetupLink(pool, 4, { env: { ...env, KAPSO_API_KEY: '' }, fetcher: kapso.fetcher }), /not set up/);
});

test('return from Kapso: links the number only for the business that made the link', async () => {
  const pool = fakePool(), kapso = fakeKapso();
  await createSetupLink(pool, 4, { env, fetcher: kapso.fetcher });
  // A different business, or a made-up link id, cannot claim it.
  await assert.rejects(confirmFromRedirect(pool, 9, { setup_link_id: LINK, phone_number_id: '1234567890' }, { env, fetcher: kapso.fetcher }), e => e.status === 403);
  await assert.rejects(confirmFromRedirect(pool, 4, { setup_link_id: '00000000-0000-0000-0000-000000000000', phone_number_id: '1234567890' }, { env, fetcher: kapso.fetcher }), e => e.status === 403);
  await assert.rejects(confirmFromRedirect(pool, 4, { setup_link_id: LINK, phone_number_id: 'abc' }, { env, fetcher: kapso.fetcher }), e => e.status === 400);

  const result = await confirmFromRedirect(pool, 4, { setup_link_id: LINK, phone_number_id: '1234567890' }, { env, fetcher: kapso.fetcher });
  assert.deepEqual(result, { restaurantId: 4, connected: true, phone_number_id: '1234567890', display_phone_number: '+92 300 1234567', verified_name: 'Urban Cafe' });
  assert.equal(pool.db.numbers.get('1234567890'), 4);
  assert.ok(pool.db.ai.has(4));
  const hook = kapso.calls.find(c => c.method === 'POST' && c.path.endsWith('/1234567890/webhooks'));
  assert.deepEqual(hook.body, { whatsapp_webhook: { url: 'https://mar-khoor.com/integrations/webhooks/kapso/whatsapp', kind: 'meta', secret_key: env.KAPSO_WEBHOOK_SECRET, active: true } });
  assert.equal((await kapsoStatus(pool, 4))[0].display_phone_number, '+92 300 1234567');
});

test('linking is safe to repeat and reuses the existing Kapso webhook', async () => {
  const pool = fakePool(), kapso = fakeKapso({ webhooks: [{ id: 'wh-old', kind: 'meta', url: 'https://mar-khoor.com/integrations/webhooks/kapso/whatsapp' }] });
  await createSetupLink(pool, 4, { env, fetcher: kapso.fetcher });
  await linkNumber(pool, { customerId: CUSTOMER, phoneNumberId: '1234567890' }, { env, fetcher: kapso.fetcher });
  await linkNumber(pool, { customerId: CUSTOMER, phoneNumberId: '1234567890' }, { env, fetcher: kapso.fetcher });
  assert.equal(kapso.calls.filter(c => c.method === 'POST' && c.path.endsWith('/webhooks')).length, 0);
  assert.equal(kapso.calls.filter(c => c.method === 'PATCH').length, 2);
  assert.equal(pool.db.kapsoNumbers.get('1234567890').webhook_id, 'wh-old');
});

test('refuses numbers Kapso has not confirmed, or that belong to another business', async () => {
  const pool = fakePool(), kapso = fakeKapso({ numbers: [] });
  await createSetupLink(pool, 4, { env, fetcher: kapso.fetcher });
  await assert.rejects(linkNumber(pool, { customerId: CUSTOMER, phoneNumberId: '1234567890' }, { env, fetcher: kapso.fetcher }), e => e.status === 409 && e.retry === true);
  const other = fakeKapso({ numbers: [{ phone_number_id: '1234567890', customer_id: 'ffffffff-ffff-ffff-ffff-ffffffffffff' }] });
  await assert.rejects(linkNumber(pool, { customerId: CUSTOMER, phoneNumberId: '1234567890' }, { env, fetcher: other.fetcher }), e => e.status === 409);
  pool.db.numbers.set('1234567890', 9);
  await assert.rejects(linkNumber(pool, { customerId: CUSTOMER, phoneNumberId: '1234567890' }, { env, fetcher: fakeKapso().fetcher }), /another business/);
  await assert.rejects(linkNumber(pool, { customerId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', phoneNumberId: '1234567890' }, { env, fetcher: fakeKapso().fetcher }), e => e.status === 404);
});

test('project webhook links the number; other projects and events are refused or ignored', async () => {
  const pool = fakePool(), kapso = fakeKapso();
  await createSetupLink(pool, 4, { env, fetcher: kapso.fetcher });
  assert.deepEqual(await handleProjectEvent(pool, { event: 'workflow.execution.finished', data: {} }, { env, fetcher: kapso.fetcher }), { ignored: true });
  await assert.rejects(handleProjectEvent(pool, { event: 'whatsapp.phone_number.created', data: { phone_number_id: '1234567890', project: { id: 'x' }, customer: { id: CUSTOMER } } }, { env, fetcher: kapso.fetcher }), e => e.status === 403);
  const r = await handleProjectEvent(pool, { event: 'whatsapp.phone_number.created', data: { phone_number_id: '1234567890', project: { id: PROJECT }, customer: { id: CUSTOMER } } }, { env, fetcher: kapso.fetcher });
  assert.equal(r.restaurantId, 4);
});

test('sending for a Kapso number goes to Kapso with the Kapso key; other requests are untouched', async () => {
  const pool = fakePool();
  pool.db.kapsoNumbers.set('1234567890', { restaurant_id: 4 });
  assert.equal(await tokenForNumber(pool, '1234567890', { WHATSAPP_ACCESS_TOKEN: 'platform' }), 'kapso:1234567890');
  assert.equal(await tokenForNumber(pool, '5550001', { WHATSAPP_ACCESS_TOKEN: 'platform' }), 'platform');

  const seen = [];
  const base = async (url, init = {}) => { seen.push({ url, headers: new Headers(init.headers), redirect: init.redirect }); return { ok: true }; };
  const f = kapsoAwareFetch(base, env);
  await f('https://graph.facebook.com/v23.0/1234567890/messages', { method: 'POST', headers: { Authorization: 'Bearer ' + kapsoMarker('1234567890'), 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(seen[0].url, 'https://api.kapso.ai/meta/whatsapp/v24.0/1234567890/messages');
  assert.equal(seen[0].headers.get('x-api-key'), 'kapso-key-123');
  assert.equal(seen[0].headers.get('authorization'), null);
  assert.equal(seen[0].redirect, 'error');
  // Media lookups say which number they belong to.
  await f('https://graph.facebook.com/v23.0/778899001', { headers: { Authorization: 'Bearer kapso:1234567890' } });
  assert.equal(seen[1].url, 'https://api.kapso.ai/meta/whatsapp/v24.0/778899001?phone_number_id=1234567890');
  // Downloads: the key goes only to the Kapso API host, never elsewhere.
  await f('https://api.kapso.ai/media/abc', { headers: { Authorization: 'Bearer kapso:1234567890' } });
  assert.equal(seen[2].headers.get('x-api-key'), 'kapso-key-123');
  await f('https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=1', { headers: { Authorization: 'Bearer kapso:1234567890' } });
  assert.equal(seen[3].headers.get('x-api-key'), null);
  assert.equal(seen[3].headers.get('authorization'), null);
  // Normal Meta tokens pass straight through.
  await f('https://graph.facebook.com/v23.0/555/messages', { headers: { Authorization: 'Bearer EAAG-real' } });
  assert.equal(seen[4].url, 'https://graph.facebook.com/v23.0/555/messages');
  assert.equal(new Headers(seen[4].headers).get('authorization'), 'Bearer EAAG-real');
  await assert.rejects(kapsoAwareFetch(base, {})('https://graph.facebook.com/v23.0/1/messages', { headers: { Authorization: 'Bearer kapso:1234567890' } }), /KAPSO_API_KEY/);
});

test('media URLs: Meta hosts and the Kapso API host only', () => {
  assert.equal(isWhatsAppMediaUrl('https://lookaside.fbsbx.com/x', env), true);
  assert.equal(isWhatsAppMediaUrl('https://api.kapso.ai/media/x', env), true);
  assert.equal(isWhatsAppMediaUrl('https://evil.example/x', env), false);
  assert.equal(isWhatsAppMediaUrl('http://api.kapso.ai/media/x', env), false);
});

test('Kapso webhooks over HTTP: signatures are required', async () => {
  const saved = {};
  for (const k of ['KAPSO_API_KEY', 'KAPSO_PROJECT_ID', 'KAPSO_WEBHOOK_SECRET']) { saved[k] = process.env[k]; process.env[k] = env[k]; }
  const app = express(); app.use('/integrations', integrationRouter());
  const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
  const base = 'http://127.0.0.1:' + server.address().port + '/integrations/webhooks/kapso/';
  const sign = body => crypto.createHmac('sha256', env.KAPSO_WEBHOOK_SECRET).update(body).digest('hex');
  try {
    const body = JSON.stringify({ object: 'whatsapp_business_account', entry: [] });
    const post = (path, b, signature) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Webhook-Signature': signature }, body: b });
    assert.equal((await post('whatsapp', body, '0'.repeat(64))).status, 401);
    assert.equal((await post('whatsapp', body, 'nothex')).status, 401);
    const ok = await post('whatsapp', body, sign(body));
    assert.equal(ok.status, 202);
    assert.deepEqual(await ok.json(), { received: true, processed: 0 });
    // A large history-sync chunk (over the old 256kb limit) is accepted and ignored, not answered with 413.
    const history = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: '1', changes: [{ field: 'history', value: { messaging_product: 'whatsapp', metadata: { phone_number_id: '1234567890' }, history: [{ threads: [{ id: '923000000000', messages: [{ id: 'wamid.old', from: '923000000000', type: 'text', text: { body: 'x'.repeat(600000) } }] }] }] } }] }] });
    const big = await post('whatsapp', history, sign(history));
    assert.equal(big.status, 202);
    assert.deepEqual(await big.json(), { received: true, processed: 0 });
    // Meta's own signature header is not accepted on the Kapso route.
    assert.equal((await fetch(base + 'whatsapp', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': 'sha256=' + sign(body) }, body })).status, 401);
    const project = JSON.stringify({ phone_number_id: '1234567890', project: { id: 'someone-else' }, customer: { id: CUSTOMER } });
    assert.equal((await post('project', project, '0'.repeat(64))).status, 401);
    assert.equal(verifyKapsoSignature(Buffer.from(project), sign(project), env), true);
  } finally {
    await new Promise(r => server.close(r));
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});

test('dashboard: Kapso button, return handling and the confirm call', () => {
  const js = readFileSync('public/whatsapp-connect.js', 'utf8');
  assert.match(js, /\/whatsapp\/kapso\/link/);
  assert.match(js, /\/whatsapp\/kapso\/confirm/);
  assert.match(js, /Connect your WhatsApp number/);
  assert.match(js, /\/whatsapp\/kapso\/unlink/);
  assert.match(js, /Change number/);
  assert.match(js, /Disconnect/);
  assert.match(js, /history\.replaceState/);
  const html = readFileSync('public/restaurant.html', 'utf8');
  assert.match(html, /whatsapp-connect\.js\?v=20261213-1/);
});

test('disconnect: only the owning business, AI stops, Kapso forwarding switched off, reconnect works', async () => {
  const pool = fakePool(), kapso = fakeKapso();
  await createSetupLink(pool, 4, { env, fetcher: kapso.fetcher });
  await confirmFromRedirect(pool, 4, { setup_link_id: LINK, phone_number_id: '1234567890' }, { env, fetcher: kapso.fetcher });
  await assert.rejects(unlinkNumber(pool, 9, '1234567890', { env, fetcher: kapso.fetcher }), e => e.status === 404);
  await assert.rejects(unlinkNumber(pool, 4, 'abc', { env, fetcher: kapso.fetcher }), e => e.status === 400);
  const result = await unlinkNumber(pool, 4, '1234567890', { env, fetcher: kapso.fetcher });
  assert.deepEqual(result, { unlinked: true, phone_number_id: '1234567890', display_phone_number: '+92 300 1234567', remaining: 0 });
  assert.equal(pool.db.numbers.has('1234567890'), false);
  assert.deepEqual(await kapsoStatus(pool, 4), []);
  assert.equal(pool.db.integration.status, 'pending');
  const off = kapso.calls.find(c => c.method === 'PATCH' && /\/1234567890\/webhooks\//.test(c.path));
  assert.deepEqual(off.body, { whatsapp_webhook: { active: false } });
  // Connecting the same number again works.
  await createSetupLink(pool, 4, { env, fetcher: kapso.fetcher });
  await confirmFromRedirect(pool, 4, { setup_link_id: LINK, phone_number_id: '1234567890' }, { env, fetcher: kapso.fetcher });
  assert.equal(pool.db.numbers.get('1234567890'), 4);
});
