// Which elements one photo can settle. Two kinds can't be judged from where the camera stands, and are left out of
// the numbered marks instead of being asked about:
//  - far ones. A purlin 20 m away is a few pixels thick and seen through everything in between, and the alignment
//    itself is off by a hand's width at that range (1 degree is 35 cm at 20 m). Measured on 29 Nov 2026 over twelve
//    turned views in the virtual demo: 8 of 11 false alarms were members 21 to 23 m away; every real find was within 12 m.
//  - slivers. An element with only a corner of it inside the photo: there is nothing to compare.
// They stay unchecked from here, and get checked from a nearer QR spot.
import type { Element } from '../api/types'

/** Elements further than this from the camera are not judged (model metres, to the middle of the element). */
export const CHECK_RANGE_M = 18
/** Elements with less than this share of their bounding box inside the photo are not judged. */
export const MIN_SHARE_IN_PHOTO = 0.15

/** A 4 x 4 matrix as three.js stores it (Matrix4.elements, column-major). */
type Mat4 = ArrayLike<number>

function transform(m: Mat4, x: number, y: number, z: number): [number, number, number, number] {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14], m[3] * x + m[7] * y + m[11] * z + m[15],
  ]
}

/** From the camera to the middle of the element, in model metres (`scale`: the anchor's, 0.01 on a desk sheet). */
export function distanceFromCameraM(el: Pick<Element, 'bbox_m'>, modelToCamera: Mat4, scale = 1): number {
  const [lo, hi] = el.bbox_m
  const [x, y, z] = transform(modelToCamera, (lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2)
  return Math.hypot(x, y, z) / (scale || 1)
}

const STEPS = 4

/** The share (0..1) of the element's bounding box that is inside the photo and in front of the camera: a 5 x 5 x 5 grid of its points. */
export function shareInPhoto(el: Pick<Element, 'bbox_m'>, modelToCamera: Mat4, projection: Mat4): number {
  const [lo, hi] = el.bbox_m
  let inside = 0
  let n = 0
  for (let i = 0; i <= STEPS; i++) {
    for (let j = 0; j <= STEPS; j++) {
      for (let k = 0; k <= STEPS; k++) {
        const c = transform(modelToCamera, lo[0] + ((hi[0] - lo[0]) * i) / STEPS, lo[1] + ((hi[1] - lo[1]) * j) / STEPS, lo[2] + ((hi[2] - lo[2]) * k) / STEPS)
        const [x, y, , w] = transform(projection, c[0], c[1], c[2])
        n++
        if (w > 0 && Math.abs(x) <= w && Math.abs(y) <= w) inside++
      }
    }
  }
  return inside / n
}

/** Whether this photo can settle the element: near enough, and enough of it in the picture. */
export function canJudge(el: Pick<Element, 'bbox_m'>, modelToCamera: Mat4, projection: Mat4, scale = 1): boolean {
  return distanceFromCameraM(el, modelToCamera, scale) <= CHECK_RANGE_M && shareInPhoto(el, modelToCamera, projection) >= MIN_SHARE_IN_PHOTO
}
