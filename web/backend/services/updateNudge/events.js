// Provider events (delivered, bounced, complained). They can arrive before the ledger knows the message id, so every
// verified event is stored, and events that match no row yet are matched later instead of being dropped.
import { allRows } from './audience.js';

const HANDLED = new Set(['email.delivered', 'email.bounced', 'email.complained']);
export const SELFTEST = 'update_nudge.selftest';
export const isHandled = (type) => HANDLED.has(type);

const COUNT = { count: 'exact' };

/** Writes a suppression row (by hash); a repeat is fine. */
export async function suppressHash(db, { hash, reason, campaign, keyId, at }) {
    const res = await db.from('update_nudge_suppressions').insert({ email_hash: hash, reason, campaign_id: campaign, key_id: keyId || 'k1', created_at: at });
    if (res.error && res.error.code !== '23505') throw new Error('suppression write failed');
}

/** Applies one event to the ledger row it belongs to. Idempotent. Throws when a write fails, so the caller can retry. */
export async function applyEvent({ db, row, type, bounceType, at, report = () => {} }) {
    const where = (query) => query.eq('campaign_id', row.campaign_id).eq('email_hash', row.email_hash);
    const checked = async (query) => { const r = await query; if (r.error) throw new Error('ledger write failed'); };
    const keyId = row.key_id || 'k1';
    if (type === 'email.delivered') {
        await checked(where(db.from('update_nudge_ledger').update({ delivered_at: at })));
    } else if (type === 'email.bounced') {
        await checked(where(db.from('update_nudge_ledger').update({ state: 'bounced', bounced_at: at, error_code: String(bounceType || 'bounce').slice(0, 40) })));
        if (String(bounceType || '').toLowerCase() === 'permanent') await suppressHash(db, { hash: row.email_hash, reason: 'bounce', campaign: row.campaign_id, keyId, at });
    } else if (type === 'email.complained') {
        await checked(where(db.from('update_nudge_ledger').update({ state: 'complained', complained_at: at })));
        await suppressHash(db, { hash: row.email_hash, reason: 'complaint', campaign: row.campaign_id, keyId, at });
        // a complaint halts the campaign (over any earlier halt) but never undoes a kill
        await checked(db.from('update_nudge_campaigns').update({ state: 'halted', halted_reason: 'complaint', updated_at: at }).eq('campaign_id', row.campaign_id).neq('state', 'killed'));
        report('update_nudge', new Error('campaign halted: complaint'), { campaign: row.campaign_id });
    }
}

/** Stores a verified event. A repeat of the same event id is fine. Throws on any other failure. */
export async function storeEvent(db, event) {
    const res = await db.from('update_nudge_webhook_events').insert(event);
    if (res.error && res.error.code !== '23505') throw new Error('event write failed');
}

/** How long an event that matched no ledger row is kept waiting for its row. A mail is recorded within seconds, so a delivered event older than this is not ours. */
export const UNMATCHED_KEEP_DAYS = 7;
/** Bounce and complaint events can still matter (a mail recorded late through `reconcile`), so they wait longer. */
export const UNMATCHED_KEEP_DAYS_SERIOUS = 60;
const DAY_MS = 86400e3;
const LOOKUP_CHUNK = 100;

/**
 * Matches stored events that found no ledger row when they arrived (the mail was still being recorded) and applies them.
 * Returns how many were matched. Events that still match nothing stay for the next call, until they expire: a delivered
 * event after UNMATCHED_KEEP_DAYS, a bounce or complaint after UNMATCHED_KEEP_DAYS_SERIOUS. Matched events are never
 * deleted. Expired events are removed on a best-effort basis and are never read either way. Ledger lookups go in chunks.
 */
export async function rematchPending({ db, at, report = () => {} }) {
    const nowMs = Date.parse(at) || Date.now();
    const keepDelivered = new Date(nowMs - UNMATCHED_KEEP_DAYS * DAY_MS).toISOString();
    const keepSerious = new Date(nowMs - UNMATCHED_KEEP_DAYS_SERIOUS * DAY_MS).toISOString();
    try {
        await db.from('update_nudge_webhook_events').delete().eq('matched', false).eq('event_type', 'email.delivered').lte('received_at', keepDelivered);
        await db.from('update_nudge_webhook_events').delete().eq('matched', false).lte('received_at', keepSerious);
    } catch { /* expiry is housekeeping: a failure here must not stop a run */ }
    const waiting = await allRows((a, b) => db.from('update_nudge_webhook_events').select('*', COUNT).eq('matched', false).gte('received_at', keepSerious).order('event_id', { ascending: true }).range(a, b), 'pending event');
    const pending = waiting.filter((ev) => ev.email_id && isHandled(ev.event_type) && !(ev.event_type === 'email.delivered' && String(ev.received_at) < keepDelivered));
    let matched = 0;
    for (let i = 0; i < pending.length; i += LOOKUP_CHUNK) {
        const chunk = pending.slice(i, i + LOOKUP_CHUNK);
        const found = await db.from('update_nudge_ledger').select('*').in('provider_message_id', [...new Set(chunk.map((ev) => ev.email_id))]);
        if (found.error) throw new Error('ledger read failed');
        const byId = new Map((found.data || []).map((r) => [r.provider_message_id, r]));
        for (const ev of chunk) {
            const row = byId.get(ev.email_id);
            if (!row) continue;
            await applyEvent({ db, row, type: ev.event_type, bounceType: ev.bounce_type, at, report });
            const done = await db.from('update_nudge_webhook_events').update({ matched: true, campaign_id: row.campaign_id }).eq('event_id', ev.event_id);
            if (done.error) throw new Error('event write failed');
            matched++;
        }
    }
    return matched;
}

/** True when a verified webhook event is on record for this campaign, or a verified self-test event. Fails closed on any error. */
export async function webhookReady(db, campaignId) {
    for (const filter of [(x) => x.eq('campaign_id', campaignId), (x) => x.eq('selftest', true)]) {
        const res = await filter(db.from('update_nudge_webhook_events').select('event_id')).limit(1);
        if (res.error) return false;
        if (res.data?.length) return true;
    }
    return false;
}
