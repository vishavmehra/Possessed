/**
 * Node-name contract for the entrance door GLB (BLENDER-LAB). The GLB exists on disk and was validated with
 * scripts/blender/lab/glbinfo.py, but it is NOT yet listed in public/assets/models/lab/manifest.json: every name the
 * screen depends on is isolated here so a re-export only has to keep these names. A missing name = CSS door, silently.
 */
import type { Object3D } from 'three'

export const DOOR_GLB_URL = '/assets/models/lab/env-lab-entrance-v01.glb'

export const DOOR_NODES = {
  root: 'LabEntrance',
  frame: 'entrance_frame',
  leafL: 'door_L',
  leafR: 'door_R',
  portalGlow: 'portal_glow',
  hingeL: 'hinge_L',
  hingeR: 'hinge_R',
  keystoneEye: 'keystone_eye',
  sigilEye: 'sigil_eye',
  lampArch: 'lamp_arch',
  lampL: 'lamp_L',
  lampR: 'lamp_R',
  portalLight: 'portal_light',
  threshold: 'threshold',
} as const

export const DOOR_CLIP = 'DoorOpen'

/** Names the sequence cannot work without (lamps/eyes are optional garnish). */
const REQUIRED = [DOOR_NODES.root, DOOR_NODES.leafL, DOOR_NODES.leafR, DOOR_NODES.hingeL, DOOR_NODES.hingeR, DOOR_NODES.portalLight] as const

export function validateDoor(scene: Object3D, clipNames: readonly string[]): string[] {
  const missing: string[] = REQUIRED.filter((n) => !scene.getObjectByName(n))
  if (!clipNames.includes(DOOR_CLIP)) missing.push(`clip:${DOOR_CLIP}`)
  return missing
}

/**
 * Stage geometry shared by the CSS door and the GLB camera, as fractions of the STAGE HEIGHT, so both doors put the
 * doorway (threshold to arch apex) in the same box and the creature canvas lines up with either.
 * GLB: hinges at x = ±1.115 m, threshold y ≈ 0.12 m, arch apex y ≈ 3.95 m (glbinfo), door plane z ≈ -0.05 m.
 */
export const DOORWAY = {
  /** threshold height above the stage bottom */
  bottom: 0.08,
  /** threshold to apex */
  height: 0.76,
  /** opening width / opening height (2.23 / 3.83) */
  aspect: 0.582,
} as const

export const GLB_DOORWAY = { bottomY: 0.12, apexY: 3.95, planeZ: -0.05 } as const
export const DOOR_FOV = 30

/** Camera that maps GLB_DOORWAY onto DOORWAY for a straight-on view (vertical fov ⇒ independent of aspect). */
export function doorCamera(fovDeg = DOOR_FOV) {
  const span = (GLB_DOORWAY.apexY - GLB_DOORWAY.bottomY) / DOORWAY.height // world height visible in the frame
  const distance = span / (2 * Math.tan((fovDeg * Math.PI) / 360))
  const y = GLB_DOORWAY.bottomY + (0.5 - DOORWAY.bottom) * span
  return { position: [0, y, GLB_DOORWAY.planeZ + distance] as [number, number, number], target: [0, y, GLB_DOORWAY.planeZ] as [number, number, number], fov: fovDeg }
}
