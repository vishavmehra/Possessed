// Runs before any module (index.html loads it as a classic `defer` script ahead of the module entry).
// Zod 4 probes for eval with `new Function("")` when it builds its first object schema. Under a CSP without
// 'unsafe-eval' that probe throws (zod catches it and falls back to the interpreter) but the browser still logs a
// securitypolicyviolation and a console error. `jitless` makes zod skip the probe. Set on zod's global config object
// (the one `z.config()` writes to) because a `z.config()` call in main.tsx can run AFTER the chunk that builds the
// first schemas, depending on how the bundler orders chunks.
globalThis.__zod_globalConfig = Object.assign(globalThis.__zod_globalConfig || {}, { jitless: true })
