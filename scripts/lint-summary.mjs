#!/usr/bin/env node
// Summarise an ESLint JSON report by owner area (first two path segments: src/engine, src/rituals, shared, worker...) and rule.
//   npx eslint . -f json | node scripts/lint-summary.mjs            (stdin)
//   npx eslint . -f json -o lint.json; node scripts/lint-summary.mjs lint.json [--files]   (--files: list files with errors)
// Prints a table, then errors per rule. Exit 0 always: it reports, `eslint` itself is the gate.
import { readFileSync } from 'node:fs'
import { relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

export function summarise(results, root = process.cwd()) {
  const areas = new Map()
  const rules = new Map()
  const files = []
  for (const r of results) {
    const rel = relative(root, r.filePath).split(sep).join('/')
    const parts = rel.split('/')
    const key = ['src', 'shared'].includes(parts[0]) && parts.length > 2 ? `${parts[0]}/${parts[1]}` : parts.length > 1 ? parts[0] : '(root)'
    const a = areas.get(key) ?? { errors: 0, warnings: 0, files: 0 }
    a.errors += r.errorCount
    a.warnings += r.warningCount
    if (r.errorCount + r.warningCount) a.files++
    areas.set(key, a)
    if (r.errorCount) files.push({ rel, errors: r.errorCount })
    for (const m of r.messages) {
      const id = m.ruleId ?? 'parse/other'
      const x = rules.get(id) ?? { errors: 0, warnings: 0 }
      m.severity === 2 ? x.errors++ : x.warnings++
      rules.set(id, x)
    }
  }
  return { areas, rules, files }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : null
  const { areas, rules, files } = summarise(JSON.parse(readFileSync(arg ?? 0, 'utf8')))
  const rows = [...areas].filter(([, a]) => a.errors + a.warnings).sort((a, b) => b[1].errors - a[1].errors || b[1].warnings - a[1].warnings)
  const tot = rows.reduce((s, [, a]) => ({ e: s.e + a.errors, w: s.w + a.warnings }), { e: 0, w: 0 })
  console.log('area'.padEnd(28) + 'errors'.padStart(8) + 'warnings'.padStart(10) + 'files'.padStart(7))
  for (const [k, a] of rows) console.log(k.padEnd(28) + String(a.errors).padStart(8) + String(a.warnings).padStart(10) + String(a.files).padStart(7))
  console.log('TOTAL'.padEnd(28) + String(tot.e).padStart(8) + String(tot.w).padStart(10))
  console.log('\nrule'.padEnd(46) + 'errors'.padStart(8) + 'warnings'.padStart(10))
  for (const [k, x] of [...rules].sort((a, b) => b[1].errors - a[1].errors || b[1].warnings - a[1].warnings).slice(0, 15))
    console.log(k.padEnd(45) + String(x.errors).padStart(8) + String(x.warnings).padStart(10))
  if (process.argv.includes('--files')) for (const f of files.sort((a, b) => b.errors - a.errors)) console.log(`${String(f.errors).padStart(4)}  ${f.rel}`)
}
