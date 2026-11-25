# possessed-mcp

Stdio MCP server that gives Kiro / Claude Code read access to the real Possessed engines ("giving Kiro eyes").
It imports the repo's TypeScript source directly (no build step): `src/register.mjs` installs a small Node resolve
hook for the repo's extensionless imports and `@shared/` / `@/` aliases; Node 22.18+ strips the types.

```bash
node mcp/bin/possessed-mcp.mjs     # speaks MCP on stdin/stdout, logs to stderr
node mcp/tests/smoke.mjs           # spawns it with the SDK client, calls the tools, validates against shared schemas
npx tsc -p mcp/tsconfig.json       # typecheck (server + the shared code it imports)
```

## Tools (all read-only, deterministic, no network, no AI provider)

| Tool | What it does | Backed by |
|---|---|---|
| `list_creatures` | Demo Crypt creatures/products (empty + note while `src/data/demoCrypt.ts` is empty) | `src/data/demoCrypt.ts` |
| `creature_config` | Personality card, slider effects, validated `VoiceConfig`. Configuration only, not a render | `shared/personalities.ts` |
| `run_fusion` | Fusion concept + cut plan for two products, schema + seam checks | `offlineFuse` + `guardFuse` |
| `write_script` | `ReelScript` for 1-2 creatures, schema checked | `offlineScript` + `guardScript` |
| `check_claims` | Brand-safety verdict + safe rewrite; `facts` act as verified ground truth for the call | `shared/guardrails` |
| `list_whispers` | Seeded DEMO shopper questions, PII-scrubbed again | `src/data/demoWhispers.ts` |
| `whisper_insights` | Topics / FAQs / gaps / suggestions over the demo questions | `shared/whispers` |
| `viseme_timeline` | Text to mouth-shape timeline + invariant check (rule-based, not forced alignment) | `src/engine/voice/visemes.ts` |

Creature arguments (`a`, `b`, `creatures[]`) accept a Demo Crypt creature id/name, free text (`"ketchup bottle"`) or
`{name, category, personality?, productName?, hint?}`. Free text becomes an **offline identity guess**; every result
reports `identitySource` (`demo-crypt` or `offline-guess`) so it is never mistaken for verified product data.

## Planned (NOT registered, because they cannot truthfully work yet)

- `render_creature`: needs a WebGL render; there is no headless renderer. `creature_config` covers the configuration half.
- `inspect_scene`: needs a live browser scene. Would drive `scripts/shot.mjs` + the shared dev server.
- `get_golden_frame`: no golden-frame store exists yet (`golden-frames.json` / `golden:diff` are planned in docs/19 §6.1).
  `scripts/shot.mjs` screenshots are not golden baselines, so exposing them under that name would be dishonest.

## Client config

Claude Code (`.mcp.json` at the repo root, or `claude mcp add possessed -- node mcp/bin/possessed-mcp.mjs`):

```json
{ "mcpServers": { "possessed": { "command": "node", "args": ["mcp/bin/possessed-mcp.mjs"] } } }
```

Kiro (`.kiro/settings/mcp.json`, owned by the KIRO agent; verify the schema against the installed Kiro version):

```json
{
  "mcpServers": {
    "possessed-mcp": {
      "command": "node",
      "args": ["mcp/bin/possessed-mcp.mjs"],
      "env": {},
      "disabled": false,
      "autoApprove": ["list_creatures", "creature_config", "run_fusion", "write_script", "check_claims", "list_whispers", "whisper_insights", "viseme_timeline"]
    }
  }
}
```
If the client does not start servers from the repo root, use an absolute path to `bin/possessed-mcp.mjs`.
