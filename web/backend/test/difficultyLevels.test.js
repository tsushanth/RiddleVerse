// Server difficulty: Expert / Master read the hard pool (they used to fall to easy), and the daily endpoint only waits for a
// fill when today's has not finished (it used to re-run the whole fill, ~8 s, for every game without a day set).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeDifficulty } from '../utils/puzzleUtils.js';

test('the five levels map onto the stored pools', () => {
    const cases = { easy: 'easy', Easy: 'easy', 1: 'easy', '2': 'medium', Medium: 'medium', hard: 'hard', 3: 'hard',
        expert: 'hard', Expert: 'hard', 4: 'hard', master: 'hard', MASTER: 'hard', '5': 'hard', mixed: 'mixed' };
    for (const [input, want] of Object.entries(cases)) assert.equal(normalizeDifficulty(input), want, input);
    assert.equal(normalizeDifficulty(4), 'hard');
    assert.equal(normalizeDifficulty(undefined), 'easy');
    assert.equal(normalizeDifficulty('nonsense'), 'easy');
});

test('the app routes normalise the level before reading rows', () => {
    const ep = readFileSync(new URL('../routes/puzzleEndpoints.routes.js', import.meta.url), 'utf8');
    assert.match(ep, /const difficulty = normalizeDifficulty\(req\.query\.difficulty/);
    assert.match(ep, /const difficulty = normalizeDifficulty\(req\.body\.difficulty/);
    const cache = readFileSync(new URL('../routes/dailyPuzzleCache.routes.js', import.meta.url), 'utf8');
    assert.match(cache, /TOP_LEVELS\.has\(lowered\) \? 'hard'/);
    const bulk = readFileSync(new URL('../routes/dailyPuzzlesBulk.routes.js', import.meta.url), 'utf8');
    assert.match(bulk, /normalizeDifficulty\(difficulty/);
    assert.match(bulk, /shouldWaitForDailyFill\(\{ hasData, date \}\)/);
});

test('shouldWaitForDailyFill: wait only for today, only before the fill finished, only when nothing came back', async () => {
    process.env.DOCKER_BUILD = 'true';
    process.env.SUPABASE_URL ||= 'http://supabase.test';
    process.env.SUPABASE_ANON_KEY ||= 'k';
    process.env.SUPABASE_SERVICE_KEY ||= 'k';
    const { shouldWaitForDailyFill } = await import('../services/dailyPuzzles.js');
    const today = '2026-12-25';
    assert.equal(shouldWaitForDailyFill({ hasData: false, today, filled: false }), true);
    assert.equal(shouldWaitForDailyFill({ hasData: false, today, filled: true }), false);
    assert.equal(shouldWaitForDailyFill({ hasData: true, today, filled: false }), false);
    assert.equal(shouldWaitForDailyFill({ hasData: false, date: '2026-12-01', today, filled: false }), false);
    assert.equal(shouldWaitForDailyFill({ hasData: false, date: today, today, filled: false }), true);
});
