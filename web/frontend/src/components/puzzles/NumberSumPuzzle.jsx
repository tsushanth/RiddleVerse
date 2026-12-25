import { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import { Check, RotateCcw } from 'lucide-react'
import PuzzleTimer from './PuzzleTimer'
import { parseJsonField } from './puzzleUtils'
import { generateNumberSum } from './numberSumLogic.js'

export default function NumberSumPuzzle({ puzzle, onAnswer }) {
  const [localPuzzle, setLocalPuzzle] = useState(null)
  const p = localPuzzle || puzzle

  const parsed = parseJsonField(p.question)
  const answerParsed = parseJsonField(p.answer)

  const numbers = parsed?.numbers || []
  const target = parsed?.target || 0
  const correctNumbers = Array.isArray(answerParsed) ? answerParsed : (answerParsed?.numbers || [])

  const [selected, setSelected] = useState(new Set())
  const [submitted, setSubmitted] = useState(false)
  const [isCorrect, setIsCorrect] = useState(null)

  useEffect(() => {
    if (!puzzle.question && !puzzle.answer) {
      setLocalPuzzle(generateNumberSum(puzzle.difficulty))
    }
    setSelected(new Set())
    setSubmitted(false)
    setIsCorrect(null)
  }, [puzzle.puzzleId])

  const toggleNumber = (index) => {
    if (submitted) return
    setSelected(prev => {
      const next = new Set(prev)
      if (next.has(index)) next.delete(index)
      else next.add(index)
      return next
    })
  }

  const currentSum = [...selected].reduce((sum, i) => sum + numbers[i], 0)

  const handleSubmit = () => {
    if (submitted) return
    setSubmitted(true)
    const correct = currentSum === target
    setIsCorrect(correct)
    const selectedNums = [...selected].map(i => numbers[i]).sort((a, b) => a - b)
    setTimeout(() => onAnswer(correct, selectedNums.join(', ')), 800)
  }

  const handleTimeUp = () => {
    if (!submitted) {
      setSubmitted(true)
      setIsCorrect(false)
      onAnswer(false, 'timeout')
    }
  }

  return (
    <div className="space-y-5">
      {/* keyed by round: switching to a level with the same time string must still restart the clock */}
      <PuzzleTimer key={p.puzzleId} timerStr={p.timer || '1:00'} onTimeUp={handleTimeUp} paused={submitted} />

      <div className="text-center space-y-1">
        <p className="text-white/50 text-xs uppercase tracking-widest font-semibold">Number Sum</p>
        <p className="text-white text-lg font-bold">Find numbers that sum to <span className="text-purple-400">{target}</span></p>
      </div>

      {/* Current sum display */}
      <div className="flex items-center justify-center gap-2">
        <span className="text-white/60 text-sm">Current sum:</span>
        <span className={`text-xl font-bold ${
          currentSum === target ? 'text-green-400' : currentSum > target ? 'text-red-400' : 'text-white'
        }`}>
          {currentSum}
        </span>
        <span className="text-white/40 text-sm">/ {target}</span>
      </div>

      {/* Number grid */}
      <div className="grid grid-cols-3 sm:grid-cols-4 gap-3 justify-center">
        {numbers.map((num, i) => {
          const isSelected = selected.has(i)
          return (
            <motion.button
              key={i}
              whileTap={!submitted ? { scale: 0.9 } : {}}
              onClick={() => toggleNumber(i)}
              disabled={submitted}
              className={`h-14 rounded-xl border-2 font-bold text-xl transition-all ${
                submitted && isSelected && isCorrect
                  ? 'bg-green-500/30 border-green-400 text-green-300'
                  : submitted && isSelected && !isCorrect
                  ? 'bg-red-500/20 border-red-400 text-red-300'
                  : isSelected
                  ? 'bg-purple-500/40 border-purple-400 text-white scale-105'
                  : 'bg-white/10 border-white/20 text-white hover:bg-white/20'
              }`}
            >
              {num}
            </motion.button>
          )
        })}
      </div>

      {p.hint && (
        <p className="text-yellow-300/60 text-xs text-center italic">{p.hint}</p>
      )}

      {!submitted && (
        <div className="flex gap-3">
          <button
            onClick={() => setSelected(new Set())}
            className="flex items-center gap-2 bg-white/10 hover:bg-white/20 text-white/70 px-4 py-2.5 rounded-xl transition-colors text-sm"
          >
            <RotateCcw size={16} />
            Clear
          </button>
          <button
            onClick={handleSubmit}
            disabled={selected.size === 0}
            className="flex-1 flex items-center justify-center gap-2 bg-green-500 hover:bg-green-600 disabled:bg-green-500/50 text-white font-semibold py-2.5 rounded-xl transition-colors text-sm"
          >
            <Check size={18} />
            Check Sum
          </button>
        </div>
      )}

      {submitted && (
        <motion.div
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          className={`text-center p-4 rounded-xl ${
            isCorrect ? 'bg-green-500/20 text-green-300' : 'bg-red-500/20 text-red-300'
          }`}
        >
          <p className="font-bold text-lg">
            {isCorrect ? 'Correct!' : `Target was ${target}. One solution: ${correctNumbers.join(' + ')}`}
          </p>
        </motion.div>
      )}
    </div>
  )
}
