// Dual Card payload reading: small and dependency free, so the component can load it eagerly while the fact tables and
// the generator (dualCardData.js) are fetched only when a puzzle has to be generated locally.
// ---------------------------------------------------------------------------------------------------------------
// Payload reading (shared by the component and the tests). Old payloads (no `variant`) give exactly the rows the
// component has always rendered: every key of the card except `name`, in order, nothing masked.
// ---------------------------------------------------------------------------------------------------------------
export function normalizeHidden(hidden) {
  const none = { a: new Set(), b: new Set() }
  if (!hidden) return none
  if (Array.isArray(hidden)) return { a: new Set(hidden), b: new Set(hidden) }
  return { a: new Set(hidden.a || []), b: new Set(hidden.b || []) }
}

export function cardRows(card, maskedKeys = new Set()) {
  return Object.entries(card || {})
    .filter(([k]) => k !== 'name')
    .map(([k, v]) => ({ key: k, value: v, masked: maskedKeys.has(k) }))
}

/** Everything the component needs from a parsed `question` object. */
export function readPayload(parsed, fallbackQuestion = '') {
  const variant = parsed?.variant === 'hidden' || parsed?.variant === 'units' ? parsed.variant : 'plain'
  const hidden = variant === 'hidden' ? normalizeHidden(parsed.hidden) : normalizeHidden(null)
  return {
    variant,
    category: parsed?.category || '',
    cardA: parsed?.cardA || {},
    cardB: parsed?.cardB || {},
    comparison: parsed?.comparison || (typeof fallbackQuestion === 'string' ? fallbackQuestion : ''),
    hiddenA: hidden.a,
    hiddenB: hidden.b,
    units: variant === 'units' && parsed.units ? parsed.units : null,
    explain: parsed?.explain || '',
  }
}
