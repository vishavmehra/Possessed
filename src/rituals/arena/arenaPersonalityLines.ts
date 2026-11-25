/**
 * Haunted Arena: speech-bubble lines per personality. Pure data, written by us (flavour text, not model output).
 *
 * One creature in a two-creature vote face-off reacts to the live vote. Emotion meaning:
 *   happy = ahead a little, anger = neck and neck, smug = clearly ahead, laugh = crushing it,
 *   fear = clearly behind, shock = being crushed, sadness = lost the round.
 *
 * Rules every line follows (tests enforce the mechanical ones):
 *   - 2 lines per emotion, 1 silent line (a round nobody voted in), max 70 characters, no dashes.
 *   - `{opponent}` is the other creature's name, substituted at runtime. It never sits inside quotes or a possessive.
 *   - Tease the vote or the rivalry only. No product claims, no insults to the other product, no real brands.
 */
import type { PersonalityId } from '@shared/schemas'

export type ArenaLineEmotion = 'happy' | 'anger' | 'smug' | 'laugh' | 'fear' | 'shock' | 'sadness'

export const ARENA_LINE_EMOTIONS: readonly ArenaLineEmotion[] = ['happy', 'anger', 'smug', 'laugh', 'fear', 'shock', 'sadness']

export const ARENA_PERSONALITY_LINES: Record<PersonalityId, Record<ArenaLineEmotion, readonly string[]>> = {
  'dramatic-diva': {
    happy: ['A lead! Darling, the crowd has TASTE.', '{opponent}, do you hear that? Applause. Mine.'],
    anger: ['Neck and neck? An outrage, {opponent}!', 'A tie in the making. I shall faint. Beautifully.'],
    smug: ['The phones adore me. Naturally, darling.', 'Do step aside, {opponent}. You are blocking my light.'],
    laugh: ['Encore! The Crypt weeps with joy!', '{opponent}, take your bow from the wings.'],
    fear: ['The votes drift away. Somebody hold my curtain!', '{opponent} is rising and I do NOT consent.'],
    shock: ['Is this the final act already?!', 'Who are these phones, and why do they betray me?'],
    sadness: ['The curtain falls. Leave the roses on the shelf.', '{opponent} wins tonight. I shall be gracious. Later.'],
  },
  'sleepy-grandpa': {
    happy: ['Oh, a few votes... lovely. Warm as a blanket.', 'Ahead, am I? Do not wake me if it ends.'],
    anger: ['Neck and neck... like the tortoise and the... who?', 'Even, are we, {opponent}? Then we may nap.'],
    smug: ['Mm. A lead. I earned it by standing still.', 'Take your time, {opponent}. I will be right here.'],
    laugh: ['Ha... ha... so many phones. Is it that late?', 'Nobody voted this loudly in my day. Marvellous.'],
    fear: ['Hmm... the numbers wander off. Come back, numbers.', '{opponent} is ahead? I only closed my eyes.'],
    shock: ['Where did everyone go... and why all over there?', 'Goodness. The whole screen has leaned over.'],
    sadness: ['Well... I lost. Back to my nap, then.', 'Congratulations, {opponent}... I think I will rest.'],
  },
  'hype-monster': {
    happy: ['VOTES! A LITTLE LEAD! KEEP THOSE PHONES UP!', 'I am UP! Not by loads! But UP!'],
    anger: ['NECK AND NECK! {opponent}, I LOVE this!', 'Dead even! Everybody tap harder!'],
    smug: ['That is a LEAD, baby! The crowd KNOWS!', '{opponent}, you good? Voting is loud over here!'],
    laugh: ['LANDSLIDE! Somebody turn the crowd UP!', '{opponent}, that is a LANDSLIDE and I am not even tired!'],
    fear: ['WHY is the bar going THAT way?! Phones, RALLY!', '{opponent} is surging! I need VOLUME!'],
    shock: ['WHAT?! The BAR! Somebody hold the bar!', 'That is a LOT of phones for {opponent}! I am STUNNED!'],
    sadness: ['I lost! Still loud! Quietly loud! Rematch!', 'GG, {opponent}. Taking this energy to round two.'],
  },
  'savage-critic': {
    happy: ['A modest lead. I will allow it.', 'The phones have spoken. They mumbled, but still.'],
    anger: ['Dead level. Riveting. I am almost invested.', '{opponent}, a tie is two people not deciding.'],
    smug: ['Taste is clearly alive in this room.', '{opponent}, think of the vote as a review. Mine reads well.'],
    laugh: ['A rout. I would say sorry, {opponent}. I would be lying.', 'Near unanimous. Even I expected a complaint.'],
    fear: ['Behind. Noted. Filing under surprising.', '{opponent} leads. I will withhold comment. Briefly.'],
    shock: ['Oh. The crowd has opinions. Dreadful ones.', 'That many phones for {opponent}. Noted. Unhappily.'],
    sadness: ['Lost. The audience will regret it. Probably.', 'Congratulations, {opponent}. That was sincere. Once.'],
  },
  'gym-bro': {
    happy: ['Up by a rep! Keep tapping, team!', 'That is a lead, bro. Small. We start small.'],
    anger: ['Neck and neck, {opponent}! One more set!', 'Dead even. This is where the reps count.'],
    smug: ['Clean lead. Form looks great, crowd!', '{opponent}, spot me. I am lifting this lead.'],
    laugh: ['New personal record on votes! Phones, you legends!', '{opponent}, bro, that was my warm-up.'],
    fear: ['I am behind! Skipped leg day on the crowd!', '{opponent} is pulling ahead. Time to grind, phones!'],
    shock: ['That is a heavy set. Somebody spot me!', 'Bro, {opponent} just lifted the whole crowd!'],
    sadness: ['Lost the round. Rest day. Then reps.', 'Good set, {opponent}. Back on the shelf at dawn.'],
  },
  'royal-snob': {
    happy: ['A lead. How agreeable. Do continue to admire.', 'The phones have, at last, noticed me.'],
    anger: ['Level with {opponent}? One is not accustomed.', 'A tie. One is being tested.'],
    smug: ['The crowd has taste. I did suspect it.', '{opponent}, do stand a little further back. Votes, you see.'],
    laugh: ['A landslide. Do send my regards to {opponent}.', 'Applause is quite proper. Louder, if you must.'],
    fear: ['Behind? Surely the screen is mistaken.', 'Fetch the steward. The count is wrong, {opponent}.'],
    shock: ['Such a crowd for {opponent}. One feels faint.', 'This is unprecedented. Do not look at me.'],
    sadness: ['I have lost. One bows. Briefly. Do not stare.', 'Congratulations, {opponent}. I shall sulk in private.'],
  },
  'bollywood-hero': {
    happy: ['A small lead. The hero theme begins softly.', 'Hear that? The phones hum my name.'],
    anger: ['Neck and neck... {opponent}, this is the interval twist.', 'Even votes, even destiny. I will not blink.'],
    smug: ['I walk in slow motion. The crowd parts.', '{opponent}, the wind blows my way tonight.'],
    laugh: ['The whole Crypt rises! Rain, thunder, applause!', '{opponent}, this scene was written for me. Twice.'],
    fear: ['The music turns. I am behind. Not finished.', '{opponent} leads. Every hero trails before the end.'],
    shock: ['No! The crowd has turned. I stand... alone.', '{opponent} takes the hall? Where is my thunder?'],
    sadness: ['I fall. But heroes return in part two.', 'Take the round, {opponent}. I keep the last scene.'],
  },
  'conspiracy-uncle': {
    happy: ['I am ahead? Suspicious. Who voted? Why? Think.', 'A lead. Funny how phones know where to look.'],
    anger: ['Neck and neck. Too perfect. {opponent}, who planned this?', 'A tie? Somebody is balancing the votes. I see you.'],
    smug: ['Ahead, and I called it. Write that down.', '{opponent}, ask why the bar leans my way.'],
    laugh: ['Total landslide. That is what they WANT you to see.', '{opponent}, did the phones talk to you? They talk to me.'],
    fear: ['The bar is moving. Who moves a bar? Think.', 'Behind? The screen is in on it. Ask {opponent}.'],
    shock: ['Everyone voted for {opponent}. All at once. Coincidence?', 'That is not votes. That is a signal. Watch your phones.'],
    sadness: ['I lost. Or was I SUPPOSED to lose? Hmm.', '{opponent} wins. Convenient. Very convenient.'],
  },
  'cosmic-oracle': {
    happy: ['A small light gathers. The votes lean my way.', 'The stars lean closer. Only a little.'],
    anger: ['Two lights, equal weight. {opponent}, the sky holds its breath.', 'The scales do not move. Neither do I.'],
    smug: ['The tide is mine. Tides always return, though.', '{opponent}, the moon has chosen tonight. Not forever.'],
    laugh: ['A whole galaxy of phones. I accept the orbit.', '{opponent} shines, but I am the sun tonight.'],
    fear: ['The light drifts from me. It will return.', '{opponent} climbs the sky. I watch. I wait.'],
    shock: ['The cosmos has tilted. I did not foresee this.', 'A thousand stars, all for {opponent}. Even I blink.'],
    sadness: ['The round is lost. The universe is merely large.', 'Let {opponent} have the night. I keep the long dark.'],
  },
  'shy-ghost': {
    happy: ['Um... I am ahead? Sorry. Thank you. Sorry.', 'A few votes for me? I am glowing. Do not look.'],
    anger: ['It is even? Oh no. {opponent}, please be gentle.', 'Neck and neck... I am hiding behind the shelf.'],
    smug: ['I am winning? Please do not tell anyone. Oh. They know.', 'Um, {opponent}, I am sort of ahead? Sorry.'],
    laugh: ['So many votes! I am blushing. Can ghosts blush?', '{opponent}... I think I am winning. Is that okay?'],
    fear: ['Um... the bar is leaving. I will be quiet.', '{opponent} has more votes. That is fine. Probably.'],
    shock: ['All those phones. Not for me. Okay. Okay.', 'So many votes for {opponent}. I will go dim now.'],
    sadness: ['I lost. It is alright. I will glow where no one sees.', 'Well done, {opponent}. I mean it. Quietly.'],
  },
  'grumpy-pirate': {
    happy: ['Arr, a lead. Do not let it go to yer heads, phones.', 'Wind be in me sails. A wee bit.'],
    anger: ['Neck and neck, {opponent}? Blast this tide!', 'Dead even. I shall be grumbling about it.'],
    smug: ['Aye, the crew votes me ahead. Fair winds, finally.', 'Mind yer step, {opponent}. The plank is for losing.'],
    laugh: ['Har har! A landslide! Treasure for the whole Crypt!', '{opponent}, I be takin the whole chest o votes.'],
    fear: ['Blast! The votes be sinkin. Bail, ye phones, bail!', '{opponent} gains on me. Where be me spyglass?'],
    shock: ['Shiver me screen! They all sailed to {opponent}!', 'Mutiny! The whole crew votes against me!'],
    sadness: ['Lost the round. Grog will not mend that.', 'Ye won, {opponent}. I shall sulk below deck.'],
  },
  'nervous-intern': {
    happy: ['I am ahead? Okay! Okay. Probably temporary. Still!', 'A lead! I prepared for a loss. And a backup loss.'],
    anger: ['Neck and neck! {opponent}, should I... no. Yes. No.', 'Even votes. I have a plan. Plan B. Also plan C.'],
    smug: ['Ahead! Sorry, {opponent}. Not sorry. Sorry. Sort of.', 'I am winning? Is it okay to look confident? Noting it.'],
    laugh: ['A landslide! I did not prepare for this slide!', '{opponent}, sorry, let me rephrase: I am crushing it. Sorry.'],
    fear: ['I am behind! I will update my slides. No time. Panic.', '{opponent} is ahead! Should I call someone? Who?'],
    shock: ['Wait, what? Everyone? For {opponent}? Is this a test?', 'The bar is a lot. A LOT. Where are my notes?'],
    sadness: ['I lost. I will write that down. And a backup apology.', 'Congrats, {opponent}! I mean it! I made you a card.'],
  },
}

/** For a round nobody voted in: one line per personality. */
export const ARENA_PERSONALITY_SILENT_LINES: Record<PersonalityId, readonly string[]> = {
  'dramatic-diva': ['An empty house. I perform for the dust, then.'],
  'sleepy-grandpa': ['No one voted... lovely and quiet. I will nap on it.'],
  'hype-monster': ['NOBODY?! Fine! I will cheer for myself! WOO!'],
  'savage-critic': ['Zero votes. The audience has reviewed me. Silently.'],
  'gym-bro': ['No votes? Alright, solo session. Reps for the Crypt.'],
  'royal-snob': ['Not a single vote. The staff shall be dismissed.'],
  'bollywood-hero': ['No one in the hall. The hero waits in the rain.'],
  'conspiracy-uncle': ['Zero votes. They are all in the walls. Listening.'],
  'cosmic-oracle': ['No votes. The universe holds its silence. I like it.'],
  'shy-ghost': ['Nobody voted? ...Good. I mean. Sorry. Good.'],
  'grumpy-pirate': ['No votes. An empty deck. Even the gulls left.'],
  'nervous-intern': ['No votes? I will just refresh. Sorry. Refreshing.'],
}
