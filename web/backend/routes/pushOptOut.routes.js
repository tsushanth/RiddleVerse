// POST /api/push-preferences/digest: turn the daily new-game digest off or back on.
// Body: { optedOut: boolean, fcmToken?: string, userId?: string, source?: 'android'|'ios'|'web' }
//   fcmToken: this device. Holding the token is the proof (only the device and FCM know it), so no sign-in is needed.
//   userId:   every device of the account. Needs a verified sign-in (Authorization: Bearer) for exactly that uid.
// Both may be sent; both are applied. Answers { success, optedOut }.
import { verifiedCaller } from '../middleware/callerIdentity.js';
import { supabase } from '../config/database.js';
import { setOptOut, OPT_OUT_SOURCES } from '../services/pushOptOuts.js';
import { DIGEST_TYPE } from '../services/remixDigestService.js';

export function createDigestPreferenceHandler({ getDb = () => supabase, verifyCaller = verifiedCaller } = {}) {
    return async function digestPreferenceHandler(req, res) {
        try {
            const { optedOut, fcmToken, userId, source = 'android' } = req.body || {};
            if (typeof optedOut !== 'boolean') return res.status(400).json({ success: false, error: 'optedOut must be true or false' });
            const hasToken = fcmToken !== undefined && fcmToken !== null;
            const hasUser = userId !== undefined && userId !== null;
            if (!hasToken && !hasUser) return res.status(400).json({ success: false, error: 'Send fcmToken, userId or both' });
            if (hasToken && (typeof fcmToken !== 'string' || !fcmToken.trim() || fcmToken.length > 4096)) {
                return res.status(400).json({ success: false, error: 'Invalid fcmToken' });
            }
            if (hasUser && (typeof userId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(userId))) {
                return res.status(400).json({ success: false, error: 'Invalid userId' });
            }
            if (typeof source !== 'string' || !OPT_OUT_SOURCES.includes(source) || source === 'admin') {
                return res.status(400).json({ success: false, error: 'Invalid source' });
            }
            if (hasUser) {
                const caller = await verifyCaller(req);
                if (!caller) return res.status(401).json({ success: false, error: 'Sign-in required to change the setting for an account' });
                if (caller.uid !== userId) return res.status(403).json({ success: false, error: 'Can only change the setting for the signed-in account' });
            }

            const db = getDb();
            const subjects = [];
            if (hasToken) subjects.push(['token', fcmToken.trim()]);
            if (hasUser) subjects.push(['user', userId]);
            for (const [kind, subject] of subjects) {
                const { error } = await setOptOut(db, { type: DIGEST_TYPE, kind, subject, source, optedOut });
                if (error) {
                    console.error('Digest preference: write failed', error.message);
                    return res.status(500).json({ success: false, error: 'Could not save the setting' });
                }
            }
            return res.json({ success: true, optedOut });
        } catch (error) {
            console.error('Digest preference error:', error.message);
            return res.status(500).json({ success: false, error: 'Could not save the setting' });
        }
    };
}
