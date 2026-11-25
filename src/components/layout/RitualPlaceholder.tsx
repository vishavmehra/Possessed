import { Stamp } from '@/components/ui/Stamp'

// Temporary scaffold marker. Pages still rendering this are NOT implemented (and say so).
export function RitualPlaceholder({ ritual }: { ritual: string }) {
  return (
    <section className="grid min-h-[60vh] place-items-center p-8 text-center">
      <div className="flex flex-col items-center gap-5">
        <Stamp tone="candy" size="md" rotate={-3}>
          Not yet possessed
        </Stamp>
        <h1 className="font-display text-display text-bone">{ritual}</h1>
        <p className="max-w-sm text-ash">This chamber is still being built. Nothing on this page works yet.</p>
      </div>
    </section>
  )
}
