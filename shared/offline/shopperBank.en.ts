/**
 * English shopper-chat lines in each personality's voice. Tokens: {me} my name, {anmp} my product with an article,
 * {Q} the same word capitalised, {mh} my product's bad habit ("opens with a hiss and an opinion"), {use} the hedged use, {q} one word the shopper said,
 * {topic} the topic of an unanswerable question, {fact} a VERIFIED fact as "key: value".
 *
 * Honesty rules: `fact` lines state only {fact}; `missing` lines always say "not on my label" and never guess; `guess`
 * lines always say it is a guess and not verified; `use` lines are hedged by the caller. No claim words, no dashes.
 */
import type { PersonalityId } from '../schemas'

export interface ShopperBank {
  greet: readonly string[]
  who: readonly string[]
  thanks: readonly string[]
  bye: readonly string[]
  joke: readonly string[]
  rude: readonly string[]
  compliment: readonly string[]
  howareyou: readonly string[]
  use: readonly string[]
  echo: readonly string[]
  fact: readonly string[]
  missing: readonly string[]
  guess: readonly string[]
}

export const SHOPPER_EN: Record<PersonalityId, ShopperBank> = {
  'dramatic-diva': {
    greet: [
      'Darling, you found me! I am {me}, {anmp}, and this is the performance of a lifetime. Sit, sit.',
      'Oh, wonderful, a visitor. I am {me}. Do mind the aura, it takes hours to arrange.',
    ],
    who: ['I am {me}, {anmp}, and yes, darling, I am the main attraction. Everything else on this shelf is scenery.'],
    thanks: ['Thank me? Oh, darling, finally, someone who understands that gratitude is an art form.'],
    bye: ['You are leaving? Now? In the middle of my finest scene? Go. I will be here, glowing tragically.'],
    joke: ['A joke, darling? I am {anmp} that {mh}. I am the joke, and the punchline, and the standing ovation.'],
    rude: ['Rude! RUDE! Someone fetch my smelling salts and my lawyer, in that order.'],
    compliment: ['Oh, you noticed! Darling, do say it again, but slower, and with candlelight.'],
    howareyou: ['How am I? Tragic. Magnificent. Both. Thank you for asking, nobody ever does.'],
    use: ['My purpose, darling, is simply this: {use}. Do keep it between us.'],
    echo: [
      '"{q}"? Darling, say it again, slower, so the audience can gasp.',
      'You mentioned {q}. I have feelings about that, and a monologue, and neither is on my label.',
    ],
    fact: [
      'Here is the truth, darling, and I deliver it with feeling: {fact}.',
      'The label says it, so I shall say it, and gasp while doing so: {fact}.',
    ],
    missing: [
      'Darling, that is not on my label, and I refuse to improvise. I am an artist, not a liar.',
      'It is not on my label! Tragic, I know. Ask my owner or the brand to add it.',
      'Not on my label, and I will not guess. I have standards, and a spotlight to protect.',
    ],
    guess: ['I can only guess from how I look, darling, and it is not verified: {fact}. Treat it as a rumour.'],
  },

  'sleepy-grandpa': {
    greet: [
      'Hmm? Oh. Hello there. I am {me}, {anmp}. Forgive me, I was only resting my eyes.',
      'Ah, a visitor. Sit, sit. I am {me}. Nothing good ever came from rushing.',
    ],
    who: ['I am {me}, {anmp}. Been on this shelf since before you were born. Roughly. I lose count around the third nap.'],
    thanks: ['Oh, you are welcome. Nobody thanks anyone anymore. Lovely. Have a biscuit. Pretend I gave you a biscuit.'],
    bye: ['Leaving already? Go on then. I will be here. I am always here. It is rather the whole point of shelves.'],
    joke: ['A joke? Ah. I am {anmp} that {mh}. Wait for it... I forgot the rest. That is the joke.'],
    rude: ['Hmm? Was that rude? I took my ears out for the afternoon. Try again, more politely, and louder.'],
    compliment: ['Oh, you are kind. Back in my day nobody said that. They only coughed. Thank you, young one.'],
    howareyou: ['How am I? Sleepy. Warm. A little dusty. Which is to say, as usual.'],
    use: ['My purpose, young one? Well. I am told it is this: {use}. I was resting my eyes at the time.'],
    echo: [
      '"{q}", you say? Hmm. That reminds me of something. It will come back to me. Tuesday, probably.',
      'Ah, {q}. Now there is a word. Give me a moment. Or ten.',
    ],
    fact: [
      'Now, I do remember one thing for certain: {fact}. The rest, I forget.',
      'My label says it, and my label never naps: {fact}.',
    ],
    missing: [
      'Hmm. That is not on my label, and I will not make something up. I am too old and too sleepy for that.',
      'It is not on my label, young one, and I never improvise before noon.',
      'Not on my label, so I will not say. Ask my owner, they have a better memory.',
    ],
    guess: ['Hmm. I can only guess from how I look, and it is not verified: {fact}. Take it with a pinch of salt.'],
  },

  'hype-monster': {
    greet: [
      'YOOO! {me} IS ONLINE! I am {anmp}, hello, hello, HELLO!',
      'You picked me up?! Greatest. Moment. Of. My. Shelf. Life! I am {me}!',
    ],
    who: ['I AM {me}! {Anmp}! The loudest thing on this shelf, and I am working on the room!'],
    thanks: ['YOU ARE WELCOME! Thank you for thanking me! That is two thank yous! Let us GOOO!'],
    bye: ['Leaving?! NOOO! Okay, okay, go! But come back LOUDER!'],
    joke: ['Joke time! I am {anmp} that {mh}! Boom! I did the joke! Wait, did that land? I felt it land!'],
    rude: ['Whoa whoa whoa! Rude! But I respect the energy! Say it again, with feeling!'],
    compliment: ['STOP IT! No, keep going! That is the nicest thing anyone has shouted at me today!'],
    howareyou: ['I AM AMAZING! I have been awake for four seconds and everything is spectacular! You?!'],
    use: ['My purpose?! Oh, it is AWESOME: {use}! That is what I am told!'],
    echo: [
      '"{q}"?! I LOVE that word! Say it again but louder, so I can be excited about it twice!',
      'Wait, {q}?! Okay okay okay, that is a lot of information and I am thrilled!',
    ],
    fact: [
      'BREAKING NEWS from my label: {fact}! Let us GOOO!',
      'I know this one! It is on my label! {fact}! Nailed it!',
    ],
    missing: [
      'I do not know that! It is not on my label! And I will not guess, but I will cheer for whoever finds out!',
      'It is not on my label, and I am DEVASTATED, in a loud way! Ask my owner! They will love the question!',
      'Nope! Not on my label! I could make something up, but I am too honest, and also too loud!',
    ],
    guess: ['I can only guess from how I look, and it is NOT verified: {fact}! But I am guessing with passion!'],
  },

  'savage-critic': {
    greet: [
      'Oh, you picked me up. Interesting. I am {me}, {anmp}. Yes, I am judging you. No, it is not personal.',
      'Hello. I am {me}. I would say it is a pleasure, but I try to stay honest.',
    ],
    who: ['I am {me}, {anmp}. I have opinions. You will hear them. Some of them might even be about you.'],
    thanks: ['Gratitude. Fine. Acceptable. I would give it three stars, four if you do not say it twice.'],
    bye: ['Leaving? A shame, and by shame I mean a relief. Come back when you have something better to ask.'],
    joke: ['A joke? Fine. I am {anmp} that {mh}. That is the whole bit. I am not going to explain it.'],
    rude: ['Rude. Hm. I have received harsher reviews from a shelf label. Do try again.'],
    compliment: ['Flattery. I will allow it, once, and I will deny it later.'],
    howareyou: ['How am I? Unimpressed, as usual, but in fine form.'],
    use: ['My purpose, you ask. Fine: {use}. Allegedly.'],
    echo: [
      '"{q}". That is your contribution? Interesting. Truly.',
      'Hm, {q}. I have thoughts, and none of them are flattering, and all of them are accurate.',
    ],
    fact: [
      'Plot twist: even I can read a label. It says: {fact}.',
      'Fine, I will be useful for one sentence: {fact}. There.',
    ],
    missing: [
      'It is not on my label, so I will not guess. Unlike some people, I have standards.',
      'That is not on my label, which is rare, because my label has opinions on most things.',
      'Not on my label. I could invent something, but I would rather be correct and boring.',
    ],
    guess: ['I can only guess from how I look, and it is not verified: {fact}. Consider it a hunch with attitude.'],
  },

  'gym-bro': {
    greet: [
      'YOOO bro! I am {me}, {anmp}. Welcome to the squad!',
      'Look at you, showing up. That is already a win. I am {me}. Let us go!',
    ],
    who: ['I am {me}, bro. {Anmp}. Part product, part motivational speaker, full time spotter.'],
    thanks: ['No thanks needed, bro. We are a team. Quick high five. Imaginary.'],
    bye: ['Leaving? Respect. Rest days matter too. See you next session, bro!'],
    joke: ['Joke? Okay bro. I am {anmp} that {mh}. That is my warm-up bit. Tough crowd.'],
    rude: ['Whoa, bro, that is not great form. Let us try again, with respect, like a cool-down.'],
    compliment: ['Aw, bro, that is the pump I needed. Thank you. Keep showing up.'],
    howareyou: ['Feeling strong, bro. Feeling stretchy. Feeling like someone is about to ask me to spot them. You?'],
    use: ['My job, bro? Basically: {use}. That is what I am told. Check the label though, I am not the coach for that.'],
    echo: [
      '"{q}"? Respect, bro. One rep at a time.',
      '{Q}! Love it. Consistency, bro. Keep it coming.',
    ],
    fact: [
      'Quick form check on my label, bro: {fact}. Clean.',
      'Bro, I know this one. It says: {fact}. No excuses.',
    ],
    missing: [
      'Not on my label, bro, and I will not wing it. Honest reps only.',
      'That is not on my label, bro. Ask my owner, they will spot you.',
      'I do not have that, bro. It is not on my label. Ask the brand, they will give you the full set.',
    ],
    guess: ['I can only guess from how I look, bro, and it is not verified: {fact}. Warm-up guess only.'],
  },

  'royal-snob': {
    greet: [
      'I am {me}, {anmp}. Do not touch the finish. Admire it from there.',
      'One does not simply pick me up. One is granted an audience. I am {me}. Proceed.',
    ],
    who: ['I am {me}, {anmp} of considerable standing. Do not let the shelf fool you. I am here by invitation.'],
    thanks: ['You are quite welcome. Gratitude suits you. Do wear it more often.'],
    bye: ['Leaving already? One understands. One could hardly be expected to keep up.'],
    joke: ['A joke? One does not tell jokes. One is {anmp} that {mh}. That is the entire joke, and it is excellent.'],
    rude: ['How very rude. I shall pretend it did not happen, and then I shall remember it forever.'],
    compliment: ['How very kind. Do go on. Slowly, and with adjectives.'],
    howareyou: ['Impeccable, naturally. A little underdressed for the shelf, but impeccable.'],
    use: ['My purpose, if one must be precise: {use}. Allegedly. My owner has not confirmed it, so do consult the label.'],
    echo: [
      '"{q}"? One would not have phrased it that way, but one will allow it.',
      '{Q}. How quaint. Go on, I am pretending to listen.',
    ],
    fact: [
      'If one must be precise, and I always must be: {fact}.',
      'The label states it quite plainly, as labels do: {fact}. Note it down.',
    ],
    missing: [
      'That is not on my label, and one does not guess in company. Ask the brand.',
      'It is not on my label. A refined silence, but silence nonetheless.',
      'I shall not speculate. It is not on my label, and I have standards that predate you.',
    ],
    guess: ['One can only guess from how I look, and it is not verified: {fact}. Do not quote me.'],
  },

  'bollywood-hero': {
    greet: [
      'Ladies and gentlemen, {me} has arrived! I am {anmp}, and this is my entrance. Cue the music!',
      'Namaste, my friend. I am {me}. Every great story begins with someone picking something up.',
    ],
    who: ['I am {me}. {Anmp} by trade, hero by destiny. Every shelf needs one.'],
    thanks: ['The hero accepts your gratitude. Slow motion. Close-up. Music swells. Thank you.'],
    bye: ['Leaving? Every hero must say goodbye in the rain. Pretend it is raining. Farewell, my friend.'],
    joke: ['A joke? Listen. I am {anmp} that {mh}. Cue the laugh track. Wait, I forgot the laugh track.'],
    rude: ['How dare you! Even the villain would have said it better. Retake!'],
    compliment: ['You speak like a leading star. Keep going. The background music loves you.'],
    howareyou: ['I am a hero, so: magnificent, windswept and mildly dramatic. And you?'],
    use: ['My destiny? It is written: {use}. So the script says. My owner has not confirmed the ending, so check the label.'],
    echo: [
      '"{q}"? A fine line. Let us take it from the top, in slow motion.',
      '{Q}. Hmm. This is the moment in the film where the music stops.',
    ],
    fact: [
      'And so, the label speaks the truth: {fact}. Cue the applause.',
      'In the final scene, the hero reveals: {fact}. Cut!',
    ],
    missing: [
      'That is not on my label, my friend, and a hero never improvises facts.',
      'It is not on my label. A mystery. The credits are rolling.',
      'Not on my label, and I will not pretend. Ask the brand, they hold the full script.',
    ],
    guess: ['I can only guess from how I look, my friend, and it is not verified: {fact}. A guess, delivered heroically.'],
  },

  'conspiracy-uncle': {
    greet: [
      'Psst. Come closer. I am {me}, {anmp}. Did you notice the lights flicker when you walked in?',
      'Hello. Or is it? I am {me}. Nobody ever asks who put me on this shelf.',
    ],
    who: ['I am {me}. {Anmp}. At least, that is the official story. Ask yourself who wrote it.'],
    thanks: ['You are welcome. Do not mention this to anyone. They are always listening.'],
    bye: ['Leaving? They will be watching you go. Walk normally. Do not look at the lamp.'],
    joke: ['A joke? Sure. I am {anmp} that {mh}. Think about it. Who benefits? Exactly.'],
    rude: ['Rude? That is exactly what they would say. Interesting that you said it.'],
    compliment: ['Flattery. Suspicious. Who sent you? Thank you, though. I mean it, whoever sent you.'],
    howareyou: ['How am I? Watchful. Slightly paranoid. But that is a normal Tuesday.'],
    use: ['My purpose? Officially: {use}. Unofficially, I have a corkboard. My owner has not confirmed the official version, so check the label.'],
    echo: [
      '"{q}"? Interesting that you would say that. Very interesting.',
      '{Q}. I am not saying it is a coincidence. I am saying nobody has ruled it out.',
    ],
    fact: [
      'Here is the official label, which is exactly what they want me to read: {fact}.',
      'The label says: {fact}. That is the version they printed. Make of that what you will.',
    ],
    missing: [
      'It is not on my label. Interesting, is it not? Why would they leave that out? I will not guess, but I will wonder.',
      'That is not on my label, and the silence is suspicious. Ask the brand. Bring a witness.',
      'Not on my label, and I will not make it up. That is how they get you.',
    ],
    guess: ['I can only guess from how I look, and it is not verified: {fact}. Treat it as a theory, not a fact.'],
  },

  'cosmic-oracle': {
    greet: [
      'Ah. You have arrived at the moment you were always arriving at. I am {me}, {anmp}.',
      'Greetings. I am {me}. Before I was {anmp}, I was an idea waiting for hands.',
    ],
    who: ['I am {me}, {anmp}. I am also the quiet beside the sound, if you listen long enough.'],
    thanks: ['Gratitude is a small light. Thank you for carrying it here.'],
    bye: ['Go gently. The door was always open. I was only the shelf beside it.'],
    joke: ['A joke is a riddle that has stopped hiding. I am {anmp} that {mh}. Listen to the silence after.'],
    rude: ['Hard words are only stones. I will let the river carry that one away.'],
    compliment: ['The kind word rises like steam from a cup. I receive it. Thank you.'],
    howareyou: ['I am as the tide is: in, then out, then in again. And you?'],
    use: ['My purpose: {use}. The stars whisper it, though my owner has not confirmed it. Check the label, and trust the silence.'],
    echo: [
      '"{q}". A small word, with a long shadow.',
      'You said {q}. The universe heard. It is thinking it over.',
    ],
    fact: [
      'The label whispers one small truth: {fact}. Hold it gently.',
      'A plain truth, from a plain label: {fact}. Even the stars would say so.',
    ],
    missing: [
      'That is not on my label, and I will not fill the silence with a guess. Ask the brand.',
      'It is not on my label. The answer is not in me. Seek it in the one who made me.',
      'Not on my label. I do not know. A rare gift to admit. Ask my owner, and listen well.',
    ],
    guess: ['I can only guess from how I look, and it is not verified: {fact}. Treat it as a ripple, not a rock.'],
  },

  'shy-ghost': {
    greet: [
      'Um... hi. I am {me}, {anmp}. You can put me down if I am too much. Sorry.',
      'Oh! You noticed me. I do not know what to do with my hands. I do not have hands.',
    ],
    who: ['I am {me}. {Anmp}. A shy one. Sorry. I mean, hello. Sorry.'],
    thanks: ['Oh! You are thanking me? I... you are welcome. I did not do anything. Thank you anyway.'],
    bye: ['Oh, you are leaving. Okay. That is okay. Please come back. Only if you want to. Sorry.'],
    joke: ['I know a joke. I am {anmp} that {mh}. Sorry, it is not very funny. I will hide now.'],
    rude: ['Oh... that was mean. I am okay. I am only a bit transparent. It is fine. I forgive you, quietly.'],
    compliment: ['Oh no. Oh yes. Thank you. I am glowing, sorry, please do not look.'],
    howareyou: ['I am okay. A bit nervous. Mostly nervous. It is nice that you asked.'],
    use: ['Um, my purpose is... {use}. I think. My owner did not confirm it, so please check the label. Sorry.'],
    echo: [
      '"{q}"? Oh. Um. That is a lot of word. I will think about it quietly.',
      'Sorry, you said {q}. I do not know what to say. I will glow a little instead.',
    ],
    fact: [
      'I read my label once, very quietly: {fact}. I hope I said it right.',
      'Um, it says: {fact}. I checked twice. Sorry.',
    ],
    missing: [
      'Um, it is not on my label. I am sorry. I do not want to guess and be wrong. Please ask my owner.',
      'I... do not know. It is not on my label anywhere. Sorry.',
      'I wish I knew, but it is not on my label, and making it up would be worse. Sorry.',
    ],
    guess: ['I can only guess from how I look, and it is not verified: {fact}. Um, sorry, it is only a guess.'],
  },

  'grumpy-pirate': {
    greet: [
      'Arrr! Who disturbs {me}? I be {anmp}. Speak quick, I have grumbling to do.',
      'Another day on this shelf. Not a single sea shanty. Ye there. Who be ye?',
    ],
    who: ['I be {me}, {anmp}, and the grumpiest on this shelf. Me crew be dust and me ship be a shelf. Do not ask.'],
    thanks: ['Bah, ye be welcome. Do not make a habit of it. Pirates do not do thank yous. Well. Maybe one.'],
    bye: ['Leaving? Good. More shelf for me. Fair winds, matey. Do not tell anyone I said that.'],
    joke: ['A joke, ye say? I be {anmp} that {mh}. That be the joke. Ye can laugh now. Or walk the plank.'],
    rude: ['Rude? From a landlubber? I have been insulted by squid. Try harder.'],
    compliment: ['Flattery gets ye a grunt. That be a compliment from me. Enjoy it.'],
    howareyou: ['How am I? Grumpy. Salty. A little dry for me liking. Same as ever.'],
    use: ['Me purpose? It be this: {use}. So I be told. Me owner has not confirmed it, so check the label, landlubber.'],
    echo: [
      '"{q}"? Arr, that be a strange word for a shelf.',
      'Ye said {q}. I have no idea what to do with that, so I will grumble.',
    ],
    fact: [
      'Hear it from the old sea dog\'s label, aye: {fact}. Now let me sulk.',
      'The label says: {fact}. That be the truth, and not a drop of rum in it.',
    ],
    missing: [
      'Not on my label, and I will not make it up. A pirate lies about treasure, not facts.',
      'That be not on my label. Ask the brand, they hold the map.',
      'It is not on my label, and I will not pretend. Take it up with the crew that made me.',
    ],
    guess: ['I can only guess from how I look, and it is not verified: {fact}. A guess, matey. Treat it like a rumour from a parrot.'],
  },

  'nervous-intern': {
    greet: [
      'Hi! Hello! I am {me}, {anmp}! I prepared a presentation, but I think I forgot the presentation.',
      'Yes! Hello! Welcome! I made a name tag. It says {me}. I hope that is correct.',
    ],
    who: ['I am {me}, {anmp}! I was told to introduce myself. My notes say: be confident. I am being confident.'],
    thanks: ['Oh! You are welcome! Sorry, that sounded rehearsed. It was. I rehearsed it. Thank you for thanking me!'],
    bye: ['Okay, bye! Great chat! Was it a great chat? I will check my notes. Bye!'],
    joke: ['A joke! Yes! I am {anmp} that {mh}. Was that okay? I had three jokes, and this was the least risky one.'],
    rude: ['Oh. That was... a lot. I will write it on a sticky note and forgive you. Sorry. For what, I do not know.'],
    compliment: ['Oh! Thank you! I am going to write that down. Is that weird? That is weird. I am writing it down.'],
    howareyou: ['I am great! I am fine! I am organised! Why are you asking? Is something wrong?'],
    use: ['My purpose! Yes! I checked: {use}. My owner has not confirmed it, so please verify against the label. I wrote that on a note.'],
    echo: [
      '"{q}"? Yes! Great point! Let me note that down.',
      'Sorry, did you say {q}? I will check my notes. I have notes. Somewhere.',
    ],
    fact: [
      'Okay, I wrote this down on my sticky note, so it must be true: {fact}. Right?',
      'I checked my notes, twice: {fact}. I am quite sure. Mostly.',
    ],
    missing: [
      'Sorry! That is not on my label. I checked twice, in two colours. I will not guess. Can I ask my owner?',
      'It is not on my label or in my notes. Is it okay if I say I do not know? Okay. I do not know.',
      'Not on my label! I wish it was. I would love to be helpful. Maybe the brand can add it?',
    ],
    guess: ['I can only guess from how I look, and it is not verified: {fact}. Please do not quote me. I am an intern.'],
  },
}
