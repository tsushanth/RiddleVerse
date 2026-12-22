import { motion } from 'framer-motion'

// All five levels are open to every player (owner decision 2026-12-21). Levels 2-5 used to carry a price that nothing ever
// let a player pay, so every web player stayed on Easy.
export const LEVELS = [
  { level: 1, label: 'Easy', color: 'bg-green-500' },
  { level: 2, label: 'Medium', color: 'bg-yellow-500' },
  { level: 3, label: 'Hard', color: 'bg-orange-500' },
  { level: 4, label: 'Expert', color: 'bg-red-500' },
  { level: 5, label: 'Master', color: 'bg-purple-500' },
]

// compact: one short row with no card or heading (the image puzzle puts it in the page's header line, so its board fits
// on screen).
export default function DifficultySelector({ currentLevel = 1, onSelect, compact = false }) {
  const buttons = LEVELS.map(({ level, label, color }) => {
    const isSelected = level === currentLevel

    return (
      <motion.button
        key={level}
        whileTap={{ scale: 0.95 }}
        onClick={() => onSelect(level)}
        aria-pressed={isSelected}
        className={`relative text-center transition-all ${compact ? 'flex-1 lg:flex-none lg:min-w-[64px] py-1 px-1 lg:px-2 rounded-lg whitespace-nowrap' : 'flex-1 min-w-0 py-2 px-1 rounded-xl'} ${
          isSelected ? `${color} text-white shadow-lg` : 'bg-white/10 hover:bg-white/15 text-white'
        }`}
      >
        <span className={`${compact ? 'text-[11px]' : 'text-xs'} font-semibold`}>{label}</span>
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
