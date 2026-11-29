import { describe, expect, it } from 'vitest'
import { currentSection, isAtBottom, NAV_ITEMS, type SectionTop } from './navSections'

/** Section tops for a page scrolled by `y`: the sections start at these page offsets, in page order. */
const PAGE = { how: 1400, live: 2000, model: 3600, virtual: 4300, checks: 5500, about: 6200 } as const
type Id = keyof typeof PAGE
const at = (y: number): SectionTop<Id>[] => (Object.keys(PAGE) as Id[]).map((id) => ({ id, top: PAGE[id] - y }))
/** The line the tops are measured against: a quarter of a 900 px screen under a 62 px bar. */
const LINE = 62 + 900 / 4

describe('the nav, in page order', () => {
  it('lists every item once, in the order the start page shows its sections', () => {
    expect(NAV_ITEMS.map((n) => n.id)).toEqual(['how', 'live', 'model', 'virtual', 'checks', 'about'])
    expect(NAV_ITEMS.map((n) => n.label)).toEqual(['How it works', 'Live AR', '3D model', 'Virtual demo', 'Checks', 'About'])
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
    expect(seen).toEqual(['how', 'live', 'model', 'virtual', 'checks', 'about'])
    expect(seen).toEqual(NAV_ITEMS.map((n) => n.id))
  })

  it('goes by where the sections are, not by the order they are listed in', () => {
    const shuffled = [...at(PAGE.model - LINE + 10)].reverse()
    expect(currentSection(shuffled, LINE, false)).toBe('model')
  })

  it('leaves out a section that is not on the page', () => {
    const tops = at(PAGE.model).map((s) => (s.id === 'model' ? { ...s, top: null } : s))
    expect(currentSection(tops, LINE, false)).toBe('live')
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
