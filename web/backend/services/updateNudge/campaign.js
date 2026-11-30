// Runs one wave of the update-nudge email campaign. Only an operator command calls this (scripts/updateNudge.mjs); no
// timer does. A send needs: the switch on, no kill switch, a fully configured and pinned sender, footer, link base and
// webhook, and an approved-text fingerprint equal to the fingerprint of the wording in template.js.
//
// Each person is written to the ledger (address hash only) BEFORE the mail goes out, so nobody is mailed twice. Every
// ledger write after the provider accepted a mail is checked; if one cannot be confirmed the message id goes to a durable
// fallback file, the campaign is halted, and nothing more is sent until `reconcile` has dealt with it. The run stops on a
// complaint, a bounce rate over the limit, repeated send errors, a provider refusal, or the kill switch (checked before
// every mail). A campaign state that cannot be read stops the run WITHOUT halting the campaign (see readState); `resume`
// then finishes the wave. Waves follow the owner's ramp (waveCap) and each needs the previous one complete, settled,
// clean and confirmed by webhook events.
import crypto from 'node:crypto';
import { sendProblems, waveCap } from './config.js';
import { isHoldout, variantFor } from './tokens.js';
import { planAudience, verifyCandidates, allRows } from './audience.js';
import { renderEmail, templateFingerprint } from './template.js';
import { mailProblems } from './pinned.js';
import { appendFallback, unreconciled } from './fallback.js';
import { rematchPending, webhookReady } from './events.js';
import { checkKeyring } from './keyring.js';

const HOUR_MS = 3600 * 1000;
const MIN_SAMPLE = 50;  // the bounce RATE is judged mid-run once this many mails are out
const WRITE_TRIES = 3;
// Pauses between the 4 tries at reading the campaign state before a mail: 4.75 s in all. A blip shorter than that is ridden out.
export const STATE_READ_PAUSES_MS = [250, 1000, 3500];
export const MIN_WAVE_SHARE = 0.5;  // the next wave needs this share of the previous wave's cap to have been accepted (or an exhausted audience)
export const SENT_STATES = new Set(['sent', 'bounced', 'complained']);
const COUNT = { count: 'exact' };

export async function ledgerRows(db, campaignId) {
    return allRows((a, b) => db.from('update_nudge_ledger').select('*', COUNT).eq('campaign_id', campaignId).order('email_hash', { ascending: true }).range(a, b), 'ledger');
}

export function summarize(rows) {
    const send = rows.filter((r) => r.arm === 'send');
    const accepted = send.filter((r) => SENT_STATES.has(r.state));
    const unconfirmed = send.filter((r) => r.state === 'sending').length;
    const attempted = accepted.length + unconfirmed; // a mail whose record is unconfirmed may have gone out: it counts
    const bounced = send.filter((r) => r.state === 'bounced' || r.bounced_at).length;
    const complained = send.filter((r) => r.state === 'complained' || r.complained_at).length;
    const sentAt = send.map((r) => r.sent_at).filter(Boolean).sort();
    return {
        sent: accepted.length, unconfirmed, attempted, bounced, complained, failed: send.filter((r) => r.state === 'failed').length,
        delivered: send.filter((r) => r.delivered_at).length, clicked: send.filter((r) => r.clicked_at).length,
        unsubscribed: send.filter((r) => r.unsubscribed_at).length, heldOut: rows.filter((r) => r.arm === 'holdout').length,
        bounceRate: attempted ? bounced / attempted : 0, lastSentAt: sentAt.length ? sentAt[sentAt.length - 1] : null,
    };
}

export async function campaignStats(db, campaignId) {
    return summarize(await ledgerRows(db, campaignId));
}

/** Why a campaign must stop given its numbers, or null. A rate (more than the limit) judged from MIN_SAMPLE mails; `final` judges a finished wave with no minimum. */
export function stopReason(stats, maxBounceRate, final = false) {
    if (stats.complained > 0) return 'complaint';
    if (stats.attempted > 0 && (final || stats.attempted >= MIN_SAMPLE) && stats.bounceRate > maxBounceRate) return 'bounce_rate';
    return null;
}

/** What the provider's events say about one wave: accepted mails, delivered, and mails with any delivery/bounce/complaint event. */
export function waveEvents(rows, wave) {
    const mine = rows.filter((r) => r.wave === wave && r.arm === 'send' && SENT_STATES.has(r.state));
    const bounced = mine.filter((r) => r.state === 'bounced' || r.bounced_at).length;
    const delivered = mine.filter((r) => r.delivered_at && !(r.state === 'bounced' || r.bounced_at)).length;
    return { wave, accepted: mine.length, delivered, bounced, events: mine.filter((r) => r.delivered_at || r.bounced_at || r.complained_at).length };
}

const sha = (text) => crypto.createHash('sha256').update(String(text)).digest('hex').slice(0, 16);

/** Writes with a few tries; true only if the database confirmed exactly one row changed. */
async function confirmed(sleep, attempt) {
    for (let n = 1; n <= WRITE_TRIES; n++) {
        try {
            const res = await attempt();
            if (!res.error && Array.isArray(res.data) && res.data.length === 1) return true;
        } catch { /* a failed write is retried, then reported by the caller */ }
        if (n < WRITE_TRIES) await sleep(200 * n);
    }
    return false;
}

/**
 * Halts the campaign, but only from `active`: a halt never overwrites a kill or an earlier halt (a complaint stays a
 * complaint). Returns 'written' when this call halted it, 'already' when it was already halted or killed (that is a
 * recorded stop too), or 'failed' when the database could not say.
 */
export async function haltCampaign(db, sleep, campaignId, reason, at) {
    for (let n = 1; n <= WRITE_TRIES; n++) {
        try {
            const res = await db.from('update_nudge_campaigns').update({ state: 'halted', halted_reason: reason || null, updated_at: at }).eq('campaign_id', campaignId).eq('state', 'active').select('campaign_id');
            if (!res.error && Array.isArray(res.data) && res.data.length === 1) return 'written';
            if (!res.error && Array.isArray(res.data) && res.data.length === 0) {
                const now = await db.from('update_nudge_campaigns').select('state').eq('campaign_id', campaignId).limit(1);
                const state = now.error ? null : now.data?.[0]?.state;
                if (state === 'halted' || state === 'killed') return 'already';
            }
        } catch { /* a failed write is retried, then reported by the caller */ }
        if (n < WRITE_TRIES) await sleep(200 * n);
    }
    return 'failed';
}

/** Marks the campaign killed. Says plainly when there is no campaign row to mark. */
export async function killCampaign(db, campaignId, now = new Date()) {
    let res;
    try {
        res = await db.from('update_nudge_campaigns').update({ state: 'killed', halted_reason: 'operator', updated_at: now.toISOString() }).eq('campaign_id', campaignId).select('campaign_id');
    } catch { return { killed: false, reason: 'database_error' }; }
    if (res.error) return { killed: false, reason: 'database_error' };
    if (!res.data?.length) return { killed: false, reason: 'no_campaign_row' };
    return { killed: true };
}

export async function runWave({ db, auth, mailer, keys, config, wave, size, resume = false, now = new Date(), clock = () => new Date(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), log = () => {}, isKilled = () => false, report = () => {} }) {
    const problems = sendProblems(config);
    if (problems.length) return { skipped: 'not_configured', problems };
    if (!keys || !mailer || !auth) return { skipped: 'not_configured', problems: ['mailer, auth or keys missing'] };
    if (isKilled()) return { skipped: 'killed' };
    const fingerprint = templateFingerprint();
    if (config.approvedFingerprint !== fingerprint) return { skipped: 'text_not_approved' };
    if (!Number.isInteger(wave) || wave < 1) return { skipped: 'bad_wave' };
    // what is written to the fallback file by an earlier run that could not reach the database is settled first
    try {
        if (unreconciled(config.fallbackFile, config.campaignId).length) return { skipped: 'unreconciled' };
    } catch { return { skipped: 'unreconciled' }; }
    const stamp = () => clock().toISOString();

    // The campaign row records which wording was approved when it started.
    const readCampaign = async () => (await db.from('update_nudge_campaigns').select('*').eq('campaign_id', config.campaignId).limit(1)).data?.[0] || null;
    let campaign = await readCampaign();
    if (!campaign) {
        const made = await db.from('update_nudge_campaigns').insert({ campaign_id: config.campaignId, text_fingerprint: fingerprint, target_build: config.targetBuild, state: 'active', wave_progress: {}, created_at: stamp(), updated_at: stamp() });
        if (made.error && made.error.code !== '23505') return { skipped: 'ledger_unavailable' };
        campaign = await readCampaign();
        if (!campaign) return { skipped: 'ledger_unavailable' };
    }
    if (campaign.state === 'halted') return { skipped: 'halted' };
    if (campaign.state === 'killed') return { skipped: 'killed' };
    if (campaign.text_fingerprint !== fingerprint) return { skipped: 'fingerprint_changed' };

    const keyCheck = await checkKeyring(db, keys, { register: true, now: clock() });
    if (keyCheck.problem === 'key_mismatch') return { skipped: 'key_mismatch' };
    if (keyCheck.problem === 'unknown_key_id') return { skipped: 'unknown_key_id' };
    if (keyCheck.problem) return { skipped: 'ledger_unavailable' };
    // the webhook is what stops a bad send: it must have been seen working before any mail goes out
    if (!(await webhookReady(db, config.campaignId))) return { skipped: 'webhook_unverified' };

    await rematchPending({ db, at: stamp(), report });
    const rows = await ledgerRows(db, config.campaignId);
    const waveRows = rows.filter((r) => r.wave === wave);
    // `resume` finishes a wave that stopped part-way while the campaign is still active (for example 'state_unreadable'). It
    // only draws the people who are not yet in the ledger, up to the wave's cap, and every gate below still applies.
    let alreadyInWave = 0;
    if (waveRows.length) {
        if (!resume) return { skipped: 'wave_already_ran' };
        if (campaign.wave_progress?.[wave]?.complete === true) return { skipped: 'wave_already_ran' };
        if (rows.some((r) => r.wave > wave)) return { skipped: 'wave_not_latest' };
        if (rows.some((r) => r.arm === 'send' && r.state === 'sending')) return { skipped: 'wave_unsettled' };
        alreadyInWave = waveRows.filter((r) => r.arm === 'send').length;
    } else if (resume) {
        return { skipped: 'nothing_to_resume' };
    }
    let previousWave = null;
    if (wave > 1) {
        const prev = rows.filter((r) => r.wave === wave - 1 && r.arm === 'send');
        const last = prev.map((r) => r.sent_at).filter(Boolean).sort().pop();
        if (!last) return { skipped: 'previous_wave_missing' };
        if (campaign.wave_progress?.[wave - 1]?.complete !== true || prev.some((r) => r.state === 'sending')) return { skipped: 'previous_wave_incomplete' };
        if (now.getTime() - Date.parse(last) < Math.max(config.settleHours, config.deliveryWaitHours) * HOUR_MS) return { skipped: 'previous_wave_settling' };
        previousWave = waveEvents(rows, wave - 1);
        // a tiny or interrupted wave is not a sample: it must have taken at least half of its cap, unless the audience ran out
        if (campaign.wave_progress?.[wave - 1]?.exhausted !== true && previousWave.accepted < Math.ceil(waveCap(wave - 1) * MIN_WAVE_SHARE)) return { skipped: 'previous_wave_too_small' };
        const decided = previousWave.delivered + previousWave.bounced;
        if (stopReason(summarize(rows), config.maxBounceRate, true) || (decided > 0 && previousWave.bounced / decided >= config.maxBounceRate)) return { skipped: 'previous_wave_not_clean' };
        if (previousWave.delivered < previousWave.accepted * config.minDeliveredShare) return { skipped: 'webhook_silent' };
    }

    const waveWant = Math.min(size, waveCap(wave));
    if (!(waveWant >= 1)) return { skipped: 'bad_size' };
    const want = waveWant - alreadyInWave; // a resumed wave never goes over its cap or its size
    if (!(want >= 1)) return { skipped: 'wave_already_full' };

    // Draw: walk the ordered audience, verify each chunk with Firebase, put each person in the send or hold-out arm.
    const { counts, candidates } = await planAudience({ db, keys, config, now });
    const toSend = [];
    let heldOut = 0;
    let unverified = 0;
    let scanned = 0;
    let ranOut = false;
    for (let i = 0; i < candidates.length && toSend.length < want; i += 100) {
        const chunk = candidates.slice(i, i + 100);
        scanned += chunk.length;
        const ok = await verifyCandidates(auth, chunk);
        unverified += chunk.length - ok.length;
        for (const p of ok) {
            if (toSend.length >= want) break;
            const variant = variantFor(config.campaignId, p.hash);
            if (isHoldout(config.campaignId, p.hash, config.holdoutPercent)) {
                const held = await db.from('update_nudge_ledger').insert({ campaign_id: config.campaignId, email_hash: p.hash, arm: 'holdout', variant, wave, state: 'held_out', key_id: keys.id, created_at: stamp() });
                if (!held.error) heldOut++;
            } else {
                toSend.push({ ...p, variant });
            }
        }
    }
    // the draw ended because there was nobody left to ask, not because the wanted size was reached
    if (toSend.length < want) ranOut = true;

    let sent = 0;
    let failedSoft = 0;
    let attempts = 0;
    let stopped = null;
    const halt = async (reason) => {
        stopped = reason;
        const written = await haltCampaign(db, sleep, config.campaignId, reason, stamp());
        if (written === 'failed') {
            // the halt itself could not be recorded: the fallback file keeps later runs from sending
            try { appendFallback(config.fallbackFile, { type: 'halt_unrecorded', id: crypto.randomUUID(), campaign: config.campaignId, reason, wave, at: stamp() }); } catch { log('Update nudge: the halt could not be recorded anywhere'); }
        }
        report('update_nudge', new Error(`campaign halted: ${reason}`), { wave });
    };
    // One cheap select of the campaign state, tried 4 times with growing pauses (STATE_READ_PAUSES_MS, 4.75 s in all).
    //   { row }               the state was read
    //   { unreadable: true }  the database did not answer (an error or an exception) on every try: a blip, nothing is known
    //   { row: null }         the database answered every time but the row is missing or has no usable state: not a blip
    const readState = async () => {
        let last = { unreadable: true };
        for (let n = 0; n <= STATE_READ_PAUSES_MS.length; n++) {
            try {
                const res = await db.from('update_nudge_campaigns').select('state,halted_reason').eq('campaign_id', config.campaignId).limit(1);
                if (res?.error) last = { unreadable: true };
                else {
                    const row = res?.data?.[0];
                    if (row && typeof row.state === 'string') return { row };
                    last = { row: null };
                }
            } catch { last = { unreadable: true }; }
            if (n < STATE_READ_PAUSES_MS.length) await sleep(STATE_READ_PAUSES_MS[n]);
        }
        return last;
    };
    // true when the run may go on. A kill or halt in the database stops it with that reason. A state that cannot be read stops
    // the run with 'state_unreadable' and writes nothing: the campaign stays active and the wave can be resumed. A row that is
    // missing or has no usable state is an inconsistency, not a blip, and halts the campaign.
    const mayGoOn = async () => {
        const seen = await readState();
        if (seen.unreadable) {
            stopped = 'state_unreadable';
            log('Update nudge: the campaign state could not be read, the run stopped without sending more (the campaign is unchanged)');
            report('update_nudge', new Error('campaign state unreadable: run stopped, campaign not halted'), { wave });
            return false;
        }
        if (!seen.row) { await halt('ledger_unavailable'); return false; }
        if (seen.row.state !== 'active') { stopped = seen.row.state === 'killed' ? 'killed' : (seen.row.halted_reason || 'halted'); return false; }
        return true;
    };
    const writeRow = (hash, patch) => confirmed(sleep, () => db.from('update_nudge_ledger').update(patch).eq('campaign_id', config.campaignId).eq('email_hash', hash).select('email_hash'));

    for (let i = 0; i < toSend.length && !stopped; i += config.batchSize) {
        if (i > 0) await sleep(config.batchPauseMs);
        await rematchPending({ db, at: stamp(), report });
        if (!(await mayGoOn())) break;
        const why = stopReason(summarize(await ledgerRows(db, config.campaignId)), config.maxBounceRate);
        if (why) { await halt(why); break; }
        if (attempts >= 5 && failedSoft / attempts > 0.05) { await halt('send_errors'); break; }

        for (const p of toSend.slice(i, i + config.batchSize)) {
            if (isKilled()) { stopped = 'killed'; break; }
            // A kill or halt written to the database (the kill command, a complaint webhook) is seen before the next mail, not
            // only at the next batch. A state that cannot be read, or is not 'active', stops the run: nothing is sent blind.
            if (!(await mayGoOn())) break;
            const mail = renderEmail({ variant: p.variant, hash: p.hash, keys, config });
            const message = { to: p.email, from: config.from, replyTo: config.replyTo || undefined, subject: mail.subject, text: mail.text, html: mail.html, headers: mail.headers, idempotencyKey: `${config.campaignId}-${p.hash}` };
            if (mailProblems(message, config).length) { await halt('content_invalid'); break; }
            const inserted = await db.from('update_nudge_ledger').insert({ campaign_id: config.campaignId, email_hash: p.hash, arm: 'send', variant: p.variant, wave, state: 'sending', key_id: keys.id, created_at: stamp() });
            if (inserted.error) {
                if (inserted.error.code === '23505') continue; // someone already has this person
                await halt('ledger_unavailable');
                break;
            }
            attempts++;
            let res;
            try {
                res = await mailer.send(message);
            } catch (err) {
                const code = String(err?.code || 'send_failed').slice(0, 60);
                if (err?.hard && (err.status === 401 || err.status === 403)) {
                    // the key or the sending domain is refused: nothing is written against the person, who stays unsent
                    const removed = await confirmedDelete(db, sleep, config.campaignId, p.hash);
                    await halt(removed ? 'provider_auth' : 'ledger_unavailable');
                    break;
                }
                if (!(await writeRow(p.hash, { state: 'failed', error_code: code }))) { await halt('ledger_unavailable'); break; }
                if (err?.hard) { await halt('provider_rejected'); break; }
                failedSoft++;
                if (config.sendDelayMs) await sleep(config.sendDelayMs);
                continue;
            }
            // The provider has the mail. From here the record MUST be confirmed.
            sent++;
            const id = res?.id || null;
            const sentAt = stamp();
            if (!(await writeRow(p.hash, { state: 'sent', provider_message_id: id, sent_at: sentAt }))) {
                try { appendFallback(config.fallbackFile, { type: 'unconfirmed', id: crypto.randomUUID(), campaign: config.campaignId, hash: p.hash, messageId: id, wave, variant: p.variant, keyId: keys.id, sentAt, at: stamp() }); } catch { log('Update nudge: the fallback file could not be written'); }
                log(`Update nudge: a mail the provider accepted is not confirmed in the ledger (message id hash ${sha(id)})`);
                await halt('ledger_unconfirmed');
                break;
            }
            if (!id) { await halt('provider_no_id'); break; }
            if (config.sendDelayMs) await sleep(config.sendDelayMs);
        }
    }

    if (!stopped) {
        await rematchPending({ db, at: stamp(), report });
        const why = stopReason(summarize(await ledgerRows(db, config.campaignId)), config.maxBounceRate, true);
        if (why) await halt(why);
    }
    if (!stopped) {
        // the wave ran to its end: the next wave may rely on it
        const fresh = await readCampaign();
        const progress = { ...(fresh?.wave_progress || {}), [wave]: { complete: true, completed_at: stamp(), wanted: waveWant, sent: alreadyInWave + sent, exhausted: ranOut, ...(resume ? { resumed: true } : {}) } };
        const marked = await confirmed(sleep, () => db.from('update_nudge_campaigns').update({ wave_progress: progress, updated_at: stamp() }).eq('campaign_id', config.campaignId).select('campaign_id'));
        if (!marked) await halt('ledger_unavailable');
    }
    const summary = { wave, wanted: waveWant, ...(resume ? { resumed: true, alreadyInWave } : {}), exhausted: ranOut && !stopped, scanned, sent, failed: failedSoft, heldOut, skippedUnverified: unverified, stopped, audience: counts, previousWave };
    log(`Update nudge wave ${wave}: ${sent} sent, ${heldOut} held out, ${unverified} not verified, ${failedSoft} failed${stopped ? `, stopped: ${stopped}` : ''}`);
    return summary;
}

async function confirmedDelete(db, sleep, campaignId, hash) {
    for (let n = 1; n <= WRITE_TRIES; n++) {
        try {
            const res = await db.from('update_nudge_ledger').delete().eq('campaign_id', campaignId).eq('email_hash', hash).select('email_hash');
            if (!res.error) return true;
        } catch { /* retried */ }
        if (n < WRITE_TRIES) await sleep(200 * n);
    }
    return false;
}
