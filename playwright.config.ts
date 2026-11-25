// End-to-end config. Run with `npm run e2e` (the runner ships inside the `playwright` package: `playwright/test`).
//
// Locally it TESTS THE SHARED DEV SERVER (http://127.0.0.1:5173) and never starts one: the orchestrator owns it.
// tests/e2e/global-setup.ts also takes the same `.shot.lock` directory lock as scripts/shot.mjs, so e2e never runs a
// second headless Chromium beside a screenshot. Override the target with E2E_BASE_URL.
// In CI (`CI=true`) there is no dev server: Playwright serves the production build (`npm run build` first) with `vite preview`.
import { defineConfig, devices } from 'playwright/test'

const CI = !!process.env.CI
const PREVIEW_PORT = 4173
const baseURL = process.env.E2E_BASE_URL ?? (CI ? `http://127.0.0.1:${PREVIEW_PORT}` : 'http://127.0.0.1:5173')

// Same software/hardware GL choices as scripts/shot.mjs: D3D11 on this Windows box, SwiftShader on Linux CI runners.
const glArgs =
  process.platform === 'win32'
    ? ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader']
    : ['--use-angle=swiftshader', '--use-gl=angle', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader']
// Journeys never make noise on a shared machine, and camera/mic prompts resolve to Chromium's fake devices (no real camera).
const mediaArgs = ['--mute-audio', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream']

export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'test-results', // gitignored
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1, // shared machine: one browser at a time
  retries: CI ? 1 : 0,
  forbidOnly: CI,
  reporter: CI ? [['github'], ['list']] : 'list',
  globalSetup: './tests/e2e/global-setup.ts',
  use: {
    baseURL,
    screenshot: 'only-on-failure',
    trace: CI ? 'retain-on-failure' : 'off',
    launchOptions: { args: [...glArgs, ...mediaArgs] },
  },
  projects: [
    // Desktop runs everything: smoke, journeys A to E (tests/e2e/journey-*.spec.ts) and routes.spec.ts, which sets its
    // own 1440x900 and 390x844 viewports. The Pixel 7 project re-runs only the smoke test, as before.
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 720 } } },
    { name: 'mobile', testMatch: /smoke\.spec\.ts$/, use: { ...devices['Pixel 7'] } },
  ],
  webServer:
    CI && !process.env.E2E_BASE_URL
      ? { command: `npm run preview -- --host 127.0.0.1 --port ${PREVIEW_PORT} --strictPort`, url: baseURL, reuseExistingServer: false, timeout: 60_000 }
      : undefined,
})
