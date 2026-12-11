// Owner API for WhatsApp broadcasts (src/broadcasts.js). Admins of the business only; staff accounts
// (front desk) and other businesses get 403.
import express from 'express';
import { requireAuth } from './auth.js';
import { audit, rateLimit } from './security.js';
import { audienceCount, activeDays, validateBroadcast, createBroadcast, cancelBroadcast, listBroadcasts, broadcastDetail, LIMITS } from './broadcasts.js';

export function broadcastsRouter(pool) {
  const router = express.Router();
  const base = '/api/restaurants/:restaurantId/broadcasts';
  const adminOnly = async (req, res, next) => {
    const id = Number(req.params.restaurantId);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid restaurant' });
    try {
      if (req.user.platformRole !== 'super_admin') {
        const [rows] = await pool.execute('SELECT role FROM restaurant_members WHERE restaurant_id=? AND user_id=? LIMIT 1', [id, req.user.id]);
        if (rows[0]?.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
      }
      req.restaurantId = id;
      next();
    } catch { res.status(503).json({ error: 'Database unavailable' }); }
  };
  router.use(base, requireAuth, adminOnly); // prefix match: also covers /:broadcastId/...
  const bid = req => { const n = Number(req.params.broadcastId); return Number.isSafeInteger(n) && n > 0 ? n : null; };

  router.get(base, async (req, res) => {
    try {
      const days = activeDays(req.query.days);
      res.set('Cache-Control', 'no-store, private');
      res.json({ broadcasts: await listBroadcasts(pool, req.restaurantId), audience: { days, customers: await audienceCount(pool, req.restaurantId, days), max: LIMITS.maxRecipients } });
    } catch { res.status(503).json({ error: 'Broadcasts unavailable' }); }
  });
  router.post(base, rateLimit({ windowMs: 60 * 60 * 1000, max: 10, methods: ['POST'], name: 'wa-broadcast' }), async (req, res) => {
    const checked = validateBroadcast(req.body || {});
    if (checked.error) return res.status(400).json({ error: checked.error });
    try {
      const result = await createBroadcast(pool, req.restaurantId, req.user.id, checked.value);
      if (result.status === 201) {
        await audit(pool, { actorUserId: req.user.id, restaurantId: req.restaurantId, action: 'whatsapp.broadcast:' + result.body.id + ':' + checked.value.template.name });
        console.log('WhatsApp broadcast #' + result.body.id + ' queued for restaurant #' + req.restaurantId + ' (' + result.body.total + ' customers)');
      }
      res.status(result.status).json(result.body);
    } catch { res.status(503).json({ error: 'Broadcasts unavailable' }); }
  });
  router.get(base + '/:broadcastId', async (req, res) => {
    const id = bid(req);
    if (!id) return res.status(400).json({ error: 'Invalid broadcast' });
    try {
      const detail = await broadcastDetail(pool, req.restaurantId, id);
      if (!detail) return res.status(404).json({ error: 'Broadcast not found' });
      res.set('Cache-Control', 'no-store, private');
      res.json({ broadcast: detail });
    } catch { res.status(503).json({ error: 'Broadcasts unavailable' }); }
  });
  router.post(base + '/:broadcastId/cancel', async (req, res) => {
    const id = bid(req);
    if (!id) return res.status(400).json({ error: 'Invalid broadcast' });
    try {
      const result = await cancelBroadcast(pool, req.restaurantId, id);
      if (result.status === 200) await audit(pool, { actorUserId: req.user.id, restaurantId: req.restaurantId, action: 'whatsapp.broadcast_cancel:' + id });
      res.status(result.status).json(result.body);
    } catch { res.status(503).json({ error: 'Broadcasts unavailable' }); }
  });
  return router;
}
