import { expectClean, expect, test, VIEWPOINTS } from '../support/fixtures'
import type { Page } from '@playwright/test'

/** The nav, in order: every item is a section of the start page. Two also have a page of their own (`page`). */
const NAV = [
  { id: 'how', label: 'How it works', heading: 'How it works' },
  { id: 'live', label: 'Live AR', heading: 'See the BIM model live, through your camera' },
  { id: 'virtual', label: 'Virtual demo', heading: 'Try the idea in a virtual demo' },
  { id: 'model', label: '3D model', heading: 'The whole building, in 3D', page: '/model', open: 'Open the 3D model' },
  { id: 'checks', label: 'Checks', heading: 'Review every check in one place', page: '/checks', open: 'Open Checks' },
  { id: 'about', label: 'About', heading: 'How we built it' },
] as const
/** Every nav link scrolls to its section; the 3D model and Checks sections also carry the button to their page. */
const SECTIONS = NAV

/** Top of a section relative to the bottom of the sticky top bar, once smooth scrolling has settled. */
async function sectionOffset(page: Page, id: string): Promise<number> {
  let last = Number.NaN
  for (let i = 0; i < 40; i++) {
    const now = await page.evaluate((id) => {
      const bar = document.querySelector('.topbar')!.getBoundingClientRect().bottom
      return Math.round(document.getElementById(id)!.getBoundingClientRect().top - bar)
    }, id)
    if (now === last) return now
    last = now
    await page.waitForTimeout(100)
  }
  return last
}

async function atBottom(page: Page): Promise<boolean> {
  return page.evaluate(() => window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 4)
}

/** The visible set of section links: the bar on wide screens, the menu (opened here) on narrow ones. */
async function sectionLinks(page: Page) {
  const bar = page.locator('.tb-nav')
  if (await bar.isVisible()) return bar
  await page.getByRole('button', { name: 'Menu' }).click()
  const menu = page.locator('#tb-menu')
  await expect(menu).toBeVisible()
  return menu
}

test.describe('start page', () => {
  test('one page: hero, the demo video, then a section per nav item, in the nav\'s order; loads cleanly @handheld', async ({ page, log }) => {
    await page.goto('/')
    await expect(page).toHaveTitle('TrueSite · AR × BIM × AI for construction')
    await expect(page.getByRole('heading', { level: 1, name: 'See the design where you build. Check the build against it.' })).toBeVisible()
    for (const s of NAV) await expect(page.locator(`section#${s.id}`).getByRole('heading', { level: 2, name: s.heading, exact: true })).toBeAttached()
    const order = await page.evaluate(() => [...document.querySelectorAll('main section[id]')].map((s) => s.id))
    expect(order).toEqual(['demo', ...NAV.map((s) => s.id)])
    // The nav lists the same items in the same order (in the menu on a phone).
    const nav = await sectionLinks(page)
    await expect(nav.getByRole('link')).toHaveText(NAV.map((s) => s.label))
    if (await page.locator('#tb-menu').isVisible()) await page.keyboard.press('Escape')
    await expect(page.getByText('Visual check, not a survey: offsets are rough, in tens of centimetres.')).toBeVisible()
    await expect(page.locator('footer')).toContainText('Google Cloud AI Builder Cup 2026')
    await page.waitForLoadState('networkidle')
    // The hero picture really decoded (webp or jpg).
    expect(await page.locator('.home-visual img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true)
    expectClean(log)
  })

  test('each nav link scrolls its section under the bar, updates the address and marks the link @handheld', async ({ page, log }) => {
    await page.goto('/')
    for (const s of SECTIONS) {
      const links = await sectionLinks(page)
      await links.getByRole('link', { name: s.label }).click()
      await expect(page).toHaveURL(new RegExp(`/#${s.id}$`))
      await expect(page.locator('#tb-menu')).toBeHidden() // the phone menu closes after a pick
      const offset = await sectionOffset(page, s.id)
      // The section starts at the bar, unless the page ends first (About is the last section).
      if (!(await atBottom(page))) expect(Math.abs(offset), `${s.id} top vs the bar`).toBeLessThanOrEqual(4)
      else expect(offset).toBeLessThanOrEqual(4)
      if (await page.locator('.tb-nav').isVisible()) {
        await expect(page.locator('.tb-nav').getByRole('link', { name: s.label })).toHaveAttribute('aria-current', 'location')
        await expect(page.locator('.tb-nav [aria-current="location"]')).toHaveCount(1)
      }
    }
    // Picking sections replaces the address instead of stacking history entries.
    expect(await page.evaluate(() => history.length)).toBeLessThanOrEqual(2)
    expectClean(log)
  })

  test('the scroll marker follows the reader; the progress line fills from 0 to 1', async ({ page }) => {
    await page.goto('/')
    const progress = () => page.locator('.topbar').evaluate((el) => Number(getComputedStyle(el).getPropertyValue('--tb-progress') || el.style.getPropertyValue('--tb-progress') || 0))
    await expect.poll(progress).toBe(0)
    await expect(page.locator('.tb-nav [aria-current]')).toHaveCount(0) // the hero is not a nav section
    await page.locator('#virtual').evaluate((el) => el.scrollIntoView({ block: 'start' }))
    await page.mouse.wheel(0, 1) // a real scroll event for the listeners
    await expect(page.locator('.tb-nav').getByRole('link', { name: 'Virtual demo' })).toHaveAttribute('aria-current', 'location')
    const mid = await progress()
    expect(mid).toBeGreaterThan(0.2)
    expect(mid).toBeLessThan(0.95)
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    await page.mouse.wheel(0, 1)
    await expect.poll(progress).toBeGreaterThan(0.99)
    await expect(page.locator('.tb-nav').getByRole('link', { name: 'About' })).toHaveAttribute('aria-current', 'location')
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.mouse.wheel(0, -1)
    await expect.poll(progress).toBe(0)
    await expect(page.locator('.tb-nav [aria-current]')).toHaveCount(0)
  })

  test('scrolling from top to bottom, the marker visits every nav item in order, none skipped @handheld', async ({ page }) => {
    await page.goto('/')
    await page.waitForLoadState('networkidle')
    // The bar, or the phone menu: it stays open while the page scrolls under it.
    const nav = await sectionLinks(page)
    const marked = () => nav.locator('[aria-current]').evaluateAll((els) => els.map((e) => `${e.textContent} (${e.getAttribute('aria-current')})`))
    expect(await marked()).toEqual([]) // the hero is not a nav item
    const visited: string[] = []
    const step = Math.round((page.viewportSize()?.height ?? 800) / 6)
    for (let y = step, done = false; !done; y += step) {
      done = await page.evaluate(async (y) => {
        window.scrollTo(0, y)
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))) // the marker follows on the next frame
        return window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 4
      }, y)
      await page.waitForTimeout(20)
      const now = await marked()
      expect(now.length, `one marker at most, ${y} px down`).toBeLessThanOrEqual(1)
      if (now.length && now[0] !== visited.at(-1)) visited.push(now[0])
    }
    expect(visited).toEqual(NAV.map((s) => `${s.label} (location)`))
    // And back up: the same items in reverse, down to none in the hero.
    const back: string[] = []
    for (let y = await page.evaluate(() => window.scrollY); y > -step; y -= step) {
      await page.evaluate(async (y) => {
        window.scrollTo(0, Math.max(0, y))
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      }, y)
      await page.waitForTimeout(20)
      const now = await marked()
      if (now.length && now[0] !== back.at(-1)) back.push(now[0])
    }
    expect(back).toEqual(NAV.map((s) => `${s.label} (location)`).reverse())
    expect(await marked()).toEqual([])
  })

  test('on a window taller than the end of the page, the marker still visits every nav item', async ({ page }) => {
    // The page ends before the top of Checks comes near the top of a window this tall: it must not be skipped.
    await page.setViewportSize({ width: 1280, height: 3600 })
    await page.goto('/')
    await page.waitForLoadState('networkidle')
    const visited = await page.evaluate(async () => {
      const seen: string[] = []
      const max = document.documentElement.scrollHeight - window.innerHeight
      for (let y = 0; y <= max + 40; y += 40) {
        window.scrollTo(0, Math.min(y, max))
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
        const marked = [...document.querySelectorAll('.tb-nav [aria-current]')].map((e) => e.textContent ?? '')
        if (marked.length > 1) seen.push(`two markers at ${y}: ${marked.join(', ')}`)
        if (marked.length && marked[0] !== seen.at(-1)) seen.push(marked[0])
      }
      return seen
    })
    expect(visited).toEqual(NAV.map((s) => s.label))
  })

  test('the bar keeps every nav label on one line at its narrowest', async ({ page }) => {
    // 980 px is where the links move from the menu into the bar; a classic scrollbar takes some of that.
    for (const width of [980, 1000, 1024, 1079, 1080]) {
      await page.setViewportSize({ width, height: 700 })
      await page.goto('/')
      const links = page.locator('.tb-nav .tb-link')
      await expect(links).toHaveCount(NAV.length)
      const lines = await links.evaluateAll((els) => els.map((e) => {
        const text = document.createRange()
        text.selectNodeContents(e.querySelector('span')!)
        return text.getClientRects().length // one box per line of the label
      }))
      expect(lines, `label lines at ${width} px`).toEqual(NAV.map(() => 1))
      // Nothing in the bar overlaps or leaves the screen.
      const boxes = await page.locator('.topbar .brand, .tb-nav .tb-link, .tb-cta').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.right] }))
      for (let i = 1; i < boxes.length; i++) expect(boxes[i][0], `item ${i} starts after item ${i - 1} at ${width} px`).toBeGreaterThanOrEqual(boxes[i - 1][1] - 0.5)
      expect(boxes.at(-1)![1]).toBeLessThanOrEqual(width)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
    }
  })

  for (const s of NAV.filter((n) => 'page' in n)) {
    test(`a shared /#${s.id} link lands on the ${s.label} section; its button opens the page, where the nav link is current @handheld`, async ({ page }) => {
      await page.goto(`/#${s.id}`)
      await expect(page.locator(`section#${s.id}`).getByRole('heading', { level: 2, name: s.heading })).toBeVisible()
      await expect.poll(() => sectionOffset(page, s.id)).toBeLessThanOrEqual(4)
      expect(Math.abs(await sectionOffset(page, s.id)), `${s.id} top vs the bar`).toBeLessThanOrEqual(4)
      // On the start page the link marks where the reader is; it is not the current page.
      let nav = await sectionLinks(page)
      await expect(nav.getByRole('link', { name: s.label, exact: true })).toHaveAttribute('aria-current', 'location')
      await expect(nav.locator('[aria-current]')).toHaveCount(1)
      await expect(nav.getByRole('link', { name: s.label, exact: true })).toHaveAttribute('href', `/#${s.id}`)
      await page.locator(`section#${s.id}`).getByRole('link', { name: s.open }).click()
      await expect(page).toHaveURL(new RegExp(`${s.page}$`))
      nav = await sectionLinks(page)
      await expect(nav.getByRole('link', { name: s.label, exact: true })).toHaveAttribute('aria-current', 'page')
      await expect(nav.locator('[aria-current]')).toHaveCount(1)
      // From the page, its nav link goes back to its section on the start page (the journey, not a jump into the tool).
      await nav.getByRole('link', { name: s.label, exact: true }).click()
      await expect(page).toHaveURL(new RegExp(`/#${s.id}$`))
      await expect(page.locator(`section#${s.id}`).getByRole('heading', { level: 2, name: s.heading })).toBeVisible()
    })
  }

  test('the 3D model section, after the virtual demo, shows the model and opens it @handheld', async ({ page }) => {
    await page.goto('/')
    const order = await page.locator('main.home > section[id]').evaluateAll((els) => els.map((e) => e.id))
    expect(order.filter((id) => id !== 'demo')).toEqual(['how', 'live', 'virtual', 'model', 'checks', 'about'])
    const card = page.locator('section#model .way-model')
    await expect(card.locator('h3')).toHaveText('The 3D model')
    // The model card carries a picture of the model, with its colour key.
    const picture = card.getByRole('img', { name: /3D model of the demo building/ })
    await picture.scrollIntoViewIfNeeded()
    await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true)
    await expect(card.getByRole('list', { name: 'Colour key' }).getByRole('listitem')).toHaveText(['Columns', 'Beams', 'Trusses', 'Purlins', 'Bracing', 'Rebar'])
    await card.getByRole('link', { name: 'Open the 3D model' }).click()
    await expect(page).toHaveURL(/\/model$/)
    await expect(page.locator('.model-card')).toBeVisible()
  })

  test('No site? Two quicker ways in, under live AR: the virtual demo is the start, the desk sheet keeps both links @handheld', async ({ page }) => {
    await page.goto('/')
    const cards = page.locator('section#live .live-alt-cards > li')
    await expect(page.locator('section#live .live-alt-title')).toHaveText('No site? Two quicker ways in')
    await expect(cards.locator('h3')).toHaveText(['The virtual demo', 'On your desk · 1:100'])
    await expect(cards.nth(0)).toContainText('Start here')
    await expect(cards.nth(0).getByRole('link', { name: 'Try the virtual demo' })).toHaveAttribute('href', '/#virtual')
    await expect(cards.nth(1).getByRole('link', { name: 'Open live AR' })).toHaveAttribute('href', '/a/site/D1')
    await expect(cards.nth(1).getByRole('link', { name: 'Download the desk sheet' })).toHaveAttribute('href', '/sheets/site-D1.pdf')
  })

  test('the Checks section says what the page does, shows a picture of it, and one button opens Checks @handheld', async ({ page }) => {
    await page.goto('/')
    const section = page.locator('section#checks')
    for (const point of ['See what Gemini saw.', 'Confirm or dismiss.', 'Compare two viewpoints.', 'Keep the audit trail.']) {
      await expect(section.getByText(point)).toBeVisible()
    }
    // The picture is a picture: hidden from assistive tech, nothing in it to tap, and its caption says it is illustrative.
    const picture = section.locator('figure')
    await expect(picture.locator('figcaption')).toHaveText('One check in Checks, after a person\'s review. The findings are illustrative.')
    await expect(picture.locator('[aria-hidden="true"]')).toContainText('Confirmed by you')
    await expect(picture.locator('a, button, [tabindex]')).toHaveCount(0)
    // No measured numbers on the start page: no confidence value, no score.
    expect(await section.innerText()).not.toMatch(/\d\.\d\d|\d+ ?%|\d+ of \d+/)
    await expect(section.getByRole('link')).toHaveCount(1)
    await section.getByRole('link', { name: 'Open Checks' }).click()
    await expect(page).toHaveURL(/\/checks$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Checks' })).toBeVisible()
  })

  test('a shared /#about link lands on About; the brand goes back to the top', async ({ page }) => {
    await page.goto('/#about')
    await expect.poll(() => sectionOffset(page, 'about')).toBeLessThanOrEqual(4)
    await expect(page.locator('.tb-nav').getByRole('link', { name: 'About' })).toHaveAttribute('aria-current', 'location')
    await page.getByRole('link', { name: /TrueSite Live BIM on site/ }).click()
    await expect(page).toHaveURL(/\/$/)
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
  })

  test('both Start live AR buttons and Try the virtual demo jump to their sections', async ({ page }) => {
    await page.goto('/')
    await page.locator('.home-ctas').getByRole('link', { name: 'Start live AR' }).click()
    await expect(page).toHaveURL(/\/#live$/)
    await expect.poll(() => sectionOffset(page, 'live')).toBeLessThanOrEqual(4)
    await page.locator('.home-ctas').getByRole('link', { name: 'Try the virtual demo' }).click()
    await expect(page).toHaveURL(/\/#virtual$/)
    await expect.poll(() => sectionOffset(page, 'virtual')).toBeLessThanOrEqual(4)
    // The start-here card among the two quicker ways in goes to the same section.
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.locator('.live-alt-cards').getByRole('link', { name: 'Try the virtual demo' }).click()
    await expect(page).toHaveURL(/\/#virtual$/)
    await expect.poll(() => sectionOffset(page, 'virtual')).toBeLessThanOrEqual(4)
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.locator('.topbar').getByRole('link', { name: 'Start live AR' }).click()
    await expect(page).toHaveURL(/\/#live$/)
    await expect.poll(() => sectionOffset(page, 'live')).toBeLessThanOrEqual(4)
  })

  test('every /sheets, /models and /media file the page links to is a real file, and every app link opens a page', async ({ page, request }) => {
    await page.goto('/')
    await page.locator('details.home-details summary').click() // the download list folds away
    const hrefs = [...new Set(await page.locator('a[href]').evaluateAll((as) => as.map((a) => a.getAttribute('href')!)))]
    const files = hrefs.filter((h) => /^\/(sheets|models|media)\//.test(h))
    expect(files.sort()).toEqual(['/media/TrueSite-deck.pdf', '/sheets/site-D1.pdf', '/sheets/site-P1.pdf', '/sheets/site-P2.pdf', '/sheets/site-P3.pdf',
      '/sheets/site-P4.pdf', '/sheets/site-layout.pdf'])
    for (const href of files) {
      const res = await request.get(href)
      expect(res.status(), `${href} (sheets: generate them, see README.md)`).toBe(200)
      expect(res.headers()['content-type'], href).toBe('application/pdf')
      const body = await res.body()
      expect(body.subarray(0, 5).toString(), href).toBe('%PDF-')
      await expect(page.locator(`a[href="${href}"]`).first()).toHaveAttribute('download', '')
    }
    // The 3D model and the Quick Look file the live page can fetch.
    const project = await (await request.get('/api/projects/site')).json()
    const glb = await request.get(project.model_url)
    expect(glb.status()).toBe(200)
    expect(glb.headers()['content-type']).toBe('model/gltf-binary')
    const usdz = await request.get('/models/site.usdz')
    expect(usdz.status()).toBe(200)
    expect(usdz.headers()['content-type']).toBe('model/vnd.usdz+zip')
    // In-app links: the SPA answers each one with the app.
    const internal = hrefs.filter((h) => h.startsWith('/') && !files.includes(h))
    expect(internal).toEqual(expect.arrayContaining(['/model', '/a/site/D1', ...VIEWPOINTS.map((v) => `/a/site/${v.id}`),
      ...VIEWPOINTS.map((v) => `/samples?at=${v.id}`)]))
    for (const href of internal) {
      const res = await request.get(href)
      expect(res.status(), href).toBe(200)
      expect(res.headers()['content-type'], href).toContain('text/html')
    }
    // External links open in a new tab without handing over window.opener.
    for (const a of await page.locator('a[href^="http"]').all()) {
      await expect(a).toHaveAttribute('target', '_blank')
      await expect(a).toHaveAttribute('rel', /noopener/)
    }
  })

  test('the demo video is on YouTube too: linked under the player and in the team section', async ({ page }) => {
    await page.goto('/')
    for (const where of ['#demo', '#about']) {
      const link = page.locator(where).getByRole('link', { name: 'Watch the demo on YouTube' })
      await expect(link).toHaveAttribute('href', 'https://youtu.be/Vt63z7iUrL8')
      await expect(link).toHaveAttribute('target', '_blank')
    }
  })

  test('a shared link gets a preview: title, description and a 1200 x 630 image that is served', async ({ request }) => {
    const html = await (await request.get('/')).text() // what a link preview reads: the page as served, no JavaScript
    const meta = (key: string) => new RegExp(`<meta (?:property|name)="${key}" content="([^"]+)"`).exec(html)?.[1]
    expect(meta('og:title')).toBe('TrueSite · AR × BIM × AI for construction')
    expect(meta('og:description')).toMatch(/Gemini/)
    expect(meta('twitter:card')).toBe('summary_large_image')
    const image = new URL(meta('og:image') ?? '')
    expect(image.protocol).toBe('https:') // previews need an absolute URL
    const res = await request.get(image.pathname)
    expect(res.status()).toBe(200)
    expect(res.headers()['content-type']).toBe('image/jpeg')
    const jpeg = await res.body()
    expect(jpeg.length).toBeLessThan(300 * 1024) // WhatsApp leaves out bigger preview images
    let size: number[] = []
    for (let i = 2; i + 9 < jpeg.length && jpeg[i] === 0xff; i += 2 + jpeg.readUInt16BE(i + 2)) {
      const m = jpeg[i + 1]
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) { size = [jpeg.readUInt16BE(i + 7), jpeg.readUInt16BE(i + 5)]; break } // start of frame
    }
    expect(size).toEqual([1200, 630])
    expect([meta('og:image:width'), meta('og:image:height')]).toEqual(['1200', '630'])
  })

  test('How it works points to Checks, where a person confirms or dismisses each finding', async ({ page }) => {
    await page.goto('/')
    await page.locator('#how').getByRole('link', { name: 'Checks' }).click()
    await expect(page).toHaveURL(/\/checks$/)
    await expect(page.getByRole('heading', { name: 'No checks yet.' })).toBeVisible()
  })

  test('the nav works from the other pages too: 3D model -> About', async ({ page }) => {
    await page.goto('/model')
    await expect(page.locator('.model-card')).toBeVisible()
    await page.locator('.tb-nav').getByRole('link', { name: 'About' }).click()
    await expect(page).toHaveURL(/\/#about$/)
    await expect.poll(() => sectionOffset(page, 'about')).toBeLessThanOrEqual(4)
  })

  test('an unknown path opens the start page; an unknown API path is a JSON 404', async ({ page, request }) => {
    await page.goto('/no/such/page')
    await expect(page.getByRole('heading', { level: 1, name: /See the design where you build/ })).toBeVisible()
    const res = await request.get('/api/no-such-route')
    expect(res.status()).toBe(404)
    expect(res.headers()['content-type']).toContain('application/json')
  })

  test('the demo video: the hero link jumps to it; poster, captions and the video are served, the video in byte ranges', async ({ page, request }) => {
    await page.goto('/')
    await page.locator('.home-hero').getByRole('link', { name: /Watch the demo video/ }).click()
    await expect(page).toHaveURL(/#demo$/)
    const video = page.locator('section#demo video')
    await expect(video).toBeInViewport()
    await expect(video.locator('track[kind="captions"][srclang="en"]')).toHaveCount(1)
    for (const [file, type] of [['/media/truesite-demo-poster.jpg', 'image/jpeg'], ['/media/truesite-demo.vtt', 'text/vtt']]) {
      const r = await request.get(file)
      expect(r.status(), file).toBe(200)
      expect(r.headers()['content-type'], file).toContain(type)
    }
    expect((await request.get('/media/truesite-demo.vtt').then((r) => r.text())).startsWith('WEBVTT')).toBe(true)
    // iPhone Safari plays a video only from a server that answers range requests.
    const part = await request.get('/media/truesite-demo.mp4', { headers: { Range: 'bytes=0-1023' } })
    expect(part.status()).toBe(206)
    expect(part.headers()['content-type']).toContain('video/mp4')
    expect((await part.body()).length).toBe(1024)
    // Chrome asks for the whole file at once (bytes=0-), and Cloud Run refuses any response over 32 MiB.
    const size = Number(part.headers()['content-range']?.split('/')[1])
    expect(size).toBeLessThan(30 * 1024 * 1024)
    // An iPad never started the first web copy (Remotion's export: level 5.0, sRGB transfer, no colour box). The
    // file must be H.264 at level 4.1 or lower, tagged BT.709 throughout, with its header (moov) at the front.
    const head = Buffer.from(await (await request.get('/media/truesite-demo.mp4', { headers: { Range: 'bytes=0-524287' } })).body())
    expect(head.subarray(4, 8).toString('latin1')).toBe('ftyp')
    expect(head.indexOf('moov', 0, 'latin1')).toBeLessThan(64)
    const avcC = head.indexOf('avcC', 0, 'latin1')
    expect(avcC, 'avcC box').toBeGreaterThan(0)
    expect(head[avcC + 7], 'H.264 level_idc').toBeLessThanOrEqual(41)
    const colr = head.indexOf('colrnclx', 0, 'latin1')
    expect(colr, 'colr nclx box').toBeGreaterThan(0)
    expect([head.readUInt16BE(colr + 8), head.readUInt16BE(colr + 10), head.readUInt16BE(colr + 12)], 'primaries, transfer, matrix').toEqual([1, 1, 1])
  })

  test('the demo video offers YouTube when it never starts', async ({ page }) => {
    await page.route('**/media/truesite-demo.mp4*', (route) => route.abort())
    await page.goto('/#demo')
    const video = page.locator('section#demo video')
    await expect(video.locator('source')).toHaveAttribute('src', /\/media\/truesite-demo\.mp4\?v=\d+$/)
    const help = page.locator('section#demo .home-video-help')
    await expect(help).toHaveCount(0)
    await video.evaluate((v: HTMLVideoElement) => { v.muted = true; void v.play().catch(() => {}) })
    await expect(help).toContainText("The video hasn't started on this device.")
    await expect(help.getByRole('link', { name: 'Watch the same 3:56 cut on YouTube' })).toHaveAttribute('href', 'https://youtu.be/Vt63z7iUrL8')
  })

  test('a missing sheet is a real 404, not the app saved as a PDF', async ({ request }) => {
    const res = await request.get('/sheets/site-P9.pdf')
    expect(res.status()).toBe(404)
    expect(res.headers()['content-type'] ?? '').not.toContain('text/html')
  })

  test('the viewpoint cards open live AR and the virtual demo at the right spot', async ({ page }) => {
    await page.goto('/')
    for (const v of VIEWPOINTS) {
      await expect(page.locator('#live .vp-card', { hasText: v.name })).toHaveAttribute('href', `/a/site/${v.id}`)
      await expect(page.locator('#virtual .vp-card', { hasText: v.name })).toHaveAttribute('href', `/samples?at=${v.id}`)
    }
    await page.locator('#virtual .vp-card', { hasText: 'East gable' }).click()
    await expect(page).toHaveURL(/\/samples\?at=P4$/)
    await expect(page.getByRole('application', { name: /Virtual demo at P4, East gable/ })).toBeVisible()
  })
})
