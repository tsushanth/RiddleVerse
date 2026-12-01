// Regenerates public/word_puzzles/letter_set_more_words.txt (Letter Set only).
//
// Why: common_words.txt holds only the 42,000 most frequent words, so ordinary words such as "strafe",
// "dolt", "dote" or "ripest" fall outside it. The Android game validates against the whole words.db
// dictionary; the web game must accept the same words.
//
// What: every word of the app's existing dictionary (android/app/src/main/assets/database/words.db, the same
// file the Android Letter Set game validates against) that is 3..8 letters (Letter Set tiles are 5-7 letters; longer words come from common_words.txt only), lowercase a-z, contains a vowel
// (y counts), is not blocked (letterSetBlocklist.js), and is NOT already in common_words.txt or (5 letters)
// valid5.txt. The two existing files stay the shared source; this file only adds the rest.
// Requires the `sqlite3` CLI. Run: node scripts/build-letterset-words.mjs
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isBlockedLetterSetWord } from '../src/components/puzzles/letterSetBlocklist.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const pub = path.join(here, '../public/word_puzzles')
const db = path.join(here, '../../../android/app/src/main/assets/database/words.db')
const read = (f) => fs.readFileSync(path.join(pub, f), 'utf8').split(/\r?\n/).map((s) => s.trim().toLowerCase()).filter(Boolean)

const dbWords = execFileSync('sqlite3', [db, 'select word from words where length>=3 and length<=8'], { maxBuffer: 1 << 28 })
  .toString().split('\n').filter((w) => /^[a-z]+$/.test(w))
const common = new Set(read('common_words.txt'))
const valid5 = new Set(read('valid5.txt'))

const out = [...new Set(dbWords)]
  .filter((w) => !common.has(w) && !(w.length === 5 && valid5.has(w)) && /[aeiouy]/.test(w) && !isBlockedLetterSetWord(w))
  .sort()
fs.writeFileSync(path.join(pub, 'letter_set_more_words.txt'), out.join('\n') + '\n')
console.log(`wrote ${out.length} words`)
