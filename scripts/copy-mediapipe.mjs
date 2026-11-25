#!/usr/bin/env node
/**
 * Copies the MediaPipe Tasks Vision wasm runtime into public/mediapipe/ so Summon never depends on a CDN
 * (docs/16: local-first, no third-party fetches at runtime). Run once after `npm install`:
 *   node scripts/copy-mediapipe.mjs [--all]
 * By default only the classic runtime pair (vision_wasm_internal.{js,wasm}) is copied — that is what
 * FilesetResolver.forVisionTasks() loads. `--all` also copies the ES-module variant (vision_wasm_module_internal.*).
 * The segmentation model itself (public/models/magic_touch.tflite) is fetched with --model.
 */
import { copyFile, mkdir, readdir, stat, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const src = join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm')
const dst = join(root, 'public', 'mediapipe')
const args = new Set(process.argv.slice(2))

const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/interactive_segmenter/magic_touch/float32/1/magic_touch.tflite'
const MODEL_PATH = join(root, 'public', 'models', 'magic_touch.tflite')

if (!existsSync(src)) {
  console.error(`[copy-mediapipe] ${src} not found. Run npm install first.`)
  process.exit(1)
}

await mkdir(dst, { recursive: true })
const wanted = (name) => args.has('--all') || name.startsWith('vision_wasm_internal.')
let copied = 0
for (const name of await readdir(src)) {
  if (!wanted(name)) continue
  await copyFile(join(src, name), join(dst, name))
  const { size } = await stat(join(dst, name))
  console.log(`[copy-mediapipe] ${name} (${(size / 1048576).toFixed(1)} MB)`)
  copied++
}
console.log(`[copy-mediapipe] copied ${copied} file(s) -> public/mediapipe/`)

if (args.has('--model') || !existsSync(MODEL_PATH)) {
  console.log(`[copy-mediapipe] downloading ${MODEL_URL}`)
  const res = await fetch(MODEL_URL)
  if (!res.ok) {
    console.error(`[copy-mediapipe] model download failed: HTTP ${res.status}`)
    process.exit(2)
  }
  const buf = Buffer.from(await res.arrayBuffer())
  await mkdir(dirname(MODEL_PATH), { recursive: true })
  await writeFile(MODEL_PATH, buf)
  console.log(`[copy-mediapipe] wrote public/models/magic_touch.tflite (${(buf.length / 1048576).toFixed(1)} MB)`)
}
