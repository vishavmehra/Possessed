// Registers the TypeScript-source resolver (see ts-resolve-hooks.mjs). Import this FIRST, before any repo .ts file.
import { register } from 'node:module'

register('./ts-resolve-hooks.mjs', import.meta.url)
