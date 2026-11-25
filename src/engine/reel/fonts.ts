/**
 * Canvas font stacks + loader. The app loads Unbounded / Space Grotesk / Space Mono via fontsource; canvas text
 * only uses a face once it is loaded, so preview and export both await `ensureReelFonts()` first.
 */
export const FONT_DISPLAY = '"Unbounded Variable","Unbounded",system-ui,sans-serif'
export const FONT_SANS = '"Space Grotesk Variable","Space Grotesk",system-ui,sans-serif'
export const FONT_MONO = '"Space Mono",ui-monospace,Menlo,monospace'

let loading: Promise<boolean> | null = null

/** Resolves true when the display face is usable, false when we fall back to system fonts. Never rejects. */
export const ensureReelFonts = (): Promise<boolean> => {
  if (typeof document === 'undefined' || !document.fonts) return Promise.resolve(false)
  if (!loading) {
    loading = (async () => {
      try {
        // Importing the stylesheet is idempotent (same module id as the app's own import).
        await Promise.all([
          import('@fontsource-variable/unbounded/index.css'),
          import('@fontsource-variable/space-grotesk/index.css'),
          import('@fontsource/space-mono/400.css'),
          import('@fontsource/space-mono/700.css'),
        ]).catch(() => undefined)
        const timeout = new Promise<'timeout'>((r) => setTimeout(() => r('timeout'), 5000))
        const loads = Promise.all([
          document.fonts.load('800 64px "Unbounded Variable"', 'ABCabc?!0123'),
          document.fonts.load('700 40px "Space Grotesk Variable"', 'ABCabc?!0123'),
          document.fonts.load('700 28px "Space Mono"', 'ABCabc?!0123'),
        ])
        const r = await Promise.race([loads, timeout])
        return r !== 'timeout' && document.fonts.check('800 64px "Unbounded Variable"')
      } catch {
        return false
      }
    })()
  }
  return loading
}
