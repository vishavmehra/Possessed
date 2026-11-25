# possessed-mcp

Stdio MCP server that gives Kiro / Claude Code access to the real Possessed engines ("giving Kiro eyes").
It imports the repo's TypeScript source directly (no build step): `src/register.mjs` installs a small Node resolve
hook for the repo's extensionless imports and `@shared/` / `@/` aliases; Node 22.18+ strips the types.
No database, no AI provider key, no network: the engines run locally and deterministically.

```bash
node mcp/bin/possessed-mcp.mjs          # speaks MCP on stdin/stdout, logs to stderr
node mcp/tests/smoke.mjs                # spawns it with the SDK client, calls every tool, validates against the shared schemas
node mcp/tests/smoke.mjs --no-browser   # skip the three browser-backed checks (no dev server / no Chromium needed)
node mcp/tests/smoke.mjs --compare      # also run get_golden_frame compare=true (a second headless browser)
npx tsc -p mcp/tsconfig.json            # typecheck (server + the shared code it imports)
```

## Tools

Offline tools: read-only, deterministic, no network, no AI provider.

| Tool | What it does | Backed by |
|---|---|---|
| `list_creatures` | Demo Crypt creatures/products | `src/data/demoCrypt.ts` |
| `creature_config` | Personality card, slider effects, validated `VoiceConfig`. Configuration only, not a render | `shared/personalities.ts` |
| `run_fusion` | Fusion concept + cut plan for two products, schema + seam checks (no browser) | `offlineFuse` + `guardFuse` |
| `write_script` | `ReelScript` for 1-2 creatures, schema checked | `offlineScript` + `guardScript` |
| `check_claims` | Brand-safety verdict + safe rewrite; `facts` act as verified ground truth for the call | `shared/guardrails` |
| `list_whispers` | Seeded DEMO shopper questions, PII-scrubbed again | `src/data/demoWhispers.ts` |
| `whisper_insights` | Topics / FAQs / gaps / suggestions over the demo questions | `shared/whispers` |
| `viseme_timeline` | Text to mouth-shape timeline + invariant check (rule-based, not forced alignment) | `src/engine/voice/visemes.ts` |

Browser-backed tools: drive headless Chromium (Playwright) against the **shared dev server**
(`http://127.0.0.1:5173`, override with `SHOT_BASE`). They never start a server, take the repo's `.shot.lock`
(one headless browser at a time across all agents, so they can wait minutes) and fail with a clear message when the
dev server is down. If the dev server is showing a Vite error overlay (some other file is broken) they say so
instead of returning that overlay as if it were the route.

| Tool | What it does |
|---|---|
| `render_creature` | Element screenshot of the live React Three Fiber stage for one Demo Crypt creature on `/lab/creature` (emotion, held viseme, eye/mouth style, asleep, Midnight, mobile, reduced motion), plus the page's own fps / pose readout. Reports `renderer: "static-fallback"` if WebGL did not mount |
| `inspect_scene` | Full-page PNG of any local route (via `scripts/shot.mjs`) plus browser console errors / warnings. A screenshot and a console log, not a scene-graph dump |
| `get_golden_frame` | Reads the approved baseline `tests/golden/<name>.png` from disk (no browser); `compare=true` runs `scripts/golden-frames.mjs --only <name>` and returns the verdict + diff image. Never updates a baseline: approving one is a human decision |

Creature arguments (`a`, `b`, `creatures[]`) of `run_fusion` / `write_script` accept a Demo Crypt creature id/name,
free text (`"ketchup bottle"`) or `{name, category, personality?, productName?, hint?}`. Free text becomes an
**offline identity guess**; every result reports `identitySource` (`demo-crypt` or `offline-guess`) so it is never
mistaken for verified product data.

## Honest limits

- Fusion output is the **offline spirit** (the same code the Spirit Router falls back to), labelled in `provenance`. It is not
  live AI, and the validation checks the cut-plan data only (mesh closure is verified by the fusion engine tests).
- `render_creature` renders Demo Crypt creatures only; the Creature Lab deep link takes no custom card or sliders
  (use `creature_config` for configuration). The fps it reports is measured in headless Chromium, not a device benchmark.
- `get_golden_frame` can only compare routes that `scripts/golden-frames.mjs` knows, and returns `found: false` with the
  command a human runs when no baseline has been approved.
- Whispers are the seeded demo set. The MCP cannot read live shopper questions (they live in the app's IndexedDB / the worker).
- Not implemented: nothing advertised is a stub. There is no tool for Haunt/AR, voice synthesis or reel export.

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
`render_creature`, `inspect_scene` and `get_golden_frame` are deliberately not in `autoApprove`: they launch a browser
and write PNGs under `scratch/`, so a human should see the call. If the client does not start servers from the repo
root, use an absolute path to `bin/possessed-mcp.mjs`.
