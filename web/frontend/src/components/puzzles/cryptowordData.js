import { parseJsonField } from './puzzleUtils'

// Reads a cryptoword puzzle from the payload, whether question/answer arrive as JSON strings or objects, with the optional
// parts (hint mapping, answer) missing or the wrong type. `encryptedText` is '' when there is nothing playable: the game
// works on numbered cells ("8-5-12-12-15"), so text without a number cannot be played.
const CIPHER_KEYS = ['encrypted', 'cipher', 'ciphertext', 'encoded', 'text', 'puzzle']

function plainObject(v) {
  return v && typeof v === 'object' && !Array.isArray(v) ? v : null
}

function letterMap(v) {
  const o = plainObject(v)
  if (!o) return {}
  const out = {}
  for (const [k, val] of Object.entries(o)) {
    if (typeof val === 'string' && val.trim()) out[k] = val.trim().toUpperCase()
  }
  return out
}

export function parseCryptoword(puzzle) {
  const parsed = parseJsonField(puzzle?.question)
  let encryptedText = ''
  if (typeof parsed === 'string') encryptedText = parsed
  else {
    const o = plainObject(parsed)
    for (const k of CIPHER_KEYS) if (o && typeof o[k] === 'string' && o[k]) { encryptedText = o[k]; break }
    if (!encryptedText && typeof puzzle?.question === 'string') encryptedText = puzzle.question
  }
  if (!/\d/.test(encryptedText)) encryptedText = ''

  const o = plainObject(parsed)
  const mapping = letterMap(o?.mapping ?? o?.key)

  const answerParsed = parseJsonField(puzzle?.answer)
  const ao = plainObject(answerParsed)
  const correctMapping = typeof answerParsed === 'string' ? answerParsed : ao ? (plainObject(ao.mapping) || ao) : {}

  return { encryptedText, mapping, correctMapping }
}
