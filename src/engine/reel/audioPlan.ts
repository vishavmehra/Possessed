/**
 * Pure, DOM-free audio SCHEDULE for a reel: where dialogue clips start, which music notes play, which sound
 * effects land on transitions, and where the music ducks. audio.ts turns this into samples with an
 * OfflineAudioContext. Splitting the schedule from the synthesis keeps it deterministic and unit-testable in Node.
 * Music is ORIGINAL and procedural (a few oscillators + noise) — no third-party audio, no licensing question.
 */
import type { ReelFormat } from '@shared/schemas'
import { hash01, mulberry32 } from './math'
import type { ReelPlan, TimelineScene } from './types'

export type MusicVoice = 'kick' | 'snare' | 'hat' | 'bass' | 'lead' | 'bell' | 'pad'
export type SfxKind = 'pop' | 'boom' | 'whoosh' | 'zap' | 'glitch' | 'stitch-tick' | 'riser' | 'sting'

export interface MusicEvent {
  tMs: number
  durMs: number
  voice: MusicVoice
  /** MIDI note (ignored by drums) */
  midi: number
  gain: number
}
export interface SfxEvent {
  tMs: number
  durMs: number
  kind: SfxKind
  /** semitone offset / variation 0..1 */
  variant: number
  gain: number
}
export interface DialogueEvent {
  sceneIndex: number
  startMs: number
  /** hard stop (scene end minus tail) */
  stopMs: number
}
export interface DuckWindow {
  startMs: number
  endMs: number
}

export interface AudioSchedule {
  totalMs: number
  dialogue: DialogueEvent[]
  music: MusicEvent[]
  sfx: SfxEvent[]
  duck: DuckWindow[]
}

interface Mood {
  bpm: number
  root: number
  scale: number[]
  /** semitone offset of the chord root per bar (cycled) */
  prog: number[]
  kick: number[]
  snare: number[]
  hat: number[]
  bass: number[]
  /** how the lead plays: 'arp' every 2 steps, 'sparse' random bell hits, 'pluck' fixed steps */
  lead: { mode: 'arp' | 'sparse' | 'pluck'; steps: number[]; chance: number; octave: number }
  pad: boolean
  bassLong: boolean
}

const MOODS: Readonly<Record<ReelFormat, Mood>> = {
  roast_battle: {
    bpm: 124, root: 45, scale: [0, 3, 5, 7, 10], prog: [0, 0, 5, 7],
    kick: [0, 4, 8, 12], snare: [4, 12], hat: [2, 6, 10, 14], bass: [0, 3, 6, 8, 11, 14],
    lead: { mode: 'arp', steps: [0, 2, 4, 6, 8, 10, 12, 14], chance: 0.9, octave: 24 }, pad: false, bassLong: false,
  },
  fusion_birth: {
    bpm: 92, root: 40, scale: [0, 1, 4, 5, 7, 8, 10], prog: [0, 0, 1, 0],
    kick: [0, 10], snare: [8], hat: [3, 11], bass: [0],
    lead: { mode: 'sparse', steps: [2, 5, 7, 10, 13, 15], chance: 0.4, octave: 24 }, pad: true, bassLong: true,
  },
  product_confession: {
    bpm: 70, root: 43, scale: [0, 2, 3, 7, 8], prog: [0, 8, 5, 7],
    kick: [0], snare: [], hat: [], bass: [0],
    lead: { mode: 'sparse', steps: [4, 7, 10, 14], chance: 0.3, octave: 24 }, pad: true, bassLong: true,
  },
  launch_teaser: {
    bpm: 104, root: 41, scale: [0, 3, 5, 7, 10], prog: [0, 0, 8, 7],
    kick: [0, 6, 8, 14], snare: [12], hat: [2, 6, 10, 14], bass: [0, 2, 4, 6, 8, 10, 12, 14],
    lead: { mode: 'arp', steps: [0, 3, 6, 9, 12], chance: 0.85, octave: 24 }, pad: true, bassLong: false,
  },
  customer_qa: {
    bpm: 112, root: 48, scale: [0, 2, 4, 7, 9], prog: [0, 5, 7, 0],
    kick: [0, 8], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14], bass: [0, 6, 8, 14],
    lead: { mode: 'pluck', steps: [2, 5, 7, 10, 13], chance: 0.85, octave: 12 }, pad: false, bassLong: false,
  },
}

export const moodFor = (format: ReelFormat): Mood => MOODS[format]

/** Original procedural music bed, deterministic for (format, totalMs, seed). */
export const planMusic = (format: ReelFormat, totalMs: number, seed: number): MusicEvent[] => {
  const m = MOODS[format]
  const rnd = mulberry32(seed ^ 0x51ed)
  const stepMs = 60000 / m.bpm / 4
  const steps = Math.floor(totalMs / stepMs)
  const out: MusicEvent[] = []
  for (let n = 0; n < steps; n++) {
    const bar = Math.floor(n / 16)
    const s = n % 16
    const tMs = Math.round(n * stepMs)
    const chord = m.root + (m.prog[bar % m.prog.length] ?? 0)
    if (m.kick.includes(s)) out.push({ tMs, durMs: 180, voice: 'kick', midi: 0, gain: 0.95 })
    if (m.snare.includes(s)) out.push({ tMs, durMs: 140, voice: 'snare', midi: 0, gain: 0.55 })
    if (m.hat.includes(s)) out.push({ tMs, durMs: 50, voice: 'hat', midi: 0, gain: 0.22 + 0.08 * hash01(n, seed, 2) })
    if (m.bass.includes(s)) {
      const deg = m.scale[Math.floor(rnd() * 2) % m.scale.length] ?? 0
      out.push({
        tMs,
        durMs: m.bassLong ? Math.round(stepMs * 12) : Math.round(stepMs * 1.6),
        voice: 'bass',
        midi: chord + (m.bassLong ? 0 : deg),
        gain: 0.62,
      })
    }
    if (m.pad && s === 0 && bar % 2 === 0) {
      for (const iv of [0, m.scale[2] ?? 7, m.scale[3] ?? 7]) {
        out.push({ tMs, durMs: Math.round(stepMs * 30), voice: 'pad', midi: chord + 12 + iv, gain: 0.16 })
      }
    }
    const L = m.lead
    if (L.steps.includes(s) && rnd() < L.chance) {
      const idx = L.mode === 'arp' ? (n >> 1) % m.scale.length : Math.floor(rnd() * m.scale.length)
      out.push({
        tMs,
        durMs: Math.round(stepMs * (L.mode === 'sparse' ? 5 : 1.4)),
        voice: L.mode === 'sparse' ? 'bell' : 'lead',
        midi: chord + L.octave + (m.scale[idx] ?? 0),
        gain: L.mode === 'sparse' ? 0.3 : 0.26,
      })
    }
  }
  return out.sort((a, b) => a.tMs - b.tMs || a.voice.localeCompare(b.voice))
}

const sfxForTransition = (kind: string, atMs: number, ms: number): SfxEvent[] => {
  switch (kind) {
    case 'smoke':
      return [{ tMs: Math.max(0, atMs - ms / 2), durMs: ms + 200, kind: 'whoosh', variant: 0, gain: 0.8 }]
    case 'flash':
      return [{ tMs: Math.max(0, atMs - 40), durMs: 420, kind: 'zap', variant: 0, gain: 0.8 }]
    case 'glitch':
      return [{ tMs: Math.max(0, atMs - ms / 2), durMs: ms, kind: 'glitch', variant: 0, gain: 0.7 }]
    case 'stitch': {
      const n = 8
      return Array.from({ length: n }, (_, i) => ({
        tMs: Math.max(0, Math.round(atMs - ms / 2 + (i * ms) / n)),
        durMs: 60,
        kind: 'stitch-tick' as const,
        variant: i / n,
        gain: 0.55,
      }))
    }
    default:
      return [{ tMs: atMs, durMs: 90, kind: 'pop', variant: 0, gain: 0.6 }]
  }
}

export const planAudio = (plan: ReelPlan): AudioSchedule => {
  const tl = plan.timeline
  const dialogue: DialogueEvent[] = []
  const duck: DuckWindow[] = []
  const sfx: SfxEvent[] = [{ tMs: 60, durMs: 700, kind: 'boom', variant: 0, gain: 0.9 }]

  tl.scenes.forEach((s: TimelineScene) => {
    if (s.speechEndMs > s.speechStartMs && plan.dialogueBuffers[s.index]) {
      dialogue.push({ sceneIndex: s.index, startMs: s.speechStartMs, stopMs: s.speechEndMs })
      duck.push({ startMs: Math.max(0, s.speechStartMs - 60), endMs: s.speechEndMs + 160 })
    }
  })
  for (const tr of tl.transitions) {
    const isEnd = tr.toIndex === tl.scenes.length
    if (isEnd) {
      sfx.push({ tMs: Math.max(0, tr.atMs - 900), durMs: 900, kind: 'riser', variant: 0, gain: 0.5 })
      sfx.push({ tMs: tr.atMs, durMs: 1400, kind: 'sting', variant: 0, gain: 0.85 })
    } else {
      sfx.push(...sfxForTransition(tr.kind, tr.atMs, tr.ms))
    }
  }
  sfx.sort((a, b) => a.tMs - b.tMs || a.kind.localeCompare(b.kind))

  return {
    totalMs: tl.totalMs,
    dialogue,
    music: planMusic(plan.script.format, tl.totalMs, plan.seed),
    sfx,
    duck,
  }
}

export const midiToHz = (m: number): number => 440 * 2 ** ((m - 69) / 12)
