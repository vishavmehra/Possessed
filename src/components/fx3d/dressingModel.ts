/**
 * Lab dressing model — which Blender props stand where, per screen (CLAUDE.md §7.2, docs/_handoff/BLENDER-LAB.md).
 * Pure and DOM-free so placement, caps and the flicker curves are unit-tested. The R3F side is LabDressing.tsx.
 *
 * Every mount position below is copied from the `mount_*` empties of env-lab-backdrop-v01.glb (manifest.json);
 * dressingModel.test.ts re-reads the manifest and fails if the two ever drift apart.
 */

export type V3 = [number, number, number]
export type DressingPreset = 'summon' | 'crypt' | 'possess'
/** from quality.ts: 'none' = the lowest tier (and no WebGL) skips the dressing, 'lite' = mid tier */
export type DressingLevel = 'none' | 'lite' | 'full'
export type PropKind = 'candle' | 'lamp' | 'shelf' | 'jar' | 'pedestal' | 'lever'

export interface Prop {
  kind: PropKind
  position: V3
  scale?: number
  rotationY?: number
  /** this prop owns one real point light (candle flame / lamp bulb); the rest only glow */
  light?: boolean
}

export interface DressingPlan {
  /** where the backdrop kit stands (its back wall is at z = -4.46 + position[2]) and how it is turned */
  backdrop: { position: V3; yaw: number }
  props: Prop[]
  /** one soft violet light in front of the back wall: the kit sits outside the stage's own spot cones */
  wash: { position: V3; intensity: number }
  /** albedo multiplier for the Blender materials: keeps the kit under the product */
  dim: number
  /** emissive multiplier (ecto strips, flames, bulbs): keeps bloom calm next to the ritual circle */
  glow: number
}

const LAB = '/assets/models/lab/'
/** the Blender kit: one GLB per prop kind plus the backdrop (dressingModel.test.ts checks each file exists and is in manifest.json) */
export const KIT_URL: Record<'backdrop' | PropKind, string> = {
  backdrop: `${LAB}env-lab-backdrop-v01.glb`,
  candle: `${LAB}prop-candle-cluster-v01.glb`,
  lamp: `${LAB}prop-lamp-cluster-v01.glb`,
  shelf: `${LAB}prop-crypt-shelf-v01.glb`,
  jar: `${LAB}prop-specimen-jar-v01.glb`,
  pedestal: `${LAB}prop-ritual-pedestal-v01.glb`,
  lever: `${LAB}prop-lever-v01.glb`,
}

/** backdrop `mount_*` empties (glTF world) */
export const MOUNT = {
  candle: [
    [-2.4, 0, -3.55],
    [2.4, 0, -3.55],
    [-5.2, 0, -2.4],
    [5.2, 0, -2.4],
  ] as V3[],
  lamp: [
    [-3.4, 5.3, -1],
    [0, 5.3, -1],
    [3.4, 5.3, -1],
  ] as V3[],
  shelf: [
    [-4, 0, -4.2],
    [4, 0, -4.2],
  ] as V3[],
  pedestal: [0, 0, -1.4] as V3,
  /** the kit's back wall (sigil plane) */
  wallZ: -4.46,
}

/** shelf `slot_1..6` empties (shelf-local) */
export const SHELF_SLOTS: V3[] = [
  [-0.38, 0.2, 0],
  [0.38, 0.2, 0],
  [-0.38, 0.8, 0],
  [0.38, 0.8, 0],
  [-0.38, 1.4, 0],
  [0.38, 1.4, 0],
]

/**
 * Hard caps. Every real light is paid by every lit fragment and the kit's back wall fills the stage: measured on the dev
 * laptop (Intel iGPU), four extra lights plus PBR on the backdrop cost 8 ms per frame, so the wash counts as one light
 * and the whole dressing stays at three (two on the mid tier).
 */
export const MAX_LIGHTS: Record<Exclude<DressingLevel, 'none'>, number> = { lite: 2, full: 3 }
export const MAX_PROPS: Record<Exclude<DressingLevel, 'none'>, number> = { lite: 8, full: 14 }

const FOV_HALF_TAN = Math.tan((34 / 2) * (Math.PI / 180))

/** LabStage camera of the Summon ritual (StageFx imports it, so the layout below can never drift from the render) */
export const SUMMON_CAMERA = { position: [0, 2.9, 6.6] as V3, target: [0, 0.95, 0] as V3, fov: 34 }

/**
 * World point on the horizontal plane `planeY` that a camera looking from `position` at `target` (34 degrees vertical
 * fov) sees at stage fraction (u, v), (0,0) = top left. Lets a layout say "a candle at the lower left of the stage"
 * and stay true at every stage aspect instead of hard-coding metres.
 */
export function stagePoint(cam: { position: V3; target: V3 }, aspect: number, u: number, v: number, planeY = 0): V3 {
  const r = stageRay(cam, aspect, u, v)
  if (Math.abs(r.dir[1]) < 1e-6) return [r.origin[0], planeY, r.origin[2]]
  const t = (planeY - r.origin[1]) / r.dir[1]
  return [r.origin[0] + r.dir[0] * t, planeY, r.origin[2] + r.dir[2] * t]
}

/** the point `distance` metres out along the ray through stage fraction (u, v): for things that hang above the horizon */
export function stageAt(cam: { position: V3; target: V3 }, aspect: number, u: number, v: number, distance: number): V3 {
  const r = stageRay(cam, aspect, u, v)
  return [r.origin[0] + r.dir[0] * distance, r.origin[1] + r.dir[1] * distance, r.origin[2] + r.dir[2] * distance]
}

function stageRay(cam: { position: V3; target: V3 }, aspect: number, u: number, v: number): { origin: V3; dir: V3 } {
  const [px, py, pz] = cam.position
  let fx = cam.target[0] - px
  let fy = cam.target[1] - py
  let fz = cam.target[2] - pz
  const fl = Math.hypot(fx, fy, fz)
  fx /= fl
  fy /= fl
  fz /= fl
  // right = forward x worldUp (0,1,0); up = right x forward
  let rx = -fz
  const ry = 0
  let rz = fx
  const rl = Math.hypot(rx, rz) || 1
  rx /= rl
  rz /= rl
  const ux = ry * fz - rz * fy
  const uy = rz * fx - rx * fz
  const uz = rx * fy - ry * fx
  const th = FOV_HALF_TAN
  const nx = (u * 2 - 1) * th * Math.max(0.2, aspect)
  const ny = (1 - v * 2) * th
  const dx = fx + rx * nx + ux * ny
  const dy = fy + ry * nx + uy * ny
  const dz = fz + rz * nx + uz * ny
  const dl = Math.hypot(dx, dy, dz)
  return { origin: [px, py, pz], dir: [dx / dl, dy / dl, dz / dl] }
}

const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]

/** half the visible width at distance `d` from a 34 degree camera (LabStage's fov) */
export const halfWidthAt = (aspect: number, d: number) => Math.max(0.2, aspect) * FOV_HALF_TAN * d

/** a 'compact' stage is a phone-sized one: it gets fewer, smaller props (CLAUDE.md §6.5) */
export const isCompact = (aspect: number, widthPx = 1000) => aspect < 0.8 || widthPx < 520

const SHELF_JARS = [0, 3, 4] // left shelf: slot 1, 4, 5
const SHELF_JARS_R = [1, 2, 5] // right shelf: slot 2, 3, 6

function summon(level: Exclude<DressingLevel, 'none'>, aspect: number, widthPx: number): DressingPlan {
  const compact = isCompact(aspect, widthPx)
  const at = (u: number, v: number, y = 0) => stagePoint(SUMMON_CAMERA, aspect, u, v, y)
  const s = compact ? 0.85 : 1.1
  // mid layer: a candle cluster at each edge of the circle
  const props: Prop[] = [
    { kind: 'candle', position: at(compact ? 0.12 : 0.15, compact ? 0.74 : 0.68), scale: s, rotationY: 0.4, light: true },
    { kind: 'candle', position: at(compact ? 0.88 : 0.85, compact ? 0.74 : 0.68), scale: s, rotationY: -0.9 },
  ]
  if (!compact) {
    // hanging lamps: the hang point sits just above the top edge, so only the shades and bulbs enter the frame
    props.push(
      { kind: 'lamp', position: stageAt(SUMMON_CAMERA, aspect, 0.1, -0.05, 7.8), scale: 1, light: level === 'full' },
      { kind: 'lamp', position: stageAt(SUMMON_CAMERA, aspect, 0.93, -0.1, 8.8), scale: 0.9, rotationY: 1.1 },
      // foreground corners, small and low: the lever the lift-off pulls, and (full tier) a specimen jar on its stand
      { kind: 'lever', position: at(0.9, 0.86), scale: 0.6, rotationY: -0.55 },
    )
    if (level === 'full') {
      const base = at(0.1, 0.84)
      props.push(
        { kind: 'pedestal', position: base, scale: 0.45, rotationY: 0.5 },
        // the jar stands on the pedestal's top plate (slot_top is 0.636 m up in the model)
        { kind: 'jar', position: add(base, [0, 0.636 * 0.45, 0]), scale: 0.42, rotationY: 0.5 },
      )
    }
  }
  return { backdrop: { position: [1.5, 0, 0.3], yaw: -0.22 }, props, wash: { position: [0.6, 3.4, -0.9], intensity: 70 }, dim: 0.95, glow: 0.22 }
}

function crypt(level: Exclude<DressingLevel, 'none'>, aspect: number, widthPx: number): DressingPlan {
  const compact = isCompact(aspect, widthPx)
  const props: Prop[] = [
    { kind: 'candle', position: MOUNT.candle[0]!, rotationY: 0.5, light: true },
    { kind: 'candle', position: MOUNT.candle[1]!, rotationY: -0.7, light: level === 'full' },
  ]
  if (!compact) {
    props.push({ kind: 'lamp', position: MOUNT.lamp[1]! })
    if (level === 'full') {
      props.push({ kind: 'lamp', position: MOUNT.lamp[0]! }, { kind: 'lamp', position: MOUNT.lamp[2]!, rotationY: 1.4 })
      props.push({ kind: 'candle', position: MOUNT.candle[2]!, rotationY: 1.1 }, { kind: 'candle', position: MOUNT.candle[3]!, rotationY: -0.3 })
    }
    props.push({ kind: 'shelf', position: MOUNT.shelf[0]! }, { kind: 'shelf', position: MOUNT.shelf[1]! })
    const jars = level === 'full' ? [SHELF_JARS, SHELF_JARS_R] : [[SHELF_JARS[0]!], [SHELF_JARS_R[0]!]]
    jars.forEach((slots, side) =>
      slots.forEach((slot, i) => props.push({ kind: 'jar', position: add(MOUNT.shelf[side]!, SHELF_SLOTS[slot!]!), scale: 0.4, rotationY: (side ? -0.4 : 0.4) + i * 0.7 })),
    )
  }
  return { backdrop: { position: [0, 0, 0], yaw: 0 }, props, wash: { position: [0, 3.9, MOUNT.wallZ + 3.4], intensity: 60 }, dim: 0.58, glow: 0.045 }
}

function possess(level: Exclude<DressingLevel, 'none'>, aspect: number, widthPx: number): DressingPlan {
  const compact = isCompact(aspect, widthPx)
  const props: Prop[] = [
    { kind: 'candle', position: MOUNT.candle[0]!, rotationY: 0.5, light: true },
    { kind: 'candle', position: MOUNT.candle[1]!, rotationY: -0.7 },
  ]
  if (!compact) {
    // no pedestal here: the studio crops the creature's feet, so a plinth at the wall would hide behind its body
    props.push({ kind: 'lamp', position: MOUNT.lamp[0]!, light: level === 'full' }, { kind: 'lamp', position: MOUNT.lamp[2]!, rotationY: 1.4 })
  }
  return { backdrop: { position: [0, 0, 0], yaw: 0 }, props, wash: { position: [0, 3.9, MOUNT.wallZ + 3.4], intensity: 60 }, dim: 0.52, glow: 0.06 }
}

/** null = draw nothing (lowest tier / no WebGL). `aspect` and `widthPx` are the Canvas size. */
export function dressingPlan(preset: DressingPreset, level: DressingLevel, aspect: number, widthPx = 1000): DressingPlan | null {
  if (level === 'none') return null
  const a = Number.isFinite(aspect) && aspect > 0 ? aspect : 1
  const plan = preset === 'summon' ? summon(level, a, widthPx) : preset === 'crypt' ? crypt(level, a, widthPx) : possess(level, a, widthPx)
  // enforce the caps whatever a preset asks for: the wash owns one light, then props in order
  let lights = 1
  const props = plan.props.slice(0, MAX_PROPS[level]).map((p) => {
    if (!p.light) return p
    if (lights < MAX_LIGHTS[level]) {
      lights++
      return p
    }
    return { ...p, light: false }
  })
  return { ...plan, props }
}

// ---------------------------------------------------------------------------------------------------------------
// Cameras that look into the backdrop kit

/**
 * Camera that frames `width` metres of the kit's back wall at any stage aspect (LabStage `cameraFit`).
 * Wider stages see more floor and less ceiling; the wall and the sigil stay centred.
 */
export function hallCamera(aspect: number, width: number): { position: V3; target: V3 } {
  const a = Math.max(0.5, aspect)
  const d = Math.min(12, width / 2 / (a * FOV_HALF_TAN))
  return { position: [0, 2.3, MOUNT.wallZ + d], target: [0, 2.45, MOUNT.wallZ] }
}

// ---------------------------------------------------------------------------------------------------------------
// Life: flicker and hum (deterministic, so tests can pin them)

/** wall-clock-free 0..1 pseudo noise: a few incommensurate sines per seed */
function wobble(t: number, seed: number): number {
  const s = seed * 12.9898
  return (Math.sin(t * 7.3 + s) * 0.5 + Math.sin(t * 13.1 + s * 1.7) * 0.3 + Math.sin(t * 3.7 + s * 0.6) * 0.2) * 0.5 + 0.5
}

/** candle flame brightness multiplier in [0.62, 1]; `calm` (reduced motion) holds the resting value */
export function flameFlicker(t: number, seed: number, calm: boolean): number {
  if (calm) return 0.86
  return 0.62 + 0.38 * Math.min(1, Math.max(0, wobble(t, seed)))
}

/** lamp hum multiplier in [0.94, 1]: a mains-frequency shimmer, never a visible blink */
export function lampHum(t: number, seed: number, calm: boolean): number {
  if (calm) return 1
  return 0.94 + 0.06 * (Math.sin(t * 9.2 + seed * 3.1) * 0.5 + 0.5)
}

/** lamp sway about Z in radians (about 0.7 degrees); 0 under reduced motion */
export function lampSway(t: number, seed: number, calm: boolean): number {
  return calm ? 0 : Math.sin(t * 0.55 + seed * 2.3) * 0.012
}

/** ease the whole kit up from the dark: 0 -> 1 over `seconds` (instant when calm) */
export function revealStep(current: number, dt: number, calm: boolean, seconds = 1.1): number {
  if (calm) return 1
  return Math.min(1, current + Math.max(0, Math.min(dt, 0.1)) / seconds)
}
