// POST /api/push-campaign/tick     one idempotent tick of the staged push campaign (body { dryRun: true } = counts only,
//                                  body { task: 'validate' } = ask FCM, validate-only, which old tokens are dead; counts only
//                                  unless PUSH_TOKEN_VALIDATE_ENABLED=true and the body says deactivate: true)
//                                  body { task: 'resolve_stale' } = count the send-log rows left pending for hours (a crashed tick or a failed
//                                  result write); with confirm: true and PUSH_CAMPAIGN_ENABLED=true it sets exactly those to 'unconfirmed'
// GET  /api/push-campaign/outcomes per-arm outcome rows (?campaign=<id>)
// Called by an external scheduler, so no machine has to be awake on a schedule: the request itself wakes one. Closed unless
// the request carries PUSH_CAMPAIGN_TICK_SECRET (header below); an unset secret closes it for everyone.
import express from 'express';
import rateLimit from 'express-rate-limit';
import { rateLimitKey } from '../services/clientAddress.js';
import { isAdminKey } from '../middleware/adminKey.js';
import { reportFailure } from '../utils/failureReporter.js';
import { campaignConfig, runTick, dryRun, validateTokens, resolveStalePending, staleReport, STALE_PENDING_HOURS } from '../services/pushCampaign.js';

export const TICK_SECRET_HEADER = 'x-push-campaign-secret';
const flag = (v) => ['true', '1'].includes(String(v || '').trim().toLowerCase());

export function createPushCampaignRouter({
    db, messaging, env = process.env, now = () => new Date(), report = reportFailure, log = console.log,
} = {}) {
    const router = express.Router();
    const opts = { keyGenerator: rateLimitKey, windowMs: 60_000, max: 30, standardHeaders: true, legacyHeaders: false, message: { error: 'rate_limited' } };
    const limiter = rateLimit(opts); // requests that carry the secret
    const failLimiter = rateLimit(opts); // requests that do not: guessing the secret stays throttled per client
    const allowed = (req) => isAdminKey(req.headers[TICK_SECRET_HEADER], env.PUSH_CAMPAIGN_TICK_SECRET);
    // The secret is checked first, so callers without it can never use up the scheduler's allowance.
    const guard = (req, res, next) => (allowed(req) ? next() : failLimiter(req, res, () => res.status(401).json({ error: 'Unauthorized' })));

    router.post('/tick', guard, limiter, async (req, res) => {
        try {
            const config = campaignConfig(env);
            const at = now();
            if (req.body?.task === 'validate') {
                const write = req.body.deactivate === true && flag(env.PUSH_TOKEN_VALIDATE_ENABLED);
                const limit = Math.min(Math.max(Number.parseInt(req.body.limit, 10) || 2000, 1), 5000);
                return res.json(await validateTokens({ db, messaging, now: at, olderThanDays: config.freshDays, limit, deactivate: write }));
            }
            if (req.body?.task === 'resolve_stale') {
                if (!config.campaignId) return res.json({ skipped: 'no_campaign' });
                // Writes only when asked to (confirm: true) and only while the campaign switch is on; otherwise it just counts.
                const write = req.body.confirm === true && config.enabled;
                const out = await resolveStalePending({ db, campaignId: config.campaignId, now: at, hours: req.body.olderThanHours, confirm: write, log });
                return res.json(req.body.confirm === true && !config.enabled ? { ...out, skipped: 'disabled' } : out);
            }
            if (req.body?.dryRun === true) return res.json(await dryRun({ db, config, now: at }));
            return res.json(await runTick({ db, messaging, config, now: at, report, log }));
        } catch (err) {
            report('push_campaign', err, { code: err?.code || null });
            return res.status(500).json({ error: 'tick_failed' });
        }
    });

    router.get('/outcomes', guard, limiter, async (req, res) => {
        const campaign = String(req.query.campaign || env.PUSH_CAMPAIGN_ID || '');
        if (!/^[a-z0-9_]{1,24}$/.test(campaign)) return res.status(400).json({ error: 'bad_campaign' });
        const { data, error } = await db.from('push_campaign_outcomes').select('*').eq('campaign_id', campaign);
        if (error) return res.status(500).json({ error: 'read_failed' });
        // stalePending: devices claimed more than STALE_PENDING_HOURS ago whose result was never recorded (a crashed tick or a failed
        // result write). unconfirmed: those a person has resolved (delivery unknown); they are in `assigned` and in neither `sent` nor `failed`.
        let stale = { stalePending: null, unconfirmed: null };
        try { stale = await staleReport({ db, campaignId: campaign, now: now() }); } catch { /* the counts are extra; the outcome rows stand */ }
        return res.json({ campaign, outcomes: data || [], stalePending: stale.stalePending, staleAfterHours: STALE_PENDING_HOURS, unconfirmed: stale.unconfirmed });
    });

    return router;
}
