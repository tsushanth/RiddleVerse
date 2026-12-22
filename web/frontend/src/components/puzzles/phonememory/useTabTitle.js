import { useEffect } from 'react'

/** Browser tab title for a phone game page ("Memory Pairs - RiddleVerse"), restored when the game leaves. */
export function useTabTitle(name) {
  useEffect(() => {
    if (typeof document === 'undefined' || !name) return undefined
    const before = document.title
    document.title = `${name} - RiddleVerse`
    return () => { document.title = before }
  }, [name])
}
