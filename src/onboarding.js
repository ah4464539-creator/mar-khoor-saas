// Restaurant onboarding API: plan choice, usage, and the setup box.
import express from 'express';
import { requireAuth } from './auth.js';
import { audit } from './security.js';
import { planCatalog, chooseSubscription, getSubscription, getUsage } from './subscriptions.js';
import { getIntegrations, saveSetup, finishSetup } from './setup-integrations.js';
import { assignRegistrationNumber } from './registration-voice.js';
import { getUsdRates, FX_ATTRIBUTION } from './fx-rates.js';
import { voiceUsageEntry } from './voice-limits.js';
import { defaultCurrency } from './registration-core.js';
import { localNumberDeps, getLocalNumber, quoteLocalNumber, uploadLocalNumberDocument, confirmLocalNumber } from './local-numbers.js';
import { provisionSubscriptionNumber } from './voice-autoprovision.js';
import { plansOpen, plansGate, PLANS_PAUSED_MESSAGE } from './launch-mode.js';

export function onboardingRouter(pool, { assignVoiceNumber = assignRegistrationNumber, loadRates = getUsdRates, localDeps = () => ({ ...localNumberDeps(), loadRates, provision: provisionSubscriptionNumber }) } = {}) {
 const router = express.Router();
 // Restaurant admins (or the super admin) only; every query below is scoped by req.restaurantId.
 const restaurantAdmin = async (req, res, next) => {
  const id = Number(req.params.restaurantId);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid restaurant' });
  try {
   if (req.user.platformRole !== 'super_admin') {
    const [rows] = await pool.execute("SELECT role FROM restaurant_members WHERE restaurant_id=? AND user_id=? AND role='admin' LIMIT 1", [id, req.user.id]);
    if (!rows.length) return res.status(403).json({ error: 'Forbidden' });
   }
   req.restaurantId = id;
   next();
  } catch { res.status(503).json({ error: 'Database unavailable' }); }
 };
 const base = '/restaurants/:restaurantId';

 // Public price list for the "Build your plan" page: same catalog the dashboard uses, shown in the
 // currency a restaurant from that country would be billed in.
 router.get('/public/plans', async (req, res) => {
  if (!plansOpen()) return res.json({ country: null, plans: [], paused: true, message: PLANS_PAUSED_MESSAGE, exchange: null });
  const country = typeof req.query?.country === 'string' && /^[A-Z]{2}$/.test(req.query.country) ? req.query.country : null;
  const currency = country ? defaultCurrency(country) : 'USD';
  try {
   const fx = await loadRates();
   res.set('Cache-Control', 'public, max-age=900');
   res.json({ country, plans: planCatalog(currency, { fx }),
    exchange: fx ? { source: fx.source, as_of: fx.asOf, attribution: fx.source === 'exchangerate-api' ? FX_ATTRIBUTION : null } : null });
  } catch { res.status(503).json({ error: 'Plans unavailable' }); }
 });

 router.get(base + '/subscription', requireAuth, restaurantAdmin, async (req, res) => {
  try {
   const [restaurants] = await pool.execute('SELECT currency FROM restaurants WHERE id=? LIMIT 1', [req.restaurantId]);
   if (!restaurants.length) return res.status(404).json({ error: 'Restaurant not found' });
   const fx = await loadRates();
   res.json({ plans: planCatalog(restaurants[0].currency, { fx }), subscription: await getSubscription(pool, req.restaurantId),
    plans_paused: !plansOpen(), plans_message: plansOpen() ? null : PLANS_PAUSED_MESSAGE,
    exchange: fx ? { source: fx.source, as_of: fx.asOf, attribution: fx.source === 'exchangerate-api' ? FX_ATTRIBUTION : null } : null });
  } catch { res.status(503).json({ error: 'Plans unavailable' }); }
 });
 router.put(base + '/subscription', requireAuth, restaurantAdmin, plansGate({ allowSuperAdmin: true }), async (req, res) => {
  const result = await chooseSubscription(pool, req.restaurantId, req.body, { fx: await loadRates() });
  if (result.status === 200) await audit(pool, { actorUserId: req.user.id, restaurantId: req.restaurantId, action: 'subscription.choose:' + req.body.plan + ':' + req.body.billing_cycle });
  res.status(result.status).json(result.body);
 });
 router.get(base + '/usage', requireAuth, restaurantAdmin, async (req, res) => {
  try {
   const data = await getUsage(pool, req.restaurantId);
   const voice = await voiceUsageEntry(pool, req.restaurantId, data.subscription);
   if (voice) data.usage.push(voice); // website live voice has its own limit, separate from phone-call minutes
   res.json(data);
  }
  catch { res.status(503).json({ error: 'Usage unavailable' }); }
 });

 router.get(base + '/integrations', requireAuth, restaurantAdmin, async (req, res) => {
  try { res.json({ integrations: await getIntegrations(pool, req.restaurantId) }); }
  catch { res.status(503).json({ error: 'Setup unavailable' }); }
 });
 router.put(base + '/integrations', requireAuth, restaurantAdmin, async (req, res) => {
  const result = await saveSetup(pool, req.restaurantId, req.body);
  res.status(result.status).json(result.body);
 });
 router.post(base + '/integrations/finish', requireAuth, restaurantAdmin, async (req, res) => {
  const result = await finishSetup(pool, req.restaurantId, { assignVoiceNumber, baseUrl: process.env.PUBLIC_BASE_URL });
  if (result.status === 200) await audit(pool, { actorUserId: req.user.id, restaurantId: req.restaurantId, action: 'setup.finish' });
  res.status(result.status).json(result.body);
 });

 // AI Caller local number (Forward my calls): quote in the restaurant's own country, required
 // documents, and the owner's price confirmation. Nothing is bought without that confirmation.
 router.get(base + '/local-number', requireAuth, restaurantAdmin, async (req, res) => {
  const result = await getLocalNumber(pool, req.restaurantId);
  res.status(result.status).json(result.body);
 });
 router.post(base + '/local-number/quote', requireAuth, restaurantAdmin, async (req, res) => {
  const result = await quoteLocalNumber(pool, req.restaurantId, localDeps());
  res.status(result.status).json(result.body);
 });
 router.post(base + '/local-number/document', requireAuth, restaurantAdmin, async (req, res) => {
  const result = await uploadLocalNumberDocument(pool, req.restaurantId, req.body, localDeps());
  if (result.status === 200) await audit(pool, { actorUserId: req.user.id, restaurantId: req.restaurantId, action: 'local_number.document' });
  res.status(result.status).json(result.body);
 });
 router.post(base + '/local-number/confirm', requireAuth, restaurantAdmin, async (req, res) => {
  const result = await confirmLocalNumber(pool, req.restaurantId, req.body, localDeps(), req.user.id);
  if (result.status === 200) await audit(pool, { actorUserId: req.user.id, restaurantId: req.restaurantId, action: 'local_number.confirm_price:' + String(req.body.currency).replace(/[^A-Z]/g, '').slice(0, 3) + ':' + (Number(req.body.monthly_minor) || 0) });
  res.status(result.status).json(result.body);
 });
 return router;
}
