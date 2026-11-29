// Address hashes, signed link tokens and the deterministic hold-out for the update-nudge email campaign.
// The ledger stores only the keyed address hash, never an address. Tokens carry the hash, never an address.
import crypto from 'node:crypto';

const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest('hex');
const ID = /^[a-z0-9_-]{1,40}$/;
const HASH = /^[0-9a-f]{32}$/;
const PURPOSES = new Set(['u', 'c']); // u = unsubscribe, c = click

/** One secret yields independent keys for hashing addresses and for signing links. */
export function deriveKeys(secret) {
    if (typeof secret !== 'string' || secret.length < 32) throw new Error('UPDATE_NUDGE_SECRET must be at least 32 characters');
    return { hashKey: hmac(secret, 'address-hash'), signKey: hmac(secret, 'link-signature') };
}

export const normalizeEmail = (email) => String(email || '').trim().toLowerCase();

/** 128-bit keyed hash of the normalised address. */
export function emailHash(email, keys) {
    return hmac(keys.hashKey, normalizeEmail(email)).slice(0, 32);
}

const signature = (keys, body) => hmac(keys.signKey, body).slice(0, 32);

export function signToken(keys, { purpose, campaign, variant, hash }) {
    if (!PURPOSES.has(purpose) || !ID.test(campaign) || !/^[a-z]$/.test(variant) || !HASH.test(hash || '')) {
        throw new Error('invalid token fields');
    }
    const body = ['v1', purpose, campaign, variant, hash].join('.');
    return `${body}.${signature(keys, body)}`;
}

/** The fields of a genuine token for this purpose, or null. */
export function verifyToken(keys, token, purpose) {
    if (typeof token !== 'string' || token.length > 200) return null;
    const parts = token.split('.');
    if (parts.length !== 6 || parts[0] !== 'v1' || parts[1] !== purpose) return null;
    const [, , campaign, variant, hash, sig] = parts;
    if (!ID.test(campaign) || !/^[a-z]$/.test(variant) || !HASH.test(hash)) return null;
    const expected = signature(keys, parts.slice(0, 5).join('.'));
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    return { purpose, campaign, variant, hash };
}

const bucket = (campaign, hash, salt) => crypto.createHash('sha256').update(`${salt}:${campaign}:${hash}`).digest().readUInt32BE(0);

/** True for the people who get no email, so their later app opens can be compared with the people who did. */
export function isHoldout(campaign, hash, percent) {
    return bucket(campaign, hash, 'holdout') % 100 < percent;
}

/** Text variant for a person: 'a' or 'b', fixed for the campaign. */
export function variantFor(campaign, hash) {
    return bucket(campaign, hash, 'variant') % 2 === 0 ? 'a' : 'b';
}
