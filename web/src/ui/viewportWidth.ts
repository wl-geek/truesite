/**
 * Chrome on an iPad can keep laying the page out at the width it had before the iPad was turned: on an iPad Air
 * 13-inch turned to landscape (1 Dec), the window was 1366 wide but every page stayed 1024 wide, with a blank strip
 * down the right. The browser still reports the new window width in window.outerWidth while innerWidth keeps the old
 * one, and an explicit viewport width equal to the window's makes it lay the page out again at the right width.
 *
 * Only on iPhones and iPads, only for that exact mismatch (the page at one side of the screen while the window is at
 * the other), and never while the person has zoomed in. Each correction is checked a moment later: if the page did
 * not come out at the window's width at 100%, the viewport is put back and that size is left alone.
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

const SETTLE_MS = 250 // the window's own size updates arrive after the resize and orientation events
const VERIFY_MS = 400
/** More corrections than this within TRY_WINDOW_MS means something keeps undoing them: put the page back and stop. */
const MAX_TRIES = 4
const TRY_WINDOW_MS = 6_000

export type ViewportFixState = { applied: number; rejected: string[]; last: string }

/** Did the correction take: the page laid out at the window's width, at 100%, with the window agreeing? */
export function corrected(r: ViewportReading & { visibleWidth: number }, width: number): boolean {
  return near(r.scale, 1, 0.02) && near(r.innerWidth, width) && near(r.visibleWidth, width) && near(r.outerWidth, width)
}

/** Watches the window and corrects a stale page width (see above). Returns a function that stops and restores. */
export function keepViewportWidth(win: Window = window): () => void {
  const doc = win.document
  const meta = doc.querySelector<HTMLMetaElement>('meta[name="viewport"]')
  const nav = win.navigator
  const debug = new URLSearchParams(win.location?.search ?? '').has('vpdebug')
  const active = !!meta && isAppleTouch(nav.userAgent, nav.maxTouchPoints ?? 0)
  if (!active && !debug) return () => undefined

  const original = meta?.getAttribute('content') ?? ''
  const state: ViewportFixState = { applied: 0, rejected: [], last: active ? 'watching' : 'not an iPhone or iPad: off' }
  ;(win as unknown as { __viewportFix?: ViewportFixState }).__viewportFix = state
  let settle: ReturnType<typeof setTimeout> | undefined
  let verify: ReturnType<typeof setTimeout> | undefined
  let verifying = false
  let gaveUp = false
  let tries: number[] = []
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
  const putBack = () => {
    meta?.setAttribute('content', original)
    state.applied = 0
  }

  const check = () => {
    if (!active || !meta || busy() || verifying || gaveUp) return show()
    const r = read()
    const width = staleViewportWidth(r, state.applied)
    const key = `${Math.round(r.outerWidth)}/${Math.round(r.innerWidth)}`
    if (width === null || state.rejected.includes(key)) return show()
    const now = Date.now()
    tries = tries.filter((t) => now - t < TRY_WINDOW_MS)
    if (tries.length >= MAX_TRIES) {
      putBack()
      gaveUp = true
      state.last = `stopped: ${MAX_TRIES} corrections in ${TRY_WINDOW_MS / 1000} s did not hold`
      return show()
    }
    tries.push(now)
    state.applied = width
    state.last = `set width=${width} (window ${Math.round(r.outerWidth)}, page ${Math.round(r.innerWidth)})`
    meta.setAttribute('content', withWidth(original, width))
    verifying = true
    clearTimeout(verify)
    verify = setTimeout(() => {
      verifying = false
      const after = read()
      if (corrected({ ...after, visibleWidth: win.visualViewport?.width ?? after.innerWidth }, width)) {
        state.last += ': fixed'
      } else {
        // Not the stale-width case after all: the page came out zoomed out, at another width, or the window moved
        // with it. Put it back and leave this size alone.
        putBack()
        state.rejected.push(key)
        state.last += `: put back (page ${Math.round(after.innerWidth)}, window ${Math.round(after.outerWidth)}, ${after.scale.toFixed(2)}x)`
      }
      show()
    }, VERIFY_MS)
    show()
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
  schedule()
  const poll = debug ? setInterval(show, 1000) : undefined

  return () => {
    off.abort()
    clearTimeout(settle)
    clearTimeout(verify)
    clearInterval(poll)
    if (state.applied && meta) meta.setAttribute('content', original)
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
  return (r, s, content) => {
    const o = win.screen?.orientation
    box.textContent = [
      `page ${r.innerWidth} x ${win.innerHeight} · window ${r.outerWidth} x ${win.outerHeight}`,
      `zoom ${r.scale.toFixed(2)} · screen ${r.screenW} x ${r.screenH} · ${o ? `${o.type} ${o.angle}°` : 'no screen.orientation'}`,
      `layout ${win.document.documentElement.clientWidth} wide · viewport "${content}"`,
      `fix: ${s.last}${s.rejected.length ? ` · left alone: ${s.rejected.join(', ')}` : ''}`,
    ].join('\n')
  }
}
