import { Link } from 'react-router-dom'
import { trackEvent } from '../../services/firebase'
import { playStoreUrl } from '../../utils/playLinks'
import { playSeoV2Enabled } from '../../utils/playSeoFlag'
import { telegramBotUrl, telegramSrc } from '../../utils/telegramPlay'
import { webPlay } from '../../utils/webPlayAnalytics'
import usePlayLang from '../../hooks/usePlayLang'

/**
 * "Get the app" button. Link is UTM-tagged per game; the click is one GA event via the existing Firebase Analytics.
 * With the server flag PLAY_SEO_V2 on, the link also carries the Play referrer parameter and, on the pages that did not already
 * count it themselves (/play and /play/daily; `counted` is set by the game pages), the click is one anonymous web_play_cta event.
 */
export function PlayStoreButton({ campaign, className = '', counted = false }) {
  const { t } = usePlayLang()
  const v2 = playSeoV2Enabled()
  return (
    <a
      href={playStoreUrl(campaign, { referrer: v2 })}
      target="_blank"
      rel="noopener"
      onClick={() => {
        trackEvent('play_page_cta_click', { puzzle_type: campaign })
        if (v2 && !counted) webPlay.cta(campaign)
      }}
      className={`inline-flex items-center justify-center gap-2 bg-black hover:bg-gray-900 text-white font-semibold px-5 py-3 min-h-[48px] rounded-xl border border-white/30 transition-colors focus:outline-none focus-visible:ring-4 focus-visible:ring-white ${className}`}
    >
      <span aria-hidden="true">{'\u25B6'}</span>
      <span>{t('cta_play_store')}</span>
    </a>
  )
}

/**
 * "Play in Telegram": opens the bot (with the game when a slug is given). One GA event and one anonymous web_play_telegram event
 * per click (the second stays silent under Global Privacy Control / Do Not Track). The /start payload carries the surface label.
 */
export function TelegramButton({ slug, campaign, className = '' }) {
  const { t } = usePlayLang()
  const search = typeof window !== 'undefined' ? window.location.search : ''
  const src = telegramSrc(slug ? 'web_game' : 'web_index', search)
  return (
    <a
      href={telegramBotUrl(slug, src)}
      target="_blank"
      rel="noopener"
      onClick={() => {
        trackEvent('play_page_telegram_click', { puzzle_type: campaign || slug || 'index' })
        webPlay.telegram(slug || 'index', src)
      }}
      className={`inline-flex items-center justify-center gap-2 bg-sky-500 hover:bg-sky-400 text-white font-semibold px-5 py-3 min-h-[48px] rounded-xl transition-colors focus:outline-none focus-visible:ring-4 focus-visible:ring-white ${className}`}
    >
      <span aria-hidden="true">{'\u2708'}</span>
      <span>{t('cta_telegram')}</span>
    </a>
  )
}

/** Light chrome for the public pages: no auth, no coins, no nav that needs a login. */
export default function PlayShell({ children }) {
  const { t } = usePlayLang()
  return (
    <div className="min-h-screen bg-gradient-to-br from-purple-600 via-purple-700 to-indigo-800 text-white">
      <header className="glass sticky top-0 z-40">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center justify-between">
          <Link to="/play" className="flex items-center gap-2 font-bold text-lg">
            <span className="w-7 h-7 bg-pink-500 rounded-full flex items-center justify-center text-sm" aria-hidden="true">?</span>
            RIDDLEVERSE
          </Link>
          <nav className="flex items-center gap-4 text-sm">
            <Link to="/play" className="hover:underline">{t('nav_all_games')}</Link>
            <Link to="/welcome?signin=1" className="hover:underline">{t('nav_sign_in')}</Link>
          </nav>
        </div>
      </header>
      <main className="max-w-3xl mx-auto px-4 py-6 space-y-6">{children}</main>
      <footer className="max-w-3xl mx-auto px-4 pb-10 text-sm text-white/70">
        <p>{t('footer_note')}</p>
      </footer>
    </div>
  )
}
