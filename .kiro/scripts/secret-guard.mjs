#!/usr/bin/env node
// Secret guard for Kiro hooks (see .kiro/hooks/pre-tool-guard.json).
//   node .kiro/scripts/secret-guard.mjs pre            PreToolUse (write tools): JSON on stdin. Exit 2 = BLOCK the write.
//   node .kiro/scripts/secret-guard.mjs file [<path>]  PostFileSave: scans the saved file on disk (path from argv or, as the hook does, from the STDIN JSON). Exit 1 = report to agent.
// Never prints a matched secret (only a redacted prefix). Dependency-free.
// UNVERIFIED: Kiro's stdin JSON field names for write tools / file events are not documented officially (a third-party capture of IDE 1.1.14 shows
// `path` + `text` for fs_write PreToolUse; exit 2 + stderr blocks the call), so path and content are discovered by walking every string in the
// payload (keys like path/file/target are treated as paths).
import { readFileSync, statSync } from 'node:fs'
import { relative, resolve, sep } from 'node:path'
import { readPayload, savedFilePath } from './hook-input.mjs'

const PROTECTED_PATH = [
  /(^|\/)worker\/secrets[^/]*$/i,
  /(^|\/)\.dev\.vars(?!\.example$)[^/]*$/i,
  /(^|\/)\.env(?!\.example$)(\.[^/]*)?$/i,
  /\.(pem|key|p12|pfx)$/i,
  /(^|\/)id_(rsa|ed25519|ecdsa)$/i,
]
const SCANNED_DIR = /^(src|shared|worker)\//
const SECRET = [
  ['Google API key', /AIza[0-9A-Za-z_-]{35}/],
  ['Anthropic key', /sk-ant-[A-Za-z0-9_-]{20,}/],
  ['OpenAI-style key', /\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}/],
  ['GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})/],
  ['AWS access key id', /\bAKIA[0-9A-Z]{16}\b/],
  ['Slack token', /\bxox[baprs]-[A-Za-z0-9-]{10,}/],
  ['private key block', /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/],
  ['hard-coded credential', /(?:api[_-]?key|secret|token|password)["']?\s*[:=]\s*["'](?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{32,}["']/i],
]
const PLACEHOLDER = /(your[_-]|example|placeholder|changeme|xxxx|<[^>]+>|\.\.\.)/i
const PATH_KEY = /path|file|target|dest|uri/i

const norm = (p) => {
  const abs = resolve(String(p).replace(/^file:\/\//, ''))
  return relative(process.cwd(), abs).split(sep).join('/')
}
const redact = (s) => `${s.slice(0, 4)}...(${s.length} chars)`

function findSecrets(text) {
  const hits = []
  for (const [label, re] of SECRET) {
    const m = re.exec(text)
    if (m && !PLACEHOLDER.test(m[0])) hits.push(`${label} ${redact(m[0])}`)
  }
  return hits
}

function walk(v, key, paths, texts) {
  if (typeof v === 'string') (PATH_KEY.test(key) && v.length < 400 ? paths : texts).push(v)
  else if (Array.isArray(v)) v.forEach((x) => walk(x, key, paths, texts))
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, k, paths, texts)
}

function check({ paths, texts }) {
  const problems = []
  const rel = paths.map(norm)
  for (const p of rel) if (PROTECTED_PATH.some((re) => re.test(p))) problems.push(`write to protected path "${p}" (secrets live in env/secret store only)`)
  // Scan content when the target is under src/shared/worker, or when no target path could be identified (fail closed).
  if (rel.length === 0 || rel.some((p) => SCANNED_DIR.test(p))) for (const t of texts) problems.push(...findSecrets(t))
  return problems
}

function readStdin() {
  try {
    return readFileSync(0, 'utf8')
  } catch {
    return ''
  }
}

function main() {
  const [mode, arg] = process.argv.slice(2)
  if (mode === 'pre') {
    const raw = readStdin()
    let payload
    try {
      payload = JSON.parse(raw)
    } catch {
      // Not JSON: scan the raw text so a changed payload format cannot silently disable the guard.
      payload = { tool_input: { text: raw } }
    }
    const paths = []
    const texts = []
    walk(payload, '', paths, texts) // whole payload, not just tool_input: the field layout is unverified
    const problems = check({ paths, texts })
    if (problems.length) {
      console.error(`secret-guard BLOCKED a write: ${[...new Set(problems)].join('; ')}. Use an environment variable or Worker secret instead; never write keys into source.`)
      process.exit(2)
    }
    return
  }
  if (mode === 'file') {
    const target = arg && !arg.includes('{{') ? arg : savedFilePath(readPayload())
    if (!target) return // nothing to check; PreToolUse already guards writes
    const rel = norm(target)
    if (!SCANNED_DIR.test(rel) || /\.example$/.test(rel)) return
    let text
    try {
      if (statSync(target).size > 1_000_000) return
      text = readFileSync(target, 'utf8')
    } catch {
      return
    }
    const hits = findSecrets(text)
    if (hits.length) {
      console.error(`secret-guard: ${rel} appears to contain: ${hits.join('; ')}. Remove it, rotate the key if it was real, and read it from the environment instead.`)
      process.exit(1)
    }
    return
  }
  console.error('usage: secret-guard.mjs pre | file <path>')
  process.exit(64)
}

main()
