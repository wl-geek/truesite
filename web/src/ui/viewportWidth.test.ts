import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { corrected, isAppleTouch, keepViewportWidth, staleViewportWidth, withWidth, type ViewportReading } from './viewportWidth'

// iPad Air 13-inch: the screen is 1024 x 1366 points whichever way it is held.
const IPAD = { screenW: 1024, screenH: 1366 }
const reading = (innerWidth: number, outerWidth: number, scale = 1): ViewportReading => ({ innerWidth, outerWidth, scale, ...IPAD })

describe('staleViewportWidth', () => {
  it('turned to landscape in Chrome: the window is 1366 wide but the page stayed 1024, so lay it out at 1366', () => {
    expect(staleViewportWidth(reading(1024, 1366), 0)).toBe(1366)
  })

  it('turned back to portrait with the old landscape page fitted into the window: lay it out at 1024', () => {
    expect(staleViewportWidth(reading(1366, 1024, 0.75), 0)).toBe(1024)
  })

  it('leaves a page that already matches its window alone, either way up', () => {
    expect(staleViewportWidth(reading(1366, 1366), 0)).toBeNull()
    expect(staleViewportWidth(reading(1024, 1024), 0)).toBeNull()
  })

  it('never fights the person zooming in, even when the numbers happen to match the stale case', () => {
    // 1366 / 1.334 = 1024: zoomed in on a landscape page reads like a page stuck at 1024.
    expect(staleViewportWidth(reading(1024, 1366, 1.334), 0)).toBeNull()
    expect(staleViewportWidth(reading(1024, 1366, 1.334), 1366)).toBeNull()
  })

  it('leaves Split View, Slide Over and Stage Manager windows alone (sizes that are not the screen’s sides)', () => {
    expect(staleViewportWidth(reading(683, 683), 0)).toBeNull()
    expect(staleViewportWidth(reading(504, 1366), 0)).toBeNull()
    expect(staleViewportWidth(reading(980, 1366), 0)).toBeNull()
  })

  it('only acts at 100% or when the old page was fitted into the window, not at any other scale', () => {
    expect(staleViewportWidth(reading(1024, 1366, 0.9), 0)).toBeNull()
  })

  it('once a width is set, it follows the window: turned back, or resized', () => {
    expect(staleViewportWidth(reading(1366, 1366), 1366)).toBeNull()
    expect(staleViewportWidth(reading(1366, 1024, 0.75), 1366)).toBe(1024) // WebKit fits the old width on the turn back
    expect(staleViewportWidth(reading(1024, 1024), 1366)).toBe(1024) // or keeps 100% and lets it overflow
    expect(staleViewportWidth(reading(683, 683), 1366)).toBe(683)
  })

  it('ignores missing or nonsense readings', () => {
    expect(staleViewportWidth(reading(0, 1366), 0)).toBeNull()
    expect(staleViewportWidth(reading(1024, 0), 0)).toBeNull()
    expect(staleViewportWidth(reading(1024, 1366, Number.NaN), 0)).toBeNull()
    expect(staleViewportWidth({ ...reading(1024, 1366), screenW: 0, screenH: 0 }, 0)).toBeNull()
    expect(staleViewportWidth({ ...reading(1024, 1366), screenW: 1000, screenH: 1000 }, 0)).toBeNull()
  })
})

describe('corrected', () => {
  it('holds when the page is laid out at the window width, at 100%', () => {
    expect(corrected({ scale: 1, layoutWidth: 1366, outerWidth: 1366 }, 1366)).toBe(true)
  })
  it('does not hold when the page came out shrunk, at another width, or the window is not that wide', () => {
    expect(corrected({ scale: 0.75, layoutWidth: 1366, outerWidth: 1366 }, 1366)).toBe(false)
    expect(corrected({ scale: 1, layoutWidth: 1024, outerWidth: 1366 }, 1366)).toBe(false)
    expect(corrected({ scale: 1, layoutWidth: 1366, outerWidth: 1024 }, 1366)).toBe(false)
  })
})

describe('isAppleTouch', () => {
  it('iPhone and iPad in mobile mode, and iPadOS reporting a Mac with touch points', () => {
    expect(isAppleTouch('Mozilla/5.0 (iPad; CPU OS 18_6 like Mac OS X) AppleWebKit/605.1.15 CriOS/142.0 Mobile/15E148 Safari/604.1', 5)).toBe(true)
    expect(isAppleTouch('Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X)', 5)).toBe(true)
    expect(isAppleTouch('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.6 Safari/605.1.15', 5)).toBe(true)
  })
  it('not a Mac, a PC or an Android device', () => {
    expect(isAppleTouch('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.6 Safari/605.1.15', 0)).toBe(false)
    expect(isAppleTouch('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/142.0', 10)).toBe(false)
    expect(isAppleTouch('Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/142.0 Mobile', 5)).toBe(false)
  })
})

describe('withWidth', () => {
  it('replaces only the width and keeps the other settings', () => {
    expect(withWidth('width=device-width, initial-scale=1.0, viewport-fit=cover', 1366)).toBe('width=1366, initial-scale=1.0, viewport-fit=cover')
    expect(withWidth('width=1366, initial-scale=1.0, viewport-fit=cover', 1024)).toBe('width=1024, initial-scale=1.0, viewport-fit=cover')
    expect(withWidth('initial-scale=1', 800)).toBe('width=800, initial-scale=1')
  })
})

const ORIGINAL = 'width=device-width, initial-scale=1.0, viewport-fit=cover'
const IPAD_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Safari/605.1.15'

/**
 * A small model of the browser. `view`: how wide the page really shows; `outer`: the window width it reports;
 * `device`: what width=device-width resolves to (stale in the Chrome bug); `staleInner`: innerWidth keeps reporting
 * that stale width; `ignoreMeta`: the page has not been laid out again yet. A page laid out wider than it shows is
 * shrunk to fit, as WebKit does.
 */
type Browser = { view: number; outer: number; device: number; staleInner: boolean; ignoreMeta: boolean; zoom: number }
const CHROME_STUCK: Browser = { view: 1366, outer: 1366, device: 1024, staleInner: true, ignoreMeta: false, zoom: 1 }

function fakeWindow(start: Partial<Browser> = {}, opts: { ua?: string; touch?: number; screen?: [number, number] } = {}) {
  const b: Browser = { ...CHROME_STUCK, ...start }
  let content = ORIGINAL
  const explicit = () => { const m = /width=(\d+)/.exec(content); return m && !b.ignoreMeta ? Number(m[1]) : null }
  const layout = () => explicit() ?? b.device
  const scale = () => (layout() > b.view ? b.view / layout() : 1) * b.zoom
  const winListeners = new Map<string, () => void>()
  const docListeners = new Map<string, () => void>()
  const meta = { getAttribute: () => content, setAttribute: (_: string, v: string) => { content = v } }
  const root = { style: { touchAction: '' }, get clientWidth() { return layout() } }
  const win = {
    get innerWidth() { return b.staleInner ? b.device : Math.round(b.view / scale()) },
    get outerWidth() { return b.outer },
    innerHeight: 900,
    outerHeight: 1000,
    visualViewport: { get scale() { return scale() }, addEventListener: () => undefined },
    screen: { width: opts.screen?.[0] ?? 1024, height: opts.screen?.[1] ?? 1366 },
    location: { search: '' },
    navigator: { userAgent: opts.ua ?? IPAD_UA, maxTouchPoints: opts.touch ?? 5 },
    addEventListener: (t: string, f: () => void, o?: { signal?: AbortSignal }) => {
      winListeners.set(t, f)
      o?.signal?.addEventListener('abort', () => winListeners.delete(t))
    },
    document: {
      hidden: false,
      fullscreenElement: null,
      documentElement: root,
      querySelector: () => meta,
      addEventListener: (t: string, f: () => void, o?: { signal?: AbortSignal }) => {
        docListeners.set(t, f)
        o?.signal?.addEventListener('abort', () => docListeners.delete(t))
      },
    },
  }
  const turn = (view: number, device = b.device) => { Object.assign(b, { view, outer: view, device }); winListeners.get('resize')?.() }
  return { b, win, root, turn, content: () => content, winListeners, docListeners, start: () => keepViewportWidth(win as unknown as Window) }
}
const state = (w: unknown) => (w as { __viewportFix: { applied: number; rejected: string[]; last: string; stopped: boolean } }).__viewportFix
const w = (n: number) => `width=${n}, initial-scale=1.0, viewport-fit=cover`

describe('keepViewportWidth', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('Chrome stuck at 1024 in a 1366 window: lays the page out at 1366, even though innerWidth keeps saying 1024', () => {
    const f = fakeWindow()
    f.start()
    vi.advanceTimersByTime(250)
    expect(f.content()).toBe(w(1366))
    expect(f.win.innerWidth).toBe(1024) // still stale
    vi.advanceTimersByTime(400)
    expect(state(f.win).last).toMatch(/fixed$/)
    expect(f.root.style.touchAction).toBe('manipulation') // no double-tap zoom back with a numeric width
    vi.advanceTimersByTime(5000)
    expect(f.content()).toBe(w(1366))
  })

  it('a page loaded with the stale width is corrected at once, before any timer (no flash of the old width)', () => {
    const f = fakeWindow()
    f.start()
    expect(f.content()).toBe(w(1366))
  })

  it('follows the window as the device turns back and forth', () => {
    const f = fakeWindow()
    f.start()
    vi.advanceTimersByTime(700)
    f.turn(1024) // portrait: the 1366 page is shrunk into the 1024 window until corrected
    vi.advanceTimersByTime(250)
    expect(f.content()).toBe(w(1024))
    vi.advanceTimersByTime(400)
    expect(state(f.win).last).toMatch(/fixed$/)
    f.turn(1366)
    vi.advanceTimersByTime(650)
    expect(f.content()).toBe(w(1366))
    expect(state(f.win).last).toMatch(/fixed$/)
  })

  it('a turn back while a correction is being checked is followed, not taken as a failure', () => {
    const f = fakeWindow()
    f.start()
    vi.advanceTimersByTime(250) // width=1366 set, being checked
    f.turn(1024)
    vi.advanceTimersByTime(400) // the check sees the window moved: follow it
    vi.advanceTimersByTime(250)
    expect(f.content()).toBe(w(1024))
    vi.advanceTimersByTime(400)
    expect(state(f.win).rejected).toEqual([])
    f.turn(1366) // and the landscape case is still corrected afterwards
    vi.advanceTimersByTime(650)
    expect(f.content()).toBe(w(1366))
  })

  it('a reading on the left-alone list still lets a width already set follow the window', () => {
    const f = fakeWindow()
    f.start()
    vi.advanceTimersByTime(700)
    state(f.win).rejected.push('1024/1024') // as if that reading had failed once before
    f.turn(1024)
    vi.advanceTimersByTime(250)
    expect(f.content()).toBe(w(1024)) // never left shrunk at 75%
  })

  it('waits for a busy page to lay out again before judging the correction', () => {
    const f = fakeWindow({ ignoreMeta: true })
    f.start()
    vi.advanceTimersByTime(250)
    expect(f.content()).toBe(w(1366))
    vi.advanceTimersByTime(500) // first look at 400 ms: not laid out yet
    f.b.ignoreMeta = false // laid out at about 750 ms
    vi.advanceTimersByTime(500) // second look at 900 ms
    expect(state(f.win).last).toMatch(/fixed$/)
    expect(state(f.win).rejected).toEqual([])
  })

  it('puts the viewport back when the page comes out shrunk (the window really is narrower), and leaves that reading alone', () => {
    // A window that reports 1366 while the page really shows 1024 wide (not the Chrome bug).
    const f = fakeWindow({ view: 1024, outer: 1366, device: 1024, staleInner: false })
    f.start()
    vi.advanceTimersByTime(250)
    expect(f.content()).toBe(w(1366))
    vi.advanceTimersByTime(400) // first look: laid out at 1366 but shrunk to 0.75
    expect(f.content()).toBe(w(1366))
    vi.advanceTimersByTime(500) // second look, still shrunk: put back at once, not left showing for long
    expect(f.content()).toBe(ORIGINAL)
    expect(f.root.style.touchAction).toBe('')
    expect(state(f.win).rejected).toEqual(['1366/1024'])
    vi.advanceTimersByTime(10_000) // polls and events: never tried again, no flicker
    f.winListeners.get('resize')!()
    vi.advanceTimersByTime(1000)
    expect(f.content()).toBe(ORIGINAL)
  })

  it('a person turning the device quickly never switches the fix off', () => {
    const f = fakeWindow()
    f.start()
    vi.advanceTimersByTime(700)
    for (let i = 0; i < 6; i++) {
      f.turn(i % 2 === 0 ? 1024 : 1366)
      vi.advanceTimersByTime(1300)
    }
    expect(state(f.win).stopped).toBe(false)
    expect(f.content()).toBe(w(1366)) // six turns from landscape: back in landscape
    expect(state(f.win).last).toMatch(/fixed$/)
  })

  it('stops for good when the window reading moves with each correction, and puts the page back', () => {
    // As in Chromium's phone emulation with a stubbed window: each correction flips the reported window width.
    const f = fakeWindow({ view: 393, device: 393, staleInner: false }, { screen: [393, 852] })
    Object.defineProperty(f.b, 'outer', { get: () => (f.win.innerWidth === 393 ? 852 : 393) })
    f.b.view = 1e6 // never shrink: the page always shows at its layout width
    Object.defineProperty(f.win, 'innerWidth', { get: () => (f.content().startsWith('width=852') ? 852 : 393) })
    f.start()
    vi.advanceTimersByTime(8000)
    expect(state(f.win).stopped).toBe(true)
    expect(f.content()).toBe(ORIGINAL)
    vi.advanceTimersByTime(20_000)
    expect(f.content()).toBe(ORIGINAL)
  })

  it('catches the stale width on its regular check, even when the browser fires no event for the turn', () => {
    const f = fakeWindow({ view: 1024, outer: 1024, device: 1024 })
    f.start()
    vi.advanceTimersByTime(2000)
    expect(f.content()).toBe(ORIGINAL)
    Object.assign(f.b, { view: 1366, outer: 1366 }) // turned, no event, device-width stays 1024
    vi.advanceTimersByTime(1000)
    expect(f.content()).toBe(w(1366))
  })

  it('never acts while the person is zoomed in', () => {
    const f = fakeWindow({ zoom: 1.334 })
    f.start()
    vi.advanceTimersByTime(5000)
    expect(f.content()).toBe(ORIGINAL)
  })

  it('does nothing while the page is hidden; checks again when it is shown', () => {
    const f = fakeWindow()
    f.win.document.hidden = true
    f.start()
    vi.advanceTimersByTime(3000)
    expect(f.content()).toBe(ORIGINAL)
    f.win.document.hidden = false
    f.docListeners.get('visibilitychange')!()
    vi.advanceTimersByTime(250)
    expect(f.content()).toBe(w(1366))
  })

  it('leaves a page that already fits alone (Safari)', () => {
    const f = fakeWindow({ view: 1366, outer: 1366, device: 1366, staleInner: false })
    f.start()
    f.turn(1024, 1024)
    vi.advanceTimersByTime(5000)
    expect(f.content()).toBe(ORIGINAL)
    expect(state(f.win).last).toBe('watching')
  })

  it('is off on a laptop or PC, even with the same numbers', () => {
    const f = fakeWindow({}, { touch: 0 })
    f.start()
    vi.advanceTimersByTime(5000)
    expect(f.content()).toBe(ORIGINAL)
    expect(f.winListeners.size).toBe(0)
  })

  it('stops listening and restores the original viewport when stopped', () => {
    const f = fakeWindow()
    const stop = f.start()
    vi.advanceTimersByTime(700)
    stop()
    expect(f.content()).toBe(ORIGINAL)
    expect(f.root.style.touchAction).toBe('')
    expect(f.winListeners.size).toBe(0)
    expect(f.docListeners.size).toBe(0)
    vi.advanceTimersByTime(5000)
    expect(f.content()).toBe(ORIGINAL)
  })
})
