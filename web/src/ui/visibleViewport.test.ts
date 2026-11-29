import { describe, expect, it } from 'vitest'
import { trackVisibleViewport } from './visibleViewport'

function fakeWindow(vv: { offsetTop: number; height: number } | null) {
  const listeners: Record<string, () => void> = {}
  const style = new Map<string, string>()
  const visualViewport = vv && { ...vv, addEventListener: (t: string, f: () => void) => { listeners[t] = f }, removeEventListener: (t: string) => { delete listeners[t] } }
  const win = { visualViewport, document: { documentElement: { style: { setProperty: (k: string, v: string) => style.set(k, v) } } } }
  return { win: win as unknown as Window, style, listeners, vv: visualViewport }
}

describe('trackVisibleViewport', () => {
  it('sets the visible top and height, and follows the keyboard opening', () => {
    const f = fakeWindow({ offsetTop: 0, height: 950 })
    const stop = trackVisibleViewport(f.win)
    expect(f.style.get('--vv-h')).toBe('950px')
    expect(f.style.get('--vv-top')).toBe('0px')
    f.vv!.height = 512.4
    f.vv!.offsetTop = 120
    f.listeners.resize()
    expect(f.style.get('--vv-h')).toBe('512px')
    expect(f.style.get('--vv-top')).toBe('120px')
    stop()
    expect(Object.keys(f.listeners)).toHaveLength(0)
  })

  it('does nothing without visualViewport', () => {
    const f = fakeWindow(null)
    expect(() => trackVisibleViewport(f.win)()).not.toThrow()
    expect(f.style.size).toBe(0)
  })
})
