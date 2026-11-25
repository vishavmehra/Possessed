import { Input } from '@/components/ui'
import { cn } from '@/lib/utils'
import { contrastRatio, palette } from '@/styles/tokens'
import { isHex } from '../brandDraft'

/**
 * A colour is always two controls on one value: the native colour well and a hex text box (the text box is the
 * accessible one and the only one that reports errors). The contrast sentence is text, never colour alone.
 */
interface Props {
  idBase: string
  label: string
  value: string
  onChange: (hex: string) => void
  error?: string
  /** warn when the colour is hard to see on the dark end card */
  warnLowContrast?: boolean
}

export function ColorField({ idBase, label, value, onChange, error, warnLowContrast }: Props) {
  const valid = isHex(value)
  const ratio = valid ? contrastRatio(value.trim(), palette.void) : null
  const low = warnLowContrast && ratio !== null && ratio < 3
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={`${idBase}-hex`} className="flex items-center gap-2 font-sans text-small font-semibold text-bone">
        {label}
      </label>
      <div className="flex items-center gap-3">
        <input
          type="color"
          aria-label={`${label} colour picker`}
          value={valid ? value.trim().toLowerCase() : palette.ecto}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          className="size-11 shrink-0 cursor-pointer rounded-sticker border-2 border-bone bg-transparent p-0.5 shadow-hard-sm"
        />
        <Input id={`${idBase}-hex`} value={value} maxLength={7} spellCheck={false} autoCapitalize="characters" className="max-w-36 font-mono uppercase" aria-invalid={error ? true : undefined} aria-describedby={`${idBase}-note`} onChange={(e) => onChange(e.target.value)} />
      </div>
      <p id={`${idBase}-note`} className={cn('text-small', error || low ? 'text-candy' : 'text-ash')}>
        {error ?? (ratio === null ? 'Enter six hex digits, for example #B6FF3B.' : low ? `Hard to see: contrast with the dark end card is ${ratio.toFixed(1)} to 1. Aim for 3 to 1 or more.` : `Contrast with the dark end card: ${ratio.toFixed(1)} to 1.`)}
      </p>
    </div>
  )
}
