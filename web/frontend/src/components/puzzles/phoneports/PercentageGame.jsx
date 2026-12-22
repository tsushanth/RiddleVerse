// Percentage, the Android game: "P% OF N = ?", whole-number answer on a number pad, one answer per game.
import { useEffect, useRef, useState } from 'react'
import { Percent, Delete, Check } from 'lucide-react'
import PuzzleTimer from '../PuzzleTimer'
import { levelOf, phoneLevel, timerString } from './levels.js'
import { generatePercentage, percentageScore } from './percentageLogic.js'
import { EndBanner, GameTitle, Hearts, ScorePill, useLater } from './ui.jsx'

const used = new Set() // no repeated question in this page session (the phone keeps one per generator)

// Named like the component it replaces, so the renderer registry keeps its name.
export default function PercentagePuzzle({ puzzle, onAnswer }) {
  const later = useLater(puzzle?.puzzleId)
  const level = levelOf(puzzle?.difficulty)
  const cfg = phoneLevel(level)
  const [q, setQ] = useState(() => generatePercentage(level, Math.random, used))
  const [input, setInput] = useState('')
  const [done, setDone] = useState(null) // { correct, score }
  const started = useRef(Date.now())

  useEffect(() => {
    setQ(generatePercentage(level, Math.random, used))
    setInput('')
    setDone(null)
    started.current = Date.now()
  }, [puzzle?.puzzleId, level])

  const finish = (text) => {
    if (done) return
    const guess = parseInt(text, 10)
    const correct = Number.isFinite(guess) && guess === q.answer
    const timeSpentSec = Math.round((Date.now() - started.current) / 1000)
    const score = percentageScore({ correct, answer: q.answer, guess: Number.isFinite(guess) ? guess : 0, percentage: q.percentage, timeSpentSec, level })
    setDone({ correct, score })
    later(() => onAnswer(correct, String(Number.isFinite(guess) ? guess : '')), 900)
  }

  const press = (d) => { if (!done && input.length < 8) setInput((s) => s + d) }

  useEffect(() => {
    const onKey = (e) => {
      if (done) return
      if (/^[0-9]$/.test(e.key)) press(e.key)
      else if (e.key === 'Backspace') setInput((s) => s.slice(0, -1))
      else if (e.key === 'Enter' && input) finish(input)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <div className="space-y-4">
      <PuzzleTimer key={puzzle?.puzzleId} timerStr={timerString(cfg.timeLimit)} onTimeUp={() => finish(input || '0')} paused={!!done} />
      <GameTitle icon={Percent} title="Calculate the percentage">
        <Hearts left={done && !done.correct ? cfg.lives - 1 : cfg.lives} total={cfg.lives} />
        <ScorePill score={done?.score || 0} />
      </GameTitle>

      <div className="bg-white/10 rounded-2xl p-5 border border-white/15 flex items-center justify-center gap-3 sm:gap-5 flex-wrap" data-testid="percentage-problem">
        <span className="w-20 h-20 sm:w-24 sm:h-24 rounded-full bg-gradient-to-br from-amber-400/80 to-orange-600/60 flex items-center justify-center text-white text-xl font-bold">{q.percentage}%</span>
        <span className="text-white text-2xl font-bold">OF</span>
        <span className="text-white text-3xl font-bold">{q.total}</span>
        <span className="text-white text-2xl font-bold">=</span>
        <span className="text-white/60 text-3xl font-bold">?</span>
      </div>
      {level === 1 && <p className="text-yellow-200/80 text-sm text-center">💡 {q.hint}</p>}

      <div className="bg-white/10 border border-white/20 rounded-xl py-3 text-center text-2xl font-bold text-white min-h-[56px]" aria-live="polite" data-testid="percentage-input">
        {input || <span className="text-white/40">Your answer</span>}
      </div>

      {done ? (
        <EndBanner won={done.correct}>
          <p className="font-bold text-lg">{done.correct ? `Correct! +${done.score} points` : `Answer: ${q.answer}`}</p>
        </EndBanner>
      ) : (
        <div className="grid grid-cols-3 gap-2" role="group" aria-label="Number pad">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <button key={d} type="button" onClick={() => press(d)} className="bg-white/10 hover:bg-white/20 text-white text-xl font-bold py-3 rounded-xl">{d}</button>
          ))}
          <button type="button" onClick={() => setInput('')} aria-label="Clear" className="bg-white/10 hover:bg-white/20 text-white py-3 rounded-xl flex items-center justify-center"><Delete size={20} /></button>
          <button type="button" onClick={() => press('0')} className="bg-white/10 hover:bg-white/20 text-white text-xl font-bold py-3 rounded-xl">0</button>
          <button type="button" onClick={() => input && finish(input)} disabled={!input} aria-label="Submit" className="bg-green-500 hover:bg-green-600 disabled:bg-green-500/40 text-white py-3 rounded-xl flex items-center justify-center"><Check size={22} /></button>
        </div>
      )}
    </div>
  )
}
