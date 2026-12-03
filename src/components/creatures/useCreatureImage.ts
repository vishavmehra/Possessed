import { useEffect, useState } from 'react'
import type { ImageRef } from '@shared/schemas'
import { loadImage } from '@/services/images'
import { probeWebGL2 } from '@/components/fx3d/quality'

export type CreatureImageState = { status: 'loading' | 'error'; image: null; error?: string } | { status: 'ready'; image: HTMLImageElement }

const refKey = (ref: ImageRef | undefined | null) => (!ref ? '' : ref.kind === 'url' ? `u:${ref.url}` : `b:${ref.blobId}`)

/** Decode a product cutout for WebGL (cancel-safe across prop changes). */
export function useCreatureImage(ref: ImageRef | undefined | null): CreatureImageState {
  const key = refKey(ref)
  const [state, setState] = useState<{ key: string; s: CreatureImageState }>({ key: '', s: { status: 'loading', image: null } })
  useEffect(() => {
    if (!ref) return
    let cancelled = false
    loadImage(ref)
      .then((img) => !cancelled && setState({ key, s: { status: 'ready', image: img } }))
      .catch((e: unknown) => !cancelled && setState({ key, s: { status: 'error', image: null, error: e instanceof Error ? e.message : String(e) } }))
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  if (!ref) return { status: 'error', image: null, error: 'no cutout' }
  return state.key === key ? state.s : { status: 'loading', image: null }
}

let webglCache: boolean | null = null
/** WebGL2/1 available? (cached; false in very old browsers / blocked GPUs → static fallbacks) */
export function hasWebGL(): boolean {
  if (webglCache !== null) return webglCache
  // the quality tier's probe already made (and freed) a WebGL2 context: reuse its answer instead of making another
  if (probeWebGL2().webgl2) return (webglCache = true)
  try {
    const c = document.createElement('canvas')
    const gl = (c.getContext('webgl2') || c.getContext('webgl')) as WebGLRenderingContext | null
    webglCache = !!gl
    // free the probe context right away (contexts are a capped resource)
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
  } catch {
    webglCache = false
  }
  return webglCache
}
