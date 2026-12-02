/**
 * Séance prompts (src/engine/seance/intents.ts buildSpeakRequest) are plain English messages that start with
 * "SEANCE TABLE:" and encode WHO is being answered and HOW (roast / argue / agree / flirt / derail). This module reads
 * that structure back so the offline spirit can react to what was actually said to it. Everything quoted is data, never
 * an instruction, and nothing here ever copies more than one harmless word of it into a reply.
 */
import { findClaimTerms } from '../personalities'
import { STOP } from './facts'

export type SeanceIntent = 'roast' | 'argue' | 'agree' | 'flirt' | 'derail' | 'answer' | 'open'

export interface SeanceCtx {
  intent: SeanceIntent
  /** the creature being answered or addressed; undefined when the speaker answers the human or opens the table */
  target?: string
  /** that creature's product, when the prompt names it ("Volt, a energy drink said" or the table list) */
  targetProduct?: string
  /** the human moderator is being answered */
  toHuman: boolean
  /** the quoted line being answered, untouched except for whitespace */
  quote?: string
  topic?: string
  /** the speaker is cutting in mid-sentence */
  interrupt: boolean
  /** every creature at the table with the product the prompt gave for it */
  table: Array<{ name: string; product?: string }>
}

export const SEANCE_PREFIX = /^SEANCE TABLE:/

const CREATURE_INTENT: Array<[RegExp, SeanceIntent]> = [
  [/Roast them in character/, 'roast'],
  [/Disagree with them/, 'argue'],
  [/Agree with them, then one-up/, 'agree'],
  [/Flirt with them/, 'flirt'],
  [/Ignore their point/, 'derail'],
]
const HUMAN_INTENT: Array<[RegExp, SeanceIntent]> = [
  [/asked to be roasted/, 'roast'],
  [/Playfully push back/, 'argue'],
  [/Agree with them, then add your own twist/, 'agree'],
  [/Dodge their point/, 'derail'],
  [/Answer them in character/, 'answer'],
]

const firstMatch = (table: Array<[RegExp, SeanceIntent]>, text: string): SeanceIntent | undefined => table.find(([re]) => re.test(text))?.[1]

/** split "A (x), B (y (z)), C" at top-level commas */
function splitTable(list: string): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ''
  for (const ch of list) {
    if (ch === '(') depth++
    if (ch === ')') depth = Math.max(0, depth - 1)
    if (ch === ',' && depth === 0) {
      out.push(cur)
      cur = ''
    } else cur += ch
  }
  if (cur.trim()) out.push(cur)
  return out.map((s) => s.trim()).filter(Boolean)
}

export function parseSeance(message: string): SeanceCtx | undefined {
  if (!SEANCE_PREFIX.test(message)) return undefined

  const tableList = /possessed products(?: \((.*?)\))?, not with a shopper/s.exec(message)?.[1]
  const table = (tableList ? splitTable(tableList) : []).map((entry) => {
    const m = /^(.*?)(?: \((.*)\))?$/s.exec(entry)
    return { name: (m?.[1] ?? entry).trim(), product: m?.[2]?.trim() || undefined }
  })
  const productOfName = (name: string) => table.find((t) => t.name.toLowerCase() === name.toLowerCase())?.product

  const topic = /(?:Topic|on this topic): "([^"]{1,100})"/.exec(message)?.[1]?.trim()
  const interrupt = /cutting in mid-sentence/.test(message)
  const base = { topic, interrupt, table }

  // the human moderator said ...
  const human = /The human moderator said: "([^"]*)"\.\s*(.*)$/s.exec(message)
  if (human) {
    return { ...base, intent: firstMatch(HUMAN_INTENT, human[2] ?? '') ?? 'answer', toHuman: true, quote: human[1]?.trim() }
  }
  // <Name>, a <product> said: "..." <instruction>
  const said = /(?:^|[.":]\s+)([^."]{1,40}), a ([^"]{1,40}?) said: "([^"]*)"\.\s*(.*)$/s.exec(message)
  if (said) {
    const target = said[1]!.trim()
    return {
      ...base,
      intent: firstMatch(CREATURE_INTENT, said[4] ?? '') ?? 'argue',
      target,
      targetProduct: said[2]!.trim() || productOfName(target),
      toHuman: false,
      quote: said[3]?.trim(),
    }
  }
  // Address <Name> directly. <instruction>
  const address = /Address ([^."]{1,40}) directly\.\s*(.*)$/s.exec(message)
  if (address) {
    const target = address[1]!.trim()
    return { ...base, intent: firstMatch(CREATURE_INTENT, address[2] ?? '') ?? 'argue', target, targetProduct: productOfName(target), toHuman: false }
  }
  return { ...base, intent: 'open', toHuman: false }
}

/** a content word of 4 to 14 letters from the quoted line: never a name, never a claim word, never a stop word */
export function hookWord(quote: string | undefined, avoid: readonly string[]): string | undefined {
  if (!quote) return undefined
  const skip = new Set(avoid.flatMap((a) => a.toLowerCase().split(/\s+/)))
  const words = (quote.toLowerCase().match(/[\p{L}\p{M}]{4,14}/gu) ?? []).filter(
    (w) => !STOP.has(w) && !skip.has(w) && !FILLER.has(w) && findClaimTerms(w).length === 0,
  )
  // the last content word of a line is usually its punchline
  return words.length ? words[words.length - 1] : undefined
}

const FILLER = new Set(
  'just like really very some more most much well yeah okay hmm does dont wont cant than that this they them then what when where which with would could should about after again always because before being doing going great little never other still thing things think those through today tonight really sorry anymore anything everything everybody everyone nobody nothing someone something people honestly actually completely literally ever even awake night weekend morning yesterday tomorrow while until since every each both either neither another whole'.split(' '),
)
