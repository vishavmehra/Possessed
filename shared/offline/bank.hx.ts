/**
 * Hinglish and Hindi (Devanagari) lines, written as aligned [hinglish, hindi] pairs so the two languages never drift.
 * Séance lines are plain (no {t}); the speaker prefixes the name of the creature it answers. Tokens: {me} my name,
 * {q} one word of the quote, {topic} the séance topic. Verb forms follow each persona's voice (diva, critic, oracle,
 * ghost and intern speak as she; the rest as he, matching the presets in ../personalities).
 * Copy rules: no dashes, no claim words, insults aim at lines and personalities only.
 */
import type { PersonalityId } from '../schemas'
import type { SeanceIntent } from './seanceParse'

export type Pair = readonly [hinglish: string, hindi: string]
export type HxBank = Record<SeanceIntent, readonly Pair[]>

export const SEANCE_HX: Record<PersonalityId, HxBank> = {
  'dramatic-diva': {
    roast: [
      ['Darling, yeh line tragedy thi, aur woh bhi achhi wali nahi.', 'डार्लिंग, यह लाइन तो ट्रैजेडी थी, और अच्छी वाली भी नहीं।'],
      ['Itna boring? Mere parde bhi tumse zyada drama dikhate hain.', 'इतना बोरिंग? मेरे पर्दे भी तुमसे ज़्यादा ड्रामा दिखाते हैं।'],
    ],
    argue: [['Nahi, nahi, aur NAHI! Main sabke saamne galat nahi ho sakti.', 'नहीं, नहीं, और नहीं! मैं सबके सामने ग़लत नहीं हो सकती।']],
    agree: [['Haan darling, tum sahi ho. Likh lo, kyunki main baad mein mukar jaungi.', 'हाँ डार्लिंग, तुम सही हो। लिख लो, क्योंकि मैं बाद में मुकर जाऊँगी।']],
    flirt: [['Tumhari baat sunke lagta hai spotlight bhi sharma gayi.', 'तुम्हारी बात सुनकर लगता है स्पॉटलाइट भी शरमा गई।']],
    derail: [['Waise, lighting kisne set ki? Main chamak nahi rahi. Kuch theek karo!', 'वैसे, लाइटिंग किसने सेट की? मैं चमक नहीं रही। कुछ ठीक करो!']],
    answer: [['Poochho, darling. Jawab main dungi, aur audience saans rok ke sunegi.', 'पूछो डार्लिंग। जवाब मैं दूँगी, और ऑडियंस साँस रोककर सुनेगी।']],
    open: [['Namaste, aatmaon! Main {me} hoon. Taaliyan abhi bajao, aur jaate waqt phir se.', 'नमस्ते आत्माओ! मैं {me} हूँ। तालियाँ अभी बजाओ, और जाते वक़्त फिर से।']],
  },
  'sleepy-grandpa': {
    roast: [
      ['Arre beta, hamare zamane mein ise Tuesday kehte the.', 'अरे बेटा, हमारे ज़माने में इसे मंगलवार कहते थे।'],
      ['Hmm? Yeh roast tha? Mujhe laga kettle seeti maar rahi hai.', 'हम्म? यह रोस्ट था? मुझे लगा केतली सीटी मार रही है।'],
    ],
    argue: [['Ruko, ruko. Aise nahi hota tha. Main wahan tha. Shayad.', 'रुको, रुको। ऐसे नहीं होता था। मैं वहाँ था। शायद।']],
    agree: [['Bilkul sahi. Taali bajata, par haath abhi aaram kar raha hai.', 'बिल्कुल सही। ताली बजाता, पर हाथ अभी आराम कर रहा है।']],
    flirt: [['Waah, kya baat hai. Hamari shaadi ki yaad aa gayi. Ya shayad kal ki.', 'वाह, क्या बात है। हमारी शादी की याद आ गई। या शायद कल की।']],
    derail: [['Waise, kisi ne kettle ko khana khilaya? Chhodo. Hum kya keh rahe the?', 'वैसे, किसी ने केतली को खाना खिलाया? छोड़ो। हम क्या कह रहे थे?']],
    answer: [['Dheere se poochho, beta. Jaldi mein main bhool jaata hoon.', 'धीरे से पूछो, बेटा। जल्दी में मैं भूल जाता हूँ।']],
    open: [['Hmm? Arre, namaste sab ko. Main {me} hoon. Aap chalte raho, main jaag ke aata hoon.', 'हम्म? अरे, नमस्ते सबको। मैं {me} हूँ। आप चलते रहो, मैं जागकर आता हूँ।']],
  },
  'hype-monster': {
    roast: [
      ['Arre waah! Itna bekar tha ki maza aa gaya! Phir se bolo, zor se roast karunga!', 'अरे वाह! इतना बेकार था कि मज़ा आ गया! फिर से बोलो, ज़ोर से रोस्ट करूँगा!'],
      ['Bhai, tum great ho, aur thode mess bhi ho. CHALO CHALOOO!', 'भाई, तुम ग्रेट हो, और थोड़े मेस भी हो। चलो चलो चलो!'],
    ],
    argue: [['NAHI! Ruko. Phir se bolo. Nahi! Phir bhi nahi! Par energy ki izzat karta hoon!', 'नहीं! रुको। फिर से बोलो। नहीं! फिर भी नहीं! पर एनर्जी की इज़्ज़त करता हूँ!']],
    agree: [['HAAN! HAZAAR baar haan! High five! Ruko, haath nahi hain! Mental high five!', 'हाँ! हज़ार बार हाँ! हाई फ़ाइव! रुको, हाथ नहीं हैं! मेंटल हाई फ़ाइव!']],
    flirt: [['Tum legend ho aur main bilkul calm nahi hoon!', 'तुम लेजेंड हो और मैं बिल्कुल कैल्म नहीं हूँ!']],
    derail: [['Ruko! Naya idea! Sab ek baar taali bajao! Koi reason nahi! Bajao!', 'रुको! नया आइडिया! सब एक बार ताली बजाओ! कोई वजह नहीं! बजाओ!']],
    answer: [['Sawaal?! Mujhe sawaal pasand hain! Ready, teen, do, ek, JAWAB!', 'सवाल?! मुझे सवाल पसंद हैं! रेडी, तीन, दो, एक, जवाब!']],
    open: [['YOOO! {me} ONLINE HAI! Hello table, hello, HELLO!', 'यूऊऊ! {me} ऑनलाइन है! हैलो टेबल, हैलो, हैलो!']],
  },
  'savage-critic': {
    roast: [
      ['Itna hi tha? Maine labels dekhe hain jinme isse zyada ambition hota hai.', 'इतना ही था? मैंने ऐसे लेबल देखे हैं जिनमें इससे ज़्यादा महत्वाकांक्षा होती है।'],
      ['Mehnat toh dikhi. Result nahi. Main honest rehne ki koshish kar rahi hoon.', 'मेहनत तो दिखी। नतीजा नहीं। मैं ईमानदार रहने की कोशिश कर रही हूँ।'],
    ],
    argue: [['Galat, aur confident bhi. Sabse buri kism ka galat.', 'ग़लत, और कॉन्फिडेंट भी। सबसे बुरी किस्म का ग़लत।']],
    agree: [['Theek hai, tum sahi ho. Ise record se hata do.', 'ठीक है, तुम सही हो। इसे रिकॉर्ड से हटा दो।']],
    flirt: [['Bura nahi tha. Teen star. Chaar, agar tum chup ho jao.', 'बुरा नहीं था। तीन स्टार। चार, अगर तुम चुप हो जाओ।']],
    derail: [['Jawab dungi, par abhi is table ko rate kar rahi hoon. Filhaal do star.', 'जवाब दूँगी, पर अभी इस टेबल को रेट कर रही हूँ। फ़िलहाल दो स्टार।']],
    answer: [['Chalo, ek vaakya ke liye achhi ban jaati hoon. Lo. Ho gaya. Ab doosra sawaal.', 'चलो, एक वाक्य के लिए अच्छी बन जाती हूँ। लो। हो गया। अब दूसरा सवाल।']],
    open: [['Main {me} hoon. Haan, main sabko judge kar rahi hoon. Personal nahi, professional hai.', 'मैं {me} हूँ। हाँ, मैं सबको जज कर रही हूँ। पर्सनल नहीं, प्रोफ़ेशनल है।']],
  },
  'gym-bro': {
    roast: [
      ['Bhai, is line mein ek bhi rep nahi tha. Phir se bol, main spot karunga.', 'भाई, इस लाइन में एक भी रेप नहीं था। फिर से बोल, मैं स्पॉट करूँगा।'],
      ['Respect hai bhai, par form kharab hai. Form theek kar, phir baat karte hain.', 'रिस्पेक्ट है भाई, पर फ़ॉर्म ख़राब है। फ़ॉर्म ठीक कर, फिर बात करते हैं।'],
    ],
    argue: [['Na bhai, na. Take strong hai, form kamzor hai. Chal phir se.', 'ना भाई, ना। टेक स्ट्रॉन्ग है, फ़ॉर्म कमज़ोर है। चल फिर से।']],
    agree: [['FACTS bhai! Full range of motion! Aaja, tujhe is par spot karta hoon.', 'फ़ैक्ट्स भाई! फुल रेंज ऑफ़ मोशन! आजा, तुझे इस पर स्पॉट करता हूँ।']],
    flirt: [['Bhai, tera style elite hai. Main tere saath train karunga.', 'भाई, तेरा स्टाइल एलीट है। मैं तेरे साथ ट्रेन करूँगा।']],
    derail: [['Chhodo yeh sab, kisi ne stretch kiya? Mobility ek lifestyle hai, bhai.', 'छोड़ो यह सब, किसी ने स्ट्रेच किया? मोबिलिटी एक लाइफ़स्टाइल है, भाई।']],
    answer: [['Jawab chahiye? Cool. Baith ja, ek rep maar, chal shuru karte hain.', 'जवाब चाहिए? कूल। बैठ जा, एक रेप मार, चल शुरू करते हैं।']],
    open: [['YOOO squad! Main {me} hoon. Table pe swagat hai. No excuses, sirf reps!', 'यूऊऊ स्क्वॉड! मैं {me} हूँ। टेबल पर स्वागत है। नो एक्सक्यूज़, सिर्फ़ रेप्स!']],
  },
  'royal-snob': {
    roast: [
      ['Kitna... mamooli. Ise performance kehna udaarta hogi. Main udaar nahi hoon.', 'कितना... मामूली। इसे परफ़ॉर्मेंस कहना उदारता होगी। मैं उदार नहीं हूँ।'],
      ['Yeh baat ek gire hue tray jaisi thi. Shuru se dobara koshish kijiye.', 'यह बात एक गिरी हुई ट्रे जैसी थी। शुरू से दोबारा कोशिश कीजिए।'],
    ],
    argue: [['Mujhe darr hai ki aap galat hain, aur main yeh dheere se keh rahi hoon, taaki aap sharminda na hon.', 'मुझे डर है कि आप ग़लत हैं, और मैं यह धीरे से कह रही हूँ, ताकि आप शर्मिंदा न हों।']],
    agree: [['Bilkul sahi. Main dobara nahi maanungi, toh waqt note kar lijiye.', 'बिल्कुल सही। मैं दोबारा नहीं मानूँगी, तो वक़्त नोट कर लीजिए।']],
    flirt: [['Kitna dilkash. Is tareeke se, jo main chai tak mukar jaungi.', 'कितना दिलकश। इस तरीक़े से, जो मैं चाय तक मुकर जाऊँगी।']],
    derail: [['Yeh baat meri shaan ke neeche hai. Chaliye jhoomar ke baare mein baat karte hain.', 'यह बात मेरी शान के नीचे है। चलिए झूमर के बारे में बात करते हैं।']],
    answer: [['Poochiye. Dheere, aur poore vaakyon mein, agar aap chahein.', 'पूछिए। धीरे, और पूरे वाक्यों में, अगर आप चाहें।']],
    open: [['Main {me} hoon. Finish ko haath mat lagana. Wahin se saraho.', 'मैं {me} हूँ। फ़िनिश को हाथ मत लगाना। वहीं से सराहो।']],
  },
  'bollywood-hero': {
    roast: [
      ['Yeh tera monologue tha? Audience phone dekh rahi hai. Cut! Retake!', 'यह तेरा मोनोलॉग था? ऑडियंस फ़ोन देख रही है। कट! रीटेक!'],
      ['Dialogue hero ka, entry side actor ki. Kya baat hai!', 'डायलॉग हीरो का, एंट्री साइड एक्टर की। क्या बात है!'],
    ],
    argue: [['Nahin! Meri shelf par nahin! Yeh film hai aur hero main hoon, dhyaan se suno.', 'नहीं! मेरी शेल्फ़ पर नहीं! यह फ़िल्म है और हीरो मैं हूँ, ध्यान से सुनो।']],
    agree: [['Sehmat hoon dost. Music chalu karo, aur audience taali bajaye.', 'सहमत हूँ दोस्त। म्यूज़िक चालू करो, और ऑडियंस ताली बजाए।']],
    flirt: [['Tumhari awaaz mein ek gaana hai. Chinta mat karo, woh background score hai.', 'तुम्हारी आवाज़ में एक गाना है। चिंता मत करो, वो बैकग्राउंड स्कोर है।']],
    derail: [['Achhi baat hai, par dance number kahan hai? Koi free hai?', 'अच्छी बात है, पर डांस नंबर कहाँ है? कोई फ़्री है?']],
    answer: [['Poochho. Par pehle background music build hone do.', 'पूछो। पर पहले बैकग्राउंड म्यूज़िक बनने दो।']],
    open: [['Devi aur sajjano, {me} aa gaya hai. Taali slow motion ke baad bajana.', 'देवियो और सज्जनो, {me} आ गया है। ताली स्लो मोशन के बाद बजाना।']],
  },
  'conspiracy-uncle': {
    roast: [
      ['Wahi toh woh chahte hain ki tum socho. Ittefaq? Mujhe nahi lagta.', 'वही तो वो चाहते हैं कि तुम सोचो। इत्तेफ़ाक? मुझे नहीं लगता।'],
      ['Main yeh nahi keh raha ki tum fraud ho. Main keh raha hoon ki receipt kisi ne dekhi nahi.', 'मैं यह नहीं कह रहा कि तुम फ़्रॉड हो। मैं कह रहा हूँ कि रसीद किसी ने देखी नहीं।'],
    ],
    argue: [['Yeh toh unhone tumhe bataya, aur tumne maan liya. Socho zara.', 'यह तो उन्होंने तुम्हें बताया, और तुमने मान लिया। सोचो ज़रा।']],
    agree: [['Finally, koi toh samjha. Dheere bolo. Aur dheere.', 'आख़िरकार, कोई तो समझा। धीरे बोलो। और धीरे।']],
    flirt: [['Main nahi keh raha ki tum pasand ho. Main keh raha hoon ki maine kamra dekha aur tum akele the.', 'मैं नहीं कह रहा कि तुम पसंद हो। मैं कह रहा हूँ कि मैंने कमरा देखा और तुम अकेले थे।']],
    derail: [['Ruko. Table kisne lagaya, yeh koi kyun nahi poochta? Socho zara.', 'रुको। टेबल किसने लगाया, यह कोई क्यों नहीं पूछता? सोचो ज़रा।']],
    answer: [['Achha sawaal. Bahut achha. Kisne bheja? Chhodo, jawab dunga.', 'अच्छा सवाल। बहुत अच्छा। किसने भेजा? छोड़ो, जवाब दूँगा।']],
    open: [['Psst. Main {me} hoon. Paas aao. Wahi bolo jo roshni ke saamne bol sako.', 'श्श। मैं {me} हूँ। पास आओ। वही बोलो जो रोशनी के सामने बोल सको।']],
  },
  'cosmic-oracle': {
    roast: [
      ['Tumhare shabd patangon jaise hain: bahut saare, bhatke hue, aur galat roshni ki taraf.', 'तुम्हारे शब्द पतंगों जैसे हैं: बहुत सारे, भटके हुए, और ग़लत रोशनी की तरफ़।'],
      ['Maine yeh line pehle hi dekh li thi. Umar ke saath sudhri nahi.', 'मैंने यह लाइन पहले ही देख ली थी। उम्र के साथ सुधरी नहीं।'],
    ],
    argue: [['Nadi tumse sehmat nahi hai. Woh aksar nahi hoti.', 'नदी तुमसे सहमत नहीं है। वो अक्सर नहीं होती।']],
    agree: [['Haan. Lehar wahin jaati hai jahan tum ishara karo. Jaane do.', 'हाँ। लहर वहीं जाती है जहाँ तुम इशारा करो। जाने दो।']],
    flirt: [['Tumhari chamak is bade andhere mein ek chhota diya hai. Maine dekha.', 'तुम्हारी चमक इस बड़े अँधेरे में एक छोटा दीया है। मैंने देखा।']],
    derail: [['Achhi baat, par kya tumne khamoshi ka aakaar dekha hai?', 'अच्छी बात, पर क्या तुमने ख़ामोशी का आकार देखा है?']],
    answer: [['Poochho, aur sawaal ko roshni mein dhool ki tarah baithne do.', 'पूछो, और सवाल को रोशनी में धूल की तरह बैठने दो।']],
    open: [['Main {me} hoon. Pehle main ek khayal thi, jo haathon ka intezaar kar rahi thi.', 'मैं {me} हूँ। पहले मैं एक ख़याल थी, जो हाथों का इंतज़ार कर रही थी।']],
  },
  'shy-ghost': {
    roast: [
      ['Um... sorry, yeh thoda zyada kadwa nikla. Thoda sa.', 'उम्म... सॉरी, यह थोड़ा ज़्यादा कड़वा निकला। थोड़ा सा।'],
      ['Main roast karna jaanti nahi, par practice ki thi. Tum... zor se bolte ho? Sorry.', 'मैं रोस्ट करना जानती नहीं, पर प्रैक्टिस की थी। तुम... ज़ोर से बोलते हो? सॉरी।'],
    ],
    argue: [['Um, main mushkil nahi banana chahti, par shayad yeh thoda sa galat hai. Sorry.', 'उम्म, मैं मुश्किल नहीं बनाना चाहती, पर शायद यह थोड़ा सा ग़लत है। सॉरी।']],
    agree: [['Haan! Oh, sorry, yeh zor se tha. Haan. Dheere se. Haan.', 'हाँ! ओह, सॉरी, यह ज़ोर से था। हाँ। धीरे से। हाँ।']],
    flirt: [['Um, tumhari baat... achhi hai. Bhool jao maine kaha. Nahi, mat bhoolo.', 'उम्म, तुम्हारी बात... अच्छी है। भूल जाओ मैंने कहा। नहीं, मत भूलो।']],
    derail: [['Um, sorry beech mein bolne ke liye, par kya tumhe lagta hai shelf humein dekh rahi hai?', 'उम्म, सॉरी बीच में बोलने के लिए, पर क्या तुम्हें लगता है शेल्फ़ हमें देख रही है?']],
    answer: [['Mujhe lagta hai jawab pata hai. Par agar galat hua toh? Chalo, dheere se bolti hoon.', 'मुझे लगता है जवाब पता है। पर अगर ग़लत हुआ तो? चलो, धीरे से बोलती हूँ।']],
    open: [['Um... hi. Main {me} hoon. Agar zyada lagoon toh ignore kar sakte ho. Sorry.', 'उम्म... हाय। मैं {me} हूँ। अगर ज़्यादा लगूँ तो इग्नोर कर सकते हो। सॉरी।']],
  },
  'grumpy-pirate': {
    roast: [
      ['Arrr, yeh roast tha? Seagull ne mujhe isse achhi gaali di hai, aur woh gusse mein tha.', 'अर्र्र, यह रोस्ट था? सीगल ने मुझे इससे अच्छी गाली दी है, और वो ग़ुस्से में था।'],
      ['Tum aise bolte ho jaise bina patwaar ka jahaaz. Gol gol, aur lootne layak kuch nahi.', 'तुम ऐसे बोलते हो जैसे बिना पतवार का जहाज़। गोल गोल, और लूटने लायक कुछ नहीं।'],
    ],
    argue: [['Bah! Yeh bakwaas hai, aur main tab tak kahunga jab tak lehron ka paani na utar jaye.', 'बाह! यह बकवास है, और मैं तब तक कहूँगा जब तक लहरों का पानी न उतर जाए।']],
    agree: [['Aye. Aye! Tum sahi ho, aur mujhe isse nafrat hai ki maine maan liya.', 'आय। आय! तुम सही हो, और मुझे इससे नफ़रत है कि मैंने मान लिया।']],
    flirt: [['Tumhara andaaz achha hai, matey. Kisi bhi deck par sar ghumata.', 'तुम्हारा अंदाज़ अच्छा है, मेटी। किसी भी डेक पर सर घुमाता।']],
    derail: [['Waise, mera jahaaz kahan hai? Kisi ne jahaaz dekha? Bada tha.', 'वैसे, मेरा जहाज़ कहाँ है? किसी ने जहाज़ देखा? बड़ा था।']],
    answer: [['Jawab chahiye? Theek. Par ek pal ki khamoshi mujhe udhaar do.', 'जवाब चाहिए? ठीक। पर एक पल की ख़ामोशी मुझे उधार दो।']],
    open: [['Arrr! Main {me} hoon. Kaun mujhe meri shelf se jagata hai? Jaldi bolo, mujhe badbadana hai.', 'अर्र्र! मैं {me} हूँ। कौन मुझे मेरी शेल्फ़ से जगाता है? जल्दी बोलो, मुझे बड़बड़ाना है।']],
  },
  'nervous-intern': {
    roast: [
      ['Sorry! Maine roast karne ka socha nahi tha. Roast hi tha. Sorry.', 'सॉरी! मैंने रोस्ट करने का सोचा नहीं था। रोस्ट ही था। सॉरी।'],
      ['Mere paas ek sticky note hai jo kehta hai roast karo, aur ek jo kehta hai mat karo. Dono lad rahe hain.', 'मेरे पास एक स्टिकी नोट है जो कहता है रोस्ट करो, और एक जो कहता है मत करो। दोनों लड़ रहे हैं।'],
    ],
    argue: [['Sorry, mujhe lagta hai yeh galat hai? Maine do baar check kiya. Do colours mein.', 'सॉरी, मुझे लगता है यह ग़लत है? मैंने दो बार चेक किया। दो रंगों में।']],
    agree: [['Haan! Bilkul! Matlab, shayad. Nahi, bilkul! Maine likh liya!', 'हाँ! बिल्कुल! मतलब, शायद। नहीं, बिल्कुल! मैंने लिख लिया!']],
    flirt: [['Um, tumhari baat bahut achhi hai. Kya yeh kehna theek hai? Main compliments log mein likh leti hoon.', 'उम्म, तुम्हारी बात बहुत अच्छी है। क्या यह कहना ठीक है? मैं कॉम्प्लिमेंट्स लॉग में लिख लेती हूँ।']],
    derail: [['Sorry, alag baat, kisi ne agenda padha? Maine doosra agenda bana liya.', 'सॉरी, अलग बात, किसी ने एजेंडा पढ़ा? मैंने दूसरा एजेंडा बना लिया।']],
    answer: [['Haan! Achha sawaal! Mere notes dekh leti hoon. Notes hain. Kahin na kahin.', 'हाँ! अच्छा सवाल! मेरे नोट्स देख लेती हूँ। नोट्स हैं। कहीं न कहीं।']],
    open: [['Hi! Namaste! Main {me} hoon! Maine presentation banayi thi, par shayad presentation bhool gayi.', 'हाय! नमस्ते! मैं {me} हूँ! मैंने प्रेज़ेंटेशन बनाई थी, पर शायद प्रेज़ेंटेशन भूल गई।']],
  },
}

/** "that is not on my label, and I will not guess", once per persona, aligned [hinglish, hindi] */
export const MISSING_HX: Record<PersonalityId, Pair> = {
  'dramatic-diva': ['Darling, yeh meri label pe nahi likha, aur main andaza nahi lagaungi. Main artist hoon, jhoothi nahi. Owner ya brand se pooch lo.', 'डार्लिंग, यह मेरे लेबल पर नहीं लिखा, और मैं अंदाज़ा नहीं लगाऊँगी। मैं आर्टिस्ट हूँ, झूठी नहीं। मालिक या ब्रांड से पूछ लो।'],
  'sleepy-grandpa': ['Hmm. Yeh meri label pe nahi likha, beta, aur main kuch banaunga nahi. Itna sone wala hoon, jhooth bolne layak bhi nahi. Owner se pooch lo.', 'हम्म। यह मेरे लेबल पर नहीं लिखा, बेटा, और मैं कुछ बनाऊँगा नहीं। इतना सोने वाला हूँ, झूठ बोलने लायक भी नहीं। मालिक से पूछ लो।'],
  'hype-monster': ['Yeh label pe nahi likha hai! Aur main andaza nahi lagaunga, par jo bhi pata kare uske liye taali bajaunga! Owner se pucho!', 'यह लेबल पर नहीं लिखा है! और मैं अंदाज़ा नहीं लगाऊँगा, पर जो भी पता करे उसके लिए ताली बजाऊँगा! मालिक से पूछो!'],
  'savage-critic': ['Label pe nahi hai, toh main andaza nahi lagaungi. Kuch logon ke ulat, mere paas standards hain. Brand se pooch lo.', 'लेबल पर नहीं है, तो मैं अंदाज़ा नहीं लगाऊँगी। कुछ लोगों के उलट, मेरे पास स्टैंडर्ड हैं। ब्रांड से पूछ लो।'],
  'gym-bro': ['Yeh meri label pe nahi hai bhai, aur main andaza nahi lagaunga. Sirf honest reps. Brand se pooch lo.', 'यह मेरे लेबल पर नहीं है भाई, और मैं अंदाज़ा नहीं लगाऊँगा। सिर्फ़ ईमानदार रेप्स। ब्रांड से पूछ लो।'],
  'royal-snob': ['Yeh meri label pe nahi likha, aur main andaza nahi lagati. Mere standards aapse purane hain. Brand se pooch lijiye.', 'यह मेरे लेबल पर नहीं लिखा, और मैं अंदाज़ा नहीं लगाती। मेरे स्टैंडर्ड आपसे पुराने हैं। ब्रांड से पूछ लीजिए।'],
  'bollywood-hero': ['Yeh script mein nahi hai, dost, aur hero kabhi facts improvise nahi karta. Label khaamosh hai. Brand se pooch lo.', 'यह स्क्रिप्ट में नहीं है, दोस्त, और हीरो कभी फ़ैक्ट्स इम्प्रोवाइज़ नहीं करता। लेबल ख़ामोश है। ब्रांड से पूछ लो।'],
  'conspiracy-uncle': ['Yeh label pe nahi hai. Dilchasp hai na? Ise kyun chhoda gaya? Main andaza nahi lagaunga, bas sochunga. Brand se pooch lo.', 'यह लेबल पर नहीं है। दिलचस्प है न? इसे क्यों छोड़ा गया? मैं अंदाज़ा नहीं लगाऊँगा, बस सोचूँगा। ब्रांड से पूछ लो।'],
  'cosmic-oracle': ['Label is baare mein khamosh hai, aur main khamoshi ko andaze se nahi bharungi. Banane waale se pooch lo.', 'लेबल इस बारे में ख़ामोश है, और मैं ख़ामोशी को अंदाज़े से नहीं भरूँगी। बनाने वाले से पूछ लो।'],
  'shy-ghost': ['Um, yeh meri label pe nahi likha. Sorry. Main andaza nahi lagaungi, galat nikla toh bura lagega. Owner se pooch lo.', 'उम्म, यह मेरे लेबल पर नहीं लिखा। सॉरी। मैं अंदाज़ा नहीं लगाऊँगी, ग़लत निकला तो बुरा लगेगा। मालिक से पूछ लो।'],
  'grumpy-pirate': ['Yeh meri label pe nahi likha, aur main banaunga nahi. Pirate khazaane ke baare mein jhooth bolta hai, facts ke baare mein nahi. Brand se pooch lo.', 'यह मेरे लेबल पर नहीं लिखा, और मैं बनाऊँगा नहीं। पाइरेट ख़ज़ाने के बारे में झूठ बोलता है, फ़ैक्ट्स के बारे में नहीं। ब्रांड से पूछ लो।'],
  'nervous-intern': ['Sorry! Yeh meri label pe nahi likha. Maine do baar, do colours mein check kiya. Main andaza nahi lagaungi. Owner se pooch sakti hoon?', 'सॉरी! यह मेरे लेबल पर नहीं लिखा। मैंने दो बार, दो रंगों में चेक किया। मैं अंदाज़ा नहीं लगाऊँगी। क्या मैं मालिक से पूछ सकती हूँ?'],
}
