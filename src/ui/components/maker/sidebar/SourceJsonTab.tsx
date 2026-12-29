import { useEffect, useState } from 'react'
import { lookupMakerCatalogRole } from '@/lib/maker/catalog'
import { exportMakerDraftToTownsquareJson, parseTownsquareToMakerDraftFields } from '@/lib/maker/jsonCodec'
import type { MakerDraft } from '@/lib/maker/types'
import { IconCode, IconCopy } from '../MakerIcons'

export interface SourceJsonTabProps {
  draft: MakerDraft
  locale: 'zh-CN' | 'en'
  onApplyJson: (fields: ReturnType<typeof parseTownsquareToMakerDraftFields>) => void
  onNotify: (msg: string) => void
}

export function SourceJsonTab({ draft, locale, onApplyJson, onNotify }: SourceJsonTabProps) {
  const [text, setText] = useState(() => exportMakerDraftToTownsquareJson(draft))
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setText(exportMakerDraftToTownsquareJson(draft))
    setError(null)
  }, [draft])

  const handleFormat = () => {
    try {
      const parsed = JSON.parse(text)
      setText(JSON.stringify(parsed, null, 2))
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'JSON 解析失败')
    }
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      onNotify(locale === 'en' ? 'JSON copied' : '已复制剧本 JSON')
    } catch {
      onNotify(locale === 'en' ? 'Copy failed' : '复制失败')
    }
  }

  const handleApply = () => {
    try {
      const fields = parseTownsquareToMakerDraftFields(text, lookupMakerCatalogRole)
      onApplyJson(fields)
      setError(null)
      onNotify(locale === 'en' ? `Applied ${fields.roles.length} roles` : `已将 JSON 应用到画布（${fields.roles.length} 个角色）`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'JSON 解析失败')
    }
  }

  return (
    <div className="flex h-full flex-col gap-3 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--ink-muted)]">
          <IconCode size={14} />
          Townsquare JSON
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleFormat}
            className="rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] text-[var(--ink-muted)] transition-colors hover:text-[var(--ink)]"
          >
            {locale === 'en' ? 'Format' : '格式化'}
          </button>
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex items-center gap-1 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] text-[var(--ink-muted)] transition-colors hover:text-[var(--ink)]"
          >
            <IconCopy size={12} />
            {locale === 'en' ? 'Copy' : '复制'}
          </button>
        </div>
      </div>

      <textarea
        data-testid="maker-source-json-textarea"
        value={text}
        onChange={(e) => setText(e.target.value)}
        spellCheck={false}
        className="input-field min-h-0 flex-1 resize-none rounded-lg p-3 font-mono text-[11px] leading-relaxed"
      />

      {error ? (
        <div className="rounded-lg border border-[#8E3B36]/35 bg-[#8E3B36]/8 px-3 py-2 text-[11px] text-[#8E3B36]">
          {error}
        </div>
      ) : null}

      <button
        type="button"
        data-testid="maker-apply-json-btn"
        onClick={handleApply}
        className="btn-primary h-9 w-full rounded-lg text-[12px] font-medium"
      >
        {locale === 'en' ? 'Apply to Canvas' : '应用到画布'}
      </button>
    </div>
  )
}
