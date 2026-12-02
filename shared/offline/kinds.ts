/**
 * Product kinds: a small comic lexicon that lets the offline spirit be specific about WHAT a product is
 * (its signature part, its signature action, its bad habit) without ever claiming anything about the real product.
 * Every field is a joke about the CATEGORY of object ("ketchup bottles make a rude noise at the last inch"), never a
 * statement about a particular item, its contents, performance, safety or price.
 *
 * Used by fuse (features, pitches, names) and speak (roasts aimed at another creature's product). Pure, DOM-free.
 */

export interface Kind {
  id: string
  /** the object as a bare noun phrase ("energy drink"), for jokes about it when only its label is known */
  noun: string
  /** matched against "<category> <product name>" lower-cased */
  re: RegExp
  /** signature physical part, bare singular noun phrase ("squeeze cap") */
  part: string
  /** signature action, third person singular ("hisses") */
  verb: string
  /** a self-contained clause that follows "that" ("opens with a hiss and an opinion") */
  habit: string
  /** the thing everybody notices, bare noun phrase ("hiss") */
  sig: string
  /** concept price-tier lean: 0 budget, 1 mid, 2 premium (only ever shown as a tier label) */
  tier: 0 | 1 | 2
  /** pun fragments for generated names, lower-case */
  stems: string[]
}

/** order matters: the first match wins, so specific kinds come before general ones */
export const KINDS: readonly Kind[] = [
  { id: 'ketchup', noun: 'ketchup bottle', re: /ketchup|catsup|tomato sauce|hot sauce|chil+i sauce|mayo|mustard|salsa|condiment|squeeze bottle|dressing/, part: 'squeeze cap', verb: 'squelches', habit: 'makes a rude noise at the last inch', sig: 'last-inch gurgle', tier: 0, stems: ['ketch', 'chup', 'squeez', 'sauce'] },
  { id: 'syrup', noun: 'syrup bottle', re: /syrup|molasses|honey|\bjam\b|jaggery|treacle|marmalade|spread|maple/, part: 'spout', verb: 'drizzles', habit: 'pours slower the harder you hurry it', sig: 'slow pour', tier: 1, stems: ['drizzle', 'syrup', 'drip', 'sticky', 'sweet'] },
  { id: 'energy', noun: 'energy drink', re: /energy|soda|cola|fizz|soft drink|\bcan\b|\bpop\b/, part: 'pull tab', verb: 'hisses', habit: 'opens with a hiss and an opinion', sig: 'hiss', tier: 1, stems: ['zap', 'volt', 'fizz', 'jolt', 'up'] },
  { id: 'mug', noun: 'mug', re: /\bmug|\bcup\b|coffee|\btea\b|teapot|kettle|flask|thermos|tumbler|chai|cuppa/, part: 'handle', verb: 'steams', habit: 'leaves a ring on every table out of principle', sig: 'ring on the table', tier: 1, stems: ['mug', 'brew', 'sip', 'cup', 'steam'] },
  { id: 'sneaker', noun: 'sneaker', re: /sneaker|shoe|boot|trainer|sandal|high-?top|footwear|slipper|loafer|\bheels?\b|kicks/, part: 'lace', verb: 'squeaks', habit: 'announces every entrance with a squeak', sig: 'squeak', tier: 1, stems: ['sneak', 'kick', 'lace', 'hop', 'step'] },
  { id: 'perfume', noun: 'perfume bottle', re: /perfume|fragrance|cologne|\beau\b|deodorant|spritz|\bscent|attar|body spray|aftershave/, part: 'spray nozzle', verb: 'spritzes', habit: 'arrives in a cloud before it arrives', sig: 'cloud', tier: 2, stems: ['spritz', 'scent', 'eau', 'mist', 'fume'] },
  { id: 'cooker', noun: 'cooker', re: /cooker|pressure|steamer|saucepan|kadhai|tawa|stove|blender|mixer|toaster|fryer|kitchen|\boven\b|microwave|appliance/, part: 'whistle', verb: 'whistles', habit: 'whistles when it has had enough', sig: 'whistle', tier: 1, stems: ['cook', 'whistle', 'press', 'steam', 'simmer'] },
  { id: 'phone', noun: 'phone', re: /phone|handset|telephone|mobile|landline|walkie|pager|\bradio\b|antenna|\bcell\b|telebrick/, part: 'antenna', verb: 'rings', habit: 'rings at the worst possible moment out of principle', sig: 'ringtone', tier: 0, stems: ['brick', 'ring', 'tele', 'dial', 'line'] },
  { id: 'planter', noun: 'plant pot', re: /plant|planter|flower|vase|terracotta|succulent|garden|\bseed|\bpot\b|bonsai|cactus/, part: 'saucer', verb: 'sprouts', habit: 'holds a grudge and a root system', sig: 'root system', tier: 0, stems: ['root', 'sprout', 'pot', 'leaf', 'sap'] },
  { id: 'snack', noun: 'snack packet', re: /snack|chips|crisps|packet|namkeen|biscuit|cookie|wafer|popcorn|chocolate|candy|candies|cereal|noodle|pretzel|sweets|\bbar\b|toffee|rusk|cracker|gloomies|sour cream/, part: 'foil flap', verb: 'crinkles', habit: 'crinkles loudly in the quietest room', sig: 'crinkle', tier: 0, stems: ['crisp', 'crunch', 'snack', 'crinkle', 'nibble'] },
  { id: 'lamp', noun: 'lamp', re: /lamp|light|lantern|bulb|torch|candle|\bled\b|glow|diya/, part: 'shade', verb: 'glows', habit: 'glows politely and hopes nobody looks', sig: 'glow', tier: 1, stems: ['glow', 'lumen', 'dim', 'light', 'wick'] },
  { id: 'book', noun: 'book', re: /book|novel|magazine|comic|diary|journal|planner|newspaper/, part: 'spine', verb: 'rustles', habit: 'judges you by how you hold it', sig: 'dog-eared corner', tier: 1, stems: ['tome', 'page', 'spine', 'leaf', 'book'] },
  { id: 'memo', noun: 'sticky note', re: /sticky|memo|\bnote|post-?it|notepad|stationery|\bpen\b|pencil|marker|stapler|eraser/, part: 'sticky strip', verb: 'sticks', habit: 'sticks its opinions on everything', sig: 'stickiness', tier: 0, stems: ['stick', 'memo', 'note', 'jot', 'post'] },
  { id: 'soap', noun: 'soap bottle', re: /soap|shampoo|toothpaste|lotion|face cream|\bgel\b|\bwash\b|cleanser|detergent|sanitiser|sanitizer|conditioner|moisturi/, part: 'pump', verb: 'lathers', habit: 'lathers up at the slightest provocation', sig: 'lather', tier: 0, stems: ['lather', 'suds', 'foam', 'pump', 'bubble'] },
  { id: 'headphones', noun: 'pair of headphones', re: /headphone|earphone|earbud|speaker|headset|airpod|audio/, part: 'earcup', verb: 'hums', habit: 'tangles itself on purpose', sig: 'tangle', tier: 1, stems: ['beat', 'bass', 'hum', 'tangle', 'tune'] },
  { id: 'watch', noun: 'watch', re: /watch|clock|alarm|timer|stopwatch|hourglass/, part: 'dial', verb: 'ticks', habit: 'runs five minutes off and is fully convinced', sig: 'tick', tier: 2, stems: ['tick', 'tock', 'time', 'dial', 'hand'] },
  { id: 'bag', noun: 'bag', re: /\bbags?\b|backpack|purse|wallet|luggage|suitcase|handbag|\btote|pouch|satchel/, part: 'zip', verb: 'zips', habit: 'swallows the one thing you need', sig: 'zip', tier: 1, stems: ['zip', 'pack', 'tote', 'stash', 'carry'] },
  { id: 'toy', noun: 'toy', re: /\btoy|doll|teddy|plush|lego|puzzle|\bgame|robot|figurine|action figure/, part: 'squeaker', verb: 'rattles', habit: 'turns up underfoot at night', sig: 'rattle', tier: 0, stems: ['toy', 'plush', 'rattle', 'play', 'squeak'] },
  { id: 'gadget', noun: 'gadget', re: /remote|charger|cable|adapter|adaptor|\bmouse\b|keyboard|gadget|laptop|tablet|battery|power ?bank|\busb|electronic|camera|console|controller/, part: 'cable', verb: 'buzzes', habit: 'is never where you left it', sig: 'blinking light', tier: 1, stems: ['volt', 'byte', 'plug', 'amp', 'charge'] },
  { id: 'umbrella', noun: 'umbrella', re: /umbrella|raincoat|poncho|parasol/, part: 'spoke', verb: 'unfurls', habit: 'opens indoors out of spite', sig: 'drip', tier: 0, stems: ['brolly', 'umbra', 'drizzle', 'rain', 'spoke'] },
  { id: 'glasses', noun: 'pair of glasses', re: /glasses|sunglass|spectacle|eyewear|goggles/, part: 'lens', verb: 'squints', habit: 'is on your head the whole time', sig: 'smudge', tier: 1, stems: ['lens', 'specs', 'shade', 'glare', 'squint'] },
  { id: 'fan', noun: 'fan', re: /\bfan\b|cooler|heater|air conditioner|humidifier|purifier/, part: 'blade', verb: 'whirs', habit: 'blows hot and cold about everything', sig: 'whirr', tier: 1, stems: ['whirr', 'breeze', 'fan', 'spin', 'gust'] },
  { id: 'jar', noun: 'jar', re: /\bjar\b|pickle|achar|container|\btin\b|lunch ?box|tiffin|\bbox\b|canister/, part: 'lid', verb: 'pops', habit: 'only opens for whoever is not trying', sig: 'pop', tier: 0, stems: ['jar', 'lid', 'pop', 'stash', 'seal'] },
  { id: 'bottle', noun: 'water bottle', re: /water|bottle|sipper|\bjug\b|canteen|carafe/, part: 'screw cap', verb: 'sloshes', habit: 'sloshes at the exact moment you want silence', sig: 'slosh', tier: 0, stems: ['slosh', 'bottle', 'aqua', 'sip', 'flow'] },
]

export const GENERIC_KIND: Kind = {
  id: 'thing',
  noun: 'thing',
  re: /(?:)/,
  part: 'label',
  verb: 'wobbles',
  habit: 'has opinions about its own shelf',
  sig: 'label',
  tier: 1,
  stems: [],
}

/** The comic kind of a product, from its category and (optionally) its product name. Never throws. */
export function kindOf(category: string, productName?: string): Kind {
  const hay = `${category} ${productName ?? ''}`.toLowerCase()
  return KINDS.find((k) => k.re.test(hay)) ?? GENERIC_KIND
}

/** "a" or "an" for a lower-cased noun phrase */
export const withArticle = (phrase: string): string => `${/^[aeiou]/u.test(phrase) ? 'an' : 'a'} ${phrase}`
