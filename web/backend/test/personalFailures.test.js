import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createPersonalFailures } from '../utils/personalFailures.js';
import { verifiedCaller } from '../middleware/callerIdentity.js';

const UID = 'Abc123def456Ghi789jkl012Mno3'; // a Firebase uid
async function run({ on = true, email = 'person@host.io', token = 'Bearer t' } = {}) {
    if (on) process.env.REPORT_USER_REF = '1'; else delete process.env.REPORT_USER_REF;
    const sent = []; const answers = [403, 500, 200];
    const app = express();
    app.use(createPersonalFailures((r) => sent.push(r)).express());
    app.post('/api/games/:id/buy', async (req, res) => {
        await verifiedCaller(req, async () => ({ uid: UID, provider: 'firebase', raw: { email, email_verified: true } }));
        const s = answers.shift(); res.status(s).json(s === 403 ? { error: 'NOT_ENOUGH_COINS' } : {});
    });
    const srv = app.listen(0);
    for (let i = 0; i < 3; i++) await (await fetch(`http://127.0.0.1:${srv.address().port}/api/games/my-game/buy?userId=someone`, { method: 'POST', headers: token ? { authorization: token } : {} })).text();
    await new Promise((d) => setTimeout(d, 20));
    srv.close(); delete process.env.REPORT_USER_REF;
    return sent;
}
test('a verified player: refusal, server error and success, with the account and no content', async () => {
    const sent = await run();
    assert.deepEqual(sent.map((s) => [s.kind, s.flow, s.message, s.userRef]), [
        ['refusal', 'POST /api/games/:id/buy', 'HTTP 403 NOT_ENOUGH_COINS', UID], ['refusal', 'POST /api/games/:id/buy', 'HTTP 500', UID],
        ['recovered', 'POST /api/games/:id/buy', 'worked after failing', UID]]);
});
test('switched off (today): only the refusal is counted, without an account', async () => {
    const sent = await run({ on: false });
    assert.equal(sent.length, 1); assert.ok(!JSON.stringify(sent).includes(UID));
});
test('an id named in the query is not a person, and test accounts are left out', async () => {
    assert.deepEqual(await run({ token: '' }), []);
    assert.deepEqual(await run({ email: 'first.last.12345@gmail.com' }), []);
});
