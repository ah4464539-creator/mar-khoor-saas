// Coming-soon mode for the main website (owner's request, Dec 2026): until testing is done the
// mar-khoor.com homepage shows the features with a "Coming soon" notice, and the sign-up and pricing
// pages are not offered to the public. Everything else keeps working for testing: super-admin,
// business sign-in, each business's own site and custom domain, the API, and every webhook.
//   SITE_LAUNCHED=1                 go live: full homepage, registration and pricing again
//   COMING_SOON_PREVIEW_KEY=secret  optional: opening /?preview=secret shows the full site in that
//                                   browser (for testers); unset = no preview
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';

export const comingSoon = (env = process.env) => env.SITE_LAUNCHED !== '1';

const PREVIEW_COOKIE = 'mk_preview';
const HIDDEN_PAGES = ['/register', '/register.html', '/build-plan', '/build-plan.html'];

const STYLE = `<style id="coming-soon-style">
.acts,#plans,#one-tool,#about,nav a[href="#plans"],.row a[href="#coming-soon"],.ox-card .go,a#compare-pricing{display:none!important}
.ox-card{cursor:default}
.cs-banner{position:relative;z-index:5;margin:96px auto 0;max-width:760px;padding:20px 24px;border-radius:18px;text-align:center;background:linear-gradient(135deg,#0e1620,#1d3b33);color:#fff;box-shadow:0 18px 40px rgba(14,22,32,.18)}
.cs-banner b{display:inline-block;margin-bottom:6px;padding:4px 12px;border-radius:999px;background:#f2b84b;color:#0e1620;font-size:13px;letter-spacing:.06em;text-transform:uppercase}
.cs-banner h2{margin:6px 0 4px;font-size:clamp(22px,3vw,30px);color:#fff}
.cs-banner p{margin:0;opacity:.85}
@media (max-width:640px){.cs-banner{margin:84px 14px 0}}
</style>`;

const BANNER = `<div class="cs-banner" id="coming-soon" role="status"><b>Coming soon</b><h2>Mar-Khoor is launching soon</h2><p>We are testing with our first businesses now. Here is what the AI front desk will do for you.</p></div>`;

/** The homepage as the public sees it in coming-soon mode: features only, no sign-up or pricing. */
export function comingSoonHomepage(html) {
  return html
    .replace(/href="\/register\.html[^"]*"/g, 'href="#coming-soon"')
    .replace(/href="\/build-plan\.html[^"]*"/g, 'href="#coming-soon"')
    .replace('</head>', `${STYLE}\n</head>`)
    .replace('<main>', `<main>\n${BANNER}`);
}

function readCookie(req, name) {
  const match = String(req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

export function comingSoonRouter(publicDirectory, env = process.env) {
  const router = express.Router();
  const indexFile = path.resolve(publicDirectory, 'index.html');
  let cached = null;
  const homepage = () => {
    const stat = fs.statSync(indexFile);
    if (!cached || cached.mtimeMs !== stat.mtimeMs) cached = { mtimeMs: stat.mtimeMs, html: comingSoonHomepage(fs.readFileSync(indexFile, 'utf8')) };
    return cached.html;
  };

  // Hostinger serves .html files straight from public/ without reaching this app, so the sign-up and
  // pricing pages also ask here (public/coming-soon-guard.js) and send visitors home while this is on.
  router.get('/api/public/site-status', (req, res) => {
    const key = env.COMING_SOON_PREVIEW_KEY;
    const preview = Boolean(key) && readCookie(req, PREVIEW_COOKIE) === key;
    res.set('Cache-Control', 'no-store');
    res.json({ comingSoon: comingSoon(env) && !preview });
  });

  router.use((req, res, next) => {
    if (!comingSoon(env) || (req.method !== 'GET' && req.method !== 'HEAD')) return next();
    const key = env.COMING_SOON_PREVIEW_KEY;
    if (key && req.query.preview === key) {
      res.cookie(PREVIEW_COOKIE, key, { httpOnly: true, secure: req.secure, sameSite: 'lax', maxAge: 30 * 24 * 3600 * 1000 });
      return next();
    }
    if (key && readCookie(req, PREVIEW_COOKIE) === key) return next();
    if (HIDDEN_PAGES.includes(req.path)) return res.redirect(302, '/#coming-soon');
    if (req.path === '/' || req.path === '/index.html') {
      res.set('Cache-Control', 'no-cache');
      return res.type('html').send(homepage());
    }
    next();
  });
  return router;
}
