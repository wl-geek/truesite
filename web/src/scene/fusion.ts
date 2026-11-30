/**
 * Sensor fusion for the camera overlay: the QR code says where the code is, the motion sensors say how the device is
 * turned. A tilt or heading error of 1° in one QR pose swings the far end of a 10 m building by about 20 cm, and the
 * QR pose of a 16 cm code wobbles by a degree or more from frame to frame; the sensors' rotation is smooth.
 *
 * Each detection gives, with D the device -> world rotation at that frame's capture time (motion.ts frames):
 *   - the code's orientation in the world, R_wm = D C R_cm. The code doesn't move, so this is a weighted running
 *     average: sharp, close views count most, scattered outliers are ignored, and a consistent jump (a flip being
 *     corrected, a sensor reset) re-anchors it;
 *   - the camera's position relative to the code in world axes, p = -D C t, smoothed (it follows the person).
 * Every rendered frame then rebuilds marker -> camera from those and the rotation at its own capture time:
 *   R_cm = C D^T R_wm,   t = -C D^T p.
 * Turning the device moves the model at sensor rate with no detection lag, and QR noise averages out.
 */
import { mat3Mul, mat3MulVec, OneEuroVector, quatFromRotation, rotationFromQuat, transpose3, type Mat3, type OneEuroParams, type Pose, type Quat, type Quality, type Vec3 } from '../pose'
import { C_FROM_DEVICE } from './motion'

/** Camera position smoothing (metres): firm at rest, where a centimetre shows on near elements, looser when walking. */
export const FUSION_POSITION_PARAMS: OneEuroParams = { minCutoff: 0.3, beta: 1.5, dCutoff: 1 }
/**
 * The same for a desk sheet (a 1:100 model read from 30-50 cm, walked round with the device in the hand). The code
 * fills a fifth of the frame there, so each reading places the camera to about a millimetre, and the whole model sits
 * within 25 cm of the code, while 0.1 s of smoothing lag at hand speed (20 cm/s) is 2 cm on the page, 60 px on screen.
 * So the smoothing opens up at once when the hand moves (beta), and the position is carried forward to the frame being
 * drawn (DESK_LEAD_S) once the hand really moves (DESK_LEAD_SPEED_MPS). Held still, the hand still trembles: carrying
 * that forward, and smoothing at 8 Hz, made the model shake on the page (Wai's iPad, 30 Nov); now it rests.
 */
export const DESK_POSITION_PARAMS: OneEuroParams = { minCutoff: 1, beta: 60, dCutoff: 1 }
/** A desk sheet's camera position runs ahead of its last reading by up to this long (the reading's age on screen). */
export const DESK_LEAD_S = 0.1
/** ... none of it below 4 cm/s (a trembling hand), all of it from 12 cm/s (a hand on the move). */
export const DESK_LEAD_SPEED_MPS = [0.04, 0.12] as const
const QUALITY_WEIGHT: Record<Quality, number> = { good: 1, fair: 0.25, poor: 0.05 }

export type FusionOptions = {
  /** Memory of the code's orientation (s): long, since the code doesn't move; short enough to follow sensor yaw drift. */
  memoryS?: number
  /** A detection further than this from the average (scaled up with distance) is an outlier. */
  outlierDeg?: number
  /** This many consecutive outliers that agree with each other re-anchor the orientation. */
  jumpFrames?: number
  /** Device rotations kept for looking up a frame's capture time (ms). */
  historyMs?: number
  /** No sensor sample for this long: the sensors are off (ms). */
  staleMs?: number
  /** Camera position smoothing (FUSION_POSITION_PARAMS; DESK_POSITION_PARAMS for a desk sheet). */
  position?: OneEuroParams
  /**
   * Carry the camera position forward at its measured speed from the last detection to the frame being drawn, by at
   * most this long (s). 0: the position stays where the last detection put it (life size, where nobody walks).
   */
  leadMaxS?: number
  /**
   * The lead grows with the camera's speed (m/s): none below the first, all of it above the second. A hand held still
   * still trembles, and carrying that tremor's measured speed forward makes the model shake (Wai's iPad, 30 Nov).
   */
  leadSpeedMps?: readonly [number, number]
}

/** Smoothing of the camera's speed for `leadMaxS` (Hz): slow enough that reading noise doesn't push the model about. */
const SPEED_CUTOFF_HZ = 3

export class PoseFusion {
  private samples: { t: number; D: Mat3 }[] = []
  private q: Quat | null = null
  private weight = 0
  private tq = 0
  private jump: { q: Quat; n: number } | null = null
  private resets: number[] = []
  private p: Vec3 | null = null
  private tp = 0
  private v: Vec3 = [0, 0, 0]
  private readonly pf: OneEuroVector
  private readonly o: Required<FusionOptions>
  private outliers = 0

  constructor(opts: FusionOptions = {}) {
    this.o = { memoryS: 30, outlierDeg: 6, jumpFrames: 8, historyMs: 1000, staleMs: 500, position: FUSION_POSITION_PARAMS, leadMaxS: 0, leadSpeedMps: [0, 0], ...opts }
    this.pf = new OneEuroVector(this.o.position)
  }

  /** For the on-screen diagnostics (?diag=1): how settled the code's orientation is and how often it was contradicted. */
  diagnostics(): { weight: number; resets: number; outliers: number; pending: number } {
    return { weight: this.weight, resets: this.resets.length, outliers: this.outliers, pending: this.jump?.n ?? 0 }
  }

  /** A device -> world rotation from the motion sensors, stamped in ms (performance.now()). */
  addOrientation(D: Mat3, tMs: number): void {
    this.samples.push({ t: tMs, D })
    while (this.samples.length > 2 && this.samples[1].t < tMs - this.o.historyMs) this.samples.shift()
  }

  /** The device rotation at time tMs: the last sample at or before it. Null without sensors, or when they went quiet. */
  orientationAt(tMs: number): Mat3 | null {
    const s = this.samples
    if (!s.length || s[s.length - 1].t < tMs - this.o.staleMs) return null
    for (let i = s.length - 1; i >= 0; i--) if (s[i].t <= tMs) return s[i].D
    return s[0].D
  }

  /** Feed one detection (the raw QR pose of the frame captured at tMs). False when there is no sensor sample for it. */
  addDetection(pose: Pose, quality: Quality, provisional: boolean, distanceM: number, tMs: number): boolean {
    const D = this.orientationAt(tMs)
    if (!D) return false
    const DC = mat3Mul(D, C_FROM_DEVICE)
    const w = (QUALITY_WEIGHT[quality] * (provisional ? 0.02 : 1)) / Math.max(distanceM, 0.5) ** 2
    this.updateOrientation(quatFromRotation(mat3Mul(DC, pose.R)), w, distanceM, tMs)
    this.updatePosition(DC, pose.t, tMs)
    return true
  }

  /**
   * Feed only where the camera is, from a detection that must not touch the code's orientation (the device was
   * turning: overlay.ts feedsFusion). Walking round a desk sheet turns the device the whole way, and the model has to
   * stay on the page meanwhile. False before the first full detection, or when there is no sensor sample for it.
   */
  addPosition(pose: Pose, tMs: number): boolean {
    const D = this.orientationAt(tMs)
    if (!D || !this.q) return false
    this.updatePosition(mat3Mul(D, C_FROM_DEVICE), pose.t, tMs)
    return true
  }

  private updatePosition(DC: Mat3, t: Vec3, tMs: number): void {
    const before = this.p
    const dt = (tMs - this.tp) / 1000
    this.p = this.pf.filter(mat3MulVec(DC, t).map((v) => -v), tMs / 1000) as Vec3
    if (before && dt > 0 && dt < 0.5) {
      const a = 1 / (1 + 1 / (2 * Math.PI * SPEED_CUTOFF_HZ * dt))
      this.v = this.v.map((v, i) => v + a * ((this.p![i] - before[i]) / dt - v)) as Vec3
    } else if (dt >= 0.5 || !before) this.v = [0, 0, 0]
    this.tp = tMs
  }

  /**
   * Marker -> camera for the frame captured at tMs, or null before the first detection or without sensors. `D`: the
   * device rotation to use instead of the sample at tMs (the still-spell average, rotationFilter.ts StillRotation).
   */
  poseAt(tMs: number, D_?: Mat3 | null): Pose | null {
    const D = D_ ?? this.orientationAt(tMs)
    if (!D || !this.q || !this.p) return null
    const CDt = mat3Mul(C_FROM_DEVICE, transpose3(D))
    const [v0, v1] = this.o.leadSpeedMps
    const speed = Math.hypot(...this.v)
    const share = v1 > v0 ? Math.min(1, Math.max(0, (speed - v0) / (v1 - v0))) : 1
    const lead = share * Math.min(this.o.leadMaxS, Math.max(0, (tMs - this.tp) / 1000))
    const p = lead > 0 ? (this.p.map((x, i) => x + this.v[i] * lead) as Vec3) : this.p
    return { R: mat3Mul(CDt, rotationFromQuat(this.q)), t: mat3MulVec(CDt, p).map((v) => -v) as Vec3 }
  }

  /** False after repeated re-anchoring (the sensors and the code keep disagreeing): use the QR pose alone. */
  trusted(tMs: number): boolean {
    return this.resets.filter((t) => t > tMs - 20_000).length < 3
  }

  /** Forget the code's pose (new intrinsics or code size: earlier detections were measured with the old ones). */
  reset(): void {
    this.q = null
    this.p = null
    this.v = [0, 0, 0]
    this.weight = 0
    this.jump = null
    this.pf.reset()
  }

  hasEstimate(): boolean {
    return this.q !== null && this.p !== null
  }

  private updateOrientation(qIn: Quat, w: number, distanceM: number, tMs: number): void {
    if (!this.q) {
      this.q = qIn
      this.weight = w
      this.tq = tMs
      return
    }
    this.weight *= Math.exp(-(tMs - this.tq) / 1000 / this.o.memoryS)
    this.tq = tMs
    const qi = align(qIn, this.q)
    const limit = (Math.max(this.o.outlierDeg, 3 * distanceM) * Math.PI) / 180
    if (this.weight >= 0.5 && angle(qi, this.q) > limit) {
      // An outlier. Several in a row that agree with each other are a real jump: re-anchor on them.
      this.outliers++
      if (this.jump && angle(align(qi, this.jump.q), this.jump.q) < limit) {
        this.jump = { q: nlerp(this.jump.q, align(qi, this.jump.q), 1 / (this.jump.n + 1)), n: this.jump.n + 1 }
      } else {
        this.jump = { q: qi, n: 1 }
      }
      if (this.jump.n >= this.o.jumpFrames) {
        this.q = this.jump.q
        this.weight = w * this.jump.n
        this.jump = null
        this.resets.push(tMs)
      }
      return
    }
    this.jump = null
    this.weight += w
    this.q = nlerp(this.q, qi, w / this.weight)
  }
}

function align(q: Quat, ref: Quat): Quat {
  return q[0] * ref[0] + q[1] * ref[1] + q[2] * ref[2] + q[3] * ref[3] < 0 ? [-q[0], -q[1], -q[2], -q[3]] : q
}

function angle(a: Quat, b: Quat): number {
  const d = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3])
  return 2 * Math.acos(Math.min(1, d))
}

function nlerp(a: Quat, b: Quat, k: number): Quat {
  const q: Quat = [a[0] + k * (b[0] - a[0]), a[1] + k * (b[1] - a[1]), a[2] + k * (b[2] - a[2]), a[3] + k * (b[3] - a[3])]
  const n = Math.hypot(q[0], q[1], q[2], q[3])
  return [q[0] / n, q[1] / n, q[2] / n, q[3] / n]
}
