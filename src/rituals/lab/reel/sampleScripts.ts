/**
 * OFFLINE sample scripts for the /lab/reel sandbox. They are hand-written (NOT model output) and use two
 * fictional lab products ("Ketchup Diva" and "Volt"), so the engine can be exercised without the Spirit Router.
 * They deliberately avoid health / nutrition / price claims (CLAUDE.md §11.2).
 */
import { ReelScript, type HookStyle, type ReelFormat, type ReelScene } from '@shared/schemas'

type SceneSeed = Omit<ReelScene, 'sceneNumber'>

const HOOKS: Record<ReelFormat, Record<HookStyle, { hook: string; line: string }>> = {
  roast_battle: {
    question: { hook: 'Who is the bigger drama queen on this shelf?', line: "Who's the bigger drama queen on this shelf?" },
    shock: { hook: 'I will NOT be called a condiment by a can!', line: 'I will NOT be called a condiment by a can!' },
    joke: { hook: 'A ketchup bottle and an energy drink walk into a fridge.', line: 'An energy drink walked into my fridge. Rude.' },
  },
  fusion_birth: {
    question: { hook: 'What happens when two products share one operating table?', line: 'Two products, one table. What could go wrong?' },
    shock: { hook: 'They fused two products. It was a terrible idea.', line: 'Two products. One operating table. Zero rules.' },
    joke: { hook: 'Ketchup walks into a lab. Leaves with a personality.', line: 'Ketchup walks into a lab. Leaves with a personality.' },
  },
  product_confession: {
    question: { hook: 'Want to hear what your ketchup really thinks?', line: 'Want to hear a secret? Come closer.' },
    shock: { hook: 'Your ketchup bottle has been judging you for months.', line: 'I have been judging you. For months.' },
    joke: { hook: 'This confession was recorded in the back of the fridge.', line: 'I have a confession. It is cold in here.' },
  },
  launch_teaser: {
    question: { hook: 'What if your packaging could talk back?', line: 'What if the packaging could talk back?' },
    shock: { hook: 'Something is awake inside your fridge.', line: 'Something is awake inside the fridge.' },
    joke: { hook: 'Coming soon: a bottle with opinions.', line: 'Coming soon: a bottle with opinions.' },
  },
  customer_qa: {
    question: { hook: 'Is this good on eggs? The ketchup answers.', line: 'Great question! Let us talk about eggs.' },
    shock: { hook: 'A shopper asked. The bottle answered. Honestly.', line: 'A shopper asked me something. I will be honest.' },
    joke: { hook: 'Shopper questions, answered by a very dramatic bottle.', line: 'A question for me? Finally, some attention.' },
  },
}

const scenes = (format: ReelFormat, style: HookStyle): SceneSeed[] => {
  const h = HOOKS[format][style].line
  switch (format) {
    case 'roast_battle':
      return [
        { durationSeconds: 4.0, speaker: 0, visualDescription: 'Ketchup Diva squares up to Volt on a neon roast stage.', dialogue: h, emotion: 'anger', cameraDirection: 'push_in', transition: 'cut', onScreenText: 'Roast battle: round one' },
        { durationSeconds: 3.6, speaker: 1, visualDescription: 'Volt vibrates with confidence.', dialogue: 'Drama? Honey, I run on pure chaos.', emotion: 'smug', cameraDirection: 'whip', transition: 'glitch' },
        { durationSeconds: 3.4, speaker: 0, visualDescription: 'Ketchup Diva gasps theatrically.', dialogue: 'At least people want me on their fries.', emotion: 'shock', cameraDirection: 'shake', transition: 'flash' },
        { durationSeconds: 3.6, speaker: 1, visualDescription: 'Volt laughs, crowd lights flicker.', dialogue: "I'm the life of every midnight party.", emotion: 'laugh', cameraDirection: 'pan_right', transition: 'smoke' },
        { durationSeconds: 3.4, speaker: 0, visualDescription: 'Ketchup Diva leans in for the finishing blow.', dialogue: 'Then settle it. Shake it out, right here.', emotion: 'smug', cameraDirection: 'pull_out', transition: 'stitch' },
        { durationSeconds: 3.8, speaker: 1, visualDescription: 'Volt, startled, accepts the challenge.', dialogue: "Shake? I'm literally carbonated. Bring it.", emotion: 'surprise', cameraDirection: 'push_in', transition: 'cut', onScreenText: 'Who won? You decide' },
      ]
    case 'fusion_birth':
      return [
        { durationSeconds: 4.0, speaker: 0, visualDescription: 'Two products wait on the operating table.', dialogue: h, emotion: 'idle', cameraDirection: 'pan_left', transition: 'cut', onScreenText: 'Fusion birth' },
        { durationSeconds: 3.6, speaker: 1, visualDescription: 'Volt grins at the lever.', dialogue: "Pull the lever. What's the worst that could happen?", emotion: 'laugh', cameraDirection: 'static', transition: 'flash' },
        { durationSeconds: 3.6, speaker: 0, visualDescription: 'Lightning arcs between the electrodes.', dialogue: 'Oh no. Oh no no no. My cap is fusing!', emotion: 'fear', cameraDirection: 'shake', transition: 'glitch' },
        { durationSeconds: 3.6, speaker: 1, visualDescription: 'Seams stitch themselves shut.', dialogue: 'The seams are sewing themselves shut!', emotion: 'surprise', cameraDirection: 'push_in', transition: 'stitch' },
        { durationSeconds: 3.4, speaker: 0, visualDescription: 'The new creature is revealed in smoke.', dialogue: 'Behold: Ketch-Up. Ketchup with an attitude.', emotion: 'happy', cameraDirection: 'pull_out', transition: 'smoke', onScreenText: 'Ketch-Up (a fictional concept)' },
        { durationSeconds: 3.6, speaker: 1, visualDescription: 'Volt admires the result.', dialogue: 'A fictional concept for your midnight snack.', emotion: 'smug', cameraDirection: 'push_in', transition: 'flash' },
      ]
    case 'product_confession':
      return [
        { durationSeconds: 3.8, speaker: 0, visualDescription: 'A lone bulb lights Ketchup Diva in the confession booth.', dialogue: h, emotion: 'sadness', cameraDirection: 'push_in', transition: 'cut', onScreenText: 'Confession booth' },
        { durationSeconds: 3.6, speaker: 0, visualDescription: 'She whispers toward the lens.', dialogue: 'Nobody warns you how dark the fridge gets.', emotion: 'fear', cameraDirection: 'static', transition: 'smoke' },
        { durationSeconds: 3.6, speaker: 0, visualDescription: 'A sigh, a slow pull back.', dialogue: 'Everyone shakes me. Nobody asks how I feel.', emotion: 'sadness', cameraDirection: 'pull_out', transition: 'smoke' },
        { durationSeconds: 3.4, speaker: 0, visualDescription: 'Sudden anger, camera shudders.', dialogue: "And don't get me started on the lid!", emotion: 'anger', cameraDirection: 'shake', transition: 'glitch' },
        { durationSeconds: 3.4, speaker: 0, visualDescription: 'Her mood lifts.', dialogue: 'But when the fries arrive, I come alive.', emotion: 'happy', cameraDirection: 'push_in', transition: 'flash' },
        { durationSeconds: 3.2, speaker: 0, visualDescription: 'She winks.', dialogue: 'Anyway. This confession is off the record.', emotion: 'smug', cameraDirection: 'static', transition: 'smoke' },
      ]
    case 'launch_teaser':
      return [
        { durationSeconds: 3.4, speaker: 0, visualDescription: 'Beams sweep a dark stage; a silhouette stirs.', dialogue: h, emotion: 'idle', cameraDirection: 'push_in', transition: 'cut', onScreenText: 'Something awakens' },
        { durationSeconds: 3.2, speaker: 0, visualDescription: 'The shape hums and glows.', dialogue: 'It hums. It glows. It judges you.', emotion: 'fear', cameraDirection: 'shake', transition: 'flash' },
        { durationSeconds: 3.4, speaker: 0, visualDescription: 'The reveal.', dialogue: 'Meet the product that talks back.', emotion: 'surprise', cameraDirection: 'push_in', transition: 'smoke' },
        { durationSeconds: 3.4, speaker: 0, visualDescription: 'A smug close-up.', dialogue: 'Ask it anything. It answers dramatically.', emotion: 'smug', cameraDirection: 'pan_right', transition: 'glitch' },
        { durationSeconds: 3.4, speaker: 0, visualDescription: 'Pull back to the full pack.', dialogue: 'Scan the pack. Wake the ketchup.', emotion: 'happy', cameraDirection: 'pull_out', transition: 'stitch' },
        { durationSeconds: 3.4, speaker: 0, visualDescription: 'Final beat.', dialogue: 'Coming soon to a shelf near you.', emotion: 'laugh', cameraDirection: 'static', transition: 'flash' },
      ]
    case 'customer_qa':
      return [
        { durationSeconds: 3.6, speaker: 0, visualDescription: 'A shopper question appears as a speech bubble.', dialogue: h, emotion: 'surprise', cameraDirection: 'push_in', transition: 'cut', onScreenText: 'Is this good on eggs?' },
        { durationSeconds: 3.8, speaker: 0, visualDescription: 'Ketchup Diva considers.', dialogue: 'Ingredients are on the label, so check there first.', emotion: 'smug', cameraDirection: 'static', transition: 'smoke' },
        { durationSeconds: 3.8, speaker: 0, visualDescription: 'She points at the label.', dialogue: "Vegan? I won't promise what the label doesn't say.", emotion: 'happy', cameraDirection: 'pan_left', transition: 'flash' },
        { durationSeconds: 3.4, speaker: 0, visualDescription: 'A flustered rant.', dialogue: "No health advice. I'm a bottle, not a doctor.", emotion: 'anger', cameraDirection: 'shake', transition: 'glitch' },
        { durationSeconds: 3.4, speaker: 0, visualDescription: 'She laughs it off.', dialogue: 'Ask me anything else. I live for attention.', emotion: 'laugh', cameraDirection: 'push_in', transition: 'stitch' },
        { durationSeconds: 3.2, speaker: 0, visualDescription: 'Closing pose.', dialogue: 'Scan the pack and ask away.', emotion: 'smug', cameraDirection: 'pull_out', transition: 'smoke' },
      ]
  }
}

const TITLES: Record<ReelFormat, string> = {
  roast_battle: 'Ketchup vs Volt: the roast',
  fusion_birth: 'Ketch-Up is born',
  product_confession: 'The Ketchup Confession',
  launch_teaser: 'Something is awake',
  customer_qa: 'Is it good on eggs?',
}

/** A schema-valid ReelScript for the lab. Throws if the sample ever drifts out of the contract. */
export const makeSampleScript = (format: ReelFormat, hookStyle: HookStyle): ReelScript => {
  const list = scenes(format, hookStyle)
  const total = list.reduce((s, x) => s + x.durationSeconds, 0) + 2.6
  return ReelScript.parse({
    title: TITLES[format],
    format,
    hookStyle,
    targetDurationSeconds: Math.min(30, Math.max(15, Math.round(total))),
    hook: HOOKS[format][hookStyle].hook,
    scenes: list.map((s, i) => ({ ...s, sceneNumber: i + 1 })),
    caption: `${TITLES[format]} — made in the Possessed lab (offline sample, fictional products).`,
    hashtags: ['#Possessed', '#Kiroween', '#ProductsWithSouls'],
    callToAction: 'Scan the pack. Wake it up.',
    language: 'en',
  })
}

export const SAMPLE_FORMATS: { id: ReelFormat; label: string; creatures: 1 | 2 }[] = [
  { id: 'roast_battle', label: 'Roast Battle', creatures: 2 },
  { id: 'fusion_birth', label: 'Fusion Birth', creatures: 2 },
  { id: 'product_confession', label: 'Product Confession', creatures: 1 },
  { id: 'launch_teaser', label: 'Launch Teaser', creatures: 1 },
  { id: 'customer_qa', label: 'Customer Q&A', creatures: 1 },
]
