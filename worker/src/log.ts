/** Structured usage log (docs/16 §25). Operational metadata only: never prompts, answers, questions, images, keys or IPs. */
export interface LogEntry {
  event: 'spirit_request'
  requestId: string
  route: string
  status: number
  latencyMs: number
  task?: string
  mode?: string
  provider?: string
  model?: string
  cached?: boolean
  attempts?: number
  fallbackReason?: string
  inputTokens?: number
  outputTokens?: number
  guardrailBlocked?: boolean
  guardrailReasons?: string[]
  errorCode?: string
  promptVersion?: string
}

export type Logger = (entry: LogEntry) => void

export const consoleLogger: Logger = (entry) => {
  console.log(JSON.stringify(entry))
}
