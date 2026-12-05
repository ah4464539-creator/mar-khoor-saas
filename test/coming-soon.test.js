import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { comingSoon, comingSoonHomepage, comingSoonRouter } from '../src/coming-soon.js';

const publicDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');

async function serve(app, fn) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  try { return await fn('http://127.0.0.1:' + server.address().port); } finally { await new Promise(r => server.close(r)); }
}

function appWith(env) {
  const app = express();
  app.use(comingSoonRouter(publicDirectory, env));
  app.use(express.static(publicDirectory));
  app.get('/super-admin', (_req, res) => res.send('admin'));
  return app;
}

test('coming soon is on until SITE_LAUNCHED=1', () => {
  assert.equal(comingSoon({}), true);
  assert.equal(comingSoon({ SITE_LAUNCHED: '0' }), true);
  assert.equal(comingSoon({ SITE_LAUNCHED: '1' }), false);
});

test('homepage keeps the features but drops sign-up and pricing links', () => {
  const html = comingSoonHomepage('<html><head></head><body><main><a href="/register.html?type=clinic" class="ox-card">Clinics</a><a href="/build-plan.html">x</a></main></body></html>');
  assert.match(html, /Coming soon/);
  assert.match(html, /Clinics/);
  assert.doesNotMatch(html, /register\.html|build-plan\.html/);
});

test('public sees coming soon; sign-up redirects; admin and other pages still work', async () => {
  await serve(appWith({}), async base => {
    const home = await (await fetch(base + '/')).text();
    assert.match(home, /Mar-Khoor is launching soon/);
    assert.match(home, /Restaurants &amp; cafes/);
    assert.doesNotMatch(home, /href="\/register\.html/);
    const reg = await fetch(base + '/register.html', { redirect: 'manual' });
    assert.equal(reg.status, 302);
    assert.equal(reg.headers.get('location'), '/#coming-soon');
    assert.equal((await fetch(base + '/super-admin')).status, 200);
    assert.equal((await fetch(base + '/restaurant.html')).status, 200);
  });
});

test('SITE_LAUNCHED=1 serves the full site', async () => {
  await serve(appWith({ SITE_LAUNCHED: '1' }), async base => {
    const home = await (await fetch(base + '/')).text();
    assert.doesNotMatch(home, /launching soon/);
    assert.equal((await fetch(base + '/register.html', { redirect: 'manual' })).status, 200);
  });
});

test('preview key shows the full site in that browser', async () => {
  await serve(appWith({ COMING_SOON_PREVIEW_KEY: 'k1' }), async base => {
    const first = await fetch(base + '/?preview=k1');
    assert.doesNotMatch(await first.text(), /launching soon/);
    const cookie = first.headers.get('set-cookie').split(';')[0];
    assert.equal((await fetch(base + '/register.html', { redirect: 'manual', headers: { cookie } })).status, 200);
    assert.equal((await fetch(base + '/register.html', { redirect: 'manual', headers: { cookie: 'mk_preview=wrong' } })).status, 302);
  });
});

test('site-status tells static pages whether to send visitors home', async () => {
  await serve(appWith({ COMING_SOON_PREVIEW_KEY: 'k1' }), async base => {
    assert.deepEqual(await (await fetch(base + '/api/public/site-status')).json(), { comingSoon: true });
    assert.deepEqual(await (await fetch(base + '/api/public/site-status', { headers: { cookie: 'mk_preview=k1' } })).json(), { comingSoon: false });
  });
  await serve(appWith({ SITE_LAUNCHED: '1' }), async base => {
    assert.deepEqual(await (await fetch(base + '/api/public/site-status')).json(), { comingSoon: false });
  });
});

test('sign-up and pricing pages load the guard', async () => {
  const fs = await import('node:fs');
  for (const page of ['register.html', 'build-plan.html']) {
    assert.match(fs.readFileSync(path.resolve(publicDirectory, page), 'utf8'), /coming-soon-guard\.js/);
  }
});
