/** Test helpers for the worker suites (not imported by production code). */
import {
  AskRequest,
  FuseRequest,
  IdentifyRequest,
  ProductIdentity,
  ScriptRequest,
  SpeakRequest,
} from '../../shared/schemas'
import type { Env, ExecutionContext } from './env'
import { createSpiritHandler } from './index'
import type { HandlerDeps } from './index'

export const GEMINI_KEY = 'AIzaTestGeminiKey_0123456789abcdef'
export const ANTHROPIC_KEY = 'sk-ant-test-anthropic-key-0123456789'
export const READ_TOKEN = 'whisper-read-token-0123456789'

/** 1x1 PNG */
export const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

export const identity = ProductIdentity.parse({
  category: 'ketchup bottle',
  productName: 'Red Squeeze',
  colors: ['#cc2222'],
  material: 'plastic',
  likelyUse: 'a condiment for food',
  visualDescription: 'a red squeeze bottle with a white cap',
  productFacts: [
    { key: 'Material', value: 'Recycled plastic bottle', source: 'user_provided', confidence: 1, verified: true },
    { key: 'Colour', value: 'Red', source: 'visible_text', confidence: 0.9, verified: true },
  ],
  confidence: 0.8,
  faceAnchor: { x: 0.5, y: 0.55, scale: 0.4 },
  defaultPersonality: 'dramatic-diva',
})
const identity2 = { ...identity, category: 'energy drink', productName: 'Volt Can', likelyUse: 'a drink for a boost of fun' }

export const REQ = {
  identify: IdentifyRequest.parse({ imageBase64: PNG_B64, mimeType: 'image/png', hint: 'red bottle' }),
  speak: SpeakRequest.parse({
    creature: { name: 'Rouge', personality: 'dramatic-diva', sliders: { drama: 90, sass: 50, energy: 60, spookiness: 10 }, language: 'en' },
    identity: { category: identity.category, productName: identity.productName, likelyUse: identity.likelyUse, productFacts: identity.productFacts },
    history: [],
    message: 'hello there',
  }),
  ask: AskRequest.parse({
    productId: 'p1',
    question: 'What material is it made of?',
    creature: { name: 'Rouge', personality: 'dramatic-diva', language: 'en' },
    identity,
  }),
  fuse: FuseRequest.parse({
    a: { name: 'Rouge', personality: 'dramatic-diva', identity },
    b: { name: 'Volt', personality: 'hype-monster', identity: identity2 },
  }),
  script: ScriptRequest.parse({
    format: 'roast_battle',
    hookStyle: 'joke',
    language: 'en',
    creatures: [
      { name: 'Rouge', personality: 'dramatic-diva', identity },
      { name: 'Volt', personality: 'hype-monster', identity: identity2 },
    ],
  }),
}
export type RouteName = keyof typeof REQ

/** what a well-behaved model returns for each task */
export const MODEL_OK = {
  identify: {
    category: 'ketchup bottle',
    productName: 'Red Squeeze',
    colors: ['#CC2222', '#FFFFFF'],
    likelyUse: 'a condiment for food',
    visualDescription: 'a red squeeze bottle with a white cap',
    productFacts: [{ key: 'printed name', value: 'Red Squeeze', source: 'visible_text', confidence: 0.9, verified: true }],
    confidence: 0.8,
    faceAnchor: { x: 0.5, y: 0.55, scale: 0.4, rotation: 0, confidence: 0.7 },
    defaultPersonality: 'dramatic-diva',
  },
  speak: { text: 'Hello, I am Rouge. Do mind the aura.', emotion: 'happy', language: 'en' },
  ask: {
    answer: 'Here is what I know: Material: Recycled plastic bottle.',
    supportingFacts: ['Material: Recycled plastic bottle'],
    confidence: 0.9,
    needsHumanReview: false,
    emotion: 'smug',
  },
  fuse: {
    name: 'Squeezolt',
    tagline: 'Sauce meets spark.',
    pitch: 'A squeeze bottle that gives you a jolt of fun.',
    features: ['Squeezable fun side', 'Can-shaped energy side', 'A visible seam between the two'],
    targetBuyer: 'snack lovers and thrill seekers',
    priceBand: 'Mid-range',
    collaborationReason: 'Both live on the snack aisle and both have strong personalities.',
    personalityName: 'Dramatic Monster',
    personalityDescription: 'Theatrical and loud at the same time.',
    personalityCardId: 'dramatic-diva',
    cutHint: { aRegion: 'top', proportionA: 0.5 },
  },
  script: {
    title: 'Rouge vs Volt',
    format: 'roast_battle',
    hookStyle: 'joke',
    targetDurationSeconds: 20,
    hook: 'Volt is so loud even the barcode winced.',
    scenes: [
      { sceneNumber: 1, durationSeconds: 4, speaker: 0, visualDescription: 'Rouge in a spotlight', dialogue: 'Volt is so loud even the barcode winced.', emotion: 'smug', cameraDirection: 'push_in', transition: 'cut', onScreenText: 'ROAST' },
      { sceneNumber: 2, durationSeconds: 5, speaker: 1, visualDescription: 'Volt bristles', dialogue: 'Says the bottle that needs a cap to calm down.', emotion: 'anger', cameraDirection: 'shake', transition: 'glitch' },
      { sceneNumber: 3, durationSeconds: 5, speaker: 0, visualDescription: 'Rouge laughs', dialogue: 'Rematch at the next restock.', emotion: 'laugh', cameraDirection: 'static', transition: 'flash' },
      { sceneNumber: 4, durationSeconds: 6, speaker: 1, visualDescription: 'Both at the end card', dialogue: 'Scan the pack and pick a side.', emotion: 'happy', cameraDirection: 'pull_out', transition: 'smoke' },
    ],
    caption: 'Two products, one shelf.',
    hashtags: ['#Possessed', '#RoastBattle'],
    callToAction: 'Scan the pack. Pick a side.',
    language: 'en',
  },
} as const

/* ───────────────────────── provider response builders ───────────────────────── */

const J = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
export const geminiOk = (obj: unknown) =>
  J({ candidates: [{ content: { parts: [{ text: typeof obj === 'string' ? obj : JSON.stringify(obj) }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 11, candidatesTokenCount: 7 } })
export const anthropicOk = (obj: unknown) =>
  J({ content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj) }], stop_reason: 'end_turn', usage: { input_tokens: 11, output_tokens: 7 } })
export const providerError = (status: number) => J({ error: { status: 'ERR', type: 'api_error', message: 'SECRET-PROVIDER-DETAIL' } }, status)

export interface Call {
  url: string
  headers: Record<string, string>
  body: string
}

/** fetch mock: `handler(call, n)` returns the provider response; every call is recorded */
export function mockFetch(handler: (call: Call, n: number) => Response | Promise<Response>) {
  const calls: Call[] = []
  const fetchImpl = async (url: string, init: RequestInit): Promise<Response> => {
    const call: Call = { url, headers: Object.fromEntries(Object.entries((init.headers ?? {}) as Record<string, string>)), body: String(init.body ?? '') }
    calls.push(call)
    const signal = init.signal as AbortSignal | undefined
    if (signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' })
    return handler(call, calls.length)
  }
  return { fetchImpl, calls }
}

export function ctxMock(): ExecutionContext & { settle(): Promise<void> } {
  const pending: Promise<unknown>[] = []
  return {
    waitUntil: (p) => void pending.push(p),
    settle: async () => void (await Promise.all(pending)),
  }
}

export interface Harness {
  handle: ReturnType<typeof createSpiritHandler>
  ctx: ReturnType<typeof ctxMock>
  logs: unknown[]
  send(method: string, path: string, body?: unknown, headers?: Record<string, string>, env?: Env): Promise<Response>
  post(path: string, body: unknown, headers?: Record<string, string>, env?: Env): Promise<Response>
}

export function harness(defaults: { env?: Env; deps?: HandlerDeps } = {}): Harness {
  const logs: unknown[] = []
  const handle = createSpiritHandler({ sleep: async () => undefined, log: (e) => void logs.push(e), now: () => 1_700_000_000_000, ...defaults.deps })
  const ctx = ctxMock()
  const send: Harness['send'] = (method, path, body, headers = {}, env) =>
    handle(
      new Request(`http://localhost:8787${path}`, {
        method,
        headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
        body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      }),
      env ?? defaults.env ?? {},
      ctx,
    )
  return { handle, ctx, logs, send, post: (path, body, headers, env) => send('POST', path, body, headers, env) }
}

/** asserts a text (response body, logs, ...) contains none of the configured secrets */
export function noSecrets(text: string): boolean {
  return ![GEMINI_KEY, ANTHROPIC_KEY, READ_TOKEN, 'SECRET-PROVIDER-DETAIL'].some((s) => text.includes(s))
}
