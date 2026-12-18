// Play Real-time developer notifications: push authentication, the lookup at Google, the paid record per token, repeated
// deliveries, voided purchases, and the paid check used for win-back offers. No network and no database.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';

process.env.DOCKER_BUILD = 'true';
process.env.SUPABASE_URL = 'http://supabase.test';
process.env.SUPABASE_ANON_KEY = 'test-anon-key';
process.env.SUPABASE_SERVICE_KEY = 'test-service-key';

const jwt = (await import('jsonwebtoken')).default;
const { verifyPushRequest } = await import('../services/playRtdnAuth.js');
const P = await import('../services/playPaidRecords.js');
const { createPlayRtdnRouter } = await import('../routes/playRtdn.routes.js');
const { default: express } = await import('express');

const NOW = Date.parse('2026-12-18T12:00:00Z');
const now = () => NOW;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const PKG = 'com.kreativekoala.riddleverse';
const SUB = 'com.kreativekoala.riddleverse.premium.mo';
const TOKEN = 'made-up-play-token-number-one-abcdef';

// ---- in-memory stand-in for the supabase client (only what the code uses) ----
const KEYS = { play_paid_records: 'token_hash', play_rtdn_events: 'message_id', play_purchases: 'token_hash' };
function mkDb(seed = {}) {
    const tables = { play_paid_records: [], play_rtdn_events: [], play_purchases: [], user_subscriptions: [], users: [], coin_transactions: [], ...structuredClone(seed) };
    let fail = null;
    function from(name) {
        const rows = (tables[name] ||= []);
        const filters = [];
        let op = { kind: 'select' };
        let range = null;
        const match = (r) => filters.every((f) => f(r));
        const run = () => {
            if (fail && fail(name, op.kind)) return { data: null, error: { message: 'boom' } };
            if (op.kind === 'update') { rows.filter(match).forEach((r) => Object.assign(r, op.patch)); return { data: null, error: null }; }
            let out = rows.filter(match);
            if (range) out = out.slice(range[0], range[1] + 1);
            return { data: out.map((r) => ({ ...r })), error: null };
        };
        const q = {
            select() { return q; },
            eq(c, v) { filters.push((r) => r[c] === v); return q; },
            not(c, o, v) { filters.push((r) => r[c] !== v && r[c] !== undefined); return q; },
            range(a, b) { range = [a, b]; return q; },
            update(patch) { op = { kind: 'update', patch }; return q; },
            async upsert(row, { onConflict }) {
                if (fail && fail(name, 'upsert')) return { error: { message: 'boom' } };
                const k = onConflict || KEYS[name];
                const ex = rows.find((r) => r[k] === row[k]);
                if (ex) Object.assign(ex, row); else rows.push({ ...row });
                return { error: null };
            },
            async maybeSingle() { const r = run(); return { data: r.data?.[0] ?? null, error: r.error }; },
            then(res, rej) { return Promise.resolve(run()).then(res, rej); },
        };
        return q;
    }
    return { from, tables, failWith: (f) => { fail = f; } };
}

function verifierWith({ sub, product, code } = {}) {
    const calls = [];
    return {
        calls,
        isConfigured: () => true,
        getSubscription: async (t) => { calls.push(['sub', t]); return code ? { ok: false, code } : { ok: true, data: sub }; },
        getProduct: async (p, t) => { calls.push(['product', p, t]); return code ? { ok: false, code } : { ok: true, data: product }; },
    };
}
const activeSub = (over = {}) => ({
    subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE',
    startTime: '2026-12-01T00:00:00Z',
    lineItems: [{ productId: SUB, expiryTime: '2027-01-01T00:00:00Z', latestSuccessfulOrderId: 'GPA.1111-2222-3333-44444', autoRenewingPlan: { autoRenewEnabled: true }, offerDetails: { basePlanId: 'mo' } }],
    ...over,
});
const subMsg = (type = 4, token = TOKEN) => ({ packageName: PKG, eventTimeMillis: String(NOW), subscriptionNotification: { version: '1.0', notificationType: type, purchaseToken: token, subscriptionId: SUB } });
const deps = (verifier, userIndex) => ({ verifier, now, userIndex: userIndex || P.createUserIndex({ now }) });

// ---- push authentication ----
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const PEM = publicKey.export({ type: 'spki', format: 'pem' });
const ENV = { PLAY_RTDN_AUDIENCE: 'https://quiz-web-frontend.fly.dev/api/play/rtdn', PLAY_RTDN_PUSH_SERVICE_ACCOUNT: 'push@p.iam.gserviceaccount.com' };
const sign = (claims, opts = {}) => jwt.sign({ email: ENV.PLAY_RTDN_PUSH_SERVICE_ACCOUNT, email_verified: true, ...claims },
    privateKey, { algorithm: 'RS256', keyid: 'k1', audience: ENV.PLAY_RTDN_AUDIENCE, issuer: 'https://accounts.google.com', expiresIn: 300, ...opts });
const certs = async () => ({ k1: PEM });

test('push auth: a Google-signed token for our audience and push account passes', async () => {
    assert.deepEqual(await verifyPushRequest(`Bearer ${sign({})}`, { env: ENV, certs }), { ok: true });
});

test('push auth: closed when not configured, refuses missing, forged, wrong-audience and wrong-sender tokens', async () => {
    assert.equal((await verifyPushRequest(`Bearer ${sign({})}`, { env: {}, certs })).status, 503);
    assert.equal((await verifyPushRequest(undefined, { env: ENV, certs })).code, 'MISSING_TOKEN');
    const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
    const forged = jwt.sign({ email: ENV.PLAY_RTDN_PUSH_SERVICE_ACCOUNT, email_verified: true }, other, { algorithm: 'RS256', keyid: 'k1', audience: ENV.PLAY_RTDN_AUDIENCE, issuer: 'https://accounts.google.com' });
    assert.equal((await verifyPushRequest(`Bearer ${forged}`, { env: ENV, certs })).code, 'BAD_TOKEN');
    assert.equal((await verifyPushRequest(`Bearer ${sign({}, { audience: 'https://elsewhere' })}`, { env: ENV, certs })).code, 'BAD_TOKEN');
    assert.equal((await verifyPushRequest(`Bearer ${sign({}, { keyid: 'unknown' })}`, { env: ENV, certs })).code, 'BAD_TOKEN');
    assert.equal((await verifyPushRequest(`Bearer ${sign({ email: 'someone@else.com' })}`, { env: ENV, certs })).code, 'WRONG_SENDER');
    assert.equal((await verifyPushRequest(`Bearer ${sign({}, { expiresIn: -10 })}`, { env: ENV, certs })).code, 'BAD_TOKEN');
});

// ---- notifications ----
test('test notification is logged and touches no purchase', async () => {
    const db = mkDb();
    const v = verifierWith();
    const out = await P.handleNotification(db, { messageId: 'm-test', data: { packageName: PKG, testNotification: { version: '1.0' } } }, deps(v));
    assert.deepEqual(out, { kind: 'test', outcome: 'test' });
    assert.equal(db.tables.play_rtdn_events.length, 1);
    assert.equal(db.tables.play_paid_records.length, 0);
    assert.equal(v.calls.length, 0);
});

test('another app on the shared topic is acknowledged without a lookup or a log row', async () => {
    const db = mkDb();
    const out = await P.handleNotification(db, { messageId: 'x', data: { ...subMsg(), packageName: 'com.other' } }, deps(verifierWith()));
    assert.equal(out.outcome, 'other_app');
    assert.equal(db.tables.play_paid_records.length, 0);
    assert.equal(db.tables.play_rtdn_events.length, 0);
});

test('purchase: looked up at Google, stored, linked through the SHA-256 obfuscated account id (RevenueCat)', async () => {
    const db = mkDb({ users: [{ user_id: 'uidAlice' }, { user_id: 'uidBob' }] });
    const v = verifierWith({ sub: activeSub({ externalAccountIdentifiers: { obfuscatedExternalAccountId: sha('uidAlice') } }) });
    const out = await P.handleNotification(db, { messageId: 'm1', data: subMsg(4) }, deps(v));
    assert.equal(out.outcome, 'PURCHASED:SUBSCRIPTION_STATE_ACTIVE:linked_obfuscated_sha256');
    const [row] = db.tables.play_paid_records;
    assert.equal(row.token_hash, sha(TOKEN));
    assert.equal(row.user_id, 'uidAlice');
    assert.equal(row.entitled, true);
    assert.equal(row.paid, true);
    assert.equal(row.product_id, SUB);
    assert.equal(row.expires_at, '2027-01-01T00:00:00.000Z');
    assert.equal(db.tables.play_rtdn_events[0].user_id, 'uidAlice');
});

test('a token the app already presented links to that account first', async () => {
    const db = mkDb({ play_purchases: [{ token_hash: sha(TOKEN), user_id: 'uidCarol', kind: 'subscription', product_id: SUB }], users: [{ user_id: 'uidAlice' }] });
    const v = verifierWith({ sub: activeSub({ externalAccountIdentifiers: { obfuscatedExternalAccountId: sha('uidAlice') } }) });
    await P.handleNotification(db, { messageId: 'm1', data: subMsg(4) }, deps(v));
    assert.equal(db.tables.play_paid_records[0].user_id, 'uidCarol');
});

test('repeated delivery of the same message is harmless: one record, one event', async () => {
    const db = mkDb({ users: [{ user_id: 'uidAlice' }] });
    const v = verifierWith({ sub: activeSub({ externalAccountIdentifiers: { obfuscatedExternalAccountId: 'uidAlice' } }) });
    for (let i = 0; i < 3; i++) await P.handleNotification(db, { messageId: 'same', data: subMsg(2) }, deps(v));
    assert.equal(db.tables.play_paid_records.length, 1);
    assert.equal(db.tables.play_rtdn_events.length, 1);
    assert.equal(db.tables.play_paid_records[0].user_id, 'uidAlice');
});

test('expiry: the record stays paid but no longer entitled; an unlinked purchase is kept unlinked', async () => {
    const db = mkDb();
    const v = verifierWith({ sub: activeSub({ subscriptionState: 'SUBSCRIPTION_STATE_EXPIRED', lineItems: [{ productId: SUB, expiryTime: '2026-12-10T00:00:00Z', latestSuccessfulOrderId: 'GPA.1' }] }) });
    const out = await P.handleNotification(db, { messageId: 'm2', data: subMsg(13) }, deps(v));
    assert.match(out.outcome, /^EXPIRED:SUBSCRIPTION_STATE_EXPIRED:unlinked$/);
    const [row] = db.tables.play_paid_records;
    assert.equal(row.user_id, undefined);
    assert.equal(row.entitled, false);
    assert.equal(row.paid, true);
});

test('a free trial with no paid order is not counted as paid', async () => {
    const db = mkDb();
    const v = verifierWith({ sub: activeSub({ lineItems: [{ productId: SUB, expiryTime: '2026-12-25T00:00:00Z', offerPhase: { freeTrial: {} } }] }) });
    await P.handleNotification(db, { messageId: 'm3', data: subMsg(4) }, deps(v));
    assert.equal(db.tables.play_paid_records[0].paid, false);
});

test('a linked (replacement) token inherits the account of the token it replaces', async () => {
    const db = mkDb({ play_paid_records: [{ token_hash: sha('old-token-xxxxxxxxxxxxxxxxxx'), user_id: 'uidDan', kind: 'subscription', paid: true }] });
    const v = verifierWith({ sub: activeSub({ linkedPurchaseToken: 'old-token-xxxxxxxxxxxxxxxxxx' }) });
    await P.handleNotification(db, { messageId: 'm4', data: subMsg(4, 'new-token-yyyyyyyyyyyyyyyyyyyyy') }, deps(v));
    assert.equal(db.tables.play_paid_records.find((r) => r.token_hash === sha('new-token-yyyyyyyyyyyyyyyyyyyyy')).user_id, 'uidDan');
});

test('Google unavailable: RetryLater, nothing written; unknown token: logged as invalid', async () => {
    const db = mkDb();
    await assert.rejects(P.handleNotification(db, { messageId: 'm5', data: subMsg(4) }, deps(verifierWith({ code: 'unavailable' }))), P.RetryLater);
    assert.equal(db.tables.play_paid_records.length, 0);
    const out = await P.handleNotification(db, { messageId: 'm6', data: subMsg(4) }, deps(verifierWith({ code: 'not_found' })));
    assert.equal(out.outcome, 'invalid:not_found');
    assert.equal(db.tables.play_paid_records.length, 0);
});

test('one-time product (coin pack) purchase is recorded; a license-tester purchase is marked test', async () => {
    const db = mkDb({ users: [{ user_id: 'uidEve' }] });
    const v = verifierWith({ product: { purchaseState: 0, orderId: 'GPA.2', purchaseType: 0, obfuscatedExternalAccountId: sha('uidEve'), purchaseTimeMillis: String(NOW) } });
    const data = { packageName: PKG, oneTimeProductNotification: { notificationType: 1, purchaseToken: TOKEN, sku: 'com.kreativekoala.riddleverse.coins.500' } };
    await P.handleNotification(db, { messageId: 'm7', data }, deps(v));
    const [row] = db.tables.play_paid_records;
    assert.deepEqual([row.kind, row.paid, row.test_purchase, row.user_id], ['one_time', true, true, 'uidEve']);
    assert.deepEqual(v.calls[0], ['product', 'com.kreativekoala.riddleverse.coins.500', TOKEN]);
});

test('voided purchase marks the record and later notifications never clear it', async () => {
    const db = mkDb({ users: [{ user_id: 'uidAlice' }] });
    const v = verifierWith({ sub: activeSub({ externalAccountIdentifiers: { obfuscatedExternalAccountId: sha('uidAlice') } }) });
    await P.handleNotification(db, { messageId: 'a', data: subMsg(4) }, deps(v));
    const voided = { packageName: PKG, voidedPurchaseNotification: { purchaseToken: TOKEN, orderId: 'GPA.1111-2222-3333-44444', productType: 1, refundType: 1 } };
    const out = await P.handleNotification(db, { messageId: 'b', data: voided }, deps(v));
    assert.equal(out.outcome, 'voided:subscription:linked');
    await P.handleNotification(db, { messageId: 'c', data: subMsg(3) }, deps(v));
    const [row] = db.tables.play_paid_records;
    assert.equal(row.voided_at, new Date(NOW).toISOString());
    assert.equal(row.voided_order_id, 'GPA.1111-2222-3333-44444');
    assert.deepEqual(await P.paidStatus(db, 'uidAlice', { now }), { everPaid: false, payingNow: false, sources: [] });
});

test('voided purchase we never saw is created (looked up for subscriptions)', async () => {
    const db = mkDb();
    const voided = { packageName: PKG, voidedPurchaseNotification: { purchaseToken: TOKEN, orderId: 'GPA.9', productType: 2, refundType: 1 } };
    const v = verifierWith();
    await P.handleNotification(db, { messageId: 'v1', data: voided }, deps(v));
    assert.equal(v.calls.length, 0);
    assert.equal(db.tables.play_paid_records[0].kind, 'one_time');
    assert.ok(db.tables.play_paid_records[0].voided_at);
});

// ---- the paid check ----
test('paid check: never paid -> win-back eligible; each paid source makes the account ineligible', async () => {
    assert.equal((await P.winbackEligible(mkDb(), 'u1', { now })).eligible, true);
    const cases = {
        play_rtdn: { play_paid_records: [{ token_hash: 'h', user_id: 'u1', kind: 'subscription', paid: true, entitled: false, test_purchase: false }] },
        app_subscription: { user_subscriptions: [{ user_id: 'u1', purchase_token_hash: 'h2', test_purchase: false, play_state: 'SUBSCRIPTION_STATE_EXPIRED' }] },
        app_token: { play_purchases: [{ token_hash: 'h3', user_id: 'u1', kind: 'coins' }] },
        coin_order: { coin_transactions: [{ user_id: 'u1', iap_transaction_id: 'GPA.1234-5678-9012-34567' }] },
    };
    for (const [source, seed] of Object.entries(cases)) {
        const r = await P.winbackEligible(mkDb(seed), 'u1', { now });
        assert.equal(r.eligible, false, source);
        assert.deepEqual(r.sources, [source]);
    }
});

test('paid check: test purchases, unpaid trials and made-up coin ids do not count; payingNow follows expiry', async () => {
    const db = mkDb({
        play_paid_records: [
            { token_hash: 't', user_id: 'u1', kind: 'subscription', paid: true, entitled: true, expires_at: '2027-01-01T00:00:00Z', test_purchase: true },
            { token_hash: 'tr', user_id: 'u1', kind: 'subscription', paid: false, entitled: true, expires_at: '2027-01-01T00:00:00Z', test_purchase: false },
        ],
        play_purchases: [{ token_hash: 't', user_id: 'u1', kind: 'subscription' }],
        coin_transactions: [{ user_id: 'u1', iap_transaction_id: '202' }, { user_id: 'u1', iap_transaction_id: null }],
    });
    const s = await P.paidStatus(db, 'u1', { now });
    assert.equal(s.everPaid, false);
    assert.equal(s.payingNow, true); // a running trial gives access
    const paying = mkDb({ play_paid_records: [{ token_hash: 'p', user_id: 'u1', kind: 'subscription', paid: true, entitled: true, expires_at: '2026-12-01T00:00:00Z', test_purchase: false }] });
    assert.deepEqual(await P.paidStatus(paying, 'u1', { now }), { everPaid: true, payingNow: false, sources: ['play_rtdn'] });
});

test('paid check fails closed: a read error throws instead of answering "not paid"', async () => {
    const db = mkDb();
    db.failWith((name) => name === 'coin_transactions');
    await assert.rejects(P.winbackEligible(db, 'u1', { now }));
});

// ---- routes ----
async function serve(router) {
    const app = express();
    app.use(express.json());
    app.use('/api', router);
    const server = http.createServer(app);
    await new Promise((r) => server.listen(0, r));
    return { base: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}
const push = (data, messageId = 'm') => ({ message: { messageId, data: Buffer.from(JSON.stringify(data)).toString('base64') }, subscription: 's' });

test('route: refuses an unauthenticated push before touching anything; 200 on success; 503 when Google is unavailable', async () => {
    const handled = [];
    let behaviour = 'ok';
    const router = createPlayRtdnRouter({
        db: {}, report: () => {},
        verifyPush: async (h) => (h === 'Bearer good' ? { ok: true } : { ok: false, status: 401, code: 'BAD_TOKEN' }),
        handle: async (db, m) => {
            handled.push(m);
            if (behaviour === 'retry') throw new P.RetryLater('x');
            return { kind: 'test', outcome: 'test' };
        },
    });
    const s = await serve(router);
    try {
        const post = (auth, body) => fetch(`${s.base}/api/play/rtdn`, { method: 'POST', headers: { 'content-type': 'application/json', ...(auth && { authorization: auth }) }, body: JSON.stringify(body) });
        assert.equal((await post(null, push({ testNotification: {} }))).status, 401);
        assert.equal((await post('Bearer bad', push({ testNotification: {} }))).status, 401);
        assert.equal(handled.length, 0);
        const ok = await post('Bearer good', push({ packageName: PKG, testNotification: {} }, 'id1'));
        assert.equal(ok.status, 200);
        assert.equal(handled[0].messageId, 'id1');
        assert.equal(handled[0].data.packageName, PKG);
        assert.equal((await post('Bearer good', { message: { data: '!!!not-json' } })).status, 204);
        behaviour = 'retry';
        assert.equal((await post('Bearer good', push({ packageName: PKG }))).status, 503);
    } finally { s.close(); }
});

test('route: paid-status needs a sign-in, answers for the caller only, and is 503 (not eligible) when unknown', async () => {
    let fail = false;
    const router = createPlayRtdnRouter({
        db: {},
        caller: async (req) => (req.headers.authorization === 'Bearer uid-a' ? { uid: 'uid-a' } : null),
        eligible: async (db, uid) => { if (fail) throw new Error('db down'); return { eligible: uid !== 'uid-a', everPaid: uid === 'uid-a', payingNow: false }; },
    });
    const s = await serve(router);
    try {
        assert.equal((await fetch(`${s.base}/api/paid-status`)).status, 401);
        const r = await fetch(`${s.base}/api/paid-status?userId=someone-else`, { headers: { authorization: 'Bearer uid-a' } });
        assert.deepEqual(await r.json(), { success: true, everPaid: true, payingNow: false, winbackEligible: false });
        fail = true;
        const u = await fetch(`${s.base}/api/paid-status`, { headers: { authorization: 'Bearer uid-a' } });
        assert.equal(u.status, 503);
        assert.equal((await u.json()).winbackEligible, false);
    } finally { s.close(); }
});
