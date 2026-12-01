import { parseJsonField } from './puzzleUtils'

// Reads a cryptoword puzzle from the payload and returns { encryptedText, mapping, correctMapping }.
// Two shapes arrive:
//  1. A ready cipher of numbered cells ("8-5-12-12-15"), as JSON string or object ({ encrypted | cipher | text ... }),
//     optionally with hint letters (`mapping`/`key`) and the answer as a mapping or the decoded text.
//  2. What the backend stores for type 'crypto' (puzzleGeneration.js, clientSideGeneration: true): the question is the plain
//     QUOTE and the answer is its AUTHOR. Android builds the cipher from the quote on the device; the web does the same here,
//     the same way every time for the same puzzle id, with the three most frequent letters given as hints.
// `encryptedText` is '' when nothing playable can be made.
const CIPHER_KEYS = ['encrypted', 'cipher', 'ciphertext', 'encoded', 'text', 'puzzle', 'quote']
const GIVEN_LETTERS = 3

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

function seedFrom(text) {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619) }
  return h >>> 0
}

/** Numbers 1..26 handed out to the quote's letters in a fixed pseudo-random order (mulberry32 seeded by the puzzle id). */
function cipherFromQuote(quote, seedText) {
  const upper = quote.toUpperCase().replace(/\d/g, '')
  const letters = upper.match(/[A-Z]/g) || []
  if (letters.length < 3) return null
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')
  let a = seedFrom(`cryptoword:${seedText}`)
  const rand = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  for (let i = alphabet.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [alphabet[i], alphabet[j]] = [alphabet[j], alphabet[i]] }
  const numberOf = {}
  alphabet.forEach((l, i) => { numberOf[l] = i + 1 })
  const words = upper.trim().split(/\s+/).map((w) => {
    let out = ''
    let prevLetter = false
    for (const ch of w) {
      if (/[A-Z]/.test(ch)) { out += (prevLetter ? '-' : '') + numberOf[ch]; prevLetter = true } else { out += ch; prevLetter = false }
    }
    return out
  })
  const freq = {}
  letters.forEach((l) => { freq[l] = (freq[l] || 0) + 1 })
  const used = Object.keys(freq)
  const mapping = {}
  used.sort((x, y) => freq[y] - freq[x] || x.localeCompare(y)).slice(0, GIVEN_LETTERS).forEach((l) => { mapping[numberOf[l]] = l })
  const correctMapping = {}
  used.forEach((l) => { correctMapping[numberOf[l]] = l })
  return { encryptedText: words.join(' / '), mapping, correctMapping }
}

export function parseCryptoword(puzzle) {
  const parsed = parseJsonField(puzzle?.question)
  const o = plainObject(parsed)
  let text = typeof parsed === 'string' ? parsed : ''
  if (o) for (const k of CIPHER_KEYS) if (typeof o[k] === 'string' && o[k]) { text = o[k]; break }
  if (!text && typeof puzzle?.question === 'string') text = puzzle.question

  // A quote (any letters): make the cipher here. Only digits and separators: it already is a cipher.
  if (/[A-Za-z]/.test(text)) {
    const made = cipherFromQuote(text, puzzle?.puzzleId ?? text)
    return made || { encryptedText: '', mapping: {}, correctMapping: {} }
  }
  const encryptedText = /\d/.test(text) ? text : ''

  const mapping = letterMap(o?.mapping ?? o?.key)
  const answerParsed = parseJsonField(puzzle?.answer)
  const ao = plainObject(answerParsed)
  const correctMapping = typeof answerParsed === 'string' ? answerParsed : ao ? (plainObject(ao.mapping) || ao) : {}
  return { encryptedText, mapping, correctMapping }
}
