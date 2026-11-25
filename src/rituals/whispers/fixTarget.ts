/** Which single product a fix may be attributed to. Pure: no DOM, no state. */
export type FixTarget = { kind: 'one'; productId: string } | { kind: 'many'; count: number } | { kind: 'none' }

/**
 * A suggestion names its product only when the engine set `productId`, or when every question behind it
 * came from exactly one product. Evidence pooled across several products is never pinned on the first one:
 * that would quote one product's shoppers under another product's name.
 */
export function resolveFixProduct(s: { productId: string | null; evidence: { productIds: readonly string[] } }): FixTarget {
  if (s.productId) return { kind: 'one', productId: s.productId }
  const ids = [...new Set(s.evidence.productIds)]
  if (ids.length === 1) return { kind: 'one', productId: ids[0] }
  if (ids.length > 1) return { kind: 'many', count: ids.length }
  return { kind: 'none' }
}
