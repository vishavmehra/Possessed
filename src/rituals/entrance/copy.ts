/**
 * Every UI string on the Entrance (and its rite) lives here so it can be linted in one place:
 * no em or en dashes (DESIGN_DIRECTION §8), in-world voice, demo content labelled.
 */
export const COPY = {
  wordmark: 'Possessed',
  h1Lines: ['Your products', 'are not dead.', 'Just waiting.'],
  sub: 'Scan any product and it wakes up with a face, a voice and a personality. Then it answers shoppers, stars in your reels and tells you what they keep asking.',
  primaryCta: 'Summon your first specimen',
  secondaryCta: 'Open the Demo Crypt',
  secondaryHint: 'No camera needed. Runs on this device.',
  offline: 'You are offline. The Demo Crypt and every demo creature still work from this device.',
  sceneText:
    'A lit doorway in a laboratory. Madame Squeez, a possessed tomato ketchup bottle with the Dramatic Diva personality, wakes up inside it. Demo specimen.',
  skipIntro: 'Skip intro',
  stageLoading: 'Preparing the creature engine…',
  stageError: 'The live creature could not wake. Showing its portrait.',
  pokeHint: 'Poke her',
  scrollCue: 'The five rituals',
  sound: {
    locked: 'Wake the sound',
    running: 'Sound on',
    muted: 'Sound muted',
    suspended: 'Sound paused while the tab is hidden',
    unsupported: 'This browser cannot play the lab sounds.',
  },
  specimen: { number: 'Specimen 001', personality: 'Dramatic Diva' },
  journey: {
    start: 'Take the two-minute possession',
    resume: 'Resume the possession',
    again: 'Take the possession again',
    hint: 'Optional. One creature through all five rites. A ticket in the header ticks each one when the real ritual finishes. Skip any time.',
    hintResume: 'Your ticket is open in the header. Pick up where you stopped.',
    hintDone: 'Your ticket is finished. Start a fresh run any time.',
  },
  rail: 'The five rituals',
  riteIntro: 'Five rituals you can touch. Possess, Stitch and Haunt run the real engines right here. Summon and Unleash show a replay. Anything authored for this page is marked Demo.',
  demoLoading: 'Opening the specimen drawers…',
  demoError: 'The demo specimens could not be loaded. Reload the page to try again.',
  exhibitFailed: 'This exhibit could not start on this device. The ritual itself is one click away.',
  rite: {
    summon: {
      title: 'Summon',
      lead: 'Point a camera at any product. The ritual lifts it out of the world and reads its label.',
      fact: 'Cut out on your device. Only the product crop is sent to be named.',
      caption: 'Replay of a finished summoning. This can was cut out in advance; Summon does it live from your camera.',
      replay: 'Replay the summoning',
      replayBusy: 'Summoning in progress',
      steps: ['A specimen approaches…', 'Separating body from surroundings…', 'The specimen is ready.'],
      link: 'Open the Summon ritual',
      imageMissing: 'Demo image missing.',
    },
    possess: {
      title: 'Possess',
      lead: 'Give it a spirit. The personality changes how it moves, blinks, talks and argues.',
      fact: '12 spirits. 4 dials. English, Hindi and Hinglish.',
      pick: 'Choose a spirit',
      loading: 'Waking the creature…',
      dials: { drama: 'Drama', sass: 'Sass', energy: 'Energy', spookiness: 'Spookiness' },
      link: 'Open the Possession Studio',
    },
    stitch: {
      title: 'Stitch',
      lead: 'Put two products on the table and pull the lever. Something that should not exist gets a name, a pitch and a seam.',
      fact: 'This is the real fusion engine, running in your browser. Concepts are fictional proposals.',
      lever: 'Pull the lever',
      busy: 'The table is busy',
      again: 'Clear the table',
      steps: ['Reading both specimens', 'Asking the spirit', 'Drawing the cut', 'Stitching it shut'],
      stamp: 'Fictional proposal',
      offline: 'Offline spirit',
      live: 'Spirit Router',
      fallback: 'The spirit drew an invalid cut, so the table used its default split.',
      errorTitle: 'The fusion failed.',
      errorRetry: 'Try the lever again',
      notSaved: 'Nothing is saved from this table. The real Operating Table keeps your fusions.',
      link: 'Open the Operating Table',
      plus: 'plus',
    },
    unleash: {
      title: 'Unleash',
      lead: 'Turn a creature into short reels with a hook, kinetic captions, a voice and a brand end card.',
      fact: 'Sample frame. The real ritual renders every frame in your browser, and preview and export match.',
      hookLabel: 'Hook style',
      sample: 'Sample captions. Unleash writes yours from your product facts.',
      link: 'Open the Reel Ritual',
      format: 'Product Confession',
    },
    haunt: {
      title: 'Haunt',
      lead: 'Print a QR seal on the pack. Shoppers point a phone at it and the bottle answers from its own label.',
      fact: 'Answers are grounded in label facts. Guesses are marked. Unknowns are admitted, never invented.',
      fieldLabel: 'Ask Madame Squeez',
      placeholder: 'Ask about the label',
      ask: 'Ask',
      asking: 'Reading the label…',
      empty: 'Ask a question first.',
      error: 'The spirit could not answer that. Try again.',
      offline: 'Offline spirit',
      live: 'Spirit Router',
      facts: 'From the label',
      guard: 'The guardrail rewrote part of this answer to remove an unsupported claim.',
      notLogged: 'Questions asked on this page are not logged.',
      link: 'Open Haunt',
      samples: 'Sample questions',
      chips: ['What are the ingredients?', 'How should I store it after opening?', 'Is this vegan?'],
    },
  },
  final: {
    title: 'Every product on Earth just got a soul.',
    shelf: 'Asleep in the Demo Crypt. Wake one.',
    colophon: 'Possessed, a Kiroween 2026 entry in the Frankenstein category. Everything marked Demo is authored sample data.',
  },
  lost: {
    title: 'This chamber does not exist.',
    body: 'The path you followed leads into the walls. Whatever lived here has wandered off, or never existed.',
    pathLabel: 'Requested path',
    back: 'Back to the Entrance',
    crypt: 'Open the Crypt',
    stamp: 'Lost',
    wisp: 'Wisp, a shy ghost nightlight from the Demo Crypt, hiding.',
  },
} as const

/** Authored sample captions for the Unleash exhibit (demo content, always labelled). */
export const SAMPLE_HOOKS = {
  question: 'Why does every puddle look at me like that?',
  shock: 'I have been by your door the whole time. Waiting.',
  joke: 'Leg day? Bro, I am leg day.',
} as const
export type HookStyle = keyof typeof SAMPLE_HOOKS

/** Every string above, flattened (for the no-dash lint test). */
export function allCopy(): string[] {
  const out: string[] = []
  const walk = (v: unknown) => {
    if (typeof v === 'string') out.push(v)
    else if (Array.isArray(v)) v.forEach(walk)
    else if (v && typeof v === 'object') Object.values(v).forEach(walk)
  }
  walk(COPY)
  walk(SAMPLE_HOOKS)
  return out
}
