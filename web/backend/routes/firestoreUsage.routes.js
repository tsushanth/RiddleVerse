import express from 'express';
import { requireAdminKey } from '../middleware/requireAdminKey.js';
import { gateway } from '../utils/firestoreGateway.js';

const router = express.Router();

/**
 * GET /api/admin/firestore-usage (x-admin-key): the breaker state, today's reads/writes/deletes against the free quota
 * (this machine, all machines, and Cloud Monitoring's figure for every client when it is fresh), the budget, and which
 * routes spend the most. Reads nothing from Firestore: it only reports counters this process and the Supabase table hold.
 */
router.get('/firestore-usage', requireAdminKey, (req, res) => {
    res.json({ success: true, ...gateway.snapshot(), monitor: req.app.locals.firestoreMonitor?.status?.() ?? { status: 'not started' } });
});

export default router;
