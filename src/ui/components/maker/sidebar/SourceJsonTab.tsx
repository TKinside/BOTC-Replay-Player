import { useEffect, useState } from 'react'
import { lookupMakerCatalogRole } from '@/lib/maker/catalog'
import { exportMakerDraftToTownsquareJson, parseTownsquareToMakerDraftFields } from '@/lib/maker/jsonCodec'
import type { MakerDraft } from '@/lib/maker/types'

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
    <div className="flex h-full flex-col gap-2 p-3">
      <div className="flex items-center justify-between gap-1.5">
        <span className="text-[11px] font-semibold text-[var(--ink-muted)]">
          Townsquare / 集石 JSON
        </span>
        <div className="flex gap-1">
          <button type="button" onClick={handleFormat} className="btn-secondary px-2 py-0.5 text-[10px]">
            {locale === 'en' ? 'Format' : '格式化'}
          </button>
          <button type="button" onClick={() => void handleCopy()} className="btn-secondary px-2 py-0.5 text-[10px]">
            {locale === 'en' ? 'Copy' : '复制'}
          </button>
        </div>
      </div>

      <textarea
        data-testid="maker-source-json-textarea"
        value={text}
        onChange={(e) => setText(e.target.value)}
        spellCheck={false}
        className="input-field min-h-0 flex-1 resize-none font-mono text-[11px] leading-relaxed"
      />

      {error ? (
        <div className="rounded border border-[#8E3B36]/40 bg-[#8E3B36]/10 px-2 py-1 text-[10px] text-[#8E3B36]">
          {error}
        </div>
      ) : null}

      <button
        type="button"
        data-testid="maker-apply-json-btn"
        onClick={handleApply}
        className="btn-primary w-full py-1.5 text-xs"
      >
        {locale === 'en' ? 'Apply JSON to Canvas' : '应用 JSON 到画布'}
      </button>
    </div>
  )
}
