// The outcome report: refreshed push tokens in the mailed group against the held-out group. Aggregates only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeSupabase } from './helpers/fakeSupabase.js';
import { deriveKeys, emailHash } from '../services/updateNudge/tokens.js';
import { nudgeConfig } from '../services/updateNudge/config.js';
import { outcomeReport } from '../services/updateNudge/report.js';

const keys = deriveKeys('r'.repeat(40));
const config = nudgeConfig({ UPDATE_NUDGE_CAMPAIGN: 'update_nudge_1' });
const SENT = '2026-12-02T16:00:00.000Z';
const h = (n) => emailHash(`p${n}@x.test`, keys);

test('refresh rate by arm, with click, unsubscribe and bounce counts, and no addresses', async () => {
    const ledger = [];
    const tokens = [];
    // 10 mailed (3 refreshed after the send, 2 clicked, 1 unsubscribed), 10 held out (1 refreshed)
    for (let i = 0; i < 10; i++) {
        ledger.push({ campaign_id: 'update_nudge_1', email_hash: h(i), arm: 'send', wave: 1, state: i === 9 ? 'bounced' : 'sent', sent_at: SENT, clicked_at: i < 2 ? SENT : null, unsubscribed_at: i === 8 ? SENT : null, bounced_at: i === 9 ? SENT : null });
        tokens.push({ user_email: `p${i}@x.test`, platform: 'android', is_active: true, last_used: i < 3 ? '2026-12-03T00:00:00Z' : '2026-03-01T00:00:00Z' });
    }
    for (let i = 10; i < 20; i++) {
        ledger.push({ campaign_id: 'update_nudge_1', email_hash: h(i), arm: 'holdout', wave: 1, state: 'held_out' });
        tokens.push({ user_email: `p${i}@x.test`, platform: 'android', is_active: true, last_used: i === 10 ? '2026-12-03T00:00:00Z' : '2026-03-01T00:00:00Z' });
    }
    const db = fakeSupabase({ user_notification_tokens: tokens, update_nudge_ledger: ledger });
    const r = await outcomeReport({ db, keys, config });
    assert.equal(r.send.n, 10);
    assert.equal(r.send.refreshed, 3);
    assert.equal(r.holdout.n, 10);
    assert.equal(r.holdout.refreshed, 1);
    assert.equal(r.send.clicked, 2);
    assert.equal(r.send.unsubscribed, 1);
    assert.equal(r.send.bounced, 1);
    assert.ok(Math.abs(r.liftPoints - 20) < 1e-9);
    assert.ok(!JSON.stringify(r).includes('@'));
});
