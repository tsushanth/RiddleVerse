// "Challenge a friend" (web only) is OFF unless the frontend is built with VITE_CHALLENGE_LINKS=1.
// It is a build-time constant on purpose: with the flag off Vite folds it to `false`, so a normal build behaves as before
// and ships the same /play pages. Turning it on is a deliberate, reviewable build (see Dockerfile ARG, docs in the PR).
// Free of imports so node tests can load it (import.meta.env is undefined outside Vite).
function read() {
  try {
    return import.meta.env.VITE_CHALLENGE_LINKS === '1'
  } catch {
    return false
  }
}

export const CHALLENGE_LINKS_ENABLED = read()
