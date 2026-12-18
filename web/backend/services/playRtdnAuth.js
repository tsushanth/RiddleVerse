// Pub/Sub push requests for Google Play Real-time developer notifications carry a Google-signed OIDC token
// ("Authorization: Bearer <jwt>") for the push subscription's service account. A request is accepted only when the token
// is signed by Google, is for our audience, and was issued to that account. Same scheme as ScribeAI
// (ai-notetaker-backend/src/utils/pubsubPushAuth.js), done with jsonwebtoken so no new dependency is needed.
//
//   PLAY_RTDN_AUDIENCE               the push subscription's --push-auth-token-audience (the endpoint URL)
//   PLAY_RTDN_PUSH_SERVICE_ACCOUNT   the push subscription's --push-auth-service-account
//
// Both are public values (fly.toml [env]), not secrets: Google's signature is what proves the sender. Either unset: closed (503).
import jwt from 'jsonwebtoken';

const CERTS_URL = 'https://www.googleapis.com/oauth2/v1/certs';
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

/** Google's signing certificates ({ kid: pem }), cached for the max-age Google gives (at most 6 h). */
export function createCertSource({ fetchImpl = (...a) => globalThis.fetch(...a), now = Date.now } = {}) {
    let cached = null; // { certs, exp }
    return async function certs({ refresh = false } = {}) {
        if (!refresh && cached && cached.exp > now()) return cached.certs;
        const res = await fetchImpl(CERTS_URL, { signal: AbortSignal.timeout(10_000) });
        if (!res.ok) throw new Error(`google certs ${res.status}`);
        const body = await res.json();
        const m = /max-age=(\d+)/.exec(res.headers?.get?.('cache-control') || '');
        const ttl = Math.min(Number(m?.[1] || 3600), 6 * 3600) * 1000;
        cached = { certs: body, exp: now() + ttl };
        return body;
    };
}

const defaultCerts = createCertSource();

/** { ok: true } or { ok: false, status, code }. Never throws. */
export async function verifyPushRequest(authorization, { env = process.env, certs = defaultCerts, verify = jwt.verify } = {}) {
    const audience = env.PLAY_RTDN_AUDIENCE;
    const email = env.PLAY_RTDN_PUSH_SERVICE_ACCOUNT;
    if (!audience || !email) return { ok: false, status: 503, code: 'NOT_CONFIGURED' };
    const m = /^Bearer (\S+)$/.exec(String(authorization || ''));
    if (!m) return { ok: false, status: 401, code: 'MISSING_TOKEN' };
    const kid = jwt.decode(m[1], { complete: true })?.header?.kid;
    if (!kid) return { ok: false, status: 401, code: 'BAD_TOKEN' };
    let payload;
    try {
        let all = await certs();
        if (!all[kid]) all = await certs({ refresh: true }); // Google rotated its keys
        if (!all[kid]) return { ok: false, status: 401, code: 'BAD_TOKEN' };
        payload = verify(m[1], all[kid], { algorithms: ['RS256'], audience, issuer: ISSUERS });
    } catch (e) {
        if (/google certs/.test(String(e?.message))) return { ok: false, status: 503, code: 'CERTS_UNAVAILABLE' };
        return { ok: false, status: 401, code: 'BAD_TOKEN' };
    }
    if (!payload || payload.email !== email || payload.email_verified !== true) return { ok: false, status: 403, code: 'WRONG_SENDER' };
    return { ok: true };
}
