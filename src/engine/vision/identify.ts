/**
 * SummonResult -> spirit.identify() request. The ONLY pixels that leave the device are `identifyCrop`: a small
 * product-only JPEG on a flat background (docs/16 §7). Nothing else from the camera frame is ever included.
 */
import { IdentifyRequest } from '@shared/schemas'
import type { SummonResult } from './pipeline'

export interface IdentifyExtras {
  /** optional user-typed hint, e.g. "ketchup bottle" */
  hint?: string
  /** optional user-chosen category from a manual correction step */
  category?: string
}

/** Builds and validates the request body (throws a ZodError if the crop is missing or too large). */
export function toIdentifyRequest(result: Pick<SummonResult, 'identifyCrop' | 'colors'>, extras: IdentifyExtras = {}): IdentifyRequest {
  return IdentifyRequest.parse({
    imageBase64: result.identifyCrop.base64,
    mimeType: result.identifyCrop.mimeType,
    colors: result.colors.slice(0, 6),
    ...(extras.hint?.trim() ? { hint: extras.hint.trim().slice(0, 120) } : {}),
    ...(extras.category?.trim() ? { category: extras.category.trim().slice(0, 60) } : {}),
  })
}
