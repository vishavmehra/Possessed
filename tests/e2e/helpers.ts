// Shared helpers for the e2e journeys (tests/e2e/*.spec.ts). Kept tiny: role/label selectors live in the specs.
import { expect, type ConsoleMessage, type Locator, type Page } from 'playwright/test'

/** Demo specimens every fresh browser carries (src/data/demoCrypt.ts). */
export const DIVA = { id: 'demo_creature_sauce-boss', name: 'Madame Squeez', persona: 'Dramatic Diva', product: 'Sauce Boss Tomato Ketchup' }
export const ZAP = { id: 'demo_creature_zap-can', name: 'Zapzilla', persona: 'Hype Monster' }

// Console errors we deliberately tolerate (same rule as smoke.spec.ts). The Spirit Router worker (:8787) is usually not
// running in dev, so Vite's /api proxy answers 5xx and the app uses its labelled offline fallback. Nothing else.
const tolerated = (m: ConsoleMessage) => /\/api\//.test(m.location().url)

/** Collects console errors and uncaught page errors. Assert `toEqual([])` at the end of a test. */
export function watchErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('console', (m) => {
    if (m.type() === 'error' && !tolerated(m)) errors.push(`console.error: ${m.text().slice(0, 400)} @ ${m.location().url}`)
  })
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 400)}`))
  return errors
}

export function expectNoErrors(errors: string[]) {
  expect(errors, `console/page errors:\n${errors.join('\n')}`).toEqual([])
}

/** Lets lazy chunks, WebGL and late asset errors settle. WebGL/video pages may never reach networkidle. */
export async function settle(page: Page, ms = 1500) {
  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {})
  await page.waitForTimeout(ms)
}

/** Counts getUserMedia calls so a journey can prove it never asked for the camera or microphone. */
export async function countMediaRequests(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __gum: number }
    w.__gum = 0
    const md = navigator.mediaDevices
    if (!md?.getUserMedia) return
    const orig = md.getUserMedia.bind(md)
    md.getUserMedia = (c?: MediaStreamConstraints) => {
      w.__gum++
      return orig(c)
    }
  })
  return () => page.evaluate(() => (window as unknown as { __gum: number }).__gum)
}

/**
 * Presses Tab from the top of the document until `target` holds focus. Returns the number of presses, or throws with the
 * focus trail when the target is never reached. This is the keyboard-only reachability check.
 */
export async function tabTo(page: Page, target: Locator, max = 250): Promise<number> {
  await target.waitFor({ state: 'attached', timeout: 20_000 })
  await page.evaluate(() => {
    ;(document.activeElement as HTMLElement | null)?.blur()
    window.scrollTo(0, 0)
  })
  const trail: string[] = []
  for (let i = 1; i <= max; i++) {
    await page.keyboard.press('Tab')
    if (await target.evaluate((el) => el === document.activeElement || el.contains(document.activeElement)).catch(() => false)) return i
    trail.push(
      await page.evaluate(() => {
        const a = document.activeElement as HTMLElement | null
        if (!a) return '(none)'
        return `${a.tagName.toLowerCase()}[${a.getAttribute('aria-label') ?? a.textContent?.trim().slice(0, 40) ?? ''}]`
      }),
    )
  }
  throw new Error(`Tab never reached the target after ${max} presses. Last stops:\n${trail.slice(-15).join('\n')}`)
}

/**
 * Waits for the creature's REAL reply to `question` in a Talk panel's conversation log and returns its text.
 * The log shows a placeholder `<li aria-label="<name> is thinking">Thinking…</li>` while the spirit router works, and
 * a live (model-written) reply takes seconds where the offline spirit answers instantly, so the first item after the
 * question is not necessarily the reply. Only a non-placeholder item after the question counts.
 */
export async function awaitReply(talk: Locator, question: string, timeout = 45_000): Promise<string> {
  const items = talk.getByRole('log', { name: 'Conversation' }).getByRole('listitem')
  const reply = async () => {
    const rows = await items.evaluateAll((els) =>
      els.map((el) => ({ text: (el.textContent ?? '').trim(), thinking: /is thinking$/.test(el.getAttribute('aria-label') ?? '') })),
    )
    const i = rows.findIndex((r) => r.text.includes(question))
    return i >= 0 ? (rows.slice(i + 1).find((r) => !r.thinking)?.text ?? '') : ''
  }
  await expect.poll(reply, { timeout, message: `a reply to "${question}" (not the Thinking… placeholder)` }).not.toBe('')
  return reply()
}
