import { describe, expect, it } from 'vitest'
import { SITE_VIEWPOINTS, STAND_OFF_M } from '../ui/siteViewpoints'
import { CLUTTER } from './clutter'

describe('CLUTTER', () => {
  it('leaves every QR spot, its board and the view just in front of the camera clear', () => {
    for (const vp of SITE_VIEWPOINTS) {
      const board = [vp.stand[0] + vp.look[0] * STAND_OFF_M, vp.stand[1] + vp.look[1] * STAND_OFF_M]
      for (const it of CLUTTER) {
        const [dx, dy] = [it.at[0] - vp.stand[0], it.at[1] - vp.stand[1]]
        const label = `${it.what} at ${it.at} from ${vp.id}`
        expect(Math.hypot(dx, dy), label).toBeGreaterThan(it.r + 1)
        expect(Math.hypot(it.at[0] - board[0], it.at[1] - board[1]), label).toBeGreaterThan(it.r + 0.6)
        const ahead = dx * vp.look[0] + dy * vp.look[1]
        const aside = Math.abs(dx * vp.look[1] - dy * vp.look[0])
        expect(ahead > 0 && ahead < 3 && aside < it.r + 0.5, label).toBe(false)
      }
    }
  })

  // 30 Nov: from P2 a slab prop stood exactly between the camera and column B2 (built 60 cm off, a planted defect), and
  // the check could not see the column. Site clutter may hide parts of the site, never a planted column outright.
  it('stands in front of no planted column from any spot that shows it', () => {
    const columns: { name: string; at: [number, number]; notFrom: string[] }[] = [
      { name: 'RC column B2', at: [5.4, 6], notFrom: ['P3', 'P4'] }, // built 0.6 m west of grid B2
      { name: 'RC column C2', at: [12, 6], notFrom: [] },
    ]
    const tall = new Set(['prop', 'worker', 'tower']) // the rest is knee to waist high: it can hide a column's foot, not the column
    const hidden: string[] = []
    for (const vp of SITE_VIEWPOINTS) {
      for (const col of columns.filter((c) => !c.notFrom.includes(vp.id))) {
        const [cx, cy] = [col.at[0] - vp.stand[0], col.at[1] - vp.stand[1]]
        const dist = Math.hypot(cx, cy)
        for (const it of CLUTTER.filter((c) => !c.z && tall.has(c.what))) {
          const [dx, dy] = [it.at[0] - vp.stand[0], it.at[1] - vp.stand[1]]
          const ahead = (dx * cx + dy * cy) / dist // along the line to the column
          const aside = Math.abs(dx * cy - dy * cx) / dist // off it
          if (ahead > 0 && ahead < dist - 0.3 && aside < it.r + 0.225 + 0.15) hidden.push(`${it.what} at ${it.at} hides ${col.name} from ${vp.id}`)
        }
      }
    }
    expect(hidden).toEqual([])
  })

  it('stands inside the site: on the ground, or on the level 1 slab over bays A to C', () => {
    for (const it of CLUTTER) {
      expect(it.at[0]).toBeGreaterThan(-3)
      expect(it.at[0]).toBeLessThan(22)
      if (it.z) expect(it.at[0], `${it.what} is up on the slab`).toBeLessThan(12)
    }
  })
})
