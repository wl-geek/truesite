import type { Locator, Page } from '@playwright/test'
import { BUG } from '../support/bugs'
import { COACH_START, enterVirtualSite, expectClean, expect, FEATURED, PLANTED_TOTAL, recordCheckUploads, runVirtualCheck, stubGeminiFindsPlanted, test, VIEWPOINTS } from '../support/fixtures'

/** The 3D view's pixels (an element screenshot also shows what lies over it, so the coach card is masked). */
const canvasShot = (page: Page) => page.locator('canvas.vs-canvas').screenshot({ mask: [page.locator('.vs-coach')] })

/** Drag across the view, in fractions of the canvas. */
async function drag(page: Page, from: [number, number], to: [number, number]): Promise<void> {
  const box = (await page.locator('canvas.vs-canvas').boundingBox())!
  await page.mouse.move(box.x + box.width * from[0], box.y + box.height * from[1])
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * to[0], box.y + box.height * to[1], { steps: 8 })
  await page.mouse.up()
}

/** Answer the motion-access prompt as a phone would (headless Chromium has the iOS-style prompt and refuses it). */
async function motionAccess(page: Page, answer: 'granted' | 'denied'): Promise<void> {
  await page.addInitScript((a) => {
    (window.DeviceOrientationEvent as unknown as { requestPermission: () => Promise<string> }).requestPermission = async () => a
  }, answer)
}

/** How a toolbar switch is drawn: its track colour, where the knob sits, and the label's strength and background. */
function switchLook(input: Locator): Promise<{ track: string; knobX: number; opacity: string; background: string; color: string }> {
  return input.evaluate((el) => {
    const label = el.closest('label')!
    const track = label.querySelector('.vs-switch-track')!
    const knob = label.querySelector('.vs-switch-knob')!
    const st = getComputedStyle(label)
    return {
      track: getComputedStyle(track).backgroundColor,
      knobX: Math.round(knob.getBoundingClientRect().left - track.getBoundingClientRect().left),
      opacity: st.opacity, background: st.backgroundColor, color: st.color,
    }
  })
}

test.describe('virtual demo', () => {
  for (const v of VIEWPOINTS) {
    test(`${v.id}: intro, look around, the BIM overlay switch, Check as-built with the offline stand-in`, async ({ page, log }) => {
      const uploads = await recordCheckUploads(page)
      await enterVirtualSite(page, v.id, { onTheCode: true })
      await expect(page).toHaveTitle('Virtual demo · TrueSite')
      await expect(page.locator('.vs-chip')).toHaveText(`Virtual demo${v.id} · ${v.name}`)
      const coach = page.getByRole('note')
      await expect(coach).toContainText(`You're on the X at ${v.id}.`)
      await expect(coach).toContainText('drag, or use the arrow keys.')
      await expect(page.locator('canvas.vs-canvas')).toBeFocused() // arrow keys work straight away

      // Where the work is overhead (P3, P4) the view opens on the code: Take me to the roof looks up at it first.
      const lookUp = page.getByRole('button', { name: 'Take me to the roof' })
      if (await lookUp.count()) {
        await lookUp.click()
        await page.waitForTimeout(900) // the eased turn
      }
      // Turn on the spot: the first key puts the coach away, the next ones turn the view.
      await page.keyboard.press('ArrowLeft')
      await expect(coach).toBeHidden()
      const before = await canvasShot(page)
      for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowLeft')
      await expect.poll(async () => (await canvasShot(page)).equals(before)).toBe(false)
      for (let i = 0; i < 7; i++) await page.keyboard.press('ArrowRight')

      const overlay = page.getByRole('switch', { name: 'BIM overlay' })
      await expect(overlay).not.toBeChecked() // off from the start: the site first, the design when asked for
      await overlay.click()
      await expect(overlay).toBeChecked()
      await overlay.click()
      await expect(overlay).not.toBeChecked()

      const answer = page.waitForResponse((r) => r.url().endsWith('/api/check'))
      await runVirtualCheck(page, v.id)
      const response = await (await answer).json()
      expect(response).toMatchObject({ saved: true, photo_url: `/api/runs/${response.run_id}/photo.jpg`, result: { image_quality: 'good' } })
      const compared = response.result.findings.length as number
      // IMAGE 3 (#104): the photo with each marked element's design outline goes up with the photo and the render.
      const parts = await uploads()
      expect(parts.map((part) => part.name)).toEqual(['photo', 'render', 'overlay', 'context'])
      expect(parts.find((part) => part.name === 'overlay')).toMatchObject({ filename: 'overlay.jpg', type: 'image/jpeg', head: 'ffd8ff' })
      // Every planted defect this spot features has a numbered mark (#103), so Gemini is asked about it.
      const marked = (response.result.findings as { name: string }[]).map((f) => f.name)
      expect(marked).toEqual(expect.arrayContaining([...FEATURED[v.id]]))

      const results = page.getByRole('complementary', { name: 'Check results' })
      // Honest offline mode: the stand-in is never passed off as Gemini.
      await expect(results.locator('.vs-score-line')).toHaveText("Offline test mode: Gemini isn't connected on this server")
      await expect(results.locator('.vs-judged')).toHaveText(new RegExp(String.raw`^Checked by the offline stand-in \(not Gemini\) in \d+\.\d s · ${compared} elements compared · about US\$0\.000$`))
      await expect(results.getByRole('img', { name: /The BIM design render with numbered marks/ })).toBeVisible()
      await expect(results.getByRole('img', { name: 'Photo used for the as-built check' })).toBeVisible()
      for (const img of await results.locator('img').all()) {
        expect(await img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true)
      }
      const findings = results.getByRole('region', { name: 'As-built check results' })
      await expect(findings.locator('h2')).toHaveText(`0 possible deviations · ${compared} match · 0 can't judge`)
      await expect(findings).toContainText('Visual check, not a survey.')
      // Some planted defects are in this opening view, the rest are listed as not checked (C-24: not "elsewhere").
      const elsewhere = results.locator('details.vs-truth summary')
      await expect(elsewhere).toHaveText(/^Not checked in this view \(\d\)$/)
      expect(Number(/\((\d+)\)/.exec((await elsewhere.textContent())!)![1])).toBeLessThanOrEqual(PLANTED_TOTAL - FEATURED[v.id].length)

      await results.getByRole('button', { name: 'Hide results' }).click()
      await expect(results).toBeHidden()
      await page.getByRole('button', { name: 'Show results' }).click()
      await expect(results).toBeVisible()

      await page.getByRole('button', { name: 'Exit' }).click()
      await expect(page).toHaveURL(/\/#virtual$/)
      expectClean(log)
    })
  }

  test('tap the BIM overlay for an element\'s details; after a check, its result, the planted truth and Draft issue @handheld', async ({ page, log }) => {
    await stubGeminiFindsPlanted(page)
    await enterVirtualSite(page, 'P1')
    await page.getByRole('button', { name: 'Start looking around' }).click()
    const panel = page.locator('aside.element-panel')
    const box = (await page.locator('canvas.vs-canvas').boundingBox())!
    // With the overlay off (as it starts), a tap on the view opens nothing: the details come from the BIM overlay.
    await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.45)
    await expect(panel).toBeHidden()
    await page.getByRole('switch', { name: 'BIM overlay' }).click()
    let tapped: [number, number] | null = null
    for (const [fx, fy] of [[0.5, 0.45], [0.3, 0.5], [0.7, 0.5], [0.5, 0.3], [0.4, 0.6]] as const) {
      await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy)
      if (await panel.isVisible({ timeout: 1500 }).catch(() => false)) { tapped = [fx, fy]; break }
    }
    expect(tapped, 'some tap hits a design element').not.toBeNull()
    await expect(panel.getByRole('region', { name: 'Ask Gemini about this element' })).toBeVisible()
    await expect(panel.getByRole('button', { name: 'Turn to element' })).toBeVisible()
    await expect(panel).not.toContainText('Planted in this demo') // the truth waits for a check
    await page.keyboard.press('Escape')
    await expect(panel).toBeHidden()

    // Switched off again, a tap on the same spot opens nothing.
    await page.getByRole('switch', { name: 'BIM overlay' }).click()
    await page.mouse.click(box.x + box.width * tapped![0], box.y + box.height * tapped![1])
    await expect(panel).toBeHidden()
    expect(tapped).not.toBeNull()

    // After a check, picking a finding turns to its element and shows its result, the planted truth and Draft issue.
    await runVirtualCheck(page, 'P1')
    const results = page.getByRole('complementary', { name: 'Check results' })
    const first = results.getByRole('list', { name: 'Possible deviations' }).getByRole('listitem').first()
    const name = (await first.locator('.finding-text strong').textContent())!
    await first.locator('.finding-main').click()
    await expect(panel.locator('h2')).toHaveText(name)
    await expect(page.getByRole('switch', { name: 'BIM overlay' })).not.toBeChecked() // only its switch turns the design on
    const result = panel.getByRole('region', { name: 'As-built check result' })
    await expect(result).toContainText('Why it matters:')
    await expect(panel.locator('.ep-planted')).toContainText('Planted in this demo:')
    await result.getByRole('button', { name: 'Draft issue' }).click()
    await expect(page.getByRole('dialog', { name: 'New issue' })).toBeVisible()
    await page.getByRole('dialog', { name: 'New issue' }).getByRole('button', { name: 'Cancel' }).click()
    await panel.getByRole('button', { name: 'Close element details' }).click()
    await expect(panel).toBeHidden()
    await expect(results).toBeVisible() // on a phone the results come back once the details close
    expectClean(log)
  })

  test('the 3D model and the virtual demo share the check and the saved issues, and link to each other @handheld', async ({ page, log }) => {
    await stubGeminiFindsPlanted(page)
    await enterVirtualSite(page, 'P2')
    await runVirtualCheck(page, 'P2')
    const results = page.getByRole('complementary', { name: 'Check results' })
    await results.getByRole('list', { name: 'Possible deviations' }).getByRole('button', { name: 'Draft issue' }).first().click()
    const dialog = page.getByRole('dialog', { name: 'New issue' })
    await dialog.getByRole('textbox', { name: 'Title' }).fill('Shared issue (e2e)')
    await dialog.getByRole('button', { name: 'Save issue' }).click()
    await expect(dialog).toBeHidden()

    await results.getByRole('link', { name: 'Open the 3D model' }).click()
    await expect(page).toHaveURL(/\/model$/)
    await page.getByRole('button', { name: 'Last check results' }).click()
    const viewerResults = page.getByRole('region', { name: 'As-built check results' })
    const savedList = viewerResults.getByRole('region', { name: 'Saved issues' })
    await expect(savedList).toContainText('Shared issue (e2e)')
    await savedList.locator('.saved-issue-main').first().click()
    await expect(page.locator('aside.element-panel').getByRole('region', { name: 'Saved issues for this element' })).toContainText('Shared issue (e2e)')
    await page.locator('aside.element-panel').getByRole('button', { name: 'Close element details' }).click()

    await viewerResults.getByRole('link', { name: 'Open P2 in the virtual demo' }).click()
    await expect(page).toHaveURL(/\/samples\?at=P2$/)
    await expect(page.getByRole('application', { name: /Virtual demo at P2/ })).toBeVisible()
    expectClean(log)
  })

  test('P3 opens level, on the code, free to look around; a guide points up to the roof until the visitor looks there @handheld', async ({ page, log }) => {
    const marksOf = async () => {
      const answer = page.waitForResponse((r) => r.url().endsWith('/api/check'))
      await runVirtualCheck(page, 'P3')
      return ((await (await answer).json()).result.findings as { name: string }[]).map((f) => f.name)
    }
    const guide = page.getByRole('complementary', { name: 'Guide' })
    await enterVirtualSite(page, 'P3', { onTheCode: true })
    await expect(page.locator('.vs-coach')).toContainText('a few defects planted in the roof above you')
    await expect(page.locator('.vs-coach')).toContainText('an arrow shows the way')
    await expect(guide).toHaveCount(0) // not while the coach is up
    await page.getByRole('button', { name: 'Start looking around' }).click()
    await expect(page.locator('.vs-coach')).toBeHidden()
    await expect(guide).toContainText('The planted defects are up in the roof.')
    await expect(guide.locator('.vs-guide-arrow')).toBeVisible()
    const level = await marksOf() // straight from the opening view: the roof is out of the picture
    expect(level.filter((name) => (FEATURED.P3 as readonly string[]).includes(name)).length).toBeLessThan(FEATURED.P3.length)
    await expect(guide).toHaveCount(0) // a check is out: the guide steps aside

    // Take me there turns up to the work; the guide is done for this spot.
    await enterVirtualSite(page, 'P3', { onTheCode: true })
    await page.getByRole('button', { name: 'Start looking around' }).click()
    await guide.getByRole('button', { name: 'Take me there' }).click()
    await expect(guide).toHaveCount(0)
    await page.waitForTimeout(900) // the eased turn
    expect(await marksOf()).toEqual(expect.arrayContaining([...FEATURED.P3]))
    expectClean(log)
  })

  test('P4: looking up by hand puts the guide away for good, and the guide can be hidden @handheld', async ({ page, log }) => {
    const guide = page.getByRole('complementary', { name: 'Guide' })
    await enterVirtualSite(page, 'P4', { onTheCode: true })
    await page.getByRole('button', { name: 'Start looking around' }).click()
    await expect(guide).toBeVisible()
    await page.locator('canvas.vs-canvas').focus()
    for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowUp') // up to the roof
    await expect(guide).toHaveCount(0)
    for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowDown') // and back down: it has done its job
    await page.waitForTimeout(400)
    await expect(guide).toHaveCount(0)

    await enterVirtualSite(page, 'P4', { onTheCode: true })
    await page.getByRole('button', { name: 'Start looking around' }).click()
    await guide.getByRole('button', { name: 'Hide the guide' }).click()
    await expect(guide).toHaveCount(0)
    expectClean(log)
  })

  test('every planted defect in the view of the work gets a numbered mark on a tablet and a phone @handheld', async ({ page, log }, testInfo) => {
    test.skip(testInfo.project.name === 'desktop-chrome', 'the P1-P4 tests above check this on a laptop')
    const uploads = await recordCheckUploads(page)
    for (const v of VIEWPOINTS) {
      await enterVirtualSite(page, v.id)
      const answer = page.waitForResponse((r) => r.url().endsWith('/api/check'))
      await runVirtualCheck(page, v.id)
      const response = await answer
      const marked = ((await response.json()).result.findings as { name: string }[]).map((f) => f.name)
      expect.soft(marked, `numbered marks at ${v.id}`).toEqual(expect.arrayContaining([...FEATURED[v.id]]))
      expect.soft((await uploads()).map((part) => part.name), `IMAGE 3 sent at ${v.id}`).toContain('overlay')
    }
    expectClean(log)
  })

  test("Gemini's findings (stubbed): scorecard, Why it matters, Draft issue in Thai, save, site report", async ({ page, context, log }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    const stub = await stubGeminiFindsPlanted(page)
    await enterVirtualSite(page, 'P1')
    const checked = page.waitForResponse((r) => r.url().endsWith('/api/check'))
    await runVirtualCheck(page, 'P1')
    const runId = (await (await checked).json()).run_id as string
    const results = page.getByRole('complementary', { name: 'Check results' })

    // Scorecard against the planted truth: every planted defect in view but one found, one missed.
    const found = stub.last().filter((f) => f.severity !== null).length
    expect(found).toBeGreaterThan(0)
    await expect(results.locator('.vs-score-line')).toHaveText(`Gemini found ${found} of ${found + 1} planted defects in this view · no false alarms`)
    await expect(results.locator('.vs-score-list li.hit')).toHaveCount(found)
    await expect(results.locator('.vs-score-list li.miss')).toHaveCount(1)
    await expect(results.locator('.vs-judged')).toHaveText(/^Checked by gemini-3\.8-flash in /)

    // Findings: deviations first, with Gemini's words and the fixed "Why it matters" rule.
    const deviations = results.getByRole('list', { name: 'Possible deviations' }).getByRole('listitem')
    await expect(deviations).toHaveCount(found)
    await expect(deviations.first()).toContainText('Gemini:')
    await expect(deviations.first()).toContainText('Why it matters:')
    await expect(results.locator('.evidence-box')).toHaveCount(found)

    // Draft an issue from the first finding, in Thai.
    await deviations.first().getByRole('button', { name: 'Draft issue' }).click()
    const dialog = page.getByRole('dialog', { name: 'New issue' })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('textbox', { name: 'Title' })).not.toHaveValue('')
    const thai = page.waitForRequest((r) => r.url().endsWith('/api/issues/draft') && JSON.parse(r.postData() ?? '{}').language === 'th')
    await dialog.getByLabel(/Crew's language/).selectOption('th')
    expect(JSON.parse((await thai).postData()!)).toMatchObject({ run_id: runId, language: 'th' })
    await expect(dialog.getByRole('textbox', { name: 'Title' })).not.toHaveValue('')
    await expect(dialog.getByRole('textbox', { name: 'Description' })).toHaveValue(/Visual check, not a survey\./)
    await expect(dialog).toContainText('(set by TrueSite from the element type)')
    await dialog.getByRole('textbox', { name: 'Title' }).fill('ตรวจสอบเสา (e2e)')
    const saved = page.waitForResponse((r) => r.url().endsWith('/api/issues') && r.request().method() === 'POST')
    await dialog.getByRole('button', { name: 'Save issue' }).click()
    const issue = await (await saved).json()
    expect((await saved).status()).toBe(201)
    expect(issue).toMatchObject({ project_id: 'site', run_id: runId, title: 'ตรวจสอบเสา (e2e)', photo_url: `/api/runs/${runId}/photo.jpg` })
    await expect(dialog).toBeHidden()
    await expect(results.getByRole('status').filter({ hasText: 'Issue saved.' })).toBeVisible()
    // Saved for this browser session: listed under the results, its finding tagged, and copied as plain text.
    const listed = await page.evaluate(async () => {
      const r = await fetch('/api/issues?project_id=site', { headers: { 'X-Session-Id': localStorage.getItem('truesite.session')! } })
      return ((await r.json()).issues as { title: string }[]).map((i) => i.title)
    })
    expect(listed).toContain('ตรวจสอบเสา (e2e)')
    const savedList = results.getByRole('region', { name: 'Saved issues' })
    await expect(savedList.getByRole('listitem')).toHaveCount(1)
    await expect(savedList).toContainText('ตรวจสอบเสา (e2e)')
    await expect(deviations.first()).toContainText('✓ Issue saved')
    await savedList.getByRole('button', { name: 'Copy issue' }).click()
    await expect(savedList.getByRole('button', { name: 'Copied' })).toBeVisible()
    const copied = await page.evaluate(() => navigator.clipboard.readText())
    expect(copied).toMatch(/^ตรวจสอบเสา \(e2e\)\n(High|Medium|Low) severity · /)
    expect(copied).toContain('From a TrueSite as-built check. Visual check, not a survey.')
    // Picking it shows its element, whose details say the issue is saved.
    await savedList.locator('.saved-issue-main').click()
    const panel = page.locator('aside.element-panel')
    await expect(panel.getByRole('region', { name: 'Saved issues for this element' })).toContainText('ตรวจสอบเสา (e2e)')
    await panel.getByRole('button', { name: 'Close element details' }).click()

    // The day's site report from this visit's check, then in Thai, then copied.
    await results.getByRole('button', { name: "Write today's site report" }).click()
    const report = page.getByRole('dialog', { name: /Site report|Today's site report/ })
    await expect(report).toBeVisible()
    await expect(report.locator('.report')).toContainText('Visual check, not a survey.')
    const thaiReport = page.waitForRequest((r) => r.url().endsWith('/api/report') && JSON.parse(r.postData() ?? '{}').language === 'th')
    await report.getByLabel('Language').selectOption('th')
    expect(JSON.parse((await thaiReport).postData()!)).toEqual({ run_ids: [runId], language: 'th' })
    await expect(report.locator('.report')).toBeVisible()
    await report.getByRole('button', { name: 'Copy the report' }).click()
    await expect(report.getByRole('button', { name: 'Copied' })).toBeVisible()
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('Visual check, not a survey.')
    await report.getByRole('button', { name: 'Close' }).first().click()
    await expect(report).toBeHidden()
    expectClean(log)
  })

  test("Gemini's words are shown as text, never as HTML", async ({ page }) => {
    await page.route('**/api/check', async (route) => {
      const response = await route.fetch()
      const body = await response.json()
      Object.assign(body.result.findings[0], { status: 'missing', severity: 'high', explanation: '<img src=x onerror="window.__xss=1">gone' })
      body.result.summary = '<b>bold</b><script>window.__xss=2</script>'
      body.result.unexpected = [{ description: '<img src=y onerror="window.__xss=3">a skip', evidence_box: [10, 10, 100, 100] }]
      await route.fulfill({ response, json: body })
    })
    await enterVirtualSite(page, 'P1')
    await runVirtualCheck(page, 'P1')
    const results = page.getByRole('complementary', { name: 'Check results' })
    await expect(results.locator('.findings-panel .summary')).toHaveText('<b>bold</b><script>window.__xss=2</script>')
    await expect(results.getByText('<img src=x onerror="window.__xss=1">gone')).toBeVisible()
    await expect(results.getByText('<img src=y onerror="window.__xss=3">a skip')).toBeVisible()
    await expect(page.locator('img[src="x"], img[src="y"], .findings-panel b, .findings-panel script')).toHaveCount(0)
    expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined()
  })

  test('a failed save keeps the draft open and says so', async ({ page }) => {
    await stubGeminiFindsPlanted(page)
    await enterVirtualSite(page, 'P2')
    await runVirtualCheck(page, 'P2')
    await page.route('**/api/issues', (r) => (r.request().method() === 'POST' ? r.fulfill({ status: 503, json: { detail: { code: 'busy' } } }) : r.continue()))
    await page.getByRole('button', { name: 'Draft issue' }).first().click()
    const dialog = page.getByRole('dialog', { name: 'New issue' })
    await dialog.getByRole('textbox', { name: 'Title' }).fill('Keep me')
    await dialog.getByRole('button', { name: 'Save issue' }).click()
    await expect(dialog.getByRole('alert')).toHaveText("Couldn't save — try again.")
    await expect(dialog.getByRole('textbox', { name: 'Title' })).toHaveValue('Keep me')
  })

  test(BUG.issueErrorCopy, async ({ page }) => {
    await stubGeminiFindsPlanted(page)
    await enterVirtualSite(page, 'P2')
    await runVirtualCheck(page, 'P2')
    for (const detail of [{ code: 'rate_limited', retry_after_s: 600 }, { code: 'issue_cap' }]) {
      await page.unroute('**/api/issues')
      await page.route('**/api/issues', (r) => r.fulfill({ status: 429, json: { detail } }))
      await page.getByRole('button', { name: 'Draft issue' }).first().click()
      const dialog = page.getByRole('dialog', { name: 'New issue' })
      await dialog.getByRole('button', { name: 'Save issue' }).click()
      await expect(dialog.getByRole('alert')).not.toContainText('questions')
      await expect(dialog.getByRole('alert')).not.toHaveText("Couldn't save — try again.")
      await dialog.getByRole('button', { name: 'Cancel' }).click()
    }
  })

  test('two checks on one visit: the site report covers both', async ({ page }) => {
    await enterVirtualSite(page, 'P3')
    await runVirtualCheck(page, 'P3')
    await page.getByRole('button', { name: 'Hide results' }).click()
    await page.locator('canvas.vs-canvas').focus()
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown')
    await runVirtualCheck(page, 'P3')
    await expect(page.locator('.vs-report')).toContainText('The offline stand-in writes the site report from your 2 checks at P3:')
    const sent = page.waitForRequest((r) => r.url().endsWith('/api/report'))
    await page.getByRole('button', { name: "Write today's site report" }).click()
    expect(JSON.parse((await sent).postData()!).run_ids).toHaveLength(2)
    await expect(page.getByRole('dialog').locator('h2')).toHaveText('Site report: 0 items from 2 checks')
  })

  test("checks at two QR spots: the day's site report covers both (C-03)", async ({ page }) => {
    const runIds: string[] = []
    page.on('response', async (r) => {
      if (r.url().endsWith('/api/check') && r.ok()) runIds.push((await r.json()).run_id)
    })
    await enterVirtualSite(page, 'P1')
    await runVirtualCheck(page, 'P1')
    await page.getByRole('button', { name: 'Exit' }).click()
    await expect(page).toHaveURL(/\/#virtual$/)
    await page.locator('#virtual .vp-card', { hasText: VIEWPOINTS[1].name }).click()
    await expect(page.getByRole('button', { name: 'Start looking around' })).toBeVisible({ timeout: 60_000 })
    await runVirtualCheck(page, 'P2')
    await expect(page.locator('.vs-report')).toContainText('writes the site report from your 2 checks at P1 and P2:')
    const sent = page.waitForRequest((r) => r.url().endsWith('/api/report'))
    await page.getByRole('button', { name: "Write today's site report" }).click()
    await expect.poll(() => runIds.length).toBe(2)
    expect(JSON.parse((await sent).postData()!).run_ids).toEqual(runIds)
    await expect(page.getByRole('dialog').locator('h2')).toHaveText('Site report: 0 items from 2 checks')
  })

  test(BUG.offlineReport, async ({ page }) => {
    await enterVirtualSite(page, 'P1')
    await runVirtualCheck(page, 'P1')
    await expect(page.locator('.vs-score-line')).toHaveText("Offline test mode: Gemini isn't connected on this server")
    await page.getByRole('button', { name: "Write today's site report" }).click()
    const report = page.getByRole('dialog')
    await expect(report.locator('.report')).toBeVisible()
    await expect(report).not.toContainText('Gemini')
  })

  test('dragging turns the view @handheld', async ({ page }) => {
    await enterVirtualSite(page, 'P2')
    await drag(page, [0.12, 0.25], [0.18, 0.26]) // beside the coach card, which sits in the middle of the view
    await expect(page.getByRole('note')).toBeHidden()
    const before = await canvasShot(page)
    await drag(page, [0.12, 0.25], [0.4, 0.3])
    await expect.poll(async () => (await canvasShot(page)).equals(before)).toBe(false)
  })

  test(BUG.coachBlocksDrag, async ({ page }) => {
    await enterVirtualSite(page, 'P2')
    const card = (await page.getByRole('note').boundingBox())!
    await page.mouse.move(card.x + card.width * 0.7, card.y + card.height * 0.3) // the middle of the view, where a first drag starts
    await page.mouse.down()
    await page.mouse.move(card.x + card.width * 0.1, card.y + card.height * 0.4, { steps: 8 })
    await page.mouse.up()
    expect(await page.evaluate(() => String(window.getSelection()))).toBe('')
    await expect(page.getByRole('note')).toBeHidden() // the canvas took the drag
  })

  test('on small screens the intro note is never under the controls: Start looking around takes the tap @handheld', async ({ page }) => {
    // A phone held sideways, an upright phone with the browser's bars showing, and a small phone.
    for (const [width, height] of [[844, 390], [390, 664], [320, 568]]) {
      await page.setViewportSize({ width, height })
      await enterVirtualSite(page, 'P1')
      const start = page.getByRole('button', { name: 'Start looking around' })
      const box = (await start.boundingBox())!
      // Whatever is drawn on top at the button's corners is the button itself, not Check as-built or the view tools.
      for (const [x, y] of [[box.x + 4, box.y + 4], [box.x + box.width - 4, box.y + box.height - 4]]) {
        expect(await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.textContent, [x, y]), `${width}x${height}`).toBe('Start looking around')
      }
      expect(box.y + box.height, `${width}x${height}: inside the view`).toBeLessThanOrEqual(height)
      await start.click()
      await expect(page.getByRole('note')).toBeHidden()
      await expect(page.getByRole('button', { name: 'Check as-built' })).toBeEnabled()
    }
  })

  test('Turn with device is a switch like its neighbours: on looks on, never disabled @handheld', async ({ page, isMobile, log }) => {
    test.skip(!isMobile, 'touch devices only')
    await motionAccess(page, 'granted')
    await enterVirtualSite(page, 'P1')
    await expect(page.getByRole('note')).toContainText(/drag, or switch on Turn with device and turn your (phone|iPad|iPhone)\./)
    const tools = page.getByRole('toolbar', { name: 'View' })
    await expect(tools.getByRole('switch')).toHaveCount(3) // BIM overlay, Site clutter, Turn with device: one kind of control
    const turn = tools.getByRole('switch', { name: 'Turn with device' })
    const overlay = tools.getByRole('switch', { name: 'BIM overlay' })
    await expect(turn).toBeEnabled()
    await expect(turn).not.toBeChecked()
    const off = await switchLook(turn)
    expect(off.opacity).toBe('1') // off, but not disabled

    await turn.tap()
    await expect(turn).toBeChecked()
    await expect(page.getByRole('note')).toBeHidden() // turning it on puts the coach away
    // On: the knob to the right on the orange track, exactly as the BIM overlay switch shows it when on.
    await overlay.tap()
    await expect(overlay).toBeChecked()
    // Both settled (the knob slides): the same look.
    await expect.poll(async () => JSON.stringify(await switchLook(turn)) === JSON.stringify(await switchLook(overlay))).toBe(true)
    const on = await switchLook(turn)
    expect(on.track).toBe('rgb(255, 106, 19)')
    expect(on.track).not.toBe(off.track)
    expect(on.knobX).toBeGreaterThan(off.knobX)
    expect(on.opacity).toBe('1')
    // The tap leaves no hover behind: on a touch screen that grey used to make the control look switched off.
    expect(on.background).toBe('rgba(0, 0, 0, 0)')

    // What disabled does look like, for comparison: Site clutter while a check runs.
    let release = () => {}
    const held = new Promise<void>((resolve) => { release = resolve })
    await page.route('**/api/check', async (route) => { await held; await route.continue() })
    await page.getByRole('button', { name: 'Check as-built' }).click()
    const clutter = tools.getByRole('switch', { name: 'Site clutter' })
    await expect(clutter).toBeDisabled()
    expect((await switchLook(clutter)).opacity).toBe('0.5')
    await expect(turn).toBeEnabled()
    expect((await switchLook(turn)).opacity).toBe('1')
    // Checking: the button is busy, at full strength, not faded.
    const busy = page.getByRole('button', { name: 'Gemini is checking…' })
    await expect(busy).toHaveAttribute('aria-busy', 'true')
    expect(await busy.evaluate((el) => getComputedStyle(el).opacity)).toBe('1')
    release()
    await expect(page.getByRole('heading', { name: 'As-built check · P1' })).toBeVisible({ timeout: 60_000 })

    await page.getByRole('button', { name: 'Hide results' }).click()
    await turn.tap()
    await expect(turn).not.toBeChecked()
    await expect.poll(() => switchLook(turn)).toEqual(off)
    expectClean(log)
  })

  test('the BIM overlay stays off after a check, and a second check\'s photo has none of the first check\'s ghosts', async ({ page, log }) => {
    await recordCheckUploads(page)
    await stubGeminiFindsPlanted(page)
    await enterVirtualSite(page, 'P1')
    await page.getByRole('button', { name: 'Start looking around' }).click()
    const overlay = page.getByRole('switch', { name: 'BIM overlay' })
    await runVirtualCheck(page, 'P1')
    await expect(page.locator('aside[data-check="final"]')).toBeVisible()
    await expect(overlay).not.toBeChecked() // the results open; the design stays off until its switch
    await overlay.click() // on: the findings' design ghosts show
    await page.getByRole('complementary', { name: 'Check results' }).getByRole('button', { name: 'Hide results' }).click()
    await page.getByRole('button', { name: 'Check as-built' }).click()
    await expect(page.locator('aside[data-check="final"]')).toBeVisible({ timeout: 60_000 })
    // Orange and red pixels in each photo sent: the second (with the ghosts on screen) has no more than the first.
    const warm = await page.evaluate(async () => {
      const forms = (window as unknown as { __checkUploads: FormData[] }).__checkUploads
      const out: number[] = []
      for (const form of forms) {
        const bmp = await createImageBitmap(form.get('photo') as Blob)
        const c = new OffscreenCanvas(bmp.width, bmp.height)
        const g = c.getContext('2d')!
        g.drawImage(bmp, 0, 0)
        const d = g.getImageData(0, 0, bmp.width, bmp.height).data
        let n = 0
        for (let i = 0; i < d.length; i += 4) if (d[i] - d[i + 2] > 60 && d[i] - d[i + 1] > 35) n++
        out.push(n)
      }
      return out
    })
    expect(warm).toHaveLength(2)
    expect(warm[1], `warm pixels: first photo ${warm[0]}, second ${warm[1]}`).toBeLessThan(warm[0] * 1.2 + 2000)
    expectClean(log)
  })

  test('picking a finding turns to it and switches Turn with device off, so the device does not pull the view back @handheld', async ({ page, isMobile, log }) => {
    test.skip(!isMobile, 'touch devices only')
    await motionAccess(page, 'granted')
    await stubGeminiFindsPlanted(page)
    await enterVirtualSite(page, 'P1')
    const turn = page.getByRole('switch', { name: 'Turn with device' })
    await turn.tap()
    await expect(turn).toBeChecked()
    await runVirtualCheck(page, 'P1')
    const results = page.getByRole('complementary', { name: 'Check results' })
    await results.getByRole('list', { name: 'Possible deviations' }).getByRole('listitem').first().locator('.finding-main').click()
    await expect(page.locator('aside.element-panel')).toBeVisible()
    await expect(turn).not.toBeChecked()
    // Turn to element in the details does the same (on a tablet: a phone's details sheet covers the switches).
    if ((page.viewportSize()?.width ?? 0) >= 700) {
      await turn.tap()
      await expect(turn).toBeChecked()
      await page.locator('aside.element-panel').getByRole('button', { name: 'Turn to element' }).click()
      await expect(turn).not.toBeChecked()
    }
    expectClean(log)
  })

  test('Turn with device stays off when motion access is refused, and says to drag instead @handheld', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'touch devices only')
    await motionAccess(page, 'denied')
    await enterVirtualSite(page, 'P1')
    const turn = page.getByRole('switch', { name: 'Turn with device' })
    await turn.tap()
    await expect(page.getByText('Motion access was not allowed: drag to look around instead.')).toBeVisible()
    await expect(turn).not.toBeChecked()
    await expect(turn).toBeEnabled()
  })

  test('ten visits in one tab keep WebGL alive: each exit releases its contexts', async ({ page }) => {
    test.slow()
    const lost: string[] = []
    page.on('console', (m) => { if (/too many active webgl contexts|context lost/i.test(m.text())) lost.push(m.text()) })
    await page.goto('/#virtual')
    for (let i = 0; i < 10; i++) {
      const v = VIEWPOINTS[i % VIEWPOINTS.length]
      await page.locator('#virtual .vp-card', { hasText: v.name }).click() // in-app navigation: one document throughout
      await expect(page.getByRole('button', { name: COACH_START })).toBeVisible({ timeout: 60_000 })
      await page.getByRole('button', { name: 'Exit' }).click()
      await expect(page).toHaveURL(/\/#virtual$/)
    }
    await page.locator('#virtual .vp-card', { hasText: 'South approach' }).click()
    await runVirtualCheck(page, 'P1')
    await expect(page.getByRole('button', { name: 'Reload' })).toHaveCount(0)
    expect(lost).toEqual([])
  })

  test('/samples on its own goes to the virtual demo section of the start page', async ({ page }) => {
    await page.goto('/samples')
    await expect(page).toHaveURL(/\/#virtual$/)
    await expect(page.getByRole('heading', { name: 'Try the idea in a virtual demo' })).toBeInViewport()
  })

  test('the /samples redirect and Exit replace their history entry: Back never bounces or re-opens the spot (C-27)', async ({ page }) => {
    await page.goto('/')
    const start = await page.evaluate(() => history.length)
    await page.goto('/samples')
    await expect(page).toHaveURL(/\/#virtual$/)
    expect(await page.evaluate(() => history.length)).toBe(start + 1) // /samples became /#virtual: no entry of its own
    await page.locator('#virtual .vp-card', { hasText: VIEWPOINTS[0].name }).click()
    await expect(page.getByRole('button', { name: 'Start looking around' })).toBeVisible({ timeout: 60_000 })
    await page.getByRole('button', { name: 'Exit' }).click()
    await expect(page).toHaveURL(/\/#virtual$/)
    expect(await page.evaluate(() => history.length)).toBe(start + 2) // the spot became /#virtual too
    await page.goBack()
    await expect(page).toHaveURL(/\/#virtual$/)
    await expect(page.getByRole('application')).toHaveCount(0)
  })
})

test.describe('virtual demo: when the check cannot run', () => {
  /** A Gemini usage limit also opens the popup with a countdown over the page (#117); other failures don't. */
  type Limit = { title: string; wait: string; left: RegExp }
  const cases: { name: string; status: number; body: object | null; headers: Record<string, string>; text: string; limit?: Limit }[] = [
    { name: 'Gemini busy (503)', status: 503, body: { detail: { code: 'model_unavailable' } }, headers: { 'Retry-After': '5' },
      text: 'Gemini is busy right now. Try again in a minute.' },
    { name: 'per-IP limit (429)', status: 429, body: { detail: { code: 'rate_limited', retry_after_s: 1500 } }, headers: { 'Retry-After': '1500' },
      text: 'Too many checks from this network. Try again in about 25 min.',
      limit: { title: 'This network has used its Gemini checks for now', wait: 'Gemini is back for this network in', left: /^2[45]:\d\d$/ } },
    { name: 'daily cap (429)', status: 429, body: { detail: { code: 'daily_cap' } }, headers: {},
      text: "Today's free Gemini use is used up. Try the ready-made views (saved results), or come back tomorrow.",
      limit: { title: "Today's free Gemini use is used up", wait: 'Gemini is back in', left: /^(\d{1,2}:)?\d{1,2}:\d\d$/ } }, // to 00:00 UTC
    { name: "Google's quota (429)", status: 429, body: { detail: { code: 'model_quota', retry_after_s: 30 } }, headers: { 'Retry-After': '30' },
      text: "Gemini's usage limit is reached. Try again in about 1 min.",
      limit: { title: "Gemini's usage limit is reached", wait: 'Try again in', left: /^0:[0-3]\d$/ } },
    { name: 'photo blocked (422)', status: 422, body: { detail: { code: 'model_blocked' } }, headers: {},
      text: "This photo couldn't be checked. Try a different view." },
    { name: 'a proxy error page (502)', status: 502, body: null, headers: {}, text: 'Check failed. Try again.' },
  ]
  for (const c of cases) {
    test(`${c.name}: says so and offers a ready-made view`, async ({ page }) => {
      await page.route('**/api/check', (route) => route.fulfill(c.body
        ? { status: c.status, json: c.body, headers: c.headers }
        : { status: c.status, body: '<html>Bad gateway</html>', contentType: 'text/html' }))
      await enterVirtualSite(page, 'P4')
      await page.getByRole('button', { name: 'Check as-built' }).click()
      await expect(page.locator('.vs-notice')).toHaveText(c.text)
      if (c.limit) {
        const popup = page.getByRole('dialog', { name: c.limit.title })
        await expect(popup).toHaveAttribute('aria-modal', 'true')
        await expect(popup.locator('.ld-kicker')).toHaveText('Usage limit · not an error')
        await expect(popup.getByRole('timer')).toContainText(c.limit.wait)
        await expect(popup.getByRole('timer').locator('strong')).toHaveText(c.limit.left)
        await expect(popup.getByRole('button', { name: 'Open the ready-made views' })).toBeVisible()
        await expect(popup.getByRole('button', { name: 'Close' })).toBeFocused()
        await popup.getByRole('button', { name: 'Close' }).click()
        await expect(popup).toBeHidden()
      } else {
        await expect(page.getByRole('dialog')).toHaveCount(0)
      }
      await expect(page.getByRole('link', { name: 'Use a ready-made view instead' })).toHaveAttribute('href', '/samples?photos')
      await expect(page.getByRole('button', { name: 'Check as-built' })).toBeEnabled()
    })
  }

  // Open: LimitDialog focuses Close and handles Escape itself instead of using useModal, so Tab goes to the page.
  test.fixme(BUG.limitFocus, async ({ page }) => {
    await page.route('**/api/check', (route) => route.fulfill({ status: 429, json: { detail: { code: 'rate_limited', retry_after_s: 1500 } } }))
    await enterVirtualSite(page, 'P4')
    await page.getByRole('button', { name: 'Check as-built' }).click()
    const popup = page.getByRole('dialog', { name: 'This network has used its Gemini checks for now' })
    await expect(popup.getByRole('button', { name: 'Close' })).toBeFocused()
    for (const key of ['Tab', 'Shift+Tab', 'Shift+Tab']) {
      await page.keyboard.press(key)
      expect(await popup.evaluate((d) => d.contains(document.activeElement)), `focus inside the popup after ${key}`).toBe(true)
    }
  })

  test('no connection: says so', async ({ page }) => {
    await page.route('**/api/check', (route) => route.abort('internetdisconnected'))
    await enterVirtualSite(page, 'P4')
    await page.getByRole('button', { name: 'Check as-built' }).click()
    await expect(page.locator('.vs-notice')).toHaveText('No connection. Check your network and try again.')
  })
})
