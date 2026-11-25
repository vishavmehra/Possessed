/**
 * Print view for the pitch pack PNG. The page is drawn at A4 portrait proportions, so a print-only document with
 * `@page { size: A4; margin: 0 }` and the image at 100% width fills one sheet. It runs in a hidden same-origin
 * iframe, so no pop-up is opened and the app page is never restyled for print.
 */

const escapeAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function pitchPrintHtml(src: string, alt: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeAttr(alt)}</title><style>@page{size:A4;margin:0}html,body{margin:0;padding:0}img{display:block;width:100%;height:auto;break-inside:avoid}</style></head><body><img src="${escapeAttr(src)}" alt="${escapeAttr(alt)}"></body></html>`
}

/** Opens the browser print dialog for the PNG. Resolves when the dialog was requested; rejects if the document never loaded. */
export function printPitchPng(src: string, alt: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe')
    frame.setAttribute('aria-hidden', 'true')
    frame.tabIndex = -1
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0;opacity:0;pointer-events:none;inset:auto 0 0 auto'
    const cleanup = () => frame.remove()
    const fail = () => {
      cleanup()
      reject(new Error('The print view could not load.'))
    }
    frame.addEventListener('load', () => {
      const win = frame.contentWindow
      const img = frame.contentDocument?.querySelector('img')
      if (!win || !img) return fail()
      const go = () => {
        win.addEventListener('afterprint', cleanup, { once: true })
        win.focus()
        win.print()
        // browsers without afterprint still lose the frame eventually
        setTimeout(cleanup, 120_000)
        resolve()
      }
      if (img.complete && img.naturalWidth > 0) go()
      else {
        img.addEventListener('load', go, { once: true })
        img.addEventListener('error', fail, { once: true })
      }
    })
    frame.srcdoc = pitchPrintHtml(src, alt)
    document.body.append(frame)
  })
}
