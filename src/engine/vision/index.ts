/**
 * Summon vision engine — public API. See docs/_handoff/VISION.md.
 * Pure pixel maths is DOM-free; capture/browser/segment touch the DOM only when called.
 */
export * from './types'
export * from './capture'
export * from './quality'
export * from './imageMeta'
export * from './mask'
export * from './colors'
export * from './anchor'
export * from './polygon'
export * from './floodfill'
export { createSegmenter, createMediaPipeSegmenter, createFloodFillSegmenter } from './segment'
export type { Segmenter, RawSegmentation, SegmenterPreference, SegmentOptions, MediaPipeOptions } from './segment'
export { runSummonPipeline, acquireSegmenter, preloadSegmenter, releaseSegmenter } from './pipeline'
export type { SummonResult, SummonProgress, PipelineOptions, PipelineDeps } from './pipeline'
export { processMask } from './process'
export type { ProcessInput, ProcessResult, ProcessOptions } from './process'
export { useCamera } from './useCamera'
export * from './prompts'
export { toIdentifyRequest } from './identify'
export type { IdentifyExtras } from './identify'
