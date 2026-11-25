// node --test scripts/bundle-budget.test.mjs — runs against a fake dist/ written to a temp dir (random bytes ≈ incompressible, so gz ≈ raw).
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { checkBudgets, render, globRe } from './bundle-budget.mjs'

const budgets = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'budgets.json'), 'utf8'))
const kb = (n) => randomBytes(n * 1024)

function fakeDist(sizesKB) {
  const d = mkdtempSync(join(tmpdir(), 'dist-'))
  mkdirSync(join(d, 'assets/demo'), { recursive: true })
  const w = (rel, buf) => writeFileSync(join(d, rel), buf)
  w('index.html', '<!doctype html><script type="module" crossorigin src="/assets/index-aaa.js"></script><link rel="modulepreload" crossorigin href="/assets/react-bbb.js"><link rel="stylesheet" href="/assets/index-ccc.css">')
  w('assets/index-aaa.js', kb(sizesKB.entry))
  w('assets/react-bbb.js', kb(sizesKB.preload))
  w('assets/CryptPage-ddd.js', kb(sizesKB.route))
  w('assets/index-ccc.css', kb(sizesKB.css ?? 10))
  w('assets/demo/zap-can.png', kb(sizesKB.png))
  w('assets/model.glb', kb(sizesKB.glb))
  return d
}

const ok = { entry: 60, preload: 120, route: 150, png: 300, glb: 900 }

test('within budget -> no failures, initial JS = entry + modulepreload', () => {
  const r = checkBudgets(fakeDist(ok), budgets)
  assert.equal(r.failures.length, 0, render(r))
  assert.deepEqual(r.initialJs.sort(), ['assets/index-aaa.js', 'assets/react-bbb.js'])
  const init = r.rows[0]
  assert.ok(init.actual > 175 && init.actual < 190, `initial ${init.actual}`)
})

test('over budget: initial JS, route chunk, PNG and GLB each fail by name', () => {
  const r = checkBudgets(fakeDist({ entry: 200, preload: 100, route: 450, png: 700, glb: 2700 }), budgets)
  const failed = r.failures.map((f) => f.label)
  assert.ok(failed.some((l) => l.startsWith('initial JS')), failed.join('|'))
  assert.ok(failed.some((l) => l.includes('CryptPage-ddd.js')))
  assert.ok(failed.some((l) => l.includes('assets/demo/zap-can.png')))
  assert.ok(failed.some((l) => l.includes('assets/model.glb')))
  assert.match(render(r), /FAIL .*assets\/model\.glb/)
})

test('per-chunk override raises one chunk limit', () => {
  const b = { ...budgets, js: { ...budgets.js, chunkOverridesGzKB: { 'assets/Crypt*.js': 500 } } }
  const r = checkBudgets(fakeDist({ ...ok, route: 450 }), b)
  assert.ok(!r.failures.some((f) => f.label.includes('CryptPage')))
})

test('missing index.html throws a clear error', () => {
  assert.throws(() => checkBudgets(mkdtempSync(join(tmpdir(), 'empty-')), budgets), /run a build first/)
})

test('globRe', () => {
  assert.ok(globRe('**/*.glb').test('a/b/c.glb') && globRe('**/*.glb').test('c.glb'))
  assert.ok(globRe('assets/demo/*.png').test('assets/demo/x.png'))
  assert.ok(!globRe('assets/demo/*.png').test('assets/demo/sub/x.png'))
})
