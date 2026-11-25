// Must produce zero findings: env references, placeholders, ordinary keys.
export const cacheKey = 'possessed-settings-key-v1'
export const apiBase = import.meta.env.VITE_SPIRIT_ROUTER_BASE_URL
export const API_KEY = process.env.AI_PROVIDER_API_KEY
const GOOGLE_API_KEY = 'your-google-api-key-here'
const storageKey = `possessed:creature:${'abc'}`
export function f(apiKey: string, token: string) {
  return apiKey + token
}
