// Word Crypto, the Android game: decode the quote's numbered letters, number first, then letter; 3 hearts.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Key, Lightbulb, Lock } from 'lucide-react'
import { PuzzleDataProblem } from '../PuzzleFallback'
import { levelOf, unifiedScore } from './levels.js'
import { CRYPTO_HEARTS, authorOf, buildCrypto, initialMapping, isSolved, letterOfNumber, selectableNumbers, stillLocked } from './cryptoLogic.js'
import { EndBanner, GameTitle, Hearts, ScorePill, useLater } from './ui.jsx'

const ROWS = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM']
const hasQuote = (p) => typeof p?.question === 'string' && /[A-Za-z]{3}/.test(p.question)

// The quote rows the phone plays (type 'crypto'). The page hands an empty puzzle with the level; load one row here.
async function loadQuote() {
  const { api } = await import('../../../services/api')
  const res = await api.fetchNextPuzzle('crypto')
  return res?.success && hasQuote(res.puzzleData) ? res.puzzleData : null
}

// Named like the component it replaces, so the renderer registry keeps its name.
export default function CryptowordPuzzle({ puzzle, onAnswer }) {
  const later = useLater(puzzle?.puzzleId)
  const level = levelOf(puzzle?.difficulty)
  const [row, setRow] = useState(() => (hasQuote(puzzle) ? puzzle : null))
  const [failed, setFailed] = useState(false)
  // Built once per quote and level (an effect would leave the first render without a board).
  const game = useMemo(() => (row ? buildCrypto(row.question, level) : null), [row, level])
  const [mapping, setMapping] = useState(() => (game ? initialMapping(game) : {}))
  const [locked, setLocked] = useState(() => new Set(game?.locked || []))
  const [selected, setSelected] = useState(null)
  const [hearts, setHearts] = useState(CRYPTO_HEARTS)
  const [streak, setStreak] = useState(0)
  const [wrong, setWrong] = useState(false)
  const [hint, setHint] = useState(false)
  const [done, setDone] = useState(null)
  const started = useRef(Date.now())

  useEffect(() => {
    let live = true
    setFailed(false); setDone(null)
    if (hasQuote(puzzle)) setRow(puzzle)
    else {
      setRow(null)
      loadQuote().then((r) => { if (live) { if (r) setRow(r); else setFailed(true) } }).catch(() => live && setFailed(true))
    }
    return () => { live = false }
  }, [puzzle?.puzzleId])

  useEffect(() => {
    if (!game) return
    setMapping(initialMapping(game)); setLocked(new Set(game.locked)); setSelected(null)
    setHearts(CRYPTO_HEARTS); setStreak(0); setWrong(false); setHint(false); setDone(null)
    started.current = Date.now()
  }, [game])

  useEffect(() => { if (!wrong) return undefined; const t = setTimeout(() => setWrong(false), 1000); return () => clearTimeout(t) }, [wrong])

  const finish = (won, score) => {
    setDone({ won, score })
    later(() => onAnswer(won, won ? 'solved' : 'out of hearts'), 1500)
  }

  const place = (letter) => {
    if (done || selected == null || !game) return
    if (letterOfNumber(game, selected) === letter) {
      const next = { ...mapping, [selected]: letter }
      const s = streak + 1
      setMapping(next); setStreak(s); setSelected(null)
      setLocked(stillLocked(game, locked, next))
      if (isSolved(game, next)) {
        const timeSpentSec = Math.round((Date.now() - started.current) / 1000)
        finish(true, unifiedScore({ timeSpentSec, level, complexity: Object.keys(game.numberOf).length, streak: s }))
      }
    } else {
      const left = hearts - 1
      setHearts(left); setStreak(0); setSelected(null); setWrong(true)
      if (left <= 0) finish(false, 0)
    }
  }

  useEffect(() => {
    const onKey = (e) => { if (/^[a-zA-Z]$/.test(e.key) && selected != null) place(e.key.toUpperCase()) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (failed || (row && !game)) return <PuzzleDataProblem puzzleType="crypto" puzzle={puzzle} detail={failed ? 'no crypto quote from the server' : 'quote has too few letters'} />
  if (!game) return <p role="status" className="text-white/70 text-center py-10">Loading the secret message...</p>

  const tappable = selectableNumbers(game, locked)
  const usedLetters = new Set(Object.values(mapping))
  const author = authorOf(row.hint, row.answer)
  return (
    <div className="space-y-4">
      <GameTitle icon={Key} title="Word Crypto">
        <button type="button" onClick={() => setHint((h) => !h)} className="text-yellow-300 hover:text-yellow-200 flex items-center gap-1 text-xs" aria-pressed={hint}><Lightbulb size={14} /> Hint</button>
        <Hearts left={hearts} total={CRYPTO_HEARTS} />
        <ScorePill score={done?.score || 0} />
      </GameTitle>
      {hint && <p className="text-yellow-200/90 text-sm text-center">The message contains: {row.hint || `Quote by ${author}`}</p>}
      {wrong && !done && <EndBanner won={false}><p className="font-semibold">Wrong letter! Try again.</p></EndBanner>}

      <div className="bg-white/5 rounded-xl p-3 flex flex-wrap justify-center gap-x-4 gap-y-3" data-testid="crypto-board">
        {game.words.map((word, wi) => (
          <div key={wi} className="flex gap-1">
            {word.map(({ ch, pos }) => {
              const n = game.numberOf[ch]
              const isLocked = locked.has(pos)
              const shown = isLocked ? null : n ? mapping[n] || '_' : ch
              return (
                <div key={pos} className="flex flex-col items-center w-7 sm:w-8">
                  <span className={`h-7 text-lg font-bold leading-7 ${n && mapping[n] ? 'text-green-300' : 'text-white'}`}>
                    {isLocked ? <Lock size={14} className="text-orange-400 mt-1.5" aria-label="locked" /> : shown}
                  </span>
                  {n && !isLocked ? (
                    <button type="button" disabled={!!done || !tappable.has(n)} onClick={() => setSelected(selected === n ? null : n)} aria-label={`Number ${n}`} aria-pressed={selected === n}
                      className={`w-7 h-7 sm:w-8 sm:h-8 rounded-md text-xs font-bold border ${selected === n ? 'border-green-300 border-2 bg-green-500/30 text-white' : 'border-white/30 bg-white/10 text-white/80'}`}>{n}</button>
                  ) : <span className="w-7 h-7 sm:w-8 sm:h-8" />}
                </div>
              )
            })}
          </div>
        ))}
      </div>

      {done ? (
        <EndBanner won={done.won}>
          <p className="font-bold text-lg">{done.won ? `Solved! +${done.score} points` : 'Game over: all hearts lost'}</p>
          <p className="text-sm mt-1">"{game.text}" - {author}</p>
        </EndBanner>
      ) : (
        <div className="space-y-1.5" role="group" aria-label="Letters">
          <p className="text-white/70 text-sm text-center">{selected != null ? 'Choose a letter.' : 'Select a number first'}</p>
          {ROWS.map((r) => (
            <div key={r} className="flex justify-center gap-1">
              {[...r].map((L) => {
                const used = game.autoReveal ? usedLetters.has(L) : selected != null && mapping[selected] === L
                const ok = selected != null && (!used || game.numberOf[L] === selected)
                return (
                  <button key={L} type="button" onClick={() => place(L)} disabled={!ok}
                    className={`flex-1 max-w-[40px] h-10 rounded-md text-sm font-bold ${used ? 'bg-green-600/70 text-white' : ok ? 'bg-sky-500/80 hover:bg-sky-400 text-white' : 'bg-white/10 text-white/40'}`}>{L}</button>
                )
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
