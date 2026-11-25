import { useEffect, useRef, useState } from 'react'
import { useCrypt } from '@/state/crypt'
import { loadImage } from '@/services/images'
import { spirit } from '@/services/spirit'
import { FusionRunError, checkFusionPair, runFusion, type FusionDeps, type FusionProgress, type FusionResult, type FusionSide } from '@/engine/fusion/runFusion'
import { persistFusion } from '@/engine/fusion/persist'
import { TABLE_NODES, fusedPlacement, parentPlacement } from '@/engine/fusion/table'
import type { FusionSource } from '@/engine/fusion/compose'

/** End-to-end sandbox for runFusion: real spirit client (offline spirit when the router is down), real canvas compose. Lab only. */

const BROKEN_SEAM = [{ x: 0, y: 0.3 }, { x: 0.8, y: 0.3 }, { x: 0.8, y: 0.6 }, { x: 0.2, y: 0.6 }, { x: 0.2, y: 0.45 }, { x: 1, y: 0.45 }]

const btn =
  'rounded-full border-[3px] border-bone px-4 py-1.5 font-display text-[11px] uppercase tracking-widest shadow-[3px_3px_0_0_#F4EFE6] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none disabled:cursor-not-allowed disabled:opacity-40'

const describe = (e: FusionProgress): string => {
  switch (e.stage) {
    case 'concept':
      return `concept · "${e.concept.name}" · spirit ${e.spirit.mode}${e.spirit.fallbackReason ? ` (${e.spirit.fallbackReason})` : ''}`
    case 'cutPlan':
      return 'cut plan received (unvalidated)'
    case 'validate':
      return e.usedDefault ? `validate · INVALID → deterministic default split · ${e.errors.join(' | ').slice(0, 110)}` : 'validate · plan ok'
    case 'combine':
      return `combine · ${e.size.w}×${e.size.h}px · seam ${e.seamPath.length} pts · polygon ${e.polygon.length} pts · ${e.style}`
    case 'creature':
      return `creature · ${e.creature.name} · ${e.creature.personalityCardId} · B weight ${e.blend.weight.toFixed(2)} (${e.blend.dominant} dominant)`
  }
}

export function RunFusionPanel() {
  const creatures = useCrypt((s) => s.creatures)
  const products = useCrypt((s) => s.products)
  const [ia, setIa] = useState('')
  const [ib, setIb] = useState('')
  const [broken, setBroken] = useState(false)
  const [running, setRunning] = useState(false)
  const [events, setEvents] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<FusionResult | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const [urls, setUrls] = useState<{ cutout: string; mask: string } | null>(null)
  const [sides, setSides] = useState<{ a: FusionSide | null; b: FusionSide | null }>({ a: null, b: null })
  const cleanRef = useRef<HTMLCanvasElement>(null)
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    if (!ia && creatures.length >= 2) {
      setIa(creatures[0].id)
      setIb(creatures[1].id)
    }
  }, [creatures, ia])

  // decode the two picked cutouts so checkFusionPair sees real pixels (the same check the Stitch lever will use)
  useEffect(() => {
    let dead = false
    const load = async (id: string): Promise<FusionSide | null> => {
      const creature = creatures.find((c) => c.id === id)
      const product = creature && products[creature.productId]
      if (!creature || !product) return null
      const cutout = (await loadImage(product.cutout).catch(() => undefined)) as FusionSource | undefined
      return { creature, product, cutout }
    }
    void Promise.all([load(ia), load(ib)]).then(([a, b]) => !dead && setSides({ a, b }))
    return () => {
      dead = true
    }
  }, [ia, ib, creatures, products])

  useEffect(() => {
    if (!result) return setUrls(null)
    const u = { cutout: URL.createObjectURL(result.cutoutBlob), mask: URL.createObjectURL(result.maskBlob) }
    setUrls(u)
    const c = cleanRef.current
    if (c) {
      c.width = result.size.w
      c.height = result.size.h
      c.getContext('2d')?.drawImage(result.canvas as CanvasImageSource, 0, 0)
    }
    return () => {
      URL.revokeObjectURL(u.cutout)
      URL.revokeObjectURL(u.mask)
    }
  }, [result])

  useEffect(() => () => abortRef.current?.abort(), [])

  const check = checkFusionPair(sides.a, sides.b)

  const run = async () => {
    if (!sides.a || !sides.b) return
    abortRef.current?.abort()
    const ac = new AbortController()
    abortRef.current = ac
    setRunning(true)
    setError(null)
    setResult(null)
    setSaved(null)
    setEvents([])
    const deps: FusionDeps = {
      onProgress: (e) => setEvents((l) => [...l, describe(e)]),
      ...(broken
        ? {
            fuse: async (req, o) => {
              const r = await spirit.fuse(req, o)
              return { ...r, data: { ...r.data, cutPlan: { ...r.data.cutPlan, seamPath: BROKEN_SEAM } } }
            },
          }
        : {}),
    }
    try {
      setResult(await runFusion(sides.a, sides.b, deps, ac.signal))
    } catch (e) {
      setError(e instanceof FusionRunError ? `${e.code}: ${e.reasons.join(' | ')}` : e instanceof Error ? e.message : String(e))
    } finally {
      setRunning(false)
    }
  }

  const persist = async () => {
    if (!result) return
    try {
      await persistFusion(result)
      setSaved(`saved to the local Crypt: ${result.creature.id} (parents untouched)`)
    } catch (e) {
      setSaved(`persist failed and was rolled back: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  const pick = (value: string, set: (v: string) => void, label: string) => (
    <label className="block">
      <span className="font-mono text-[11px] uppercase tracking-widest text-bone/70">{label}</span>
      <select className="mt-1 w-full rounded-full border-[3px] border-bone bg-void px-3 py-2 font-mono text-xs text-bone" value={value} onChange={(e) => set(e.target.value)}>
        {creatures.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
            {c.isDemo ? ' (demo)' : ''}
            {c.isFusion ? ' (fusion)' : ''}
          </option>
        ))}
      </select>
    </label>
  )

  const parentA = result && parentPlacement(sides.a?.product.cutoutSize ?? { w: 1, h: 1 }, TABLE_NODES.slot_A)
  const fused = result && fusedPlacement(result.size, result.seamPath)

  return (
    <section className="rounded-[20px] border-[3px] border-bone bg-crypt p-4 shadow-[5px_5px_0_0_#B6FF3B]" aria-labelledby="run-fusion-title">
      <h2 id="run-fusion-title" className="font-display text-xs uppercase tracking-[0.2em] text-ecto">
        runFusion · end to end
      </h2>
      <div className="mt-3 space-y-3">
        <div className="grid gap-3 md:grid-cols-2">
          {pick(ia, setIa, 'Creature A')}
          {pick(ib, setIb, 'Creature B')}
        </div>
        <label className="flex cursor-pointer items-center gap-2 font-mono text-[11px] uppercase tracking-widest text-bone/80">
          <input type="checkbox" className="size-4 accent-[#B6FF3B]" checked={broken} onChange={(e) => setBroken(e.target.checked)} />
          make the spirit return a self-crossing seam (F19 default split)
        </label>
        {!check.ok && (
          <p role="status" className="font-mono text-xs text-candy">
            blocked: {check.reasons.join(' | ')}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={`${btn} bg-ecto text-void`} disabled={!check.ok || running} onClick={() => void run()}>
            {running ? 'fusing…' : 'run fusion'}
          </button>
          <button type="button" className={`${btn} bg-void text-bone`} disabled={!running} onClick={() => abortRef.current?.abort()}>
            cancel
          </button>
          <button type="button" className={`${btn} bg-void text-bone`} disabled={!result} onClick={() => void persist()}>
            persist to local Crypt
          </button>
        </div>
        {error && (
          <p role="alert" className="font-mono text-sm text-blood">
            fusion failed (parents untouched): {error}
          </p>
        )}
        {saved && <p className="font-mono text-xs text-ecto">{saved}</p>}
        <ol className="space-y-0.5 font-mono text-[11px] text-bone/80" aria-label="fusion progress">
          {events.map((e, i) => (
            <li key={i}>
              <span className="text-ecto">{i + 1}.</span> {e}
            </li>
          ))}
        </ol>
        {result && (
          <>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-1 font-mono text-[11px] text-bone/80 md:grid-cols-3">
              <div>
                <dt className="text-bone/50">spirit</dt>
                <dd className={result.spirit.mode === 'offline' ? 'text-candy' : 'text-ecto'}>{result.spirit.mode === 'offline' ? 'offline spirit (not AI)' : result.spirit.mode}</dd>
              </div>
              <div>
                <dt className="text-bone/50">F19 fallback</dt>
                <dd>{result.fallback.used ? 'default split used' : 'AI plan applied'}</dd>
              </div>
              <div>
                <dt className="text-bone/50">creature</dt>
                <dd>
                  {result.creature.name} · {result.creature.personalityCardId} · isFusion {String(result.creature.isFusion)}
                </dd>
              </div>
              <div>
                <dt className="text-bone/50">parents</dt>
                <dd>{result.creature.parentCreatureIds.join(' + ')}</dd>
              </div>
              <div>
                <dt className="text-bone/50">polygon / seam</dt>
                <dd>
                  {result.polygon.length} pts / {result.seamPath.length} pts
                </dd>
              </div>
              <div>
                <dt className="text-bone/50">table (slot_A → seam_focus)</dt>
                <dd>
                  A {parentA?.center.map((v) => v.toFixed(2)).join(',')} · fused {fused?.center.map((v) => v.toFixed(2)).join(',')}
                </dd>
              </div>
            </dl>
            {result.warnings.length > 0 && <p className="font-mono text-[11px] text-candy">{result.warnings.join(' | ')}</p>}
            <div className="flex flex-wrap gap-4 font-mono text-[11px] text-bone/70">
              <figure>
                <div className="flex h-48 w-40 items-center justify-center overflow-hidden rounded-[14px] border-[3px] border-bone/40 bg-void">
                  <canvas ref={cleanRef} className="max-h-full max-w-full" aria-label="clean fused cutout (animate over this)" />
                </div>
                <figcaption className="mt-1">canvas (clean)</figcaption>
              </figure>
              <figure>
                <div className="flex h-48 w-40 items-center justify-center overflow-hidden rounded-[14px] border-[3px] border-bone/40 bg-void">
                  {urls && (
                    <div className="relative h-full w-full">
                      <img src={urls.cutout} alt="persisted cutout with baked stitches" className="h-full w-full object-contain" />
                      {/* same viewBox as the PNG + default xMidYMid meet = identical letterboxing to object-contain */}
                      <svg viewBox={`0 0 ${result.size.w} ${result.size.h}`} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
                        <polygon points={result.polygon.map((p) => `${p.x * result.size.w},${p.y * result.size.h}`).join(' ')} fill="none" stroke="#8B5CF6" strokeWidth="2" vectorEffect="non-scaling-stroke" />
                      </svg>
                    </div>
                  )}
                </div>
                <figcaption className="mt-1">cutoutBlob {Math.round(result.cutoutBlob.size / 1024)} KB + polygon</figcaption>
              </figure>
            </div>
          </>
        )}
      </div>
    </section>
  )
}
