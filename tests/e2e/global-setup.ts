// Playwright globalSetup: (1) fail fast with a readable message when the target server is down, (2) outside CI, hold the
// repo's `.shot.lock` (mkdir lock shared with scripts/shot.mjs and scripts/golden-frames.mjs) for the whole run.
// The lock dir's mtime is refreshed every 30 s because the other tools treat a lock older than 120 s as stale.
import { mkdirSync, rmSync, statSync, utimesSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const LOCK = fileURLToPath(new URL('../../.shot.lock', import.meta.url))
const LOCK_WAIT_MS = Number(process.env.E2E_LOCK_WAIT_MS ?? 240_000) // many agents share this lock; raise when busy
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export default async function globalSetup(config: { projects: { use: { baseURL?: string } }[] }) {
  const base = config.projects[0]?.use.baseURL ?? 'http://127.0.0.1:5173'
  if (!process.env.CI) {
    try {
      const res = await fetch(base, { signal: AbortSignal.timeout(5000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
    } catch (e) {
      throw new Error(
        `e2e: ${base} is not reachable (${(e as Error).message}). The orchestrator runs the shared dev server; never start your own. ` +
          `Set E2E_BASE_URL to test another server.`,
        { cause: e },
      )
    }
  }
  if (process.env.CI) return // CI: Playwright's webServer serves the build; no shared machine, no lock

  const t0 = Date.now()
  for (;;) {
    try {
      mkdirSync(LOCK)
      break
    } catch {
      try {
        if (Date.now() - statSync(LOCK).mtimeMs > 120_000) rmSync(LOCK, { recursive: true, force: true }) // stale
      } catch {}
      if (Date.now() - t0 > LOCK_WAIT_MS) throw new Error(`e2e: timed out after ${LOCK_WAIT_MS / 1000}s waiting for .shot.lock (E2E_LOCK_WAIT_MS raises it)`)
      await sleep(1500)
    }
  }
  const beat = setInterval(() => {
    try {
      utimesSync(LOCK, new Date(), new Date())
    } catch {}
  }, 30_000)
  beat.unref()
  return () => {
    clearInterval(beat)
    rmSync(LOCK, { recursive: true, force: true })
  }
}
