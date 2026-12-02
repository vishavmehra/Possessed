/**
 * Publish to the shelf: pure mapping between a local creature and its public snapshot (no DOM, no Dexie, so it runs
 * under vitest in node). The network client and the picture re-encoder live in src/services/publish.ts.
 */
import { PUBLISH_MAX_FACTS, PublishedCreatureInput } from '@shared/schemas'
import type { Creature, Product, ProductFact, PublishedCreature } from '@shared/schemas'
import { isPublicDemoProductId } from '@shared/whispers/publicDemo'
import { groundedFacts } from './lib'

/** One line, shown next to the Publish button: exactly what becomes public. */
export const PUBLISH_PRIVACY_NOTE =
  'Public to anyone with the link: name, personality, voice, accessories, face position, product name, the label facts you tick, the cut-out picture and its product id (so questions reach your Whispers). Never your camera photo or your Crypt.'

/** Only verified facts can go on the shelf (the creature answers shoppers from them). The owner ticks which ones. */
export function shareableFacts(product: Pick<Product, 'facts' | 'identity'>): ProductFact[] {
  return groundedFacts(product).filter((f) => f.verified)
}

/**
 * The snapshot for the Worker. Throws a ZodError when something does not fit (the caller shows it as a plain error).
 * `factKeys` are the keys of the facts the owner ticked; unverified or unknown keys are ignored.
 */
export function buildPublishInput(
  creature: Creature,
  product: Product,
  factKeys: Iterable<string>,
  cutoutSize: { w: number; h: number } = product.cutoutSize,
): PublishedCreatureInput {
  const ticked = new Set([...factKeys].map((k) => k.trim().toLowerCase()))
  const facts = shareableFacts(product)
    .filter((f) => ticked.has(f.key.trim().toLowerCase()))
    .slice(0, PUBLISH_MAX_FACTS)
    .map((f) => ({ key: f.key, value: f.value, source: f.source, confidence: f.confidence, verified: true as const }))
  const colors = product.identity.colors.length > 0 ? product.identity.colors.slice(0, 6) : [creature.appearance.accent]
  return PublishedCreatureInput.parse({
    productId: product.id,
    name: creature.name,
    personalityCardId: creature.personalityCardId,
    ...(creature.catchphrase ? { catchphrase: creature.catchphrase } : {}),
    sliders: creature.sliders,
    voiceConfig: creature.voiceConfig,
    appearance: { ...creature.appearance, accessories: creature.appearance.accessories.slice(0, 4) },
    cursedVariant: creature.cursedVariant,
    product: { name: product.name, category: product.category, colors, cutoutSize, faceAnchor: product.faceAnchor, facts },
  })
}

/**
 * A shopper's phone has no Dexie row for the creature, so the public snapshot becomes a Creature + Product the
 * shopper experience can render as if they were local. `imageUrl` is an object URL of the downloaded cut-out.
 * Only what the snapshot says is filled in: no brand, no original photo, no tracking target (the phone compiles one).
 */
export function snapshotToSubject(pc: PublishedCreature, imageUrl: string): { creature: Creature; product: Product } {
  const p = pc.product
  // a hand-made snapshot could name a Demo Crypt product to send questions to the public demo wall
  const productId = isPublicDemoProductId(pc.productId) ? `pub_${pc.id}` : pc.productId
  const stamp = pc.createdAt
  const creature: Creature = {
    id: pc.id,
    productId,
    name: pc.name,
    personalityCardId: pc.personalityCardId,
    ...(pc.catchphrase ? { catchphrase: pc.catchphrase } : {}),
    sliders: pc.sliders,
    voiceConfig: pc.voiceConfig,
    appearance: pc.appearance,
    isFusion: false,
    parentCreatureIds: [],
    cursedVariant: pc.cursedVariant,
    isDemo: false,
    createdAt: stamp,
    updatedAt: stamp,
  }
  const product: Product = {
    id: productId,
    name: p.name,
    category: p.category,
    cutout: { kind: 'url', url: imageUrl },
    cutoutSize: p.cutoutSize,
    identity: {
      category: p.category,
      productName: p.name,
      colors: p.colors,
      // the snapshot carries no guessed use or description: the category and name stand in, nothing is invented
      likelyUse: p.category,
      visualDescription: p.name,
      productFacts: p.facts,
      confidence: 1,
      faceAnchor: p.faceAnchor,
      defaultPersonality: pc.personalityCardId,
    },
    facts: p.facts,
    faceAnchor: p.faceAnchor,
    isDemo: false,
    createdAt: stamp,
    updatedAt: stamp,
  }
  return { creature, product }
}
