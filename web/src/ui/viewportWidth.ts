/**
 * Chrome on an iPad can keep laying the page out at the width it had before the iPad was turned: on an iPad Air
 * 13-inch turned to landscape (1 Dec), the window was 1366 wide but every page stayed 1024 wide, with a blank strip
 * down the right. The browser still reports the new window width in window.outerWidth while innerWidth keeps the old
 * one, and an explicit viewport width equal to the window's makes it lay the page out again at the right width.
 *
 * Only on iPhones and iPads, only for that exact mismatch (the page at one side of the screen while the window is at
 * the other), and never while the person has zoomed in. Once a width is set it follows the window as the device
 * turns. Each correction is checked: the page must be laid out at the window's width, at 100%. innerWidth is not
 * part of that check, because in this bug it can keep the old width after the page is fixed. A correction that does
 * not hold is put back, and that reading is not corrected again. A run of corrections faster than anyone can turn a
 * device means something keeps undoing them: the viewport is put back and the fix stops.
 */
export type ViewportReading = {
  innerWidth: number
  outerWidth: number
  /** visualViewport.scale: 1 at 100%, more when zoomed in. */
  scale: number
  screenW: number
  screenH: number
}

const near = (a: number, b: number, tol = 1.5) => Math.abs(a - b) <= tol

/**
 * The width to lay the page out at, or null to leave the viewport alone. `applied` is the width set earlier (0 for
 * none): once set, it follows the window (the device turned back, or the window was resized).
 */
export function staleViewportWidth(r: ViewportReading, applied: number): number | null {
  const { innerWidth: inner, outerWidth: outer, scale } = r
  if (!(inner > 0) || !(outer > 0) || !(scale > 0)) return null
  if (scale > 1.01) return null // zoomed in by the person: never fight that
  if (applied > 0) return near(outer, applied, 1) ? null : Math.round(outer)
  const short = Math.min(r.screenW, r.screenH)
  const long = Math.max(r.screenW, r.screenH)
  if (!(short > 0) || near(short, long)) return null
  const stuck = (near(inner, short) && near(outer, long)) || (near(inner, long) && near(outer, short))
  if (!stuck) return null
  // At 100%, or fitted to the window (the old, wider layout shrunk into a narrower window).
  const fitted = near(scale, 1, 0.01) || near(scale, outer / inner, 0.01)
  return fitted ? Math.round(outer) : null
}

/** iPhone, iPod or iPad (iPadOS reports a Mac with touch points). */
export function isAppleTouch(ua: string, maxTouchPoints: number): boolean {
  return /iP(ad|hone|od)/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1)
}

/** The viewport content with its width replaced: "width=device-width, …" → "width=1366, …". */
export function withWidth(content: string, width: number): string {
  return /width\s*=\s*[^,;]+/i.test(content) ? content.replace(/width\s*=\s*[^,;]+/i, `width=${width}`) : `width=${width}, ${content}`
}

/**
 * Did the correction hold: the page laid out (documentElement.clientWidth) at the window's width, at 100%? A page
 * given a width wider than its real window comes out shrunk (scale under 1) in WebKit, which is what this catches.
 */
export function corrected(r: { scale: number; outerWidth: number; layoutWidth: number }, width: number): boolean {
  return near(r.scale, 1, 0.02) && near(r.layoutWidth, width) && near(r.outerWidth, width)
}

const SETTLE_MS = 250 // the window's own size updates arrive after the resize and orientation events
const POLL_MS = 1000 // in case the browser fires no event at all for the turn
/** When to look again after a correction (ms after it): a busy page can take a moment to lay out again. */
const VERIFY_AT_MS = [400, 900, 1800]
/** More corrections than a person can cause by turning the device: something keeps undoing them. */
const LOOP_LIMIT = 8
const LOOP_WINDOW_MS = 8000

export type ViewportFixState = { applied: number; rejected: string[]; last: string; stopped: boolean }

/** Watches the window and corrects a stale page width (see above). Returns a function that stops and restores. */
export function keepViewportWidth(win: Window = window): () => void {
  const doc = win.document
  const root = doc.documentElement
  const meta = doc.querySelector<HTMLMetaElement>('meta[name="viewport"]')
  const nav = win.navigator
  const debug = new URLSearchParams(win.location?.search ?? '').has('vpdebug')
  const active = !!meta && isAppleTouch(nav.userAgent, nav.maxTouchPoints ?? 0)
  if (!active && !debug) return () => undefined

  const original = meta?.getAttribute('content') ?? ''
  const state: ViewportFixState = { applied: 0, rejected: [], last: active ? 'watching' : 'not an iPhone or iPad: off', stopped: false }
  ;(win as unknown as { __viewportFix?: ViewportFixState }).__viewportFix = state
  let settle: ReturnType<typeof setTimeout> | undefined
  let verify: ReturnType<typeof setTimeout> | undefined
  let verifying = false
  let corrections: number[] = []
  const readout = debug ? debugReadout(win) : null

  const read = (): ViewportReading => ({
    innerWidth: win.innerWidth,
    outerWidth: win.outerWidth,
    scale: win.visualViewport?.scale ?? 1,
    screenW: win.screen?.width ?? 0,
    screenH: win.screen?.height ?? 0,
  })
  const busy = () => {
    const d = doc as Document & { webkitFullscreenElement?: Element | null }
    return doc.hidden || !!doc.fullscreenElement || !!d.webkitFullscreenElement
  }
  const show = () => readout?.(read(), state, meta?.getAttribute('content') ?? '(no viewport tag)')
  const setWidth = (width: number) => {
    meta?.setAttribute('content', withWidth(original, width))
    // A numeric width can bring back double-tap zoom and its tap delay in WebKit; pinch zoom stays.
    if (root?.style) root.style.touchAction = 'manipulation'
    state.applied = width
  }
  const putBack = () => {
    meta?.setAttribute('content', original)
    if (root?.style) root.style.touchAction = ''
    state.applied = 0
  }

  const check = () => {
    if (!active || !meta || state.stopped || verifying || busy()) return show()
    const r = read()
    const width = staleViewportWidth(r, state.applied)
    const key = `${Math.round(r.outerWidth)}/${Math.round(r.innerWidth)}`
    // A rejected reading is never corrected from scratch; a width already set still follows the window.
    if (width === null || (state.applied === 0 && state.rejected.includes(key))) return show()
    const now = Date.now()
    corrections = corrections.filter((t) => now - t < LOOP_WINDOW_MS)
    if (corrections.length >= LOOP_LIMIT) {
      putBack()
      state.stopped = true
      state.last = `stopped: ${LOOP_LIMIT} corrections in ${LOOP_WINDOW_MS / 1000} s, faster than anyone turns a device`
      return show()
    }
    corrections.push(now)
    setWidth(width)
    state.last = `set width=${width} (window ${Math.round(r.outerWidth)}, page ${Math.round(r.innerWidth)})`
    verifyStep(width, key, 0)
    show()
  }

  const verifyStep = (width: number, key: string, step: number, shrunkBefore = false) => {
    verifying = true
    clearTimeout(verify)
    verify = setTimeout(() => {
      const after = read()
      const layoutWidth = root?.clientWidth ?? 0
      const done = (note: string) => {
        verifying = false
        state.last += note
        show()
        schedule() // anything that changed while this was being checked
      }
      if (!near(after.outerWidth, width)) return done(': the window changed meanwhile, following it')
      if (corrected({ ...after, layoutWidth }, width)) return done(': fixed')
      // Laid out at the width but shrunk to fit, twice: the window really is narrower. Not laid out yet: wait longer.
      const shrunk = near(layoutWidth, width) && after.scale < 0.98
      if (step + 1 < VERIFY_AT_MS.length && !(shrunk && shrunkBefore)) return verifyStep(width, key, step + 1, shrunk)
      // The window stayed put and the page still isn't at its width at 100%: not the stale-width case. Put it back.
      putBack()
      state.rejected.push(key)
      done(`: put back (layout ${Math.round(layoutWidth)}, window ${Math.round(after.outerWidth)}, ${after.scale.toFixed(2)}x)`)
    }, VERIFY_AT_MS[step] - (step > 0 ? VERIFY_AT_MS[step - 1] : 0))
  }

  const schedule = () => {
    clearTimeout(settle)
    settle = setTimeout(check, SETTLE_MS)
  }

  const off = new AbortController()
  const opts = { signal: off.signal }
  win.addEventListener('resize', schedule, opts)
  win.addEventListener('orientationchange', schedule, opts)
  win.addEventListener('pageshow', schedule, opts)
  win.visualViewport?.addEventListener('resize', schedule, opts)
  win.screen?.orientation?.addEventListener?.('change', schedule, opts)
  doc.addEventListener('visibilitychange', schedule, opts)
  // At once on load: a page reloaded in landscape otherwise shows the stale width for a moment before the first check.
  check()
  schedule()
  const poll = setInterval(check, POLL_MS)

  return () => {
    off.abort()
    clearTimeout(settle)
    clearTimeout(verify)
    clearInterval(poll)
    if (state.applied) putBack()
  }
}

/** ?vpdebug: a small box with the numbers this works from, to check it on a device. Text only. */
function debugReadout(win: Window): (r: ViewportReading, s: ViewportFixState, content: string) => void {
  const box = win.document.createElement('div')
  box.setAttribute('aria-hidden', 'true')
  box.style.cssText =
    'position:fixed;left:8px;bottom:8px;z-index:2147483647;max-width:min(92vw,420px);padding:8px 10px;border-radius:8px;' +
    'background:rgba(11,31,51,.88);color:#fff;font:12px/1.4 ui-monospace,Menlo,monospace;white-space:pre-wrap;pointer-events:none'
  win.document.body.appendChild(box)
  // Two hidden boxes measure what 100dvh and 100vh come to on this device right now.
  const probe = (unit: string) => {
    const el = win.document.createElement('div')
    el.setAttribute('aria-hidden', 'true')
    el.style.cssText = `position:fixed;top:0;left:0;width:1px;height:100${unit};visibility:hidden;pointer-events:none`
    win.document.body.appendChild(el)
    return el
  }
  const dvh = probe('dvh')
  const vh = probe('vh')
  return (r, s, content) => {
    const o = win.screen?.orientation
    const de = win.document.documentElement
    const vv = win.visualViewport
    box.textContent = [
      `page ${r.innerWidth} x ${win.innerHeight} · window ${r.outerWidth} x ${win.outerHeight}`,
      `zoom ${r.scale.toFixed(2)} · screen ${r.screenW} x ${r.screenH} · ${o ? `${o.type} ${o.angle}°` : 'no screen.orientation'}`,
      `layout ${de.clientWidth} x ${de.clientHeight} · visible ${Math.round(vv?.width ?? 0)} x ${Math.round(vv?.height ?? 0)} · viewport "${content}"`,
      `100dvh ${dvh.offsetHeight} · 100vh ${vh.offsetHeight} · page ${de.scrollWidth} x ${de.scrollHeight} · scrolled ${Math.round(win.scrollX)}, ${Math.round(win.scrollY)}`,
      `fix: ${s.last}${s.rejected.length ? ` · left alone: ${s.rejected.join(', ')}` : ''}`,
    ].join('\n')
  }
}
