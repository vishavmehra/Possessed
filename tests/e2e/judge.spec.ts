// Judge sign-in (/judge) with the Worker stubbed by page.route (the local dev Worker has no JUDGE_PASSWORD): every form
// state, the welcome + tour, the Judge's Lab imported into the real IndexedDB Crypt, a second sign-in that adds nothing,
// the Judge marker on the account sticker, and "Remove the Judge's Lab" deleting only the lab's creatures.
// The pack is built in the page from two Demo Crypt records re-labelled as real creations (no fixture file, no network).
import { test, expect, type Page, type Route } from 'playwright/test'
import { expectNoErrors, watchErrors } from './helpers'

test.use({ viewport: { width: 1440, height: 900 } })

const JUDGE = { name: 'Kiroween Judge', email: null, avatarUrl: null, role: 'judge' }
const apiError = (route: Route, status: number, code: string, message: string, headers: Record<string, string> = {}) =>
  route.fulfill({ status, headers, json: { error: { code, message, requestId: 'e2e', retryable: status >= 500 || status === 429 } } })

/** creatures in this browser's IndexedDB, by kind */
const census = (page: Page) =>
  page.evaluate(async () => {
    // never create the app's database from the test: an open that would have to create it is aborted
    const db = await new Promise<IDBDatabase | null>((ok) => {
      const r = indexedDB.open('possessed')
      r.onupgradeneeded = () => r.transaction?.abort()
      r.onsuccess = () => ok(r.result)
      r.onerror = () => ok(null)
    })
    if (!db || !db.objectStoreNames.contains('creatures')) {
      db?.close()
      return { lab: 0, own: 0, demo: 0, brands: 0 }
    }
    const all = <T,>(n: string) => new Promise<T[]>((ok) => (db.transaction(n).objectStore(n).getAll().onsuccess = (e) => ok((e.target as IDBRequest<T[]>).result)))
    const cs = await all<{ id: string; isDemo?: boolean }>('creatures')
    const brands = await all<{ id: string }>('brands')
    db.close()
    return { lab: cs.filter((c) => c.id.startsWith('e2elab_')).length, own: cs.filter((c) => c.id === 'creature_e2e_own').length, demo: cs.filter((c) => c.isDemo).length, brands: brands.length }
  })

/** a pack shaped like the real one: two "summoned" creatures and a fused one, a brand, a keyless shelf record */
const buildPack = (page: Page) =>
  page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((ok) => {
      const r = indexedDB.open('possessed')
      r.onsuccess = () => ok(r.result)
    })
    const get = <T,>(n: string, k: string) => new Promise<T>((ok) => (db.transaction(n).objectStore(n).get(k).onsuccess = (e) => ok((e.target as IDBRequest<T>).result)))
    type Row = Record<string, unknown> & { id: string }
    const [pa, pb, ca, cb] = await Promise.all([get<Row>('products', 'demo_sauce-boss'), get<Row>('products', 'demo_zap-can'), get<Row>('creatures', 'demo_creature_sauce-boss'), get<Row>('creatures', 'demo_creature_zap-can')])
    // a creature of the visitor's own, which "Remove the Judge's Lab" must never touch
    await new Promise((ok) => (db.transaction('creatures', 'readwrite').objectStore('creatures').put({ ...ca, id: 'creature_e2e_own', name: 'My Own Squeez', isDemo: false }).onsuccess = ok))
    db.close()
    const p = (r: Row, id: string, name: string) => ({ ...r, id, name, isDemo: false })
    const c = (r: Row, id: string, productId: string, name: string, extra = {}) => ({ ...r, id, productId, name, isDemo: false, ...extra })
    return {
      v: 1,
      id: 'judge-lab-v1',
      builtAt: '2026-12-03T00:00:00.000Z',
      highlights: { talk: 'e2elab_c1', fusion: 'e2elab_c3', reelCreature: 'e2elab_c3', published: 'e2elab_c1', brand: 'e2elab_brand' },
      tables: {
        products: [p(pa, 'e2elab_p1', 'Lab Ketchup'), p(pb, 'e2elab_p2', 'Lab Can'), p(pa, 'e2elab_p3', 'Lab Fusion')],
        creatures: [
          c(ca, 'e2elab_c1', 'e2elab_p1', 'Lab Squeez'),
          c(cb, 'e2elab_c2', 'e2elab_p2', 'Lab Zapper'),
          c(ca, 'e2elab_c3', 'e2elab_p3', 'Lab Stitchling', { isFusion: true, parentCreatureIds: ['e2elab_c1', 'e2elab_c2'] }),
        ],
        fusions: [],
        reels: [],
        brands: [{ id: 'e2elab_brand', name: 'Lab Brand', tone: 'Dry.', rules: ['Keep it short.'], bannedWords: ['cheap'], facts: [], restrictions: [], requireHumanApproval: false }],
        blobs: [],
        settings: [{ key: 'haunt.publish.e2elab_c1', value: { id: 'AAAAAAAAAAAAAAAAAAAAAA', deleteToken: 'judge-lab-shared-shelf-copy-no-key', publishedAt: '2026-12-03T00:00:00.000Z', factKeys: [] } }], // secret-scan:ignore (a settings key, not a secret)
      },
    }
  })

test('judge sign-in: every form state, the lab, no duplicates, the marker, remove only the lab', async ({ page }) => {
  test.setTimeout(180_000)
  const errors = watchErrors(page)
  const state = { judge: false, packCalls: 0, signIns: 0 }
  let pack: unknown = null
  await page.addInitScript(() => {
    // the normal palette whatever the hour (Midnight Mode switches itself on between 00:00 and 04:00)
    if (!localStorage.getItem('possessed.session')) localStorage.setItem('possessed.session', JSON.stringify({ state: { muted: true, reducedMotionOverride: null, midnight: false, midnightAuto: false }, version: 0 }))
  })
  await page.route('**/api/auth/me', (r) => r.fulfill({ json: state.judge ? { configured: true, signedIn: true, user: JUDGE } : { configured: true, signedIn: false } }))
  await page.route('**/api/auth/logout', (r) => {
    state.judge = false
    return r.fulfill({ json: { signedIn: false } })
  })
  await page.route('**/api/judge/pack', (r) => {
    state.packCalls++
    return state.judge ? r.fulfill({ json: pack }) : apiError(r, 401, 'UNAUTHENTICATED', "Sign in as the judge to open the Judge's Lab.")
  })
  await page.route('**/api/auth/judge', (r) => {
    const { username, password } = r.request().postDataJSON() as { username: string; password: string }
    if (password === 'offline') return r.abort('internetdisconnected')
    if (password === 'busy') return apiError(r, 429, 'RATE_LIMITED', 'Too many sign-in requests. Please slow down.', { 'retry-after': '12' })
    if (password === 'unset') return apiError(r, 503, 'PROVIDER_UNAVAILABLE', 'Judge sign-in is not configured on this server: set the JUDGE_PASSWORD secret.')
    if (username.trim().toLowerCase() !== 'judge' || password !== 'Kiroween-2026') return apiError(r, 401, 'UNAUTHENTICATED', 'That username and password do not match.')
    state.judge = true
    state.signIns++
    return r.fulfill({ json: { signedIn: true, user: JUDGE } })
  })

  await page.goto('/crypt')
  await expect.poll(async () => (await census(page)).demo, { timeout: 30_000 }).toBe(12)
  pack = await buildPack(page)

  const user = page.getByLabel('Username')
  const pass = page.getByLabel('Password')
  const submit = page.getByRole('button', { name: 'Sign in as judge' })
  const alert = page.locator('#judge-form-error')

  await test.step('idle: an accessible form, the account menu links to it', async () => {
    await page.getByRole('button', { name: /^Sign in$/ }).first().click()
    await page.getByRole('dialog').getByRole('link', { name: 'Judge sign-in' }).click()
    await expect(page).toHaveURL(/\/judge$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Judge sign-in' })).toBeVisible({ timeout: 20_000 })
    await expect(user).toHaveAttribute('autocomplete', 'username')
    await expect(pass).toHaveAttribute('autocomplete', 'current-password')
    await expect(pass).toHaveAttribute('type', 'password')
  })

  await test.step('empty, wrong password, rate limited, not configured, network error', async () => {
    await submit.click()
    await expect(alert).toHaveText(/Enter the username/)
    await expect(user).toBeFocused()
    await user.fill('judge')
    await pass.fill('Kiroween-2025')
    await submit.click()
    await expect(alert).toHaveText(/do not match/)
    await expect(alert).toHaveAttribute('role', 'alert')
    await expect(pass).toBeFocused()
    await expect(pass).toHaveAttribute('aria-invalid', 'true')
    for (const [pw, text] of [
      ['busy', /Wait 12 seconds/],
      ['unset', /not set up on this server.*JUDGE_PASSWORD/],
      ['offline', /did not answer/],
    ] as const) {
      await pass.fill(pw)
      await submit.click()
      await expect(alert).toHaveText(text)
      await expect(submit).toBeEnabled()
    }
    expect(state.judge).toBe(false)
  })

  await test.step('success: welcome, the lab in the Crypt, the Judge’s Path started', async () => {
    await pass.fill('Kiroween-2026')
    await submit.click()
    const welcome = page.getByRole('heading', { level: 1, name: 'Welcome, judge' })
    await expect(welcome).toBeVisible({ timeout: 15_000 })
    await expect(welcome).toBeFocused()
    await expect(page.getByText(/The Judge.s Lab is in your Crypt: 2 creatures summoned/)).toBeVisible({ timeout: 30_000 })
    const tour = page.getByRole('region', { name: 'Ten things to try' }).getByRole('link')
    await expect(tour).toHaveCount(10)
    await expect(tour.nth(1)).toHaveAttribute('href', '/possess/e2elab_c1')
    await expect(tour.nth(5)).toHaveAttribute('href', '/haunt/e2elab_c1')
    expect(await census(page)).toEqual({ lab: 3, own: 1, demo: 12, brands: 1 })
    expect(await page.evaluate(() => sessionStorage.getItem('possessed.journey'))).toContain('"status":"active"')
    await expect(page.getByRole('button', { name: /^Account: Kiroween Judge \(judge\)/ }).first()).toBeVisible()
  })

  await test.step('the lab creatures live in the real screens', async () => {
    await page.goto('/crypt')
    await expect(page.getByText('Lab Squeez').first()).toBeAttached({ timeout: 20_000 })
    await page.goto('/possess/e2elab_c1')
    await expect(page.getByRole('heading', { level: 1, name: 'Lab Squeez' })).toBeVisible({ timeout: 20_000 })
  })

  await test.step('signing out and in again adds nothing', async () => {
    await page.goto('/judge')
    await page.getByRole('button', { name: /^Account: Kiroween Judge/ }).first().click()
    await page.getByRole('dialog').getByRole('button', { name: 'Sign out' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Judge sign-in' })).toBeVisible({ timeout: 15_000 })
    expect(await census(page)).toEqual({ lab: 3, own: 1, demo: 12, brands: 1 }) // sign-out keeps everything
    await user.fill('Judge ')
    await pass.fill('Kiroween-2026')
    await submit.click()
    await expect(page.getByText(/The Judge.s Lab is in your Crypt/)).toBeVisible({ timeout: 30_000 })
    expect(state.signIns).toBe(2)
    expect(await census(page)).toEqual({ lab: 3, own: 1, demo: 12, brands: 1 })
  })

  await test.step('Remove the Judge’s Lab deletes only the lab', async () => {
    await page.getByRole('button', { name: /^Remove the Judge.s Lab/ }).click()
    await expect(page.getByRole('button', { name: 'Keep it' })).toBeFocused()
    await page.getByRole('button', { name: 'Remove it' }).click()
    await expect(page.getByText(/Removed the Judge.s Lab \(3 creatures\)/).first()).toBeVisible({ timeout: 20_000 })
    expect(await census(page)).toEqual({ lab: 0, own: 1, demo: 12, brands: 0 })
    await expect(page.getByRole('button', { name: 'Load the Judge’s Lab' })).toBeVisible()
  })

  expectNoErrors(errors)
})
