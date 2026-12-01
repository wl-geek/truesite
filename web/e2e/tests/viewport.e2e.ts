import type { Page } from '@playwright/test'
import { expect, test } from '../support/fixtures'

/**
 * Chrome on an iPad can keep the page at its old width after the iPad is turned (ui/viewportWidth.ts). The real case
 * needs the device; these check the two ways the correction must never hurt a page: it leaves a page that already
 * fits its window alone, and a correction that can't hold is undone and not tried again.
 */
const ORIGINAL = 'width=device-width, initial-scale=1.0, viewport-fit=cover'
type FixState = { applied: number; rejected: string[]; last: string; stopped: boolean } | undefined

const facts = (page: Page) => page.evaluate(() => ({
  inner: window.innerWidth,
  layout: document.documentElement.clientWidth,
  scale: window.visualViewport?.scale ?? 1,
  meta: document.querySelector('meta[name="viewport"]')?.getAttribute('content'),
  fix: (window as unknown as { __viewportFix?: FixState }).__viewportFix,
}))

test.describe('page width on phones and tablets', () => {
  test('a page that already fits its window is never touched @handheld', async ({ page, isMobile }) => {
    await page.goto('/')
    await page.waitForTimeout(1200)
    const f = await facts(page)
    expect(f.meta).toBe(ORIGINAL)
    expect(f.layout).toBe(f.inner)
    if (isMobile) expect(f.fix).toMatchObject({ applied: 0, rejected: [], last: 'watching' })
  })

  test('a wrong reading is put back and not tried again @handheld', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'the correction runs only on iPhones and iPads')
    // Report the window as the screen's other side, as Chrome would for a page left at the old width. The page
    // really is as wide as it shows, so the correction can't hold: it must be put back (or, when the reading flips
    // with each correction, stop) and leave the page as it was.
    await page.addInitScript(() => {
      const short = Math.min(screen.width, screen.height)
      const long = Math.max(screen.width, screen.height)
      Object.defineProperty(window, 'outerWidth', { configurable: true, get: () => (Math.abs(window.innerWidth - short) <= 1 ? long : short) })
    })
    await page.goto('/')
    await expect.poll(async () => (await facts(page)).fix?.last ?? '', { timeout: 15_000 }).toMatch(/put back|^stopped/)
    await page.waitForTimeout(3000) // and nothing more happens
    const f = await facts(page)
    expect(f.meta).toBe(ORIGINAL)
    expect(f.fix?.applied).toBe(0)
    expect(f.layout).toBe(f.inner)
    expect(f.scale).toBeCloseTo(1, 2)
  })
})

test.describe('tool pages hold still', () => {
  test('live AR and the virtual demo never scroll the page under them; the start page still scrolls @handheld', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'a touch device: the swipe that moved the page')
    const tryScroll = () => page.evaluate(() => { window.scrollTo(0, 400); return Math.round(window.scrollY) })
    await page.goto('/a/site/P1')
    await expect(page.getByRole('button', { name: 'Start camera' })).toBeVisible()
    expect(await tryScroll()).toBe(0)
    // The start card stays inside the screen.
    const box = await page.locator('.live-start').boundingBox()
    const vh = await page.evaluate(() => window.innerHeight)
    expect(box && box.y >= 0 && box.y + box.height <= vh + 1).toBe(true)
    await page.goto('/samples?at=P1')
    await expect(page.locator('.vs')).toBeVisible()
    expect(await tryScroll()).toBe(0)
    await page.goto('/')
    expect(await page.evaluate(() => document.documentElement.classList.contains('tool-page'))).toBe(false)
    expect(await tryScroll()).toBeGreaterThan(0)
  })
})
