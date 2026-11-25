/**
 * Logo intake. The file is checked, decoded and re-encoded in this browser (<= 512 px on the long side) and stored
 * in IndexedDB. It is never uploaded: only a spirit call the user triggers sends the BrandProfile, which has no logo.
 * SVG is rejected on purpose (scripts and external references).
 */
export const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const
export const LOGO_MAX_BYTES = 5 * 1024 * 1024
export const LOGO_MAX_SIDE = 512

export const LOGO_MESSAGES = {
  type: 'That file is not a PNG, JPEG or WebP image.',
  size: 'That image is over 5 MB. Choose a smaller one.',
  read: 'That image could not be read. Try another file.',
} as const

export type LogoCheck = { ok: true } | { ok: false; message: string }

export function checkLogoFile(file: { type: string; size: number }): LogoCheck {
  if (!(LOGO_TYPES as readonly string[]).includes(file.type)) return { ok: false, message: LOGO_MESSAGES.type }
  if (file.size > LOGO_MAX_BYTES) return { ok: false, message: LOGO_MESSAGES.size }
  if (file.size === 0) return { ok: false, message: LOGO_MESSAGES.read }
  return { ok: true }
}

/** Fit (w, h) inside a max x max box, keeping aspect ratio, never upscaling. */
export function fitWithin(w: number, h: number, max = LOGO_MAX_SIDE): { w: number; h: number } {
  const k = Math.min(1, max / Math.max(w, h))
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) }
}

/** Decode, downscale and re-encode. JPEG stays JPEG; PNG and WebP become PNG so transparency survives. */
export async function prepareLogo(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  try {
    const { w, h } = fitWithin(bitmap.width, bitmap.height)
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('no 2d context')
    ctx.drawImage(bitmap, 0, 0, w, h)
    const type = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png'
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.92))
    if (!blob) throw new Error('encode failed')
    return blob
  } finally {
    bitmap.close()
  }
}
