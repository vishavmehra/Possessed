---
name: possessed-3d-reviewer
description: Review Three.js and character rendering implementation. Use when checking creature renderer, materials, animations, or WebGL performance.
version: "1.0.0"
---

## Purpose

Review Three.js / React Three Fiber implementation for correctness, performance, and consistency.

## Checklist

### Asset loading
- [ ] Heavy models lazy-loaded (not in initial bundle)
- [ ] GLB files optimized (see `public/assets/models/`)
- [ ] Loading states with `RitualLoader`
- [ ] Error handling for failed loads

### Rendering
- [ ] One 3D renderer: Three.js / R3F (no PixiJS without documented reason)
- [ ] Time-driven animations: pure function of `tMs` + pose (preview and MP4 export must match)
- [ ] Canvas gets `role="img"` + label and text equivalent
- [ ] Decorative canvas marked `aria-hidden`

### Performance
- [ ] Target ~60 FPS on mid-range devices
- [ ] Dispose GPU resources on unmount
- [ ] Pause inactive scenes
- [ ] Check `src/components/fx3d/quality.ts` for quality utilities

### Materials and lighting
- [ ] Materials follow token palette: `void crypt tomb slab bone ecto violet candy blood`
- [ ] Use `currentPalette()` from `@/styles/tokens` for Three.js/canvas
- [ ] Re-read palette on `useMidnight()` for Midnight Mode
- [ ] Lighting supports spooky atmosphere (candle-light, violet glow)

### Animation
- [ ] GSAP for cinematic timelines (summon lift, fusion, exorcism)
- [ ] Motion for component interaction (springs, layout, presence)
- [ ] Never both libraries on the same property
- [ ] Respect `useReducedMotion()` from `@/state/session`
- [ ] Reduced motion: glitch → opacity/colour, particles → static cue, tilt → static foil

### Shaders
- [ ] Shaders in `src/engine/shaders/`: holoFoil, midnightGrade, glitchPulse
- [ ] Particles in `src/engine/particles/`: seam, bolt, trail
- [ ] No hardcoded hex colours; use palette tokens

### Mobile
- [ ] Test on mobile viewport
- [ ] Fallback for missing WebGL/WebGPU
- [ ] Dispose audio and camera resources

## Key paths

| Area | Path |
|------|------|
| Creature renderer | `src/engine/creature/` |
| Rig | `src/engine/rig/` |
| Shaders | `src/engine/shaders/` |
| Particles | `src/engine/particles/` |
| FX components | `src/components/fx3d/` |
| Quality utilities | `src/components/fx3d/quality.ts` |

## Commands

```bash
npm run build
npm run typecheck
node node_modules/vitest/vitest.mjs run src/engine/creature src/engine/rig
```
