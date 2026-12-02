// Journey E (docs/18 §17): Haunt. The owner view shows the QR seal; the link inside it is opened in a SEPARATE browser
// context (a shopper's phone, fresh storage), AR is attempted with Chromium's fake camera, the non-AR fallback is used,
// and the product answers a question from its label facts.
import { test, expect } from 'playwright/test'
import { DIVA, expectNoErrors, watchErrors } from './helpers'

test.use({ viewport: { width: 1440, height: 900 } })

test('E: Haunt owner QR, shopper page in a new context, AR attempt, fallback, ask', async ({ page, browser, baseURL }, testInfo) => {
  test.setTimeout(240_000)
  const ownerErrors = watchErrors(page)
  let shopperUrl = ''

  await test.step('owner view shows the QR seal', async () => {
    await page.goto(`/haunt/${DIVA.id}`)
    await expect(page.getByRole('heading', { level: 1, name: `Haunt ${DIVA.name}` })).toBeVisible({ timeout: 20_000 })
    const qr = page.getByRole('img', { name: /^QR code that opens / })
    await expect(qr).toBeVisible({ timeout: 20_000 })
    const name = (await qr.getAttribute('aria-label')) ?? (await qr.getAttribute('alt')) ?? ''
    shopperUrl = name.replace(/^QR code that opens /, '').trim()
    expect(shopperUrl).toMatch(new RegExp(`/h/${DIVA.id}$`))
    await expect(page.getByRole('button', { name: 'Download QR (PNG)' })).toBeEnabled()
  })
  expectNoErrors(ownerErrors)

  const shopperCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, baseURL })
  try {
    const shopper = await shopperCtx.newPage()
    const errors = watchErrors(shopper)
    const stage = shopper.locator('section[data-stage]').first()

    await test.step('open the QR link in a separate context', async () => {
      await shopper.goto(shopperUrl)
      await expect(shopper.getByRole('heading', { level: 1, name: `Haunted packaging: ${DIVA.product}` })).toBeAttached({ timeout: 20_000 })
      await expect(shopper.getByRole('button', { name: 'Show me on the package' })).toBeVisible()
    })

    await test.step('attempt AR with the fake camera', async () => {
      await shopper.getByRole('button', { name: 'Show me on the package' }).click()
      const rationale = shopper.getByRole('dialog', { name: `${DIVA.name} lives on the package` })
      await expect(rationale).toBeVisible()
      await rationale.getByRole('button', { name: 'Open the camera' }).click()
      // First time on a device the tracker compiles the label target ("Teaching the tracker this label", 10 to 30 s).
      await expect(stage).toHaveAttribute('data-stage', 'ar', { timeout: 120_000 })
      // Any settled AR state is acceptable here (the fake camera shows a test pattern, not the label): searching,
      // lost, tracking, or an explained error. What is not acceptable is hanging in a loader forever.
      await expect(stage).toHaveAttribute('data-ar-state', /^(searching|lost|tracking|error)$/, { timeout: 60_000 })
      testInfo.annotations.push({ type: 'ar-state', description: (await stage.getAttribute('data-ar-state')) ?? '' })
    })

    await test.step('non-AR fallback', async () => {
      const stop = shopper.getByRole('button', { name: 'Stop camera' })
      const keep = shopper.getByRole('button', { name: 'Keep chatting' })
      if (await stop.isVisible().catch(() => false)) await stop.click()
      else await keep.first().click()
      await expect(stage).toHaveAttribute('data-stage', 'product-page')
      await expect(stage).toHaveAttribute('data-ar-state', 'off')
    })

    await test.step('ask the product a question', async () => {
      const form = shopper.getByRole('form', { name: `Ask ${DIVA.name}` })
      await expect(form).toBeVisible({ timeout: 15_000 })
      const q = 'How should I store it after opening?'
      await form.getByRole('textbox', { name: `Your question for ${DIVA.name}` }).fill(q)
      await form.getByRole('button', { name: 'Ask', exact: true }).click()
      // First question on a device asks for Whispers consent; a shopper may decline and still get an answer.
      const consent = shopper.getByRole('alertdialog', { name: 'Help the brand fix its label?' })
      await expect(consent).toBeVisible({ timeout: 10_000 })
      await consent.getByRole('button', { name: 'Ask without sharing' }).click()
      const log = shopper.getByRole('log', { name: `Conversation with ${DIVA.name}` })
      await expect(log).toContainText(q, { timeout: 15_000 })
      // The verified Storage fact is "Keep refrigerated after opening and use within 8 weeks": a grounded answer uses it.
      await expect(log).toContainText(/refrigerat/i, { timeout: 30_000 })
    })

    expectNoErrors(errors)
  } finally {
    await shopperCtx.close()
  }
})

// Regression: poking the sleeping creature wakes it. ShopperExperience once fed its own `pokeKey` prop from onPoke, and
// CreatureStage re-pokes on every pokeKey change, so the first poke on a phone looped forever (React error #185, the
// route's error screen). The wrapper's keyboard handler runs the same poke() as a pointer hit, so the test is deterministic.
for (const [label, route] of [
  ['owner preview (/haunt)', `/haunt/${DIVA.id}`],
  ['shopper page (/h)', `/h/${DIVA.id}`],
] as const) {
  test(`E: poking the sleeping creature wakes it without a render loop: ${label}`, async ({ browser, baseURL }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, baseURL })
    try {
      const page = await ctx.newPage()
      const errors = watchErrors(page)
      await page.goto(route)
      const poke = page.getByRole('button', { name: `Poke ${DIVA.name}` })
      await expect(poke).toBeVisible({ timeout: 20_000 })
      const justTalk = page.getByRole('button', { name: 'Just talk' }) // the wake actions exist only while it sleeps
      await expect(justTalk).toBeVisible()
      await poke.focus()
      await page.keyboard.press('Enter')
      await expect(justTalk).toBeHidden()
      await page.waitForTimeout(1500) // a render loop throws within a few frames
      await expect(page.getByRole('form', { name: `Ask ${DIVA.name}` })).toBeVisible()
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
      expectNoErrors(errors)
    } finally {
      await ctx.close()
    }
  })
}
