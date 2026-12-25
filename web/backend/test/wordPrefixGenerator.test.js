// Word Prefixes generator (2026-12-24): only dictionary words, only prefixes with enough common words for the level, the
// level read case-insensitively, reachable targets. Nothing real is contacted (a fake client stands in for Supabase).
import test from 'node:test';
import assert from 'node:assert/strict';

console.error = () => {};
const {
  WordPrefixGenerator, getLexicon, candidatePrefixes, wordsForPrefix, targetsFor, buildPrefixPuzzle, LEVELS, MAX_WORDS,
} = await import('../services/wordPrefixGenerator.js');

const lexicon = getLexicon();
const fakeClient = (usedQuestions = []) => ({
  from: () => {
    const q = { select: () => q, eq: () => q, limit: async () => ({ data: usedQuestions.map((question) => ({ question })), error: null }) };
    return q;
  },
});

test('the bundled dictionary has inflections and no acronyms', () => {
  for (const w of ['running', 'walked', 'cats', 'prettier', 'preheated', 'strongest']) assert.ok(lexicon.dictionary.has(w), w);
  for (const w of ['ncrp', 'ncrcc', 'ncrdef', 'ncry', 'ctrl', 'usga', 'dstn']) assert.ok(!lexicon.dictionary.has(w), w);
  assert.ok(lexicon.dictionary.size > 150_000);
});

test('easy prefixes are common 3-letter starts; junk like "ncr" never qualifies for any level', () => {
  const easy = candidatePrefixes(lexicon, 'easy');
  for (const p of ['pre', 'con', 'str', 'out', 'dis', 'com']) assert.ok(easy.includes(p), p);
  for (const level of ['easy', 'medium', 'hard']) {
    const c = candidatePrefixes(lexicon, level);
    assert.ok(c.length >= 50, `${level}: ${c.length}`);
    for (const junk of ['ncr', 'ctr', 'usg', 'dst', 'wrs', 'olm', 'ipa', 'ncs']) assert.ok(!c.includes(junk), `${level} has ${junk}`);
  }
});

test('"Easy" and "easy" pick from the same list (the stored level is lower case)', () => {
  assert.deepEqual(candidatePrefixes(lexicon, 'Easy'), candidatePrefixes(lexicon, 'easy'));
  assert.ok(candidatePrefixes(lexicon, 'EASY').every((p) => p.length === 3));
});

test('every listed word is a dictionary word that starts with the prefix; common words come first; the list is capped', () => {
  const words = wordsForPrefix(lexicon, 'pre');
  assert.equal(words.length, MAX_WORDS);
  assert.ok(words.every(({ word }) => lexicon.dictionary.has(word) && word.startsWith('pre') && word.length > 3));
  assert.equal(words[0].rarity, 'common');
  assert.deepEqual(wordsForPrefix(lexicon, 'ncr'), []);
});

test('targets stay reachable in the time limit and rise bronze < silver < gold', () => {
  assert.deepEqual(targetsFor(337, 90), { bronze: 4, silver: 8, gold: 15 });
  assert.deepEqual(targetsFor(337, 120), { bronze: 5, silver: 10, gold: 20 });
  assert.deepEqual(targetsFor(10, 120), { bronze: 2, silver: 4, gold: 6 });
  assert.deepEqual(targetsFor(3, 120), { bronze: 1, silver: 1, gold: 2 });
  for (let n = 5; n < 700; n += 7) {
    const t = targetsFor(n, 120);
    assert.ok(t.bronze < t.silver && t.silver < t.gold && t.gold <= n, `${n}: ${JSON.stringify(t)}`);
  }
});

test('a generated puzzle: hint count, totalWords and list agree; too few words is refused', () => {
  const p = buildPrefixPuzzle(lexicon, 'str', 'easy', { now: () => new Date('2026-12-24T00:00:00Z') });
  assert.equal(p.metadata.totalWords, p.allWords.length);
  assert.equal(p.hint, `Find words that start with "STR" - ${p.allWords.length} possible words!`);
  assert.equal(p.timeLimit, LEVELS.easy.timeLimit);
  assert.throws(() => buildPrefixPuzzle(lexicon, 'ncr', 'easy'), /needs 30/);
});

test('the generator prefers prefixes not stored yet, reuses a real one when all are used, and never calls out', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('no network in this test'); };
  try {
    const all = candidatePrefixes(lexicon, 'easy');
    const keep = all[3];
    const g = new WordPrefixGenerator({ supabase: fakeClient(all.filter((p) => p !== keep)), lexicon, random: () => 0.5 });
    const r = await g.generatePrefixPuzzle('easy');
    assert.equal(r.success, true);
    assert.equal(r.puzzleData.prefix, keep);
    assert.ok(r.puzzleData.allWords.every(({ word }) => lexicon.dictionary.has(word)));

    const g2 = new WordPrefixGenerator({ supabase: fakeClient(all), lexicon, random: () => 0 });
    const r2 = await g2.generatePrefixPuzzle('Easy');
    assert.equal(r2.success, true);
    assert.ok(all.includes(r2.puzzleData.prefix));
    for (const level of ['medium', 'hard']) {
      const r3 = await new WordPrefixGenerator({ supabase: fakeClient(), lexicon }).generatePrefixPuzzle(level);
      assert.equal(r3.success, true, level);
      assert.ok(r3.puzzleData.allWords.length >= LEVELS[level].minWords);
    }
  } finally { globalThis.fetch = realFetch; }
});
