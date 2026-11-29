// Settles what a run could not record: mails the provider accepted whose ledger write failed (and halts that could not be
// written), as kept in the fallback file. Each entry is written to the ledger and closed with a `reconciled` line. The
// campaign is re-opened only if it was halted for exactly this reason and nothing is left unsettled.
import { unreconciled, appendFallback } from './fallback.js';
import { rematchPending } from './events.js';

const ok = (res) => !res.error && Array.isArray(res.data) && res.data.length === 1;

export async function reconcile({ db, config, now = new Date(), abandonSending = false, report = () => {} }) {
    const file = config.fallbackFile;
    const campaignId = config.campaignId;
    const at = now.toISOString();
    const waves = new Set();
    const out = { reconciled: 0, remaining: 0, sendingRows: 0, abandoned: 0, rehalted: 0, resumed: false };

    for (const e of unreconciled(file, campaignId)) {
        try {
            if (e.type === 'halt_unrecorded') {
                const res = await db.from('update_nudge_campaigns').update({ state: 'halted', halted_reason: e.reason, updated_at: at }).eq('campaign_id', campaignId).select('campaign_id');
                if (!ok(res)) continue;
                out.rehalted++;
            } else {
                const found = await db.from('update_nudge_ledger').select('*').eq('campaign_id', campaignId).eq('email_hash', e.hash).limit(1);
                if (found.error) continue;
                const row = found.data?.[0];
                if (!row) {
                    const made = await db.from('update_nudge_ledger').insert({ campaign_id: campaignId, email_hash: e.hash, arm: 'send', variant: e.variant || null, wave: e.wave, state: 'sent', provider_message_id: e.messageId, sent_at: e.sentAt, key_id: e.keyId || 'k1', created_at: e.sentAt });
                    if (made.error) continue;
                } else {
                    if (row.provider_message_id && row.provider_message_id !== e.messageId) continue;
                    const res = await db.from('update_nudge_ledger').update({ state: 'sent', provider_message_id: e.messageId, sent_at: e.sentAt }).eq('campaign_id', campaignId).eq('email_hash', e.hash).select('email_hash');
                    if (!ok(res)) continue;
                }
                out.reconciled++;
                if (Number.isInteger(e.wave)) waves.add(e.wave);
            }
            appendFallback(file, { type: 'reconciled', of: e.id, campaign: campaignId, at });
        } catch { /* left open: it shows up in `remaining` */ }
    }

    // events that arrived before an id was known can be applied now
    try { await rematchPending({ db, at, report }); } catch { /* a later run applies them */ }

    const sending = await db.from('update_nudge_ledger').select('email_hash').eq('campaign_id', campaignId).eq('arm', 'send').eq('state', 'sending');
    let stuck = sending.data?.length || 0;
    if (abandonSending && stuck) {
        const res = await db.from('update_nudge_ledger').update({ state: 'failed', error_code: 'unknown_outcome' }).eq('campaign_id', campaignId).eq('arm', 'send').eq('state', 'sending').select('email_hash');
        if (!res.error) { out.abandoned = res.data?.length || 0; stuck -= out.abandoned; }
    }
    out.sendingRows = stuck;
    out.remaining = unreconciled(file, campaignId).length;

    const camp = (await db.from('update_nudge_campaigns').select('*').eq('campaign_id', campaignId).limit(1)).data?.[0];
    if (camp && camp.state === 'halted' && camp.halted_reason === 'ledger_unconfirmed' && out.remaining === 0 && out.sendingRows === 0) {
        const res = await db.from('update_nudge_campaigns').update({ state: 'active', halted_reason: null, updated_at: at }).eq('campaign_id', campaignId).select('campaign_id');
        out.resumed = ok(res);
        // The interrupted wave is closed as partial: its unsent remainder is not sent later, and the next wave's own checks still apply.
        if (out.resumed && waves.size) {
            const progress = { ...(camp.wave_progress || {}) };
            for (const w of waves) progress[w] = { ...(progress[w] || {}), complete: true, partial: true, completed_at: at };
            await db.from('update_nudge_campaigns').update({ wave_progress: progress, updated_at: at }).eq('campaign_id', campaignId);
        }
    }
    return out;
}
