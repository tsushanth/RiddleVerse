// The mail provider: Resend over plain HTTPS (no new dependency), and verification of its webhook signatures (Svix scheme).
// Swapping provider means replacing this file only: the campaign talks to `mailer.send(...)` and to the handlers' webhook.
import crypto from 'node:crypto';

const TOLERANCE_S = 300;

/** Svix: HMAC-SHA256 over `${id}.${timestamp}.${body}` with the base64 key behind `whsec_`. */
export function verifySvix({ secret, headers, rawBody, now = new Date() }) {
    if (!secret || !rawBody) return false;
    const id = headers?.['svix-id'];
    const ts = headers?.['svix-timestamp'];
    const sigs = String(headers?.['svix-signature'] || '');
    if (!id || !ts || !sigs) return false;
    if (!Number.isFinite(Number(ts)) || Math.abs(now.getTime() / 1000 - Number(ts)) > TOLERANCE_S) return false;
    const key = Buffer.from(String(secret).replace(/^whsec_/, ''), 'base64');
    if (!key.length) return false;
    const expected = crypto.createHmac('sha256', key).update(`${id}.${ts}.${Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody}`).digest();
    return sigs.split(' ').some((part) => {
        const [version, value] = part.split(',');
        if (version !== 'v1' || !value) return false;
        const got = Buffer.from(value, 'base64');
        return got.length === expected.length && crypto.timingSafeEqual(got, expected);
    });
}

/** Signs a webhook body the way the provider does (used by the self-test command and by tests). */
export function signSvix({ secret, id, timestamp, rawBody }) {
    const key = Buffer.from(String(secret).replace(/^whsec_/, ''), 'base64');
    const sig = crypto.createHmac('sha256', key).update(`${id}.${timestamp}.${Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody}`).digest('base64');
    return { 'svix-id': id, 'svix-timestamp': String(timestamp), 'svix-signature': `v1,${sig}` };
}

const RETRY_AFTER_CAP_MS = 10000;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * `send` resolves { id } or throws an Error with `hard` (the address or mail was refused), `status` and `code`. Never puts an
 * address in an error. A request that hangs is cut off after `timeoutMs`. Soft failures (429, 408, 5xx, network, timeout)
 * are retried up to `maxAttempts` times, but only when the caller gave an `idempotencyKey`: the provider then treats a
 * repeat as the same mail, so a retry cannot send twice.
 */
export function createResendMailer({ apiKey, fetchImpl = globalThis.fetch, timeoutMs = 15000, maxAttempts = 3, sleep = wait }) {
    if (!apiKey) throw new Error('UPDATE_NUDGE_RESEND_API_KEY is not set');
    const once = async ({ to, from, replyTo, subject, text, html, headers, idempotencyKey }) => {
        let res;
        try {
            res = await fetchImpl('https://api.resend.com/emails', {
                method: 'POST',
                headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}) },
                body: JSON.stringify({ from, to: [to], subject, text, html, headers, ...(replyTo ? { reply_to: replyTo } : {}) }),
                signal: AbortSignal.timeout(timeoutMs),
            });
        } catch (err) {
            const timedOut = err?.name === 'TimeoutError' || err?.name === 'AbortError';
            throw Object.assign(new Error(timedOut ? 'mail provider timed out' : 'mail provider unreachable'), { hard: false, status: null, code: timedOut ? 'timeout' : 'network' });
        }
        if (!res.ok) {
            const hard = res.status >= 400 && res.status < 500 && res.status !== 429 && res.status !== 408;
            const after = Number.parseFloat(res.headers?.get?.('retry-after'));
            throw Object.assign(new Error(`mail provider answered ${res.status}`), { hard, status: res.status, code: `http_${res.status}`, retryAfterMs: Number.isFinite(after) && after >= 0 ? Math.min(after * 1000, RETRY_AFTER_CAP_MS) : null });
        }
        const body = await res.json().catch(() => ({}));
        return { id: body?.id || null };
    };
    return {
        async send(mail) {
            const attempts = mail.idempotencyKey ? maxAttempts : 1;
            for (let n = 1; ; n++) {
                try {
                    return await once(mail);
                } catch (err) {
                    if (err.hard || n >= attempts) throw err;
                    await sleep(err.retryAfterMs ?? 500 * n);
                }
            }
        },
    };
}
