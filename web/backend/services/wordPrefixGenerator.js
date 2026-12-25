// Word Prefixes puzzles: a prefix and every dictionary word that starts with it.
//
// 2026-12-24 rewrite. The old generator made random letter strings when its short prefix list ran out and took its words from
// DataMuse's spelling search, which returns acronyms, names and misspellings ("ncr" -> ncrcc, ncrdef, ncrp: 19 "possible
// words", none real). It also looked the difficulty up as "Easy" while it is stored and passed as "easy", so Easy puzzles got
// the Medium prefix list and threshold. Now:
//   - words come only from data/wordprefix/dictionary.txt (the word list the Android app validates with, assets/database/words.db:
//     about 179k words with plurals and inflections, no acronyms or proper names);
//   - a prefix qualifies for a level only when enough COMMON words (data/wordprefix/common.txt, also from the app) start with
//     it: Easy = 3 letters and at least 60 common words (pre, con, str, out...), Medium and Hard = fewer or longer (see LEVELS);
//   - nothing random and no external API: a level with no unused prefix reuses one rather than inventing one.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DATA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'wordprefix');
export const MAX_WORDS = 600;      // a list longer than this adds nothing a player can reach in two minutes
export const MAX_WORD_LENGTH = 15;

/** Which prefixes each level may use: [prefix length, min common words, max common words (exclusive)] options. */
export const LEVELS = {
  easy: { rules: [[3, 60, Infinity]], timeLimit: 90, minWords: 30 },
  medium: { rules: [[3, 15, 60], [4, 30, Infinity]], timeLimit: 120, minWords: 15 },
  hard: { rules: [[4, 8, 30], [5, 15, Infinity]], timeLimit: 150, minWords: 8 },
};

export function normalizeLevel(difficulty) {
  const d = String(difficulty || '').toLowerCase();
  return LEVELS[d] ? d : 'medium';
}

let defaultLexicon = null;
function loadWords(file) {
  return fs.readFileSync(path.join(DATA_DIR, file), 'utf8').split('\n').map((w) => w.trim().toLowerCase()).filter((w) => /^[a-z]+$/.test(w));
}

/** { words: sorted array, dictionary: Set, common: Set } from the bundled lists (read once). */
export function getLexicon() {
  if (!defaultLexicon) defaultLexicon = buildLexicon(loadWords('dictionary.txt'), loadWords('common.txt'));
  return defaultLexicon;
}

export function buildLexicon(words, commonWords) {
  const dictionary = new Set(words);
  const common = new Set(commonWords.filter((w) => dictionary.has(w)));
  return { words: [...dictionary].sort(), dictionary, common };
}

/** Common-word count for every prefix of the given lengths. */
function commonCounts(lexicon, lengths) {
  const counts = new Map();
  for (const w of lexicon.common) {
    for (const n of lengths) {
      if (w.length > n) counts.set(w.slice(0, n), (counts.get(w.slice(0, n)) || 0) + 1);
    }
  }
  return counts;
}

/** Prefixes a level may use, from the dictionary (never random letters). */
export function candidatePrefixes(lexicon, difficulty) {
  const level = LEVELS[normalizeLevel(difficulty)];
  const counts = commonCounts(lexicon, [...new Set(level.rules.map(([n]) => n))]);
  const out = [];
  for (const [prefix, n] of counts) {
    if (level.rules.some(([len, min, max]) => prefix.length === len && n >= min && n < max)) out.push(prefix);
  }
  return out.sort();
}

/** Dictionary words starting with the prefix: common words first, then the rest shortest first, at most MAX_WORDS. */
export function wordsForPrefix(lexicon, prefix) {
  const p = String(prefix || '').toLowerCase();
  const all = lexicon.words.filter((w) => w.startsWith(p) && w.length > p.length && w.length <= MAX_WORD_LENGTH);
  const common = all.filter((w) => lexicon.common.has(w));
  const rest = all.filter((w) => !lexicon.common.has(w)).sort((a, b) => a.length - b.length || (a < b ? -1 : 1));
  return [...common, ...rest].slice(0, MAX_WORDS).map((word) => ({ word, rarity: lexicon.common.has(word) ? 'common' : 'rare' }));
}

/** Bronze/silver/gold: 20/40/60% of the list, capped at what fits in the time (gold about one word per 6 s), strictly rising. */
export function targetsFor(n, timeLimit) {
  if (n <= 0) return { bronze: 0, silver: 0, gold: 0 };
  const capGold = Math.max(3, Math.round((timeLimit || 120) / 6));
  let gold = Math.max(1, Math.min(Math.ceil(n * 0.6), capGold, n));
  let silver = Math.min(Math.ceil(n * 0.4), Math.max(2, Math.round(capGold / 2)));
  silver = Math.max(1, Math.min(silver, gold > 1 ? gold - 1 : gold));
  let bronze = Math.min(Math.ceil(n * 0.2), Math.max(1, Math.round(capGold / 4)));
  bronze = Math.max(1, Math.min(bronze, silver > 1 ? silver - 1 : silver));
  return { bronze, silver, gold };
}

export function calculateWordPoints(word, rarity) {
  return 10 + Math.max(0, word.length - 3) * 2 + (rarity === 'rare' ? 15 : rarity === 'uncommon' ? 5 : 0);
}

/** The puzzle data for one prefix (no I/O). */
export function buildPrefixPuzzle(lexicon, prefix, difficulty, { now = () => new Date() } = {}) {
  const levelName = normalizeLevel(difficulty);
  const level = LEVELS[levelName];
  const words = wordsForPrefix(lexicon, prefix);
  if (words.length < level.minWords) {
    throw new Error(`prefix "${prefix}" has ${words.length} dictionary words; ${levelName} needs ${level.minWords}`);
  }
  return {
    prefix,
    difficulty: levelName,
    timeLimit: level.timeLimit,
    allWords: words.map(({ word, rarity }) => ({
      word, length: word.length, points: calculateWordPoints(word, rarity), rarity, frequency: rarity === 'common' ? 100 : 1,
    })),
    scoring: {
      basePointsPerWord: levelName === 'easy' ? 10 : levelName === 'medium' ? 15 : 20,
      lengthMultiplier: { 3: 1.0, 4: 1.2, 5: 1.5, 6: 2.0, 7: 2.5, 8: 3.0, 9: 4.0, 10: 5.0 },
      rarityBonus: { common: 0, uncommon: 5, rare: 15 },
      speedBonus: { maxBonus: 100, timeWindow: 30 },
    },
    targets: targetsFor(words.length, level.timeLimit),
    hint: `Find words that start with "${prefix.toUpperCase()}" - ${words.length} possible words!`,
    metadata: {
      generatedAt: now().toISOString(),
      totalWords: words.length,
      source: 'dictionary',
      expectedDifficulty: levelName,
      prefixSource: 'dictionary',
    },
  };
}

export class WordPrefixGenerator {
  /** supabase: optional client used only to prefer prefixes not yet stored for the level; lexicon/random for tests. */
  constructor({ supabase = null, lexicon = null, random = Math.random } = {}) {
    this.supabase = supabase;
    this.lexicon = lexicon;
    this.random = random;
  }

  async usedPrefixes(levelName) {
    let client = this.supabase;
    if (!client) {
      try { ({ supabase: client } = await import('../config/database.js')); } catch { return new Set(); }
    }
    try {
      const { data, error } = await client.from('puzzles').select('question').eq('type', 'wordprefix').eq('difficulty', levelName).limit(10000);
      if (error) return new Set();
      return new Set((data || []).map((r) => String(r.question || '').toLowerCase()));
    } catch {
      return new Set();
    }
  }

  async selectPrefix(difficulty) {
    const levelName = normalizeLevel(difficulty);
    const lexicon = this.lexicon || getLexicon();
    const candidates = candidatePrefixes(lexicon, levelName);
    if (candidates.length === 0) throw new Error(`no ${levelName} prefixes in the dictionary`);
    const used = await this.usedPrefixes(levelName);
    const unused = candidates.filter((p) => !used.has(p));
    const pool = unused.length > 0 ? unused : candidates;      // all used: reuse a real one, never invent one
    return pool[Math.floor(this.random() * pool.length)];
  }

  async generatePrefixPuzzle(difficulty = 'medium') {
    try {
      const lexicon = this.lexicon || getLexicon();
      const prefix = await this.selectPrefix(difficulty);
      const puzzleData = buildPrefixPuzzle(lexicon, prefix, difficulty);
      return { success: true, puzzleData, generationMethod: 'dictionary' };
    } catch (error) {
      console.error(`Word prefix generation error: ${error.message}`);
      return { success: false, message: error.message, fallbackSuggested: true };
    }
  }
}
