#!/usr/bin/env node
// Shared, lock-serialised screenshot tool for visual QA (CPU-safe: one headless browser at a time).
// Usage: node scripts/shot.mjs <route> [out.png] [--mobile] [--wait ms] [--full] [--reduced-motion] [--click "selector"]
// Prints console errors/warnings and page errors after saving. Requires the shared dev server (default :5173).
import { chromium } from 'playwright'
import { mkdirSync, rmSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const argv = process.argv.slice(2)
const flag = (n) => argv.includes(n)
const opt = (n, d) => {
  const i = argv.indexOf(n)
  return i >= 0 ? argv[i + 1] : d
}
const positional = argv.filter((a, i) => !a.startsWith('--') && !(i > 0 && ['--wait', '--click'].includes(argv[i - 1])))
// Git Bash (MSYS) rewrites "/lab" into "C:/Program Files/Git/lab" — undo that, and accept "lab/x" too.
let route = positional[0] ?? '/'
const msys = route.replace(/\\/g, '/').match(/^[A-Za-z]:\/.*?\/Git(\/.*)?$/)
if (msys) route = msys[1] ?? '/'
if (!route.startsWith('/')) route = '/' + route
const out = positional[1] ?? `scratch/shots/${route.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') || 'root'}${flag('--mobile') ? '_m' : ''}.png`
const wait = Number(opt('--wait', '2000'))
const base = process.env.SHOT_BASE ?? 'http://127.0.0.1:5173'
const lock = resolve('.shot.lock')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const t0 = Date.now()
for (;;) {
  try {
    mkdirSync(lock)
    break
  } catch {
    try {
      if (Date.now() - statSync(lock).mtimeMs > 120_000) rmSync(lock, { recursive: true, force: true }) // stale
    } catch {}
    if (Date.now() - t0 > 240_000) {
      console.error('shot: timed out waiting for .shot.lock')
      process.exit(2)
    }
    await sleep(1500)
  }
}

let browser
try {
  browser = await chromium.launch({ args: ['--use-angle=d3d11', '--mute-audio', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] })
  const ctx = await browser.newContext({
    ...(flag('--mobile')
      ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
      : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }),
    reducedMotion: flag('--reduced-motion') ? 'reduce' : 'no-preference',
  })
  const page = await ctx.newPage()
  const logs = []
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text().slice(0, 300)}`)
  })
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message.slice(0, 300)}`))
  await page.goto(base + route, { waitUntil: 'networkidle', timeout: 90_000 }).catch((e) => logs.push(`[goto] ${e.message}`))
  const click = opt('--click')
  if (click) await page.click(click, { timeout: 10_000 }).catch((e) => logs.push(`[click] ${e.message}`))
  await page.waitForTimeout(wait)
  mkdirSync(dirname(resolve(out)), { recursive: true })
  await page.screenshot({ path: out, fullPage: flag('--full') })
  console.log(`saved ${out}`)
  if (logs.length) console.log(logs.slice(0, 40).join('\n'))
} finally {
  await browser?.close().catch(() => {})
  rmSync(lock, { recursive: true, force: true })
}
