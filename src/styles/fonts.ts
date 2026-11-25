/**
 * Self-hosted fonts (no network at runtime). Imported once by the AppShell.
 * Unbounded (display) and Space Grotesk (UI) are variable (wght); Space Mono ships 400 + 700.
 * Devanagari (Hindi) falls back to the OS face via the --font-sans stack in tokens.css.
 */
import '@fontsource-variable/unbounded/wght.css'
import '@fontsource-variable/space-grotesk/wght.css'
import '@fontsource/space-mono/400.css'
import '@fontsource/space-mono/700.css'
