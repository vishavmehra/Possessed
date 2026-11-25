// node --test scripts/secret-scan.test.mjs   (no deps; keys are assembled at runtime so nothing key-shaped is committed)
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { scanText, scanRoot, pathForbidden, entropy } from './secret-scan.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const ALPHA = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789'
const rnd = (n) => Array.from({ length: n }, (_, i) => ALPHA[(i * 7 + 3) % ALPHA.length]).join('')
const rules = (t, o) => scanText(t, 'x.ts', o).map((f) => f.rule)

test('known provider keys are caught', () => {
  assert.deepEqual(rules(`const k = "${'AI' + 'za'}${rnd(35)}"`), ['google-api-key'])
  assert.ok(rules(`k="${'sk' + '-ant-api03-'}${rnd(40)}"`).includes('anthropic-key'))
  assert.ok(rules(`k="${'sk' + '-'}${rnd(40)}"`).includes('openai-key'))
  assert.deepEqual(rules(`id ${'AK' + 'IA'}Q7XR2M9TZ4KJ8WBN`), ['aws-access-key-id'])
  assert.ok(rules(`${'ghp' + '_'}${rnd(36)}`).includes('github-token'))
  assert.deepEqual(rules('-----BEGIN ' + 'PRIVATE KEY-----'), ['private-key-block'])
})

test('generic *_KEY / *_TOKEN / *SECRET assignment of a high-entropy literal', () => {
  const v = 'q9X3vLk2Zp8TnR5wYb7Hc4Jd1'
  assert.ok(entropy(v) > 3.7)
  assert.deepEqual(rules(`const SERVICE_TOKEN = "${v}"`), ['high-entropy-secret-assignment'])
  assert.deepEqual(rules(`MY_SECRET=${v}`), ['high-entropy-secret-assignment'])
})

test('false positives stay quiet', () => {
  assert.deepEqual(rules("const cacheKey = 'possessed-settings-key-v1'"), [])
  assert.deepEqual(rules('const API_KEY = process.env.AI_PROVIDER_API_KEY'), [])
  assert.deepEqual(rules("const GOOGLE_API_KEY = 'your-google-api-key-here'"), [])
  assert.deepEqual(rules("const tokenUrl = 'https://x.dev/oauth/token/abcdefghijklmnop123'"), [])
})

test('hand-typed fake keys (alphabet runs) are ignored', () => {
  assert.deepEqual(rules('The key is ' + 'sk' + '-abcdefghijklmnopqrstuvwxyz123456.'), [])
})

test('inline ignore marker', () => {
  assert.deepEqual(rules(`const k = "${'AI' + 'za'}${rnd(35)}" // secret-scan:ignore`), [])
})

test('VITE_*KEY* use is only an error inside src/', () => {
  const t = 'const a = import.meta.env.VITE_GEMINI_API_KEY'
  assert.deepEqual(rules(t, { inSrc: true }), ['vite-secret-in-client'])
  assert.deepEqual(rules(t, { inSrc: false }), [])
  assert.deepEqual(rules('const a = import.meta.env.VITE_APP_NAME', { inSrc: true }), [])
})

test('fixture repos', () => {
  assert.deepEqual(scanRoot(join(here, '__fixtures__/clean')), [])
  const leak = scanRoot(join(here, '__fixtures__/vite-leak')).map((f) => `${f.file}:${f.line}:${f.rule}`)
  assert.deepEqual(leak.sort(), ['.env.example:1:vite-secret-definition', 'src/Leak.tsx:1:vite-secret-in-client'])
})

test('temp tree: reports file:line, redacts, skips node_modules and local env files', () => {
  const d = mkdtempSync(join(tmpdir(), 'ss-'))
  mkdirSync(join(d, 'node_modules/p'), { recursive: true })
  const key = `${'AI' + 'za'}${rnd(35)}`
  writeFileSync(join(d, 'node_modules/p/i.js'), key)
  writeFileSync(join(d, '.dev.vars'), `GEMINI_API_KEY=${key}`)
  writeFileSync(join(d, 'a.ts'), `\n\nexport const k = "${key}"`)
  const f = scanRoot(d)
  assert.equal(f.length, 1)
  assert.deepEqual([f[0].file, f[0].line, f[0].rule], ['a.ts', 3, 'google-api-key'])
  assert.ok(!f[0].text.includes(key), 'match must be redacted in output')
})

test('path guard', () => {
  for (const p of ['worker/secrets.ts', 'worker/secrets.local.json', '.dev.vars', 'worker/.dev.vars', '.env', '.env.local', 'a/key.pem'])
    assert.equal(pathForbidden(p), true, p)
  for (const p of ['.env.example', 'worker/src/index.ts', 'src/state/secrets-ui.ts'])
    assert.equal(pathForbidden(p), false, p)
})
