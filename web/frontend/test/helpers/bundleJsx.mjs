// Test helper: load a React component module (.jsx) in plain node, without a DOM and without react-dom.
// esbuild (already installed with vite) bundles the entry, JSX is compiled to plain objects ({ type, props, children }),
// and 'react' is replaced by a tiny hook recorder, so a test can call a component function, read the element it returns
// (for example the onClick of the <a>) and run the effects it registered. Everything the page imports for rendering
// (router, icons, puzzles, firebase, page meta, the analytics singleton, the language hook) is replaced by a stub or a recorder.
// The recorders write to globalThis.__rt: { calls: [[name, ...args]], effects: [{ fn, deps }] }.
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'

const REAL = (p) => fileURLToPath(new URL(`../../src/${p}`, import.meta.url))

// An ES module stub: every listed name (and default) is a no-op function.
const stub = (...names) => `const f = () => undefined\nexport default f\n${names.map((n) => `export const ${n} = f`).join('\n')}`
const REACT_SHIM = `
const rt = () => globalThis.__rt
export const useState = (init) => [typeof init === 'function' ? init() : init, () => {}]
export const useRef = (v) => ({ current: v })
export const useMemo = (fn) => fn()
export const useCallback = (fn) => fn
export const useEffect = (fn, deps) => { rt().effects.push({ fn, deps }) }
export default { useState, useRef, useMemo, useCallback, useEffect }
`
const FIREBASE = `export const trackEvent = (...a) => { globalThis.__rt.calls.push(['trackEvent', ...a]) }`
const WEBPLAY = `
const rec = (name) => (...a) => { globalThis.__rt.calls.push(['webPlay.' + name, ...a]) }
export const webPlay = { view: rec('view'), start: rec('start'), complete: rec('complete'), cta: rec('cta'), telegram: rec('telegram') }
export const createRoundTracker = () => ({ interact() {}, answered() {}, reset() {} })
`
const LANG = `export default function usePlayLang() { return { lang: 'en', t: (k) => k } }`

const MOCKS = [
  [/^react$/, REACT_SHIM, 'js'],
  [/^react-router-dom$/, stub('Link', 'useParams', 'useNavigate'), 'js'],
  [/^lucide-react$/, stub('Flame', 'Share2', 'Download', 'Timer'), 'js'],
  [/services\/firebase(\.js)?$/, FIREBASE, 'js'],
  [/utils\/webPlayAnalytics(\.js)?$/, WEBPLAY, 'js'],
  [/hooks\/usePlayLang(\.js)?$/, LANG, 'js'],
  // heavy or DOM-touching modules a page imports only for rendering
  [/components\/play\/StarterPuzzle(\.jsx)?$/, stub(), 'js'],
  [/components\/puzzles\/PuzzleRenderer(\.jsx)?$/, stub(), 'js'],
  [/utils\/pageMeta(\.js)?$/, stub('applyPageMeta'), 'js'],
  [/utils\/starterPuzzle(\.js)?$/, stub('isNewVisitor'), 'js'],
]

/** Bundles `src/<entry>` with the mocks above and returns its module namespace. `extraMocks` = [[regex, source]] tried first. */
export async function loadJsx(entry, extraMocks = []) {
  const mocks = [...extraMocks.map(([re, src]) => [re, src, 'js']), ...MOCKS]
  const plugin = {
    name: 'rv-test-mocks',
    setup(b) {
      b.onResolve({ filter: /.*/ }, (args) => {
        if (args.kind === 'entry-point') return null
        const hit = mocks.findIndex(([re]) => re.test(args.path))
        return hit === -1 ? null : { path: args.path, namespace: 'rv-mock', pluginData: hit }
      })
      b.onLoad({ filter: /.*/, namespace: 'rv-mock' }, (args) => ({ contents: mocks[args.pluginData][1], loader: mocks[args.pluginData][2], resolveDir: process.cwd() }))
    },
  }
  const out = await build({
    entryPoints: [REAL(entry)],
    bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
    jsx: 'transform', jsxFactory: '__h', jsxFragment: '__Frag',
    banner: { js: "const __h = (type, props, ...children) => ({ type, props: props || {}, children }); const __Frag = Symbol('fragment');" },
    define: { 'import.meta.env': '{}', 'process.env.NODE_ENV': '"test"' },
    plugins: [plugin],
  })
  const code = out.outputFiles[0].text
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)
}

/** Fresh recorder state plus a fake document: `marker` = value of <meta name="rv-play-seo"> or undefined for no marker. */
export function freshRuntime(marker) {
  globalThis.__rt = { calls: [], effects: [] }
  globalThis.document = {
    head: { querySelector: (sel) => (sel === 'meta[name="rv-play-seo"]' && marker !== undefined ? { getAttribute: () => marker } : null) },
  }
  return globalThis.__rt
}

/** Runs the effects a component registered (timers stubbed so nothing keeps running) and returns the recorded calls. */
export function runEffects(rt) {
  const { setInterval: si, clearInterval: ci } = globalThis
  globalThis.setInterval = () => 0
  globalThis.clearInterval = () => {}
  try { for (const e of rt.effects) e.fn() } finally { globalThis.setInterval = si; globalThis.clearInterval = ci }
  return rt.calls
}
