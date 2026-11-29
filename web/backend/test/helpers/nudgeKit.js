// Shared fixtures for the update-nudge tests: a fake audience, fake mailer, a runner with a ticking clock, and helpers
// that stand in for the provider webhook. Nothing here touches a database, Firebase or a mail provider.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fakeSupabase } from './fakeSupabase.js';
import { nudgeConfig } from '../../services/updateNudge/config.js';
import { deriveKeys } from '../../services/updateNudge/tokens.js';
import { templateFingerprint } from '../../services/updateNudge/template.js';
import { runWave } from '../../services/updateNudge/campaign.js';

export const SECRET = 'q'.repeat(40);
export const WH_SECRET = `whsec_${Buffer.from('w'.repeat(24)).toString('base64')}`;
export const APPROVED_POSTAL = 'Kreative Koala Solutions LLC, 5900 Balcones Drive, Ste 100, Austin, TX 78731';
export const FROM = 'RiddleVerse <updates@send.kreativekoala.llc>';
export const NOW = new Date('2026-12-02T16:00:00Z');
export const keys = deriveKeys(SECRET);
export const daysAgo = (n) => new Date(NOW.getTime() - n * 86400e3).toISOString();
export const later = (hours) => new Date(NOW.getTime() + hours * 3600e3);
export const PK = {
    update_nudge_ledger: ['campaign_id', 'email_hash'], update_nudge_campaigns: ['campaign_id'], update_nudge_suppressions: ['email_hash'],
    update_nudge_webhook_events: ['event_id'], update_nudge_key_checks: ['key_id'],
};

export const tmpFile = (name = 'unconfirmed.jsonl') => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nudge-test-')), name);

export const ENV = {
    UPDATE_NUDGE_ENABLED: 'true', UPDATE_NUDGE_SECRET: SECRET, UPDATE_NUDGE_TARGET_BUILD: '189', UPDATE_NUDGE_CAMPAIGN: 'update_nudge_1',
    UPDATE_NUDGE_FROM: FROM, UPDATE_NUDGE_POSTAL_ADDRESS: APPROVED_POSTAL, UPDATE_NUDGE_RESEND_API_KEY: 're_test_key_value',
    UPDATE_NUDGE_WEBHOOK_SECRET: WH_SECRET, UPDATE_NUDGE_APPROVED_FINGERPRINT: templateFingerprint(),
    UPDATE_NUDGE_BATCH_PAUSE_MS: '0', UPDATE_NUDGE_SEND_DELAY_MS: '0', UPDATE_NUDGE_FALLBACK_FILE: tmpFile('default.jsonl'),
};
/** A configuration with its own fallback file (so one test's unreconciled entries never block another's run). */
export const cfg = (extra = {}) => nudgeConfig({ ...ENV, UPDATE_NUDGE_FALLBACK_FILE: tmpFile(), ...extra });

/**
 * n Android sign-ins; `over(i)` customises person i. Options: noSelftest (no verified webhook event on record),
 * db (options for the fake database: maxRows, failOn, tamper), extra (more tables).
 */
export function world(n, over = () => ({}), { extraTables = {}, noSelftest = false, db: dbOptions = {} } = {}) {
    const tokens = [];
    const users = new Map();
    for (let i = 0; i < n; i++) {
        const o = over(i) || {};
        const email = o.email || `player${i}@mail.test`;
        const uid = o.uid === undefined ? `uid${i}` : o.uid;
        tokens.push({ id: i + 1, user_email: email, user_id: uid, firebase_uid: uid, platform: o.platform || 'android', is_active: o.active ?? true, last_used: o.lastUsed || daysAgo(300 + (i % 50)), ...(o.version !== undefined ? { app_version_code: o.version } : {}) });
        if (uid) users.set(uid, { uid, email: o.authEmail || email, emailVerified: o.verified ?? true, disabled: o.disabled ?? false });
    }
    const events = noSelftest ? [] : [{ event_id: 'selftest_1', event_type: 'update_nudge.selftest', selftest: true, matched: true, campaign_id: null, received_at: daysAgo(1) }];
    const db = fakeSupabase({
        user_notification_tokens: tokens, user_notification_preferences: [], update_nudge_ledger: [], update_nudge_campaigns: [], update_nudge_suppressions: [],
        update_nudge_webhook_events: events, update_nudge_key_checks: [], ...extraTables,
    }, { pk: PK, defaults: { update_nudge_ledger: { key_id: 'k1' }, update_nudge_suppressions: { key_id: 'k1' } }, ...dbOptions });
    const auth = { getUsers: async (ids) => ({ users: ids.map(({ uid }) => users.get(uid)).filter(Boolean) }) };
    return { db, auth, tokens, users };
}

export function fakeMailer({ hard = new Set(), soft = new Set(), onSend, failWith } = {}) {
    const sent = [];
    return {
        sent,
        async send(msg) {
            if (failWith) throw failWith(msg, sent.length + 1);
            if (hard.has(msg.to)) throw Object.assign(new Error('mailbox does not exist'), { hard: true, code: 'invalid_recipient' });
            if (soft.has(msg.to)) throw Object.assign(new Error('timeout'), { hard: false, code: 'timeout' });
            sent.push(msg);
            await onSend?.(msg, sent.length);
            return { id: `msg_${sent.length}` };
        },
    };
}

/** Runs one wave with a clock that ticks one second per call (so send times are real, distinct and ordered). */
export function run(w, over = {}) {
    const logs = [];
    let tick = 0;
    const args = {
        db: w.db, auth: w.auth, mailer: over.mailer || fakeMailer(), keys, config: over.config || cfg(), wave: 1, size: 100, now: NOW,
        clock: () => new Date(NOW.getTime() + (tick++) * 1000), sleep: async () => {}, log: (m) => logs.push(String(m)), isKilled: () => false, ...over,
    };
    return runWave(args).then((r) => ({ ...r, logs }));
}

/** What the provider's webhook would have done for a finished wave: `share` of its accepted mails get a delivered event. */
export function deliver(w, wave, share = 1) {
    const rows = w.db.store.update_nudge_ledger.filter((r) => r.wave === wave && r.arm === 'send' && r.state === 'sent');
    rows.slice(0, Math.ceil(rows.length * share)).forEach((r) => { r.delivered_at = NOW.toISOString(); });
    return rows.length;
}

/** Runs waves 1..upTo in order, delivering each, 48 hours apart. Returns the results. */
export async function runWaves(w, mailer, upTo, size = 5000, over = {}) {
    const out = [];
    for (let wave = 1; wave <= upTo; wave++) {
        out.push(await run(w, { mailer, wave, size, now: later(48 * wave), ...over }));
        deliver(w, wave);
    }
    return out;
}

/** The database comes back: every injected failure is switched off (the stored rows are kept). */
export function heal(w) {
    for (const key of Object.keys(w.db.failOn)) delete w.db.failOn[key];
    return w;
}
