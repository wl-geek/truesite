import { describe, expect, it } from 'vitest'
import { currentSection, isAtBottom, MIN_ROOM, NAV_ITEMS, type SectionTop } from './navSections'

/** Section tops for a page scrolled by `y`: the sections start at these page offsets, in page order. */
const PAGE = { how: 1400, live: 2000, virtual: 3600, model: 4300, checks: 5500, about: 6200 } as const
type Id = keyof typeof PAGE
const at = (y: number): SectionTop<Id>[] => (Object.keys(PAGE) as Id[]).map((id) => ({ id, top: PAGE[id] - y }))
/** The line the tops are measured against: a quarter of a 900 px screen under a 62 px bar. */
const LINE = 62 + 900 / 4

describe('the nav, in page order', () => {
  it('lists every item once, in the order the start page shows its sections', () => {
    expect(NAV_ITEMS.map((n) => n.id)).toEqual(['how', 'live', 'virtual', 'model', 'checks', 'about'])
    expect(NAV_ITEMS.map((n) => n.label)).toEqual(['How it works', 'Live AR', 'Virtual demo', '3D model', 'Checks', 'About'])
  })

  it('gives the 3D model and Checks a page of their own, and no other item', () => {
    expect(NAV_ITEMS.flatMap((n) => ('path' in n ? [[n.id, n.path]] : []))).toEqual([['model', '/model'], ['checks', '/checks']])
  })
})

describe('currentSection', () => {
  it('is nothing above the first section (the hero and the demo video are not nav items)', () => {
    expect(currentSection(at(0), LINE, false)).toBeNull()
    expect(currentSection(at(PAGE.how - LINE - 1), LINE, false)).toBeNull()
  })

  it('becomes a section the moment its top reaches the line, and stays until the next one does', () => {
    expect(currentSection(at(PAGE.how - LINE), LINE, false)).toBe('how')
    expect(currentSection(at(PAGE.live - LINE - 1), LINE, false)).toBe('how')
    expect(currentSection(at(PAGE.live - LINE), LINE, false)).toBe('live')
  })

  it('visits every nav item in order on the way down, and none twice', () => {
    const seen: Id[] = []
    for (let y = 0; y <= 7000; y += 40) {
      const cur = currentSection(at(y), LINE, false)
      if (cur && cur !== seen.at(-1)) seen.push(cur)
    }
    expect(seen).toEqual(['how', 'live', 'virtual', 'model', 'checks', 'about'])
    expect(seen).toEqual(NAV_ITEMS.map((n) => n.id))
  })

  it('goes by where the sections are, not by the order they are listed in', () => {
    const shuffled = [...at(PAGE.model - LINE + 10)].reverse()
    expect(currentSection(shuffled, LINE, false)).toBe('model')
  })

  it('leaves out a section that is not on the page', () => {
    const tops = at(PAGE.model).map((s) => (s.id === 'model' ? { ...s, top: null } : s))
    expect(currentSection(tops, LINE, false)).toBe('virtual') // the section before it stays current
    expect(currentSection([{ id: 'how', top: null }], LINE, false)).toBeNull()
    expect(currentSection([], LINE, true)).toBeNull()
  })

  it('is the last section once the page is scrolled to the bottom, even when its top never reaches the line', () => {
    // A tall screen: the page ends while About still starts under the line.
    const tops: SectionTop<Id>[] = [{ id: 'checks', top: -300 }, { id: 'about', top: 700 }]
    expect(currentSection(tops, LINE, false)).toBe('checks')
    expect(currentSection(tops, LINE, true)).toBe('about')
  })
})

describe('currentSection on a window taller than the end of the page', () => {
  /** The whole scroll of a window `vh` tall over a page `pageHeight` long: the sections that were current, in order. */
  const scrollThrough = (vh: number, pageHeight: number, step = 10) => {
    const line = 62 + vh / 4
    const max = pageHeight - vh
    const seen: Id[] = []
    const spans = new Map<Id, number>()
    for (let y = 0; y <= max; y += step) {
      const cur = currentSection(at(y), line, isAtBottom({ scrollY: y, viewportHeight: vh, pageHeight }), max - y)
      if (!cur) continue
      if (cur !== seen.at(-1)) seen.push(cur)
      spans.set(cur, (spans.get(cur) ?? 0) + step)
    }
    return { seen, spans }
  }
  const PAGE_HEIGHT = 8000

  it('skips a late section without the room rule: the page ends before its top reaches the line', () => {
    // 3600 px tall: Checks would need 5500 - 962 = 4538 px of scroll, and the page has 4400.
    const vh = 3600
    const seen: Id[] = []
    for (let y = 0; y <= PAGE_HEIGHT - vh; y += 10) {
      const cur = currentSection(at(y), 62 + vh / 4, isAtBottom({ scrollY: y, viewportHeight: vh, pageHeight: PAGE_HEIGHT }))
      if (cur && cur !== seen.at(-1)) seen.push(cur)
    }
    expect(seen).toEqual(['how', 'live', 'virtual', 'model', 'about'])
  })

  it('visits every section in order all the same, each for at least the minimum room', () => {
    for (const vh of [3600, 4200, 5000]) {
      const { seen, spans } = scrollThrough(vh, PAGE_HEIGHT)
      expect(seen, `${vh} px tall`).toEqual(['how', 'live', 'virtual', 'model', 'checks', 'about'])
      expect(spans.get('checks'), `Checks on a ${vh} px window`).toBeGreaterThanOrEqual(MIN_ROOM - 10)
    }
  })

  it('never goes back to an earlier section on the way down', () => {
    const order = NAV_ITEMS.map((n) => n.id as Id)
    for (const vh of [500, 900, 2200, 3600, 5000]) {
      let last = -1
      const line = 62 + vh / 4
      for (let y = 0; y <= PAGE_HEIGHT - vh; y += 3) {
        const cur = currentSection(at(y), line, isAtBottom({ scrollY: y, viewportHeight: vh, pageHeight: PAGE_HEIGHT }), PAGE_HEIGHT - vh - y)
        const i = cur ? order.indexOf(cur) : -1
        expect(i, `${vh} px tall, ${y} px down`).toBeGreaterThanOrEqual(last)
        last = i
      }
    }
  })

  it('changes nothing on an ordinary screen: the same section with and without the room rule, all the way down', () => {
    for (const vh of [500, 844, 900, 1400, 2200]) {
      const line = 62 + vh / 4
      for (let y = 0; y <= PAGE_HEIGHT - vh; y += 7) {
        const atBottom = isAtBottom({ scrollY: y, viewportHeight: vh, pageHeight: PAGE_HEIGHT })
        expect(currentSection(at(y), line, atBottom, PAGE_HEIGHT - vh - y), `${vh} px tall, ${y} px down`).toBe(currentSection(at(y), line, atBottom))
      }
    }
  })
})

describe('isAtBottom', () => {
  it('is true within a few pixels of the end of the page', () => {
    expect(isAtBottom({ scrollY: 6100, viewportHeight: 900, pageHeight: 7000 })).toBe(true)
    expect(isAtBottom({ scrollY: 6097, viewportHeight: 900, pageHeight: 7000 })).toBe(true) // sub-pixel rounding on phones
    expect(isAtBottom({ scrollY: 6000, viewportHeight: 900, pageHeight: 7000 })).toBe(false)
  })

  it('is never true before the reader has scrolled, so a page shorter than the screen marks nothing', () => {
    expect(isAtBottom({ scrollY: 0, viewportHeight: 900, pageHeight: 800 })).toBe(false)
    expect(isAtBottom({ scrollY: 0, viewportHeight: 900, pageHeight: 900 })).toBe(false)
  })
})
