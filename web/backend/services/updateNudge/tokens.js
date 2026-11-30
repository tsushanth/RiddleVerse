// Address hashes, signed link tokens and the deterministic hold-out for the update-nudge email campaign.
// The ledger stores only the keyed address hash, never an address. Tokens carry the hash, never an address.
import crypto from 'node:crypto';

const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest('hex');
const ID = /^[a-z0-9_-]{1,40}$/;
const HASH = /^[0-9a-f]{32}$/;
const PURPOSES = new Set(['u', 'c']); // u = unsubscribe, c = click

const KEY_ID = /^[a-z0-9]{1,8}$/;
const derive = (secret) => ({ hashKey: hmac(secret, 'address-hash'), signKey: hmac(secret, 'link-signature') });

/**
 * One secret yields independent keys for hashing addresses and for signing links. `id` names the key; it is stored with every
 * hash so a rotation can be told apart from a mistake. `previous` ([{ id, secret }]) keeps old hashes matching and old links
 * verifying after the secret is rotated.
 */
export function deriveKeys(secret, { id = 'k1', previous = [] } = {}) {
    if (typeof secret !== 'string' || secret.length < 32) throw new Error('UPDATE_NUDGE_SECRET must be at least 32 characters');
    if (!KEY_ID.test(id)) throw new Error('key id is invalid');
    const seen = new Set([id]);
    const older = previous.map((p) => {
        if (!p || !KEY_ID.test(p.id) || typeof p.secret !== 'string' || p.secret.length < 32 || seen.has(p.id)) throw new Error('previous key is invalid');
        seen.add(p.id);
        return { id: p.id, ...derive(p.secret) };
    });
    return { id, ...derive(secret), previous: older };
}

/** Every key, newest first. */
export const allKeys = (keys) => [{ id: keys.id || 'k1', hashKey: keys.hashKey, signKey: keys.signKey }, ...(keys.previous || [])];

/** The keys for a configuration (secret, key id and previous secrets). */
export const keysFromConfig = (config) => deriveKeys(config.secret, { id: config.keyId, previous: config.previousKeys });

/** A value that is the same for the same secret: lets a later run notice that a key id now has a different secret. */
export const keyCheckValue = (key) => hmac(key.hashKey, 'key-check').slice(0, 32);

export const normalizeEmail = (email) => String(email || '').trim().toLowerCase();

/** 128-bit keyed hash of the normalised address under the current key. */
export function emailHash(email, keys) {
    return hmac(keys.hashKey, normalizeEmail(email)).slice(0, 32);
}

/** The hash of an address under every key, current first: [{ id, hash }]. */
export function emailHashes(email, keys) {
    const e = normalizeEmail(email);
    return allKeys(keys).map((k) => ({ id: k.id, hash: hmac(k.hashKey, e).slice(0, 32) }));
}

const signature = (key, body) => hmac(key.signKey, body).slice(0, 32);

export function signToken(keys, { purpose, campaign, variant, hash }) {
    if (!PURPOSES.has(purpose) || !ID.test(campaign) || !/^[a-z]$/.test(variant) || !HASH.test(hash || '')) {
        throw new Error('invalid token fields');
    }
    const body = ['v1', purpose, campaign, variant, hash].join('.');
    return `${body}.${signature(keys, body)}`;
}

/** The fields of a genuine token for this purpose (and the id of the key that signed it), or null. Old keys still verify. */
export function verifyToken(keys, token, purpose) {
    if (typeof token !== 'string' || token.length > 200) return null;
    const parts = token.split('.');
    if (parts.length !== 6 || parts[0] !== 'v1' || parts[1] !== purpose) return null;
    const [, , campaign, variant, hash, sig] = parts;
    if (!ID.test(campaign) || !/^[a-z]$/.test(variant) || !HASH.test(hash)) return null;
    const body = parts.slice(0, 5).join('.');
    const got = Buffer.from(sig);
    const signer = allKeys(keys).find((key) => {
        const want = Buffer.from(signature(key, body));
        return got.length === want.length && crypto.timingSafeEqual(got, want);
    });
    if (!signer) return null;
    return { purpose, campaign, variant, hash, keyId: signer.id };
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
