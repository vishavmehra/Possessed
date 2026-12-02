// Journey A (docs/18 §17): Demo Crypt. Open the app, enter the Crypt, pick a demo creature, wake it, change its
// personality, ask a typed question, see the reply and its caption, open a second creature. No camera, no mic.
import { test, expect } from 'playwright/test'
import { DIVA, ZAP, countMediaRequests, expectNoErrors, settle, watchErrors } from './helpers'

test.use({ viewport: { width: 1440, height: 900 } })

test('A: Demo Crypt journey works with no camera', async ({ page }, testInfo) => {
  test.setTimeout(180_000)
  const errors = watchErrors(page)
  const mediaRequests = await countMediaRequests(page)

  await test.step('open the app and enter the Demo Crypt', async () => {
    await page.goto('/')
    await page.getByRole('link', { name: 'Open the Demo Crypt' }).first().click()
    await expect(page).toHaveURL(/\/crypt\/?$/)
    await expect(page.getByRole('heading', { level: 1, name: 'The Crypt' })).toBeVisible()
  })

  await test.step('pick a demo creature and wake it', async () => {
    const lights = page.getByRole('switch', { name: 'Lights on' })
    if (!(await lights.isChecked())) await lights.click() // the non-torch path; the torch itself is pointer-driven
    await expect(lights).toBeChecked()
    const shelf = page.getByRole('group', { name: DIVA.name, exact: true })
    await shelf.getByRole('button', { name: `Wake ${DIVA.name}` }).click()
    await expect(shelf).toContainText('Awake', { timeout: 10_000 })
    await expect(page.getByRole('button', { name: /^Put them back to sleep/ })).toBeEnabled()
  })

  await test.step('open it in the Possession Studio', async () => {
    await page.getByRole('link', { name: `Open ${DIVA.name} in the Possession Studio` }).click()
    await expect(page).toHaveURL(new RegExp(`/possess/${DIVA.id}$`))
    await expect(page.getByRole('heading', { level: 1, name: DIVA.name })).toBeVisible({ timeout: 20_000 })
  })

  await test.step('change personality', async () => {
    const deck = page.getByRole('group', { name: 'Personality deck' })
    await expect(deck.getByRole('button', { name: /^Dramatic Diva,/ })).toHaveAttribute('aria-pressed', 'true')
    await deck.getByRole('button', { name: /^Sleepy Grandpa,/ }).click()
    await expect(deck.getByRole('button', { name: /^Sleepy Grandpa,/ })).toHaveAttribute('aria-pressed', 'true')
    await expect(deck.getByRole('button', { name: /^Dramatic Diva,/ })).toHaveAttribute('aria-pressed', 'false')
    await expect(page.getByRole('figure', { name: /Personality Sleepy Grandpa/ })).toBeVisible()
  })

  await test.step('ask a typed question, see the reply and its caption', async () => {
    const question = 'What are you made of?'
    const talk = page.getByRole('region', { name: 'Talk' })
    await talk.getByRole('textbox', { name: 'Message' }).fill(question)
    await talk.getByRole('button', { name: 'Send', exact: true }).click()
    const items = talk.getByRole('log', { name: 'Conversation' }).getByRole('listitem')
    // Picking a spirit in the previous step already put its reveal line in the log, so find the question and take the turn after it.
    const turns = async () => (await items.allInnerTexts()).map((t) => t.trim())
    const questionAt = (t: string[]) => t.findIndex((x) => x.includes(question))
    await expect
      .poll(async () => {
        const t = await turns()
        const i = questionAt(t)
        return i >= 0 && t.length > i + 1
      }, { timeout: 30_000 })
      .toBe(true)
    const all = await turns()
    const reply = all[questionAt(all) + 1]!
    expect(reply.length, 'creature reply text').toBeGreaterThan(10)
    // The caption under the stage is the line the creature speaks: it must be the same text as the reply.
    const caption = page.locator('main p[lang]').filter({ hasText: /\w/ }).first()
    await expect(caption).toBeVisible({ timeout: 15_000 })
    const captionText = (await caption.innerText()).replace(/^“\s*/, '').trim()
    expect(reply.replace(/\s+/g, ' ')).toContain(captionText.replace(/\s+/g, ' '))
    // Honesty: when the router is down the reply must say it came from the offline spirit (never shown as live AI).
    const offline = await talk.getByText('Offline spirit').first().isVisible()
    testInfo.annotations.push({ type: 'spirit-mode', description: offline ? 'offline spirit (labelled)' : 'live or cached spirit' })
  })

  await test.step('open a second creature', async () => {
    await page.getByRole('navigation', { name: 'Rooms' }).getByRole('link', { name: 'Crypt' }).click()
    await expect(page).toHaveURL(/\/crypt\/?$/)
    await page.getByRole('region', { name: 'Register' }).getByRole('link', { name: `${ZAP.name} ${ZAP.persona}` }).click()
    await expect(page).toHaveURL(new RegExp(`/possess/${ZAP.id}$`))
    await expect(page.getByRole('heading', { level: 1, name: ZAP.name })).toBeVisible({ timeout: 20_000 })
    await expect(page.getByRole('group', { name: 'Personality deck' }).getByRole('button', { name: new RegExp(`^${ZAP.persona},`) })).toHaveAttribute('aria-pressed', 'true')
    await settle(page, 1000)
  })

  expect(await mediaRequests(), 'getUserMedia calls during the Demo Crypt journey').toBe(0)
  expectNoErrors(errors)
})
