/**
 * Headless-browser helper for render_creature: same lock protocol and Chromium flags as scripts/shot.mjs
 * (one headless browser at a time across all agents), plus an ELEMENT screenshot, which shot.mjs cannot do.
 * Never starts a dev server; the caller checks it is reachable first.
 */
import { mkdirSync, rmSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { chromium } from 'playwright'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** scripts/shot.mjs protocol: `mkdir .shot.lock` takes it, `rmdir` releases it, a lock older than 120 s is stale */
export async function withShotLock<T>(repoRoot: string, fn: () => Promise<T>, maxWaitMs = 240_000): Promise<T> {
  const lock = join(repoRoot, '.shot.lock')
  const t0 = Date.now()
  for (;;) {
    try {
      mkdirSync(lock)
      break
    } catch {
      try {
        if (Date.now() - statSync(lock).mtimeMs > 120_000) rmSync(lock, { recursive: true, force: true })
      } catch {
        /* lock vanished between mkdir and stat: retry */
      }
      if (Date.now() - t0 > maxWaitMs) throw new Error('timed out waiting for .shot.lock (another agent is using the headless browser)')
      await sleep(1500)
    }
  }
  try {
    return await fn()
  } finally {
    rmSync(lock, { recursive: true, force: true })
  }
}

export interface StageCapture {
  /** 'webgl-canvas' = the live R3F rig was drawing; 'static-fallback' = the page fell back to the flat cutout (no WebGL) */
  renderer: 'webgl-canvas' | 'static-fallback'
  /** the lab page's own fps + pose line, sampled by the page from the live animator (null if it was not found) */
  readout: string | null
  fps: number | null
  box: { width: number; height: number }
  logs: string[]
}

/** open `url`, wait for `[data-creature-stage=<stageId>]`, let the rig settle, screenshot just that element to `outFile` */
export async function captureCreatureStage(o: {
  url: string
  stageId: string
  outFile: string
  mobile: boolean
  reducedMotion: boolean
  settleMs: number
}): Promise<StageCapture> {
  if (!/^[\w.-]+$/.test(o.stageId)) throw new Error('unsafe stage id')
  const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] })
  try {
    const ctx = await browser.newContext({
      ...(o.mobile
        ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
        : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }),
      reducedMotion: o.reducedMotion ? ('reduce' as const) : ('no-preference' as const),
    })
    const page = await ctx.newPage()
    const logs: string[] = []
    page.on('console', (m) => {
      if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text().slice(0, 300)}`)
    })
    page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message.slice(0, 300)}`))
    await page.goto(o.url, { waitUntil: 'networkidle', timeout: 90_000 })
    const stage = page.locator(`[data-creature-stage="${o.stageId}"]`).first()
    try {
      await stage.waitFor({ state: 'visible', timeout: 20_000 })
    } catch (e) {
      // a broken module elsewhere in the app shows Vite's error overlay instead of the route: say so
      const overlay = await page.evaluate(() => document.querySelector('vite-error-overlay')?.shadowRoot?.querySelector('.message')?.textContent ?? null).catch(() => null)
      const message = overlay
        ? `the dev server is showing a Vite error overlay instead of the page (someone's half-written file?): ${overlay.replace(/\s+/g, ' ').trim().slice(0, 300)}`
        : `creature stage did not appear: ${e instanceof Error ? e.message.split('\n')[0] : String(e)}${logs.length ? ` | console: ${logs.slice(0, 3).join(' | ')}` : ''}`
      throw new Error(message, { cause: e })
    }
    const live = await stage
      .locator('canvas')
      .first()
      .waitFor({ state: 'attached', timeout: 15_000 })
      .then(() => true, () => false)
    await page.waitForTimeout(o.settleMs)
    await stage.scrollIntoViewIfNeeded()
    mkdirSync(dirname(o.outFile), { recursive: true })
    await stage.screenshot({ path: o.outFile })
    const box = (await stage.boundingBox()) ?? { width: 0, height: 0 }
    const readout = await page
      .locator('p[aria-live="off"]')
      .filter({ hasText: 'fps' })
      .first()
      .textContent({ timeout: 2000 })
      .then((t) => t?.replace(/\s+/g, ' ').trim() ?? null, () => null)
    const fps = readout ? Number(/(\d+) fps/.exec(readout)?.[1] ?? NaN) : NaN
    return { renderer: live ? 'webgl-canvas' : 'static-fallback', readout, fps: Number.isFinite(fps) ? fps : null, box: { width: Math.round(box.width), height: Math.round(box.height) }, logs: logs.slice(0, 20) }
  } finally {
    await browser.close().catch(() => {})
  }
}
