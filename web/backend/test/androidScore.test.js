// POST /update-score (Android): a token must own the row's userId; tokenless requests from old builds are accepted and counted
// until the transition ends, then refused. Nothing real is contacted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createAndroidUpdateScoreHandler, identityOwnsRow, tokenlessAllowed, TOKENLESS_ALLOWED_UNTIL } from '../services/androidScore.js';

function fakeDb(rows = {}) {
    const writes = []; const rpcs = [];
    return {
        rows, writes, rpcs,
        rpc: (name, args) => { rpcs.push({ name, args }); return Promise.resolve({ data: 1, error: null }); },
        from: () => ({
            select: () => ({ eq: (_c, id) => ({ maybeSingle: async () => ({ data: rows[id] ? { score: rows[id].score } : null, error: null }) }) }),
            upsert: async (row) => { writes.push(row); rows[row.user_id] = row; return { error: null }; },
        }),
    };
}
const IDS = {
    fb: { uid: 'FbUid1', provider: 'firebase', raw: { email: 'Pat@Gmail.com', email_verified: true } },
    sb: { uid: 'sb_1', provider: 'supabase', raw: { email: 'kim@example.com', email_confirmed_at: '2026-12-25T00:00:00Z' } },
    fbUnverified: { uid: 'FbUid2', provider: 'firebase', raw: { email: 'lee@example.com', email_verified: false } },
};
const verify = async (t) => { if (IDS[t]) return IDS[t]; throw new Error('bad token'); };
const BEFORE = Date.parse('2027-01-10T00:00:00Z');
const AFTER = Date.parse(TOKENLESS_ALLOWED_UNTIL) + 1;

async function call(handler, { token, body }) {
    const req = { headers: token ? { authorization: `Bearer ${token}` } : {}, body, get: () => 'okhttp/4' };
    const res = { statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
    await handler(req, res);
    return res;
}
const h = (db, now = BEFORE) => createAndroidUpdateScoreHandler({ getDb: () => db, verify, now: () => now, log: () => {} });

test('a token for the account adds to its email row (case-insensitive email match)', async () => {
    const db = fakeDb({ 'pat@gmail.com': { score: 100 } });
    const r = await call(h(db), { token: 'fb', body: { userId: 'pat@gmail.com', name: 'Pat', score: 20 } });
    assert.equal(r.statusCode, 200);
    assert.equal(r.body.newTotal, 120);
    assert.equal(db.rpcs.length, 0);
});

test('a token may also use its uid as the row key', async () => {
    const db = fakeDb();
    const r = await call(h(db), { token: 'sb', body: { userId: 'sb_1', name: 'Kim', score: 5 } });
    assert.equal(r.statusCode, 200);
});

test('a token for another account: 403, nothing written', async () => {
    const db = fakeDb();
    const r = await call(h(db), { token: 'sb', body: { userId: 'pat@gmail.com', name: 'x', score: 5 } });
    assert.equal(r.statusCode, 403);
    assert.equal(db.writes.length, 0);
});

test('an invalid token is always 401, even inside the transition window', async () => {
    const db = fakeDb();
    const r = await call(h(db), { token: 'forged', body: { userId: 'pat@gmail.com', name: 'x', score: 5 } });
    assert.equal(r.statusCode, 401);
    assert.equal(db.writes.length, 0);
});

test('tokenless (old builds): accepted and counted during the window', async () => {
    const db = fakeDb();
    const r = await call(h(db), { body: { userId: 'old@gmail.com', name: 'Old', score: 10 } });
    assert.equal(r.statusCode, 200);
    assert.equal(db.writes.length, 1);
    assert.equal(db.rpcs[0].name, 'rv_rate_take');
    assert.equal(db.rpcs[0].args.p_scope, 'score:tokenless');
    assert.equal(db.rpcs[0].args.p_window_start, '2027-01-10T00:00:00.000Z');
});

test('tokenless after the window: 401, nothing written', async () => {
    const db = fakeDb();
    const r = await call(h(db, AFTER), { body: { userId: 'old@gmail.com', name: 'Old', score: 10 } });
    assert.equal(r.statusCode, 401);
    assert.equal(db.writes.length, 0);
    assert.equal(tokenlessAllowed(AFTER), false);
    assert.equal(tokenlessAllowed(BEFORE), true);
});

test('validation still comes first (400) and the per-call clamp holds', async () => {
    const db = fakeDb();
    assert.equal((await call(h(db), { body: {} })).statusCode, 400);
    const r = await call(h(db), { token: 'fb', body: { userId: 'pat@gmail.com', name: 'Pat', score: 148210 } });
    assert.equal(r.body.addedScore, 1000);
});

test('identityOwnsRow', () => {
    assert.equal(identityOwnsRow(IDS.fb, 'PAT@gmail.com'), true);
    assert.equal(identityOwnsRow(IDS.fb, 'FbUid1'), true);
    assert.equal(identityOwnsRow(IDS.fb, 'fbuid1'), false);
    assert.equal(identityOwnsRow(IDS.fb, ''), false);
    assert.equal(identityOwnsRow(null, 'pat@gmail.com'), false);
});

// Email sign-in on Android: the Supabase bridge signs the app into Firebase with a custom token, whose ID token has the
// canonical uid and no email claim. Found on the 215 phone test (403 for a just-confirmed account).
function bridgedDb({ confirmed = true } = {}) {
    const base = fakeDb();
    const from = base.from;
    base.from = (table) => table === 'auth_identity_map'
        ? { select: () => ({ eq: (_c, uid) => ({ limit: async () => ({ data: uid === 'sb_abc' ? [{ supabase_user_id: 'abc' }] : [], error: null }) }) }) }
        : from(table);
    base.auth = { admin: { getUserById: async (id) => ({ data: { user: id === 'abc' ? { email: 'New@Example.com', email_confirmed_at: confirmed ? '2026-12-25T00:00:00Z' : null } : null } }) } };
    return base;
}
const bridgedVerify = async (t) => {
    if (t === 'custom') return { uid: 'sb_abc', provider: 'firebase', raw: { uid: 'sb_abc', provider: 'supabase' } };
    throw new Error('bad token');
};
const hb = (db) => createAndroidUpdateScoreHandler({ getDb: () => db, verify: bridgedVerify, now: () => BEFORE, log: () => {} });

test('custom-token session (no email claim) owns the confirmed email of its linked Supabase account', async () => {
    const { __clearAccountEmailCache } = await import('../services/accountEmail.js');
    __clearAccountEmailCache();
    const db = bridgedDb();
    const r = await call(hb(db), { token: 'custom', body: { userId: 'new@example.com', name: 'New', score: 7 } });
    assert.equal(r.statusCode, 200);
    assert.equal(db.writes[0].user_id, 'new@example.com');
});

test('custom-token session: another email, or an unconfirmed linked email, is still 403', async () => {
    const { __clearAccountEmailCache } = await import('../services/accountEmail.js');
    __clearAccountEmailCache();
    const other = await call(hb(bridgedDb()), { token: 'custom', body: { userId: 'pat@gmail.com', name: 'x', score: 7 } });
    assert.equal(other.statusCode, 403);
    __clearAccountEmailCache();
    const unconfirmed = await call(hb(bridgedDb({ confirmed: false })), { token: 'custom', body: { userId: 'new@example.com', name: 'x', score: 7 } });
    assert.equal(unconfirmed.statusCode, 403);
});

test('an unverified email never claims its email row: 403 email_unverified, nothing written; its uid row still works', async () => {
    const db = fakeDb({ 'lee@example.com': { score: 50 } });
    const r = await call(h(db), { token: 'fbUnverified', body: { userId: 'lee@example.com', name: 'Lee', score: 5 } });
    assert.equal(r.statusCode, 403);
    assert.equal(r.body.error, 'email_unverified');
    assert.equal(db.writes.length, 0);
    assert.equal(identityOwnsRow(IDS.fbUnverified, 'lee@example.com'), false);
    const own = await call(h(db), { token: 'fbUnverified', body: { userId: 'FbUid2', name: 'Lee', score: 5 } });
    assert.equal(own.statusCode, 200);
});

test('a Supabase token counts its email only once confirmed', () => {
    assert.equal(identityOwnsRow(IDS.sb, 'kim@example.com'), true);
    assert.equal(identityOwnsRow({ uid: 'sb_2', provider: 'supabase', raw: { email: 'kim@example.com' } }, 'kim@example.com'), false);
});
