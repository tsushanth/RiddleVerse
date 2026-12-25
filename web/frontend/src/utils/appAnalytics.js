// Product analytics for the SIGNED-IN web app only (PostHog). The public pages (/welcome, /play*, /privacy, /terms,
// /delete-account) never load this: they are counted by public/analytics.js (Gaugemint) instead. See the analytics standard.
//
// Off unless VITE_POSTHOG_KEY is set at build time: no key means posthog-js is never even downloaded (dynamic import).
// No autocapture, no automatic pageviews, no session recording, profiles only for identified users, identified by the
// internal Firebase uid (never email or name). Every event carries app = 'riddleverse' and surface = 'app'.
// Free of top-level browser globals so node tests can load it.

export const APP = 'riddleverse'
export const SURFACE = 'app'
export const DEFAULT_HOST = 'https://us.i.posthog.com'
export const OPT_OUT_KEY = 'plausible_ignore' // same flag public/analytics.js sets with ?rv_ignore=1; marks staff browsers

export function posthogOptions(host = DEFAULT_HOST) {
  return {
    api_host: host || DEFAULT_HOST,
    person_profiles: 'identified_only',
    autocapture: false,
    capture_pageview: false,
    capture_pageleave: false,
    disable_session_recording: true,
    capture_exceptions: true,
  }
}

export function superProperties(internal) {
  return { app: APP, surface: SURFACE, internal: Boolean(internal) }
}

/** The address of a page view: origin and path only, never the query or the fragment. */
export function pageUrl(loc) {
  return `${loc.origin}${loc.pathname}`
}

/** True when this browser carries the internal-traffic flag. */
export function isInternalBrowser(storage) {
  try { return storage.getItem(OPT_OUT_KEY) === 'true' } catch { return false }
}

/**
 * createAppAnalytics({ key, host, load, storage, loc })
 * load() resolves to the posthog object (the app passes () => import('posthog-js').then((m) => m.default)).
 * Every method is a no-op without a key and never throws.
 */
export function createAppAnalytics({ key, host, load, storage, loc } = {}) {
  let ready = null
  const start = () => {
    if (!key || typeof load !== 'function') return null
    if (!ready) {
      ready = Promise.resolve()
        .then(load)
        .then((ph) => {
          ph.init(key, posthogOptions(host))
          ph.register(superProperties(isInternalBrowser(storage)))
          return ph
        })
        .catch(() => null)
    }
    return ready
  }
  const run = (fn) => { const p = start(); if (p) p.then((ph) => { try { if (ph) fn(ph) } catch { /* never break the app */ } }) }
  return {
    enabled: Boolean(key),
    identify: (uid) => { if (uid) run((ph) => ph.identify(String(uid))) },
    pageview: () => run((ph) => ph.capture('$pageview', { $current_url: pageUrl(loc) })),
    capture: (name, props) => run((ph) => ph.capture(name, props)),
    reset: () => run((ph) => ph.reset()),
  }
}

let shared = null
/** The app-wide instance, built on first use from the Vite environment. */
export function appAnalytics() {
  if (!shared) {
    const env = (typeof import.meta !== 'undefined' && import.meta.env) || {}
    shared = createAppAnalytics({
      key: env.VITE_POSTHOG_KEY,
      host: env.VITE_POSTHOG_HOST,
      load: () => import('posthog-js').then((m) => m.default),
      storage: typeof window !== 'undefined' ? window.localStorage : undefined,
      loc: typeof window !== 'undefined' ? window.location : { origin: '', pathname: '' },
    })
  }
  return shared
}
