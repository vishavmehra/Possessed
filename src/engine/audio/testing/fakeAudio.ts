/**
 * A recording fake of the Web Audio API for Node tests. It is deliberately STRICT: it throws the same
 * errors a real browser throws for the mistakes procedural audio code typically makes
 * (exponential ramp to <= 0 / from <= 0, NaN values, stop() before start(), double start(), ...),
 * so a green test means the builder would not blow up in Chrome/Firefox/Safari.
 * Not shipped: nothing in the app imports this file.
 */
type Kind = 'set' | 'lin' | 'exp' | 'target' | 'curve'
export interface ParamEvent {
  kind: Kind
  value: number
  time: number
  extra?: number
}

export class FakeParam {
  value: number
  readonly events: ParamEvent[] = []
  constructor(
    readonly label: string,
    defaultValue: number,
    private readonly positiveOnly = false,
  ) {
    this.value = defaultValue
  }

  private check(v: number, t: number, what: string): void {
    if (!Number.isFinite(v)) throw new TypeError(`${this.label}.${what}: non-finite value ${v}`)
    if (!Number.isFinite(t) || t < 0) throw new RangeError(`${this.label}.${what}: bad time ${t}`)
    if (this.positiveOnly && v <= 0) throw new RangeError(`${this.label}.${what}: value must be > 0, got ${v}`)
  }
  private lastValue(): number {
    if (!this.events.length) return this.value
    let best = this.events[0]
    for (const e of this.events) if (e.time >= best.time) best = e
    return best.value
  }
  setValueAtTime(v: number, t: number) {
    this.check(v, t, 'setValueAtTime')
    this.events.push({ kind: 'set', value: v, time: t })
    this.value = v
    return this
  }
  linearRampToValueAtTime(v: number, t: number) {
    this.check(v, t, 'linearRampToValueAtTime')
    this.events.push({ kind: 'lin', value: v, time: t })
    return this
  }
  exponentialRampToValueAtTime(v: number, t: number) {
    this.check(v, t, 'exponentialRampToValueAtTime')
    if (v <= 0) throw new RangeError(`${this.label}: exponentialRamp target must be > 0, got ${v}`)
    const prev = this.lastValue()
    if (prev <= 0) throw new RangeError(`${this.label}: exponentialRamp from a value <= 0 (${prev}) is silent/undefined`)
    this.events.push({ kind: 'exp', value: v, time: t })
    return this
  }
  setTargetAtTime(target: number, start: number, timeConstant: number) {
    this.check(target, start, 'setTargetAtTime')
    if (!(timeConstant >= 0) || !Number.isFinite(timeConstant)) throw new RangeError(`${this.label}: bad timeConstant ${timeConstant}`)
    this.events.push({ kind: 'target', value: target, time: start, extra: timeConstant })
    return this
  }
  setValueCurveAtTime(values: ArrayLike<number>, t: number, duration: number) {
    if (!(duration > 0)) throw new RangeError(`${this.label}: curve duration must be > 0`)
    this.check(values[0] ?? 0, t, 'setValueCurveAtTime')
    this.events.push({ kind: 'curve', value: values[values.length - 1] ?? 0, time: t, extra: duration })
    return this
  }
  cancelScheduledValues(t: number) {
    this.check(0, t, 'cancelScheduledValues')
    for (let i = this.events.length - 1; i >= 0; i--) if (this.events[i].time >= t) this.events.splice(i, 1)
    return this
  }
  cancelAndHoldAtTime(t: number) {
    return this.cancelScheduledValues(t)
  }
  /** last scheduled setTarget target, or null */
  lastTarget(): number | null {
    for (let i = this.events.length - 1; i >= 0; i--) if (this.events[i].kind === 'target') return this.events[i].value
    return null
  }
}

export class FakeNode {
  readonly connections: FakeNode[] = []
  constructor(readonly context: FakeAudioContext) {}
  connect(dest: unknown, ..._rest: unknown[]) {
    if (dest instanceof FakeNode || dest instanceof FakeParam) {
      if (dest instanceof FakeNode) this.connections.push(dest)
      return dest
    }
    throw new TypeError('connect(): destination must be a node or param')
  }
  disconnect() {
    this.connections.length = 0
  }
}

export class FakeGain extends FakeNode {
  gain = new FakeParam('gain', 1)
}

export class FakeSource extends FakeNode {
  startTime: number | null = null
  stopTime: number | null = null
  start(when = 0, offset = 0, _duration?: number) {
    if (this.startTime !== null) throw new Error('InvalidStateError: start() called twice')
    if (!Number.isFinite(when) || when < 0) throw new RangeError(`start(): bad time ${when}`)
    if (!Number.isFinite(offset) || offset < 0) throw new RangeError(`start(): bad offset ${offset}`)
    this.startTime = when
  }
  stop(when = 0) {
    if (this.startTime === null) throw new Error('InvalidStateError: stop() before start()')
    if (!Number.isFinite(when) || when < 0) throw new RangeError(`stop(): bad time ${when}`)
    this.stopTime = this.stopTime === null ? when : Math.min(this.stopTime, when)
  }
}

export class FakeOscillator extends FakeSource {
  type: OscillatorType = 'sine'
  frequency = new FakeParam('osc.frequency', 440, true)
  detune = new FakeParam('osc.detune', 0)
}

export class FakeBuffer {
  readonly duration: number
  private readonly data: Float32Array[]
  constructor(
    readonly numberOfChannels: number,
    readonly length: number,
    readonly sampleRate: number,
  ) {
    this.duration = length / sampleRate
    this.data = Array.from({ length: numberOfChannels }, () => new Float32Array(length))
  }
  getChannelData(c: number): Float32Array {
    return this.data[c]
  }
}

export class FakeBufferSource extends FakeSource {
  buffer: FakeBuffer | null = null
  loop = false
  playbackRate = new FakeParam('buffer.playbackRate', 1)
  override start(when = 0, offset = 0, duration?: number) {
    if (this.buffer && offset >= this.buffer.duration && !this.loop) throw new RangeError('start(): offset beyond buffer')
    super.start(when, offset, duration)
  }
}

export class FakeBiquad extends FakeNode {
  type: BiquadFilterType = 'lowpass'
  frequency = new FakeParam('biquad.frequency', 350, true)
  Q = new FakeParam('biquad.Q', 1)
  gain = new FakeParam('biquad.gain', 0)
  detune = new FakeParam('biquad.detune', 0)
}
export class FakePanner extends FakeNode {
  pan = new FakeParam('pan', 0)
}
export class FakeConvolver extends FakeNode {
  buffer: FakeBuffer | null = null
  normalize = true
}
export class FakeShaper extends FakeNode {
  curve: Float32Array | null = null
  oversample: OverSampleType = 'none'
}
export class FakeCompressor extends FakeNode {
  threshold = new FakeParam('threshold', -24)
  knee = new FakeParam('knee', 30)
  ratio = new FakeParam('ratio', 12)
  attack = new FakeParam('attack', 0.003)
  release = new FakeParam('release', 0.25)
}

export class FakeAudioContext {
  currentTime = 0
  sampleRate = 44100
  state: 'suspended' | 'running' | 'closed' = 'suspended'
  onstatechange: (() => void) | null = null
  readonly destination = new FakeNode(this)
  readonly sources: FakeSource[] = []
  readonly gains: FakeGain[] = []
  /** when false, resume() leaves the context suspended (simulates a missing user gesture) */
  allowResume = true
  resumeCalls = 0
  suspendCalls = 0

  createGain() {
    const g = new FakeGain(this)
    this.gains.push(g)
    return g
  }
  createOscillator() {
    const o = new FakeOscillator(this)
    this.sources.push(o)
    return o
  }
  createBufferSource() {
    const s = new FakeBufferSource(this)
    this.sources.push(s)
    return s
  }
  createBiquadFilter() {
    return new FakeBiquad(this)
  }
  createStereoPanner() {
    return new FakePanner(this)
  }
  createConvolver() {
    return new FakeConvolver(this)
  }
  createWaveShaper() {
    return new FakeShaper(this)
  }
  createDynamicsCompressor() {
    return new FakeCompressor(this)
  }
  createBuffer(channels: number, length: number, sampleRate: number) {
    if (channels < 1 || length < 1 || sampleRate < 3000) throw new RangeError('createBuffer(): bad arguments')
    return new FakeBuffer(channels, length, sampleRate)
  }
  async resume() {
    this.resumeCalls++
    if (this.allowResume && this.state !== 'closed') {
      this.state = 'running'
      this.onstatechange?.()
    }
  }
  async suspend() {
    this.suspendCalls++
    if (this.state === 'running') {
      this.state = 'suspended'
      this.onstatechange?.()
    }
  }
  async close() {
    this.state = 'closed'
  }

  /** Cast helper: the builders are typed against the real DOM types. */
  asReal(): BaseAudioContext {
    return this as unknown as BaseAudioContext
  }
  asRealAudio(): AudioContext {
    return this as unknown as AudioContext
  }
}

/** Latest scheduled end time over all sources, and a check that every source was started and stopped. */
export function auditSources(ctx: FakeAudioContext, opts: { requireStop?: boolean } = {}): { lastStop: number; problems: string[] } {
  const problems: string[] = []
  let lastStop = 0
  ctx.sources.forEach((s, i) => {
    if (s.startTime === null) problems.push(`source #${i} never started`)
    if (opts.requireStop !== false) {
      if (s.stopTime === null) problems.push(`source #${i} never stopped`)
      else {
        lastStop = Math.max(lastStop, s.stopTime)
        if (s.startTime !== null && s.stopTime < s.startTime) problems.push(`source #${i} stops before it starts`)
      }
    }
  })
  return { lastStop, problems }
}
