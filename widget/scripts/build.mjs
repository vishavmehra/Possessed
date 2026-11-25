// Build widget/dist/possessed-widget.js with the root's installed Rolldown (the bundler inside Vite 8), then
// measure it and enforce the size budget and the no-secrets rule. Run from anywhere: node widget/scripts/build.mjs
import { build } from 'rolldown'
import { readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'

// Engineering-judgement budget for a third-party embed (see .kiro/specs/website-widget/design.md).
export const BUDGET = { rawBytes: 12 * 1024, gzipBytes: 5 * 1024 }
const SECRET_PATTERNS = [/sk-[A-Za-z0-9]{16,}/, /AIza[0-9A-Za-z_-]{20,}/, /api[_-]?key/i, /Bearer\s/, /-----BEGIN/]

const root = fileURLToPath(new URL('..', import.meta.url))
const out = `${root}dist/possessed-widget.js`

await build({
  cwd: root,
  input: `${root}src/index.ts`,
  platform: 'browser',
  logLevel: 'warn',
  output: {
    file: out,
    format: 'iife',
    minify: true,
    sourcemap: false,
    comments: { legal: false },
  },
})

const code = readFileSync(out)
const raw = statSync(out).size
const gzip = gzipSync(code, { level: 9 }).length
const brotli = brotliCompressSync(code, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length
const kb = (n) => `${(n / 1024).toFixed(2)} KB (${n} B)`
console.log(`possessed-widget.js  raw ${kb(raw)}  gzip ${kb(gzip)}  brotli ${kb(brotli)}`)
console.log(`budget               raw ${kb(BUDGET.rawBytes)}  gzip ${kb(BUDGET.gzipBytes)}`)

const failures = []
if (raw > BUDGET.rawBytes) failures.push(`raw size ${raw} B exceeds ${BUDGET.rawBytes} B`)
if (gzip > BUDGET.gzipBytes) failures.push(`gzip size ${gzip} B exceeds ${BUDGET.gzipBytes} B`)
const text = code.toString('utf8')
for (const re of SECRET_PATTERNS) if (re.test(text)) failures.push(`bundle matches secret pattern ${re}`)
if (failures.length) {
  console.error(`widget build FAILED:\n  ${failures.join('\n  ')}`)
  process.exit(1)
}
console.log('widget build OK: within budget, no secret patterns')
