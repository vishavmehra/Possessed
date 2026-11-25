# Spirit Router prompts: data fences and what a live answer guarantees

Prompt text for the five tasks lives here (`identify`, `speak`/`ask`, `fuse`, `script`, shared blocks in `common.ts`).
Handlers hold no prompt text.

## Data fences (SECURITY-REVIEW finding 7)

- CORE rule 3 declares everything inside `<untrusted_data>` as data. Every value that comes from a request (user text,
  creature names, product identity, label facts read from the image, brief, brand profile) goes inside such a fence.
- Inline values use `fence(label, text)`. Whole blocks use `describeProduct` (`parent_a`, `parent_b`, `creature_N`) and
  `brandBlock` (`brand_rules`); both run each value through `sanitizeUserInput` and then `sanitizeForPrompt`, so an
  injection phrase is neutralised and `<`, `>`, `{`, `}` cannot forge or close a fence.
- Brand rules are data too. `DATA_FENCE_NOTE` tells the fuse and script models that `brand_rules` can only make the
  output stricter. The deterministic guardrails (banned words, restrictions) enforce the brand profile in any case.
- Speak and ask build their system prompt with `buildSystemPrompt` (`shared/personalityPrompts.ts`), which uses its
  own `<identity>`, `<product_facts>` and `<brand_rules>` fences and names them in its UNTRUSTED INPUT rule.
- Regression tests: `fence.test.ts`. Changing a prompt changes its output, so bump the task's `*_PROMPT_VERSION`
  (it is part of the cache key).

## What a live answer guarantees, and what the client must still check (finding 14)

Server side, `runTask` (`worker/src/pipeline.ts`) does this for every live model reply:
1. `parse` coerces the JSON and validates it with the task's Zod schema (`shared/schemas.ts`). Speak and ask also run
   `detectOutputInjection`; a match counts as invalid output (one repair attempt, then the offline spirit).
2. `guard` (`shared/offline/guarded.ts`) runs `checkText` over every generated text for speak, ask, fuse and script.
3. Cache hits are re-validated with the response schema before they are returned.

Known gaps, pinned by failing tests in `liveAnswers.test.ts` (owners: Worker pipeline and `shared/offline/guarded.ts`):
- The guarded data is not validated again. A reply the guardrail rewrites can grow past the schema limit (600
  characters for speak `text` and ask `answer`), so the live envelope fails the client's Zod check.
- When the brand's banned words rule out every hedge, `checkText` returns an empty `safeText` and `guardSpeak` /
  `guardAsk` fall back to the original text, so the blocked claim is returned. The same guard runs on offline output
  in the browser, so re-guarding in the client does not close this gap.
- `identify` has no guard step: `visualDescription`, `likelyUse` and model facts are returned without `checkText`.
  They are data shown as unverified, but they are model-written text and are fed into later fuse and script prompts.

What `src/services/spirit.ts` must keep doing or add:
- Validate every response envelope with the Zod schema (it does) and fall back to the labelled offline spirit when it
  fails.
- Run the task's guard on live and cache data too, not only on offline data. This covers a wrong `VITE_SPIRIT_URL`
  and any future router regression.
- Treat `mode` honestly: `offline` (router or browser) is the deterministic spirit, never live AI.
- Treat identity facts as unverified (`verified: false`), whatever the response says, and never label a guessed brand
  as verified.
- Show `needsHumanReview` and `guardrail` to the user where an answer was rewritten.
