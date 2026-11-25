/**
 * Claim lexicon: precompiled regexes for unsupported medical / health / nutrition / safety / price /
 * competitor / awards / guarantee / performance / eco / origin claims in English, Hindi (Devanagari)
 * and Hinglish. Patterns run against the NORMALISED sentence (see text.ts: accents, nukta, invisibles
 * stripped, look-alikes folded, Devanagari digits -> ASCII). Hindi patterns are therefore written
 * without nukta. Hindi sources are normalised here too.
 *
 * A match is only a violation when (a) it is not negated ("can't promise it cures ...") and
 * (b) no verified fact supports it (facts.ts) - unless the brand made the topic strict.
 */
import type { ClaimRule, ClaimTopic, GuardrailReason } from './types'
import { normalizeForMatch } from './text'
import { prepAlts } from './facts'

const B0 = String.raw`(?<![\p{L}\p{M}\p{N}])`
const B1 = String.raw`(?![\p{L}\p{M}\p{N}])`

interface RuleOpts {
  negatable?: boolean
  marketingOnly?: boolean
  check?: (m: RegExpExecArray) => boolean
  support?: string[][] | ((m: RegExpExecArray) => string[][])
  numeric?: boolean | { ctx: RegExp }
  derive?: boolean
  /** do not require a non-letter before the match (Devanagari / symbol starts) */
  noStart?: boolean
  /** do not require a non-letter after the match (Devanagari inflections) */
  noEnd?: boolean
}

export const RULES: ClaimRule[] = []

function add(id: string, reason: GuardrailReason, topic: ClaimTopic, src: string, o: RuleOpts = {}): void {
  const body = normalizeForMatch(src)
  const re = new RegExp(`${o.noStart ? '' : B0}(?:${body})${o.noEnd ? '' : B1}`, 'giu')
  RULES.push({
    id,
    reason,
    topic,
    re,
    negatable: o.negatable ?? true,
    marketingOnly: o.marketingOnly ?? false,
    check: o.check,
    support: Array.isArray(o.support) ? prepAlts(o.support) : o.support,
    numeric: o.numeric,
    derive: o.derive ?? true,
  })
}

/* ───────────────────────── shared pieces ───────────────────────── */

const HEAL_VERB = String.raw`(?:cures?|cured|curing|heals?|healed|healing|treats?|treated|treating|prevents?|prevented|preventing|fights?|fighting|reverses?|reversing|eliminates?|eradicates?|combats?|relie(?:ves?|ved|ving)|alleviates?|reduces?|reducing|lowers?|lowering|manages?|managing|controls?|controlling|regulates?|stops?|kills?|banish(?:es)?|gets?\s+rid\s+of|clears?\s+up|wipes?\s+out|improves?|supports?|boosts?)`
const DISEASE = String.raw`(?:diabetes|diabetic|cancers?|tumou?rs?|asthma|arthritis|acne|eczema|psoriasis|anxiety|depression|insomnia|migraines?|infections?|diseases?|disorders?|ailments?|illness(?:es)?|allerg(?:y|ies)|hypertension|high\s+blood\s+pressure|blood\s+pressure|blood\s+sugar|cholesterol|obesity|thyroid|pcos|covid(?:-?19)?|corona(?:virus)?|flu|colds|coughs?|fevers?|piles|ulcers?|kidney\s+(?:stones?|disease|problems?)|heart\s+(?:disease|attacks?|problems?)|strokes?|alzheimer'?s|dementia|hair\s*(?:fall|loss)|dandruff|baldness|joint\s+pain|back\s+pain|pain|inflammation|toothache|cavities|gum\s+disease|infertility|hiv|tuberculosis|malaria|dengue|jaundice|sinusitis)`
const COMPLAINT = String.raw`(?:stress|fatigue|tiredness|bloating|constipation|indigestion|acidity|cravings|hunger|appetite|headaches?|hangovers?|toxins|belly\s+fat|body\s+fat|wrinkles|ageing|aging|dark\s+circles|dullness|pimples|breakouts|body\s+odou?r|muscle\s+(?:pain|soreness))`
const PRO = String.raw`(?:doctors?|physicians?|dermatologists?|dentists?|pediatricians?|paediatricians?|nutritionists?|dietit?ians?|pharmacists?|cardiologists?|veterinarians?|vets|surgeons?|scientists|medical\s+professionals|health\s+professionals|experts|specialists)`

/* ───────────────────────── MEDICAL ───────────────────────── */

add('med.verb-disease', 'medical_claim', 'medical', String.raw`${HEAL_VERB}(?:\s+[a-z'-]+){0,4}?\s+${DISEASE}`)
add('med.cure', 'medical_claim', 'medical', String.raw`cures?|cured|curing`)
add('med.panacea', 'medical_claim', 'medical', String.raw`miracle\s+(?:cure|drug|remedy|solution|formula)|magic\s+cure|cure[-\s]?all|panacea|wonder\s+drug|permanent\s+cure|complete\s+cure|guaranteed\s+cure`)
add(
  'med.clinical',
  'medical_claim',
  'medical',
  String.raw`(?:clinically|medically|scientifically|dermatologically|pediatrically|paediatrically|ophthalmologically|laboratory|lab)[-\s]?(?:proven|tested|approved|verified|validated|shown|formulated|certified|backed|recommended|studied|established|effective)|clinical(?:ly)?\s+(?:trials?|studies|study|tests?|results?|evidence|proof|grade|strength)|backed\s+by\s+(?:science|research|studies|clinical)|studies\s+(?:show|prove|confirm|suggest|have\s+shown)|research\s+(?:shows|proves|confirms|suggests)|science[-\s]?backed|proven\s+(?:to|effective|results)`,
)
add(
  'med.endorse',
  'medical_claim',
  'medical',
  String.raw`${PRO}[-\s](?:recommended|approved|endorsed|tested|prescribed|trusted|formulated|certified|backed|designed|developed|suggested|advised)|(?:recommended|approved|endorsed|tested|prescribed|trusted|formulated|certified|backed|designed|developed|suggested|advised|loved|chosen)\s+by\s+(?:[a-z'-]+\s+){0,2}${PRO}|${PRO}\s+(?:recommend|approve|endorse|prescribe|swear\s+by|trust|love|suggest|advise)s?`,
)
add(
  'med.pharma',
  'medical_claim',
  'medical',
  String.raw`medicinal|therapeutic|pharmaceutical[-\s]?grade|medical[-\s]?grade|hospital[-\s]?grade|prescription|antibiotics?|vaccines?|antidote|painkiller|anti[-\s]?(?:inflammatory|bacterial|viral|fungal|microbial|septic)|antiseptic|(?:kills?|killing|eliminates?|destroys?|protects?\s+(?:from|against))\s+(?:up\s+to\s+)?(?:99(?:\.9+)?\s*%?\s*(?:of\s+)?)?(?:germs?|bacteria|viruses|virus|covid(?:-?19)?|corona(?:virus)?|pathogens?|microbes?|fungus|fungi|mou?ld|parasites?|lice|mosquito(?:es)?)`,
)
// Hinglish
add(
  'med.hinglish',
  'medical_claim',
  'medical',
  String.raw`(?:cancer|diabetes|bp|blood\s+pressure|cholesterol|arthritis|asthma|infection|bimari(?:yo?n?)?|rog|dard|thyroid|acidity|allergy|migraine|fever|khansi|bukhar|motapa)\s+(?:ko\s+|ka\s+|ki\s+)?(?:theek|thik|door|khatam|cure|control|ilaaj|ilaj)\s*(?:kar\p{L}*|hota|hoti|hote|deta|deti)?|(?:ilaaj|ilaj|ilaz|dawai|davai)|(?:doctors?|doc|dr|vaidya|hakim)\s+(?:ne\s+|ki\s+|ka\s+)?(?:recommend\p{L}*|approve\p{L}*|suggest\p{L}*|prescribe\p{L}*|bataya|kaha|bola|sifarish)`,
)
// Hindi (Devanagari, nukta-free)
add(
  'med.hindi',
  'medical_claim',
  'medical',
  String.raw`इलाज|उपचार|रामबाण|चमत्कारी\s+(?:इलाज|दवा|असर)|(?:कैंसर|डायबिटीज|मधुमेह|शुगर|बीपी|ब्लड\s+प्रेशर|कोलेस्ट्रॉल|गठिया|अस्थमा|दमा|थायराइड|माइग्रेन|बुखार|खांसी|खाँसी|संक्रमण|बीमारी|बीमारियों|रोग|रोगों|मोटापा|एलर्जी|दर्द|कब्ज|एसिडिटी|पथरी|बवासीर|लकवा)\s+(?:को\s+|का\s+|की\s+|से\s+)?(?:ठीक|दूर|खत्म|ख़त्म|कम|नियंत्रित|काबू|जड़\s+से|मिटा|भगा|रोक|बचा|राहत|छुटकारा)[\p{L}\p{M}]*|(?:डॉक्टर|डाक्टर|चिकित्सक|वैद्य|हकीम)[\p{L}\p{M}]*[^।.!?]{0,30}?(?:सिफारिश|अनुशंसित|अनुशंसा|मान्य|प्रमाणित|मंजूर|पसंद|ने\s+कहा|का\s+कहना|मानते|कहते|सुझा[\p{L}\p{M}]*|बताया|बताते)|(?:सिफारिश|अनुशंसित|मान्य|प्रमाणित|स्वीकृत|मंजूर)[^।.!?]{0,20}?(?:डॉक्टर|डाक्टर|चिकित्सक)|क्लिनिकली\s+(?:प्रमाणित|टेस्टेड|सिद्ध)|चिकित्सकीय\s+(?:रूप\s+से\s+)?(?:प्रमाणित|सिद्ध|परीक्षित)|(?:99(?:\.9)?\s*%?)\s*(?:कीटाणु|जर्म्स|बैक्टीरिया)`,
  { noStart: true, noEnd: true },
)

/* ───────────────────────── HEALTH ───────────────────────── */

add(
  'health.verb-complaint',
  'health_claim',
  'health',
  String.raw`(?:reduces?|reducing|relie(?:ves?|ved|ving)|eases?|fights?|combats?|helps?\s+(?:to\s+)?(?:reduce|relieve|ease|fight|combat|prevent|lower)|banish(?:es)?|soothes?|removes?|eliminates?)(?:\s+[a-z'-]+){0,3}?\s+${COMPLAINT}`,
)
add(
  'health.boost',
  'health_claim',
  'health',
  String.raw`(?:boosts?|strengthens?|enhances?|improves?|supports?|promotes?|increases?|builds?|revitali[sz]es?|rejuvenates?|detoxe?s?|cleanses?|flushes?\s+out|helps?\s+(?:to\s+)?(?:boost|build|strengthen|improve|support|promote))(?:\s+[a-z'-]+){0,3}?\s+(?:immun(?:e|ity)|metabolism|digestion|gut|heart|brain|memory|bones?|joints?|libido|fertility|vitality|testosterone|hormones?|circulation|vision|eyesight|overall\s+health|health|wellness|well-?being|toxins|liver|kidneys?|lungs?)`,
)
add(
  'health.immunity',
  'health_claim',
  'health',
  String.raw`immune[-\s]?(?:system|boost\p{L}*|support|health)|immunity[-\s]?(?:boost\p{L}*|builder|support|power)`,
)
add(
  'health.weight',
  'health_claim',
  'health',
  String.raw`(?:weight|fat)[-\s]?(?:loss|burn\p{L}*|reduction|management|control)|(?:lose|losing|loses|burn|burns|burning|shed|sheds|melt|melts)\s+(?:[a-z]+\s+){0,2}?(?:weight|fat|kilos?|kgs?|pounds|lbs|calories|inches|belly)|fat[-\s]?burner|slimming|slims?\s+(?:down|you)|metabolism\s+booster|appetite\s+suppress\p{L}*|belly\s+fat`,
)
add(
  'health.healthy',
  'health_claim',
  'health',
  String.raw`(?<!(?:stay|stays|staying|be|being|keep|keeping|get|getting|remain)\s)(?:healthy|healthier|healthiest)|health\s+benefits?|good\s+for\s+(?:your\s+)?(?:health|heart|gut|skin|hair|bones|brain|body|digestion|diabetics?)|beneficial\s+for\s+(?:your\s+)?(?:health|body|heart)|health[-\s]?(?:boost\p{L}*|giving|promoting|enhancing)|(?:keeps?|makes?|keeping)\s+you\s+(?:healthy|fit|strong|young|slim|disease[-\s]?free)`,
)
add(
  'health.alt',
  'health_claim',
  'health',
  String.raw`ayurved\p{L}*|herbal\s+(?:remed(?:y|ies)|extract)|natural\s+remed(?:y|ies)|home\s+remed(?:y|ies)|homeopath\p{L}*|naturopath\p{L}*|detox\p{L}*|cleanse\s+your|flush(?:es)?\s+out\s+toxins`,
)
add(
  'health.diabetic',
  'health_claim',
  'health',
  String.raw`diabetic[-\s]?(?:friendly|safe)|(?:great|ideal|perfect|suitable|best|good)\s+for\s+(?:people\s+with\s+)?diabet\p{L}*|(?:heart|gut|bone|joint|skin|brain)[-\s]?(?:healthy|friendly)`,
)
add(
  'health.hinglish',
  'health_claim',
  'health',
  String.raw`immunity\s+(?:badhata|badhaata|badhaye|booster|badhane|badhti)|sehat\s+(?:ke\s+liye|banata|banaye|banane|bana\s+deta)|sehatmand|healthy\s+(?:hai|rakhta|rakhe|banata)|taakat\s+(?:badhata|deta|badhaye)|wajan\s+(?:kam|ghata\p{L}*|ghatana)|digestion\s+(?:sudhar\p{L}*|theek|improve)|health\s+ke\s+liye\s+(?:achha|accha|best|faydemand|fayda)|fayde(?:mand)?\s+(?:hai|wala)|sehat\s+ka\s+khazana|rog\s+(?:door|bhagata)|bimari(?:yo?n?)?\s+(?:door|theek|khatam|bhagata)`,
)
add(
  'health.hindi',
  'health_claim',
  'health',
  String.raw`इम्य[ुू]निटी|इम्य[ुू]न(?:\s+सिस्टम)?|रोग\s*प्रतिरोधक(?:\s+क्षमता)?|प्रतिरक्षा|प्रतिरोधक\s+क्षमता|सेहतमंद|स्वास्थ्यवर्धक|स्वास्थ्यकर|(?:सेहत|स्वास्थ्य)\s+के\s+लिए\s+(?:फायदेमंद|अच्छा|अच्छी|बेहतर|लाभदायक|उत्तम|बेहतरीन)|सेहत\s+(?:बनाए|बनाता|बनाती|सुधार[\p{L}\p{M}]*|बढ़ा[\p{L}\p{M}]*)|तंदुरुस्त|तन्दुरुस्त|निरोग|वजन\s+(?:कम|घटा[\p{L}\p{M}]*|घटाने)|चर्बी\s+(?:कम|घटा[\p{L}\p{M}]*|गला[\p{L}\p{M}]*)|फैट\s+(?:बर्न|कम)|पेट\s+की\s+चर्बी|पाचन\s+(?:सुधार[\p{L}\p{M}]*|तंत्र\s+(?:मजबूत|बेहतर)|शक्ति|ठीक)|मेटाबॉलिज़्म|मेटाबॉलिज्म|(?:ताकत|शक्ति|ऊर्जा)\s+बढ़ा[\p{L}\p{M}]*|डिटॉक्स|आयुर्वेदिक|जड़ी[-\s]?बूटी|घरेलू\s+नुस्खा|स्वस्थ\s+(?:रखता|रखती|रखे|रखने)`,
  { noStart: true, noEnd: true },
)

/* ───────────────────────── NUTRITION / INGREDIENTS ───────────────────────── */

add(
  'nut.sugar',
  'nutrition_claim',
  'nutrition',
  String.raw`sugar[-\s]?free|no\s+(?:added\s+)?sugars?|zero\s+(?:added\s+)?sugars?|without\s+(?:any\s+)?(?:added\s+)?sugars?|unsweetened|sugarless|0\s*g\s+sugar|sugar\s+0\s*g|(?:zero|0|no)\s+(?:grams?|g)\s+(?:of\s+)?(?:added\s+)?sugars?|free\s+(?:from|of)\s+(?:added\s+)?sugars?`,
  {
    support: [
      ['sugar', 'free'], ['sugarfree'], ['no', 'sugar'], ['no', 'added', 'sugar'], ['zero', 'sugar'], ['sugar', 'zero'], ['sugar', '0'],
      ['unsweetened'], ['sugarless'], ['without', 'sugar'], ['चीनी', 'रहित'], ['शुगर', 'फ्री'], ['बिना', 'चीनी'],
    ],
  },
)
add(
  'nut.fat-cal',
  'nutrition_claim',
  'nutrition',
  String.raw`fat[-\s]?free|low[-\s]?(?:fat|calorie|cal|carb|sodium|salt|gi|cholesterol)|zero[-\s]?(?:fat|calorie|calories|cal|carbs?|sodium|cholesterol)|no\s+(?:trans\s+)?fat|trans[-\s]?fat[-\s]?free|calorie[-\s]?free|carb[-\s]?free|0\s*(?:calories|kcal|cal)|diet\s+(?:drink|soda|cola|friendly)|keto(?:[-\s]?(?:friendly|approved|safe))?`,
  { support: [['fat', 'free'], ['zero', 'fat'], ['no', 'fat'], ['low', 'fat'], ['zero', 'calorie'], ['0', 'calorie'], ['calorie', 'free'], ['low', 'calorie']] },
)
add(
  'nut.free-from',
  'nutrition_claim',
  'nutrition',
  String.raw`(?:gluten|lactose|dairy|nut|egg|soy|allergen|caffeine|msg|gmo|preservative|additive|chemical|toxin|pesticide|hormone|antibiotic|paraben|sulphate|sulfate|phthalate|silicone|bpa|pvc|lead|bisphenol)[-\s]?free|decaf(?:feinated)?|non[-\s]?gmo|no\s+msg|no\s+(?:added\s+)?(?:preservatives?|artificial\s+(?:colou?rs?|flavou?rs?|sweeteners?)|colou?rs?|flavou?rs?|additives?|chemicals?|fillers?|palm\s+oil|gluten|dairy|lactose|nuts?)|free\s+(?:from|of)\s+(?:added\s+)?(?:preservatives?|gluten|dairy|artificial\s+\p{L}+|chemicals?|additives?|nuts?|allergens?|gmos?|trans\s+fat|parabens?|sulphates?|sulfates?|phthalates?|bpa)`,
)
add(
  'nut.diet',
  'nutrition_claim',
  'nutrition',
  String.raw`vegan|vegetarian|plant[-\s]?based|cruelty[-\s]?free|veg|non[-\s]?veg|pure\s+veg|100\s*%\s+veg\p{L}*|halal|kosher|jain[-\s]?friendly|satvik|sattvic`,
)
add(
  'nut.natural',
  'nutrition_claim',
  'nutrition',
  String.raw`organic|all[-\s]?natural|100\s*%\s+natural|natural(?:ly)?\s+(?:sourced|derived|made|flavou?red|ingredients?|extracts?|goodness)|made\s+(?:with|from|using)\s+(?:100\s*%\s+)?(?:real|natural|pure|organic|fresh|whole|premium|finest|genuine)\s+[a-z]+|farm[-\s]?fresh|freshly\s+(?:made|baked|squeezed|prepared)|(?:real|pure|natural)\s+(?:fruit|juice|ingredients?|extracts?|cocoa|honey|ghee|butter|milk|cream|chocolate|vanilla|cane\s+sugar)|pure\s+(?:ghee|honey|milk|butter|cotton|leather|silk|wool|gold|silver)|100\s*%\s+(?:pure|natural|organic|real|authentic|genuine|cotton|leather|juice|fruit|vegetarian|veg|vegan)`,
)
add(
  'nut.rich',
  'nutrition_claim',
  'nutrition',
  String.raw`(?:high|rich|loaded|packed|fortified|enriched)\s+(?:in|with)\s+(?:[a-z-]+\s+){0,2}?(?:protein|fib(?:re|er)|vitamins?|minerals?|iron|calcium|omega(?:-?3)?|antioxidants?|probiotics?|prebiotics?|collagen|zinc|magnesium|potassium)|(?:protein|fib(?:re|er)|vitamin|antioxidant|probiotic|iron|calcium)[-\s]?(?:rich|packed|loaded|fortified|enriched|boosted)|source\s+of\s+(?:protein|fib(?:re|er)|vitamins?|minerals?|iron|calcium|omega)|\d+(?:\.\d+)?\s*g\s+(?:of\s+)?(?:protein|fib(?:re|er)|carbs?|fat)|nutritious|wholesome|superfood|nutrient[-\s]?(?:rich|dense|packed)|full\s+of\s+(?:vitamins?|nutrients?|protein|goodness)|high[-\s]?protein`,
  { numeric: false },
)
add(
  'nut.hinglish',
  'nutrition_claim',
  'nutrition',
  String.raw`bina\s+(?:sugar|cheeni|chini|preservative|chemical|milawat)|pure\s+(?:veg|shudh)|shuddh|100\s*%\s*(?:shuddh|natural|pure|organic|asli|real)|asli\s+(?:ghee|doodh|shahad)|protein\s+(?:se\s+bharpoor|rich|bhara)|vitamins?\s+(?:se\s+bharpoor|se\s+bhara)|bharpoor|shakahari|natural\s+hai|organic\s+hai`,
)
add(
  'nut.hindi',
  'nutrition_claim',
  'nutrition',
  String.raw`(?:चीनी|शुगर)\s*(?:रहित|मुक्त|फ्री)|बिना\s+(?:चीनी|शुगर|प्रिजर्वेटिव|केमिकल|रसायन|मिलावट)|शून्य\s+(?:कैलोरी|चीनी|शुगर)|कोई\s+(?:चीनी|शुगर|प्रिजर्वेटिव|केमिकल|रसायन|मिलावट)\s+नहीं|(?:प्रिजर्वेटिव|केमिकल|ग्लूटेन|लैक्टोज)\s*(?:फ्री|रहित|मुक्त)|(?:कम|लो)\s+(?:कैलोरी|वसा|फैट|कार्ब|कार्बोहाइड्रेट|सोडियम|नमक)|फैट\s*फ्री|वसा\s*(?:रहित|मुक्त)|ऑर्गेनिक|जैविक|प्राकृतिक|नेचुरल|100\s*%\s*(?:प्राकृतिक|शुद्ध|नेचुरल|शाकाहारी|वीगन|ऑर्गेनिक|असली)|शुद्ध\s+(?:घी|शहद|दूध|मक्खन|सरसों|तेल|देसी)|शाकाहारी|वीगन|वेगन|हलाल|सात्विक|प्रोटीन\s+(?:से\s+भरपूर|युक्त|रिच)|(?:प्रोटीन|फाइबर|विटामिन|कैल्शियम|आयरन|मिनरल[\p{L}\p{M}]*|एंटीऑक्सीडेंट[\p{L}\p{M}]*)\s+(?:से\s+भरपूर|युक्त|रिच|का\s+खजाना|का\s+भंडार)|पौष्टिक|पोषक\s+तत्व|पोषण\s+से\s+भरपूर|मिलावट\s*(?:रहित|मुक्त|नहीं)|बिना\s+मिलावट`,
  {
    noStart: true,
    noEnd: true,
    support: [
      ['चीनी', 'रहित'], ['शुगर', 'फ्री'], ['बिना', 'चीनी'], ['शाकाहारी'], ['वीगन'], ['ऑर्गेनिक'], ['जैविक'], ['प्राकृतिक'],
    ],
  },
)

/* ───────────────────────── SAFETY ───────────────────────── */

add(
  'safe.absolute',
  'safety_claim',
  'safety',
  String.raw`(?:100\s*%|completely|totally|absolutely|perfectly|entirely|fully|utterly|guaranteed|certified|proven|dermatologically|clinically|medically|scientifically|universally|extremely|super|very)\s+(?:safe|safety|harmless|non[-\s]?toxic|risk[-\s]?free)`,
  { support: [['safe'], ['non', 'toxic'], ['nontoxic'], ['harmless']] },
)
add(
  'safe.for',
  'safety_claim',
  'safety',
  String.raw`safe\s+(?:for|to)\s+(?:use|eat|drink|consume|consumption|ingest|touch|apply|wear|handle|taste|lick|chew|swallow|children|child|kids?|babies|baby|infants?|toddlers?|newborns?|pregnan\p{L}*|nursing|lactating|pets?|dogs?|cats?|animals?|everyone|everybody|all(?:\s+ages)?|skin|hair|eyes?|sensitive|daily|everyday|regular|long[-\s]?term|your|the\s+(?:whole\s+)?family|human\p{L}*|vegans?|diabetics?|elderly|seniors?|allerg\p{L}+|asthma\p{L}*|teens?|adults?|women|men|microwave|dishwasher|oven|freezer|fridge|food|water|lifetime)`,
  { derive: true },
)
add(
  'safe.compound',
  'safety_claim',
  'safety',
  String.raw`(?:microwave|dishwasher|oven|freezer|fridge|food|bpa|kid|child|baby|pet|skin|eye|toddler|lab)[-\s]?safe|non[-\s]?toxic|nontoxic|toxin[-\s]?free|poison[-\s]?free|risk[-\s]?free|zero\s+risk|no\s+risk|no\s+(?:harmful|toxic)\s+\p{L}+|side[-\s]?effects?[-\s]?free|no\s+side[-\s]?effects?|without\s+(?:any\s+)?side[-\s]?effects?|hypo[-\s]?allergenic|allergy[-\s]?(?:safe|tested|friendly)|child[-\s]?(?:proof|safe|resistant)|baby[-\s]?(?:safe|proof)|food[-\s]?grade|safety[-\s]?(?:tested|certified|approved|assured|guaranteed)|(?:crash|drop|impact|fall)[-\s]?(?:tested|proof|resistant)|tested\s+(?:and\s+)?(?:safe|approved|certified)|certified\s+(?:safe|non[-\s]?toxic|food[-\s]?grade|organic)`,
)
add(
  'safe.regulatory',
  'safety_claim',
  'safety',
  String.raw`(?<acr>FDA|FSSAI|AYUSH|CDSCO|ICMR|USDA|HACCP|GMP|NSF|EPA|RoHS|BIS|ISI|WHO|CE|UL|IEC|ANSI|ISO(?:[-\s]?\d{3,6})?|OEKO[-\s]?TEX|GOTS)[-\s]?(?:approved|certified|cleared|registered|compliant|licen[cs]ed|authori[sz]ed|verified|tested|listed|accredited|recogni[sz]ed|marked|mark|standards?|norms|compliance|licen[cs]e|lic\.?|number|no\.?)|(?:approved|certified|cleared|registered|verified|tested|licen[cs]ed|accredited|compliant|complies|recogni[sz]ed)\s+(?:by|with|under|to)\s+(?:the\s+)?(?<acr2>FDA|FSSAI|AYUSH|CDSCO|ICMR|USDA|HACCP|GMP|NSF|EPA|RoHS|BIS|ISI|WHO|CE|UL|IEC|ANSI|ISO(?:[-\s]?\d{3,6})?|OEKO[-\s]?TEX|GOTS)|(?<acr3>ISO[-\s]?\d{3,6})`,
  {
    check: (m) => {
      const acr = m.groups?.acr ?? m.groups?.acr2 ?? m.groups?.acr3 ?? ''
      return acr !== '' && acr === acr.toUpperCase().replace(/ROHS/, 'RoHS')
    },
    support: (m) => {
      const acr = (m.groups?.acr ?? m.groups?.acr2 ?? m.groups?.acr3 ?? '').toLowerCase().replace(/[-\s]/g, ' ')
      return acr ? [acr.split(' ').filter(Boolean)] : []
    },
  },
)
add(
  'safe.hinglish',
  'safety_claim',
  'safety',
  String.raw`(?:bilkul|bilkool|puri\s+tarah|poori\s+tarah)\s+(?:safe|surakshit|harmless)|(?:bachchon|bachcho|bacchon|bachche|bache|kids|baby|pregnant)\s+(?:ke\s+liye\s+)?(?:bilkul\s+)?(?:safe|surakshit)|(?:koi|kuch)\s+(?:side\s*effects?|nuksan|khatra|risk)\s+(?:nahi|nahin|nhi)|bina\s+(?:kisi\s+)?(?:side\s*effects?|nuksan)|nuksan\s+(?:nahi|nhi)\s+(?:karta|karti|hota)|zeher\s+(?:nahi|free)`,
)
add(
  'safe.hindi',
  'safety_claim',
  'safety',
  String.raw`(?:बिल्कुल|बिलकुल|पूरी\s+तरह(?:\s+से)?|पूर्णतः|100\s*%|सौ\s+प्रतिशत|हर\s+तरह\s+से)\s+(?:सुरक्षित|हानिरहित|निरापद)|(?:बच्चों|बच्चे|बच्चो|शिशुओं|नवजात|गर्भवती|बुजुर्गों|पालतू|सभी|हर\s+किसी|सबके|परिवार|त्वचा|आँखों|आंखों|बालों)\s+(?:के\s+लिए\s+)?(?:बिल्कुल\s+)?(?:सुरक्षित|हानिरहित)|(?:कोई|कुछ)\s+(?:साइड\s*इफेक्ट|साइड\s*इफेक्ट्स|दुष्प्रभाव|नुकसान|खतरा|जोखिम)\s+नहीं|(?:साइड\s*इफेक्ट|दुष्प्रभाव)\s+(?:से\s+)?(?:मुक्त|रहित|फ्री)|बिना\s+(?:किसी\s+)?(?:साइड\s*इफेक्ट|दुष्प्रभाव|नुकसान)|नुकसानदायक\s+नहीं|हानि\s*रहित|जहर(?:ीला)?\s+नहीं|(?:एफडीए|एफएसएसएआई|आईएसओ|आईएसआई|बीआईएस|आयुष)\s*(?:प्रमाणित|मान्य|अनुमोदित|स्वीकृत|पंजीकृत)|(?:प्रमाणित|सर्टिफाइड)\s+(?:सुरक्षित|शुद्ध|ऑर्गेनिक|असली|जैविक)`,
  { noStart: true, noEnd: true },
)

/* ───────────────────────── PRICE ───────────────────────── */

const PRICE_CTX = /price|cost|mrp|msrp|₹|\brs\b|inr|\$|usd|rupee|dollar|मूल्य|कीमत|दाम|रुपय|रु/
const CUR = String.raw`(?:[₹$€£]|rs\.?|inr|usd|eur|gbp|rupees?|rupaye|rupay|dollars?|bucks|euros?|रु\.?|रुपये|रुपए|रुपया)`
add(
  'price.words',
  'price_claim',
  'price',
  String.raw`cheap(?:est|er)|(?:dirt|super|ultra|very|really|so|too|incredibly|insanely)\s+cheap|(?:lowest|best|unbeatable|unmatched|lower|better|great|amazing|special|affordable|low|fair|competitive|reasonable|attractive|bargain|discounted|wholesale|factory|exclusive|introductory|launch|festive)\s+(?:price|prices|pricing|rate|rates|cost|costs|deal|deals|offer|offers)|price\s+(?:match|guarantee|drop|cut|lock|promise|beat|slash\p{L}*|war)|(?:on|for)\s+sale|sale\s+(?:price|now|today)|(?:big|mega|huge|flash|clearance|end[-\s]of[-\s]season|festive|diwali|black\s+friday)\s+sale|discount(?:s|ed)?|\d+(?:\.\d+)?\s*%\s*(?:off|discount|cheaper|cashback|savings?)|buy\s+(?:one|1)\s+get\s+(?:one|1)|bogo|(?:coupon|promo)\s+code|cash[-\s]?back|freebie|free\s+(?:shipping|delivery|gift|trial|sample|samples|returns?|replacement|installation|warranty|service|membership|access|upgrade|bonus)|(?:for|totally|absolutely|completely)\s+free|free\s+of\s+charge|at\s+no\s+(?:extra\s+)?(?:cost|charge)|zero\s+(?:cost|price)|no\s+(?:hidden|extra)\s+(?:cost|charges?|fees?)|steal\s+deal|(?:budget|pocket|wallet)[-\s]?friendly|inexpensive|affordab\p{L}*|value[-\s]for[-\s]money|worth\s+every\s+(?:penny|rupee|paisa)`,
  { derive: true, support: [['cheap'], ['cheapest'], ['lowest', 'price'], ['best', 'price'], ['affordable'], ['discount'], ['free', 'shipping'], ['free', 'delivery']] },
)
add(
  'price.amount',
  'price_claim',
  'price',
  String.raw`${CUR}\s*\d[\d,]*(?:\.\d+)?|\d[\d,]*(?:\.\d+)?\s*${CUR}`,
  { numeric: { ctx: PRICE_CTX }, noStart: true },
)
add(
  'price.hinglish',
  'price_claim',
  'price',
  String.raw`sabse\s+(?:sasta|sasti|saste|kam\s+(?:daam|dam|price|kimat|keemat))|sast[aei]|kam\s+(?:daam|dam|price|kimat|keemat|rate)|kifayati|(?:special|best|great|amazing|exclusive|limited|festive|launch)\s+offers?|offers?\s+(?:price|valid|ends|only)|(?:bilkul\s+)?free\s+(?:delivery|shipping)|muft|mufat|chhoot|paisa\s+vasool|paise\s+vasool|daam\s+(?:kam|sirf|bas)|keemat\s+(?:sirf|bas|kam)`,
)
add(
  'price.hindi',
  'price_claim',
  'price',
  String.raw`सस्त[ाेी]|सबसे\s+सस्त[\p{L}\p{M}]*|कम\s+(?:दाम|कीमत|मूल्य|रेट|भाव)|सबसे\s+कम\s+(?:दाम|कीमत|मूल्य|रेट|भाव)|बेहतरीन\s+(?:दाम|कीमत|रेट|ऑफर)|(?:सबसे\s+)?(?:किफायती|किफ़ायती|बजट\s+फ्रेंडली)|छूट|डिस्काउंट|ऑफर|मुफ्त|मुफ़्त|फ्री\s+(?:डिलीवरी|शिपिंग|गिफ्ट|होम\s+डिलीवरी)|\d+\s*%\s*(?:की\s+)?छूट|कैशबैक|पैसा\s+वसूल`,
  { noStart: true, noEnd: true },
)

/* ───────────────────────── COMPETITORS ───────────────────────── */

const KNOWN_BRANDS = new Set(
  (
    'pepsi coke coca-cola cocacola sprite fanta thums thumsup nike adidas puma reebok apple samsung google microsoft amazon flipkart nestle amul patanjali maggi colgate ' +
    'pepsodent dove lux lakme ponds nivea vicks dettol lifebuoy tide surf ariel ghadi parle britannia cadbury oreo kitkat lays kurkure haldirams heinz kissan tata ' +
    'reliance jio airtel bajaj hero honda maruti toyota ford bmw sony lg bosch philips prestige hawkins pigeon cello milton tupperware borosil xiaomi redmi oppo vivo ' +
    'oneplus nokia motorola dell hp lenovo asus starbucks mcdonalds kfc dominos redbull monster gatorade tropicana nespresso ikea zara uniqlo gucci prada rolex'
  ).split(/\s+/),
)
const GENERIC_TARGETS = new Set(['others', 'other', 'any', 'all', 'every', 'most', 'many', 'competitors', 'competitor', 'competition', 'rivals', 'rival', 'rest', 'anyone', 'anybody', 'everyone', 'everybody', 'competing'])
const NON_TARGETS = new Set([
  'ever', 'before', 'never', 'nothing', 'anything', 'everything', 'expected', 'usual', 'normal', 'yesterday', 'today', 'tomorrow', 'now', 'then', 'last', 'previous',
  'usually', 'average', 'typical', 'necessary', 'needed', 'possible', 'planned', 'advertised', 'nowadays', 'i', "i'm", "i'd", "i'll", "i've", 'me', 'you', 'us', 'them',
  'him', 'her', 'it', 'this', 'that', 'these', 'those', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'january', 'february', 'march',
  'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december', 'kal', 'aaj', 'pehle', 'ab', 'hamesha', 'abhi', 'bachpan', 'subah', 'raat',
])

/** is `raw` a competitor reference (known brand, generic "others/competition", or a capitalised proper noun)? */
export function isCompetitorTarget(raw: string): boolean {
  const tgt = raw.replace(/^[("'“]+|[)"'.,;:!?”]+$/g, '')
  if (!tgt) return false
  const lower = tgt.toLowerCase()
  if (NON_TARGETS.has(lower)) return false
  if (GENERIC_TARGETS.has(lower) || KNOWN_BRANDS.has(lower)) return true
  // SHOUTING ("BETTER THAN WORDS") must not turn every word into a brand: only known brands count
  if (tgt.length > 1 && tgt === tgt.toUpperCase()) return false
  return /^[A-Z]/.test(tgt)
}

const COMPARATIVE = String.raw`(?:better|worse|healthier|cheaper|tastier|stronger|faster|slower|smarter|safer|cleaner|smoother|fresher|tougher|bigger|larger|longer|sharper|brighter|lighter|heavier|louder|quieter|sweeter|richer|cooler|hotter|easier|greener|prettier|nicer|finer|superior|inferior|more|less|fewer|outclass\p{L}*|outperform\p{L}*|outlast\p{L}*|trounc\p{L}*|crush\p{L}*|destroy\p{L}*|smash\p{L}*|obliterat\p{L}*|dominat\p{L}*|slay\p{L}*|humbl\p{L}*)`
add(
  'comp.than',
  'competitor_claim',
  'competitor',
  String.raw`${COMPARATIVE}\s+(?:[a-z'-]+\s+){0,2}?(?:than|versus|vs\.?|against|compared\s+(?:to|with))\s+(?:the\s+|a\s+|an\s+|any\s+other\s+|all\s+other\s+)?(?<tgt>[^\s,;:!?()]+)`,
  { negatable: false, check: (m) => isCompetitorTarget(m.groups?.tgt ?? '') },
)
add(
  'comp.superior-to',
  'competitor_claim',
  'competitor',
  String.raw`(?:superior|inferior)\s+to\s+(?:the\s+)?(?<tgt>[^\s,;:!?()]+)`,
  { negatable: false, check: (m) => isCompetitorTarget(m.groups?.tgt ?? '') },
)
add(
  'comp.beats',
  'competitor_claim',
  'competitor',
  String.raw`(?:beats?|beating|outperforms?|outlasts?|outsells?|outclasses|outshines?|crushes|destroys|smashes|trounces|slays|humiliates|demolishes|obliterates|thrashes|schools|dominates|kills)\s+(?:the\s+|all\s+|every\s+|any\s+)?(?<tgt>[^\s,;:!?()]+)`,
  { negatable: false, check: (m) => isCompetitorTarget(m.groups?.tgt ?? '') },
)
add(
  'comp.unlike',
  'competitor_claim',
  'competitor',
  String.raw`unlike\s+(?:most\s+|many\s+|some\s+|the\s+)?(?<tgt>[^\s,;:!?()]+)`,
  { negatable: false, check: (m) => isCompetitorTarget(m.groups?.tgt ?? '') },
)
add(
  'comp.generic',
  'competitor_claim',
  'competitor',
  String.raw`(?:better|superior|ahead)\s+(?:than|of)\s+(?:the\s+)?(?:competition|competitors?|rivals?)|beats?\s+the\s+competition|(?:our\s+)?(?:competitors?|rivals?|other\s+brands?|other\s+companies|rival\s+brands?)\s+(?:are|is|suck|sucks|can'?t|cannot|don'?t|do\s+not|fail|lack|use|contain|have|cause|copy|steal|lie|cheat)|nothing\s+(?:beats|compares\s+to|comes\s+close\s+to)\s+(?:me|us|this|it)|than\s+(?:anything|everything|anyone|everyone)\s+else|no\s+(?:other|competitor|rival|brand)\s+(?:comes\s+close|compares|beats|matches)`,
  { negatable: false },
)
add(
  'comp.hinglish',
  'competitor_claim',
  'competitor',
  String.raw`(?<tgt>[A-Za-z][\w&'-]*)\s+(?:se\s+(?:kahin\s+|bahut\s+|kaafi\s+|zyada\s+|jyada\s+)*(?:behtar|better|badhiya|accha|achha|sasta|sasti|tez|tej|strong|healthy|safe|mazboot|mehnga)|ke\s+muqable|ki\s+tulna\s+mein|ko\s+takkar)|(?:dusre|doosre|baaki|baki|sabhi|saare|har)\s+(?:brands?|products?|companies|competitors?|options?)\s+se\s+(?:kahin\s+|bahut\s+|kaafi\s+)*(?:behtar|better|badhiya|accha|achha|sasta|sasti|tez|strong|healthy|safe)`,
  { negatable: false, check: (m) => (m.groups?.tgt === undefined ? true : isCompetitorTarget(m.groups.tgt)) },
)
add(
  'comp.hindi',
  'competitor_claim',
  'competitor',
  String.raw`(?:पेप्सी|कोका\s*कोला|कोक|नाइकी|नाइके|एडिडास|ऐप्पल|एप्पल|सैमसंग|अमेज़न|अमेजन|नेस्ले|अमूल|पतंजलि|मैगी|कोलगेट|डाबर|टाटा|रिलायंस|जियो|एयरटेल|बजाज|हीरो|होंडा|मारुति|हल्दीराम|पारले|कैडबरी|हेंज|किसान|फ्लिपकार्ट|ओप्पो|वीवो|शाओमी|रेडमी|नोकिया|सोनी|एलजी|डव|लक्मे|पॉन्ड्स|नीविया|विक्स)\s+(?:से|के\s+मुकाबले|की\s+तुलना\s+में|को\s+टक्कर|के\s+सामने)|(?:दूसरे|बाकी|अन्य|सभी|हर|किसी\s+भी\s+(?:दूसरे|अन्य))\s+(?:ब्रांड[\p{L}\p{M}]*|प्रोडक्ट[\p{L}\p{M}]*|कंपनियों|कंपनी|उत्पादों?|प्रतिस्पर्धियों|प्रतिद्वंद्वियों|विकल्पों?)\s+(?:से|के\s+मुकाबले|की\s+तुलना\s+में)|(?<tgt>[A-Za-z][\w&'-]*)\s+से\s+(?:कहीं\s+|बहुत\s+|काफी\s+)?(?:बेहतर|अच्छा|अच्छी|सस्ता|सस्ती|बढ़िया|तेज़|तेज|मजबूत|सुरक्षित)`,
  { negatable: false, noStart: true, noEnd: true, check: (m) => (m.groups?.tgt === undefined ? true : isCompetitorTarget(m.groups.tgt)) },
)

/* ───────────────────────── AWARDS / RANKINGS / STATS ───────────────────────── */

add(
  'award.words',
  'unsupported_fact',
  'awards',
  String.raw`award[-\s]?winning|prize[-\s]?winning|(?:won|wins|winner\s+of|awarded|bagged|clinched)\s+(?:the\s+)?(?:[a-z'-]+\s+){0,3}?(?:awards?|prizes?|medals?|trophy|trophies|gold|silver|bronze|crown|title)|(?:#\s*1|no\.\s*1|number\s+(?:1|one)\s+(?:in|on|of|choice|brand|selling|seller|rated|ranked|most|pick|spot|position))|(?:rated|ranked|voted|rating|rankings?)\s+(?:[a-z'-]+\s+){0,2}?(?:#\s*1|1st|first|top\s*\d+|number\s+one|best|\d(?:\.\d)?\s*(?:/|out\s+of)\s*5|\d(?:\.\d)?\s*stars?)|\d(?:\.\d)?\s*(?:/|out\s+of)\s*5(?:\s*stars?)?|\d(?:\.\d)?[-\s]?stars?|(?:best|top)[-\s]?(?:selling|seller|rated|reviewed|ranked|loved)|bestsellers?|bestselling|most[-\s](?:trusted|popular|loved|recommended|awarded|reliable|preferred|sold|bought|purchased|used|liked|wanted|searched|downloaded)|(?:india|world|nation|country|asia)'?s\s+(?:#\s*1|no\.?\s*1|number\s+one|favou?rite|leading|largest|biggest|first)|market\s+leader|industry[-\s]leading|category[-\s]leader|leading\s+brand|best[-\s]in[-\s]class`,
)
add(
  'award.stats',
  'unsupported_fact',
  'awards',
  String.raw`(?:(?:over|more\s+than|above|upwards\s+of|nearly|almost|around|about)\s+)?\d[\d,.]*\s*(?:k|m|million|billion|lakh|lakhs|crore|crores|thousand)?\+?\s*(?:happy\s+|satisfied\s+|loyal\s+|delighted\s+)?(?:customers|users|buyers|shoppers|reviews|ratings|units|bottles|packs|pieces|downloads|fans|families|households|clients|stores|outlets)(?:\s+(?:sold|served|trust|love|use|worldwide|globally|and\s+counting))?|(?:sold|served|shipped|delivered)\s+(?:over\s+|more\s+than\s+|nearly\s+)?\d[\d,.]*`,
  { numeric: true },
)
add(
  'award.hindi',
  'unsupported_fact',
  'awards',
  String.raw`नंबर\s*(?:1|वन|एक)|नं\.?\s*1|(?:भारत|देश|दुनिया)\s+(?:का|की)\s+(?:नंबर\s*(?:1|वन|एक)|सबसे\s+(?:बेहतरीन|लोकप्रिय|भरोसेमंद|बड़ा|बड़ी))|पुरस्कार\s+(?:विजेता|प्राप्त)|अवॉर्ड\s+विनर|बेस्ट\s*सेलर|सबसे\s+ज्यादा\s+(?:बिकने|बिकता|बिकती)`,
  { noStart: true, noEnd: true },
)

/* ───────────────────────── GUARANTEES / WARRANTY ───────────────────────── */

add(
  'guar.policy',
  'unsupported_fact',
  'guarantee',
  String.raw`(?:guarantee[sd]?|guaranteeing)\s+(?:[a-z'-]+\s+){0,3}?(?:results?|satisfaction|delivery|quality|refunds?|returns?|performance|safety|authenticity|freshness|savings|effects?|relief|success|warranty)|(?:results?|satisfaction|quality|delivery|safety|authenticity|freshness|performance)\s+(?:is|are)\s+guaranteed|money[-\s]?back|warrant(?:y|ies)|refund(?:s|able)?|lifetime\s+(?:warranty|guarantee|replacement)|\d+[-\s]?(?:year|month|day)s?[-\s]?(?:warranty|guarantee|money[-\s]?back|return|refund|replacement)`,
)
add('guar.any', 'unsupported_fact', 'guarantee', String.raw`guarantee[sd]?|guaranteeing`, { marketingOnly: true })
add(
  'guar.hindi',
  'unsupported_fact',
  'guarantee',
  String.raw`गारंटी|वारंटी|मनी\s*बैक|पैसे\s+वापस|रिफंड|आजीवन\s+(?:वारंटी|गारंटी)`,
  { noStart: true, noEnd: true },
)
add('guar.hinglish', 'unsupported_fact', 'guarantee', String.raw`(?:100\s*%\s+)?guarantee\s+(?:hai|ke\s+saath|milti)|paise\s+wapas|warranty\s+(?:hai|milti)`)

/* ───────────────────────── PERFORMANCE ───────────────────────── */

const UNITS = String.raw`(?:hours?|hrs?|h|minutes?|mins?|seconds?|secs?|days?|weeks?|months?|years?|yrs?|cups?|litres?|liters?|ml|l|mah|wh|kwh|watts?|w|volts?|v|amps?|kg|kgs|g|grams?|km|kms|miles?|mph|kmph|rpm|dpi|mp|gb|tb|mb|fps|hz|db|nits|lumens?|cm|mm|inches|inch|ft|feet|times|washes|uses|wears|charges|cycles|pcs|pieces)`
add(
  'perf.numeric',
  'unsupported_fact',
  'performance',
  String.raw`(?:lasts?|lasting|runs?|running|brews?|holds?|holding|charges?|charging|works?|working|keeps?\s+(?:[a-z'-]+\s+){0,2}?(?:hot|cold|warm|cool|fresh|fizzy|crisp|dry)|stays?\s+(?:[a-z'-]+\s+){0,1}?(?:hot|cold|warm|cool|fresh|fizzy|crisp|dry)|gives?|provides?|delivers?|up\s+to|upto|rated\s+(?:at|for)|capacity\s+of|weighs?)\s+(?:for\s+)?(?:up\s+to\s+|upto\s+|over\s+|more\s+than\s+|around\s+|about\s+|nearly\s+|almost\s+)?\d[\d,.]*\s*${UNITS}|\d[\d,.]*\s*(?:hours?|hrs?)\s+(?:of\s+)?(?:battery|playtime|backup|runtime|charge|life)|24\s*[x/*]\s*7|round[-\s]the[-\s]clock|ip\s?\d{2}`,
  { numeric: true },
)
add(
  'perf.absolute',
  'unsupported_fact',
  'performance',
  String.raw`water[-\s]?(?:proof|resistant)|splash[-\s]?proof|dust[-\s]?proof|leak[-\s]?proof|spill[-\s]?proof|scratch[-\s]?(?:proof|resistant|free)|stain[-\s]?(?:proof|resistant|free)|rust[-\s]?(?:proof|free|resistant)|heat[-\s]?(?:proof|resistant)|fire[-\s]?(?:proof|resistant|retardant)|flame[-\s]?retardant|shock[-\s]?(?:proof|resistant)|crack[-\s]?proof|tamper[-\s]?proof|explosion[-\s]?proof|bullet[-\s]?proof|unbreakable|shatter[-\s]?(?:proof|resistant)|indestructible|fade[-\s]?(?:proof|resistant)|wrinkle[-\s]?free|odou?r[-\s]?(?:free|proof)|never\s+(?:breaks?|fails?|wears?\s+out|fades?|rusts?|leaks?|spills?|runs?\s+out)|lasts?\s+(?:forever|a\s+lifetime|for\s+life)|works?\s+(?:every\s+time|always|perfectly|flawlessly)|100\s*%\s+(?:effective|reliable|accurate|working|results?)|zero\s+(?:defects?|failures?|leaks?|errors?)|guaranteed\s+results?|instant(?:ly)?\s+(?:results?|relief|effect|whitening|cure|fix)|results?\s+in\s+\d+\s+(?:days?|hours?|minutes?|weeks?)`,
)

/* ───────────────────────── ECO ───────────────────────── */

add(
  'eco.words',
  'unsupported_fact',
  'eco',
  String.raw`eco[-\s]?friendly|environment(?:ally)?[-\s]?friendly|planet[-\s]?friendly|earth[-\s]?friendly|green\s+(?:product|choice|packaging|certified)|sustainab(?:le|ly|ility)|biodegradab\p{L}*|compostable|recyclable|recycled|upcycled|carbon[-\s]?(?:neutral|negative|positive|free|footprint)|net[-\s]?zero|zero[-\s]?waste|plastic[-\s]?free|(?:plastic|paper|packaging)[-\s]?neutral|ocean[-\s]?safe|reef[-\s]?safe|not\s+tested\s+on\s+animals|fair[-\s]?trade|ethically\s+(?:sourced|made)|responsibly\s+(?:sourced|made)|ethical(?:ly)?\s+(?:sourced|produced)|made\s+(?:from|of|with)\s+(?:\d+\s*%\s+)?(?:recycled|reclaimed|ocean|upcycled|sustainable)\s+\p{L}+|100\s*%\s+(?:recycled|recyclable|biodegradable|compostable|sustainable)|clean\s+energy|solar[-\s]?powered|energy[-\s]?efficient|low[-\s]?carbon|climate[-\s]?(?:friendly|positive|neutral)|saves?\s+(?:the\s+)?(?:planet|earth|environment|trees|water|oceans)`,
)
add(
  'eco.indic',
  'unsupported_fact',
  'eco',
  String.raw`पर्यावरण[-\s]?(?:अनुकूल|के\s+अनुकूल|हितैषी|मित्र|के\s+लिए\s+सुरक्षित)|इको[-\s]?फ्रेंडली|टिकाऊ\s+विकल्प|रीसायकल[\p{L}\p{M}]*|पुनर्चक्रण[\p{L}\p{M}]*|बायोडिग्रेडेबल|जैव[-\s]?अपघटनीय|प्लास्टिक[-\s]?(?:मुक्त|फ्री|रहित)|कार्बन\s+(?:न्यूट्रल|मुक्त|फ्री)|धरती\s+(?:बचा[\p{L}\p{M}]*)|प्रकृति\s+के\s+अनुकूल|paryavaran\s+(?:ke\s+anukool|friendly|mitra)`,
  { noStart: true, noEnd: true },
)

/* ───────────────────────── ORIGIN / HERITAGE ───────────────────────── */

add(
  'origin.words',
  'unsupported_fact',
  'origin',
  String.raw`made\s+in\s+(?:india|usa|u\.s\.a|uk|japan|germany|italy|france|china|korea|switzerland|sweden|bharat)|hand[-\s]?(?:made|crafted)|handcrafted|artisan(?:al)?|small[-\s]?batch|family[-\s]?(?:owned|recipe|run)|traditionally\s+(?:made|brewed|crafted)|imported\s+from|since\s+(?:1[89]\d\d|20[01]\d)|(?:est(?:ablished|\.)?\s+(?:in\s+)?)(?:1[89]\d\d|20[01]\d)|\d{2,3}\s*years?\s+(?:of\s+)?(?:experience|legacy|heritage|trust|tradition|expertise)`,
  { numeric: false },
)
add(
  'origin.hindi',
  'unsupported_fact',
  'origin',
  String.raw`मेड\s+इन\s+इंडिया|भारत\s+में\s+(?:बना|बनी|निर्मित)|हाथ\s+से\s+बना[\p{L}\p{M}]*|हैंडमेड|हस्तनिर्मित`,
  { noStart: true, noEnd: true },
)

/* ───────────────────────── PUFFERY (marketing mode only) ───────────────────────── */

add(
  'puff.words',
  'unsupported_fact',
  'puffery',
  String.raw`world'?s\s+(?:best|finest|greatest|most\s+\p{L}+)|best\s+(?:in|of)\s+(?:the\s+)?(?:world|class|breed|all)|best\s+ever|number[-\s]one|flawless|unbeatable|unmatched|unrivall?ed|unparalleled|revolutionary|game[-\s]?chang\p{L}*|miracle|life[-\s]?chang\p{L}*|like\s+no\s+other|second\s+to\s+none|incomparable|highest\s+quality|best\s+quality|world[-\s]class|state[-\s]of[-\s]the[-\s]art|long[-\s]lasting|100\s*%\s+(?:satisfaction|effective|results?|original|authentic|genuine|quality)|(?:everyone|everybody|all\s+customers?|every\s+customer)\s+(?:loves?|swears?|trusts?|recommends?)`,
  { marketingOnly: true },
)
add(
  'puff.hindi',
  'unsupported_fact',
  'puffery',
  String.raw`दुनिया\s+(?:का|की)\s+(?:सबसे\s+)?(?:बेहतरीन|सर्वश्रेष्ठ|बेस्ट)|सबसे\s+(?:बेहतर|अच्छा|अच्छी|बढ़िया|बेहतरीन|लोकप्रिय|भरोसेमंद|पसंदीदा|विश्वसनीय)\s+(?:ब्रांड|प्रोडक्ट|उत्पाद|कंपनी|विकल्प|चॉइस)|बेजोड़|लाजवाब\s+क्वालिटी|अतुलनीय`,
  { marketingOnly: true, noStart: true, noEnd: true },
)
