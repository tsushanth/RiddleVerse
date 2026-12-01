// Extra screening for the Anagram bank, on top of word/lib/blocklist.js (profanity). The bank is for a general audience
// including children, so words and clues about death, crime, weapons, alcohol and tobacco, religion and the like are kept
// out even though none of them is offensive. Used by scripts/build-anagram-bank.mjs and checked again by the tests.

export const EXTRA_BLOCKED_WORDS = new Set((
  'bleed underwear church chapel cathedral theology goddess prayer grief tomb widow cemetery jail prisoner ideology ' +
  'adult virgin sexual intimate seduce bikini topless strip stripper nipple breast bust thong lingerie ' +
  'beer wine vodka whiskey liquor cigar cigarette tobacco marijuana cannabis opium cocaine heroin narcotic ' +
  'gun rifle pistol bullet weapon grenade bomb missile ' +
  'murder suicide kill corpse funeral coffin ' +
  'terror hostage kidnap abuse ' +
  'naughty massage slipknot heaven righteous vengeance'
).split(' '))

const CLUE_PATTERN = new RegExp(
  '\\b(' + [
    'dead', 'die', 'dies', 'died', 'dying', 'death', 'kill', 'kills', 'killed', 'murder', 'suicide', 'corpse', 'funeral', 'buried', 'grave',
    'wine', 'beer', 'alcohol', 'drunk', 'cigar', 'cigarette', 'tobacco', 'drug', 'drugs',
    'god', 'gods', 'goddess', 'worship', 'pray', 'prayer', 'christian', 'christians', 'religion', 'religious', 'bible', 'church',
    'crime', 'crimes', 'criminal', 'jail', 'prison', 'police', 'weapon', 'weapons', 'gun', 'guns', 'bomb', 'war', 'army',
    'sex', 'sexual', 'naked', 'nude',
  ].join('|') + ')\\b', 'i')

export function isExtraBlockedWord(word) {
  return EXTRA_BLOCKED_WORDS.has(String(word).toLowerCase())
}

/** True when a clue touches one of the topics above. */
export function isSensitiveClue(clue) {
  return CLUE_PATTERN.test(String(clue))
}
