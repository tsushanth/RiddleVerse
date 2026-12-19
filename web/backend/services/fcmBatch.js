// One way to send the same message to many FCM tokens with firebase-admin 13.
//
// firebase-admin 13 removed the legacy sendMulticast / sendAll / sendToDevice methods: calling one throws
// "sendMulticast is not a function". sendEachForMulticast() is the replacement (FCM HTTP v1, one request per token) and
// takes at most 500 tokens per call, so larger lists are split here.

export const FCM_MULTICAST_MAX = 500;

/** FCM error codes that mean the token will never work again: the row can be set inactive. */
export const DEAD_TOKEN_CODES = new Set([
    'messaging/registration-token-not-registered',
    'messaging/invalid-registration-token',
]);

/**
 * Send `message` (anything a MulticastMessage takes except `tokens`) to every token, 500 per call.
 * A chunk whose call throws counts all its tokens as failed with the thrown code; later chunks still go.
 * -> { successCount, failureCount, errorCodes: { code: n }, deadTokens: [token] }
 */
export async function sendEachInBatches(messaging, message, tokens, { dryRun = false } = {}) {
    const out = { successCount: 0, failureCount: 0, errorCodes: {}, deadTokens: [] };
    const tally = (code, n = 1) => { out.errorCodes[code] = (out.errorCodes[code] || 0) + n; };
    const list = (tokens || []).filter((t) => typeof t === 'string' && t.trim().length > 0);
    for (let i = 0; i < list.length; i += FCM_MULTICAST_MAX) {
        const part = list.slice(i, i + FCM_MULTICAST_MAX);
        let res;
        try {
            res = await messaging.sendEachForMulticast({ ...message, tokens: part }, dryRun);
        } catch (err) {
            out.failureCount += part.length;
            tally(err?.code || 'send_threw', part.length);
            continue;
        }
        out.successCount += res.successCount || 0;
        out.failureCount += res.failureCount || 0;
        (res.responses || []).forEach((r, idx) => {
            if (r?.success) return;
            const code = r?.error?.code || 'unknown';
            tally(code);
            if (DEAD_TOKEN_CODES.has(code)) out.deadTokens.push(part[idx]);
        });
    }
    return out;
}

/** Set the given tokens inactive in user_notification_tokens, 200 per update. Never throws; returns how many it asked to deactivate. */
export async function deactivateTokens(db, tokens, log = console) {
    const list = [...new Set(tokens || [])];
    for (let i = 0; i < list.length; i += 200) {
        try {
            const { error } = await db.from('user_notification_tokens')
                .update({ is_active: false, updated_at: new Date().toISOString() })
                .in('fcm_token', list.slice(i, i + 200));
            if (error) log.error?.('FCM: could not deactivate dead tokens:', error.message);
        } catch (err) {
            log.error?.('FCM: could not deactivate dead tokens:', err.message);
        }
    }
    return list.length;
}
