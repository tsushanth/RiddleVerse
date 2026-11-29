// The update-nudge campaign: audience rules, dry run, waves, hold-out, auto-stop, kill switch, approval fingerprint.
// Everything is faked: no database, no Firebase, no mail provider. Nothing is ever sent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeSupabase } from './helpers/fakeSupabase.js';
import { nudgeConfig, FIRST_WAVE_MAX } from '../services/updateNudge/config.js';
import { deriveKeys, emailHash, isHoldout } from '../services/updateNudge/tokens.js';
import { templateFingerprint } from '../services/updateNudge/template.js';
import { planAudience, dryRun } from '../services/updateNudge/audience.js';
import { runWave, campaignStats } from '../services/updateNudge/campaign.js';

const SECRET = 'q'.repeat(40);
const keys = deriveKeys(SECRET);
const NOW = new Date('2026-12-02T16:00:00Z');
const daysAgo = (n) => new Date(NOW.getTime() - n * 86400e3).toISOString();
const PK = { update_nudge_ledger: ['campaign_id', 'email_hash'], update_nudge_campaigns: ['campaign_id'], update_nudge_suppressions: ['email_hash'] };

const ENV = {
    UPDATE_NUDGE_ENABLED: 'true', UPDATE_NUDGE_SECRET: SECRET, UPDATE_NUDGE_TARGET_BUILD: '189', UPDATE_NUDGE_CAMPAIGN: 'update_nudge_1',
    UPDATE_NUDGE_FROM: 'RiddleVerse <hello@mail.example.test>', UPDATE_NUDGE_POSTAL_ADDRESS: 'Kreative Koala Solutions LLC, 1 Example Street, Austin, TX 00000',
    UPDATE_NUDGE_APPROVED_FINGERPRINT: templateFingerprint(), UPDATE_NUDGE_BATCH_PAUSE_MS: '0', UPDATE_NUDGE_SEND_DELAY_MS: '0',
};
const cfg = (extra = {}) => nudgeConfig({ ...ENV, ...extra });

/** n Android sign-ins; `over` customises person i. */
function world(n, over = () => ({}), extraTables = {}) {
    const tokens = [];
    const users = new Map();
    for (let i = 0; i < n; i++) {
        const o = over(i) || {};
        const email = o.email || `player${i}@mail.test`;
        const uid = o.uid === undefined ? `uid${i}` : o.uid;
        tokens.push({ user_email: email, user_id: uid, firebase_uid: uid, platform: o.platform || 'android', is_active: o.active ?? true, last_used: o.lastUsed || daysAgo(300 + (i % 50)), ...(o.version !== undefined ? { app_version_code: o.version } : {}) });
        if (uid) users.set(uid, { uid, email: o.authEmail || email, emailVerified: o.verified ?? true, disabled: o.disabled ?? false });
    }
    const db = fakeSupabase({ user_notification_tokens: tokens, user_notification_preferences: [], update_nudge_ledger: [], update_nudge_campaigns: [], update_nudge_suppressions: [], ...extraTables }, { pk: PK });
    const auth = { getUsers: async (ids) => ({ users: ids.map(({ uid }) => users.get(uid)).filter(Boolean) }) };
    return { db, auth, tokens };
}

function fakeMailer({ hard = new Set(), soft = new Set(), onSend } = {}) {
    const sent = [];
    return {
        sent,
        async send(msg) {
            if (hard.has(msg.to)) throw Object.assign(new Error('mailbox does not exist'), { hard: true, code: 'invalid_recipient' });
            if (soft.has(msg.to)) throw Object.assign(new Error('timeout'), { hard: false, code: 'timeout' });
            sent.push(msg);
            await onSend?.(msg, sent.length);
            return { id: `msg_${sent.length}` };
        },
    };
}

const run = (w, over = {}) => {
    const logs = [];
    const args = { db: w.db, auth: w.auth, mailer: over.mailer || fakeMailer(), keys, config: over.config || cfg(), wave: 1, size: 100, now: NOW, sleep: async () => {}, log: (m) => logs.push(String(m)), isKilled: () => false, ...over };
    return run.last = runWave(args).then((r) => ({ ...r, logs }));
};

// ---------- audience ----------

test('audience rules drop each group and count it, without addresses', async () => {
    const w = world(12, (i) => ({
        2: { platform: 'ios' }, 3: { uid: null }, 4: { verified: false }, 5: { email: 'tester.12345@gmail.com' }, 6: { active: false }, 7: { email: 'bad address' },
        8: { version: 190 }, 9: { version: 150 }, 10: { authEmail: 'someone.else@mail.test' },
    }[i]), {});
    // an address that also has an iOS token is never emailed
    w.db.store.user_notification_tokens.push({ user_email: 'player1@mail.test', user_id: 'uid1', platform: 'ios', is_active: true, last_used: daysAgo(10) });
    const c = cfg({ UPDATE_NUDGE_VERSION_COLUMN: 'app_version_code' });
    const { counts, candidates } = await planAudience({ db: w.db, keys, config: c, now: NOW });
    assert.equal(counts.invalidOrTest, 2);          // test account, malformed
    assert.equal(counts.alsoIos, 1);                // player1
    assert.equal(counts.noAccountId, 1);            // no uid: cannot be verified
    assert.equal(counts.onTargetBuild, 1);          // version 190 >= 189
    assert.ok(candidates.every((p) => p.email && p.hash));
    assert.ok(!JSON.stringify(counts).includes('@'));
    const emails = candidates.map((p) => p.email);
    for (const gone of ['player1@mail.test', 'player3@mail.test', 'player5@mail.test', 'player7@mail.test', 'player8@mail.test']) assert.ok(!emails.includes(gone), gone);
    assert.ok(emails.includes('player9@mail.test'));
    assert.equal(counts.eligible, candidates.length);
});

test('suppressed, opted-out and recently emailed people are excluded; ios-only addresses never appear', async () => {
    const w = world(8, (i) => (i === 7 ? { platform: 'ios' } : {}));
    const h = (i) => emailHash(`player${i}@mail.test`, keys);
    w.db.store.update_nudge_suppressions.push({ email_hash: h(0), reason: 'unsubscribe' });
    w.db.store.user_notification_preferences.push({ user_email: 'player1@mail.test', marketing_notifications: false });
    w.db.store.update_nudge_ledger.push({ campaign_id: 'older_campaign', email_hash: h(2), arm: 'send', state: 'sent', sent_at: daysAgo(10) });
    w.db.store.update_nudge_ledger.push({ campaign_id: 'older_campaign', email_hash: h(3), arm: 'send', state: 'sent', sent_at: daysAgo(45) });
    w.db.store.update_nudge_ledger.push({ campaign_id: 'older_campaign', email_hash: h(4), arm: 'holdout', state: 'held_out', sent_at: null });
    const { counts, candidates } = await planAudience({ db: w.db, keys, config: cfg(), now: NOW });
    const got = candidates.map((p) => p.email).sort();
    assert.deepEqual(got, ['player3@mail.test', 'player4@mail.test', 'player5@mail.test', 'player6@mail.test']);
    assert.equal(counts.suppressed, 1);
    assert.equal(counts.marketingOptedOut, 1);
    assert.equal(counts.emailedRecently, 1);
});

test('an address with any iOS token, even a deactivated one, is never emailed', async () => {
    const w = world(3);
    w.db.store.user_notification_tokens.push({ user_email: 'Player2@mail.test', user_id: 'uidx', platform: 'ios', is_active: false, last_used: daysAgo(500) });
    const { counts, candidates } = await planAudience({ db: w.db, keys, config: cfg(), now: NOW });
    assert.deepEqual(candidates.map((p) => p.email).sort(), ['player0@mail.test', 'player1@mail.test']);
    assert.equal(counts.alsoIos, 1);
});

test('the audience pages through more than one thousand token rows', async () => {
    const w = world(2300);
    const { counts } = await planAudience({ db: w.db, keys, config: cfg(), now: NOW });
    assert.equal(counts.eligible, 2300);
});

test('dry run prints counts and an expected hold-out share, writes nothing, sends nothing', async () => {
    const w = world(3000);
    const before = JSON.stringify(w.db.store);
    const mailer = fakeMailer();
    const out = await dryRun({ db: w.db, keys, config: cfg(), now: NOW });
    assert.equal(JSON.stringify(w.db.store), before);
    assert.equal(mailer.sent.length, 0);
    assert.equal(out.counts.eligible, 3000);
    assert.ok(out.counts.holdout > 230 && out.counts.holdout < 370, `holdout ${out.counts.holdout}`);
    assert.equal(out.counts.holdout + out.counts.sendArm, 3000);
    assert.ok(!JSON.stringify(out).includes('@'));
    assert.ok(w.db.calls.every((c) => c.startsWith('select')));
});

// ---------- guards ----------

test('nothing is sent unless every guard passes', async () => {
    const cases = {
        'disabled': { config: cfg({ UPDATE_NUDGE_ENABLED: 'false' }), reason: 'not_configured' },
        'kill switch env': { config: cfg({ UPDATE_NUDGE_KILL: 'true' }), reason: 'not_configured' },
        'no secret': { config: cfg({ UPDATE_NUDGE_SECRET: '' }), reason: 'not_configured' },
        'no approved fingerprint': { config: cfg({ UPDATE_NUDGE_APPROVED_FINGERPRINT: '' }), reason: 'not_configured' },
        'wrong fingerprint': { config: cfg({ UPDATE_NUDGE_APPROVED_FINGERPRINT: 'f'.repeat(64) }), reason: 'text_not_approved' },
        'no postal address': { config: cfg({ UPDATE_NUDGE_POSTAL_ADDRESS: '' }), reason: 'not_configured' },
    };
    for (const [name, c] of Object.entries(cases)) {
        const w = world(10);
        const mailer = fakeMailer();
        const r = await run(w, { config: c.config, mailer });
        assert.equal(r.skipped, c.reason, name);
        assert.equal(mailer.sent.length, 0, name);
        assert.equal(w.db.store.update_nudge_ledger.length, 0, name);
    }
});

test('the kill switch function stops a run before the first mail', async () => {
    const w = world(10);
    const mailer = fakeMailer();
    const r = await run(w, { mailer, isKilled: () => true });
    assert.equal(r.skipped, 'killed');
    assert.equal(mailer.sent.length, 0);
});

// ---------- wave 1 ----------

test('wave 1 is capped at 100, holds out about 10 percent deterministically, and mails each person once', async () => {
    const w = world(400);
    const mailer = fakeMailer();
    const r = await run(w, { mailer, size: 1000 });
    assert.equal(r.sent, FIRST_WAVE_MAX);
    assert.equal(mailer.sent.length, 100);
    assert.equal(new Set(mailer.sent.map((m) => m.to)).size, 100);
    const rows = w.db.store.update_nudge_ledger;
    const held = rows.filter((x) => x.arm === 'holdout');
    const sentRows = rows.filter((x) => x.arm === 'send');
    assert.equal(sentRows.length, 100);
    assert.ok(held.length >= 5 && held.length <= 20, `held ${held.length}`);
    for (const x of held) assert.ok(isHoldout('update_nudge_1', x.email_hash, 10));
    // held-out people received nothing
    const mailedHashes = new Set(mailer.sent.map((m) => emailHash(m.to, keys)));
    assert.ok(held.every((x) => !mailedHashes.has(x.email_hash)));
    assert.ok(sentRows.every((x) => x.state === 'sent' && x.provider_message_id && x.sent_at && x.wave === 1 && ['a', 'b'].includes(x.variant)));
});

test('every message is a complete, compliant mail', async () => {
    const w = world(30);
    const mailer = fakeMailer();
    await run(w, { mailer, size: 20 });
    for (const m of mailer.sent) {
        assert.equal(m.from, 'RiddleVerse <hello@mail.example.test>');
        assert.match(m.headers['List-Unsubscribe'], /^<https:\/\/puzzleverseai\.com\/api\/update-nudge\/unsubscribe\/v1\.u\./);
        assert.equal(m.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
        assert.ok(m.text.includes('Kreative Koala Solutions LLC'));
        assert.ok(m.text.includes('/api/update-nudge/go/'));
    }
});

test('no raw address in the ledger, the campaign row or the log', async () => {
    const w = world(60);
    const r = await run(w, { size: 40 });
    const dump = JSON.stringify([w.db.store.update_nudge_ledger, w.db.store.update_nudge_campaigns, r.logs, { ...r, logs: undefined }]);
    assert.ok(!dump.includes('@'), 'an address leaked');
    assert.ok(!/player\d+/.test(dump));
});

test('unverified accounts and address mismatches are skipped but counted', async () => {
    const w = world(40, (i) => (i % 4 === 0 ? { verified: false } : i % 4 === 1 ? { authEmail: 'other@mail.test' } : {}));
    const mailer = fakeMailer();
    const r = await run(w, { mailer, size: 100 });
    assert.ok(r.skippedUnverified >= 10);
    assert.ok(mailer.sent.every((m) => Number(m.to.match(/player(\d+)/)[1]) % 4 >= 2));
});

test('a second run of the same wave does nothing', async () => {
    const w = world(300);
    const mailer = fakeMailer();
    await run(w, { mailer, size: 50 });
    const n = mailer.sent.length;
    const again = await run(w, { mailer, size: 50 });
    assert.equal(again.skipped, 'wave_already_ran');
    assert.equal(mailer.sent.length, n);
});

// ---------- auto-stop ----------

test('more than 2 percent bounces halts the campaign and later runs refuse', async () => {
    const w = world(400);
    const hard = new Set(Array.from({ length: 400 }, (_, i) => `player${i}@mail.test`).filter((_, i) => i % 6 === 0));
    const mailer = fakeMailer({ hard });
    const r = await run(w, { mailer, size: 100, config: cfg({ UPDATE_NUDGE_BATCH_SIZE: '20' }) });
    assert.equal(r.stopped, 'bounce_rate');
    assert.ok(mailer.sent.length < 100, 'it must stop before the wave ends');
    assert.equal(w.db.store.update_nudge_campaigns[0].state, 'halted');
    const again = await run(w, { mailer, wave: 2, size: 100 });
    assert.equal(again.skipped, 'halted');
});

test('a single complaint halts at once, and nothing more is sent', async () => {
    const w = world(300);
    const mailer = fakeMailer({
        onSend: async (_m, n) => {
            if (n === 25) { const row = w.db.store.update_nudge_ledger.find((x) => x.arm === 'send'); row.complained_at = NOW.toISOString(); row.state = 'complained'; }
        },
    });
    const r = await run(w, { mailer, size: 100, config: cfg({ UPDATE_NUDGE_BATCH_SIZE: '10' }) });
    assert.equal(r.stopped, 'complaint');
    assert.ok(mailer.sent.length <= 30, `sent ${mailer.sent.length}`);
    assert.equal(w.db.store.update_nudge_campaigns[0].state, 'halted');
});

test('the kill switch flipped mid-run stops at the next batch', async () => {
    const w = world(300);
    let killed = false;
    const mailer = fakeMailer({ onSend: async (_m, n) => { if (n === 15) killed = true; } });
    const r = await run(w, { mailer, size: 100, isKilled: () => killed, config: cfg({ UPDATE_NUDGE_BATCH_SIZE: '10' }) });
    assert.equal(r.stopped, 'killed');
    assert.ok(mailer.sent.length <= 20, `sent ${mailer.sent.length}`);
});

test('repeated provider failures stop the run', async () => {
    const w = world(200);
    const soft = new Set(Array.from({ length: 200 }, (_, i) => `player${i}@mail.test`));
    const r = await run(w, { mailer: fakeMailer({ soft }), size: 100, config: cfg({ UPDATE_NUDGE_BATCH_SIZE: '10' }) });
    assert.equal(r.stopped, 'send_errors');
});

// ---------- later waves ----------

async function finishedWave1(extra = {}) {
    const w = world(900);
    const mailer = fakeMailer();
    await run(w, { mailer, size: 100 });
    return { w, mailer };
}

test('wave 2 waits for the settle time and a clean wave 1, and cannot skip ahead', async () => {
    const { w, mailer } = await finishedWave1();
    const soon = await run(w, { mailer, wave: 2, size: 500, now: new Date(NOW.getTime() + 3600e3) });
    assert.equal(soon.skipped, 'previous_wave_settling');
    const skip = await run(w, { mailer, wave: 3, size: 500, now: new Date(NOW.getTime() + 48 * 3600e3) });
    assert.equal(skip.skipped, 'previous_wave_missing');
    // wave 1 now shows 4 bounces out of 100 after the settle time
    w.db.store.update_nudge_ledger.filter((x) => x.arm === 'send').slice(0, 4).forEach((x) => { x.bounced_at = NOW.toISOString(); x.state = 'bounced'; });
    const dirty = await run(w, { mailer, wave: 2, size: 500, now: new Date(NOW.getTime() + 48 * 3600e3) });
    assert.equal(dirty.skipped, 'previous_wave_not_clean');
});

test('wave 2 sends to new people only, after a clean, settled wave 1', async () => {
    const { w, mailer } = await finishedWave1();
    const first = new Set(mailer.sent.map((m) => m.to));
    const r = await run(w, { mailer, wave: 2, size: 300, now: new Date(NOW.getTime() + 48 * 3600e3) });
    assert.equal(r.sent, 300);
    const second = mailer.sent.slice(100).map((m) => m.to);
    assert.ok(second.every((to) => !first.has(to)));
    const stats = await campaignStats(w.db, 'update_nudge_1');
    assert.equal(stats.sent, 400);
    assert.equal(stats.bounced, 0);
});

test('wave size can never exceed the hard cap', async () => {
    const { w, mailer } = await finishedWave1();
    const r = await run(w, { mailer, wave: 2, size: 50000, now: new Date(NOW.getTime() + 48 * 3600e3) });
    assert.ok(r.sent <= 5000);
});

test('changing the approved text after a campaign started is refused', async () => {
    const w = world(100);
    const mailer = fakeMailer();
    await run(w, { mailer, size: 10 });
    w.db.store.update_nudge_campaigns[0].text_fingerprint = 'e'.repeat(64);
    const r = await run(w, { mailer, wave: 2, size: 10, now: new Date(NOW.getTime() + 48 * 3600e3) });
    assert.equal(r.skipped, 'fingerprint_changed');
});
