// Flat ESLint config. Syntax-level typescript-eslint rules only (NOT type-aware: `tsc` already is the type gate,
// and type-aware linting multiplies CPU time). react-hooks: only the two classic rules — the v7 "recommended"
// preset also switches on the React Compiler rules (purity/refs/set-state-in-effect...), which are too noisy here.
//
// Severity policy: `error` = likely bug (undefined names, conditional hooks, fallthrough, redeclare...),
// `warn` = style / dead code. `npm run lint` fails on errors only.
import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'
import globals from 'globals'

export default tseslint.config(
  // Global ignores MUST be an object with ONLY `ignores` — adding any other key (e.g. linterOptions) turns it into a
  // per-config ignore and everything below gets linted anyway (that is how public/ minified vendor JS got scanned).
  {
    ignores: [
      'dist/**',
      '**/node_modules/**',
      'public/**', // vendored MindAR / MediaPipe wasm glue + Blender assets
      'mcp/dist/**',
      'widget/dist/**', // built widget bundle (copied to public/widget)
      'widget/scripts/**', // Node build script, not app code
      'worker/.wrangler/**',
      'scratch/**', // agents' throwaway scripts; gitignored
      'possessed-film/**', // submission media projects (gitignored)
      'possessed-walkthrough/**',
      'possessed-devpost/**',
      '_possessed_snapshots/**',
      'coverage/**',
      'test-results/**',
      'playwright-report/**',
      'tests/golden/**',
      'scripts/__fixtures__/**', // deliberately contains fake secrets
      '.remember/**',
      '.impeccable/**',
      '.claude/**',
    ],
  },
  { linterOptions: { reportUnusedDisableDirectives: 'warn' } },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    // Dead stores and unnecessary escapes are cosmetic; empty `catch {}` is a deliberate idiom here (best-effort cleanup,
    // lock files); `cond && fn()` statements are used throughout; text sanitizers legitimately match control characters,
    // zero-width characters and emoji sequences, which is what these three rules exist to question.
    rules: {
      'no-useless-assignment': 'warn',
      'no-useless-escape': 'warn',
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-control-regex': 'off',
      'no-misleading-character-class': 'off',
      'no-irregular-whitespace': ['error', { skipStrings: true, skipTemplates: true, skipRegExps: true, skipComments: true }],
      '@typescript-eslint/no-unused-expressions': ['error', { allowShortCircuit: true, allowTernary: true }],
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    languageOptions: { globals: { ...globals.browser, ...globals.es2022 } },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/consistent-type-imports': ['warn', { prefer: 'type-imports', fixStyle: 'inline-type-imports', disallowTypeAnnotations: false }],
      'no-console': ['warn', { allow: ['warn', 'error', 'info'] }],
    },
  },
  {
    // Cloudflare Worker + shared code: no DOM globals, and no React, so `use*` names are just names, not hooks.
    files: ['worker/**/*.ts', 'shared/**/*.ts'],
    languageOptions: { globals: { ...globals.serviceworker, ...globals.es2022 } },
    rules: { 'react-hooks/rules-of-hooks': 'off', 'react-hooks/exhaustive-deps': 'off' },
  },
  {
    // Node tooling: scripts, e2e tests, config files, the MCP server and Kiro hook scripts.
    files: ['scripts/**/*.{js,mjs,cjs}', 'tests/**/*.{ts,mjs}', '*.config.{js,ts,mjs}', 'playwright.config.ts', 'mcp/**/*.{js,mjs,ts}', '.kiro/scripts/**/*.{js,mjs}'],
    languageOptions: { globals: { ...globals.node, ...globals.es2022 } },
    rules: { 'no-console': 'off' },
  },
  {
    // MCP server and e2e tests are TypeScript but not React.
    files: ['mcp/**/*.ts', 'tests/**/*.ts', 'playwright.config.ts'],
    rules: { 'react-hooks/rules-of-hooks': 'off', 'react-hooks/exhaustive-deps': 'off' },
  },
  {
    // e2e specs call page.evaluate(() => window/document...): browser globals are legitimate there.
    files: ['tests/e2e/**/*.ts'],
    languageOptions: { globals: { ...globals.node, ...globals.browser, ...globals.es2022 } },
  },
  {
    // Tests: relax.
    files: ['**/*.test.{ts,tsx}', 'tests/**/*.ts'],
    rules: { '@typescript-eslint/no-explicit-any': 'off', 'no-console': 'off' },
  },
)
