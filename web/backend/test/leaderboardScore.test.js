import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createUpdateScoreHandler, leaderboardNameFor } from '../services/leaderboardScore.js';

function fakeDb(rows = {}) {
    const writes = [];
    return {
        rows, writes,
        from: () => ({
            select: () => ({ eq: (_c, id) => ({ maybeSingle: async () => ({ data: rows[id] ? { score: rows[id].score } : null, error: null }) }) }),
            upsert: async (row) => { writes.push(row); rows[row.user_id] = row; return { error: null }; },
        }),
    };
}
const IDS = {
    fb: { uid: 'FbUid1', provider: 'firebase', raw: { name: 'Pat Lee', email: 'pat@gmail.com', email_verified: true } },
    sb: { uid: 'sb_123', provider: 'supabase', raw: { email: 'kim@example.com', user_metadata: { full_name: 'Kim Park' } } },
    bare: { uid: 'Bare1', provider: 'firebase', raw: { email: 'bare@example.com' } },
};
const verify = async (t) => { if (IDS[t]) return IDS[t]; throw new Error('bad token'); };

async function call(handler, { token, body }) {
    const req = { headers: token ? { authorization: `Bearer ${token}` } : {}, body };
    const res = { statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
    await handler(req, res);
    return res;
}

test('score is an amount added to the stored total (not a balance)', async () => {
    const db = fakeDb({ FbUid1: { score: 500 } });
    const h = createUpdateScoreHandler({ getDb: () => db, verify });
    const r1 = await call(h, { token: 'fb', body: { score: 10 } });
    assert.deepEqual(r1.body, { previousScore: 500, addedScore: 10, newTotal: 510 });
    const r2 = await call(h, { token: 'fb', body: { score: 15 } });
    assert.equal(r2.body.newTotal, 525);
    assert.equal(db.rows.FbUid1.score, 525);
});

test('a single call is still clamped (an old client posting its whole balance adds at most 1000)', async () => {
    const db = fakeDb();
    const r = await call(createUpdateScoreHandler({ getDb: () => db, verify }), { token: 'fb', body: { score: 148210 } });
    assert.equal(r.body.addedScore, 1000);
});

test('no token or a bad token: 401 and nothing written', async () => {
    const db = fakeDb();
    const h = createUpdateScoreHandler({ getDb: () => db, verify });
    for (const token of [null, 'forged']) {
        const r = await call(h, { token, body: { userId: 'Victim', name: 'x', score: 10 } });
        assert.equal(r.statusCode, 401);
    }
    assert.equal(db.writes.length, 0);
});

test('user id and name come from the token, never the body', async () => {
    const db = fakeDb();
    await call(createUpdateScoreHandler({ getDb: () => db, verify }), { token: 'fb', body: { userId: 'Victim', name: 'web-user', score: 5 } });
    assert.equal(db.writes.length, 1);
    assert.equal(db.writes[0].user_id, 'FbUid1');
    assert.equal(db.writes[0].name, 'Pat Lee');
    assert.equal(db.rows.Victim, undefined);
});

test('Supabase tokens (dual verification) are accepted with the metadata name', async () => {
    const db = fakeDb();
    await call(createUpdateScoreHandler({ getDb: () => db, verify }), { token: 'sb', body: { score: 5 } });
    assert.equal(db.writes[0].user_id, 'sb_123');
    assert.equal(db.writes[0].name, 'Kim Park');
});

test('no name on the account: "Player", never the email', async () => {
    const db = fakeDb();
    await call(createUpdateScoreHandler({ getDb: () => db, verify }), { token: 'bare', body: { score: 5 } });
    assert.equal(db.writes[0].name, 'Player');
    assert.ok(!JSON.stringify(db.writes).includes('@'));
});

test('name rules: display name, then first name, then Player; emails and web-user refused', () => {
    assert.equal(leaderboardNameFor({ name: 'Pat Lee', given_name: 'Pat' }), 'Pat Lee');
    assert.equal(leaderboardNameFor({ given_name: 'Pat' }), 'Pat');
    assert.equal(leaderboardNameFor({ user_metadata: { first_name: 'Kim' } }), 'Kim');
    assert.equal(leaderboardNameFor({ name: 'pat@gmail.com', given_name: 'Pat' }), 'Pat');
    assert.equal(leaderboardNameFor({ name: 'web-user' }), 'Player');
    assert.equal(leaderboardNameFor(null), 'Player');
});

test('invalid amounts are rejected before any write', async () => {
    const db = fakeDb();
    const h = createUpdateScoreHandler({ getDb: () => db, verify });
    for (const score of [0, -5, 'abc', null]) {
        const r = await call(h, { token: 'fb', body: { score } });
        assert.equal(r.statusCode, 400);
    }
    assert.equal(db.writes.length, 0);
});

test('the web client sends only the amount just earned, with no user id or name', () => {
    const api = readFileSync(new URL('../../frontend/src/services/api.js', import.meta.url), 'utf8');
    assert.doesNotMatch(api, /web-user/);
    assert.match(api, /JSON\.stringify\(\{ score: amount \}\)/);
    const ctx = readFileSync(new URL('../../frontend/src/context/GameContext.jsx', import.meta.url), 'utf8');
    assert.match(ctx, /addLeaderboardPoints\(amount\)/);
    assert.doesNotMatch(ctx, /updateCoins\(/);
});
