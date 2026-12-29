import { useCallback, useEffect, useState } from 'react'
import { lookupMakerCatalogRole } from '@/lib/maker/catalog'
import { createEmptyMakerDraft, parseTownsquareToMakerDraftFields } from '@/lib/maker/jsonCodec'
import { triggerBlobDownload, sanitizeMakerFilename } from '@/lib/maker/exportCapture'
import type { MakerDraft } from '@/lib/maker/types'
import {
  deleteCommunityScript,
  fetchCommunityScripts,
  fetchPublicCommunityScriptBySlug,
  toggleCommunityScriptInteraction,
  type MakerCommunityScriptItem,
} from '@/ui/lib/makerApi'

export interface CommunityScriptsViewProps {
  currentUserId: string | null
  locale: 'zh-CN' | 'en'
  onLoadDraft: (draft: MakerDraft) => void
  onSaveToMyLibrary: (json: string, name: string) => Promise<void>
  onNotify: (msg: string) => void
}

const ROLE_SET_LABELS: Readonly<Record<string, string>> = {
  all: '全部角色集',
  official: '官方',
  huadeng: '华灯',
  shanyu: '山雨',
  experimental: '实验性',
  homebrew: '自制',
  mixed: '混搭',
}

export function CommunityScriptsView({
  currentUserId,
  locale,
  onLoadDraft,
  onSaveToMyLibrary,
  onNotify,
}: CommunityScriptsViewProps) {
  const [items, setItems] = useState<MakerCommunityScriptItem[]>([])
  const [search, setSearch] = useState('')
  const [roleSet, setRoleSet] = useState('all')
  const [scope, setScope] = useState<'all' | 'mine' | 'bookmarked'>('all')
  const [sort, setSort] = useState<'latest' | 'popular' | 'bookmarked'>('latest')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const loadList = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetchCommunityScripts({
        q: search.trim() || undefined,
        roleSet,
        scope,
        sort,
        limit: 48,
      })
      setItems(res.items)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }, [roleSet, scope, search, sort])

  useEffect(() => {
    void loadList()
  }, [loadList])

  const handleToggle = async (item: MakerCommunityScriptItem, kind: 'like' | 'bookmark') => {
    try {
      const res = await toggleCommunityScriptInteraction(item.id, kind)
      setItems((prev) =>
        prev.map((row) =>
          row.id === item.id
            ? {
                ...row,
                likeCount: res.likeCount,
                bookmarkCount: res.bookmarkCount,
                viewerLiked: kind === 'like' ? res.active : row.viewerLiked,
                viewerBookmarked: kind === 'bookmark' ? res.active : row.viewerBookmarked,
              }
            : row,
        ),
      )
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err))
    }
  }

  const handleFork = async (item: MakerCommunityScriptItem) => {
    const detail = await fetchPublicCommunityScriptBySlug(item.slug)
    if (!detail) {
      onNotify('未能读取剧本详情')
      return
    }
    const fields = parseTownsquareToMakerDraftFields(detail.scriptJson, lookupMakerCatalogRole)
    const draft = createEmptyMakerDraft(detail.title)
    draft.subtitle = detail.subtitle
    draft.author = detail.authorName
    draft.playerCountLabel = detail.playerCountLabel
    draft.roles = fields.roles
    try {
      draft.design = { ...draft.design, ...JSON.parse(detail.designJson) }
    } catch {
      // Keep default design
    }
    onLoadDraft(draft)
    onNotify(`已将「${detail.title}」载入工坊`)
  }

  const handleDownloadJson = async (item: MakerCommunityScriptItem) => {
    const detail = await fetchPublicCommunityScriptBySlug(item.slug)
    if (!detail) return
    triggerBlobDownload(
      new Blob([detail.scriptJson], { type: 'application/json;charset=utf-8' }),
      `${sanitizeMakerFilename(detail.title)}.json`,
    )
  }

  const handleSaveLib = async (item: MakerCommunityScriptItem) => {
    const detail = await fetchPublicCommunityScriptBySlug(item.slug)
    if (!detail) return
    await onSaveToMyLibrary(detail.scriptJson, detail.title)
  }

  const handleDelete = async (item: MakerCommunityScriptItem) => {
    if (!window.confirm(`确认删除已发布的剧本「${item.title}」？`)) return
    try {
      await deleteCommunityScript(item.id)
      setItems((prev) => prev.filter((r) => r.id !== item.id))
      onNotify('已删除剧本')
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 p-4 sm:p-6" data-testid="maker-community-view">
      {/* Filter Toolbar */}
      <div className="grimoire-card flex flex-wrap items-center gap-2.5 p-3">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={locale === 'en' ? 'Search scripts, authors, tags…' : '搜索剧本名、作者或标签…'}
          className="input-field min-w-[200px] flex-1 py-1.5 text-xs"
        />
        <select
          value={roleSet}
          onChange={(e) => setRoleSet(e.target.value)}
          className="input-field py-1.5 text-xs"
        >
          {Object.entries(ROLE_SET_LABELS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
        <select
          value={scope}
          onChange={(e) => setScope(e.target.value as 'all' | 'mine' | 'bookmarked')}
          className="input-field py-1.5 text-xs"
        >
          <option value="all">{locale === 'en' ? 'All Scripts' : '全部公开'}</option>
          <option value="mine">{locale === 'en' ? 'My Published' : '我的发布'}</option>
          <option value="bookmarked">{locale === 'en' ? 'Bookmarked' : '我的收藏'}</option>
        </select>
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as 'latest' | 'popular' | 'bookmarked')}
          className="input-field py-1.5 text-xs"
        >
          <option value="latest">{locale === 'en' ? 'Latest & Pinned' : '置顶与最新'}</option>
          <option value="popular">{locale === 'en' ? 'Most Liked' : '最多点赞'}</option>
          <option value="bookmarked">{locale === 'en' ? 'Most Bookmarked' : '最多收藏'}</option>
        </select>
      </div>

      {error ? (
        <div className="rounded border border-[#8E3B36]/40 bg-[#8E3B36]/10 px-3 py-2 text-xs text-[#8E3B36]">
          {error}
        </div>
      ) : null}

      {loading && items.length === 0 ? (
        <p className="py-12 text-center text-xs text-[var(--ink-muted)]">加载中…</p>
      ) : items.length === 0 ? (
        <div className="grimoire-card p-12 text-center text-sm text-[var(--ink-muted)]">
          {locale === 'en' ? 'No community scripts found.' : '暂无符合条件的社区剧本，欢迎在工坊发布你的第一张剧本图。'}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => (
            <article
              key={item.id}
              data-testid={`maker-community-card-${item.slug}`}
              className="grimoire-card flex flex-col overflow-hidden"
            >
              <div className="flex gap-3 p-3">
                <a
                  href={`/maker/s/${item.slug}`}
                  target="_blank"
                  rel="noreferrer"
                  className="block h-32 w-24 shrink-0 overflow-hidden rounded border border-[var(--line)] bg-[var(--bg-desk)]"
                >
                  {item.coverUrl ? (
                    <img src={item.coverUrl} alt={item.title} className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center p-2 text-center font-manuscript text-xs text-[var(--ink-muted)]">
                      {item.title}
                    </div>
                  )}
                </a>
                <div className="flex min-w-0 flex-1 flex-col">
                  <div className="flex flex-wrap items-center gap-1">
                    {item.isPinned ? (
                      <span className="rounded bg-[#9C7A3C]/20 px-1.5 py-0.5 text-[9px] text-[#7D5E24]">置顶</span>
                    ) : null}
                    <span className="rounded bg-[var(--bg-desk)] px-1.5 py-0.5 text-[9px] text-[var(--ink-muted)]">
                      {ROLE_SET_LABELS[item.roleSet] ?? item.roleSet}
                    </span>
                    <span className="text-[10px] text-[var(--ink-muted)]">{item.roleCount} 角色</span>
                  </div>
                  <h3 className="mt-1 truncate font-manuscript text-sm font-semibold text-[var(--ink)]">
                    {item.title}
                  </h3>
                  <p className="text-[10px] text-[var(--ink-muted)]">
                    {item.authorName || item.authorDisplayName} · {item.playerCountLabel}
                  </p>
                  {item.summary ? (
                    <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-[var(--ink-muted)]">
                      {item.summary}
                    </p>
                  ) : null}
                  {item.tags.length > 0 ? (
                    <div className="mt-auto flex flex-wrap gap-1 pt-2">
                      {item.tags.slice(0, 3).map((tag) => (
                        <span key={tag} className="rounded border border-[var(--line)] px-1.5 py-0.5 text-[9px] text-[var(--ink-muted)]">
                          #{tag}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>

              <div className="mt-auto flex flex-wrap items-center justify-between gap-1.5 border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-[11px]">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleToggle(item, 'like')}
                    className={`rounded px-1.5 py-0.5 ${item.viewerLiked ? 'bg-[#8E3B36]/15 text-[#8E3B36]' : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'}`}
                  >
                    ♥ {item.likeCount}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggle(item, 'bookmark')}
                    className={`rounded px-1.5 py-0.5 ${item.viewerBookmarked ? 'bg-[#9C7A3C]/20 text-[#7D5E24]' : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'}`}
                  >
                    ★ {item.bookmarkCount}
                  </button>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void handleFork(item)}
                    className="btn-primary px-2 py-0.5 text-[10px]"
                  >
                    二创
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveLib(item)}
                    className="btn-secondary px-2 py-0.5 text-[10px]"
                  >
                    存库
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDownloadJson(item)}
                    className="btn-secondary px-2 py-0.5 text-[10px]"
                  >
                    JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const url = `${window.location.origin}/maker/s/${item.slug}`
                      void navigator.clipboard.writeText(url).then(() => onNotify('已复制分享链接'))
                    }}
                    className="btn-secondary px-2 py-0.5 text-[10px]"
                  >
                    链接
                  </button>
                  {currentUserId && currentUserId === item.userId ? (
                    <button
                      type="button"
                      onClick={() => void handleDelete(item)}
                      className="px-1.5 py-0.5 text-[10px] text-[#8E3B36] hover:underline"
                    >
                      删
                    </button>
                  ) : null}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  )
}
