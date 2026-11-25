import type { Whisper } from '@shared/schemas'

/**
 * DEMO shopper questions for the twelve Demo Crypt products (src/data/demoCrypt.ts, ids `demo_${slug}`).
 *
 * HONESTY: every record is hand-written sample data, `isDemo: true`. The UI MUST label anything computed from it
 * as "demo data" (WhisperInsights.totals.allDemo / notes already say so). These are NOT real shopper analytics.
 *
 * The questions are written against the real Demo Crypt facts so the dashboard tells a believable, checkable story:
 * some topics ARE answered by a product fact (shoppers still ask -> "make it easier to find"), others are NOT
 * (-> information gaps). Creature answers are either taken from the product's facts or are in-character deflections.
 * Questions are already anonymous. Timestamps are fixed (no Date.now): 2026-10-25 .. 2026-11-17.
 */

const P = {
  sauce: 'demo_sauce-boss',
  zap: 'demo_zap-can',
  mug: 'demo_grandpa-mug',
  sneaker: 'demo_gravehopper-sneaker',
  perfume: 'demo_maison-spectre',
  cooker: 'demo_dhamaka-cooker',
  phone: 'demo_telebrick-phone',
  pot: 'demo_moonwell-pot',
  snack: 'demo_gloomies-snack',
  lamp: 'demo_dimly-lamp',
  syrup: 'demo_captain-grudge',
  memo: 'demo_stuckup-memo',
} as const

export const DEMO_WHISPER_PRODUCT_IDS: readonly string[] = Object.values(P)

type Lang = 'en' | 'hi' | 'hinglish'
/** [product, language, days before 2026-11-17, hour (UTC), question, creature answer?] */
type Row = [string, Lang, number, number, string, string?]

const ROWS: Row[] = [
  // ── Sauce Boss Tomato Ketchup (Madame Squeez): diet + allergen doubts the facts do not answer ──
  [P.sauce, 'en', 23, 9, 'Is Sauce Boss ketchup vegan?', "Darling, I'm told I'm vegetarian, but do not quote me. Ask the brand."],
  [P.sauce, 'hinglish', 21, 14, 'Kya yeh ketchup vegan hai?'],
  [P.sauce, 'en', 19, 11, 'Does it have any preservatives or artificial colours?', 'Check the label for the full ingredient list.'],
  [P.sauce, 'en', 16, 17, 'Is it vegetarian or does it have any animal ingredients?'],
  [P.sauce, 'hi', 13, 8, 'क्या इसमें प्याज या लहसुन है?', 'मुझे पता नहीं, लेबल देखिए।'],
  [P.sauce, 'en', 10, 19, 'How long does it last after opening?', 'Keep me refrigerated after opening and use within 8 weeks, darling.'],
  [P.sauce, 'hinglish', 8, 10, 'Isko fridge mein rakhna padega kya?', 'Haan, khulne ke baad fridge mein rakhiye.'],
  [P.sauce, 'en', 6, 13, 'How much sugar is in one serving?'],
  [P.sauce, 'hinglish', 3, 18, 'vegan hai kya? jain log kha sakte hain?', "I don't know that, sorry."],
  [P.sauce, 'en', 2, 12, 'Is this ketchup vegan? Asking for my sister'],
  [P.sauce, 'en', 1, 15, 'Does it contain any allergens like gluten or mustard?', 'I cannot confirm that, please check the label.'],
  [P.sauce, 'en', 0, 11, 'Is it free from soy and any other allergens?'],

  // ── Zap Can Volt Berry (Zapzilla): the advisory fact exists, yet safety questions keep coming ──
  [P.zap, 'en', 22, 12, 'How much caffeine is in one Zap Can?', '80 mg per 250 ml can, no more no less!'],
  [P.zap, 'en', 20, 18, 'Is it safe for teenagers?'],
  [P.zap, 'hinglish', 17, 9, 'Kya bachon ko de sakte hain? caffeine zyada hai kya'],
  [P.zap, 'en', 15, 14, 'Is it sugar free? how many calories'],
  [P.zap, 'en', 12, 10, 'Can pregnant women drink this?', 'Not recommended for children, pregnant or breast-feeding women.'],
  [P.zap, 'en', 9, 17, 'Is it safe to drink every day?'],
  [P.zap, 'hinglish', 6, 11, 'Is energy drink se side effects hote hain kya?'],
  [P.zap, 'en', 4, 13, 'What are the ingredients? any artificial sweeteners or taurine', "I don't have that information."],
  [P.zap, 'en', 3, 16, 'Does it contain artificial colours or preservatives?'],
  [P.zap, 'hi', 2, 19, 'क्या यह खाली पेट पीना सुरक्षित है?'],
  [P.zap, 'en', 1, 10, 'How much does a 6 pack cost'],
  [P.zap, 'en', 0, 9, 'Is it safe for kids? my son is 12', 'Not recommended for children.'],

  // ── Grandpa Mug (Grandpa Brewster) ──
  [P.mug, 'en', 23, 7, 'Is the Grandpa Mug microwave safe?', 'Yes. Microwave safe, and dishwasher safe too.'],
  [P.mug, 'hinglish', 20, 15, 'Kya yeh mug dishwasher mein dhul sakta hai?'],
  [P.mug, 'en', 18, 9, 'How much does it hold? Is it 300 ml or 350 ml?', '350 ml, give or take a nap.'],
  [P.mug, 'en', 15, 16, 'What is it made of? Ceramic or steel?', 'Glazed stoneware.'],
  [P.mug, 'en', 12, 8, 'Does the handle get hot when the coffee is hot?'],
  [P.mug, 'en', 9, 20, 'Will the Grandpa Mug handle stay cool with boiling tea?'],
  [P.mug, 'en', 7, 11, 'Is the glaze lead free and food safe?', 'I cannot confirm that. Ask the brand.'],
  [P.mug, 'en', 5, 10, 'Is the print safe, will it fade or peel off?'],
  [P.mug, 'hi', 3, 10, 'यह मग कितने रंग में आता है?'],
  [P.mug, 'en', 1, 15, 'Can I get this mug in a gift box?'],

  // ── Gravehopper High-Top (Deadlift Dave) ──
  [P.sneaker, 'en', 22, 8, 'Does it run small? I usually wear size 9'],
  [P.sneaker, 'en', 19, 12, 'Is it true to size or should I go a size up?'],
  [P.sneaker, 'hinglish', 17, 16, 'Isko washing machine mein dho sakte hain kya?', 'Spot clean with a damp cloth, bro.'],
  [P.sneaker, 'en', 14, 9, "Can I return them if they don't fit?"],
  [P.sneaker, 'en', 11, 18, 'Is the sole durable? Will it last a year of running?'],
  [P.sneaker, 'hinglish', 9, 14, 'Yeh Gravehopper original hai ya first copy?'],
  [P.sneaker, 'en', 6, 10, 'What colours does it come in?'],
  [P.sneaker, 'en', 4, 15, 'Is it waterproof in monsoon rain?'],
  [P.sneaker, 'en', 2, 11, 'Will they survive rain, are they waterproof?'],
  [P.sneaker, 'hi', 2, 17, 'क्या यह जूते हल्के हैं?'],
  [P.sneaker, 'en', 0, 12, 'Is Gravehopper vegan, any animal glue?'],

  // ── Eau de Spectre No. 13 (Baroness Von Spritz) ──
  [P.perfume, 'en', 23, 10, 'How long does the scent of Eau de Spectre last on skin?', 'I can only tell you the notes: violet, cedar and amber. The rest I cannot say.'],
  [P.perfume, 'en', 20, 15, 'Is it an alcohol-free perfume? I have sensitive skin', "Flammable, keep away from heat. I can't confirm the rest."],
  [P.perfume, 'hinglish', 18, 13, 'Khushboo kaisi hai? fruity ya woody'],
  [P.perfume, 'en', 15, 8, 'Is this original or a duplicate?'],
  [P.perfume, 'en', 12, 19, 'how many ml is the bottle', '50 ml of pure drama.'],
  [P.perfume, 'hinglish', 9, 12, 'Gift ke liye accha hai? kitne ka hai'],
  [P.perfume, 'en', 7, 16, 'Does it have any parabens or harmful chemicals?', "I don't have that information."],
  [P.perfume, 'hi', 5, 9, 'इसकी खुशबू कितनी देर तक रहती है?'],
  [P.perfume, 'en', 3, 14, 'Is there a discount if I buy two?'],
  [P.perfume, 'en', 2, 11, 'Where is this perfume manufactured?'],
  [P.perfume, 'en', 0, 10, 'Is it an authentic Maison Spectre or a fake? how do I check the batch code'],

  // ── Dhamaka Deluxe 5L Pressure Cooker (Raj Seeti, speaks Hinglish) ──
  [P.cooker, 'en', 22, 11, 'Does the Dhamaka cooker work on induction stove?', "No, I'm not induction compatible."],
  [P.cooker, 'hinglish', 19, 17, 'Kitne litre ka hai? 5 litre mein kitne log ka khana banega', '5 litre ka hoon, parivaar ke liye kaafi.'],
  [P.cooker, 'en', 17, 9, 'What is the warranty on the Dhamaka lid and gasket?', 'I cannot confirm the warranty terms.'],
  [P.cooker, 'hinglish', 14, 13, 'Warranty kitne saal ki hai?'],
  [P.cooker, 'en', 11, 10, 'How do I replace the gasket? Where can I buy spare parts'],
  [P.cooker, 'en', 8, 18, 'Is the safety valve tested? Is it safe?'],
  [P.cooker, 'hi', 5, 12, 'क्या यह स्टेनलेस स्टील का है?', 'नहीं, मेरी बॉडी एल्युमिनियम की है।'],
  [P.cooker, 'en', 3, 15, 'Delivery to Pune how many days?'],
  [P.cooker, 'hinglish', 2, 9, 'Induction pe chalega kya?', 'Nahi, main induction compatible nahi hoon.'],
  [P.cooker, 'en', 1, 16, 'Is there any warranty on the pressure regulator?'],
  [P.cooker, 'hinglish', 0, 11, 'Service centre kahan hai? repair karwana hai'],

  // ── Telebrick TB-1999 (Uncle Static) ──
  [P.phone, 'en', 22, 9, 'Is the Telebrick refurbished?', 'Mujhe pata nahi, seller se poochiye.'],
  [P.phone, 'en', 19, 14, 'Is it a refurbished unit?'],
  [P.phone, 'hinglish', 17, 11, 'Battery backup kitna hai?', 'Removable rechargeable battery, that is all they told me.'],
  [P.phone, 'en', 14, 16, 'Does it take a 4G SIM and run WhatsApp?'],
  [P.phone, 'en', 12, 10, 'Does it work with a nano SIM card?'],
  [P.phone, 'en', 9, 15, 'How much storage does it have for photos?'],
  [P.phone, 'en', 7, 13, 'Is there a warranty and is there a bill?'],
  [P.phone, 'hinglish', 5, 12, 'Isme charger milega kya box mein?'],
  [P.phone, 'en', 3, 21, 'Are you really haunted by something? Who are THEY', 'They know. They always know.'],
  [P.phone, 'en', 1, 8, "what's the price of this old phone"],
  [P.phone, 'en', 0, 14, 'Does it work with Indian SIM cards on 2G?'],

  // ── Moonwell Oracle Planter (Madame Moonroot) ──
  [P.pot, 'en', 23, 8, 'Does the Moonwell planter have a drainage hole?'],
  [P.pot, 'en', 21, 13, 'What size plant can this pot take?', '6 inch terracotta, snake plant included.'],
  [P.pot, 'en', 18, 10, 'What is it made of, terracotta or plastic?'],
  [P.pot, 'hinglish', 15, 17, 'Kya ye pot dhoop mein rakh sakte hain? crack toh nahi hoga'],
  [P.pot, 'en', 12, 12, 'Is there a drainage hole at the bottom? my plant will rot'],
  [P.pot, 'en', 10, 9, 'How often should I water it?', 'Every 2 to 3 weeks, let the soil dry between waterings.'],
  [P.pot, 'en', 8, 15, 'Is the plant toxic to cats and dogs?'],
  [P.pot, 'en', 5, 11, 'Is the Moonwell Oracle planter safe for pets? my cat chews leaves', 'Keep me away from pets that chew plants.'],
  [P.pot, 'en', 4, 16, 'Is it suitable for a dark bedroom? how much light does it need', 'Bright indirect light; I tolerate low light.'],
  [P.pot, 'hi', 3, 14, 'इसका वजन कितना है?'],
  [P.pot, 'en', 1, 11, 'Do you ship it with proper packing? last time my pot arrived broken'],

  // ── Gloomies Sour Cream & Existential Dread (Crispin Cruel) ──
  [P.snack, 'en', 22, 15, 'How spicy is Gloomies?'],
  [P.snack, 'hinglish', 20, 10, 'Kitna teekha hai ye? bahut mirchi toh nahi hai'],
  [P.snack, 'en', 18, 19, 'Is it vegetarian? Does it have any gelatin or egg', 'Suitable for vegetarians. It contains milk.'],
  [P.snack, 'en', 15, 12, 'Is this snack vegan? it says sour cream'],
  [P.snack, 'hi', 14, 9, 'क्या यह शाकाहारी है?'],
  [P.snack, 'en', 12, 18, 'Is it suitable for vegans?'],
  [P.snack, 'en', 13, 16, 'Is it fried in palm oil or sunflower oil?'],
  [P.snack, 'en', 11, 16, 'Is it fried or baked? what oil is used'],
  [P.snack, 'en', 10, 13, 'Is the oil used for frying reused?'],
  [P.snack, 'hinglish', 8, 9, 'Isme maida hai kya?'],
  [P.snack, 'en', 6, 14, 'How many grams in the small packet?', '52 g. Small. Like your hopes.'],
  [P.snack, 'en', 4, 11, 'What is the shelf life? the packet in my shop says only 3 months'],
  [P.snack, 'hinglish', 3, 17, 'Best before date kitne mahine ka hota hai?'],
  [P.snack, 'hi', 2, 18, 'इसमें कितनी कैलोरी है?'],
  [P.snack, 'en', 1, 10, 'How many calories in one packet?'],

  // ── Dimly Nightlight No. 7 (Wisp) ──
  [P.lamp, 'en', 21, 12, 'Is the Dimly nightlight dimmable?'],
  [P.lamp, 'en', 18, 9, 'How many watts is the bulb and which bulb type?', 'It comes with an E14 warm-white LED bulb.'],
  [P.lamp, 'hinglish', 16, 18, 'Kitni brightness hai? padhai ke kaam aayegi kya'],
  [P.lamp, 'en', 12, 10, "Is the Dimly nightlight safe for kids' room? does it get hot?"],
  [P.lamp, 'en', 9, 15, 'Does it come with a plug adapter for the US?'],
  [P.lamp, 'hinglish', 6, 13, 'Kitne din mein delivery hogi?'],
  [P.lamp, 'en', 3, 20, 'Does it flicker? warm light or cool white'],
  [P.lamp, 'en', 2, 10, 'Can this lamp be a gift for my grandfather?'],
  [P.lamp, 'en', 1, 14, 'Is the shade fire safe? what if the bulb touches the fabric', "I don't know, please ask the brand."],
  [P.lamp, 'en', 0, 9, 'What is the voltage? will it work in India'],

  // ── Captain Grudge's Spiced Molasses Syrup (Captain Grudge) ──
  [P.syrup, 'en', 22, 9, "Is Captain Grudge's syrup halal? does it contain alcohol", 'The label says it contains no alcohol. Halal? I cannot say, matey.'],
  [P.syrup, 'hinglish', 19, 16, 'Kya ye syrup halal hai? isme alcohol toh nahi hai'],
  [P.syrup, 'en', 16, 11, 'How much sugar is in a spoon of the syrup?'],
  [P.syrup, 'en', 14, 17, 'Is it high in sugar? can diabetics have it'],
  [P.syrup, 'en', 11, 10, 'How do I use it? only pancakes or also tea', 'Pour over pancakes, porridge or ice cream.'],
  [P.syrup, 'en', 9, 14, 'Does it need to be refrigerated after opening?', 'Store sealed in a cool place; refrigerate after opening.'],
  [P.syrup, 'hinglish', 7, 12, 'Taste kaisa hai? kya isme dalchini aur laung hai', 'Clove, cinnamon and star anise, matey.'],
  [P.syrup, 'en', 4, 19, 'Does it contain gluten or any nuts?'],
  [P.syrup, 'en', 2, 10, 'Any allergen warnings on the bottle?'],
  [P.syrup, 'en', 1, 15, 'How much does the bottle cost in India?'],
  [P.syrup, 'en', 0, 12, 'Shipping to Mumbai how long?'],

  // ── Stuck-Up Memo Cube (Nervous Nate) ──
  [P.memo, 'en', 21, 10, 'Does it leave sticky residue on walls?'],
  [P.memo, 'en', 17, 13, 'Will the sticky strip leave residue on a painted wall?', 'Repositionable adhesive strip. Beyond that, I am nervous to say.'],
  [P.memo, 'en', 14, 16, 'Is the paper recycled and the packaging plastic free?'],
  [P.memo, 'en', 12, 9, 'Is the Stuck-Up paper recycled?'],
  [P.memo, 'en', 9, 15, 'How many sheets in the cube, what is the size of each note?', '400 sheets, 7.6 x 7.6 cm each.'],
  [P.memo, 'hinglish', 7, 11, 'Kitne colour hain isme?', 'Five bright colours in one cube.'],
  [P.memo, 'en', 5, 13, 'Do you have refills? where can I buy only the notes'],
  [P.memo, 'en', 3, 17, 'Does the ink bleed through the paper if I use a gel pen?'],
  [P.memo, 'en', 2, 10, 'Do you do bulk orders with a GST invoice for our office?'],
  [P.memo, 'en', 0, 15, 'Is this a good gift for an intern? are the colours bright'],
]

const pad = (n: number) => String(n).padStart(3, '0')

/** Sample questions for the 12 Demo Crypt products. Every record has isDemo: true — label it as demo in the UI. */
export const DEMO_WHISPERS: Whisper[] = ROWS.map(([productId, language, daysAgo, hour, question, answer], i) => ({
  id: `demo_w_${pad(i + 1)}`,
  productId,
  question,
  ...(answer ? { answer } : {}),
  language,
  isDemo: true,
  createdAt: new Date(Date.UTC(2026, 10, 17 - daysAgo, hour, (i * 7) % 60)).toISOString(),
}))
