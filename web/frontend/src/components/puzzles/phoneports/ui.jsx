// Small shared pieces for the phone-game ports: the hearts row, the title line and the end-of-game banner.
import { Heart } from 'lucide-react'

export function Hearts({ left, total }) {
  return (
    <div className="flex items-center gap-0.5" aria-label={`${left} of ${total} hearts left`}>
      {Array.from({ length: total }, (_, i) => (
        <Heart key={i} size={16} className={i < left ? 'text-red-400 fill-red-400' : 'text-white/25'} aria-hidden="true" />
      ))}
    </div>
  )
}

export function GameTitle({ icon: Icon, title, children }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="flex items-center gap-2">
        {Icon && <Icon size={18} className="text-purple-300" aria-hidden="true" />}
        <p className="text-white/60 text-xs uppercase tracking-widest font-semibold">{title}</p>
      </div>
      <div className="flex items-center gap-3">{children}</div>
    </div>
  )
}

export function ScorePill({ score }) {
  return <span className="text-white/80 text-sm font-semibold" data-testid="port-score">Score {score}</span>
}

export function EndBanner({ won, children }) {
  return (
    <div role="status" className={`text-center p-4 rounded-xl ${won ? 'bg-green-500/20 text-green-200' : 'bg-red-500/20 text-red-200'}`}>
      {children}
    </div>
  )
}
