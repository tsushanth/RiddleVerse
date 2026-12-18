// Who has paid for RiddleVerse on Google Play, recorded on the server from Real-time developer notifications (RTDN).
//
//   POST /api/play/rtdn   Pub/Sub push (OIDC, services/playRtdnAuth.js) -> handleNotification
//   GET  /api/paid-status  the signed-in account's paid record -> paidStatus
//
// Each notification is looked up at Google (purchases.subscriptionsv2.get or purchases.products.get) and the answer is
// written to play_paid_records, one row per purchase token (upsert on the token's SHA-256, so a repeated delivery
// rewrites the same row). Every message is logged once in play_rtdn_events (message id primary key).
//
// The account a purchase belongs to, first that applies:
//   1. the account already on its play_paid_records row
//   2. the account that presented the token to the app routes (play_purchases, user_subscriptions)
//   3. the account of the purchase it replaces (linkedPurchaseToken)
//   4. obfuscatedExternalAccountId: the account id itself, or its SHA-256 (what the RevenueCat SDK sends to Play)
// Otherwise the row is kept unlinked; a later notification or the app's own purchase call links it.
//
// Nothing here grants or removes access or coins: that stays with services/playPurchases.js.
import crypto from 'crypto';
import { getPlayTokenVerifier } from './playPurchaseVerifier.js';

export const PACKAGE_NAME = 'com.kreativekoala.riddleverse';
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
export const tokenHash = sha256;

// subscriptionNotification.notificationType
export const SUB_TYPES = {
    1: 'RECOVERED', 2: 'RENEWED', 3: 'CANCELED', 4: 'PURCHASED', 5: 'ON_HOLD', 6: 'IN_GRACE_PERIOD', 7: 'RESTARTED',
    8: 'PRICE_CHANGE_CONFIRMED', 9: 'DEFERRED', 10: 'PAUSED', 11: 'PAUSE_SCHEDULE_CHANGED', 12: 'REVOKED', 13: 'EXPIRED',
    17: 'ITEMS_CHANGED', 18: 'CANCELLATION_SCHEDULED', 19: 'PRICE_CHANGE_UPDATED', 20: 'PENDING_PURCHASE_CANCELED',
};
// oneTimeProductNotification.notificationType
export const ONE_TIME_TYPES = { 1: 'ONE_TIME_PRODUCT_PURCHASED', 2: 'ONE_TIME_PRODUCT_CANCELED' };

// Paid and still within the paid period. CANCELED = auto-renew off, paid up to the expiry time.
const ENTITLED = new Set(['SUBSCRIPTION_STATE_ACTIVE', 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD', 'SUBSCRIPTION_STATE_CANCELED']);
// States in which money has changed hands at least once (PENDING never paid; EXPIRED / ON_HOLD / PAUSED did, earlier).
const NEVER_PAID = new Set(['SUBSCRIPTION_STATE_PENDING', 'SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED', 'SUBSCRIPTION_STATE_UNSPECIFIED']);

export class RetryLater extends Error {}

const iso = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString() : null);

/** Reading of a SubscriptionPurchaseV2 (pure). */
export function readSubscription(sub, now = Date.now()) {
    const items = Array.isArray(sub?.lineItems) ? sub.lineItems : [];
    const item = items.slice().sort((a, b) => (Date.parse(b?.expiryTime) || 0) - (Date.parse(a?.expiryTime) || 0))[0] || {};
    const state = String(sub?.subscriptionState || 'SUBSCRIPTION_STATE_UNSPECIFIED');
    const expiry = Date.parse(item.expiryTime);
    // A free trial with no paid order yet has no latestSuccessfulOrderId on its line item.
    const trialOnly = Boolean(item.offerPhase?.freeTrial) && !item.latestSuccessfulOrderId;
    return {
        kind: 'subscription',
        product_id: item.productId || null,
        base_plan_id: item.offerDetails?.basePlanId || null,
        offer_id: item.offerDetails?.offerId || null,
        state,
        entitled: ENTITLED.has(state) && Number.isFinite(expiry) && expiry > now,
        paid: !NEVER_PAID.has(state) && !trialOnly,
        expires_at: iso(expiry),
        auto_renewing: item.autoRenewingPlan ? Boolean(item.autoRenewingPlan.autoRenewEnabled) : null,
        latest_order_id: item.latestSuccessfulOrderId || sub?.latestOrderId || null,
        test_purchase: Boolean(sub?.testPurchase),
        obfuscated_account_id: sub?.externalAccountIdentifiers?.obfuscatedExternalAccountId || null,
        linked_purchase_token: sub?.linkedPurchaseToken || null,
        started_at: sub?.startTime || null,
    };
}

/** Reading of a ProductPurchase (one-time product, e.g. a coin pack) (pure). purchaseState 0 purchased, 1 canceled, 2 pending. */
export function readProduct(p, productId) {
    const ps = Number(p?.purchaseState);
    const state = ps === 0 ? 'PURCHASED' : ps === 1 ? 'CANCELED' : ps === 2 ? 'PENDING' : 'UNKNOWN';
    return {
        kind: 'one_time',
        product_id: productId || null,
        base_plan_id: null,
        offer_id: null,
        state,
        entitled: false,
        paid: ps === 0,
        expires_at: null,
        auto_renewing: null,
        latest_order_id: p?.orderId || null,
        test_purchase: Number(p?.purchaseType) === 0, // 0 = test (license tester)
        obfuscated_account_id: p?.obfuscatedExternalAccountId || null,
        linked_purchase_token: null,
        started_at: Number.isFinite(Number(p?.purchaseTimeMillis)) ? iso(Number(p.purchaseTimeMillis)) : null,
    };
}

async function one(q, what) {
    const { data, error } = await q;
    if (error) throw new Error(`${what}: ${error.message || error.code}`);
    return data;
}

/** Account ids of the users table, for matching a SHA-256 obfuscated account id. Cached 10 minutes. */
export function createUserIndex({ ttlMs = 10 * 60_000, now = Date.now } = {}) {
    let cache = null; // { at, byHash: Map }
    return async function userForHash(db, hash) {
        if (!cache || now() - cache.at > ttlMs) {
            const byHash = new Map();
            for (let from = 0; ; from += 1000) {
                const rows = await one(db.from('users').select('user_id').range(from, from + 999), 'users read');
                for (const r of rows || []) if (r.user_id) byHash.set(sha256(r.user_id), r.user_id);
                if (!rows || rows.length < 1000) break;
            }
            cache = { at: now(), byHash };
        }
        return cache.byHash.get(hash) || null;
    };
}
const defaultUserIndex = createUserIndex();

/** The account a purchase token belongs to (see the order at the top), or null. */
export async function resolveUser(db, { hash, reading, userIndex = defaultUserIndex }) {
    const rec = await one(db.from('play_paid_records').select('user_id').eq('token_hash', hash).maybeSingle(), 'play_paid_records read');
    if (rec?.user_id) return { userId: rec.user_id, via: 'record' };
    const claimed = await one(db.from('play_purchases').select('user_id').eq('token_hash', hash).maybeSingle(), 'play_purchases read');
    if (claimed?.user_id) return { userId: claimed.user_id, via: 'app_token' };
    const sub = await one(db.from('user_subscriptions').select('user_id').eq('purchase_token_hash', hash).maybeSingle(), 'user_subscriptions read');
    if (sub?.user_id) return { userId: sub.user_id, via: 'app_token' };
    if (reading?.linked_purchase_token) {
        const lh = sha256(reading.linked_purchase_token);
        const prev = await one(db.from('play_paid_records').select('user_id').eq('token_hash', lh).maybeSingle(), 'play_paid_records read');
        if (prev?.user_id) return { userId: prev.user_id, via: 'linked_token' };
    }
    const obf = reading?.obfuscated_account_id;
    if (typeof obf === 'string' && obf) {
        if (/^[0-9a-f]{64}$/.test(obf)) {
            const u = await userIndex(db, obf);
            if (u) return { userId: u, via: 'obfuscated_sha256' };
        } else if (obf.length <= 128) {
            const u = await one(db.from('users').select('user_id').eq('user_id', obf).maybeSingle(), 'users read');
            if (u?.user_id) return { userId: u.user_id, via: 'obfuscated_id' };
        }
    }
    return { userId: null, via: null };
}

/** Writes Google's answer for one token. Idempotent: the same answer twice leaves the same row. Voided fields are never cleared here. */
export async function saveRecord(db, { token, reading, userId, source, notificationType = null, at }) {
    const row = {
        token_hash: sha256(token),
        purchase_token: token,
        kind: reading.kind,
        product_id: reading.product_id,
        base_plan_id: reading.base_plan_id,
        offer_id: reading.offer_id,
        state: reading.state,
        entitled: reading.entitled,
        paid: reading.paid,
        expires_at: reading.expires_at,
        auto_renewing: reading.auto_renewing,
        latest_order_id: reading.latest_order_id,
        test_purchase: reading.test_purchase,
        obfuscated_account_id: reading.obfuscated_account_id,
        linked_token_hash: reading.linked_purchase_token ? sha256(reading.linked_purchase_token) : null,
        started_at: reading.started_at,
        source,
        last_verified_at: at,
        updated_at: at,
        ...(userId && { user_id: userId }),
        ...(notificationType != null && { last_notification_type: notificationType, last_notification_at: at }),
    };
    await one(db.from('play_paid_records').upsert(row, { onConflict: 'token_hash' }), 'play_paid_records write');
}

const defaults = () => ({ verifier: getPlayTokenVerifier(), now: Date.now, userIndex: defaultUserIndex });

/** Look a token up at Google. { reading } | { invalid: code } ; throws RetryLater when Google cannot be asked. */
async function lookUp(verifier, { kind, token, productId, now }) {
    const r = kind === 'subscription' ? await verifier.getSubscription(token) : await verifier.getProduct(productId, token);
    if (!r.ok && r.code === 'unavailable') throw new RetryLater(`play lookup unavailable: ${r.detail || ''}`);
    if (!r.ok) return { invalid: r.code || 'not_found' };
    return { reading: kind === 'subscription' ? readSubscription(r.data, now) : readProduct(r.data, productId) };
}

/**
 * One RTDN message. `data` is the decoded DeveloperNotification. Returns { kind, outcome }.
 * Throws RetryLater when Google could not be asked (the route answers 503 so Pub/Sub delivers it again).
 */
export async function handleNotification(db, { messageId, data }, deps = {}) {
    const d = { ...defaults(), ...deps };
    const nowMs = d.now();
    const at = iso(nowMs);
    const event = {
        message_id: String(messageId || `no-id-${nowMs}`).slice(0, 200),
        kind: 'other', notification_type: null, token_hash: null, user_id: null,
        event_time: Number.isFinite(Number(data?.eventTimeMillis)) ? iso(Number(data.eventTimeMillis)) : null,
        outcome: null,
    };
    const finish = async (outcome) => {
        event.outcome = String(outcome).slice(0, 200);
        // Repeated delivery of the same message id rewrites its row.
        const { error } = await db.from('play_rtdn_events').upsert({ ...event, received_at: at }, { onConflict: 'message_id' });
        if (error) console.warn('[PlayRTDN] could not log a notification:', error.message);
        return { kind: event.kind, outcome: event.outcome };
    };

    // The topic (play-rtdn) is shared by several apps: other apps' messages are acknowledged and not logged here.
    if (!data || data.packageName !== PACKAGE_NAME) return { kind: 'other', outcome: 'other_app' };
    if (data.testNotification) { event.kind = 'test'; console.log('[PlayRTDN] test notification received'); return finish('test'); }

    let token; let kind; let productId = null; let type = null;
    if (data.subscriptionNotification) {
        event.kind = 'subscription'; kind = 'subscription';
        token = data.subscriptionNotification.purchaseToken;
        type = Number(data.subscriptionNotification.notificationType) || null;
    } else if (data.oneTimeProductNotification) {
        event.kind = 'one_time'; kind = 'one_time';
        token = data.oneTimeProductNotification.purchaseToken;
        productId = data.oneTimeProductNotification.sku || null;
        type = Number(data.oneTimeProductNotification.notificationType) || null;
    } else if (data.voidedPurchaseNotification) {
        event.kind = 'voided';
        return finish(await handleVoided(db, data.voidedPurchaseNotification, event, d, at, nowMs));
    } else {
        return finish('ignored');
    }
    if (typeof token !== 'string' || !token) return finish('no_token');
    event.notification_type = type;
    event.token_hash = sha256(token);
    if (kind === 'one_time' && !productId) return finish('no_product');

    const found = await lookUp(d.verifier, { kind, token, productId, now: nowMs });
    if (found.invalid) return finish(`invalid:${found.invalid}`);
    const { userId, via } = await resolveUser(db, { hash: event.token_hash, reading: found.reading, userIndex: d.userIndex });
    await saveRecord(db, { token, reading: found.reading, userId, source: 'rtdn', notificationType: type, at });
    event.user_id = userId;
    const name = (kind === 'subscription' ? SUB_TYPES : ONE_TIME_TYPES)[type] || String(type);
    return finish(`${name}:${found.reading.state}:${userId ? `linked_${via}` : 'unlinked'}`);
}

/** Refund, chargeback or revocation. Marks the record voided (created if new) and never un-voids it. */
async function handleVoided(db, v, event, d, at, nowMs) {
    const token = v?.purchaseToken;
    if (typeof token !== 'string' || !token) return 'no_token';
    const hash = sha256(token);
    event.token_hash = hash;
    const kind = Number(v.productType) === 1 ? 'subscription' : 'one_time';
    const existing = await one(db.from('play_paid_records').select('token_hash, user_id').eq('token_hash', hash).maybeSingle(), 'play_paid_records read');
    if (!existing) {
        // First we hear of it: record what Google says (subscriptions can be looked up without a product id).
        let reading = { kind, product_id: null, base_plan_id: null, offer_id: null, state: 'VOIDED', entitled: false, paid: true,
            expires_at: null, auto_renewing: null, latest_order_id: v.orderId || null, test_purchase: false,
            obfuscated_account_id: null, linked_purchase_token: null, started_at: null };
        if (kind === 'subscription') {
            const found = await lookUp(d.verifier, { kind, token, now: nowMs });
            if (found.reading) reading = found.reading;
        }
        const { userId } = await resolveUser(db, { hash, reading, userIndex: d.userIndex });
        await saveRecord(db, { token, reading, userId, source: 'rtdn', at });
    }
    await one(db.from('play_paid_records').update({
        voided_at: at,
        voided_order_id: v.orderId || null,
        voided_refund_type: Number.isFinite(Number(v.refundType)) ? Number(v.refundType) : null,
        updated_at: at,
    }).eq('token_hash', hash), 'play_paid_records void');
    const row = await one(db.from('play_paid_records').select('user_id').eq('token_hash', hash).maybeSingle(), 'play_paid_records read');
    event.user_id = row?.user_id || null;
    return `voided:${kind}:${row?.user_id ? 'linked' : 'unlinked'}`;
}

// Store order ids are counted as real purchases only in these shapes: a Play order id, or an App Store transaction id.
const REAL_ORDER_ID = /^(GPA\.\d{4}-\d{4}-\d{4}-\d{5}(\.\.\d+)?|\d{12,20})$/;

/**
 * The account's paid record. Throws when any source cannot be read: callers must treat that as "unknown", never as
 * "not paid" (a win-back offer must not go to a payer because a read failed).
 *   everPaid  any real (not test, not voided) purchase: an RTDN record, a token the app presented, or a store coin order
 *   payingNow a subscription Google says is paid up and not expired
 */
export async function paidStatus(db, userId, { now = Date.now } = {}) {
    if (!userId) return { everPaid: false, payingNow: false, sources: [] };
    const nowMs = now();
    const records = await one(db.from('play_paid_records')
        .select('token_hash, kind, paid, entitled, expires_at, test_purchase, voided_at, latest_order_id').eq('user_id', userId), 'play_paid_records read') || [];
    const voided = new Set(records.filter((r) => r.voided_at).map((r) => r.token_hash));
    const real = records.filter((r) => !r.test_purchase && !r.voided_at);
    const sources = [];
    if (real.some((r) => r.paid)) sources.push('play_rtdn');
    const payingNow = real.some((r) => r.kind === 'subscription' && r.entitled && r.expires_at && Date.parse(r.expires_at) > nowMs);

    const subs = await one(db.from('user_subscriptions').select('purchase_token_hash, test_purchase, play_state').eq('user_id', userId), 'user_subscriptions read') || [];
    const testHashes = new Set([...subs.filter((s) => s.test_purchase).map((s) => s.purchase_token_hash),
        ...records.filter((r) => r.test_purchase).map((r) => r.token_hash)]);
    if (subs.some((s) => !s.test_purchase && !voided.has(s.purchase_token_hash) && s.play_state !== 'SUBSCRIPTION_STATE_PENDING')) sources.push('app_subscription');

    const tokens = await one(db.from('play_purchases').select('token_hash, kind').eq('user_id', userId), 'play_purchases read') || [];
    if (tokens.some((t) => !voided.has(t.token_hash) && !testHashes.has(t.token_hash))) sources.push('app_token');

    const voidedOrders = new Set(records.filter((r) => r.voided_at).map((r) => r.latest_order_id).filter(Boolean));
    const coins = await one(db.from('coin_transactions').select('iap_transaction_id').eq('user_id', userId)
        .not('iap_transaction_id', 'is', null), 'coin_transactions read') || [];
    if (coins.some((c) => REAL_ORDER_ID.test(String(c.iap_transaction_id)) && !voidedOrders.has(String(c.iap_transaction_id).replace(/\.\.\d+$/, '')))) sources.push('coin_order');

    return { everPaid: sources.length > 0, payingNow, sources };
}

/** Win-back offers go only to people who never paid (same rule as ScribeAI's win-back offer). */
export async function winbackEligible(db, userId, opts) {
    const s = await paidStatus(db, userId, opts);
    return { eligible: !s.everPaid, reason: s.everPaid ? 'paid' : 'never_paid', ...s };
}
