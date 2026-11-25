/**
 * Creature palette (CLAUDE.md §5.3 tokens) as THREE.Color (linear working space) + accent helpers.
 * Shader uniforms always receive THREE.Color so ColorManagement handles sRGB → linear.
 */
import * as THREE from 'three'

export const TOKENS = Object.freeze({
  void: '#0B0A10',
  crypt: '#17141F',
  ecto: '#B6FF3B',
  violet: '#8B5CF6',
  candy: '#FF7A1A',
  blood: '#FF2E63',
  bone: '#F4EFE6',
  /** face ink: a violet-black a touch lighter than Void so it reads on dark products */
  ink: '#140F1B',
})

export const color = (hex: string): THREE.Color => new THREE.Color(hex)

const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)

/**
 * Iris colour derived from the creature accent (usually the product's dominant colour): kept vivid and mid-light
 * so coloured irises (sparkle / sharp / spiral) read on a dark pupil. Greys and near-blacks fall back to violet.
 */
export function irisFromAccent(accent: string | undefined): THREE.Color {
  const c = new THREE.Color(isHex(accent) ? accent : TOKENS.violet)
  const hsl = { h: 0, s: 0, l: 0 }
  c.getHSL(hsl)
  if (hsl.s < 0.18) return new THREE.Color(TOKENS.violet)
  return new THREE.Color().setHSL(hsl.h, Math.max(0.62, hsl.s), Math.min(0.62, Math.max(0.46, hsl.l)))
}

/** Aura colour: the accent pushed toward ectoplasm so every creature glows "possessed" but stays on-brand. */
export function auraFromAccent(accent: string | undefined): THREE.Color {
  const ecto = new THREE.Color(TOKENS.ecto)
  if (!isHex(accent)) return ecto
  return ecto.lerp(irisFromAccent(accent), 0.35)
}
