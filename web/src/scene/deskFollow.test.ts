// The desk sheet in the hand: the model has to stay on the page while the person slides the device along the table
// or walks round the sheet. The camera's path is simulated; the corners, the corner filter, the tracker, the sensor
// smoothing, the fusion and the rule for what feeds it (overlay.ts feedFusion) are the app's own.
import { describe, expect, it } from 'vitest'
import {
  cross3, fromColumns, mat3Mul, mat3MulVec, normalize3, PoseSmoother, PoseTracker, projectPoint, rotationFromVector, transpose3,
  type Intrinsics, type Mat3, type Pose, type Vec3,
} from '../pose'
import { gaussian, noisyCorners, rng } from '../pose/testing/synth'
import { CornerStabilizer } from './cornerFilter'
import { DESK_LEAD_S, DESK_POSITION_PARAMS, FUSION_POSITION_PARAMS, PoseFusion } from './fusion'
import { C_FROM_DEVICE, type MotionSample } from './motion'
import { feedFusion } from './overlay'
import { RotationSmoother } from './rotationFilter'

// A 62 mm code flat on a table at the world origin (marker axes = world axes, z up), read by an iPad's camera. The
// 1:100 building stands beside it: points 5 to 25 cm from the code, up to 10 cm tall.
const S = 0.062
const K: Intrinsics = { f: 1336, cx: 540, cy: 960 }
const MODEL: Vec3[] = [[0.05, 0.06, 0], [0.23, 0.06, 0], [0.05, 0.18, 0], [0.23, 0.18, 0], [0.05, 0.06, 0.1], [0.23, 0.18, 0.1], [0.14, 0.12, 0.05]]

type Frame = { tMs: number; Rwc: Mat3; c: Vec3 }
type Move = 'held' | 'slide' | 'walk round'

/** The camera at `c` aimed at `target`, held level. */
function aimedAt(c: Vec3, target: Vec3): Mat3 {
  const z = normalize3([target[0] - c[0], target[1] - c[1], target[2] - c[2]])
  const x = normalize3(cross3(z, [0, 0, 1]))
  return fromColumns(x, cross3(z, x), z)
}

/**
 * 14 s at 30 frames a second, about 40 cm from the code, with a hand's tremor (a few millimetres, about 0.15 degrees):
 * held in place; slid 10 cm each way along the table (up to 25 cm/s); or carried round the sheet, 35 degrees each way,
 * aimed at the model all the while (the device turns at up to 55 degrees a second).
 */
function path(move: Move, seed: number): Frame[] {
  const r = rng(seed)
  const frames: Frame[] = []
  let shift: Vec3 = [0, 0, 0]
  let turn: Vec3 = [0, 0, 0]
  for (let k = 0; k < 14 * 30; k++) {
    const tS = k / 30
    shift = shift.map((v) => 0.9 * v + 0.0006 * gaussian(r)) as Vec3
    turn = turn.map((v) => 0.9 * v + 0.0012 * gaussian(r)) as Vec3
    let c: Vec3 = [0.12, -0.28, 0.3]
    let aim: Vec3 = [0.12, 0.08, 0]
    if (move === 'slide') {
      const d = 0.1 * Math.sin((2 * Math.PI * tS) / 2.5)
      c = [0.12 + d, -0.28, 0.3]
      aim = [0.12 + d, 0.08, 0]
    }
    if (move === 'walk round') {
      const a = -Math.PI / 2 + 0.6 * Math.sin((2 * Math.PI * tS) / 4)
      c = [0.12 + 0.36 * Math.cos(a), 0.08 + 0.36 * Math.sin(a), 0.3]
    }
    c = [c[0] + shift[0], c[1] + shift[1], c[2] + shift[2]]
    frames.push({ tMs: tS * 1000, c, Rwc: mat3Mul(aimedAt(c, aim), rotationFromVector(turn)) })
  }
  return frames
}

const truePose = (f: Frame): Pose => ({ R: transpose3(f.Rwc), t: mat3MulVec(transpose3(f.Rwc), f.c.map((v) => -v) as Vec3) })

/** Device -> world as the sensors report it: the true rotation with a little noise (0.03 degrees). */
function sensor(f: Frame, r: () => number): Mat3 {
  const noise = rotationFromVector([0.0005 * gaussian(r), 0.0005 * gaussian(r), 0.0005 * gaussian(r)])
  return mat3Mul(f.Rwc, mat3Mul(noise, C_FROM_DEVICE))
}

/**
 * How far the drawn model is from where it belongs (px, RMS over its points and the frames after the first 2 s).
 * Every frame is read (whole-pixel corners with 0.4 px of noise) and its reading is ready one frame later, as on the iPad.
 */
function offThePagePx(move: Move, desk: boolean, seed: number): number {
  const frames = path(move, seed)
  const r = rng(seed + 7)
  const tracker = new PoseTracker(S, K, { smoother: new PoseSmoother({ minCutoff: 0.6, beta: 4, dCutoff: 1 }, { minCutoff: 0.4, beta: 0.8, dCutoff: 1 }) })
  const fusion = new PoseFusion(desk ? { position: DESK_POSITION_PARAMS, leadMaxS: DESK_LEAD_S } : { position: FUSION_POSITION_PARAMS })
  const rotation = new RotationSmoother()
  const steady = new CornerStabilizer()
  const recent: MotionSample[] = []
  let sum = 0
  let n = 0
  frames.forEach((f, k) => {
    for (const tMs of [f.tMs, f.tMs + 16.7]) { // the sensors report at 60 Hz
      const D = rotation.filter(sensor(f, r), tMs)
      fusion.addOrientation(D, tMs)
      recent.push({ tMs, D })
      while (recent.length > 2 && recent[1].tMs < tMs - 1000) recent.shift()
    }
    if (k > 0) {
      const read = frames[k - 1]
      const corners = noisyCorners(K, truePose(read), S, 0.4, r)?.map(([x, y]) => [Math.round(x), Math.round(y)] as [number, number])
      const tracked = tracker.update(corners ? steady.update(corners, f.tMs / 1000, 0.5) : null, f.tMs / 1000, 0.5)
      if (tracked) feedFusion(fusion, tracked, recent, read.tMs, desk)
    }
    const pose = fusion.poseAt(f.tMs)
    if (!pose || f.tMs < 2000) return
    for (const p of MODEL) {
      const a = projectPoint(K, pose, p)
      const b = projectPoint(K, truePose(f), p)
      if (!a || !b) continue
      sum += (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2
      n++
    }
  })
  return Math.sqrt(sum / n)
}

const mean = (move: Move, desk: boolean) => [1, 2, 3].reduce((a, seed) => a + offThePagePx(move, desk, seed), 0) / 3

describe('desk sheet in the hand: the model stays on the page', () => {
  // Measured 29 Nov 2026 (1080 px wide frames; 3.3 px is a millimetre on the page): held 2.9 px, slid 7.7 px, walked
  // round 6.7 px. With the life-size rules: 4.1 px, 70 px (2 cm behind) and 959 px (left behind until the turning stops).
  it('held in the hand: within 4 px of the page, no shakier than with the life-size smoothing', () => {
    const held = mean('held', true)
    expect(held).toBeLessThan(4)
    expect(held).toBeLessThan(mean('held', false) * 1.15)
  })

  it('slid along the table at up to 25 cm/s: within 12 px, where the life-size smoothing trails by over 40 px', () => {
    expect(mean('slide', true)).toBeLessThan(12)
    expect(mean('slide', false)).toBeGreaterThan(40)
  })

  it('walked round the sheet: within 12 px, where the life-size rules leave the model behind', () => {
    expect(mean('walk round', true)).toBeLessThan(12)
    expect(mean('walk round', false)).toBeGreaterThan(300)
  })
})
