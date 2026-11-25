/**
 * "Send to sleep" (F39 temporary exorcise): a reversible archive flag kept in db.settings ('codex.archive').
 * The creature row is never touched. Other screens can hide sleeping creatures with useArchivedIds().
 */
import { useEffect, useMemo } from 'react'
import { create } from 'zustand'
import { db, nowIso } from '@/services/db'

export const ARCHIVE_KEY = 'codex.archive'

type ArchiveMap = Record<string, string>

interface ArchiveState {
  ready: boolean
  map: ArchiveMap
  load: () => Promise<void>
  archive: (id: string) => Promise<void>
  restore: (id: string) => Promise<void>
}

const clean = (v: unknown): ArchiveMap =>
  v && typeof v === 'object' ? Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([, d]) => typeof d === 'string')) as ArchiveMap : {}

let loading: Promise<void> | null = null

// Write to IndexedDB first, then to memory: a rejected write leaves the UI exactly as it was.
const save = async (map: ArchiveMap) => {
  await db.settings.put({ key: ARCHIVE_KEY, value: map })
  useArchive.setState({ map })
}

export const useArchive = create<ArchiveState>()((set, get) => ({
  ready: false,
  map: {},
  load: () =>
    (loading ??= db.settings
      .get(ARCHIVE_KEY)
      .then((rec) => set({ ready: true, map: clean(rec?.value) }))
      .catch(() => set({ ready: true }))), // storage unavailable: nothing is archived
  archive: (id) => save({ ...get().map, [id]: nowIso() }),
  restore: async (id) => {
    if (!(id in get().map)) return
    const rest = { ...get().map }
    delete rest[id]
    await save(rest)
  },
}))

/** Ids of creatures currently sent to sleep. Loads the flag on first use. */
export function useArchivedIds(): ReadonlySet<string> {
  const map = useArchive((s) => s.map)
  const ready = useArchive((s) => s.ready)
  useEffect(() => {
    if (!ready) void useArchive.getState().load()
  }, [ready])
  return useMemo(() => new Set(Object.keys(map)), [map])
}
