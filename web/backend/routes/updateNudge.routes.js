// Mounted only when UPDATE_NUDGE_ENABLED=true (server.js), before the global body parser (the webhook needs the raw body).
//   GET  /go/:token            tracked update link, redirects to Google Play
//   GET  /unsubscribe/:token   confirm page      POST /unsubscribe/:token   unsubscribe (also the one-click request)
//   POST /webhook              provider bounce, complaint and delivery events
import express from 'express';
import rateLimit from 'express-rate-limit';
import { rateLimitKey } from '../services/clientAddress.js';
import { createHandlers } from '../services/updateNudge/handlers.js';

export function createUpdateNudgeRouter({ db, keys, config, report }) {
    const h = createHandlers({ db, keys, config, report });
    const router = express.Router();
    const limit = rateLimit({ keyGenerator: rateLimitKey, windowMs: 60_000, max: 120, standardHeaders: false, legacyHeaders: false, validate: false });
    const safe = (fn) => (req, res) => fn(req, res).catch((err) => { report?.('update_nudge_route', err, {}); if (!res.headersSent) res.status(500).send('error'); });
    router.get('/go/:token', limit, safe(h.click));
    router.get('/unsubscribe/:token', limit, safe(h.unsubscribePage));
    router.post('/unsubscribe/:token', limit, express.urlencoded({ extended: false, limit: '4kb' }), safe(h.unsubscribeAction));
    router.post('/webhook', express.raw({ type: '*/*', limit: '256kb' }), safe(h.webhook));
    return router;
}
