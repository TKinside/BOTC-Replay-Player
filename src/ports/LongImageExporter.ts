import type { CustomAwardDef, Match } from '@/domain'
import type { LongImageStyleConfig } from '@/lib/exportStyle'

export interface LongImageExportProgress {
  stage: 'assets' | 'render' | 'encode'
  label: string
  loaded?: number
  total?: number
}

import type { AppLocale } from '@/i18n'

export interface LongImageExportSummary {
  totalRoleIcons: number
  loadedRoleIcons: number
  failedRoleIds: string[]
  failedRoleNames: string[]
  logoFailed: boolean
}

export interface LongImageExportOptions {
  onProgress?: (progress: LongImageExportProgress) => void
  onComplete?: (summary: LongImageExportSummary) => void
  signal?: AbortSignal
  style?: Partial<LongImageStyleConfig>
  locale?: AppLocale
  customAwards?: readonly CustomAwardDef[]
}

/**
 * Long-image export port.
 * Nicknames are exported as-is (no anonymize / mask).
 */
export interface LongImageExporter {
  exportMatch(match: Match, options?: LongImageExportOptions): Promise<Blob>
}
