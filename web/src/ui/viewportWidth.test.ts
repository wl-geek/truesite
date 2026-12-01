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
  const after = (innerWidth: number, outerWidth: number, scale: number, visibleWidth: number) => ({ ...reading(innerWidth, outerWidth, scale), visibleWidth })
  it('holds when the page, the visible area and the window all agree at 100%', () => {
    expect(corrected(after(1366, 1366, 1, 1366), 1366)).toBe(true)
  })
  it('does not hold when the page came out zoomed out (WebKit), wider than what shows (Chromium), or the window moved', () => {
    expect(corrected(after(1366, 1024, 0.75, 1366), 1366)).toBe(false)
    expect(corrected(after(852, 393, 1, 393), 852)).toBe(false)
    expect(corrected(after(1366, 1024, 1, 1366), 1366)).toBe(false)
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

/** A window whose page width the test controls, as the browser would after each viewport change. */
function fakeWindow(opts: { ua?: string; touch?: number; inner: number; outer: number; scale?: number; search?: string }) {
  let content = ORIGINAL
  const winListeners = new Map<string, () => void>()
  const docListeners = new Map<string, () => void>()
  const meta = { getAttribute: () => content, setAttribute: (_: string, v: string) => { content = v } }
  const win = {
    innerWidth: opts.inner,
    outerWidth: opts.outer,
    innerHeight: 900,
    outerHeight: 1000,
    visualViewport: { scale: opts.scale ?? 1, addEventListener: () => undefined },
    screen: { width: 1024, height: 1366 },
    location: { search: opts.search ?? '' },
    navigator: { userAgent: opts.ua ?? IPAD_UA, maxTouchPoints: opts.touch ?? 5 },
    addEventListener: (t: string, f: () => void, o?: { signal?: AbortSignal }) => {
      winListeners.set(t, f)
      o?.signal?.addEventListener('abort', () => winListeners.delete(t))
    },
    document: {
      hidden: false,
      fullscreenElement: null,
      querySelector: () => meta,
      addEventListener: (t: string, f: () => void, o?: { signal?: AbortSignal }) => {
        docListeners.set(t, f)
        o?.signal?.addEventListener('abort', () => docListeners.delete(t))
      },
    },
  }
  return { win, content: () => content, winListeners, docListeners }
}
const state = (w: unknown) => (w as { __viewportFix: { applied: number; rejected: string[]; last: string } }).__viewportFix

describe('keepViewportWidth', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('lays a stale page out at the window width, and keeps it when the page then matches', () => {
    const f = fakeWindow({ inner: 1024, outer: 1366 })
    keepViewportWidth(f.win as unknown as Window)
    vi.advanceTimersByTime(250)
    expect(f.content()).toBe('width=1366, initial-scale=1.0, viewport-fit=cover')
    f.win.innerWidth = 1366 // the browser lays the page out again
    vi.advanceTimersByTime(400)
    expect(f.content()).toBe('width=1366, initial-scale=1.0, viewport-fit=cover')
    expect(state(f.win).last).toMatch(/fixed$/)
  })

  it('follows the window when the device is turned back', () => {
    const f = fakeWindow({ inner: 1024, outer: 1366 })
    keepViewportWidth(f.win as unknown as Window)
    vi.advanceTimersByTime(250)
    f.win.innerWidth = 1366
    vi.advanceTimersByTime(400)
    // Turned back to portrait: the window is 1024 again, and WebKit fits the 1366 page into it.
    Object.assign(f.win, { innerWidth: 1366, outerWidth: 1024, visualViewport: { scale: 0.75, addEventListener: () => undefined } })
    f.winListeners.get('resize')!()
    vi.advanceTimersByTime(250)
    expect(f.content()).toBe('width=1024, initial-scale=1.0, viewport-fit=cover')
  })

  it('puts the viewport back when the correction does not give a 100% page at the window width, and leaves that size alone', () => {
    const f = fakeWindow({ inner: 1024, outer: 1366 })
    keepViewportWidth(f.win as unknown as Window)
    vi.advanceTimersByTime(250)
    expect(f.content()).toMatch(/^width=1366/)
    // The window really was 1024 wide: the 1366 page comes out zoomed out.
    Object.assign(f.win, { innerWidth: 1366, visualViewport: { scale: 0.75, addEventListener: () => undefined } })
    vi.advanceTimersByTime(400)
    expect(f.content()).toBe(ORIGINAL)
    expect(state(f.win).rejected).toEqual(['1366/1024'])
    // Back to the same readings: no second try, so no flicker loop.
    Object.assign(f.win, { innerWidth: 1024, visualViewport: { scale: 1, addEventListener: () => undefined } })
    f.winListeners.get('resize')!()
    vi.advanceTimersByTime(1000)
    expect(f.content()).toBe(ORIGINAL)
  })

  it('never loops when the window reading moves with each correction: a reading that did not hold is left alone', () => {
    // As in Chromium's phone emulation with a stubbed window: the page follows the viewport, the window flips with it.
    const f = fakeWindow({ inner: 393, outer: 852 })
    Object.defineProperty(f.win, 'innerWidth', { get: () => (f.content().startsWith('width=852') ? 852 : 393) })
    Object.defineProperty(f.win, 'outerWidth', { get: () => (f.win.innerWidth === 393 ? 852 : 393) })
    Object.assign(f.win, { screen: { width: 393, height: 852 } })
    keepViewportWidth(f.win as unknown as Window)
    for (let i = 0; i < 20; i++) {
      vi.advanceTimersByTime(250)
      f.winListeners.get('resize')!()
    }
    expect(f.content()).toBe(ORIGINAL)
    expect(state(f.win).rejected).toEqual(['852/393'])
  })

  it('stops for good after four corrections in six seconds, and puts the page back', () => {
    const f = fakeWindow({ inner: 1024, outer: 1366 })
    keepViewportWidth(f.win as unknown as Window)
    const widths = [1366, 1024, 1366, 1024, 1366]
    for (const [i, w] of widths.entries()) {
      // Each correction holds, then the window changes again at once.
      Object.assign(f.win, { innerWidth: i === 0 ? 1024 : widths[i - 1], outerWidth: w, visualViewport: { scale: 1, addEventListener: () => undefined } })
      f.winListeners.get('resize')!()
      vi.advanceTimersByTime(250)
      f.win.innerWidth = w
      vi.advanceTimersByTime(400)
    }
    expect(state(f.win).last).toMatch(/^stopped/)
    expect(f.content()).toBe(ORIGINAL)
  })

  it('does nothing while the page is hidden; checks again when it is shown', () => {
    const f = fakeWindow({ inner: 1024, outer: 1366 })
    f.win.document.hidden = true
    keepViewportWidth(f.win as unknown as Window)
    vi.advanceTimersByTime(1000)
    expect(f.content()).toBe(ORIGINAL)
    f.win.document.hidden = false
    f.docListeners.get('visibilitychange')!()
    vi.advanceTimersByTime(250)
    expect(f.content()).toMatch(/^width=1366/)
  })

  it('is off on a laptop or PC, even with the same numbers', () => {
    const f = fakeWindow({ inner: 1024, outer: 1366, touch: 0 })
    keepViewportWidth(f.win as unknown as Window)
    vi.advanceTimersByTime(1000)
    expect(f.content()).toBe(ORIGINAL)
    expect(f.winListeners.size).toBe(0)
  })

  it('stops listening and restores the original viewport when stopped', () => {
    const f = fakeWindow({ inner: 1024, outer: 1366 })
    const stop = keepViewportWidth(f.win as unknown as Window)
    vi.advanceTimersByTime(250)
    f.win.innerWidth = 1366
    vi.advanceTimersByTime(400)
    stop()
    expect(f.content()).toBe(ORIGINAL)
    expect(f.winListeners.size).toBe(0)
    expect(f.docListeners.size).toBe(0)
  })
})
