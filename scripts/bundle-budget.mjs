#!/usr/bin/env node
// Bundle budget gate (Kiro "Bundle Budget" hook + CI). Reads dist/ AFTER a build; never builds.
//   node scripts/bundle-budget.mjs [--dist dist] [--budgets scripts/budgets.json] [--json]
// Exit 0 = within budget, 1 = over budget (table + top contributors), 2 = dist/budgets unreadable.
// Budgets are PROPOSED (docs define none) — see scripts/budgets.json.
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { gzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'

const KB = 1024
const gz = (buf) => gzipSync(buf, { level: 9 }).length

function* walk(dir) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) yield* walk(p)
    else yield p
  }
}

// tiny glob: ** = any depth, * = within a segment
export const globRe = (g) =>
  new RegExp('^' + g.replace(/\*\*\/|\*\*|\*|[.+^${}()|[\]\\]/g, (t) => (t === '**/' ? '(?:.*/)?' : t === '**' ? '.*' : t === '*' ? '[^/]*' : '\\' + t)) + '$')

const relHref = (h) => h.replace(/^(\.\/|\/)+/, '').split(/[?#]/)[0]

export function checkBudgets(distDir, budgets) {
  const index = join(distDir, 'index.html')
  if (!existsSync(index)) throw new Error(`no ${index} — run a build first`)
  const html = readFileSync(index, 'utf8')

  const files = [...walk(distDir)].map((abs) => {
    const rel = abs.slice(distDir.length + 1).split(sep).join('/')
    const buf = readFileSync(abs)
    const compressible = /\.(js|mjs|css|html|json|svg)$/.test(rel)
    return { rel, raw: buf.length, gz: compressible ? gz(buf) : buf.length }
  })
  const byRel = new Map(files.map((f) => [f.rel, f]))

  // initial JS = module entry script + modulepreload links
  const initial = new Set()
  for (const m of html.matchAll(/<script[^>]*type="module"[^>]*src="([^"]+)"/g)) initial.add(relHref(m[1]))
  for (const m of html.matchAll(/<link[^>]*rel="modulepreload"[^>]*href="([^"]+)"/g)) initial.add(relHref(m[1]))
  const initialJs = [...initial].filter((r) => /\.m?js$/.test(r))

  const js = files.filter((f) => /\.m?js$/.test(f.rel))
  const css = files.filter((f) => f.rel.endsWith('.css'))
  const rows = [] // { label, actual, limit, unit, ok }
  const row = (label, actual, limit) => rows.push({ label, actual, limit, ok: actual <= limit })

  const initialGz = initialJs.reduce((s, r) => s + (byRel.get(r)?.gz ?? 0), 0)
  row(`initial JS gz (${initialJs.length} file${initialJs.length === 1 ? '' : 's'}: entry + modulepreload)`, initialGz / KB, budgets.js.initialGzKB)

  const overrides = Object.entries(budgets.js.chunkOverridesGzKB ?? {}).map(([g, kb]) => [globRe(g), kb])
  for (const f of js.filter((f) => !initialJs.includes(f.rel)).sort((a, b) => b.gz - a.gz)) {
    const limit = overrides.find(([re]) => re.test(f.rel))?.[1] ?? budgets.js.chunkGzKB
    if (f.gz / KB > limit * 0.5 || f.gz / KB > limit) row(`chunk ${f.rel} gz`, f.gz / KB, limit) // only list chunks >= 50% of limit (+ any failures)
  }
  row('total JS gz', js.reduce((s, f) => s + f.gz, 0) / KB, budgets.js.totalGzKB)
  row('total CSS gz', css.reduce((s, f) => s + f.gz, 0) / KB, budgets.css.totalGzKB)

  for (const rule of budgets.files ?? []) {
    const re = globRe(rule.glob)
    for (const f of files.filter((f) => re.test(f.rel))) {
      const actual = (rule.measure === 'gzip' ? f.gz : f.raw) / KB
      if (actual > rule.maxKB * 0.5 || actual > rule.maxKB) row(`${f.rel} (${rule.measure ?? 'raw'})`, actual, rule.maxKB) // list the heavy ones; see `all`
    }
  }
  const top = [...js].sort((a, b) => b.gz - a.gz).slice(0, 5).map((f) => ({ file: f.rel, gzKB: +(f.gz / KB).toFixed(1) }))
  return { rows, failures: rows.filter((r) => !r.ok), top, all: files, initialJs }
}

const fmt = (n) => (n >= 100 ? n.toFixed(0) : n.toFixed(1)).padStart(7)

export function render(res) {
  const w = Math.max(...res.rows.map((r) => r.label.length))
  const lines = res.rows.map((r) => `${r.ok ? 'PASS' : 'FAIL'}  ${r.label.padEnd(w)}  ${fmt(r.actual)} KB / ${r.limit} KB`)
  lines.push('', 'top JS contributors (gz): ' + res.top.map((t) => `${t.file} ${t.gzKB}KB`).join(' | '))
  const total = res.all.reduce((s, f) => s + f.raw, 0)
  lines.push(`dist: ${res.all.length} files, ${(total / KB / KB).toFixed(1)} MB raw`)
  lines.push(res.failures.length ? `bundle-budget: ${res.failures.length} budget(s) exceeded (PROPOSED budgets, scripts/budgets.json)` : 'bundle-budget: within budget')
  return lines.join('\n')
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2)
  const opt = (n, d) => (a.includes(n) ? a[a.indexOf(n) + 1] : d)
  const here = fileURLToPath(new URL('.', import.meta.url))
  try {
    const budgets = JSON.parse(readFileSync(resolve(opt('--budgets', join(here, 'budgets.json'))), 'utf8'))
    const res = checkBudgets(resolve(opt('--dist', 'dist')), budgets)
    console.log(a.includes('--json') ? JSON.stringify({ rows: res.rows, top: res.top }, null, 2) : render(res))
    process.exit(res.failures.length ? 1 : 0)
  } catch (e) {
    console.error(`bundle-budget: ${e.message}`)
    process.exit(2)
  }
}
