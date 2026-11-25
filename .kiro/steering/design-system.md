---
inclusion: fileMatch
fileMatchPattern: ["src/components/**/*", "src/rituals/**/*.tsx", "src/styles/**/*", "src/app/**/*.tsx", "index.html"]
---

# Possessed - Design System Steering

Authority: `CLAUDE.md` section 5-6, `docs/02_DESIGN_SYSTEM.md`, `docs/03_UI_UX_SPECIFICATION.md`; live tokens in `src/styles/tokens.css`; shared primitives in `src/components/ui/`. The design lead's `docs/DESIGN_DIRECTION.md` (when present) is the screen-level law. Use the existing primitives; never create a second design system.

Direction: HAUNTED Y2K STICKER-BOMB x CINEMATIC HAUNTED LABORATORY x COLLECTIBLE CREATURE UNIVERSE. Creative, not childish. Unusual, not chaotic. Professional, not boring.

## Palette (Tailwind utilities already exist; never hard-code hex)

| Token | Hex | Use |
|---|---|---|
| `void` | #0B0A10 | canvas |
| `crypt` | #17141F | panels, surfaces |
| `ecto` | #B6FF3B | primary action, focus, possession glow |
| `violet` | #8B5CF6 | summoning, selection |
| `candy` | #FF7A1A | warnings, recoverable errors, lightning |
| `blood` | #FF2E63 | destructive, exorcise, recording, cursed |
| `bone` | #F4EFE6 | text, paper, sticker edges |

Derived neutrals (ink, tomb, slab, rune, ash, dust) and semantic aliases (surface, raised, line, fg, fg-muted, selected, focus) are defined in `tokens.css`. Do not add colours without updating the design system. Colours are CSS variables so Midnight Mode can re-theme by overriding variables on `<html>`; do not bypass them with literal values.

## Type

`font-display` Unbounded (major headings only), `font-sans` Space Grotesk (interface; Devanagari falls back to Noto Sans Devanagari), `font-mono` Space Mono (stats, labels, technical info). 11px (`text-micro`) is the absolute floor for information text. Hindi and Hinglish content must render legibly.

## Surfaces and shape

~3px bone sticker outlines, hard offset shadows (`shadow-hard*`), film grain ~6%, 20px card radius (`radius-card`), pill chips, moving holographic foil on collectibles. There is no single universal radius: stamp 4, control 10, sticker 12, panel 16, card 20, dialog 24, pill 999.

## Motion and sound

- Spring-based, purposeful, with creature squash and stretch. Easing tokens: `ease-out` UI, `ease-in` exits only, `ease-in-out` moves, `ease-spring` creature reactions, `ease-snap` sticker slap.
- GSAP timelines for cinematic sequences; Motion for component interaction; never both on the same property. Animate transforms/opacity, clean up timelines, pause off-screen scenes.
- `useReducedMotion()` is mandatory on every animated feature: glitch -> opacity/colour; camera move -> static; particles -> fade; shake -> static emphasis; holo tilt -> static foil; keep activation feedback.
- Every sound honours `useSession(s => s.muted)`. No autoplay before a gesture, no sudden loud sounds, dialogue and scary sounds captioned.

## Required interface states

Initial, loading (a meaningful ritual loader, not a generic spinner), processing (real progress only, no fake percentages), success, error with recovery, empty, disabled, permission-denied with an alternative. Desktop is the immersive primary; mobile is first-class with its own layout and touch equivalents for hover and drag (the Operating Table needs a click/keyboard alternative to drag).

## Accessibility floor

Semantic HTML, visible focus (ecto), keyboard operable, no traps, Escape closes overlays, accessible names on cards (selected state announced), decorative effects `aria-hidden`, colour never the only signal, contrast checked for ecto/violet/candy/blood text on void/crypt (Bone on Void is about 17:1). Spooky effects must never hide important functionality.

## Prohibited generic patterns

Purple/blue gradient slop, glassmorphism everywhere, random glowing cards, repetitive card grids, generic SaaS dashboard layout, meaningless animation, unmodified component-library themes, five libraries stitched together. When adapting shadcn/ui, Aceternity, Magic UI, React Bits, Kokonut or 21st.dev components: read the source, check dependencies and accessibility, recolour to tokens, test in the real app.

## Verification

Screens are verified in a browser, not by compiling: `node scripts/shot.mjs <route> scratch/shots/<name>.png [--mobile] [--reduced-motion]` against the shared dev server, then inspect the PNG. Do not start your own dev server while the shared one is running.
