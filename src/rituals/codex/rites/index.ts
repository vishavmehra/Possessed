/**
 * Reusable Codex rites for other screens (Possess, Crypt, Séance pickers). Imports nothing from the Codex page.
 *
 *   <ExorcismHost onRitualStart={(id) => leaveStage(id)} />    // once per screen
 *   requestExorcise(creature.id)                                  // from the Exorcise button
 *   <CallingCardDialog creature={c} product={p} open={o} onOpenChange={setO} returnFocusRef={buttonRef} />  // focus goes back to the button
 *   <PitchPackDialog creature={c} product={p} open={o} onOpenChange={setO} returnFocusRef={buttonRef} />  // one A4 page for a brand manager
 *   const asleep = useArchivedIds()                               // hide sleeping creatures in pickers
 */
export { ExorcismHost, requestExorcise, undoExorcise, useExorciseBusy, useExorciseSession, type ExorcismHostProps } from './ExorcismHost'
export type { ExorcismRiteProps } from './ExorcismRite' // the rite itself is lazy-loaded by ExorcismHost (3D FX kit)
export { CallingCardDialog, cardOrigin } from './CallingCardDialog'
export { PitchPackDialog, type PitchPackDialogProps } from './PitchPackDialog'
export { CARD_SIZES, CARD_STEPS, buildCardUrl, cardFileName, type CallingCardResult, type CardSize } from './callingCard'
/** Lazy: the renderer pulls in three.js + qrcode only when a card is printed. */
export const renderCallingCard = (o: import('./renderCallingCard').RenderCardOptions) => import('./renderCallingCard').then((m) => m.renderCallingCard(o))
export { useArchive, useArchivedIds, ARCHIVE_KEY } from './archive'
export { exorciseSession, pleaFor, type ExorciseMode, type ExorciseSnapshot } from './exorciseSession'
