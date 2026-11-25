#!/usr/bin/env node
// Self-check for the Kiro hook helper scripts: node .kiro/scripts/hooks.selftest.mjs   (no vitest run, no network, ~1 s)
// Proves the SCRIPTS behave on synthetic payloads. It does NOT prove Kiro sends these payloads: that needs a real hook run
// (docs/kirojournal.md section 4). Fake keys are built at runtime so this file never contains a key-shaped literal.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { savedFilePath } from './hook-input.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const guard = join(here, 'secret-guard.mjs')
const related = join(here, 'related-tests.mjs')
const FAKE_KEY = 'AIza' + '0123456789abcdefghijklmnopqrstuvwxy'
const run = (script, args, payload, cwd = resolve(here, '..', '..')) =>
  spawnSync(process.execPath, [script, ...args], { input: payload === undefined ? '' : JSON.stringify(payload), cwd, encoding: 'utf8' })
let n = 0
const ok = (name, fn) => {
  fn()
  n++
  console.log(`  ok   ${name}`)
}

ok('savedFilePath reads the plausible key spellings', () => {
  assert.equal(savedFilePath({ file_path: 'a.ts' }), 'a.ts')
  assert.equal(savedFilePath({ tool_input: { path: 'b.ts' } }), 'b.ts')
  assert.equal(savedFilePath({ event: { filePath: 'c.ts' } }), 'c.ts')
  assert.equal(savedFilePath({ nested: { saved_file: 'd.ts' } }), 'd.ts')
  assert.equal(savedFilePath({ session_id: 'x', cwd: 'y' }), undefined)
  assert.equal(savedFilePath(null), undefined)
})

ok('pre guard blocks a write to .env (exit 2, reason on stderr, no secret echoed)', () => {
  const r = run(guard, ['pre'], { tool_name: 'fs_write', tool_input: { path: '.env', text: 'A=1' } })
  assert.equal(r.status, 2)
  assert.match(r.stderr, /protected path/)
})
ok('pre guard allows .env.example', () => {
  assert.equal(run(guard, ['pre'], { tool_input: { path: '.env.example', text: 'GEMINI_API_KEY=' } }).status, 0)
})
ok('pre guard blocks a key written under src/ and never prints it', () => {
  const r = run(guard, ['pre'], { path: 'src/x.ts', text: `const k = "${FAKE_KEY}"` })
  assert.equal(r.status, 2)
  assert.ok(!r.stderr.includes(FAKE_KEY))
})
ok('pre guard works when the fields sit outside tool_input (layout is unverified)', () => {
  assert.equal(run(guard, ['pre'], { tool_input: {}, path: 'worker/secrets.ts', text: 'x' }).status, 2)
})
ok('pre guard ignores a key-shaped string in a doc path', () => {
  assert.equal(run(guard, ['pre'], { path: 'docs/notes.md', text: FAKE_KEY }).status, 0)
})
ok('pre guard blocks a shell command containing a key (no path = fail closed)', () => {
  assert.equal(run(guard, ['pre'], { command: `curl -H "x-goog-api-key: ${FAKE_KEY}" https://example.test` }).status, 2)
})
ok('pre guard passes an ordinary write', () => {
  assert.equal(run(guard, ['pre'], { tool_input: { path: 'src/ok.ts', text: 'export const a = 1' } }).status, 0)
})

ok('file mode reads the path from stdin and reports a saved key (exit 1)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiro-selftest-'))
  mkdirSync(join(dir, 'src'))
  writeFileSync(join(dir, 'src', 'leak.ts'), `export const k = "${FAKE_KEY}"\n`)
  writeFileSync(join(dir, 'src', 'clean.ts'), 'export const k = 1\n')
  assert.equal(run(guard, ['file'], { file_path: 'src/leak.ts' }, dir).status, 1)
  assert.equal(run(guard, ['file'], { file_path: 'src/clean.ts' }, dir).status, 0)
  assert.equal(run(guard, ['file'], {}, dir).status, 0)
})

ok('related-tests runs nothing without a path or outside engine/shared (exit 0, no vitest)', () => {
  const a = run(related, [], {})
  assert.equal(a.status, 0)
  assert.match(a.stdout, /no saved file path/)
  const b = run(related, ['docs/readme.ts'], undefined)
  assert.equal(b.status, 0)
  assert.match(b.stdout, /skipped/)
})

// ---- static checks of the config files against the schema documented at kiro.dev (hooks, custom agents, MCP). Verified 2026-11-25.
const kiro = resolve(here, '..')
const json = (p) => JSON.parse(readFileSync(p, 'utf8'))
const TRIGGERS = new Set(['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Stop', 'PostFileCreate', 'PostFileSave', 'PostFileDelete', 'PreTaskExec', 'PostTaskExec'])

ok('every .kiro/hooks/*.json follows the documented v1 hook schema and its regex compiles', () => {
  const names = new Set()
  for (const f of readdirSync(join(kiro, 'hooks')).filter((x) => x.endsWith('.json'))) {
    const d = json(join(kiro, 'hooks', f))
    assert.equal(d.version, 'v1', f)
    assert.ok(Array.isArray(d.hooks) && d.hooks.length > 0, f)
    for (const h of d.hooks) {
      assert.ok(h.name && !names.has(h.name), `${f}: unique name`)
      names.add(h.name)
      assert.ok(TRIGGERS.has(h.trigger), `${f}: trigger ${h.trigger}`)
      assert.ok(['command', 'agent'].includes(h.action?.type), `${f}: action.type`)
      assert.ok(h.action.type === 'command' ? h.action.command : h.action.prompt, `${f}: action body`)
      assert.ok(!(h.action.command ?? '').includes('{{'), `${f}: no undocumented {{placeholder}}`)
      if (h.matcher && /^Post(FileSave|FileCreate|FileDelete)$/.test(h.trigger)) new RegExp(h.matcher)
      if (h.timeout !== undefined) assert.ok(Number.isInteger(h.timeout) && h.timeout >= 0, `${f}: timeout`)
      const script = /node (\S+\.mjs)/.exec(h.action.command ?? '')?.[1]
      if (script) assert.ok(existsSync(resolve(kiro, '..', script)), `${f}: ${script} exists`)
    }
  }
})

ok('the file matchers hit the intended paths on Windows and POSIX separators', () => {
  const pbt = new RegExp(json(join(kiro, 'hooks', 'pbt-on-save.json')).hooks[0].matcher)
  const win = (...parts) => parts.join(String.fromCharCode(92)) // a backslash path, built without escape sequences
  for (const hit of ['src/engine/rig/mesh.ts', win('src', 'engine', 'voice', 'visemes.ts'), 'shared/cacheKey.ts', win('D:', 'x', 'Possessed', 'shared', 'arena', 'room.ts')]) assert.ok(pbt.test(hit), hit)
  for (const miss of ['src/rituals/summon/SummonPage.tsx', 'worker/src/index.ts', 'shared/readme.md']) assert.ok(!pbt.test(miss), miss)
})

ok('custom agents are valid JSON with ownership text and resolvable steering resources', () => {
  const files = readdirSync(join(kiro, 'agents')).filter((x) => x.endsWith('.json'))
  assert.deepEqual(files.sort(), ['animator.json', 'copywriter.json', 'fusion-scientist.json', 'qa-exorcist.json'])
  for (const f of files) {
    const a = json(join(kiro, 'agents', f))
    assert.ok(a.name && a.description && a.prompt.includes('OWNED PATHS'), f)
    assert.ok(Array.isArray(a.tools) && a.tools.length > 0, f)
    for (const r of a.resources) assert.ok(existsSync(resolve(kiro, 'agents', r.replace('file://', ''))), `${f}: ${r}`)
  }
})

ok('.kiro/settings/mcp.json registers possessed-mcp, and the server entry point exists', () => {
  const m = json(join(kiro, 'settings', 'mcp.json')).mcpServers['possessed-mcp']
  assert.equal(m.command, 'node')
  assert.ok(existsSync(resolve(kiro, '..', m.args[0])))
  assert.ok(m.autoApprove.every((x) => typeof x === 'string'))
})

console.log(`hooks selftest: ${n} checks passed`)
