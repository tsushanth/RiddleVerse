import { motion } from 'framer-motion'
import { Lock } from 'lucide-react'

const LEVELS = [
  { level: 1, label: 'Easy', color: 'bg-green-500', textColor: 'text-green-400', cost: 0 },
  { level: 2, label: 'Medium', color: 'bg-yellow-500', textColor: 'text-yellow-400', cost: 5 },
  { level: 3, label: 'Hard', color: 'bg-orange-500', textColor: 'text-orange-400', cost: 10 },
  { level: 4, label: 'Expert', color: 'bg-red-500', textColor: 'text-red-400', cost: 20 },
  { level: 5, label: 'Master', color: 'bg-purple-500', textColor: 'text-purple-400', cost: 50 },
]

// compact: one short row with no card or heading (the image puzzle puts it in the page's header line, so its board fits
// on screen). Locked levels show a lock and their coin cost at full contrast in both layouts.
export default function DifficultySelector({ currentLevel = 1, onSelect, unlockedLevels = 1, compact = false }) {
  const buttons = LEVELS.map(({ level, label, color, cost }) => {
    const isUnlocked = level <= unlockedLevels
    const isSelected = level === currentLevel

    return (
      <motion.button
        key={level}
        whileTap={isUnlocked ? { scale: 0.95 } : {}}
        onClick={() => isUnlocked && onSelect(level)}
        aria-disabled={!isUnlocked}
        aria-pressed={isSelected}
        title={isUnlocked ? label : `${label}: unlock for ${cost} coins`}
        className={`relative text-center transition-all ${compact ? 'flex-1 lg:flex-none lg:min-w-[64px] py-1 px-1 lg:px-2 rounded-lg whitespace-nowrap' : 'flex-1 min-w-0 py-2 px-1 rounded-xl'} ${
          isSelected
            ? `${color} text-white shadow-lg`
            : isUnlocked
            ? 'bg-white/10 hover:bg-white/15 text-white'
            : 'bg-black/20 border border-white/10 cursor-not-allowed'
        }`}
      >
        <span className={`${compact ? 'text-[11px]' : 'text-xs'} font-semibold flex items-center justify-center gap-0.5 ${isUnlocked ? '' : 'text-white/75'}`}>
          {!isUnlocked && !compact && <Lock size={10} className="shrink-0 hidden sm:block" aria-hidden="true" />}
          {label}
        </span>

        {/* Coin cost for locked levels (the compact row puts the lock here, the card puts it beside the name) */}
        {!isUnlocked && (
          <span className={`${compact ? 'text-[10px]' : 'text-[11px]'} font-semibold text-yellow-300 whitespace-nowrap flex items-center justify-center gap-0.5 mt-0.5`}>
            {compact && <Lock size={9} className="text-yellow-300 shrink-0" aria-hidden="true" />}
            {cost} coins
          </span>
        )}
      </motion.button>
    )
  })

  if (compact) {
    return (
      <div role="group" aria-label="Difficulty" className="flex gap-1">
        {buttons}
      </div>
    )
  }

  return (
    <div className="glass rounded-2xl p-4">
      <p className="text-white/70 text-sm mb-3">Difficulty</p>
      <div className="flex gap-2">
        {buttons}
      </div>
    </div>
  )
}
