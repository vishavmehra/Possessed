# Design Document - Nebius Provider

## Overview

`worker/src/providers/nebius.ts` is a plain-fetch adapter for Nebius Token Factory's OpenAI-compatible chat completions API, written to the same shape as `anthropic.ts` and `gemini.ts`: a factory taking `(apiKey, fetchImpl)` and returning `{ id, generate }`. It maps the Spirit Router's `GenerateInput`/`GenerateOutput` onto the API and maps every failure onto `ProviderError`. It holds no state and starts no timers.

## Request and response mapping

```
POST https://api.tokenfactory.nebius.com/v1/chat/completions
authorization: Bearer <NEBIUS_API_KEY>
content-type: application/json

{
  "model": "<model id>",
  "messages": [
    { "role": "system", "content": "<input.system>" },
    { "role": "user",   "content": "<input.user>" }                     // no image
    // or content: [ { "type":"text","text":"<input.user>" },
    //               { "type":"image_url","image_url":{"url":"data:<mime>;base64,<b64>"} } ]
  ],
  "max_tokens": <input.maxTokens>,
  "temperature": <input.temperature>,
  "response_format": { "type": "json_object" }
}
```

| API field | `GenerateOutput` |
|---|---|
| `choices[0].message.content` (string or text parts), cleaned | `text` |
| `usage.prompt_tokens` | `inputTokens` |
| `usage.completion_tokens` | `outputTokens` |
| `choices[0].finish_reason` | `finishReason` |

Unlike Anthropic, sampling parameters are sent (Nebius hosts open models that accept them). `GET /v1/models` is not called by the adapter; it is a manual verification step (see Integration step 7).

## Failure mapping

| Condition | `ProviderError.kind` |
|---|---|
| `fetch` rejects with `AbortError` (also while reading the body) | `timeout` |
| `fetch` rejects otherwise | `network` (transient) |
| 401/403 | `auth` |
| 429 | `rate_limited` |
| 404/408/409/5xx | `unavailable` (5xx transient) |
| other 4xx | `bad_request` |
| `finish_reason: content_filter` or `message.refusal` | `rejected` |
| 2xx, body not JSON / no choices / blank text | `empty` |

Error `label` is `safeLabel(error.type ?? error.code)` and is dropped when it contains the first 8 characters of the key. This was added after the leak test showed `safeLabel` alone passes a key-like token through (a provider echoing the key in `error.type`).

## Output handling

`cleanJsonText` removes `<think>...</think>` blocks (reasoning models) and unwraps a single full-text ```` ```json ```` fence. Anything else, including prose, is returned untouched; the pipeline's Zod validation and one repair attempt decide validity. The adapter never parses the JSON.

## Typing note

`Provider.id` in `types.ts` is `'gemini' | 'anthropic'`. The adapter cannot return `id: 'nebius'` as a `Provider` without editing that file, which this task may not do. It therefore returns `NebiusProvider = Omit<Provider, 'id'> & { id: 'nebius' }`. After the Integration step 1 widening, `NebiusProvider` is assignable to `Provider` and can be replaced by `Provider`.

## Testing strategy

`worker/src/providers/nebius.test.ts`, mocked `fetch` only: success and request shape, image data URL shape, HTTP error mapping with label, invalid JSON, reasoning/fence stripping, rejected, timeout via real `AbortController`, network failure, and secret leakage (key echoed by provider and by a thrown fetch error). No live calls.

## Integration

Not implemented. For the engineer who owns `worker/src/index.ts`, `config.ts` and routing. Paths other than the ones named below were not read; locate construction sites with `grep -rn "createAnthropic" worker/src`.

1. **`worker/src/providers/types.ts`**: widen `readonly id: 'gemini' | 'anthropic' | 'nebius'`.
2. **`worker/src/env.ts`**: add optional `NEBIUS_API_KEY?: string`, `NEBIUS_MODEL_FLASH?: string`, `NEBIUS_MODEL_LITE?: string`.
3. **`worker/src/config.ts`**:
   - `ProviderId = 'gemini' | 'anthropic' | 'nebius'`.
   - `TIERS_BY_PROVIDER.nebius = ['flash', 'lite']`; widen the `parseRoute` provider check to accept `nebius` (so `SPIRIT_ROUTE_<TASK>="gemini:flash,nebius:lite"` works).
   - `Config.keys.nebius?: string`, `Config.configured.nebius: boolean`, filled with `looksLikeKey(env.NEBIUS_API_KEY)`.
   - `Config.models.flash.nebius = env.NEBIUS_MODEL_FLASH?.trim() || DEFAULT_MODELS.nebiusFlash` and `models.lite.nebius = env.NEBIUS_MODEL_LITE?.trim() || DEFAULT_MODELS.nebiusLite`. `resolveRoute` already skips steps without a key or model.
   - Default model ids (UNVERIFIED, replace with ids returned by `GET /v1/models`): `nebiusFlash: 'Qwen/Qwen2.5-VL-72B-Instruct'` (must be vision-capable because `identify` sends an image), `nebiusLite: 'meta-llama/Llama-3.3-70B-Instruct'` (text only).
   - Routing: append a Nebius step as the last entry of each route so it is only reached after Gemini and Anthropic:

     | Task | Appended step |
     |---|---|
     | identify | `{ provider: 'nebius', tier: 'flash' }` (vision model required) |
     | speak | `{ provider: 'nebius', tier: 'lite' }` |
     | fuse | `{ provider: 'nebius', tier: 'flash' }` |
     | script | `{ provider: 'nebius', tier: 'flash' }` |
     | ask | `{ provider: 'nebius', tier: 'lite' }` |
4. **Provider construction** (where `createAnthropic(cfg.keys.anthropic, fetchImpl, ...)` is called): add `if (cfg.keys.nebius) providers.nebius = createNebius(cfg.keys.nebius, fetchImpl)` and widen the provider map type.
5. **`shared/schemas.ts`** (additive only): add `nebius` to the `/health` `providers` object and to the `meta.provider` enum if it is an enum. Without this, `meta.provider = 'nebius'` fails envelope validation.
6. **Config files**: add to `worker/.dev.vars.example` the empty lines `NEBIUS_API_KEY=`, `NEBIUS_MODEL_FLASH=`, `NEBIUS_MODEL_LITE=`. Production: `wrangler secret put NEBIUS_API_KEY`. Never put the key in `wrangler.toml`.
7. **Verify before enabling**: with a real key run `curl -H "Authorization: Bearer $NEBIUS_API_KEY" https://api.tokenfactory.nebius.com/v1/models`, pick model ids, confirm which accept images and `response_format`, then run the Spirit Router smoke test (`spirit-router` task 11) with `SPIRIT_ROUTE_ASK=nebius:lite` and record results in `docs/kirojournal.md`.
8. **Tests to add by the integration owner**: a Nebius-only harness case like `worker/src/anthropic.test.ts` (key only `NEBIUS_API_KEY`, every route answers live with `meta.provider = 'nebius'`), and `/health.providers.nebius` reflects the key.
9. **Docs**: README privacy section and `docs/16` should name Nebius as a possible recipient of the product crop; note the resolved provider conflict in `docs/14`.
