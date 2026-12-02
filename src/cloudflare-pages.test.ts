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

describe('Content-Security-Policy in _headers', () => {
  const headersContent = readFileSync(join(publicDir, '_headers'), 'utf-8')
  const site = ruleHeaders(headersContent, '/*') ?? ''
  const csp = site.split('\n').find((l) => l.startsWith('Content-Security-Policy:')) ?? ''
  const directive = (name: string) => csp.replace('Content-Security-Policy:', '').split(';').map((d) => d.trim()).find((d) => d.startsWith(`${name} `)) ?? ''

  it('is enforced on every route and allows no inline or eval script', () => {
    expect(csp).not.toBe('')
    expect(directive('script-src')).toContain("'self'")
    expect(directive('script-src')).not.toContain("'unsafe-inline'")
    expect(directive('script-src')).not.toContain("'unsafe-eval'")
    expect(directive('object-src')).toBe("object-src 'none'")
  })

  it("keeps 'unsafe-inline' in style-src only (React <style>, Sonner, SVG style attributes)", () => {
    expect(directive('style-src')).toContain("'unsafe-inline'")
    expect(directive('default-src')).not.toContain("'unsafe-inline'")
  })

  it('leaves framing to X-Frame-Options so the widget can iframe /h/*', () => {
    expect(csp).not.toContain('frame-ancestors')
    expect(site).toContain('X-Frame-Options: SAMEORIGIN')
    expect(ruleHeaders(headersContent, '/h/*')).toContain('! X-Frame-Options')
  })

  it('connects only to an explicit allowlist of origins', () => {
    const allowed = new Set([
      "'self'",
      'blob:',
      'data:',
      'https://huggingface.co',
      'https://*.huggingface.co',
      'https://*.hf.co',
      'https://cdn.jsdelivr.net/npm/@huggingface/transformers@', // version checked below
    ])
    for (const src of directive('connect-src').split(/\s+/).slice(1)) {
      expect(allowed.has(src.replace(/@[\d.]+\/dist\/$/, '@')), `connect-src ${src}`).toBe(true)
    }
  })

  it('pins the jsdelivr onnxruntime path to the installed @huggingface/transformers version', () => {
    const installed = (JSON.parse(readFileSync(join(__dirname, '..', 'node_modules', '@huggingface', 'transformers', 'package.json'), 'utf-8')) as { version: string }).version
    const pinned = [...csp.matchAll(/cdn\.jsdelivr\.net\/npm\/@huggingface\/transformers@([\d.]+)\/dist\//g)].map((m) => m[1])
    expect(pinned.length).toBe(2) // script-src and connect-src
    for (const v of pinned) expect(v).toBe(installed)
  })

  it('sends no Referer from the Kokoro worker (Hugging Face 404s *.workers.dev referrers) without touching its caching', () => {
    const rule = ruleHeaders(headersContent, '/_app/kokoro.worker-*')
    expect(rule).toContain('! Referrer-Policy')
    expect(rule).toContain('Referrer-Policy: no-referrer')
    expect(rule).not.toContain('Cache-Control') // /_app/* already sets it; two Cache-Control values would be joined
    expect(existsSync(join(__dirname, 'workers', 'kokoro.worker.ts'))).toBe(true) // the build names its chunk kokoro.worker-<hash>.js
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

describe('Single-page-app fallback (Cloudflare Workers static assets)', () => {
  // Deep links like /possess/abc are served index.html by the Worker's assets config, not by a _redirects rule:
  // on Workers a catch-all `/* /index.html 200` rewrite would also catch JS and CSS requests.
  const wrangler = readFileSync(join(publicDir, '..', 'wrangler.jsonc'), 'utf-8')

  it('uses not_found_handling single-page-application', () => {
    expect(wrangler).toMatch(/"not_found_handling":\s*"single-page-application"/)
  })

  it('runs the edge script first only for /api/*', () => {
    expect(wrangler).toMatch(/"run_worker_first":\s*\[\s*"\/api\/\*"\s*\]/)
  })

  it('ships no catch-all _redirects rewrite', () => {
    expect(existsSync(join(publicDir, '_redirects'))).toBe(false)
  })
})
