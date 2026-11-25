/**
 * The shadow-root stylesheet. Only validated values are interpolated: colours from config.ts (#rrggbb) and the
 * Position enum. `:host` declarations are !important because important rules in the shadow context beat the host
 * page's rules (including its own !important ones), so host CSS cannot restyle the widget.
 */
import { PALETTE, type Position, type WidgetConfig } from './config'

export const EDGE_PX = 20
export const BUBBLE_PX = 60
/** Below the 2147483000 ceiling some consent banners use. */
export const Z_INDEX = 2147482000

/** CSS for the corner: which vertical and horizontal edge the bubble and panel stick to. */
export function corner(position: Position): { v: 'top' | 'bottom'; h: 'left' | 'right' } {
  const [v, h] = position.split('-') as ['top' | 'bottom', 'left' | 'right']
  return { v, h }
}

export function buildCss(config: Pick<WidgetConfig, 'accent' | 'ink' | 'position'>): string {
  const { v, h } = corner(config.position)
  const { void: voidC, crypt, slab, ash, bone, ink, ecto } = PALETTE
  const panelGap = EDGE_PX + BUBBLE_PX + 12
  const sans = 'ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif'
  const mono = 'ui-monospace,SFMono-Regular,Menlo,Consolas,monospace'
  return `:host{all:initial!important;position:fixed!important;${v}:${EDGE_PX}px!important;${h}:${EDGE_PX}px!important;z-index:${Z_INDEX}!important;display:block!important;width:${BUBBLE_PX}px!important;height:${BUBBLE_PX}px!important;font:16px/1.4 ${sans}!important;color:${bone}!important}
*{box-sizing:border-box}
[hidden]{display:none!important}
button,a{font:inherit;color:inherit;-webkit-tap-highlight-color:transparent}
:focus-visible{outline:3px solid ${ecto};outline-offset:2px;box-shadow:0 0 0 8px ${voidC}}
.bubble{all:unset;box-sizing:border-box;cursor:pointer;display:grid;place-items:center;width:${BUBBLE_PX}px;height:${BUBBLE_PX}px;border-radius:50%;background:${config.accent};color:${config.ink};border:3px solid ${bone};box-shadow:4px 4px 0 ${ink};transition:transform .14s cubic-bezier(.2,.8,.2,1),box-shadow .14s cubic-bezier(.2,.8,.2,1)}
.bubble:focus-visible{outline:3px solid ${ecto};outline-offset:3px;box-shadow:4px 4px 0 ${ink},0 0 0 9px ${voidC}}
@media (hover:hover){.bubble:hover{transform:translate(-1px,-1px);box-shadow:5px 5px 0 ${ink}}}
.bubble:active{transform:translate(2px,2px);box-shadow:2px 2px 0 ${ink}}
.face{width:38px;height:38px;animation:breathe 4.2s ease-in-out infinite}
.eye{transform-box:fill-box;transform-origin:center;animation:blink 5.3s ease-in-out infinite}
@keyframes breathe{0%,100%{transform:scale(1)}50%{transform:scale(1.05)}}
@keyframes blink{0%,92%,100%{transform:scaleY(1)}96%{transform:scaleY(.1)}}
.panel{position:fixed;${v}:${panelGap}px;${h}:${EDGE_PX}px;width:min(380px,calc(100vw - 24px));height:min(620px,calc(100dvh - ${panelGap + EDGE_PX}px));display:flex;flex-direction:column;background:${crypt};border:2px solid ${slab};border-radius:20px;box-shadow:6px 6px 0 ${ink},0 24px 60px rgba(5,4,8,.45);overflow:hidden;animation:rise .3s cubic-bezier(.2,.8,.2,1)}
@keyframes rise{from{opacity:0;transform:translateY(${v === 'bottom' ? 12 : -12}px)}to{opacity:1;transform:none}}
.bar{display:flex;align-items:center;gap:8px;padding:6px 6px 6px 14px;border-bottom:2px solid ${slab}}
.title{flex:1;margin:0;font:700 12px/1.2 ${mono};letter-spacing:.08em;text-transform:uppercase;color:${bone}}
.open{font:12px/1 ${mono};text-transform:uppercase;letter-spacing:.06em;color:${ash};text-decoration:underline;text-underline-offset:3px;padding:14px 6px;border-radius:4px}
.open:hover{color:${bone}}
.close{all:unset;box-sizing:border-box;cursor:pointer;display:grid;place-items:center;width:44px;height:44px;border-radius:10px;color:${bone}}
.close:hover{background:${slab}}
.close:focus-visible{outline:3px solid ${ecto};outline-offset:-3px;box-shadow:none}
.stage{position:relative;flex:1;background:${voidC}}
iframe{display:block;width:100%;height:100%;border:0;background:${voidC}}
.status{position:absolute;inset:auto 12px 12px;margin:0;padding:10px 12px;border-radius:12px;background:${crypt};border:2px solid ${slab};font:14px/1.4 ${sans};color:${bone}}
.status:empty{display:none}
.status a{color:${ecto}}
@media (max-width:480px){.panel{inset:8px;${v}:${panelGap}px;width:auto;height:auto}}
.still *,.still{animation:none!important;transition:none!important}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}`
}
