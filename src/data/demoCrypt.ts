/**
 * The Demo Crypt: twelve ORIGINAL, fictional products (no real brands/logos) rendered procedurally in Blender
 * (scripts/blender/products/**) and shipped as transparent cutouts in public/assets/demo/.
 *
 * Everything here is hand-authored and flagged isDemo. Brand names, label copy and product facts belong to the
 * fictional demo brands and are entered as `user_provided` + verified (the "brand" is us). Face anchors are
 * normalised to each cutout (origin top-left) and were placed on the blank label / body area of the render.
 * Pixel sizes are the real PNG sizes (checked by demoCrypt.test.ts).
 */
import type { Creature, FaceAnchor, Language, PersonalityId, Product, ProductFact } from '@shared/schemas'
import { buildVoiceConfig, getPersonality } from '@shared/personalities'

interface DemoSpec {
  slug: string
  name: string
  category: string
  brand: string
  size: { w: number; h: number }
  colors: string[]
  material: string
  likelyUse: string
  targetBuyer: string
  visualDescription: string
  facts: Array<[key: string, value: string]>
  /** face box centre (x, y) and size (w, h), all normalised to the cutout */
  face: { x: number; y: number; w: number; h: number }
  personality: PersonalityId
  creature: { name: string; language?: Language; accent: string }
}

const SPECS: DemoSpec[] = [
  {
    slug: 'sauce-boss',
    name: 'Sauce Boss Tomato Ketchup',
    category: 'Ketchup bottle',
    brand: 'Sauce Boss',
    size: { w: 454, h: 1029 },
    colors: ['#CD0F1C', '#E7D7B9', '#930712', '#14100B'],
    material: 'Plastic',
    likelyUse: 'Squeezed onto fries, sandwiches and anything that needs more drama.',
    targetBuyer: 'Households and snack lovers who like a loud condiment.',
    visualDescription:
      'Glossy red squeeze bottle with a cream flip-top cap and nozzle. Cream wrap label with black and red bands, a plain red tomato badge with a green leaf crown, and the red "SAUCE BOSS" wordmark.',
    facts: [
      ['Net volume', '500 ml'],
      ['Ingredients', 'Tomatoes, sugar, vinegar, salt, spices'],
      ['Storage', 'Keep refrigerated after opening and use within 8 weeks'],
      ['Packaging', 'Squeezable plastic bottle with flip-top cap'],
      ['Flavour', 'Classic tomato'],
      ['Label tagline', 'Squeeze gently. Cry dramatically.'],
    ],
    face: { x: 0.5, y: 0.66, w: 0.44, h: 0.17 },
    personality: 'dramatic-diva',
    creature: { name: 'Madame Squeez', accent: '#CD0F1C' },
  },
  {
    slug: 'zap-can',
    name: 'Zap Can Volt Berry Energy Drink',
    category: 'Energy drink can',
    brand: 'Zap Can',
    size: { w: 451, h: 1029 },
    colors: ['#09070E', '#A9D847', '#CDF88A', '#F3F4F4'],
    material: 'Aluminium',
    likelyUse: 'A cold can to drink when you need a loud pick-me-up.',
    targetBuyer: 'Adults who want a flavoured energy drink; not for children.',
    visualDescription:
      'Slim black aluminium can with a lime band, a big lime disc, and a chunky white "ZAP" wordmark with a hot-pink shadow. "CAN" in a lime pill and "VOLT BERRY" in pink underneath.',
    facts: [
      ['Flavour', 'Volt Berry'],
      ['Net volume', '250 ml'],
      ['Caffeine', '80 mg per 250 ml can'],
      ['Advisory', 'Not recommended for children, pregnant or breast-feeding women'],
      ['Serving', 'Best served cold'],
      ['Packaging', 'Aluminium can'],
    ],
    face: { x: 0.5, y: 0.385, w: 0.66, h: 0.26 },
    personality: 'hype-monster',
    creature: { name: 'Zapzilla', accent: '#A9D847' },
  },
  {
    slug: 'grandpa-mug',
    name: 'Grandpa Mug',
    category: 'Coffee mug',
    brand: 'Grandpa Mug',
    size: { w: 1029, h: 778 },
    colors: ['#EDB44D', '#CF9927', '#F1E6CE', '#492809'],
    material: 'Glazed stoneware',
    likelyUse: 'Holding a very patient cup of coffee or tea.',
    targetBuyer: 'Gift buyers and anyone who calls a nap "resting my eyes".',
    visualDescription:
      'Squat mustard-yellow ceramic mug with a cream glazed interior and a wide strap handle on the right. Brown stripe bands, a cream disc, "zZz", the serif word "GRANDPA" and a "5 MORE MINUTES" ribbon.',
    facts: [
      ['Capacity', '350 ml'],
      ['Material', 'Glazed stoneware'],
      ['Dishwasher safe', 'Yes'],
      ['Microwave safe', 'Yes'],
      ['Colour', 'Mustard with a cream interior'],
      ['Print', 'Dark-brown glaze print reading "5 more minutes"'],
    ],
    face: { x: 0.352, y: 0.55, w: 0.36, h: 0.37 },
    personality: 'sleepy-grandpa',
    creature: { name: 'Grandpa Brewster', accent: '#EDB44D' },
  },
  {
    slug: 'gravehopper-sneaker',
    name: 'Gravehopper High-Top',
    category: 'High-top sneaker',
    brand: 'Gravehopper',
    size: { w: 1029, h: 740 },
    colors: ['#110F17', '#A5E82A', '#F4F1E8', '#4E4D4E'],
    material: 'Canvas and rubber',
    likelyUse: 'Everyday wear and gym days.',
    targetBuyer: 'Gym-goers and streetwear fans.',
    visualDescription:
      'Black canvas high-top sneaker with a white rubber toe cap and midsole, a lime stripe along the sole, a lime lightning zig-zag on the side, lime collar and tongue label, and white laces.',
    facts: [
      ['Style', 'High-top lace-up sneaker'],
      ['Upper', 'Black canvas'],
      ['Sole', 'Rubber cupsole with a white midsole'],
      ['Available sizes', 'UK 6 to 11'],
      ['Care', 'Spot clean with a damp cloth'],
      ['Accent colour', 'Lime'],
    ],
    face: { x: 0.31, y: 0.6, w: 0.22, h: 0.22 },
    personality: 'gym-bro',
    creature: { name: 'Deadlift Dave', accent: '#A5E82A' },
  },
  {
    slug: 'maison-spectre',
    name: 'Eau de Spectre No. 13',
    category: 'Perfume bottle',
    brand: 'Maison Spectre',
    size: { w: 553, h: 1029 },
    colors: ['#34084B', '#936A0A', '#D9CFB8', '#FCCF92'],
    material: 'Glass',
    likelyUse: 'A spritz of fragrance for evenings out.',
    targetBuyer: 'Fragrance lovers who like a dramatic, dark bottle.',
    visualDescription:
      'Rounded-square deep violet glass bottle with a gold faceted cap and collar. A cream and gold label reads "MAISON SPECTRE", "Eau de Spectre" in script, "No. 13", "EAU DE PARFUM 50 ml".',
    facts: [
      ['Type', 'Eau de parfum'],
      ['Volume', '50 ml'],
      ['Scent notes', 'Violet, cedar and amber'],
      ['Bottle', 'Dark violet glass with a gold-tone cap'],
      ['Safety note', 'Flammable. Keep away from heat and flame'],
      ['Use', 'For external use only'],
    ],
    face: { x: 0.43, y: 0.56, w: 0.54, h: 0.19 },
    personality: 'royal-snob',
    creature: { name: 'Baroness Von Spritz', accent: '#936A0A' },
  },
  {
    slug: 'dhamaka-cooker',
    name: 'Dhamaka Deluxe 5L Pressure Cooker',
    category: 'Pressure cooker',
    brand: 'Dhamaka',
    size: { w: 1029, h: 661 },
    colors: ['#8C8E8F', '#BB0B28', '#0B0A0C', '#F4F6F8'],
    material: 'Aluminium and bakelite',
    likelyUse: 'Cooking rice, dal and curries quickly under pressure.',
    targetBuyer: 'Home cooks and family kitchens.',
    visualDescription:
      'Wide polished aluminium pressure cooker with a domed lid, black side handles, a black lid handle, a pressure-regulator weight and a red safety valve. A red and gold sticker reads "DHAMAKA DELUXE - 5 LITRE PRESSURE COOKER".',
    facts: [
      ['Model', 'Dhamaka Deluxe'],
      ['Capacity', '5 litres'],
      ['Body material', 'Aluminium'],
      ['Lid fittings', 'Pressure regulator weight and safety valve'],
      ['Handles', 'Black heat-resistant handles'],
      ['Induction compatible', 'No'],
    ],
    face: { x: 0.49, y: 0.585, w: 0.3, h: 0.24 },
    personality: 'bollywood-hero',
    creature: { name: 'Raj Seeti', language: 'hinglish', accent: '#BB0B28' },
  },
  {
    slug: 'telebrick-phone',
    name: 'Telebrick TB-1999',
    category: 'Old phone',
    brand: 'Telebrick',
    size: { w: 401, h: 1029 },
    colors: ['#6A6F76', '#A8D281', '#060609', '#C9CCD1'],
    material: 'Plastic',
    likelyUse: 'Calls and texts on a simple candy-bar handset.',
    targetBuyer: 'Retro-tech fans and people who miss antennas.',
    visualDescription:
      'Retro candy-bar mobile phone with a navy shell, silver face, a stubby antenna, a green monochrome LCD reading "NO SIGNAL / THEY KNOW.", soft keys, a round nav pad, green and red call keys and a 12-key number pad.',
    facts: [
      ['Model', 'TB-1999'],
      ['Display', 'Monochrome LCD'],
      ['Network', '2G only'],
      ['Battery', 'Removable rechargeable battery'],
      ['Keypad', 'Physical number keys'],
      ['Screen message', 'NO SIGNAL / THEY KNOW.'],
    ],
    face: { x: 0.44, y: 0.418, w: 0.588, h: 0.172 },
    personality: 'conspiracy-uncle',
    creature: { name: 'Uncle Static', accent: '#A8D281' },
  },
  {
    slug: 'moonwell-pot',
    name: 'Moonwell Oracle Planter',
    category: 'Plant pot',
    brand: 'Moonwell',
    size: { w: 649, h: 1028 },
    colors: ['#E77549', '#AB4C1A', '#386B26', '#C88D15'],
    material: 'Terracotta',
    likelyUse: 'Growing a snake plant on a shelf or windowsill.',
    targetBuyer: 'Plant owners who like celestial decor.',
    visualDescription:
      'Terracotta planter on a matching saucer with a hand-painted cream and gold moon-and-stars design around a round central medallion. A green snake plant with yellow-edged banded leaves grows from it.',
    facts: [
      ['Pot size', '6 inch (15 cm) terracotta pot'],
      ['Includes', 'Live snake plant and a drainage saucer'],
      ['Light', 'Bright indirect light; tolerates low light'],
      ['Watering', 'Every 2 to 3 weeks, let the soil dry between waterings'],
      ['Pet note', 'Keep away from pets that chew plants'],
      ['Decoration', 'Hand-painted moons and stars'],
    ],
    face: { x: 0.5, y: 0.807, w: 0.34, h: 0.15 },
    personality: 'cosmic-oracle',
    creature: { name: 'Madame Moonroot', accent: '#E77549' },
  },
  {
    slug: 'gloomies-snack',
    name: 'Gloomies Sour Cream & Existential Dread',
    category: 'Snack packet',
    brand: 'Gloomies',
    size: { w: 690, h: 1029 },
    colors: ['#3C0D64', '#C75B04', '#D3D2D0', '#8A72AE'],
    material: 'Foil film',
    likelyUse: 'A crunchy sour cream and onion snack.',
    targetBuyer: 'Snackers who enjoy a bit of attitude.',
    visualDescription:
      'Purple foil pillow bag with lime crimped seals, the lime "GLOOMIES" wordmark, a big white ghost silhouette, an orange "CRUNCHY & RUDE" starburst and an orange flavour band "SOUR CREAM & EXISTENTIAL DREAD".',
    facts: [
      ['Flavour', 'Sour cream and onion'],
      ['Net weight', '52 g'],
      ['Ingredients', 'Potatoes, sunflower oil, sour cream and onion seasoning (milk)'],
      ['Allergens', 'Contains milk'],
      ['Dietary', 'Suitable for vegetarians'],
      ['Packaging', 'Foil pillow bag'],
    ],
    face: { x: 0.471, y: 0.44, w: 0.47, h: 0.25 },
    personality: 'savage-critic',
    creature: { name: 'Crispin Cruel', accent: '#C75B04' },
  },
  {
    slug: 'dimly-lamp',
    name: 'Dimly Nightlight No. 7',
    category: 'Table lamp',
    brand: 'Dimly & Co.',
    size: { w: 724, h: 1028 },
    colors: ['#FBE6B7', '#88AF97', '#668875', '#D5CAB2'],
    material: 'Ceramic and fabric',
    likelyUse: 'A soft glow on a bedside table or shelf.',
    targetBuyer: 'People who like a warm, quiet room.',
    visualDescription:
      'Table lamp with a sage-green ceramic gourd base painted with cream moons and stars and a "DIMLY & CO." plate, a brass collar and a pull chain, topped by a glowing cream fabric drum shade.',
    facts: [
      ['Model', 'Nightlight No. 7'],
      ['Base', 'Glazed sage-green ceramic'],
      ['Shade', 'Fabric drum shade'],
      ['Bulb', 'E14 warm-white LED bulb included'],
      ['Switch', 'Pull chain'],
      ['Cord length', '1.5 m'],
    ],
    face: { x: 0.5, y: 0.213, w: 0.49, h: 0.21 },
    personality: 'shy-ghost',
    creature: { name: 'Wisp', accent: '#FBE6B7' },
  },
  {
    slug: 'captain-grudge',
    name: "Captain Grudge's Spiced Molasses Syrup",
    category: 'Spiced syrup bottle',
    brand: "Captain Grudge's",
    size: { w: 545, h: 1029 },
    colors: ['#051B0E', '#CEB988', '#C79857', '#EFD8A4'],
    material: 'Glass',
    likelyUse: 'Poured over pancakes, porridge or ice cream.',
    targetBuyer: 'Home cooks who like a pirate-themed pantry.',
    visualDescription:
      'Squat dark-green glass bottle with a cork stopper, a red wax seal with drips and a rope wrapped round the neck. A parchment label reads "CAPTAIN GRUDGE\'S - SPICED MOLASSES SYRUP" with a compass ring and skull-and-crossbones marks.',
    facts: [
      ['Net volume', '330 ml'],
      ['Flavour', 'Molasses with clove, cinnamon and star anise'],
      ['Alcohol', 'Contains no alcohol'],
      ['Suggested use', 'Pour over pancakes, porridge or ice cream'],
      ['Storage', 'Store sealed in a cool place; refrigerate after opening'],
      ['Bottle', 'Dark green glass with a cork stopper'],
    ],
    face: { x: 0.5, y: 0.736, w: 0.355, h: 0.16 },
    personality: 'grumpy-pirate',
    creature: { name: 'Captain Grudge', accent: '#C79857' },
  },
  {
    slug: 'stuckup-memo',
    name: 'Stuck-Up Memo Cube',
    category: 'Sticky note memo cube',
    brand: 'Stuck-Up',
    size: { w: 1028, h: 869 },
    colors: ['#EFD453', '#EF92A9', '#94C4EC', '#139055', '#B01214'],
    material: 'Paper',
    likelyUse: 'Jotting reminders and sticking them everywhere.',
    targetBuyer: 'Students, interns and desk workers.',
    visualDescription:
      'Cube of sticky-note sheets in five bright colours with a ruled yellow front sheet headed "NOTES TO SELF", a red "URGENT!" stamp and a five-item to-do list, plus red, blue and green page flags poking out of the side.',
    facts: [
      ['Sheets', '400 sheets'],
      ['Size', '7.6 x 7.6 cm (3 x 3 in)'],
      ['Colours', 'Five bright colours in one cube'],
      ['Adhesive', 'Repositionable adhesive strip'],
      ['Front print', 'Ruled "Notes to self" sheet'],
      ['Flags', 'Includes three coloured page flags'],
    ],
    face: { x: 0.331, y: 0.4, w: 0.456, h: 0.26 },
    personality: 'nervous-intern',
    creature: { name: 'Nervous Nate', accent: '#EFD453' },
  },
]

const BASE_TIME = Date.UTC(2026, 9, 24, 9, 0, 0)
const iso = (i: number) => new Date(BASE_TIME + i * 3_600_000).toISOString()

const fact = ([key, value]: [string, string]): ProductFact => ({
  key,
  value,
  source: 'user_provided',
  confidence: 1,
  verified: true,
})

function faceAnchor(f: DemoSpec['face']): FaceAnchor {
  return { x: f.x, y: f.y, scale: f.w, width: f.w, height: f.h, rotation: 0, confidence: 0.95 }
}

function toProduct(s: DemoSpec, i: number): Product {
  const facts = s.facts.map(fact)
  const anchor = faceAnchor(s.face)
  return {
    id: `demo_${s.slug}`,
    name: s.name,
    category: s.category,
    cutout: { kind: 'url', url: `/assets/demo/${s.slug}.png` },
    cutoutSize: s.size,
    identity: {
      category: s.category,
      brandGuess: s.brand,
      productName: s.name,
      colors: s.colors,
      material: s.material,
      likelyUse: s.likelyUse,
      targetBuyer: s.targetBuyer,
      visualDescription: s.visualDescription,
      productFacts: facts,
      confidence: 1,
      faceAnchor: anchor,
      defaultPersonality: s.personality,
    },
    facts,
    faceAnchor: anchor,
    isDemo: true,
    createdAt: iso(i),
    updatedAt: iso(i),
  }
}

function toCreature(s: DemoSpec, i: number): Creature {
  const preset = getPersonality(s.personality)
  const language = s.creature.language ?? 'en'
  return {
    id: `demo_creature_${s.slug}`,
    productId: `demo_${s.slug}`,
    name: s.creature.name,
    personalityCardId: s.personality,
    catchphrase: preset.catchphrases[language][0],
    sliders: { ...preset.sliders },
    voiceConfig: buildVoiceConfig(preset, preset.sliders, language, 'kokoro'),
    appearance: {
      eyeStyle: preset.animation.eyeStyle,
      mouthStyle: preset.animation.mouthStyle,
      accessories: [],
      accent: s.creature.accent,
    },
    isFusion: false,
    parentCreatureIds: [],
    cursedVariant: false,
    isDemo: true,
    createdAt: iso(i),
    updatedAt: iso(i),
  }
}

export const DEMO_PRODUCTS: Product[] = SPECS.map(toProduct)
export const DEMO_CREATURES: Creature[] = SPECS.map(toCreature)
