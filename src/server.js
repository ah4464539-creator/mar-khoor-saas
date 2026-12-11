import { conciergeRouter } from './concierge.js';
import { customerAccountRouter } from './customer-account-routes.js';
import { businessDirectoryRouter } from './business-directory.js';
import 'dotenv/config';
import { quotePlan } from './plan-quote.js';
import { publicAssistantRouter } from './public-assistant.js';
import { publicContactRouter } from './public-contact.js';
import express from 'express';
import mysql from 'mysql2/promise';
import { authRouter, useSessionStore } from './auth.js';
import { passwordResetRouter } from './password-reset.js';
import { createDbSessionStore } from './sessions.js';
import { apiRouter } from './api.js';
import { operationsRouter } from './operations.js';
import { checkoutRouter } from './checkout.js';
import { onboardingRouter } from './onboarding.js';
import { integrationRouter } from './integrations.js';
import { registrationRouter } from './registration.js';
import { plansRouter } from './plans.js';
import { startWhatsAppAIWorker } from './whatsapp-ai-worker.js';
import { retryPendingSubscriptionNumbers } from './voice-autoprovision.js';
import { refreshRequirementStatuses } from './local-numbers.js';
import { sitesRouter } from './sites.js';
import { widgetRouter } from './widget.js';
import { billingRouter, billingWebhookRouter } from './billing.js';
import { paymentsRouter, paymentsWebhookRouter } from './payments/routes.js';
import { i18nRouter } from './i18n.js';
import { ensureFemaleVoices, ensureSpeechRules } from './vapi-voice.js';
import { ensureNoiseFilter } from './noise-filter.js';
import { ensureLanguageRule } from './language-rule.js';
import { ensureTestBusinesses } from './test-businesses.js';
import { callingDiagnostics } from './whatsapp-calling.js';
import { mediaRouter } from './media.js';
import { menuImportRouter } from './menu-import-routes.js';
import { customDomainRouting, domainsRouter } from './domains.js';
import { comingSoonRouter } from './coming-soon.js';
import { integrationHealthRouter } from './integration-health.js';
import { createHostingerClient, hostingerConfig } from './hostinger-client.js';
import { startDomainWorker } from './domain-automation.js';
const hostinger = createHostingerClient(hostingerConfig());
import { numbersRouter } from './numbers.js';
import { bookingsRouter } from './bookings-routes.js';
import { startReminderWorker } from './booking-reminders.js';
import { loadCatalog } from './plan-orders.js';
import { voiceToolsRouter } from './voice-tools.js';
import { vapiToolAdapterRouter } from './vapi-adapter.js';
import { parseTrustProxy, securityHeaders, rateLimit, jsonErrorHandler, jsonGuard } from './security.js';
import { log, requestId, requestLog, installProcessHandlers, workerHealth } from './observability.js';
import { startRetentionWorker } from './retention.js';
import { privacyRouter } from './privacy.js';
import { ownLineRouter } from './own-line-routes.js';
import { broadcastsRouter } from './broadcasts-routes.js';
import { startBroadcastWorker } from './broadcasts.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', parseTrustProxy(process.env.TRUST_PROXY));
app.use(requestId);
app.use(securityHeaders);
app.use(requestLog());
installProcessHandlers();
const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit: 10,
});
useSessionStore(createDbSessionStore(pool));
// Provider webhooks are signed; this per-IP ceiling only stops floods (Meta and Stripe retry on 429).
app.use(['/integrations', '/webhooks'], rateLimit({ windowMs: 60 * 1000, max: 1200, name: 'webhooks' }));
app.use('/integrations', integrationRouter(pool));
app.use(billingWebhookRouter(pool)); // raw body for Stripe signatures, before express.json
app.use(paymentsWebhookRouter(pool)); // customer order payments (Stripe Connect), raw body too
app.use('/auth/password', rateLimit({ windowMs: 15 * 60 * 1000, max: 10, methods: ['POST'], name: 'password-reset' }));
app.use(['/auth/login', '/auth/platform-login'], rateLimit({ windowMs: 15 * 60 * 1000, max: 30, methods: ['POST'], name: 'login' }));
app.use('/api/public', rateLimit({ windowMs: 60 * 1000, max: 120, name: 'public' }));
app.use('/api/public/assistant/chat', rateLimit({ windowMs: 10 * 60 * 1000, max: 12, methods: ['POST'], name: 'public-assistant' }));
app.use('/api/public/contact', rateLimit({ windowMs: 60 * 60 * 1000, max: 5, methods: ['POST'], name: 'public-contact' }));
app.use('/api/public/restaurants/:slug/orders', rateLimit({ windowMs: 10 * 60 * 1000, max: 20, methods: ['POST'], name: 'orders' }));
app.use('/api/restaurants/:restaurantId/site/generate', rateLimit({ windowMs: 60 * 60 * 1000, max: 10, methods: ['POST'], name: 'site-generate' }));
app.use('/api', rateLimit({ windowMs: 10 * 60 * 1000, max: 1500, name: 'api' }));
app.use(express.json({ limit: '1mb' }));
app.use(jsonGuard);
// Verified restaurant domains (e.g. myrestaurant.pk) show that restaurant's website at "/".
app.use(customDomainRouting(pool));
const publicDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');
// Android app links (Trusted Web Activity): express.static skips dot-folders, so serve this one explicitly.
app.use('/.well-known', express.static(path.resolve(publicDirectory, '.well-known'), { maxAge: '1h' }));
// Customer app home (Android app start page and "Add to Home Screen"): /app serves public/app.html.
// Customer app chats (messenger with every business's AI and the Mar-Khoor Assistant).
app.get('/messages', (_req, res) => {
  res.set('Cache-Control', 'no-cache');
  res.sendFile(path.resolve(publicDirectory, 'messages.html'));
});
app.get(['/app', '/businesses'], (_req, res) => {
  res.set('Cache-Control', 'no-cache');
  res.sendFile(path.resolve(publicDirectory, 'app.html'));
});
app.get('/super-admin', (_req, res) => {
  res.set('X-Robots-Tag', 'noindex, nofollow');
  res.sendFile(path.resolve(publicDirectory, '../src/views/super-admin.html'), { cacheControl: false });
});
// Coming-soon mode (until SITE_LAUNCHED=1): homepage shows features only; sign-up and pricing pages are hidden.
app.use(comingSoonRouter(publicDirectory));
// Browsers must re-check pages, scripts and styles on every visit (cheap 304 via ETag), so a
// deploy is seen immediately instead of an old cached copy running against the new API.
app.use(express.static(publicDirectory, {
  setHeaders(res, file) {
    if (/\.(html|js|css)$/.test(file)) res.setHeader('Cache-Control', 'no-cache');
  },
}));
// Baseline for every dynamic route (public pages, assistants, APIs); static files above are not counted.
app.use(rateLimit({ windowMs: 60 * 1000, max: 600, name: 'baseline' }));
app.post('/api/public/plan-quote', async (req, res) => {
  try {
    res.json(quotePlan(req.body, await loadCatalog(pool)));
  } catch (error) {
    if (error instanceof TypeError) return res.status(400).json({ error: error.message });
    res.status(503).json({ error: 'Quote unavailable' });
  }
});
app.use(i18nRouter(pool));
app.use('/api', publicAssistantRouter());
app.use('/api', publicContactRouter());
app.use('/auth', authRouter(pool));
app.use('/auth', passwordResetRouter(pool));
app.use('/auth', registrationRouter(pool));
app.use('/api', apiRouter(pool));
app.use('/api', operationsRouter(pool));
app.use('/api', checkoutRouter(pool));
app.use('/api', onboardingRouter(pool));
app.use('/api', plansRouter(pool));
app.use('/api', numbersRouter(pool));
app.use(mediaRouter(pool));
app.use(menuImportRouter(pool));
app.use(domainsRouter(pool, { client: hostinger }));
app.use(integrationHealthRouter(pool));
app.use(bookingsRouter(pool));
app.use(widgetRouter(pool));
app.use(billingRouter(pool));
app.use(paymentsRouter(pool));
app.use(sitesRouter(pool));
app.use(businessDirectoryRouter(pool));
app.use(customerAccountRouter(pool));
app.use(conciergeRouter(pool));
app.use(privacyRouter(pool));
app.use(ownLineRouter(pool));
app.use(broadcastsRouter(pool));
app.use('/voice-tools', voiceToolsRouter(pool));
app.use('/integrations/vapi', vapiToolAdapterRouter(pool));
app.get('/health', (_req, res) => res.json({ status: 'ok', service: 'mar-khoor-api', release: process.env.APP_RELEASE || null, uptime_seconds: Math.round(process.uptime()) }));
// Background workers (WhatsApp AI, reminders, domains, retention): 503 when one is failing or stale.
app.get('/health/workers', (_req, res) => {
  const health = workerHealth();
  res.set('Cache-Control', 'no-store').status(health.status === 'ok' ? 200 : 503).json(health);
});
app.get('/health/database', async (_req, res) => {
  try { await pool.query('SELECT 1'); res.json({ status: 'ok', database: 'connected' }); }
  catch (error) {
    const code = /^[A-Z][A-Z0-9_]{1,63}$/.test(error?.code ?? '') ? error.code : 'UNKNOWN';
    log.warn('db_health_failed', { code });
    res.status(503).json({ status: 'unavailable', database: 'disconnected' });
  }
});
app.use(jsonErrorHandler);
const port = Number(process.env.PORT || 3001);
app.listen(port, () => {
  // Plain startup line kept as before (people and hPanel log views look for it); the JSON line is for log tools.
  console.log(`Mar-Khoor API listening on ${port}`);
  log.info('server_started', { port, release: process.env.APP_RELEASE || null });
  startWhatsAppAIWorker(pool);
  startReminderWorker(pool);
  startRetentionWorker(pool);
  startBroadcastWorker(pool);
  ensureFemaleVoices(pool).then(result => console.log('AI Caller voice:', JSON.stringify(result))).catch(error => console.warn('AI Caller voice update skipped:', error.message))
   .then(() => ensureSpeechRules(pool)).then(result => console.log('AI Caller speech rules:', JSON.stringify(result))).catch(error => console.warn('AI Caller speech rules skipped:', error.message))
   .then(() => ensureNoiseFilter(pool)).then(result => console.log('AI Caller noise filter:', JSON.stringify(result))).catch(error => console.warn('AI Caller noise filter skipped:', error.message))
   .then(() => ensureLanguageRule(pool)).then(result => console.log('AI Caller language rule:', JSON.stringify(result))).catch(error => console.warn('AI Caller language rule skipped:', error.message));
  ensureTestBusinesses(pool).then(result => console.log('Test businesses:', JSON.stringify(result))).catch(error => console.warn('Test businesses skipped:', error.message));
  startDomainWorker(pool, hostinger);
  // WhatsApp calling pilot: log what Vapi saw (at start, then every 5 minutes while a pilot is on).
  let lastCallingLog = '';
  const logCalling = () => callingDiagnostics(pool).then(report => {
    const text = JSON.stringify(report);
    if (report.length && text !== lastCallingLog) console.log('WhatsApp calling check:', text);
    lastCallingLog = text;
  }).catch(() => {});
  setTimeout(logCalling, 5000).unref();
  setInterval(logCalling, 5 * 60 * 1000).unref();
  // Finish AI Caller numbers that were waiting on the phone company (every 15 minutes; never buys).
  const voiceRetry = setInterval(() => {
    retryPendingSubscriptionNumbers(pool)
      .then(outcomes => { if (outcomes.length) console.log(JSON.stringify({ event: 'voice_number_retry', checked: outcomes.length, active: outcomes.filter(o => o.status === 'active').length })); })
      .catch(() => {});
    // Local-number documents: pending review -> active / declined (read-only, never buys).
    refreshRequirementStatuses(pool).catch(() => {});
  }, 15 * 60 * 1000);
  voiceRetry.unref();
});
