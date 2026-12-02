/**
 * Hidden unlocks, kept on this device only (localStorage). One flag today: the secret thirteenth card.
 * Nothing here is reachable from a menu: `unlockUnnamed()` is called by the hidden key sequence in
 * src/components/effects/EasterEggs.tsx and nowhere else.
 */
import { create } from 'zustand'
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware'

/** localStorage can throw (private mode, blocked site data): a secret that cannot be saved still works for this page load. */
const safeStorage: StateStorage = {
  getItem: (k) => {
    try {
      return window.localStorage.getItem(k)
    } catch {
      return null
    }
  },
  setItem: (k, v) => {
    try {
      window.localStorage.setItem(k, v)
    } catch {
      /* ignore */
    }
  },
  removeItem: (k) => {
    try {
      window.localStorage.removeItem(k)
    } catch {
      /* ignore */
    }
  },
}

interface SecretsState {
  /** the secret card has been earned */
  unnamed: boolean
  /** the deck has already played the card's hidden-card reveal once */
  unnamedSeen: boolean
  /** returns true only the first time (so the caller plays the full reveal exactly once) */
  unlockUnnamed: () => boolean
  markUnnamedSeen: () => void
}

export const useSecrets = create<SecretsState>()(
  persist(
    (set, get) => ({
      unnamed: false,
      unnamedSeen: false,
      unlockUnnamed: () => {
        if (get().unnamed) return false
        set({ unnamed: true })
        return true
      },
      markUnnamedSeen: () => set({ unnamedSeen: true }),
    }),
    { name: 'possessed.secrets', version: 1, storage: createJSONStorage(() => safeStorage) },
  ),
)
