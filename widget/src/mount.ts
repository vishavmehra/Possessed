/**
 * DOM side of the widget: one host element in <body>, everything else inside its shadow root.
 * Verified in a browser against widget/example.html (node tests cover the pure modules).
 */
import { ALLOW, SANDBOX, type WidgetConfig } from './config'
import { buildCss } from './styles'

export const SLOW_MS = 15000

const FACE =
  '<svg class="face" viewBox="0 0 40 40" aria-hidden="true" focusable="false">' +
  '<path d="M7 9c3-4 8-3 9 1M33 9c-3-4-8-3-9 1" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>' +
  '<ellipse class="eye" cx="13" cy="17" rx="3.6" ry="4.6" fill="currentColor"/>' +
  '<ellipse class="eye" cx="27" cy="17" rx="3.6" ry="4.6" fill="currentColor"/>' +
  '<path d="M11 27c3 4 15 4 18 0-2 6-16 6-18 0z" fill="currentColor"/>' +
  '<path d="M17 29.5v2.5M23 29.5v2.5" stroke="var(--fang)" stroke-width="1.8" stroke-linecap="round"/></svg>'

const CLOSE =
  '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/></svg>'

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string>, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v)
  if (text) node.textContent = text
  return node
}

function applyCss(root: ShadowRoot, css: string): void {
  try {
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(css)
    root.adoptedStyleSheets = [sheet]
  } catch {
    root.appendChild(el('style', {}, css))
  }
}

export function mount(config: WidgetConfig): () => void {
  const host = el('possessed-widget', {})
  const shadow = host.attachShadow({ mode: 'open' })
  applyCss(shadow, buildCss(config))

  const uid = `pw-${config.creatureId}`
  const root = el('div', { class: config.still ? 'root still' : 'root' })
  root.style.setProperty('--fang', config.accent)

  const bubble = el('button', {
    type: 'button',
    class: 'bubble',
    'aria-label': 'Ask this product a question',
    'aria-expanded': 'false',
    'aria-controls': uid,
  })
  bubble.innerHTML = FACE

  const panel = el('div', { id: uid, class: 'panel', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': `${uid}-t`, hidden: '' })
  const bar = el('div', { class: 'bar' })
  const title = el('p', { class: 'title', id: `${uid}-t` }, 'Ask the product')
  const open = el('a', { class: 'open', href: config.frameUrl, target: '_blank', rel: 'noopener noreferrer' }, 'Open in a new tab')
  const close = el('button', { type: 'button', class: 'close', 'aria-label': 'Close' })
  close.innerHTML = CLOSE
  bar.append(title, open, close)
  const stage = el('div', { class: 'stage' })
  const status = el('p', { class: 'status', 'aria-live': 'polite' })
  stage.append(status)
  panel.append(bar, stage)
  root.append(panel, bubble)
  shadow.append(root)

  let frame: HTMLIFrameElement | null = null
  let slowTimer: number | undefined

  const setStatus = (text: string, withLink: boolean) => {
    status.textContent = text
    if (withLink) {
      status.append(' ')
      status.append(el('a', { href: config.frameUrl, target: '_blank', rel: 'noopener noreferrer' }, 'Open it in a new tab'))
    }
  }

  const ensureFrame = () => {
    if (frame) return
    frame = el('iframe', {
      src: config.frameUrl,
      title: 'Possessed: ask this product a question',
      sandbox: SANDBOX,
      allow: ALLOW,
      referrerpolicy: 'no-referrer',
    })
    setStatus('Waking the creature.', false)
    slowTimer = window.setTimeout(() => setStatus('The creature did not answer.', true), SLOW_MS)
    frame.addEventListener('load', () => {
      window.clearTimeout(slowTimer)
      setStatus('', false)
    })
    stage.prepend(frame)
  }

  const setOpen = (next: boolean) => {
    panel.hidden = !next
    bubble.setAttribute('aria-expanded', String(next))
    bubble.setAttribute('aria-label', next ? 'Hide the product questions' : 'Ask this product a question')
    if (next) {
      ensureFrame()
      close.focus()
    } else {
      bubble.focus()
    }
  }

  bubble.addEventListener('click', () => setOpen(panel.hidden))
  close.addEventListener('click', () => setOpen(false))
  shadow.addEventListener('keydown', (e) => {
    if ((e as KeyboardEvent).key === 'Escape' && !panel.hidden) {
      e.stopPropagation()
      setOpen(false)
    }
  })

  document.body.appendChild(host)
  return () => {
    window.clearTimeout(slowTimer)
    host.remove()
  }
}
