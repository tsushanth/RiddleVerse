import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  CHALLENGE_SLUGS, SITE_ORIGIN, MAX_SECONDS, MAX_SEED, MAX_DAILY_NUMBER, DIFFICULTY_LABELS,
  isChallengeGame, isGridGame, strictInt, randomSeed31, secondsOf, parseChallenge, buildGameChallengeUrl, buildDailyChallengeUrl,
  buildChallengePuzzle, compareTimes, formatSeconds, buildChallengeText, buildDailyChallengeText, levelOfTier,
} from '../../src/utils/challengeLink.js'
import { seedFromPuzzle, buildSpec } from '../../src/components/puzzles/grid/engine/factory.js'
import { seedOfPuzzle } from '../../src/components/puzzles/spatial/engine/common.js'
import * as tubetint from '../../src/components/puzzles/spatial/engine/tubetint.js'
import * as conduit from '../../src/components/puzzles/spatial/engine/conduit.js'
import * as nonogram from '../../src/components/puzzles/spatial/engine/nonogram.js'
import * as crateshift from '../../src/components/puzzles/spatial/engine/crateshift.js'
import * as trail from '../../src/components/puzzles/trail/engine.js'
import * as codecracker from '../../src/components/puzzles/word/lib/codeCrackerLogic.js'
import * as balloons from '../../src/components/puzzles/word/lib/letterBalloonsLogic.js'
import { hashSeed } from '../../src/components/puzzles/word/lib/prng.js'
import { SPATIAL_TYPES } from '../../src/components/puzzles/spatial/engine/common.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const catalog = JSON.parse(fs.readFileSync(path.join(here, '..', '..', '..', 'shared', 'playCatalog.json'), 'utf8'))
const search = (url) => new URL(url).search

test('every game link round-trips through the parser, for every supported game and level', () => {
  for (const slug of CHALLENGE_SLUGS) {
    for (const difficulty of [1, 2, 3]) {
      const url = buildGameChallengeUrl({ slug, seconds: 161, seed: 123456789, difficulty })
      assert.ok(url.startsWith(`${SITE_ORIGIN}/play/${slug}?`), url)
      assert.deepEqual(parseChallenge(search(url), slug), { kind: 'game', slug, seconds: 161, seed: 123456789, difficulty })
    }
  }
})

test('the Daily link round-trips and names the web Daily number, not a board', () => {
  const url = buildDailyChallengeUrl({ number: 30, seconds: 95 })
  assert.ok(url.startsWith(`${SITE_ORIGIN}/play/daily?`))
  assert.deepEqual(parseChallenge(search(url), 'daily'), { kind: 'daily', number: 30, seconds: 95 })
  assert.equal(parseChallenge(search(url), 'sudoku'), null) // a Daily link means nothing on a game page
})

test('a link carries only the time, the board seed, the level and share tags: no personal data, no answer', () => {
  const url = new URL(buildGameChallengeUrl({ slug: 'sudoku', seconds: 161, seed: 42, difficulty: 2 }))
  assert.deepEqual([...url.searchParams.keys()].sort(), ['c', 'cv', 'd', 's', 'src', 'utm_campaign', 'utm_medium', 'utm_source'])
  assert.equal(url.searchParams.get('src'), 'share')
  assert.equal(url.searchParams.get('utm_source'), 'challenge') // the server counts this as share_open, channel "challenge"
  assert.equal(url.searchParams.get('utm_campaign'), 'sudoku')
  const d = new URL(buildDailyChallengeUrl({ number: 30, seconds: 95 }))
  assert.deepEqual([...d.searchParams.keys()].sort(), ['c', 'cv', 'n', 'src', 'utm_campaign', 'utm_medium', 'utm_source'])
  for (const u of [url, d]) assert.ok(!/@|email|name|device|install|uid|token/i.test(u.search), u.search)
})

test('boundary values are accepted', () => {
  assert.deepEqual(parseChallenge('?cv=1&c=1&s=1&d=1', 'trail'), { kind: 'game', slug: 'trail', seconds: 1, seed: 1, difficulty: 1 })
  assert.deepEqual(parseChallenge('?cv=1&c=86400&s=2147483647&d=3', 'trail'), { kind: 'game', slug: 'trail', seconds: 86400, seed: 2147483647, difficulty: 3 })
  assert.equal(parseChallenge('?cv=1&c=86400&s=2147483648&d=3', 'trail'), null) // literals on purpose: the bounds are part of the link format
  assert.equal(parseChallenge('?cv=1&c=86401&s=1&d=3', 'trail'), null)
  assert.equal(parseChallenge('?cv=1&c=5&n=36501', 'daily'), null)
  assert.equal(MAX_SEED, 2147483647); assert.equal(MAX_SECONDS, 86400); assert.equal(MAX_DAILY_NUMBER, 36500)
  assert.deepEqual(parseChallenge(`?cv=1&c=5&n=${MAX_DAILY_NUMBER}`, 'daily'), { kind: 'daily', number: MAX_DAILY_NUMBER, seconds: 5 })
  assert.deepEqual(parseChallenge('?cv=1&c=5&n=1', 'daily'), { kind: 'daily', number: 1, seconds: 5 })
  assert.deepEqual(parseChallenge('cv=1&c=9&s=7&d=2', 'conduit'), { kind: 'game', slug: 'conduit', seconds: 9, seed: 7, difficulty: 2 }) // no leading ?
})

test('hostile and malformed parameters make the whole challenge be ignored (never clamped into range)', () => {
  const ok = 'cv=1&c=161&s=777&d=2'
  const hostile = [
    'cv=2&c=161&s=777&d=2', 'c=161&s=777&d=2', 'cv=&c=161&s=777&d=2', // version
    'cv=1&c=0&s=777&d=2', 'cv=1&c=-1&s=777&d=2', `cv=1&c=${MAX_SECONDS + 1}&s=777&d=2`, 'cv=1&c=99999999999999999999&s=777&d=2',
    'cv=1&c=1.5&s=777&d=2', 'cv=1&c=1e3&s=777&d=2', 'cv=1&c=0x10&s=777&d=2', 'cv=1&c=%2012&s=777&d=2', 'cv=1&c=12%20&s=777&d=2',
    'cv=1&c=%3Cscript%3Ealert(1)%3C%2Fscript%3E&s=777&d=2', 'cv=1&c=&s=777&d=2', 'cv=1&c=NaN&s=777&d=2', 'cv=1&c=Infinity&s=777&d=2',
    'cv=1&s=777&d=2', 'cv=1&c=161&d=2', 'cv=1&c=161&s=777',
    'cv=1&c=161&s=0&d=2', `cv=1&c=161&s=${MAX_SEED + 1}&d=2`, 'cv=1&c=161&s=abc&d=2', 'cv=1&c=161&s=-5&d=2', 'cv=1&c=161&s=1.0&d=2',
    'cv=1&c=161&s=777&d=0', 'cv=1&c=161&s=777&d=4', 'cv=1&c=161&s=777&d=medium', 'cv=1&c=161&s=777&d=',
    'cv=1&c=1&c=2&s=777&d=2', 'cv=1&c=161&s=777&s=778&d=2', 'cv=1&c=161&s=777&d=2&d=3', // repeated key is ambiguous
    '__proto__=1&constructor=2', 'cv[]=1&c[]=161', '', '?', '?cv', 'cv=1&c=161&s=777&d=2'.repeat(200), // too long
  ]
  for (const q of hostile) {
    assert.equal(parseChallenge(q.startsWith('?') || q === '' ? q : `?${q}`, 'trail'), null, q.slice(0, 70))
  }
  assert.ok(parseChallenge(`?${ok}`, 'trail')) // control: the same shape without the hostile part works
  for (const bad of [null, undefined, 5, {}, [], true, () => 0]) assert.equal(parseChallenge(bad, 'trail'), null)
  // Daily
  for (const q of ['cv=1&c=95&n=0', `cv=1&c=95&n=${MAX_DAILY_NUMBER + 1}`, 'cv=1&c=95&n=x', 'cv=1&c=95', 'cv=1&n=30', 'cv=1&c=95&n=30&n=31', 'cv=1&c=95&n=%3Cb%3E'])
    assert.equal(parseChallenge(`?${q}`, 'daily'), null, q)
})

test('games that cannot reproduce a board never get a challenge, whatever the link says', () => {
  for (const slug of ['tilemerge', 'slidetiles', 'lightflip', 'safesweep', 'disctower', 'riddles', 'linkup', 'crowns', 'nope', '', undefined, '__proto__', 'SUDOKU']) {
    assert.equal(parseChallenge('?cv=1&c=161&s=777&d=2', slug), null, String(slug))
    assert.equal(buildGameChallengeUrl({ slug, seconds: 161, seed: 777, difficulty: 2 }), null, String(slug))
  }
})

test('the unknown extra parameters in a link are ignored, never echoed', () => {
  const r = parseChallenge('?cv=1&c=161&s=777&d=2&email=a%40b.c&name=Ann&lang=xx', 'wordguess')
  assert.deepEqual(r, { kind: 'game', slug: 'wordguess', seconds: 161, seed: 777, difficulty: 2 })
  assert.ok(!JSON.stringify(r).includes('a@b.c'))
})

test('builders refuse out-of-range numbers instead of writing a bad link', () => {
  const base = { slug: 'sudoku', seconds: 10, seed: 5, difficulty: 2 }
  assert.ok(buildGameChallengeUrl(base))
  for (const bad of [{ seconds: 0 }, { seconds: MAX_SECONDS + 1 }, { seconds: 1.5 }, { seconds: NaN }, { seconds: '10; drop' }, { seed: 0 }, { seed: MAX_SEED + 1 }, { seed: -1 }, { difficulty: 0 }, { difficulty: 4 }, { difficulty: 'hard' }])
    assert.equal(buildGameChallengeUrl({ ...base, ...bad }), null, JSON.stringify(bad))
  assert.equal(buildDailyChallengeUrl({ number: 0, seconds: 5 }), null)
  assert.equal(buildDailyChallengeUrl({ number: 30, seconds: 0 }), null)
  assert.equal(buildDailyChallengeUrl({ number: 30, seconds: MAX_SECONDS + 1 }), null)
})

test('strictInt, secondsOf, randomSeed31, levelOfTier', () => {
  assert.equal(strictInt('12', 1, 20), 12)
  for (const v of ['', '0', '21', '-1', '+1', '1.0', ' 1', '1 ', '\uFF11\uFF12', '00000000000', undefined, null, 5]) assert.equal(strictInt(v, 1, 20), v === '0' ? null : null, String(v))
  assert.equal(secondsOf(160400), 160); assert.equal(secondsOf(400), 1); assert.equal(secondsOf(0), 1)
  assert.equal(secondsOf(MAX_SECONDS * 1000), MAX_SECONDS); assert.equal(secondsOf((MAX_SECONDS + 1) * 1000), null)
  for (const v of [-1, NaN, Infinity, '5', null, undefined]) assert.equal(secondsOf(v), null)
  for (const r of [0, 0.5, 0.999999999]) { const s = randomSeed31(() => r); assert.ok(Number.isInteger(s) && s >= 1 && s <= MAX_SEED, String(s)) }
  assert.equal(randomSeed31(() => 1), MAX_SEED) // even a degenerate source cannot leave the range
  assert.equal(levelOfTier('easy'), 1); assert.equal(levelOfTier('Medium'), 2); assert.equal(levelOfTier('hard'), 3); assert.equal(levelOfTier('x'), null)
})

test('the supported list: only catalog games, no duplicates, and the left-out games are exactly the ones that cannot replay a board', () => {
  const slugs = catalog.games.map((g) => g.slug)
  assert.equal(new Set(CHALLENGE_SLUGS).size, CHALLENGE_SLUGS.length)
  for (const s of CHALLENGE_SLUGS) assert.ok(slugs.includes(s), s)
  const left = slugs.filter((s) => !CHALLENGE_SLUGS.includes(s)).sort()
  // Pinned on purpose: a new catalog game has to be decided here (supported, or left out with a reason in challengeLink.js).
  assert.deepEqual(left, ['crowns', 'disctower', 'lightflip', 'linkup', 'riddles', 'safesweep', 'slidetiles', 'tilemerge'])
  assert.deepEqual(CHALLENGE_SLUGS.filter(isGridGame), ['sudoku', 'binarygrid', 'cagemath', 'signgrid'])
  for (const t of SPATIAL_TYPES) assert.ok(isChallengeGame(t), t)
})

test('the same link rebuilds the same puzzle object, a different seed or level a different one', () => {
  const a = buildChallengePuzzle('sudoku', 2, 4242)
  assert.deepEqual(a, buildChallengePuzzle('sudoku', 2, 4242))
  assert.notEqual(a.puzzleId, buildChallengePuzzle('sudoku', 2, 4243).puzzleId)
  assert.notEqual(a.puzzleId, buildChallengePuzzle('sudoku', 3, 4242).puzzleId)
  assert.equal(a.difficulty, 2); assert.equal(a.challengeSeed, 4242)
  assert.equal(JSON.parse(a.question).seed, 4242)
  // nothing that reveals a solution rides in the puzzle object
  assert.equal(a.answer, ''); assert.equal(a.hint, '')
})

test('the seed in a link really reproduces the board: grid, spatial, Trail and word engines', () => {
  const seed = 987654321
  for (const game of ['sudoku', 'binarygrid', 'cagemath', 'signgrid']) {
    const p = buildChallengePuzzle(game, 2, seed)
    assert.equal(seedFromPuzzle(p, game), seed)
    assert.deepEqual(buildSpec(game, 'medium', seedFromPuzzle(p, game)), buildSpec(game, 'medium', seed), game)
    assert.notDeepEqual(buildSpec(game, 'medium', seed).solution, buildSpec(game, 'medium', seed + 1).solution, game)
  }
  const engines = { tubetint, conduit, pixellogic: nonogram, crateshift }
  for (const [slug, eng] of Object.entries(engines)) {
    const p = buildChallengePuzzle(slug, 1, seed)
    assert.equal(seedOfPuzzle(p), seed, slug)
    assert.deepEqual(eng.generate('easy', seedOfPuzzle(p)), eng.generate('easy', seed), slug)
  }
  const tp = buildChallengePuzzle('trail', 2, seed)
  assert.equal(seedOfPuzzle(tp), seed)
  assert.deepEqual(trail.generateFor('medium', seedOfPuzzle(tp)), trail.generateFor('medium', seed))
  // word games take their seed from puzzleId: same id, same seed; the engine is a pure function of it
  const w1 = buildChallengePuzzle('codecracker', 2, seed); const w2 = buildChallengePuzzle('codecracker', 2, seed)
  assert.equal(hashSeed(`codecracker:${w1.puzzleId}`), hashSeed(`codecracker:${w2.puzzleId}`))
  assert.deepEqual(codecracker.generate('medium', hashSeed(`codecracker:${w1.puzzleId}`)), codecracker.generate('medium', hashSeed(`codecracker:${w2.puzzleId}`)))
  assert.deepEqual(balloons.generate('medium', hashSeed(`letterballoons:${w1.puzzleId}`)), balloons.generate('medium', hashSeed(`letterballoons:${w2.puzzleId}`)))
  assert.notEqual(hashSeed(`codecracker:${w1.puzzleId}`), hashSeed(`codecracker:${buildChallengePuzzle('codecracker', 2, seed + 1).puzzleId}`))
})

test('compareTimes: lower is better, ties are ties', () => {
  assert.deepEqual(compareTimes(130, 161), { outcome: 'beat', diff: 31 })
  assert.deepEqual(compareTimes(161, 161), { outcome: 'tie', diff: 0 })
  assert.deepEqual(compareTimes(170, 161), { outcome: 'short', diff: 9 })
  assert.equal(compareTimes(NaN, 5), null); assert.equal(compareTimes(5, undefined), null)
})

test('formatSeconds', () => {
  assert.equal(formatSeconds(161), '2:41'); assert.equal(formatSeconds(7), '0:07'); assert.equal(formatSeconds(3909), '1:05:09')
  assert.equal(formatSeconds(-5), '0:00'); assert.equal(formatSeconds(NaN), '0:00'); assert.equal(formatSeconds('<b>'), '0:00')
})

test('share text is spoiler free, ASCII plus one stopwatch, contains the link exactly once and the web-only note on the Daily', () => {
  const url = buildGameChallengeUrl({ slug: 'sudoku', seconds: 161, seed: 5, difficulty: 2 })
  const t = buildChallengeText({ gameName: 'Sudoku', difficulty: 2, seconds: 161, url })
  assert.match(t, /Sudoku, Medium/); assert.match(t, /2:41/); assert.match(t, /Can you beat it\?/)
  assert.equal(t.split(url).length - 1, 1)
  assert.ok(/^[\x20-\x7E\n\u23F1]+$/.test(t), JSON.stringify(t))
  assert.ok(!/solution|answer|seed/i.test(t.replace(url, '')))
  const dUrl = buildDailyChallengeUrl({ number: 30, seconds: 95 })
  const dt = buildDailyChallengeText({ number: 30, gameName: 'Sudoku', seconds: 95, url: dUrl })
  assert.match(dt, /Daily #30, Sudoku/); assert.match(dt, /1:35/); assert.match(dt, /Plays in your browser/)
  assert.ok(/^[\x20-\x7E\n\u23F1]+$/.test(dt))
  assert.deepEqual(Object.keys(DIFFICULTY_LABELS), ['1', '2', '3'])
})
