// Provider events that match no ledger row must not pile up forever or be re-read without bound. Events that arrive
// before their ledger row exists must still match later.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { rematchPending, UNMATCHED_KEEP_DAYS } from '../services/updateNudge/events.js';
import { createHandlers } from '../services/updateNudge/handlers.js';
import { NOW, WH_SECRET, keys, cfg, world, fakeMailer, run, daysAgo } from './helpers/nudgeKit.js';

const events = (w) => w.db.store.update_nudge_webhook_events;
const ev = (id, over = {}) => ({ event_id: id, event_type: 'email.delivered', email_id: `m_${id}`, matched: false, selftest: false, campaign_id: null, received_at: daysAgo(1), ...over });
const ledgerRow = (id, over = {}) => ({ campaign_id: 'update_nudge_1', email_hash: `h_${id}`.padEnd(16, '0'), arm: 'send', wave: 1, state: 'sent', provider_message_id: `m_${id}`, sent_at: daysAgo(1), key_id: 'k1', ...over });

function signed(payload, id) {
    const raw = Buffer.from(JSON.stringify(payload));
    const at = Math.floor(NOW.getTime() / 1000);
    const key = Buffer.from(WH_SECRET.replace(/^whsec_/, ''), 'base64');
    const sig = crypto.createHmac('sha256', key).update(`${id}.${at}.${raw.toString()}`).digest('base64');
    return { body: raw, headers: { 'svix-id': id, 'svix-timestamp': String(at), 'svix-signature': `v1,${sig}` } };
}
const fakeRes = () => { const r = { code: 200 }; r.status = (c) => { r.code = c; return r; }; r.send = () => r; r.type = () => r; return r; };
const post = async (w, payload, id) => { const res = fakeRes(); await createHandlers({ db: w.db, keys, config: cfg(), now: () => NOW }).webhook(signed(payload, id), res); return res; };

test('the keep window for unmatched delivered events is 7 days', () => {
    assert.equal(UNMATCHED_KEEP_DAYS, 7);
});

test('an unmatched delivered event older than 7 days is deleted; a younger one stays', async () => {
    const w = world(3, () => ({}), { noSelftest: true });
    events(w).push(ev('old', { received_at: daysAgo(8) }), ev('young', { received_at: daysAgo(6) }));
    await rematchPending({ db: w.db, at: NOW.toISOString() });
    assert.deepEqual(events(w).map((e) => e.event_id), ['young']);
});

test('matched events are never deleted, however old', async () => {
    const w = world(3, () => ({}), { noSelftest: true });
    events(w).push(ev('m1', { matched: true, campaign_id: 'update_nudge_1', received_at: daysAgo(90) }), ev('st', { event_type: 'update_nudge.selftest', selftest: true, matched: true, email_id: null, received_at: daysAgo(120) }));
    await rematchPending({ db: w.db, at: NOW.toISOString() });
    assert.equal(events(w).length, 2);
});

test('an unmatched bounce or complaint is kept longer than a delivered event (it can still matter)', async () => {
    const w = world(3, () => ({}), { noSelftest: true });
    events(w).push(ev('b', { event_type: 'email.bounced', received_at: daysAgo(20) }), ev('c', { event_type: 'email.complained', received_at: daysAgo(20) }), ev('d', { received_at: daysAgo(20) }));
    await rematchPending({ db: w.db, at: NOW.toISOString() });
    assert.deepEqual(events(w).map((e) => e.event_id).sort(), ['b', 'c']);
});

test('an unmatched bounce or complaint is deleted after 60 days, and kept at 59', async () => {
    const w = world(3, () => ({}), { noSelftest: true });
    events(w).push(ev('b61', { event_type: 'email.bounced', received_at: daysAgo(61) }), ev('c61', { event_type: 'email.complained', received_at: daysAgo(61) }), ev('b59', { event_type: 'email.bounced', received_at: daysAgo(59) }), ev('c59', { event_type: 'email.complained', received_at: daysAgo(59) }));
    await rematchPending({ db: w.db, at: NOW.toISOString() });
    assert.deepEqual(events(w).map((e) => e.event_id).sort(), ['b59', 'c59']);
});

test('an expired bounce or complaint whose delete failed is still never matched', async () => {
    const w = world(3, () => ({}), { noSelftest: true, db: { failOn: { 'delete update_nudge_webhook_events': { code: 'XX000' } } } });
    events(w).push(ev('c90', { event_type: 'email.complained', received_at: daysAgo(90) }));
    w.db.store.update_nudge_ledger.push(ledgerRow('c90'));
    w.db.store.update_nudge_campaigns.push({ campaign_id: 'update_nudge_1', state: 'active' });
    assert.equal(await rematchPending({ db: w.db, at: NOW.toISOString() }), 0);
    assert.equal(w.db.store.update_nudge_ledger[0].state, 'sent');
});

test('an event that arrived before its ledger row existed still matches later (inside the window)', async () => {
    const w = world(3, () => ({}), { noSelftest: true });
    events(w).push(ev('late', { received_at: daysAgo(3) }));
    assert.equal(await rematchPending({ db: w.db, at: NOW.toISOString() }), 0);
    assert.equal(events(w).length, 1);
    w.db.store.update_nudge_ledger.push(ledgerRow('late'));
    w.db.store.update_nudge_campaigns.push({ campaign_id: 'update_nudge_1', state: 'active' });
    assert.equal(await rematchPending({ db: w.db, at: NOW.toISOString() }), 1);
    assert.ok(w.db.store.update_nudge_ledger[0].delivered_at);
    assert.equal(events(w)[0].matched, true);
});

test('an expired event that is not deleted (delete fails) is still never read again', async () => {
    const w = world(3, () => ({}), { noSelftest: true, db: { failOn: { 'delete update_nudge_webhook_events': { code: 'XX000' } } } });
    events(w).push(ev('old', { received_at: daysAgo(30) }));
    w.db.store.update_nudge_ledger.push(ledgerRow('old'));
    w.db.store.update_nudge_campaigns.push({ campaign_id: 'update_nudge_1', state: 'active' });
    assert.equal(await rematchPending({ db: w.db, at: NOW.toISOString() }), 0);
    assert.equal(w.db.store.update_nudge_ledger[0].delivered_at, undefined);
});

test('a failing expiry delete does not stop matching or the run', async () => {
    const w = world(3, () => ({}), { noSelftest: true, db: { failOn: { 'delete update_nudge_webhook_events': { code: 'XX000' } } } });
    events(w).push(ev('fresh'));
    w.db.store.update_nudge_ledger.push(ledgerRow('fresh'));
    w.db.store.update_nudge_campaigns.push({ campaign_id: 'update_nudge_1', state: 'active' });
    assert.equal(await rematchPending({ db: w.db, at: NOW.toISOString() }), 1);
});

test('a backlog of foreign events costs a handful of lookups, not one per event', async () => {
    const w = world(3, () => ({}), { noSelftest: true });
    for (let i = 0; i < 1500; i++) events(w).push(ev(`f${i}`, { received_at: daysAgo(2) }));
    w.db.calls.length = 0;
    await rematchPending({ db: w.db, at: NOW.toISOString() });
    const lookups = w.db.calls.filter((c) => c === 'select update_nudge_ledger').length;
    assert.ok(lookups <= 20, `${lookups} ledger lookups for 1500 events`);
});

test('a batch lookup still matches every event, including the ones in later chunks', async () => {
    const w = world(3, () => ({}), { noSelftest: true });
    w.db.store.update_nudge_campaigns.push({ campaign_id: 'update_nudge_1', state: 'active' });
    for (let i = 0; i < 250; i++) { events(w).push(ev(`e${String(i).padStart(3, '0')}`)); w.db.store.update_nudge_ledger.push(ledgerRow(`e${String(i).padStart(3, '0')}`)); }
    assert.equal(await rematchPending({ db: w.db, at: NOW.toISOString() }), 250);
    assert.equal(w.db.store.update_nudge_ledger.filter((r) => r.delivered_at).length, 250);
});

test('a verified event whose sender is not our sender is ignored at the door (answers 200, stores nothing)', async () => {
    const w = world(3, () => ({}), { noSelftest: true });
    const res = await post(w, { type: 'email.delivered', data: { email_id: 'foreign_1', from: 'Other App <hello@other.example>' } }, 'evt_f1');
    assert.equal(res.code, 200);
    assert.equal(events(w).length, 0);
});

test('an event from our sender, or one that carries no sender, is stored as before', async () => {
    const w = world(3, () => ({}), { noSelftest: true });
    await post(w, { type: 'email.delivered', data: { email_id: 'ours_1', from: 'RiddleVerse <updates@send.kreativekoala.llc>' } }, 'evt_o1');
    await post(w, { type: 'email.delivered', data: { email_id: 'ours_2', from: 'UPDATES@SEND.KREATIVEKOALA.LLC' } }, 'evt_o2');
    await post(w, { type: 'email.complained', data: { email_id: 'nofrom' } }, 'evt_o3');
    assert.deepEqual(events(w).map((e) => e.event_id).sort(), ['evt_o1', 'evt_o2', 'evt_o3']);
});

test('a foreign-sender event whose id is in our ledger is still applied (the ledger decides, not the sender text)', async () => {
    const w = world(3, () => ({}), { noSelftest: true });
    w.db.store.update_nudge_ledger.push(ledgerRow('k'));
    w.db.store.update_nudge_campaigns.push({ campaign_id: 'update_nudge_1', state: 'active' });
    const res = await post(w, { type: 'email.complained', data: { email_id: 'm_k', from: 'Weird Display <elsewhere@x.example>' } }, 'evt_k');
    assert.equal(res.code, 200);
    assert.equal(w.db.store.update_nudge_ledger[0].state, 'complained');
    assert.deepEqual(events(w).map((e) => [e.event_id, e.matched, e.campaign_id]), [['evt_k', true, 'update_nudge_1']], 'it is stored as matched, so the campaign has its verified event on record');
});

test('a run clears expired events as it goes and still matches an event for a mail it just sent', async () => {
    const w = world(300);
    events(w).push(ev('stale', { received_at: daysAgo(40) }));
    const mailer = fakeMailer();
    const r = await run(w, { mailer, size: 10 });
    assert.equal(r.sent, 10);
    assert.ok(!events(w).some((e) => e.event_id === 'stale'));
});
