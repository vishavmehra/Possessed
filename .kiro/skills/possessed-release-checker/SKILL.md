---
name: possessed-release-checker
description: Verify release readiness before deployment. Use when preparing a build for production or checking deployment prerequisites.
version: "1.0.0"
---

## Purpose

Verify release readiness before deploying to Cloudflare Workers (the site Worker `app` and the Spirit Worker `possessed-spirit`).

## Pre-deploy checklist

### Code quality
- [ ] `npm run typecheck` passes
- [ ] `npm run typecheck:worker` passes
- [ ] `npm run lint` passes (or warnings documented)
- [ ] `node node_modules/vitest/vitest.mjs run` passes

### Security
- [ ] `npm run secret-scan` passes
- [ ] No API keys in browser code
- [ ] `worker/.dev.vars` not committed
- [ ] `.env` files not committed

### Build
- [ ] `npm run build` succeeds
- [ ] `dist/` contains expected files
- [ ] `npm run budget` passes (reads existing `dist/`)

### Environment
- [ ] Cloudflare secrets configured in Worker env
- [ ] KV namespaces, D1, R2 bindings set in `worker/wrangler.toml`

### Live smoke
- [ ] `https://app.possessed.workers.dev/` loads
- [ ] `https://app.possessed.workers.dev/api/health` returns OK
- [ ] Demo Crypt works offline (no camera, no network)

## Deploy order

1. **Build the frontend**
   ```bash
   npm run build
   ```

2. **Deploy the Spirit Router (Cloudflare Worker)**
   ```bash
   cd worker
   npx wrangler@4 deploy --config wrangler.toml
   cd ..
   ```

3. **Deploy the frontend (Cloudflare Pages)**
   ```bash
   npx wrangler@4 deploy
   ```

## Rollback

If deployment fails:
1. Check Cloudflare dashboard for error logs
2. Verify Worker env vars are set
3. Check KV/D1/R2 bindings
4. Revert to previous commit and redeploy

## Key files

| File | Purpose |
|------|---------|
| `package.json` | Build scripts |
| `worker/wrangler.toml` | Worker configuration |
| `public/_headers` | Cloudflare Pages headers |
| `scripts/bundle-budget.mjs` | Bundle size check |
| `scripts/secret-scan.mjs` | Secret exposure check |

## Commands

```bash
# Full verification
npm run verify

# Individual checks
npm run typecheck
npm run typecheck:worker
npm run lint
npm run test
npm run secret-scan
npm run budget
npm run build

# Deploy
npm run build
cd worker && npx wrangler@4 deploy --config wrangler.toml
cd .. && npx wrangler@4 deploy
```

## Smoke URLs

- App: https://app.possessed.workers.dev/
- Health: https://app.possessed.workers.dev/api/health
