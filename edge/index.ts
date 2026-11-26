// Site entry for https://app.possessed.workers.dev: serves the built app and forwards /api/* to the
// Spirit Router Worker (possessed-spirit) over a service binding, so the app and the API share one origin
// (the Google sign-in session cookie needs that). Mirrors the Vite dev proxy, which strips the /api prefix.
interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> }
  SPIRIT: { fetch(request: Request): Promise<Response> }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      url.pathname = url.pathname.slice(4) || '/'
      return env.SPIRIT.fetch(new Request(url.toString(), request))
    }
    return env.ASSETS.fetch(request)
  },
}
