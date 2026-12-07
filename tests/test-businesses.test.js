import test from 'node:test';
import assert from 'node:assert/strict';
import { ensureTestBusinesses, TEST_BUSINESSES } from '../src/test-businesses.js';

function fakePool({ admin = true, existingSlugs = [] } = {}) {
  const settings = new Map(); const inserts = []; let nextId = 100; let committed = 0;
  const connection = {
    async beginTransaction() {}, async commit() { committed++; }, async rollback() {}, release() {},
    async execute(sql, params) { inserts.push([sql, params]); return [{ insertId: /INSERT INTO restaurants/.test(sql) ? ++nextId : 0 }]; },
  };
  return {
    settings, inserts, committed: () => committed,
    async getConnection() { return connection; },
    async query(sql, params) {
      if (/^CREATE TABLE/.test(sql)) return [[]];
      if (/SELECT setting_value/.test(sql)) return [settings.has(params[0]) ? [{ setting_value: settings.get(params[0]) }] : []];
      if (/FROM users WHERE platform_role/.test(sql)) return [admin ? [{ id: 7 }] : []];
      if (/FROM restaurants WHERE slug/.test(sql)) return [existingSlugs.includes(params[0]) ? [{ id: 1 }] : []];
      if (/INSERT IGNORE INTO app_settings/.test(sql)) { settings.set(params[0], params[1]); return [{}]; }
      throw Error('unexpected ' + sql);
    },
  };
}

test('creates a US and a UK test business once, owned by the super admin, hidden from the directory', async () => {
  const pool = fakePool(); const profiles = [];
  const result = await ensureTestBusinesses(pool, { log: {}, profile: async (_p, id, body) => profiles.push([id, body]) });
  assert.deepEqual(result.created.map(c => c.slug), ['mkqa-cafe-ny', 'mkqa-cafe-london']);
  const restaurants = pool.inserts.filter(([sql]) => /INSERT INTO restaurants/.test(sql)).map(([, p]) => p);
  assert.deepEqual(restaurants.map(p => [p[1], p[2], p[3]]), [['mkqa-cafe-ny', 'US', 'USD'], ['mkqa-cafe-london', 'GB', 'GBP']]);
  const members = pool.inserts.filter(([sql]) => /restaurant_members/.test(sql)).map(([, p]) => p[1]);
  assert.deepEqual(members, [7, 7]);
  assert.equal(pool.inserts.filter(([sql]) => /INSERT INTO menu_items/.test(sql)).length, 8);
  assert.deepEqual(profiles.map(p => p[1].timezone), ['America/New_York', 'Europe/London']);
  assert.ok(TEST_BUSINESSES.every(b => b.slug.startsWith('mkqa-')));
  assert.deepEqual(await ensureTestBusinesses(pool, { log: {} }), { skipped: 'done' });
});

test('an existing slug is left alone, and without a super admin nothing is created', async () => {
  const pool = fakePool({ existingSlugs: ['mkqa-cafe-ny'] });
  const result = await ensureTestBusinesses(pool, { log: {}, profile: async () => {} });
  assert.deepEqual(result.existing, ['mkqa-cafe-ny']);
  assert.deepEqual(result.created.map(c => c.slug), ['mkqa-cafe-london']);
  const empty = fakePool({ admin: false });
  assert.deepEqual(await ensureTestBusinesses(empty, { log: {} }), { skipped: 'no super admin' });
  assert.equal(empty.inserts.length, 0);
});
