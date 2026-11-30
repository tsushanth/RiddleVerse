import { useEffect, useMemo, useRef, useState, useCallback } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { RefreshCw } from 'lucide-react'
import PlayShell, { PlayStoreButton, TelegramButton } from '../components/play/PlayShell'
import PuzzleRenderer from '../components/puzzles/PuzzleRenderer'
import { PLAY_GAMES, getPlayGame, playGameDescription, playGameTitle } from '../utils/playCatalog'
import { startsNextRoundOnAnswer } from '../utils/playRound'
import TutorialPlayer from '../components/tutorial/TutorialPlayer'
import { getTutorial } from '../components/tutorial/tutorialData'
import { markTutorialSeen, shouldAutoOpenTutorial } from '../utils/tutorialSeen'
import { applyPageMeta } from '../utils/pageMeta'
import { webPlay, createRoundTracker } from '../utils/webPlayAnalytics'
import usePlayLang from '../hooks/usePlayLang'
import { parseTelegramContext, submitScore, telegramShareUrl } from '../utils/telegramPlay'
import { loadTelegramWebApp } from '../utils/telegramScript'
import { CHALLENGE_LINKS_ENABLED } from '../utils/challengeFlag'
import usePlayChallenge from '../hooks/usePlayChallenge'
import { ChallengeBanner, ChallengeResult, ChallengeRetry, ChallengeShare } from '../components/play/Challenge'

const DIFFICULTY_LABEL = { 1: 'easy', 2: 'medium', 3: 'hard' }

const LEVELS = [
  { level: 1, label: 'Easy' },
  { level: 2, label: 'Medium' },
  { level: 3, label: 'Hard' },
]

// Public, no-login page. The game is the same web port the signed-in app uses; it runs entirely in the
// browser from a local seed. Nothing here calls the backend or needs a token.
export default function PlayGamePage() {
  const { type } = useParams()
  const game = getPlayGame(type)
  if (!game) return <Navigate to="/play" replace />
  return <PlayGame key={game.slug} game={game} />
}

// `challengeEnabled` is the build flag; tests pass it explicitly.
export function PlayGame({ game, challengeEnabled = CHALLENGE_LINKS_ENABLED }) {
  const [difficulty, setDifficulty] = useState(1)
  const [round, setRound] = useState(0)
  const [finishedOnce, setFinishedOnce] = useState(false)
  // Guided sample-board tutorial: opens by itself on the first visit to a game that has one, and from the button.
  const tutorial = getTutorial(game.slug)
  const [tutorialOpen, setTutorialOpen] = useState(false)
  useEffect(() => {
    if (tutorial && shouldAutoOpenTutorial(game.slug)) setTutorialOpen(true)
  }, [game.slug, tutorial])
  const closeTutorial = useCallback(() => { markTutorialSeen(game.slug); setTutorialOpen(false) }, [game.slug])

  useEffect(() => {
    applyPageMeta({ title: playGameTitle(game), description: playGameDescription(game), path: `/play/${game.slug}` })
  }, [game])

  // "Challenge a friend" (web only, off unless the build flag is set): inert when off.
  const challenge = usePlayChallenge({ game, enabled: challengeEnabled, analytics: webPlay })

  // A fresh puzzleId per round gives every game a fresh seed.
  const puzzle = useMemo(
    () => challenge.decorate({
      puzzleId: `web-guest-${game.slug}-${round}-${difficulty}-${Math.random().toString(36).slice(2, 10)}`,
      puzzleType: game.slug,
      question: '',
      answer: '',
      hint: '',
      options: [],
      timer: '1:30',
      difficulty,
    }),
    [game.slug, round, difficulty, challenge.decorate]
  )

  // Anonymous page measurement (view / start / complete / Play CTA); sends nothing when GPC or DNT is on.
  const tracker = useMemo(() => createRoundTracker(webPlay, game.slug), [game.slug])
  // The four grid games ship their own difficulty chips and New puzzle control; do not double them up.
  const selfManaged = game.category === 'grid'
  // Grid games own their difficulty chips, so no difficulty label for them.
  const diffLabel = selfManaged ? undefined : DIFFICULTY_LABEL[difficulty]
  const diffRef = useRef(diffLabel)
  diffRef.current = diffLabel
  useEffect(() => { webPlay.view(game.slug) }, [game.slug])
  useEffect(() => { tracker.reset() }, [tracker, puzzle.puzzleId])
  const { clearSent } = challenge
  useEffect(() => { clearSent() }, [clearSent, puzzle.puzzleId])
  const onInteract = useCallback(() => tracker.interact(diffRef.current), [tracker])

  // Opened from the Telegram bot (Mini App): report the finished round with Telegram's signed initData; the server scores it.
  const { t } = usePlayLang()
  const tg = useMemo(() => parseTelegramContext(window.location.search, window.location.hash), [])
  const tgApp = useRef(null)
  const [tgResult, setTgResult] = useState(null)
  useEffect(() => {
    if (!tg.fromTelegram) return
    loadTelegramWebApp().then((app) => { tgApp.current = app; try { app && app.ready(); app && app.expand() } catch { /* ignore */ } })
  }, [tg.fromTelegram])

  const puzzleRef = useRef(puzzle)
  puzzleRef.current = puzzle
  const advance = startsNextRoundOnAnswer(game)
  const onAnswer = useCallback((isCorrect) => {
    setFinishedOnce(true)
    const round = tracker.answered(isCorrect, diffRef.current)
    challenge.onAnswer(isCorrect, round, puzzleRef.current)
    // Continue on a finished classic game starts a fresh board (a new puzzle id remounts the game).
    if (advance) setRound((r) => r + 1)
    if (round && tg.fromTelegram && tgApp.current && tgApp.current.initData) {
      submitScore({ initData: tgApp.current.initData, fetch: (...a) => fetch(...a) }, { slug: game.slug, difficulty: round.difficulty, durationMs: round.durationMs, ctx: tg.ctx })
        .then((r) => { if (r) setTgResult(r) })
    }
  }, [tracker, tg, game.slug, advance, challenge.onAnswer])
  const others = PLAY_GAMES.filter((g) => g.slug !== game.slug && g.category === game.category)
  const more = others.length ? others : PLAY_GAMES.filter((g) => g.slug !== game.slug).slice(0, 4)

  return (
    <PlayShell>
      <nav aria-label="Breadcrumb" className="text-sm text-white/70">
        <Link to="/play" className="hover:underline">Play</Link> <span aria-hidden="true">/</span> {game.name}
      </nav>

      <h1 className="text-3xl font-extrabold">Play {game.name} online, free</h1>

      {challenge.incoming && (
        <ChallengeBanner
          seconds={challenge.incoming.seconds}
          onLeave={() => { challenge.leave(); setRound((r) => r + 1); setFinishedOnce(false) }}
        />
      )}

      {tutorial && (
        <div>
          <button
            type="button"
            onClick={() => setTutorialOpen(true)}
            className="inline-flex items-center gap-2 glass rounded-xl px-4 min-h-[44px] font-semibold focus:outline-none focus-visible:ring-4 focus-visible:ring-white"
          >
            <span aria-hidden="true">{'\u25b6'}</span> Show me how to play
          </button>
        </div>
      )}

      {!selfManaged && !challenge.incoming && (
      <div className="glass rounded-2xl p-3 flex items-center gap-2" role="group" aria-label="Difficulty">
        <span className="text-sm text-white/70 pr-1">Difficulty</span>
        {LEVELS.map(({ level, label }) => (
          <button
            key={level}
            type="button"
            aria-pressed={difficulty === level}
            onClick={() => { setDifficulty(level); setFinishedOnce(false) }}
            className={`flex-1 min-h-[44px] rounded-xl text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-4 focus-visible:ring-white ${
              difficulty === level ? 'bg-white text-purple-800' : 'bg-white/10 hover:bg-white/20'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      )}

      <div className="glass rounded-2xl p-4 sm:p-6" onPointerDownCapture={onInteract} onKeyDownCapture={onInteract}>
        <PuzzleRenderer key={`${puzzle.puzzleId}${challenge.attempt ? `-try${challenge.attempt}` : ''}`} puzzleType={game.slug} puzzle={puzzle} onAnswer={onAnswer} />
      </div>

      {challenge.incoming && challenge.failed && (
        <ChallengeRetry onRetry={() => { challenge.retry(); tracker.reset() }} />
      )}
      {challenge.incoming && challenge.mine && <ChallengeResult mine={challenge.mine} target={challenge.incoming.seconds} />}
      {challenge.share && (
        <ChallengeShare
          title={challenge.share.title}
          text={challenge.share.text}
          url={challenge.share.url}
          seconds={challenge.share.seconds}
          heading={challenge.incoming ? 'Challenge a friend back' : 'Challenge a friend'}
          onCreated={challenge.created}
        />
      )}

      <div className="flex flex-wrap gap-3 items-center">
        {!selfManaged && !challenge.incoming && (
          <button
            type="button"
            onClick={() => { setRound((r) => r + 1); setFinishedOnce(false) }}
            className="inline-flex items-center gap-2 bg-white/15 hover:bg-white/25 px-4 min-h-[44px] rounded-xl font-semibold focus:outline-none focus-visible:ring-4 focus-visible:ring-white"
          >
            <RefreshCw size={18} aria-hidden="true" /> New puzzle
          </button>
        )}
        <span className="contents" onClickCapture={() => webPlay.cta(game.slug)}>
          <PlayStoreButton campaign={game.slug} />
        </span>
        {!tg.fromTelegram && <TelegramButton slug={game.slug} />}
      </div>

      {!tg.fromTelegram && <p className="text-sm text-white/80">{t('telegram_blurb')}</p>}

      {tgResult && (
        <p role="status" className="glass rounded-xl p-4 text-sm font-semibold">
          {t('score_result', { score: tgResult.score, best: tgResult.best })}
        </p>
      )}
      {finishedOnce && !challenge.share && (
        <a
          href={telegramShareUrl(game.slug, t('share_message', { game: game.name }))}
          target="_blank"
          rel="noopener"
          className="inline-flex items-center gap-2 glass rounded-xl px-4 min-h-[44px] font-semibold focus:outline-none focus-visible:ring-4 focus-visible:ring-white"
        >
          <span aria-hidden="true">{'\u2708'}</span> {t('cta_share')}
        </a>
      )}

      {finishedOnce && (
        <p role="status" className="glass rounded-xl p-4 text-sm">
          Nice. Want more? Start another round, or take {game.name} and the other RiddleVerse puzzles with you on Android.
        </p>
      )}

      <section className="glass rounded-2xl p-5 space-y-3">
        <h2 className="text-xl font-bold">About {game.name}</h2>
        <p className="text-white/90">{game.description}</p>
        <h2 className="text-xl font-bold pt-2">How to play {game.name}</h2>
        <ol className="list-decimal pl-6 space-y-1 text-white/90">
          {game.howToPlay.map((s) => <li key={s}>{s}</li>)}
        </ol>
        <p className="text-white/90"><strong>Tip:</strong> {game.tip}</p>
      </section>

      <section aria-labelledby="more-games" className="space-y-3">
        <h2 id="more-games" className="text-xl font-bold">More free puzzle games</h2>
        <ul className="flex flex-wrap gap-2">
          {more.map((g) => (
            <li key={g.slug}>
              <Link to={`/play/${g.slug}`} className="glass inline-block rounded-xl px-4 py-2 hover:bg-white/25">{g.name}</Link>
            </li>
          ))}
          <li><Link to="/play" className="glass inline-block rounded-xl px-4 py-2 hover:bg-white/25">All games</Link></li>
        </ul>
      </section>
      {tutorialOpen && tutorial && <TutorialPlayer tutorial={tutorial} onClose={closeTutorial} />}
    </PlayShell>
  )
}
