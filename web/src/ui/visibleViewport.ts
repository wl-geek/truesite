/**
 * The part of the page the person can see, as CSS variables on <html>: --vv-top and --vv-h (px). On an iPad or a
 * phone the on-screen keyboard shrinks the visible area without moving position: fixed boxes, so a centred dialog
 * would sit half under the keyboard; the dialogs size and place themselves by these instead (styles.css .modal-backdrop).
 */
export function trackVisibleViewport(win: Window = window): () => void {
  const vv = win.visualViewport
  if (!vv) return () => undefined
  const root = win.document.documentElement
  const update = () => {
    root.style.setProperty('--vv-top', `${Math.max(0, Math.round(vv.offsetTop))}px`)
    root.style.setProperty('--vv-h', `${Math.round(vv.height)}px`)
  }
  update()
  vv.addEventListener('resize', update)
  vv.addEventListener('scroll', update)
  return () => {
    vv.removeEventListener('resize', update)
    vv.removeEventListener('scroll', update)
  }
}
