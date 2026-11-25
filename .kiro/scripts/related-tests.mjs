#!/usr/bin/env node
// Kiro hook helper (.kiro/hooks/pbt-on-save.json): run only the vitest files that import the file the agent just saved.
//   node .kiro/scripts/related-tests.mjs                reads the saved path from the hook's STDIN JSON (see hook-input.mjs)
//   node .kiro/scripts/related-tests.mjs shared/x.ts    manual run
// Never falls back to the whole suite (shared machine): no path found = nothing runs, exit 0.
// Uses node + vitest.mjs directly: the `npx vitest` wrapper does not exit on the owner's machine (docs/_handoff/ARENA.md).
// Exit 0 = tests passed or nothing to run (stdout tail goes to the agent); exit 1 = failure (output on stderr, as Kiro expects).
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { relative, resolve, sep } from 'node:path'
import { readPayload, savedFilePath } from './hook-input.mjs'

const file = process.argv[2] ?? savedFilePath(readPayload())
if (!file) {
  console.log('related-tests: the hook payload carried no saved file path, so nothing was run (this script never runs the full suite).')
  process.exit(0)
}
const rel = relative(process.cwd(), resolve(file)).split(sep).join('/')
if (!/^(src\/engine|shared)\/.+\.ts$/.test(rel)) {
  console.log(`related-tests: ${rel} is outside src/engine and shared, skipped.`)
  process.exit(0)
}
const vitest = 'node_modules/vitest/vitest.mjs'
if (!existsSync(vitest)) {
  console.error(`related-tests: ${vitest} not found; run npm install first.`)
  process.exit(1)
}
const r = spawnSync(process.execPath, [vitest, 'related', rel, '--run', '--passWithNoTests'], { encoding: 'utf8', timeout: 280_000, maxBuffer: 16 * 1024 * 1024 })
const out = `${r.stdout ?? ''}${r.stderr ?? ''}`
const tail = out.split('\n').slice(-25).join('\n')
if (r.status === 0) {
  console.log(`related-tests: vitest related ${rel} passed.\n${tail}`)
  process.exit(0)
}
console.error(`related-tests: vitest related ${rel} FAILED (exit ${r.status ?? r.signal}).\n${out.split('\n').slice(-80).join('\n')}`)
process.exit(1)
