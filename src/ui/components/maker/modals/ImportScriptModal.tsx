import { useEffect, useState } from 'react'
import type { SavedCustomScript } from '@/domain/types'
import {
  MAKER_PRESET_SCRIPTS,
  buildDraftFromPreset,
  lookupMakerCatalogRole,
} from '@/lib/maker/catalog'
import { createEmptyMakerDraft, parseTownsquareToMakerDraftFields } from '@/lib/maker/jsonCodec'
import { hydrateMakerDesign, type MakerDraft } from '@/lib/maker/types'
import { fetchCommunityScripts, fetchPublicCommunityScriptBySlug, type MakerCommunityScriptItem } from '@/ui/lib/makerApi'
import { IconClose } from '../MakerIcons'

type ImportTab = 'presets' | 'my-library' | 'community' | 'json'

export interface ImportScriptModalProps {
  open: boolean
  myScripts: readonly SavedCustomScript[]
  locale: 'zh-CN' | 'en'
  onClose: () => void
  onImportDraft: (draft: MakerDraft) => void
}

export function ImportScriptModal({
  open,
  myScripts,
  locale,
  onClose,
  onImportDraft,
}: ImportScriptModalProps) {
  const [tab, setTab] = useState<ImportTab>('presets')
  const [jsonText, setJsonText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [commItems, setCommItems] = useState<MakerCommunityScriptItem[]>([])
  const [loadingComm, setLoadingComm] = useState(false)

  useEffect(() => {
    if (!open || tab !== 'community') return
    setLoadingComm(true)
    void fetchCommunityScripts({ limit: 24, sort: 'latest' })
      .then((res) => setCommItems(res.items))
      .catch(() => setCommItems([]))
      .finally(() => setLoadingComm(false))
  }, [open, tab])

  if (!open) return null

  const applyRawJson = (raw: string, fallbackTitle?: string) => {
    try {
      const fields = parseTownsquareToMakerDraftFields(raw, lookupMakerCatalogRole)
      const draft = createEmptyMakerDraft(fields.title || fallbackTitle || '导入剧本')
      draft.subtitle = fields.subtitle
      draft.author = fields.author
      draft.logoUrl = fields.logoUrl
      draft.almanacUrl = fields.almanacUrl
      draft.roles = fields.roles
      onImportDraft(draft)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'JSON 解析失败')
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1812]/55 p-4 backdrop-blur-[2px]">
      <div className="grimoire-card flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden">
        <header className="flex items-center justify-between border-b border-[var(--line)] px-4 py-3">
          <h3 className="font-manuscript text-base font-semibold text-[var(--ink)]">
            {locale === 'en' ? 'Import Script' : '导入剧本'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={locale === 'en' ? 'Close' : '关闭'}
            className="rounded p-1 text-[var(--ink-muted)] transition-colors hover:bg-[var(--bg-desk)]/60 hover:text-[var(--ink)]"
          >
            <IconClose size={16} />
          </button>
        </header>

        <div className="flex gap-1 border-b border-[var(--line)] bg-[var(--bg-elevated)] px-4 py-2">
          {([
            ['presets', locale === 'en' ? 'Official Presets' : '内置官方剧本'],
            ['my-library', locale === 'en' ? 'My Library' : '我的剧本库'],
            ['community', locale === 'en' ? 'Community' : '社区剧本库'],
            ['json', locale === 'en' ? 'Local JSON' : '本地 JSON'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => { setTab(id); setError(null) }}
              className={`rounded px-3 py-1 text-xs font-medium ${
                tab === id ? 'bg-[var(--accent)] text-[#FBF8F0]' : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4 text-xs">
          {error ? (
            <div className="rounded border border-[#8E3B36]/40 bg-[#8E3B36]/10 px-3 py-2 text-[#8E3B36]">
              {error}
            </div>
          ) : null}

          {tab === 'presets' ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {MAKER_PRESET_SCRIPTS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    onImportDraft(buildDraftFromPreset(p.id))
                    onClose()
                  }}
                  className="flex flex-col items-start rounded border border-[var(--line)] bg-[var(--bg-elevated)] p-3 text-left transition-colors hover:border-[var(--accent)]"
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--ink)]">
                      {locale === 'en' ? p.nameEn : p.nameZh}
                    </span>
                    <span className="text-[10px] text-[var(--ink-muted)]">{p.roleIds.length} 角色</span>
                  </div>
                  <span className="mt-0.5 text-[11px] text-[var(--ink-muted)]">{p.subtitle}</span>
                </button>
              ))}
            </div>
          ) : null}

          {tab === 'my-library' ? (
            myScripts.length === 0 ? (
              <p className="py-10 text-center text-[var(--ink-muted)]">
                {locale === 'en' ? 'Your script library is empty.' : '你的「我的剧本库」中暂无剧本。'}
              </p>
            ) : (
              <div className="space-y-2">
                {myScripts.map((rec) => (
                  <div
                    key={rec.id}
                    className="flex items-center justify-between gap-3 rounded border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-[var(--ink)]">{rec.name}</div>
                      <div className="text-[10px] text-[var(--ink-muted)]">
                        {rec.snapshot.roles.length} 角色 {rec.snapshot.author ? `· ${rec.snapshot.author}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (rec.rawJson) {
                          applyRawJson(rec.rawJson, rec.name)
                        } else {
                          const d = createEmptyMakerDraft(rec.name)
                          d.author = rec.snapshot.author ?? ''
                          d.roles = rec.snapshot.roles.map((r) => {
                            const cat = lookupMakerCatalogRole(r.id)
                            return cat
                              ? { ...cat }
                              : {
                                  id: r.id,
                                  name: r.name,
                                  team: r.faction === 'unknown' ? 'townsfolk' : r.faction,
                                  ability: r.ability ?? '',
                                  imageUrl: r.imageUrl,
                                  isCustom: true,
                                }
                          })
                          onImportDraft(d)
                          onClose()
                        }
                      }}
                      className="btn-secondary shrink-0 px-2.5 py-1 text-xs"
                    >
                      {locale === 'en' ? 'Load' : '载入'}
                    </button>
                  </div>
                ))}
              </div>
            )
          ) : null}

          {tab === 'community' ? (
            loadingComm ? (
              <p className="py-10 text-center text-[var(--ink-muted)]">加载中…</p>
            ) : commItems.length === 0 ? (
              <p className="py-10 text-center text-[var(--ink-muted)]">暂无已发布的社区剧本。</p>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {commItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={async () => {
                      const detail = await fetchPublicCommunityScriptBySlug(item.slug)
                      if (!detail) {
                        setError('未能读取该剧本详情')
                        return
                      }
                      const fields = parseTownsquareToMakerDraftFields(detail.scriptJson, lookupMakerCatalogRole)
                      const d = createEmptyMakerDraft(detail.title)
                      d.subtitle = detail.subtitle
                      d.author = detail.authorName
                      d.version = fields.version
                      d.roles = fields.roles
                      try {
                        d.design = hydrateMakerDesign(JSON.parse(detail.designJson))
                      } catch {
                        // Keep default design
                      }
                      onImportDraft(d)
                      onClose()
                    }}
                    className="flex items-center gap-2.5 rounded border border-[var(--line)] bg-[var(--bg-elevated)] p-2 text-left hover:border-[var(--accent)]"
                  >
                    {item.coverUrl ? (
                      <img src={item.coverUrl} alt="" className="h-12 w-9 rounded object-cover" />
                    ) : null}
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-[var(--ink)]">{item.title}</div>
                      <div className="text-[10px] text-[var(--ink-muted)]">
                        {item.authorName || item.authorDisplayName} · {item.roleCount} 角色
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )
          ) : null}

          {tab === 'json' ? (
            <div className="space-y-2.5">
              <label className="btn-secondary inline-block cursor-pointer px-3 py-1.5 text-xs">
                {locale === 'en' ? 'Choose JSON File' : '选择本地 .json 文件'}
                <input
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0]
                    if (!file) return
                    const text = await file.text()
                    setJsonText(text)
                    e.target.value = ''
                  }}
                />
              </label>
              <textarea
                rows={9}
                value={jsonText}
                onChange={(e) => setJsonText(e.target.value)}
                placeholder='[{"id":"_meta","name":"示例剧本"},"washerwoman","imp"]'
                className="input-field w-full font-mono text-xs"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => applyRawJson(jsonText)}
                  className="btn-primary px-4 py-1.5 text-xs"
                >
                  {locale === 'en' ? 'Import JSON' : '解析并导入'}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}
