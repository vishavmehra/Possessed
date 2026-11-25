// Flat ESLint config. Syntax-level typescript-eslint rules only (NOT type-aware: `tsc` already is the type gate,
// and type-aware linting multiplies CPU time). react-hooks: only the two classic rules — the v7 "recommended"
// preset also switches on the React Compiler rules (purity/refs/set-state-in-effect...), which are too noisy here.
import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'
import globals from 'globals'

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      '**/node_modules/**',
      'public/**',
      'mcp/dist/**',
      'worker/.wrangler/**',
      'scratch/**',
      'coverage/**',
      'test-results/**',
      'playwright-report/**',
      'tests/golden/**',
      'scripts/__fixtures__/**', // deliberately contains fake secrets
      '.remember/**',
    ],
    linterOptions: { reportUnusedDisableDirectives: 'warn' },
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    languageOptions: { globals: { ...globals.browser, ...globals.es2022 } },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/consistent-type-imports': ['warn', { prefer: 'type-imports', fixStyle: 'inline-type-imports' }],
      'no-console': ['warn', { allow: ['warn', 'error', 'info'] }],
    },
  },
  {
    // Cloudflare Worker + shared code: no DOM globals.
    files: ['worker/**/*.ts', 'shared/**/*.ts'],
    languageOptions: { globals: { ...globals.serviceworker, ...globals.es2022 } },
  },
  {
    // Node tooling.
    files: ['scripts/**/*.{js,mjs}', 'tests/**/*.ts', '*.config.{js,ts,mjs}', 'playwright.config.ts'],
    languageOptions: { globals: { ...globals.node, ...globals.es2022 } },
    rules: { 'no-console': 'off' },
  },
  {
    // Tests: relax.
    files: ['**/*.test.{ts,tsx}', 'tests/**/*.ts'],
    rules: { '@typescript-eslint/no-explicit-any': 'off', 'no-console': 'off' },
  },
)
