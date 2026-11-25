import type { ComponentProps } from 'react'
import { StickerButton, type StickerVariant } from './StickerButton'

/**
 * shadcn path compatibility ONLY. Possessed has one button: StickerButton. This maps shadcn's variant names
 * onto it so copied snippets keep the house style. Prefer importing StickerButton directly.
 */
type ShadcnVariant = 'default' | 'destructive' | 'outline' | 'secondary' | 'ghost' | 'link'
const MAP: Record<ShadcnVariant, StickerVariant> = {
  default: 'primary',
  destructive: 'danger',
  outline: 'secondary',
  secondary: 'secondary',
  ghost: 'ghost',
  link: 'ghost',
}

export function Button({
  variant = 'default',
  size = 'default',
  ...props
}: Omit<ComponentProps<typeof StickerButton>, 'variant' | 'size'> & { variant?: ShadcnVariant; size?: 'default' | 'sm' | 'lg' | 'icon' }) {
  return <StickerButton variant={MAP[variant]} size={size === 'default' || size === 'icon' ? 'md' : size} {...props} />
}
