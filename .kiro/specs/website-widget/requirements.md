# Requirements Document - Website Widget (F57)

## Introduction

The Website Widget lets a brand paste ONE script tag into its own product page. The script shows a small possessed creature bubble in a corner of the page. Clicking the bubble opens the shopper Q&A for that product by embedding the Possessed shopper page (`/h/<creatureId>`) in a strictly sandboxed iframe. The widget lives in its own package folder `widget/` with its own build and tests; it does not import the app bundle. Authority: `CLAUDE.md`, `.kiro/steering/*.md`. Tier: stretch (F57). It must never weaken the core rituals or the Demo Crypt.

**Honesty baseline:** the bubble face is a generic inline SVG sticker, not a render of the brand's creature. The live creature, its voice and the Q&A only exist inside the iframe, served by the Possessed app. The widget contains no AI, no keys and no analytics of its own.

**Known limitation (not solved here):** the shopper page reads creatures from the device's local store. Inside a third-party page the iframe has partitioned storage, so only the seeded Demo Crypt creatures (and creatures the app can resolve without local data) answer. Real brand creatures need the publish flow (out of scope; the app already shows "No creature answers to that name." with a way out).

## Glossary

- **Host page**: the brand's web page that contains the script tag.
- **Loader script**: the single file `possessed-widget.js` built from `widget/src/index.ts`.
- **Bubble**: the floating button with the creature face.
- **Panel**: the floating surface that holds the iframe, a close button and an "open in a new tab" link.
- **Possessed origin**: the origin that serves the Possessed app (`https://...` or `http://localhost` / `http://127.0.0.1` in development).

## Requirements

### Requirement 1: One script tag, configured by data attributes

**User Story:** As a brand, I want to paste one script tag, so that I can add the creature without a build step.

#### Acceptance Criteria

1. THE SYSTEM SHALL be installable with exactly one `<script>` element and no other host markup, stylesheet or global configuration object.
2. THE SYSTEM SHALL read its configuration only from `data-*` attributes on its own script element: `data-creature` (required), `data-position`, `data-accent`, `data-origin`, `data-motion`.
3. WHEN `data-creature` is missing or does not match `^[A-Za-z0-9_-]{1,64}$` THE SYSTEM SHALL mount nothing and log one warning prefixed `[possessed-widget]`.
4. WHEN `data-position` is absent or not one of `bottom-right`, `bottom-left`, `top-right`, `top-left` THE SYSTEM SHALL use `bottom-right` (and warn if a value was given).
5. WHEN `data-accent` is a palette name (`ecto`, `violet`, `candy`, `blood`, `bone`) or a hex colour (`#rgb` or `#rrggbb`) THE SYSTEM SHALL use it; otherwise THE SYSTEM SHALL use `ecto` and warn. No other CSS value SHALL reach the stylesheet.
6. THE SYSTEM SHALL choose the bubble's text and icon colour from void or bone, whichever has the higher contrast ratio against the accent.
7. WHEN `data-origin` is absent THE SYSTEM SHALL use the origin of the script's own `src`.
8. IF the Possessed origin is not `https:`, and is not `http:` on `localhost`, `127.0.0.1` or `[::1]`, THEN THE SYSTEM SHALL mount nothing and warn.

**Verification:** unit tests in `widget/src/config.test.ts`, including property tests that any accepted accent is a plain hex colour.

### Requirement 2: Lazy loading

**User Story:** As a brand, I want the widget to cost nothing at page load, so that my product page stays fast.

#### Acceptance Criteria

1. THE SYSTEM SHALL do no DOM work while the script is parsed beyond reading its own attributes and registering idle and interaction callbacks.
2. THE SYSTEM SHALL mount the bubble on the first of: the browser idle callback (timeout 4000 ms), a `setTimeout` fallback of 2000 ms where `requestIdleCallback` is missing, or the first `pointerdown`, `keydown`, `touchstart` or `scroll` on the window.
3. THE SYSTEM SHALL mount at most once per script element and SHALL remove every scheduling listener after mounting.
4. THE SYSTEM SHALL NOT create the iframe or request anything from the Possessed origin until the shopper opens the panel.
5. THE SYSTEM SHALL wait for `document.body` before mounting when the script is placed in `<head>`.

**Verification:** unit tests in `widget/src/schedule.test.ts` with injected fakes; browser check of the example page.

### Requirement 3: Isolation from the host page

**User Story:** As a brand, I want the widget to never break or restyle my page, so that I can trust it on a live store.

#### Acceptance Criteria

1. THE SYSTEM SHALL render inside a Shadow DOM attached to one host element appended to `document.body`, and SHALL NOT add elements, styles or attributes anywhere else in the host document.
2. THE SYSTEM SHALL reset inherited host styles on its host element (`all: initial` with `!important` inside `:host`) so host CSS cannot restyle it.
3. THE SYSTEM SHALL NOT define globals on `window`, patch built-ins, or register listeners on `document` or `window` other than the scheduling listeners of Requirement 2 (which it removes) and a one-shot `DOMContentLoaded` listener when the body does not exist yet.
4. IF any error occurs while reading configuration or mounting THEN THE SYSTEM SHALL catch it, warn once and leave the host page untouched.
5. THE SYSTEM SHALL keep its fixed layers below a z-index of 2147483000 and SHALL NOT block pointer events outside its bubble and panel.

### Requirement 4: Strict iframe sandbox

**User Story:** As a brand and as a shopper, I want the embedded page to be contained, so that neither side can harm the other.

#### Acceptance Criteria

1. THE SYSTEM SHALL embed `<origin>/h/<creatureId>` with the creature id URL-encoded and no other query data from the host page.
2. THE SYSTEM SHALL set `sandbox="allow-scripts allow-same-origin allow-forms"` and nothing more: no popups, no top navigation, no modals, no downloads, no pointer lock.
3. IF the Possessed origin equals the host page origin THEN THE SYSTEM SHALL NOT mount, because `allow-scripts` plus `allow-same-origin` on a same-origin frame lets the frame remove its own sandbox.
4. THE SYSTEM SHALL set `allow="camera; microphone; autoplay"` so the AR and voice features can ask for permission, `referrerpolicy="no-referrer"` so the host page URL is not sent, and a descriptive `title`.
5. THE SYSTEM SHALL contain no API keys, tokens or secrets; a build check SHALL fail when the bundle contains common key patterns.

### Requirement 5: Keyboard and screen reader access

**User Story:** As a shopper using a keyboard or screen reader, I want to open, use and close the Q&A, so that the widget does not exclude me.

#### Acceptance Criteria

1. THE SYSTEM SHALL render the bubble as a native `<button>` with an accessible name, `aria-expanded` and `aria-controls`, and a touch target of at least 56 by 56 px.
2. WHEN the panel opens THE SYSTEM SHALL move focus to the close button; WHEN the iframe finishes loading THE SYSTEM SHALL keep focus where it is.
3. WHEN the shopper presses Escape with focus in the widget, or activates the close button, THE SYSTEM SHALL close the panel and return focus to the bubble.
4. THE SYSTEM SHALL expose the panel as a non-modal `role="dialog"` with an accessible name and SHALL NOT trap focus in it.
5. THE SYSTEM SHALL announce the loading and failure text through an `aria-live="polite"` region.
6. THE SYSTEM SHALL show a visible focus ring on every interactive element.

### Requirement 6: Reduced motion and states

**User Story:** As a shopper who is sensitive to motion, I want the widget to stay still, so that it is comfortable to use.

#### Acceptance Criteria

1. WHILE `prefers-reduced-motion: reduce` matches, or `data-motion="off"` is set, THE SYSTEM SHALL disable the breathing and blinking loops and the panel transition, and every animation SHALL rest on its end frame.
2. WHILE the iframe loads THE SYSTEM SHALL show "Waking the creature." in the panel.
3. IF the iframe has not fired `load` after 15 s THEN THE SYSTEM SHALL show "The creature did not answer." followed by a working "Open it in a new tab" link, and SHALL keep the iframe in place.
4. THE SYSTEM SHALL always offer an "Open in a new tab" link (for host pages whose permissions policy blocks the camera).
5. UI copy SHALL NOT contain em dashes.

### Requirement 7: Size budget

**User Story:** As a brand, I want a tiny script, so that my page speed score does not drop.

#### Acceptance Criteria

1. THE SYSTEM SHALL ship as one IIFE file with no runtime dependencies and no further chunks.
2. THE build SHALL fail if the minified file exceeds 12 KB or its gzip size exceeds 5 KB (budget set by engineering judgement for a third-party embed, recorded in `design.md`).
3. THE build SHALL print the raw, gzip and brotli sizes it measured.
