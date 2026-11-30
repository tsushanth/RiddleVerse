// Who counts as already contacted, across campaigns: a mail that may have gone out (sending, failed) counts for 30 days
// even without a send time; an address that bounced or complained is never mailed again; a new campaign id changes nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { planAudience } from '../services/updateNudge/audience.js';
import { emailHash } from '../services/updateNudge/tokens.js';
import { keys, NOW, daysAgo, cfg, world, fakeMailer, run } from './helpers/nudgeKit.js';

const h = (i) => emailHash(`player${i}@mail.test`, keys);
const second = cfg({ UPDATE_NUDGE_CAMPAIGN: 'update_nudge_2' });
const eligible = async (w, config = second) => (await planAudience({ db: w.db, keys, config, now: NOW })).candidates.map((c) => c.email).sort();
const row = (i, extra) => ({ campaign_id: 'old_campaign', email_hash: h(i), arm: 'send', wave: 1, ...extra });

test('a mail left in the sending state counts as contacted for 30 days, using created_at', async () => {
    const w = world(4);
    w.db.store.update_nudge_ledger.push(row(0, { state: 'sending', created_at: daysAgo(2) }));
    w.db.store.update_nudge_ledger.push(row(1, { state: 'sending', created_at: daysAgo(29) }));
    w.db.store.update_nudge_ledger.push(row(2, { state: 'sending', created_at: daysAgo(31) }));
    assert.deepEqual(await eligible(w), ['player2@mail.test', 'player3@mail.test']);
});

test('a mail that failed (it may have been accepted) counts as contacted for 30 days', async () => {
    const w = world(3);
    w.db.store.update_nudge_ledger.push(row(0, { state: 'failed', error_code: 'timeout', created_at: daysAgo(3) }));
    w.db.store.update_nudge_ledger.push(row(1, { state: 'failed', error_code: 'timeout', created_at: daysAgo(40) }));
    assert.deepEqual(await eligible(w), ['player1@mail.test', 'player2@mail.test']);
});

test('sent_at still decides when a mail has one, even if created_at is older', async () => {
    const w = world(3);
    w.db.store.update_nudge_ledger.push(row(0, { state: 'sent', sent_at: daysAgo(10), created_at: daysAgo(40) }));
    w.db.store.update_nudge_ledger.push(row(1, { state: 'sent', sent_at: daysAgo(35), created_at: daysAgo(36) }));
    assert.deepEqual(await eligible(w), ['player1@mail.test', 'player2@mail.test']);
});

test('hold-out rows are not contacted people', async () => {
    const w = world(2);
    w.db.store.update_nudge_ledger.push(row(0, { arm: 'holdout', state: 'held_out', created_at: daysAgo(2) }));
    assert.deepEqual(await eligible(w), ['player0@mail.test', 'player1@mail.test']);
});

test('an address that hard-bounced in any past campaign is never mailed again', async () => {
    const w = world(4);
    w.db.store.update_nudge_ledger.push(row(0, { state: 'bounced', bounced_at: daysAgo(60), sent_at: null }));
    w.db.store.update_nudge_ledger.push(row(1, { state: 'bounced', bounced_at: daysAgo(900), sent_at: daysAgo(901) }));
    w.db.store.update_nudge_ledger.push(row(2, { state: 'complained', complained_at: daysAgo(400) }));
    assert.deepEqual(await eligible(w), ['player3@mail.test']);
    const { counts } = await planAudience({ db: w.db, keys, config: second, now: NOW });
    assert.equal(counts.permanentlyExcluded, 3);
});

test('a new campaign id does not re-mail anyone who bounced, complained or is still sending', async () => {
    const w = world(400);
    for (let i = 0; i < 20; i++) w.db.store.update_nudge_ledger.push(row(i, { state: i < 8 ? 'bounced' : i < 14 ? 'complained' : 'sending', created_at: daysAgo(20), bounced_at: i < 8 ? daysAgo(19) : undefined }));
    const mailer = fakeMailer();
    const r = await run(w, { mailer, config: second, size: 100 });
    assert.equal(r.sent, 100);
    const banned = new Set(Array.from({ length: 20 }, (_, i) => `player${i}@mail.test`));
    assert.ok(mailer.sent.every((m) => !banned.has(m.to)));
});

test('the suppression list is permanent: a row of any age excludes the person', async () => {
    const w = world(3);
    w.db.store.update_nudge_suppressions.push({ email_hash: h(1), reason: 'bounce', created_at: daysAgo(1000) });
    assert.deepEqual(await eligible(w), ['player0@mail.test', 'player2@mail.test']);
});

test('a person already in this campaign (any state, any age) is excluded', async () => {
    const w = world(3);
    w.db.store.update_nudge_ledger.push({ campaign_id: 'update_nudge_1', email_hash: h(0), arm: 'send', wave: 1, state: 'failed', created_at: daysAgo(100) });
    const mine = cfg();
    assert.deepEqual(await eligible(w, mine), ['player1@mail.test', 'player2@mail.test']);
    assert.equal((await planAudience({ db: w.db, keys, config: mine, now: NOW })).counts.inThisCampaign, 1);
});

test('a Firebase account that is disabled is never mailed', async () => {
    const w = world(30, (i) => (i % 3 === 0 ? { disabled: true } : {}));
    const mailer = fakeMailer();
    await run(w, { mailer, size: 100 });
    assert.ok(mailer.sent.length > 0);
    assert.ok(mailer.sent.every((m) => Number(m.to.match(/player(\d+)/)[1]) % 3 !== 0));
});
