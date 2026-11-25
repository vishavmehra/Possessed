#!/usr/bin/env node
// Bundle budget report for Kiro (see .kiro/hooks/bundle-budget.json). Does NOT build; run `npm run build` first.
//   node .kiro/scripts/bundle-budget.mjs [--dist dist] [--budget .kiro/bundle-budget.json]
// "Initial JS" = the <script src> and modulepreload files referenced by dist/index.html (gzip level 9).
// Fails (exit 1) only when .kiro/bundle-budget.json sets a numeric limit AND it is exceeded.
// No limit is defined by the project docs (docs/19 6.3 forbids inventing one): measure first, then set it.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

const arg = (name, dflt) => {
  const i = process.argv.indexOf(name)
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : dflt
}
const dist = arg('--dist', 'dist')
const budgetFile = arg('--budget', '.kiro/bundle-budget.json')
const kb = (n) => `${(n / 1024).toFixed(1)} KB`

if (!existsSync(join(dist, 'index.html'))) {
  console.log(`bundle-budget: no ${dist}/index.html. Run "npm run build" first (this script never builds).`)
  process.exit(0)
}

const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]))
const assets = walk(dist)
  .filter((f) => /\.(js|css|wasm)$/.test(f))
  .map((f) => ({ file: f.slice(dist.length + 1).replaceAll('\\', '/'), raw: statSync(f).size, gz: gzipSync(readFileSync(f), { level: 9 }).length }))
  .sort((a, b) => b.gz - a.gz)

const html = readFileSync(join(dist, 'index.html'), 'utf8')
const initial = new Set([...html.matchAll(/<(?:script|link)[^>]+(?:src|href)="([^"]+\.js)"[^>]*>/g)].map((m) => m[1].replace(/^\.?\//, '')))
const initialAssets = assets.filter((a) => initial.has(a.file))
const initialGz = initialAssets.reduce((s, a) => s + a.gz, 0)
const built = new Date(statSync(join(dist, 'index.html')).mtimeMs).toISOString()

console.log(`bundle-budget: ${dist}/ built ${built} (check it is fresh)`)
console.log(`initial JS (index.html scripts + modulepreload): ${initialAssets.length} files, ${kb(initialGz)} gzip`)
console.log('top contributors (gzip):')
for (const a of assets.slice(0, 10)) console.log(`  ${kb(a.gz).padStart(10)}  ${a.file}${initial.has(a.file) ? '  [initial]' : ''}`)

let limit = null
if (existsSync(budgetFile)) {
  try {
    limit = JSON.parse(readFileSync(budgetFile, 'utf8')).initialJsGzipBytes ?? null
  } catch {
    console.log(`bundle-budget: ${budgetFile} is not valid JSON; ignoring.`)
  }
}
if (typeof limit !== 'number') {
  console.log(`bundle-budget: no budget set (${budgetFile} initialJsGzipBytes is null/absent). Reporting only; record the measured size in docs/14 before enforcing.`)
  process.exit(0)
}
if (initialGz > limit) {
  console.error(`bundle-budget: FAIL initial JS ${kb(initialGz)} gzip exceeds budget ${kb(limit)} by ${kb(initialGz - limit)}.`)
  process.exit(1)
}
console.log(`bundle-budget: OK ${kb(initialGz)} <= ${kb(limit)}`)
