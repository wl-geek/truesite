// The ground under the live view: a grid at the model's ground level (IFC z = 0) that runs under the viewer's feet,
// so the design reads as standing on the same floor as the person. Without it nothing ties the model to the real
// ground and a building 2.5 m behind the code looks as if it floats in front of the camera.
// On a wall sheet it also marks the floor point below the code and the spot to stand on (STAND_BACK_M in front).
// Life size only: a desk sheet's 1:100 model stands on the printed page, which is all the ground it needs.
// The printed sheet hides the grid behind it: an invisible patch the size of the sheet writes depth after the model and
// before the grid, so grid lines on the floor beyond a wall code never draw across the code (Wai, 30 Nov), while the
// model still draws in full: a column swung past the paper is never cut off by it (Wai's park take, 30 Nov evening).
// Everything lives on EDGE_LAYER, so it never reaches the ID buffer, the design render or a tap on the model.
import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, ShaderMaterial, type Material } from 'three'
import type { Anchor } from '../api/types'
import { EDGE_LAYER } from './overlay'

/** Where the sheets tell the viewer to stand: this far in front of a wall code (metres). */
export const STAND_BACK_M = 1.5
const MARGIN_M = 8
const MAJOR_EVERY = 5
const GRID_COLOUR = 0x18b4ff
const MARK_COLOUR = 0xff6a13

export type GridPlan = {
  /** Grid lines every this many metres. */
  stepM: number
  /** [minX, minY, maxX, maxY] in IFC metres, on whole steps. */
  extent: [number, number, number, number]
  /** Floor point below a wall code and the standing spot in front of it; null when the code lies flat. */
  marks: { base: [number, number]; stand: [number, number] } | null
  /** The printed sheet around a wall code: four corners in IFC metres. Null when the code lies flat or its size is unknown. */
  sheet: [number, number, number][] | null
}

/**
 * The sheet around a code, in code sizes from its centre: the code sits near the top of the page with the notes and
 * the check bar below it (site-P*.pdf), so a bit more below than above, and the page's width either side.
 */
const SHEET = { half: 0.7, above: 0.65, below: 1.3 }

/**
 * When the sheet mask draws: after the translucent model (render order 0) and before the grid lines (1 to 3). As a
 * transparent material it sorts with them, and the model's opaque edges draw before every transparent part.
 */
export const SHEET_MASK_ORDER = 0.5

/** The grid for one anchor: around the building's footprint `box` ([minX, minY, maxX, maxY]) and the viewer's spot. */
export function planGrid(anchor: Pick<Anchor, 'position_m' | 'normal'> & Partial<Pick<Anchor, 'up' | 'qr_size_m'>>,
  box: readonly [number, number, number, number]): GridPlan {
  const stepM = 1
  const [nx, ny, nz] = anchor.normal
  const wall = Math.abs(nz) < 0.5
  const base: [number, number] = [anchor.position_m[0], anchor.position_m[1]]
  const len = Math.hypot(nx, ny) || 1
  const stand: [number, number] = [base[0] + (nx / len) * STAND_BACK_M, base[1] + (ny / len) * STAND_BACK_M]
  // Around the building, and room to step back and turn around on the grid.
  const xs = [box[0] - MARGIN_M, box[2] + MARGIN_M, base[0] - MARGIN_M, base[0] + MARGIN_M]
  const ys = [box[1] - MARGIN_M, box[3] + MARGIN_M, base[1] - MARGIN_M, base[1] + MARGIN_M]
  const down = (v: number) => Math.floor(v / stepM) * stepM
  const up = (v: number) => Math.ceil(v / stepM) * stepM
  return {
    stepM,
    extent: [down(Math.min(...xs)), down(Math.min(...ys)), up(Math.max(...xs)), up(Math.max(...ys))],
    marks: wall ? { base, stand } : null,
    sheet: wall && anchor.up && anchor.qr_size_m ? sheetCorners(anchor.position_m, anchor.normal, anchor.up, anchor.qr_size_m) : null,
  }
}

function sheetCorners(c: readonly number[], n: readonly number[], u: readonly number[], size: number): [number, number, number][] {
  const r = [u[1] * n[2] - u[2] * n[1], u[2] * n[0] - u[0] * n[2], u[0] * n[1] - u[1] * n[0]] // up x normal: across the page
  const rl = Math.hypot(...r) || 1
  const ul = Math.hypot(...u) || 1
  const at = (a: number, b: number): [number, number, number] =>
    [0, 1, 2].map((i) => c[i] + (r[i] / rl) * a * size + (u[i] / ul) * b * size) as [number, number, number]
  return [at(-SHEET.half, -SHEET.below), at(SHEET.half, -SHEET.below), at(SHEET.half, SHEET.above), at(-SHEET.half, SHEET.above)]
}

/** Line segments (x, y pairs) of the grid: [minor, major]. A major line every MAJOR_EVERY steps from the origin. */
export function gridSegments(plan: GridPlan): [number[], number[]] {
  const [x0, y0, x1, y1] = plan.extent
  const minor: number[] = []
  const major: number[] = []
  const isMajor = (v: number) => Math.abs(Math.round(v / plan.stepM) % MAJOR_EVERY) === 0
  for (let x = x0; x <= x1 + 1e-9; x += plan.stepM) (isMajor(x) ? major : minor).push(x, y0, x, y1)
  for (let y = y0; y <= y1 + 1e-9; y += plan.stepM) (isMajor(y) ? major : minor).push(x0, y, x1, y)
  return [minor, major]
}

/** Triangles (x, y) of a flat strip `w` wide along each segment (x0, y0, x1, y1): painted lines, not hairlines. */
export function strips(segments: readonly number[], w: number): number[] {
  const out: number[] = []
  for (let i = 0; i < segments.length; i += 4) {
    const [x0, y0, x1, y1] = [segments[i], segments[i + 1], segments[i + 2], segments[i + 3]]
    const len = Math.hypot(x1 - x0, y1 - y0)
    if (len < 1e-9) continue
    const px = (-(y1 - y0) / len) * (w / 2)
    const py = ((x1 - x0) / len) * (w / 2)
    out.push(x0 - px, y0 - py, x1 - px, y1 - py, x1 + px, y1 + py, x0 - px, y0 - py, x1 + px, y1 + py, x0 + px, y0 + py)
  }
  return out
}

function ring(cx: number, cy: number, r: number, n = 48): number[] {
  const out: number[] = []
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 2 * Math.PI
    const b = ((i + 1) / n) * 2 * Math.PI
    out.push(cx + r * Math.cos(a), cy + r * Math.sin(a), cx + r * Math.cos(b), cy + r * Math.sin(b))
  }
  return out
}

/**
 * Flat colour that fades with the distance from the camera (view-space metres), so the far grid doesn't pile up at
 * the horizon. The distance is worked out per pixel from the view-space position: a line 30 m long passes a metre
 * from the viewer while both its ends are far away.
 */
function paint(colour: number, opacity: number, fadeFrom: number, fadeTo: number): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    uniforms: { uColour: { value: new Color(colour) }, uOpacity: { value: opacity }, uFrom: { value: fadeFrom }, uTo: { value: fadeTo } },
    vertexShader: 'varying vec3 vPos; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vPos = mv.xyz; gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform vec3 uColour; uniform float uOpacity; uniform float uFrom; uniform float uTo; varying vec3 vPos; '
      + 'void main() { float a = uOpacity * (1.0 - smoothstep(uFrom, uTo, length(vPos))); if (a < 0.01) discard; gl_FragColor = vec4(uColour, a); }',
  })
}

function flat(xy: number[], z: number, material: ShaderMaterial, order: number): Mesh {
  const pos: number[] = []
  for (let i = 0; i < xy.length; i += 2) pos.push(xy[i], xy[i + 1], z)
  const geo = new BufferGeometry()
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3))
  const mesh = new Mesh(geo, material)
  mesh.layers.set(EDGE_LAYER)
  mesh.renderOrder = order
  mesh.frustumCulled = false // the AR camera's projection is set by hand
  return mesh
}

/** The grid as a child for ifcRoot (IFC metres, z up). `dispose()` frees its geometry and materials. */
export function makeGroundGrid(plan: GridPlan): Group & { dispose(): void } {
  const group = new Group() as Group & { dispose(): void }
  group.name = 'ground-grid'
  const [from, to] = [6, 16] // fades out between these distances from the camera (metres)
  const [thin, bold] = [0.015, 0.04] // line widths: 1.5 and 4 cm on the ground
  const [minor, major] = gridSegments(plan)
  const parts = [flat(strips(minor, thin), 0, paint(GRID_COLOUR, 0.55, from, to), 1), flat(strips(major, bold), 0, paint(GRID_COLOUR, 0.9, from, to), 2)]
  if (plan.marks) {
    const { base, stand } = plan.marks
    const mark = [...strips(ring(base[0], base[1], 0.1), 0.02), ...strips(ring(stand[0], stand[1], 0.3), 0.03), ...strips([base[0], base[1], stand[0], stand[1]], 0.02)]
    parts.push(flat(mark, 0.002, paint(MARK_COLOUR, 1, 1e6, 2e6), 3))
  }
  if (plan.sheet) parts.push(sheetMask(plan.sheet))
  group.add(...parts)
  group.dispose = () => parts.forEach((p) => { p.geometry.dispose(); (p.material as Material).dispose() })
  return group
}

/** The sheet as depth only: invisible, it keeps the grid behind the paper from drawing over it. The model is already drawn. */
function sheetMask(corners: [number, number, number][]): Mesh {
  const [a, b, c, d] = corners
  const geo = new BufferGeometry()
  geo.setAttribute('position', new Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3))
  const mesh = new Mesh(geo, new MeshBasicMaterial({ colorWrite: false, depthWrite: true, transparent: true, side: DoubleSide }))
  mesh.name = 'sheet-mask'
  mesh.layers.set(EDGE_LAYER)
  mesh.renderOrder = SHEET_MASK_ORDER
  mesh.frustumCulled = false
  return mesh
}

/** The grid is drawn at life size, unless `?grid=0` turns it off; never on a desk sheet (a scale model). */
export function gridWanted(search: string, scale: number): boolean {
  return scale >= 1 && new URLSearchParams(search).get('grid') !== '0'
}
