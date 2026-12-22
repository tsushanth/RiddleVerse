/** SVG drawings of the phone's shapes (Symbol Swipe symbols and Color Shape Match shapes), filled with `color`. */
export default function SymbolShape({ shape, color, size = 64, title }) {
  const common = { fill: color }
  let body
  switch (shape) {
    case 'star': body = <polygon {...common} points="50,4 61,37 96,37 68,58 79,92 50,71 21,92 32,58 4,37 39,37" />; break
    case 'circle': body = <circle {...common} cx="50" cy="50" r="44" />; break
    case 'triangle': body = <polygon {...common} points="50,6 94,90 6,90" />; break
    case 'diamond': body = <polygon {...common} points="50,4 94,50 50,96 6,50" />; break
    case 'square': body = <rect {...common} x="10" y="10" width="80" height="80" rx="4" />; break
    case 'heart': body = <path {...common} d="M50 88 C20 66 6 50 6 32 C6 18 17 8 30 8 C39 8 46 13 50 20 C54 13 61 8 70 8 C83 8 94 18 94 32 C94 50 80 66 50 88 Z" />; break
    case 'hexagon': body = <polygon {...common} points="27,8 73,8 96,50 73,92 27,92 4,50" />; break
    case 'cross': body = <polygon {...common} points="36,6 64,6 64,36 94,36 94,64 64,64 64,94 36,94 36,64 6,64 6,36 36,36" />; break
    default: body = <circle {...common} cx="50" cy="50" r="44" />
  }
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      {body}
    </svg>
  )
}
