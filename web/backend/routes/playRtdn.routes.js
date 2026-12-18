// Google Play Real-time developer notifications (Pub/Sub push) and the signed-in account's paid record.
// See services/playPaidRecords.js. A 2xx acknowledges a Pub/Sub message; 503 makes Pub/Sub deliver it again.
import express from 'express';
import { supabase } from '../config/database.js';
import { verifiedCaller } from '../middleware/callerIdentity.js';
import { verifyPushRequest } from '../services/playRtdnAuth.js';
import { handleNotification, winbackEligible, RetryLater } from '../services/playPaidRecords.js';
import { reportFailure } from '../utils/failureReporter.js';

export function createPlayRtdnRouter(deps = {}) {
    const d = { db: supabase, verifyPush: verifyPushRequest, handle: handleNotification, eligible: winbackEligible, caller: verifiedCaller, report: reportFailure, ...deps };
    const router = express.Router();

    router.post('/play/rtdn', express.json({ limit: '64kb' }), async (req, res) => {
        const auth = await d.verifyPush(req.headers.authorization);
        if (!auth.ok) {
            console.warn(`[PlayRTDN] rejected: ${auth.code}`);
            if (auth.code !== 'MISSING_TOKEN') d.report?.('play_rtdn', new Error(`Play notification rejected: ${auth.code}`), { code: auth.code });
            return res.status(auth.status).json({ received: false, code: auth.code });
        }
        const message = req.body?.message;
        let data;
        try {
            data = JSON.parse(Buffer.from(String(message?.data || ''), 'base64').toString('utf8'));
        } catch {
            console.warn('[PlayRTDN] unreadable message data');
            return res.status(204).end(); // delivering it again would not make it readable
        }
        try {
            const out = await d.handle(d.db, { messageId: message?.messageId, data });
            return res.status(200).json({ received: true, ...out });
        } catch (e) {
            const retry = e instanceof RetryLater;
            console.error(`[PlayRTDN] not processed (Pub/Sub will retry): ${e.message}`);
            if (!retry) d.report?.('play_rtdn', e, { stage: 'handle' });
            return res.status(503).json({ received: false });
        }
    });

    // The caller's own paid record: whether a win-back offer may be shown to them. Fails closed (503) when unknown.
    router.get('/paid-status', async (req, res) => {
        const caller = await d.caller(req);
        if (!caller) return res.status(401).json({ success: false, error: 'Authentication required' });
        try {
            const s = await d.eligible(d.db, caller.uid);
            return res.json({ success: true, everPaid: s.everPaid, payingNow: s.payingNow, winbackEligible: s.eligible });
        } catch (e) {
            console.error(`[PlayRTDN] paid status unavailable: ${e.message}`);
            return res.status(503).json({ success: false, error: 'paid_status_unavailable', winbackEligible: false, retryable: true });
        }
    });

    return router;
}

export default createPlayRtdnRouter;
