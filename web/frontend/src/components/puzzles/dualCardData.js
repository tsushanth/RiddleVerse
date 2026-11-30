// Dual Card: pure data + generation + unit conversion. No React, no network, no Firestore.
//
// Two variants are generated locally (the server sends neither today, see DualCardPuzzle.jsx):
//
//   HIDDEN  one or more stats on the cards are masked and the question asks about a masked stat.
//   UNITS   both cards show the same quantity in different units / number styles; the player converts.
//
// The old plain variant (every stat visible, "Which is larger?") is still rendered by the component for payloads that
// do not carry `variant`.
//
// ---------------------------------------------------------------------------------------------------------------
// FAIRNESS RULE FOR HIDDEN VALUES (enforced by the generator and re-checked from the rendered strings by the tests)
//
// A hidden-value puzzle exists only if the masked stat can be ranked from information the player has, one of:
//   derived  the masked value is exact arithmetic on stats that stay VISIBLE on the same cards
//            (people per km2 = population / area; protein per 100 kcal = protein / kcal * 100). The answer is computed
//            from the ROUNDED numbers that are printed on the cards, never from hidden precision.
//   clue     a visible stat on the same cards ranks the pair in the SAME order as the masked stat (a real, documented
//            relationship: Kepler's third law for distance -> orbital period; wider -> more massive; more floors ->
//            taller; fatter -> more energy-dense) AND the masked values are clearly apart. Pairs where the clue
//            would point the wrong way (Uranus/Neptune: wider but lighter) are never generated.
//   common   neither of the above, only for settled general knowledge, and then only with a gap of at least 3x.
// In every case: the clue or the inputs are never the masked stat; the two values are not a near tie (ratio
// threshold per difficulty, and the sourced low/high ranges of the two items do not overlap); no disputed or
// fast-changing figure is used for an item unless it is far from the other item; population is labelled approximate.
// Masks never hide an item's name, and the decoy mask (hard) never hides a clue or derivation input.
// After the answer every masked value is shown.
// ---------------------------------------------------------------------------------------------------------------

export const DIFFICULTIES = ['easy', 'medium', 'hard']
// Same timers the component has always used (easy 30 s, medium 20 s, hard 15 s).
export const TIMERS = { easy: '0:30', medium: '0:20', hard: '0:15' }

/** Accepts 'easy' | 'medium' | 'hard' (any case) or the 1 | 2 | 3 level the play page keeps; anything else is medium. */
export function normalizeDifficulty(d) {
  if (typeof d === 'string') {
    const s = d.trim().toLowerCase()
    if (DIFFICULTIES.includes(s)) return s
    if (s === '1') return 'easy'
    if (s === '2') return 'medium'
    if (s === '3') return 'hard'
    return 'medium'
  }
  if (d === 1) return 'easy'
  if (d === 3) return 'hard'
  return 'medium'
}

// ---------------------------------------------------------------------------------------------------------------
// Units. `f` = size of one unit in the kind's SI base (m, m2, kg, m/s, s). Temperature is handled separately.
// Definitions: 1 ft = 0.3048 m, 1 mi = 1609.344 m, 1 lb = 0.45359237 kg, 1 mph = 0.44704 m/s, 1 kn = 1852 m/h,
// 1 sq mi = 1609.344^2 m2, 1 year = 365.25 days (Julian year).
// ---------------------------------------------------------------------------------------------------------------
export const UNITS = {
  m: { kind: 'length', label: 'm', f: 1 },
  km: { kind: 'length', label: 'km', f: 1000 },
  ft: { kind: 'length', label: 'ft', f: 0.3048 },
  mi: { kind: 'length', label: 'mi', f: 1609.344 },
  km2: { kind: 'area', label: 'km²', f: 1e6 },
  sqmi: { kind: 'area', label: 'sq mi', f: 1609.344 * 1609.344 },
  kg: { kind: 'mass', label: 'kg', f: 1 },
  lb: { kind: 'mass', label: 'lb', f: 0.45359237 },
  t: { kind: 'mass', label: 't', f: 1000 },
  e24kg: { kind: 'mass', label: '×10²⁴ kg', f: 1e24 },
  kmh: { kind: 'speed', label: 'km/h', f: 1000 / 3600 },
  mph: { kind: 'speed', label: 'mph', f: 0.44704 },
  ms: { kind: 'speed', label: 'm/s', f: 1 },
  kn: { kind: 'speed', label: 'kn', f: 1852 / 3600 },
  h: { kind: 'time', label: 'hours', f: 3600 },
  d: { kind: 'time', label: 'days', f: 86400 },
  yr: { kind: 'time', label: 'years', f: 365.25 * 86400 },
  C: { kind: 'temp', label: '°C', tight: true },
  F: { kind: 'temp', label: '°F', tight: true },
  K: { kind: 'temp', label: 'K' },
  num: { kind: 'plain', label: '' },
  kcal: { kind: 'plain', label: 'kcal' },
  g: { kind: 'plain', label: 'g' },
  people: { kind: 'count', label: '' },
}

export function convert(value, from, to) {
  const a = UNITS[from]
  const b = UNITS[to]
  if (!a || !b || a.kind !== b.kind) throw new Error(`cannot convert ${from} to ${to}`)
  if (from === to) return value
  if (a.kind === 'temp') {
    const c = from === 'C' ? value : from === 'F' ? ((value - 32) * 5) / 9 : value - 273.15
    return to === 'C' ? c : to === 'F' ? (c * 9) / 5 + 32 : c + 273.15
  }
  return (value * a.f) / b.f
}

// ---------------------------------------------------------------------------------------------------------------
// Number formatting / parsing
// ---------------------------------------------------------------------------------------------------------------
const NBSP = ' '

export function roundSig(x, sig) {
  if (!x || !Number.isFinite(x)) return x
  const d = Math.ceil(Math.log10(Math.abs(x)))
  const m = Math.pow(10, sig - d)
  return Math.round(x * m) / m
}

function group(n, sep) {
  const neg = n < 0
  const [i, f] = String(Math.abs(n)).split('.')
  const g = i.replace(/\B(?=(\d{3})+(?!\d))/g, sep)
  return (neg ? '-' : '') + g + (f ? '.' + f : '')
}

const SCALES = { K: [1e3, 'K', 'thousand'], M: [1e6, 'M', 'million'], B: [1e9, 'B', 'billion'] }

/**
 * form: 'plain' (17,098,246) | 'space' (17 098 246) | 'abbr' (17.1M) | 'words' (17.1 million)
 * scale: optional forced 'K' | 'M' | 'B' for abbr/words (otherwise B from 1e9, M from 1e6, K from 1e5; smaller numbers stay in digits)
 * Returns { text, number } where `number` is the rounded value in `unitId` that the text encodes.
 */
export function formatQuantity(value, unitId, { form = 'plain', scale = null, sig = 3 } = {}) {
  const u = UNITS[unitId]
  const x = roundSig(value, sig)
  let body
  if (form === 'abbr' || form === 'words') {
    let key = scale
    if (!key) key = Math.abs(x) >= 1e9 ? 'B' : Math.abs(x) >= 1e6 ? 'M' : Math.abs(x) >= 1e5 ? 'K' : null
    if (key) {
      const [div, ab, word] = SCALES[key]
      const n = roundSig(x / div, 12)
      body = form === 'abbr' ? `${group(n, ',')}${ab}` : `${group(n, ',')} ${word}`
    } else {
      body = group(x, ',')
    }
  } else {
    body = group(x, form === 'space' ? NBSP : ',')
  }
  const text = u.label ? (u.tight ? body + u.label : `${body} ${u.label}`) : body
  return { text, number: x }
}

const LABELS = Object.entries(UNITS)
  .filter(([, u]) => u.label)
  .map(([id, u]) => [u.label, id])
  .sort((a, b) => b[0].length - a[0].length)

/** Inverse of formatQuantity: "29,032 ft" -> { number: 29032, unit: 'ft' }; "17.1 million km²"; "1 430 million"; "-65°C". */
export function parseQuantity(text, expectedKind) {
  let s = String(text).trim()
  let unit = null
  for (const [label, id] of LABELS) {
    if (!s.endsWith(label)) continue
    if (expectedKind && UNITS[id].kind !== expectedKind) continue
    const rest = s.slice(0, -label.length)
    if (/[A-Za-z]$/.test(rest) && !/(thousand|million|billion|[KMB])$/.test(rest)) continue
    // a trailing "m" is metres only when what precedes is a number, a scale word or a space
    unit = id
    s = rest.trim()
    break
  }
  const m = s.match(/^(-?[\d,  ]*\d(?:\.\d+)?)\s*(thousand|million|billion|K|M|B)?$/)
  if (!m) throw new Error(`cannot parse quantity: ${text}`)
  let n = Number(m[1].replace(/[,  ]/g, ''))
  const sc = m[2]
  if (sc) n *= sc === 'thousand' || sc === 'K' ? 1e3 : sc === 'million' || sc === 'M' ? 1e6 : 1e9
  return { number: n, unit: unit || (expectedKind === 'count' ? 'people' : null) }
}

// ---------------------------------------------------------------------------------------------------------------
// Statistics (labels, native unit, wording)
// ---------------------------------------------------------------------------------------------------------------
export const STATS = {
  area: { label: 'Area', unit: 'km2', sig: 3, form: 'words', units: ['km2', 'sqmi'], more: 'Which has the larger area?', less: 'Which has the smaller area?' },
  pop: { label: 'Population (approx.)', unit: 'people', sig: 3, form: 'words', units: ['people'], more: 'Which has more people?', less: 'Which has fewer people?' },
  density: {
    label: 'People per km²', unit: 'num', sig: 2, derived: ['pop', 'area'], fn: (pop, area) => pop / area,
    more: 'Which is more densely populated?', less: 'Which is less densely populated?',
  },
  mass: { label: 'Typical adult mass', unit: 'kg', sig: 3, units: ['kg', 'lb', 't'], more: 'Which is heavier?', less: 'Which is lighter?' },
  speed: { label: 'Top speed', unit: 'kmh', sig: 3, units: ['kmh', 'mph', 'ms', 'kn'], more: 'Which is faster?', less: 'Which is slower?' },
  diameter: { label: 'Diameter', unit: 'km', sig: 4, form: 'plain', units: ['km', 'mi'], more: 'Which has the larger diameter?', less: 'Which has the smaller diameter?' },
  distance: { label: 'Distance from Sun', unit: 'km', sig: 3, form: 'words', units: ['km', 'mi'], more: 'Which is farther from the Sun?', less: 'Which is closer to the Sun?' },
  period: { label: 'Orbital period', unit: 'd', sig: 4, units: ['d', 'yr', 'h'], more: 'Which takes longer to orbit the Sun?', less: 'Which takes less time to orbit the Sun?' },
  temp: { label: 'Mean temperature', unit: 'C', sig: 3, units: ['C', 'F', 'K'], more: 'Which has the higher mean temperature?', less: 'Which has the lower mean temperature?' },
  pmass: { label: 'Mass', unit: 'e24kg', sig: 3, more: 'Which is more massive?', less: 'Which is less massive?' },
  height: { label: 'Height', unit: 'm', sig: 4, units: ['m', 'ft'], more: 'Which is taller?', less: 'Which is shorter?' },
  length: { label: 'Length', unit: 'km', sig: 3, units: ['km', 'mi'], more: 'Which is longer?', less: 'Which is shorter?' },
  floors: { label: 'Floors', unit: 'num', sig: 3, more: 'Which has more floors?', less: 'Which has fewer floors?' },
  kcal: { label: 'Calories per 100 g', unit: 'kcal', sig: 3, more: 'Which has more calories per 100 g?', less: 'Which has fewer calories per 100 g?' },
  protein: { label: 'Protein per 100 g', unit: 'g', sig: 3, more: 'Which has more protein per 100 g?', less: 'Which has less protein per 100 g?' },
  fat: { label: 'Fat per 100 g', unit: 'g', sig: 3, more: 'Which has more fat per 100 g?', less: 'Which has less fat per 100 g?' },
  protPer100: {
    label: 'Protein per 100 kcal', unit: 'g', sig: 2, derived: ['protein', 'kcal'], fn: (p, k) => (p / k) * 100,
    more: 'Which has more protein per 100 kcal?', less: 'Which has less protein per 100 kcal?',
  },
}

/** Which way a comparison string asks for (used by the tests to judge the answer independently). */
export function directionOf(comparison) {
  for (const st of Object.values(STATS)) {
    if (comparison === st.more) return { dir: 'max', stat: Object.keys(STATS).find((k) => STATS[k] === st) }
    if (comparison === st.less) return { dir: 'min', stat: Object.keys(STATS).find((k) => STATS[k] === st) }
  }
  return null
}

// ---------------------------------------------------------------------------------------------------------------
// Facts. One table, every figure sourced in docs / the PR report (fact-check table). `s` = value in the stat's native
// unit; `r` = sourced [low, high] where the sources give a range or disagree (used to refuse overlapping pairs).
// ---------------------------------------------------------------------------------------------------------------
const E = (id, name, ctx, s, r = {}) => ({ id, name, ctx, s, r })

export const CATEGORIES = [
  {
    id: 'countries', title: 'Countries', ctxLabel: 'Continent',
    entities: [
      E('russia', 'Russia', 'Europe/Asia', { area: 17098246, pop: 146e6 }),
      E('canada', 'Canada', 'North America', { area: 9984670, pop: 42e6 }),
      E('china', 'China', 'Asia', { area: 9596960, pop: 1.4e9 }),
      E('brazil', 'Brazil', 'South America', { area: 8510346, pop: 214e6 }),
      E('australia', 'Australia', 'Oceania', { area: 7741220, pop: 28e6 }),
      E('india', 'India', 'Asia', { area: 3287263, pop: 1.43e9 }),
      E('argentina', 'Argentina', 'South America', { area: 2780400, pop: 46e6 }),
      E('egypt', 'Egypt', 'Africa', { area: 1001450, pop: 109e6 }),
      E('japan', 'Japan', 'Asia', { area: 377915, pop: 122e6 }),
      E('italy', 'Italy', 'Europe', { area: 302068, pop: 59e6 }),
      E('uk', 'United Kingdom', 'Europe', { area: 244376, pop: 69.5e6 }),
      E('iceland', 'Iceland', 'Europe', { area: 103125, pop: 394e3 }),
    ],
    hidden: [
      { target: 'density', basis: 'derived', requires: ['pop', 'area'], why: 'People per km² = population ÷ area, so both visible numbers were enough.' },
      { target: 'pop', basis: 'clue', clue: 'area', requires: ['area'], why: 'For this pair the bigger country is also the more populous one, so the visible area pointed the right way.' },
      { target: 'area', basis: 'clue', clue: 'pop', requires: ['pop'], why: 'For this pair the more populous country is also the bigger one, so the visible population pointed the right way.' },
    ],
    units: ['area', 'pop'],
  },
  {
    id: 'animals', title: 'Animals', ctxLabel: 'Type',
    entities: [
      E('bluewhale', 'Blue Whale', 'Marine mammal', { mass: 100000 }, { mass: [72000, 135000] }),
      E('elephant', 'African Elephant', 'Land mammal', { mass: 6000, speed: 21 }, { mass: [5200, 6900] }),
      E('hippo', 'Hippopotamus', 'Land mammal', { mass: 1480 }, { mass: [1365, 1480] }),
      E('giraffe', 'Giraffe', 'Land mammal', { mass: 1192 }, { mass: [828, 1192] }),
      E('cat', 'Domestic Cat', 'Land mammal', { mass: 4.5 }, { mass: [4, 5] }),
      E('cheetah', 'Cheetah', 'Land mammal', { speed: 104 }, { speed: [104, 120] }),
      E('pronghorn', 'Pronghorn', 'Land mammal', { speed: 88 }, { speed: [80, 96] }),
      E('greyhound', 'Greyhound', 'Dog', { speed: 65 }, { speed: [60, 70] }),
      E('grizzly', 'Grizzly Bear', 'Land mammal', { speed: 48 }, { speed: [48, 56] }),
      E('human', 'Human sprinter', 'Person', { speed: 44 }, { speed: [44, 44.4] }),
    ],
    hidden: [
      { target: 'mass', basis: 'common', requires: [], extra: ['speed'], why: 'General knowledge: the gap between these two is huge and well established.' },
      { target: 'speed', basis: 'common', requires: [], extra: ['mass'], why: 'General knowledge: the gap between these two is large and well established.' },
    ],
    units: ['mass', 'speed'],
  },
  {
    id: 'planets', title: 'Planets', ctxLabel: 'Type',
    entities: [
      E('mercury', 'Mercury', 'Terrestrial', { diameter: 4879, distance: 57.9e6, period: 88, temp: 167, pmass: 0.33 }),
      E('venus', 'Venus', 'Terrestrial', { diameter: 12104, distance: 108.2e6, period: 224.7, temp: 464, pmass: 4.87 }),
      E('earth', 'Earth', 'Terrestrial', { diameter: 12756, distance: 149.6e6, period: 365.2, temp: 15, pmass: 5.97 }),
      E('mars', 'Mars', 'Terrestrial', { diameter: 6792, distance: 228e6, period: 687, temp: -65, pmass: 0.642 }),
      E('jupiter', 'Jupiter', 'Gas giant', { diameter: 142984, distance: 778.5e6, period: 4331, temp: -110, pmass: 1898 }),
      E('saturn', 'Saturn', 'Gas giant', { diameter: 120536, distance: 1432e6, period: 10747, temp: -140, pmass: 568 }),
      E('uranus', 'Uranus', 'Ice giant', { diameter: 51118, distance: 2867e6, period: 30589, temp: -195, pmass: 86.8 }),
      E('neptune', 'Neptune', 'Ice giant', { diameter: 49528, distance: 4515e6, period: 59800, temp: -200, pmass: 102 }),
    ],
    hidden: [
      { target: 'period', basis: 'clue', clue: 'distance', requires: ['distance'], extra: ['diameter', 'pmass'], why: 'Planets farther from the Sun orbit more slowly along a longer path (Kepler\'s third law), so the visible distance ranked the years.' },
      { target: 'pmass', basis: 'clue', clue: 'diameter', requires: ['diameter'], extra: ['distance', 'period'], why: 'For this pair the wider planet is also the more massive one, so the visible diameter pointed the right way.' },
    ],
    units: ['diameter', 'distance', 'period', 'temp'],
  },
  {
    id: 'mountains', title: 'Mountains', ctxLabel: 'Location',
    entities: [
      E('everest', 'Mount Everest', 'Nepal/China', { height: 8849 }),
      E('k2', 'K2', 'Pakistan/China', { height: 8611 }),
      E('aconcagua', 'Aconcagua', 'Argentina', { height: 6961 }, { height: [6961, 6962] }),
      E('denali', 'Denali', 'Alaska, USA', { height: 6194 }, { height: [6190, 6198] }),
      E('kilimanjaro', 'Kilimanjaro', 'Tanzania', { height: 5895 }),
      E('elbrus', 'Mount Elbrus', 'Russia', { height: 5642 }),
      E('montblanc', 'Mont Blanc', 'France/Italy', { height: 4807 }, { height: [4805.59, 4810.02] }),
      E('matterhorn', 'Matterhorn', 'Switzerland/Italy', { height: 4478 }),
      E('fuji', 'Mount Fuji', 'Japan', { height: 3776 }),
      E('kosciuszko', 'Mount Kosciuszko', 'Australia', { height: 2228 }),
      E('bennevis', 'Ben Nevis', 'Scotland, UK', { height: 1345 }),
    ],
    hidden: [{ target: 'height', basis: 'common', requires: [], why: 'General knowledge: these two peaks differ by a wide, well-measured margin.' }],
    units: ['height'],
  },
  {
    id: 'rivers', title: 'Rivers', ctxLabel: 'Continent',
    entities: [
      E('nile', 'Nile', 'Africa', { length: 6650 }, { length: [6650, 7088] }),
      E('amazon', 'Amazon', 'South America', { length: 6400 }, { length: [6400, 6575] }),
      E('yangtze', 'Yangtze', 'Asia', { length: 6300 }, { length: [6300, 6418] }),
      E('yellow', 'Yellow River', 'Asia', { length: 5464 }),
      E('volga', 'Volga', 'Europe', { length: 3645 }),
      E('riogrande', 'Rio Grande', 'North America', { length: 3057 }),
      E('danube', 'Danube', 'Europe', { length: 2888 }),
      E('ganges', 'Ganges', 'Asia', { length: 2704 }),
      E('rhine', 'Rhine', 'Europe', { length: 1233 }),
      E('seine', 'Seine', 'Europe', { length: 777 }),
      E('thames', 'Thames', 'Europe', { length: 346 }),
    ],
    hidden: [{ target: 'length', basis: 'common', requires: [], why: 'General knowledge: these two rivers differ by a wide margin (the Nile/Amazon dispute is never asked).' }],
    units: ['length'],
  },
  {
    id: 'buildings', title: 'Buildings', ctxLabel: 'City',
    entities: [
      E('burj', 'Burj Khalifa', 'Dubai', { height: 828, floors: 163 }),
      E('shanghaitower', 'Shanghai Tower', 'Shanghai', { height: 632, floors: 128 }),
      E('taipei101', 'Taipei 101', 'Taipei', { height: 508, floors: 101 }),
      E('willis', 'Willis Tower', 'Chicago', { height: 442.1, floors: 108 }),
      E('petronas', 'Petronas Tower 1', 'Kuala Lumpur', { height: 451.9, floors: 88 }),
      E('empire', 'Empire State Building', 'New York', { height: 381, floors: 102 }),
      E('wtc', 'One World Trade Center', 'New York', { height: 541.3 }),
      E('cntower', 'CN Tower', 'Toronto', { height: 553.3 }),
      E('eiffel', 'Eiffel Tower', 'Paris', { height: 300 }, { height: [300, 330] }),
      E('pyramid', 'Great Pyramid of Giza', 'Giza', { height: 138.5 }, { height: [138.5, 146.6] }),
      E('liberty', 'Statue of Liberty', 'New York', { height: 93 }),
    ],
    hidden: [
      { target: 'height', basis: 'clue', clue: 'floors', requires: ['floors'], extra: [], why: 'For this pair the tower with more floors is also the taller one, so the visible floor count pointed the right way.' },
      { target: 'height', basis: 'common', requires: [], why: 'General knowledge: these two differ in height by a wide margin.' },
    ],
    units: ['height'],
  },
  {
    id: 'foods', title: 'Foods', ctxLabel: 'Group',
    entities: [
      E('almonds', 'Almonds', 'Nut', { kcal: 579, protein: 21.2, fat: 49.9 }),
      E('avocado', 'Avocado', 'Fruit', { kcal: 160, protein: 2, fat: 14.7 }),
      E('banana', 'Banana', 'Fruit', { kcal: 89, protein: 1.09, fat: 0.33 }),
      E('chicken', 'Roast chicken breast', 'Poultry', { kcal: 165, protein: 31, fat: 3.57 }),
      E('oliveoil', 'Olive oil', 'Oil', { kcal: 884, protein: 0, fat: 100 }),
      E('rice', 'White rice (cooked)', 'Grain', { kcal: 130, protein: 2.69, fat: 0.28 }),
      E('orange', 'Orange', 'Fruit', { kcal: 47, protein: 0.94, fat: 0.12 }),
      E('apple', 'Apple (peeled)', 'Fruit', { kcal: 48, protein: 0.27, fat: 0.13 }),
      E('cheddar', 'Cheddar cheese', 'Dairy', { kcal: 410, protein: 24.2, fat: 33.8 }),
    ],
    hidden: [
      { target: 'protPer100', basis: 'derived', requires: ['protein', 'kcal'], extra: ['fat'], why: 'Protein per 100 kcal = protein g ÷ kcal × 100, and both numbers were visible.' },
      { target: 'kcal', basis: 'clue', clue: 'fat', requires: ['fat'], extra: ['protein'], why: 'Fat carries about 9 kcal per gram (protein about 4), so for this pair the fattier food is also the more calorie-dense one.' },
    ],
    units: [],
  },
]

const CAT_BY_ID = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]))
const ENT = new Map()
for (const c of CATEGORIES) for (const e of c.entities) ENT.set(`${c.id}/${e.id}`, e)
export const entityOf = (catId, id) => ENT.get(`${catId}/${id}`)

// ---------------------------------------------------------------------------------------------------------------
// Values as printed (rounded), derived stats computed from the printed inputs
// ---------------------------------------------------------------------------------------------------------------
export function shownValue(e, stat) {
  const st = STATS[stat]
  if (st.derived) {
    const vals = st.derived.map((k) => shownValue(e, k))
    if (vals.some((v) => v === undefined)) return undefined
    return roundSig(st.fn(...vals), st.sig)
  }
  const v = e.s[stat]
  return v === undefined ? undefined : roundSig(v, st.sig)
}
export const hasStat = (e, stat) => (STATS[stat].derived ? STATS[stat].derived.every((k) => hasStat(e, k)) : e.s[stat] !== undefined)

/** Range [low, high] in native units that the sources allow; defaults to the value itself. */
function rangeOf(e, stat) {
  const v = shownValue(e, stat)
  const r = e.r[stat]
  return r ? [Math.min(r[0], v), Math.max(r[1], v)] : [v, v]
}
const rangesOverlap = (a, b) => a[0] <= b[1] && b[0] <= a[1]

// Per difficulty: minimum ratio between the two values (temperature: minimum gap in kelvin instead).
export const RATIO = { easy: 2.5, medium: 1.6, hard: 1.25 }
export const HIDDEN_RATIO = { easy: 2, medium: 1.5, hard: 1.25 }
export const COMMON_MIN_RATIO = 3
export const TEMP_GAP_K = { easy: 150, medium: 80, hard: 40 }

function ratioOf(x, y) {
  const lo = Math.min(Math.abs(x), Math.abs(y))
  const hi = Math.max(Math.abs(x), Math.abs(y))
  return lo === 0 ? (hi === 0 ? 1 : Infinity) : hi / lo
}

// ---------------------------------------------------------------------------------------------------------------
// Seeded randomness: every spec's choices (units, styles, mask side, question direction) are fixed by its key, so the
// whole pool can be checked exhaustively. Only the left/right swap and the option order are random at draw time.
// ---------------------------------------------------------------------------------------------------------------
function hashStr(s) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}
export function makeRng(seed) {
  let a = typeof seed === 'string' ? hashStr(seed) : seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)]

// ---------------------------------------------------------------------------------------------------------------
// Pool: the full list of valid puzzle specs for a difficulty
// ---------------------------------------------------------------------------------------------------------------
function pairsOf(entities) {
  const out = []
  const sorted = [...entities].sort((x, y) => (x.id < y.id ? -1 : 1))
  for (let i = 0; i < sorted.length; i++) for (let j = i + 1; j < sorted.length; j++) out.push([sorted[i], sorted[j]])
  return out
}

/** Clear enough apart in the printed values AND in the sourced ranges? */
function apart(stat, a, b, minRatio, level) {
  const va = shownValue(a, stat)
  const vb = shownValue(b, stat)
  if (va === undefined || vb === undefined) return false
  if (STATS[stat].unit === 'C') {
    const ka = convert(va, 'C', 'K')
    const kb = convert(vb, 'C', 'K')
    return Math.abs(ka - kb) >= TEMP_GAP_K[level]
  }
  if (va === vb || ratioOf(va, vb) < minRatio) return false
  return !rangesOverlap(rangeOf(a, stat), rangeOf(b, stat))
}

const winner = (stat, a, b, dir) => {
  const va = shownValue(a, stat)
  const vb = shownValue(b, stat)
  return (dir === 'max' ? va > vb : va < vb) ? a : b
}

function hiddenSpecs(level) {
  const specs = []
  for (const cat of CATEGORIES) {
    for (const plan of cat.hidden) {
      for (const [a, b] of pairsOf(cat.entities)) {
        const need = [plan.target, ...plan.requires]
        if (!need.every((k) => hasStat(a, k) && hasStat(b, k))) continue
        let min = HIDDEN_RATIO[level]
        if (plan.basis === 'common') min = Math.max(COMMON_MIN_RATIO, min)
        if (!apart(plan.target, a, b, min, level)) continue
        if (plan.basis === 'clue') {
          // the visible clue must rank the pair the same way as the masked stat, and must itself not be a tie
          const ca = shownValue(a, plan.clue)
          const cb = shownValue(b, plan.clue)
          const ta = shownValue(a, plan.target)
          const tb = shownValue(b, plan.target)
          if (ca === cb || Math.sign(ca - cb) !== Math.sign(ta - tb)) continue
          if (ratioOf(ca, cb) < 1.1) continue
        }
        const key = `${cat.id}:${a.id}:${b.id}:${plan.target}`
        if (specs.some((s) => s.key === key)) continue // two plans on one target: first one wins
        const rng = makeRng(`${key}|${level}`)
        specs.push({
          variant: 'hidden', level, key, cat: cat.id, a: a.id, b: b.id, target: plan.target, basis: plan.basis,
          clue: plan.clue || null, planIndex: cat.hidden.indexOf(plan),
          dir: level === 'hard' && rng() < 0.5 ? 'min' : 'max',
          maskSide: rng() < 0.5 ? 'a' : 'b',
        })
      }
    }
  }
  return specs
}

const COUNTERPART = { km2: 'sqmi', sqmi: 'km2', kg: 'lb', lb: 'kg', kmh: 'mph', mph: 'kmh', km: 'mi', mi: 'km', m: 'ft', ft: 'm', d: 'yr', yr: 'd', C: 'F', F: 'C', people: 'people' }

function unitChoice(stat, level, rng) {
  const st = STATS[stat]
  const set = level === 'easy' ? [st.unit, COUNTERPART[st.unit]] : level === 'medium' ? st.units.filter((u) => u !== 'kn' && u !== 'h') : st.units
  if (stat === 'pop') {
    // same unit (people); the difference is the number style, so the player reads millions vs billions vs plain digits
    if (level === 'easy') return { ua: 'people', ub: 'people', fa: { form: 'plain' }, fb: { form: 'words' } }
    if (level === 'medium') return { ua: 'people', ub: 'people', fa: { form: 'space' }, fb: { form: 'abbr' } }
    return { ua: 'people', ub: 'people', fa: { form: 'words', scale: 'M' }, fb: { form: 'words', scale: 'B' } }
  }
  let ua = pick(rng, set)
  let ub = pick(rng, set.filter((u) => u !== ua))
  if (level === 'easy') [ua, ub] = rng() < 0.5 ? [set[0], set[1]] : [set[1], set[0]]
  const formsFor = (lvl) => (lvl === 'easy' ? [st.form || 'plain'] : lvl === 'medium' ? ['plain', 'space', 'abbr'] : ['plain', 'space', 'abbr', 'words'])
  const f = formsFor(level)
  return { ua, ub, fa: { form: pick(rng, f) }, fb: { form: pick(rng, f) } }
}

function unitsSpecs(level) {
  const specs = []
  for (const cat of CATEGORIES) {
    for (const stat of cat.units) {
      for (const [a, b] of pairsOf(cat.entities)) {
        if (!hasStat(a, stat) || !hasStat(b, stat)) continue
        if (!apart(stat, a, b, RATIO[level], level)) continue
        const key = `${cat.id}:${a.id}:${b.id}:${stat}`
        const rng = makeRng(`${key}|${level}`)
        const dir = level === 'hard' && rng() < 0.5 ? 'min' : 'max'
        const spec = { variant: 'units', level, key, cat: cat.id, a: a.id, b: b.id, target: stat, dir, ...unitChoice(stat, level, rng) }
        // the numbers a player actually reads must still be clearly apart, whatever rounding the style applied
        const shown = unitsShown(spec)
        if (!shown) continue
        specs.push(spec)
      }
    }
  }
  return specs
}

/** The printed number (in each card's own unit) and its SI value, or null when rounding would make a near tie. */
export function unitsShown(spec) {
  const A = entityOf(spec.cat, spec.a)
  const B = entityOf(spec.cat, spec.b)
  const st = STATS[spec.target]
  const fa = formatQuantity(convert(shownValue(A, spec.target), st.unit, spec.ua), spec.ua, { ...spec.fa, sig: st.sig })
  const fb = formatQuantity(convert(shownValue(B, spec.target), st.unit, spec.ub), spec.ub, { ...spec.fb, sig: st.sig })
  const na = convert(fa.number, spec.ua, st.unit)
  const nb = convert(fb.number, spec.ub, st.unit)
  if (st.unit === 'C') {
    if (Math.abs(convert(na, 'C', 'K') - convert(nb, 'C', 'K')) < TEMP_GAP_K[spec.level]) return null
  } else if (ratioOf(na, nb) < RATIO[spec.level]) return null
  if ((na > nb) !== (shownValue(A, spec.target) > shownValue(B, spec.target))) return null
  return { fa, fb, na, nb }
}

const poolCache = {}
/** All valid specs for a difficulty (memoised). */
export function getPool(level) {
  const lv = normalizeDifficulty(level)
  if (!poolCache[lv]) poolCache[lv] = { hidden: hiddenSpecs(lv), units: unitsSpecs(lv) }
  return poolCache[lv]
}

// ---------------------------------------------------------------------------------------------------------------
// Building the payload
// ---------------------------------------------------------------------------------------------------------------
function statText(e, stat, level) {
  const st = STATS[stat]
  const v = shownValue(e, stat)
  return formatQuantity(v, st.unit, { form: st.form || 'plain', sig: st.sig }).text
}

function ruleFor(stat, ua, ub) {
  const st = STATS[stat]
  const native = st.unit
  const parts = []
  for (const u of new Set([ua, ub])) {
    if (u === native || UNITS[u].kind === 'count') continue
    if (UNITS[u].kind === 'temp') parts.push('°F = °C × 9/5 + 32; K = °C + 273.15')
    else parts.push(`1 ${UNITS[u].label} = ${roundSig(convert(1, u, native), 7)} ${UNITS[native].label}`)
  }
  return [...new Set(parts)].join('; ')
}

/**
 * Spec -> a puzzle object in the shape the component and the server already use:
 * { puzzleId, puzzleType, question (JSON string), answer, options, timer, difficulty }.
 * opts.swap puts entity b on the left; opts.rng orders the options.
 */
export function buildPuzzle(spec, { swap = false, rng = Math.random, nonce = '' } = {}) {
  const cat = CAT_BY_ID[spec.cat]
  const A0 = entityOf(spec.cat, spec.a)
  const B0 = entityOf(spec.cat, spec.b)
  const [A, B] = swap ? [B0, A0] : [A0, B0]
  const stat = spec.target
  const st = STATS[stat]
  const comparison = spec.dir === 'min' ? st.less : st.more
  const answer = winner(stat, A0, B0, spec.dir).name
  const level = spec.level
  let payload

  if (spec.variant === 'hidden') {
    const plan = cat.hidden[spec.planIndex]
    const shownKeys = [...plan.requires, ...(plan.extra || [])].filter((k) => k !== stat)
    const rowKeys = [...plan.requires, stat, ...(plan.extra || [])]
    const card = (e) => {
      const o = { name: e.name, [cat.ctxLabel]: e.ctx }
      for (const k of rowKeys) if (hasStat(e, k)) o[STATS[k].label] = statText(e, k, level)
      return o
    }
    const decoys = (plan.extra || []).filter((k) => A0.s[k] !== undefined && B0.s[k] !== undefined)
    const label = STATS[stat].label
    // easy: spec.maskSide names the logical entity ('a' = A0), so a left/right swap never changes WHICH item is masked.
    const sideOf = (e) => (e === A0 ? 'a' : 'b')
    const hiddenFor = (e) => {
      const m = []
      if (level !== 'easy' || sideOf(e) === spec.maskSide) m.push(label)
      if (level === 'hard' && decoys.length > 0 && shownKeys.length > 1) m.push(STATS[decoys[0]].label)
      return m
    }
    payload = {
      category: cat.title,
      cardA: card(A),
      cardB: card(B),
      comparison,
      variant: 'hidden',
      hidden: { a: hiddenFor(A), b: hiddenFor(B) },
      basis: spec.basis,
      explain: plan.why,
    }
  } else {
    const shown = unitsShown(spec)
    const fmtOf = (e) => (e === A0 ? shown.fa.text : shown.fb.text)
    const card = (e) => ({ name: e.name, [cat.ctxLabel]: e.ctx, [st.label]: fmtOf(e) })
    const normText = (e) => formatQuantity(shownValue(e, stat), st.unit, { form: 'plain', sig: st.sig }).text
    payload = {
      category: cat.title,
      cardA: card(A),
      cardB: card(B),
      comparison,
      variant: 'units',
      units: {
        unit: UNITS[st.unit].label || 'people',
        a: normText(A),
        b: normText(B),
        rule: ruleFor(stat, spec.ua, spec.ub),
      },
    }
  }

  return {
    puzzleId: `local-dual-${spec.variant}-${spec.key}${nonce ? '-' + nonce : ''}`,
    puzzleType: 'dualcard',
    question: JSON.stringify(payload),
    answer,
    options: shuffleWith([A.name, B.name], rng),
    timer: TIMERS[level],
    difficulty: level,
  }
}

function shuffleWith(arr, rng) {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

// ---------------------------------------------------------------------------------------------------------------
// Session: no repeat of a pair+stat until the pool for the difficulty is used up
// ---------------------------------------------------------------------------------------------------------------
export function createSession() {
  return { seen: new Set(), count: 0 }
}

/** Mix of the two variants (50/50); falls back to the other when one has nothing unseen. */
export function drawPuzzle(difficulty, session, rng = Math.random) {
  const level = normalizeDifficulty(difficulty)
  const pool = getPool(level)
  const unseen = (list) => list.filter((s) => !session.seen.has(s.key))
  let h = unseen(pool.hidden)
  let u = unseen(pool.units)
  if (h.length === 0 && u.length === 0) {
    session.seen.clear() // everything used: start a new round rather than fail
    h = pool.hidden
    u = pool.units
  }
  const useHidden = u.length === 0 || (h.length > 0 && rng() < 0.5)
  const list = useHidden ? h : u
  const spec = list[Math.floor(rng() * list.length)]
  session.seen.add(spec.key)
  session.count += 1
  return buildPuzzle(spec, { swap: rng() < 0.5, rng, nonce: String(session.count) })
}

// ---------------------------------------------------------------------------------------------------------------
// Payload reading (shared by the component and the tests). Old payloads (no `variant`) give exactly the rows the
// component has always rendered: every key of the card except `name`, in order, nothing masked.
// ---------------------------------------------------------------------------------------------------------------
export function normalizeHidden(hidden) {
  const none = { a: new Set(), b: new Set() }
  if (!hidden) return none
  if (Array.isArray(hidden)) return { a: new Set(hidden), b: new Set(hidden) }
  return { a: new Set(hidden.a || []), b: new Set(hidden.b || []) }
}

export function cardRows(card, maskedKeys = new Set()) {
  return Object.entries(card || {})
    .filter(([k]) => k !== 'name')
    .map(([k, v]) => ({ key: k, value: v, masked: maskedKeys.has(k) }))
}

/** Everything the component needs from a parsed `question` object. */
export function readPayload(parsed, fallbackQuestion = '') {
  const variant = parsed?.variant === 'hidden' || parsed?.variant === 'units' ? parsed.variant : 'plain'
  const hidden = variant === 'hidden' ? normalizeHidden(parsed.hidden) : normalizeHidden(null)
  return {
    variant,
    category: parsed?.category || '',
    cardA: parsed?.cardA || {},
    cardB: parsed?.cardB || {},
    comparison: parsed?.comparison || (typeof fallbackQuestion === 'string' ? fallbackQuestion : ''),
    hiddenA: hidden.a,
    hiddenB: hidden.b,
    units: variant === 'units' && parsed.units ? parsed.units : null,
    explain: parsed?.explain || '',
  }
}
