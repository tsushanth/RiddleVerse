// Music Match (musicidentification): the phone's scoring and matching, the credit switch (Deezer credit, Apple Music badge only
// while an iTunes clip plays), the failed-clip fallback (fresh lookup, then the other source, then the track is left out
// with its title), and the rendered screen for Deezer, iTunes and mixed rounds.
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  musicScore, creditFor, nextClipRequest, dropTrack, isMatch, shuffledTitles, poolFor, clipQuery, MAX_CLIP_RETRIES, APPLE_MUSIC_BADGE, DEEZER_CREDIT,
} from '../../src/components/puzzles/music/musicMatchLogic.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
let server, R
before(async () => {
  server = await createServer({ root, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
  R = await server.ssrLoadModule('/src/components/puzzles/PuzzleRenderer.jsx')
})
after(async () => { await server?.close() })

const dz = (id, title, artist) => ({ id, answer: `${title} - ${artist}`, hint: '', ref: { deezerId: String(id * 100), itunesId: null, title, artist }, clip: { source: 'deezer', url: `https://cdnt-preview.dzcdn.net/${id}.mp3?hdnea=exp=1797957328`, link: `https://www.deezer.com/track/${id * 100}` } })
const it = (id, title, artist) => ({ id, answer: `${title} - ${artist}`, hint: '', ref: { deezerId: null, itunesId: String(id * 7), title, artist }, clip: { source: 'itunes', url: `https://audio-ssl.itunes.apple.com/${id}.m4a`, link: `https://music.apple.com/us/album/x?i=${id * 7}` } })
const round = (tracks) => ({ puzzleId: 'p1', theme: 'Rock Quiz', description: 'Identify these songs', timeLimit: 180000, tracks })
const render = (music) => renderToStaticMarkup(React.createElement(R.default, { puzzleType: 'musicidentification', puzzle: { puzzleId: 'local-music-1', puzzleType: 'musicidentification', difficulty: 2, music }, onAnswer() {} })).replace(/<!-- -->/g, '')

test('scoring is the phone\'s calculateSimpleMusicScore', () => {
  assert.equal(musicScore(6, 6, 0, 0), 100)
  assert.equal(musicScore(3, 6, 2, 95), 50 - 10 + 9)
  assert.equal(musicScore(0, 6, 5, 0), 0, 'never below zero')
  assert.equal(musicScore(1, 3, 0, 0), 33, 'percent is truncated like the phone\'s toInt()')
  assert.equal(musicScore(0, 0, 0, 100), 0)
})

test('matching compares the sample\'s answer with the chosen title, as the phone does', () => {
  const tracks = [dz(1, 'Yellow', 'Coldplay'), it(2, 'Hello', 'Adele')]
  assert.equal(isMatch(tracks, 2, 'Hello - Adele'), true)
  assert.equal(isMatch(tracks, 1, 'Hello - Adele'), false)
  assert.equal(isMatch(tracks, 9, 'Hello - Adele'), false)
  const order = shuffledTitles(tracks, () => 0)
  assert.deepEqual([...order].sort(), ['Hello - Adele', 'Yellow - Coldplay'])
  assert.deepEqual([poolFor(1), poolFor(2), poolFor(3), poolFor(5), poolFor('easy')], ['easy', 'medium', 'hard', 'hard', 'easy'])
})

test('credit: Apple Music badge only while an iTunes clip plays; Deezer clips keep the Deezer credit', () => {
  const mixed = [dz(1, 'A', 'B'), it(2, 'C', 'D')]
  assert.equal(creditFor('itunes', mixed), 'apple')
  assert.equal(creditFor('deezer', mixed), 'deezer')
  assert.equal(creditFor(null, mixed), 'deezer', 'idle: the round uses Deezer previews')
  assert.equal(creditFor(null, [it(2, 'C', 'D')]), null, 'idle, iTunes only: no badge until a clip plays')
  assert.equal(creditFor('itunes', [it(2, 'C', 'D')]), 'apple')
  assert.equal(DEEZER_CREDIT.text, 'Music previews by Deezer')
  assert.match(APPLE_MUSIC_BADGE, /^https:\/\/toolbox\.marketingtools\.apple\.com\/api\/v2\/badges\/listen-on-apple-music\//)
})

test('fallback after a failed clip: fresh lookup first, then skip the failed source, then the track is left out', () => {
  assert.deepEqual(nextClipRequest(0, ['deezer']), { fresh: true, skip: [] }, 'a Deezer URL may just have expired')
  assert.deepEqual(nextClipRequest(1, ['deezer', 'deezer']), { fresh: true, skip: ['deezer'] }, 'then iTunes')
  assert.equal(nextClipRequest(MAX_CLIP_RETRIES, ['deezer', 'itunes']), null)
  assert.equal(nextClipRequest(1, ['deezer', 'itunes']), null, 'both sources failed')
  const r = round([dz(1, 'A', 'B'), it(2, 'C', 'D'), dz(3, 'E', 'F')])
  const after = dropTrack(r, 2)
  assert.deepEqual(after.tracks.map((t) => t.id), [1, 3], 'its sample and (with it) its title leave the round')
  assert.deepEqual(after.dropped, [2])
  assert.equal(clipQuery({ deezerId: '12', title: 'Song & Co', artist: 'Band' }, { skip: ['deezer'], fresh: true }), 'deezerId=12&title=Song+%26+Co&artist=Band&skip=deezer&fresh=1')
})

test('the screen: samples, shuffled titles, Match, the Deezer credit for a Deezer round, no badge until an iTunes clip plays', () => {
  const html = render(round([dz(1, 'Yellow', 'Coldplay'), it(2, 'Hello', 'Adele'), dz(3, 'Creep', 'Radiohead')]))
  for (const s of ['Song #1', 'Song #2', 'Song #3', 'Yellow - Coldplay', 'Hello - Adele', 'Creep - Radiohead', 'Rock Quiz', '0/3', '30s preview']) assert.ok(html.includes(s), s)
  assert.match(html, /Pick a sample and a title/)
  assert.match(html, /data-testid="mm-deezer-credit"[^>]*>.*Music previews by Deezer/)
  assert.doesNotMatch(html, /mm-apple-badge/, 'the badge shows only while an iTunes clip is playing')
  assert.doesNotMatch(html, /supabase\.co/, 'no stored audio copy')
  const itunesOnly = render(round([it(1, 'Hello', 'Adele'), it(2, 'Halo', 'Beyonce')]))
  assert.doesNotMatch(itunesOnly, /Music previews by Deezer|mm-apple-badge/)
  assert.match(itunesOnly, /<audio[^>]*preload="none"/, 'streams on demand, nothing preloaded')
})

test('the Apple badge sits under the playing sample, links to its trackViewUrl, unmodified artwork with its alt text', () => {
  const src = fs.readFileSync(path.join(root, 'src/components/puzzles/MusicMatchPuzzle.jsx'), 'utf8')
  // Inside the sample list item, shown only for the sample that is playing.
  assert.match(src, /<li key=\{t\.id\}>[\s\S]*?isOn && credit === 'apple' && t\.clip\?\.link[\s\S]*?<\/li>/)
  assert.match(src, /href=\{t\.clip\.link\}[^>]*data-testid="mm-apple-badge"/)
  // The Deezer credit lives in the samples panel, not below the fold.
  assert.match(src, /<\/ul>\s*\{credit === 'deezer' && \(/)
  assert.match(src, /src=\{APPLE_MUSIC_BADGE\} alt="Listen on Apple Music"/)
  assert.doesNotMatch(src, /audioUrl/, 'never plays the stored audio copy')
})

test('without a round the screen loads one for the level (no raw data, never blank)', () => {
  const html = renderToStaticMarkup(React.createElement(R.default, { puzzleType: 'musicidentification', puzzle: { puzzleId: 'local-music-2', puzzleType: 'musicidentification', difficulty: 3 }, onAnswer() {} }))
  assert.match(html, /Loading music puzzle/)
  assert.equal(R.typeMap.multimatchmusic, 'musicidentification')
})
