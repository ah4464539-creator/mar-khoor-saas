import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { readFileSync } from 'node:fs';
import { apiRouter } from '../src/api.js';
import { authRouter, hashPassword } from '../src/auth.js';

const CUSTOMER = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const LINK = '99999999-8888-7777-6666-555555555555';
const KAPSO_ENV = {
  KAPSO_API_KEY: 'kapso-key-123',
  KAPSO_PROJECT_ID: '11111111-2222-3333-4444-555555555555',
  KAPSO_WEBHOOK_SECRET: 'a-long-random-kapso-webhook-secret',
  PUBLIC_BASE_URL: 'https://mar-khoor.com',
  SUPER_ADMIN_OWNER_EMAIL: 'owner@example.com',
};

// Sets env vars for one test and puts the old values back afterwards.
function withEnv(values) {
  const before = Object.fromEntries(Object.keys(values).map(k => [k, process.env[k]]));
  for (const [k, v] of Object.entries(values)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  return () => { for (const [k, v] of Object.entries(before)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } };
}

// Answers Kapso API calls; everything else (our own test server) goes to the real fetch.
function stubKapso() {
  const realFetch = globalThis.fetch, calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    if (u.hostname !== 'api.kapso.ai') return realFetch(url, init);
    const method = init.method || 'GET';
    calls.push({ method, path: u.pathname, key: init.headers?.['X-API-Key'], body: init.body ? JSON.parse(init.body) : null });
    let data = {};
    if (method === 'POST' && u.pathname === '/platform/v1/customers') data = { data: { id: CUSTOMER } };
    else if (method === 'POST' && u.pathname.endsWith('/setup_links')) data = { data: { id: LINK, url: 'https://app.kapso.ai/whatsapp/setup/abc', expires_at: '2027-01-11T00:00:00Z' } };
    return new Response(JSON.stringify(data), { status: 201, headers: { 'Content-Type': 'application/json' } });
  };
  return { calls, restore: () => { globalThis.fetch = realFetch; } };
}

async function startApp({ role = 'super_admin', email = 'owner@example.com', restaurants = { 4: 'Urban Cafe' } } = {}) {
  const password = 'strong-test-password', hash = await hashPassword(password), queries = [];
  const customers = new Map();
  const run = async (sql, args = []) => {
    queries.push({ sql, args });
    const q = sql.replace(/\s+/g, ' ').trim();
    if (q.includes('FROM users WHERE email=?')) return [[{ id: 5, email, password_hash: hash, platform_role: role }]];
    if (q.startsWith('SELECT id,name FROM restaurants')) return [restaurants[args[0]] ? [{ id: args[0], name: restaurants[args[0]] }] : []];
    if (q.startsWith('SELECT name FROM restaurants')) return [restaurants[args[0]] ? [{ name: restaurants[args[0]] }] : []];
    if (q.startsWith('SELECT customer_id FROM kapso_customers WHERE restaurant_id')) { const c = customers.get(Number(args[0])); return [c ? [{ customer_id: c }] : []]; }
    if (q.startsWith('INSERT INTO kapso_customers')) { customers.set(Number(args[0]), args[1]); return [{ affectedRows: 1 }]; }
    return [[]];
  };
  const pool = { execute: run, query: run };
  const app = express(); app.use(express.json()); app.use('/auth', authRouter(pool)); app.use('/api', apiRouter(pool));
  const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const login = await fetch(base + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
  assert.equal(login.status, 200);
  const { token } = await login.json();
  const post = path => fetch(base + path, { method: 'POST', headers: { Authorization: 'Bearer ' + token } });
  const get = path => fetch(base + path, { headers: { Authorization: 'Bearer ' + token } });
  return { post, get, queries, close: () => new Promise(r => server.close(r)) };
}

test('platform owner gets a Kapso setup link for a business', async () => {
  const restoreEnv = withEnv(KAPSO_ENV), kapso = stubKapso(), app = await startApp();
  try {
    const res = await app.post('/api/platform/restaurants/4/whatsapp/kapso/link');
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { url: 'https://app.kapso.ai/whatsapp/setup/abc', expires_at: '2027-01-11T00:00:00Z', restaurant_id: 4, restaurant_name: 'Urban Cafe' });
    assert.equal(res.headers.get('cache-control'), 'no-store');
    // The link is made for this business's own Kapso customer and comes back to the business dashboard.
    assert.deepEqual(kapso.calls[0].body, { customer: { name: 'Urban Cafe', external_customer_id: 'markhoor-4' } });
    assert.equal(kapso.calls[1].path, '/platform/v1/customers/' + CUSTOMER + '/setup_links');
    assert.equal(kapso.calls[1].key, 'kapso-key-123');
    assert.equal(kapso.calls[1].body.setup_link.success_redirect_url, 'https://mar-khoor.com/restaurant.html?wa=connected');
    const saved = app.queries.find(q => q.sql.startsWith('UPDATE kapso_customers SET setup_link_id'));
    assert.deepEqual(saved.args, [LINK, 4]);
    assert.ok(app.queries.some(q => JSON.stringify(q.args).includes('whatsapp.kapso_setup_link:platform')), 'the link is audited');
  } finally { await app.close(); kapso.restore(); restoreEnv(); }
});

test('setup link: only the platform owner, only real businesses, only when Kapso is set up', async () => {
  const restoreEnv = withEnv(KAPSO_ENV), kapso = stubKapso();
  try {
    const user = await startApp({ role: 'user', email: 'someone@example.com' });
    try { assert.equal((await user.post('/api/platform/restaurants/4/whatsapp/kapso/link')).status, 403); } finally { await user.close(); }

    const owner = await startApp();
    try {
      assert.equal((await owner.post('/api/platform/restaurants/abc/whatsapp/kapso/link')).status, 400);
      const missing = await owner.post('/api/platform/restaurants/77/whatsapp/kapso/link');
      assert.equal(missing.status, 404);
      process.env.KAPSO_WEBHOOK_SECRET = 'short';
      const off = await owner.post('/api/platform/restaurants/4/whatsapp/kapso/link');
      assert.equal(off.status, 503);
      assert.match((await off.json()).error, /Kapso is not set up/);
    } finally { await owner.close(); }
    assert.equal(kapso.calls.length, 0);
  } finally { kapso.restore(); restoreEnv(); }
});

test('business list tells the panel whether Kapso is set up', async () => {
  for (const [secret, expected] of [[KAPSO_ENV.KAPSO_WEBHOOK_SECRET, true], [undefined, false]]) {
    const restoreEnv = withEnv({ ...KAPSO_ENV, KAPSO_WEBHOOK_SECRET: secret }), app = await startApp();
    try {
      const res = await app.get('/api/platform/restaurants');
      assert.equal(res.status, 200);
      assert.equal((await res.json()).kapso_enabled, expected);
    } finally { await app.close(); restoreEnv(); }
  }
});

test('platform panel shows the setup link button only when Kapso is set up', () => {
  const js = readFileSync(new URL('../public/platform.js', import.meta.url), 'utf8');
  assert.match(js, /kapsoEnabled = data\.kapso_enabled === true/);
  assert.match(js, /if \(kapsoEnabled\) \{/);
  assert.match(js, /\/whatsapp\/kapso\/link', \{ method: 'POST' \}/);
  assert.match(js, /https:\/\/wa\.me\/\?text=' \+ encodeURIComponent/);
  // The link goes into the page as text only, never as HTML.
  assert.doesNotMatch(js.slice(js.indexOf('async function makeSetupLink'), js.indexOf('function bizRender')), /innerHTML/);
  const html = readFileSync(new URL('../src/views/super-admin.html', import.meta.url), 'utf8');
  assert.match(html, /platform\.js\?v=20261212-kapso/);
});
