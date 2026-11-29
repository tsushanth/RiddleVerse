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
        await checked(db.from('update_nudge_campaigns').update({ state: 'halted', halted_reason: 'complaint', updated_at: at }).eq('campaign_id', row.campaign_id));
        report('update_nudge', new Error('campaign halted: complaint'), { campaign: row.campaign_id });
    }
}

/** Stores a verified event. A repeat of the same event id is fine. Throws on any other failure. */
export async function storeEvent(db, event) {
    const res = await db.from('update_nudge_webhook_events').insert(event);
    if (res.error && res.error.code !== '23505') throw new Error('event write failed');
}

/**
 * Matches stored events that found no ledger row when they arrived (the mail was still being recorded) and applies them.
 * Returns how many were matched. Events that still match nothing stay for the next call.
 */
export async function rematchPending({ db, at, report = () => {} }) {
    const pending = await allRows((a, b) => db.from('update_nudge_webhook_events').select('*', COUNT).eq('matched', false).order('event_id', { ascending: true }).range(a, b), 'pending event');
    let matched = 0;
    for (const ev of pending) {
        if (!ev.email_id || !isHandled(ev.event_type)) continue;
        const found = await db.from('update_nudge_ledger').select('*').eq('provider_message_id', ev.email_id).limit(1);
        if (found.error) throw new Error('ledger read failed');
        const row = found.data?.[0];
        if (!row) continue;
        await applyEvent({ db, row, type: ev.event_type, bounceType: ev.bounce_type, at, report });
        const done = await db.from('update_nudge_webhook_events').update({ matched: true, campaign_id: row.campaign_id }).eq('event_id', ev.event_id);
        if (done.error) throw new Error('event write failed');
        matched++;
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
