// "Leaderboard name": validation, the keys a player owns, and the token-only read / write handlers. Nothing real is contacted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { validateLeaderboardName, ownerKeys, ownerKeysOf, nameKey, chosenNamesFor, createGetNameHandler, createSetNameHandler } from '../services/leaderboardNames.js';

test('valid names are trimmed and their spaces collapsed', () => {
    assert.deepEqual(validateLeaderboardName('  Puzzle   Pro '), { ok: true, name: 'Puzzle Pro' });
    for (const n of ['Al', 'Μιχάλης', 'José_99', "O'Neil-2", 'नमस्ते', '王小明', 'a.b']) assert.equal(validateLeaderboardName(n).ok, true, n);
    assert.deepEqual(validateLeaderboardName(''), { ok: true, name: '' });
    assert.deepEqual(validateLeaderboardName(null), { ok: true, name: '' });
});

test('length is 2..20 characters', () => {
    assert.equal(validateLeaderboardName('A').error, 'name_length');
    assert.equal(validateLeaderboardName('x'.repeat(21)).error, 'name_length');
    assert.equal(validateLeaderboardName('x'.repeat(20)).ok, true);
});

test('emails, links, markup, symbols and the old placeholder are refused', () => {
    for (const n of ['me@mail.com', 'http stuff', 'www.site.io', '<b>hi</b>', 'a;drop', '_lead', '😀😀', 'web-user', 'Web-User', 42]) {
        assert.equal(validateLeaderboardName(n).ok, false, String(n));
    }
});

test('a player owns its uid and its lowercased email', () => {
    assert.deepEqual(ownerKeys({ uid: 'U1', raw: { email: 'Pat@Gmail.com', email_verified: true } }), ['U1', 'pat@gmail.com']);
    // An unverified address never claims the email row; a Supabase address counts once confirmed.
    assert.deepEqual(ownerKeys({ uid: 'U1', provider: 'firebase', raw: { email: 'Pat@Gmail.com', email_verified: false } }), ['U1']);
    assert.deepEqual(ownerKeys({ uid: 'sb_1', provider: 'supabase', raw: { email: 'kim@example.com' } }), ['sb_1']);
    assert.deepEqual(ownerKeys({ uid: 'sb_1', provider: 'supabase', raw: { email: 'kim@example.com', email_confirmed_at: 'x' } }), ['sb_1', 'kim@example.com']);
    assert.deepEqual(ownerKeys({ uid: 'U1', raw: {} }), ['U1']);
    assert.equal(nameKey('Pat@Gmail.com'), 'pat@gmail.com');
    assert.equal(nameKey('AbC'), 'AbC');
});

function fakeDb(store = {}) {
    const ops = [];
    const db = {
        store, ops,
        from: () => ({
            select: () => ({ in: async (_c, keys) => ({ data: keys.filter((k) => k in store).map((k) => ({ user_id: k, display_name: store[k] })), error: null }) }),
            upsert: async (rows) => { ops.push(['upsert', rows]); for (const r of rows) store[r.user_id] = r.display_name; return { error: null }; },
            delete: () => ({ in: async (_c, keys) => { ops.push(['delete', keys]); for (const k of keys) delete store[k]; return { error: null }; } }),
        }),
    };
    return db;
}
const verify = async (t) => { if (t === 'ok') return { uid: 'U1', provider: 'firebase', raw: { email: 'Pat@Gmail.com', email_verified: true, name: 'Pat Lee' } }; throw new Error('bad'); };
async function call(handler, { token, body } = {}) {
    const req = { headers: token ? { authorization: `Bearer ${token}` } : {}, body };
    const res = { statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
    await handler(req, res);
    return res;
}

test('set: writes the name under both keys; clear removes them; get reads it back', async () => {
    const db = fakeDb();
    const set = createSetNameHandler({ getDb: () => db, verify });
    const get = createGetNameHandler({ getDb: () => db, verify });
    assert.deepEqual((await call(get, { token: 'ok' })).body, { success: true, name: null, defaultName: 'Pat Lee' });
    const r = await call(set, { token: 'ok', body: { name: ' Riddle  King ' } });
    assert.deepEqual(r.body, { success: true, name: 'Riddle King' });
    assert.deepEqual(db.store, { U1: 'Riddle King', 'pat@gmail.com': 'Riddle King' });
    assert.equal((await call(get, { token: 'ok' })).body.name, 'Riddle King');
    await call(set, { token: 'ok', body: { name: '' } });
    assert.deepEqual(db.store, {});
});

test('set: invalid name 400 with a code, no token / bad token 401, nothing written', async () => {
    const db = fakeDb();
    const set = createSetNameHandler({ getDb: () => db, verify });
    assert.deepEqual((await call(set, { token: 'ok', body: { name: 'me@x.com' } })).body, { error: 'name_characters' });
    assert.equal((await call(set, { body: { name: 'Fine' } })).statusCode, 401);
    assert.equal((await call(set, { token: 'nope', body: { name: 'Fine' } })).statusCode, 401);
    assert.equal(db.ops.length, 0);
});

test('chosenNamesFor matches email rows without case and never throws', async () => {
    const db = fakeDb({ 'pat@gmail.com': 'Riddle King', U2: 'Zed' });
    const m = await chosenNamesFor(db, ['Pat@gmail.com', 'U2', 'U3', null]);
    assert.equal(m.get(nameKey('Pat@gmail.com')), 'Riddle King');
    assert.equal(m.get('U2'), 'Zed');
    assert.equal(m.size, 2);
    const broken = { from: () => { throw new Error('down'); } };
    assert.equal((await chosenNamesFor(broken, ['x'])).size, 0);
});

test('custom-token session (no email claim) also owns its linked, confirmed Supabase email', async () => {
    const { __clearAccountEmailCache } = await import('../services/accountEmail.js');
    __clearAccountEmailCache();
    const db = {
        from: () => ({ select: () => ({ eq: () => ({ limit: async () => ({ data: [{ supabase_user_id: 'abc' }], error: null }) }) }) }),
        auth: { admin: { getUserById: async () => ({ data: { user: { email: 'New@Example.com', email_confirmed_at: 'x' } } }) } },
    };
    const keys = await ownerKeysOf({ uid: 'sb_abc', provider: 'firebase', raw: { provider: 'supabase' } }, async () => db);
    assert.deepEqual(keys, ['sb_abc', 'new@example.com']);
    const broken = await ownerKeysOf({ uid: 'sb_x', provider: 'firebase', raw: {} }, async () => { throw new Error('down'); });
    assert.deepEqual(broken, ['sb_x']);
});
