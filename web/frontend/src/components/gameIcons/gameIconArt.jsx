// Hand-drawn "mini board" pictures, one per game type. Each is drawn on a 48x48 grid inside a white rounded board
// (see GameIcon.jsx), with the game's tile colour as its accent `a`, dark ink and at most one or two more colours.
// Whole-unit coordinates keep the lines crisp at 40-48 px and at 2x.

const INK = '#1e293b'
const SOFT = '#cbd5e1' // empty cells, faint lines
const PALE = '#f1f5f9'
const SUN = '#facc15'
const RED = '#ef4444'
const BLUE = '#3b82f6'
const GREEN = '#22c55e'

const T = ({ x, y, s = 8, f = INK, children, ...p }) => (
  <text x={x} y={y} fontSize={s} fill={f} {...p}>{children}</text>
)

// n x m cell lines from (x, y) with cell size c
function Lines({ x, y, n, m = n, c, stroke = SOFT, sw = 1 }) {
  const out = []
  for (let i = 0; i <= n; i++) out.push(<line key={`v${i}`} x1={x + i * c} y1={y} x2={x + i * c} y2={y + m * c} />)
  for (let j = 0; j <= m; j++) out.push(<line key={`h${j}`} x1={x} y1={y + j * c} x2={x + n * c} y2={y + j * c} />)
  return <g stroke={stroke} strokeWidth={sw} strokeLinecap="square">{out}</g>
}

// filled cells: list of [col, row, fill]
const Cells = ({ x, y, c, cells, gap = 1, rx = 1 }) => cells.map(([i, j, f], k) => (
  <rect key={k} x={x + i * c + gap} y={y + j * c + gap} width={c - 2 * gap} height={c - 2 * gap} rx={rx} fill={f} />
))

// letters on a grid: rows of strings
const Letters = ({ x, y, c, rows, s = 6, f = INK }) => rows.flatMap((row, j) => [...row].map((ch, i) => ch === ' ' ? null : (
  <T key={`${i}-${j}`} x={x + i * c + c / 2} y={y + j * c + c / 2} s={s} f={f}>{ch}</T>
)))

const Mountain = ({ x, y, w, h, a, sun = SUN }) => (
  <g>
    <rect x={x} y={y} width={w} height={h} rx={2} fill={PALE} />
    <circle cx={x + w * 0.72} cy={y + h * 0.3} r={Math.max(2, h * 0.14)} fill={sun} />
    <path d={`M${x} ${y + h} L${x + w * 0.35} ${y + h * 0.45} L${x + w * 0.6} ${y + h * 0.75} L${x + w * 0.75} ${y + h * 0.6} L${x + w} ${y + h} Z`} fill={a} />
  </g>
)

const Balloon = ({ cx, cy, r = 6, f, ch, s = 7 }) => (
  <g>
    <path d={`M${cx} ${cy + r} q-1 4 1 8`} stroke={INK} strokeWidth={1} fill="none" />
    <ellipse cx={cx} cy={cy} rx={r} ry={r * 1.15} fill={f} />
    {ch && <T x={cx} y={cy + 0.5} s={s} f="#fff">{ch}</T>}
  </g>
)

const Card = ({ x, y, w = 14, h = 18, f = '#fff', stroke = INK, children }) => (
  <g>
    <rect x={x} y={y} width={w} height={h} rx={2.5} fill={f} stroke={stroke} strokeWidth={1.5} />
    {children}
  </g>
)

const Star = ({ cx, cy, r, f }) => {
  const pts = []
  for (let i = 0; i < 10; i++) {
    const ang = -Math.PI / 2 + (i * Math.PI) / 5
    const rr = i % 2 ? r * 0.45 : r
    pts.push(`${(cx + rr * Math.cos(ang)).toFixed(1)},${(cy + rr * Math.sin(ang)).toFixed(1)}`)
  }
  return <polygon points={pts.join(' ')} fill={f} />
}

const Bubble = ({ x, y, w, h, f }) => (
  <path d={`M${x + 4} ${y} h${w - 8} a4 4 0 0 1 4 4 v${h - 8} a4 4 0 0 1 -4 4 h${-(w - 16)} l-6 5 v-5 h-2 a4 4 0 0 1 -4 -4 v${-(h - 8)} a4 4 0 0 1 4 -4 z`} fill={f} />
)

const hex = (cx, cy, r) => {
  const p = []
  for (let i = 0; i < 6; i++) {
    const ang = Math.PI / 6 + (i * Math.PI) / 3
    p.push(`${(cx + r * Math.cos(ang)).toFixed(1)},${(cy + r * Math.sin(ang)).toFixed(1)}`)
  }
  return p.join(' ')
}

export const ART = {
  // ---------- word ----------
  anagram: (a) => (
    <g>
      {[['T', 8, 20], ['A', 19, 14], ['C', 30, 20]].map(([ch, x, y]) => (
        <g key={ch}><rect x={x} y={y} width={10} height={11} rx={2} fill={a} /><T x={x + 5} y={y + 6} s={8} f="#fff">{ch}</T></g>
      ))}
      <path d="M12 36 q12 7 24 0" fill="none" stroke={INK} strokeWidth={2} strokeLinecap="round" />
      <path d="M33 33 l3.5 3 l-4 2" fill="none" stroke={INK} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </g>
  ),
  letterset: (a) => (
    <g>
      {['R', 'E', 'A', 'T', 'S'].map((ch, i) => (
        <g key={i}><rect x={7 + i * 7} y={10} width={6} height={8} rx={1.5} fill={PALE} stroke={SOFT} /><T x={10 + i * 7} y={14.5} s={5.5}>{ch}</T></g>
      ))}
      {['S', 'E', 'A'].map((ch, i) => (
        <g key={i}><rect x={11 + i * 9} y={26} width={8} height={10} rx={2} fill={a} /><T x={15 + i * 9} y={31.5} s={7} f="#fff">{ch}</T></g>
      ))}
      <rect x={38} y={26} width={3} height={10} rx={1} fill={SOFT} />
    </g>
  ),
  wordsnake: (a) => (
    <g>
      <Lines x={9} y={9} n={3} c={10} />
      <polyline points="14,14 34,14 34,24 14,24 14,34 34,34" fill="none" stroke={a} strokeWidth={6} strokeLinecap="round" strokeLinejoin="round" />
      <Letters x={9} y={9} c={10} rows={['SNA', 'EKA', 'WOR']} s={6} f={INK} />
    </g>
  ),
  wordsearch: (a) => (
    <g>
      <rect x={8.5} y={16.5} width={31} height={7} rx={3.5} fill={a} />
      <Letters x={8} y={8} c={8} rows={['QZRT', 'WORD', 'LMXA', 'PEKS']} s={6} />
      <Letters x={8} y={16} c={8} rows={['WORD']} s={6} f="#fff" />
    </g>
  ),
  wordprefix: (a) => (
    <g>
      <rect x={6} y={17} width={15} height={14} rx={3} fill={a} />
      <T x={13.5} y={24.5} s={8} f="#fff">UN</T>
      {[0, 1, 2].map((i) => <rect key={i} x={23 + i * 7} y={29} width={5} height={2} rx={1} fill={INK} />)}
      <path d="M23 20 h16" stroke={SOFT} strokeWidth={2} strokeLinecap="round" />
    </g>
  ),
  synonyms: (a) => (
    <g>
      <rect x={7} y={11} width={34} height={9} rx={4.5} fill={a} />
      <rect x={7} y={28} width={34} height={9} rx={4.5} fill={a} />
      <rect x={12} y={14.5} width={18} height={2} rx={1} fill="#fff" />
      <rect x={12} y={31.5} width={14} height={2} rx={1} fill="#fff" />
      <path d="M19 23 h10 M19 26 h10" stroke={INK} strokeWidth={2} strokeLinecap="round" />
    </g>
  ),
  antonyms: (a) => (
    <g>
      <rect x={6} y={12} width={16} height={24} rx={4} fill={a} />
      <rect x={26} y={12} width={16} height={24} rx={4} fill={INK} />
      <path d="M14 30 v-12 M10 22 l4 -4 l4 4" fill="none" stroke="#fff" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
      <path d="M34 18 v12 M30 26 l4 4 l4 -4" fill="none" stroke="#fff" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
    </g>
  ),
  crossword: (a) => (
    <g>
      <Cells x={9} y={9} c={6} gap={0} rx={0} cells={[[1, 0, INK], [3, 1, INK], [0, 3, INK], [2, 2, INK], [4, 4, INK], [3, 4, INK]]} />
      <Cells x={9} y={9} c={6} gap={0} rx={0} cells={[[0, 1, a], [1, 1, a], [2, 1, a]]} />
      <Lines x={9} y={9} n={5} c={6} stroke={INK} sw={1} />
      <Letters x={9} y={15} c={6} rows={['CAT']} s={5} f="#fff" />
    </g>
  ),
  sentencetransitions: (a) => (
    <g>
      <rect x={8} y={12} width={32} height={3} rx={1.5} fill={SOFT} />
      <rect x={8} y={21} width={9} height={3} rx={1.5} fill={SOFT} />
      <rect x={18} y={18} width={15} height={9} rx={2.5} fill={a} />
      <rect x={34} y={21} width={6} height={3} rx={1.5} fill={SOFT} />
      <rect x={8} y={31} width={24} height={3} rx={1.5} fill={SOFT} />
      <path d="M21 22.5 h9" stroke="#fff" strokeWidth={2} strokeLinecap="round" />
    </g>
  ),
  crypto: (a) => (
    <g>
      {['K', 'E', 'Y'].map((ch, i) => (
        <g key={i}>
          <rect x={8 + i * 11} y={10} width={10} height={12} rx={2} fill={a} />
          <T x={13 + i * 11} y={16.5} s={8} f="#fff">{ch}</T>
          <rect x={9 + i * 11} y={29} width={8} height={2} rx={1} fill={INK} />
          <T x={13 + i * 11} y={36} s={6}>{['11', '5', '25'][i]}</T>
        </g>
      ))}
    </g>
  ),
  contextswitch: (a) => (
    <g>
      <rect x={14} y={7} width={20} height={9} rx={4.5} fill={INK} />
      <rect x={18} y={10.5} width={12} height={2} rx={1} fill="#fff" />
      <path d="M24 16 v4 M24 20 L13 26 M24 20 L35 26" fill="none" stroke={INK} strokeWidth={1.5} strokeLinecap="round" />
      <rect x={6} y={26} width={15} height={14} rx={3} fill={PALE} stroke={SOFT} />
      <rect x={27} y={26} width={15} height={14} rx={3} fill={a} />
      <path d="M30.5 33 l2.5 2.5 l5 -5" fill="none" stroke="#fff" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </g>
  ),
  connotationwords: (a) => (
    <g>
      <rect x={7} y={10} width={34} height={7} rx={3.5} fill={a} />
      <rect x={7} y={20.5} width={34} height={7} rx={3.5} fill={SOFT} />
      <rect x={7} y={31} width={34} height={7} rx={3.5} fill={INK} />
      <path d="M33 13.5 h5 M35.5 11 v5" stroke="#fff" strokeWidth={1.6} strokeLinecap="round" />
      <path d="M33 34.5 h5" stroke="#fff" strokeWidth={1.6} strokeLinecap="round" />
      <rect x={10} y={12.5} width={14} height={2} rx={1} fill="#fff" />
      <rect x={10} y={23} width={12} height={2} rx={1} fill="#fff" />
      <rect x={10} y={33.5} width={16} height={2} rx={1} fill="#fff" />
    </g>
  ),
  wordguess: (a) => (
    <g>
      <Cells x={6} y={10} c={7.2} gap={0.6} rx={1} cells={[
        [0, 0, SOFT], [1, 0, SUN], [2, 0, SOFT], [3, 0, a], [4, 0, SOFT],
        [0, 1, a], [1, 1, SOFT], [2, 1, SUN], [3, 1, a], [4, 1, SOFT],
        [0, 2, a], [1, 2, a], [2, 2, a], [3, 2, a], [4, 2, a],
      ]} />
      <rect x={6.6} y={32.2} width={34.8} height={6} rx={1} fill="none" stroke={SOFT} />
    </g>
  ),
  wordladder: (a) => (
    <g>
      <path d="M8 8 v32 M40 8 v32" stroke={SOFT} strokeWidth={2} strokeLinecap="round" />
      {['CAT', 'COT', 'DOT'].map((w, j) => (
        <g key={w}>
          {[...w].map((ch, i) => {
            const hit = (j === 1 && i === 1) || (j === 2 && i === 0)
            return (
              <g key={i}>
                <rect x={12 + i * 8.5} y={9 + j * 10.5} width={7.5} height={8.5} rx={1.5} fill={hit ? a : PALE} stroke={hit ? a : SOFT} />
                <T x={15.75 + i * 8.5} y={13.5 + j * 10.5} s={6} f={hit ? '#fff' : INK}>{ch}</T>
              </g>
            )
          })}
        </g>
      ))}
    </g>
  ),
  letterballoons: (a) => (
    <g>
      <Balloon cx={13} cy={17} r={6} f={a} ch="W" />
      <Balloon cx={24} cy={13} r={6} f={INK} ch="O" />
      <Balloon cx={35} cy={17} r={6} f={a} ch="W" />
    </g>
  ),
  wordhive: (a) => (
    <g>
      {[[24, 24], [24, 12.6], [24, 35.4], [14.1, 18.3], [33.9, 18.3], [14.1, 29.7], [33.9, 29.7]].map(([x, y], i) => (
        <polygon key={i} points={hex(x, y, 6)} fill={i === 0 ? a : PALE} stroke={i === 0 ? a : SOFT} />
      ))}
      <T x={24} y={24.5} s={7} f="#fff">E</T>
      <T x={24} y={13} s={5.5}>H</T><T x={14.1} y={18.8} s={5.5}>V</T><T x={33.9} y={18.8} s={5.5}>I</T>
    </g>
  ),
  codecracker: (a) => (
    <g>
      {[0, 1, 2].map((j) => (
        <g key={j}>
          {[0, 1, 2, 3].map((i) => (
            <circle key={i} cx={10 + i * 7} cy={13 + j * 11} r={2.8}
              fill={j === 2 ? [a, INK, a, SOFT][i] : [[SOFT, a, INK, SOFT], [a, SOFT, SOFT, INK]][j]?.[i] ?? SOFT} />
          ))}
          <g>
            {[[0, 0], [1, 0], [0, 1], [1, 1]].map(([u, v], k) => (
              <circle key={k} cx={37 + u * 4} cy={11 + j * 11 + v * 4} r={1.3}
                fill={k < [1, 2, 3][j] ? INK : 'none'} stroke={INK} strokeWidth={0.8} />
            ))}
          </g>
        </g>
      ))}
    </g>
  ),
  linkup: (a) => {
    const rows = [a, '#facc15', '#22c55e', '#a855f7']
    return (
      <g>
        {rows.flatMap((f, j) => [0, 1, 2, 3].map((i) => (
          <rect key={`${i}-${j}`} x={7 + i * 8.6} y={7 + j * 8.6} width={7.4} height={7.4} rx={1.5} fill={f} />
        )))}
      </g>
    )
  },

  // ---------- math & logic ----------
  trivia: (a) => (
    <g>
      <Bubble x={7} y={7} w={34} h={26} f={a} />
      <T x={24} y={20.5} s={18} f="#fff">?</T>
    </g>
  ),
  math: (a) => (
    <g>
      {[['+', 8, 8, a], ['−', 25, 8, INK], ['×', 8, 25, INK], ['÷', 25, 25, a]].map(([ch, x, y, f]) => (
        <g key={ch}><rect x={x} y={y} width={15} height={15} rx={3} fill={f} /><T x={x + 7.5} y={y + 8} s={13} f="#fff">{ch}</T></g>
      ))}
    </g>
  ),
  mathcrossword: (a) => (
    <g>
      <Cells x={6} y={6} c={7.2} gap={0.5} rx={1} cells={[
        [0, 2, PALE], [1, 2, PALE], [2, 2, PALE], [3, 2, PALE], [4, 2, a],
        [2, 0, PALE], [2, 1, PALE], [2, 3, PALE], [2, 4, a],
      ]} />
      {[[0, 2], [1, 2], [2, 2], [3, 2], [2, 0], [2, 1], [2, 3]].map(([i, j]) => (
        <rect key={`${i}${j}`} x={6.5 + i * 7.2} y={6.5 + j * 7.2} width={6.2} height={6.2} rx={1} fill="none" stroke={SOFT} />
      ))}
      <Letters x={6} y={6} c={7.2} rows={['  3  ', '  +  ', '4+2= ', '  =  ', '     ']} s={5.5} />
      <T x={6 + 4 * 7.2 + 3.6} y={6 + 2 * 7.2 + 3.6} s={5.5} f="#fff">6</T>
      <T x={6 + 2 * 7.2 + 3.6} y={6 + 4 * 7.2 + 3.6} s={5.5} f="#fff">5</T>
    </g>
  ),
  mathexpression: (a) => (
    <g>
      <rect x={6} y={10} width={36} height={13} rx={3} fill={PALE} stroke={SOFT} />
      <T x={24} y={17} s={8}>2+3×4</T>
      <T x={13} y={32} s={10}>=</T>
      <rect x={20} y={26} width={18} height={12} rx={3} fill={a} />
      <T x={29} y={32.5} s={8} f="#fff">14</T>
    </g>
  ),
  numbersequence: (a) => (
    <g>
      {['2', '4', '6'].map((n, i) => (
        <g key={n}><circle cx={9 + i * 10} cy={24} r={4.5} fill={PALE} stroke={SOFT} /><T x={9 + i * 10} y={24.5} s={6.5}>{n}</T></g>
      ))}
      <circle cx={39} cy={24} r={5.5} fill={a} />
      <T x={39} y={24.5} s={8} f="#fff">?</T>
      <path d="M10 16 q4 -4 8 0 M20 16 q4 -4 8 0" fill="none" stroke={INK} strokeWidth={1.2} strokeLinecap="round" />
    </g>
  ),
  numbersum: (a) => (
    <g>
      <rect x={30} y={6} width={12} height={9} rx={2} fill={INK} />
      <T x={36} y={10.8} s={6} f="#fff">10</T>
      <Letters x={6} y={14} c={9} rows={['372', '594', '816']} s={7} />
      <circle cx={6 + 4.5} cy={14 + 4.5} r={4.2} fill="none" stroke={a} strokeWidth={2} />
      <circle cx={6 + 13.5} cy={14 + 31.5 - 18} r={4.2} fill="none" stroke={a} strokeWidth={2} />
    </g>
  ),
  mathcomparison: (a) => (
    <g>
      <rect x={6} y={14} width={14} height={20} rx={3} fill={PALE} stroke={SOFT} />
      <rect x={28} y={14} width={14} height={20} rx={3} fill={PALE} stroke={SOFT} />
      <T x={13} y={24.5} s={9}>9</T>
      <T x={35} y={24.5} s={9}>5</T>
      <path d="M21.5 19.5 l5 4.5 l-5 4.5" fill="none" stroke={a} strokeWidth={2.8} strokeLinecap="round" strokeLinejoin="round" />
    </g>
  ),
  mathestimation: (a) => (
    <g>
      <path d="M8 32 a16 16 0 0 1 32 0" fill="none" stroke={SOFT} strokeWidth={5} />
      <path d="M8 32 a16 16 0 0 1 20.5 -15.3" fill="none" stroke={a} strokeWidth={5} />
      <path d="M24 32 L31 19" stroke={INK} strokeWidth={2.5} strokeLinecap="round" />
      <circle cx={24} cy={32} r={3} fill={INK} />
      <T x={24} y={40} s={6}>≈</T>
    </g>
  ),
  percentages: (a) => (
    <g>
      <circle cx={21} cy={25} r={13} fill={SOFT} />
      <path d="M21 25 V12 A13 13 0 0 1 34 25 Z" fill={a} />
      <rect x={30} y={6} width={13} height={11} rx={3} fill={INK} />
      <T x={36.5} y={11.8} s={8} f="#fff">%</T>
    </g>
  ),
  average: (a) => (
    <g>
      {[[8, 18], [16, 10], [24, 24], [32, 14]].map(([x, h], i) => (
        <rect key={i} x={x} y={38 - h} width={6} height={h} rx={1} fill={i % 2 ? INK : SOFT} />
      ))}
      <path d="M6 22 h36" stroke={a} strokeWidth={2.5} strokeDasharray="3 2" />
      <path d="M6 38 h36" stroke={INK} strokeWidth={1.5} />
    </g>
  ),
  division: (a) => (
    <g>
      {[0, 1, 2].map((g) => (
        <g key={g}>
          <rect x={6 + g * 12.5} y={20} width={11} height={18} rx={3} fill="none" stroke={SOFT} strokeWidth={1.5} />
          <circle cx={11.5 + g * 12.5} cy={25} r={2.6} fill={a} />
          <circle cx={11.5 + g * 12.5} cy={32.5} r={2.6} fill={a} />
        </g>
      ))}
      <T x={24} y={12} s={12}>÷</T>
    </g>
  ),
  subtraction: (a) => (
    <g>
      {[0, 1, 2, 3, 4].map((i) => (
        <rect key={i} x={6 + i * 7.6} y={20} width={6} height={10} rx={1.5} fill={i > 2 ? SOFT : a} />
      ))}
      <path d="M29.5 18 l5 14 M37 18 l5 14" stroke={INK} strokeWidth={1.8} strokeLinecap="round" />
      <path d="M17 11 h14" stroke={INK} strokeWidth={3} strokeLinecap="round" />
    </g>
  ),
  discounts: (a) => (
    <g>
      <path d="M10 10 h15 l15 15 l-14 14 l-16 -16 z" fill={a} strokeLinejoin="round" />
      <circle cx={16} cy={16} r={2.5} fill="#fff" />
      <T x={26} y={26.5} s={8} f="#fff" transform="rotate(45 26 26)">$9</T>
      <path d="M20 33 L34 19" stroke={INK} strokeWidth={2.2} strokeLinecap="round" />
    </g>
  ),
  mathtipping: (a) => (
    <g>
      <path d="M12 6 h24 v34 l-4 -3 l-4 3 l-4 -3 l-4 3 l-4 -3 l-4 3 z" fill={PALE} stroke={SOFT} />
      <rect x={16} y={11} width={16} height={2} rx={1} fill={SOFT} />
      <rect x={16} y={16} width={12} height={2} rx={1} fill={SOFT} />
      <rect x={15} y={22} width={18} height={7} rx={2} fill={a} />
      <T x={24} y={25.8} s={5.5} f="#fff">+15%</T>
      <rect x={16} y={32} width={16} height={2} rx={1} fill={INK} />
    </g>
  ),
  purchasing: (a) => (
    <g>
      <rect x={6} y={12} width={36} height={24} rx={4} fill={a} />
      <rect x={6} y={17} width={36} height={5} fill={INK} />
      <rect x={10} y={27} width={10} height={5} rx={1.5} fill={SUN} />
      <rect x={25} y={29} width={13} height={2} rx={1} fill="#fff" />
    </g>
  ),
  conversion: (a) => (
    <g>
      <rect x={6} y={9} width={36} height={11} rx={2} fill={SUN} />
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
        <path key={i} d={`M${10 + i * 4} 9 v${i % 2 ? 3 : 6}`} stroke={INK} strokeWidth={1} />
      ))}
      <path d="M10 29 h28 M33 25 l5 4 l-5 4" fill="none" stroke={a} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
      <path d="M38 37 h-28 M15 33 l-5 4 l5 4" fill="none" stroke={INK} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
    </g>
  ),
  dualcard: (a) => (
    <g>
      <Card x={6} y={10} w={16} h={24} f={a} stroke={a}><T x={14} y={22.5} s={11} f="#fff">7</T></Card>
      <Card x={26} y={14} w={16} h={24} f="#fff" stroke={INK}><T x={34} y={26.5} s={11}>4</T></Card>
    </g>
  ),

  // ---------- grid logic ----------
  sudoku: (a) => (
    <g>
      <Lines x={9} y={9} n={3} c={10} stroke={SOFT} />
      <rect x={9} y={9} width={30} height={30} fill="none" stroke={INK} strokeWidth={2} rx={1} />
      <T x={14} y={14.5} s={7}>5</T>
      <T x={24} y={24.5} s={7} f={a}>3</T>
      <T x={34} y={14.5} s={7}>8</T>
      <T x={14} y={34.5} s={7} f={a}>1</T>
      <T x={34} y={34.5} s={7}>7</T>
    </g>
  ),
  binarygrid: (a) => (
    <g>
      <Lines x={8} y={8} n={4} c={8} />
      {['1010', '0101', '1001', '0110'].flatMap((row, j) => [...row].map((v, i) => (
        <circle key={`${i}${j}`} cx={12 + i * 8} cy={12 + j * 8} r={2.6} fill={v === '1' ? a : '#fff'} stroke={v === '1' ? a : INK} strokeWidth={1.3} />
      )))}
    </g>
  ),
  cagemath: (a) => (
    <g>
      <Lines x={9} y={9} n={3} c={10} />
      <rect x={10} y={10} width={18} height={8} rx={1.5} fill="none" stroke={a} strokeWidth={2} />
      <rect x={30} y={10} width={8} height={18} rx={1.5} fill="none" stroke={INK} strokeWidth={2} />
      <rect x={10} y={20} width={18} height={18} rx={1.5} fill="none" stroke={INK} strokeWidth={2} />
      <rect x={30} y={30} width={8} height={8} rx={1.5} fill={a} />
      <T x={19} y={14} s={6} f={a}>5+</T>
      <T x={19} y={29} s={7}>12×</T>
      <T x={34} y={34.5} s={6} f="#fff">2</T>
    </g>
  ),
  signgrid: (a) => (
    <g>
      {[0, 1, 2].flatMap((j) => [0, 1, 2].map((i) => (
        <rect key={`${i}${j}`} x={7 + i * 13} y={7 + j * 13} width={8} height={8} rx={1.5} fill={PALE} stroke={SOFT} />
      )))}
      <T x={11} y={11.5} s={5.5}>1</T>
      <T x={37} y={37.5} s={5.5}>3</T>
      <path d="M19 9.5 l2 1.5 l-2 1.5 M34 22.5 l-2 1.5 l2 1.5 M21 35.5 l-2 1.5 l2 1.5" fill="none" stroke={a} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
      <path d="M9.5 21 l1.5 -2 l1.5 2 M35.5 18 l1.5 2 l1.5 -2 M22.5 32 l1.5 2 l1.5 -2" fill="none" stroke={INK} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
    </g>
  ),

  // ---------- memory & focus ----------
  memorystory: (a) => (
    <g>
      <path d="M24 13 C19 9 12 9 7 11 V37 C12 35 19 35 24 39 Z" fill={a} />
      <path d="M24 13 C29 9 36 9 41 11 V37 C36 35 29 35 24 39 Z" fill={PALE} stroke={SOFT} />
      {[17, 22, 27, 32].map((y) => <path key={y} d={`M28 ${y} h9`} stroke={SOFT} strokeWidth={1.5} strokeLinecap="round" />)}
      {[17, 22, 27].map((y) => <path key={y} d={`M11 ${y} h9`} stroke="#fff" strokeWidth={1.5} strokeLinecap="round" />)}
    </g>
  ),
  memoryretention: (a) => (
    <g>
      <rect x={14} y={6} width={20} height={9} rx={2.5} fill={a} />
      <rect x={18} y={9.5} width={12} height={2} rx={1} fill="#fff" />
      <path d="M24 16 v5 M21 18.5 l3 3 l3 -3" fill="none" stroke={INK} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
      <path d="M6 26 h6 l2 -2 h6 v16 h-14 z" fill={a} />
      <path d="M28 26 h6 l2 -2 h6 v16 h-14 z" fill={INK} />
      <rect x={9} y={30} width={8} height={2} rx={1} fill="#fff" />
      <rect x={31} y={30} width={8} height={2} rx={1} fill="#fff" />
    </g>
  ),
  memorypreviouspair: (a) => (
    <g>
      <Card x={7} y={8} w={17} h={23} f={PALE} stroke={SOFT}><T x={15.5} y={20} s={11} f={SOFT}>4</T></Card>
      <Card x={22} y={16} w={18} h={24} f={a} stroke={a}><T x={31} y={28.5} s={12} f="#fff">4</T></Card>
      <path d="M24 12 q8 -5 12 2 M24 12 l3 -2 M24 12 l2.5 2.5" fill="none" stroke={INK} strokeWidth={1.6} strokeLinecap="round" />
    </g>
  ),
  imagevortex: (a) => (
    <g>
      <path d="M24 24 m-3 0 a3 3 0 1 1 6 0 a7 7 0 1 1 -14 0 a11 11 0 1 1 22 0 a15 15 0 1 1 -30 0" fill="none" stroke={SOFT} strokeWidth={1.8} />
      <rect x={18} y={18} width={12} height={12} rx={2} fill={INK} />
      <path d="M18 30 l5 -6 l3 3 l4 -4 v7 z" fill={a} />
      <circle cx={26.5} cy={21.5} r={1.5} fill={SUN} />
    </g>
  ),
  pinballdeflector: (a) => (
    <g>
      <Lines x={9} y={9} n={3} c={10} />
      <path d="M12 22 L16 18 M32 32 L36 28 M32 12 L36 16" stroke={INK} strokeWidth={2.2} strokeLinecap="round" />
      <path d="M4 24 H14 V14 H34 V34 H44" fill="none" stroke={a} strokeWidth={1.8} strokeDasharray="2.5 2" />
      <circle cx={7} cy={24} r={3} fill={a} />
    </g>
  ),
  colormatching: (a) => (
    <g>
      <polygon points="24,9 39,36 9,36" fill={BLUE} />
      <rect x={10} y={19} width={28} height={11} rx={3} fill="#fff" />
      <T x={24} y={25} s={9} f={a}>RED</T>
    </g>
  ),
  memorysequencing: (a) => (
    <g>
      {[[6, 28, '1', SOFT], [18, 20, '2', INK], [30, 12, '3', a]].map(([x, y, n, f]) => (
        <g key={n}><rect x={x} y={y} width={12} height={10} rx={2.5} fill={f} /><T x={x + 6} y={y + 5.5} s={7} f={f === SOFT ? INK : '#fff'}>{n}</T></g>
      ))}
      <path d="M12 26 q0 -4 5 -4 M24 18 q0 -4 5 -4" fill="none" stroke={INK} strokeWidth={1.5} strokeLinecap="round" />
    </g>
  ),
  memoryprevioussingle: (a) => (
    <g>
      {[['A', a], ['B', SOFT], ['A', a]].map(([ch, f], i) => (
        <g key={i}><rect x={6 + i * 13} y={22} width={10} height={14} rx={2} fill={f} /><T x={11 + i * 13} y={29.5} s={8} f={f === SOFT ? INK : '#fff'}>{ch}</T></g>
      ))}
      <path d="M37 20 C35 9 13 9 11 20" fill="none" stroke={INK} strokeWidth={1.6} strokeLinecap="round" />
      <path d="M8.5 16.5 L11 20 L14 17" fill="none" stroke={INK} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
    </g>
  ),
  uniqueobject: (a) => (
    <g>
      {[0, 1, 2].flatMap((j) => [0, 1, 2].map((i) => (i === 2 && j === 1 ? null : (
        <circle key={`${i}${j}`} cx={12 + i * 12} cy={12 + j * 12} r={4} fill={SOFT} />
      ))))}
      <Star cx={36} cy={24} r={6} f={a} />
    </g>
  ),
  colortextmatching: (a) => (
    <g>
      <rect x={6} y={8} width={36} height={14} rx={3} fill={PALE} />
      <T x={24} y={15.5} s={9} f={BLUE}>RED</T>
      <rect x={6} y={26} width={36} height={14} rx={3} fill={PALE} />
      <T x={24} y={33.5} s={9} f={a}>BLUE</T>
    </g>
  ),

  // ---------- visual & spatial ----------
  imagepuzzle: (a) => (
    <g>
      <Mountain x={6} y={6} w={30} h={30} a={a} />
      <path d="M21 6 V36 M6 21 H36" stroke="#fff" strokeWidth={2} />
      <rect x={22} y={22} width={14} height={14} fill="#fff" />
      <rect x={22.5} y={22.5} width={13} height={13} rx={1} fill="none" stroke={SOFT} strokeDasharray="2 1.5" />
      <g transform="rotate(12 35 35)">
        <rect x={28} y={28} width={14} height={14} rx={1.5} fill={a} stroke={INK} strokeWidth={1.5} />
      </g>
    </g>
  ),
  colorshapematching: (a) => (
    <g>
      <rect x={7} y={7} width={15} height={15} rx={3} fill="#fff" stroke={INK} strokeWidth={1.5} />
      <Star cx={14.5} cy={14.8} r={5} f={SUN} />
      <rect x={26} y={7} width={15} height={15} rx={3} fill={a} />
      <rect x={7} y={26} width={15} height={15} rx={3} fill={a} />
      <rect x={26} y={26} width={15} height={15} rx={3} fill="#fff" stroke={INK} strokeWidth={1.5} />
      <Star cx={33.5} cy={33.8} r={5} f={SUN} />
      <circle cx={33.5} cy={14.5} r={2} fill="#fff" opacity={0.6} />
      <circle cx={14.5} cy={33.5} r={2} fill="#fff" opacity={0.6} />
    </g>
  ),
  memorysquares: (a) => (
    <g>
      <Cells x={8} y={8} c={8} gap={0.8} rx={1.5} cells={[
        [0, 0, SOFT], [1, 0, a], [2, 0, SOFT], [3, 0, SOFT],
        [0, 1, SOFT], [1, 1, SOFT], [2, 1, a], [3, 1, SOFT],
        [0, 2, a], [1, 2, SOFT], [2, 2, SOFT], [3, 2, a],
        [0, 3, SOFT], [1, 3, SOFT], [2, 3, a], [3, 3, SOFT],
      ]} />
    </g>
  ),
  triangledotmemory: (a) => (
    <g>
      <polygon points="24,8 41,38 7,38" fill={PALE} stroke={INK} strokeWidth={1.5} strokeLinejoin="round" />
      {[[24, 16, 1], [19, 25, 0], [29, 25, 1], [14, 33, 0], [24, 33, 0], [34, 33, 1]].map(([x, y, on], i) => (
        <circle key={i} cx={x} cy={y} r={2.6} fill={on ? a : SOFT} />
      ))}
    </g>
  ),
  symmetry: (a) => (
    <g>
      <path d="M24 9 L13 14 L10 25 L17 37 L24 37 Z" fill={a} />
      <path d="M24 9 L35 14 L38 25 L31 37 L24 37 Z" fill="none" stroke={INK} strokeWidth={1.5} strokeLinejoin="round" strokeDasharray="2.5 1.5" />
      <path d="M24 5 V43" stroke={INK} strokeWidth={1.5} />
    </g>
  ),
  realorai: (a) => (
    <g>
      <Mountain x={6} y={10} w={28} h={28} a={INK} />
      <Star cx={36} cy={14} r={8} f={a} />
      <Star cx={40} cy={30} r={4} f={a} />
    </g>
  ),
  progressiverevelation: (a) => (
    <g>
      <Mountain x={7} y={7} w={34} h={34} a={a} />
      <Cells x={7} y={7} c={8.5} gap={0} rx={0} cells={[
        [0, 0, SOFT], [1, 0, INK], [3, 0, SOFT], [2, 1, SOFT], [0, 2, INK], [3, 2, SOFT], [1, 3, SOFT], [3, 3, INK], [0, 1, '#94a3b8'], [2, 3, '#94a3b8'],
      ]} />
    </g>
  ),
  find_object: (a) => (
    <g>
      <rect x={8} y={30} width={6} height={6} rx={1} fill={SOFT} />
      <circle cx={38} cy={10} r={3} fill={SOFT} />
      <polygon points="9,8 14,16 4,16" fill={SOFT} transform="translate(2 0)" />
      <circle cx={21} cy={21} r={11} fill="#fff" stroke={INK} strokeWidth={3} />
      <Star cx={21} cy={21.5} r={6} f={a} />
      <path d="M29 29 L39 39" stroke={INK} strokeWidth={5} strokeLinecap="round" />
    </g>
  ),
  waldopuzzle: (a) => (
    <g>
      {[[10, 11], [19, 9], [36, 12], [9, 24], [16, 36], [27, 38], [38, 36], [40, 24], [27, 13]].map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={3.2} fill={SOFT} />
      ))}
      <circle cx={24} cy={25} r={9} fill="none" stroke={INK} strokeWidth={2} strokeDasharray="3 2" />
      <circle cx={24} cy={22} r={3} fill={a} />
      <rect x={20.5} y={25.5} width={7} height={6} rx={2} fill={a} />
      <path d="M20.5 28 h7" stroke="#fff" strokeWidth={1.4} />
    </g>
  ),
  find_differences: (a) => (
    <g>
      <rect x={5} y={11} width={18} height={26} rx={2} fill={PALE} stroke={SOFT} />
      <rect x={25} y={11} width={18} height={26} rx={2} fill={PALE} stroke={SOFT} />
      <circle cx={14} cy={19} r={3.5} fill={INK} />
      <circle cx={34} cy={19} r={3.5} fill={INK} />
      <rect x={9} y={27} width={9} height={6} rx={1} fill={INK} />
      <circle cx={34} cy={30} r={6} fill="none" stroke={a} strokeWidth={2.2} />
    </g>
  ),
  imagequestion: (a) => (
    <g>
      <Mountain x={6} y={12} w={28} h={28} a={INK} />
      <circle cx={34} cy={14} r={9} fill={a} />
      <T x={34} y={14.5} s={12} f="#fff">?</T>
    </g>
  ),
  imagematch: (a) => (
    <g>
      <Mountain x={6} y={12} w={17} h={24} a={a} />
      <rect x={28} y={13} width={14} height={4} rx={2} fill={SOFT} />
      <rect x={28} y={22} width={14} height={4} rx={2} fill={INK} />
      <rect x={28} y={31} width={14} height={4} rx={2} fill={SOFT} />
      <path d="M23 24 h5" stroke={INK} strokeWidth={2} strokeLinecap="round" />
    </g>
  ),
  symbolswipe: (a) => (
    <g>
      <rect x={4} y={14} width={8} height={20} rx={2} fill={SOFT} />
      <rect x={36} y={14} width={8} height={20} rx={2} fill={INK} />
      <circle cx={24} cy={24} r={7} fill={a} />
      <Star cx={24} cy={24.5} r={4} f="#fff" />
      <path d="M15 24 h-1 M33 24 h1 M16 21 l-3 3 l3 3 M32 21 l3 3 l-3 3" fill="none" stroke={INK} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
    </g>
  ),
  musicidentification: (a) => (
    <g>
      <path d="M16 32 V12 l16 -4 V28" fill="none" stroke={INK} strokeWidth={2.5} strokeLinejoin="round" />
      <ellipse cx={12.5} cy={32.5} rx={4.5} ry={3.5} fill={a} />
      <ellipse cx={28.5} cy={28.5} rx={4.5} ry={3.5} fill={a} />
      <path d="M36 36 a5 5 0 0 0 0 -7 M39 39 a9 9 0 0 0 0 -13" fill="none" stroke={a} strokeWidth={1.8} strokeLinecap="round" />
    </g>
  ),

  // ---------- spatial & path logic ----------
  pixellogic: (a) => (
    <g>
      <Letters x={15} y={5} c={7} rows={['1311']} s={5} />
      <Letters x={7} y={13} c={7} rows={['2', '1', '3', '1']} s={5} />
      <Lines x={15} y={13} n={4} c={7} />
      <Cells x={15} y={13} c={7} gap={0.6} rx={0.8} cells={[
        [0, 0, a], [1, 0, a], [1, 1, a], [0, 2, a], [1, 2, a], [2, 2, a], [1, 3, a],
      ]} />
    </g>
  ),
  tubetint: (a) => {
    const tube = (x, cols) => (
      <g key={x}>
        {cols.map((f, i) => <rect key={i} x={x} y={33 - i * 7} width={8} height={7} fill={f} />)}
        <path d={`M${x} 8 V36 a4 4 0 0 0 8 0 V8`} fill="none" stroke={INK} strokeWidth={1.6} />
      </g>
    )
    return (
      <g>
        <rect x={7} y={33} width={8} height={7} rx={4} fill={a} />
        {tube(7, [a, a, a])}
        <rect x={20} y={33} width={8} height={7} rx={4} fill={SUN} />
        {tube(20, [SUN, a, '#a855f7'])}
        <rect x={33} y={33} width={8} height={7} rx={4} fill="#a855f7" />
        {tube(33, ['#a855f7', SUN])}
      </g>
    )
  },
  piecepack: (a) => (
    <g>
      <Cells x={8} y={8} c={8} gap={0.5} rx={1} cells={[[1, 0, a], [1, 1, a], [1, 2, a], [2, 2, a]]} />
      <Cells x={8} y={8} c={8} gap={0.5} rx={1} cells={[[0, 3, INK], [3, 3, INK], [0, 2, INK], [3, 2, SOFT]]} />
      <path d="M32 9 v8 M29.5 14.5 l2.5 2.5 l2.5 -2.5" fill="none" stroke={INK} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" opacity={0.6} />
    </g>
  ),
  crateshift: (a) => (
    <g>
      <rect x={6} y={15} width={18} height={18} rx={2} fill={a} />
      <path d="M6 15 L24 33 M24 15 L6 33" stroke="#fff" strokeWidth={2} />
      <rect x={6} y={15} width={18} height={18} rx={2} fill="none" stroke={INK} strokeWidth={1.5} />
      <circle cx={36} cy={24} r={6} fill="none" stroke={INK} strokeWidth={1.8} strokeDasharray="2.5 2" />
      <circle cx={36} cy={24} r={2} fill={INK} />
      <path d="M26.5 24 h2" stroke={INK} strokeWidth={1.8} strokeLinecap="round" />
    </g>
  ),
  conduit: (a) => (
    <g>
      <path d="M5 13 H17 V35 H31 V15" fill="none" stroke={INK} strokeWidth={6} strokeLinejoin="round" />
      <path d="M5 13 H17 V35 H31 V15" fill="none" stroke={a} strokeWidth={3} strokeLinejoin="round" />
      <circle cx={34} cy={12} r={6} fill={SUN} stroke={INK} strokeWidth={1.5} />
      <path d="M41 7 l2 -2 M42 13 h2" stroke={INK} strokeWidth={1.5} strokeLinecap="round" />
    </g>
  ),
  trail: (a) => (
    <g>
      {[0, 1, 2, 3].flatMap((j) => [0, 1, 2, 3].map((i) => <circle key={`${i}${j}`} cx={12 + i * 8} cy={12 + j * 8} r={1.2} fill={SOFT} />))}
      <polyline points="12,12 12,36 20,36 20,20 28,20 28,36 36,36 36,12 20,12" fill="none" stroke={a} strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={12} cy={12} r={3.5} fill={INK} />
    </g>
  ),
  crowns: (a) => (
    <g>
      <Cells x={8} y={8} c={8} gap={0} rx={0} cells={[
        [0, 0, a], [1, 0, a], [2, 0, SUN], [3, 0, SUN],
        [0, 1, a], [1, 1, PALE], [2, 1, PALE], [3, 1, SUN],
        [0, 2, '#93c5fd'], [1, 2, PALE], [2, 2, PALE], [3, 2, SUN],
        [0, 3, '#93c5fd'], [1, 3, '#93c5fd'], [2, 3, PALE], [3, 3, PALE],
      ]} />
      <Lines x={8} y={8} n={4} c={8} stroke="#fff" />
      <path d="M26 31 l1 -4 l1.8 2 l1.2 -3 l1.2 3 l1.8 -2 l1 4 z" fill={INK} />
      <path d="M10 15 l1 -4 l1.8 2 l1.2 -3 l1.2 3 l1.8 -2 l1 4 z" fill={INK} />
    </g>
  ),

  // ---------- classic (Logic) ----------
  tilemerge: (a) => (
    <g>
      {[[7, 7, '2', SOFT, INK], [25, 7, '2', SOFT, INK], [7, 25, '4', a, '#fff'], [25, 25, '8', INK, '#fff']].map(([x, y, n, f, tf], i) => (
        <g key={i}><rect x={x} y={y} width={16} height={16} rx={3} fill={f} /><T x={x + 8} y={y + 8.5} s={10} f={tf}>{n}</T></g>
      ))}
    </g>
  ),
  slidetiles: (a) => (
    <g>
      {[1, 2, 3, 4, 5, 6, 7, 8].map((n, k) => {
        const i = k % 3
        const j = Math.floor(k / 3)
        return (
          <g key={n}><rect x={7 + i * 11.5} y={7 + j * 11.5} width={10.5} height={10.5} rx={2} fill={n === 8 ? a : PALE} stroke={n === 8 ? a : SOFT} />
            <T x={12.25 + i * 11.5} y={12.75 + j * 11.5} s={6.5} f={n === 8 ? '#fff' : INK}>{n}</T></g>
        )
      })}
      <path d="M33 36 h4 M35 34 l2 2 l-2 2" fill="none" stroke={INK} strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" />
    </g>
  ),
  lightflip: (a) => (
    <g>
      {[0, 1, 2].flatMap((j) => [0, 1, 2].map((i) => {
        const on = [1, 3, 4, 5, 7].includes(j * 3 + i)
        return <circle key={`${i}${j}`} cx={12 + i * 12} cy={12 + j * 12} r={5} fill={on ? SUN : INK} stroke={on ? a : INK} strokeWidth={1.5} />
      }))}
    </g>
  ),
  safesweep: (a) => (
    <g>
      <Cells x={8} y={8} c={8} gap={0.5} rx={1} cells={[
        [0, 0, '#94a3b8'], [1, 0, '#94a3b8'], [2, 0, PALE], [3, 0, PALE],
        [0, 1, '#94a3b8'], [1, 1, PALE], [2, 1, PALE], [3, 1, PALE],
        [0, 2, PALE], [1, 2, PALE], [2, 2, '#94a3b8'], [3, 2, '#94a3b8'],
        [0, 3, PALE], [1, 3, '#94a3b8'], [2, 3, '#94a3b8'], [3, 3, '#94a3b8'],
      ]} />
      <T x={28} y={12.5} s={5.5} f={BLUE}>1</T>
      <T x={20} y={20.5} s={5.5} f={BLUE}>1</T>
      <T x={12} y={28.5} s={5.5} f={GREEN}>2</T>
      <path d="M33 22 v10" stroke={INK} strokeWidth={1.4} />
      <path d="M33 22 l5 2 l-5 2 z" fill={a} />
    </g>
  ),
  disctower: (a) => (
    <g>
      <path d="M6 38 h36" stroke={INK} strokeWidth={2} strokeLinecap="round" />
      {[11, 24, 37].map((x) => <path key={x} d={`M${x} 14 v24`} stroke={SOFT} strokeWidth={2} strokeLinecap="round" />)}
      <rect x={4} y={31} width={14} height={5} rx={2.5} fill={INK} />
      <rect x={6} y={25} width={10} height={5} rx={2.5} fill={a} />
      <rect x={31} y={31} width={12} height={5} rx={2.5} fill={a} opacity={0.65} />
      <rect x={20} y={31} width={8} height={5} rx={2.5} fill={SUN} />
    </g>
  ),
  flowpuzzle: (a) => (
    <g>
      <Lines x={8} y={8} n={4} c={8} />
      <polyline points="12,12 12,28 28,28" fill="none" stroke={a} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />
      <polyline points="20,12 36,12 36,36 20,36" fill="none" stroke={RED} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />
      {[[12, 12, a], [28, 28, a], [20, 12, RED], [20, 36, RED]].map(([x, y, f], i) => <circle key={i} cx={x} cy={y} r={3.5} fill={f} />)}
    </g>
  ),

  // ---------- geography ----------
  geography_cities: (a) => (
    <g>
      <path d="M7 30 C6 22 12 18 18 20 C22 14 32 13 36 19 C42 20 43 30 37 33 C30 38 13 38 7 30 Z" fill={PALE} stroke={SOFT} />
      <path d="M24 31 C18 23 17 20 17 17 a7 7 0 0 1 14 0 C31 20 30 23 24 31 Z" fill={a} />
      <circle cx={24} cy={17} r={2.6} fill="#fff" />
    </g>
  ),
  geography_countries: (a) => (
    <g>
      <circle cx={24} cy={24} r={16} fill={PALE} stroke={INK} strokeWidth={1.5} />
      <ellipse cx={24} cy={24} rx={7} ry={16} fill="none" stroke={SOFT} strokeWidth={1.2} />
      <path d="M8 24 h32 M11 16 h26 M11 32 h26" stroke={SOFT} strokeWidth={1.2} />
      <path d="M15 14 C19 11 24 13 25 17 C27 21 22 22 22 27 C21 31 16 30 15 25 C13 21 12 17 15 14 Z" fill={a} />
    </g>
  ),

  // ---------- play-only ----------
  riddles: (a) => (
    <g>
      <path d="M24 7 a11 11 0 0 1 7 19.5 V31 H17 V26.5 A11 11 0 0 1 24 7 Z" fill={a} />
      <rect x={17} y={33} width={14} height={3} rx={1.5} fill={INK} />
      <rect x={19} y={38} width={10} height={3} rx={1.5} fill={INK} />
      <T x={24} y={19} s={12} f="#fff">?</T>
    </g>
  ),
}

// Canonical renderer keys and other spellings that reach /puzzle/<type>, mapped to the art above.
export const ALIASES = {
  synonym: 'synonyms', synonymgrouping: 'synonyms',
  antonym: 'antonyms', antonymballoon: 'antonyms',
  cryptoword: 'crypto',
  jumble: 'anagram',
  multiplechoice: 'trivia', daily: 'trivia', oddoneout: 'trivia',
  qa: 'riddles', riddle: 'riddles', storypuzzle: 'riddles',
  multimatchmusic: 'musicidentification',
  estimation: 'mathestimation',
  percentage: 'percentages',
  discountprice: 'discounts',
  tipbubble: 'mathtipping',
  subscription: 'purchasing',
  progressivereveal: 'progressiverevelation',
  which_is_real: 'realorai', whichisreal: 'realorai',
  wordconnotation: 'connotationwords',
  geographycities: 'geography_cities', geographycountries: 'geography_countries',
  waldo: 'imagepuzzle', // PuzzleRenderer sends waldo to the image puzzle
}
