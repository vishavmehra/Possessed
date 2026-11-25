// Smoke journey: Entrance, then the Crypt (Demo Crypt, no camera, no AI worker needed), with zero console errors.
// Runs against the shared dev server locally and `vite preview` in CI (see playwright.config.ts).
import { test, expect, type ConsoleMessage } from 'playwright/test'

// Console errors we deliberately tolerate. Keep this list short, and explain every entry.
const tolerated = (m: ConsoleMessage) =>
  // The Spirit Router worker (:8787) is usually not running in dev; the app then uses its labelled offline fallback,
  // and Vite's /api proxy answers 5xx. That is a supported mode, not a bug.
  /\/api\//.test(m.location().url)

function watchErrors(page: import('playwright/test').Page) {
  const errors: string[] = []
  page.on('console', (m) => {
    if (m.type() === 'error' && !tolerated(m)) errors.push(`console.error: ${m.text().slice(0, 300)} @ ${m.location().url}`)
  })
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 300)}`))
  return errors
}

test('Entrance loads, then the Crypt loads with the Demo Crypt, no console errors', async ({ page }, testInfo) => {
  const errors = watchErrors(page)

  await test.step('Entrance renders', async () => {
    await page.goto('/')
    await expect(page.locator('main')).toBeVisible()
    await expect(page).toHaveTitle(/.+/)
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {}) // WebGL/video may never go idle; settle instead
    await page.waitForTimeout(1000) // let lazy chunks and late asset errors surface
  })

  await test.step('Enter the Crypt', async () => {
    // Prefer the real in-app path. If the Entrance does not (yet) expose a link to /crypt, fall back to a direct
    // navigation and SAY SO in the report: that run proved the Crypt route, not the Entrance-to-Crypt link.
    const link = page.locator('a[href="/crypt"]:visible').first()
    const viaLink = await link.waitFor({ state: 'visible', timeout: 5000 }).then(() => true, () => false)
    if (viaLink) {
      console.log(`[e2e ${testInfo.project.name}] Entrance to Crypt: clicked the real a[href="/crypt"] link`)
      await link.click()
    } else {
      const note = 'no visible a[href="/crypt"] on the Entrance; used direct navigation'
      console.log(`[e2e ${testInfo.project.name}] Entrance to Crypt: FALLBACK, ${note}`)
      testInfo.annotations.push({ type: 'entrance-to-crypt', description: note })
      await page.goto('/crypt')
    }
    await expect(page).toHaveURL(/\/crypt\/?$/)
  })

  await test.step('Crypt shows real Demo Crypt creatures', async () => {
    await expect(page.locator('main')).toBeVisible()
    // Every creature on the shelf links to the Possession Studio; the Demo Crypt must work with no camera and no network AI.
    await expect(page.locator('main a[href^="/possess/"]').first()).toBeVisible({ timeout: 20_000 })
    expect(await page.locator('main a[href^="/possess/"]').count()).toBeGreaterThan(0)
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})
    await page.waitForTimeout(1000)
  })

  expect(errors, `console/page errors:\n${errors.join('\n')}`).toEqual([])
})
