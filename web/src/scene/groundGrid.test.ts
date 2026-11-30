import { describe, expect, it } from 'vitest'
import { gridSegments, gridWanted, makeGroundGrid, planGrid, SHEET_MASK_ORDER, STAND_BACK_M, strips } from './groundGrid'
import { EDGE_LAYER } from './overlay'

const BOX = [0, 0, 18, 12] as const
const P1 = { position_m: [9, -2.5, 1.4] as [number, number, number], normal: [0, -1, 0] as [number, number, number] }
const FLAT = { position_m: [22.4, 6.2, 0] as [number, number, number], normal: [0, 0, 1] as [number, number, number] }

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

  it('a code lying flat has no floor point below it and no standing spot', () => {
    expect(planGrid(FLAT, BOX).marks).toBeNull()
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

  it('the printed sheet hides the grid behind it, not the model: a depth-only patch around a wall code, drawn between the two', () => {
    const plan = planGrid({ ...P1, up: [0, 0, 1], qr_size_m: 0.16 }, BOX)
    expect(plan.sheet).not.toBeNull()
    const xs = plan.sheet!.map((p) => p[0])
    const ys = plan.sheet!.map((p) => p[1])
    const zs = plan.sheet!.map((p) => p[2])
    expect(new Set(ys)).toEqual(new Set([-2.5])) // in the code's plane
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(0.224) // about a page wide
    expect(Math.max(...zs)).toBeCloseTo(1.4 + 0.104) // a little above the code ...
    expect(Math.min(...zs)).toBeCloseTo(1.4 - 0.208) // ... and the notes and check bar below it
    const grid = makeGroundGrid(plan)
    const mask = grid.children.find((c) => c.name === 'sheet-mask') as unknown as { material: { colorWrite: boolean; depthWrite: boolean; transparent: boolean }; renderOrder: number; layers: { mask: number } }
    expect(mask.material.colorWrite).toBe(false)
    expect(mask.material.depthWrite).toBe(true)
    // Sorted with the translucent model and the grid (three.js draws transparent parts by render order): after the
    // model, so a column swung past the paper is never cut off, and before every grid line, so none crosses the code.
    expect(mask.material.transparent).toBe(true)
    expect(mask.renderOrder).toBe(SHEET_MASK_ORDER)
    expect(SHEET_MASK_ORDER).toBeGreaterThan(0)
    const lines = grid.children.filter((c) => c.name !== 'sheet-mask')
    expect(Math.min(...lines.map((c) => c.renderOrder))).toBeGreaterThan(SHEET_MASK_ORDER)
    expect(mask.layers.mask).toBe(1 << EDGE_LAYER) // never in the ID buffer, the design render or a tap
    grid.dispose()
    expect(planGrid({ ...FLAT, up: [0, 1, 0], qr_size_m: 0.062 }, BOX).sheet).toBeNull() // a desk sheet: nothing behind it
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
    expect(gridWanted('', 1)).toBe(true)
    expect(gridWanted('?eval=room', 1)).toBe(true)
    expect(gridWanted('?grid=0', 1)).toBe(false)
  })

  it('a desk sheet has none: its 1:100 model stands on the printed page', () => {
    expect(gridWanted('', 0.01)).toBe(false)
    expect(gridWanted('?grid=1', 0.01)).toBe(false)
  })
})
