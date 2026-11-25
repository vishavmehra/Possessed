/**
 * Self-calibration of the speaking-pace model per concrete voice.
 * Many Web Speech voices (notably Chrome's network "Google" voices) emit NO word-boundary events, so the
 * only timing evidence is how long the whole utterance took. We remember that (ms per nominal ms at rate 1)
 * and use it to pace the next estimate for the same voice. Persisted best-effort in localStorage.
 */
const KEY = 'possessed.voice.pace.v1'
const mem = new Map<string, number>()
let loaded = false

const store = (): Storage | null => {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null
  } catch {
    return null
  }
}

const load = () => {
  if (loaded) return
  loaded = true
  try {
    const raw = store()?.getItem(KEY)
    if (!raw) return
    const obj = JSON.parse(raw) as Record<string, unknown>
    for (const [k, v] of Object.entries(obj)) if (typeof v === 'number' && Number.isFinite(v)) mem.set(k, clampScale(v))
  } catch {
    /* corrupt cache is ignored */
  }
}

export const clampScale = (v: number) => Math.min(3, Math.max(0.4, v))

export const paceKey = (voiceURI: string, lang: string) => `${voiceURI}|${lang}`

/** ms per nominal ms at rate 1 (1 = the built-in model's pace). */
export const getPace = (key: string): number => {
  load()
  return mem.get(key) ?? 1
}

/** Blend a new observation in (exponential smoothing). `observed` = actualMs * rate / nominalMs. */
export const recordPace = (key: string, observed: number): number => {
  load()
  if (!Number.isFinite(observed) || observed <= 0) return getPace(key)
  const prev = mem.get(key)
  const next = clampScale(prev === undefined ? observed : prev * 0.5 + observed * 0.5)
  mem.set(key, next)
  try {
    store()?.setItem(KEY, JSON.stringify(Object.fromEntries(mem)))
  } catch {
    /* quota / private mode */
  }
  return next
}

/** test helper */
export const __resetPaceForTests = () => {
  mem.clear()
  loaded = true
}
