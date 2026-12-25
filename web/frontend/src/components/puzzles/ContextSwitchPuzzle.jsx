import { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import PuzzleTimer from './PuzzleTimer'
import { parseJsonField } from './puzzleUtils'
import { isCorrectOption, generateContextSwitch } from './contextSwitchLogic.js'

/**
 * Everything of a round below the clock: the "Context Switch" label, the word, the sentence, the question and the lettered
 * answers. Returns siblings (a fragment) so the real screen keeps its spacing. The tutorial's practice board draws this same
 * component, so the two cannot drift apart.
 *   onSelect(opt, i)   an answer was tapped
 *   wrapOption(node, i, opt)   optional: the practice board wraps each answer to light, dim or lock it
 */
export function ContextSwitchBoard({ word, sentence, options, correctAnswer, selected, revealed, onSelect, wrapOption }) {
  return (
    <>
      <p data-part="label" className="text-white/50 text-xs uppercase tracking-widest font-semibold text-center">
        Context Switch
      </p>

      {/* Word highlight */}
      {word && (
        <div data-part="word" className="text-center">
          <span className="inline-block bg-purple-500/30 border border-purple-400/50 rounded-xl px-6 py-2">
            <span className="text-purple-300 font-bold text-2xl">{word}</span>
          </span>
        </div>
      )}

      {/* Sentence */}
      <div data-part="sentence" className="bg-white/10 rounded-xl p-4 border border-white/15 text-center">
        <p className="text-white text-base leading-relaxed italic">"{sentence}"</p>
      </div>

      <p data-part="prompt" className="text-white/40 text-xs text-center">What does the word mean in this context?</p>

      {/* Options */}
      <div data-part="options" className="grid gap-3">
        {options.map((opt, i) => {
          const isCorrectOpt = isCorrectOption(opt, correctAnswer)
          const isSel = opt === selected
          const node = (
            <motion.button
              key={i}
              whileTap={!revealed ? { scale: 0.97 } : {}}
              onClick={() => onSelect(opt, i)}
              disabled={revealed}
              className={`w-full text-left px-4 py-3.5 rounded-xl border-2 transition-all font-medium ${
                revealed && isCorrectOpt
                  ? 'bg-green-500/30 border-green-400 text-green-300'
                  : revealed && isSel && !isCorrectOpt
                  ? 'bg-red-500/30 border-red-400 text-red-300'
                  : revealed
                  ? 'bg-white/5 border-white/10 text-white/40'
                  : 'bg-white/10 border-white/20 text-white hover:bg-white/20'
              }`}
            >
              <span className="inline-flex items-center gap-3">
                <span className="flex-shrink-0 w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center text-sm font-bold text-white/60">
                  {String.fromCharCode(65 + i)}
                </span>
                <span>{opt}</span>
              </span>
            </motion.button>
          )
          return wrapOption ? <div key={i}>{wrapOption(node, i, opt)}</div> : node
        })}
      </div>
    </>
  )
}

export default function ContextSwitchPuzzle({ puzzle, onAnswer }) {
  const [localPuzzle, setLocalPuzzle] = useState(null)
  const p = localPuzzle || puzzle

  const parsed = parseJsonField(p.question)
  const word = parsed?.word || ''
  const sentence = parsed?.sentence || (typeof p.question === 'string' ? p.question : '')
  const correctAnswer = (p.answer || '').toString().trim()
  const options = p.options || []

  const [selected, setSelected] = useState(null)
  const [revealed, setRevealed] = useState(false)

  useEffect(() => {
    if (!puzzle.question && !puzzle.answer) {
      setLocalPuzzle(generateContextSwitch(puzzle.difficulty))
    }
    setSelected(null)
    setRevealed(false)
  }, [puzzle.puzzleId])

  const handleSelect = (opt) => {
    if (revealed) return
    setSelected(opt)
    setRevealed(true)
    const isCorrect = isCorrectOption(opt, correctAnswer)
    setTimeout(() => onAnswer(isCorrect, opt), 1000)
  }

  const handleTimeUp = () => {
    if (!revealed) {
      setRevealed(true)
      onAnswer(false, '')
    }
  }

  return (
    <div className="space-y-5">
      {/* keyed by round: switching to a level with the same time string must still restart the clock */}
      <PuzzleTimer key={p.puzzleId} timerStr={p.timer || '0:20'} onTimeUp={handleTimeUp} paused={revealed} />
      <ContextSwitchBoard
        word={word}
        sentence={sentence}
        options={options}
        correctAnswer={correctAnswer}
        selected={selected}
        revealed={revealed}
        onSelect={handleSelect}
      />
    </div>
  )
}
