import { createBrowserRouter } from 'react-router'
import { AppShell } from '@/components/layout/AppShell'
import { RouteError } from '@/components/layout/RouteError'

// Every ritual screen is code-split. Each page module default-exports its component.
const page = (loader: () => Promise<{ default: React.ComponentType }>) => async () => {
  const m = await loader()
  return { Component: m.default }
}

export const router = createBrowserRouter([
  {
    element: <AppShell />,
    errorElement: <RouteError />,
    hydrateFallbackElement: <div className="min-h-dvh bg-void" aria-busy="true" />,
    children: [
      { index: true, lazy: page(() => import('@/rituals/entrance/EntrancePage')) },
      { path: 'crypt', lazy: page(() => import('@/rituals/crypt/CryptPage')) },
      { path: 'summon', lazy: page(() => import('@/rituals/summon/SummonPage')) },
      { path: 'possess/:creatureId', lazy: page(() => import('@/rituals/possess/PossessPage')) },
      { path: 'stitch', lazy: page(() => import('@/rituals/stitch/StitchPage')) },
      { path: 'unleash', lazy: page(() => import('@/rituals/unleash/UnleashPage')) },
      { path: 'haunt/:creatureId', lazy: page(() => import('@/rituals/haunt/HauntPage')) },
      // docs/06 §8.3 short QR path
      { path: 'h/:creatureId', lazy: page(() => import('@/rituals/haunt/HauntPage')) },
      // F31 public shared reel (docs/06 §7.10)
      { path: 'r/:reelId', lazy: page(() => import('@/rituals/share/SharePage')) },
      { path: 'whispers', lazy: page(() => import('@/rituals/whispers/WhispersPage')) },
      { path: 'seance', lazy: page(() => import('@/rituals/seance/SeancePage')) },
      { path: 'shelf', lazy: page(() => import('@/rituals/shelf/ShelfPage')) },
      { path: 'codex', lazy: page(() => import('@/rituals/codex/CodexPage')) },
      { path: 'brand', lazy: page(() => import('@/rituals/brand/BrandPage')) },
      { path: 'arena', lazy: page(() => import('@/rituals/arena/ArenaPage')) },
      { path: 'arena/:room', lazy: page(() => import('@/rituals/arena/ArenaVotePage')) },
      { path: 'graveyard', lazy: page(() => import('@/rituals/graveyard/GraveyardPage')) },
      // Kiroween judges: sign-in with the README credentials, then the Judge's Lab welcome + tour
      { path: 'judge', lazy: page(() => import('@/rituals/judge/JudgePage')) },
      // Engine test benches: development builds only. `import.meta.env.DEV` is a build-time constant, so in
      // production this branch is dead code and none of the lab chunks are emitted (/lab falls through to '*').
      ...(import.meta.env.DEV
        ? [
            { path: 'lab', lazy: page(() => import('@/rituals/lab/LabPage')) },
            { path: 'lab/creature', lazy: page(() => import('@/rituals/lab/creature/CreatureLabPage')) },
            { path: 'lab/fx', lazy: page(() => import('@/rituals/lab/fx/FxLabPage')) },
            { path: 'lab/voice', lazy: page(() => import('@/rituals/lab/voice/VoiceLabPage')) },
            { path: 'lab/fusion', lazy: page(() => import('@/rituals/lab/fusion/FusionLabPage')) },
            { path: 'lab/vision', lazy: page(() => import('@/rituals/lab/vision/VisionLabPage')) },
            { path: 'lab/reel', lazy: page(() => import('@/rituals/lab/reel/ReelLabPage')) },
            { path: 'lab/ar', lazy: page(() => import('@/rituals/lab/ar/ArLabPage')) },
            { path: 'lab/interactions', lazy: page(() => import('@/rituals/lab/interactions/InteractionsLabPage')) },
            { path: 'lab/sfx', lazy: page(() => import('@/rituals/lab/sfx/SfxLabPage')) },
            { path: 'lab/critters', lazy: page(() => import('@/rituals/lab/critters/CrittersLabPage')) },
          ]
        : []),
      { path: '*', lazy: page(() => import('@/rituals/lost/LostPage')) },
    ],
  },
])
