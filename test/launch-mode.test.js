import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { freeTesting, FREE_TESTING_LABEL, aiCallingPausedIn, aiCallingPausedCountries, numberSalesAllowedIn, numberSalesCountries, testRestaurantIds, isTestRestaurant } from '../src/launch-mode.js';
import { planCatalog, chooseSubscription } from '../src/subscriptions.js';
import { freeTestTools, TOOL_KEYS, toolCatalog } from '../src/tools.js';
import { onboardingRouter } from '../src/onboarding.js';

async function serve(app, fn) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  try { return await fn('http://127.0.0.1:' + server.address().port); } finally { await new Promise(r => server.close(r)); }
}

test('free testing is the default; PAYMENTS_ENABLED=1 turns payments back on', () => {
  assert.equal(freeTesting({}), true);
  assert.equal(freeTesting({ PAYMENTS_ENABLED: '0' }), true);
  assert.equal(freeTesting({ PAYMENTS_ENABLED: '1' }), false);
  assert.equal(FREE_TESTING_LABEL, 'Free while testing');
});

test('free testing: every plan costs 0 and is flagged, paid mode keeps real prices', () => {
  const free = planCatalog('USD', { free: true });
  assert.ok(free.length > 0);
  for (const plan of free) {
    assert.deepEqual(plan.price_minor, { monthly: 0, yearly: 0 });
    assert.deepEqual(plan.base_price_minor, { monthly: 0, yearly: 0 });
    assert.equal(plan.free_testing, true);
    assert.equal(plan.dedicated_number.addon_price_minor, null);
  }
  const paid = planCatalog('USD', { free: false });
  assert.ok(paid.some(plan => plan.price_minor.monthly > 0));
  assert.ok(paid.every(plan => !plan.free_testing));
});

test('free testing: choosing a plan activates it at once with price 0', async () => {
  const writes = [];
  const pool = {
    execute: async (sql, args = []) => {
      if (/SELECT currency FROM restaurants/.test(sql)) return [[{ currency: 'EUR' }]];
      if (/FROM restaurant_subscriptions/.test(sql)) return [[{ plan_key: 'starter', billing_cycle: 'monthly', status: 'active', limits: '{}', currency: 'EUR', price_minor: 0 }]];
      writes.push({ sql, args });
      return [{ affectedRows: 1 }];
    },
  };
  const result = await chooseSubscription(pool, 7, { plan: 'starter', billing_cycle: 'monthly' }, { free: true });
  assert.equal(result.status, 200);
  assert.equal(result.body.free_testing, true);
  const insert = writes.find(w => /INSERT INTO restaurant_subscriptions/.test(w.sql));
  assert.match(insert.sql, /'active'/);
  assert.doesNotMatch(insert.sql, /pending_payment/);
});

test('free testing: every tool is free; paid mode uses FREE_TOOLS_FOR_TESTING only', () => {
  assert.deepEqual([...freeTestTools({})].sort(), [...TOOL_KEYS].sort());
  assert.deepEqual([...freeTestTools({ PAYMENTS_ENABLED: '1' })], []);
  assert.deepEqual([...freeTestTools({ PAYMENTS_ENABLED: '1', FREE_TOOLS_FOR_TESTING: 'whatsapp' })], TOOL_KEYS.includes('whatsapp') ? ['whatsapp'] : []);
});

test('number sales countries and test businesses come from the environment', () => {
  assert.equal(numberSalesCountries({}), null);
  assert.equal(numberSalesAllowedIn('GR', {}), true);
  assert.equal(numberSalesAllowedIn('PK', {}), false, 'AI Calling is paused in Pakistan by default');
  assert.equal(numberSalesAllowedIn('PK', { AI_CALLING_PAUSED_COUNTRIES: 'none' }), true);
  const env = { NUMBER_SALES_COUNTRIES: ' gr , xx1, ' };
  assert.deepEqual([...numberSalesCountries(env)], ['GR']);
  assert.equal(numberSalesAllowedIn('GR', env), true);
  assert.equal(numberSalesAllowedIn('US', env), false);
  assert.deepEqual([...testRestaurantIds({ AI_CALLING_TEST_RESTAURANT_IDS: '12, x, 0, 15' })], [12, 15]);
  assert.equal(isTestRestaurant(12, { AI_CALLING_TEST_RESTAURANT_IDS: '12' }), true);
  assert.equal(isTestRestaurant(4, { AI_CALLING_TEST_RESTAURANT_IDS: '12' }), false);
});

test('public price list stays published and shows free plans while testing', async () => {
  const old = process.env.PAYMENTS_ENABLED;
  delete process.env.PAYMENTS_ENABLED;
  try {
    const app = express(); app.use('/api', onboardingRouter({ execute: async () => [[]] }, { loadRates: async () => null }));
    await serve(app, async base => {
      const r = await fetch(base + '/api/public/plans?country=GR');
      assert.equal(r.status, 200);
      const body = await r.json();
      assert.ok(body.plans.length > 0);
      assert.ok(body.plans.every(plan => plan.free_testing && plan.price_minor.monthly === 0));
    });
  } finally { if (old !== undefined) process.env.PAYMENTS_ENABLED = old; }
});

test('AI Calling is paused in Pakistan by default; the list comes from the environment', () => {
  assert.deepEqual([...aiCallingPausedCountries({})], ['PK']);
  assert.equal(aiCallingPausedIn('pk', {}), true);
  assert.equal(aiCallingPausedIn('GR', {}), false);
  assert.equal(aiCallingPausedIn('PK', { AI_CALLING_PAUSED_COUNTRIES: 'none' }), false);
  assert.deepEqual([...aiCallingPausedCountries({ AI_CALLING_PAUSED_COUNTRIES: ' pk, ae ,x1' })], ['PK', 'AE']);
  const pk = toolCatalogFor('PK'), gr = toolCatalogFor('GR');
  assert.equal(pk.paused, true);
  assert.match(pk.paused_message, /coming soon/);
  assert.equal(gr.paused, false);
});
function toolCatalogFor(country) { return toolCatalog('USD', country, { env: {} }).find(t => t.key === 'calling'); }
