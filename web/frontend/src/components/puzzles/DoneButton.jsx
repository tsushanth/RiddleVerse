import { Check } from 'lucide-react'

// Opt-in primary "Done" control for timed games where the player decides when they are finished.
// Currently used by Word Prefix only. The label is always the word "Done"; `nudge` adds a pulse AND a ring so it never
// relies on colour alone, and motion-safe keeps the pulse off for people who ask for reduced motion.
export default function DoneButton({ onClick, disabled = false, nudge = false, describedBy }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-describedby={describedBy}
      data-testid="done-button"
      data-nudge={nudge ? 'true' : 'false'}
      className={`shrink-0 inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-xl font-bold text-white transition-colors border-2 focus:outline-none focus-visible:ring-4 focus-visible:ring-white ${
        disabled
          ? 'bg-white/10 border-white/10 text-white/40 cursor-not-allowed'
          : nudge
          ? 'bg-purple-500 hover:bg-purple-400 border-yellow-300 ring-4 ring-yellow-300/70 motion-safe:animate-pulse'
          : 'bg-purple-500 hover:bg-purple-400 border-purple-300'
      }`}
    >
      <Check size={18} aria-hidden="true" />
      Done
    </button>
  )
}
