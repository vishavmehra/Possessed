// Journey D (docs/18 §17): Unleash. Pick a creature and a ready format, write the script, compare the three hooks,
// choose one, check the preview (scene order + caption), export, and verify the downloaded file is a non-empty MP4.
import { readFileSync, statSync } from 'node:fs'
import { test, expect } from 'playwright/test'
import { DIVA, expectNoErrors, watchErrors } from './helpers'

test.use({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })

test('D: Unleash a Product Confession reel and download the MP4', async ({ page }, testInfo) => {
  test.setTimeout(900_000) // a real in-browser encode of ~23 s of video
  const errors = watchErrors(page)

  await test.step('pick a creature and a format', async () => {
    await page.goto(`/unleash?creature=${DIVA.id}`)
    await expect(page.getByRole('heading', { level: 1, name: 'Unleash' })).toBeVisible({ timeout: 20_000 })
    await expect(page.getByRole('main')).toContainText(DIVA.name, { timeout: 20_000 })
    const format = page.getByRole('radiogroup', { name: 'Reel format' }).getByRole('radio', { name: /^Product Confession/ })
    await format.click()
    await expect(format).toHaveAttribute('aria-checked', 'true')
  })

  const hooks = page.getByRole('radiogroup', { name: 'Hook' }).getByRole('radio')

  await test.step('write the script and compare the three hooks', async () => {
    await page.getByRole('button', { name: 'Write the reel', exact: true }).first().click()
    await expect(hooks).toHaveCount(3, { timeout: 60_000 })
    for (let i = 0; i < 3; i++) await expect(hooks.nth(i)).toBeEnabled({ timeout: 60_000 })
    const texts = (await hooks.allInnerTexts()).map((t) => t.trim())
    testInfo.annotations.push({ type: 'hooks', description: texts.join(' || ') })
    for (const t of texts) expect(t.length, 'hook text').toBeGreaterThan(8)
    expect(new Set(texts).size, 'the three hooks differ').toBe(3)
    await hooks.nth(1).click()
    await expect(hooks.nth(1)).toHaveAttribute('aria-checked', 'true')
  })

  await test.step('preview captions and timing', async () => {
    const stage = page.getByRole('region', { name: 'Reel stage' })
    await expect(stage.getByRole('list', { name: 'Scene order' })).toBeVisible({ timeout: 30_000 })
    expect(await stage.getByRole('list', { name: 'Scene order' }).getByRole('listitem').count()).toBeGreaterThan(1)
    const caption = page.getByRole('textbox', { name: 'Caption', exact: true })
    await expect(caption).toBeVisible()
    expect((await caption.inputValue()).trim().length, 'caption text').toBeGreaterThan(0)
  })

  await test.step('export and verify the MP4', async () => {
    await page.getByRole('tab', { name: 'Export' }).first().click()
    const small = page.getByRole('radio', { name: /720/ })
    if (await small.isVisible().catch(() => false)) await small.click() // faster encode on a shared machine
    const exportBtn = page.getByRole('button', { name: /^Export (MP4|WEBM)/ }).first()
    await expect(exportBtn).toBeEnabled({ timeout: 30_000 })
    await expect(exportBtn, 'this browser should encode MP4, not fall back to WebM').toHaveAccessibleName(/^Export MP4/)
    await exportBtn.click()
    const download = page.getByRole('link', { name: /^Download MP4/ }).first()
    await expect(download).toBeVisible({ timeout: 840_000 })
    const [file] = await Promise.all([page.waitForEvent('download'), download.click()])
    expect(file.suggestedFilename()).toMatch(/\.mp4$/i)
    const path = testInfo.outputPath(file.suggestedFilename())
    await file.saveAs(path)
    const size = statSync(path).size
    testInfo.annotations.push({ type: 'mp4-bytes', description: String(size) })
    expect(size, 'downloaded MP4 size').toBeGreaterThan(10_000)
    // ISO BMFF: bytes 4..8 of an MP4 are the "ftyp" box type.
    expect(readFileSync(path).subarray(4, 8).toString('ascii')).toBe('ftyp')
  })

  await test.step('another size offers a fresh export without rewriting the reel', async () => {
    // Regression: a finished 720 file used to stay on screen after picking 1080, with no Export button, so a second size
    // meant writing the reel again. Only the button's return is checked here (a second encode would double the run).
    const other = page.getByRole('radio', { name: /1080/ })
    if (!(await other.isVisible().catch(() => false))) return
    await other.click()
    await expect(page.getByRole('button', { name: /^Export (MP4|WEBM)/ }).first()).toBeEnabled({ timeout: 30_000 })
  })

  expectNoErrors(errors)
})
