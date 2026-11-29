/**
 * The building site viewpoints, as laid out by bim/truesite_bim/site.py (VIEWPOINTS, STAND_OFF, CODE_Z).
 * siteViewpoints.test.ts checks them against bim/models/site/anchors.json, so the start page can't drift.
 */
export type Viewpoint = {
  id: 'P1' | 'P2' | 'P3' | 'P4'
  name: string
  /** Where the filmer stands (plan metres from point O, grid corner A1). */
  stand: [number, number]
  /** Looking direction from the standing spot towards the code (unit, along a grid axis). */
  look: [number, number]
  /** What this view shows, in a few words. */
  shows: string
  /** Looking this far up (degrees) from the standing spot puts the defects planted at this spot in view. */
  workPitchDeg: number
}

export const STAND_OFF_M = 1.5
export const CODE_HEIGHT_M = 1.4

export const SITE_VIEWPOINTS: readonly Viewpoint[] = [
  { id: 'P1', name: 'South approach', stand: [9, -4], look: [0, 1], shows: 'The concrete storey from the south', workPitchDeg: 14 },
  { id: 'P2', name: 'Under the slab', stand: [3, 3], look: [1, 0], shows: 'Concrete columns and the open bay\'s beams', workPitchDeg: 8 },
  { id: 'P3', name: 'Under the open bay', stand: [15, 9], look: [-1, 0], shows: 'The trusses and purlins overhead', workPitchDeg: 50 },
  { id: 'P4', name: 'East gable', stand: [22, 6], look: [-1, 0], shows: 'The east edge and the roof over the open bay', workPitchDeg: 34 },
]

/** Work further up than this (degrees) is overhead: the code at eye level is out of the picture when you look at it. */
const OVERHEAD_DEG = 20

/** The spot's planted defects are overhead (P3, P4): the virtual demo opens on the code and offers to look up. */
export function workIsOverhead(v: Viewpoint): boolean {
  return v.workPitchDeg > OVERHEAD_DEG
}

/**
 * How far up the virtual demo looks when it opens (degrees). You have just scanned the code, so it is in front of
 * you: the view opens on the work only where that keeps the code in the picture, and level on the code elsewhere.
 */
export function openPitchDeg(v: Viewpoint): number {
  return workIsOverhead(v) ? 0 : v.workPitchDeg
}

/**
 * The other QR spots, the most useful second viewpoint first: the one that sees most of the same elements
 * (measured on the logged sweeps: P1 and P2 share the ground-storey columns and beams, P2 and P4 the east bay).
 */
const SECOND_LOOK: Record<Viewpoint['id'], Viewpoint['id'][]> = {
  P1: ['P2', 'P3', 'P4'], P2: ['P1', 'P4', 'P3'], P3: ['P2', 'P1', 'P4'], P4: ['P2', 'P3', 'P1'],
}

export function otherViewpoints(current: Viewpoint['id']): Viewpoint[] {
  return SECOND_LOOK[current].map((id) => SITE_VIEWPOINTS.find((v) => v.id === id)!)
}

const COMPASS: Record<string, string> = { '0,1': 'north', '0,-1': 'south', '1,0': 'east', '-1,0': 'west' }

export function compass([dx, dy]: [number, number]): string {
  return COMPASS[`${dx},${dy}`] ?? ''
}

/** Code centre in plan metres: STAND_OFF_M ahead of the standing spot. */
export function codeAt(v: Viewpoint): [number, number] {
  return [v.stand[0] + STAND_OFF_M * v.look[0], v.stand[1] + STAND_OFF_M * v.look[1]]
}
