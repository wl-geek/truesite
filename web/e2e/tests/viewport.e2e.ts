import type { Page } from '@playwright/test'
import { expect, test } from '../support/fixtures'

/**
 * Chrome on an iPad can keep the page at its old width after the iPad is turned (ui/viewportWidth.ts). The real case
 * needs the device; these check the two ways the correction must never hurt a page: it leaves a page that already
 * fits its window alone, and a wrong reading is put back at once, never tried again.
 */
const ORIGINAL = 'width=device-width, initial-scale=1.0, viewport-fit=cover'
type FixState = { applied: number; rejected: string[]; last: string } | undefined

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

  test('a wrong reading is put back at once and not tried again @handheld', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'the correction runs only on iPhones and iPads')
    // Report the window as the screen's other side, as Chrome would for a page left at the old width.
    await page.addInitScript(() => {
      const short = Math.min(screen.width, screen.height)
      const long = Math.max(screen.width, screen.height)
      Object.defineProperty(window, 'outerWidth', { configurable: true, get: () => (Math.abs(window.innerWidth - short) <= 1 ? long : short) })
    })
    await page.goto('/')
    await expect.poll(async () => (await facts(page)).fix?.rejected.length, { timeout: 5000 }).toBe(1)
    await page.waitForTimeout(1000)
    const f = await facts(page)
    expect(f.meta).toBe(ORIGINAL)
    expect(f.fix?.applied).toBe(0)
    expect(f.fix?.last).toMatch(/put back/)
    expect(f.layout).toBe(f.inner)
    expect(f.scale).toBeCloseTo(1, 2)
  })
})
