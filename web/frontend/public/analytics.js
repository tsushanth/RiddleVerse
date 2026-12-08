/* Visit counting for the PUBLIC pages of puzzleverseai.com, with Gaugemint (https://guagemint.com, our own cookieless counter).
 * The spelling "guagemint" is deliberate. No cookie, no id, nothing stored in the browser by this file or by the tag it adds.
 *
 * Which pages: only the list in INCLUDE. The signed-in app (/, /puzzle/*, /leaderboard, /settings, /browse, /create, /daily, /badges,
 * /game/*, /coins) and /admin are not on it, so the tag sends nothing for them even though the app is a single-page app that
 * shares this index.html with the public pages.
 *
 * Links that carry a secret are never counted: /play?session_id=<id> (host-controlled game session) and the Telegram Mini App links
 * (?tgctx=, tgWebAppStartParam, #tgWebAppData=). On those the tag is not added at all, so the address never leaves the browser.
 *
 * Internal traffic: open any page once with ?rv_ignore=1 to exclude this browser (?rv_ignore=0 turns it back on). That writes
 * localStorage plausible_ignore=true, the key the Gaugemint script reads, and removes the parameter from the address bar.
 *
 * Do Not Track and Global Privacy Control are honoured by the Gaugemint script itself (it sends nothing). Never throws.
 */
(function (root) {
  var DOMAIN = 'puzzleverseai.com'
  var SRC = 'https://guagemint.com/js/script.exclusions.js'
  // Gaugemint pattern syntax: "*" is one path segment, a trailing slash is ignored.
  var INCLUDE = ['/welcome', '/play', '/play/*', '/privacy', '/terms', '/delete-account']
  var OPT_OUT_KEY = 'plausible_ignore'
  var OPT_OUT_PARAM = 'rv_ignore'
  var SECRET_QUERY = ['session_id', 'tgctx', 'tgWebAppStartParam']

  function hasSecret(search, hash) {
    var q, h
    try { q = new URLSearchParams(search || ''); h = new URLSearchParams(String(hash || '').replace(/^#/, '')) } catch (e) { return true }
    for (var i = 0; i < SECRET_QUERY.length; i++) if (q.has(SECRET_QUERY[i]) || h.has(SECRET_QUERY[i])) return true
    return h.has('tgWebAppData')
  }

  function applyFlag(loc, storage, history) {
    try {
      var p = new URLSearchParams(loc.search || '')
      var v = p.get(OPT_OUT_PARAM)
      if (v !== '1' && v !== '0') return
      if (v === '1') storage.setItem(OPT_OUT_KEY, 'true'); else storage.removeItem(OPT_OUT_KEY)
      p.delete(OPT_OUT_PARAM)
      var rest = p.toString()
      history.replaceState(null, '', loc.pathname + (rest ? '?' + rest : '') + (loc.hash || ''))
    } catch (e) { /* storage blocked: nothing to do */ }
  }

  function run(win, doc) {
    try {
      var loc = win.location
      applyFlag(loc, win.localStorage, win.history)
      if (hasSecret(loc.search, loc.hash)) return false
      var s = doc.createElement('script')
      s.defer = true
      s.setAttribute('data-domain', DOMAIN)
      s.setAttribute('data-include', INCLUDE.join(','))
      s.src = SRC
      doc.head.appendChild(s)
      return true
    } catch (e) { return false }
  }

  var api = { DOMAIN: DOMAIN, SRC: SRC, INCLUDE: INCLUDE, hasSecret: hasSecret, applyFlag: applyFlag, run: run }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else if (root && root.document) run(root, root.document)
})(typeof window !== 'undefined' ? window : undefined)
