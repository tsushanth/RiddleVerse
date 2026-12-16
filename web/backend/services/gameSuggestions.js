// Create-game idea chips, per language.
//
// English chips come from the table game_suggestions (a pool the model replenishes as chips are used).
// Every other language is served from hand-written files in ./gameSuggestionTranslations/<lang>.json, never from the
// model: model output came back half English (Filipino labels stayed English), and a slow or failed call fell back to
// English. A row of chips is always in exactly one language.
import fs from 'node:fs';
import { DEFAULT_LANGUAGE, LANGUAGE_NAMES, SUPPORTED_LANGUAGES, languageDirective } from '../utils/contentLanguage.js';

const TRANSLATIONS_DIR = new URL('./gameSuggestionTranslations/', import.meta.url);

/** Reads <lang>.json ({ id: { label, prompt } }) for one language; null when the file is missing. */
export function readChipFile(lang, dir = TRANSLATIONS_DIR) {
    const file = new URL(`${lang}.json`, dir);
    if (!fs.existsSync(file)) return null;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** The built-in chips of every supported language, loaded once at startup: { lang: [{ id, label, prompt }] }. */
export function loadBuiltInChips(dir = TRANSLATIONS_DIR) {
    const english = readChipFile(DEFAULT_LANGUAGE, dir) || {};
    const ids = Object.keys(english);
    const out = Object.create(null);
    for (const lang of SUPPORTED_LANGUAGES) {
        const file = readChipFile(lang, dir) || {};
        // Only ids the English file has, only complete entries: a broken entry drops one chip, never adds English.
        out[lang] = ids
            .map(id => ({ id, label: file[id]?.label, prompt: file[id]?.prompt }))
            .filter(c => typeof c.label === 'string' && c.label.trim() && typeof c.prompt === 'string' && c.prompt.trim());
    }
    return out;
}

export const BUILT_IN_CHIPS = loadBuiltInChips();

function shuffleTake(pool, count, random) {
    const shuffled = pool.map(i => ({ i, k: random() })).sort((a, b) => a.k - b.k).map(x => x.i);
    return shuffled.slice(0, Math.max(0, Math.min(count, shuffled.length))).map(({ label, prompt }) => ({ label, prompt }));
}

/** Random `count` hand-written chips in `lang` (unknown codes are English). */
export function builtInSuggestions(lang, count = 6, random = Math.random, chips = BUILT_IN_CHIPS) {
    const want = LANGUAGE_NAMES[lang] ? lang : DEFAULT_LANGUAGE;
    return shuffleTake(chips[want] || [], count, random);
}

/**
 * The chips the endpoint returns. Non-English: the hand-written file only (no model, no DB). English: the DB pool,
 * or the hand-written English chips while the pool is empty (e.g. right after a restart, before the cache loads).
 */
export function suggestionsFor(lang, count, poolItems, random = Math.random, chips = BUILT_IN_CHIPS) {
    const want = LANGUAGE_NAMES[lang] ? lang : DEFAULT_LANGUAGE;
    if (want !== DEFAULT_LANGUAGE) return builtInSuggestions(want, count, random, chips);
    const fromPool = pickSuggestions(poolItems, DEFAULT_LANGUAGE, count, random);
    return fromPool.length ? fromPool : builtInSuggestions(DEFAULT_LANGUAGE, count, random, chips);
}

/** Rows from game_suggestions; rows without a language column (migration not applied yet) are English. */
export function normalizeSuggestionRows(rows) {
    return (rows || [])
        .filter(r => r && r.label && r.prompt)
        .map(r => ({
            label: r.label,
            prompt: r.prompt,
            language: LANGUAGE_NAMES[r.language] ? r.language : DEFAULT_LANGUAGE,
        }));
}

/** Random `count` chips of exactly one language. Returns [] when that language has none. */
export function pickSuggestions(items, lang, count = 6, random = Math.random) {
    const want = LANGUAGE_NAMES[lang] ? lang : DEFAULT_LANGUAGE;
    const pool = (items || []).filter(i => (i.language || DEFAULT_LANGUAGE) === want);
    return shuffleTake(pool, count, random);
}

/** The LLM prompt that replenishes the pool, in the requested language. English text is the original prompt. */
export function buildReplenishPrompt(existingLabels, lang = DEFAULT_LANGUAGE) {
    const directive = languageDirective(lang, 'text of the "label" and "prompt" fields');
    return `You are a creative game designer. Generate 6 unique, fun mini-game ideas for a mobile game creation platform. Each game must be buildable as a single-file HTML5 game with touch controls.

Return a JSON array of exactly 6 objects with "label" (2-3 word catchy name) and "prompt" (detailed game description in 2-4 sentences covering: core mechanic, controls, scoring, win/lose condition, and one visual flair detail).

Do NOT suggest any of these existing games: ${existingLabels.join(', ')}

Requirements:
- Games must work on mobile (touch/tap/swipe/drag controls)
- Each game should be a different genre (e.g., puzzle, action, arcade, strategy, word, reflex)
- Descriptions should be specific enough that a developer could build the game from the description alone
- Keep labels short and catchy (2-3 words max)
${directive ? `- ${directive}\n` : ''}
Respond with ONLY the JSON array, no other text.`;
}

/** Once per language per window: a pool that is too small asks for a replenishment (an LLM call), never a storm. */
export function createReplenishGate(windowMs = 60 * 60 * 1000, now = () => Date.now()) {
    const last = new Map();
    return (lang) => {
        const t = now();
        if (last.has(lang) && t - last.get(lang) < windowMs) return false;
        last.set(lang, t);
        return true;
    };
}
