import { useEffect } from 'react'

/**
 * Full-screen tool pages (live AR, the virtual demo) sit in a fixed layer over the page. Without this the page under
 * them could still scroll and rubber-band: on an iPad in Chrome (1 Dec) a swipe slid the top bar away, showed the
 * page background above it, and moved the live view's start card from the middle to the top or bottom of the screen.
 * While mounted, <html> gets .tool-page, which stops the page itself from scrolling; panels inside still scroll.
 */
export function useLockPageScroll(): void {
  useEffect(() => {
    const root = document.documentElement
    root.classList.add('tool-page')
    return () => root.classList.remove('tool-page')
  }, [])
}
