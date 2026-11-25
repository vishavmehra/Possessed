# Requirements Document - Nebius Provider

## Introduction

Add Nebius Token Factory as an optional, last-resort cloud AI provider behind the Spirit Router `Provider` interface (`worker/src/providers/types.ts`). It sits after Gemini and Anthropic in the route order, so it only serves a request when the earlier providers are unconfigured, failing, or out of budget. Nebius Token Factory is OpenAI-compatible: `POST https://api.tokenfactory.nebius.com/v1/chat/completions` with `Authorization: Bearer <NEBIUS_API_KEY>`; `GET /v1/models` lists the models available to the key.

This spec resolves the open question "Nebius: in scope or not?" in `.kiro/specs/spirit-router/requirements.md` as: in scope as an optional fallback only. The `CLAUDE.md` 10.3 provider list (Gemini, Claude) still names the primary providers; if `CLAUDE.md` and this spec disagree, `CLAUDE.md` wins and the conflict must be flagged.

**Status (honest):** the adapter and its mocked-fetch tests are written. It has NOT been run against the live Nebius API, no key exists in the repo, and the default model ids in `design.md` are unverified guesses until checked against `GET /v1/models`. Wiring into `index.ts`/`config.ts` is owned by another engineer and is described in `design.md` "Integration", not done.

## Requirements

### Requirement 1: Provider contract

**User Story:** As the pipeline, I want Nebius to behave like the other providers, so that routing and fallback code need no special cases.

**Priority:** P0

#### Acceptance Criteria

1. THE adapter SHALL expose `createNebius(apiKey, fetchImpl)` returning an object with `generate(model, input): Promise<GenerateOutput>` accepting exactly the existing `GenerateInput` and returning exactly the existing `GenerateOutput`.
2. THE adapter SHALL use only the injected `fetchImpl` for network access and SHALL NOT import an SDK.
3. WHEN `generate` is called THE adapter SHALL send one `POST` to `https://api.tokenfactory.nebius.com/v1/chat/completions` with a `system` message, a `user` message, `max_tokens`, `temperature` and `response_format: { type: "json_object" }`.
4. WHEN the response contains text THE adapter SHALL return it with `inputTokens` from `usage.prompt_tokens`, `outputTokens` from `usage.completion_tokens` and `finishReason` from `choices[0].finish_reason`.

**Verification:** `worker/src/providers/nebius.test.ts` (success case).

### Requirement 2: Image input

**Priority:** P0

#### Acceptance Criteria

1. WHERE `input.image` is present THE adapter SHALL send the user message as a content array containing a `text` part and an `image_url` part whose `url` is `data:<mimeType>;base64,<base64>`.
2. WHERE `input.image` is absent THE adapter SHALL send the user message as a plain string.
3. THE adapter SHALL NOT log, persist or return the image data.

**Verification:** `nebius.test.ts` (image request shape).

### Requirement 3: JSON-only output handling

**Priority:** P0

#### Acceptance Criteria

1. THE adapter SHALL request JSON mode via `response_format` and SHALL rely on the pipeline for schema validation and the single repair attempt (Spirit Router Requirement 3.4 and 4.1); it SHALL NOT claim the returned text is valid or schema-conformant.
2. WHEN the model text contains `<think>...</think>` reasoning or is wrapped in one ```json code fence THE adapter SHALL remove the reasoning and the fence before returning the text.
3. WHEN `message.content` is an array of parts THE adapter SHALL concatenate the text parts.
4. IF the model text is not JSON THEN THE adapter SHALL return it unchanged so the pipeline can repair or reject it.

**Verification:** `nebius.test.ts` (invalid JSON, strip/unwrap).

### Requirement 4: Typed errors

**Priority:** P0

#### Acceptance Criteria

1. IF the HTTP status is not 2xx THEN THE adapter SHALL throw a `ProviderError` whose `kind` comes from `classifyStatus(status)` and whose `status` is set.
2. IF `fetch` rejects with an `AbortError` THEN THE adapter SHALL throw `ProviderError('timeout')`; IF `fetch` rejects otherwise THEN THE adapter SHALL throw `ProviderError('network')`.
3. IF the abort happens while the response body is being read THEN THE adapter SHALL throw `ProviderError('timeout')`.
4. IF `finish_reason` is `content_filter` or the message has a `refusal` THEN THE adapter SHALL throw `ProviderError('rejected')`.
5. IF the 2xx body is not JSON, has no choices, or has no usable text THEN THE adapter SHALL throw `ProviderError('empty')`.
6. THE adapter SHALL set `label` only from a short `[A-Za-z0-9_ -]` token (`safeLabel`) taken from `error.type` or `error.code`, and SHALL drop the label if it contains any part of the API key.

**Verification:** `nebius.test.ts` (HTTP error, timeout, network, invalid JSON, rejected).

### Requirement 5: Timeout and abort

**Priority:** P0

#### Acceptance Criteria

1. THE adapter SHALL pass `input.signal` to `fetch` and SHALL NOT create its own timers, so the pipeline's per-attempt and total budgets apply unchanged.
2. WHEN the signal aborts THE adapter SHALL settle promptly with a typed `timeout` error.

**Verification:** `nebius.test.ts` (timeout).

### Requirement 6: Secret hygiene

**Priority:** P0

#### Acceptance Criteria

1. THE adapter SHALL place the key only in the `Authorization` header, never in the URL or request body.
2. THE adapter SHALL NOT include the key, response bodies, prompts or images in any error message, error label, stack, return value or log line, and SHALL NOT log at all.
3. THE key SHALL come only from the Worker secret `NEBIUS_API_KEY` (or the gitignored `worker/.dev.vars`) and SHALL NOT appear in the repository, client bundle or responses.

**Verification:** `nebius.test.ts` (no secret leakage).

### Requirement 7: Optional fallback behaviour (integration, not implemented here)

**Priority:** P1

#### Acceptance Criteria

1. WHERE `NEBIUS_API_KEY` is absent or placeholder-like THE SYSTEM SHALL skip every Nebius route step, and `/health.providers.nebius` SHALL be `false`.
2. THE SYSTEM SHALL list Nebius after Gemini and Anthropic in every default route.
3. WHERE a task sends an image (`identify`) THE SYSTEM SHALL route to Nebius only with a model configured as vision-capable.
4. WHEN a response comes from Nebius THE SYSTEM SHALL report `meta.provider = "nebius"` and the model id, and SHALL NOT present it as another provider.
5. THE SYSTEM SHALL keep the privacy rule: only the product crop (<= 512px default, 768px cap) is sent, and the README privacy note SHALL name Nebius as a possible recipient once wired.

**Verification:** Pending. Requires the integration owner; see `design.md` "Integration" and `tasks.md` task 5.

## Open questions

- Which Nebius models are available to the project's key and which accept images? Answer with `GET /v1/models`; unverified.
- Do the Nebius JSON mode and the chosen models honour `response_format: json_object`? Unverified against the live API.
- Data-handling terms for sending a product crop to Nebius have not been reviewed.
