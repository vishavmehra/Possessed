/**
 * Design tokens (CLAUDE.md 5.3) as plain hex strings, free of three.js so 2D code (the reel stub creature, accessory
 * sprites) can use them without pulling the WebGL stack into its chunk. palette.ts re-exports them.
 */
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
