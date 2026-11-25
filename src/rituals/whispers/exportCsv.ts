import type { WhisperReader } from '@shared/whispers'
import { csvName, type Dataset } from './view'

/** Save text as a UTF-8 CSV through a Blob + a[download]. Throws if the browser refuses; the caller reports it. */
export function downloadText(text: string, filename: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
  try {
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.rel = 'noopener'
    a.style.display = 'none'
    document.body.appendChild(a)
    a.click()
    a.remove()
  } finally {
    // revoked after the click has been handled (a Blob URL must outlive the download start)
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }
}

export interface ExportOutcome {
  filename: string
  rows: number
}

/** topics = product x topic table; whispers = anonymised questions only (never answers, no identifiers). */
export function exportCsv(reader: WhisperReader, opts: { scope: 'topics' | 'whispers'; dataset: Dataset; productId?: string }): ExportOutcome {
  const csv = reader.toCsv({ productId: opts.productId, scope: opts.scope })
  const filename = csvName(opts.dataset, opts.productId, opts.scope, new Date())
  downloadText(csv, filename)
  return { filename, rows: Math.max(0, csv.split('\r\n').filter(Boolean).length - 1) }
}
