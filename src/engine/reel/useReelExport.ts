/**
 * useReelExport(plan): capability probe + soundtrack mix + MP4 export state machine for the Unleash screens.
 * One export at a time. Starting again after an error or cancel is the retry path. Unmounting or swapping the plan
 * aborts a running export and revokes the result's object URL.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { mixReelAudio } from './audio'
import {
  checkExportSupport,
  exportReel,
  ReelExportError,
  type ExportErrorCode,
  type ExportProgress,
  type ExportResult,
  type ExportSupport,
} from './export'
import type { ReelPlan } from './types'

export type ReelMixState =
  | { status: 'idle' }
  | { status: 'mixing' }
  | { status: 'ready'; buffer: AudioBuffer; musicSource: string }
  | { status: 'error'; message: string }

export type ReelExportState =
  | { status: 'idle' }
  | { status: 'running'; progress: ExportProgress | null }
  | { status: 'done'; result: ExportResult; url: string }
  | { status: 'error'; code: ExportErrorCode; message: string; cancelled: boolean }

export interface UseReelExportOptions {
  /** AudioBuffer = use this bed; null = built-in procedural bed; omit = audio-engine bed for the format (falls back to built-in). Keep it referentially stable. */
  musicBed?: AudioBuffer | null
}

export interface ReelExportController {
  /** null while the encoder probe runs */
  support: ExportSupport | null
  mix: ReelMixState
  state: ReelExportState
  canStart: boolean
  /** UI-ready reason `canStart` is false, else null */
  blockedReason: string | null
  start: () => Promise<void>
  cancel: () => void
  /** dismiss a result or error (revokes the blob URL) */
  reset: () => void
}

export const useReelExport = (plan: ReelPlan | null, options: UseReelExportOptions = {}): ReelExportController => {
  const musicBed = options.musicBed
  const [support, setSupport] = useState<ExportSupport | null>(null)
  const [mix, setMix] = useState<ReelMixState>({ status: 'idle' })
  const [state, setState] = useState<ReelExportState>({ status: 'idle' })
  const abortRef = useRef<AbortController | null>(null)
  const urlRef = useRef<string | null>(null)

  const revoke = useCallback(() => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current)
    urlRef.current = null
  }, [])

  useEffect(() => {
    let alive = true
    void checkExportSupport().then((s) => alive && setSupport(s))
    return () => {
      alive = false
    }
  }, [])

  // soundtrack for preview + export; a new plan invalidates the mix, any running export and any finished file
  useEffect(() => {
    abortRef.current?.abort()
    abortRef.current = null // stale export callbacks compare against this and stay silent
    revoke()
    setState({ status: 'idle' })
    if (!plan) {
      setMix({ status: 'idle' })
      return
    }
    let alive = true
    setMix({ status: 'mixing' })
    mixReelAudio(plan, { musicBed })
      .then((m) => alive && setMix({ status: 'ready', buffer: m.buffer, musicSource: m.musicSource }))
      .catch((e) => alive && setMix({ status: 'error', message: e instanceof Error ? e.message : String(e) }))
    return () => {
      alive = false
    }
  }, [plan, musicBed, revoke])

  useEffect(
    () => () => {
      abortRef.current?.abort()
      abortRef.current = null
      revoke()
    },
    [revoke],
  )

  const running = state.status === 'running'
  const blockedReason = !plan
    ? 'Waiting for creatures'
    : !support
      ? 'Checking encoder support'
      : !support.supported
        ? support.note
        : mix.status === 'mixing'
          ? 'Soundtrack is still mixing'
          : running
            ? 'Export in progress'
            : null

  const start = useCallback(async () => {
    if (!plan || running) return
    revoke()
    const ac = new AbortController()
    abortRef.current = ac
    setState({ status: 'running', progress: null })
    try {
      const result = await exportReel(plan, {
        signal: ac.signal,
        // a failed mix is not retried here: exportReel mixes once itself and degrades to "no sound track" with a warning
        audio: mix.status === 'ready' ? mix.buffer : undefined,
        musicBed,
        onProgress: (progress) => {
          if (abortRef.current === ac) setState({ status: 'running', progress })
        },
      })
      if (abortRef.current !== ac) return // plan changed or unmounted mid-export: drop the result
      if (ac.signal.aborted) {
        // cancelled in the last instant after the file was already finished: honour the cancel
        setState({ status: 'error', code: 'cancelled', message: 'Export cancelled.', cancelled: true })
        return
      }
      const url = URL.createObjectURL(result.blob)
      urlRef.current = url
      setState({ status: 'done', result, url })
    } catch (e) {
      if (abortRef.current !== ac) return
      const err = e instanceof ReelExportError ? e : null
      setState({
        status: 'error',
        code: err?.code ?? 'encode_failed',
        message: err?.message ?? (e instanceof Error ? e.message : String(e)),
        cancelled: err?.code === 'cancelled',
      })
    }
  }, [plan, running, mix, musicBed, revoke])

  const cancel = useCallback(() => abortRef.current?.abort(), [])
  const reset = useCallback(() => {
    revoke()
    setState({ status: 'idle' })
  }, [revoke])

  return { support, mix, state, canStart: blockedReason === null, blockedReason, start, cancel, reset }
}
