import { useEffect, useState } from 'react'
import { Download, MonitorDown } from 'lucide-react'
import { StickerButton } from '@/components/ui/StickerButton'

/** The signed Trusted Web Activity build of this site (android/twa-manifest.json), served from public/downloads. */
export const APK_URL = '/downloads/possessed.apk'

/** Chrome's install event (not in lib.dom yet). */
interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

/** Holds the browser's install prompt when it offers one (Chromium, not yet installed). */
function useInstallPrompt() {
  const [evt, setEvt] = useState<InstallPromptEvent | null>(null)
  useEffect(() => {
    const keep = (e: Event) => {
      e.preventDefault()
      setEvt(e as InstallPromptEvent)
    }
    const gone = () => setEvt(null)
    window.addEventListener('beforeinstallprompt', keep)
    window.addEventListener('appinstalled', gone)
    return () => {
      window.removeEventListener('beforeinstallprompt', keep)
      window.removeEventListener('appinstalled', gone)
    }
  }, [])
  return evt
}

/** "Take one home": the Android APK download, plus the browser's own install when it offers one. */
export function AppDownload() {
  const install = useInstallPrompt()
  return (
    <div data-silk-anchor className="paper mt-14 max-w-xl rounded-card p-5 shadow-hard-sm rotate-[-0.6deg]">
      <h3 id="entrance-app" data-silk-avoid className="font-display text-heading font-[650] leading-tight text-void">
        Take one home
      </h3>
      <p data-silk-avoid className="mt-2 text-small text-void/80">
        Possessed installs like an app: full screen, its own icon, your Crypt stays on the device.
      </p>
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <a
          href={APK_URL}
          download="possessed.apk"
          data-silk-avoid
          className="sb w-full sm:w-auto"
          data-variant="secondary"
          data-size="md"
          aria-describedby="entrance-app-note"
        >
          <span className="sb__slab" aria-hidden />
          <span className="sb__face">
            <Download aria-hidden className="size-5" strokeWidth={1.75} />
            <span className="sb__label">Android app (APK)</span>
          </span>
        </a>
        {install && (
          <StickerButton
            variant="ghost"
            icon={<MonitorDown aria-hidden className="size-5" strokeWidth={1.75} />}
            onClick={() => void install.prompt().catch(() => {})}
            className="w-full sm:w-auto"
          >
            Install from this browser
          </StickerButton>
        )}
      </div>
      <p id="entrance-app-note" className="mt-3 font-mono text-micro text-void/70 uppercase tracking-label">
        1.3 MB, signed. Android asks once to allow installs from your browser. iPhone: Share, then Add to Home Screen.
      </p>
    </div>
  )
}
