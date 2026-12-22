// Progressive Reveal ("Guess the blurred image"), the Android game: a blurred picture and the hardest clue; each wrong guess
// (or Next clue) gives an easier clue and a sharper picture. Fewer clues, more points.
import { useEffect, useState } from 'react'
import { Eye, Lightbulb, SkipForward, Check } from 'lucide-react'
import PuzzleTimer from '../PuzzleTimer'
import { PuzzleDataProblem } from '../PuzzleFallback'
import { levelOf, timerString } from './levels.js'
import { blurAt, checkReveal, parseRevealRow, revealScore, wrongMessage } from './revealLogic.js'
import { EndBanner, GameTitle, ScorePill, useLater } from './ui.jsx'

// The rows the phone plays are stored as 'progressiverevelation' (clues + a stored picture with blur steps).
async function loadRow() {
  const { api } = await import('../../../services/api')
  const res = await api.fetchNextPuzzle('progressiverevelation')
  return res?.success ? parseRevealRow(res.puzzleData) : null
}

// Named like the component it replaces, so the renderer registry keeps its name.
export default function ProgressiveRevealPuzzle({ puzzle, onAnswer }) {
  const later = useLater(puzzle?.puzzleId)
  const level = levelOf(puzzle?.difficulty)
  const [row, setRow] = useState(() => parseRevealRow(puzzle))
  const [failed, setFailed] = useState(false)
  const [step, setStep] = useState(1)
  const [input, setInput] = useState('')
  const [hint, setHint] = useState(false)
  const [feedback, setFeedback] = useState(null) // { text, tone }
  const [done, setDone] = useState(null) // { won, score, text }

  useEffect(() => {
    let live = true
    setStep(1); setInput(''); setHint(false); setFeedback(null); setDone(null); setFailed(false)
    const own = parseRevealRow(puzzle)
    if (own) setRow(own)
    else {
      setRow(null)
      loadRow().then((r) => { if (live) { if (r) setRow(r); else setFailed(true) } }).catch(() => live && setFailed(true))
    }
    return () => { live = false }
  }, [puzzle?.puzzleId])

  // After a wrong guess the phone shows its message for 3.5 s, then moves to the next clue.
  useEffect(() => {
    if (!feedback || done || feedback.tone !== 'wrong') return undefined
    const t = setTimeout(() => { setFeedback(null); setStep((s) => s + 1); setInput(''); setHint(false) }, 3500)
    return () => clearTimeout(t)
  }, [feedback, done])

  const finish = (won, score, text) => {
    setDone({ won, score, text })
    later(() => onAnswer(won, input || text, !won && text.startsWith('Answer revealed')), 3000)
  }

  if (failed) return <PuzzleDataProblem puzzleType="progressiverevelation" puzzle={puzzle} detail="no progressive reveal row from the server" />
  if (!row) return <p role="status" className="text-white/70 text-center py-10">Loading the mystery image...</p>

  const lastClue = row.clues.length
  const clue = row.clues[Math.min(step, lastClue) - 1]

  const submit = (e) => {
    e.preventDefault()
    if (done || feedback || !input.trim()) return
    const m = checkReveal(input, row.correctAnswer, level, step)
    if (m.isMatch) {
      const score = revealScore(row, step, m)
      const word = { exact: 'Perfect!', synonym: 'Correct (good alternative)!', partial: 'Close enough!', fuzzy: 'Correct (watch the spelling)!', plural: 'Correct!' }[m.type]
      finish(true, score, `${word} It was ${row.correctAnswer}. You earned ${score} points!`)
    } else if (step < lastClue) {
      setFeedback({ text: wrongMessage(m.confidence), tone: 'wrong' })
    } else {
      finish(false, 0, `The answer was: ${row.correctAnswer}`)
    }
  }
  const nextClue = () => { if (!done && !feedback && step < lastClue) { setStep(step + 1); setInput(''); setHint(false) } }
  const reveal = () => { if (!done) finish(false, 0, `Answer revealed: ${row.correctAnswer}`) }

  const blur = done ? 0 : blurAt(row, step)
  return (
    <div className="space-y-4">
      <PuzzleTimer key={puzzle?.puzzleId} timerStr={timerString(row.timeLimitSec)} onTimeUp={() => !done && finish(false, 0, `Time's up! The answer was: ${row.correctAnswer}`)} paused={!!done} />
      <GameTitle icon={Eye} title={`Progressive Reveal - ${row.category}`}>
        <span className="text-white/60 text-xs">Step {done ? row.totalSteps : step}/{row.totalSteps}</span>
        <ScorePill score={done?.score || 0} />
      </GameTitle>

      <div className="rounded-2xl overflow-hidden bg-black/40 border border-white/10">
        <div className="flex justify-between px-3 py-1.5 text-xs"><span className="text-white font-semibold">Mystery Image</span><span className="text-white/50">{done ? 'Clear' : row.blurLevels.find((b) => b.step === step)?.description || ''}</span></div>
        {row.imageUrl ? (
          <div className="overflow-hidden h-56 sm:h-72 flex items-center justify-center bg-black">
            <img src={row.imageUrl} alt={done ? row.correctAnswer : 'Mystery puzzle image'} className="max-h-full max-w-full object-contain transition-[filter] duration-500" style={{ filter: `blur(${blur}px)` }} data-testid="reveal-image" />
          </div>
        ) : <div className="h-40 flex items-center justify-center text-white/40 text-sm">No picture for this puzzle</div>}
      </div>

      {!done && clue && (
        <div className="bg-white/10 rounded-xl p-3 border border-white/15 space-y-2">
          <div className="flex justify-between text-xs"><span className="text-white/70 font-semibold">Clue {clue.level}</span><span className="text-white/60 uppercase">{clue.difficulty}</span></div>
          <p className="text-white text-base" data-testid="reveal-clue">{clue.text}</p>
          {clue.hint && (hint ? <p className="text-yellow-200/90 text-sm">💡 {clue.hint}</p>
            : <button type="button" onClick={() => setHint(true)} className="text-yellow-300 text-xs flex items-center gap-1"><Lightbulb size={14} /> Show hint</button>)}
        </div>
      )}

      {feedback && !done && <EndBanner won={false}><p className="font-semibold">{feedback.text}</p></EndBanner>}
      {done ? (
        <EndBanner won={done.won}><p className="font-bold text-lg">{done.text}</p></EndBanner>
      ) : (
        <form onSubmit={submit} className="space-y-2">
          <input type="text" value={input} onChange={(e) => setInput(e.target.value)} placeholder="What do you think it is?" disabled={!!feedback}
            className="w-full bg-white/10 border border-white/20 text-white placeholder-white/50 rounded-xl py-3 px-4 focus:outline-none focus:ring-2 focus:ring-purple-400/50" />
          <div className="flex gap-2">
            <button type="submit" disabled={!input.trim() || !!feedback} className="flex-1 flex items-center justify-center gap-2 bg-green-500 hover:bg-green-600 disabled:bg-green-500/40 text-white font-semibold py-3 rounded-xl"><Check size={18} /> Guess</button>
            {step < lastClue && <button type="button" onClick={nextClue} disabled={!!feedback} className="flex items-center gap-1 bg-blue-600/80 hover:bg-blue-600 text-white px-3 rounded-xl text-sm"><SkipForward size={16} /> Next clue</button>}
            <button type="button" onClick={reveal} className="bg-white/10 hover:bg-white/20 text-white/80 px-3 rounded-xl text-sm">Reveal</button>
          </div>
        </form>
      )}
    </div>
  )
}
