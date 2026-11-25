// Shared helper for the Kiro hook scripts in this folder: read the JSON context Kiro writes to STDIN.
// VERIFIED (kiro.dev/docs/hooks): a `command` action "receives session context as JSON on STDIN"; PostFileSave
// "receives the saved file path and session context via STDIN".
// UNVERIFIED: the exact key that carries the saved path (the docs do not name it, and no `{{filePath}}`-style placeholder is
// documented), so `savedFilePath` tolerates the plausible spellings and then any string under a path-like key. Check the first
// real run (print the payload with `node .kiro/scripts/hook-input.mjs`) and tighten this if Kiro uses a different key.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export function readPayload() {
  if (process.stdin.isTTY) return {} // run by hand with no pipe: do not hang waiting for input
  try {
    const raw = readFileSync(0, 'utf8')
    return raw.trim() ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

const NAMED = ['file_path', 'filePath', 'path', 'file', 'filename', 'filepath', 'uri']
const PATH_KEY = /path|file|uri/i

export function savedFilePath(payload) {
  if (!payload || typeof payload !== 'object') return undefined
  for (const scope of [payload, payload.tool_input, payload.toolInput, payload.event, payload.data]) {
    if (scope && typeof scope === 'object') for (const k of NAMED) if (typeof scope[k] === 'string' && scope[k]) return scope[k].replace(/^file:\/\//, '')
  }
  const found = []
  const walk = (v, key) => {
    if (typeof v === 'string') {
      if (PATH_KEY.test(key) && v.length < 400) found.push(v)
    } else if (Array.isArray(v)) v.forEach((x) => walk(x, key))
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, k)
  }
  walk(payload, '')
  return found[0]?.replace(/^file:\/\//, '')
}

// `node .kiro/scripts/hook-input.mjs` with a payload piped in: print what would be extracted (for the first real hook run).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const p = readPayload()
  console.log(JSON.stringify({ keys: Object.keys(p), savedFilePath: savedFilePath(p) ?? null }))
}
