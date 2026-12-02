/**
 * The three reels on the Entrance. Each is a REAL file: Unleash exported it (720 x 1280, H.264 + AAC, 30 fps) from Demo
 * Crypt creatures in a browser, then it was re-encoded smaller for this page. Nothing here is a mock-up.
 * entrance.test.ts reads the files back and checks every number in this table against them.
 */
export interface EntranceReel {
  id: string
  /** the Unleash format card it came from */
  format: 'Roast Battle' | 'Product Confession'
  /** card title (paper tag) */
  title: string
  /** one line for screen readers: who is on screen */
  scene: string
  /** the hook caption that opens the reel, word for word */
  hook: string
  src: string
  poster: string
  /** seconds, as the container reports it */
  seconds: number
  bytes: number
  /** demo creature ids that appear in it (guarded by the test) */
  creatureIds: readonly string[]
}

export const REEL_SIZE = { w: 720, h: 1280, fps: 30 } as const

export const REELS: readonly EntranceReel[] = [
  {
    id: 'roast-battle',
    format: 'Roast Battle',
    title: 'Grandpa Brewster roasts Madame Squeez',
    scene: 'A yellow coffee mug with a sleepy face and a red ketchup bottle with an angry tomato face trade insults on a stage.',
    hook: 'I’m not saying Madame Squeez is boring, but even the barcode yawned.',
    src: '/assets/demo/reels/roast-battle.mp4',
    poster: '/assets/demo/reels/roast-battle.png',
    seconds: 22.61,
    bytes: 1_357_343,
    creatureIds: ['demo_creature_grandpa-mug', 'demo_creature_sauce-boss'],
  },
  {
    id: 'confession-sneaker',
    format: 'Product Confession',
    title: 'Deadlift Dave has something to confess',
    scene: 'A black and green high-top sneaker with two small eyes whispers a confession under a spotlight.',
    hook: 'I have been hiding something from you for a very long time.',
    src: '/assets/demo/reels/confession-sneaker.mp4',
    poster: '/assets/demo/reels/confession-sneaker.png',
    seconds: 22.61,
    bytes: 1_357_375,
    creatureIds: ['demo_creature_gravehopper-sneaker'],
  },
  {
    id: 'confession-lamp',
    format: 'Product Confession',
    title: 'Wisp the nightlight gets nervous',
    scene: 'A green glass nightlight with a cream shade and a worried face speaks under a spotlight.',
    hook: 'Want to hear what a Dimly Nightlight No. 7 really thinks about you?',
    src: '/assets/demo/reels/confession-lamp.mp4',
    poster: '/assets/demo/reels/confession-lamp.png',
    seconds: 22.61,
    bytes: 1_288_098,
    creatureIds: ['demo_creature_dimly-lamp'],
  },
]

/** m:ss for a duration in seconds (rounded to the nearest second). */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** "1.3 MB" (decimal megabytes, one digit) for a byte count. */
export function megabytes(bytes: number): string {
  return `${(bytes / 1_000_000).toFixed(1)} MB`
}
