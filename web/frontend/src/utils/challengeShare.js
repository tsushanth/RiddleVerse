// Hands a challenge to the share sheet where there is one, otherwise copies it. Dependencies are injected so node tests can drive it.
// Resolves to 'shared' | 'copied' | 'cancelled' | 'failed'. Never throws.
export async function shareChallenge(env, { title, text }) {
  const nav = env && env.navigator
  if (nav && typeof nav.share === 'function') {
    try {
      await nav.share({ title, text })
      return 'shared'
    } catch (e) {
      if (e && e.name === 'AbortError') return 'cancelled' // the player closed the sheet: nothing was sent, nothing to copy
      // any other failure (no permission, unsupported data): fall through to copy
    }
  }
  return copyChallenge(env, text)
}

export async function copyChallenge(env, text) {
  try {
    const clip = env && env.navigator && env.navigator.clipboard
    if (clip && typeof clip.writeText === 'function') {
      await clip.writeText(text)
      return 'copied'
    }
  } catch { /* fall through */ }
  return 'failed'
}
