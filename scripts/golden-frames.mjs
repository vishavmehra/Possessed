#!/usr/bin/env node
// Golden-frame visual regression (Kiro hook "Golden Frames"; CLAUDE.md §14.3 / docs/18 §16). LOCAL tool, not CI:
// it needs the shared dev server and baselines are GPU/driver specific (D3D11 on this machine).
//   node scripts/golden-frames.mjs                    compare every route against tests/golden/<name>.png
//   node scripts/golden-frames.mjs --only lab-creature,lab-fx
//   node scripts/golden-frames.mjs --update [--only x] write/refresh baselines (explicit human approval step — never run by a hook)
//   --tolerance 16   per-channel delta (0..255) below which a pixel is "same"        [PROPOSED value, docs give none]
//   --max-diff 0.005 fraction of differing pixels allowed (default 0.005; live labs carry looser per-route values) [PROPOSED]
//   --wait 2500      animation time advanced after load (fake-clock ms)   --real-time  use wall-clock time instead of the fake clock      --base http://127.0.0.1:5173      --list
// Stabilisation: fixed 1280x720 @1x, prefers-reduced-motion: reduce, Playwright fake clock (deterministic animation time), `?golden=1` appended,
// `window.__GOLDEN__ = true`, seeded Math.random. Outputs: scratch/golden/<name>.actual.png, <name>.diff.png, report.json.
// Exit: 0 all match, 1 mismatch / missing baseline / capture error, 2 dev server unreachable or lock timeout.
import { chromium } from 'playwright'
import { mkdirSync, rmSync, statSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { decodePng, encodePng, diffImages } from './lib/png.mjs'

// Fixed list. State-specific frames (blink, speaking, midnight, exorcism...) = add a route variant once a lab exposes the state via query.
export const ROUTES = [
  { name: 'entrance', route: '/' },
  { name: 'crypt', route: '/crypt' },
  // Live WebGL labs are not pixel-stable until the app freezes time on `?golden=1` (idle/blink/fps counter). Measured self-noise
  // (lab-creature 0.63%) is why these carry a looser per-route maxDiff. Tighten to the default once the labs honour `__GOLDEN__`.
  { name: 'lab-creature', route: '/lab/creature', maxDiff: 0.015 },
  { name: 'lab-fx', route: '/lab/fx', maxDiff: 0.02 },
  { name: 'lab-fusion', route: '/lab/fusion', maxDiff: 0.02 },
]
const VIEWPORT = { width: 1280, height: 720 }

const argv = process.argv.slice(2)
const flag = (n) => argv.includes(n)
const opt = (n, d) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : d)
if (flag('--list')) {
  for (const r of ROUTES) console.log(`${r.name.padEnd(14)} ${r.route}`)
  process.exit(0)
}
const update = flag('--update')
const only = opt('--only')?.split(',')
const tolerance = Number(opt('--tolerance', '16'))
const maxDiffOpt = opt('--max-diff') // overrides every route when given
const maxDiffFor = (r) => (maxDiffOpt != null ? Number(maxDiffOpt) : (r.maxDiff ?? 0.005))
const wait = Number(opt('--wait', '2500')) // fake-clock ms advanced after load (real ms with --real-time)
const realTime = flag('--real-time') // opt out of the fake clock
const base = opt('--base', process.env.SHOT_BASE ?? 'http://127.0.0.1:5173')
const goldenDir = resolve('tests/golden')
const outDir = resolve('scratch/golden')
const routes = only ? ROUTES.filter((r) => only.includes(r.name)) : ROUTES
if (!routes.length) {
  console.error(`golden: no route matches --only ${only}`)
  process.exit(2)
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
try {
  const res = await fetch(base, { signal: AbortSignal.timeout(5000) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
} catch (e) {
  console.error(`golden: dev server not reachable at ${base} (${e.message}). The orchestrator runs the shared server; never start your own.`)
  process.exit(2)
}

// Same lock as scripts/shot.mjs: one headless Chromium at a time.
const lock = resolve('.shot.lock')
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
      console.error('golden: timed out waiting for .shot.lock')
      process.exit(2)
    }
    await sleep(1500)
  }
}

const NOON = Date.UTC(2026, 10, 18, 12, 0, 0) // fixed wall-clock noon, so local-time features (Midnight Mode) never auto-trigger
const SEED = `(()=>{let s=0x9e3779b9;Math.random=()=>{s=(s+0x6d2b79f5)|0;let t=Math.imul(s^(s>>>15),1|s);t=(t+Math.imul(t^(t>>>7),61|t))^t;return((t^(t>>>14))>>>0)/4294967296};window.__GOLDEN__=true})()`

async function capture(browser, { route }) {
  const ctx = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1, reducedMotion: 'reduce', colorScheme: 'dark', locale: 'en-US', timezoneId: 'UTC' })
  try {
    const page = await ctx.newPage()
    const logs = []
    page.on('console', (m) => m.type() === 'error' && logs.push(m.text().slice(0, 200)))
    page.on('pageerror', (e) => logs.push(`pageerror: ${e.message.slice(0, 200)}`))
    await page.addInitScript(SEED)
    // Deterministic time: Playwright's fake clock (Date, rAF, timers, performance.now) is paused at 12:00:01 UTC (NOT epoch 0: that is midnight and would trigger Midnight Mode) and only advanced by
    // runFor() below, so every animation is sampled at the same instant no matter how long the page took to load.
    if (!realTime) {
      await page.clock.install({ time: NOON })
      await page.clock.pauseAt(NOON + 1000)
    }
    await page.goto(base + route + (route.includes('?') ? '&' : '?') + 'golden=1', { waitUntil: 'networkidle', timeout: 90_000 }).catch((e) => logs.push(`goto: ${e.message.slice(0, 160)}`))
    await page.evaluate(() => globalThis.document?.fonts?.ready).catch(() => {})
    if (realTime) await page.waitForTimeout(wait)
    else
      for (let i = 0; i < 10; i++) {
        await page.waitForTimeout(150) // real time: let async assets (GLB/textures) land between fake-time steps
        await page.clock.runFor(wait / 10)
      }
    return { png: await page.screenshot({ animations: 'allow', caret: 'hide' }), logs }
  } finally {
    await ctx.close()
  }
}

const results = []
let browser
try {
  browser = await chromium.launch({ args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] })
  mkdirSync(outDir, { recursive: true })
  mkdirSync(goldenDir, { recursive: true })
  for (const r of routes) {
    const basePath = join(goldenDir, `${r.name}.png`)
    const res = { name: r.name, route: r.route }
    try {
      let { png, logs } = await capture(browser, r)
      res.consoleErrors = logs.length
      writeFileSync(join(outDir, `${r.name}.actual.png`), png)
      if (update) {
        // noise floor: how much does this route differ from itself 1 capture later (animated WebGL scenes are never pixel-stable).
        const again = (await capture(browser, r)).png
        const noise = diffImages(decodePng(png), decodePng(again), { tolerance })
        writeFileSync(basePath, png)
        Object.assign(res, { status: 'UPDATED', noise: noise.ratio })
      } else if (!existsSync(basePath)) {
        res.status = 'NO-BASELINE'
      } else {
        const expected = decodePng(readFileSync(basePath))
        let d = diffImages(expected, decodePng(png), { tolerance })
        if (d.ratio > maxDiffFor(r)) {
          // one retry: a single animated frame can land on a bad tick
          const retry = await capture(browser, r)
          const d2 = diffImages(expected, decodePng(retry.png), { tolerance })
          if (d2.ratio < d.ratio) {
            d = d2
            png = retry.png
            writeFileSync(join(outDir, `${r.name}.actual.png`), png)
          }
        }
        res.ratio = d.ratio
        res.limit = maxDiffFor(r)
        res.status = d.sizeMismatch ? 'SIZE-MISMATCH' : d.ratio <= maxDiffFor(r) ? 'MATCH' : 'DIFF'
        if (d.diff) writeFileSync(join(outDir, `${r.name}.diff.png`), encodePng(d.width, d.height, d.diff))
      }
    } catch (e) {
      Object.assign(res, { status: 'ERROR', error: e.message.slice(0, 200) })
    }
    results.push(res)
  }
} finally {
  await browser?.close().catch(() => {})
  rmSync(lock, { recursive: true, force: true })
}

const pct = (x) => (x == null ? '-' : (x * 100).toFixed(3) + '%')
console.log(`golden-frames: ${update ? 'UPDATE' : 'COMPARE'}  viewport ${VIEWPORT.width}x${VIEWPORT.height}  tolerance ${tolerance}  default max-diff ${pct(maxDiffFor({}))} (per-route overrides, all PROPOSED)`)
for (const r of results)
  console.log(`${r.status.padEnd(13)} ${r.name.padEnd(14)} diff ${pct(r.ratio).padStart(8)}${r.limit != null ? ` (limit ${pct(r.limit)})` : ''}${r.noise != null ? `  self-noise ${pct(r.noise)}` : ''}${r.consoleErrors ? `  console-errors ${r.consoleErrors}` : ''}${r.error ? `  ${r.error}` : ''}`)
const bad = results.filter((r) => !['MATCH', 'UPDATED'].includes(r.status))
writeFileSync(join(outDir, 'report.json'), JSON.stringify({ at: new Date().toISOString(), update, tolerance, results }, null, 2))
if (update) console.log('Baselines written to tests/golden/. Review the PNGs before committing — approving a baseline is a human decision.')
else if (bad.length) {
  const missing = bad.filter((r) => r.status === 'NO-BASELINE').map((r) => r.name)
  if (missing.length) console.log(`\nNO BASELINE for: ${missing.join(', ')} — nothing to compare against, so this FAILS on purpose. Review scratch/golden/<name>.actual.png, then: node scripts/golden-frames.mjs --update --only ${missing.join(',')}`)
  if (bad.length > missing.length) console.log(`\n${bad.length - missing.length} route(s) differ. Inspect scratch/golden/<name>.diff.png (red = changed). Intentional change? re-run with --update --only <name> and review.`)
}
process.exit(bad.length ? 1 : 0)
