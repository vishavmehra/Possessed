import { clsx, type ClassValue } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'

/**
 * tailwind-merge needs to know our custom token utilities, otherwise it treats e.g. `text-label`
 * (a font-size token) and `text-bone` (a colour) as the same group and drops one of them.
 */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [{ text: ['hero', 'display', 'title', 'heading', 'lead', 'body', 'small', 'label', 'micro'] }],
      rounded: [{ rounded: ['control', 'panel', 'card', 'dialog', 'pill', 'stamp'] }],
      shadow: [{ shadow: ['hard-sm', 'hard', 'hard-lg', 'hard-violet', 'hard-ecto', 'lift'] }],
    },
  },
})

/** Merge class names with Tailwind conflict resolution (shadcn convention). */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
