#!/usr/bin/env node
// Secret scanner (CLAUDE.md §21; Kiro "Pre-tool Guard" / secret-protection hook; CI gate).
//   node scripts/secret-scan.mjs                  scan the whole repo
//   node scripts/secret-scan.mjs a.ts b.json      scan only these files (what a save-hook passes)
//   node scripts/secret-scan.mjs --check-path worker/secrets.ts   path guard only: exit 1 for a secret-bearing path
// Exit 0 = clean, 1 = findings (file:line  rule  redacted-match), 2 = usage error.
// Suppress a deliberate false positive by putting `secret-scan:ignore` on the same line.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve, sep, basename, extname } from 'node:path'
import { fileURLToPath } from 'node:url'

const SKIP_DIRS = new Set(['node_modules', 'dist', 'scratch', 'possessed-film', 'possessed-walkthrough', 'possessed-devpost', '_possessed_snapshots', '.git', '.wrangler', 'coverage', 'test-results', 'playwright-report', '.remember', '__fixtures__'])
const SKIP_FILES = new Set(['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock'])
// Local-only secret files are gitignored by policy (.gitignore); they legitimately hold secrets.
const LOCAL_SECRET_FILE = /^(\.dev\.vars|\.env(\.(?!example$)[^/]+)?)$/
const BINARY_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.glb', '.gltf', '.bin', '.wasm', '.tflite', '.mind', '.pdf', '.woff', '.woff2', '.ttf', '.mp3', '.mp4', '.ogg', '.wav', '.blend', '.zip', '.onnx'])
const MAX_BYTES = 1_000_000

// Path guard: an agent must never write these (secrets live in Worker env only).
const FORBIDDEN_PATHS = [/(^|\/)worker\/secrets[^/]*$/i, /(^|\/)\.dev\.vars$/, /(^|\/)\.env(\.(?!example$)[^/]+)?$/, /\.(pem|p12|pfx)$/i, /(^|\/)id_(rsa|ed25519|ecdsa)$/]

const RULES = [
  { id: 'google-api-key', re: /AIza[0-9A-Za-z_-]{35}/g },
  { id: 'anthropic-key', re: /sk-ant-[A-Za-z0-9_-]{20,}/g },
  { id: 'openai-key', re: /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{32,}/g },
  { id: 'aws-access-key-id', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { id: 'aws-secret-key', re: /aws_?secret_?access_?key["'\s:=]+[A-Za-z0-9/+=]{40}\b/gi },
  { id: 'github-token', re: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/g },
  { id: 'slack-token', re: /\bxox[abprs]-[A-Za-z0-9-]{10,}/g },
  { id: 'private-key-block', re: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY(?: BLOCK)?-----/g },
]

// Generic backstop: NAME_KEY / *_TOKEN / *SECRET* / *PASSWORD* assigned a high-entropy literal.
const GENERIC_RE = /([A-Za-z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD)[A-Za-z0-9_]*)["'`]?\s*[:=]\s*["'`]?([A-Za-z0-9+/_=.-]{20,})["'`]?/gi
// A real key never contains a 10-char alphabet/digit run: that is a hand-typed fake (test fixtures).
const FAKE_RUN = /abcdefghij|ABCDEFGHIJ|0123456789|1234567890/
const PLACEHOLDER = /example|your[_-]|xxx|changeme|placeholder|dummy|sample|test|fake|redacted|replace|<|\$\{|process\.env|import\.meta/i

const VITE_USE_RE = /import\.meta\.env\.(VITE_\w*(?:KEY|TOKEN|SECRET|PASSWORD|PRIVATE)\w*)/g
const VITE_DEF_RE = /^\s*(?:export\s+)?(VITE_\w*(?:KEY|TOKEN|SECRET|PASSWORD|PRIVATE)\w*)\s*=/g

export function entropy(s) {
  const f = new Map()
  for (const c of s) f.set(c, (f.get(c) ?? 0) + 1)
  let h = 0
  for (const n of f.values()) h -= (n / s.length) * Math.log2(n / s.length)
  return h
}

const redact = (s) => (s.length <= 8 ? '***' : `${s.slice(0, 4)}…(${s.length} chars)`)

/** @returns {{file:string,line:number,rule:string,text:string}[]} */
export function scanText(text, file, { inSrc = false } = {}) {
  const out = []
  text.split(/\r?\n/).forEach((ln, i) => {
    if (ln.includes('secret-scan:ignore')) return
    const add = (rule, m) => !FAKE_RUN.test(m) && out.push({ file, line: i + 1, rule, text: redact(m) })
    for (const r of RULES) for (const m of ln.matchAll(r.re)) add(r.id, m[0])
    for (const m of ln.matchAll(GENERIC_RE)) {
      const v = m[2]
      if (PLACEHOLDER.test(v) || PLACEHOLDER.test(m[0]) || /^(https?:|\.{0,2}\/)/.test(v)) continue
      if (/\d/.test(v) && /[A-Za-z]/.test(v) && entropy(v) >= 3.7) add('high-entropy-secret-assignment', v)
    }
    if (inSrc) for (const m of ln.matchAll(VITE_USE_RE)) out.push({ file, line: i + 1, rule: 'vite-secret-in-client', text: m[1] })
    for (const m of ln.matchAll(VITE_DEF_RE)) out.push({ file, line: i + 1, rule: 'vite-secret-definition', text: m[1] })
  })
  return out
}

export function pathForbidden(p) {
  const norm = p.replace(/\\/g, '/')
  return FORBIDDEN_PATHS.some((re) => re.test(norm))
}

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) yield* walk(p)
    else yield p
  }
}

export function scanFile(abs, root) {
  const name = basename(abs)
  if (SKIP_FILES.has(name) || LOCAL_SECRET_FILE.test(name) || BINARY_EXT.has(extname(abs).toLowerCase())) return []
  let st
  try {
    st = statSync(abs)
  } catch {
    return []
  }
  if (!st.isFile() || st.size > MAX_BYTES) return []
  const rel = relative(root, abs).split(sep).join('/')
  return scanText(readFileSync(abs, 'utf8'), rel, { inSrc: rel.startsWith('src/') })
}

export function scanRoot(root, files) {
  const list = files?.length ? files.map((f) => resolve(root, f)) : [...walk(root)]
  return list.flatMap((f) => scanFile(f, root))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const ci = args.indexOf('--check-path')
  if (ci >= 0) {
    const p = args[ci + 1]
    if (!p) {
      console.error('usage: --check-path <path>')
      process.exit(2)
    }
    if (pathForbidden(p)) {
      console.error(`secret-scan: BLOCKED write to secret-bearing path: ${p}`)
      process.exit(1)
    }
    process.exit(0)
  }
  const ri = args.indexOf('--root')
  const root = resolve(ri >= 0 ? args[ri + 1] : '.')
  const files = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--root')
  const findings = scanRoot(root, files)
  for (const f of findings) console.log(`${f.file}:${f.line}  ${f.rule}  ${f.text}`)
  console.log(findings.length ? `\nsecret-scan: ${findings.length} finding(s)` : 'secret-scan: clean')
  process.exit(findings.length ? 1 : 0)
}
