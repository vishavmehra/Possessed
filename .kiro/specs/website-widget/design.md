# Design Document - Website Widget (F57)

## Overview

A self-contained package at `widget/` (own `package.json`, `tsconfig.json`, `vitest.config.ts`, build script). It reuses the root `node_modules` (Vite 8 for the build, Vitest for tests) and adds no dependency. Output: `widget/dist/possessed-widget.js`, one minified IIFE.

```html
<script async src="https://possessed.example/widget/possessed-widget.js"
        data-creature="demo_creature_sauce-boss"
        data-position="bottom-right"
        data-accent="ecto"></script>
```

## Modules

| File | Kind | Responsibility |
|---|---|---|
| `src/config.ts` | pure | `parseConfig(attrs, scriptSrc, hostOrigin)` → `{ ok, config, warnings }` or `{ ok: false, error }`; `parseAccent`, `parseHex`, `contrastRatio`, `inkFor`, `isAllowedOrigin`, `frameUrl`, constants `SANDBOX`, `ALLOW`, `ID_RE`, `PALETTE`. |
| `src/styles.ts` | pure | `buildCss(config)` → the shadow stylesheet string. Only validated hex colours and enum positions are interpolated. |
| `src/schedule.ts` | pure (injected env) | `scheduleOnce(env, run)`: idle callback or timeout, plus interaction listeners; runs once; cleans up; returns `cancel`. |
| `src/mount.ts` | DOM | builds the host element, shadow root, bubble, panel, iframe; event handling. |
| `src/index.ts` | entry | reads `document.currentScript`, parses config, schedules mount, wraps everything in `try/catch`. |

## Configuration rules

- `ID_RE = /^[A-Za-z0-9_-]{1,64}$/` mirrors `isValidCreatureId` in `src/engine/ar/qr.ts` (copied, not imported, so the widget does not pull the app; a test asserts parity on samples).
- `PALETTE` mirrors the hex values in `src/styles/tokens.css` (a test reads that file and asserts parity). Copying is deliberate: the widget runs on foreign pages where the app's CSS variables do not exist.
- Accent: palette name or `#rgb` / `#rrggbb`, normalised to lowercase `#rrggbb`. Ink colour = void or bone by WCAG contrast ratio, so violet and blood get void text (design law §12: never bone on violet or blood).
- Origin: `data-origin` or `new URL(script.src).origin`; `https:` always, `http:` only for loopback hosts. Origin equal to the host origin is refused (see sandbox).

## Sandbox decision

`sandbox="allow-scripts allow-same-origin allow-forms"`.

- `allow-scripts`: the shopper page is a React app.
- `allow-same-origin`: the app needs its own origin for IndexedDB (Demo Crypt seed) and `fetch('/api/ask')` with its origin. This is only safe because the frame is cross-origin to the host; Requirement 4.3 refuses the same-origin case.
- `allow-forms`: the Q&A input is a `<form onSubmit>`; without the flag the browser blocks the submit event.
- Not granted: `allow-popups`, `allow-top-navigation*`, `allow-modals`, `allow-downloads`, `allow-pointer-lock`, `allow-presentation`.
- `allow="camera; microphone; autoplay"` delegates permission to the frame's origin only (default allowlist `'src'`). The app's own `Permissions-Policy: camera=(self), microphone=(self)` already allows its origin. If the host page's policy blocks the camera, the shopper page falls back to Q&A without a camera (existing behaviour) and the panel offers "Open in a new tab".
- `referrerpolicy="no-referrer"` keeps the host URL away from the Possessed origin (privacy: only anonymous questions are stored).

## Isolation

- One `<possessed-widget>` element appended to `body`, open shadow root (open only for testability; closed adds no real security).
- `:host { all: initial !important; ... }`: important declarations in the shadow context beat the outer context, so host CSS (including `* {}` and `!important` rules) cannot restyle the widget. Inherited properties are reset, then the shadow sets its own font stack (system fonts: no web-font request to keep the budget).
- Stylesheet: `adoptedStyleSheets` when supported (not subject to the host's inline-style CSP), otherwise a `<style>` element in the shadow root.
- No globals, no `document` listeners; Escape is handled on the shadow root.
- Z-index: host element at `2147482000` (below the 2147483000 ceiling some consent banners use).

## Interaction and states

```
idle (nothing mounted) --idle|interaction--> bubble
bubble --click/Enter/Space--> panel open (iframe created once, focus to Close, "Waking the creature.")
panel --iframe load--> ready (status cleared)
panel --15 s without load--> slow ("The creature did not answer." + "Open it in a new tab" link)
panel --Escape (focus in widget) | Close--> bubble (focus back to bubble; iframe kept hidden so a reopen is instant)
```

Keys pressed inside the iframe never reach the host page, so Escape there cannot close the panel; Tab leaves the iframe to the next focusable element and Shift+Tab reaches Close. This is documented, not hidden.

Motion: the face breathes (scale) and blinks (eyes scaleY). Both keyframes end on the rest frame. `@media (prefers-reduced-motion: reduce)` and `data-motion="off"` (a `.still` class) set `animation: none` and `transition: none`.

Layout: bubble 60 px in the configured corner, offset 20 px. Panel `min(380px, 100vw - 24px)` by `min(620px, 100dvh - 112px)`, anchored to the same corner above (or below for top corners) the bubble. Below 480 px wide the panel becomes a near-full-screen sheet (`inset: 8px`) and the bubble stays reachable.

## Build and size budget

`widget/scripts/build.mjs` calls the root's installed Rolldown 1.x (the bundler inside Vite 8) with `format: 'iife'`, `minify: true`, no sourcemap, no legal comments. Vite's library mode was not used because it requires `build.lib.name` for IIFE output, which would create a global on the host page. The script then reads the file and measures raw, gzip (level 9) and brotli (quality 11) sizes with `node:zlib`. It fails when raw > 12 KB or gzip > 5 KB, or when the bundle matches a secret pattern (`sk-…`, `AIza…`, `api_key`, `Bearer `, `-----BEGIN`).

Budget reasoning (engineering judgement, not a project doc value): a third-party embed should stay well under the 10-15 KB gzip that common chat widgets ship for their loader; 5 KB gzip leaves room for the inline SVG and CSS while staying small enough not to move Lighthouse.

## Testing

Vitest in `node` (no jsdom), config `widget/vitest.config.ts` with `root` set to `widget/`:

```
node node_modules/vitest/vitest.mjs run --config widget/vitest.config.ts
```

- `config.test.ts`: examples and fast-check properties (accepted accents are always `#rrggbb`; arbitrary strings never reach the CSS unless valid; ids parity with the app regex; origin rules; frame URL encoding; ink contrast always >= 4.5 for palette accents).
- `styles.test.ts`: CSS contains only the validated colours, contains the reduced-motion block and the `!important` reset, position mapping per corner.
- `schedule.test.ts`: idle path, timeout fallback, interaction path, exactly-once, listener cleanup, cancel.
- DOM behaviour (`mount.ts`) is verified in a browser against `widget/example.html`, not in node.
