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

/** `send` resolves { id } or throws an Error with `hard` (the address or mail was refused) and `code`. Never puts an address in an error. */
export function createResendMailer({ apiKey, fetchImpl = globalThis.fetch }) {
    if (!apiKey) throw new Error('UPDATE_NUDGE_RESEND_API_KEY is not set');
    return {
        async send({ to, from, replyTo, subject, text, html, headers }) {
            let res;
            try {
                res = await fetchImpl('https://api.resend.com/emails', {
                    method: 'POST',
                    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
                    body: JSON.stringify({ from, to: [to], subject, text, html, headers, ...(replyTo ? { reply_to: replyTo } : {}) }),
                });
            } catch {
                throw Object.assign(new Error('mail provider unreachable'), { hard: false, code: 'network' });
            }
            if (!res.ok) {
                const hard = res.status >= 400 && res.status < 500 && res.status !== 429 && res.status !== 408;
                throw Object.assign(new Error(`mail provider answered ${res.status}`), { hard, code: `http_${res.status}` });
            }
            const body = await res.json().catch(() => ({}));
            return { id: body?.id || null };
        },
    };
}
