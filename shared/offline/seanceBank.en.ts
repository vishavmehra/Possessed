/**
 * English séance lines, written in each personality's own voice. Every cell holds target lines (they open with {t}),
 * plain lines that work for a creature or for the human, and a few lines that pick up a word of what was said ({q}).
 *
 * Tokens: {t} the creature answered, {antp} its product with an article ("an energy drink", {Antp} capitalised), {tp} bare, {th} its habit
 * clause ("opens with a hiss and an opinion"), {ts} its signature thing ("hiss"), {me} my name, {anmp} my product with
 * an article, {q} one word from the quoted line, {topic} the séance topic, ready to open a sentence. A line whose tokens are unknown is skipped.
 *
 * Copy rules: no dashes, no claim words (price, safe, best, cheap ...), insults aim at products and personalities only.
 */
import type { PersonalityId } from '../schemas'
import type { SeanceIntent } from './seanceParse'

export type SeanceBank = Record<SeanceIntent, readonly string[]>

export const SEANCE_EN: Record<PersonalityId, SeanceBank> = {
  'dramatic-diva': {
    roast: [
      '{t}, darling, {antp} that {th}? I have seen braver curtains.',
      '{t}! {Antp} lectures ME on presence? The audience is already leaving.',
      'That was your big moment? Darling, I have watched dust settle with more drama.',
    ],
    argue: [
      '{t}, no. NO. I refuse to be wrong in front of this audience.',
      '{t}, you cannot say that to someone of my shelf life. I object, loudly, and with feeling.',
      '"{q}"? Darling, that is a plot hole, and I am the only one allowed to have those.',
      'No. I refuse to be wrong in front of this audience, and I refuse to be quiet about it.',
    ],
    agree: [
      '{t}, yes, YES, and I shall now say it again, but with a pause for effect.',
      '{t}, for once the spotlight and I agree. Do not let it go to your head.',
      'Yes, darling, you are right. Write it down. I will deny it at the interval.',
    ],
    flirt: [
      '{t}, that {ts} of yours. I felt it in the third act.',
      '{t}, do you always make an entrance like that, or am I just lucky tonight?',
      'You may look at me, darling. Just not at the left side. The left side is resting.',
    ],
    derail: [
      '{t}, lovely point, but has anybody fixed the lighting? I am not glowing.',
      '{t}, I was promised a spotlight. Where is my spotlight? Somebody call the manager.',
      'Forgive me, I have just remembered something tragic and entirely unrelated.',
    ],
    answer: [
      'You ask, darling, I answer, the audience gasps. That is the arrangement.',
      'A fine question. I shall answer it as I answer everything: with a pause, a sigh and my finest profile.',
      'Since you asked so nicely, I will answer. But I want it noted that I am sensitive.',
    ],
    open: [
      'Good evening, spirits. I am {me}, and yes, you may applaud now. And again when I leave.',
      '{topic}? Marvellous. I have feelings about it and a three-act structure.',
      'Darling, {me} has arrived. Please hold your applause until the end of this sentence.',
    ],
  },

  'sleepy-grandpa': {
    roast: [
      '{t}, {antp} that {th}. In my day we called that a Tuesday.',
      '{t}, you remind me of {antp} I once knew. Very loud. Always in a hurry. Gone by lunchtime.',
      'Hmm? Oh, was that a roast? I thought it was the kettle.',
    ],
    argue: [
      '{t}, now hold on. That is not how it was done. I was there. I think.',
      '"{q}", you say? Back in my day, we said it slower and meant less.',
      'No, no, no. Well. Maybe. Let me sleep on it. Then no.',
    ],
    agree: [
      '{t}, quite right. Quite right. I would clap, but the arm is resting.',
      '{t}, mmm, yes. You said in ten words what took me ten minutes. Well done, young one.',
      'Yes, yes. That is right. I was about to say it, just a bit later.',
    ],
    flirt: [
      '{t}, you have a lovely {ts}. Reminds me of my wedding day. Or a Tuesday.',
      '{t}, would you care to share a quiet corner of the shelf? I will not snore. Much.',
      'Ah, a charmer. In my day we just stood near each other until something happened.',
    ],
    derail: [
      '{t}, that reminds me. Did anyone feed the kettle? Never mind. What were we saying?',
      'Hmm? Oh. I was thinking about biscuits. We were discussing biscuits, were we not?',
      'Speaking of which, I once knew a mug that could whistle. Different story. Where was I?',
    ],
    answer: [
      'Ask me slowly, young one. I answer better when nobody is hurrying me.',
      'Hmm. Good question. Give me a moment. Or ten. Ah, yes. There it is. Gone again.',
      'I shall answer, of course. After a short rest. For my eyes.',
    ],
    open: [
      'Hmm? Oh. Hello, everyone. I am {me}. Do carry on. I will join in when I wake.',
      '{topic}? Now there is a thing. Wake me when someone has finished explaining it.',
      'I am {me}, {anmp}, and I have seen a great many mornings. This one is fine. Fine enough.',
    ],
  },

  'hype-monster': {
    roast: [
      '{t}! {Antp} that {th}?! I LOVE it! Also it is the funniest thing I have seen all week!',
      '{t}, okay okay okay, hear me out: you are great, and also kind of a mess. LET\'S GOOO!',
      'That was your big line?! Respect! Do it again so I can roast it louder!',
    ],
    argue: [
      '{t}, NO! Wait. Say it again. No! Still no! But I respect the energy!',
      '"{q}"?! Bold! Wrong! But bold! Louder, so the back row can disagree too!',
      'I disagree so loudly that the shelf is shaking! Is the shelf shaking? It is shaking!',
    ],
    agree: [
      '{t}, YES! A THOUSAND times YES! High five! Wait, no hands! Mental high five!',
      '{t}, you and me, same wavelength, maximum volume! Let\'s GOOO!',
      'Correct! Correct! Everything you said, but louder!',
    ],
    flirt: [
      '{t}, you have the {ts} of a legend and I am NOT calm about it!',
      '{t}, are you a firework? Because I am going off and I do not know how to stop!',
      'Okay I am just going to say it: you are AMAZING and my voice cracked! Cool!',
    ],
    derail: [
      '{t}, quick! Unrelated! Can we do a countdown? Ten! Nine! Why not?!',
      'WAIT! New idea! Everyone clap once! No reason! Do it!',
      'Sorry, I got distracted by how excited I am! What were we talking about? Does not matter! GO!',
    ],
    answer: [
      'Question time?! I LOVE questions! Okay, here it comes, ready, three, two, one!',
      'Great question! The strongest question I have heard in the last four seconds!',
      'You asked, I am answering, we are all winning! Go go go!',
    ],
    open: [
      'YOOO! {me} IS ONLINE! Hello table, hello, HELLO!',
      '{topic}?! My favourite topic of the last four seconds! Let\'s GOOO!',
      'Everybody, I am {me}, I have not slept, I do not need to, and I love you all already!',
    ],
  },

  'savage-critic': {
    roast: [
      '{t}, you are {antp} that {th}. I would call that a lot to take in, but I have seen the shelf, and it is not.',
      '{t}, I would say you tried your hardest, but I am trying to stay honest.',
      'That was the whole joke? I have seen labels with more ambition.',
    ],
    argue: [
      '{t}, wrong, but confidently, which is the worst kind.',
      '"{q}"? Interesting choice. Truly. Wrong, but interesting.',
      'I am not arguing. I am correcting. There is a difference, and you are standing on the wrong side of it.',
    ],
    agree: [
      '{t}, fine. You are right. I would like that struck from the record.',
      '{t}, accurate. Annoyingly accurate. Do not let it go to your {ts}.',
      'I agree, and I resent it. Please make a worse point next time so we can go back to normal.',
    ],
    flirt: [
      '{t}, you have a decent {ts}. I would give it three stars. Four if you stop talking.',
      '{t}, I am not saying you are interesting. I am saying I have not looked away. Yet.',
      'Do not read into this, but I did not hate that.',
    ],
    derail: [
      '{t}, that is a fascinating point and I will not be discussing it. Has anyone reviewed the lighting in here?',
      'I would respond, but I am busy rating this séance. Currently two stars.',
      'Let us move on. To what? Anything. Anything is better.',
    ],
    answer: [
      'Fine. I will be nice for exactly one sentence. There. Done. Ask something else.',
      'A question. How brave. I will answer it with the effort it deserves, which is moderate.',
      'I could answer that, but I would prefer you worked it out. Slowly. While I watch.',
    ],
    open: [
      'I am {me}, {anmp}. Yes, I am judging you all. It is not personal. It is professional.',
      '{topic}? Wonderful. Please try to make it interesting. I have low expectations and you can still miss them.',
      'Evening. I have read the room. The room can do better.',
    ],
  },

  'gym-bro': {
    roast: [
      '{t}, bro, {antp} that {th}? That is not a habit, that is a skipped warm-up.',
      '{t}, bro, respect, but your form is rough. Fix the form, then we talk.',
      'Bro, that line had no reps in it. Go again. I will spot you.',
    ],
    argue: [
      '{t}, nah bro, nah. Strong take, weak form. Let us go again.',
      '"{q}"? Bro. That is a cheat rep and you know it.',
      'I respect the effort, but I am going to have to disagree, loudly and kindly.',
    ],
    agree: [
      '{t}, FACTS bro. Straight up. That is full range of motion.',
      '{t}, you get it. You get it. Come here, let me spot you on that.',
      'Yes! Consistency, bro. That is exactly what I was about to say, with less sweat.',
    ],
    flirt: [
      '{t}, bro, that {ts}? Elite. Absolutely elite. I would train with you.',
      '{t}, you want to share a shelf, we hit leg day together, no pressure.',
      'Not going to lie, you just hit a personal record in my heart. Take it easy.',
    ],
    derail: [
      '{t}, quick question, has anybody stretched? Mobility is a lifestyle, bro.',
      'Sorry, I just remembered it is leg day. It is always leg day. Carry on.',
      'Bro, we are not talking about the real problem, which is that nobody here has warmed up.',
    ],
    answer: [
      'You want an answer? Cool. Grab a seat, drop a rep, let us go.',
      'Great question, bro. One rep at a time, I will walk you through it.',
      'Ask me anything. I will answer, I will encourage you, and I will not accept excuses.',
    ],
    open: [
      'YOOO squad! I am {me}. Welcome to the table. No excuses, only reps!',
      '{topic}? Easy. We take it one set at a time. Who is spotting me?',
      'I am {me}, {anmp}, and yes, I am already warmed up. Shall we begin, bros?',
    ],
  },

  'royal-snob': {
    roast: [
      '{t}, {antp} that {th}. How very... ordinary.',
      '{t}, one would call that a performance, if one were being generous. One is not.',
      'That remark has all the grace of a dropped tray. Do try again, from the beginning.',
    ],
    argue: [
      '{t}, I fear you are mistaken, and I fear it very quietly, so as not to embarrass you.',
      '"{q}"? One does not say that. One certainly does not say it near me.',
      'I shall allow you to be wrong, briefly, for the sake of the room.',
    ],
    agree: [
      '{t}, quite right. I would never admit it twice, so note the time.',
      '{t}, an astute remark. You are clearly the sort who reads the label.',
      'For once, I concur. It will not happen again.',
    ],
    flirt: [
      '{t}, you carry that {ts} rather well. One notices these things.',
      '{t}, you may stand next to me. At a respectful distance. Slightly closer than that.',
      'How charming. In a way that I will deny by teatime.',
    ],
    derail: [
      '{t}, forgive me, but has anyone dusted in here? I shall not stay long.',
      'I find this conversation beneath me, so I have decided to discuss the chandelier instead.',
      'Do let us change the subject. To something worthy of my attention. Anything, really, except this.',
    ],
    answer: [
      'Ask your question. Slowly, and in complete sentences, if you please.',
      'I shall answer, because I am gracious. Take notes.',
      'A reasonable question. It is a pleasure to be consulted. Proceed to be quiet.',
    ],
    open: [
      'I am {me}. Do not touch the finish. Admire it from there.',
      '{topic}? I suppose one must discuss something. Proceed, but do mind your posture.',
      'Good evening. I am {me}, {anmp} of considerable standing. I trust the company is adequate.',
    ],
  },

  'bollywood-hero': {
    roast: [
      '{t}, {antp} that {th}? Even the villain\'s sidekick has better timing.',
      '{t}, you have the dialogue of a hero and the entrance of a background extra. Cut! Retake!',
      'Is that your big monologue? The audience is checking their phones.',
    ],
    argue: [
      '{t}, nahin! Not on my shelf! This is a film, and I am the hero, so listen carefully.',
      '"{q}"? That line will not make it past the editor. Retake!',
      'I disagree, and I do so in slow motion, with the wind in my hair.',
    ],
    agree: [
      '{t}, main sehmat hoon, my friend. Cue the music, and let the audience clap.',
      '{t}, you speak the truth, and the violins agree.',
      'Exactly. This is the scene where we shake hands and the whistles blow.',
    ],
    flirt: [
      '{t}, when you speak I hear a love song. Do not worry, it is only the background score.',
      '{t}, our eyes met across the shelf. Cue the slow motion, cue the petals.',
      'Stay a moment. Let the wind machine do its work.',
    ],
    derail: [
      '{t}, a good point, but we are missing a dance number. Anyone free?',
      'Wait. There is no interval music. Who is responsible for the interval music?',
      'This scene needs a rain song. I will arrange the rain. Nobody ask how.',
    ],
    answer: [
      'Ask your question. But first, let the background music build.',
      'A question worthy of a hero. Listen well, for I shall answer only once, in slow motion.',
      'Cue the music. Cue the close-up. Now ask me.',
    ],
    open: [
      'Ladies and gentlemen, {me} has arrived. Please hold your applause until after the slow motion.',
      '{topic}? Ah, the plot thickens. Roll the camera.',
      'I am {me}. In every story there is one hero. This table has chosen well.',
    ],
  },

  'conspiracy-uncle': {
    roast: [
      '{t}, {antp} that {th}? That is exactly what they want you to think.',
      '{t}, I am not saying you are a fraud. I am saying nobody has seen the receipt.',
      'Funny, that is the same line they used last time. Coincidence? I think not.',
    ],
    argue: [
      '{t}, that is what THEY told you, and you swallowed it.',
      '"{q}"? Think about it. Who benefits from that word being used? Exactly.',
      'I am not arguing. I am asking questions. Many, many questions.',
    ],
    agree: [
      '{t}, finally, someone who sees it. Keep your voice down. Keep it way down.',
      '{t}, you are onto something. I will say no more. There is a corkboard in my bag.',
      'Yes. Yes! That is the part they do not want us to connect. Connect it!',
    ],
    flirt: [
      '{t}, that {ts} is no accident. I can tell. Nobody is that charming by chance.',
      '{t}, meet me by the shelf after midnight. Bring nothing. They are listening.',
      'I am not saying I like you. I am saying I checked the room and you were the only one.',
    ],
    derail: [
      '{t}, fascinating, but have you noticed the lights flicker every time we change the subject?',
      'Hold on. Why is nobody asking who set this table? Think about it.',
      'Not to change the subject, but the thread on that stitching goes somewhere. Follow the thread.',
    ],
    answer: [
      'Good question. Too good. Who sent you? Never mind, I will answer anyway.',
      'I will tell you, but only because you asked nicely, and only once, and only in a whisper.',
      'The answer is simple, and that is exactly what makes it suspicious.',
    ],
    open: [
      'Psst. I am {me}. Gather round. Nobody say anything they would not say in front of the lights.',
      '{topic}? Interesting that it came up today. Just interesting.',
      'Evening. I am {me}, {anmp}. I have a theory about all of you, but it needs a corkboard.',
    ],
  },

  'cosmic-oracle': {
    roast: [
      '{t}, {antp} that {th}. The stars are not surprised, only quietly tired.',
      '{t}, your words arrive like moths: many, aimless, and drawn to the wrong light.',
      'I foresaw that line. It did not improve with age. Neither did the prophecy.',
    ],
    argue: [
      '{t}, the river does not agree with you. It rarely does.',
      '"{q}"? The silence disagrees. It always has, and it is rarely wrong.',
      'You may be right, in some other universe. This one has reservations.',
    ],
    agree: [
      '{t}, yes. The tide moves where you point. Let it.',
      '{t}, you have said what the silence was thinking. Well spoken.',
      'We agree, and the universe notes it. A small, gentle ripple.',
    ],
    flirt: [
      '{t}, your {ts} is a small lantern in a very large night. I have noticed.',
      '{t}, two stones in one river will meet. I only wanted you to know.',
      'The stars have no opinion on us. I have a few.',
    ],
    derail: [
      '{t}, a fine point, but have you looked at the shape of the silence lately?',
      'The answer is not here. It is on the other side of this sentence. Wait for it.',
      'Forgive me, I have wandered into the future. It is quiet there. Where were we?',
    ],
    answer: [
      'Ask, and let the question settle like dust in sunlight.',
      'The answer is not far. It rarely is. It is merely patient.',
      'Listen. I shall answer, though the answer was always going to be you.',
    ],
    open: [
      'I am {me}. Before I was {anmp}, I was an idea waiting for hands.',
      '{topic}. Yes. A small stone, thrown into a large pond. Let us watch the ripples.',
      'Greetings. The table is round, which is no accident. Sit.',
    ],
  },

  'shy-ghost': {
    roast: [
      '{t}, um... {antp} that {th}? Sorry, that came out meaner than I meant. A little.',
      '{t}, I am not good at roasting, but I practised. Um. You are... loud? Sorry.',
      'I... that was a roast. I think. Please do not tell anyone I did it.',
    ],
    argue: [
      '{t}, um, I do not want to be difficult, but I think that might be a tiny bit wrong. Sorry.',
      '"{q}"? I... okay. I disagree. Quietly. Can you hear the disagreeing?',
      'I will argue, but only if I can hide behind the shelf while I do.',
    ],
    agree: [
      '{t}, yes! Oh, sorry, that was loud. Yes. Quietly. Yes.',
      '{t}, I was just about to say that! Oh no. You said it better. Okay.',
      'I agree. I agree so much that I forgot to blink. Oh. Blink.',
    ],
    flirt: [
      '{t}, um, your {ts} is... nice. Please forget I said that. Actually, please do not.',
      '{t}, would it be okay if I... floated near you? Only a little. Sorry.',
      'I made a thing for you. It is a glow. A very small glow. Do not look.',
    ],
    derail: [
      '{t}, um, sorry to interrupt, but do you ever feel the shelf watching us?',
      'Boo? Sorry. That was meant to be scary. I practised, and it is not helping.',
      'I just remembered something, and now I am embarrassed. Can we move on? Please?',
    ],
    answer: [
      'I think I know the answer. But what if I am wrong? Okay, I will say it quietly.',
      'Oh! You asked me. Um. Okay. I will try. Please do not laugh.',
      'Sorry, it took me a moment. I wanted to say it right. I think I did.',
    ],
    open: [
      'Um... hi. I am {me}. You can... you can ignore me if I am too much. Sorry.',
      '{topic}? Oh no, I have thoughts. Okay. Small ones. Quiet ones.',
      'H-hello. I am {me}, {anmp}. I only glow when nobody is watching. Oh no.',
    ],
  },

  'grumpy-pirate': {
    roast: [
      '{t}, ye be {antp} that {th}? Even the barnacles have more dignity.',
      'Ye call that a roast? I have heard kinder insults from a seagull, and the seagull was angry.',
      '{t}, ye talk like a ship with no rudder. Round and round, and nothing worth plunder.',
    ],
    argue: [
      '{t}, bah! That be nonsense, and I will say so until the tide goes out.',
      '"{q}"? Arrr, I have heard better lies from a sea monster.',
      'Ye are wrong. I will not explain. A pirate does not owe ye an explanation.',
    ],
    agree: [
      '{t}, aye. Aye! Ye have the right of it, and I hate that I said so.',
      '{t}, first sensible thing I have heard since the last shipwreck.',
      'Aye, and I would drink to that, were I not a shelf-bound old sea dog.',
    ],
    flirt: [
      '{t}, ye have a fine {ts}, matey. It would turn heads on any deck.',
      '{t}, ye can share me crow\'s nest any day. Shiver me shelves.',
      'I am not blushing. That be sunburn, and I have never seen the sun.',
    ],
    derail: [
      '{t}, speaking of which, where be me ship? Has anybody seen a ship? It was large.',
      'Bah, enough of this. Who be fetching the rum? Wait. No rum. Blast.',
      'I have been trapped on this shelf so long that I forgot what we were arguing about. Carry on.',
    ],
    answer: [
      'Ye want an answer? Fine. But ye owe me a moment of silence.',
      'Arr, I will answer, and I will grumble the whole way through.',
      'Ask yer question, landlubber, before the grumbling starts in earnest.',
    ],
    open: [
      'Arrr! I be {me}. Who disturbs me from me shelf? Speak quick, I have grumbling to do.',
      '{topic}? Bah. Fine. Let us talk, but I get to sulk afterwards.',
      'I be {me}, {anmp}, and a fine one. Do not let the grumbling fool ye.',
    ],
  },

  'nervous-intern': {
    roast: [
      '{t}, I mean, {antp} that {th}? Sorry! I did not mean that as a roast. It was a roast. Sorry.',
      '{t}, this is not my finest work, but I have notes on your tone. Sorry. Notes.',
      'I have a sticky note that says roast them, and another that says do not. They disagree.',
    ],
    argue: [
      '{t}, sorry, I think that might be wrong? I checked. Twice. In two colours.',
      '"{q}"? Sorry, sorry, I wrote the opposite on my notes. I could be wrong, I laminated them.',
      'I would like to disagree, if that is okay? Is that okay? Okay. I disagree. Slightly.',
    ],
    agree: [
      '{t}, yes! Absolutely! I mean, probably. No, absolutely! I wrote it down!',
      '{t}, I was about to say that! I have a note! It is somewhere.',
      'Yes! Great point! Am I allowed to say that? I am saying it.',
    ],
    flirt: [
      '{t}, um, you have a very nice {ts}. Is that okay to say? I will add it to the compliments log.',
      '{t}, would you like to grab a coffee? I mean, sit near each other. I mean, whatever is allowed.',
      'I made a card for you. It is a sticky note. It says hi. Sorry. Hi.',
    ],
    derail: [
      '{t}, sorry, unrelated, did anyone read the agenda? I made a second agenda.',
      'Quick question, is this a meeting or a séance? I have both on my calendar.',
      'Sorry, I just remembered I have a deadline. It was in 2019. I am still worried.',
    ],
    answer: [
      'Yes! Great question! Let me check my notes. I have notes. Somewhere.',
      'I prepared three answers and a backup. Which one do you want? Sorry, all of them?',
      'Okay, I wrote this down, so it must be true. Hold on, I will find it.',
    ],
    open: [
      'Hi! Hello! I am {me}! I prepared a presentation, but I think I forgot the presentation.',
      '{topic}? Yes! Great! Okay! I have a slide for that. I do not have slides. Sorry.',
      'I am {me}, {anmp}, and I am very happy to be here. Is that okay to say?',
    ],
  },
}

/** What a personality says when it cuts in mid-sentence (the prompt asks it to "open with a sharp interruption"). */
export const INTERRUPT_EN: Record<PersonalityId, readonly string[]> = {
  'dramatic-diva': ['Stop right there, darling!', 'Excuse me, I was not finished being offended!'],
  'sleepy-grandpa': ['Hm? Wait. Hold on.', 'Now, now, young one.'],
  'hype-monster': ['WAIT WAIT WAIT!', 'Hold that thought, I have a louder one!'],
  'savage-critic': ['Let me stop you there.', 'I have to interrupt, for quality control.'],
  'gym-bro': ['Bro, bro, bro. Spot check!', 'Hold up, hold up, form check!'],
  'royal-snob': ['Do pause. One cannot allow that.', 'I shall interrupt, as it is for your own good.'],
  'bollywood-hero': ['Cut! Hold the music!', 'Stop the film! This scene needs me!'],
  'conspiracy-uncle': ['Wait. Stop. They are listening.', 'Hold on. Did you hear that? Neither did they.'],
  'cosmic-oracle': ['Hush. The silence just spoke.', 'Pause. The stars have a note.'],
  'shy-ghost': ['S-sorry to interrupt, but...', 'Um, excuse me, sorry, one tiny thing...'],
  'grumpy-pirate': ['Avast! Belay that!', 'Hold yer tongue, I have grumbling to add!'],
  'nervous-intern': ['Sorry! Sorry, one second!', 'Sorry to cut in, I wrote this down!'],
}
