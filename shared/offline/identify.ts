/**
 * Offline identify. The offline spirit CANNOT see pixels: it builds a low-confidence identity from what the
 * caller already knows (user hint / chosen category / client-extracted colours). Nothing here is presented as
 * a verified fact; the only facts emitted are `user_provided` ones echoing what the user typed.
 */
import { defaultPersonalityForCategory } from '../personalities'
import type { FaceAnchor, ProductFact } from '../schemas'
import { ProductIdentity as ProductIdentitySchema } from '../schemas'
import type { ProductIdentity } from '../schemas'
import { fit, HEX_RE, tokenize } from './text'

export interface OfflineIdentifyInput {
  /** free text the user typed about the product */
  hint?: string
  /** category chosen / corrected by the user */
  category?: string
  /** dominant colours measured by the client from the cutout */
  colors?: string[]
  /** a product name the user typed */
  name?: string
}

interface Profile {
  keys: string[]
  category: string
  anchor: Pick<FaceAnchor, 'x' | 'y' | 'scale'>
  material?: string
  use: string
  buyer: string
}

/** Coarse keyword profiles. Used for the category label, face-anchor placement and a vague, hedged use line. */
const PROFILES: Profile[] = [
  { keys: ['ketchup', 'sauce', 'condiment', 'mayo', 'mayonnaise', 'mustard', 'chutney', 'jam', 'squeeze'], category: 'sauce bottle', anchor: { x: 0.5, y: 0.58, scale: 0.55 }, material: 'plastic or glass', use: 'a condiment that goes with food', buyer: 'home cooks and snack lovers' },
  { keys: ['mug', 'cup', 'teacup', 'coffee', 'tea'], category: 'mug', anchor: { x: 0.46, y: 0.5, scale: 0.5 }, material: 'ceramic or similar', use: 'holding a hot drink', buyer: 'coffee and tea drinkers' },
  { keys: ['energy', 'soda', 'cola', 'can', 'beverage', 'juice', 'drink'], category: 'canned drink', anchor: { x: 0.5, y: 0.45, scale: 0.6 }, material: 'metal can', use: 'a drink', buyer: 'thirsty people on the move' },
  { keys: ['sneaker', 'sneakers', 'shoe', 'shoes', 'trainer', 'trainers', 'footwear'], category: 'sneaker', anchor: { x: 0.5, y: 0.42, scale: 0.45 }, material: 'fabric and rubber', use: 'wearing on your feet', buyer: 'walkers, runners and sneaker fans' },
  { keys: ['perfume', 'fragrance', 'cologne', 'scent', 'attar'], category: 'perfume bottle', anchor: { x: 0.5, y: 0.55, scale: 0.5 }, material: 'glass', use: 'a fragrance', buyer: 'fragrance lovers and gift buyers' },
  { keys: ['pressure cooker', 'cooker', 'kettle', 'saucepan', 'pan'], category: 'pressure cooker', anchor: { x: 0.5, y: 0.55, scale: 0.55 }, material: 'metal', use: 'cooking food', buyer: 'home cooks' },
  { keys: ['phone', 'mobile', 'smartphone', 'handset', 'telephone'], category: 'phone', anchor: { x: 0.5, y: 0.4, scale: 0.6 }, material: 'glass and metal', use: 'calls and apps', buyer: 'almost everyone' },
  { keys: ['plant pot', 'planter', 'plant', 'flowerpot', 'succulent'], category: 'plant pot', anchor: { x: 0.5, y: 0.62, scale: 0.55 }, material: 'clay or ceramic', use: 'growing a plant', buyer: 'plant people' },
  { keys: ['snack', 'chips', 'crisps', 'biscuit', 'namkeen', 'wrapper', 'packet'], category: 'snack packet', anchor: { x: 0.5, y: 0.5, scale: 0.6 }, material: 'printed foil pack', use: 'a snack', buyer: 'snackers' },
  { keys: ['lamp', 'bulb', 'lantern', 'torch', 'light'], category: 'lamp', anchor: { x: 0.5, y: 0.4, scale: 0.45 }, use: 'giving light', buyer: 'anyone who dislikes the dark' },
  { keys: ['toy', 'doll', 'plush', 'teddy', 'figure'], category: 'toy', anchor: { x: 0.5, y: 0.4, scale: 0.5 }, use: 'playing', buyer: 'kids and collectors' },
  { keys: ['bottle', 'flask', 'tumbler'], category: 'bottle', anchor: { x: 0.5, y: 0.55, scale: 0.5 }, use: 'holding liquid', buyer: 'everyday carriers' },
  { keys: ['bag', 'backpack', 'wallet', 'pouch'], category: 'bag', anchor: { x: 0.5, y: 0.5, scale: 0.5 }, use: 'carrying things', buyer: 'people with stuff' },
  { keys: ['book', 'notebook', 'diary', 'pen', 'pencil'], category: 'stationery', anchor: { x: 0.5, y: 0.45, scale: 0.55 }, use: 'reading or writing', buyer: 'students and note-takers' },
  { keys: ['headphones', 'earbuds', 'speaker', 'charger', 'remote', 'camera', 'laptop', 'keyboard', 'mouse', 'gadget'], category: 'gadget', anchor: { x: 0.5, y: 0.45, scale: 0.5 }, use: 'an electronic gadget', buyer: 'gadget fans' },
  { keys: ['box', 'carton', 'package', 'parcel'], category: 'packaged box', anchor: { x: 0.5, y: 0.5, scale: 0.6 }, use: 'holding what is inside', buyer: 'whoever bought it' },
]

const GENERIC: Profile = {
  keys: [],
  category: 'everyday object',
  anchor: { x: 0.5, y: 0.4, scale: 0.45 },
  use: 'something its owner finds worth keeping around',
  buyer: 'its owner',
}

function classify(text: string): Profile | undefined {
  const words = tokenize(text)
  const toks = new Set(words)
  const joined = ` ${words.join(' ')} `
  let best: { p: Profile; score: number } | undefined
  for (const p of PROFILES) {
    let score = 0
    for (const k of p.keys) {
      if (k.includes(' ')) {
        if (joined.includes(` ${k} `)) score += 3
      } else if (toks.has(k) || toks.has(`${k}s`)) {
        score += 1
      }
    }
    if (score > (best?.score ?? 0)) best = { p, score }
  }
  return best?.p
}

export function offlineIdentify(input: OfflineIdentifyInput = {}): ProductIdentity {
  const hint = fit(input.hint ?? '', 120)
  const userCategory = fit(input.category ?? '', 60)
  const userName = fit(input.name ?? '', 80)
  const profile = classify([userCategory, userName, hint].filter(Boolean).join(' '))
  const known = Boolean(profile) || Boolean(userCategory)
  const category = userCategory || profile?.category || GENERIC.category
  const p = profile ?? GENERIC

  const colors = (input.colors ?? []).filter((c) => HEX_RE.test(c)).slice(0, 6)
  const facts: ProductFact[] = []
  if (userCategory) facts.push({ key: 'category (your correction)', value: userCategory, source: 'user_provided', confidence: 1, verified: false })
  if (userName) facts.push({ key: 'name (as you typed it)', value: userName, source: 'user_provided', confidence: 1, verified: false })
  if (hint) facts.push({ key: 'description (as you typed it)', value: hint, source: 'user_provided', confidence: 1, verified: false })

  const colourNote = colors.length ? 'Colours come from the camera crop.' : 'Colours were not detected.'
  const identity: ProductIdentity = {
    category,
    ...(userName ? { productName: userName } : {}),
    colors: colors.length ? colors : ['#8B5CF6'],
    ...(p.material ? { material: p.material } : {}),
    likelyUse: fit(`Probably ${p.use} (offline guess, not verified)`, 200),
    targetBuyer: fit(p.buyer, 200),
    visualDescription: fit(`Offline spirit: I cannot see images, so this is only a guess from your words. ${colourNote}`, 500),
    productFacts: facts,
    confidence: known ? (userCategory ? 0.35 : 0.25) : 0.1,
    faceAnchor: { x: p.anchor.x, y: p.anchor.y, scale: p.anchor.scale, rotation: 0, confidence: 0.2 },
    defaultPersonality: defaultPersonalityForCategory([userCategory, profile?.category, hint].filter(Boolean).join(' ')),
  }
  return ProductIdentitySchema.parse(identity)
}
