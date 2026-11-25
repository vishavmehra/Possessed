/**
 * Security regressions for worker/src/config.ts and worker/wrangler.toml (docs/_handoff/SECURITY-REVIEW.md finding 2).
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { loadConfig } from './config'

/** value of ENVIRONMENT inside the top-level [vars] table, or undefined when the deploy config does not set it */
function committedEnvironment(): string | undefined {
  const toml = readFileSync(fileURLToPath(new URL('../wrangler.toml', import.meta.url)), 'utf8')
  const vars = /^\[vars\]\s*$([\s\S]*?)(?=^\[)/m.exec(toml)?.[1] ?? ''
  return /^\s*ENVIRONMENT\s*=\s*"([^"]*)"/m.exec(vars)?.[1]
}

describe('deploy mode (finding 2)', () => {
  it('the committed wrangler.toml deploys in production mode', () => {
    const value = committedEnvironment()
    expect(value, 'wrangler.toml [vars] must set ENVIRONMENT').toBeDefined()
    expect(loadConfig({ ENVIRONMENT: value }).production).toBe(true)
  })

  it('ENVIRONMENT fails closed: a typo or unknown value is production', () => {
    for (const v of ['production', 'Production ', 'prod', 'PROD', 'staging', 'live', 'developement']) {
      expect(loadConfig({ ENVIRONMENT: v }).production, v).toBe(true)
    }
  })

  it('only an explicit development value turns production off', () => {
    for (const v of ['development', 'Development', ' dev ', 'local']) {
      expect(loadConfig({ ENVIRONMENT: v }).production, v).toBe(false)
    }
  })

  it('property: any non-blank value other than development/dev/local is production', () => {
    const dev = new Set(['development', 'dev', 'local'])
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 24 }).filter((s) => s.trim() !== '' && !dev.has(s.trim().toLowerCase())),
        (v) => loadConfig({ ENVIRONMENT: v }).production === true,
      ),
      { numRuns: 300 },
    )
  })
})
