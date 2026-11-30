// Presentational pieces of "Challenge a friend" (web only, behind the build flag). Nothing here reads the URL: every number shown
// comes from already-validated integers formatted by formatSeconds, and every name from the catalog, so no raw input is ever echoed.
import { useState } from 'react'
import { Share2, Link as LinkIcon } from 'lucide-react'
import { formatSeconds } from '../../utils/challengeLink.js'
import { copyChallenge, shareChallenge } from '../../utils/challengeShare.js'

/** t.me share sheet carrying the challenge link (the text without the link goes in the message). */
export function telegramChallengeUrl(url, text) {
  const message = String(text).split(url).join('').trim()
  return `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(message)}`
}

const btnPrimary = 'inline-flex items-center gap-2 bg-white text-purple-800 px-5 min-h-[48px] rounded-xl font-semibold focus:outline-none focus-visible:ring-4 focus-visible:ring-white'
const btnGhost = 'inline-flex items-center gap-2 bg-white/15 hover:bg-white/25 px-5 min-h-[48px] rounded-xl font-semibold focus:outline-none focus-visible:ring-4 focus-visible:ring-white'

/** Shown to the person who opened a challenge link, above the puzzle. */
export function ChallengeBanner({ seconds, daily = false, onLeave }) {
  return (
    <section aria-label="Challenge" data-testid="challenge-banner" className="glass rounded-2xl p-4 space-y-2">
      <p className="text-lg font-bold">
        {daily ? "Your friend finished today's puzzle in " : 'Your friend finished this in '}
        <span className="font-mono">{formatSeconds(seconds)}</span>. Can you beat it?
      </p>
      <p className="text-sm text-white/80">
        {daily
          ? 'This is the web Daily. The Android app has its own boards, so only the web page plays the same puzzle.'
          : 'Same puzzle, same level. This challenge plays in the browser version only.'}
        {onLeave && (
          <> <button type="button" onClick={onLeave} className="underline font-semibold focus:outline-none focus-visible:ring-4 focus-visible:ring-white rounded">Play a different puzzle instead</button></>
        )}
      </p>
    </section>
  )
}

/** Daily link whose day has already passed. No target is shown, because the puzzle it names is gone. */
export function ChallengeStale({ number, todayNumber }) {
  return (
    <section aria-label="Challenge" data-testid="challenge-stale" className="glass rounded-2xl p-4 text-sm" role="status">
      This challenge was for Daily #{number}, which has ended. Today is Daily #{todayNumber}.
    </section>
  )
}

/** Both results, local only (nothing is sent anywhere). */
export function ChallengeResult({ mine, target }) {
  const line = mine.outcome === 'beat'
    ? `You beat it by ${mine.diff} ${mine.diff === 1 ? 'second' : 'seconds'}.`
    : mine.outcome === 'tie' ? 'A tie.' : `Not quite: ${mine.diff} ${mine.diff === 1 ? 'second' : 'seconds'} slower.`
  return (
    <section aria-label="Challenge result" data-testid="challenge-result" className="glass rounded-2xl p-5 text-center space-y-2" role="status">
      <div className="flex justify-center gap-8">
        <div><p className="text-sm text-white/70">You</p><p className="text-3xl font-extrabold font-mono">{formatSeconds(mine.seconds)}</p></div>
        <div><p className="text-sm text-white/70">Your friend</p><p className="text-3xl font-extrabold font-mono">{formatSeconds(target)}</p></div>
      </div>
      <p className="font-bold">{line}</p>
    </section>
  )
}

export function ChallengeRetry({ onRetry }) {
  return (
    <section aria-label="Challenge" data-testid="challenge-retry" className="glass rounded-2xl p-4 text-center space-y-3" role="status">
      <p className="font-bold">Not this time</p>
      <p className="text-white/90">It is the same puzzle, so you can try again.</p>
      <button type="button" onClick={onRetry} className={btnPrimary}>Try the same puzzle again</button>
    </section>
  )
}

/** "Challenge a friend": share sheet where available, else copy. `env` is injectable for tests. */
export function ChallengeShare({ title, text, url, seconds, heading = 'Challenge a friend', onCreated, env }) {
  const [status, setStatus] = useState('')
  const e = env || { navigator: typeof navigator !== 'undefined' ? navigator : undefined }
  const finish = (r) => {
    if (r === 'shared' || r === 'copied') {
      if (onCreated) onCreated(r === 'shared' ? 'share' : 'copy')
      setStatus(r === 'copied' ? 'Challenge copied. Paste it to a friend.' : 'Challenge sent.')
    } else if (r === 'failed') setStatus('Could not copy automatically. Select the text above and copy it.')
  }
  return (
    <section aria-label={heading} data-testid="challenge-share" className="glass rounded-2xl p-5 space-y-3">
      <h2 className="text-xl font-bold">{heading}</h2>
      <p className="text-white/90">Send your {formatSeconds(seconds)} to a friend. They get the same puzzle, and the answer stays hidden.</p>
      <pre className="glass rounded-xl p-3 text-sm whitespace-pre-wrap break-all select-all" aria-label="Challenge text">{text}</pre>
      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={async () => finish(await shareChallenge(e, { title, text }))} className={btnPrimary}>
          <Share2 size={18} aria-hidden="true" /> {heading}
        </button>
        <button type="button" onClick={async () => finish(await copyChallenge(e, text))} className={btnGhost}>
          <LinkIcon size={18} aria-hidden="true" /> Copy link
        </button>
        {url && (
          <a
            href={telegramChallengeUrl(url, text)}
            target="_blank"
            rel="noopener"
            onClick={() => { if (onCreated) onCreated('telegram') }}
            className={btnGhost}
          >
            <span aria-hidden="true">{'\u2708'}</span> Telegram
          </a>
        )}
      </div>
      <p role="status" aria-live="polite" className="text-sm text-white/80 min-h-[1.25rem]">{status}</p>
    </section>
  )
}
