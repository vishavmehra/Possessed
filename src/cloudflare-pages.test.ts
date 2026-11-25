/**
 * Tests for Cloudflare Pages _headers and _redirects configuration
 * These are static files in public/, so we read them from there
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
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

  it('has immutable caching for hashed Vite build output', () => {
    expect(headersContent).toContain('/assets/*.js')
    expect(headersContent).toContain('/assets/*.css')
    expect(headersContent).toContain('max-age=31536000, immutable')
  })

  it('has weekly revalidation for static assets', () => {
    expect(headersContent).toContain('/assets/demo/*')
    expect(headersContent).toContain('/assets/models/*')
    expect(headersContent).toContain('/mediapipe/*')
    expect(headersContent).toContain('/models/*')
    expect(headersContent).toContain('/mindar/*')
    expect(headersContent).toContain('max-age=604800, stale-while-revalidate=86400')
  })

  it('places specific /assets/demo/* before general /assets/*.js', () => {
    const demoIndex = headersContent.indexOf('/assets/demo/*')
    const jsIndex = headersContent.indexOf('/assets/*.js')
    expect(demoIndex).toBeLessThan(jsIndex)
  })

  it('places specific /assets/models/* before general /assets/*.js', () => {
    const modelsIndex = headersContent.indexOf('/assets/models/*')
    const jsIndex = headersContent.indexOf('/assets/*.js')
    expect(modelsIndex).toBeLessThan(jsIndex)
  })
})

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
