/**
 * Brand palette for the canvas renderer — MIRRORS the design tokens (CLAUDE.md §5.3, src/styles/index.css).
 * No new hues: every shade used by the reel is a token or an alpha / mix of tokens.
 */
export const C = {
  void: '#0B0A10',
  crypt: '#17141F',
  ecto: '#B6FF3B',
  violet: '#8B5CF6',
  candy: '#FF7A1A',
  blood: '#FF2E63',
  bone: '#F4EFE6',
} as const

export type Token = keyof typeof C
