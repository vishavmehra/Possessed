/**
 * Shelf Seance (F50) engine: public API. Pure and DOM-free; reuses the Summon vision engine.
 * Spec: .kiro/specs/shelf-seance/.
 */
export * from './types'
export * from './seeds'
export * from './score'
export * from './nms'
export * from './assemble'
export * from './review'
export { detectShelfProducts } from './detect'
export type { ShelfDeps, ShelfSegmenter, ShelfMode, ShelfProgress, ShelfDetectOptions, ShelfDetection } from './detect'
