---
inclusion: always
---

# Possessed - Product Steering

Authority: `CLAUDE.md` (root) and `docs/00_PROJECT_BIBLE.md`. If this file and `CLAUDE.md` disagree, `CLAUDE.md` wins; flag the conflict instead of silently picking one.

## What it is

Possessed turns an ordinary physical product into a living digital character. A user photographs a product, the app cuts it out, reads its identity, places an expressive face on it, gives it a personality and a voice, and lets it talk, fuse with another product, star in marketing reels, and haunt the real packaging in AR. Tagline: "Every product on Earth just got a soul." Kiroween 2026, category Frankenstein.

It is NOT a generic AI chatbot or SaaS dashboard. Every feature must reinforce the experience of possessing a physical product.

## Two audiences, one product

- Consumer: scan, awaken, customise, share a creature.
- Business (brands, D2C sellers, agencies): packaging becomes an interactive marketing and listening channel. Whispers turns shopper questions into label and product-page insights. Do not lose this thread while building playful features.

## The five rituals (names are fixed)

| Ritual | Purpose | Route | Code |
|---|---|---|---|
| Summon | photo/upload -> cutout -> identity -> face anchor | `/summon` | `src/rituals/summon`, `src/engine/vision` |
| Possess | face, personality, voice, lip-sync, conversation | `/possess/:creatureId` | `src/rituals/possess`, `src/engine/rig`, `src/engine/voice` |
| Stitch | fuse two creatures into a new product | `/stitch` | `src/rituals/stitch`, `src/engine/fusion` |
| Unleash | marketing reels, deterministic MP4 export | `/unleash` | `src/rituals/unleash`, `src/engine/reel` |
| Haunt | AR on the real pack, product Q&A, Whispers | `/haunt/:creatureId`, `/whispers` | `src/rituals/haunt`, `src/engine/ar`, `shared/whispers` |

Supporting screens: Entrance `/`, Crypt `/crypt` (Demo Crypt), Seance `/seance`, Codex `/codex`, Brand `/brand`, dev labs `/lab/*`.

## Scope tiers

- Must-have: Summon, Possess (12 personalities), Stitch, Unleash (2 formats + working MP4), Haunt (AR with non-AR fallback), Spirit Router, Demo Crypt, Whispers, genuine Kiro workflow evidence.
- High-priority upgrades: Haunted Arena, Possession Meter, Midnight Mode, Exorcism, Ouija prompt, Ghost Light, Summon by Scream, Calling Card.
- Stretch (only when core is stable): Product Graveyard, Shelf Seance, Whisper Back, Collab Matchmaker, widget, all five reel formats, Kiro Crew Ad Factory.
- Known doc conflict (unresolved): `docs/14` and `docs/19` list some upgrades/Whispers as stretch while `CLAUDE.md` section 22 lists Whispers as must-have. Follow `CLAUDE.md`.

If time is short, cut scope. Never ship a broken feature.

## Never sacrifice for a stretch feature

1. The Demo Crypt must work with no camera, no network, no AI quota.
2. Honesty: no fake functionality presented as real. Demo/seeded data carries `isDemo: true` and is labelled "demo" in the UI. Fallback/offline responses are labelled, never shown as live AI success. No invented analytics.
3. Lip-sync is claimed only if mouth shapes follow the actual speech timeline.
4. Accessibility and reduced motion (`useReducedMotion()`), mute for every sound (`useSession(s => s.muted)`).
5. Privacy: only the product crop leaves the device; shopper questions are stored anonymously.

## Definition of done (feature)

Requirements implemented against real app state; UI matches design system; loading/error/empty/permission-denied states exist; desktop and mobile verified; relevant tests actually executed and passing; no unacceptable console errors; docs updated. A mockup is not a feature. A button without an action is not a feature. A static image is not a living creature.

## Kiro evidence rule

Never claim Kiro performed work it did not perform. `.kiro/` configuration files are not evidence of use. Real evidence goes in `docs/kirojournal.md` (append-only, factual, distinguishes Kiro work from Claude Code work).
