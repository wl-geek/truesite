import { useEffect, useRef, useState } from 'react'
import { navigate, type Route } from '../router'
import { currentSection, isAtBottom, NAV_ITEMS, type NavId } from './navSections'
import './topbar.css'

/** `top`: the hero. `demo`: the demo video on the start page, linked from the hero but not listed in the nav. */
type SectionId = NavId | 'top' | 'demo'

/**
 * Scroll to a section of the start page, from any page (the tools navigate back to it first). The address shows
 * the section (/#about) so it can be shared, without adding a history entry for each tap.
 */
export function goToSection(id: SectionId): void {
  if (window.location.pathname !== '/') navigate('/')
  window.history.replaceState(null, '', id === 'top' ? '/' : `/#${id}`)
  // Smooth unless the reader asked for less motion (or the page isn't on screen, where it wouldn't move at all).
  const behavior: ScrollBehavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.visibilityState !== 'visible'
    ? 'auto' : 'smooth'
  let tries = 0
  const go = () => {
    if (id === 'top') return window.scrollTo({ top: 0, behavior })
    const el = document.getElementById(id)
    if (el) el.scrollIntoView({ behavior, block: 'start' })
    else if (tries++ < 20) setTimeout(go, 30)
  }
  go()
}

/**
 * Which start-page section the reader is in, for the nav's current marker (the rule is `currentSection`): measured
 * against a line a quarter of the way down the screen, under the bar. Every section gets a turn, on any window size.
 */
function useCurrentSection(enabled: boolean): NavId | null {
  const [current, setCurrent] = useState<NavId | null>(null)
  useEffect(() => {
    if (!enabled) return setCurrent(null)
    let raf = 0
    const measure = () => {
      raf = 0
      const line = (document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 0) + window.innerHeight * 0.25
      const tops = NAV_ITEMS.map((n) => ({ id: n.id, top: document.getElementById(n.id)?.getBoundingClientRect().top ?? null }))
      const page = { scrollY: window.scrollY, viewportHeight: window.innerHeight, pageHeight: document.documentElement.scrollHeight }
      const maxScroll = page.pageHeight - page.viewportHeight
      // How far the page can still scroll, so a tall window skips no section (a page that cannot scroll marks none early).
      setCurrent(currentSection(tops, line, isAtBottom(page), maxScroll > 0 ? maxScroll - page.scrollY : Infinity))
    }
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(measure) }
    measure()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [enabled])
  return current
}

/** How far down the page the reader is (0..1), written to the bar as --tb-progress without re-rendering. */
function useScrollProgress(bar: React.RefObject<HTMLElement | null>): void {
  useEffect(() => {
    let raf = 0
    const update = () => {
      raf = 0
      const max = document.documentElement.scrollHeight - window.innerHeight
      const p = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0
      bar.current?.style.setProperty('--tb-progress', p.toFixed(4))
    }
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(update) }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [bar])
}

/**
 * The app's top bar: brand, the nav and one call to action. Every nav item is a section of the start page, and on the
 * start page the marker (`aria-current="location"`) follows the reader through all of them. The 3D model and Checks
 * also have pages of their own: their links open the page, and are marked `aria-current="page"` there. On phones the
 * links fold into a menu.
 */
export function TopBar({ route }: { route: Route }) {
  const [open, setOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const barRef = useRef<HTMLElement>(null)
  useScrollProgress(barRef)
  const current = useCurrentSection(route.name === 'home')
  useEffect(() => setOpen(false), [route])
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    const onDown = (e: PointerEvent) => !menuRef.current?.contains(e.target as Node) && setOpen(false)
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onDown)
    }
  }, [open])

  const go = (id: SectionId) => (e: React.MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return // let new-tab clicks through
    e.preventDefault()
    setOpen(false)
    goToSection(id)
  }
  const openPage = (path: string, alreadyThere: boolean) => (e: React.MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return // let new-tab clicks through
    e.preventDefault()
    setOpen(false)
    if (!alreadyThere) { navigate(path); window.scrollTo(0, 0) }
  }
  /** On its own page a link is the current page; the 3D model stays put, and one check goes back to the list. */
  const pageState: Record<'model' | 'checks', { current: boolean; stay: boolean }> = {
    model: { current: route.name === 'viewer', stay: route.name === 'viewer' },
    checks: { current: route.name === 'checks', stay: route.name === 'checks' && !route.runId },
  }
  const icon = (d: string) => (
    <svg className="tb-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
  )
  const links = NAV_ITEMS.map((n) => {
    const here = current === n.id ? 'location' as const : undefined
    if (!('path' in n)) {
      return (
        <a key={n.id} href={`/#${n.id}`} className="tb-link" aria-current={here} onClick={go(n.id)}>
          {icon(n.icon)}<span>{n.label}</span>
        </a>
      )
    }
    const page = pageState[n.id]
    return (
      <a key={n.id} href={n.path} className="tb-link" aria-current={page.current ? 'page' : here} onClick={openPage(n.path, page.stay)}>
        {icon(n.icon)}<span>{n.label}</span>
      </a>
    )
  })

  return (
    <header className="topbar" ref={barRef}>
      <a href="/" className="brand" onClick={go('top')}>
        <img src="/favicon.svg" alt="" width="30" height="30" />
        <span className="brand-text">
          <span className="brand-name">TrueSite</span>
          <span className="brand-tag">Live BIM on site</span>
        </span>
      </a>
      <nav className="tb-nav" aria-label="Main">{links}</nav>
      <div className="tb-right" ref={menuRef}>
        <a href="/#live" className="tb-cta" onClick={go('live')}>Start live AR</a>
        <button type="button" className="tb-menu-btn" aria-expanded={open} aria-controls="tb-menu" aria-label="Menu" onClick={() => setOpen((o) => !o)}>
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            {open ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
          </svg>
        </button>
        {open && <nav id="tb-menu" className="tb-menu" aria-label="Main">{links}</nav>}
      </div>
    </header>
  )
}
