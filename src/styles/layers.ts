/**
 * z-index scale (mirrors the --z-* CSS variables in tokens.css). Use these, never invent numbers.
 * In Tailwind classes prefer `z-(--z-shell)`; in inline styles use `zIndex: z.shell`.
 */
export const z = {
  stage: 0, // 3D canvases, page backgrounds
  fx: 10, // ambient effects inside a screen (pointer-events: none)
  panel: 20, // floating panels inside a screen
  hud: 30, // screen-level sticky controls
  shell: 40, // rail, dock, HUD
  modal: 60, // dialogs, sheets (Radix)
  popover: 65, // menus, selects, tooltips (above modals)
  toast: 70,
  cinematic: 80, // full-screen ritual overlays, route scan
  cursor: 90, // ghost cursor trail
  grain: 100, // film grain (pointer-events: none)
  skip: 110, // skip link when focused
} as const

export type Layer = keyof typeof z
