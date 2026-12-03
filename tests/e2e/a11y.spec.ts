// Accessibility. Four groups in this file:
//   1. axe-core (WCAG 2.0/2.1 A + AA) over every main screen at desktop and phone width, plus the 404 page. Fails on serious
//      and critical violations; moderate and minor ones are attached to the test report but do not fail it.
//   2. keyboard: a full Tab pass over /, /possess/:id and /stitch (reachable, visible focus ring, no trap).
//   3. dialogs: focus trap and focus return for the Exorcise dialog and rite, and for the non-modal Haunt consent card.
//   4. reduced motion: no looping animation, and the headline and primary action are plainly visible.
//
// The axe scans run with reduced motion ON: every keyframe collapses to its end state (src/styles/base.css), so axe never
// samples a half-faded colour mid-entrance and reports a contrast pair that does not exist at rest.
//
// Excluded from the scan: nothing. The R3F <canvas> elements carry role="img" + aria-label (or aria-hidden) in the app, and
// axe has no rule that flags WebGL internals, so no `exclude()` is needed. If one ever is, add it here with the reason.
import AxeBuilder from '@axe-core/playwright'
import { test, expect, type Page, type TestInfo } from 'playwright/test'
import { DIVA, settle } from './helpers'

const ROUTES = [
  '/',
  '/crypt',
  '/summon',
  `/possess/${DIVA.id}`,
  '/stitch',
  '/unleash',
  `/haunt/${DIVA.id}`,
  `/h/${DIVA.id}`,
  '/whispers?data=demo',
  '/seance',
  '/codex',
  '/brand',
  '/arena',
  '/judge', // judge sign-in form (the dev Worker is down, so it renders signed out)
  '/this-chamber-does-not-exist', // the 404 page (LostPage)
]

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

const VIEWPORTS = [
  { label: 'desktop 1440x900', viewport: { width: 1440, height: 900 }, mobile: false },
  { label: 'phone 390x844', viewport: { width: 390, height: 844 }, mobile: true },
] as const

/** Waits until the route chunk has rendered and no ritual loader (role=status + aria-busy) is on screen. */
async function waitForScreen(page: Page) {
  await page.locator('main').waitFor({ state: 'visible', timeout: 20_000 })
  await page.waitForFunction(() => !document.querySelector('[role="status"][aria-busy="true"]'), undefined, { timeout: 20_000 }).catch(() => {})
  await settle(page, 1500)
}

async function scan(page: Page, testInfo: TestInfo, name: string) {
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze()
  const blocking = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
  const advisory = violations.filter((v) => !blocking.includes(v))
  const lines = (list: typeof violations) =>
    list.map((v) => {
      const nodes = v.nodes
        .slice(0, 4)
        .map((n) => `    ${n.target.join(' >> ')}\n      ${(n.failureSummary ?? '').replace(/\s+/g, ' ').slice(0, 260)}`)
        .join('\n')
      return `- [${v.impact}] ${v.id}: ${v.help} (${v.nodes.length} node${v.nodes.length === 1 ? '' : 's'})\n${nodes}`
    })
  if (advisory.length) await testInfo.attach(`${name}-advisory.txt`, { body: lines(advisory).join('\n'), contentType: 'text/plain' })
  expect(blocking, `serious/critical axe violations on ${name}:\n${lines(blocking).join('\n')}`).toEqual([])
}

for (const vp of VIEWPORTS) {
  test.describe(`a11y at ${vp.label}`, () => {
    test.use({ viewport: vp.viewport, isMobile: vp.mobile, hasTouch: vp.mobile, reducedMotion: 'reduce' })
    for (const route of ROUTES) {
      test(`${route} has no serious or critical axe violations`, async ({ page }, testInfo) => {
        await page.goto(route)
        await waitForScreen(page)
        await scan(page, testInfo, `${route} @ ${vp.label}`)
      })
    }
  })
}

// ── Keyboard pass ────────────────────────────────────────────────────────────────────────────────────────────────────
// Tabs through a whole screen and checks: every visible control gets focus (reachable), each stop shows a focus ring, the
// ring is not hidden behind fixed chrome, focus never sticks on one element, and the cycle comes back to the start (no trap).

interface Stop {
  id: number
  label: string
  ring: boolean
  covered: boolean
}
type Probe = { id: (el: Element) => number; probe: () => Stop; visited: Element[] }

async function installProbe(page: Page) {
  await page.evaluate(() => {
    const ids = new WeakMap<Element, number>()
    let n = 0
    const id = (el: Element) => {
      let v = ids.get(el)
      if (!v) ids.set(el, (v = ++n))
      return v
    }
    const visited: Element[] = []
    // a focus ring is an outline, or a Tailwind-style ring: a zero-offset box-shadow with a spread of 2px or more
    const ringOn = (el: Element) => {
      const s = getComputedStyle(el)
      const outline = s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0 && !/rgba?\(\s*\d+,\s*\d+,\s*\d+,\s*0\)/.test(s.outlineColor)
      return outline || /\b0px 0px (?:\d+(?:\.\d+)?px )?(?:[2-9]|\d{2,})(?:\.\d+)?px/.test(s.boxShadow)
    }
    const probe = (): Stop => {
      const el = document.activeElement
      if (!el || el === document.body || el === document.documentElement) return { id: 0, label: '(document)', ring: true, covered: false }
      const text = (el.getAttribute('aria-label') ?? el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 48)
      if (!visited.includes(el)) visited.push(el)
      const r = el.getBoundingClientRect()
      const hit = document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)), Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2)))
      // the ring may sit on the control, on a child (sticker face) or on a wrapper that reacts to :has(:focus-visible), up to 3 levels up
      let ring = ringOn(el) || [...el.querySelectorAll('*')].some(ringOn)
      for (let a = el.parentElement, depth = 0; !ring && a && depth < 3; a = a.parentElement, depth++) ring = ringOn(a)
      return { id: id(el), label: `${el.tagName.toLowerCase()}${el.getAttribute('role') ? `[${el.getAttribute('role')}]` : ''} "${text}"`, ring, covered: !hit || !(el === hit || el.contains(hit) || hit.contains(el)) }
    }
    ;(window as unknown as { __a11y: Probe }).__a11y = { id, probe, visited }
  })
}

/**
 * Every focusable control currently rendered (not hidden, inert or a skipped radio) that Tab never landed on. A roving-focus group
 * root (tabindex 0, hands focus straight to one of its children) counts as reached once a descendant has held focus.
 */
async function unreachable(page: Page) {
  return page.evaluate(
    () => {
      const { visited } = (window as unknown as { __a11y: Probe }).__a11y
      const sel = 'a[href], button, input:not([type=hidden]), select, textarea, summary, [tabindex], [contenteditable=""], [contenteditable="true"]'
      return [...document.querySelectorAll<HTMLElement>(sel)]
        .filter((el) => {
          if (el.tabIndex < 0 || (el as HTMLButtonElement).disabled || el.closest('[inert],[aria-hidden="true"],[hidden]')) return false
          const s = getComputedStyle(el)
          const r = el.getBoundingClientRect()
          if (s.visibility === 'hidden' || s.display === 'none' || r.width < 1 || r.height < 1) return false
          if (el instanceof HTMLInputElement && el.type === 'radio' && el.name && !el.checked && document.querySelector(`input[type=radio][name="${CSS.escape(el.name)}"]:checked`)) return false
          if (el.matches('.sr-only') && !el.matches(':focus')) return false
          return !visited.some((v) => v === el || el.contains(v))
        })
        .map((el) => `${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 48)}"`)
    },
  )
}

async function tabAudit(page: Page, max = 400) {
  await installProbe(page)
  await page.evaluate(() => {
    ;(document.activeElement as HTMLElement | null)?.blur()
    window.scrollTo(0, 0)
  })
  const stops: Stop[] = []
  let cycled = false
  let stuck: string | null = null
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab')
    const s = await page.evaluate(() => (window as unknown as { __a11y: Probe }).__a11y.probe())
    if (s.id === 0 || (stops.length > 0 && s.id === stops[0].id)) {
      cycled = true
      break
    }
    if (stops.length > 0 && s.id === stops.at(-1)!.id) {
      stuck = s.label
      break
    }
    stops.push(s)
  }
  return {
    stops,
    cycled,
    stuck,
    unreached: await unreachable(page),
    noRing: stops.filter((s) => !s.ring).map((s) => s.label),
    covered: stops.filter((s) => s.covered).map((s) => s.label),
  }
}

test.describe('keyboard', () => {
  test.use({ viewport: { width: 1440, height: 900 } })
  for (const route of ['/', `/possess/${DIVA.id}`, '/stitch']) {
    test(`${route}: every control is reachable by Tab, shows a focus ring and nothing traps focus`, async ({ page }, testInfo) => {
      test.setTimeout(120_000)
      await page.goto(route)
      await waitForScreen(page)
      const a = await tabAudit(page)
      testInfo.annotations.push({ type: 'tab-stops', description: String(a.stops.length) })
      expect(a.stuck, 'focus stuck on one element (keyboard trap)').toBeNull()
      expect(a.cycled, `Tab never wrapped back to the start in ${a.stops.length} presses`).toBe(true)
      expect(a.unreached, 'visible controls Tab never reached').toEqual([])
      expect(a.noRing, 'focused controls with no visible focus ring').toEqual([])
      expect(a.covered, 'focused controls hidden behind other content').toEqual([])
    })
  }
})

// ── Dialogs ──────────────────────────────────────────────────────────────────────────────────────────────────────────
// Modal dialogs (Radix) trap Tab and hand focus back to the control that opened them. The Haunt consent and camera cards
// are deliberately non-modal (aria-modal false, the page behind stays usable): they take focus on open and Escape closes them.

const insideDialog = (page: Page) => page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"],[role="alertdialog"]')))

test.describe('dialogs', () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test('Exorcise: the confirm dialog traps Tab, Escape and "Keep it" give focus back, the rite holds focus on Skip', async ({ page }) => {
    test.setTimeout(120_000)
    await page.goto(`/codex?c=${DIVA.id}`)
    const opener = page.getByRole('button', { name: 'Exorcise', exact: true }).first()
    await expect(opener).toBeVisible({ timeout: 20_000 })
    await settle(page, 800)
    const dialog = page.getByRole('dialog', { name: `Exorcise ${DIVA.name}?` })

    // open from the keyboard; "Keep it" (the safe choice) takes focus
    await opener.focus()
    await page.keyboard.press('Enter')
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Keep it' })).toBeFocused()

    // Tab and Shift+Tab never leave the dialog
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Tab')
      expect(await insideDialog(page), `Tab ${i + 1} stayed in the dialog`).toBe(true)
    }
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Shift+Tab')
      expect(await insideDialog(page), `Shift+Tab ${i + 1} stayed in the dialog`).toBe(true)
    }

    // Escape closes it and focus returns to the opener
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(opener).toBeFocused()

    // "Keep it" closes it and returns focus the same way
    await page.keyboard.press('Enter')
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Keep it' }).click()
    await expect(dialog).toBeHidden()
    await expect(opener).toBeFocused()

    // confirm "Send to sleep": the rite is a modal dialog whose only control is Skip; Tab cannot leave it
    await page.keyboard.press('Enter')
    await dialog.getByRole('button', { name: 'Send to sleep' }).click()
    const rite = page.getByRole('dialog', { name: `Exorcism of ${DIVA.name}` })
    await expect(rite).toBeVisible({ timeout: 15_000 })
    await expect(rite.getByRole('button', { name: /^Skip/ })).toBeFocused()
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press('Tab')
      await expect(rite.getByRole('button', { name: /^Skip/ })).toBeFocused()
    }
    await page.keyboard.press('Escape')
    await expect(rite).toBeHidden({ timeout: 15_000 })
    // the rite's end must not strand focus on a removed element
    expect(await page.evaluate(() => document.activeElement === document.body), 'focus fell to <body> after the rite').toBe(false)
  })

  test('Haunt consent: the sharing question takes focus, Escape returns it to the question box with the draft kept', async ({ page }) => {
    test.setTimeout(120_000)
    await page.goto(`/h/${DIVA.id}`)
    const form = page.getByRole('form', { name: `Ask ${DIVA.name}` })
    if (!(await form.isVisible().catch(() => false))) {
      // asleep on the package: "Show me on the package" opens the (non-modal) camera card, "Keep chatting" skips AR
      await page.getByRole('button', { name: 'Show me on the package' }).click()
      const camera = page.getByRole('dialog', { name: `${DIVA.name} lives on the package` })
      await expect(camera).toBeVisible()
      await expect(camera.getByRole('button', { name: 'Open the camera' })).toBeFocused() // autofocus on open
      await page.keyboard.press('Escape')
      await expect(camera).toBeHidden()
    }
    await expect(form).toBeVisible({ timeout: 20_000 })
    const box = form.getByRole('textbox', { name: `Your question for ${DIVA.name}` })
    await box.fill('Is it vegan?')
    await box.press('Enter')
    const consent = page.getByRole('alertdialog', { name: 'Help the brand fix its label?' })
    await expect(consent).toBeVisible({ timeout: 10_000 })
    await expect(consent.getByRole('button', { name: 'Ask and share anonymously' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(consent).toBeHidden()
    await expect(box).toBeFocused()
    await expect(box).toHaveValue('Is it vegan?')
  })
})

// ── Reduced motion ───────────────────────────────────────────────────────────────────────────────────────────────────
// prefers-reduced-motion: every CSS/WAAPI loop stops, and nothing the visitor needs exists only as motion: the headline and
// the primary action are on screen, fully opaque, once the screen has settled.

test.describe('reduced motion', () => {
  test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })

  const SCREENS: { route: string; primary: (p: Page) => ReturnType<Page['getByRole']> }[] = [
    { route: '/', primary: (p) => p.getByRole('link', { name: 'Summon your first specimen' }).first() },
    { route: `/possess/${DIVA.id}`, primary: (p) => p.getByRole('textbox', { name: 'Message' }) },
    { route: '/stitch', primary: (p) => p.getByRole('button', { name: `Place ${DIVA.name} in slot A` }) },
  ]

  for (const { route, primary } of SCREENS) {
    test(`${route}: nothing loops, and the headline and primary action are plainly visible`, async ({ page }) => {
      await page.goto(route)
      await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced')
      await waitForScreen(page)

      const loops = await page.evaluate(() =>
        document
          .getAnimations()
          .filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().iterations === Infinity)
          .map((a) => (a instanceof CSSAnimation ? a.animationName : (a.id || 'waapi')) + ' on ' + ((a.effect as KeyframeEffect | null)?.target as Element | null)?.className?.toString().slice(0, 60)),
      )
      expect(loops, 'infinite animations still running under prefers-reduced-motion').toEqual([])

      for (const [what, el] of [['headline', page.getByRole('heading', { level: 1 })], ['primary action', primary(page)]] as const) {
        await expect(el, `${what} visible`).toBeVisible()
        const opacity = await el.evaluate((n) => {
          let o = 1
          for (let e: Element | null = n; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity)
          return o
        })
        expect(opacity, `${what} is fully opaque once settled`).toBeGreaterThan(0.99)
      }
    })
  }
})
