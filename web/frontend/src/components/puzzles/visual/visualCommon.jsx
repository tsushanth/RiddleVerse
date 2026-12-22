// Small pieces shared by the picture games.
import { useEffect, useState } from 'react'
import { Timer } from 'lucide-react'
import { useTutorialOpen } from '../../../utils/tutorialPause'
import { formatClock } from './visualLogic.js'

/** Seconds left on a countdown that runs while `running` (and no tutorial is open). Calls onEnd once at zero. */
export function useCountdown(total, running, onEnd) {
  const [left, setLeft] = useState(total)
  const tutorialOpen = useTutorialOpen()
  useEffect(() => { setLeft(total) }, [total])
  useEffect(() => {
    if (!running || tutorialOpen) return undefined
    const id = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000)
    return () => clearInterval(id)
  }, [running, tutorialOpen])
  useEffect(() => {
    if (running && left === 0) onEnd?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left, running])
  return left
}

export function Clock({ seconds }) {
  const low = seconds <= 10
  return (
    <span className={`inline-flex items-center gap-1 font-mono text-sm ${low ? 'text-red-400' : 'text-white/80'}`} aria-label="Time left">
      <Timer size={16} /> {formatClock(seconds)}
    </span>
  )
}

/** Shown when the picture itself does not load: the player can move on instead of waiting. */
export function PictureFailed({ onSkip }) {
  return (
    <div className="text-center py-10 space-y-3">
      <p className="text-white/80">This picture did not load.</p>
      <button type="button" onClick={onSkip} className="bg-white/20 hover:bg-white/30 text-white px-4 py-2 rounded-lg">
        Next picture
      </button>
    </div>
  )
}

export function Summary({ passed, title, lines, onContinue }) {
  return (
    <div className={`rounded-xl p-4 space-y-2 text-center ${passed ? 'bg-green-500/20 border border-green-500/30' : 'bg-red-500/15 border border-red-500/30'}`}>
      <p className={`text-lg font-bold ${passed ? 'text-green-300' : 'text-red-300'}`}>{title}</p>
      {lines.map((l) => <p key={l} className="text-white/80 text-sm">{l}</p>)}
      <button type="button" onClick={onContinue} className="mt-2 bg-purple-500 hover:bg-purple-600 text-white font-semibold px-6 py-2 rounded-xl">
        Continue
      </button>
    </div>
  )
}
