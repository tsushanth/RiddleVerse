import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { Play, Pause, Loader2, Music2 } from 'lucide-react'
import PuzzleTimer from './PuzzleTimer'
import { formatTime } from './puzzleUtils'
import { activeNow } from '../../utils/tutorialPause.js'
import { api } from '../../services/api'
import {
  DEEZER_CREDIT, APPLE_MUSIC_BADGE, musicScore, creditFor, nextClipRequest, dropTrack, isMatch, shuffledTitles, poolFor, clipQuery,
} from './music/musicMatchLogic.js'

/**
 * Music Match (type key `musicidentification`): the phone's game (SimpleMultiMatchMusicScreen.kt) with the phone's stored
 * rounds. Play a song sample, pick its "Title - Artist", then Match. Previews are Deezer's 30-second clips, else Apple's
 * iTunes previews, streamed from their CDNs. A clip that will not play is looked up again, then tried from the other
 * source, and otherwise left out together with its title, so no sample is ever unanswerable.
 */
export default function MusicMatchPuzzle({ puzzle, onAnswer }) {
  const level = puzzle?.level ?? puzzle?.difficulty
  const [round, setRound] = useState(puzzle?.music || null)
  const [loadError, setLoadError] = useState(null)
  const [titles, setTitles] = useState(() => (puzzle?.music ? shuffledTitles(puzzle.music.tracks) : []))
  const [matched, setMatched] = useState([]) // track ids matched
  const [wrong, setWrong] = useState(0)
  const [sample, setSample] = useState(null) // selected track id
  const [title, setTitle] = useState(null) // selected title text
  const [feedback, setFeedback] = useState(null) // { ok }
  const [playing, setPlaying] = useState(null) // { id, state: 'loading' | 'playing' | 'paused' }
  const [over, setOver] = useState(null)
  const audio = useRef(null)
  const retries = useRef({}) // track id -> { n, failed: [] }
  const start = useRef(activeNow())

  const load = useCallback(async () => {
    setLoadError(null)
    setRound(null)
    try {
      const res = await api.fetchMusicRound(poolFor(level))
      if (!res?.success || !res.puzzle?.tracks?.length) throw new Error('no round')
      setRound(res.puzzle)
      setTitles(shuffledTitles(res.puzzle.tracks))
      start.current = activeNow()
    } catch {
      setLoadError('Music previews could not be loaded right now.')
    }
  }, [level])

  useEffect(() => {
    setMatched([]); setWrong(0); setSample(null); setTitle(null); setFeedback(null); setPlaying(null); setOver(null)
    retries.current = {}
    if (puzzle?.music) {
      setRound(puzzle.music); setTitles(shuffledTitles(puzzle.music.tracks)); start.current = activeNow()
    } else {
      load()
    }
    return () => { audio.current?.pause() }
  }, [puzzle?.puzzleId]) // eslint-disable-line react-hooks/exhaustive-deps

  const tracks = round?.tracks || []
  const total = tracks.length
  const limitSec = Math.round((round?.timeLimit || 360000) / 1000)
  const secondsLeft = () => Math.max(0, limitSec - Math.floor((activeNow() - start.current) / 1000))
  const score = musicScore(matched.length, total, wrong, over ? 0 : secondsLeft())

  // End of the round: every remaining sample matched (wins), time up, or Skip.
  useEffect(() => {
    if (!over) return
    audio.current?.pause()
    const final = musicScore(matched.length, total, wrong, over === 'won' ? secondsLeft() : 0)
    const t = setTimeout(() => onAnswer(over === 'won', `${matched.length}/${total} matched, score ${final}`), 900)
    return () => clearTimeout(t)
  }, [over]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (round && total > 0 && matched.length >= total && !over) setOver('won')
    if (round && total === 0 && !over) setOver(matched.length > 0 ? 'won' : 'lost')
  }, [round, total, matched.length, over])

  useEffect(() => {
    if (!feedback) return
    const t = setTimeout(() => setFeedback(null), 2000)
    return () => clearTimeout(t)
  }, [feedback])

  const stop = () => { audio.current?.pause(); setPlaying(null) }

  // A clip would not play: look it up again, then from the other source, else leave the track out.
  const clipFailed = useCallback(async (track) => {
    const r = retries.current[track.id] || { n: 0, failed: [] }
    retries.current[track.id] = r
    r.failed.push(track.clip?.source)
    for (;;) {
      const req = nextClipRequest(r.n, r.failed)
      if (!req) break
      r.n += 1
      let clip = null
      try { clip = (await api.fetchMusicClip(clipQuery(track.ref, req)))?.clip || null } catch { clip = null }
      if (!clip?.url) break
      if (clip.url === track.clip?.url) { r.failed.push(clip.source); continue } // the same URL that just failed
      const next = { ...track, clip }
      setRound((cur) => cur && ({ ...cur, tracks: cur.tracks.map((t) => (t.id === track.id ? next : t)) }))
      playTrack(next) // eslint-disable-line no-use-before-define
      return
    }
    setPlaying(null)
    setSample((s) => (s === track.id ? null : s))
    setTitle((t) => (t === track.answer ? null : t))
    setTitles((list) => list.filter((x) => x !== track.answer))
    setRound((cur) => cur && dropTrack(cur, track.id))
    setFeedback({ ok: false, text: `Song #${track.id} could not be played, so it was left out.` })
  }, [])

  const playTrack = useCallback((track) => {
    const el = audio.current
    if (!el || !track?.clip?.url) return
    el.pause()
    el.src = track.clip.url
    el.dataset.trackId = String(track.id)
    setPlaying({ id: track.id, state: 'loading', source: track.clip.source })
    el.onplaying = () => setPlaying({ id: track.id, state: 'playing', source: track.clip.source })
    el.onended = () => setPlaying(null)
    el.onerror = () => { if (el.dataset.trackId === String(track.id)) clipFailed(track) }
    el.play().catch((e) => { if (e?.name !== 'AbortError' && el.dataset.trackId === String(track.id)) clipFailed(track) })
  }, [clipFailed])

  const togglePlay = (track) => {
    if (playing?.id === track.id && playing.state === 'playing') { audio.current?.pause(); setPlaying({ ...playing, state: 'paused' }); return }
    if (playing?.id === track.id && playing.state === 'paused') { audio.current?.play().catch(() => {}); return }
    playTrack(track)
  }

  const submit = () => {
    if (sample == null || title == null || over) return
    if (isMatch(tracks, sample, title)) {
      if (playing?.id === sample) stop()
      setMatched((m) => [...m, sample])
      setFeedback({ ok: true, text: 'Correct! 🎉' })
    } else {
      setWrong((w) => w + 1)
      setFeedback({ ok: false, text: 'Wrong, try again 🤔' })
    }
    setSample(null)
    setTitle(null)
  }

  const onTimeUp = useCallback(() => setOver((o) => o || 'lost'), [])
  const remainingSamples = tracks.filter((t) => !matched.includes(t.id))
  const remainingTitles = titles.filter((x) => !tracks.some((t) => t.answer === x && matched.includes(t.id)))
  const playingTrack = playing ? tracks.find((t) => t.id === playing.id) : null
  const credit = creditFor(playing && playing.state !== 'paused' ? playingTrack?.clip?.source : null, tracks)
  const progress = useMemo(() => (total ? matched.length / total : 0), [matched.length, total])

  if (loadError) {
    return (
      <div className="rounded-2xl bg-white/10 p-6 text-white text-center space-y-4" data-testid="mm-error">
        <p>{loadError}</p>
        <div className="flex justify-center gap-3">
          <button type="button" onClick={load} className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 font-semibold">Try again</button>
          <button type="button" onClick={() => onAnswer(false, 'skipped')} className="px-4 py-2 rounded-xl bg-white/20 hover:bg-white/30">Skip</button>
        </div>
      </div>
    )
  }
  if (!round) {
    return <div className="flex items-center justify-center gap-2 py-16 text-white" data-testid="mm-loading"><Loader2 className="animate-spin" size={20} /> Loading music puzzle…</div>
  }

  return (
    <div className="space-y-3" data-testid="music-match">
      <audio ref={audio} preload="none" className="hidden" />
      <PuzzleTimer timerStr={formatTime(limitSec)} onTimeUp={onTimeUp} paused={!!over} />
      <div className="flex items-start justify-between gap-2 text-white px-1">
        <div className="min-w-0">
          <p className="font-bold truncate">{round.theme}</p>
          <p className="text-sm text-white/70 truncate">{round.description}</p>
        </div>
        <span className="shrink-0 font-semibold" data-testid="mm-progress">{matched.length}/{total}</span>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:gap-3">
        <section className="rounded-2xl bg-white/10 p-2 sm:p-3 min-w-0">
          <h3 className="text-white text-sm font-bold mb-2">🎵 Music Samples</h3>
          <ul className="space-y-2">
            {remainingSamples.map((t) => {
              const isOn = playing?.id === t.id
              return (
                <li key={t.id}>
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => setSample((s) => (s === t.id ? null : t.id))}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSample((s) => (s === t.id ? null : t.id)) } }}
                    aria-pressed={sample === t.id}
                    data-testid={`mm-sample-${t.id}`}
                    className={`flex items-center gap-2 rounded-xl px-2 py-2 cursor-pointer border-2 ${sample === t.id ? 'border-cyan-300 bg-cyan-500/25' : 'border-transparent bg-white/10 hover:bg-white/15'}`}
                  >
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); togglePlay(t) }}
                      aria-label={isOn && playing.state === 'playing' ? `Pause song ${t.id}` : `Play song ${t.id}`}
                      data-testid={`mm-play-${t.id}`}
                      className="shrink-0 w-9 h-9 rounded-full bg-violet-600 hover:bg-violet-700 text-white flex items-center justify-center"
                    >
                      {isOn && playing.state === 'loading' ? <Loader2 size={16} className="animate-spin" /> : isOn && playing.state === 'playing' ? <Pause size={16} /> : <Play size={16} />}
                    </button>
                    <span className="min-w-0">
                      <span className="block text-white text-sm font-semibold">Song #{t.id}</span>
                      <span className="block text-white/60 text-xs">30s preview</span>
                    </span>
                  </div>
                  {isOn && credit === 'apple' && t.clip?.link && (
                    <a href={t.clip.link} target="_blank" rel="noopener noreferrer" className="mt-1 flex justify-center" data-testid="mm-apple-badge">
                      <img src={APPLE_MUSIC_BADGE} alt="Listen on Apple Music" height={40} style={{ height: 40, width: 'auto' }} />
                    </a>
                  )}
                </li>
              )
            })}
          </ul>
          {credit === 'deezer' && (
            <div className="mt-2 flex justify-center" data-testid="mm-credit">
              <a href={DEEZER_CREDIT.href} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-white/80 hover:text-white text-xs text-center" data-testid="mm-deezer-credit">
                <Music2 size={14} aria-hidden="true" className="shrink-0" /> {DEEZER_CREDIT.text}
              </a>
            </div>
          )}
        </section>
        <section className="rounded-2xl bg-white/10 p-2 sm:p-3 min-w-0">
          <h3 className="text-white text-sm font-bold mb-2">🎯 Song Titles</h3>
          <ul className="space-y-2">
            {remainingTitles.map((x) => (
              <li key={x}>
                <button
                  type="button"
                  onClick={() => setTitle((cur) => (cur === x ? null : x))}
                  aria-pressed={title === x}
                  data-testid="mm-title"
                  className={`w-full text-left rounded-xl px-2 py-2 text-sm text-white border-2 break-words ${title === x ? 'border-amber-300 bg-amber-500/25' : 'border-transparent bg-white/10 hover:bg-white/15'}`}
                >
                  {x}
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <p className={`h-6 text-center font-semibold ${feedback?.ok ? 'text-green-300' : 'text-red-300'}`} aria-live="polite" data-testid="mm-feedback">{feedback?.text || ''}</p>

      <div className="flex items-center gap-2">
        <button type="button" onClick={() => setOver((o) => o || 'lost')} disabled={!!over} className="px-4 py-3 rounded-xl bg-white/15 hover:bg-white/25 text-white disabled:opacity-60">Skip</button>
        <button
          type="button"
          onClick={submit}
          disabled={sample == null || title == null || !!over}
          data-testid="mm-match"
          className="flex-1 py-3 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-lg font-bold disabled:opacity-50"
        >
          {sample != null && title != null ? 'Match' : 'Pick a sample and a title'}
        </button>
      </div>
      <div className="h-1.5 rounded-full bg-white/15 overflow-hidden"><div className="h-full bg-green-400 transition-all" style={{ width: `${progress * 100}%` }} /></div>
      <p className="text-center text-white/60 text-xs">Score {score}</p>
    </div>
  )
}
