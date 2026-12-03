import type { SigilName } from '@/components/ui/Sigil'

/** The five rituals: the primary navigation, always in this order (docs/03 §3). */
export interface RitualNav {
  id: 'summon' | 'possess' | 'stitch' | 'unleash' | 'haunt'
  numeral: 'I' | 'II' | 'III' | 'IV' | 'V'
  label: string
  /** one-line purpose, used in tooltips and the mobile sheet */
  hint: string
  sigil: SigilName
  /** path prefix used to detect the current ritual */
  match: string
  /** rituals that act on one creature need its id */
  needsCreature: boolean
  to: (creatureId: string | null) => string
}

export const RITUALS: RitualNav[] = [
  { id: 'summon', numeral: 'I', label: 'Summon', hint: 'Bring a product into the lab', sigil: 'summon', match: '/summon', needsCreature: false, to: () => '/summon' },
  { id: 'possess', numeral: 'II', label: 'Possess', hint: 'Give it a soul and a voice', sigil: 'possess', match: '/possess', needsCreature: true, to: (id) => (id ? `/possess/${id}` : '/crypt') },
  { id: 'stitch', numeral: 'III', label: 'Stitch', hint: 'Fuse two creatures', sigil: 'stitch', match: '/stitch', needsCreature: false, to: () => '/stitch' },
  { id: 'unleash', numeral: 'IV', label: 'Unleash', hint: 'Turn it into a reel', sigil: 'unleash', match: '/unleash', needsCreature: false, to: () => '/unleash' },
  { id: 'haunt', numeral: 'V', label: 'Haunt', hint: 'Put it back on the package', sigil: 'haunt', match: '/haunt', needsCreature: true, to: (id) => (id ? `/haunt/${id}` : '/crypt') },
]

/** Supporting rooms: secondary navigation, never louder than the rituals (docs/02 §10). */
export interface RoomNav {
  id: 'crypt' | 'codex' | 'seance' | 'arena' | 'shelf' | 'whispers' | 'brand' | 'graveyard'
  label: string
  hint: string
  sigil: SigilName
  to: string
}

export const ROOMS: RoomNav[] = [
  { id: 'crypt', label: 'Crypt', hint: 'Your sleeping creatures', sigil: 'crypt', to: '/crypt' },
  { id: 'codex', label: 'Codex', hint: 'The specimen archive', sigil: 'codex', to: '/codex' },
  { id: 'seance', label: 'Séance', hint: 'Up to four creatures, one table', sigil: 'seance', to: '/seance' },
  { id: 'arena', label: 'Arena', hint: 'Roast battle: phones in the room vote', sigil: 'arena', to: '/arena' },
  { id: 'shelf', label: 'Shelf', hint: 'One shelf photo, up to four products wake together', sigil: 'specimen', to: '/shelf' },
  { id: 'whispers', label: 'Whispers', hint: 'What shoppers ask', sigil: 'whispers', to: '/whispers' },
  { id: 'brand', label: 'Brand', hint: 'Rules every creature obeys', sigil: 'brand', to: '/brand' },
  { id: 'graveyard', label: 'Graveyard', hint: 'Invented products that rest as ghosts', sigil: 'exorcise', to: '/graveyard' },
]

/** The Lab: internal style guide + engine benches. Development builds only (routes.tsx registers /lab only in DEV). */
export interface LabNav {
  id: 'lab'
  label: string
  hint: string
  sigil: SigilName
  to: string
}

/** null in production builds: the shell must not render a Lab link then. `import.meta.env.DEV` is a build-time constant. */
export const LAB_NAV: LabNav | null = import.meta.env.DEV
  ? { id: 'lab', label: 'The Lab', hint: 'Style guide and engine sandboxes', sigil: 'lab', to: '/lab' }
  : null

/** Routes rendered full-bleed with no rail/dock/HUD: the Entrance, the shopper AR link, a shared reel, the voter phone. */
export const isBareRoute = (pathname: string) =>
  pathname === '/' || /^\/h\//.test(pathname) || /^\/r\//.test(pathname) || /^\/arena\/[^/]+/.test(pathname)

const TITLES: Array<[RegExp, string]> = [
  [/^\/summon/, 'Summon'],
  [/^\/possess/, 'Possession Studio'],
  [/^\/stitch/, 'Operating Table'],
  [/^\/unleash/, 'Reel Ritual'],
  [/^\/haunt/, 'Haunt'],
  [/^\/h\//, 'Haunted packaging'],
  [/^\/crypt/, 'The Crypt'],
  [/^\/codex/, 'Creature Codex'],
  [/^\/seance/, 'Séance Room'],
  [/^\/shelf/, 'Shelf Séance'],
  [/^\/whispers/, 'Whispers'],
  [/^\/brand/, 'Brand Possession'],
  [/^\/arena/, 'Haunted Arena'],
  [/^\/graveyard/, 'The Graveyard'],
  [/^\/judge/, 'Judge sign-in'],
  ...(LAB_NAV ? [[/^\/lab/, LAB_NAV.label] as [RegExp, string]] : []),
]

/** Default document title per route; screens may refine it after mount. */
export function titleFor(pathname: string): string {
  const hit = TITLES.find(([re]) => re.test(pathname))
  return hit ? `${hit[1]} · Possessed` : 'Possessed · Every product on Earth just got a soul'
}

export const currentRitual = (pathname: string) => RITUALS.find((r) => pathname.startsWith(r.match)) ?? null
export const currentRoom = (pathname: string) => ROOMS.find((r) => pathname.startsWith(r.to)) ?? null
