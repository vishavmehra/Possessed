<div align="center">

<img src="public/favicon.svg" alt="Possessed logo: a lime ring around an open bone-white eye" width="88" height="88">

# Possessed

### Every product on Earth just got a soul.

**Scan it. Awaken it. Stitch it. Unleash it. Haunt the world with it.**

Possessed turns a photo of a real product into a living character with a face, one of twelve personalities and a voice, cut out on your own device and ready to talk. The same creature then works for the brand: it stars in MP4 reels, stands on the real packaging to answer shoppers from the label's facts, and reports back what those shoppers asked.

[![Kiroween 2026: Frankenstein](https://img.shields.io/badge/Kiroween%202026-Frankenstein-8B5CF6)](#the-problem-and-the-idea) [![Built with Kiro](https://img.shields.io/badge/built%20with-Kiro-1C1917)](#how-kiro-built-possessed) [![CI](https://github.com/vishavmehra/Possessed/actions/workflows/ci.yml/badge.svg)](https://github.com/vishavmehra/Possessed/actions/workflows/ci.yml) [![Tests: 3,432 passing](https://img.shields.io/badge/tests-3%2C432%20passing-B6FF3B)](#testing-and-quality) [![Lighthouse accessibility 100](https://img.shields.io/badge/Lighthouse%20accessibility-100-B6FF3B)](#verification) [![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflare&logoColor=white)](#architecture) [![React 19 and Three.js](https://img.shields.io/badge/React%2019-Three.js-61DAFB?logo=threedotjs&logoColor=white)](#3d-scene) [![TypeScript strict](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](tsconfig.json) [![MCP server](https://img.shields.io/badge/MCP-possessed--mcp-1C1917?logo=modelcontextprotocol&logoColor=white)](#model-context-protocol-server) [![Android app](https://img.shields.io/badge/Android-APK-3DDC84?logo=android&logoColor=white)](#downloads) [![License: MIT](https://img.shields.io/badge/license-MIT-2ea44f.svg)](LICENSE)

[**Watch**](#watch) · [**Try it**](#try-it) · [**Judge account**](#judge-account) · [**Downloads**](#downloads) · [The five rituals](#the-five-rituals) · [Architecture](#architecture) · [How Kiro built it](#how-kiro-built-possessed) · [Testing](#testing-and-quality) · [Run it locally](#run-it-locally)

<img src=".github/readme/hero.jpg" alt="The Possessed entrance: the line 'Your products are not dead. Just waiting.' beside a stone doorway with a ketchup bottle called Madame Squeez, a speech bubble and a specimen label" width="900">

</div>

## Watch

<table>
  <tr>
    <td width="50%"><a href="https://youtu.be/rMWjKbn6NWU"><img src=".github/readme/watch-demo.jpg" alt="Play the demo film on YouTube: IT'S ALIVE. Madame Squeez, the ketchup bottle, saying 'I am not being dramatic.'" width="100%"></a></td>
    <td width="50%"><a href="https://youtu.be/z3ygZE3CuI8"><img src=".github/readme/watch-walkthrough.jpg" alt="Play the full walkthrough on YouTube: FULL TOUR. Stitch, the Haunted Arena and Whispers" width="100%"></a></td>
  </tr>
  <tr>
    <td valign="top"><b>Demo film</b> (2:59). A ketchup bottle wakes up and speaks, then the five rituals, Whispers, the Haunted Arena and how Kiro built it. Every shot is the live app.</td>
    <td valign="top"><b>Full walkthrough</b> (1:30:54). Every screen end to end, the 24 architecture diagrams explained, and the Kiro steering, specs, hooks, agents and MCP server. YouTube chapters jump to each part.</td>
  </tr>
  <tr>
    <td align="center"><a href="https://youtu.be/rMWjKbn6NWU"><img src="https://img.shields.io/badge/%E2%96%B6%20Watch%20the%20demo%20film-on%20YouTube-FF0000?style=for-the-badge&logo=youtube&logoColor=white" alt="Watch the demo film on YouTube"></a><br><b>YouTube:</b> <a href="https://youtu.be/rMWjKbn6NWU">youtu.be/rMWjKbn6NWU</a></td>
    <td align="center"><a href="https://youtu.be/z3ygZE3CuI8"><img src="https://img.shields.io/badge/%E2%96%B6%20Watch%20the%20full%20walkthrough-on%20YouTube-FF0000?style=for-the-badge&logo=youtube&logoColor=white" alt="Watch the full walkthrough on YouTube"></a><br><b>YouTube:</b> <a href="https://youtu.be/z3ygZE3CuI8">youtu.be/z3ygZE3CuI8</a></td>
  </tr>
</table>

Both pictures and both buttons open YouTube. The videos have English subtitles, and the files are also in [Downloads](#downloads).

## Try it

### Links

| | |
|---|---|
| **Live app** | <https://app.possessed.workers.dev> |
| **Judge sign-in** | <https://app.possessed.workers.dev/judge> |
| **Android app** | See [Downloads](#downloads) |

The web app needs no install and runs in a current desktop or phone browser.

### Judge account

The fastest way in. The account is public on purpose, so please do not type anything personal into it.

| Username | Password |
|---|---|
| `judge` | `Kiroween-2026` |

Sign in with the judge link above, or open the account menu in the top bar and choose **Judge sign-in**. Signing in loads the **Judge's Lab** into this browser's Crypt. Everything in it was made on the live site with the real pipeline (live identify, fuse and script calls), not drawn by hand:

| In the Judge's Lab | What it shows you |
|---|---|
| **Brewford**, a ceramic mug: Sleepy Grandpa, monocle | Summon from a photo, a personality and an accessory. Brewford is also **published to the shelf**: its QR seal opens [its shopper page](https://app.possessed.workers.dev/h/kw7Eu-iwt-zIffZRzgfiWw) on any phone, the way a real shopper meets it |
| **Sole Survivor**, a high-top sneaker: Gym Bro, sunglasses | A second summoned product with a very different voice |
| **Lady Vapour**, a perfume: Royal Snob, crown | The third summon, and one parent of the fusion |
| **Flicker**, a table lamp: Shy Ghost, horns | The fourth summon |
| **Eau de Sole**, stitched from Lady Vapour and Sole Survivor | A Stitch fusion with its lineage in the Codex, and a **Fusion Birth reel already written** for it, ready to export as MP4 |
| **Hollowmere Goods**, a fictional brand | A Brand profile with tone, rules, banned words, restrictions and four verified facts. It becomes the active brand only if you have none |

A **Welcome, judge** page then lists ten things to try in order, each opening the real screen, and starts the **Judge's Path** ticket in the top bar, which stamps a ritual only when you really complete it (a summon, a personality, a fusion, a reel export, a haunt). A **JUDGE** stamp sits on the account sticker. **Remove the Judge's Lab** deletes only those creatures; anything you make yourself stays, and signing in again never duplicates them. The Crypt lives in the browser (IndexedDB), so the lab appears in the browser where you signed in. The account has a visitor's rights plus read access to the lab: it cannot unpublish the shared shelf copy.

<table>
  <tr>
    <td width="70%"><img src=".github/readme/judge-welcome.jpg" alt="The Welcome, judge page: what was loaded, buttons to continue the Judge's Path or open the Crypt, and a numbered list of ten things to try" width="100%"></td>
    <td width="30%"><img src=".github/readme/judge-crypt.jpg" alt="The Crypt at phone width after judge sign-in: 17 specimens, 5 of them the judge's, including the fused Eau de Sole" width="100%"></td>
  </tr>
</table>

### Five minutes, no account, no camera

The **Demo Crypt** holds twelve demo creatures, each marked **DEMO**. It opens with no camera, no sign-in and no AI provider call, so it works even when the quotas are spent. Each step names the section that explains what you just saw.

<img src=".github/readme/shopper-qr.png" alt="QR code that opens the demo ketchup bottle's shopper page, /h/demo_creature_sauce-boss" width="150" align="right">

1. **Crypt.** Open the Crypt, press **Lights on**, sweep the torch across the shelf and press **Wake** under Madame Squeez, the ketchup bottle. Open her in the Possession Studio.
2. **[Possess](#ii-possess).** Press **Who are you?**. A **Live** chip says a provider wrote the line, and the strip under the stage says how her mouth is timed. Pick another personality card and ask again.
3. **[Summon](#i-summon).** Open Summon, press **Try the example**, **Use this photo**, tap the bottle, then **Looks right**, **Confirm face position** and **Bring it to life**.
4. **[Stitch](#iii-stitch).** Press **Load this pair** on a suggested pair, then **Stitch them together**.
5. **[Unleash](#iv-unleash).** Press **Write the reel**, pick one of the three hooks, then **Export MP4**.
6. **[Haunt](#v-haunt).** Scan the QR code on the right with a phone. It opens the ketchup bottle's shopper page; press **Just talk** and ask about the label.
7. **[Whispers](#whispers-what-shoppers-asked) and [Arena](#haunted-arena).** Read what shoppers asked (sample data, labelled as such), then open a roast battle that phones vote in.

The entrance's **Take the two-minute possession** link turns the same route into a guided path with the Judge's Path ticket.

<table>
  <tr>
    <td width="76%"><img src=".github/readme/crypt.jpg" alt="The Crypt: two shelves of twelve demo creatures lit by the Ghost Light torch, with Madame Squeez awake" width="100%"></td>
    <td width="24%"><img src=".github/readme/phone-crypt.jpg" alt="The Crypt at phone width" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><sub>The Demo Crypt: twelve creatures, no camera needed. Move the torch to find them.</sub></td>
    <td align="center"><sub>The same Crypt at 390 x 844</sub></td>
  </tr>
</table>

> **State of the build (2026-12-03).** The site is deployed and the live AI path works: the Spirit Router reports Anthropic and Nebius configured, and identify, speak, ask, fuse and script all answered live during the screenshot run. The Android app and both videos are published as GitHub releases. [Verification](#verification) lists every claim with its evidence and its gaps.

## Downloads

Everything is attached to this repository's GitHub releases: the Android app in [v1.0.0](https://github.com/vishavmehra/Possessed/releases/tag/v1.0.0) and the two videos in [videos](https://github.com/vishavmehra/Possessed/releases/tag/videos).

| File | What it is | Size |
|---|---|---|
| [`possessed.apk`](https://github.com/vishavmehra/Possessed/releases/download/v1.0.0/possessed.apk) | The Android app: a signed Trusted Web Activity that opens the live site. The site also serves it at [`/downloads/possessed.apk`](https://app.possessed.workers.dev/downloads/possessed.apk) | 1.4 MB |
| [`possessed-demo.mp4`](https://github.com/vishavmehra/Possessed/releases/download/videos/possessed-demo.mp4) with [subtitles](https://github.com/vishavmehra/Possessed/releases/download/videos/possessed-demo.srt) | The demo film, 2:59 at 1920 x 1080 | 102 MB |
| [`possessed-walkthrough.mp4`](https://github.com/vishavmehra/Possessed/releases/download/videos/possessed-walkthrough.mp4) with [subtitles](https://github.com/vishavmehra/Possessed/releases/download/videos/possessed-walkthrough.srt) | The full walkthrough, 1:30:54 at 1920 x 1080 | 748 MB |

**Installing the APK.** Chrome may warn that the file "can be harmful"; that is the standard warning for any app downloaded outside the Play Store. Open the file and allow installs from that source. The app needs the network on first launch ([Android app](#android-app)).

## At a glance

<table>
  <tr>
    <td align="center" width="25%"><h3>5</h3>rituals, from a photo to the real package</td>
    <td align="center" width="25%"><h3>12 + 12</h3>personalities, each with a cursed twin</td>
    <td align="center" width="25%"><h3>3</h3>languages: English, Hindi, Hinglish</td>
    <td align="center" width="25%"><h3>5 x 3</h3>reel formats times hook styles, exported as MP4</td>
  </tr>
  <tr>
    <td align="center"><h3>3,432</h3>unit and property tests passing</td>
    <td align="center"><h3>92</h3>browser tests, 38 of them accessibility</td>
    <td align="center"><h3>24</h3>architecture diagrams, all below</td>
    <td align="center"><h3>104</h3>headless Kiro jobs, 12 specs, 11 MCP tools</td>
  </tr>
</table>

**What makes it different**

| | |
|---|---|
| **The photo stays home.** The product is cut out by a neural segmenter on your own device; only a 512 px crop of the product ever leaves it. [Summon](#i-summon) | **Lip-sync that tells the truth.** Nine mouth shapes timed to the voice, and the studio prints how they are timed, so a guessed mouth is never called lip-sync. [Possess](#ii-possess) |
| **The lightning waits for the data.** The fusion show is one GSAP timeline that pauses at two gates until the real fusion is computed and saved. [Stitch](#iii-stitch) | **The preview is the export.** One pure `renderFrame` function drives both, and the MP4 is encoded in the browser with WebCodecs. [Unleash](#iv-unleash) |
| **Answers with receipts.** On the real package, the creature answers shoppers only from verified facts, inside the brand's rules, and shows which facts it used. [Haunt](#v-haunt) | **Packaging that listens.** Questions shoppers choose to share become topics, information gaps and drafted label fixes. [Whispers](#whispers-what-shoppers-asked) |
| **Honest labels everywhere.** Every guess, offline answer, demo record and fictional concept says so on screen. [Honest by design](#honest-by-design) | **Kiro did the engineering.** Steering, EARS specs, headless jobs, custom agents, hooks, skills and our own MCP server, with a journal of real runs. [How Kiro built Possessed](#how-kiro-built-possessed) |

## How we used Kiro, in one minute

Kiro is how this project was engineered, not a logo on it. Every number below comes from [`.kiro/JOURNAL.md`](.kiro/JOURNAL.md), which records each Kiro job with its files, commands and real test results.

1. **Steering first.** Ten steering files in `.kiro/steering/` (product, tech, structure, design system, guardrails, personality voice, testing and more) are read at the start of every Kiro job, so every change follows the same product rules, design tokens and safety limits.
2. **Specs before code.** Twelve features have a Kiro spec in `.kiro/specs/`: EARS requirements (WHEN ... THE SYSTEM SHALL), a design and a task list. Kiro wrote four of them spec-first and then built them: the Nebius fallback provider, the Collab Matchmaker, the Shelf Séance engine and the embeddable website widget. A Kiro audit then checked all twelve task lists against code and passing tests (134 of 212 tasks proven).
3. **Headless Kiro jobs did the building.** `kiro-cli` ran **104 jobs** in non-interactive mode, each with owned file paths, a trust mode and a model, and each finishing with its own test run. Their work landed in **33 `Kiro:` commits**: engines, screens, the Graveyard, the Android app, the service worker, the five Agent Skills and more.
4. **Custom agents with owned paths.** `qa-exorcist` (testing and security, 11 jobs) and `copywriter` (2 jobs) ran real work; `animator` and `fusion-scientist` are defined with owned paths and tools.
5. **Kiro found and fixed security bugs, tests first.** A Kiro security review found 15 issues. Five fix jobs each wrote a failing test before the fix. One was proven live through our own MCP server: a forged "verified" product fact let "This tea cures migraines." through the guardrails.
6. **Our own MCP server for Kiro.** `possessed-mcp` gives Kiro 11 tools that run the real engines (fusion, scripts, guardrail claims, Whispers analytics, visemes), so Kiro can check its work against the product instead of guessing.
7. **Hooks and skills.** Nine hooks (property tests on save, personality lint, secret guard, journal drafts) and five Agent Skills (feature builder, UI, 3D and AI reviewers, release checker) encode the team's checklists for Kiro.

The full account, including what failed and what Kiro did not do, is in [How Kiro built Possessed](#how-kiro-built-possessed).

## Contents

- [Watch](#watch), [Try it](#try-it) with the [judge account](#judge-account), [Downloads](#downloads) and [At a glance](#at-a-glance)
- [How we used Kiro, in one minute](#how-we-used-kiro-in-one-minute)
- [The problem and the idea](#the-problem-and-the-idea): who it is for, and the labels that keep it honest
- [The five rituals](#the-five-rituals)
  - [I. Summon](#i-summon): a photo becomes a clean cut-out and a product identity
  - [II. Possess](#ii-possess): a face, a personality, a voice and lip-sync
  - [III. Stitch](#iii-stitch): two products fused into a third
  - [IV. Unleash](#iv-unleash): reels rendered and exported as MP4 in the browser
  - [V. Haunt](#v-haunt): the creature on the real package, answering shoppers
- [Everything around the rituals](#everything-around-the-rituals): Séance Room, Codex, Brand, Exorcism, Arena, Possession Meter, Midnight Mode, Ouija, Ghost Light, Summon by Scream, Calling Card, Graveyard, Shelf Séance, Whisper Back, widget, MCP server, Android, sound, Easter eggs
- [Architecture](#architecture): system context, Cloudflare topology, front end, Spirit Router, guardrails, data and privacy, offline, 3D, sign-in, build and deploy
- [How Kiro built Possessed](#how-kiro-built-possessed)
- [Testing and quality](#testing-and-quality), with a checklist for judges
- [Verification](#verification) and [Known limits](#known-limits)
- [Run it locally](#run-it-locally), [Environment variables](#environment-variables), [Deploy on Cloudflare](#deploy-on-cloudflare), [Project structure](#project-structure)
- [Privacy and security](#privacy-and-security) and [Licence](#licence)

## The problem and the idea

Packaging is the one marketing channel every product already owns, and the only one that never answers back. A shopper in an aisle wonders whether the sauce is vegan or what the warranty covers, the label stays silent, and the brand never learns the question was asked. Meanwhile the same brand pays again for every reel, product shot and campaign variant it posts.

Possessed makes the product its own representative. A creature built from the product photo can entertain (people talk to it, change its personality, collect its card and share its reels), and the same creature can sell and listen (it answers from the product's verified facts, inside the brand's rules, and every question a shopper chooses to share becomes a line on a dashboard).

**Why Frankenstein.** Kiroween's Frankenstein category asks for parts that were never meant to meet. Possessed stitches together on-device computer vision, a 3D creature rig, speech synthesis and lip-sync, language models, in-browser video encoding, image-tracked AR and realtime multiplayer, all in one browser app on Cloudflare Workers. In the middle of it sits a machine that literally sews two products into a third.

### Who it is for

| Who | What they get | Where |
|---|---|---|
| **Shoppers and fans** | A product with a face and a voice that they can talk to, re-cast in another personality, collect as a card and share | Possess, Codex, Calling Card, the shopper page |
| **D2C brand teams** | A steady supply of on-brand reels, packaging that answers questions within brand rules, and a list of what shoppers keep asking | Unleash, Brand, Haunt, Whispers |
| **Marketplace sellers** | Characters and promotional reels from one ordinary product photo, with no shoot and no studio | Summon, Possess, Unleash |
| **Agencies** | Many personality directions, fusion concepts and brand-safe variants per client, plus printable pitch packs | Possess, Stitch, Brand, Codex |

### Honest by design

A talking product is only useful to a brand if nothing it says is passed off as something it is not. Every generated or uncertain value in Possessed carries a label in the interface.

| Label | Where | What it tells you |
|---|---|---|
| **Guess**, **Offline guess**, **Yours**, **Measured** | Summon's specimen label | Where each identity field came from. A model's guess is never promoted to a verified fact |
| **Live** or **Offline spirit** | Every AI reply | Whether a provider wrote it or the deterministic offline spirit did. An offline answer is never shown as live |
| **Lip-sync: audio-aligned**, **Lip-sync: word-anchored**, **Mouth paced by the text, not by the audio** | Under the Possess stage | How the mouth is actually being timed for the voice in use |
| **Fictional proposal** | Stitch results and pitch packs | The fusion concept and its price band are generated, not a product or a quote |
| **DEMO** and "Nobody asked them." | Demo Crypt creatures, the Whispers sample | Bundled sample data, never mixed into live counts |
| **No voice in the file** | Unleash export | The MP4 has captions and music but no recorded voice, and the page says why |
| **NOT tracking** | Haunt's camera view | The device cannot track the label, and a camera-free page is offered |
| Fact receipts | Under each Haunt answer | Which verified facts grounded the answer and whether a guardrail rewrote it |

## The five rituals

Every screen belongs to one of five rituals, or to a room around them.

<a href=".github/readme/arch/04-five-rituals.png"><img src=".github/readme/arch/04-five-rituals.png" alt="The five rituals left to right (Summon, Possess, Stitch, Unleash, Haunt), each calling one Spirit Router route, all handing over through the Crypt in IndexedDB, with the rooms around it" width="900"></a>

Each ritual calls one route of the Spirit Router: `identify`, `speak`, `fuse`, `script` and `ask`. The rituals never pass data to each other directly. They hand over through the **Crypt**, the IndexedDB store underneath, and the creature id travels in the URL: Summon writes a product and a creature, Possess updates the creature, Stitch writes a fusion plus a new creature and product, Unleash writes a reel record, and Haunt reads the creature and, only with the shopper's consent, logs a whisper. The rooms (Codex, Séance, Whispers, Arena, Shelf, Brand, Graveyard) read the same store.

### I. Summon

**Give the product a body.** Point the camera at a product or upload a photo, tap the product, and Possessed cuts it out on your device with a neural segmenter. A vision model then names it: category, brand guess, colours, material, use, target buyer and a few facts. The result is a product record and a creature with a face anchor, saved in your browser.

<table>
  <tr>
    <td width="50%"><img src=".github/readme/summon-isolate.jpg" alt="Summon: a tapped ketchup bottle cut out by the on-device segmenter, with the mask, 12% frame coverage and extracted colours" width="100%"></td>
    <td width="50%"><img src=".github/readme/summon-identify.jpg" alt="Summon: the identity panel filled in by the live spirit, with every guessed field marked" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><sub>The cut-out is made on the device: mask, coverage, colours</sub></td>
    <td align="center"><sub>The identity comes back from the Spirit Router, every guess marked</sub></td>
  </tr>
</table>

**Test it**

1. Upload a photo of a product of your own on a plain surface (JPEG, PNG or WebP, up to 15 MB), or press **Try the example**. With the camera, **Capture** takes a short burst and keeps the sharpest frame.
2. Tap the product. Switch the taps to **Remove** and tap a part that should not be there; **Undo**, **Reset** and **Show original** let you compare. The **Method** field says whether the neural segmenter (GPU or CPU) or the colour fallback made the mask.
3. Press **Looks right**. Only now does anything leave the device: a 512 px, product-only crop. The identity fills in, and each field says whether it was measured, guessed by the live spirit or guessed offline. Edit anything that is wrong.
4. Drag the face anchor if it sits badly, press **Confirm face position**, then **Bring it to life**. The new creature opens in the Possession Studio.
5. Scrub the **Autopsy** on the specimen label: six layers from the living creature back to the raw photo, each one saying where it came from.

<a href=".github/readme/arch/07-summon-pipeline.png"><img src=".github/readme/arch/07-summon-pipeline.png" alt="Summon pipeline: capture, tap prompts, MediaPipe segmenter with a colour region-growing fallback, a Web Worker that cleans the mask, cuts the product out and places the face, then the privacy gate, the Spirit Router, the ProductIdentity schema, an editable draft and IndexedDB" width="900"></a>

Read it from the top left. A camera burst keeps the sharpest of about 30 frames; an upload is checked by its magic bytes (never its extension), decoded with the right orientation and scaled to 1,536 px. Taps go to the MediaPipe interactive segmenter, self-hosted and run on the GPU with a CPU fallback; if it cannot load, run or return a usable mask, a Lab-colour region-growing fill takes over. A Web Worker cleans the mask, cuts the product out with soft edges, picks five dominant colours and places the face at the largest circle in the upper silhouette. Only the 512 px crop on flat white crosses the privacy gate, and the answer must parse as a `ProductIdentity` before it reaches the editable draft.

<details>
<summary><b>Under the hood: files, models and rules</b></summary>

| Part | Where | Notes |
|---|---|---|
| Capture and upload | `src/engine/vision/capture.ts`, `imageMeta.ts` | Camera permission state machine, burst scoring, magic-byte check, EXIF-correct decode, 15 MB cap, 80 MP decode guard |
| Segmentation | `src/engine/vision/segment.ts`, `public/models/magic_touch.tflite`, `public/mediapipe/` | MediaPipe Interactive Segmenter, lazy-loaded once per session. One tap per call; the mask is the union of Add masks minus Remove masks |
| Fallback | `src/engine/vision/floodfill.ts` | Colour region growing from the taps, used when the neural path fails validation |
| Mask work | `src/workers/vision.worker.ts`, `src/engine/vision/mask.ts`, `anchor.ts`, `colors.ts` | Clean, cut out with a feathered edge, five dominant colours, silhouette polygon, face anchor by distance transform |
| Privacy gate | `src/engine/vision/process.ts` | The identify crop defaults to 512 px and is hard-capped at 768 px. No camera frame is ever sent |
| Identity | `POST /identify` in `worker/src/tasks.ts`, `ProductIdentity` in `shared/schemas.ts` | Live: an Anthropic Sonnet-class model, then Nebius Gemma 3 27B (vision). Model facts stay marked as model inference |
| Default personality | `shared/personalities.ts` | Keywords pick a starting card: a ketchup bottle wakes as a Dramatic Diva, a mug as a Sleepy Grandpa |
| Autopsy | `src/engine/autopsy/`, `src/rituals/summon/lib/autopsy.ts` | Six layers, each either available with its provenance or missing with a reason |

Limits on the route: 5 identify requests per address in a burst, refilling at 5 a minute, and answers are cached for 7 days by a hash of the request.

</details>

**Limits.** Segmentation needs a product that stands apart from its background; a busy shelf photo belongs in [Shelf Séance](#shelf-séance). Identity is a guess by design, and the face anchor is a heuristic you may need to drag.

### II. Possess

**Give it a soul.** The cut-out becomes a 3D creature with eyes, brows, nine mouth shapes, blinking, breathing, squash and stretch, and eyes that follow your cursor or finger. Choose one of twelve collectible personality cards, tune it, dress it, pick English, Hindi or Hinglish, and talk to it by text or by voice. It answers in character and speaks with lip-sync.

<table>
  <tr>
    <td width="76%"><img src=".github/readme/possess.jpg" alt="Possess: Madame Squeez speaking, the Dramatic Diva card selected, temperament sliders, and the lip-sync quality label" width="100%"></td>
    <td width="24%"><img src=".github/readme/phone-possess.jpg" alt="The Possession Studio at phone width" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><sub>The Possession Studio: personality deck, temperament, a live reply and its lip-sync label</sub></td>
    <td align="center"><sub>The studio on a phone</sub></td>
  </tr>
</table>

The twelve personalities are **Dramatic Diva, Sleepy Grandpa, Hype Monster, Savage Critic, Gym Bro, Royal Snob, Bollywood Hero, Conspiracy Uncle, Cosmic Oracle, Shy Ghost, Grumpy Pirate and Nervous Intern**. Each is a holographic card (five common, five rare, two mythic) with its own stats, voice, eye and mouth style, writing style and catchphrases. Each also has a **Cursed** twin that unlocks after you have made ten creatures.

**Test it**

1. Open any creature and press **Who are you?** or type a question. Watch the strip under the stage: the engine in use (**Browser voice**, **HD voice (in browser)** or **Silent engine, captions only**), the lip-sync quality, and a live **Mouth** readout of the current shape.
2. Tilt a personality card with the pointer, a finger or the phone's gyro, then select it. In **Temperament**, move **Drama**, **Sass**, **Energy** and **Spookiness** and set a catchphrase; in **Voice**, switch the language and the speed and pitch. Ask again and compare.
3. In **Face**, change the eye and mouth style; in **Accessories**, add horns, a crown, sunglasses or a monocle. The crown sits on the product's real silhouette and bobs when it talks.
4. Use **Expressions** (Happy, Angry, Surprised, Sleepy, Suspicious, Excited), or poke the creature and watch it react.
5. Optional: press **Enable HD voice** to download the Kokoro voice model into the browser (English only). The label changes to **Lip-sync: audio-aligned**.

<a href=".github/readme/arch/08-possess-character-rig.png"><img src=".github/readme/arch/08-possess-character-rig.png" alt="Character rig: build-once band (texture, alpha mask, rig mesh, SDF face, accessories), per-frame band (drivers, deterministic animator, CreatureView) and the five-channel character state" width="900"></a>

The top band runs once per creature: the cut-out becomes the body texture, its alpha becomes a mask, and the mask becomes a light grid mesh of a couple of hundred triangles with the base row pinned. Eyes, brows and the nine-shape mouth are signed distance fields, so they stay crisp at any size, and accessories sit on the real silhouette. The middle band runs every frame: pointer, pokes, emotion, sleep, Midnight and the voice clock drive a deterministic animator whose blinks and sway are seeded by the creature id, so the same time and inputs always give the same pose. One `CreatureView` turns that pose into pixels for the studio, the reel renderer and the AR plane alike.

<a href=".github/readme/arch/09-voice-and-lipsync.png"><img src=".github/readme/arch/09-voice-and-lipsync.png" alt="Voice and lip-sync: createSpeech chooses Kokoro HD, Web Speech or the silent engine; Kokoro audio is measured for speech windows, Web Speech is paced and re-timed from word boundaries; every engine returns a VoiceHandle with a sync-quality label" width="900"></a>

`createSpeech` picks the engine in a fixed order: silent when muted, then Kokoro HD (only if you opted in, the browser can run it and the language is English), then the browser's Web Speech voice, which also speaks Hindi and Hinglish, then silent. Kokoro returns audio per sentence, so the mouth shapes are laid into the measured speech windows and opened by the audio's loudness. Web Speech gives no audio to inspect, so its mouth timeline is paced by a calibrated speaking rate and re-timed from word-boundary events when the voice sends them. Every engine returns the same handle with a clock, the current mouth shape and an honest sync-quality label, and the studio prints that label.

<a href=".github/readme/arch/10-personality-system.png"><img src=".github/readme/arch/10-personality-system.png" alt="Personality system: twelve presets with rarity, each facet feeding a consumer (prompts, voice configuration, motion, holographic card), cursed twins locked until ten creatures, a secret thirteenth card and the fusion blend" width="900"></a>

Each preset is one record, and each facet has a consumer. The writing style (rules and catchphrases in English, Hindi and Hinglish) becomes the prompt for `speak` and `ask`; the four sliders plus voice and animation numbers become the voice configuration and the motion, so Energy changes speaking rate, blink rate and how much the creature moves; the card look drives the holographic card. The deck keeps the cursed twins locked until ten creatures, though a sealed preview is always allowed. A secret thirteenth card exists with no voice and no prompt and can never be assigned, and the fusion blend mixes two presets when Stitch makes a hybrid.

<details>
<summary><b>Under the hood: files, models and rules</b></summary>

| Part | Where | Notes |
|---|---|---|
| Rig mesh and pose | `src/engine/rig/`, `src/engine/contracts.ts` | Nine visemes: `rest`, `closed`, `open`, `wide`, `round`, `narrow`, `teeth`, `smile`, `frown`. Five state channels: wakefulness, expression, mouth, reaction, cursed |
| Rendering | `src/engine/creature/` (`CreatureView.ts`, `faceMaterial.ts`, `accessories.ts`) | One shared deforming mesh; accessories have secondary motion that is a pure function of the pose |
| Voice engines | `src/engine/voice/` (`webspeech.ts`, `kokoro.ts`, `silent.ts`, `handle.ts`), `src/workers/kokoro.worker.ts` | Kokoro-82M through `kokoro-js` in a worker, WebGPU (fp16) when available, otherwise WebAssembly (q8) |
| Personalities | `shared/personalities.ts`, `shared/personalityPrompts.ts`, `src/cards/` | Prompt lint and property tests check every preset yields a valid voice configuration |
| Replies | `POST /speak` | Live: an Anthropic Haiku-class model, then Nebius Qwen3 30B. 20-request burst per address, cached 10 minutes |
| Speech input | Web Speech recognition in the browser | Optional; typing always works |

The visemes are rule-based (letters to mouth shapes), not phoneme recognition, and the studio never calls the paced mode lip-sync.

</details>

**Limits.** The HD voice is English only and downloads about 92 MB on first use (163 MB for the 16-bit WebGPU build); Hindi and Hinglish use the browser voice, which needs a `hi-IN` voice installed. With the browser voice, lip-sync is word-anchored at best.

### III. Stitch

**Create something that should not exist.** Put two creatures on the operating table and pull the lever. Lightning strikes, the two cut-outs are cut along a seam and sewn together, and a new creature wakes with a name, a one-line pitch, three features, a target buyer, an indicative price band, a packaging tagline and a blended personality. A sneaker and a perfume bottle became Spritz Hopper: "No excuses. Only elegance, from a respectful distance."

<table>
  <tr>
    <td width="50%"><img src=".github/readme/stitch-lightning.jpg" alt="Stitch: lightning over the operating table as a sneaker and a perfume bottle are fused" width="100%"></td>
    <td width="50%"><img src=".github/readme/stitch-result.jpg" alt="Stitch: the fused creature Spritz Hopper with a concept card labelled fictional proposal" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><sub>The lightning beat, timed to the real fusion</sub></td>
    <td align="center"><sub>The newborn and its concept, labelled a fictional proposal</sub></td>
  </tr>
</table>

**Test it**

1. Open Stitch. **Suggested pairs** shows three pairs chosen by fixed rules (use-case complement, shared buyer words, colour harmony, material contrast, personality chemistry), labelled "Suggested by Possessed rules". Press **Load this pair**, or drag two creatures onto the table.
2. Press **Stitch them together** and watch the sequence: lightning, the seam sewing itself shut, the newborn waking. Try the same creature in both slots: the pair check refuses it.
3. Read the concept card. It is stamped **Fictional proposal**, and the price band is labelled as generated, not a quote. Both parents are unchanged in the Crypt.
4. Open the newborn in the Possession Studio: it has its own blended personality. In Unleash it unlocks the **Fusion Birth** reel.

<a href=".github/readme/arch/11-stitch-fusion.png"><img src=".github/readme/arch/11-stitch-fusion.png" alt="Stitch fusion: a data lane (pair check, fuse route, cut plan validation, geometry merge, personality blend, Zod checks, persistFusion with rollback) and a show lane (one GSAP timeline with two gates waiting for the data)" width="900"></a>

Two lanes run side by side. In the data lane, the fuse route invents the concept, but the model only hints which half comes from which parent: code builds the cut plan with a seeded wavy seam, validates it, and replaces a bad plan with a deterministic default split. The geometry merge cuts both cut-outs, joins them, traces one outline and places the face; the new Fusion, Creature and Product records are checked with Zod, and `persistFusion` saves them or rolls everything back. In the show lane, one GSAP timeline plays the pre-roll, waits at gate A for the real result, strikes and sews, waits at gate B for the save, then wakes the newborn, so the lightning never runs ahead of the data.

<details>
<summary><b>Under the hood: files, models and rules</b></summary>

| Part | Where | Notes |
|---|---|---|
| Cut plan and seam | `src/engine/fusion/cutPlan.ts`, `seams.ts` | Seeded seam; property tests assert closed, non-empty, in-range, clockwise polygons for any mask |
| Merge and outline | `src/engine/fusion/compose.ts`, `outline.ts`, `geometry.ts` | A 2D composite along the validated seam |
| Save | `src/engine/fusion/persist.ts`, `runFusion.ts` | All records or none; the parents are never modified |
| Show | `src/rituals/stitch/timeline.ts`, `TableScene.tsx` | GSAP timeline with two data gates; a flat table without WebGL |
| Matchmaker | `shared/matchmaker/` | Deterministic scoring and template reasons, no model |
| Personality blend | `shared/personalityBlend.ts` | Maps the hybrid onto one of the twelve rig and voice presets |
| Concept | `POST /fuse` | Live: an Anthropic Sonnet-class model, then Nebius Gemma 3 27B. The offline spirit writes seeded concepts when no provider answers |

</details>

**Limits.** The fused body is a 2D cut-out composite along the seam, not a merged 3D mesh. The concept is generated text and is labelled fictional everywhere it appears.

### IV. Unleash

**Turn creatures into marketing content.** Choose a creature, a format and a hook, and Possessed writes a short vertical reel, previews it with the creature acting and captions on screen, and exports an MP4 in your browser. A brand kit adds the logo, colour and end card, and a finished reel can be shared at a public link.

<p align="center"><img src=".github/readme/unleash.jpg" alt="Unleash: a 9:16 reel preview, three hook choices side by side, and the Export MP4 button" width="900"></p>

Five formats: **Roast Battle**, **Product Confession**, **Launch Teaser**, **Fusion Birth** (needs a creature made by Stitch) and **Customer Q&A** (opens from a real shopper question in Whispers). Every script comes in three hook styles, **Question**, **Shock** and **Joke**, shown side by side before anything renders.

**Test it**

1. Open Unleash, pick a creature and a format. Type a brief, or watch the Ouija planchette drift over the board while you type (the text field stays a normal, accessible field).
2. Press **Write the reel**, read the three hooks and pick one. The preview plays with captions, motion and music.
3. Press **Export MP4** (1080 x 1920 or 720 x 1280). The progress shows each stage; the file downloads when it is done. Next to Export, the voice status says whether the creature's lines are in the file, and **No voice in the file** says why when they are not.
4. Optional: submit the reel for brand review (approve, reject or request a revision), or **Share publicly** to get a page at `/r/<id>`.

<a href=".github/readme/arch/12-unleash-reels.png"><img src=".github/readme/arch/12-unleash-reels.png" alt="Unleash: format and hook choice, three validated scripts, optional recorded voice, one ReelPlan, the pure renderFrame function shared by preview and exporter, WebCodecs and Mediabunny MP4 encoding, verification and sharing to R2" width="900"></a>

The script route returns three scripts, one per hook, each validated against `ReelScript`. When the Kokoro voice is available each line is recorded; otherwise the reel keeps captions only and says so. Everything folds into one `ReelPlan`: scenes, caption word timings, mouth timelines, a hook card and a brand end card. The wide box is the key idea: `renderFrame` is a pure function of time and plan that both the live preview and the exporter call, so what you watch is what you export. The exporter mixes voice, music and effects, encodes with WebCodecs and Mediabunny, reads the MP4 back to verify it, and sharing uploads only that file to R2 behind an unguessable link.

<details>
<summary><b>Under the hood: files, models and rules</b></summary>

| Part | Where | Notes |
|---|---|---|
| Renderer | `src/engine/reel/renderer.ts`, `plan.ts`, `timing.ts`, `captions.ts`, `transitions.ts` | Frames on a fixed grid `t = k x 1000 / fps` at 30 fps; a 22.6 s reel is 678 frames |
| Export | `src/engine/reel/export.ts`, `useReelExport.ts` | WebCodecs H.264 with AAC audio through Mediabunny, about 8 Mb/s at 1080 x 1920, then a read-back check |
| Sound | `src/engine/reel/musicBed.ts`, `audio.ts`, `src/engine/voice/renderToBuffer.ts` | Music and effects are synthesised, no samples; recorded lines duck the music |
| Brand kit | `src/engine/reel/brandKit.ts` | Logo, primary and secondary colour, end card |
| Review | `src/rituals/unleash/review.ts` | Draft, pending review, approved, rejected or revision requested; a rejected file is never shared |
| Reels that learn | `shared/reelsLearn/`, `src/rituals/unleash/learn.ts` | Thompson sampling over the 15 format and hook pairs, measured in clicks, not sales; it ranks nothing until a pair has 100 impressions |
| Scripts | `POST /script` | Live: an Anthropic Sonnet-class model, then Nebius Gemma 3 27B |
| Sharing | `worker/src/reels/` | Only the MP4 goes to R2; the link id is unguessable |

</details>

**Limits.** The browser voice cannot be recorded, so a file only carries the creature's voice when the English-only HD voice is on. Export was checked in Chrome and Edge; Firefox, Safari and phones were not tested.

### V. Haunt

**Bring the creature back to reality.** Print a QR seal or a full haunted label for the real package. A shopper scans it with a phone: the creature can stand on the label in AR, or just talk. It answers only from the product's verified facts, inside the brand's rules, with receipts. The questions shoppers choose to share flow to the brand's Whispers dashboard.

<table>
  <tr>
    <td width="76%"><img src=".github/readme/haunt.jpg" alt="Haunt: the QR seal for the package and the shopper preview with Show me on the package and Just talk" width="100%"></td>
    <td width="24%"><img src=".github/readme/phone-shopper.jpg" alt="The shopper page on a phone after asking the creature a question" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><sub>The owner's view: the seal for the package and a preview of the shopper page</sub></td>
    <td align="center"><sub>A shopper asking on a phone</sub></td>
  </tr>
</table>

**Test it**

1. On a phone, scan the QR code in [Five minutes](#five-minutes-no-account-no-camera) (or one from the Judge's Lab). The shopper page opens with the creature asleep.
2. Press **Just talk** and ask about the label. Under each answer, the fact receipt lists the verified facts that grounded it. Ask something the label cannot support, such as whether it cures a headache: the reply hedges instead of making the claim.
3. Press **Show me on the package** and point the camera at the printed label. The camera is requested only now; if the device cannot track, a **NOT tracking** badge appears and the talking page stays available. On a laptop webcam, a mirrored preview and a guide tell you to show the label, bring it closer or tilt it out of the glare.
4. As the owner, open Haunt for one of your creatures: print the seal, or download the A6 or US 4 x 6 **Haunted Label Kit** with its tracking band. Press **Publish to the shelf** so the QR opens on other phones, and **Unpublish** to take it down.
5. Ask a second question on the same phone later: **Whisper Back** remembers your last question on that device only.

<a href=".github/readme/arch/13-haunt-ar.png"><img src=".github/readme/arch/13-haunt-ar.png" alt="Haunt AR: label kit and in-browser MindAR target compiler on the owner's device; camera session, image tracker, smoothed pose and anchored creature on the shopper's phone; the ask route, guardrails, captions, speech and consented Whispers logging" width="900"></a>

On the owner's device, the label kit lays out a printable label (cut-out, name, up to three facts, the QR and a texture band that gives the tracker something to lock onto), and MindAR compiles a tracking target in the browser that is kept in IndexedDB; photos never leave the device. On the shopper's phone, the camera session opens the rear camera, handles every permission case and feeds the image tracker. The pose is smoothed and applied to an anchor on the label, and the creature is a child of that anchor, so it moves with the box; if the label is lost, the creature freezes, dissolves and the search resumes. A question goes through `/ask`, is re-checked by the guardrails, becomes a caption and lip-synced speech, and is logged to Whispers only with consent.

<a href=".github/readme/arch/18-shelf-publishing.png"><img src=".github/readme/arch/18-shelf-publishing.png" alt="Shelf publishing: the owner ticks facts and publishes; the Worker validates, mints a 128-bit id and a delete token stored only as a hash, and writes a snapshot and picture to R2; a shopper's phone fetches them and builds the creature in memory; unpublishing deletes both" width="900"></a>

A creature made on one phone opens on another only after its owner publishes it. Only a small PNG or WebP of the cut-out and the facts the owner ticked leave the device. The Worker checks rate, size, schema and image header, refuses demo products, mints a public id with 128 random bits and a delete token that is returned once and stored only as a SHA-256 hash. A shopper's phone that scans `/h/<id>` fetches the snapshot, builds the creature in memory and stores nothing; unpublishing compares hashes in constant time and deletes the snapshot, then the picture.

#### Whispers: what shoppers asked

<p align="center"><img src=".github/readme/whispers.jpg" alt="Whispers: the headline '6 shoppers asked if this product is vegan or vegetarian' marked as demo data, with topics and a live wall" width="900"></p>

Whispers turns the questions shoppers chose to share into business insight: frequently asked questions, information gaps (a topic no verified fact answers), topic clusters and suggested label, product-page and marketing fixes, each with its evidence and a confidence. **Draft the fix** writes label copy with a "needs a verified fact" placeholder instead of inventing one, and can hand a gap to Unleash as a Customer Q&A reel brief. Until real shoppers share questions, the page shows 135 hand-written sample questions and says "Nobody asked them."

**Test it:** open Whispers, read the demo headline and the topic bars, press **Draft the fix** on a gap, and export the topics or questions as CSV. For a Demo Crypt product, the **Live** wall shows questions arriving from real shopper pages.

<a href=".github/readme/arch/16-whispers.png"><img src=".github/readme/arch/16-whispers.png" alt="Whispers: consented logging, scrubbing in the browser and the Worker, KV storage with retention and a memory fallback, token-gated reads, deterministic insights and fix drafts" width="900"></a>

A question is logged only if the shopper chose to share it, and never from an owner's preview. It is scrubbed twice, in the browser and again in the Worker (emails, phones, links, handles, numbers, names and addresses become placeholders), and the Worker drops any answer because it cannot vouch that the creature said it. Records live in KV with a newest-fifty index per product and a 90-day retention, falling back to a bounded memory store if KV fails. Reads are public only for the twelve Demo Crypt products; every other product needs a bearer token.

<details>
<summary><b>Under the hood: files, models and rules</b></summary>

| Part | Where | Notes |
|---|---|---|
| AR | `src/engine/ar/`, `public/mindar/` | MindAR image tracking (vendored) with Three.js; mirrored-preview pose helpers and a guide state machine for desktop webcams |
| Label kits | `src/engine/ar/labelKit.ts`, `renderLabel.ts`, `public/assets/labels/` | Printable A6 and US 4 x 6 labels; ready-made kits for three demo products |
| Shopper page | `src/rituals/haunt/ShopperExperience.tsx`, `TalkPanel.tsx`, `useAsk.ts` | Camera only after a button press; haptics on supported phones |
| Answers | `POST /ask`, `shared/receipts/` | Live: an Anthropic Haiku-class model, then Nebius Qwen3 30B. The strictest rate limit of any route (12-request burst, then one every 5 s per address) |
| Publishing | `worker/src/publish/`, `src/rituals/haunt/PublishPanel.tsx` | R2 under `c/v1/`; the delete token stays on the owner's device |
| Whispers | `shared/whispers/` (`scrub.ts`, `topics.ts`, `insights.ts`, `fix.ts`, `csv.ts`, `whisperBack.ts`), `worker/src/whispers.ts` | Retention set by `WHISPER_RETENTION_DAYS` (90 by default) |

</details>

**Limits.** Tracking works best on a flat, well-lit label; curved and glossy bottles are harder for any image tracker. Whispers holds sample data until real shoppers share questions.

## Everything around the rituals

Everything below exists in the app or in this repository today. The rooms sit in the top bar (in the **More** sheet on a phone), and each entry says how to reach it.

### Séance Room

Up to four creatures sit at one table and argue, roast and flirt in character while you hold the candle. You can speak to the table or to one creature, set a topic, switch the speaking order between personality order and seating order, mute the voices, and copy or save the transcript as a `.txt` file. Roasts only ever target the creatures, never real people.

**Try it:** open **Séance**, seat at least two creatures with **Seat a creature**, then say something to the table.

<p align="center"><img src=".github/readme/seance.jpg" alt="Séance Room: Madame Squeez speaking at a table with Crispin Cruel and Raj Seeti, a transcript on the right" width="800"></p>

### Creature Codex

The archive of every creature: a collectible card with its name, product type, personality, stats, creation date, parent products for fusions and cursed status. From a creature's page you can press a **pitch pack** (a one-page A4 PNG that prints only verified facts and stamps fusion content "FICTIONAL PROPOSAL"), make a **Calling card** and run the **Exorcism**.

**Try it:** open **Codex**, choose a creature, press **Press a pitch pack** and download the PNG.

### Brand Possession

A brand profile holds the brand name, tone, rules, banned words, product facts, restrictions, logo, colours, end card and whether reels need approval. The guardrails apply it to every line any creature says, and Unleash draws its logo and colours into reels. The preview runs eight risky lines (price, medical, diet, safety, competitor, award, puffery and eco claims) through the real checker against your draft, and shows the ones that still get through; with no brand rules, "Way better than the big brand." is one of them, and one tap bans its phrase.

**Try it:** open **Brand**, add a banned word and a product fact, and watch the preview's verdicts change.

### Exorcism

Deleting a creature is a ritual: a salt circle is drawn, the creature pleads for its life, it dissolves into particles, and a five-second resurrection window offers **Undo**. Closing the tab during the window keeps the creature, so a deletion is never half done.

**Try it:** in the Codex, choose one of your own creatures, press **Exorcise**, then undo within five seconds.

### Haunted Arena

A roast battle that phones in the room vote in. The host picks two creatures and opens a room; a ticket shows a room code and a QR code. Phones join, vote each round, and the creatures' moods follow the vote share live. The host can **Strike Midnight**, which turns the host screen and every connected phone cursed at the same moment for about a second.

**Try it:** open **Arena**, pick two creatures, press **Open the arena**, scan the ticket with one or two phones, then **Start round** and vote.

<table>
  <tr>
    <td width="76%"><img src=".github/readme/arena.jpg" alt="Haunted Arena: two creatures facing off with a room code, QR ticket and live vote bar" width="100%"></td>
    <td width="24%"><img src=".github/readme/phone-arena.jpg" alt="The Arena voting page on a phone" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><sub>The host screen: room code, QR ticket, live votes</sub></td>
    <td align="center"><sub>A phone voting</sub></td>
  </tr>
</table>

<a href=".github/readme/arch/17-haunted-arena.png"><img src=".github/readme/arch/17-haunted-arena.png" alt="Haunted Arena: host opens a room, the Worker mints a code and a Durable Object per room, phones join over WebSockets, one vote per device per round with salted hashes and caps, tallies broadcast at most five times a second" width="900"></a>

The Worker picks a five-character room code and hands it to a Durable Object named by that code, which stores the host token only as a hash. Phones join over a WebSocket; the Durable Object holds the state and the sockets and delegates every rule to the room engine in `shared/arena`, the same engine the local mode runs over BroadcastChannel. The first vote from a device stands for the round, repeats are rejected, device ids are stored as salted hashes, and there are caps per network address (32 votes per round, 32 sockets), per round and per room. The tally goes out at most five times a second, and one vote means one phone, not one person.

### Possession Meter and Midnight Mode

The **Possession Meter** in the top bar fills as you use the app and never goes down within a session. At 50 the creature interrupts you, at 80 it tries to escape the stage, and at 100 the screen shakes and a ghost cursor drifts toward the meter. **Midnight Mode** turns the whole app cursed: a blood-red palette, a blood grade over the 3D scenes, the cursed look on every creature, and deeper, reverberant sound.

**Try it:** keep summoning, chatting and poking until the meter crosses 50; toggle **Midnight Mode** in the session controls at any time of day.

<a href=".github/readme/arch/21-possession-meter-and-midnight.png"><img src=".github/readme/arch/21-possession-meter-and-midnight.png" alt="Possession Meter: twelve weighted interactions, a value capped at 100 that only rises, thresholds at 50, 80 and 100 that fire once, reduced-motion handling; Midnight Mode: a manual toggle, a clock suggestion, and four systems that follow one page attribute" width="900"></a>

Twelve kinds of interaction feed the meter with fixed weights (a summon is worth 10, a poke 1), capped at 100. Each threshold fires exactly once, even after a reload, because the state is rebuilt from the value kept in session storage, and a property test throws 300 random sequences at it to prove it. Your real pointer is never moved, and with reduced motion on, the shake and the cursor pull are replaced by a still red flash. Midnight Mode is one attribute on the page that four systems follow (the palette, a blood grade over every 3D scene, the cursed creature look and the sound); the manual toggle always wins, and the clock only suggests it between midnight and 4 a.m.

### Ouija prompt, Ghost Light and the ghost cursor

In Unleash, a planchette glides across a Ouija board, letter by letter, as you type a marketing brief; the real text field underneath stays fully accessible. In the Crypt, the **Ghost Light** is a torch that reveals sleeping creatures where you point (drag a finger on a phone, or use the arrow keys). Across the app, a ghost cursor trails ectoplasm behind your pointer.

**Try it:** type a brief in Unleash; sweep the torch in the Crypt.

### Summon by Scream

On Summon, you can start the ritual by clapping or shouting instead of pressing the button. The microphone is requested only when you choose this, the audio is analysed in memory and never recorded or uploaded, listening stops after 20 seconds or when the tab is hidden, and the ordinary button is always there.

**Try it:** on Summon, use the scream control, allow the microphone, and clap.

### Haunted Calling Card

A shareable collectible PNG of a creature, in a 4:5 feed size or a 9:16 story size, with its art, personality, stats, catchphrase and a QR code to its shopper page (the QR opens on other phones once the creature is published, and always for demo creatures). It is drawn on your device; no network request is made.

**Try it:** in the Codex, open a creature, press **Calling card**, then **Download PNG** or share it from a phone.

### Product Graveyard

Eight discontinued products rest as ghosts in a moonlit graveyard. Choose a grave and its ghost rises and tells its history line by line in its own voice. Every product here is invented, and every stone says **Fictional**.

**Try it:** open **Graveyard** and press **Raise a ghost**.

### Shelf Séance

One photo of a shelf, and up to four products wake together and start talking. Tap the products, or let Possessed search the whole shelf; each product's cut-out crop is named the same way as in Summon, and the photo itself stays on the device.

**Try it:** open **Shelf**, press **Use the demo shelf** (four Demo Crypt cut-outs on a plain wall), then **Search the whole shelf**.

### Whisper Back

A returning shopper's last question is remembered on their own device only, so the creature can pick up where they left off. Nothing identifies the shopper, and nothing is sent to the brand for this.

**Try it:** on a shopper page, ask a question, reload the page and ask again.

### Website widget

One script tag puts a small creature bubble on a brand's own product page; pressing it opens that creature's shopper page in a sandboxed iframe. The widget waits for browser idle, renders in a Shadow DOM that host CSS cannot restyle, sets no cookies, opens its iframe only when the shopper presses the bubble, and is about 9.4 KB. The site serves it at `/widget/possessed-widget.js`, and `/h/*` is the one route allowed in a frame.

**Try it:** open `widget/example.html` in this repository; setup and attributes are in [`widget/README.md`](widget/README.md).

### Model Context Protocol server

[`mcp/`](mcp) is `possessed-mcp`, a stdio MCP server over the real engines, registered for Kiro in [`.kiro/settings/mcp.json`](.kiro/settings/mcp.json). Eight of its 11 tools are offline, read-only and deterministic (`list_creatures`, `creature_config`, `run_fusion`, `write_script`, `check_claims`, `list_whispers`, `whisper_insights`, `viseme_timeline`). Three drive a headless browser against a running dev server to screenshot and inspect the live creature stage (`render_creature`, `inspect_scene`, `get_golden_frame`).

**Try it:** `cd mcp && npm install && npm run smoke` calls every tool through the MCP SDK client. Start `npm run dev` first, or the three browser tools are skipped (and reported as skipped, not passed).

### Android app

<table>
<tr>
<td>

A signed Trusted Web Activity (package `dev.workers.possessed.app`, built with Bubblewrap) that opens the live site. It is a thin wrapper: it needs the network on first launch, and after that the service worker serves the shell and the Demo Crypt offline. The same site is also an installable web app on any platform, with a manifest and an offline service worker that never touches `/api/`.

**Try it:** install the APK from [Links](#links) on an Android phone, or use the browser's **Install** option on the live site.

</td>
<td width="200"><img src=".github/readme/phone-entrance.jpg" alt="The Possessed entrance at phone width" width="200"></td>
</tr>
</table>

### Sound, volume and haptics

Every sound in Possessed is synthesised in the browser: effects, ambience and the reel music beds. Nothing plays before your first tap, a **Mute** control and a **Volume** slider sit in the session controls, ambience ducks while a creature speaks, and a hidden tab suspends the audio. On supported phones, the shopper page and the Arena add short haptic buzzes that respect mute and reduced motion. **Reduce motion** sits next to Mute and Midnight Mode.

### Easter eggs

There are two hidden key sequences on desktop, and neither works while you are typing. One of them involves saying "boo". The other is older than most of the judges' phones, and it turns over a card that is not one of the twelve.

## Architecture

Possessed is one React app in the browser plus two Cloudflare Workers. Everything you make stays in the browser unless you publish it; the only place AI keys exist is the Spirit Router Worker.

### System context

<a href=".github/readme/arch/01-system-context.png"><img src=".github/readme/arch/01-system-context.png" alt="System context: shoppers and brand owners using one React app (browser, installed web app or Android wrapper), the site Worker, the Spirit Worker, AI providers, the offline spirit, optional Google sign-in and Hugging Face for the opt-in voice" width="900"></a>

Two kinds of people use one React app: a shopper who scans the QR code on a package, and a brand owner who builds creatures, reels and labels. It runs in a phone or desktop browser, as an installed web app, or inside the Android app, which loads the live site. Every request lands on the site Worker `app`, which serves the build and forwards `/api/*` to the Spirit Worker, the only door to cloud AI. Google sign-in is optional, and Hugging Face is contacted only if you opt in to the HD voice.

### Deployment on Cloudflare

<a href=".github/readme/arch/02-cloudflare-topology.png"><img src=".github/readme/arch/02-cloudflare-topology.png" alt="Cloudflare topology: site Worker app with assets and the SPIRIT service binding, Spirit Worker possessed-spirit with its variables and secrets, and the D1, KV, R2 and Durable Object bindings" width="900"></a>

Two Workers share one origin, which keeps the sign-in cookie first-party. The site Worker (`wrangler.jsonc`) serves `dist/` with single-page fallback, and only `/api/*` runs its script, which strips the prefix and calls the `SPIRIT` service binding. The Spirit Worker (`worker/wrangler.toml`) holds plain variables (production flag, app origin, a daily budget of 1,500 provider calls) and the secrets. Its four bindings: `SPIRIT_DB` (D1: users and sessions), `SPIRIT_KV` (answer cache, rate-limit buckets, whispers, reel counters), `REELS` (R2: shared reels and published creatures) and `ARENA_ROOM` (one Durable Object per Arena room).

### Front end

<a href=".github/readme/arch/03-frontend-architecture.png"><img src=".github/readme/arch/03-frontend-architecture.png" alt="Front end: main.tsx and the lazy router, AppShell, the ritual and room pages, Zustand stores, engine folders, services, Dexie and IndexedDB, two Web Workers, self-hosted runtimes and the shared folder" width="900"></a>

`main.tsx` mounts the router, and every page is lazy-loaded into its own chunk. `AppShell` draws the ritual rail and the heads-up display with the Possession Meter, unlocks sound, and loads the Crypt. Screens lean on Zustand stores (`src/state`), the engine folders (`src/engine`) and services, mainly `spirit.ts`, which sends validated requests to `/api` and falls back to the in-browser offline spirit when the router cannot answer. Two Web Workers keep heavy work off the main thread, and `shared/` gives the app and the Worker one set of schemas, personalities, guardrails and room logic.

### Spirit Router

The Spirit Router (`worker/src/`) is the only place provider keys live. Live requests go to **Anthropic first** (a Sonnet-class model for identify, fuse and script, a Haiku-class model for speak and ask), then to **Nebius** (Gemma 3 27B, which accepts images, and Qwen3 30B, text only), and when both fail, run out of quota or the daily budget is spent, to the **labelled offline spirit**. Gemini is supported by the same code and goes first for identify, speak and ask whenever a key is set; no Gemini key is set on the live site. Model ids live in [`worker/src/config.ts`](worker/src/config.ts) and can be overridden per task.

<a href=".github/readme/arch/14-spirit-router.png"><img src=".github/readme/arch/14-spirit-router.png" alt="Spirit Router pipeline: rate limit by salted address hash, validation and fact downgrade, SHA-256 cache, daily budgets, provider chain, Zod with one repair, guardrails, cache write and meta, offline spirit fallback" width="900"></a>

The request is rate-limited per address using a salted hash, never the raw IP, then validated: size caps, a Zod schema, image checks for identify, and any facts the caller sent are downgraded to unverified. The cache key is a SHA-256 of the canonical request, and a cache hit is re-validated before it is returned. On a miss, each real provider call spends from a daily budget (100 per address, 1,500 in total); the output must pass Zod with exactly one repair attempt, then the guardrails run and the response carries `meta` with the mode, provider, model, latency, attempts and any fallback reason. If anything fails or the budget is spent, the offline spirit answers with `x-spirit-mode: offline`, and the UI labels it.

<details>
<summary><b>Routes and default provider order</b></summary>

| Route | Purpose | Default order (providers without a key are skipped) |
|---|---|---|
| `POST /identify` | Name and describe a product from a crop | Gemini flash, Anthropic Sonnet-class, Nebius Gemma 3 27B |
| `POST /speak` | One in-character line | Gemini lite, Gemini flash, Anthropic Haiku-class, Nebius Qwen3 30B |
| `POST /ask` | Answer a shopper from verified facts | Gemini lite, Anthropic Haiku-class, Nebius Qwen3 30B |
| `POST /fuse` | Fusion concept and cut-plan hint | Anthropic Sonnet-class, Gemini flash, Nebius Gemma 3 27B |
| `POST /script` | Reel script with three hooks | Anthropic Sonnet-class, Gemini flash, Nebius Gemma 3 27B |
| `POST`, `GET /whispers` | Store and read shopper questions | No model |
| `GET /health` | Booleans for configured providers, storage kinds, prompt versions | No model, never a key |
| `/arena/*`, `/auth/*`, `/reels/*`, `/publish/*` | Arena rooms, optional sign-in, shared reels, published creatures | No model |

Prompts are versioned (`/health` lists them), and product, creature and brand text enters a prompt only inside `<untrusted_data>` fences. Per-route token buckets: identify 5, speak 20, ask 12, fuse 6 and script 6 requests in a burst per address. A burst over the limit gets a `429` with `Retry-After`; running out of provider quota never does, because the offline spirit answers instead.

</details>

### Guardrails and brand safety

<a href=".github/readme/arch/15-guardrails.png"><img src=".github/readme/arch/15-guardrails.png" alt="Guardrails: one shared deterministic module used by the Worker and the browser, sentence-level checks for brand rules and claim rules, fact verification, neutral hedges, property tests and written limits" width="900"></a>

No model decides what a creature may say. One shared module ([`shared/guardrails`](shared/guardrails)) runs in the Worker, cleaning user text before it enters a prompt and checking every live and offline reply, and again in the browser before an answer is shown or spoken. `checkText` judges each sentence alone: brand rules first (banned words, even spaced out or spelled with look-alike or accented letters, and the brand's restrictions), then twelve families of unsupported claim: medical, health, nutrition, safety, price, competitor, eco, awards, guarantee, performance, origin and puffery. A verified fact can support a claim, but a fact sent in a request is downgraded to unverified, so a request cannot vouch for itself; a flagged sentence becomes a neutral hedge whose output is always safe to check again, which fast-check property tests prove. The limit is written on the diagram: this is pattern matching, not understanding.

### Data and privacy map

<a href=".github/readme/arch/19-data-and-privacy-map.png"><img src=".github/readme/arch/19-data-and-privacy-map.png" alt="Data and privacy map: what stays on the device (frames, Crypt, microphone level, settings) and each condition under which data leaves (product crop, prompt text, scrubbed shopper question, published creature, shared reel, Arena vote, optional sign-in)" width="900"></a>

The top band is what never leaves the device: camera frames and photos, the Crypt, the microphone level (analysed in memory, never recorded) and a few settings. Speech input is the one asterisk: in Chrome and Edge the browser vendor's recogniser hears it, not Possessed. Every row below starts with the condition under which data leaves: the product crop and prompt text through the AI routes, a scrubbed shopper question kept 90 days, a published creature or shared reel only when you press the button and until you take it down, Arena votes with a salted device hash, and optional sign-in. Every door is rate-limited, and the logs hold metadata only.

### Degradation and offline

<a href=".github/readme/arch/20-degradation-and-offline.png"><img src=".github/readme/arch/20-degradation-and-offline.png" alt="Degradation: browser losses (camera, microphone, WebGL, network) and Worker losses (AI quota, KV quota), each with its fallback, and the Demo Crypt that needs none of them" width="900"></a>

Every dependency has a fallback. No camera: upload a photo or open the Demo Crypt, and Haunt drops to a labelled overlay or the talking-product page. No microphone: typing always works, and Scream is also a button. No WebGL: the quality tier falls to low, creatures become static cut-outs and Stitch shows a flat table. No network: the service worker serves the shell and the Crypt, and the in-browser offline spirit answers. On the Worker, a KV quota failure drops the rate limiter and Whispers to memory and makes the cache miss, so nothing returns a 500, and every offline answer still passes the same guardrails as a live one.

### 3D scene

<a href=".github/readme/arch/22-3d-scene-architecture.png"><img src=".github/readme/arch/22-3d-scene-architecture.png" alt="3D scene: the Blender asset pipeline with validation and a manifest, the shared LabStage canvas with a frame-rate governor, the quality tiers, and the lifecycle rules" width="900"></a>

Every Blender asset takes the same path: built headless from scripts in `scripts/blender`, validated, loaded with the app's own loader, trimmed with gltf-transform and shipped with a manifest, and a test fails if the placement code drifts from that manifest. Six screens mount one shared `LabStage`: a single Canvas with lights, a floor, atmosphere, the lazy-loaded Blender kit, post-processing and a frame-rate governor. The governor reads three quality tiers (high, mid, low, each with its own pixel ratio, particle count, post-processing and prop budget); detection starts cautious and only ever moves down. A stage stops rendering when the tab is hidden or scrolled away, everything created is disposed, and without WebGL the stage shows a flat fallback instead of blocking the screen.

### Sign-in and sessions

<a href=".github/readme/arch/06-auth-sessions.png"><img src=".github/readme/arch/06-auth-sessions.png" alt="Google sign-in: start route, sealed PKCE state cookie, Google consent, callback checks, D1 user upsert, hashed session token and a 30-day session cookie, with what is stored where" width="900"></a>

Google sign-in is optional, and guests never need it. It runs through the app's own origin because the session cookie depends on that: the Worker seals a random state and a PKCE verifier in a ten-minute `psd_oauth` cookie signed with HMAC SHA-256, redirects to Google, and checks signature, age and state before exchanging the code. It upserts the user in D1 by Google's stable id, stores only the SHA-256 hash of a random session token, and sets a 30-day `psd_session` cookie. The Google flow stores no passwords and no Google tokens, and creatures stay in the browser. The [judge account](#judge-account) is a separate username-and-password sign-in.

### Build, CI and deploy

<a href=".github/readme/arch/05-build-ci-deploy.png"><img src=".github/readme/arch/05-build-ci-deploy.png" alt="Build, CI and deploy: the local verify gate, GitHub Actions verify and advisory e2e jobs, the Vite build and bundle budget, manual deploys in order, the service worker and the Android APK" width="900"></a>

`npm run verify` is the local gate: three typechecks, ESLint, the secret scan, the Vitest and fast-check suites and the script tests. GitHub Actions runs the same gate on every push and pull request, builds `dist/` and checks an advisory bundle budget; a second job runs a browser smoke test that is advisory and does not block. Deploys are manual and CI never deploys: the Spirit Worker goes first because the site Worker binds to it, then the site Worker. Once live, the service worker caches the shell for offline use, and the Android APK is served from the same site.

## How Kiro built Possessed

Possessed was built with Kiro's CLI running headless jobs against steering and specs kept in this repository. The journal, [`.kiro/JOURNAL.md`](.kiro/JOURNAL.md), records every job with its files, its commands, its real test results and how it ended, and each entry was checked against the raw run log. This section claims only what the journal records. A configuration file in `.kiro/` is not, by itself, evidence that Kiro ran it.

<a href=".github/readme/arch/24-kiro-development-workflow.png"><img src=".github/readme/arch/24-kiro-development-workflow.png" alt="Kiro development workflow: steering, specs, custom agents, skills, MCP and hooks feed a headless kiro-cli job; the outputs are owned-path changes and tests, a reviewed commit, the run log and the journal" width="900"></a>

On the left is everything a job is given. In the middle, a small runner starts one `kiro-cli chat --no-interactive` process per task, a few at a time, and every prompt opens with the same rules: read the steering, edit only the listed files, run no git commands, never read secrets. On the right is what comes out: changes and tests in owned paths, a review before every commit, the raw run log and the journal. The panel in the middle is the honest part: why earlier attempts failed, and which model finished each job.

| Kiro feature | What is in the repository | What the journal records |
|---|---|---|
| **Steering** ([`.kiro/steering/`](.kiro/steering)) | 10 files: product, tech, structure, design direction, design system, quality bar, guardrails, personality voice, testing, working agreement | Every job prompt from job 04 on tells Kiro to read them first |
| **Specs** ([`.kiro/specs/`](.kiro/specs)) | 12 specs, each with `requirements.md` in EARS form (WHEN or IF ... THE SYSTEM SHALL), `design.md` and `tasks.md`: summon, possess, stitch, unleash, haunt, spirit-router, seance-room, haunted-arena, nebius-provider, collab-matchmaker, shelf-seance, website-widget | Kiro wrote four spec-first and then built from them: the Nebius provider, the collab matchmaker (26 tests), the Shelf Séance engine (37 tests) and the website widget (48 tests). Job 105 audited all 12 `tasks.md` files against code and tests; a box is ticked only with an evidence line naming code, test and pass count, and one false tick was unticked. 134 of 212 boxes are ticked |
| **Custom agents** ([`.kiro/agents/`](.kiro/agents)) | `animator`, `copywriter`, `fusion-scientist`, `qa-exorcist`, each with owned paths, tools, rules and steering resources | `qa-exorcist` ran 11 jobs (a lint fix, coverage gaps, the security review, the five security fixes, the end-to-end journeys, the MP4 checks, a test fix); `copywriter` ran 2 (Graveyard data, copy review). No job file names the other two |
| **Hooks** ([`.kiro/hooks/`](.kiro/hooks)) | 9 hooks in 6 files: property tests for the engine file you save, a personality lint (tests plus an agent review), a pre-tool guard for writes and shell commands, a secret scan on save, a journal draft after each task, and a golden-frame diff and bundle budget that ship disabled | The hook format was checked against Kiro's documentation and the helper scripts pass `npm run kiro:selftest` (14 checks). **No job log shows a hook firing** |
| **Skills** ([`.kiro/skills/`](.kiro/skills)) | 5 Agent Skills: feature builder, UI reviewer, 3D reviewer, AI reviewer, release checker | Written by job 171; each points at real paths, and the release checker lists the real deploy order and smoke URLs |
| **MCP** ([`.kiro/settings/mcp.json`](.kiro/settings/mcp.json)) | `possessed-mcp` ([MCP server](#model-context-protocol-server)), plus `context7` and `playwright` entries that ship disabled | Job 30 called `check_claims` to prove a security bug |
| **Headless jobs** | `kiro-cli` with a model and a trust mode chosen per job | **104 distinct jobs in 110 run logs** on 2026-11-25, 11-26 and 12-02, finished by three different models. 52 needed an earlier attempt to fail first (sign-in required 20, network errors 18, permission blocks 5, and 9 others); the final run of every job exited 0. Their changes landed in 33 `Kiro:` commits |

**What the jobs built.** Beyond the four spec-first features, Kiro jobs built the engines for voiced reels, the Haunted Label Kit, fact receipts, the live Whispers wall, the Judge's Path, Whisper-to-fix drafts, pitch packs, the Autopsy, the Hold-it-up webcam guide and haptics, then wired most of them into their screens. They also built the Graveyard screen, the Arena's Midnight Strike, the installable web app with its service worker, and the signed Android APK.

**An award-jury loop.** For all twelve screens, judge subagents scored each one from screenshots and a scripted walk, Kiro fixed the ranked list, and fresh judges re-scored it. No screen reached the 8.5 target: the last recorded scores run from 7.92 (Haunt) to 8.46 (Crypt), and the journal notes which score came from a stricter judge.

**Security, with failing tests first.** A Kiro security review found 15 issues. Five fix jobs each added tests that failed before the fix: forged `verified: true` product facts (the review proved it with the MCP `check_claims` tool: "This tea cures migraines." was blocked with no facts and passed with a forged one), a production deploy that would default to development mode, Arena vote and socket limits, Whispers poisoning and provider cost, and untrusted text outside the prompt fence. Two findings were left open, and the journal says which.

**Bugs Kiro's tests caught**, from the journal: a provider key echoed through an error label (a failing test in the Nebius adapter), a banned-word check that an accent on a look-alike letter got past, a reels-learn merge that could lower a counter (property seed 1314451469), a production deploy defaulting to development (seed 1080617662), and a startup bundle that pulled in three.js (caught by measurement; the entry chunk went from 470.20 kB to 163.91 kB). An online licence check found the GPL code inside the Kokoro voice chunk (see [Licence](#licence)).

**What Kiro did not do.** The journal records no hook firing, no job using the `animator` or `fusion-scientist` agents, and no use of the disabled `context7` and `playwright` MCP entries.

## Testing and quality

<a href=".github/readme/arch/23-testing-and-quality.png"><img src=".github/readme/arch/23-testing-and-quality.png" alt="Testing and quality: what was written (unit, property, tooling, Playwright and accessibility tests), the CI gates in order, and what is kept out of CI on purpose (golden frames, Kiro hooks, npm run verify)" width="900"></a>

Across the top is what was written, in the middle the CI gates in order, and at the bottom what stays out of CI on purpose: golden-frame comparison depends on the GPU, so it is a local tool, and the Kiro hooks run checks on save. The counts in the diagram match the table below. The last box is the honest one: the budgets are proposals and one golden baseline is committed. The diagram predates 2026-12-03, when the CI end-to-end job first passed on Linux (45 of 45 smoke, route, reduced-motion and keyboard tests).

### Run every layer

| Layer | Command | What it covers | Last result |
|---|---|---|---|
| Unit and property tests | `npm test` | Vitest with fast-check, beside the code in `src`, `shared` and `worker`. Provider traffic is mocked | **3,432 tests in 223 files, all passing** |
| Typecheck | `npm run typecheck`, `npm run typecheck:worker`, `npm run typecheck:tests` | App and shared code, the Worker, the Playwright specs | All three exit 0 |
| Lint | `npm run lint` | ESLint over the repository | 0 errors |
| Secret scan | `npm run secret-scan` | Key-shaped strings for Google, Anthropic, OpenAI, AWS, GitHub and Slack | Runs in CI |
| Tooling tests | `npm run test:scripts` | The secret scan, bundle budget and image diff helpers | 17 passed |
| Browser tests | `npm run e2e` | Playwright, Chromium: journeys A to E (Demo Crypt, Summon to Possess, Stitch, Unleash with MP4 export, Haunt), routes, smoke, judge sign-in, keyboard, focus, reduced motion, and axe-core on 15 routes at 1440 x 900 and 390 x 844 | **92 passed** against the dev server, **38 of them accessibility tests** |
| Golden frames | `npm run golden:diff` | Creature stage renders against approved frames (GPU-dependent) | Local tool |
| Bundle budget | `npm run budget` (after `npm run build`) | Proposed size limits per chunk | Advisory |
| Kiro hooks | `npm run kiro:selftest` | Hook helper scripts and `.kiro` config files | 14 checks pass |
| Widget | `cd widget && npm test` | The embeddable widget | 48 passed |
| MCP server | `cd mcp && npm run smoke` | Every tool through the MCP SDK client | 14 of 14 |
| All gates | `npm run verify` | Typecheck x3, lint, secret scan, unit tests, script tests | |

Run Vitest through `npm test` (it calls `node node_modules/vitest/vitest.mjs run`), because `npx vitest` can hang on some machines. `npm run e2e` expects `npm run dev` on port 5173; set `E2E_BASE_URL` to run the same specs against a deployed copy.

**Properties checked across thousands of generated inputs:** fusion polygons that stay closed, non-empty, in range and clockwise; viseme timelines that are ordered and gap-free; every personality preset yielding a valid voice configuration; deterministic cache keys; guardrails that block unsupported claims and stay safe to re-check; a Possession Meter that never decreases and fires each threshold once; Arena votes that stay consistent; and reel frame counts that equal duration times fps.

### Test it yourself: a judge's checklist

Each line is a claim from this page and the quickest way to check it in the live app.

- [ ] **The photo stays on the device.** In Summon, open the browser's network panel, tap the product and press **Looks right**: the only request that carries image data is `/api/identify`, and its body holds one small JPEG crop.
- [ ] **AI answers are labelled.** In the studio, replies carry **Live** or **Offline spirit**; `/api/health` on the live site lists which providers are configured (booleans only).
- [ ] **Lip-sync is honest.** The strip under the Possess stage reads "Mouth paced by the text, not by the audio" until the browser voice sends word boundaries, then **Lip-sync: word-anchored**; voices that send none stay on the first label.
- [ ] **Guardrails hold.** On a shopper page, ask whether the product cures a headache; in Brand, watch the temptation ledger and ban a phrase.
- [ ] **Preview equals export.** Export a reel and compare it with the preview: same frames, same captions, same timing.
- [ ] **Fusion never touches the parents.** After a Stitch, both parents are unchanged in the Codex.
- [ ] **The meter only goes up.** Reload the page: the Possession Meter keeps its value, and a threshold already crossed does not fire again.
- [ ] **Reduced motion is respected.** Turn on **Reduce motion**: the screen shake becomes a still flash and the creatures' sway is damped.
- [ ] **It works without a camera.** Deny camera access: Summon offers upload and the Demo Crypt, and Haunt offers the talking page.
- [ ] **Demo data never poses as real.** Whispers says "Nobody asked them." over the sample, and every Demo Crypt creature is marked DEMO.

## Verification

Only real runs count as verified. Dates are 2026-12-02 and 2026-12-03. Mocked tests check Possessed's own logic around the providers and are never counted as proof that a model ran.

| Claim | Evidence | Gaps |
|---|---|---|
| Unit and property tests | `npm test`: 3,432 tests in 223 files, all passing | Coverage is not measured; the count is tests, not lines |
| Typecheck and lint | Three typecheck projects exit 0; ESLint reports 0 errors | Warnings are not counted here |
| Browser tests | 92 Playwright tests passing against the dev server, including 38 accessibility tests (axe-core on 15 routes at desktop and phone width). On the live site after the 2026-12-03 deploy, smoke, routes, journeys D (Unleash, including an export pressed while the HD voice records) and E (Haunt) and the judge sign-in ran: 51 of 51 passed. The accessibility suite passed on the live site on 2026-12-02 | Chromium only. The CI end-to-end job is advisory; it runs 45 of the 92 tests and passed on Linux for the first time on 2026-12-03 |
| Live AI through the Spirit Router | `/api/health` reports Anthropic and Nebius configured. During the screenshot run, identify (**Spirit: live**), speak, ask, fuse and script all answered live | No live request that fell through to Nebius is recorded; the adapter is covered by mocked tests, and its model ids were checked against Nebius's model list |
| On-device segmentation | In Chromium the segmenter reported "neural, GPU" and a mask covering 12% of the frame for the example photo | Other browsers not recorded |
| MP4 export | Files exported at 720 x 1280 and 1080 x 1920 were H.264 with an AAC track, and the frame count equalled duration x 30 fps | Checked in Chrome and Edge; Firefox, Safari and phones not tested |
| Haunted Arena | A room on the live Durable Object, three phone-sized browser contexts joined by room code, a round ran, and the host screen showed all three votes | Real phones, a venue network and Midnight Strike over a real network not tested |
| Security headers | The live site sends an enforced Content-Security-Policy, HSTS, and `X-Frame-Options` on every route except `/h/*` (framed by the widget) | |
| Lighthouse | Accessibility 100, best practices 100, SEO 100 | Performance is the weak spot: 35 to 57 on mobile |
| AR anchoring | End to end in headless Chromium with a simulated camera | Curved and glossy bottles |
| Android app | `apksigner` reports valid v2 and v3 signatures; download from the GitHub release | |
| Kiro usage | `.kiro/JOURNAL.md`, checked against 110 run logs | No hook has been seen firing |

### Known limits

- **AR** tracks a flat printed label best; curved and glossy packaging is harder for image tracking.
- **Voice.** The Kokoro HD voice is English only and downloads about 92 MB on first use. Hindi and Hinglish use the browser voice, which depends on a `hi-IN` voice being installed, and the browser voice cannot be recorded into an MP4.
- **Fusion** is a 2D cut-out composite along a validated seam, not a merged 3D mesh.
- **Quotas.** The live site spends at most 1,500 provider calls a day and 100 per address; past that, answers come from the plainer offline spirit, labelled each time. Cloudflare KV's free tier caps daily writes; when KV errors, the rate limiter and Whispers fall back to memory and the cache simply misses.
- **Browsers.** Built and checked in Chromium; Firefox and Safari are untested. Camera, microphone, WebGPU, WebCodecs and Web Speech differ by browser, and the app shows a permission or unsupported state with a text alternative.
- **Performance.** Lighthouse performance on mobile is 35 to 57; the 3D scenes and runtimes are heavy on a first visit.
- **Guardrails** are deterministic pattern matching, not understanding. The Brand preview shows a line they miss.
- **Arena.** One vote means one phone. A large venue on one Wi-Fi network could hit the 32-votes-per-address cap.
- **Whispers** shows labelled sample data until real shoppers share questions, and reading a non-demo product's Whispers needs the read token.
- **Design.** No screen reached the 8.5 target in the Kiro jury loop.
- **Licences.** The Kokoro voice chunk contains GPL-3.0 code, and GSAP is under its own no-charge licence ([Licence](#licence)).

## Run it locally

You need Node.js 22.22 or newer (CI uses Node 24) and npm. A Cloudflare account and `wrangler` 4 are needed only to deploy, and one provider key (Anthropic, Nebius or Gemini) only for live AI; with none, the labelled offline spirit answers.

```bash
git clone https://github.com/vishavmehra/Possessed.git
cd Possessed
npm install
npm run dev                         # http://localhost:5173
```

The app runs without the Worker: it falls back to the offline spirit, and the Demo Crypt works without a camera. For live AI, run the Spirit Router beside it:

```bash
cd worker
cp .dev.vars.example .dev.vars      # git-ignored; add one provider key and ENVIRONMENT=development
npx wrangler dev                    # http://127.0.0.1:8787, proxied by Vite at /api
curl http://127.0.0.1:8787/health   # booleans only, never a key
```

`.dev.vars` needs `ENVIRONMENT=development`: any other value is treated as production, with strict CORS and `GET /whispers` closed without a token.

### Environment variables

Names only. Secrets are Worker secrets in production and `worker/.dev.vars` locally; they are never in browser code, client environment variables or the repository. Every option is documented in [`worker/.dev.vars.example`](worker/.dev.vars.example).

| Group | Names |
|---|---|
| Provider keys (secrets, one is enough) | `ANTHROPIC_API_KEY`, `NEBIUS_API_KEY`, `GEMINI_API_KEY` |
| Optional Google sign-in (secrets) | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `AUTH_COOKIE_SECRET` |
| Other secrets | `WHISPERS_READ_TOKEN` (required in production to read non-demo Whispers), `RATE_LIMIT_SALT` |
| Behaviour (`worker/wrangler.toml` vars) | `ENVIRONMENT`, `APP_ORIGIN`, `ALLOWED_ORIGINS`, `AI_DAILY_CALL_BUDGET`, `AI_REQUEST_TIMEOUT_MS`, `AI_CACHE_ENABLED`, `RATE_LIMIT_ENABLED`, `WHISPER_RETENTION_DAYS` |
| Model overrides | `ANTHROPIC_MODEL_SONNET`, `ANTHROPIC_MODEL_HAIKU`, `ANTHROPIC_EFFORT`, `NEBIUS_MODEL_FLASH`, `NEBIUS_MODEL_LITE`, `NEBIUS_FLASH_VISION`, `GEMINI_MODEL_FLASH`, `GEMINI_MODEL_LITE`, `GEMINI_THINKING_LEVEL` |
| Route overrides | `SPIRIT_ROUTE_IDENTIFY`, `SPIRIT_ROUTE_SPEAK`, `SPIRIT_ROUTE_ASK`, `SPIRIT_ROUTE_FUSE`, `SPIRIT_ROUTE_SCRIPT` (for example `anthropic:sonnet,nebius:flash`) |
| Front end (public, non-secret) | `VITE_SPIRIT_URL`, `VITE_PUBLIC_ORIGIN` |

### Deploy on Cloudflare

Two Workers, always in this order, because the site Worker binds to the Spirit Router:

```bash
npm run build                                    # 1. build the site into dist/
cd worker
npx wrangler@4 deploy --config wrangler.toml     # 2. the Spirit Router, "possessed-spirit"
cd ..
npx wrangler@4 deploy                            # 3. the site Worker, "app" (wrangler.jsonc), serving dist/
```

Pass `--config wrangler.toml` inside `worker/`, or wrangler picks up the site config at the root. Afterwards, smoke-test `/` and `/api/health`.

The first time, create the resources that `worker/wrangler.toml` names and put their ids in it:

```bash
cd worker
npx wrangler@4 d1 create possessed                  # then: npx wrangler@4 d1 migrations apply possessed --remote
npx wrangler@4 kv namespace create SPIRIT_KV
npx wrangler@4 r2 bucket create possessed-reels
npx wrangler@4 secret put ANTHROPIC_API_KEY --config wrangler.toml   # and each other secret you use
```

Set `APP_ORIGIN` and `ALLOWED_ORIGINS` to your site's origin. The `ArenaRoom` Durable Object is created by the migration declared in `wrangler.toml`.

### Project structure

```
src/
  app/            router: every page lazy-loaded
  rituals/        one folder per screen: entrance, crypt, summon, possess, stitch, unleash, haunt, whispers,
                  seance, codex, brand, arena, shelf, graveyard, share, lost (lab/ benches exist in dev builds only)
  engine/         vision, rig, creature, voice, fusion, reel, ar, arena, shelf, pitch, autopsy, audio,
                  particles, possession, critters, interactions, seance, shaders
  components/     UI kit, app shell, creature stage, 3D effects (LabStage), account button, Easter eggs
  cards/          holographic personality and calling cards
  workers/        vision and Kokoro voice Web Workers
  services/       Dexie database, Spirit Router client
  state/          Zustand stores: crypt, session, possession meter, Judge's Path, secrets
shared/           Zod schemas, personalities and prompts, guardrails, offline spirit, Whispers, Arena engine,
                  matchmaker, receipts, reels-learn, graveyard
worker/           the Spirit Router: routes, providers, prompts, cache, rate limits, auth, reels, publish, ArenaRoom
edge/             the site Worker: serves dist/ and forwards /api/* to the Spirit Router
mcp/              possessed-mcp, the MCP server
widget/           the embeddable website widget
android/          Trusted Web Activity manifest (the APK is built with Bubblewrap)
.kiro/            steering, specs, hooks, agents, skills, MCP settings, JOURNAL.md
public/           vendored MindAR and MediaPipe runtimes, segmenter model, demo renders, label kits,
                  manifest, service worker, security headers, downloads/possessed.apk
tests/            Playwright journeys, accessibility suite, approved golden frames
scripts/          screenshots, golden frames, bundle budget, secret scan, Blender build scripts
.github/          CI workflow, README screenshots and architecture diagrams
```

## Privacy and security

- **Camera frames stay on the device.** Only a product-only crop (512 px, hard cap 768 px) is sent to be identified. The shopper camera is requested only after a button press, and a camera-free page is always available.
- **Local-first storage.** Products, creatures, fusions, reels and brand profiles live in IndexedDB. The Demo Crypt needs no AI provider call.
- **Publishing is opt-in.** A creature reaches other phones only after **Publish to the shelf**, behind a 128-bit random id, with a delete token stored only as a SHA-256 hash. A shared reel gets an unguessable link the same way. Anyone holding a link can open it until it is removed.
- **Anonymous shopper questions.** A question is shared only if the shopper chooses to, after a plain-words notice. It is scrubbed of personal data, stored with no identity, IP address or device id, and kept 90 days by default; the answer is never stored.
- **No keys in the client.** Provider keys are Worker secrets; `npm run secret-scan` runs in CI, and a Kiro pre-tool hook is configured to block writes to secret files.
- **Validation at every boundary.** Request bodies are size-limited and checked with Zod, uploads are checked by magic bytes, model output is validated before use, and untrusted text enters prompts only inside fences.
- **Abuse limits.** Per-address token buckets on every route (keyed by a salted hash, never the raw IP), per-address and global daily caps on provider calls, and Arena caps on votes, sockets and rooms per address.
- **Browser hardening.** An enforced Content-Security-Policy, HSTS and `X-Frame-Options` on every route except `/h/*`, which the widget frames (`public/_headers`).
- **Microphone** is used only for speech input and Summon by Scream, after an explicit request, and is never recorded. A button or a text field always works instead.

## Licence

The project's own code is released under the [MIT licence](LICENSE).

Third-party packages and vendored files keep their own licences, listed in [`THIRD_PARTY_NOTICES.txt`](THIRD_PARTY_NOTICES.txt), which every deployment also serves at `/third-party-notices.txt`. Three points matter if you deploy or fork:

- **Kokoro voice chunk (GPL-3.0-or-later).** The optional HD voice uses `kokoro-js`, whose phonemiser bundles eSpeak NG under GPL-3.0-or-later. That code is built only into the separate Kokoro worker chunk, which loads only when the HD voice is switched on, and that chunk is distributed under GPL-3.0-or-later terms. The licence text is at <https://www.gnu.org/licenses/gpl-3.0.txt>, and the Corresponding Source is the upstream code at <https://github.com/espeak-ng/espeak-ng> and <https://github.com/xenova/phonemizer.js> (phonemizer 1.2.1, the build bundled by kokoro-js 1.2.1). The Kokoro-82M model weights are Apache-2.0. See RISK 1 in the notices.
- **GSAP** is used under Webflow's no-charge GSAP Standard License, which is not an open-source licence. See RISK 2.
- **`magic_touch.tflite`**, the vendored MediaPipe segmenter model, has no licence file of its own; its provenance is recorded in the notices (RISK 3).
