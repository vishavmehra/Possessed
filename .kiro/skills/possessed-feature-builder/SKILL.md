---
name: possessed-feature-builder
description: Implement a feature from its specification. Use when building new rituals, engine modules, or features defined in .kiro/specs/.
version: "1.0.0"
---

## Purpose

Implement a feature from its specification file in `.kiro/specs/<feature>/`.

## Workflow

1. **Read documentation**: Start with `.kiro/steering/*.md` (product, tech, structure, design-direction, quality-bar, working-agreement).
2. **Read the spec**: `.kiro/specs/<feature>/{requirements,design,tasks}.md`.
3. **Inspect existing code**: Check `src/rituals/<name>/`, `src/engine/<domain>/`, `shared/` for related modules.
4. **Confirm requirements**: Re-read the tasks file; clarify scope before coding.
5. **Plan**: List files to modify and create. Identify interfaces and risks.
6. **Implement**: Write code following the structure conventions (ritual UI in `src/rituals/`, reusable logic in `src/engine/`, shared contracts in `shared/`).
7. **Add tests**: Place `foo.test.ts` next to `foo.ts`. Use Vitest (node environment, no jsdom). Property tests with fast-check for invariants.
8. **Run checks**: 
   - `node node_modules/vitest/vitest.mjs run <paths>` (not `npx vitest`, it hangs on Windows)
   - `npm run typecheck` if allowed by the job
   - `npm run lint` if allowed by the job
9. **Report**: Files changed, commands run with real results, what could not be done, requests for other owners.

## Key paths

| Domain | Path |
|--------|------|
| Rituals | `src/rituals/<name>/<Name>Page.tsx` |
| Vision engine | `src/engine/vision/` |
| Voice engine | `src/engine/voice/` |
| Fusion engine | `src/engine/fusion/` |
| Reel engine | `src/engine/reel/` |
| AR engine | `src/engine/ar/` |
| Shared schemas | `shared/schemas.ts` (additive changes only) |
| Engine contracts | `src/engine/contracts.ts` |
| Persistence | `src/services/db.ts` |

## Rules

- Edit only files listed in YOUR FILES.
- TypeScript strict, no `any`.
- Validate external data with Zod schemas in `shared/schemas.ts`.
- Do not run git commands.
- Do not read `worker/.dev.vars` or `.env`.
- Keep logic DOM-free for testability (Vitest runs in node).
