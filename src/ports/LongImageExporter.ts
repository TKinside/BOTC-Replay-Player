import type { Match } from '@/domain'
import type { LongImageStyleConfig } from '@/lib/exportStyle'

export interface LongImageExportProgress {
  stage: 'assets' | 'render' | 'encode'
  label: string
  loaded?: number
  total?: number
}

import type { AppLocale } from '@/i18n'

export interface LongImageExportOptions {
  onProgress?: (progress: LongImageExportProgress) => void
  signal?: AbortSignal
  style?: Partial<LongImageStyleConfig>
  locale?: AppLocale
}

/**
 * Long-image export port.
 * Nicknames are exported as-is (no anonymize / mask).
 */
export interface LongImageExporter {
  exportMatch(match: Match, options?: LongImageExportOptions): Promise<Blob>
}
