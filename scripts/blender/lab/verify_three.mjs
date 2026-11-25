// verify_three.mjs - loads every lab GLB with the app's three.js GLTFLoader (node, no DOM) and checks what a screen sees:
// named objects exist, clips + track names, material names/emissiveIntensity, how multi-material nodes appear.
//   node scripts/blender/lab/verify_three.mjs            (exit 1 on failure)
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../public/assets/models/lab')
const need = {
  'env-lab-entrance-v01.glb': { objs: 'LabEntrance entrance_frame door_L door_R portal_glow hinge_L hinge_R portal_light lamp_L lamp_R lamp_arch keystone_eye sigil_eye threshold',
    clips: { DoorOpen: ['hinge_L.quaternion', 'hinge_R.quaternion'] }, parents: { door_L: 'hinge_L', door_R: 'hinge_R' }, mats: 'portal_a portal_b portal_c ecto bulb' },
  'env-fusion-machinery-v01.glb': { objs: 'FusionMachinery coil_A coil_B ring_A ring_B rod_array cables_fusion emitter_coil_A emitter_coil_B emitter_rod_L emitter_rod_C emitter_rod_R ref_bolt_A ref_bolt_B ref_seam_focus ref_slot_A ref_slot_B', clips: {}, mats: 'ecto' },
  'env-operating-table-v01.glb': { objs: 'OperatingTable slot_A slot_B seam_focus bolt_A bolt_B lamp_light lever lever_hinge clamps_A clamps_B tower_A tower_B lamp', clips: { LeverPull: ['lever.quaternion'] }, mats: 'ecto candy_glow' },
  'env-lab-backdrop-v01.glb': { objs: 'LabBackdrop lab_backdrop stage_center sigil_center mount_pedestal mount_shelf_L mount_shelf_R mount_candle_1 mount_lamp_1', clips: {}, mats: 'ecto' },
  'prop-candle-cluster-v01.glb': { objs: 'CandleCluster candles flame_1 flame_5', clips: {}, mats: 'flame' },
  'prop-lamp-cluster-v01.glb': { objs: 'LampCluster lamps hang_point bulb_1 bulb_2 bulb_3', clips: {}, mats: 'bulb' },
  'prop-lever-v01.glb': { objs: 'Lever lever lever_base lever_hinge', clips: { LeverPull: ['lever.quaternion'] }, mats: 'steel' },
  'prop-specimen-jar-v01.glb': { objs: 'SpecimenJar jar slot_specimen', clips: {}, mats: 'glass' },
  'prop-ritual-pedestal-v01.glb': { objs: 'RitualPedestal pedestal slot_top', clips: {}, mats: 'ecto' },
  'prop-crypt-shelf-v01.glb': { objs: 'CryptShelf shelf slot_1 slot_6', clips: {}, mats: 'ecto' },
}
const loader = new GLTFLoader()
let bad = 0
for (const [file, spec] of Object.entries(need)) {
  const buf = fs.readFileSync(path.join(dir, file))
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
  const gltf = await new Promise((res, rej) => loader.parse(ab, '', res, rej))
  const errs = []
  const byName = {}
  const mats = {}
  gltf.scene.traverse((o) => { byName[o.name] = o; if (o.isMesh) for (const m of [].concat(o.material)) mats[m.name] = m })
  for (const n of spec.objs.split(' ')) if (!byName[n]) errs.push(`missing object ${n}`)
  for (const n of spec.mats.split(' ')) if (!mats[n]) errs.push(`missing material ${n}`)
  const clips = Object.fromEntries(gltf.animations.map((a) => [a.name, a]))
  if (Object.keys(clips).sort().join() !== Object.keys(spec.clips).sort().join()) errs.push(`clips ${Object.keys(clips)} != ${Object.keys(spec.clips)}`)
  for (const [c, tracks] of Object.entries(spec.clips)) for (const t of tracks) if (!clips[c]?.tracks.some((k) => k.name === t)) errs.push(`clip ${c} lacks track ${t} (has ${clips[c]?.tracks.map((k) => k.name)})`)
  for (const [child, par] of Object.entries(spec.parents ?? {})) if (byName[child]?.parent?.name !== par) errs.push(`${child} parent is ${byName[child]?.parent?.name}, want ${par}`)
  const box = new THREE.Box3().setFromObject(gltf.scene)
  const emi = Object.values(mats).filter((m) => m.emissiveIntensity > 1).map((m) => `${m.name}:${+m.emissiveIntensity.toFixed(2)}`)
  const multi = []
  gltf.scene.traverse((o) => { if (o.isGroup && o.children.length && o.children.every((c) => c.isMesh)) multi.push(`${o.name}[${o.children.map((c) => c.name).join(',')}]`) })
  const info = `${file.padEnd(32)} ${errs.length ? 'FAIL' : 'ok  '} box ${box.min.toArray().map((v) => v.toFixed(2))} .. ${box.max.toArray().map((v) => v.toFixed(2))} emissive>1 ${emi.join(' ')}`
  console.log(info)
  if (process.argv.includes('-v')) console.log('   multi-material nodes (Group > Mesh children):', multi.join('  '))
  for (const e of errs) console.log('   -', e)
  bad += errs.length ? 1 : 0
}
console.log(bad ? `${bad} failing` : 'all lab GLBs load in three and expose the documented names')
process.exit(bad ? 1 : 0)
