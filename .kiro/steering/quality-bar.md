---
inclusion: always
---

# Quality bar: award-winning, spooky, real

Possessed competes for the top prizes at Kiroween 2026 (Frankenstein category). Working is not enough: every feature
must be good enough to win. Judge your own work the way an Awwwards jury and the Kiroween judges would.

## What "award-winning" means here
- **Design**: original Haunted Y2K sticker-bomb x cinematic 3D lab direction (see design-direction.md). Creative, not
  childish. Unusual, not chaotic. Professional, not boring. One focal point per screen. Restraint is the luxury.
- **Spooky, not cheesy**: dread and delight together. Candle-light, ectoplasm, violet summoning glow, specimen labels,
  stitched seams, sleeping creatures that wake. Never clip-art ghosts, never generic Halloween stock.
- **Creativity**: every ritual has a signature moment people remember (Entrance spider and door, Summon lift-off,
  Possess lip-sync and holographic cards, Stitch lightning fusion, Unleash reel export, Haunt creature on the real
  package). Protect and polish these first.
- **Usability**: one obvious next action; every state designed (initial, loading, processing, success, error, empty,
  disabled, permission-denied, offline); keyboard path for every pointer gesture; touch targets of at least 44 px;
  reduced motion respected; captions for every creature line.
- **Craft and speed**: about 60 FPS on a mid-range laptop and phone; landing page Lighthouse Performance above 90;
  heavy engines lazy-loaded; no layout shift; dispose GPU, audio and camera resources.
- **Content**: in-world copy (specimen-label voice), no lorem ipsum, no em dashes in UI copy.

## Never do this
- Fake functionality: buttons without real actions, static images where a live creature belongs, decorative progress,
  invented analytics. Demo data is always labelled (DemoTag).
- Generic AI aesthetics: purple-blue gradients, glassmorphism stacks, glow borders, identical card grids, decorative
  hairline grids, gradient text.
- Claims you have not verified (tests, browsers, phones, licences). Say what was and was not checked.
- Copying source from Aceternity UI, React Bits or 21st.dev (licences forbid redistribution or are unclear). MIT
  sources such as shadcn or Kokonut UI are fine, or write your own.
- Unsupported medical, nutritional, safety, price or competitor claims in any generated or written content.

## Priorities when time is short
P0 core rituals (Summon, Possess, Stitch, Unleash, Haunt, Demo Crypt, Whispers) before P1 (Codex, Seance, Brand, Arena),
before Tier 1 effects, before stretch features. Polish a few signature moments rather than adding many average ones.
Deadline: December 4, 2 PM PT.
