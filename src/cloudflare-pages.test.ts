/**
 * Tests for Cloudflare Pages _headers and _redirects configuration
 * These are static files in public/, so we read them from there
 */
import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync } from 'fs'
import { join } from 'path'

const publicDir = join(__dirname, '..', 'public')

describe('Cloudflare Pages _headers', () => {
  const headersPath = join(publicDir, '_headers')
  const headersContent = readFileSync(headersPath, 'utf-8')

  it('has security headers for all routes', () => {
    expect(headersContent).toContain('X-Content-Type-Options: nosniff')
    expect(headersContent).toContain('Referrer-Policy: strict-origin-when-cross-origin')
    expect(headersContent).toContain('Permissions-Policy: camera=(self), microphone=(self)')
  })

  it('has immutable caching for hashed Vite build output under /_app/*', () => {
    const rule = ruleHeaders(headersContent, '/_app/*')
    expect(rule).toContain('Cache-Control: public, max-age=31536000, immutable')
  })

  it('does not use extension splats like /assets/*.js', () => {
    expect(headersContent).not.toMatch(/^\/assets\/\*\.\w+\s*$/m)
  })

  it('never marks the non-hashed public /assets/ files immutable', () => {
    for (const path of ['/assets/demo/*', '/assets/models/*']) {
      expect(ruleHeaders(headersContent, path)).not.toContain('immutable')
    }
    expect(ruleHeaders(headersContent, '/assets/*')).toBeUndefined()
  })

  it('has weekly revalidation for static assets', () => {
    expect(headersContent).toContain('/assets/demo/*')
    expect(headersContent).toContain('/assets/models/*')
    expect(headersContent).toContain('/mediapipe/*')
    expect(headersContent).toContain('/models/*')
    expect(headersContent).toContain('/mindar/*')
    expect(headersContent).toContain('max-age=604800, stale-while-revalidate=86400')
  })

})

describe('Vite build output location', () => {
  it('emits hashed files to _app/ (matches the /_app/* rule)', () => {
    const config = readFileSync(join(__dirname, '..', 'vite.config.ts'), 'utf-8')
    expect(config).toMatch(/assetsDir:\s*'_app'/)
  })

  it('has no public/_app folder that would be cached as immutable', () => {
    expect(existsSync(join(publicDir, '_app'))).toBe(false)
  })
})

/** Header lines of the rule whose path line is exactly `path`, or undefined if there is no such rule. */
function ruleHeaders(content: string, path: string): string | undefined {
  const lines = content.split(/\r?\n/)
  const start = lines.findIndex((l) => l.trim() === path)
  if (start < 0) return undefined
  const out: string[] = []
  for (const line of lines.slice(start + 1)) {
    if (!/^\s+\S/.test(line)) break
    out.push(line.trim())
  }
  return out.join('\n')
}

describe('Cloudflare Pages _redirects', () => {
  const redirectsPath = join(publicDir, '_redirects')
  const redirectsContent = readFileSync(redirectsPath, 'utf-8')

  it('has SPA fallback rule for all routes', () => {
    expect(redirectsContent).toContain('/* /index.html 200')
  })

  it('uses 200 status (not 301/302) to preserve URL in browser', () => {
    const line = redirectsContent.split('\n').find(l => l.includes('/index.html'))
    expect(line).toContain(' 200')
    expect(line).not.toContain(' 301')
    expect(line).not.toContain(' 302')
  })
})
