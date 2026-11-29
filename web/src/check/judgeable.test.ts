import { describe, expect, it } from 'vitest'
import { Matrix4, PerspectiveCamera } from 'three'
import type { Element } from '../api/types'
import { canJudge, CHECK_RANGE_M, distanceFromCameraM, MIN_SHARE_IN_PHOTO, shareInPhoto } from './judgeable'
import { selectMarks } from './marks'
import type { VisibleElement } from '../scene/elements'

// A camera at the origin looking down -z (three.js), 50 degrees tall, 4:3. Model metres = camera metres here.
const camera = new PerspectiveCamera(50, 4 / 3, 0.1, 200)
camera.updateProjectionMatrix()
const P = camera.projectionMatrix.elements
const I = new Matrix4().elements
const box = (cx: number, cy: number, cz: number, half = 0.2): Pick<Element, 'bbox_m'> =>
  ({ bbox_m: [[cx - half, cy - half, cz - half], [cx + half, cy + half, cz + half]] })

describe('what one photo can settle', () => {
  it('measures to the middle of the element, in model metres whatever the print scale', () => {
    expect(distanceFromCameraM(box(3, 0, -4), I)).toBeCloseTo(5)
    const desk = new Matrix4().makeScale(0.01, 0.01, 0.01).elements // 1:100: 5 model metres are 5 cm from the camera
    expect(distanceFromCameraM(box(3, 0, -4), desk, 0.01)).toBeCloseTo(5)
  })

  it('an element in the middle of the photo is all in it; one behind the camera or off to the side is not', () => {
    expect(shareInPhoto(box(0, 0, -5), I, P)).toBe(1)
    expect(shareInPhoto(box(0, 0, 5), I, P)).toBe(0)
    expect(shareInPhoto(box(30, 0, -5), I, P)).toBe(0)
  })

  it('a long beam with one end in the photo counts by the part that is in it', () => {
    // At 5 m the photo is 3.1 m wide each side of the middle: of five points along a beam from 0 to 8 m, two are in it.
    const beam = (from: number, to: number): Pick<Element, 'bbox_m'> => ({ bbox_m: [[from, -0.2, -5.2], [to, 0.2, -4.8]] })
    expect(shareInPhoto(beam(0, 8), I, P)).toBeCloseTo(0.4)
    expect(shareInPhoto(beam(-8, 8), I, P)).toBeCloseTo(0.2)
    expect(shareInPhoto(beam(-2, 2), I, P)).toBe(1)
  })

  it(`judges within ${CHECK_RANGE_M} m and when enough of the element is in the picture`, () => {
    expect(canJudge(box(0, 0, -(CHECK_RANGE_M - 1)), I, P)).toBe(true)
    expect(canJudge(box(0, 0, -(CHECK_RANGE_M + 1)), I, P)).toBe(false)
    const sliver: Pick<Element, 'bbox_m'> = { bbox_m: [[2.8, -0.2, -5.2], [40, 30, -4.8]] } // a slab with one corner in the photo
    expect(shareInPhoto(sliver, I, P)).toBeGreaterThan(0)
    expect(shareInPhoto(sliver, I, P)).toBeLessThan(MIN_SHARE_IN_PHOTO)
    expect(canJudge(sliver, I, P)).toBe(false)
  })

  it('selectMarks gives no mark to an element the photo cannot settle, and the mark goes to the next one', () => {
    const el = (guid: string, name: string, z: number): Element => ({ guid, name, ifc_class: 'IfcMember', storey: 'L1', props: {}, bbox_m: box(0, 0, z).bbox_m } as unknown as Element)
    const elements = new Map([el('far', 'Purlin far', -21), el('near', 'Purlin near', -9), el('nearer', 'Purlin nearer', -6)].map((e) => [e.guid, e]))
    const seen = (index: number, pixels: number): VisibleElement => ({ index, pixels, coverage: 0.01, box: [400, 400, 600, 600], centroid: { x: 320, y: 240 }, anchor: { x: 320, y: 240 } })
    const visible = [seen(0, 900), seen(1, 500), seen(2, 300)]
    const ids = ['far', 'near', 'nearer']
    expect(selectMarks(visible, ids, elements, 2).map((m) => m.name)).toEqual(['Purlin far', 'Purlin near'])
    expect(selectMarks(visible, ids, elements, 2, (e) => canJudge(e, I, P)).map((m) => m.name)).toEqual(['Purlin near', 'Purlin nearer'])
  })
})
