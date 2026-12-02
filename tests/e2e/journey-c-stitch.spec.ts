// Journey C (docs/18 §17): Stitch. Put two demo creatures on the Operating Table with the keyboard alternative to drag,
// run the fusion, verify the concept card (labelled a fictional proposal) and the new creature, and check both parents
// are unchanged afterwards.
import { test, expect } from 'playwright/test'
import { DIVA, ZAP, expectNoErrors, settle, watchErrors } from './helpers'

test.use({ viewport: { width: 1440, height: 900 } })

test('C: Stitch two demo creatures with the keyboard', async ({ page }, testInfo) => {
  test.setTimeout(240_000)
  const errors = watchErrors(page)
  const shelf = page.getByRole('list', { name: 'Creatures' })
  const parentButton = (name: string) => shelf.getByRole('button', { name: new RegExp(`^${name}, .*Place on the next free slot\\.$`) })
  // the visible 'Checking…' chip is part of a row's name until its cutout check settles, so it is not part of the identity compared here
  const parentLabels = () => Promise.all([DIVA.name, ZAP.name].map(async (n) => ((await parentButton(n).getAttribute('aria-label')) ?? '').replace(', Checking…', '')))
  let parentNamesBefore: string[] = []
  let fusedName = ''

  await test.step('open the Operating Table', async () => {
    await page.goto('/stitch')
    await expect(page.getByRole('heading', { level: 1, name: 'Operating Table' })).toBeVisible({ timeout: 20_000 })
    await expect(parentButton(DIVA.name)).toBeVisible({ timeout: 20_000 })
    parentNamesBefore = await parentLabels()
  })

  await test.step('place both creatures with the keyboard', async () => {
    await shelf.getByRole('button', { name: `Place ${DIVA.name} in slot A` }).focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('button', { name: `Slot A, ${DIVA.name}. Choose a different creature.` })).toBeVisible()
    await shelf.getByRole('button', { name: `Place ${ZAP.name} in slot B` }).focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('button', { name: `Slot B, ${ZAP.name}. Choose a different creature.` })).toBeVisible()
  })

  await test.step('run the fusion', async () => {
    const lever = page.getByRole('button', { name: /^Stitch them together/ })
    await expect(lever).toBeEnabled({ timeout: 30_000 })
    await lever.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('status').filter({ hasText: /has woken\. Fictional proposal ready\./ })).toBeVisible({ timeout: 120_000 })
  })

  await test.step('verify the concept card', async () => {
    const card = page.getByRole('article').filter({ has: page.getByRole('heading', { level: 2 }) }).first()
    await expect(card).toContainText('Fictional proposal')
    await expect(card).toContainText(`Stitched from ${DIVA.name} and ${ZAP.name}`)
    await expect(card.getByRole('heading', { level: 3, name: 'Three features' })).toBeVisible()
    await expect(card.getByRole('list').first().getByRole('listitem')).toHaveCount(3)
    fusedName = (await card.getByRole('heading', { level: 2 }).innerText()).trim()
    expect(fusedName.length).toBeGreaterThan(1)
    testInfo.annotations.push({ type: 'fused-creature', description: fusedName })
    if (await card.getByText('Offline spirit', { exact: true }).isVisible()) {
      await expect(card).toContainText('Written by the offline spirit, not the AI.')
    }
  })

  await test.step('the new creature exists on the shelf and opens in the studio', async () => {
    await expect(page.getByRole('group', { name: 'Filter the shelf' }).getByRole('button', { name: /^Fused 1/ })).toBeVisible()
    await expect(shelf.getByRole('button', { name: new RegExp(`^${fusedName}, `) })).toBeVisible()
    // parents unchanged on the shelf
    expect(await parentLabels()).toEqual(parentNamesBefore)
    await page.getByRole('link', { name: 'Open in the Possession Studio' }).click()
    await expect(page).toHaveURL(/\/possess\/[^/]+$/)
    await expect(page.getByRole('heading', { level: 1, name: fusedName })).toBeVisible({ timeout: 20_000 })
  })

  await test.step('return to the original creatures: both unchanged', async () => {
    for (const c of [DIVA, ZAP]) {
      await page.goto(`/possess/${c.id}`)
      await expect(page.getByRole('heading', { level: 1, name: c.name })).toBeVisible({ timeout: 20_000 })
      await expect(page.getByRole('group', { name: 'Personality deck' }).getByRole('button', { name: new RegExp(`^${c.persona},`) })).toHaveAttribute('aria-pressed', 'true')
    }
    await settle(page, 1000)
  })

  expectNoErrors(errors)
})
