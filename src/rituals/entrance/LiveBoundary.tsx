import { Component, type ReactNode } from 'react'

/**
 * Keeps a live exhibit (WebGL creature, fusion canvas, thumbs) from taking the whole Entrance down: a failed WebGL
 * context or engine error renders `fallback` in place (CLAUDE.md §13.3: no hardware feature is required for the page).
 */
export class LiveBoundary extends Component<{ fallback: ReactNode; children: ReactNode; onError?: (e: unknown) => void }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: unknown) {
    console.warn('[entrance] a live exhibit failed and fell back to its static view:', error instanceof Error ? error.message : error)
    this.props.onError?.(error)
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}
