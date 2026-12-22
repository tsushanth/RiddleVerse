// Music Match (type key `musicidentification`, the phone's "Music Match", SimpleMultiMatchMusicScreen.kt): pure rules, no
// React. The phone's round: each song sample is matched to its "Title - Artist"; a right match removes both, a wrong one
// counts against the score and the player tries again; the round is complete when every sample is matched.
//
// Previews come from Deezer, else Apple's iTunes Search API (backend services/musicMatch.js). The browser streams the URL
// it is given; nothing is downloaded or stored here.

export const DEEZER_CREDIT = { text: 'Music previews by Deezer', href: 'https://www.deezer.com' }
// Apple's official "Listen on Apple Music" badge artwork, served unmodified by Apple's marketing tools.
export const APPLE_MUSIC_BADGE = 'https://toolbox.marketingtools.apple.com/api/v2/badges/listen-on-apple-music/badge/en-us?size=250x83'
export const MAX_CLIP_RETRIES = 2 // per track: once for a fresh URL, once from the other source; then the track is left out

/** The phone's calculateSimpleMusicScore: percent matched, minus 5 per wrong match, plus 1 per 10 seconds left. */
export function musicScore(correct, total, wrong, secondsLeft) {
  if (!total) return 0
  const base = Math.floor((correct / total) * 100)
  return Math.max(0, base - wrong * 5 + Math.floor(Math.max(0, secondsLeft) / 10))
}

/**
 * Which credit the screen shows: the Apple Music badge only while an iTunes clip is the one playing; otherwise the Deezer
 * credit when the round has any Deezer clip; else none.
 */
export function creditFor(playingSource, tracks) {
  if (playingSource === 'itunes') return 'apple'
  if (playingSource === 'deezer') return 'deezer'
  return (tracks || []).some((t) => t.clip?.source === 'deezer') ? 'deezer' : null
}

/**
 * What to ask for after a clip failed to play. First failure: the same track again with a fresh lookup (a Deezer URL may have
 * expired). Next: skip every source that failed (Deezer -> iTunes). Past MAX_CLIP_RETRIES, or nothing left to try: null,
 * and the track is left out of the round.
 */
export function nextClipRequest(retries, failedSources) {
  if (retries >= MAX_CLIP_RETRIES) return null
  const skip = [...new Set(failedSources)].filter((s) => s === 'deezer' || s === 'itunes')
  if (skip.length >= 2) return null
  return retries === 0 ? { fresh: true, skip: [] } : { fresh: true, skip }
}

/** The round after a track is left out (no playable clip): its sample and its title both go, so no question is dead. */
export function dropTrack(round, id) {
  return { ...round, tracks: round.tracks.filter((t) => t.id !== id), dropped: [...(round.dropped || []), id] }
}

/** True when a selected sample and title match (the phone compares the sample's answer text with the chosen title). */
export function isMatch(tracks, sampleId, title) {
  const t = tracks.find((x) => x.id === sampleId)
  return !!t && t.answer === title
}

/** Shuffled titles, the phone's answer column (seeded shuffle when `random` is given, for tests). */
export function shuffledTitles(tracks, random = Math.random) {
  const a = tracks.map((t) => t.answer)
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/** Level 1..5 (or a label) -> the stored pool: easy, medium, hard (levels 3-5 share the hard rows, as on the page). */
export function poolFor(level) {
  if (level === 1 || level === 'easy' || level === 'Easy') return 'easy'
  if (level === 2 || level === 'medium' || level === 'Medium') return 'medium'
  return 'hard'
}

/** Query string for GET /api/music-match/clip. */
export function clipQuery(ref, { skip = [], fresh = false } = {}) {
  const p = new URLSearchParams()
  if (ref?.deezerId) p.set('deezerId', ref.deezerId)
  if (ref?.itunesId) p.set('itunesId', ref.itunesId)
  if (ref?.title) p.set('title', ref.title)
  if (ref?.artist) p.set('artist', ref.artist)
  if (skip.length) p.set('skip', skip.join(','))
  if (fresh) p.set('fresh', '1')
  return p.toString()
}
