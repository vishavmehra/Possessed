---
inclusion: always
---

<!-- Mirror of the project design law (docs/DESIGN_DIRECTION.md, which stays local). Keep in sync when the design law changes. -->

# DESIGN DIRECTION — the law for screen builders (Possessed, Kiroween 2026)
Owner: design lead. Sources: CLAUDE.md §5/§6/§16, docs/02, 03, 15. Kit: `src/components/ui`, `layout`, `effects`, `src/cards`.
Live reference: `/lab` (every token + component + state, and a link to every `/lab/*` bench, read from the router). If this file and a doc disagree, this file wins for UI.

## 1. Direction (read this, then build)
HAUNTED Y2K STICKER-BOMB × CINEMATIC LAB. The product is the hero, the creature is the personality, the interface is the lab.
Surfaces are dark painted metal (crypt on void); things you touch are glossy die-cut stickers (bone edge, hard slab shadow);
facts live on aged-paper specimen labels in mono; magic is violet, life is ectoplasm green, danger is blood, warnings are candy.
One focal point per screen, set off-centre; controls orbit it. Restraint is the luxury: stickers/stamps are punctuation.
Creative, not childish. Unusual, not chaotic. Professional, not boring. Everything real: no fake progress, no invented data.

## 2. Shell geometry (AppShell does this — never re-implement nav)
- `<main id="possession-shake">` is already padded by the shell. Your page fills it. Never add your own app nav/header/footer.
- CSS vars (use in `calc()` / `top-(--x)` classes): `--shell-inset-top` (64 desktop / 56 mobile), `--shell-inset-left` (92 desktop rail / 0),
  `--shell-inset-bottom` (0 desktop / 68 dock + safe area), `--gutter` (16 / 24 md / 40 lg). Bare routes (`/`, `/h/:id`, `/arena/:room`) = 0.
- Full-viewport stage: `min-h-[calc(100dvh-var(--shell-inset-top)-var(--shell-inset-bottom))]`. Never `h-screen`; never 100vh.
- Want the stage to bleed under the transparent HUD? `-mt-(--shell-inset-top)` on the stage and keep text out of the top 64px.
- HUD top-right holds rooms + Possession Meter + toggles (≈600px wide at lg, ≈900px at xl with room labels): keep the top 64px band
  (desktop) / top 56px (mobile) free of your controls; only a title or stage art may sit under its left part.
- Mobile dock covers the bottom: sticky action bars sit at `bottom-(--shell-inset-bottom)`.
- Fixed overlays inside your page: keep z below `--z-shell` (40) unless it is a deliberate cinematic takeover (`--z-cinematic`, 80).
  A `transform` on `<main>` (meter shake) re-parents fixed children: put true full-screen takeovers in a portal (`createPortal(…, document.body)`).

## 3. Layout grammar for a ritual screen
Desktop ≥1024 (lg): `grid lg:grid-cols-[minmax(260px,320px)_minmax(0,1fr)_minmax(280px,360px)] gap-6 px-(--gutter)`:
left = choose/configure (cards, inputs), centre = STAGE (the focal object, largest, no chrome on it), right = identity/facts/output.
Primary action lives under the stage or bottom-right of it, never in a top bar. ≥1440: let the stage grow, cap panels.
Tablet 768–1023: stage full width on top; side panels become two columns below or a `Sheet` (side="right").
Mobile <768: stage first (55–65dvh), then ONE panel at a time via `Tabs` or a bottom `Sheet`; sticky primary action above the dock.
Asymmetry: offset the stage (e.g. 7/5 split, title overlapping the stage edge, specimen label taped to the stage corner).
Rhythm: 4px grid (Tailwind spacing). Tight inside groups (gap-2/3), generous between groups (gap-8/12). Max text measure 62ch.
Cards only for real objects (creatures, personalities, reels, insights). No card around every paragraph. No identical 3-up feature rows.

## 4. Screen notes (focal point → composition)
- Entrance `/` (bare): living creature + huge Unbounded line overlapping it, one ecto CTA "Summon your first specimen"; below: demonstrate, don't list.
- Crypt `/crypt`: dark shelf of sleeping creatures (CreatureThumb sleeping), Ghost Light reveals; always a keyboard/list path; DEMO stamps.
- Summon `/summon`: the product in an `inset` well with ritual circle + scan; right = specimen label (paper Panel) filling with identity facts;
  steps via `RitualLoader steps/activeStep`; camera denied → `PermissionState` + upload path is primary.
- Possess `/possess/:id`: creature stage centre-left (biggest thing on screen); personality deck (HoloCards) as a fanned rail/left column;
  voice/sliders right; conversation strip under the stage with captions. Mobile: stage + Tabs (Spirit · Voice · Talk).
- Stitch `/stitch`: operating table centre, slot A left / slot B right (tap-to-pick + drag), lever CTA `special`; result = specimen Panel
  stamped "Fictional proposal"; skip control during the sequence.
- Unleash `/unleash`: 9:16 preview is the focal point (centre), formats left as cards, script/captions right, render `Meter` + export.
- Haunt `/haunt/:id`: phone-frame preview + QR seal; shopper `/h/:id` (bare) = camera + anchored creature + bottom Q&A bar.
- Whispers `/whispers`: ONE insight sentence large at top (Unbounded title), then insight cards, clusters, CSV. Sample data = `DemoTag`.
- Séance `/seance`: semicircle of ≤4 seats around a table, active speaker scaled up, transcript rail right / sheet on mobile.
- Codex `/codex`: portrait grid of collectible cards (HoloCard shell), filters as `Tabs`; detail = large creature + facts panel.
- Brand `/brand`: form sections left (Field/Input/Switch), sticky live preview right (creature line + end card obeying the rules).
- Arena `/arena`: two creatures face off, live vote bar (`Meter kind="meter"`), room code/QR as a stamped ticket.

## 5. Type (fonts load in the shell)
`font-display` Unbounded: `text-hero` (48→100) Entrance only · `text-display` (34→54) page title · `text-title` (24→34) section/creature name.
`font-sans` Space Grotesk: `text-heading` (21) component headings · `text-lead` (18) intros · `text-body` (16) · `text-small` (14).
`font-mono` Space Mono UPPERCASE: `text-label` (12, tracking-label) specimen IDs/stats/status · `text-micro` (11) = absolute floor.
Display never for paragraphs. One display size per view (plus the title). No kicker/eyebrow labels above headings (use `annotation`).

## 6. Tokens (names only; never hex in components; all re-theme for Midnight)
Palette: `void crypt tomb slab rune ink ash dust bone ecto violet candy blood` (bg-*, text-*, border-*, `/NN` opacity ok).
Roles: canvas=void · panel=crypt · raised/hover=tomb · lines=slab/rune · text=bone · secondary=ash · tertiary=dust (min for info).
Ecto = primary action, active control, progress, success. Violet = selection + summoning/magic. Candy = warnings + recoverable errors.
Blood = destructive, recording, cursed, fatal errors only. One dominant action colour per screen (ecto). Ritual accent (docs/02 §11) colours the
environment/FX only (`ritualAccent` in `@/styles/tokens`). Radii: `rounded-stamp 4 · control 10 · sticker 12 · panel 16 · card 20 · dialog 24 · pill`.
Shadows: `shadow-hard-sm / hard / hard-lg` (ink), `shadow-hard-violet`, `shadow-hard-ecto` (stickers only), `shadow-lift` (floating panels).
Classes: `paper` (bone paper texture), `stamp`, `tape`. Variants: `midnight:`, `motion-off:`, `coarse:`. JS: `@/styles/tokens` (palette, readToken,
contrastRatio), `@/styles/motion` (duration, ease, gsapEase, spring, stagger), `@/styles/layers` (z).

## 7. Kit catalogue (import from `@/components/ui/<File>` unless noted)
| Component | Use |
|---|---|
| `StickerButton` / `StickerLink` (`StickerButton`) | every button/CTA. `variant` primary (ONE per screen) · secondary · ghost · danger · special (ritual action, violet); `size` sm/md/lg; `icon`, `loading`+`loadingLabel`, `disabled`+`disabledReason` (stays focusable, explains why), `block`, `magnetic`, `sound` (default true: soft `uiPress`; set `false` when the handler plays its own ritual sfx). Link version takes `to`. |
| `IconButton` | icon-only actions; `label` REQUIRED (aria + tooltip); `pressed` for toggles. |
| `Chip` | metadata pills; `tone` neutral/ecto/violet/candy/blood/bone, `variant` soft/solid/outline; `pressed`+`onClick` = filter toggle (violet + check); `onRemove`. |
| `Stamp`, `DemoTag` (`Stamp`) | rubber-stamp marks (CURSED, FUSED, EXPORTED, FICTIONAL PROPOSAL). `DemoTag` is MANDATORY on any `isDemo` data. |
| `Panel`, `PanelAnnotation` | surfaces: `variant` plain (default) · sticker (featured object; `accent` slab) · specimen (paper facts) · inset (stages, drop zones, camera) · glass (sparingly). `tape`, `annotation`. |
| `SectionHeading` | page/section titles: `level`, `size`, `description`, `annotation`, `actions`, `kinetic`. |
| `KineticTitle` | letter-rise display title (Hindi animates per word). `trigger` mount/inView, `replayKey`. |
| `RitualLoader`, `RitualSpinner` (`RitualLoader`) | all loading: `label`, real `steps`+`activeStep`, measured `progress`, `detail`, `size`, `layout`, `fullscreen`. Never a bare spinner. |
| `Meter` | measured values only: `kind` progress/meter, `value/min/max`, `valueText`, `tone`, `marks`. |
| `EmptyState` / `ErrorState` / `PermissionState` | the three state screens (see §8). |
| `Sigil` | custom ritual icons: summon possess stitch unleash haunt crypt codex seance whispers brand exorcise specimen lab mark. Lucide for the rest, `strokeWidth={1.75}`. |
| `toast`, `toastUndo` (`Toaster`) | transient feedback; `toastUndo(msg, onUndo)` = 5 s resurrection window. Never import 'sonner' directly. |
| `HoloCard` (`@/cards/HoloCard`), `PersonalityCard` + `PersonalityDeck` (`@/cards/PersonalityCard`), `ArchetypeGlyph` (`@/cards/glyphs`) | collectibles: pointer/finger tilt (opt-in `gyro`), moving foil, `selected` (violet + check `badge`, aria-pressed) / `locked` (focusable, aria-disabled, reason in the name) / `rarity="cursed"`; reduced motion = static foil. PersonalityCard renders a preset from `@shared/personalities`. |
| `Marquee`, `GlitchText`, `VisuallyHidden`, `Field` | ticker (max one per page) · ~300 ms possession glitch on text swap · sr-only text · label+hint+error wrapper for inputs. |
| shadcn primitives (lowercase files) | `dialog sheet tooltip (WithTooltip) dropdown-menu popover select slider switch tabs toggle-group radio-group accordion input textarea label` — already re-skinned; use as-is, do not restyle per screen. `Slider`: `aria-label`/`aria-labelledby` reach the thumb; pass `getAriaValueText`. |
| Effects (`@/components/effects/…`) | `GrainOverlay`, `GhostCursor` are mounted by the shell. 3D/WebGL effects live in `src/components/fx3d` (not mine). |
| Layout (`@/components/layout/…`) | `AppShell` (router; also mounts `<SoundUnlock/>` and the meter-threshold sfx: screens never do), `nav.ts` (RITUALS, ROOMS, titleFor), `useActiveSpecimen()`, `useShellToggles()`, `RitualPlaceholder`. |

## 8. States (every async feature: initial, loading, processing, success, error, empty, disabled, permission-denied, offline)
- initial: the focal object + ONE primary action. Loading (assets/models): `RitualLoader label="Preparing the creature engine…"`.
- processing (real pipeline): `RitualLoader steps={[…]} activeStep={i}`; measurable work: `Meter`/`progress`. Copy names the task.
- success: show the REAL output + next action; optional `Stamp animate` ("Possessed"); `toast.success` for background saves.
- error: `ErrorState` (title, whatFailed, dataSafe, suggestions, onRetry). Recoverable = candy (default), fatal = blood.
- empty: `EmptyState` with ritual copy ("Two objects. One questionable experiment.") + the action that fills it.
- disabled: `disabled` + `disabledReason` on the CTA (never a silent dead button).
- permission-denied: `PermissionState device status fallback` (camera → upload is the primary path; mic → type).
- offline: say what still works (local Crypt, demo creatures) in a `Panel` note; never block the Demo Crypt.
Canonical copy: "Camera unavailable. You can upload an image instead." · "Creature tracking lost. Move the camera toward the packaging." ·
"Export failed. Your project is still available." · "Preparing the creature engine…". No em dashes in UI copy.

## 9. Motion
GSAP (`@gsap/react` `useGSAP`) = cinematic timelines (summon lift, fusion, exorcism, entrance door). Motion (`motion/react`) = component
interaction (springs, layout, presence). CSS = state transitions and loops. R3F = 3D. Never two libraries on the same property.
Durations (`@/styles/motion`): micro .14 · card .24 · panel .30 · section .45 · glitch .30 · cinematic 1.1 · major 1.8 s.
Eases: `ease.out` for entrances/feedback, `ease.in` exits only, `ease.inOut` on-screen moves, `ease.drawer` sheets; GSAP `gsapEase.*`.
Vocabulary (one meaning each): lift=summon · wake=possession · blink/breathe=life · squash=expression · glitch=supernatural change ·
stitch=fusion · burst=reveal · fan-out=batch reveal · track=AR attach · fade=quiet · shake=warning. Motion explains state or it goes.
Hover effects only on fine pointers (Tailwind `hover:` already is). Every hover affordance has a tap/focus equivalent.
Reduced motion: read `useReducedMotion()` from `@/state/session` (OS + in-app toggle). Shell sets `<html data-motion>` + Motion's
MotionConfig; CSS keyframes collapse to their end frame automatically, so make END = rest state. Replace: glitch → opacity/colour,
camera moves → static framing, particles → static cue, tilt → static foil, shake → static emphasis, smoke → short fade. Keep all function.
Audio: every sound respects mute; use `@/engine/audio` (`useSfx`, `useAmbience`, `useDuck`), never your own AudioContext.
Midnight Mode: ecto and blood both turn red, so hue never separates "go" from "destroy": danger buttons flip to a dark face in blood ink
(automatic) and keep the trash icon + hazard slab. Three.js/canvas: `currentPalette()` from `@/styles/tokens`, re-read on `useMidnight()`.

## 10. Layers (`z-(--z-*)` / `z` from `@/styles/layers`)
stage 0 · fx 10 · panel 20 · hud 30 (screen-level sticky bars) · shell 40 · modal 60 · popover 65 · toast 70 · cinematic 80 · cursor 90 · grain 100 · skip 110.

## 11. Do / Don't
DO: one focal point; product never covered by effects or labels; asymmetric, layered compositions; paper labels for facts, mono for numbers;
stamps/stickers as rare punctuation (≤2 per view); ecto only where the user should act or something is alive; empty/error states with a way out;
`DemoTag` on demo data; real captions/transcripts for every creature line; touch targets ≥44px; keyboard path for every pointer gesture.
DON'T: copy source from Aceternity UI, React Bits or 21st.dev (their licences forbid redistribution or are unclear, and this repo
goes public): use MIT sources such as Kokonut UI or shadcn, or write your own (picks in docs/COMPONENT_RESEARCH.md) ·
decorative hairline grids (grids only on real measurement surfaces) · generic card grids / identical 3-up rows · glow borders or random
neon halos (glow = live energy only: awakening, fusion, portal) · purple-blue gradients, gradient text, glassmorphism stacks · rainbow accents ·
kicker/eyebrow labels and section numbers · bare spinners or fake progress · colour-only/sound-only/animation-only status · hover-only controls ·
display font paragraphs · pure white/black · hard-coded hex or z-index numbers · custom nav/header per screen · em dashes in UI copy.

## 12. Accessibility floor
Contrast AA: bone/ash/dust on void+crypt pass; void text on ecto/candy/blood/violet passes; NEVER bone text on violet or blood (fails).
Focus: global ecto ring (offset 3px), never remove it. Semantic landmarks are in the shell; one `h1` per screen. Live updates: `aria-live`
(RitualLoader already is). Selected states expose `aria-pressed`/`aria-checked`/`aria-current`. Decorative SVG/canvas `aria-hidden`; 3D stage
gets `role="img"` + label and a text equivalent (name, personality, product facts). Sliders get `aria-valuetext`. Dialogs trap focus (radix does).
