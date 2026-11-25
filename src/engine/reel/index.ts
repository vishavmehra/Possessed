/**
 * Reel engine public API (Unleash ritual). See docs/_handoff/REEL.md.
 *   script (ReelScript) + creatures -> buildReelPlan -> renderFrame (preview, shared) -> exportReel (MP4)
 * React preview:  import { ReelPreview } from '@/engine/reel/ReelPreview'
 * Export controller (support probe + mix + cancel/retry state machine): import { useReelExport } from '@/engine/reel/useReelExport'
 * Real creatures: import { createReelSlots } from '@/engine/reel/slots'
 */
export * from './types'
export { buildReelPlan, describeAudio, speakerSlot, type BuildReelPlanOptions } from './plan'
export { renderFrame, creatureRect } from './renderer'
export {
  buildReelTimeline,
  frameCount,
  frameTimeMs,
  sceneIndexAt,
  transitionAt,
  tokenizeCaption,
  captionWordTimes,
  groupCaptionWords,
  MIN_REEL_SECONDS,
  MAX_REEL_SECONDS,
} from './timing'
export { planAudio, planMusic, type AudioSchedule } from './audioPlan'
export {
  renderReelDialogue,
  clipFromSpeech,
  captionTimingsFromSpeech,
  type SceneVoice,
  type ReelDialogueDeps,
  type ReelDialogueResult,
  type RenderReelDialogueOptions,
} from './dialogue'
export { mixReelAudio, MIX_SAMPLE_RATE, type MixOptions, type ReelMix } from './audio'
export {
  checkExportSupport,
  exportReel,
  validateExport,
  ReelExportError,
  type ExportErrorCode,
  type ExportOptions,
  type ExportProgress,
  type ExportResult,
  type ExportStage,
  type ExportSupport,
  type ExportValidation,
} from './export'
export { ensureReelFonts } from './fonts'
export { createStubCreatureRenderer } from './stubCreature'
export { themeFor, FORMAT_THEMES } from './themes'
