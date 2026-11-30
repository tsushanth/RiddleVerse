// Durable counters for the limits that protect paid actions (LLM and image generation).
//
// The per-machine in-memory limiters stay as the first, free layer. This second layer keeps the same numbers in Supabase
// Postgres through the rv_rate_take RPC (one atomic statement per take, see supabase/migrations/20261130140000_rate_counters.sql),
// so a restart, a deploy, a machine that stopped when idle, or a second machine does not give out a fresh allowance.
// It uses Postgres only: nothing here reads or writes Firestore.
//
// RATE_STORE_MODE: off | report (default) | enforce
//   report   the counters run, a take that would be refused is logged (RATE_STORE_WOULD_BLOCK) and the request goes ahead;
//            a store error is logged and the request goes ahead
//   enforce  a refused take is a 429; a store error is a 503 (a paid action fails closed when its budget cannot be read)
// LLM_SPEND_DISABLED=1 is a kill switch for every paid action behind these guards, in any mode.
// Without SUPABASE_URL (local runs, unit tests of other modules) and without an injected rpc, the layer is off.

import { createHmac } from 'node:crypto';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export const windowStart = (ms, windowMs) => new Date(Math.floor(ms / windowMs) * windowMs);

export function limitMode(env = process.env, hasStore = true) {
    if (!hasStore) return 'off';
    const m = String(env.RATE_STORE_MODE || 'report').toLowerCase();
    return m === 'off' || m === 'enforce' ? m : 'report';
}

export function spendDisabled(env = process.env) {
    return env.LLM_SPEND_DISABLED === '1' || String(env.LLM_SPEND_DISABLED || '').toLowerCase() === 'true';
}

/** Addresses, uids and install ids are stored as a keyed hash, not in the clear; rows are purged after 72 hours. */
export function rateKey(key, env = process.env) {
    const k = String(key);
    if (k === 'all') return k;
    return 'h:' + createHmac('sha256', env.RATE_KEY_SECRET || 'rv-rate-key').update(k).digest('hex').slice(0, 32);
}

async function defaultRpc(name, args) {
    const { supabase } = await import('../config/database.js');
    if (!supabase) throw new Error('database client unavailable');
    return supabase.rpc(name, args);
}

export function createDurableLimits({ env = process.env, now = Date.now, rpc = null, log = console.warn } = {}) {
    const store = rpc || (env.SUPABASE_URL ? defaultRpc : null);
    let lastPurge = 0;

    async function purgeSometimes() {
        const t = now();
        if (!store || t - lastPurge < HOUR_MS) return;
        lastPurge = t;
        try { await store('rv_purge_rate_counters', { p_keep_hours: 72 }); } catch { /* housekeeping only */ }
    }

    /**
     * layers: [{ scope, key, windowMs, limit, cost = 1 }], checked in order; the first refusal stops the check.
     * Returns { ok: true } or { ok: false, status, retryAfter, scope, reason }. reason: 'limit' | 'store'.
     */
    async function take(layers) {
        const mode = limitMode(env, Boolean(store));
        if (mode === 'off') return { ok: true, mode };
        const enforce = mode === 'enforce';
        for (const layer of layers) {
            const cost = layer.cost === undefined ? 1 : layer.cost;
            const t = now();
            const start = windowStart(t, layer.windowMs);
            let row;
            try {
                const { data, error } = await store('rv_rate_take', {
                    p_scope: layer.scope, p_key: rateKey(layer.key, env), p_window_start: start.toISOString(),
                    p_cost: cost, p_limit: layer.limit,
                });
                if (error) throw error;
                row = Array.isArray(data) ? data[0] : data;
                if (!row || typeof row.allowed !== 'boolean') throw new Error('unexpected reply');
            } catch (err) {
                log(`[RateStore] store error scope=${layer.scope} mode=${mode}: ${err?.message || err}`);
                if (enforce) return { ok: false, status: 503, retryAfter: 30, scope: layer.scope, reason: 'store', mode };
                return { ok: true, mode };
            }
            if (!row.allowed) {
                const retryAfter = Math.max(1, Math.ceil((start.getTime() + layer.windowMs - t) / 1000));
                log(`[RateStore] ${enforce ? 'refused' : 'would refuse'} scope=${layer.scope}`);
                if (enforce) return { ok: false, status: 429, retryAfter, scope: layer.scope, reason: 'limit', mode };
                return { ok: true, mode, wouldBlock: layer.scope };
            }
        }
        purgeSometimes();
        return { ok: true, mode };
    }

    return { take, mode: () => limitMode(env, Boolean(store)) };
}

export { HOUR_MS, DAY_MS };
