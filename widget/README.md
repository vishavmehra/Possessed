# Possessed website widget (F57)

One script tag that puts a small possessed creature bubble on a product page. Pressing the bubble opens the
shopper Q&A for that product: the Possessed shopper page `/h/<creatureId>` in a sandboxed iframe.

```html
<script async src="https://YOUR-POSSESSED-ORIGIN/widget/possessed-widget.js"
        data-creature="demo_creature_sauce-boss"
        data-position="bottom-right"
        data-accent="ecto"></script>
```

| Attribute | Values | Default |
|---|---|---|
| `data-creature` | creature id, `[A-Za-z0-9_-]{1,64}` (required) | none: the widget does not mount |
| `data-position` | `bottom-right`, `bottom-left`, `top-right`, `top-left` | `bottom-right` |
| `data-accent` | `ecto`, `violet`, `candy`, `blood`, `bone`, or `#rgb` / `#rrggbb` | `ecto` |
| `data-origin` | where Possessed is served (https, or http on localhost) | the script's own origin |
| `data-motion` | `off` to stop the breathing and blinking | follows `prefers-reduced-motion` |

Invalid values never reach the page: the widget falls back and logs one `[possessed-widget]` warning.

## What it does and does not do

- Waits for browser idle (or the first pointer, key, touch or scroll) before creating anything. The iframe and every
  request to Possessed happen only after the shopper opens the panel.
- Renders in a Shadow DOM on one `<possessed-widget>` element; host CSS cannot restyle it and it adds nothing else
  to the page. No globals, no cookies of its own, no analytics, no keys.
- Iframe: `sandbox="allow-scripts allow-same-origin allow-forms"`, `allow="camera; microphone; autoplay"`,
  `referrerpolicy="no-referrer"`. It refuses to run when Possessed and the host page share an origin, because the
  sandbox would not hold. Reasons for each flag: `.kiro/specs/website-widget/design.md`.
- Keyboard: the bubble is a button; Enter opens the panel and focuses Close; Escape (with focus in the widget) or
  Close returns focus to the bubble. Keys pressed inside the iframe stay inside it.
- The bubble face is a generic sticker, not a render of your creature. The living creature is inside the panel.

## Host page requirements

- CSP: `script-src` and `frame-src` must allow the Possessed origin. Pages that enforce Trusted Types will block
  the widget (it logs a warning and leaves the page alone).
- Camera and microphone: the host's `Permissions-Policy` must not block them, or the creature falls back to text
  Q&A. "Open in a new tab" is always offered.
- Known limitation: inside a third-party page the iframe gets partitioned storage, so today only the Demo Crypt
  creatures answer. Real brand creatures need the publish flow.

## Build, size, tests

From the repo root (uses the root `node_modules`, no dependencies of its own):

```
node widget/scripts/build.mjs                                     # writes widget/dist/possessed-widget.js, prints sizes, enforces budget
node node_modules/vitest/vitest.mjs run --config widget/vitest.config.ts
```

Budget: 12 KB minified and 5 KB gzip (engineering judgement). Measured on 2026-11-25: 9632 B raw, 4137 B gzip,
3568 B brotli.

Example: `widget/example.html` is a deliberately hostile product page. Build first, keep the Possessed app on
`http://127.0.0.1:5173`, then serve `widget/` from a different origin (for example port 5180) and open it.
