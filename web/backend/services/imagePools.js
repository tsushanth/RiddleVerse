// Pre-built, checked pools for the image games (data/imagePools/<type>.json, pictures in public/pool-images/<type>/).
// The app's three puzzle routes (GET /fetch-next-puzzle-ios/:type, GET /api/daily-puzzle-cache/todays-puzzles/:type and
// POST /batch-fetch-puzzles) serve from the pool first and fall back to the stored/live path only when the pool has
// nothing new for that player. Nothing here calls a paid API or Firestore.
//
// Real or AI ("realorai"): the stored Pixabay photo + DALL-E pairs, each viewed blind and checked against the key; pairs whose
//   "real" side was a render or a composite, or with no visible tell, were dropped. answer.correctAnswer names the REAL image
//   (the question is "Which one is the real photo?"). One pool for every level: easy pairs first, and a second pair that reuses
//   a photo comes only after every photo's first pair.
// Image Questions ("imagequestion"): drawn scenes whose answers are computed from the drawing (exact), one pool per level.
// Image Match ("imagematch"): one item per distinct Pixabay photo of the 14,460 stored rows; photo viewed, every question
//   fact-checked (wrong or ambiguous questions dropped); pictures copied into the pool (the app reads primaryImage.url).
// Odd One Out ("oddoneout"): the stored rows whose group rule, odd one and explanation survived a fact check (wrong
//   explanations rewritten); pictures stay in Supabase storage.
// Real or AI, Image Match and Odd One Out start a new round of the pool when a player has had all of it, rather than fall
// back to their unchecked stored rows (logged as pool_repeat).
//
// No repeats: a signed-in player's position in their own order (shuffled by player id) is kept in Supabase
// (table puzzle_progress, key `pool:<type>`, value `<pool version>:<next position>`), the same pattern as `daily:<type>`.
// A guest has no identity, so a guest gets a random item. When a player has had the whole pool the caller falls back.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'imagePools');
export const POOL_KEY_PREFIX = 'pool:';
const TIER = { easy: 0, medium: 1, hard: 2 };
// Small pools are shared by every level (easy items first); Image Questions is split by level.
const SHARED_LEVELS = new Set(['realorai', 'imagematch', 'oddoneout']);
// Their stored rows are the unchecked originals (wrong facts, dropped pairs), so a player who has had the whole pool starts a
// new round of it (a fresh order) instead of falling back to them. Image Questions falls back to the old path.
const REPEAT_WHEN_DONE = new Set(['realorai', 'imagematch', 'oddoneout']);
export const POOL_TYPES = ['realorai', 'imagequestion', 'imagematch', 'oddoneout'];
const NOT_A_PLAYER = new Set(['', 'null', 'undefined', 'none', 'anonymous', 'guest', 'anon_sequential_user']);

export function playerIdOf(userId) {
    if (typeof userId !== 'string') return null;
    const id = userId.trim();
    if (!id || id.length > 128 || NOT_A_PLAYER.has(id.toLowerCase())) return null;
    return id;
}

function seeded(seedText) {           // small deterministic PRNG (mulberry32) seeded from a hash of the text
    let a = createHash('sha256').update(seedText).digest().readUInt32LE(0);
    return () => {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
function shuffle(list, rand) {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
    return out;
}

/** Absolute picture URLs inside a question (the app only loads http(s) URLs). */
function absolutize(question, base) {
    const fix = (u) => (typeof u === 'string' && u.startsWith('/') ? base + u : u);
    const q = { ...question };
    if (q.imageUrl) q.imageUrl = fix(q.imageUrl);
    for (const k of ['imageA', 'imageB']) if (q[k]) q[k] = { ...q[k], url: fix(q[k].url) };
    if (q.primaryImage) q.primaryImage = { ...q.primaryImage, url: fix(q.primaryImage.url) };
    if (Array.isArray(q.images)) q.images = q.images.map((im) => ({ ...im, url: fix(im.url) }));
    return q;
}

export function loadPoolFile(type, dir = DIR) {
    const file = path.join(dir, `${type}.json`);
    if (!/^[a-z_]+$/.test(type) || !fs.existsSync(file)) return null;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** Progress kept in Supabase puzzle_progress (one row per player, pool type and level). read -> number|null, write -> boolean. */
export function createPoolProgress(getSupabase) {
    const col = (type) => `${POOL_KEY_PREFIX}${type}`;
    return {
        async read(playerId, type, level, version) {
            try {
                const supabase = await getSupabase();
                const { data, error } = await supabase.from('puzzle_progress').select('current_puzzle_id')
                    .eq('user_id', playerId).eq('puzzle_type', col(type)).eq('difficulty', level).maybeSingle();
                if (error) return null;
                const [v, n] = String(data?.current_puzzle_id ?? '').split(':');
                return v === version ? (Number.parseInt(n, 10) || 0) : 0;
            } catch { return null; }
        },
        async write(playerId, type, level, version, next) {
            try {
                const supabase = await getSupabase();
                const { error } = await supabase.from('puzzle_progress').upsert({
                    user_id: playerId, puzzle_type: col(type), difficulty: level,
                    current_puzzle_id: `${version}:${next}`, updated_at: new Date().toISOString(),
                });
                return !error;
            } catch { return false; }
        },
    };
}

export function createImagePools({
    load = loadPoolFile,
    progress = createPoolProgress(async () => (await import('../config/database.js')).supabase),
    baseUrl = process.env.PUBLIC_BASE_URL || 'https://puzzleverseai.com',
    log = (entry) => console.log(JSON.stringify(entry)),
    random = Math.random,
} = {}) {
    const pools = new Map();               // type -> { items, version } | null
    const stats = { pool_hit: 0, pool_repeat: 0, live_fallback: 0, byType: {} };
    const chains = new Map();              // one pick at a time per player and pool in this process

    function pool(type) {
        const t = String(type || '').toLowerCase();
        if (!pools.has(t)) {
            let data = null;
            try { data = load(t); } catch (e) { console.error('[ImagePools] load failed', t, e.message); }
            pools.set(t, data?.items?.length ? {
                items: data.items,
                version: createHash('sha256').update(data.items.map((i) => i.id).join(',')).digest('hex').slice(0, 8),
            } : null);
        }
        return pools.get(t);
    }

    const has = (type) => Boolean(pool(type));
    const levelOf = (type, difficulty) => (SHARED_LEVELS.has(type) ? 'all' : (TIER[difficulty] !== undefined ? difficulty : 'medium'));

    /** The item order for one player: easy first for the shared pool (round 1 before round 2), shuffled by player id. */
    function orderFor(type, level, seedText) {
        const p = pool(type);
        const items = level === 'all' ? p.items : p.items.filter((i) => i.difficulty === level);
        const rand = seeded(`${type}|${level}|${seedText}`);
        if (level !== 'all') return shuffle(items, rand);
        const buckets = new Map();
        for (const it of items) {
            const k = `${it.round || 1}:${TIER[it.difficulty] ?? 1}`;
            if (!buckets.has(k)) buckets.set(k, []);
            buckets.get(k).push(it);
        }
        return [...buckets.keys()].sort().flatMap((k) => shuffle(buckets.get(k), rand));
    }

    function toPuzzle(type, item) {
        const question = JSON.stringify(absolutize(item.question, baseUrl));
        const answer = JSON.stringify(item.answer);
        return {
            id: item.id, puzzleId: item.id, puzzleid: item.id, type, puzzleType: type, difficulty: item.difficulty,
            question, answer, options: [], hint: '', correct_option: answer, source: 'image_pool', generatedBy: 'image_pool',
        };
    }

    function record(result, type, difficulty, route, reason) {
        stats[result] += 1;
        const s = (stats.byType[type] ||= { pool_hit: 0, pool_repeat: 0, live_fallback: 0 });
        s[result] += 1;
        try { log({ evt: 'image_pool', result, type, difficulty, route, ...(reason ? { reason } : {}) }); } catch { /* logging never breaks a request */ }
    }

    async function locked(key, fn) {
        const before = chains.get(key) || Promise.resolve();
        const run = before.then(fn, fn);
        const tail = run.catch(() => {});
        chains.set(key, tail);
        try { return await run; } finally { if (chains.get(key) === tail) chains.delete(key); }
    }

    /**
     * Up to `count` pool puzzles this player has not had, or [] (the caller then uses its normal path).
     * Signed-in: next positions in the player's own order, saved BEFORE serving (a lost answer costs an item, never a repeat).
     * Guest: random distinct items of the level.
     */
    async function pick({ type, difficulty = 'medium', userId, count = 1, route = 'unknown' }) {
        const t = String(type || '').toLowerCase();
        const d = String(difficulty || 'medium').toLowerCase();
        const p = pool(t);
        if (!p) return [];
        const level = levelOf(t, d);
        const want = Math.max(1, Math.min(Number(count) || 1, 20));
        const playerId = playerIdOf(userId);
        if (!playerId) {
            const items = level === 'all' ? p.items : p.items.filter((i) => i.difficulty === level);
            const out = shuffle(items, random).slice(0, want).map((i) => toPuzzle(t, i));
            if (out.length) record('pool_hit', t, d, route, 'guest'); else record('live_fallback', t, d, route, 'empty_level');
            return out;
        }
        const chosen = await locked(`${playerId}|${t}|${level}`, async () => {
            const at = await progress.read(playerId, t, level, p.version);
            if (at === null) return { reason: 'progress_unreadable' };
            const size = orderFor(t, level, playerId).length;
            if (at >= size && !REPEAT_WHEN_DONE.has(t)) return { reason: 'exhausted' };
            // round k of the pool uses its own order, so a repeat round is not the same sequence again
            const items = [];
            const end = REPEAT_WHEN_DONE.has(t) ? Infinity : size; // types that fall back stop at the end of the pool
            for (let pos = at; pos < end && items.length < want && items.length < size; pos++) {
                const round = Math.floor(pos / size);
                items.push(orderFor(t, level, round ? `${playerId}#${round}` : playerId)[pos % size]);
            }
            if (!(await progress.write(playerId, t, level, p.version, at + items.length))) return { reason: 'progress_unwritable' };
            return { items, repeat: at + items.length > size };
        });
        if (!chosen.items) { record('live_fallback', t, d, route, chosen.reason); return []; }
        record(chosen.repeat ? 'pool_repeat' : 'pool_hit', t, d, route);
        return chosen.items.map((i) => toPuzzle(t, i));
    }

    function summary() {
        const types = {};
        for (const t of POOL_TYPES) {
            const p = pool(t);
            if (!p) continue;
            const by = {};
            for (const i of p.items) by[i.difficulty] = (by[i.difficulty] || 0) + 1;
            types[t] = { items: p.items.length, byDifficulty: by, version: p.version, sharedAcrossLevels: SHARED_LEVELS.has(t) };
        }
        return { types, served: { pool_hit: stats.pool_hit, pool_repeat: stats.pool_repeat, live_fallback: stats.live_fallback, byType: stats.byType } };
    }

    /** For index-based clients (web /api/puzzle-pool): the level's items in a fixed order (easy first for shared pools). */
    function list(type, difficulty) {
        const t = String(type || '').toLowerCase();
        if (!pool(t)) return [];
        return orderFor(t, levelOf(t, String(difficulty || 'medium').toLowerCase()), 'index').map((i) => toPuzzle(t, i));
    }

    return { has, pick, summary, orderFor, levelOf, list };
}

export const imagePools = createImagePools();
