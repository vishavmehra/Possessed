/**
 * Brand Pitch Pack (N7): a pure, DOM-free layout model for a one-page A4 PNG per creature.
 * The canvas renderer (renderPitchPack.ts) only paints what this model places, so every invariant
 * (no overlap, text fits, demo labelled, fusion stamped, verified facts only) is testable in node.
 *
 * Honesty rules enforced HERE, not in the renderer:
 * - only facts with `verified === true` are printed; unverified ones are counted, never shown;
 * - any fusion content carries a "FICTIONAL PROPOSAL" stamp; `priceBand` is never printed (indicative AI band);
 * - demo creatures/products get a page stamp; demo whispers get a section stamp and a per-gap "DEMO" prefix;
 * - the reel slot exists only when a real still exists; empty sections say so instead of inventing content.
 */
import type { Creature, Fusion, Product, ProductFact } from '@shared/schemas'
import type { GapKind, WhisperInsights } from '@shared/whispers'
import { EMPTY_MESSAGE } from '@shared/whispers'
import { getCardView } from '@shared/personalities'
import { buildHauntUrl } from '@/engine/ar/qr'

/** A4 portrait at 150 dpi: prints sharp at 100 % and stays a manageable PNG. */
export const PAGE = { w: 1240, h: 1754, margin: 64, gutter: 32 } as const
/** 18 px at 150 dpi is about 8.6 pt: the smallest text allowed on the printed page. */
export const MIN_PITCH_FONT = 18
/** QR side (with its quiet zone) never below this: about 3 cm printed. */
export const MIN_PITCH_QR_SIDE = 180
export const PITCH_QR_QUIET = 4
export const MAX_PITCH_GAPS = 3
export const LINE_HEIGHT = 1.3
export const PITCH_STEPS = ['Loading fonts', 'Drawing the creature', 'Stamping the QR', 'Pressing the PNG'] as const

export type FontRole = 'display' | 'sans' | 'sansBold' | 'mono' | 'monoBold'
/** Width in px of `text` set in `role` at `size` px. The renderer passes canvas measureText; tests pass a fake. */
export type Measure = (text: string, role: FontRole, size: number) => number

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export type SectionId = 'header' | 'art' | 'personality' | 'haunt' | 'facts' | 'fusion' | 'reel' | 'whispers' | 'footer'
export type TextTone = 'ink' | 'muted' | 'accent'
export type StampTone = 'demo' | 'fiction' | 'cursed' | 'fused'

export interface PitchText extends Rect {
  kind: 'text'
  key: string
  section: SectionId
  text: string
  size: number
  role: FontRole
  tone: TextTone
  /** true when the line was shortened with an ellipsis to fit */
  truncated: boolean
}
export interface PitchStamp extends Rect {
  kind: 'stamp'
  key: string
  section: SectionId
  text: string
  size: number
  tone: StampTone
}
export interface PitchSlot extends Rect {
  kind: 'slot'
  key: 'cutout' | 'reel' | 'qr'
  section: SectionId
}
export type PitchElement = PitchText | PitchStamp | PitchSlot

export interface PitchOmission {
  section: SectionId
  key: string
  reason: string
}

export interface PitchLayout {
  width: number
  height: number
  sections: Array<{ id: SectionId; rect: Rect }>
  elements: PitchElement[]
  /** content that did not fit (counted on the page where relevant) */
  omitted: PitchOmission[]
  demo: { page: boolean; whispers: boolean }
  qr: { modules: number; scale: number; side: number }
  /** facts printed (all verified) / verified facts left off for space / unverified facts never printed */
  facts: { shown: number; hiddenVerified: number; unverified: number }
}

/* ───────────────────────── input ───────────────────────── */

export interface PitchGap {
  headline: string
  count: number
  kind: GapKind
  isDemo: boolean
}

export interface PitchPackInput {
  creatureName: string
  productName: string
  productCategory: string
  /** creature or product is seeded demo data */
  isDemo: boolean
  cursed: boolean
  isFusion: boolean
  personality: { name: string; tagline: string; voiceSummary: string; catchphrase?: string }
  /** every fact on file; the layout filters to `verified === true` itself */
  facts: readonly ProductFact[]
  fusion: { name: string; tagline: string; pitch: string; features: readonly string[]; targetBuyer: string } | null
  /** true only when a real reel thumbnail exists (the renderer draws it in the reel slot) */
  reelStill: boolean
  haunt: { url: string; /** QR modules per side without quiet zone (from qrcode.create) */ modules: number }
  /** null = no whispers source at all */
  whispers: { questions: number; anyDemo: boolean; gaps: readonly PitchGap[] } | null
  /** YYYY-MM-DD printed in the footer (passed in so the layout is deterministic) */
  pressedOn: string
}

export interface PitchSources {
  creature: Creature
  product: Product
  /** a fusion this creature took part in or was born from, if the screen has one */
  fusion?: Fusion | null
  /** true when a ReelRecord for this creature has a thumbnailBlobId the renderer can load */
  reelStill?: boolean
  insights?: WhisperInsights | null
  origin: string
  /** QR module count for the Haunt URL; the renderer measures it, tests may omit it */
  qrModules?: number
  now: Date | string
}

const SOURCE_LABEL: Record<ProductFact['source'], string> = {
  user_provided: 'BRAND SUPPLIED',
  visible_text: 'ON THE PACK',
  verified_reference: 'VERIFIED REFERENCE',
  model_inference: 'VERIFIED INFERENCE',
}

/** Real app objects -> layout input. Pure. Throws HauntUrlError for an unsafe creature id. */
export function pitchInputFrom(s: PitchSources): PitchPackInput {
  const { creature, product } = s
  const view = getCardView(creature.personalityCardId, creature.voiceConfig.language, creature.cursedVariant)
  const url = buildHauntUrl({ origin: s.origin, creatureId: creature.id })
  const iso = typeof s.now === 'string' ? s.now : s.now.toISOString()
  const ins = s.insights ?? null
  const summary = ins?.byProduct.find((p) => p.productId === product.id)
  const gaps = (ins?.gaps ?? [])
    .filter((g) => g.productId === product.id)
    .slice()
    .sort((a, b) => b.count - a.count || a.id.localeCompare(b.id))
    .map((g) => ({ headline: g.headline, count: g.count, kind: g.kind, isDemo: g.isDemo }))
  const c = s.fusion?.concept
  return {
    creatureName: creature.name,
    productName: product.name,
    productCategory: product.category,
    isDemo: creature.isDemo || product.isDemo,
    cursed: creature.cursedVariant,
    isFusion: creature.isFusion,
    personality: {
      name: view.name,
      tagline: view.tagline,
      voiceSummary: view.voiceSummary,
      catchphrase: creature.catchphrase?.trim() || view.catchphrase || undefined,
    },
    facts: product.facts,
    fusion: c ? { name: c.name, tagline: c.tagline, pitch: c.pitch, features: c.features, targetBuyer: c.targetBuyer } : null,
    reelStill: s.reelStill === true,
    haunt: { url, modules: s.qrModules ?? 29 },
    whispers: ins
      ? {
          questions: summary?.total ?? 0,
          // conservative: label demo when this product's data or ANY question in the source is demo
          anyDemo: summary?.isDemo === true || ins.totals.demoQuestions > 0 || gaps.some((g) => g.isDemo),
          gaps,
        }
      : null,
    pressedOn: /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10) : iso,
  }
}

/* ───────────────────────── text fitting ───────────────────────── */

type Segmenter = new (l?: string, o?: { granularity: string }) => { segment(s: string): Iterable<{ segment: string }> }
const graphemes = (s: string): string[] => {
  const Seg = (Intl as unknown as { Segmenter?: Segmenter }).Segmenter
  return Seg ? Array.from(new Seg(undefined, { granularity: 'grapheme' }).segment(s), (x) => x.segment) : Array.from(s)
}

const clean = (t: string) => t.replace(/\s+/g, ' ').trim()

/** Greedy word wrap; words wider than the line break between graphemes. */
export function wrapLines(text: string, maxW: number, measure: (t: string) => number): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of clean(text).split(' ').filter(Boolean)) {
    const next = line ? `${line} ${word}` : word
    if (measure(next) <= maxW) {
      line = next
      continue
    }
    if (line) lines.push(line)
    line = ''
    if (measure(word) <= maxW) {
      line = word
      continue
    }
    for (const g of graphemes(word)) {
      if (line && measure(line + g) > maxW) {
        lines.push(line)
        line = ''
      }
      line += g
    }
  }
  if (line) lines.push(line)
  return lines
}

/** Shorten `line` until `line…` fits. */
export function ellipsize(line: string, maxW: number, measure: (t: string) => number): string {
  const gs = graphemes(line)
  while (gs.length && measure(`${gs.join('').trimEnd()}…`) > maxW) gs.pop()
  return `${gs.join('').trimEnd()}…`
}

/**
 * Largest size in [minSize, maxSize] (step 2, minSize always tried) at which `text` wraps into <= maxLines lines.
 * Past that it uses minSize and clamps to maxLines, ellipsizing the last line (`truncated`).
 */
export function fitBlock(
  text: string,
  maxW: number,
  measure: Measure,
  role: FontRole,
  maxSize: number,
  minSize: number,
  maxLines: number,
): { size: number; lines: string[]; truncated: boolean } {
  const sizes: number[] = []
  for (let s = maxSize; s > minSize; s -= 2) sizes.push(s)
  sizes.push(minSize)
  for (const s of sizes) {
    const lines = wrapLines(text, maxW, (t) => measure(t, role, s))
    if (lines.length <= maxLines) return { size: s, lines, truncated: false }
  }
  const m = (t: string) => measure(t, role, minSize)
  const lines = wrapLines(text, maxW, m).slice(0, Math.max(1, maxLines))
  lines[lines.length - 1] = ellipsize(lines[lines.length - 1], maxW, m)
  return { size: minSize, lines, truncated: true }
}

/* ───────────────────────── layout ───────────────────────── */

const STAMP_SIZE = 18
const STAMP_PAD_X = 12
const STAMP_PAD_Y = 7
const HEAD_SIZE = 20

interface Flow {
  readonly y: number
  remaining(): number
  gap(n: number): void
  /** places wrapped lines; returns false (and places nothing) if not even the clamped minimum fits */
  text(
    key: string,
    text: string,
    role: FontRole,
    tone: TextTone,
    o: { max: number; min?: number; lines?: number; x?: number; w?: number; align?: 'left' | 'right'; reserveBelow?: number; lh?: number },
  ): boolean
  stamp(key: string, text: string, tone: StampTone, x: number, y: number, alignRight?: boolean): PitchStamp
  heading(key: string, text: string, stamp?: { key: string; text: string; tone: StampTone }): void
}

function makeFlow(section: SectionId, rect: Rect, out: PitchElement[], measure: Measure): Flow {
  let y = rect.y
  const bottom = rect.y + rect.h
  const stampBox = (text: string) => ({ w: Math.ceil(measure(text, 'monoBold', STAMP_SIZE)) + STAMP_PAD_X * 2, h: STAMP_SIZE + STAMP_PAD_Y * 2 })
  const flow: Flow = {
    get y() {
      return y
    },
    remaining: () => bottom - y,
    gap(n) {
      y = Math.min(bottom, y + n)
    },
    text(key, text, role, tone, o) {
      const min = Math.max(MIN_PITCH_FONT, o.min ?? MIN_PITCH_FONT)
      const max = Math.max(min, o.max)
      const lh = o.lh ?? LINE_HEIGHT
      const x0 = o.x ?? rect.x
      const w = o.w ?? rect.x + rect.w - x0
      const room = bottom - y - (o.reserveBelow ?? 0)
      let fit = fitBlock(text, w, measure, role, max, min, o.lines ?? 1)
      const lineH = (s: number) => Math.ceil(s * lh)
      if (fit.lines.length * lineH(fit.size) > room) {
        // fewer lines at the minimum size, ellipsized
        const n = Math.floor(room / lineH(min))
        if (n < 1) return false
        fit = fitBlock(text, w, measure, role, min, min, n)
      }
      const h = lineH(fit.size)
      fit.lines.forEach((line, i) => {
        const lw = measure(line, role, fit.size)
        const truncated = fit.truncated && i === fit.lines.length - 1
        out.push({ kind: 'text', key: fit.lines.length > 1 ? `${key}.${i}` : key, section, text: line, x: o.align === 'right' ? x0 + w - lw : x0, y, w: lw, h, size: fit.size, role, tone, truncated })
        y += h
      })
      return true
    },
    stamp(key, text, tone, x, sy, alignRight = false) {
      const b = stampBox(text)
      const s: PitchStamp = { kind: 'stamp', key, section, text, tone, size: STAMP_SIZE, x: alignRight ? x - b.w : x, y: sy, w: b.w, h: b.h }
      out.push(s)
      return s
    },
    heading(key, text, stamp) {
      const rowH = stampBox('X').h
      const top = y
      let right = rect.x + rect.w
      if (stamp) {
        const s = flow.stamp(stamp.key, stamp.text, stamp.tone, right, top, true)
        right = s.x - 16
      }
      const th = Math.ceil(HEAD_SIZE * LINE_HEIGHT)
      y = top + Math.floor((rowH - th) / 2)
      flow.text(key, text.toUpperCase(), 'monoBold', 'muted', { max: HEAD_SIZE, min: MIN_PITCH_FONT, w: right - rect.x })
      y = top + rowH + 10
    },
  }
  return flow
}

/** Largest whole-pixel module scale at which the QR plus quiet zone fits `maxSide` (crisp print). */
export function pitchQrScale(modules: number, maxSide: number): { scale: number; side: number } {
  const n = modules + PITCH_QR_QUIET * 2
  const scale = Math.max(1, Math.floor(maxSide / n))
  return { scale, side: scale * n }
}

/** Lay out the page. Pure and deterministic for a given input and measure. */
export function buildPitchLayout(input: PitchPackInput, measure: Measure): PitchLayout {
  const { w: W, h: H, margin: M, gutter: G } = PAGE
  const CW = W - M * 2
  const els: PitchElement[] = []
  const omitted: PitchOmission[] = []
  const leftW = 520
  const rightX = M + leftW + G
  const rightW = CW - leftW - G
  const halfW = (CW - G) / 2
  const reelW = input.reelStill ? 160 : 0
  const R: Partial<Record<SectionId, Rect>> = {
    header: { x: M, y: M, w: CW, h: 232 },
    art: { x: M, y: 320, w: leftW, h: 600 },
    personality: { x: rightX, y: 320, w: rightW, h: 330 },
    haunt: { x: rightX, y: 674, w: rightW, h: 246 },
    facts: { x: M, y: 952, w: halfW, h: 400 },
    fusion: { x: M + halfW + G, y: 952, w: halfW, h: 400 },
    whispers: { x: M + (reelW ? reelW + G : 0), y: 1384, w: CW - (reelW ? reelW + G : 0), h: 250 },
    footer: { x: M, y: 1654, w: CW, h: 36 },
  }
  if (input.reelStill) R.reel = { x: M, y: 1384, w: reelW, h: 250 }
  const flow = (id: SectionId) => makeFlow(id, R[id]!, els, measure)

  // header: demo stamp + wordmark row, creature name, product line
  {
    const r = R.header!
    const f = flow('header')
    const rowTop = f.y
    let rowRight = r.x
    if (input.isDemo) {
      const s = f.stamp('stamp.demo', 'DEMO SPECIMEN', 'demo', r.x, rowTop)
      rowRight = s.x + s.w + 16
    }
    f.gap(Math.floor((STAMP_SIZE + STAMP_PAD_Y * 2 - Math.ceil(HEAD_SIZE * LINE_HEIGHT)) / 2))
    f.text('wordmark', 'POSSESSED · BRAND PITCH PACK', 'monoBold', 'ink', { max: HEAD_SIZE, x: rowRight, align: 'right' })
    f.gap(rowTop + STAMP_SIZE + STAMP_PAD_Y * 2 + 14 - f.y)
    if (!f.text('name', input.creatureName, 'display', 'ink', { max: 64, min: 32, lines: 2, lh: 1.1, reserveBelow: 40 })) omitted.push({ section: 'header', key: 'name', reason: 'no room' })
    f.gap(8)
    const sameAsName = input.productCategory.trim().toLowerCase() === input.productName.trim().toLowerCase()
    f.text('product', (sameAsName || !input.productCategory.trim() ? input.productName : `${input.productName} · ${input.productCategory}`).toUpperCase(), 'mono', 'muted', { max: 22, lines: 2 })
  }

  // art well: optional cursed/fused stamp row, then the cutout slot (never covered)
  {
    const r = R.art!
    const t = input.cursed ? { text: 'CURSED', tone: 'cursed' as const } : input.isFusion ? { text: 'FUSED', tone: 'fused' as const } : null
    if (t) makeFlow('art', r, els, measure).stamp(`stamp.${t.tone}`, t.text, t.tone, r.x + r.w - 20, r.y + 18, true)
    const top = r.y + 18 + STAMP_SIZE + STAMP_PAD_Y * 2 + 12
    els.push({ kind: 'slot', key: 'cutout', section: 'art', x: r.x + 24, y: top, w: r.w - 48, h: r.y + r.h - 24 - top })
  }

  // personality
  {
    const f = flow('personality')
    const p = input.personality
    f.heading('personality.heading', 'Spirit')
    f.text('personality.name', p.name, 'sansBold', 'ink', { max: 40, min: 24, lines: 1 })
    f.gap(4)
    f.text('personality.tagline', p.tagline, 'sans', 'ink', { max: 24, lines: 3 })
    f.gap(6)
    f.text('personality.voice', `VOICE · ${p.voiceSummary.toUpperCase()}`, 'mono', 'muted', { max: 20, lines: 1 })
    if (p.catchphrase) {
      f.gap(14)
      if (!f.text('personality.catchphrase', `“${p.catchphrase}”`, 'sans', 'accent', { max: 26, lines: 3 })) omitted.push({ section: 'personality', key: 'catchphrase', reason: 'no room' })
    }
  }

  // haunt: QR right-aligned, text column left
  const hr = R.haunt!
  const qr = pitchQrScale(input.haunt.modules, Math.min(hr.h, 260))
  {
    els.push({ kind: 'slot', key: 'qr', section: 'haunt', x: hr.x + hr.w - qr.side, y: hr.y, w: qr.side, h: qr.side })
    const col: Rect = { x: hr.x, y: hr.y, w: hr.w - qr.side - 24, h: hr.h }
    const f = makeFlow('haunt', col, els, measure)
    f.heading('haunt.heading', 'Haunt the pack')
    // a non-demo creature lives in the browser that made it: the page must not promise a shelf scan it cannot keep
    const hauntCopy = input.isDemo
      ? 'Scan to wake it on the shelf. Shoppers ask, it answers from the facts on file.'
      : 'Opens on the device that pressed this page. It answers only from the facts on file.'
    f.text('haunt.copy', hauntCopy, 'sans', 'ink', { max: 22, lines: 4 })
    f.gap(10)
    if (!f.text('haunt.url', input.haunt.url, 'mono', 'muted', { max: 18, lines: 3 })) omitted.push({ section: 'haunt', key: 'url', reason: 'no room' })
  }

  // whispers gaps (drawn last into its final rect; measured first so its spare height can go to facts + fusion)
  const wd = input.whispers
  const whispersDemo = !!wd && (wd.anyDemo || wd.gaps.some((g) => g.isDemo))
  const drawWhispers = (rect: Rect, out: PitchElement[], miss: PitchOmission[]): number => {
    const f = makeFlow('whispers', rect, out, measure)
    f.heading('whispers.heading', 'What shoppers ask', whispersDemo ? { key: 'stamp.whispers-demo', text: 'DEMO DATA', tone: 'demo' } : undefined)
    if (!wd || wd.questions === 0) {
      f.text('whispers.empty', EMPTY_MESSAGE, 'sans', 'muted', { max: 22, lines: 2 })
    } else {
      f.text('whispers.count', `${wd.questions} ${wd.questions === 1 ? 'QUESTION' : 'QUESTIONS'}${whispersDemo ? ' · INCLUDES DEMO DATA' : ''}`, 'mono', 'muted', { max: 18, lines: 1 })
      f.gap(4)
      if (wd.gaps.length === 0) f.text('whispers.nogaps', 'No information gaps found in these questions.', 'sans', 'ink', { max: 22, lines: 2 })
      wd.gaps.slice(0, MAX_PITCH_GAPS).forEach((g, i) => {
        const ok = f.text(`whispers.gap.${i}`, `${g.isDemo || wd.anyDemo ? 'DEMO · ' : ''}${g.headline}`, 'sans', 'ink', { max: 20, lines: 2 })
        if (ok) f.gap(6)
        else miss.push({ section: 'whispers', key: `gap.${i}`, reason: 'no room' })
      })
    }
    return f.y - rect.y
  }
  if (!input.reelStill && input.fusion) {
    // a drafted fusion is the longest block on the page: unused whispers height moves up to it (and to facts beside it).
    // The reel well keeps its full height, and with no fusion the whispers stay right under the facts.
    const w = R.whispers!
    const spare = Math.max(0, w.h - drawWhispers(w, [], []) - 16)
    if (spare > 0) {
      R.whispers = { ...w, y: w.y + spare, h: w.h - spare }
      R.facts = { ...R.facts!, h: R.facts!.h + spare }
      R.fusion = { ...R.fusion!, h: R.fusion!.h + spare }
    }
  }

  // facts: verified only
  const verified = input.facts.filter((x) => x.verified === true)
  const unverified = input.facts.length - verified.length
  let shown = 0
  {
    const f = flow('facts')
    f.heading('facts.heading', 'Verified facts')
    const noteH = Math.ceil(MIN_PITCH_FONT * LINE_HEIGHT)
    const reserve = noteH * ((unverified > 0 ? 1 : 0) + 1) + 8
    if (verified.length === 0) {
      f.text('facts.empty', 'No verified facts on file yet. Confirm facts in Summon or add them in Brand.', 'sans', 'muted', { max: 22, lines: 3 })
    }
    for (const [i, fact] of verified.entries()) {
      const need = Math.ceil(MIN_PITCH_FONT * LINE_HEIGHT) * 2 + 12
      if (f.remaining() - reserve < need) break
      const before = els.length
      f.text(`facts.${i}.key`, `${fact.key} · ${SOURCE_LABEL[fact.source]}`.toUpperCase(), 'mono', 'muted', { max: 18, lines: 1 })
      if (!f.text(`facts.${i}.value`, fact.value, 'sans', 'ink', { max: 22, lines: 2, reserveBelow: reserve })) {
        els.length = before
        break
      }
      f.gap(12)
      shown++
    }
    const hiddenVerified = verified.length - shown
    if (hiddenVerified > 0) {
      omitted.push({ section: 'facts', key: 'facts', reason: `${hiddenVerified} verified facts did not fit` })
      f.text('facts.more', `+${hiddenVerified} more verified ${hiddenVerified === 1 ? 'fact' : 'facts'} on file.`, 'mono', 'muted', { max: 18, lines: 1 })
    }
    if (unverified > 0) f.text('facts.unverified', `${unverified} unverified ${unverified === 1 ? 'fact' : 'facts'} left off this page.`, 'mono', 'muted', { max: 18, lines: 1 })
  }

  // fusion: always stamped when shown; priceBand deliberately absent
  {
    const f = flow('fusion')
    const c = input.fusion
    if (!c) {
      f.heading('fusion.heading', 'Fusion concept')
      f.text('fusion.empty', 'No fusion proposed yet. Stitch this creature with another specimen to draft one.', 'sans', 'muted', { max: 22, lines: 3 })
    } else {
      f.heading('fusion.heading', 'Fusion concept', { key: 'stamp.fiction', text: 'FICTIONAL PROPOSAL', tone: 'fiction' })
      f.text('fusion.name', c.name, 'sansBold', 'ink', { max: 32, min: 22, lines: 2 })
      f.text('fusion.tagline', c.tagline, 'sans', 'accent', { max: 22, lines: 2 })
      f.gap(8)
      if (!f.text('fusion.pitch', c.pitch, 'sans', 'ink', { max: 20, lines: 4 })) omitted.push({ section: 'fusion', key: 'pitch', reason: 'no room' })
      f.gap(6)
      c.features.forEach((feat, i) => {
        if (!f.text(`fusion.feature.${i}`, `• ${feat}`, 'sans', 'ink', { max: 20, lines: 2, reserveBelow: Math.ceil(MIN_PITCH_FONT * LINE_HEIGHT) + 8 })) omitted.push({ section: 'fusion', key: `feature.${i}`, reason: 'no room' })
      })
      f.gap(8)
      if (!f.text('fusion.buyer', `FOR · ${c.targetBuyer}`.toUpperCase(), 'mono', 'muted', { max: 18, lines: 5 })) omitted.push({ section: 'fusion', key: 'buyer', reason: 'no room' })
    }
  }

  // reel still (only when it exists)
  if (R.reel) {
    const rr = R.reel
    const f = flow('reel')
    f.heading('reel.heading', 'Reel')
    const h = rr.y + rr.h - f.y
    const w = Math.min(rr.w, Math.floor((h * 9) / 16))
    els.push({ kind: 'slot', key: 'reel', section: 'reel', x: rr.x, y: f.y, w, h: Math.floor((w * 16) / 9) })
  }

  drawWhispers(R.whispers!, els, omitted)

  // footer: tagline left (dropped if it would collide), date right
  {
    const fr = R.footer!
    const f = flow('footer')
    const date = `PRESSED ${input.pressedOn}`
    const dw = measure(date, 'mono', MIN_PITCH_FONT)
    f.text('footer.date', date, 'mono', 'muted', { max: MIN_PITCH_FONT, align: 'right' })
    const f2 = flow('footer')
    if (!f2.text('footer.tagline', 'EVERY PRODUCT ON EARTH JUST GOT A SOUL', 'mono', 'muted', { max: MIN_PITCH_FONT, w: fr.w - dw - 24 })) omitted.push({ section: 'footer', key: 'tagline', reason: 'no room' })
  }

  return {
    width: W,
    height: H,
    sections: (Object.keys(R) as SectionId[]).map((id) => ({ id, rect: R[id]! })),
    elements: els,
    omitted,
    demo: { page: input.isDemo, whispers: whispersDemo },
    qr: { modules: input.haunt.modules, ...qr },
    facts: { shown, hiddenVerified: verified.length - shown, unverified },
  }
}

/* ───────────────────────── checks ───────────────────────── */

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5
const inside = (a: Rect, b: Rect) => a.x >= b.x - 0.5 && a.y >= b.y - 0.5 && a.x + a.w <= b.x + b.w + 0.5 && a.y + a.h <= b.y + b.h + 0.5

/** Layout problems (empty = ok): overlap, out-of-bounds, text below the print minimum, missing honesty labels. */
export function checkPitchLayout(l: PitchLayout, input: PitchPackInput): string[] {
  const out: string[] = []
  const page = { x: 0, y: 0, w: l.width, h: l.height }
  l.sections.forEach((s, i) => {
    if (!inside(s.rect, page)) out.push(`section ${s.id} is outside the page`)
    for (const t of l.sections.slice(i + 1)) if (overlaps(s.rect, t.rect)) out.push(`sections ${s.id} and ${t.id} overlap`)
  })
  const rectOf = new Map(l.sections.map((s) => [s.id, s.rect]))
  l.elements.forEach((e, i) => {
    const sr = rectOf.get(e.section)
    if (!sr || !inside(e, sr)) out.push(`${e.key} is outside section ${e.section}`)
    if (e.kind !== 'slot' && e.size < MIN_PITCH_FONT) out.push(`${e.key} is ${e.size}px, below ${MIN_PITCH_FONT}px`)
    for (const o of l.elements.slice(i + 1)) if (overlaps(e, o)) out.push(`${e.key} overlaps ${o.key}`)
  })
  const stamps = l.elements.filter((e): e is PitchStamp => e.kind === 'stamp')
  if (input.isDemo && !stamps.some((s) => s.tone === 'demo' && s.section === 'header')) out.push('demo page without a DEMO stamp')
  if (l.elements.some((e) => e.section === 'fusion' && e.key.startsWith('fusion.name')) && !stamps.some((s) => s.tone === 'fiction')) out.push('fusion without FICTIONAL PROPOSAL stamp')
  if (l.demo.whispers && !stamps.some((s) => s.section === 'whispers' && s.tone === 'demo')) out.push('demo whispers without a DEMO stamp')
  if (l.qr.side < MIN_PITCH_QR_SIDE) out.push(`QR side ${l.qr.side}px is below ${MIN_PITCH_QR_SIDE}px`)
  return out
}

export function pitchFileName(name: string): string {
  const slug = name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '')
  return `possessed-${slug || 'creature'}-pitch-pack.png`
}
