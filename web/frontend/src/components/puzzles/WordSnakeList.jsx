import { MODE_SHOW, MODE_CLUES, lettersLabel } from './wordSnakeLogic'

// The "Words to find" panel of Word Snake: a two-way switch and the list. Presentational only, so it can be
// rendered on the server in tests. State (which mode, which words are found) lives in WordSnakePuzzle.

/** Clue for the list. In "Clues only" mode a clue that contains its own answer is masked so it does not give the word away. */
export function clueText(w, showWords) {
  const clue = String(w.clue || '').trim()
  if (!clue || /^find:/i.test(clue)) return ''
  if (showWords) return clue
  const escaped = w.word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return w.word.length >= 3 ? clue.replace(new RegExp(escaped, 'ig'), '___') : clue
}

/** "Show the words" / "Clues only" choice. A radio group: the chosen option carries a check mark and bold text, not just a fill. */
export function ModeToggle({ mode, onChange }) {
  const options = [
    { value: MODE_SHOW, label: 'Show the words' },
    { value: MODE_CLUES, label: 'Clues only' },
  ]
  return (
    <div role="radiogroup" aria-label="Words to find: show the words or clues only" className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-black/20" data-testid="wordsnake-mode">
      {options.map((o) => {
        const on = mode === o.value
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            data-mode={o.value}
            onClick={() => onChange(o.value)}
            className={`min-h-[44px] px-2 rounded-lg text-sm leading-tight transition-colors ${
              on ? 'bg-white text-purple-900 font-bold ring-2 ring-white' : 'bg-white/10 text-white/80 hover:bg-white/20 font-medium'
            }`}
          >
            <span aria-hidden="true">{on ? '✓ ' : ''}</span>{o.label}
          </button>
        )
      })}
    </div>
  )
}

export function WordList({ words, foundWords, showWords, hintWord }) {
  return (
    <ul className="space-y-2" data-testid="wordsnake-list">
      {words.map((w, i) => {
        const found = foundWords.includes(w.word)
        const clue = clueText(w, showWords || found)
        const hinted = hintWord === w.word && !found
        return (
          <li
            key={`${w.word}-${i}`}
            data-found={found ? 'true' : 'false'}
            className={`flex items-start gap-3 px-3 py-2 rounded-lg border ${found ? 'bg-green-500/15 border-green-400/40' : 'bg-white/5 border-white/10'}`}
          >
            <span className="mt-0.5 w-6 shrink-0 text-center text-sm font-bold text-white/70" aria-hidden="true">{found ? '✓' : i + 1}</span>
            <div className="min-w-0 flex-1">
              {showWords || found ? (
                <>
                  <p className={`text-base font-bold tracking-wider ${found ? 'line-through decoration-2 text-green-200' : 'text-white'}`}>
                    {w.word}
                    {found && <span className="sr-only"> (found)</span>}
                  </p>
                  {clue && <p className="text-xs text-white/60">{clue}</p>}
                </>
              ) : (
                <>
                  <p className="text-sm font-medium text-white/90">{clue || 'Find the hidden word'}</p>
                  <p className="text-xs text-white/60">
                    {lettersLabel(w.word.length)}, starts with <span className="font-bold text-white">{w.word[0]}</span>
                  </p>
                </>
              )}
              {hinted && <p className="text-xs font-semibold text-yellow-200">{'▶'} Hint: this word starts at the marked letter</p>}
            </div>
            {found && <span className="shrink-0 text-xs font-bold text-green-200">Found</span>}
          </li>
        )
      })}
    </ul>
  )
}
