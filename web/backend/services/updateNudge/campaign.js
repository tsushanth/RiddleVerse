// Runs one wave of the update-nudge email campaign. Only an operator command calls this (scripts/updateNudge.js); no
// timer does. A send needs: the switch on, no kill switch, a configured sender and postal address, and an approved-text
// fingerprint equal to the fingerprint of the wording in template.js. Each person is written to the ledger (address hash
// only) BEFORE the mail goes out, so nobody is mailed twice, and the run stops on a complaint, a bounce rate over the
// limit, repeated send errors or the kill switch.
import { sendProblems, FIRST_WAVE_MAX, WAVE_MAX } from './config.js';
import { isHoldout, variantFor } from './tokens.js';
import { planAudience, verifyCandidates, allRows } from './audience.js';
import { renderEmail, templateFingerprint } from './template.js';

const HOUR_MS = 3600 * 1000;
const MIN_SAMPLE = 50;       // bounce RATE is judged from this many mails; below it, ...
const MAX_BOUNCES_SMALL = 5; // ... this many bounces stop the run anyway
const SENT_STATES = new Set(['sent', 'bounced', 'complained']);

export async function ledgerRows(db, campaignId) {
    return allRows((a, b) => db.from('update_nudge_ledger').select('*').eq('campaign_id', campaignId).order('email_hash', { ascending: true }).range(a, b), 'ledger');
}

export function summarize(rows) {
    const send = rows.filter((r) => r.arm === 'send');
    const sentRows = send.filter((r) => SENT_STATES.has(r.state));
    const bounced = send.filter((r) => r.state === 'bounced' || r.bounced_at).length;
    const complained = send.filter((r) => r.state === 'complained' || r.complained_at).length;
    const sentAt = send.map((r) => r.sent_at).filter(Boolean).sort();
    return {
        sent: sentRows.length, bounced, complained, failed: send.filter((r) => r.state === 'failed').length,
        delivered: send.filter((r) => r.delivered_at).length, clicked: send.filter((r) => r.clicked_at).length,
        unsubscribed: send.filter((r) => r.unsubscribed_at).length, heldOut: rows.filter((r) => r.arm === 'holdout').length,
        bounceRate: sentRows.length ? bounced / sentRows.length : 0, lastSentAt: sentAt.length ? sentAt[sentAt.length - 1] : null,
    };
}

export async function campaignStats(db, campaignId) {
    return summarize(await ledgerRows(db, campaignId));
}

/** Why a campaign must stop given its numbers, or null. `final` judges a finished wave with no minimum sample. */
export function stopReason(stats, maxBounceRate, final = false) {
    if (stats.complained > 0) return 'complaint';
    if (stats.bounced >= MAX_BOUNCES_SMALL && stats.bounceRate > maxBounceRate) return 'bounce_rate';
    if ((final || stats.sent >= MIN_SAMPLE) && stats.sent > 0 && stats.bounceRate > maxBounceRate) return 'bounce_rate';
    if (stats.bounced >= MAX_BOUNCES_SMALL) return 'bounce_rate';
    return null;
}

async function setCampaignState(db, campaignId, state, reason, now) {
    await db.from('update_nudge_campaigns').update({ state, halted_reason: reason || null, updated_at: now.toISOString() }).eq('campaign_id', campaignId);
}

export async function runWave({ db, auth, mailer, keys, config, wave, size, now = new Date(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), log = () => {}, isKilled = () => false, report = () => {} }) {
    const problems = sendProblems(config);
    if (problems.length) return { skipped: 'not_configured', problems };
    if (!keys || !mailer || !auth) return { skipped: 'not_configured', problems: ['mailer, auth or keys missing'] };
    if (isKilled()) return { skipped: 'killed' };
    const fingerprint = templateFingerprint();
    if (config.approvedFingerprint !== fingerprint) return { skipped: 'text_not_approved' };
    if (!Number.isInteger(wave) || wave < 1) return { skipped: 'bad_wave' };

    // The campaign row records which wording was approved when it started.
    const readCampaign = async () => (await db.from('update_nudge_campaigns').select('*').eq('campaign_id', config.campaignId).limit(1)).data?.[0] || null;
    let campaign = await readCampaign();
    if (!campaign) {
        const made = await db.from('update_nudge_campaigns').insert({ campaign_id: config.campaignId, text_fingerprint: fingerprint, target_build: config.targetBuild, state: 'active', created_at: now.toISOString(), updated_at: now.toISOString() });
        if (made.error && made.error.code !== '23505') return { skipped: 'ledger_unavailable' };
        campaign = await readCampaign();
        if (!campaign) return { skipped: 'ledger_unavailable' };
    }
    if (campaign.state === 'halted') return { skipped: 'halted' };
    if (campaign.state === 'killed') return { skipped: 'killed' };
    if (campaign.text_fingerprint !== fingerprint) return { skipped: 'fingerprint_changed' };

    const rows = await ledgerRows(db, config.campaignId);
    if (rows.some((r) => r.wave === wave)) return { skipped: 'wave_already_ran' };
    if (wave > 1) {
        const prev = rows.filter((r) => r.wave === wave - 1 && r.arm === 'send');
        const last = prev.map((r) => r.sent_at).filter(Boolean).sort().pop();
        if (!last) return { skipped: 'previous_wave_missing' };
        if (now.getTime() - Date.parse(last) < config.settleHours * HOUR_MS) return { skipped: 'previous_wave_settling' };
        if (stopReason(summarize(rows), config.maxBounceRate, true)) return { skipped: 'previous_wave_not_clean' };
    }

    const want = wave === 1 ? Math.min(size, FIRST_WAVE_MAX) : Math.min(size, WAVE_MAX);
    if (!(want >= 1)) return { skipped: 'bad_size' };

    // Draw: walk the ordered audience, verify each chunk with Firebase, put each person in the send or hold-out arm.
    const { counts, candidates } = await planAudience({ db, keys, config, now });
    const toSend = [];
    let heldOut = 0;
    let unverified = 0;
    let scanned = 0;
    for (let i = 0; i < candidates.length && toSend.length < want; i += 100) {
        const chunk = candidates.slice(i, i + 100);
        scanned += chunk.length;
        const ok = await verifyCandidates(auth, chunk);
        unverified += chunk.length - ok.length;
        for (const p of ok) {
            if (toSend.length >= want) break;
            const variant = variantFor(config.campaignId, p.hash);
            if (isHoldout(config.campaignId, p.hash, config.holdoutPercent)) {
                const held = await db.from('update_nudge_ledger').insert({ campaign_id: config.campaignId, email_hash: p.hash, arm: 'holdout', variant, wave, state: 'held_out', created_at: now.toISOString() });
                if (!held.error) heldOut++;
            } else {
                toSend.push({ ...p, variant });
            }
        }
    }

    let sent = 0;
    let failedSoft = 0;
    let attempts = 0;
    let stopped = null;
    const halt = async (reason) => {
        stopped = reason;
        await setCampaignState(db, config.campaignId, 'halted', reason, now);
        report('update_nudge', new Error(`campaign halted: ${reason}`), { wave });
    };

    for (let i = 0; i < toSend.length && !stopped; i += config.batchSize) {
        if (i > 0) await sleep(config.batchPauseMs);
        if (isKilled()) { stopped = 'killed'; break; }
        const row = await readCampaign();
        if (row && (row.state === 'halted' || row.state === 'killed')) { stopped = row.state === 'killed' ? 'killed' : 'halted'; break; }
        const why = stopReason(summarize(await ledgerRows(db, config.campaignId)), config.maxBounceRate);
        if (why) { await halt(why); break; }
        if (attempts >= 5 && failedSoft / attempts > 0.05) { await halt('send_errors'); break; }

        for (const p of toSend.slice(i, i + config.batchSize)) {
            const entry = { campaign_id: config.campaignId, email_hash: p.hash, arm: 'send', variant: p.variant, wave, state: 'sending', created_at: now.toISOString() };
            const inserted = await db.from('update_nudge_ledger').insert(entry);
            if (inserted.error) {
                if (inserted.error.code === '23505') continue; // someone already has this person
                await halt('ledger_unavailable');
                break;
            }
            const mail = renderEmail({ variant: p.variant, hash: p.hash, keys, config });
            attempts++;
            try {
                const res = await mailer.send({ to: p.email, from: config.from, replyTo: config.replyTo || undefined, subject: mail.subject, text: mail.text, html: mail.html, headers: mail.headers });
                await db.from('update_nudge_ledger').update({ state: 'sent', provider_message_id: res?.id || null, sent_at: now.toISOString() }).eq('campaign_id', config.campaignId).eq('email_hash', p.hash);
                sent++;
            } catch (err) {
                const code = String(err?.code || 'send_failed').slice(0, 60);
                if (err?.hard) {
                    await db.from('update_nudge_ledger').update({ state: 'bounced', bounced_at: now.toISOString(), error_code: code }).eq('campaign_id', config.campaignId).eq('email_hash', p.hash);
                } else {
                    failedSoft++;
                    await db.from('update_nudge_ledger').update({ state: 'failed', error_code: code }).eq('campaign_id', config.campaignId).eq('email_hash', p.hash);
                }
            }
            if (config.sendDelayMs) await sleep(config.sendDelayMs);
        }
    }

    if (!stopped) {
        const why = stopReason(summarize(await ledgerRows(db, config.campaignId)), config.maxBounceRate, true);
        if (why) await halt(why);
    }
    const summary = { wave, wanted: want, scanned, sent, failed: failedSoft, heldOut, skippedUnverified: unverified, stopped, audience: counts };
    log(`Update nudge wave ${wave}: ${sent} sent, ${heldOut} held out, ${unverified} not verified, ${failedSoft} failed${stopped ? `, stopped: ${stopped}` : ''}`);
    return summary;
}
