// Private test mode (owner's request, Dec 2026): the public Mar-Khoor website is unpublished, new
// plan purchases are paused, and only AI calling is tested (new numbers only in the countries the
// platform lists, e.g. GR). Everything is switched by server environment variables, so going live
// again needs no code change:
//   PUBLIC_SITE_ENABLED=1        show the public website again (unset = "coming soon" page)
//   PLANS_ENABLED=1              sell plans again (unset = paused; active plans keep working)
//   NUMBER_SALES_COUNTRIES=GR    new AI numbers only in these countries (comma list; unset = all)
//   AI_CALLING_TEST_RESTAURANT_IDS=12   test businesses that may get a confirmed local number
//                                without a paid plan (the owner still confirms the price)
// Not affected: owner dashboard login, super admin, APIs, provider webhooks, restaurant websites
// (/r/<slug> and their own domains), privacy/billing policy pages and the registration page.
import path from 'node:path';

export const sitePublic = (env = process.env) => env.PUBLIC_SITE_ENABLED === '1';
export const plansOpen = (env = process.env) => env.PLANS_ENABLED === '1';
export const PLANS_PAUSED_MESSAGE = 'Plans are paused while we test AI calling. Nothing can be bought right now; an active plan keeps working.';

/** null = every country; otherwise the set of two-letter codes where new numbers may be sold. */
export function numberSalesCountries(env = process.env) {
  const list = String(env.NUMBER_SALES_COUNTRIES || '').split(',').map(code => code.trim().toUpperCase()).filter(code => /^[A-Z]{2}$/.test(code));
  return list.length ? new Set(list) : null;
}
export function numberSalesAllowedIn(country, env = process.env) {
  const allowed = numberSalesCountries(env);
  return !allowed || allowed.has(String(country || '').toUpperCase());
}

export function testRestaurantIds(env = process.env) {
  return new Set(String(env.AI_CALLING_TEST_RESTAURANT_IDS || '').split(',').map(id => Number(id.trim())).filter(id => Number.isSafeInteger(id) && id > 0));
}
export const isTestRestaurant = (restaurantId, env = process.env) => testRestaurantIds(env).has(Number(restaurantId));

// Marketing pages that are hidden while the site is private. Assets (css/js/images) stay served.
export const MARKETING_PAGES = new Set(['/', '/index.html', '/landing-v2.html', '/about', '/about.html', '/contact', '/contact.html',
  '/build-plan', '/build-plan.html']);

export const COMING_SOON_HTML = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Mar-Khoor</title>
<style>:root{color-scheme:light dark}body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.5 system-ui,sans-serif;background:#faf8f5;color:#1d1b18;padding:16px;box-sizing:border-box}
@media (prefers-color-scheme:dark){body{background:#151412;color:#f1ede6}a{color:#f0a36b}}main{max-width:28rem;text-align:center}h1{font-size:1.6rem;margin:0 0 .5rem}a{color:#b5531c}</style></head>
<body><main><h1>Mar-Khoor is coming soon</h1><p>We are testing our AI receptionist. The website opens again shortly.</p>
<p><a href="/restaurant.html">Business login</a></p></main></body></html>`;

/** Express middleware: mount after custom-domain routing and before express.static. */
export function privateSite({ env = process.env } = {}) {
  return (req, res, next) => {
    if (sitePublic(env) || (req.method !== 'GET' && req.method !== 'HEAD')) return next();
    const page = path.posix.normalize(req.path);
    if (page === '/robots.txt') {
      res.set('Cache-Control', 'no-cache');
      return res.type('text/plain').send('User-agent: *\nDisallow: /\n');
    }
    if (page === '/sitemap.xml') return res.status(404).type('text/plain').send('Not found');
    if (page === '/register' || page === '/register.html') res.set('X-Robots-Tag', 'noindex, nofollow');
    if (!MARKETING_PAGES.has(page)) return next();
    res.set({ 'Cache-Control': 'no-cache', 'X-Robots-Tag': 'noindex, nofollow' });
    return res.type('html').send(COMING_SOON_HTML);
  };
}

/** Express middleware for plan purchase routes: 409 while paused (super admin may still act). */
export function plansGate({ env = process.env, allowSuperAdmin = false } = {}) {
  return (req, res, next) => {
    if (plansOpen(env)) return next();
    if (allowSuperAdmin && req.user?.platformRole === 'super_admin') return next();
    return res.status(409).json({ error: PLANS_PAUSED_MESSAGE, code: 'plans_paused' });
  };
}
