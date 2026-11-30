// Key safety. Every stored hash carries the id of the key that made it. A key id is tied to its secret by a check value, so
// reusing an id for a different secret (which would silently match nobody) is refused, and so are rows under an id that is not
// in the key list. Rotation adds the previous secrets to the list and re-hashes stored rows under the new key.
import { allRows } from './audience.js';
import { allKeys, emailHashes, keyCheckValue, normalizeEmail } from './tokens.js';

const COUNT = { count: 'exact' };
const TABLES = ['update_nudge_ledger', 'update_nudge_suppressions'];

async function countOf(query) {
    const r = await query;
    if (r.error || !Number.isInteger(r.count)) throw new Error('count failed');
    return r.count;
}

/** { ok: true } or { problem, ... }. With `register`, the current key's check value is stored the first time it is seen. */
export async function checkKeyring(db, keys, { register = false, now = new Date() } = {}) {
    try {
        const stored = new Map((await allRows((a, b) => db.from('update_nudge_key_checks').select('*', COUNT).order('key_id', { ascending: true }).range(a, b), 'key check')).map((r) => [r.key_id, r.check_value]));
        const listed = allKeys(keys);
        for (const key of listed) {
            if (stored.has(key.id) && stored.get(key.id) !== keyCheckValue(key)) return { problem: 'key_mismatch', keyId: key.id };
        }
        const ids = listed.map((k) => k.id);
        for (const table of TABLES) {
            const total = await countOf(db.from(table).select('email_hash', { count: 'exact', head: true }));
            const known = await countOf(db.from(table).select('email_hash', { count: 'exact', head: true }).in('key_id', ids));
            if (total !== known) return { problem: 'unknown_key_id', table };
        }
        if (register && !stored.has(keys.id)) {
            const res = await db.from('update_nudge_key_checks').insert({ key_id: keys.id, check_value: keyCheckValue(keys), created_at: now.toISOString() });
            if (res.error && res.error.code !== '23505') return { problem: 'ledger_unavailable' };
        }
        return { ok: true };
    } catch {
        return { problem: 'ledger_unavailable' };
    }
}

/**
 * Re-hashes stored rows from the previous keys to the current key. The addresses come from the push-token and preference
 * tables (the ledger holds hashes only), so a row whose address is no longer there stays under its old key: keep that key
 * in UPDATE_NUDGE_PREVIOUS_SECRETS for as long as the count of such rows is above zero. Safe to run again.
 */
export async function rotateKeys({ db, keys, now = new Date() }) {
    const check = await checkKeyring(db, keys, { register: true, now });
    if (check.problem === 'key_mismatch' || check.problem === 'ledger_unavailable') throw new Error(`key check failed: ${check.problem}`);
    const addresses = new Set();
    for (const r of await allRows((a, b) => db.from('user_notification_tokens').select('user_email', COUNT).order('id', { ascending: true }).range(a, b), 'token')) addresses.add(normalizeEmail(r.user_email));
    for (const r of await allRows((a, b) => db.from('user_notification_preferences').select('user_email', COUNT).order('user_email', { ascending: true }).range(a, b), 'preference')) addresses.add(normalizeEmail(r.user_email));
    addresses.delete('');
    // old hash -> hash under the current key
    const renew = new Map();
    for (const email of addresses) {
        const [now1, ...old] = emailHashes(email, keys);
        for (const o of old) renew.set(o.hash, now1.hash);
    }
    const at = now.toISOString();
    const result = { suppressions: { migrated: 0, unmatched: 0, current: 0 }, ledger: { migrated: 0, unmatched: 0, current: 0 } };

    result.suppressions.current = await countOf(db.from('update_nudge_suppressions').select('email_hash', { count: 'exact', head: true }).eq('key_id', keys.id));
    for (const row of await allRows((a, b) => db.from('update_nudge_suppressions').select('*', COUNT).neq('key_id', keys.id).order('email_hash', { ascending: true }).range(a, b), 'suppression')) {
        const fresh = renew.get(row.email_hash);
        if (!fresh) { result.suppressions.unmatched++; continue; }
        const res = await db.from('update_nudge_suppressions').insert({ email_hash: fresh, reason: row.reason, campaign_id: row.campaign_id, key_id: keys.id, created_at: row.created_at || at });
        if (res.error && res.error.code !== '23505') throw new Error('suppression write failed');
        if (!res.error) result.suppressions.migrated++;
    }

    result.ledger.current = await countOf(db.from('update_nudge_ledger').select('email_hash', { count: 'exact', head: true }).eq('key_id', keys.id));
    for (const row of await allRows((a, b) => db.from('update_nudge_ledger').select('campaign_id,email_hash,key_id', COUNT).neq('key_id', keys.id).order('campaign_id', { ascending: true }).order('email_hash', { ascending: true }).range(a, b), 'ledger')) {
        const fresh = renew.get(row.email_hash);
        if (!fresh) { result.ledger.unmatched++; continue; }
        const res = await db.from('update_nudge_ledger').update({ email_hash: fresh, key_id: keys.id }).eq('campaign_id', row.campaign_id).eq('email_hash', row.email_hash);
        if (res.error) throw new Error('ledger write failed');
        result.ledger.migrated++;
    }
    return result;
}
