// A mail the provider accepted must always end up in the ledger. If it cannot be recorded, the run stops, the message id
// is kept somewhere durable, and nothing more is sent in that campaign until the record is reconciled.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { campaignStats } from '../services/updateNudge/campaign.js';
import { fakeSupabase } from './helpers/fakeSupabase.js';
import { NOW, PK, cfg, world, fakeMailer, run, tmpFile } from './helpers/nudgeKit.js';

const ERR = { code: 'XX000', message: 'database unavailable' };
const readLines = (file) => fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const sendRows = (w) => w.db.store.update_nudge_ledger.filter((x) => x.arm === 'send');

test('a ledger write that fails after the provider accepted the mail stops the run and keeps the message id', async () => {
    const file = tmpFile();
    const w = world(300, () => ({}), { db: { failOn: { 'update update_nudge_ledger': ERR } } });
    const mailer = fakeMailer();
    const r = await run(w, { mailer, config: cfg({ UPDATE_NUDGE_FALLBACK_FILE: file }) });
    assert.equal(r.stopped, 'ledger_unconfirmed');
    assert.equal(mailer.sent.length, 1, 'not one more mail after the first unrecorded one');
    const camp = w.db.store.update_nudge_campaigns[0];
    assert.equal(camp.state, 'halted');
    assert.equal(camp.halted_reason, 'ledger_unconfirmed');
    // the message id is in the durable fallback file, with the person's hash and wave, and never an address
    const lines = readLines(file);
    assert.equal(lines.length, 1);
    assert.equal(lines[0].messageId, 'msg_1');
    assert.equal(lines[0].campaign, 'update_nudge_1');
    assert.match(lines[0].hash, /^[0-9a-f]{32}$/);
    assert.ok(!fs.readFileSync(file, 'utf8').includes('@'));
    // the process log carries only a hash of the id
    const log = r.logs.join('\n');
    assert.ok(!log.includes('msg_1'));
    assert.ok(log.includes(crypto.createHash('sha256').update('msg_1').digest('hex').slice(0, 16)));
});

test('unrecorded mails count in the bounce-rate denominator, so they cannot hide a bad list', async () => {
    const w = world(300, () => ({}), { db: { failOn: { 'update update_nudge_ledger': ERR } } });
    await run(w, { mailer: fakeMailer() });
    const stats = await campaignStats(w.db, 'update_nudge_1');
    assert.equal(stats.sent, 0);
    assert.equal(stats.unconfirmed, 1);
    assert.equal(stats.attempted, 1);
    // 1 bounce among 1 unconfirmed mail is a 100 percent rate, not "no sent mails"
    w.db.store.update_nudge_ledger.push({ campaign_id: 'update_nudge_1', email_hash: 'b'.repeat(32), arm: 'send', wave: 1, state: 'bounced', bounced_at: NOW.toISOString() });
    const withBounce = await campaignStats(w.db, 'update_nudge_1');
    assert.equal(withBounce.attempted, 2);
    assert.equal(withBounce.bounceRate, 0.5);
});

test('a write that fails twice and then works is retried and the run carries on', async () => {
    const w = world(300, () => ({}), { db: { failOn: { 'update update_nudge_ledger': (n) => (n <= 2 ? ERR : null) } } });
    const mailer = fakeMailer();
    const r = await run(w, { mailer, size: 30 });
    assert.equal(r.stopped, null);
    assert.equal(r.sent, 30);
    assert.ok(sendRows(w).every((x) => x.state === 'sent' && x.provider_message_id));
});

test('an update that matches no row is a failure, not a success', async () => {
    const w = world(300);
    const mailer = fakeMailer({ onSend: async (m, n) => { if (n === 1) w.db.store.update_nudge_ledger = w.db.store.update_nudge_ledger.filter((x) => x.arm !== 'send'); } });
    const r = await run(w, { mailer });
    assert.equal(r.stopped, 'ledger_unconfirmed');
    assert.equal(mailer.sent.length, 1);
});

test('a ledger write that fails when recording a refused mail also stops the run', async () => {
    const w = world(300, () => ({}), { db: { failOn: { 'update update_nudge_ledger': ERR } } });
    const soft = new Set(Array.from({ length: 300 }, (_, i) => `player${i}@mail.test`));
    const r = await run(w, { mailer: fakeMailer({ soft }) });
    assert.equal(r.stopped, 'ledger_unavailable');
    assert.equal(w.db.store.update_nudge_campaigns[0].state, 'halted');
});

test('a ledger that cannot take the row before the send stops the run, and nothing is mailed without a row', async () => {
    const w = world(300, () => ({}), { db: { failOn: { 'insert update_nudge_ledger': (n, row) => (row.arm === 'send' && n > 6 ? ERR : null) } } });
    const mailer = fakeMailer();
    const r = await run(w, { mailer });
    assert.equal(r.stopped, 'ledger_unavailable');
    assert.equal(w.db.store.update_nudge_campaigns[0].state, 'halted');
    assert.equal(mailer.sent.length, sendRows(w).length, 'every mail has a row');
});

test('a person someone else already has a row for is skipped, never mailed twice', async () => {
    let raced = false;
    const w = world(300, () => ({}), { db: { failOn: { 'insert update_nudge_ledger': (n, row) => { if (row.arm === 'send' && !raced) { raced = true; return { code: '23505', message: 'duplicate key' }; } return null; } } } });
    const mailer = fakeMailer();
    const r = await run(w, { mailer, size: 20 });
    assert.equal(r.stopped, null);
    assert.equal(mailer.sent.length, 19, 'the raced person is skipped');
    assert.equal(sendRows(w).length, 19);
    assert.equal(new Set(mailer.sent.map((m) => m.to)).size, 19);
});

test('when even the halt cannot be written, the process refuses to go on and a durable record says so', async () => {
    const file = tmpFile();
    const w = world(300, () => ({}), { db: { failOn: { 'update update_nudge_ledger': ERR, 'update update_nudge_campaigns': ERR } } });
    const config = cfg({ UPDATE_NUDGE_FALLBACK_FILE: file });
    const mailer = fakeMailer();
    const r = await run(w, { mailer, config });
    assert.equal(r.stopped, 'ledger_unconfirmed');
    assert.equal(mailer.sent.length, 1);
    assert.deepEqual(readLines(file).map((l) => l.type).sort(), ['halt_unrecorded', 'unconfirmed']);
    // a later run, with the database healthy again and the campaign row still "active", is refused by the file alone
    const healthy = { db: fakeSupabase(w.db.store, { pk: PK }), auth: w.auth };
    const again = await run(healthy, { mailer, config, wave: 2, now: new Date(NOW.getTime() + 48 * 3600e3) });
    assert.equal(again.skipped, 'unreconciled');
    assert.equal(mailer.sent.length, 1);
});

test('sent_at is the time of each send, not the start of the run', async () => {
    const w = world(300);
    const r = await run(w, { size: 30 });
    assert.equal(r.sent, 30);
    const times = sendRows(w).filter((x) => x.state === 'sent').map((x) => Date.parse(x.sent_at));
    assert.equal(new Set(times).size, 30, 'every mail has its own send time');
    assert.ok(times.every((t) => t > NOW.getTime()), 'later than the run start');
    const created = sendRows(w).map((x) => Date.parse(x.created_at));
    sendRows(w).forEach((x, i) => assert.ok(Date.parse(x.sent_at) > created[i], 'sent after the row was created'));
    const sorted = [...times].sort((a, b) => a - b);
    assert.deepEqual(times, sorted, 'in send order');
});

test('the environment kill switch is checked before every single mail', async () => {
    const w = world(300);
    let killed = false;
    const mailer = fakeMailer({ onSend: async (_m, n) => { if (n === 3) killed = true; } });
    const r = await run(w, { mailer, isKilled: () => killed });
    assert.equal(r.stopped, 'killed');
    assert.equal(mailer.sent.length, 3, 'the default batch is 20: it must stop within the batch');
});

test('a campaign marked killed or halted in the database stops a running send at the next batch', async () => {
    for (const state of ['killed', 'halted']) {
        const w = world(300);
        const mailer = fakeMailer({ onSend: async (_m, n) => { if (n === 15) w.db.store.update_nudge_campaigns[0].state = state; } });
        const r = await run(w, { mailer, config: cfg({ UPDATE_NUDGE_BATCH_SIZE: '10' }) });
        assert.equal(r.stopped, state);
        assert.equal(mailer.sent.length, 20, state);
    }
});

test('a campaign already marked killed refuses to start', async () => {
    const w = world(300);
    const mailer = fakeMailer();
    await run(w, { mailer, size: 10 });
    w.db.store.update_nudge_campaigns[0].state = 'killed';
    const r = await run(w, { mailer, wave: 2, size: 10, now: new Date(NOW.getTime() + 48 * 3600e3) });
    assert.equal(r.skipped, 'killed');
    assert.equal(mailer.sent.length, 10);
});
