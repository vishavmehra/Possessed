// Smoke test: spawn the real server over stdio with the SDK client, list tools, call tools, and validate the
// results against the shared Zod contracts. Run: node mcp/tests/smoke.mjs [--no-browser] [--compare]   (exit 0 = pass)
import '../src/register.mjs'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const { FuseResponse, ReelScript, VoiceConfig } = await import('../../shared/schemas.ts')
const bin = fileURLToPath(new URL('../bin/possessed-mcp.mjs', import.meta.url))

const client = new Client({ name: 'possessed-mcp-smoke', version: '0.0.0' })
const stderr = []
const transport = new StdioClientTransport({ command: process.execPath, args: [bin], stderr: 'pipe' })
transport.stderr?.on('data', (d) => stderr.push(String(d)))
await client.connect(transport)

let passed = 0
const check = async (name, fn) => {
  try {
    await fn()
    passed++
    console.log(`  ok   ${name}`)
  } catch (e) {
    console.log(`  FAIL ${name}\n       ${e.message.split('\n').join('\n       ')}`)
    process.exitCode = 1
  }
}
const call = async (name, args = {}) => {
  // browser-backed tools can wait minutes for the shared .shot.lock; the SDK default request timeout is 60 s
  const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 300_000 })
  return { ...r, data: r.structuredContent }
}

const { tools } = await client.listTools()
const names = tools.map((t) => t.name).sort()
console.log(`tools (${names.length}): ${names.join(', ')}`)

await check('lists exactly the implemented tools', () => {
  assert.deepEqual(names, ['check_claims', 'creature_config', 'get_golden_frame', 'inspect_scene', 'list_creatures', 'list_whispers', 'render_creature', 'run_fusion', 'viseme_timeline', 'whisper_insights', 'write_script'])
  for (const t of tools) assert.ok(t.inputSchema && t.description, `${t.name} has a schema and description`)
})
let crypt
await check('list_creatures reads the Demo Crypt (or says it is empty)', async () => {
  const { data } = await call('list_creatures')
  crypt = data
  assert.equal(data.count, data.creatures.length)
  if (data.count === 0) assert.ok(data.note)
  else assert.ok(data.creatures.every((c) => c.isDemo === true && c.productName))
  console.log(`       -> ${data.count} demo creatures`)
})
await check('run_fusion resolves Demo Crypt creatures by id/name (identitySource demo-crypt)', async () => {
  if (!crypt.count) return console.log('       (skipped: crypt empty)')
  const [c1, c2] = crypt.creatures
  const r = await call('run_fusion', { a: c1.id, b: c2.name })
  assert.ok(!r.isError)
  assert.deepEqual(r.data.parents.map((p) => p.identitySource), ['demo-crypt', 'demo-crypt'])
  assert.ok(FuseResponse.safeParse({ concept: r.data.concept, cutPlan: r.data.cutPlan }).success)
})
await check('run_fusion: schema-valid, labelled offline, deterministic', async () => {
  const args = { a: 'ketchup bottle', b: 'energy drink' }
  const r1 = await call('run_fusion', args)
  assert.ok(!r1.isError)
  assert.equal(r1.data.provenance.engine, 'offline-spirit')
  const parsed = FuseResponse.safeParse({ concept: r1.data.concept, cutPlan: r1.data.cutPlan })
  assert.ok(parsed.success, parsed.error?.message)
  assert.ok(r1.data.validation.valid, JSON.stringify(r1.data.validation.checks))
  assert.equal(r1.data.parents[0].identitySource, 'offline-guess')
  const r2 = await call('run_fusion', args)
  assert.deepEqual(r2.data.concept, r1.data.concept)
  console.log(`       -> "${r1.data.concept.name}" (${r1.data.parents.map((p) => p.personality).join(' + ')})`)
})
await check('write_script: schema-valid ReelScript', async () => {
  const { data, isError } = await call('write_script', { format: 'roast_battle', hookStyle: 'joke', creatures: ['ketchup bottle', 'coffee mug'] })
  assert.ok(!isError)
  const parsed = ReelScript.safeParse(data.script)
  assert.ok(parsed.success, parsed.error?.message)
  assert.equal(data.validation.schemaValid, true)
})
await check('check_claims: blocks a medical claim, passes a supported fact', async () => {
  const bad = await call('check_claims', { text: 'This sauce cures diabetes and is clinically proven.' })
  assert.equal(bad.data.ok, false)
  assert.ok(bad.data.reasons.length > 0)
  assert.notEqual(bad.data.safeText, 'This sauce cures diabetes and is clinically proven.')
  const fine = await call('check_claims', { text: 'Shake well before use.' })
  assert.equal(fine.data.ok, true)
})
await check('creature_config: VoiceConfig validates; sliders change the effects', async () => {
  const base = await call('creature_config', { card: 'hype-monster' })
  assert.ok(VoiceConfig.safeParse(base.data.voice).success)
  const hot = await call('creature_config', { card: 'hype-monster', sliders: { drama: 100, sass: 100, energy: 100, spookiness: 0 } })
  assert.ok(hot.data.effects.rate >= base.data.effects.rate)
  const all = await call('creature_config')
  assert.equal(all.data.cards.length, 12)
})
await check('viseme_timeline: ordered, gap-free, ends at durationMs', async () => {
  const { data } = await call('viseme_timeline', { text: 'Hello darling, I am a very dramatic ketchup bottle.', durationMs: 3200 })
  assert.deepEqual(data.validation.violations, [])
  assert.equal(data.timeline[0].startMs, 0)
  assert.ok(Math.abs(data.timeline.at(-1).endMs - 3200) < 0.01)
})
await check('whispers: demo-labelled, scrubbed, insights computed', async () => {
  const productId = crypt.count ? crypt.creatures[0].productId : undefined // ids follow the Demo Crypt, which other agents edit
  const list = await call('list_whispers', { productId, limit: 5 })
  assert.equal(list.data.isDemo, true)
  assert.ok(list.data.label.includes('DEMO'))
  assert.ok(list.data.returned > 0 && list.data.whispers.every((w) => w.isDemo === true))
  const bogus = await call('list_whispers', { productId: 'nope' })
  assert.equal(bogus.data.returned, 0)
  assert.ok(bogus.data.note.includes('known ids'))
  const ins = await call('whisper_insights', { productId })
  assert.equal(ins.data.isDemo, true)
  assert.equal(ins.data.insights.totals.allDemo, true)
  assert.ok(ins.data.insights.totals.questions > 0)
})
/* browser-backed tools: need the shared dev server; skipped (and said so) when it is down or --no-browser is given */
const devUp = !process.argv.includes('--no-browser') && (await fetch(process.env.SHOT_BASE ?? 'http://127.0.0.1:5173', { signal: AbortSignal.timeout(3000) }).then((r) => r.ok, () => false))
await check('get_golden_frame: lists baselines; unknown baseline answers found:false with a hint', async () => {
  const list = await call('get_golden_frame')
  assert.ok(Array.isArray(list.data.baselines) && list.data.routes['lab-creature'] === '/lab/creature')
  const miss = await call('get_golden_frame', { name: 'no-such-frame' })
  assert.equal(miss.data.found, false)
  assert.ok(miss.data.hint.includes('golden-frames.mjs --update'))
  const first = list.data.baselines[0]
  if (first) {
    const hit = await call('get_golden_frame', { name: first })
    assert.equal(hit.data.found, true)
    const img = hit.content.find((c) => c.type === 'image')
    assert.equal(Buffer.from(img.data, 'base64').subarray(1, 4).toString(), 'PNG')
    assert.equal(hit.data.width > 0 && hit.data.height > 0, true)
  } else console.log('       (no baselines recorded yet: found:true path not exercised)')
})
if (devUp) {
  await check('inspect_scene: returns a real PNG of /lab/creature + console log', async () => {
    const r = await call('inspect_scene', { route: '/lab/creature', waitMs: 1500 })
    assert.ok(!r.isError, JSON.stringify(r.content).slice(0, 300))
    assert.ok(!r.data.note?.includes('Vite build/import error overlay'), `BLOCKED: the dev server shows a Vite error overlay (another area is broken): ${r.data.browserLog.join(' | ').slice(0, 300)}`)
    const img = r.content.find((c) => c.type === 'image')
    assert.equal(Buffer.from(img.data, 'base64').subarray(1, 4).toString(), 'PNG')
    assert.ok(r.data.bytes > 5000, 'screenshot is not empty')
    assert.ok(Array.isArray(r.data.browserLog))
    console.log(`       -> ${r.data.bytes} bytes, ${r.data.consoleErrors} console error(s), file ${r.data.file}`)
  })
  await check('render_creature: element PNG of the live rig + page readout; unknown creature is a tool error', async () => {
    assert.ok(crypt.count > 0, 'Demo Crypt is empty; nothing to render')
    const c = crypt.creatures[0]
    const r = await call('render_creature', { creature: c.id, emotion: 'surprise', viseme: 'round', settleMs: 1500 })
    assert.ok(!r.isError, JSON.stringify(r.content).slice(0, 300))
    const img = r.content.find((x) => x.type === 'image')
    assert.equal(Buffer.from(img.data, 'base64').subarray(1, 4).toString(), 'PNG')
    assert.equal(r.data.creature.id, c.id)
    assert.ok(r.data.bytes > 5000 && r.data.stage.width > 100 && r.data.stage.height > 100, JSON.stringify(r.data.stage))
    assert.ok(['webgl-canvas', 'static-fallback'].includes(r.data.renderer))
    console.log(`       -> ${c.name}: ${r.data.renderer}, stage ${r.data.stage.width}x${r.data.stage.height}, ${r.data.fps ?? '?'} fps, ${r.data.consoleErrors} console error(s), file ${r.data.file}`)
    console.log(`       readout: ${r.data.readout}`)
    const bad = await call('render_creature', { creature: 'no-such-creature' })
    assert.equal(bad.isError, true)
    assert.ok(bad.content[0].text.includes('Known:'))
  })
  await check('inspect_scene rejects a non-local / traversal route', async () => {
    for (const route of ['http://evil.example/', '/../etc/passwd', 'lab/creature']) {
      const r = await client.callTool({ name: 'inspect_scene', arguments: { route } }).catch((e) => ({ isError: true, message: e.message }))
      assert.ok(r.isError || r.message, route)
    }
  })
  if (process.argv.includes('--compare')) {
    await check('get_golden_frame compare=true: runs the real harness and returns a verdict', async () => {
      const r = await call('get_golden_frame', { name: 'lab-creature', compare: true })
      assert.ok(!r.isError, JSON.stringify(r.content).slice(0, 300))
      assert.equal(r.data.found, true)
      assert.ok([0, 1].includes(r.data.compare.exitCode))
      assert.ok(['MATCH', 'DIFF', 'SIZE-MISMATCH'].includes(r.data.compare.verdict?.status), JSON.stringify(r.data.compare))
      console.log(`       -> ${r.data.compare.verdict.status}, diff ${(r.data.compare.verdict.ratio * 100).toFixed(3)}%`)
    })
  } else console.log('  (get_golden_frame compare=true not run: pass --compare, it launches a second headless browser)')
} else console.log('  SKIP inspect_scene (dev server down or --no-browser): NOT counted as passed')

await check('bad input is rejected as a tool error, server stays alive', async () => {
  const r = await client.callTool({ name: 'creature_config', arguments: { card: 'not-a-card' } }).catch((e) => ({ isError: true, message: e.message }))
  assert.ok(r.isError || r.message)
  const again = await call('creature_config', { card: 'shy-ghost' })
  assert.equal(again.data.card.id, 'shy-ghost')
})

await client.close()
const noise = stderr.join('').split('\n').filter((l) => l.trim() && !l.includes('ready (stdio)') && !/ExperimentalWarning|--trace-warnings/.test(l))
if (noise.length) console.log(`server stderr (unexpected):\n  ${noise.join('\n  ')}`)
console.log(process.exitCode ? `\nFAILED (${passed} passed)` : `\nall ${passed} checks passed`)
