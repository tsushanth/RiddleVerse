import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import PlayShell, { PlayStoreButton, TelegramButton } from '../components/play/PlayShell'
import StarterPuzzle from '../components/play/StarterPuzzle'
import { isNewVisitor } from '../utils/starterPuzzle'
import usePlayLang from '../hooks/usePlayLang'
import { PLAY_CATEGORIES, PLAY_GAMES, PLAY_INDEX_TITLE, playIndexDescription } from '../utils/playCatalog'
import { applyPageMeta } from '../utils/pageMeta'
import { webPlay } from '../utils/webPlayAnalytics'
import { playSeoV2Enabled } from '../utils/playSeoFlag'

export default function PlayIndexPage() {
  const { t } = usePlayLang()
  const [starter] = useState(() => isNewVisitor(() => window.localStorage))
  useEffect(() => {
    applyPageMeta({ title: PLAY_INDEX_TITLE, description: playIndexDescription(), path: '/play' })
    if (playSeoV2Enabled()) webPlay.view('index') // anonymous page view (once per browser session; silent under GPC/DNT)
  }, [])

  return (
    <PlayShell>
      {/* Above the heading so the whole puzzle, keypad included, fits a small phone without scrolling. */}
      {starter && <StarterPuzzle />}

      <section className="space-y-2">
        <h1 className="text-3xl font-extrabold">Free online puzzle games</h1>
        <p className="text-white/80">Pick a game and start playing right away. No account, no download, no sign-up.</p>
      </section>

      {/* web/daily-page */}
      <Link to="/play/daily" className="glass block rounded-2xl p-4 hover:bg-white/25 transition-colors focus:outline-none focus-visible:ring-4 focus-visible:ring-white">
        <span className="block font-semibold text-lg">Daily puzzle</span>
        <span className="block text-sm text-white/80 mt-1">A new free puzzle every day, the same for everyone. Keep a streak and share your time.</span>
      </Link>

      {PLAY_CATEGORIES.map((cat) => (
        <section key={cat.id} aria-labelledby={`cat-${cat.id}`} className="space-y-3">
          <h2 id={`cat-${cat.id}`} className="text-xl font-bold">{cat.name}</h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {PLAY_GAMES.filter((g) => g.category === cat.id).map((g) => (
              <li key={g.slug}>
                <Link
                  to={`/play/${g.slug}`}
                  className="glass block rounded-2xl p-4 h-full hover:bg-white/25 transition-colors focus:outline-none focus-visible:ring-4 focus-visible:ring-white"
                >
                  <span className="block font-semibold text-lg">{g.name}</span>
                  <span className="block text-sm text-white/80 mt-1">{g.summary}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}

      <section className="glass rounded-2xl p-5 text-center space-y-3">
        <p className="font-semibold">Want these on your phone?</p>
        <div className="flex flex-wrap justify-center gap-3">
          <PlayStoreButton campaign="index" />
          <TelegramButton campaign="index" />
        </div>
        <p className="text-sm text-white/80">{t('telegram_blurb')}</p>
      </section>
    </PlayShell>
  )
}
