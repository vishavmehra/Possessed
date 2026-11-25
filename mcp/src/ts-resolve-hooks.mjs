/**
 * Node module-resolution hook so the MCP server can import the repo's TypeScript SOURCE directly
 * (shared/**, src/engine/voice/visemes.ts, src/data/*.ts) with no build step.
 *
 * Why it is needed: the repo is bundler-style TypeScript. Relative imports have no file extension
 * ('../schemas'), directory imports rely on index files, and a few files use the '@shared/' and '@/'
 * path aliases. Node (type stripping, built in since 22.18 / 24) only runs a .ts file when the import
 * names it exactly, so this hook adds the missing pieces:
 *   '@shared/x' -> <repo>/shared/x      '@/x' -> <repo>/src/x
 *   './x' | '../x' -> ./x.ts | ./x.tsx | ./x/index.ts   (only when the file really exists)
 * Everything else (bare packages, node: builtins, URLs) is left to Node.
 */
import { existsSync, statSync } from 'node:fs'
import { dirname, resolve as resolvePath } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const REPO_ROOT = resolvePath(dirname(fileURLToPath(import.meta.url)), '..', '..')
const EXTS = ['.ts', '.tsx']

const isFile = (p) => {
  try {
    return statSync(p).isFile()
  } catch {
    return false
  }
}

/** first existing candidate for a path without (or with a wrong) extension, or null */
function probe(base) {
  if (isFile(base)) return base
  for (const e of EXTS) if (isFile(base + e)) return base + e
  if (existsSync(base)) for (const e of EXTS) if (isFile(resolvePath(base, 'index' + e))) return resolvePath(base, 'index' + e)
  return null
}

export async function resolve(specifier, context, nextResolve) {
  let target = null
  if (specifier.startsWith('@shared/')) target = probe(resolvePath(REPO_ROOT, 'shared', specifier.slice('@shared/'.length)))
  else if (specifier.startsWith('@/')) target = probe(resolvePath(REPO_ROOT, 'src', specifier.slice(2)))
  else if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:')) {
    const parent = fileURLToPath(context.parentURL)
    // only repo TypeScript sources: never rewrite imports inside node_modules
    if (!parent.includes('node_modules') && /\.tsx?$/.test(parent)) target = probe(resolvePath(dirname(parent), specifier))
  }
  if (target) return { url: pathToFileURL(target).href, shortCircuit: true }
  return nextResolve(specifier, context)
}
