/**
 * Every UI string of the Séance Room lives here (AC29: no em dash or en dash in any string; the engine's cut-line dash
 * is transcript CONTENT, not copy). Dynamic copy is a function so it can be unit-tested.
 */
import type { LineSource, RoundEndReason, SeanceStatus, TranscriptEntry, TurnIntent } from '@/engine/seance'
import { MAX_SEANCE_CREATURES } from '@/engine/seance'

export const COPY = {
  title: 'Séance Room',
  description: 'Up to four creatures, one table. You hold the candle.',
  candleAnnotation: 'You hold the candle',
  loadingCrypt: 'Opening the Crypt…',
  seating: 'Seating the creatures…',
  cryptFailed: {
    title: 'The Crypt could not be opened.',
    whatFailed: 'Local storage is unavailable in this browser session.',
    suggestions: ['Close other tabs of this app and reload.', 'Leave private browsing if you are in it.'],
  },
  tableFull: 'The table seats four.',
  seatAChair: 'Seat a creature',
  atTheTable: 'At the table',
  pickerTitle: 'Seat a creature',
  pickerDescription: 'Choose from your Crypt. Anyone can sit down, even products that are not on speaking terms.',
  pickerEmpty: 'The Crypt has nobody to seat.',
  pickerClose: 'Close',
  empty: {
    title: 'A séance needs company.',
    description: 'Seat at least two creatures. They will do the rest.',
    openCrypt: 'Open the Crypt',
    summon: 'Summon a product',
  },
  transcript: {
    title: 'Transcript',
    empty: 'Nothing has been said yet.',
    copy: 'Copy',
    save: 'Save as .txt',
    copied: 'Transcript copied.',
    copyFailed: 'Could not copy. Use Save as .txt.',
    saved: 'Transcript saved.',
    jump: 'Jump to latest',
    toTable: 'to the table',
    reactionsLabel: 'Reactions',
    cutOff: 'Cut off',
    you: 'You',
    meantTo: 'Meant to',
  },
  moderator: {
    sayLabel: 'Say something to the table',
    sheetDescription: 'Ask a question, set a topic, or change the table rules.',
    sayPlaceholder: 'Ask them who started this…',
    hint: 'Roasts only target the creatures, never real people.',
    to: 'To',
    everyone: 'Everyone',
    send: 'Send',
    typeFirst: 'Type a line first',
    ended: 'The séance has ended.',
    topic: 'Topic',
    topicPlaceholder: 'What should they argue about?',
    topicNone: 'No topic',
    topicEmptyPlacard: 'No topic yet. They will find something to argue about.',
    topicSet: 'Set topic',
    topicClear: 'Clear',
    topicIdeasLabel: 'Ideas',
    topicIdeas: ['Who is the most overrated product?', 'Whose packaging is the loudest?', 'Who gets the last shelf space?'],
    topicChanged: 'The topic changed.',
    rules: 'Table rules',
    modeLabel: 'Conversation',
    modeFree: 'Free table',
    modeRoast: 'Roast battle',
    orderLabel: 'Who speaks next',
    orderDynamic: 'Personality order',
    orderRound: 'Seating order',
    rulesNote: 'Changes apply from the next line.',
  },
  transport: {
    begin: 'Begin the séance',
    beginShort: 'Begin',
    againShort: 'Again',
    pause: 'Pause',
    resume: 'Resume',
    again: 'Light it again',
    end: 'End',
    endLabel: 'End the séance',
    convene: 'Convene a new séance',
    needTwo: 'Seat at least two creatures first.',
    conveneShort: 'New séance',
    nothingToEnd: 'Nothing to end yet.',
    needTwoVoices: 'At least two creatures must be allowed to speak.',
    endedReason: 'The séance has ended. Convene a new one.',
  },
  status: { idle: 'Waiting', running: 'Running', paused: 'Paused', ended: 'Ended', roundOver: 'Round over' },
  stamp: 'Séance ended',
  seat: {
    speaking: 'Speaking',
    paused: 'Paused',
    thinking: 'Thinking',
    asleep: 'Asleep',
    listening: 'Listening',
    hushed: 'Hushed',
    voiceMuted: 'Voice muted',
    demo: 'Demo',
    demoSuffix: ', demo',
    cutOff: 'Cut off',
    menu: (name: string) => `${name}: seat options`,
    giveFloor: (name: string) => `Give ${name} the floor`,
    muteVoice: (name: string) => `Mute ${name}'s voice`,
    unmuteVoice: (name: string) => `Unmute ${name}'s voice`,
    hush: (name: string) => `Hush ${name}`,
    unhush: (name: string) => `Let ${name} speak`,
    moveLeft: (name: string) => `Move ${name} left`,
    moveRight: (name: string) => `Move ${name} right`,
    openStudio: 'Open in Possession Studio',
    remove: (name: string) => `Remove ${name}`,
    removed: (name: string) => `${name} left the table.`,
    undo: 'Undo',
    streak: (name: string) => `${name} has spoken twice running. Someone else goes first.`,
    cueFailed: (name: string) => `${name} cannot take the floor right now.`,
    isThinking: (name: string) => `${name} is thinking`,
    findingVoice: (name: string) => `${name} is finding their voice`,
  },
  voice: {
    audioAligned: 'Mouth: audio-aligned',
    wordAnchored: 'Mouth: word-anchored',
    paced: 'Mouth: paced by text',
    captionsOnly: 'Captions only',
    noVoice: 'No voice is available here. Lines are shown as captions only.',
    voiceFailed: 'The voice stopped. The line continues as a caption.',
  },
  offline: {
    chip: 'Offline spirit',
    live: 'Live spirit',
    cached: 'Cached spirit',
    unasked: 'Spirit not asked yet',
    note: 'The AI router is not reachable. The creatures are speaking from the offline spirit. Lines are in-character chatter and do not answer what was said. Everything else works.',
    noteTitle: 'Offline spirit',
    /** the folded note: still says the one thing that matters */
    noteShort: 'Lines are in-character chatter and do not answer what was said.',
    noteMore: 'Read more',
    noteLess: 'Fold note',
  },
  source: {
    offline: 'Offline spirit',
    fallback: 'Canned line (the spirit failed)',
    refusal: 'In-character refusal',
    rewritten: 'Guardrail rewrote this',
    cache: 'Cached',
    live: 'Live',
    user: 'Moderator',
  },
  leave: {
    title: 'Leave the table?',
    description: 'The transcript is not saved.',
    stay: 'Stay at the table',
    leave: 'Leave anyway',
  },
  notes: {
    lostThread: (name: string) => `${name} lost the thread. A canned line was used.`,
    skipped: (ids: string[]) => `Skipped ${ids.join(', ')}: not in the Crypt.`,
    extra: 'The table seats four. Extra creatures were skipped.',
    unknownLink: (n: number) => `${n} ${n === 1 ? 'creature from the link is' : 'creatures from the link are'} not in your Crypt. The demo table is seated instead.`,
    topicRejected: 'That topic was not accepted.',
  },
} as const

const INTENT_LABEL: Record<TurnIntent | 'user', string> = {
  argue: 'Argues',
  flirt: 'Flirts',
  roast: 'Roasts',
  agree: 'Agrees',
  derail: 'Derails',
  open: 'Opens',
  answer: 'Answers',
  user: 'You',
}
export const intentLabel = (intent: TurnIntent | undefined, user = false): string => (user ? INTENT_LABEL.user : intent ? INTENT_LABEL[intent] : '')

/** What an offline line was MEANT to do. The offline spirit picks a persona line, not one that answers the intent, so the row says "meant", never "Agrees". */
const MEANT_VERB: Record<TurnIntent, string> = { argue: 'argue', flirt: 'flirt', roast: 'roast', agree: 'agree', derail: 'derail', open: 'open', answer: 'answer' }
export const meantLabel = (intent: TurnIntent | undefined): string => (intent ? `${COPY.transcript.meantTo}: ${MEANT_VERB[intent]}` : '')

export const seatedCount = (n: number): string => `${n} of ${MAX_SEANCE_CREATURES} seated`
/** The one specimen-label line of the header, e.g. "3/4 seated · Waiting" (a middle dot, never a dash). */
export const tableStatusLine = (seated: number, max: number, status: string): string => `${seated}/${max} seated \u00b7 ${status}`
export const tableLabel = (n: number): string => `Séance table, ${n} of ${MAX_SEANCE_CREATURES} seats taken`

export type SeatState = 'speaking' | 'thinking' | 'asleep' | 'listening' | 'hushed'
export const seatAria = (name: string, personality: string, state: SeatState): string => `${name}, ${personality}, ${COPY.seat[state]}`

export const statusLabel = (status: SeanceStatus, roundOver: boolean): string =>
  status === 'running' ? COPY.status.running : status === 'paused' ? COPY.status.paused : status === 'ended' ? COPY.status.ended : roundOver ? COPY.status.roundOver : COPY.status.idle

/** The ONE stable transport button (AC5). */
export type TransportAction = 'begin' | 'pause' | 'resume' | 'again' | 'convene'
export function transportAction(status: SeanceStatus, roundOver: boolean): TransportAction {
  if (status === 'running') return 'pause'
  if (status === 'paused') return 'resume'
  if (status === 'ended') return 'convene'
  return roundOver ? 'again' : 'begin'
}
export const transportLabel = (a: TransportAction, short = false): string =>
  ({
    begin: short ? COPY.transport.beginShort : COPY.transport.begin,
    pause: COPY.transport.pause,
    resume: COPY.transport.resume,
    again: short ? COPY.transport.againShort : COPY.transport.again,
    convene: short ? COPY.transport.conveneShort : COPY.transport.convene,
  })[a]

/** Why End is unavailable, or undefined when it is: nothing to end before the first round, and nothing after the end. */
export function endDisabledReason(status: SeanceStatus, round: number): string | undefined {
  if (status === 'ended') return COPY.moderator.ended
  if (status === 'idle' && round === 0) return COPY.transport.nothingToEnd
  return undefined
}

export interface BeginGate {
  seated: number
  unhushed: number
  status: SeanceStatus
}
/** Why Begin is unavailable, or undefined when it is. */
export function beginDisabledReason(g: BeginGate): string | undefined {
  if (g.status === 'ended') return COPY.transport.endedReason
  if (g.seated < 2) return COPY.transport.needTwo
  if (g.unhushed < 2) return COPY.transport.needTwoVoices
  return undefined
}

export function roundEndCopy(reason: RoundEndReason, turns: number): string {
  switch (reason) {
    case 'max-turns':
      return `The candle gutters after ${turns} ${turns === 1 ? 'line' : 'lines'}. Light it again to continue.`
    case 'cancelled':
      return 'The séance was interrupted.'
    case 'ended':
      return 'Séance ended.'
    case 'not-enough-speakers':
      return 'Only one creature is still talking. Seat or unhush another.'
    case 'rate-limited':
      return 'The creatures need a breather. Try again in a moment.'
    case 'errors':
      return 'The spirits stopped answering.'
    case 'transcript-full':
      return 'The table has said all it can. Convene a new séance.'
    case 'busy':
      return 'A round is already running.'
  }
}

/** The honest source badge of a transcript row (AC10). */
export function sourceLabel(entry: Pick<TranscriptEntry, 'source' | 'moderation'>): string {
  if (entry.moderation?.action === 'rewritten') return COPY.source.rewritten
  const s: LineSource = entry.source
  return COPY.source[s === 'user' ? 'user' : s]
}

export const reactionText = (name: string, label: string): string => `${name} ${label}`

export const cryptRowAria = (name: string, personality: string, seated: boolean): string => `${name}, ${personality}${seated ? ', ' + COPY.atTheTable : ''}`

/** Plain-text mouth readout under the speaking creature's name (AC7). */
export function mouthLabel(sync: 'audio-aligned' | 'boundary-anchored' | 'estimated' | undefined, captionsOnly: boolean): string | undefined {
  if (captionsOnly) return COPY.voice.captionsOnly
  if (sync === 'audio-aligned') return COPY.voice.audioAligned
  if (sync === 'boundary-anchored') return COPY.voice.wordAnchored
  if (sync === 'estimated') return COPY.voice.paced
  return undefined
}

/** Every static string, flattened, for the copy lint test. */
export function allCopyStrings(): string[] {
  const out: string[] = []
  const walk = (v: unknown): void => {
    if (typeof v === 'string') out.push(v)
    else if (Array.isArray(v)) v.forEach(walk)
    else if (v && typeof v === 'object') Object.values(v).forEach(walk)
    else if (typeof v === 'function') {
      try {
        out.push(String((v as (...a: string[]) => string)('Name', 'Name', 'Name')))
      } catch {
        /* a function with a different shape is covered by its own test */
      }
    }
  }
  walk(COPY)
  return out
}
