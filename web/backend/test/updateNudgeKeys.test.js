// Rotating UPDATE_NUDGE_SECRET must not void suppression or the ledger exclusions, and links already mailed must keep
// working. Hashes carry a key id; the previous keys stay in the key list for verifying old links and matching old rows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nudgeConfig, sendProblems } from '../services/updateNudge/config.js';
import { deriveKeys, emailHash, signToken, verifyToken } from '../services/updateNudge/tokens.js';
import { planAudience } from '../services/updateNudge/audience.js';
import { createHandlers } from '../services/updateNudge/handlers.js';
import { SECRET, NOW, ENV, daysAgo, cfg, world, fakeMailer, run, later, keys as keys1 } from './helpers/nudgeKit.js';

const SECRET2 = 'r'.repeat(40);
const keys2 = deriveKeys(SECRET2, { id: 'k2', previous: [{ id: 'k1', secret: SECRET }] });
const plan = (w, keys) => planAudience({ db: w.db, keys, config: cfg(), now: NOW });
const fakeRes = () => { const r = { code: 200, body: '' }; r.status = (c) => { r.code = c; return r; }; r.type = () => r; r.send = (b) => { r.body = b; return r; }; return r; };

test('after a rotation the old suppressions, recent mails and campaign rows still exclude people', async () => {
    const w = world(8);
    const h = (i) => emailHash(`player${i}@mail.test`, keys1);
    w.db.store.update_nudge_suppressions.push({ email_hash: h(0), reason: 'unsubscribe' });
    w.db.store.update_nudge_ledger.push({ campaign_id: 'older', email_hash: h(1), arm: 'send', wave: 1, state: 'sent', sent_at: daysAgo(5) });
    w.db.store.update_nudge_ledger.push({ campaign_id: 'update_nudge_1', email_hash: h(2), arm: 'holdout', wave: 1, state: 'held_out', created_at: daysAgo(1) });
    w.db.store.update_nudge_ledger.push({ campaign_id: 'older', email_hash: h(3), arm: 'send', wave: 1, state: 'bounced', bounced_at: daysAgo(90) });
    const before = await plan(w, keys1);
    const after = await plan(w, keys2);
    assert.deepEqual(after.candidates.map((p) => p.email).sort(), before.candidates.map((p) => p.email).sort());
    assert.equal(after.candidates.length, 4);
    assert.equal(after.counts.suppressed, 1);
    assert.equal(after.counts.emailedRecently, 1);
    assert.equal(after.counts.inThisCampaign, 1);
    // new ledger rows and links use the current key
    assert.equal(after.candidates[0].hash, emailHash(after.candidates[0].email, keys2));
    assert.notEqual(emailHash('player5@mail.test', keys2), emailHash('player5@mail.test', keys1));
});

test('a rotation that forgets the old key is the failure the old code allowed: the old rows no longer match', async () => {
    const w = world(3);
    w.db.store.update_nudge_suppressions.push({ email_hash: emailHash('player0@mail.test', keys1), reason: 'unsubscribe' });
    const forgot = deriveKeys(SECRET2, { id: 'k2' });
    assert.equal((await plan(w, forgot)).candidates.length, 3, 'without the previous key the old row matches nobody');
    assert.equal((await plan(w, keys2)).candidates.length, 2, 'with it, the person stays suppressed');
});

test('unsubscribe and click links mailed under the old key still work after a rotation', async () => {
    const hash = emailHash('person@mail.test', keys1);
    const oldUnsub = signToken(keys1, { purpose: 'u', campaign: 'update_nudge_1', variant: 'a', hash });
    const oldClick = signToken(keys1, { purpose: 'c', campaign: 'update_nudge_1', variant: 'a', hash });
    assert.equal(verifyToken(keys2, oldUnsub, 'u').hash, hash);
    assert.equal(verifyToken(keys2, oldUnsub, 'u').keyId, 'k1');
    assert.equal(verifyToken(keys2, oldClick, 'c').keyId, 'k1');
    assert.equal(verifyToken(keys2, oldUnsub, 'c'), null, 'wrong purpose is still wrong');
    assert.equal(verifyToken(deriveKeys(SECRET2, { id: 'k2' }), oldUnsub, 'u'), null, 'a key that was never listed verifies nothing');
    const fresh = signToken(keys2, { purpose: 'u', campaign: 'update_nudge_1', variant: 'a', hash: emailHash('person@mail.test', keys2) });
    assert.equal(verifyToken(keys2, fresh, 'u').keyId, 'k2');
    assert.equal(verifyToken(keys1, fresh, 'u'), null, 'the old key cannot verify new links');

    const w = world(1);
    const handlers = createHandlers({ db: w.db, keys: keys2, config: cfg(), now: () => NOW });
    const res = fakeRes();
    await handlers.unsubscribeAction({ params: { token: oldUnsub }, body: {} }, res);
    assert.equal(res.code, 200);
    assert.deepEqual(w.db.store.update_nudge_suppressions.map((s) => [s.email_hash, s.key_id]), [[hash, 'k1']]);
});

test('the key list is read from the environment, and a bad one is a problem for sendProblems', () => {
    const c = nudgeConfig({ ...ENV, UPDATE_NUDGE_SECRET: SECRET2, UPDATE_NUDGE_KEY_ID: 'k2', UPDATE_NUDGE_PREVIOUS_SECRETS: `k1:${SECRET}` });
    assert.equal(c.keyId, 'k2');
    assert.deepEqual(c.previousKeys, [{ id: 'k1', secret: SECRET }]);
    assert.deepEqual(sendProblems(c), []);
    const bad = (extra) => sendProblems(nudgeConfig({ ...ENV, ...extra })).filter((p) => /key|PREVIOUS_SECRETS/i.test(p));
    assert.ok(bad({ UPDATE_NUDGE_KEY_ID: 'Not Valid!' }).length > 0);
    assert.ok(bad({ UPDATE_NUDGE_PREVIOUS_SECRETS: 'k1:short' }).length > 0);
    assert.ok(bad({ UPDATE_NUDGE_PREVIOUS_SECRETS: `k1:${SECRET},k1:${SECRET2}` }).length > 0, 'duplicate ids');
    assert.ok(bad({ UPDATE_NUDGE_PREVIOUS_SECRETS: `k1:${SECRET}` }).length > 0, 'previous id equal to the current id');
    assert.ok(bad({ UPDATE_NUDGE_PREVIOUS_SECRETS: `nonsense` }).length > 0);
    assert.ok(!JSON.stringify(bad({ UPDATE_NUDGE_PREVIOUS_SECRETS: 'k1:short' })).includes('short'), 'problems never repeat a secret');
});

test('a send refuses when the secret changed but the key id did not (the silent void)', async () => {
    const w = world(300);
    const mailer = fakeMailer();
    assert.equal((await run(w, { mailer, size: 10 })).sent, 10);
    assert.deepEqual(w.db.store.update_nudge_key_checks.map((k) => k.key_id), ['k1'], 'the first send registers the key');
    const wrong = await run(w, { mailer, size: 10, wave: 2, now: later(48), keys: deriveKeys(SECRET2), config: cfg({ UPDATE_NUDGE_SECRET: SECRET2 }) });
    assert.equal(wrong.skipped, 'key_mismatch');
    assert.equal(mailer.sent.length, 10);
});

test('a send refuses when rows exist under a key id that is not in the key list', async () => {
    const w = world(300);
    const mailer = fakeMailer();
    await run(w, { mailer, size: 10 });
    const noPrev = deriveKeys(SECRET2, { id: 'k2' });
    const r = await run(w, { mailer, size: 10, wave: 2, now: later(48), keys: noPrev, config: cfg({ UPDATE_NUDGE_SECRET: SECRET2, UPDATE_NUDGE_KEY_ID: 'k2' }) });
    assert.equal(r.skipped, 'unknown_key_id');
    assert.equal(mailer.sent.length, 10);
});

test('a rotated send works when the old key is listed, and new rows carry the new key id', async () => {
    const w = world(400);
    const mailer = fakeMailer();
    await run(w, { mailer, size: 30 });
    for (const x of w.db.store.update_nudge_ledger) x.delivered_at = NOW.toISOString();
    const config = cfg({ UPDATE_NUDGE_SECRET: SECRET2, UPDATE_NUDGE_KEY_ID: 'k2', UPDATE_NUDGE_PREVIOUS_SECRETS: `k1:${SECRET}` });
    const r = await run(w, { mailer, size: 50, wave: 2, now: later(48), keys: keys2, config });
    assert.equal(r.sent, 50);
    const rows = w.db.store.update_nudge_ledger;
    assert.ok(rows.filter((x) => x.wave === 1).every((x) => x.key_id === 'k1'));
    assert.ok(rows.filter((x) => x.wave === 2).every((x) => x.key_id === 'k2'));
    const everyone = mailer.sent.map((m) => m.to);
    assert.equal(new Set(everyone).size, everyone.length, 'nobody is mailed twice across the rotation');
});

test('the first mail rows are written with the current key id', async () => {
    const w = world(100);
    await run(w, { size: 10 });
    assert.ok(w.db.store.update_nudge_ledger.every((x) => x.key_id === 'k1'));
});

test('key ids and previous keys are validated when the keys are made', () => {
    assert.throws(() => deriveKeys(SECRET, { id: 'Bad Id' }));
    assert.throws(() => deriveKeys(SECRET, { previous: [{ id: 'k1', secret: SECRET2 }] }), /previous/, 'same id as the current key');
    assert.throws(() => deriveKeys(SECRET, { id: 'k2', previous: [{ id: 'k1', secret: SECRET2 }, { id: 'k1', secret: SECRET2 }] }), /previous/);
    assert.throws(() => deriveKeys(SECRET, { id: 'k2', previous: [{ id: 'k1', secret: 'short' }] }), /previous/);
    assert.throws(() => deriveKeys('short'));
    assert.equal(deriveKeys(SECRET).id, 'k1');
});
