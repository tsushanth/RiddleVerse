// A kill or a complaint halt is final: a later halt (for example an unconfirmed ledger write in the same batch) must not
// overwrite it, and `reconcile` must never re-open a campaign that was killed or halted for a complaint.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { reconcile } from '../services/updateNudge/reconcile.js';
import { appendFallback, unreconciled } from '../services/updateNudge/fallback.js';
import { NOW, later, cfg, world, fakeMailer, run, deliver, heal } from './helpers/nudgeKit.js';

const campaignRow = (w) => w.db.store.update_nudge_campaigns[0];
const ledger = (w) => w.db.store.update_nudge_ledger;
const failSentWrite = (w) => { w.db.failOn['update update_nudge_ledger'] = (n, row) => (row && row.state === 'sent' ? { code: 'XX000', message: 'boom' } : null); };

/** The recheck's probe: something stops the campaign at mail 2, and the next ledger confirmation fails. */
async function interrupted(kind) {
    const w = world(400);
    const config = cfg();
    const mailer = fakeMailer({
        onSend: async (_msg, k) => {
            if (k !== 2) return;
            if (kind === 'killed') {
                campaignRow(w).state = 'killed';
            } else {
                Object.assign(ledger(w).find((x) => x.provider_message_id === 'msg_1'), { state: 'complained', complained_at: NOW.toISOString() });
                campaignRow(w).state = 'halted';
                campaignRow(w).halted_reason = 'complaint';
            }
            failSentWrite(w);
        },
    });
    const r = await run(w, { mailer, wave: 1, size: 100, config });
    return { w, mailer, config, r };
}

for (const kind of ['killed', 'complaint']) {
    test(`a later ledger_unconfirmed halt does not overwrite a ${kind} campaign (probe M2-i-${kind})`, async () => {
        const { w, mailer, r } = await interrupted(kind);
        assert.equal(mailer.sent.length, 2);
        assert.ok(r.stopped);
        if (kind === 'killed') {
            assert.equal(campaignRow(w).state, 'killed');
            assert.equal(campaignRow(w).halted_reason ?? null, null);
        } else {
            assert.equal(campaignRow(w).state, 'halted');
            assert.equal(campaignRow(w).halted_reason, 'complaint');
        }
    });

    test(`the halt that lost to a ${kind} state is treated as recorded: no halt_unrecorded entry`, async () => {
        const { config } = await interrupted(kind);
        const entries = fs.readFileSync(config.fallbackFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
        assert.deepEqual(entries.map((e) => e.type), ['unconfirmed'], 'only the unconfirmed mail is kept for reconcile');
    });

    test(`reconcile settles the unconfirmed mail but never re-opens a ${kind} campaign, and wave 2 stays refused (probe M2-i-${kind})`, async () => {
        const { w, mailer, config } = await interrupted(kind);
        heal(w);
        const rec = await reconcile({ db: w.db, config, now: later(30) });
        assert.equal(rec.reconciled, 1);
        assert.equal(rec.resumed, false);
        assert.equal(campaignRow(w).state, kind === 'killed' ? 'killed' : 'halted');
        deliver(w, 1);
        const next = await run(w, { mailer, wave: 2, size: 500, config, now: later(72) });
        assert.ok(next.skipped, 'wave 2 must not send');
        assert.equal(mailer.sent.length, 2);
    });
}

test('reconcile refuses to resume a ledger_unconfirmed halt when any ledger row has a complaint, and says so', async () => {
    const w = world(400);
    const config = cfg();
    const mailer = fakeMailer();
    failSentWrite(w);
    const r = await run(w, { mailer, wave: 1, size: 100, config });
    assert.equal(r.stopped, 'ledger_unconfirmed');
    assert.equal(campaignRow(w).halted_reason, 'ledger_unconfirmed');
    heal(w);
    // a complaint reached the ledger (state or timestamp) while the campaign was halted for the other reason
    const row = ledger(w).find((x) => x.arm === 'send');
    Object.assign(row, { complained_at: NOW.toISOString() });
    const rec = await reconcile({ db: w.db, config, now: later(30) });
    assert.equal(rec.resumed, false);
    assert.equal(rec.resumeRefused, 'complaint');
    assert.equal(campaignRow(w).state, 'halted');
});

test('a complaint recorded only as state=complained also blocks the resume', async () => {
    const w = world(400);
    const config = cfg();
    failSentWrite(w);
    await run(w, { mailer: fakeMailer(), wave: 1, size: 100, config });
    heal(w);
    ledger(w).push({ campaign_id: config.campaignId, email_hash: 'z'.repeat(16), arm: 'send', wave: 1, state: 'complained', key_id: 'k1', sent_at: NOW.toISOString() });
    const rec = await reconcile({ db: w.db, config, now: later(30) });
    assert.equal(rec.resumed, false);
    assert.equal(rec.resumeRefused, 'complaint');
});

test('reconcile still resumes a clean ledger_unconfirmed halt (no complaint, nothing unsettled)', async () => {
    const w = world(400);
    const config = cfg();
    failSentWrite(w);
    await run(w, { mailer: fakeMailer(), wave: 1, size: 100, config });
    heal(w);
    const rec = await reconcile({ db: w.db, config, now: later(30) });
    assert.equal(rec.resumed, true);
    assert.equal(rec.resumeRefused ?? null, null);
    assert.equal(campaignRow(w).state, 'active');
});

test('reconcile does not resume when the ledger cannot be read for the complaint check', async () => {
    const w = world(400);
    const config = cfg();
    failSentWrite(w);
    await run(w, { mailer: fakeMailer(), wave: 1, size: 100, config });
    heal(w);
    const orig = w.db.from.bind(w.db);
    w.db.from = (t) => {
        const q = orig(t);
        if (t === 'update_nudge_ledger') {
            const order = q.order.bind(q);
            // only the complete, ordered read of the campaign's rows fails; the single-row lookups work
            q.order = (...a) => { const x = order(...a); x.then = (res) => Promise.resolve({ data: null, error: { code: 'XX000' } }).then(res); return x; };
        }
        return q;
    };
    const rec = await reconcile({ db: w.db, config, now: later(30) });
    assert.equal(rec.resumed, false);
    assert.equal(rec.resumeRefused, 'ledger_unreadable');
    assert.equal(campaignRow(w).state, 'halted');
});

test('the resume write is conditional: a kill that lands between the read and the write is not undone', async () => {
    const w = world(400);
    const config = cfg();
    failSentWrite(w);
    await run(w, { mailer: fakeMailer(), wave: 1, size: 100, config });
    heal(w);
    // the operator kills the campaign right after reconcile has read it as halted/ledger_unconfirmed
    const orig = w.db.from.bind(w.db);
    let armed = false;
    w.db.from = (t) => {
        const q = orig(t);
        if (t === 'update_nudge_campaigns') {
            const upd = q.update.bind(q);
            q.update = (row) => { if (row.state === 'active' && !armed) { armed = true; campaignRow(w).state = 'killed'; } return upd(row); };
        }
        return q;
    };
    const rec = await reconcile({ db: w.db, config, now: later(30) });
    assert.equal(rec.resumed, false);
    assert.equal(campaignRow(w).state, 'killed');
});

test('a halt_unrecorded entry does not overwrite a campaign that is already killed or halted for another reason', async () => {
    for (const [state, reason] of [['killed', 'operator'], ['halted', 'complaint']]) {
        const w = world(10);
        const config = cfg();
        w.db.store.update_nudge_campaigns.push({ campaign_id: config.campaignId, state, halted_reason: reason, wave_progress: {} });
        appendFallback(config.fallbackFile, { type: 'halt_unrecorded', id: 'h1', campaign: config.campaignId, reason: 'ledger_unconfirmed', wave: 1, at: NOW.toISOString() });
        const rec = await reconcile({ db: w.db, config, now: later(1) });
        assert.equal(campaignRow(w).state, state);
        assert.equal(campaignRow(w).halted_reason, reason);
        assert.equal(rec.rehalted, 0);
        assert.equal(rec.remaining, 0, 'an already halted or killed campaign counts as settled');
        assert.deepEqual(unreconciled(config.fallbackFile, config.campaignId), []);
    }
});

test('a halt_unrecorded entry still halts an active campaign', async () => {
    const w = world(10);
    const config = cfg();
    w.db.store.update_nudge_campaigns.push({ campaign_id: config.campaignId, state: 'active', halted_reason: null, wave_progress: {} });
    appendFallback(config.fallbackFile, { type: 'halt_unrecorded', id: 'h1', campaign: config.campaignId, reason: 'bounce_rate', wave: 1, at: NOW.toISOString() });
    const rec = await reconcile({ db: w.db, config, now: later(1) });
    assert.equal(rec.rehalted, 1);
    assert.equal(campaignRow(w).state, 'halted');
    assert.equal(campaignRow(w).halted_reason, 'bounce_rate');
});

test('a halt_unrecorded entry stays open when the campaign row cannot be read', async () => {
    const w = world(10);
    const config = cfg();
    w.db.store.update_nudge_campaigns.push({ campaign_id: config.campaignId, state: 'active', halted_reason: null, wave_progress: {} });
    appendFallback(config.fallbackFile, { type: 'halt_unrecorded', id: 'h1', campaign: config.campaignId, reason: 'bounce_rate', wave: 1, at: NOW.toISOString() });
    w.db.failOn['update update_nudge_campaigns'] = { code: 'XX000' };
    w.db.failOn['select update_nudge_campaigns'] = { code: 'XX000' };
    const rec = await reconcile({ db: w.db, config, now: later(1) });
    assert.equal(rec.remaining, 1);
});

test('a complaint event never overwrites a killed campaign', async () => {
    const { createHandlers } = await import('../services/updateNudge/handlers.js');
    const { keys } = await import('./helpers/nudgeKit.js');
    const w = world(3);
    const config = cfg();
    w.db.store.update_nudge_campaigns.push({ campaign_id: config.campaignId, state: 'killed', halted_reason: 'operator', wave_progress: {} });
    w.db.store.update_nudge_ledger.push({ campaign_id: config.campaignId, email_hash: 'h'.repeat(16), arm: 'send', wave: 1, state: 'sent', provider_message_id: 'msg_x', sent_at: NOW.toISOString(), key_id: 'k1' });
    const { applyEvent } = await import('../services/updateNudge/events.js');
    await applyEvent({ db: w.db, row: ledger(w)[0], type: 'email.complained', at: NOW.toISOString() });
    assert.equal(campaignRow(w).state, 'killed');
    assert.equal(campaignRow(w).halted_reason, 'operator');
    assert.equal(ledger(w)[0].state, 'complained', 'the complaint itself is still recorded');
    assert.ok(createHandlers && keys);
});

test('kill still always wins over a halt: killCampaign overwrites any state', async () => {
    const { killCampaign } = await import('../services/updateNudge/campaign.js');
    const w = world(3);
    w.db.store.update_nudge_campaigns.push({ campaign_id: 'update_nudge_1', state: 'halted', halted_reason: 'complaint', wave_progress: {} });
    assert.deepEqual(await killCampaign(w.db, 'update_nudge_1'), { killed: true });
    assert.equal(campaignRow(w).state, 'killed');
});
