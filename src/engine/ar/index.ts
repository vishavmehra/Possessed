/**
 * Haunt AR engine (docs/06 §8). Import from '@/engine/ar'.
 *
 *   compile:  compileTrackingTarget / ensureTrackingTarget / saveTrackingTarget   (target.ts)
 *   run:      createArSession / useArSession                                       (session.ts, useArSession.ts)
 *   fallback: detectCapabilities + decideArMode                                    (fallback.ts)
 *   QR:       buildHauntUrl / generateHauntQr                                      (qr.ts)
 *   creature: cutoutPlaneFactory (flat) / livingCreatureFactory (rig, lip-sync)    (creaturePlane.ts, creatureNode.ts)
 */
export * from './types'
export * from './camera'
export * from './fallback'
export * from './placement'
export * from './pose'
export * from './qr'
export * from './quality'
export * from './session'
export * from './target'
export * from './tracking'
export * from './viewport'
export { createCutoutPlaneNode, cutoutPlaneFactory } from './creaturePlane'
export { livingCreatureFactory, type LivingCreatureOptions } from './creatureNode'
export { speechInputFor } from './speechInput'
export { useArSession, type UseArSession, type StartArOptions } from './useArSession'
export { MINDAR_VERSION, loadMindAr, ArEngineLoadError } from './mindar'
