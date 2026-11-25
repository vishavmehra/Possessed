import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath, URL } from 'node:url'

// Spirit Router (Cloudflare Worker) runs on :8787 via `wrangler dev` in worker/.
// When it is not running, the client falls back to the offline spirit (see src/services/spirit.ts).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@shared': fileURLToPath(new URL('./shared', import.meta.url)),
    },
  },
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api/, ''),
        // Haunted Arena uses a WebSocket to the Durable Object (worker/arena) through the same proxy.
        ws: true,
      },
    },
  },
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    // Hashed build output goes to /_app/ so it never shares a folder with the non-hashed files copied
    // from public/assets/ (demo, models). public/_headers marks /_app/* immutable.
    assetsDir: '_app',
    chunkSizeWarningLimit: 900,
    rolldownOptions: {
      output: {
        // Vite 8 bundles with Rolldown: `codeSplitting.groups` replaces the deprecated `manualChunks`.
        // Each group is one long-lived vendor chunk, so an app-code change does not invalidate the
        // cached engine bytes. A group chunk is still loaded only by the routes that import it.
        // Do not group a library here if only part of it is on the startup path (motion, radix,
        // lucide): merging it would pull the whole library into the first load.
        codeSplitting: {
          groups: [
            // Startup path (main.tsx -> App -> router, zustand stores); kept apart from app code so it stays cached.
            // zustand must be listed here: r3f depends on it, and with includeDependenciesRecursively (default)
            // vendor-r3f would otherwise absorb it and drag three + r3f into the first load.
            { name: 'vendor-react', test: vendor('react', 'react-dom', 'scheduler', 'react-router', 'cookie', 'set-cookie-parser', 'zustand'), priority: 100 },
            { name: 'vendor-three', test: vendor('three'), priority: 90 },
            { name: 'vendor-r3f', test: vendor('@react-three/fiber', 'its-fine', 'suspend-react', 'react-use-measure'), priority: 80 },
            { name: 'vendor-postfx', test: vendor('postprocessing', '@react-three/postprocessing', 'n8ao'), priority: 70 },
            { name: 'vendor-mediabunny', test: vendor('mediabunny'), priority: 60 },
            { name: 'vendor-mediapipe', test: vendor('@mediapipe/tasks-vision'), priority: 60 },
            { name: 'vendor-gsap', test: vendor('gsap', '@gsap/react'), priority: 60 },
            { name: 'vendor-qrcode', test: vendor('qrcode', 'dijkstrajs', 'pngjs', 'encode-utf8'), priority: 60 },
            { name: 'vendor-dexie', test: vendor('dexie'), priority: 60 },
            { name: 'vendor-zod', test: vendor('zod'), priority: 60 },
          ],
        },
      },
    },
  },
})

/** Matches modules inside node_modules/<pkg>/ for any of the given package names (Windows or POSIX paths). */
function vendor(...pkgs: string[]): RegExp {
  const names = pkgs.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace('/', '[\\\\/]'))
  return new RegExp(`[\\\\/]node_modules[\\\\/](?:${names.join('|')})[\\\\/]`)
}
