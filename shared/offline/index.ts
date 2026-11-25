/**
 * Offline spirit: deterministic, schema-valid stand-in for every Spirit Router task. Runs unchanged in the
 * browser (src/services/spirit.ts fallback) and in the Worker (no provider key / provider failure).
 * Output is ALWAYS labelled mode:'offline' by the caller — never presented as live AI.
 */
export { offlineIdentify } from './identify'
export type { OfflineIdentifyInput } from './identify'
export { offlineSpeak } from './speak'
export { offlineFuse, buildCutPlan, defaultCutHint, portmanteau, signatureWord, fuseSeed } from './fuse'
export type { CutHint } from './fuse'
export { offlineScript } from './script'
export { offlineAsk } from './ask'

import { offlineAsk } from './ask'
import { offlineFuse } from './fuse'
import { offlineIdentify } from './identify'
import { offlineScript } from './script'
import { offlineSpeak } from './speak'

export const OFFLINE_SPIRIT_VERSION = '1.0.0'

export const offlineSpirit = {
  identify: offlineIdentify,
  speak: offlineSpeak,
  fuse: offlineFuse,
  script: offlineScript,
  ask: offlineAsk,
} as const
