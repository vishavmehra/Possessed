/**
 * Ask the product (F34) + anonymous Whispers (F35): question > Spirit Router (or the labelled offline spirit) >
 * guardrail re-check > caption > voice with lip-sync > (only with consent, only for real shoppers) whisper log.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { BrandProfile, Creature, Emotion, Language, Product, SpiritMode } from '@shared/schemas'
import { checkText } from '@shared/guardrails'
import { receiptFor, type FactReceipt } from '@shared/receipts'
import { spirit, SpiritError } from '@/services/spirit'
import { db, newId, nowIso } from '@/services/db'
import { createSpeech, stopAllSpeech, voiceFor, type VoiceHandle } from '@/engine/voice'
import { useDuck, useSfx } from '@/engine/audio'
import { useMidnight, useSession } from '@/state/session'
import { bumpPossession } from '@/state/possession'
import { buildAskRequest, buildWhisper, groundedFacts } from './lib'

export type WhisperStatus = 'shared' | 'local' | 'failed' | 'private' | 'test' | 'pending'

export interface AnswerMeta {
  mode: SpiritMode
  fallbackReason?: string
  /** the router or our own guardrail check rewrote part of the answer */
  rewritten: boolean
  /** no product fact supports the answer */
  offLabel: boolean
  /** Fact Receipt: the label facts the answer cited (only facts we sent), the guardrail outcome and the spirit mode */
  receipt: FactReceipt
  whisper: WhisperStatus
}

export interface Line {
  id: string
  who: 'shopper' | 'creature'
  text: string
  meta?: AnswerMeta
  cancelled?: boolean
}

export type AskPhase = 'idle' | 'thinking' | 'voicing' | 'speaking'

export interface VoiceInfo {
  engineId: VoiceHandle['engineId']
  syncQuality: VoiceHandle['syncQuality']
  note?: string
}

const OFF_LABEL: Record<Language, string> = {
  en: 'I do not have that information on my label yet.',
  hinglish: 'Yeh information abhi mere label par nahi hai.',
  hi: 'à¤¯à¤¹ à¤œà¤¾à¤¨à¤•à¤¾à¤°à¥€ à¤…à¤­à¥€ à¤®à¥‡à¤°à¥‡ à¤²à¥‡à¤¬à¤² à¤ªà¤° à¤¨à¤¹à¥€à¤‚ à¤¹à¥ˆà¥¤',
}

export function useAsk(o: { creature: Creature; product: Product; brand: BrandProfile | null; language: Language; preview: boolean }) {
  const { creature, product, brand, language, preview } = o
  const [lines, setLines] = useState<Line[]>([])
  const [phase, setPhase] = useState<AskPhase>('idle')
  const [speech, setSpeech] = useState<VoiceHandle | null>(null)
  const [voice, setVoice] = useState<VoiceInfo | null>(null)
  const [voiceProblem, setVoiceProblem] = useState<string | null>(null)
  const [emotion, setEmotion] = useState<Emotion | undefined>(undefined)
  const ctl = useRef<AbortController | null>(null)
  const speechRef = useRef<VoiceHandle | null>(null)
  const muted = useSession((s) => s.muted)
  const midnight = useMidnight()
  const play = useSfx()
  useDuck(phase === 'speaking')

  const patchLine = (id: string, patch: Partial<Line> | ((l: Line) => Partial<Line>)) =>
    setLines((ls) => ls.map((l) => (l.id === id ? { ...l, ...(typeof patch === 'function' ? patch(l) : patch) } : l)))

  const dropSpeech = () => {
    speechRef.current?.dispose()
    speechRef.current = null
    setSpeech(null)
  }

  useEffect(() => {
    speechRef.current?.setMuted(muted)
  }, [muted])

  // release everything on unmount and when the tab hides (no voice keeps talking in a background tab)
  useEffect(() => {
    const onHide = () => {
      if (document.hidden) {
        ctl.current?.abort()
        speechRef.current?.stop()
      }
    }
    document.addEventListener('visibilitychange', onHide)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      ctl.current?.abort()
      speechRef.current?.dispose()
      stopAllSpeech()
    }
  }, [])

  const ask = useCallback(
    async (question: string, share: boolean) => {
      const typed = question.trim()
      if (!typed) return
      ctl.current?.abort()
      const c = new AbortController()
      ctl.current = c
      dropSpeech()
      stopAllSpeech()
      setVoiceProblem(null)

      const { req } = buildAskRequest({ product, creature, question: typed, language, brand })
      const qid = newId('q')
      setLines((ls) => [...ls, { id: qid, who: 'shopper', text: typed }])
      if (!req.question.trim()) {
        setLines((ls) => [...ls, { id: newId('a'), who: 'creature', text: 'I could not read that question. Try asking it another way.' }])
        play('uiError')
        return
      }
      if (preview) bumpPossession('chat')
      setPhase('thinking')

      let r
      try {
        r = await spirit.ask(req, { signal: c.signal })
      } catch (e) {
        if (ctl.current === c) setPhase('idle')
        if (e instanceof SpiritError && e.code === 'ABORTED') {
          patchLine(qid, { cancelled: true })
          return
        }
        setLines((ls) => [...ls, { id: newId('a'), who: 'creature', text: 'I could not read that question. Try asking it another way.' }])
        play('uiError')
        return
      }
      if (c.signal.aborted) return

      // defence in depth: the router already guards, we check again against the same facts before showing or speaking
      const facts = [...groundedFacts(product), ...(brand?.facts ?? [])]
      const g = checkText(r.data.answer, { facts, brand: brand ?? undefined, language, mode: 'reply' })
      const answer = g.safeText.trim() || OFF_LABEL[language]
      const aid = newId('a')
      // a client-side block also drops citations (a label line under a hedge would imply the label backs the hedge)
      const guard = !g.ok && g.blocked ? { blocked: true, reasons: g.reasons } : (r.data.guardrail ?? r.guardrail ?? (!g.ok ? { blocked: false, reasons: g.reasons } : undefined))
      const receipt = receiptFor(facts, r.data.supportingFacts, guard, r.mode)
      const meta: AnswerMeta = {
        mode: r.mode,
        fallbackReason: r.fallbackReason,
        rewritten: receipt.rewritten,
        offLabel: !receipt.covered,
        receipt,
        whisper: preview ? 'test' : share ? 'pending' : 'private',
      }
      setLines((ls) => [...ls, { id: aid, who: 'creature', text: answer, meta }])
      setEmotion(r.data.emotion)

      if (!preview && share) {
        void (async () => {
          const w = buildWhisper({ id: newId('whisper'), productId: product.id, question: typed, answer, language, createdAt: nowIso() })
          if (!w) return patchLine(aid, (l) => ({ meta: { ...l.meta!, whisper: 'failed' } }))
          try {
            await db.whispers.put(w)
            const res = await spirit.logWhisper({ productId: w.productId, question: w.question, answer: w.answer, language: w.language, topicId: w.topicId })
            // one question, one row: take the router's id so the Live wall's poll recognises this row instead of storing a second copy
            const rid = res.data.stored ? res.data.id : undefined
            if (rid && rid !== w.id) {
              await db
                .transaction('rw', db.whispers, async () => {
                  await db.whispers.delete(w.id)
                  await db.whispers.put({ ...w, id: rid })
                })
                .catch(() => undefined)
            }
            patchLine(aid, (l) => ({ meta: { ...l.meta!, whisper: res.data.stored ? 'shared' : 'local' } }))
          } catch {
            patchLine(aid, (l) => ({ meta: { ...l.meta!, whisper: 'failed' } }))
          }
        })()
      }

      setPhase('voicing')
      try {
        const { options } = voiceFor(creature.personalityCardId, language, { sliders: creature.sliders, midnight: midnight || creature.cursedVariant })
        const h = await createSpeech(answer, { ...creature.voiceConfig, language }, { ...options, muted })
        if (c.signal.aborted) {
          h.dispose()
          return
        }
        speechRef.current = h
        setSpeech(h)
        setVoice({ engineId: h.engineId, syncQuality: h.syncQuality, note: h.note })
        if (h.engineId === 'silent' && !muted) setVoiceProblem('Voice unavailable here. Reading the caption instead.')
        setPhase('speaking')
        await h.play()
        setVoice({ engineId: h.engineId, syncQuality: h.syncQuality, note: h.note }) // boundary events may have upgraded the sync quality
      } catch {
        if (!c.signal.aborted) setVoiceProblem('Voice unavailable here. Reading the caption instead.')
      } finally {
        if (ctl.current === c) setPhase('idle')
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [product, creature, brand, language, preview, muted, midnight, play],
  )

  const cancel = useCallback(() => {
    ctl.current?.abort()
    speechRef.current?.stop()
    setPhase('idle')
  }, [])

  return { lines, phase, speech, voice, voiceProblem, emotion, ask, cancel, getSpeech: () => speechRef.current }
}
