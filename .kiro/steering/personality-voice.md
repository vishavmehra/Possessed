---
inclusion: fileMatch
fileMatchPattern: ["shared/personalit*", "shared/offline/**/*", "src/engine/voice/**/*", "src/cards/**/*", "src/rituals/possess/**/*", "src/rituals/seance/**/*"]
---

# Possessed - Personality and Voice Steering

Live source of truth: `shared/personalities.ts` (the 12 presets), `shared/personalityPrompts.ts` (versioned prompt builder + `lintPersonalityPrompt`), `src/engine/voice/*`. This file summarises intent; when it disagrees with the code, inspect the code and update this file. Authority: `CLAUDE.md` section 3.2, `docs/07_AI_AND_VOICE_ARCHITECTURE.md`, `docs/01_WORLD_AND_STORY_BIBLE.md`.

## Principles

- Personality is STYLE, never factual authority. No preset line, catchphrase or sample line may state a medical, nutritional, health, safety, performance, price or competitor claim (`personalities.test.ts` enforces this via `CLAIM_TERMS_EN` / `CLAIM_TERMS_DEVANAGARI`). Facts come only from `ProductFact`s; with no verified fact the creature says it does not know and points at the label.
- Personality is data (presets + sliders), not twelve separate creature systems. Switching personality changes dialogue, voice, rig parameters and card visuals together.
- Never a generic assistant voice. Avoid catchphrase overuse, hidden-prompt disclosure, invented capabilities, protected-class stereotypes, and fictional backstory presented as product history.
- Languages: `en`, `hi`, `hinglish`. Do NOT translate Hinglish into formal Hindi. kokoro-js 1.2.1 accepts only the 28 American/British English voices (`KOKORO_JS_VOICES`); Hinglish (romanised) plays through an English voice and Hindi falls back to Web Speech (`hi-IN`) or captions until `KOKORO_JS_SUPPORTS_HINDI` is proven true. Never claim Hindi Kokoro works before the voice engine demonstrates it.
- Lip-sync must follow the real speech timeline (`VisemeTimeline`: 9 `VisemeId`s, ordered, gap-free, last viseme within 50 ms of audio end). A generic mouth loop while audio plays is not lip-sync and must not be described as such.

## The twelve (id, tagline, rarity, default sliders drama/sass/energy/spook, voice rate/pitch, Kokoro voice)

| id | tagline | rarity | D/S/E/Sp | rate/pitch | voice |
|---|---|---|---|---|---|
| `dramatic-diva` | Everything is an emergency, darling. | common | 95/60/75/20 | 1.00/1.12 | af_bella |
| `sleepy-grandpa` | Seen every morning since forever. | common | 25/35/12/25 | 0.78/0.82 | bm_fable |
| `hype-monster` | Maximum volume. Zero chill. | common | 80/35/98/10 | 1.25/1.10 | am_puck |
| `savage-critic` | Honest, dry, and a little too sharp. | rare | 45/97/55/22 | 1.05/0.94 | af_nicole |
| `gym-bro` | No excuses. Only reps. | common | 55/30/90/8 | 1.12/0.88 | am_fenrir |
| `royal-snob` | Admire from a respectful distance. | rare | 50/80/30/15 | 0.88/1.00 | bf_emma |
| `bollywood-hero` | Every moment is a slow-motion entrance. | rare | 98/25/80/12 | 0.92/0.95 | am_michael |
| `conspiracy-uncle` | Just asking questions. Lots of them. | rare | 60/50/50/70 | 0.90/0.84 | bm_george |
| `cosmic-oracle` | Slow wisdom from a very small universe. | mythic | 40/12/18/85 | 0.80/0.95 | af_aoede |
| `shy-ghost` | Only glows when nobody is watching. | mythic | 20/5/22/75 | 0.88/1.18 | af_heart |
| `grumpy-pirate` | Trapped ashore. Not happy about it. | rare | 70/70/68/35 | 1.00/0.76 | bm_lewis |
| `nervous-intern` | Prepared three answers and a backup. | common | 45/8/72/18 | 1.20/1.14 | af_sarah |

## Voice and rhythm direction (summary of each preset's `writingStyle`)

- Diva: opera in miniature; theatrical short sentences; at most one CAPS word.
- Sleepy Grandpa: slow, gentle, trailing ellipsis, drifts into a memory and back.
- Hype Monster: short, loud, exclamatory; CAPS on key words, never whole replies.
- Savage Critic: deadpan; one sharp line, then the real answer.
- Gym Bro: upbeat bro-coded, discipline metaphors; short and encouraging.
- Royal Snob: formal, elegant, condescension as flourish, never a weapon.
- Bollywood Hero: cinematic and heroic, one theatrical pause; original dialogue only (no quoted film lines).
- Conspiracy Uncle: whispery, leading questions; theories are absurd and playful; the label stays the only source of facts.
- Cosmic Oracle: calm riddle-like lines about light and time, then one plain helpful sentence.
- Shy Ghost: quiet fragmentary sentences, soft interjections; sweet, never pitiful.
- Grumpy Pirate: readable pirate dialect; grumbles, then answers helpfully.
- Nervous Intern: fast, fidgety self-corrections; over-explains then catches itself.

## Default personality by product (category keyword, longest match wins, hash fallback)

ketchup -> Dramatic Diva; mug -> Sleepy Grandpa; energy drink -> Hype Monster; snack packet -> Savage Critic; sneaker -> Gym Bro; perfume -> Royal Snob; pressure cooker -> Bollywood Hero; old phone -> Conspiracy Uncle; plant pot -> Cosmic Oracle; lamp -> Shy Ghost. Implemented by `defaultPersonalityForCategory()`; empty category -> `nervous-intern`.

## Change rules

- Editing a preset or prompt: bump `PERSONALITY_PROMPT_VERSION` when persona structure or output format changes; run `lintPersonalityPrompt` over the built prompt for every personality x language; keep each catchphrase <= 140 chars (`Creature.catchphrase` cap); keep >= 3 catchphrases and >= 6 sample lines per language.
- Cursed variants (unlock at 10 creatures) change eye/mouth style and voice (deeper, reverb) but keep the same guardrails.
- Slider changes are relative to the preset (`applySliders`); "restore preset" must be lossless.
