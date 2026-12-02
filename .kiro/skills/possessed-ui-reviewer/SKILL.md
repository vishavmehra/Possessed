---
name: possessed-ui-reviewer
description: Review UI implementation against the design system. Use when checking ritual screens, components, or visual quality.
version: "1.0.0"
---

## Purpose

Review UI implementation for consistency with the Haunted Y2K sticker-bomb design system.

## Checklist

### Design direction
- [ ] One focal point per screen, set off-centre
- [ ] Dark painted metal surfaces (crypt on void)
- [ ] Glossy die-cut sticker aesthetics for interactive elements (bone edge, hard slab shadow)
- [ ] Specimen labels in mono for facts
- [ ] Ecto for primary actions only (ONE per screen)
- [ ] Violet for selection and magic
- [ ] Blood for destructive actions only
- [ ] Stickers/stamps as rare punctuation (≤2 per view)

### Typography
- [ ] `font-display` Unbounded: `text-hero` (Entrance only), `text-display` (page title), `text-title` (section/creature name)
- [ ] `font-sans` Space Grotesk: `text-heading`, `text-lead`, `text-body`, `text-small`
- [ ] `font-mono` Space Mono UPPERCASE: `text-label`, `text-micro`
- [ ] Display never for paragraphs
- [ ] One display size per view (plus the title)
- [ ] No kicker/eyebrow labels above headings (use `annotation`)

### Layout
- [ ] Desktop ≥1024: three-column grid with stage centre
- [ ] Mobile <768: stage first (55–65dvh), one panel at a time
- [ ] Full-viewport: `min-h-[calc(100dvh-var(--shell-inset-top)-var(--shell-inset-bottom))]` (never `h-screen`)
- [ ] Touch targets ≥44px
- [ ] Gap rhythm: tight inside groups (gap-2/3), generous between (gap-8/12)

### Components
- [ ] `StickerButton`/`StickerLink` for every CTA (ONE primary per screen)
- [ ] `Panel` for surfaces (plain, sticker, specimen, inset)
- [ ] `RitualLoader` for all loading (never bare spinners)
- [ ] `EmptyState`/`ErrorState`/`PermissionState` for state screens
- [ ] `DemoTag` on all `isDemo` data

### Accessibility
- [ ] Contrast AA: bone/ash/dust on void+crypt; void on ecto/candy/blood/violet
- [ ] Focus ring never removed
- [ ] One `h1` per screen
- [ ] `aria-live` for live updates
- [ ] Keyboard path for every pointer gesture

### States
- [ ] initial, loading, processing, success, error, empty, disabled, permission-denied, offline all designed

## Key references

- Design law: `.kiro/steering/design-direction.md`
- UI components: `src/components/ui/`
- Layout components: `src/components/layout/`
- Tokens: `src/styles/tokens.css`

## Run

```bash
npm run lint
npm run typecheck
```

No automated visual regression; check manually at http://127.0.0.1:5173
