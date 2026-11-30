// Every list the audience depends on must be read completely or the run must stop. The fake database answers at most a
// fixed number of rows per request (1,000 like the hosted API, and 500 to show that a smaller limit is handled too), and
// the lists are longer than one answer: 1,102 and 2,500.
import test from 'node:test';
import assert from 'node:assert/strict';
import { planAudience } from '../services/updateNudge/audience.js';
import { outcomeReport } from '../services/updateNudge/report.js';
import { ledgerRows } from '../services/updateNudge/campaign.js';
import { emailHash } from '../services/updateNudge/tokens.js';
import { keys, NOW, daysAgo, cfg, world, fakeMailer, run } from './helpers/nudgeKit.js';

const N = 2700;
const hashOf = (i) => emailHash(`player${i}@mail.test`, keys);
const audience = (w) => planAudience({ db: w.db, keys, config: cfg(), now: NOW });

for (const maxRows of [1000, 500]) {
    for (const size of [1102, 2500]) {
        const label = `(max ${maxRows} rows per answer, list of ${size})`;

        test(`suppression list is read in full ${label}`, async () => {
            const w = world(N, () => ({}), { db: { maxRows } });
            for (let i = 0; i < size; i++) w.db.store.update_nudge_suppressions.push({ email_hash: hashOf(i), reason: 'unsubscribe' });
            const { counts } = await audience(w);
            assert.equal(counts.suppressed, size);
            assert.equal(counts.eligible, N - size);
        });

        test(`marketing opt-outs are read in full ${label}`, async () => {
            const w = world(N, () => ({}), { db: { maxRows } });
            for (let i = 0; i < size; i++) w.db.store.user_notification_preferences.push({ user_email: `player${i}@mail.test`, marketing_notifications: false });
            const { counts } = await audience(w);
            assert.equal(counts.marketingOptedOut, size);
            assert.equal(counts.eligible, N - size);
        });

        test(`the iOS list is read in full ${label}`, async () => {
            const w = world(N, () => ({}), { db: { maxRows } });
            for (let i = 0; i < size; i++) w.db.store.user_notification_tokens.push({ id: 100000 + i, user_email: `player${i}@mail.test`, user_id: `x${i}`, platform: 'ios', is_active: false, last_used: daysAgo(400) });
            const { counts } = await audience(w);
            assert.equal(counts.alsoIos, size);
            assert.equal(counts.eligible, N - size);
        });

        test(`ledger exclusions (30 days, this campaign, past bounces) are read in full ${label}`, async () => {
            const w = world(N, () => ({}), { db: { maxRows } });
            for (let i = 0; i < size; i++) w.db.store.update_nudge_ledger.push({ campaign_id: 'older', email_hash: hashOf(i), arm: 'send', wave: 1, state: 'sent', sent_at: daysAgo(3) });
            assert.equal((await audience(w)).counts.emailedRecently, size);
            const w2 = world(N, () => ({}), { db: { maxRows } });
            for (let i = 0; i < size; i++) w2.db.store.update_nudge_ledger.push({ campaign_id: 'update_nudge_1', email_hash: hashOf(i), arm: 'holdout', wave: 1, state: 'held_out', created_at: daysAgo(400) });
            assert.equal((await audience(w2)).counts.inThisCampaign, size);
            const w3 = world(N, () => ({}), { db: { maxRows } });
            for (let i = 0; i < size; i++) w3.db.store.update_nudge_ledger.push({ campaign_id: 'older', email_hash: hashOf(i), arm: 'send', wave: 1, state: 'bounced', bounced_at: daysAgo(200) });
            assert.equal((await audience(w3)).counts.eligible, N - size);
        });

        test(`the token list itself is read in full ${label}`, async () => {
            const w = world(size, () => ({}), { db: { maxRows } });
            const { counts } = await audience(w);
            assert.equal(counts.tokenRows, size);
            assert.equal(counts.eligible, size);
        });
    }
}

test('the whole campaign ledger and the report read every row', async () => {
    const w = world(40, () => ({}), { db: { maxRows: 500 } });
    for (let i = 0; i < 1302; i++) w.db.store.update_nudge_ledger.push({ campaign_id: 'update_nudge_1', email_hash: hashOf(5000 + i), arm: 'send', wave: 1, state: 'sent', sent_at: daysAgo(2) });
    assert.equal((await ledgerRows(w.db, 'update_nudge_1')).length, 1302);
    const tokens = w.db.store.user_notification_tokens;
    for (let i = 0; i < 1302; i++) tokens.push({ id: 7000 + i, user_email: `report${i}@mail.test`, platform: 'android', is_active: true, last_used: daysAgo(1) });
    const r = await outcomeReport({ db: w.db, keys, config: cfg() });
    assert.equal(r.send.n, 1302);
});

test('a short or missing page fails closed instead of using a partial list', async () => {
    // the server quietly drops one row from each page
    const w = world(1200, () => ({}), { db: { tamper: (name, rows) => (name === 'update_nudge_suppressions' ? rows.slice(1) : rows) } });
    for (let i = 0; i < 20; i++) w.db.store.update_nudge_suppressions.push({ email_hash: hashOf(i), reason: 'unsubscribe' });
    await assert.rejects(audience(w), /suppression/);
    // a run aborts before it sends anything
    const mailer = fakeMailer();
    await assert.rejects(run(w, { mailer }), /suppression/);
    assert.equal(mailer.sent.length, 0);
    assert.equal(w.db.store.update_nudge_ledger.length, 0);
});

test('a server that answers an empty page before the count is reached fails closed', async () => {
    const w = world(30, () => ({}), { db: { maxRows: 0 } });
    await assert.rejects(audience(w), /token/);
});

test('a list that changes while it is read is read again; one that keeps changing aborts', async () => {
    let grown = false;
    const growing = world(1200, () => ({}), {
        db: { tamper: (name, rows) => { if (name === 'update_nudge_suppressions' && !grown) { grown = true; growing.db.store.update_nudge_suppressions.push({ email_hash: hashOf(1150), reason: 'unsubscribe' }); } return rows; } },
    });
    for (let i = 0; i < 1100; i++) growing.db.store.update_nudge_suppressions.push({ email_hash: hashOf(i), reason: 'unsubscribe' });
    assert.equal((await audience(growing)).counts.suppressed, 1101);
    let n = 5000;
    const churn = world(1200, () => ({}), {
        db: { tamper: (name, rows) => { if (name === 'update_nudge_suppressions') churn.db.store.update_nudge_suppressions.push({ email_hash: hashOf(n++), reason: 'unsubscribe' }); return rows; } },
    });
    for (let i = 0; i < 1100; i++) churn.db.store.update_nudge_suppressions.push({ email_hash: hashOf(i), reason: 'unsubscribe' });
    await assert.rejects(audience(churn), /changed while/);
});

test('a database error while reading a list aborts the run', async () => {
    const w = world(30, () => ({}), { db: { failOn: { 'select user_notification_preferences': { code: 'XX000', message: 'down' } } } });
    await assert.rejects(audience(w), /preference/);
});

test('a server that answers more rows than the count says fails closed', async () => {
    const w = world(30, () => ({}), { db: { tamper: (name, rows) => (name === 'user_notification_preferences' ? [...rows, { user_email: 'extra@mail.test' }] : rows) } });
    w.db.store.user_notification_preferences.push({ user_email: 'player1@mail.test', marketing_notifications: false });
    await assert.rejects(audience(w), /preference.*row count/);
});

test('an answer without a row count fails closed', async () => {
    const w = world(30, () => ({}), { db: { noCount: true } });
    await assert.rejects(audience(w), /no row count/);
});
