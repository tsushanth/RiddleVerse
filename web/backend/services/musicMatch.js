// Music Match on the web (type `musicidentification`, the phone's "Music Match"): the phone's stored puzzles, with fresh
// 30-second previews looked up when a round is served. Only metadata passes through here: the browser streams the
// preview URL straight from Deezer's or Apple's CDN. No audio is downloaded or stored. The stored rows' audioUrl (a copy
// the old generator uploaded) is never used.
//
// Each track is resolved in this order:
//   1. Deezer, by the row's track id (metadata.deezerId, or sourceId when source is 'deezer'), else by searching title + artist.
//   2. Apple's iTunes Search API, by the row's track id (sourceId when source is 'itunes'), else by searching title + artist.
//      It is used when Deezer has no preview or the browser could not play Deezer's.
// A track with no preview from either source is left out of the round.
//
// Deezer preview URLs are signed and expire (hdnea=exp=<unix seconds>, about 16 hours ahead), so they are cached only until
// shortly before then, never stored. Apple's iTunes Search API allows about 20 calls a minute and needs no key; lookups are
// cached for a day and paced by a shared budget. Supabase only (no Firestore).

export const LEVELS = new Set(['easy', 'medium', 'hard']);
export const DEFAULT_TIME_LIMIT_MS = 360000; // the phone's default when a row has no timeLimit
const RECENT_IDS = 500; // the newest puzzles per level a round is picked from
const IDS_TTL_MS = 6 * 60 * 60 * 1000;
const DEEZER_EXPIRY_MARGIN_MS = 10 * 60 * 1000;
const DEEZER_MAX_CACHE_MS = 6 * 60 * 60 * 1000;
const ITUNES_CACHE_MS = 24 * 60 * 60 * 1000;
const MISS_CACHE_MS = 60 * 60 * 1000;
const CACHE_MAX = 5000;
const MIN_TRACKS = 2; // fewer playable tracks than this and another stored puzzle is tried

/** Calls allowed per window, shared by every request on this machine. take() is false when the window is spent. */
export function createBudget(limit, windowMs, now = Date.now) {
    let stamps = [];
    return {
        take() {
            const t = now();
            stamps = stamps.filter((s) => t - s < windowMs);
            if (stamps.length >= limit) return false;
            stamps.push(t);
            return true;
        },
    };
}

/** The unix-ms expiry of a signed Deezer preview URL, or null when it carries none. */
export function deezerExpiry(url) {
    const m = /[?&~]hdnea=exp=(\d{9,11})/.exec(String(url || ''));
    return m ? Number(m[1]) * 1000 : null;
}

const norm = (s) => String(s || '').toLowerCase().replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const loose = (a, b) => { const x = norm(a); const y = norm(b); return !!x && !!y && (x === y || x.includes(y) || y.includes(x)); };

/** Parses a stored question (a JSON string, possibly encoded twice) into the phone's round, or null when unplayable. */
export function parseStoredRound(row) {
    let q = row?.question;
    for (let i = 0; i < 3 && typeof q === 'string'; i++) {
        try { q = JSON.parse(q); } catch { return null; }
    }
    if (!q || typeof q !== 'object' || !Array.isArray(q.questions)) return null;
    const seen = new Set();
    const tracks = [];
    for (const [i, t] of q.questions.entries()) {
        const answer = String(t?.answer || '').trim();
        if (!answer || seen.has(answer.toLowerCase())) continue; // the phone matches by answer text, so each title once
        seen.add(answer.toLowerCase());
        const m = t.metadata || {};
        const id = (v) => (/^\d{1,15}$/.test(String(v ?? '')) ? String(v) : null);
        const [titleFromAnswer, artistFromAnswer] = answer.split(/ - (?=[^-]*$)/);
        tracks.push({
            id: Number.isInteger(t.id) ? t.id : i + 1,
            answer,
            hint: String(t.hint || ''),
            ref: {
                deezerId: id(m.deezerId) || (m.source === 'deezer' ? id(m.sourceId) : null),
                itunesId: m.source === 'itunes' ? id(m.sourceId) : null,
                title: String(m.requestedTitle || titleFromAnswer || '').trim(),
                artist: String(m.requestedArtist || artistFromAnswer || '').trim(),
            },
        });
    }
    if (tracks.length === 0) return null;
    const limit = Number(q.timeLimit);
    return {
        puzzleId: String(row.puzzleid || q.puzzleId || ''),
        theme: String(q.theme || 'Music Quiz'),
        description: String(q.description || 'Match songs to their titles'),
        timeLimit: Number.isFinite(limit) && limit >= 30000 && limit <= 1800000 ? limit : DEFAULT_TIME_LIMIT_MS,
        tracks,
    };
}

async function getJson(fetchImpl, url, timeoutMs = 8000) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
        const res = await fetchImpl(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await res.json();
    } finally {
        clearTimeout(timer);
    }
}

export function createMusicMatch({
    supabase: injected,
    fetchImpl = (...a) => globalThis.fetch(...a),
    now = Date.now,
    random = Math.random,
    deezerBudget = createBudget(40, 5000, now), // Deezer's public quota is 50 calls per 5 seconds
    itunesBudget = createBudget(18, 60000, now), // Apple: about 20 calls a minute
} = {}) {
    const cache = new Map(); // key -> { value, until }
    const ids = new Map(); // level -> { list, at }
    let db = injected;
    const supabase = async () => db || (db = (await import('../config/database.js')).supabase);

    const remember = (key, value, ms) => {
        if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
        cache.set(key, { value, until: now() + ms });
        return value;
    };
    const cached = (key) => {
        const hit = cache.get(key);
        if (!hit) return undefined;
        if (hit.until <= now()) { cache.delete(key); return undefined; }
        return hit.value;
    };

    /** { source:'deezer', url, link } for a Deezer track, or null. Undefined when the budget is spent (try later). */
    async function deezer(ref, fresh) {
        const key = ref.deezerId ? `dz:${ref.deezerId}` : `dz:q:${norm(ref.title)}|${norm(ref.artist)}`;
        if (!fresh) { const hit = cached(key); if (hit !== undefined) return hit; }
        if (!ref.deezerId && !(ref.title && ref.artist)) return null;
        if (!deezerBudget.take()) return undefined;
        let track = null;
        try {
            if (ref.deezerId) {
                const d = await getJson(fetchImpl, `https://api.deezer.com/track/${ref.deezerId}`);
                if (d && !d.error) track = d;
            }
            if (!track && ref.title && ref.artist) {
                const q = encodeURIComponent(`artist:"${ref.artist}" track:"${ref.title}"`);
                const d = await getJson(fetchImpl, `https://api.deezer.com/search?q=${q}&limit=5`);
                track = (d?.data || []).find((t) => t?.preview && loose(t.title, ref.title) && loose(t.artist?.name, ref.artist)) || null;
            }
        } catch {
            return undefined; // network or Deezer error: not a confirmed miss, so not cached
        }
        const url = track?.preview;
        if (!url || !String(url).startsWith('https://') || track.readable === false) return remember(key, null, MISS_CACHE_MS);
        const clip = { source: 'deezer', url, link: track.link || (track.id ? `https://www.deezer.com/track/${track.id}` : 'https://www.deezer.com') };
        const exp = deezerExpiry(url);
        const ttl = exp ? Math.min(DEEZER_MAX_CACHE_MS, exp - now() - DEEZER_EXPIRY_MARGIN_MS) : 30 * 60 * 1000;
        return ttl > 0 ? remember(key, clip, ttl) : clip;
    }

    /** { source:'itunes', url, link } (link = the track's trackViewUrl), or null. Undefined when the budget is spent. */
    async function itunes(ref, fresh) {
        const key = ref.itunesId ? `it:${ref.itunesId}` : `it:q:${norm(ref.title)}|${norm(ref.artist)}`;
        if (!fresh) { const hit = cached(key); if (hit !== undefined) return hit; }
        if (!ref.itunesId && !(ref.title && ref.artist)) return null;
        if (!itunesBudget.take()) return undefined;
        let track = null;
        try {
            if (ref.itunesId) {
                const d = await getJson(fetchImpl, `https://itunes.apple.com/lookup?id=${ref.itunesId}&entity=song`);
                track = (d?.results || []).find((t) => t?.kind === 'song' && t.previewUrl) || null;
            }
            if (!track && ref.title && ref.artist) {
                const term = encodeURIComponent(`${ref.title} ${ref.artist}`);
                const d = await getJson(fetchImpl, `https://itunes.apple.com/search?term=${term}&media=music&entity=song&limit=10`);
                track = (d?.results || []).find((t) => t?.previewUrl && loose(t.trackName, ref.title) && loose(t.artistName, ref.artist)) || null;
            }
        } catch {
            return undefined;
        }
        if (!track?.previewUrl || !String(track.previewUrl).startsWith('https://') || !track.trackViewUrl) return remember(key, null, MISS_CACHE_MS);
        return remember(key, { source: 'itunes', url: track.previewUrl, link: track.trackViewUrl }, ITUNES_CACHE_MS);
    }

    /**
     * The clip for one track: Deezer, else iTunes. `skip` lists sources the browser could not play; `fresh` ignores the
     * cache (a Deezer URL may have expired). Null when neither source has a preview.
     */
    async function clipFor(ref, { skip = [], fresh = false } = {}) {
        if (!skip.includes('deezer')) {
            const d = await deezer(ref, fresh);
            if (d) return d;
        }
        if (!skip.includes('itunes')) {
            const i = await itunes(ref, fresh);
            if (i) return i;
        }
        return null;
    }

    async function recentIds(level) {
        const hit = ids.get(level);
        if (hit && now() - hit.at < IDS_TTL_MS && hit.list.length) return hit.list;
        const { data, error } = await (await supabase())
            .from('puzzles')
            .select('puzzleid')
            .eq('type', 'musicidentification')
            .eq('difficulty', level)
            .order('timestamp', { ascending: false })
            .limit(RECENT_IDS);
        if (error) throw new Error(`music match ids: ${error.code || error.message}`);
        const list = (data || []).map((r) => r.puzzleid).filter(Boolean);
        ids.set(level, { list, at: now() });
        return list;
    }

    /** A playable round for the level: tracks with a clip each, or null when none could be built. */
    async function round(level, { attempts = 3 } = {}) {
        const list = await recentIds(level);
        if (!list.length) return null;
        const tried = new Set();
        for (let a = 0; a < attempts && tried.size < list.length; a++) {
            let pid;
            do { pid = list[Math.floor(random() * list.length)]; } while (tried.has(pid));
            tried.add(pid);
            const { data: row, error } = await (await supabase()).from('puzzles').select('puzzleid, question, difficulty').eq('puzzleid', pid).maybeSingle();
            if (error) throw new Error(`music match row: ${error.code || error.message}`);
            const parsed = parseStoredRound(row);
            if (!parsed) continue;
            const clips = await Promise.all(parsed.tracks.map((t) => clipFor(t.ref).catch(() => null)));
            const tracks = parsed.tracks.map((t, i) => ({ ...t, clip: clips[i] })).filter((t) => t.clip);
            if (tracks.length >= MIN_TRACKS) return { ...parsed, difficulty: level, tracks };
        }
        return null;
    }

    return { round, clipFor, recentIds, _cache: cache };
}

export const musicMatch = createMusicMatch();
