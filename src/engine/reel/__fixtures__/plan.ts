import type { HookStyle, ReelFormat, ReelScript } from '@shared/schemas'
import { makeSampleScript } from '@/rituals/lab/reel/sampleScripts'
import { createStubCreatureRenderer } from '../stubCreature'
import { buildReelPlan } from '../plan'
import type { ReelPlan } from '../types'

export const TEST_CREATURES = [
  { id: 'a', name: 'Ketchup Diva', accent: '#B6FF3B', renderer: createStubCreatureRenderer({ accent: '#FF2E63' }) },
  { id: 'b', name: 'Volt', accent: '#FF7A1A', renderer: createStubCreatureRenderer({ accent: '#8B5CF6' }) },
]

export const makeTestPlan = (
  format: ReelFormat = 'roast_battle',
  hook: HookStyle = 'question',
  script?: ReelScript,
  creatures = TEST_CREATURES,
): ReelPlan =>
  buildReelPlan(script ?? makeSampleScript(format, hook), creatures, {
    brand: { name: 'Ketchup Diva', tagline: 'Fictional lab product', cta: 'Scan the pack' },
  })
