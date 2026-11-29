// Whether the server turned on the second round of /play changes (backend flag PLAY_SEO_V2). The server tells the browser app by
// adding <meta name="rv-play-seo" content="2"> to the /play pages it renders; without the marker everything behaves as before.
// Free of imports and top-level browser globals so node tests can load it.
export function playSeoV2Enabled(doc) {
  try {
    const d = doc === undefined ? (typeof document !== 'undefined' ? document : null) : doc
    const el = d && d.head && d.head.querySelector('meta[name="rv-play-seo"]')
    return Boolean(el) && el.getAttribute('content') === '2'
  } catch {
    return false
  }
}
