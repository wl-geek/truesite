import { describe, expect, it } from 'vitest'
import { gridSegments, gridWanted, makeGroundGrid, planGrid, STAND_BACK_M, strips } from './groundGrid'
import { EDGE_LAYER } from './overlay'

const BOX = [0, 0, 18, 12] as const
const P1 = { position_m: [9, -2.5, 1.4] as [number, number, number], normal: [0, -1, 0] as [number, number, number], scale: 1 }
const D1 = { position_m: [22.4, 6.2, 0] as [number, number, number], normal: [0, 0, 1] as [number, number, number], scale: 0.01 }

describe('ground grid', () => {
  it('runs under the viewer: 1 m squares around the building and well behind the standing spot', () => {
    const plan = planGrid(P1, BOX)
    expect(plan.stepM).toBe(1)
    const [x0, y0, x1, y1] = plan.extent
    expect(x0).toBeLessThanOrEqual(-8)
    expect(x1).toBeGreaterThanOrEqual(26)
    expect(y0).toBeLessThanOrEqual(-2.5 - STAND_BACK_M - 3) // room to step back to 3 m and beyond
    expect(y1).toBeGreaterThanOrEqual(20)
  })

  it('marks the floor below a wall code and the spot 1.5 m in front of it', () => {
    expect(planGrid(P1, BOX).marks).toEqual({ base: [9, -2.5], stand: [9, -4] })
  })

  it('a desk sheet gets 5 m squares (5 cm at 1:100) close around the model, and no standing marks', () => {
    const plan = planGrid(D1, BOX)
    expect(plan.stepM).toBe(5)
    expect(plan.marks).toBeNull()
    expect(plan.extent).toEqual([-5, -5, 25, 20])
  })

  it('every line is on a whole step, with a bolder line every fifth', () => {
    const [minor, major] = gridSegments(planGrid(P1, BOX))
    for (let i = 0; i < minor.length; i++) expect(Number.isInteger(minor[i])).toBe(true)
    const majorXs = new Set<number>()
    for (let i = 0; i < major.length; i += 4) if (major[i] === major[i + 2]) majorXs.add(major[i])
    expect([...majorXs].every((x) => x % 5 === 0)).toBe(true)
    expect(majorXs.has(0) && majorXs.has(10)).toBe(true)
  })

  it('stays out of the check: every part is on the edge layer only, and it lies on the ground', () => {
    const grid = makeGroundGrid(planGrid(P1, BOX))
    expect(grid.children.length).toBe(3)
    for (const c of grid.children) {
      expect(c.layers.mask).toBe(1 << EDGE_LAYER)
      const pos = (c as unknown as { geometry: { getAttribute(n: string): { array: ArrayLike<number> } } }).geometry.getAttribute('position').array
      for (let i = 2; i < pos.length; i += 3) expect(pos[i]).toBeLessThan(0.01)
    }
    grid.dispose()
  })

  it('lines are painted strips: two triangles per segment, as wide as asked', () => {
    const t = strips([0, 0, 10, 0], 0.02)
    expect(t.length).toBe(12)
    const ys = t.filter((_, i) => i % 2 === 1)
    expect(Math.min(...ys)).toBeCloseTo(-0.01)
    expect(Math.max(...ys)).toBeCloseTo(0.01)
    expect(strips([1, 1, 1, 1], 0.02)).toEqual([])
  })

  it('?grid=0 turns it off', () => {
    expect(gridWanted('')).toBe(true)
    expect(gridWanted('?eval=room')).toBe(true)
    expect(gridWanted('?grid=0')).toBe(false)
  })
})
