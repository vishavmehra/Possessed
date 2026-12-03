/**
 * Who is signed in (optional Google sign-in). Guests are the default and nothing in the app waits on this store.
 *   idle -> checking -> signed-in | signed-out | unavailable ('unconfigured': the Worker has no Google client or D1;
 *   'offline': the Worker did not answer). Tests drive `authStore(fakeApi)`; the app uses `useAuth`.
 */
import { create } from 'zustand'
import type { StateCreator } from 'zustand'
import { authApi } from '@/services/auth'
import type { AuthApi, AuthUser } from '@/services/auth'

export type AuthStatus = 'idle' | 'checking' | 'signed-in' | 'signed-out' | 'unavailable'
export type AuthUnavailable = 'unconfigured' | 'offline'

export interface AuthState {
  status: AuthStatus
  user: AuthUser | null
  unavailable: AuthUnavailable | null
  /** sign-out in flight */
  busy: boolean
  /** asks the Worker who this is; concurrent calls share one request */
  refresh(): Promise<void>
  /** full-page redirect to Google; no-op unless signed out */
  signIn(returnTo?: string): void
  /** true when the Worker confirmed; false keeps the current session (show an error) */
  signOut(): Promise<boolean>
  /** judge credentials from the README; on success the store is signed in as the judge. Rejects with AuthCallError. */
  signInJudge(username: string, password: string): Promise<AuthUser>
}

/** the signed-in account is the Kiroween judge */
export const selectIsJudge = (s: Pick<AuthState, 'status' | 'user'>) => s.status === 'signed-in' && s.user?.role === 'judge'

export function authStore(api: AuthApi): StateCreator<AuthState> {
  let inflight: Promise<void> | null = null
  return (set, get) => ({
    status: 'idle',
    user: null,
    unavailable: null,
    busy: false,
    refresh() {
      inflight ??= (async () => {
        if (get().status !== 'signed-in') set({ status: 'checking' })
        try {
          const r = await api.me()
          // a judge session works without Google: signed-in wins over "Google is not configured"
          if (r.signedIn && r.user) set({ status: 'signed-in', user: r.user, unavailable: null })
          else if (!r.configured) set({ status: 'unavailable', unavailable: 'unconfigured', user: null })
          else set({ status: 'signed-out', user: null, unavailable: null })
        } catch {
          // a blip must not look like a sign-out: a known user stays signed in until the Worker says otherwise
          if (get().status !== 'signed-in') set({ status: 'unavailable', unavailable: 'offline', user: null })
        } finally {
          inflight = null
        }
      })()
      return inflight
    },
    signIn(returnTo) {
      if (get().status === 'signed-out') api.signInWithGoogle(returnTo)
    },
    async signOut() {
      set({ busy: true })
      try {
        await api.signOut()
        set({ status: 'signed-out', user: null, busy: false })
        return true
      } catch {
        set({ busy: false })
        return false
      }
    },
    async signInJudge(username, password) {
      const user = await api.signInJudge(username, password)
      set({ status: 'signed-in', user, unavailable: null })
      return user
    },
  })
}

export const useAuth = create<AuthState>()(authStore(authApi))
