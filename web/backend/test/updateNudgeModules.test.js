// The pieces added for the safety fixes: rendered-mail checks, the durable fallback file, reconcile, key rotation, the
// kill command, the operator command line and the route mount.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mailProblems } from '../services/updateNudge/pinned.js';
import { appendFallback, readFallback, unreconciled } from '../services/updateNudge/fallback.js';
import { reconcile } from '../services/updateNudge/reconcile.js';
import { rotateKeys } from '../services/updateNudge/keyring.js';
import { killCampaign } from '../services/updateNudge/campaign.js';
import { runCli } from '../services/updateNudge/cli.js';
import { mountUpdateNudge } from '../routes/updateNudge.mount.js';
import { renderEmail, templateFingerprint } from '../services/updateNudge/template.js';
import { deriveKeys, emailHash } from '../services/updateNudge/tokens.js';
import { planAudience } from '../services/updateNudge/audience.js';
import { verifySvix } from '../services/updateNudge/resend.js';
import { SECRET, WH_SECRET, ENV, NOW, keys, daysAgo, later, cfg, world, fakeMailer, run, tmpFile, heal, deliver } from './helpers/nudgeKit.js';

const ERR = { code: 'XX000', message: 'database unavailable' };
const readLines = (file) => fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));

// ---------- rendered mail checks ----------

const goodMail = () => renderEmail({ variant: 'a', hash: 'a'.repeat(32), keys, config: cfg() });
const withMail = (patch) => ({ ...goodMail(), from: cfg().from, replyTo: undefined, ...patch });

test('a rendered approved mail has no problems, for both variants', () => {
    for (const variant of ['a', 'b']) assert.deepEqual(mailProblems({ ...renderEmail({ variant, hash: 'b'.repeat(32), keys, config: cfg() }), from: cfg().from }, cfg()), []);
});

test('mail checks catch non-ASCII anywhere, bad headers, a changed signature and a missing footer', () => {
    const cfgv = cfg();
    const m = goodMail();
    const cases = {
        'em dash in text': withMail({ text: m.text.replace('Hi,', 'Hi —') }),
        'smart quote in subject': withMail({ subject: 'Riddle’Verse news' }),
        'non-ASCII in html': withMail({ html: m.html.replace('<p>Hi,</p>', '<p>Hí,</p>') }),
        'non-ASCII header value': withMail({ headers: { ...m.headers, 'X-Note': 'café' } }),
        'header injection': withMail({ headers: { ...m.headers, 'X-Note': 'a\r\nBcc: x@y.test' } }),
        'newline in subject': withMail({ subject: 'a\nb' }),
        'surname in the signature': withMail({ text: m.text.replace('\nSushanth\n', '\nSushanth T\n') }),
        'no signature': withMail({ text: m.text.replace('\nSushanth\n', '\n') }),
        'signed twice': withMail({ text: m.text.replace('\nSushanth\n', '\nSushanth\nSushanth\n') }),
        'footer missing': withMail({ text: m.text.replace('Kreative Koala Solutions LLC, 5900 Balcones Drive, Ste 100, Austin, TX 78731', '') }),
        'http link': withMail({ text: m.text.replace('https://puzzleverseai.com', 'http://puzzleverseai.com') }),
        'foreign link host': withMail({ text: m.text.replace('https://puzzleverseai.com', 'https://evil.example') }),
        'wrong sender': withMail({ from: 'RiddleVerse <x@y.test>' }),
    };
    for (const [name, mail] of Object.entries(cases)) assert.ok(mailProblems(mail, cfgv).length > 0, name);
});

// ---------- fallback file ----------

test('the fallback file is append-only and tells what is still unreconciled', () => {
    const file = tmpFile();
    assert.deepEqual(readFallback(file), [], 'a missing file is empty');
    appendFallback(file, { type: 'unconfirmed', id: 'u1', campaign: 'c1', hash: 'a'.repeat(32), messageId: 'm1' });
    appendFallback(file, { type: 'unconfirmed', id: 'u2', campaign: 'c1', hash: 'b'.repeat(32), messageId: 'm2' });
    appendFallback(file, { type: 'halt_unrecorded', id: 'h1', campaign: 'c2', reason: 'x' });
    assert.deepEqual(unreconciled(file, 'c1').map((e) => e.id), ['u1', 'u2']);
    assert.deepEqual(unreconciled(file, 'c2').map((e) => e.id), ['h1']);
    appendFallback(file, { type: 'reconciled', of: 'u1', campaign: 'c1' });
    assert.deepEqual(unreconciled(file, 'c1').map((e) => e.id), ['u2']);
    assert.equal(readFallback(file).length, 4);
    fs.appendFileSync(file, 'not json\n');
    assert.equal(readFallback(file).length, 4, 'a damaged line is skipped, the rest is kept');
    assert.equal(unreconciled(file, 'c1').length, 1);
});

test('a fallback file that cannot be written is reported, not hidden', () => {
    assert.throws(() => appendFallback('/nonexistent-dir-for-test/x.jsonl', { type: 'unconfirmed', id: 'u', campaign: 'c' }));
});

// ---------- reconcile ----------

async function brokenRun() {
    const file = tmpFile();
    const w = world(300, () => ({}), { db: { failOn: { 'update update_nudge_ledger': ERR } } });
    const config = cfg({ UPDATE_NUDGE_FALLBACK_FILE: file });
    const mailer = fakeMailer();
    await run(w, { mailer, config });
    return { file, w, config, mailer };
}

test('reconcile writes the accepted mail into the ledger, marks the entry done and re-opens a campaign halted for that reason', async () => {
    const { file, w, config } = await brokenRun();
    heal(w);
    const r = await reconcile({ db: w.db, config, now: NOW });
    assert.deepEqual([r.reconciled, r.remaining, r.sendingRows, r.resumed], [1, 0, 0, true]);
    const row = w.db.store.update_nudge_ledger.find((x) => x.arm === 'send');
    assert.equal(row.state, 'sent');
    assert.equal(row.provider_message_id, 'msg_1');
    assert.ok(row.sent_at);
    assert.equal(w.db.store.update_nudge_campaigns[0].state, 'active');
    assert.equal(unreconciled(file, 'update_nudge_1').length, 0);
    const again = await reconcile({ db: w.db, config, now: NOW });
    assert.deepEqual([again.reconciled, again.remaining, again.resumed], [0, 0, false]);
});

test('reconcile leaves the campaign halted while the ledger is still failing or other mails are unresolved', async () => {
    const { file, w, config } = await brokenRun();
    const still = await reconcile({ db: w.db, config, now: NOW });
    assert.equal(still.reconciled, 0);
    assert.equal(still.remaining, 1);
    assert.equal(still.resumed, false);
    assert.equal(w.db.store.update_nudge_campaigns[0].state, 'halted');
    assert.equal(unreconciled(file, 'update_nudge_1').length, 1);
});

test('reconcile does not re-open a campaign that was halted for another reason, and reports rows stuck in sending', async () => {
    const { w, config } = await brokenRun();
    w.db.store.update_nudge_campaigns[0].halted_reason = 'complaint';
    heal(w);
    const db = w.db;
    db.store.update_nudge_ledger.push({ campaign_id: 'update_nudge_1', email_hash: 'c'.repeat(32), arm: 'send', wave: 1, state: 'sending', created_at: NOW.toISOString() });
    const r = await reconcile({ db, config, now: NOW });
    assert.equal(r.resumed, false);
    assert.equal(r.sendingRows, 1);
    assert.equal(db.store.update_nudge_campaigns[0].state, 'halted');
    const abandoned = await reconcile({ db, config, now: NOW, abandonSending: true });
    assert.equal(abandoned.sendingRows, 0);
    assert.equal(abandoned.abandoned, 1);
    assert.deepEqual(db.store.update_nudge_ledger.filter((x) => x.email_hash === 'c'.repeat(32)).map((x) => [x.state, x.error_code]), [['failed', 'unknown_outcome']]);
});

test('reconcile records a mail whose ledger row was never created, and applies webhook events that were waiting for its id', async () => {
    const file = tmpFile();
    const config = cfg({ UPDATE_NUDGE_FALLBACK_FILE: file });
    const w = world(3);
    w.db.store.update_nudge_campaigns.push({ campaign_id: 'update_nudge_1', state: 'halted', halted_reason: 'ledger_unconfirmed' });
    const hash = 'd'.repeat(32);
    appendFallback(file, { type: 'unconfirmed', id: 'u9', campaign: 'update_nudge_1', hash, messageId: 'msg_77', wave: 1, variant: 'b', sentAt: NOW.toISOString(), keyId: 'k1' });
    w.db.store.update_nudge_webhook_events.push({ event_id: 'e77', event_type: 'email.complained', email_id: 'msg_77', matched: false, selftest: false, received_at: NOW.toISOString() });
    const r = await reconcile({ db: w.db, config, now: NOW });
    assert.equal(r.reconciled, 1);
    const row = w.db.store.update_nudge_ledger.find((x) => x.email_hash === hash);
    assert.deepEqual([row.state, row.variant, row.provider_message_id], ['complained', 'b', 'msg_77']);
    assert.equal(w.db.store.update_nudge_campaigns[0].state, 'halted', 'a complaint keeps the campaign halted');
    assert.equal(w.db.store.update_nudge_campaigns[0].halted_reason, 'complaint');
    assert.equal(r.resumed, false);
    assert.deepEqual(w.db.store.update_nudge_suppressions.map((s) => s.reason), ['complaint']);
});

test('after reconcile the campaign sends again', async () => {
    const { file, w, config, mailer } = await brokenRun();
    heal(w);
    const blocked = await run(w, { mailer, config, wave: 1, size: 10 });
    assert.equal(blocked.skipped, 'unreconciled', 'the fallback file alone keeps the campaign closed');
    await reconcile({ db: w.db, config, now: NOW });
    deliver(w, 1);
    const next = await run(w, { mailer, config, wave: 2, size: 10, now: later(48) });
    assert.equal(next.skipped, 'previous_wave_too_small', 'a one-mail wave is closed as partial and is too small a sample to unlock wave 2');
    assert.deepEqual(w.db.store.update_nudge_campaigns[0].wave_progress[1].partial, true, 'the interrupted wave is closed as partial');
    assert.equal(w.db.store.update_nudge_campaigns[0].state, 'active', 'the campaign itself is open again');
    assert.equal(unreconciled(file, 'update_nudge_1').length, 0);
});

// ---------- kill ----------

test('kill says so when there is no campaign row, and marks an existing one', async () => {
    const w = world(5);
    assert.deepEqual(await killCampaign(w.db, 'update_nudge_1', NOW), { killed: false, reason: 'no_campaign_row' });
    w.db.store.update_nudge_campaigns.push({ campaign_id: 'update_nudge_1', state: 'active' });
    assert.deepEqual(await killCampaign(w.db, 'update_nudge_1', NOW), { killed: true });
    assert.equal(w.db.store.update_nudge_campaigns[0].state, 'killed');
    const broken = world(5, () => ({}), { db: { failOn: { 'update update_nudge_campaigns': ERR } } });
    broken.db.store.update_nudge_campaigns.push({ campaign_id: 'update_nudge_1', state: 'active' });
    assert.deepEqual(await killCampaign(broken.db, 'update_nudge_1', NOW), { killed: false, reason: 'database_error' });
});

// ---------- key rotation ----------

const SECRET2 = 'r'.repeat(40);
const keys2 = deriveKeys(SECRET2, { id: 'k2', previous: [{ id: 'k1', secret: SECRET }] });

test('rotate re-hashes suppressions and the ledger under the new key, so the old key can be dropped later', async () => {
    const w = world(10);
    const h1 = (i) => emailHash(`player${i}@mail.test`, keys);
    w.db.store.update_nudge_suppressions.push({ email_hash: h1(0), reason: 'unsubscribe', campaign_id: 'c', key_id: 'k1' });
    w.db.store.update_nudge_suppressions.push({ email_hash: 'f'.repeat(32), reason: 'bounce', campaign_id: 'c', key_id: 'k1' });
    w.db.store.update_nudge_ledger.push({ campaign_id: 'old', email_hash: h1(1), arm: 'send', wave: 1, state: 'sent', sent_at: daysAgo(5), key_id: 'k1' });
    w.db.store.update_nudge_ledger.push({ campaign_id: 'old', email_hash: h1(2), arm: 'send', wave: 1, state: 'bounced', bounced_at: daysAgo(50), key_id: 'k1' });
    const r = await rotateKeys({ db: w.db, keys: keys2, now: NOW });
    assert.deepEqual(r.suppressions, { migrated: 1, unmatched: 1, current: 0 });
    assert.deepEqual(r.ledger, { migrated: 2, unmatched: 0, current: 0 });
    assert.ok(w.db.store.update_nudge_suppressions.some((s) => s.email_hash === emailHash('player0@mail.test', keys2) && s.key_id === 'k2' && s.reason === 'unsubscribe'));
    assert.ok(w.db.store.update_nudge_ledger.every((x) => x.key_id === 'k2' && x.email_hash === emailHash(x.email_hash === emailHash('player1@mail.test', keys2) ? 'player1@mail.test' : 'player2@mail.test', keys2)));
    // idempotent
    const again = await rotateKeys({ db: w.db, keys: keys2, now: NOW });
    assert.deepEqual([again.suppressions.migrated, again.ledger.migrated, again.ledger.current], [0, 0, 2]);
    // with only the new key listed, the people are still excluded
    const onlyNew = deriveKeys(SECRET2, { id: 'k2' });
    const { counts } = await planAudience({ db: w.db, keys: onlyNew, config: cfg(), now: NOW });
    assert.equal(counts.suppressed, 1);
    assert.equal(counts.emailedRecently, 1);
    assert.equal(counts.permanentlyExcluded, 1);
    assert.equal(w.db.store.update_nudge_key_checks.find((k) => k.key_id === 'k2').key_id, 'k2');
});

// ---------- command line ----------

function cli(argv, { env = {}, db = world(3).db, extra = {} } = {}) {
    const out = [];
    const errs = [];
    const touched = [];
    const deps = {
        getDb: async () => { touched.push('db'); return db; },
        getAuth: async () => { touched.push('auth'); return { getUsers: async () => ({ users: [] }) }; },
        createMailer: () => { touched.push('mailer'); return fakeMailer(); },
        report: () => {},
        ...extra,
    };
    return runCli(argv, { env, deps, print: (o) => out.push(o), error: (m) => errs.push(String(m)) }).then((code) => ({ code, out, errs, touched }));
}

test('send refuses without the matching --confirm before it touches the database, Firebase or the provider', async () => {
    for (const argv of [['send', '--wave', '1', '--size', '10'], ['send', '--wave', '1', '--size', '10', '--confirm', 'f'.repeat(64)]]) {
        const r = await cli(argv, { env: ENV });
        assert.equal(r.code, 2);
        assert.deepEqual(r.touched, []);
        assert.ok(r.errs.join(' ').includes('--confirm'));
    }
});

test('send with the right --confirm runs the wave through the injected pieces', async () => {
    const w = world(300);
    const r = await cli(['send', '--wave', '1', '--size', '10', '--confirm', templateFingerprint()], { env: ENV, db: w.db, extra: { getAuth: async () => w.auth, createMailer: () => fakeMailer() } });
    assert.equal(r.code, 0);
    assert.equal(r.out[0].sent, 10);
    assert.ok(!JSON.stringify(r.out).includes('@'));
});

test('kill needs no secret and fails loudly when there is no campaign row', async () => {
    const env = { UPDATE_NUDGE_CAMPAIGN: 'update_nudge_1' };
    const none = await cli(['kill'], { env });
    assert.equal(none.code, 1);
    assert.ok(none.errs.join(' ').includes('no campaign row'));
    assert.ok(!none.out.some((o) => o.killed === true));
    const w = world(1);
    w.db.store.update_nudge_campaigns.push({ campaign_id: 'update_nudge_1', state: 'active' });
    const ok = await cli(['kill'], { env, db: w.db });
    assert.equal(ok.code, 0);
    assert.deepEqual(ok.out, [{ killed: true, campaign: 'update_nudge_1' }]);
    assert.equal(w.db.store.update_nudge_campaigns[0].state, 'killed');
});

test('reconcile and rotate are commands, and they print counts only', async () => {
    const w = world(5);
    const env = { ...ENV, UPDATE_NUDGE_FALLBACK_FILE: tmpFile() };
    const rec = await cli(['reconcile'], { env, db: w.db });
    assert.equal(rec.code, 0);
    assert.deepEqual([rec.out[0].reconciled, rec.out[0].remaining], [0, 0]);
    const rot = await cli(['rotate'], { env: { ...env, UPDATE_NUDGE_SECRET: SECRET2, UPDATE_NUDGE_KEY_ID: 'k2', UPDATE_NUDGE_PREVIOUS_SECRETS: `k1:${SECRET}` }, db: w.db });
    assert.equal(rot.code, 0);
    assert.ok(!JSON.stringify(rot.out).includes('@'));
});

test('an unknown command and a missing secret are refused plainly', async () => {
    assert.equal((await cli(['frobnicate'], { env: ENV })).code, 1);
    const noSecret = await cli(['dry-run'], { env: { ...ENV, UPDATE_NUDGE_SECRET: '' } });
    assert.equal(noSecret.code, 1);
    assert.deepEqual(noSecret.touched, []);
});

test('the webhook self-test posts a signed test event to the public endpoint and prints the status only', async () => {
    const calls = [];
    const fetchImpl = async (url, init) => { calls.push({ url, init }); return { status: 200 }; };
    const r = await cli(['webhook-selftest'], { env: ENV, extra: { fetchImpl, now: () => NOW } });
    assert.equal(r.code, 0);
    assert.equal(calls[0].url, 'https://puzzleverseai.com/api/update-nudge/webhook');
    const body = Buffer.from(calls[0].init.body);
    assert.equal(JSON.parse(body).type, 'update_nudge.selftest');
    assert.equal(verifySvix({ secret: WH_SECRET, headers: calls[0].init.headers, rawBody: body, now: NOW }), true);
    assert.deepEqual(r.out, [{ status: 200 }]);
    assert.ok(!JSON.stringify(r).includes(WH_SECRET));
});

test('a stored self-test event is what lets the first send start', async () => {
    const w = world(300, () => ({}), { noSelftest: true });
    const { createHandlers } = await import('../services/updateNudge/handlers.js');
    const h = createHandlers({ db: w.db, keys, config: cfg(), now: () => NOW });
    let captured;
    await cli(['webhook-selftest'], { env: ENV, extra: { fetchImpl: async (url, init) => { captured = init; return { status: 200 }; }, now: () => NOW } });
    const res = { code: 0, status(c) { this.code = c; return this; }, send() { return this; } };
    await h.webhook({ body: Buffer.from(captured.body), headers: captured.headers }, res);
    assert.equal(res.code, 200);
    assert.equal(w.db.store.update_nudge_webhook_events.filter((e) => e.selftest).length, 1);
    assert.equal((await run(w, { size: 5 })).sent, 5);
});

// ---------- route mount ----------

test('the routes are mounted only when the flag is on and there is a database', () => {
    const mounted = [];
    const app = { use: (...a) => mounted.push(a) };
    const db = world(1).db;
    assert.equal(mountUpdateNudge({ app, supabase: db, env: {} }), false);
    assert.equal(mountUpdateNudge({ app, supabase: db, env: { ...ENV, UPDATE_NUDGE_ENABLED: 'false' } }), false);
    assert.equal(mountUpdateNudge({ app, supabase: null, env: ENV }), false);
    assert.equal(mounted.length, 0);
    assert.equal(mountUpdateNudge({ app, supabase: db, env: ENV }), true);
    assert.equal(mounted.length, 1);
    assert.equal(mounted[0][0], '/api/update-nudge');
});

test('a bad secret leaves the routes off and the server up', () => {
    const logs = [];
    const app = { use: () => { throw new Error('should not mount'); } };
    assert.equal(mountUpdateNudge({ app, supabase: world(1).db, env: { ...ENV, UPDATE_NUDGE_SECRET: 'short' }, log: (m) => logs.push(m) }), false);
    assert.equal(logs.length, 1);
});

test('dry-run prints counts and the key check, and writes nothing', async () => {
    const w = world(40);
    const before = JSON.stringify(w.db.store);
    const r = await cli(['dry-run'], { env: ENV, db: w.db });
    assert.equal(r.code, 0);
    assert.equal(r.out[0].counts.eligible, 40);
    assert.deepEqual(r.out[0].keyring, { ok: true });
    assert.deepEqual(r.out[0].sendProblems, []);
    assert.equal(JSON.stringify(w.db.store), before);
    assert.ok(w.db.calls.every((c) => c.startsWith('select')));
    assert.ok(!JSON.stringify(r.out).includes('@'));
});

test('report prints aggregates only', async () => {
    const w = world(60);
    await run(w, { size: 20 });
    const r = await cli(['report'], { env: ENV, db: w.db });
    assert.equal(r.code, 0);
    assert.equal(r.out[0].send.n, 20);
    assert.ok(!JSON.stringify(r.out).includes('@'));
});

test('the pure commands need nothing from the outside', async () => {
    const fp = await cli(['fingerprint'], { env: {} });
    assert.equal(fp.out[0].fingerprint, templateFingerprint());
    assert.deepEqual(fp.touched, []);
    const dir = tmpFile('x').replace(/x$/, 'preview');
    const pv = await cli(['preview', '--out', dir], { env: ENV });
    assert.equal(pv.code, 0);
    assert.equal(pv.out[0].written.length, 4);
    assert.deepEqual(pv.touched, []);
});

test('the self-test command exits non-zero when the endpoint refuses it', async () => {
    const r = await cli(['webhook-selftest'], { env: ENV, extra: { fetchImpl: async () => ({ status: 401 }), now: () => NOW } });
    assert.equal(r.code, 1);
    assert.deepEqual(r.out, [{ status: 401 }]);
    const none = await cli(['webhook-selftest'], { env: { ...ENV, UPDATE_NUDGE_WEBHOOK_SECRET: '' } });
    assert.equal(none.code, 1);
});

test('reconcile writes a halt the run could not record', async () => {
    const file = tmpFile();
    const config = cfg({ UPDATE_NUDGE_FALLBACK_FILE: file });
    const w = world(3);
    w.db.store.update_nudge_campaigns.push({ campaign_id: 'update_nudge_1', state: 'active' });
    appendFallback(file, { type: 'halt_unrecorded', id: 'h5', campaign: 'update_nudge_1', reason: 'bounce_rate', wave: 1 });
    const r = await reconcile({ db: w.db, config, now: NOW });
    assert.equal(r.rehalted, 1);
    assert.deepEqual([w.db.store.update_nudge_campaigns[0].state, w.db.store.update_nudge_campaigns[0].halted_reason], ['halted', 'bounce_rate']);
    assert.equal(unreconciled(file, 'update_nudge_1').length, 0);
    assert.equal(r.resumed, false);
});
