/**
 * Procedurally drawn stand-in products (transparent cutouts) for the fusion lab, so the sandbox works before any
 * Blender renders / user scans exist. They are NOT demo content for the app — lab only.
 */
export const PROCEDURAL_KINDS = ['bottle', 'mug', 'can', 'sneaker', 'lamp'] as const
export type ProceduralKind = (typeof PROCEDURAL_KINDS)[number]

const INK = '#0B0A10'
const BONE = '#F4EFE6'

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}
function fillStroke(ctx: CanvasRenderingContext2D, fill: string | CanvasGradient) {
  ctx.fillStyle = fill
  ctx.fill()
  ctx.lineWidth = 7
  ctx.strokeStyle = INK
  ctx.stroke()
}
function vGrad(ctx: CanvasRenderingContext2D, x0: number, x1: number, a: string, b: string) {
  const g = ctx.createLinearGradient(x0, 0, x1, 0)
  g.addColorStop(0, a)
  g.addColorStop(0.45, b)
  g.addColorStop(1, a)
  return g
}

const DRAW: Record<ProceduralKind, { w: number; h: number; draw: (c: CanvasRenderingContext2D) => void }> = {
  bottle: {
    w: 360,
    h: 900,
    draw(c) {
      rr(c, 30, 300, 300, 570, 70)
      fillStroke(c, vGrad(c, 30, 330, '#B3123A', '#FF2E63'))
      rr(c, 110, 130, 140, 200, 40)
      fillStroke(c, vGrad(c, 110, 250, '#B3123A', '#FF2E63'))
      rr(c, 95, 30, 170, 130, 30)
      fillStroke(c, BONE)
      rr(c, 60, 470, 240, 260, 24)
      fillStroke(c, BONE)
      c.fillStyle = '#FF7A1A'
      c.beginPath()
      c.arc(180, 600, 70, 0, Math.PI * 2)
      c.fill()
      c.lineWidth = 6
      c.stroke()
    },
  },
  mug: {
    w: 700,
    h: 620,
    draw(c) {
      c.beginPath()
      c.arc(520, 320, 100, -1.25, 1.25)
      c.lineWidth = 46
      c.strokeStyle = INK
      c.stroke()
      c.lineWidth = 30
      c.strokeStyle = '#2FD4C4'
      c.stroke()
      rr(c, 40, 80, 520, 500, 60)
      fillStroke(c, vGrad(c, 40, 560, '#1AA395', '#2FD4C4'))
      c.beginPath()
      c.ellipse(300, 110, 255, 38, 0, 0, Math.PI * 2)
      fillStroke(c, '#3B1F12')
      c.fillStyle = BONE
      c.font = '900 120px Unbounded, system-ui, sans-serif'
      c.textAlign = 'center'
      c.fillText('ZZZ', 300, 400)
    },
  },
  can: {
    w: 380,
    h: 760,
    draw(c) {
      rr(c, 40, 60, 300, 650, 40)
      fillStroke(c, vGrad(c, 40, 340, '#7BB81F', '#B6FF3B'))
      c.fillStyle = INK
      c.fillRect(44, 300, 292, 200)
      c.fillStyle = '#B6FF3B'
      c.beginPath()
      c.moveTo(210, 310)
      c.lineTo(130, 420)
      c.lineTo(185, 420)
      c.lineTo(150, 495)
      c.lineTo(250, 380)
      c.lineTo(195, 380)
      c.closePath()
      c.fill()
      rr(c, 55, 30, 270, 50, 20)
      fillStroke(c, '#C9CED6')
      rr(c, 55, 690, 270, 40, 18)
      fillStroke(c, '#C9CED6')
    },
  },
  sneaker: {
    w: 900,
    h: 520,
    draw(c) {
      c.beginPath()
      c.moveTo(60, 400)
      c.lineTo(60, 230)
      c.quadraticCurveTo(70, 190, 150, 190)
      c.lineTo(330, 190)
      c.quadraticCurveTo(380, 110, 470, 120)
      c.lineTo(560, 280)
      c.quadraticCurveTo(820, 290, 850, 390)
      c.lineTo(850, 420)
      c.lineTo(60, 420)
      c.closePath()
      fillStroke(c, '#8B5CF6')
      rr(c, 40, 400, 830, 80, 36)
      fillStroke(c, BONE)
      c.strokeStyle = BONE
      c.lineWidth = 12
      for (let i = 0; i < 4; i++) {
        c.beginPath()
        c.moveTo(380 + i * 38, 160 + i * 36)
        c.lineTo(450 + i * 38, 180 + i * 36)
        c.stroke()
      }
    },
  },
  lamp: {
    w: 460,
    h: 900,
    draw(c) {
      rr(c, 190, 340, 80, 450, 24)
      fillStroke(c, '#C9A227')
      c.beginPath()
      c.ellipse(230, 820, 170, 50, 0, 0, Math.PI * 2)
      fillStroke(c, '#C9A227')
      c.beginPath()
      c.moveTo(130, 60)
      c.lineTo(330, 60)
      c.lineTo(430, 350)
      c.lineTo(30, 350)
      c.closePath()
      fillStroke(c, vGrad(c, 30, 430, '#FF7A1A', '#FFC890'))
    },
  },
}

export function drawProcedural(kind: ProceduralKind): HTMLCanvasElement {
  const { w, h, draw } = DRAW[kind]
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D canvas unavailable')
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  draw(ctx)
  return canvas
}
