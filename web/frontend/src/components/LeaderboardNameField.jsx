import { useEffect, useRef, useState } from 'react'
import { Trophy, Loader2, Check } from 'lucide-react'
import { api } from '../services/api'
import { cleanNameInput, savableName, NAME_MAX } from '../utils/leaderboardName'

// "Leaderboard name" (owner-approved wording: label "Leaderboard name", hint "Shown to other players"). Saved when the field
// loses focus or on Enter; the leaderboard shows it instead of the account name. Signed-in players only.
export default function LeaderboardNameField() {
  const [value, setValue] = useState('')
  const [placeholder, setPlaceholder] = useState('')
  const [state, setState] = useState('idle') // idle | saving | saved
  const saved = useRef('')

  useEffect(() => {
    let live = true
    api.getLeaderboardName().then((r) => {
      if (!live || !r?.success) return
      saved.current = r.name || ''
      setValue(r.name || '')
      setPlaceholder(r.defaultName || '')
    }).catch(() => {})
    return () => { live = false }
  }, [])

  const save = async () => {
    const name = savableName(value)
    if (name === null || name === saved.current) { setValue(saved.current); return }
    setState('saving')
    try {
      const r = await api.setLeaderboardName(name)
      if (r?.success) {
        saved.current = r.name || ''
        setValue(saved.current)
        setState('saved')
        setTimeout(() => setState('idle'), 1500)
        return
      }
    } catch { /* fall through: keep the last saved name */ }
    setValue(saved.current)
    setState('idle')
  }

  return (
    <div className="glass rounded-xl p-4">
      <label htmlFor="leaderboard-name" className="flex items-center gap-3">
        <Trophy className="text-white/70" size={20} />
        <div>
          <p className="text-white font-medium">Leaderboard name</p>
          <p className="text-white/50 text-sm">Shown to other players</p>
        </div>
      </label>
      <div className="mt-3 flex items-center gap-2">
        <input
          id="leaderboard-name"
          type="text"
          value={value}
          placeholder={placeholder}
          maxLength={NAME_MAX * 2}
          autoComplete="nickname"
          onChange={(e) => setValue(cleanNameInput(e.target.value))}
          onBlur={save}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
          disabled={state === 'saving'}
          className="flex-1 bg-white/10 text-white placeholder-white/40 rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-purple-500"
        />
        {state === 'saving' && <Loader2 className="animate-spin text-white/60" size={18} />}
        {state === 'saved' && <Check className="text-green-400" size={18} />}
      </div>
    </div>
  )
}
