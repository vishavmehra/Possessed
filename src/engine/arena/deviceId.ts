/**
 * Phone identity for "one vote per phone per round": a random token kept in localStorage (so a reload keeps the
 * same voter). It is sent to the room, which only ever stores a salted hash (shared/arena/tally.ts). Clearing site
 * data makes a new device; that is the documented limit of this policy.
 * Local mode adds a per-tab suffix so several vote tabs in ONE browser can vote separately in a demo.
 */
import { randomId } from './links'

const KEY = 'possessed.arena.device'
let memory: string | null = null
let tab: string | null = null

function read(): string {
  try {
    const have = localStorage.getItem(KEY)
    if (have && have.length >= 16 && have.length <= 100) return have
    const fresh = randomId()
    localStorage.setItem(KEY, fresh)
    return fresh
  } catch {
    // storage blocked (private mode): stable for this page load only
    return (memory ??= randomId())
  }
}

export function getDeviceId(opts: { perTab?: boolean } = {}): string {
  const id = read()
  if (!opts.perTab) return id
  try {
    tab ??= sessionStorage.getItem(`${KEY}.tab`) ?? (() => {
      const t = randomId().slice(0, 8)
      sessionStorage.setItem(`${KEY}.tab`, t)
      return t
    })()
  } catch {
    tab ??= randomId().slice(0, 8)
  }
  return `${id}:${tab}`
}
