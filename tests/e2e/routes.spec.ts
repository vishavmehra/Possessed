// Cross-cutting checks over every main route: loads with no console errors at desktop (1440x900) and phone (390x844),
// one h1, no horizontal overflow on the phone; reduced motion (OS setting and the in-app toggle); keyboard-only
// reachability of each screen's primary action.
import { test, expect, type Page } from 'playwright/test'
import { DIVA, ZAP, expectNoErrors, settle, tabTo, watchErrors } from './helpers'

const ROUTES = [
  '/',
  '/crypt',
  '/summon',
  `/possess/${DIVA.id}`,
  '/stitch',
  '/unleash',
  `/haunt/${DIVA.id}`,
  `/h/${DIVA.id}`,
  '/whispers',
  '/seance',
  '/codex',
  '/brand',
  '/arena',
]

const VIEWPORTS = [
  { label: 'desktop 1440x900', viewport: { width: 1440, height: 900 }, mobile: false },
  { label: 'phone 390x844', viewport: { width: 390, height: 844 }, mobile: true },
] as const

for (const vp of VIEWPORTS) {
  test.describe(`routes at ${vp.label}`, () => {
    test.use({ viewport: vp.viewport, isMobile: vp.mobile, hasTouch: vp.mobile })
    for (const route of ROUTES) {
      test(`${route} loads cleanly`, async ({ page }) => {
        const errors = watchErrors(page)
        const res = await page.goto(route)
        expect(res?.ok(), `HTTP status for ${route}`).toBeTruthy()
        await expect(page.locator('main')).toBeVisible({ timeout: 20_000 })
        await settle(page, 2500)
        await expect(page.getByRole('heading', { level: 1 }), 'exactly one h1 per screen').toHaveCount(1)
        await expect(page).not.toHaveURL(/\/lost|404/)
        if (vp.mobile) {
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
          expect(overflow, 'horizontal overflow in px').toBeLessThanOrEqual(1)
        }
        expectNoErrors(errors)
      })
    }
  })
}

test.describe('reduced motion', () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test.describe('OS setting', () => {
    test.use({ reducedMotion: 'reduce' })

    test('the shell and the Crypt honour prefers-reduced-motion', async ({ page }) => {
      const errors = watchErrors(page)
      await page.goto('/crypt')
      await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced')
      // Reduced motion replaces the torch with static light, so every creature is reachable without the pointer effect.
      await expect(page.getByText('Reduced motion keeps the lights on.')).toBeVisible({ timeout: 20_000 })
      await expect(page.getByRole('switch', { name: 'Lights on' })).toBeChecked()
      await page.getByRole('button', { name: `Wake ${DIVA.name}` }).click()
      await expect(page.getByRole('group', { name: DIVA.name, exact: true })).toContainText('Awake')
      expectNoErrors(errors)
    })

    for (const route of ['/', `/possess/${DIVA.id}`, `/stitch?a=${DIVA.id}&b=${ZAP.id}`, '/unleash', `/h/${DIVA.id}`]) {
      test(`${route} loads with reduced motion and no errors`, async ({ page }) => {
        const errors = watchErrors(page)
        await page.goto(route)
        await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced')
        await expect(page.locator('main')).toBeVisible({ timeout: 20_000 })
        await settle(page, 2000)
        expectNoErrors(errors)
      })
    }
  })

  test('the in-app Reduce motion toggle switches the whole app', async ({ page }) => {
    await page.goto('/crypt')
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'full')
    const toggle = page.getByRole('group', { name: 'Session settings' }).getByRole('button', { name: 'Reduce motion' })
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced')
    await expect(page.getByText('Reduced motion keeps the lights on.')).toBeVisible()
  })
})

/** Each screen's primary action, by role and name (from the screens' own accessible names). */
const PRIMARY: { route: string; action: string; find: (p: Page) => ReturnType<Page['getByRole']> }[] = [
  { route: '/', action: 'Summon your first specimen', find: (p) => p.getByRole('link', { name: 'Summon your first specimen' }).first() },
  { route: '/crypt', action: `Open ${DIVA.name} in the Possession Studio`, find: (p) => p.getByRole('link', { name: `Open ${DIVA.name} in the Possession Studio` }) },
  { route: '/summon', action: 'Summon specimen', find: (p) => p.getByRole('button', { name: /^Summon specimen/ }) },
  { route: '/summon', action: 'Upload drop zone', find: (p) => p.getByRole('button', { name: /^Drop a photo here or press Enter to choose/ }) },
  { route: `/possess/${DIVA.id}`, action: 'Message box', find: (p) => p.getByRole('textbox', { name: 'Message' }) },
  { route: `/possess/${DIVA.id}`, action: 'Sleepy Grandpa card', find: (p) => p.getByRole('button', { name: /^Sleepy Grandpa,/ }) },
  { route: '/stitch', action: `Place ${DIVA.name} in slot A`, find: (p) => p.getByRole('button', { name: `Place ${DIVA.name} in slot A` }) },
  { route: `/stitch?a=${DIVA.id}&b=${ZAP.id}`, action: 'Stitch them together', find: (p) => p.getByRole('button', { name: /^Stitch them together/ }) },
  { route: '/unleash', action: 'Write the reel', find: (p) => p.getByRole('button', { name: 'Write the reel', exact: true }).first() },
  { route: `/haunt/${DIVA.id}`, action: 'Download QR (PNG)', find: (p) => p.getByRole('button', { name: 'Download QR (PNG)' }) },
  { route: `/h/${DIVA.id}`, action: 'Show me on the package', find: (p) => p.getByRole('button', { name: 'Show me on the package' }) },
]

test.describe('keyboard-only reachability', () => {
  test.use({ viewport: { width: 1440, height: 900 } })
  for (const { route, action, find } of PRIMARY) {
    test(`${route}: Tab reaches "${action}"`, async ({ page }, testInfo) => {
      // The operating table is the heaviest 3D scene. On CI's software renderer it starves the main thread, so Tab round trips
      // time out (60 s, and 180 s with test.slow). The controls are DOM either way, so CI walks Stitch's no-WebGL flat table.
      if (process.env.CI && route.startsWith('/stitch')) {
        await page.addInitScript(() => {
          const get = HTMLCanvasElement.prototype.getContext
          HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
            return /^(webgl2?|experimental-webgl)$/.test(type) ? null : (get as (...a: unknown[]) => RenderingContext | null).call(this, type, ...rest)
          } as typeof get
        })
      }
      await page.goto(route)
      await expect(page.locator('main')).toBeVisible({ timeout: 20_000 })
      await settle(page, 1500)
      const presses = await tabTo(page, find(page))
      testInfo.annotations.push({ type: 'tab-presses', description: String(presses) })
      // A focused control must look different from the unfocused one (focus ring on it or on its face/body child).
      const look = (el: Element) =>
        [el, ...el.querySelectorAll('*')].map((n) => {
          const s = getComputedStyle(n)
          return `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor} | ${s.boxShadow}`
        }).join('\n')
      const focused = await page.waitForTimeout(400).then(() => find(page).evaluate(look))
      await find(page).evaluate((el) => (el as HTMLElement).blur())
      await page.waitForTimeout(400) // let CSS transitions finish
      const blurred = await find(page).evaluate(look)
      expect(focused, 'visible focus indicator on the focused primary action').not.toBe(blurred)
    })
  }
})
