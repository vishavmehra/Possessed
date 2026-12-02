// Journey B (docs/18 §17): Summon and Possess. Upload a synthetic product photo that has a real background
// (fixtures/syntheticProduct.ts), isolate it, review the cutout, confirm identity, bring it to life, change personality,
// type a message and verify the creature replies. The upload path is used, so no camera frames are involved.
import { test, expect, type Page } from 'playwright/test'
import { syntheticProductPng } from './fixtures/syntheticProduct'
import { expectNoErrors, watchErrors } from './helpers'

test.use({ viewport: { width: 1440, height: 900 } })

/**
 * Drives the specimen step until "Bring it to life" is enabled. The button's accessible name carries the app's own
 * reason for being disabled (copy.missing in src/rituals/summon/lib/copy.ts), so the test answers exactly that reason.
 */
async function completeSpecimen(page: Page) {
  const save = page.getByRole('button', { name: /^Bring it to life/ })
  const label = page.getByRole('complementary', { name: 'Specimen label' })
  const deadline = Date.now() + 90_000
  const seen: string[] = []
  const confirmFace = page.getByRole('button', { name: /^Confirm face position/ })
  while (Date.now() < deadline) {
    // Until the face is confirmed, "Confirm face position" IS the primary action and the save button is not shown.
    if (await confirmFace.isVisible().catch(() => false)) {
      if (!seen.includes('face position')) seen.push('face position')
      await confirmFace.click()
      await page.waitForTimeout(800)
      continue
    }
    await expect(save).toBeVisible({ timeout: 30_000 })
    if (await save.isEnabled()) return seen
    const name = (await save.getAttribute('aria-label')) ?? (await save.innerText())
    const reason = name.replace(/^Bring it to life\s*/, '').trim()
    if (!seen.includes(reason)) seen.push(reason)
    if (/face position/i.test(reason)) {
      await page.getByRole('button', { name: /^Confirm face position/ }).click()
    } else if (/spirit is still reading/i.test(reason)) {
      // Router down: the offline spirit asks for a few words. Answer it the way a user would.
      const manual = label.getByRole('textbox', { name: /What is it\?/ })
      if (await manual.isVisible().catch(() => false)) {
        await manual.fill('ketchup bottle')
        await label.getByRole('button', { name: /^Guess from my words/ }).click()
      }
    } else if (/name/i.test(reason)) {
      await openSection(page, 'Spirit and name')
      await label.getByRole('textbox', { name: /Creature name/ }).fill('Saucy Specimen')
    } else if (/category/i.test(reason)) {
      await openSection(page, 'Identity')
      await label.getByRole('textbox', { name: /^Category/ }).fill('ketchup bottle')
    } else if (/isolation/i.test(reason)) {
      throw new Error(`Specimen step still asks to confirm the isolation: "${reason}"`)
    }
    await page.waitForTimeout(800)
  }
  throw new Error(`"Bring it to life" never became enabled. Reasons seen: ${seen.join(' | ')}`)
}

async function openSection(page: Page, name: string) {
  const trigger = page.getByRole('complementary', { name: 'Specimen label' }).getByRole('button', { name, exact: true })
  if ((await trigger.getAttribute('aria-expanded')) === 'false') await trigger.click()
}

test('B: Summon from an uploaded photo, then Possess it', async ({ page }, testInfo) => {
  test.setTimeout(300_000)
  const errors = watchErrors(page)

  await test.step('open Summon and upload the fixture photo', async () => {
    await page.goto('/summon')
    await expect(page.getByRole('heading', { level: 1, name: 'Summon a specimen' })).toBeVisible({ timeout: 20_000 })
    await page.locator('input[type=file]').first().setInputFiles({ name: 'bottle.png', mimeType: 'image/png', buffer: syntheticProductPng() })
    await expect(page.getByRole('region', { name: 'Photo details' })).toContainText('bottle.png', { timeout: 20_000 })
    await page.getByRole('button', { name: 'Use this photo' }).click()
  })

  await test.step('segment the product', async () => {
    await page.getByRole('button', { name: /^Select centre/ }).click({ timeout: 30_000 })
    // Isolation runs (MediaPipe or the colour fallback) and lands on the refine step.
    await expect(page.getByRole('button', { name: /^Looks right/ })).toBeVisible({ timeout: 90_000 })
    await expect(page.getByText(/Specimen isolated\. It fills \d+ percent of the photo\./).first()).toBeAttached()
  })

  await test.step('review the cutout and accept it', async () => {
    const isolated = await page.getByText(/Specimen isolated\. It fills (\d+) percent/).first().textContent()
    const pct = Number(/(\d+) percent/.exec(isolated ?? '')?.[1])
    testInfo.annotations.push({ type: 'cutout-coverage', description: `${pct}%` })
    // The bottle covers roughly 15% of the frame; a cutout of 0% or of the whole photo means the background was not removed.
    expect(pct, 'cutout coverage of the photo').toBeGreaterThan(3)
    expect(pct, 'cutout coverage of the photo').toBeLessThan(60)
    await page.getByRole('button', { name: /^Looks right/ }).click()
    const skip = page.getByRole('button', { name: 'Skip', exact: true })
    if (await skip.isVisible({ timeout: 3000 }).catch(() => false)) await skip.click()
  })

  await test.step('confirm identity and bring it to life', async () => {
    const reasons = await completeSpecimen(page)
    testInfo.annotations.push({ type: 'specimen-steps', description: reasons.join(' | ') || 'none needed' })
    await page.getByRole('button', { name: /^Bring it to life/ }).click()
    await expect(page).toHaveURL(/\/possess\/[^/]+$/, { timeout: 30_000 })
    expect(page.url()).not.toContain('demo_creature_')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 20_000 })
  })

  await test.step('change personality', async () => {
    const deck = page.getByRole('group', { name: 'Personality deck' })
    const target = deck.getByRole('button', { name: /^Grumpy Pirate,/ })
    if ((await target.getAttribute('aria-pressed')) === 'true') await deck.getByRole('button', { name: /^Gym Bro,/ }).click()
    else await target.click()
    await expect(deck.locator('[aria-pressed="true"]')).toHaveCount(1)
    await expect(deck.locator('[aria-pressed="true"]')).toHaveAccessibleName(/^(Grumpy Pirate|Gym Bro),/)
  })

  await test.step('type a message and verify a reply', async () => {
    const talk = page.getByRole('region', { name: 'Talk' })
    await talk.getByRole('textbox', { name: 'Message' }).fill('Who are you?')
    await talk.getByRole('button', { name: 'Send', exact: true }).click()
    const items = talk.getByRole('log', { name: 'Conversation' }).getByRole('listitem')
    // Picking a spirit in the previous step already put its reveal line in the log: find the question, take the turn after it.
    const turns = async () => (await items.allInnerTexts()).map((t) => t.trim())
    const questionAt = (t: string[]) => t.findIndex((x) => x.includes('Who are you?'))
    await expect
      .poll(async () => {
        const t = await turns()
        const i = questionAt(t)
        return i >= 0 && t.length > i + 1
      }, { timeout: 30_000 })
      .toBe(true)
    const all = await turns()
    expect(all[questionAt(all) + 1]!.length).toBeGreaterThan(10)
  })

  expectNoErrors(errors)
})
