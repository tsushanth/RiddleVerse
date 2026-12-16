import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pickSuggestions, normalizeSuggestionRows, buildReplenishPrompt, createReplenishGate, BUILT_IN_CHIPS, readChipFile, builtInSuggestions, suggestionsFor } from '../services/gameSuggestions.js';
import { SUPPORTED_LANGUAGES, DEFAULT_LANGUAGE, matchLanguage, resolveRequestLanguage } from '../utils/contentLanguage.js';

const rows = [
    { label: 'Snake Neon', prompt: 'p1' }, // no language column yet: English
    { label: 'Brick Breaker', prompt: 'p2', language: 'en' },
    { label: 'Memory Cards', prompt: 'p3', language: 'en' },
    { label: 'Neon Schlange', prompt: 'q1', language: 'de' },
    { label: 'Ziegel', prompt: 'q2', language: 'de' },
    { label: 'Broken', prompt: '', language: 'de' },
    { label: 'Weird', prompt: 'w', language: 'zz' },
];
const items = normalizeSuggestionRows(rows);

test('normalize: rows without or with an unknown language are English; incomplete rows dropped', () => {
    assert.equal(items.length, 6);
    assert.equal(items.find(i => i.label === 'Snake Neon').language, 'en');
    assert.equal(items.find(i => i.label === 'Weird').language, 'en');
});

test('a row of chips is never mixed: only the requested language', () => {
    for (let n = 0; n < 20; n++) {
        const de = pickSuggestions(items, 'de', 6);
        assert.deepEqual(de.map(c => c.label).sort(), ['Neon Schlange', 'Ziegel']);
        const en = pickSuggestions(items, 'en', 6);
        assert.ok(en.every(c => ['Snake Neon', 'Brick Breaker', 'Memory Cards', 'Weird'].includes(c.label)));
        assert.ok(!en.some(c => c.label === 'Ziegel'));
    }
});

test('a language without chips gets none (the app then shows its own localized chips), never English ones', () => {
    assert.deepEqual(pickSuggestions(items, 'fr', 6), []);
    assert.deepEqual(pickSuggestions([], 'en', 6), []);
    assert.deepEqual(pickSuggestions(items, 'en', 2).length, 2);
    assert.deepEqual(pickSuggestions(items, 'xx', 6).every(c => !/Schlange|Ziegel/.test(c.label)), true, 'unknown code behaves as English');
});

test('chips carry only label and prompt', () => {
    assert.deepEqual(Object.keys(pickSuggestions(items, 'de', 1)[0]).sort(), ['label', 'prompt']);
});

test('replenish prompt: English is the original prompt; other languages ask for that language', () => {
    const en = buildReplenishPrompt(['snake'], 'en');
    const de = buildReplenishPrompt(['snake'], 'de');
    assert.ok(!/Write all/.test(en));
    assert.match(de, /Write all text of the "label" and "prompt" fields in German/);
    assert.match(en, /Do NOT suggest any of these existing games: snake/);
    assert.equal(de.replace(/- Write all[^\n]*\n/, ''), en);
});

test('replenish gate: one LLM call per language per window', () => {
    let t = 0;
    const gate = createReplenishGate(1000, () => t);
    assert.equal(gate('de'), true);
    assert.equal(gate('de'), false);
    assert.equal(gate('fr'), true);
    t = 1001;
    assert.equal(gate('de'), true);
});

test('route wiring: the suggestions endpoint answers in the request language and says which', () => {
    const src = fs.readFileSync(new URL('../routes/gameCreation.routes.js', import.meta.url), 'utf8');
    assert.match(src, /const lang = req\.contentLang \|\| DEFAULT_LANGUAGE;\n(\s*\/\/[^\n]*\n)*\s*const suggestions = getRandomSuggestions\(count, lang\);/);
    assert.match(src, /return suggestionsFor\(lang, count, suggestionsCache\.items\);/);
    assert.ok(!/replenishSuggestions\(lang\)/.test(src), 'the suggestions route must not call the model for a language');
    assert.match(src, /language: lang,\n\s*suggestions/);
    assert.match(src, /select\('label, prompt, language'\)/);
    assert.match(src, /\.\.\.\(lang === DEFAULT_LANGUAGE \? \{\} : \{ language: lang \}\)/);
    const kt = fs.readFileSync(new URL('../../../android/app/src/main/java/com/kreativekoala/riddleverse/GameCreationScreen.kt', import.meta.url), 'utf8');
    assert.match(kt, /suggestions\?count=6&lang=\$appLanguage/);
    assert.match(kt, /optString\("language", ContentLanguage\.DEFAULT\) == appLanguage/);
    // Locales the server does not write (he, da, nb, ...) resolve to "en"; the app keeps its localized chips for them.
    assert.match(kt, /if \(!ContentLanguage\.serverWritesCurrent\(\)\) return@LaunchedEffect/);
    const cl = fs.readFileSync(new URL('../../../android/app/src/main/java/com/kreativekoala/riddleverse/ContentLanguage.kt', import.meta.url), 'utf8');
    assert.match(cl, /codeFor\(language\) != DEFAULT \|\| language\.orEmpty\(\)\.lowercase\(Locale\.ROOT\) == DEFAULT/);
});

// ---- Hand-written chips (services/gameSuggestionTranslations/<lang>.json) ----

const english = readChipFile(DEFAULT_LANGUAGE);
const ids = Object.keys(english);
const nonEnglish = SUPPORTED_LANGUAGES.filter(l => l !== DEFAULT_LANGUAGE);

// Script every label must use, for languages not written in Latin letters.
const SCRIPT = {
    ar: /\p{Script=Arabic}/u, fa: /\p{Script=Arabic}/u, ur: /\p{Script=Arabic}/u,
    ru: /\p{Script=Cyrillic}/u, uk: /\p{Script=Cyrillic}/u, el: /\p{Script=Greek}/u,
    hi: /\p{Script=Devanagari}/u, bn: /\p{Script=Bengali}/u, th: /\p{Script=Thai}/u,
    ja: /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u, ko: /\p{Script=Hangul}/u,
    zh: /\p{Script=Han}/u, 'zh-TW': /\p{Script=Han}/u, 'zh-HK': /\p{Script=Han}/u,
};
const LATIN_WORD = /[A-Za-z]{3,}/;

test('chips: every supported language has a file with every chip, complete and in its own language', () => {
    assert.ok(ids.length >= 6);
    for (const lang of nonEnglish) {
        const file = readChipFile(lang);
        assert.ok(file, `missing services/gameSuggestionTranslations/${lang}.json`);
        assert.deepEqual(Object.keys(file).sort(), [...ids].sort(), `${lang}.json must hold exactly the chips of en.json`);
        for (const id of ids) {
            const { label, prompt } = file[id];
            assert.ok(typeof label === 'string' && label.trim(), `${lang}.${id}.label empty`);
            assert.ok(typeof prompt === 'string' && prompt.trim().length >= 20, `${lang}.${id}.prompt empty or too short`);
            assert.ok([...label].length <= 28, `${lang}.${id}.label longer than 28 characters`);
            assert.notEqual(label.toLowerCase(), english[id].label.toLowerCase(), `${lang}.${id}.label is the English label`);
            assert.notEqual(prompt, english[id].prompt, `${lang}.${id}.prompt is the English prompt`);
            if (SCRIPT[lang]) {
                assert.match(label, SCRIPT[lang], `${lang}.${id}.label not in its script`);
                assert.ok(!LATIN_WORD.test(label), `${lang}.${id}.label contains a Latin word: ${label}`);
            }
        }
        const labels = ids.map(id => file[id].label);
        assert.equal(new Set(labels).size, labels.length, `${lang}: duplicate labels`);
    }
});

test('chips: no file for a language the server does not support (a typo would never be served)', () => {
    const dir = new URL('../services/gameSuggestionTranslations/', import.meta.url);
    for (const f of fs.readdirSync(dir)) {
        assert.ok(SUPPORTED_LANGUAGES.includes(f.replace(/\.json$/, '')), `unexpected file ${f}`);
    }
});

test('chips: Filipino is Filipino (the store screenshot showed English chips for fil)', () => {
    for (const tag of ['tl', 'fil', 'fil-PH', 'tl-PH', 'FIL', 'fil_PH']) {
        assert.equal(matchLanguage(tag), 'tl', tag);
    }
    assert.equal(resolveRequestLanguage({ headers: { 'accept-language': 'fil-PH,fil;q=0.9,en;q=0.8' } }), 'tl');
    const chips = suggestionsFor('tl', 6, [{ label: 'Balance Beam', prompt: 'x', language: 'tl' }]);
    assert.equal(chips.length, 6);
    const tlLabels = ids.map(id => BUILT_IN_CHIPS.tl.find(c => c.id === id).label);
    for (const c of chips) assert.ok(tlLabels.includes(c.label), `not a hand-written Filipino chip: ${c.label}`);
    assert.ok(!chips.some(c => c.label === 'Balance Beam'), 'DB rows (model output) are never served for non-English');
});

test('chips: every language returns its own hand-written chips, with no DB pool and no model', () => {
    for (const lang of nonEnglish) {
        const got = suggestionsFor(lang, 6, []);
        assert.equal(got.length, 6, lang);
        const own = new Set(BUILT_IN_CHIPS[lang].map(c => c.label));
        for (const c of got) assert.ok(own.has(c.label), `${lang}: ${c.label}`);
        assert.equal(BUILT_IN_CHIPS[lang].length, ids.length, `${lang}: a chip failed to load`);
    }
});

test('chips: English uses the DB pool, and the hand-written English chips while the pool is empty', () => {
    const pool = [{ label: 'Pizza Panic', prompt: 'p', language: 'en' }];
    assert.deepEqual(suggestionsFor('en', 6, pool), [{ label: 'Pizza Panic', prompt: 'p' }]);
    const empty = suggestionsFor('en', 3, []);
    assert.equal(empty.length, 3);
    assert.ok(empty.every(c => ids.some(id => english[id].label === c.label)));
    assert.equal(builtInSuggestions('xx', 2).length, 2, 'unknown code behaves as English');
});
