/**
 * Possessed website widget (F57) entry. At parse time: read our own <script> data attributes, validate them and
 * schedule the mount for idle or first interaction. Nothing here may throw into the host page.
 */
import { parseConfig } from './config'
import { mount } from './mount'
import { scheduleOnce, type ScheduleEnv } from './schedule'

const warn = (msg: string) => console.warn(`[possessed-widget] ${msg}`)

function boot(script: HTMLScriptElement): void {
  const result = parseConfig({ ...script.dataset }, script.src || null, location.origin)
  if (!result.ok) return warn(result.error)
  result.warnings.forEach(warn)
  const { config } = result

  const env: ScheduleEnv = {
    requestIdleCallback: 'requestIdleCallback' in window ? (cb, o) => window.requestIdleCallback(cb, o) : undefined,
    cancelIdleCallback: 'cancelIdleCallback' in window ? (h) => window.cancelIdleCallback(h) : undefined,
    setTimeout: (cb, ms) => window.setTimeout(cb, ms),
    clearTimeout: (h) => window.clearTimeout(h),
    addEventListener: (t, cb, o) => window.addEventListener(t, cb, o),
    removeEventListener: (t, cb, o) => window.removeEventListener(t, cb, o),
  }

  const start = () => {
    try {
      mount(config)
    } catch (e) {
      warn(`Could not mount: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  scheduleOnce(env, () => {
    if (document.body) start()
    else document.addEventListener('DOMContentLoaded', start, { once: true })
  })
}

try {
  const script = document.currentScript
  if (script instanceof HTMLScriptElement) boot(script)
  else warn('Load the widget with a classic <script src> tag (not a module or injected inline script).')
} catch (e) {
  warn(`Could not start: ${e instanceof Error ? e.message : String(e)}`)
}
