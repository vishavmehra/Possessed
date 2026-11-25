/**
 * LAB-ONLY placeholder products for /lab/reel: two procedurally drawn cutouts (a ketchup-style bottle and an
 * energy-style can with made-up branding, labelled "LAB DEMO"). They are not product photos, not the Demo Crypt,
 * and not user data — they let the reel engine run without a camera or the Summon pipeline.
 */
import type { Creature, FaceAnchor, Product } from '@shared/schemas'
import { C } from '@/engine/reel/palette'
import { FONT_DISPLAY, FONT_MONO } from '@/engine/reel/fonts'
import { createStubCreatureRenderer } from '@/engine/reel/stubCreature'
import type { ReelCreatureSlot } from '@/engine/reel/types'

type Cv = HTMLCanvasElement

const canvas = (w: number, h: number): Cv => {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

const BOTTLE_FACE: FaceAnchor = { x: 0.5, y: 0.5, scale: 0.5, confidence: 1 }
const CAN_FACE: FaceAnchor = { x: 0.5, y: 0.42, scale: 0.62, confidence: 1 }

const drawBottle = (): Cv => {
  const c = canvas(600, 800)
  const g = c.getContext('2d') as CanvasRenderingContext2D
  g.lineJoin = 'round'
  g.lineWidth = 14
  g.strokeStyle = C.bone
  g.fillStyle = C.blood
  g.beginPath()
  g.roundRect(240, 120, 120, 190, 30) // neck
  g.fill()
  g.stroke()
  g.beginPath()
  g.roundRect(100, 250, 400, 520, 110) // body
  g.fill()
  g.stroke()
  g.fillStyle = C.bone // cap
  g.beginPath()
  g.roundRect(215, 40, 170, 100, 28)
  g.fill()
  g.stroke()
  g.fillStyle = C.bone // label
  g.beginPath()
  g.roundRect(150, 560, 300, 160, 24)
  g.fill()
  g.fillStyle = C.void
  g.textAlign = 'center'
  g.font = `900 46px ${FONT_DISPLAY}`
  g.fillText('KETCH', 300, 630)
  g.font = `700 26px ${FONT_MONO}`
  g.fillText('LAB DEMO', 300, 682)
  return c
}

const drawCan = (): Cv => {
  const c = canvas(520, 800)
  const g = c.getContext('2d') as CanvasRenderingContext2D
  g.lineJoin = 'round'
  g.lineWidth = 14
  g.strokeStyle = C.bone
  g.fillStyle = C.violet
  g.beginPath()
  g.roundRect(70, 80, 380, 690, 56)
  g.fill()
  g.stroke()
  g.fillStyle = C.bone // rim
  g.beginPath()
  g.roundRect(90, 40, 340, 70, 30)
  g.fill()
  g.stroke()
  g.fillStyle = C.ecto // stripe
  g.save()
  g.beginPath()
  g.roundRect(70, 80, 380, 690, 56)
  g.clip()
  g.translate(260, 560)
  g.rotate(-0.16)
  g.fillRect(-300, -50, 600, 110)
  g.restore()
  g.fillStyle = C.void
  g.textAlign = 'center'
  g.font = `900 56px ${FONT_DISPLAY}`
  g.fillText('VOLT', 252, 580)
  g.font = `700 24px ${FONT_MONO}`
  g.fillText('LAB DEMO', 258, 640)
  return c
}

const STAMP = '2026-01-01T00:00:00.000Z'

const buildRecords = (id: string, name: string, category: string, accent: string, face: FaceAnchor, size: { w: number; h: number }, personality: Creature['personalityCardId']): { product: Product; creature: Creature } => ({
  product: {
    id: `lab-${id}`,
    name,
    category,
    cutout: { kind: 'url', url: 'lab://procedural' },
    cutoutSize: size,
    identity: {
      category,
      colors: [accent],
      likelyUse: 'Placeholder for the reel lab',
      visualDescription: 'Procedurally drawn lab placeholder, not a real product',
      productFacts: [],
      confidence: 1,
      faceAnchor: face,
      defaultPersonality: personality,
    },
    facts: [],
    faceAnchor: face,
    isDemo: true,
    createdAt: STAMP,
    updatedAt: STAMP,
  },
  creature: {
    id: `lab-c-${id}`,
    productId: `lab-${id}`,
    name,
    personalityCardId: personality,
    sliders: { drama: 70, sass: 60, energy: 60, spookiness: 30 },
    voiceConfig: { engine: 'silent', rate: 1, pitch: 1, language: 'en' },
    appearance: { eyeStyle: 'round', mouthStyle: 'classic', accessories: [], accent },
    isFusion: false,
    parentCreatureIds: [],
    cursedVariant: false,
    isDemo: true,
    createdAt: STAMP,
    updatedAt: STAMP,
  },
})

export interface SampleSlots {
  slots: ReelCreatureSlot[]
  kind: 'real' | 'stub'
  /** why we are on the stub when `real` was requested */
  note: string
  dispose: () => void
}

/**
 * `preferReal` uses src/engine/creature/frameRenderer (shared offscreen WebGL context). Falls back to the local 2D
 * stub — and says so — if WebGL or that module is unavailable.
 */
export const buildSampleSlots = async (count: 1 | 2, preferReal: boolean): Promise<SampleSlots> => {
  const defs = [
    { id: 'diva', name: 'Ketchup Diva', accent: C.ecto, canvas: drawBottle(), face: BOTTLE_FACE, category: 'condiment', personality: 'dramatic-diva' as const, bodyAccent: C.blood },
    { id: 'volt', name: 'Volt', accent: C.candy, canvas: drawCan(), face: CAN_FACE, category: 'energy drink', personality: 'hype-monster' as const, bodyAccent: C.violet },
  ].slice(0, count)

  if (preferReal) {
    try {
      const { createCreatureFrameRenderer } = await import('@/engine/creature/frameRenderer')
      const made = defs.map((d) => {
        const { product, creature } = buildRecords(d.id, d.name, d.category, d.bodyAccent, d.face, { w: d.canvas.width, h: d.canvas.height }, d.personality)
        const renderer = createCreatureFrameRenderer(product, creature, d.canvas, { align: 0, padding: 0.03 })
        return { d, renderer }
      })
      return {
        kind: 'real',
        note: '',
        slots: made.map(({ d, renderer }) => ({ id: d.id, name: d.name, accent: d.accent, personality: d.personality, renderer })),
        dispose: () => made.forEach((m) => m.renderer.dispose()),
      }
    } catch (e) {
      return stubSlots(defs, `Real creature renderer unavailable (${e instanceof Error ? e.message : String(e)}); using the lab stub.`)
    }
  }
  return stubSlots(defs, '')
}

const stubSlots = (
  defs: { id: string; name: string; accent: string; canvas: Cv; face: FaceAnchor; personality: Creature['personalityCardId']; bodyAccent: string }[],
  note: string,
): SampleSlots => {
  const made = defs.map((d) => ({
    id: d.id,
    name: d.name,
    accent: d.accent,
    personality: d.personality,
    renderer: createStubCreatureRenderer({ image: d.canvas, imageSize: { w: d.canvas.width, h: d.canvas.height }, faceAnchor: d.face, accent: d.bodyAccent }),
  }))
  return { kind: 'stub', note, slots: made, dispose: () => made.forEach((m) => m.renderer.dispose()) }
}
