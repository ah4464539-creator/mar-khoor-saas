import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { privateSite, plansGate, numberSalesAllowedIn, numberSalesCountries, testRestaurantIds, isTestRestaurant, PLANS_PAUSED_MESSAGE } from '../src/launch-mode.js';
import { onboardingRouter } from '../src/onboarding.js';

async function serve(app, fn) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  try { return await fn('http://127.0.0.1:' + server.address().port); } finally { await new Promise(r => server.close(r)); }
}
function siteApp(env) {
  const app = express();
  app.use(privateSite({ env }));
  app.use((req, res) => res.type('text').send('passed:' + req.path));
  return app;
}

test('private site: marketing pages show "coming soon" and are not indexed', async () => {
  await serve(siteApp({}), async base => {
    for (const page of ['/', '/index.html', '/landing-v2.html', '/about.html', '/contact.html', '/build-plan.html', '/about', '/./index.html']) {
      const r = await fetch(base + page);
      assert.equal(r.status, 200, page);
      assert.equal(r.headers.get('x-robots-tag'), 'noindex, nofollow', page);
      assert.match(await r.text(), /coming soon/, page);
    }
    const robots = await fetch(base + '/robots.txt');
    assert.equal(await robots.text(), 'User-agent: *\nDisallow: /\n');
    assert.equal((await fetch(base + '/sitemap.xml')).status, 404);
  });
});

test('private site: dashboard, super admin, APIs, webhooks, restaurant sites and policies keep working', async () => {
  await serve(siteApp({}), async base => {
    for (const page of ['/restaurant.html', '/super-admin', '/api/public/plans', '/integrations/webhooks/whatsapp', '/r/urban-cafe', '/privacy.html', '/billing-policy.html', '/health', '/landing.css', '/register.html']) {
      assert.equal(await (await fetch(base + page)).text(), 'passed:' + page, page);
    }
    const register = await fetch(base + '/register.html');
    assert.equal(register.headers.get('x-robots-tag'), 'noindex, nofollow');
    assert.equal(await (await fetch(base + '/', { method: 'POST' })).text(), 'passed:/');
  });
});

test('PUBLIC_SITE_ENABLED=1 publishes the website again', async () => {
  await serve(siteApp({ PUBLIC_SITE_ENABLED: '1' }), async base => {
    assert.equal(await (await fetch(base + '/')).text(), 'passed:/');
    assert.equal(await (await fetch(base + '/robots.txt')).text(), 'passed:/robots.txt');
  });
});

test('plans gate: paused by default, open with PLANS_ENABLED=1, super admin only where allowed', () => {
  const run = (gate, user) => { let code = null, nextCalled = false; gate({ user }, { status: c => { code = c; return { json: () => {} }; } }, () => { nextCalled = true; }); return nextCalled ? 'next' : code; };
  assert.equal(run(plansGate({ env: {} }), { platformRole: 'user' }), 409);
  assert.equal(run(plansGate({ env: {} }), { platformRole: 'super_admin' }), 409);
  assert.equal(run(plansGate({ env: {}, allowSuperAdmin: true }), { platformRole: 'super_admin' }), 'next');
  assert.equal(run(plansGate({ env: { PLANS_ENABLED: '1' } }), { platformRole: 'user' }), 'next');
});

test('number sales countries and test businesses come from the environment', () => {
  assert.equal(numberSalesCountries({}), null);
  assert.equal(numberSalesAllowedIn('PK', {}), true);
  const env = { NUMBER_SALES_COUNTRIES: ' gr , xx1, ' };
  assert.deepEqual([...numberSalesCountries(env)], ['GR']);
  assert.equal(numberSalesAllowedIn('GR', env), true);
  assert.equal(numberSalesAllowedIn('US', env), false);
  assert.deepEqual([...testRestaurantIds({ AI_CALLING_TEST_RESTAURANT_IDS: '12, x, 0, 15' })], [12, 15]);
  assert.equal(isTestRestaurant(12, { AI_CALLING_TEST_RESTAURANT_IDS: '12' }), true);
  assert.equal(isTestRestaurant(4, { AI_CALLING_TEST_RESTAURANT_IDS: '12' }), false);
});

test('public price list is empty while plans are paused', async () => {
  const old = process.env.PLANS_ENABLED;
  delete process.env.PLANS_ENABLED;
  try {
    const app = express(); app.use('/api', onboardingRouter({ execute: async () => [[]] }, { loadRates: async () => null }));
    await serve(app, async base => {
      const body = await (await fetch(base + '/api/public/plans?country=GR')).json();
      assert.deepEqual(body.plans, []);
      assert.equal(body.paused, true);
      assert.equal(body.message, PLANS_PAUSED_MESSAGE);
    });
  } finally { if (old !== undefined) process.env.PLANS_ENABLED = old; }
});
