---
name: possessed-ai-reviewer
description: Review AI features including prompts, validation, and provider integration. Use when checking Spirit Router endpoints, voice, or guardrails.
version: "1.0.0"
---

## Purpose

Review AI features for prompt versioning, schema validation, provider abstraction, and guardrails.

## Checklist

### Schema validation
- [ ] All structured responses pass Zod schema in `shared/schemas.ts`
- [ ] Invalid output gets bounded repair/retry, then labelled fallback
- [ ] Never trust model-generated facts without verification
- [ ] Guessed brand/attribute never marked as verified

### Prompt versioning
- [ ] Personality prompts versioned in `shared/personalityPrompts.ts`
- [ ] Prompt changes bump `PERSONALITY_PROMPT_VERSION`
- [ ] Prompts use `lintPersonalityPrompt()` for validation

### Provider abstraction
- [ ] Provider logic in `worker/src/providers/`
- [ ] Provider/model IDs are configuration, not code
- [ ] Keys exist only in Worker env (`worker/.dev.vars`, gitignored)
- [ ] No API keys in browser code or client env vars

### Guardrails
- [ ] Deterministic guardrails in `shared/guardrails/` (`checkText`, `sanitizeUserInput`, `requiresHumanApproval`)
- [ ] Guardrails run before any model check, never instead
- [ ] Grounding: answers use only `ProductFact`s
- [ ] No medical, health, nutrition, safety, price, competitor claims without verified facts
- [ ] Prompt injection defence: fence user text, sanitise input, check output

### Fallbacks
- [ ] Offline fallbacks in `shared/offline/` are labelled as offline
- [ ] Fallback responses never shown as live AI success

### Voice
- [ ] Voice engines in `src/engine/voice/`
- [ ] Lip-sync claimed only if mouth shapes follow actual speech timeline
- [ ] Viseme contracts in `src/engine/contracts.ts`

### Cost and rate controls
- [ ] Cache keys deterministic (`shared/cacheKey.ts`)
- [ ] Rate limiting via Cloudflare KV

## Key paths

| Area | Path |
|------|------|
| Schemas | `shared/schemas.ts` |
| Personalities | `shared/personalities.ts` |
| Prompts | `shared/personalityPrompts.ts` |
| Guardrails | `shared/guardrails/` |
| Offline fallbacks | `shared/offline/` |
| Spirit Router | `worker/src/` |
| Pipeline | `worker/src/pipeline.ts` |
| Providers | `worker/src/providers/` |
| Voice engines | `src/engine/voice/` |

## Commands

```bash
node node_modules/vitest/vitest.mjs run shared/guardrails shared/personalities shared/personalityPrompts
node mcp/tests/smoke.mjs
npm run typecheck:worker
```

## Test with MCP

```bash
# Check claims through guardrails
# Use MCP tool: check_claims
```
