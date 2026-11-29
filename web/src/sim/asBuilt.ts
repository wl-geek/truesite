/**
 * The simulated as-built state of the building site demo: what was "built" differently from the BIM design.
 * The virtual site (ui/VirtualSite.tsx) and the sample photos (scripts/make-samples.mjs) both render this,
 * and both show the list in plain words, so a reader can compare Gemini's findings with the truth.
 */
export type ViewpointId = 'P1' | 'P2' | 'P3' | 'P4'

/**
 * One deviation of the as-built from the design; `featuredAt` is the QR spot whose opening view shows it. A shifted
 * concrete column takes its rebar cage with it (`alsoMoves`), as it would on site.
 */
export type Deviation = (
  | { element: string; kind: 'missing'; note?: string; featuredAt: ViewpointId }
  | { element: string; kind: 'shifted'; offsetM: [number, number, number]; alsoMoves?: string[]; featuredAt: ViewpointId }
) & {
  /**
   * QR spots that can't show the defect, so its check there is not scored: too little of the element is in frame, or
   * (a shifted element) it moved along the line of sight from there, less than SIDEWAYS_MIN_M across it.
   */
  notShownAt?: ViewpointId[]
}

/**
 * Realistic site defects, each big enough for a camera to resolve from its QR spot (thin bracing far away is not):
 * an uncast column, setting-out errors, the open bay's beams not cast, steel not erected, a missing guardrail.
 * Each spot opens with two or three of them in view (asBuilt.test.ts checks the framing).
 * They are a demo scene, chosen to be visible from the QR spots: two earlier ones (a column moved straight away from P1,
 * which one photo cannot show, and a beam in the slab's shade) went on 28 Nov for a purlin and a roof brace that the
 * check marks from P4. The harder set stays in our test logs.
 * The stands sit on grid lines, so a purlin or truss member in line with the stand hides behind a slab-mat bar:
 * choose members off that line (measured in the check's ID buffer: every one here gets a numbered mark).
 */
/** A shift shows in a photo by how far the element moved across the line of sight; less than this is not scored. */
export const SIDEWAYS_MIN_M = 0.3

export const SITE_AS_BUILT: readonly Deviation[] = [
  { element: 'RC column C2', kind: 'missing', note: 'not cast yet: only its rebar cage stands', featuredAt: 'P1', notShownAt: ['P3'] },
  // From P3 and P4 the column moves along the line of sight (under 20 cm sideways): one photo from there can't show it.
  { element: 'RC column B2', kind: 'shifted', offsetM: [-0.6, 0, 0], alsoMoves: ['Column cage B2'], featuredAt: 'P1', notShownAt: ['P3', 'P4'] },
  { element: 'Beam D1-D2', kind: 'missing', note: 'not cast yet: the open bay is still to pour', featuredAt: 'P2' },
  { element: 'Truss T3 diagonal 6', kind: 'missing', featuredAt: 'P3' },
  { element: 'Purlin P4 B-C', kind: 'missing', featuredAt: 'P3' },
  { element: 'Edge beam B3-C3', kind: 'missing', note: 'not erected yet', featuredAt: 'P3' },
  { element: 'Edge protection east', kind: 'missing', note: 'missing (a fall hazard at level 1)', featuredAt: 'P2' },
  { element: 'Purlin P6 C-D', kind: 'missing', featuredAt: 'P4' },
  { element: 'Purlin P2 C-D', kind: 'missing', featuredAt: 'P4' },
  { element: 'Brace roof north C-D (1)', kind: 'missing', note: 'not installed yet', featuredAt: 'P4' },
]

/** Compass word for a plan offset (IFC x east, y north, z up). */
export function direction([dx, dy, dz]: [number, number, number]): string {
  if (Math.abs(dz) > Math.hypot(dx, dy)) return dz > 0 ? 'higher' : 'lower'
  return Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'east' : 'west') : (dy > 0 ? 'north' : 'south')
}

/** "Steel column B1: about 45 cm east of the design" (rough, never millimetres: spec copy rules). */
export function describeDeviation(d: Deviation): string {
  if (d.kind === 'missing') return `${d.element}: ${d.note ?? 'missing'}`
  const cm = Math.round((Math.hypot(...d.offsetM) * 100) / 5) * 5
  return `${d.element}: about ${cm} cm ${direction(d.offsetM)} of the design`
}

/** What the virtual demo planted on one element, in words for its details panel (shown once a check has run). */
export function plantedNote(name: string, deviations: readonly Deviation[] = SITE_AS_BUILT): string {
  const own = deviations.find((d) => d.element === name)
  if (own) return describeDeviation(own).slice(own.element.length + 2)
  const host = deviations.find((d) => d.kind === 'shifted' && d.alsoMoves?.includes(name))
  return host ? `moved with ${describeDeviation(host)}` : 'nothing: it was built as designed'
}
