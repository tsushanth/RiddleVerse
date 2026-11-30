// The update-nudge routes over a real local HTTP server (express), with a faked database. No mail is sent.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { fakeSupabase } from './helpers/fakeSupabase.js';
import { nudgeConfig } from '../services/updateNudge/config.js';
import { deriveKeys, emailHash, signToken } from '../services/updateNudge/tokens.js';
import { createUpdateNudgeRouter } from '../routes/updateNudge.routes.js';

const SECRET = 'z'.repeat(40);
const WH = `whsec_${Buffer.from('v'.repeat(24)).toString('base64')}`;
const keys = deriveKeys(SECRET);
const config = nudgeConfig({ UPDATE_NUDGE_ENABLED: 'true', UPDATE_NUDGE_SECRET: SECRET, UPDATE_NUDGE_WEBHOOK_SECRET: WH, UPDATE_NUDGE_CAMPAIGN: 'update_nudge_1' });
const hash = emailHash('p@x.test', keys);

async function withServer(fn) {
    const db = fakeSupabase({
        update_nudge_ledger: [{ campaign_id: 'update_nudge_1', email_hash: hash, arm: 'send', wave: 1, state: 'sent', provider_message_id: 'm1', sent_at: new Date().toISOString() }],
        update_nudge_campaigns: [{ campaign_id: 'update_nudge_1', state: 'active' }], update_nudge_suppressions: [],
    }, { pk: { update_nudge_suppressions: ['email_hash'] } });
    const app = express();
    app.use('/api/update-nudge', createUpdateNudgeRouter({ db, keys, config }));
    app.use(express.json());
    const server = app.listen(0);
    try { await fn(`http://127.0.0.1:${server.address().port}/api/update-nudge`, db); } finally { server.close(); }
}
const tok = (purpose) => signToken(keys, { purpose, campaign: 'update_nudge_1', variant: 'b', hash });

test('click redirects to Play, GET unsubscribe confirms only, POST unsubscribes (form or one-click)', async () => {
    await withServer(async (base, db) => {
        const go = await fetch(`${base}/go/${tok('c')}`, { redirect: 'manual' });
        assert.equal(go.status, 302);
        assert.match(go.headers.get('location'), /^https:\/\/play\.google\.com\/store\/apps\/details\?id=com\.kreativekoala\.riddleverse&referrer=/);
        const page = await fetch(`${base}/unsubscribe/${tok('u')}`);
        assert.equal(page.status, 200);
        assert.equal(db.store.update_nudge_suppressions.length, 0);
        const post = await fetch(`${base}/unsubscribe/${tok('u')}`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' });
        assert.equal(post.status, 200);
        assert.equal(db.store.update_nudge_suppressions.length, 1);
    });
});

test('the webhook takes the raw body and checks the signature', async () => {
    await withServer(async (base, db) => {
        const raw = JSON.stringify({ type: 'email.complained', data: { email_id: 'm1' } });
        const at = Math.floor(Date.now() / 1000);
        const sig = crypto.createHmac('sha256', Buffer.from(WH.replace('whsec_', ''), 'base64')).update(`id1.${at}.${raw}`).digest('base64');
        const bad = await fetch(`${base}/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'svix-id': 'id1', 'svix-timestamp': String(at), 'svix-signature': 'v1,AAAA' }, body: raw });
        assert.equal(bad.status, 401);
        const ok = await fetch(`${base}/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'svix-id': 'id1', 'svix-timestamp': String(at), 'svix-signature': `v1,${sig}` }, body: raw });
        assert.equal(ok.status, 200);
        assert.equal(db.store.update_nudge_campaigns[0].state, 'halted');
    });
});
