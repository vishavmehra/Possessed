/** The remembered table (ids, topic, rules) in IndexedDB `settings`, namespaced and debounced by the caller. Never throws. */
import { db } from '@/services/db'
import { parseRemembered, type RememberedTable } from './resolveTable'

export const TABLE_KEY = 'seance.table.v1'

export async function loadRemembered(): Promise<RememberedTable | null> {
  try {
    const rec = await db.settings.get(TABLE_KEY)
    return parseRemembered(rec?.value)
  } catch {
    return null
  }
}

export async function saveRemembered(t: RememberedTable): Promise<void> {
  try {
    await db.settings.put({ key: TABLE_KEY, value: t })
  } catch {
    /* storage unavailable: the table simply is not remembered */
  }
}
