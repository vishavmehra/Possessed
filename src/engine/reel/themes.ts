import type { ReelFormat } from '@shared/schemas'
import type { FormatTheme } from './types'
import { C } from './palette'

/** One look per format — "different formats should not share one template" (docs/_digest/DESIGN_UI §3.6). */
export const FORMAT_THEMES: Readonly<Record<ReelFormat, FormatTheme>> = {
  roast_battle: { format: 'roast_battle', label: 'ROAST BATTLE', primary: C.blood, secondary: C.violet, backdrop: 'arena', bpm: 124, floorY: 1250 },
  fusion_birth: { format: 'fusion_birth', label: 'FUSION BIRTH', primary: C.candy, secondary: C.ecto, backdrop: 'lab', bpm: 92, floorY: 1210 },
  product_confession: { format: 'product_confession', label: 'CONFESSION', primary: C.violet, secondary: C.bone, backdrop: 'booth', bpm: 70, floorY: 1260 },
  launch_teaser: { format: 'launch_teaser', label: 'LAUNCH TEASER', primary: C.ecto, secondary: C.violet, backdrop: 'stage', bpm: 104, floorY: 1250 },
  customer_qa: { format: 'customer_qa', label: 'CUSTOMER Q&A', primary: C.ecto, secondary: C.candy, backdrop: 'wall', bpm: 112, floorY: 1250 },
}

export const themeFor = (format: ReelFormat): FormatTheme => FORMAT_THEMES[format]
