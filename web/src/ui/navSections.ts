/**
 * The nav and the start page share one list: every nav item is a section of the start page, in this order, so the
 * nav's current marker can follow the reader down the page without skipping an item. Two items also have a page of
 * their own (`path`): their nav links open that page, and the start page shows what the page does.
 */
export type NavItem = { id: string; label: string; icon: string; path?: string }

export const NAV_ITEMS = [
  { id: 'how', label: 'How it works', icon: 'M4 6h16M4 12h10M4 18h6' },
  { id: 'live', label: 'Live AR', icon: 'M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M9 9h6v6H9z' },
  { id: 'model', label: '3D model', icon: 'M12 3 20 7.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12 4 7.5', path: '/model' },
  { id: 'virtual', label: 'Virtual demo', icon: 'M3 21h18M5 21V9l7-5 7 5v12M9 21v-6h6v6' },
  { id: 'checks', label: 'Checks', icon: 'M9 3h6v4H9zM9 5H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-3M9 14l2 2 4-4', path: '/checks' },
  { id: 'about', label: 'About', icon: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v6M12 7.5v.01' },
] as const satisfies readonly NavItem[]

export type NavId = (typeof NAV_ITEMS)[number]['id']

export function isNavId(id: string): id is NavId {
  return NAV_ITEMS.some((n) => n.id === id)
}

/** Where a section starts, measured from the top of the screen (null: the section is not on the page). */
export type SectionTop<T extends string = NavId> = { id: T; top: number | null }

/**
 * Which section the reader is in: the one that starts nearest above `line` (a line a little way down the screen), or
 * none while the first section is still below it. At the bottom of the page it is the last section, whose top may
 * never reach the line on a tall screen. `sections` come in page order.
 */
export function currentSection<T extends string>(sections: readonly SectionTop<T>[], line: number, atBottom: boolean): T | null {
  const onPage = sections.filter((s): s is { id: T; top: number } => s.top !== null)
  if (atBottom) return onPage.at(-1)?.id ?? null
  let current: { id: T; top: number } | null = null
  for (const s of onPage) if (s.top <= line && (current === null || s.top >= current.top)) current = s
  return current?.id ?? null
}

/** The page is scrolled to its end (within `slack` px, for sub-pixel rounding). Never true before the first scroll. */
export function isAtBottom(m: { scrollY: number; viewportHeight: number; pageHeight: number }, slack = 4): boolean {
  return m.scrollY > 0 && m.scrollY + m.viewportHeight >= m.pageHeight - slack
}
