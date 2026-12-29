import { useCallback, useEffect, useState } from 'react'
import { lookupMakerCatalogRole } from '@/lib/maker/catalog'
import { createEmptyMakerDraft, parseTownsquareToMakerDraftFields } from '@/lib/maker/jsonCodec'
import { triggerBlobDownload, sanitizeMakerFilename } from '@/lib/maker/exportCapture'
import { hydrateMakerDesign, type MakerDraft } from '@/lib/maker/types'
import {
  deleteCommunityScript,
  fetchCommunityScripts,
  fetchPublicCommunityScriptBySlug,
  toggleCommunityScriptInteraction,
  type MakerCommunityScriptItem,
} from '@/ui/lib/makerApi'
import {
  IconBookmark,
  IconExternal,
  IconFileJson,
  IconHeart,
  IconSearch,
  IconTrash,
} from '../MakerIcons'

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
    draft.version = fields.version
    draft.playerCountLabel = detail.playerCountLabel
    draft.roles = fields.roles
    try {
      draft.design = hydrateMakerDesign(JSON.parse(detail.designJson))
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
    <div className="mx-auto w-full max-w-6xl space-y-5 p-6" data-testid="maker-community-view">
      {/* Calm Filter Bar */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] p-3">
        <div className="relative min-w-[200px] flex-1">
          <IconSearch size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ink-muted)]" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={locale === 'en' ? 'Search scripts or authors' : '搜索剧本名、作者或标签'}
            className="input-field h-9 w-full rounded-lg pl-8 pr-3 text-[12px]"
          />
        </div>
        <select
          value={roleSet}
          onChange={(e) => setRoleSet(e.target.value)}
          className="input-field h-9 rounded-lg px-2.5 text-[12px]"
        >
          {Object.entries(ROLE_SET_LABELS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
        <select
          value={scope}
          onChange={(e) => setScope(e.target.value as 'all' | 'mine' | 'bookmarked')}
          className="input-field h-9 rounded-lg px-2.5 text-[12px]"
        >
          <option value="all">{locale === 'en' ? 'All Scripts' : '全部公开'}</option>
          <option value="mine">{locale === 'en' ? 'My Published' : '我的发布'}</option>
          <option value="bookmarked">{locale === 'en' ? 'Bookmarked' : '我的收藏'}</option>
        </select>
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as 'latest' | 'popular' | 'bookmarked')}
          className="input-field h-9 rounded-lg px-2.5 text-[12px]"
        >
          <option value="latest">{locale === 'en' ? 'Latest & Pinned' : '置顶与最新'}</option>
          <option value="popular">{locale === 'en' ? 'Most Liked' : '最多点赞'}</option>
          <option value="bookmarked">{locale === 'en' ? 'Most Bookmarked' : '最多收藏'}</option>
        </select>
      </div>

      {error ? (
        <div className="rounded-lg border border-[#8E3B36]/35 bg-[#8E3B36]/8 px-4 py-2.5 text-[12px] text-[#8E3B36]">
          {error}
        </div>
      ) : null}

      {loading && items.length === 0 ? (
        <p className="py-16 text-center text-[13px] text-[var(--ink-muted)]">加载中…</p>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] p-16 text-center text-[13px] text-[var(--ink-muted)]">
          {locale === 'en' ? 'No community scripts yet.' : '暂无符合条件的社区剧本。'}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => (
            <article
              key={item.id}
              data-testid={`maker-community-card-${item.slug}`}
              className="flex flex-col overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--bg-elevated)] transition-colors hover:border-[var(--brass)]/70"
            >
              <div className="flex gap-4 p-4">
                <a
                  href={`/maker/s/${item.slug}`}
                  target="_blank"
                  rel="noreferrer"
                  className="block h-32 w-[92px] shrink-0 overflow-hidden rounded-md border border-[var(--line)] bg-[var(--bg-desk)]"
                >
                  {item.coverUrl ? (
                    <img src={item.coverUrl} alt={item.title} className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center p-2 text-center font-manuscript text-[12px] text-[var(--ink-muted)]">
                      {item.title}
                    </div>
                  )}
                </a>
                <div className="flex min-w-0 flex-1 flex-col">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--ink-muted)]">
                    {item.isPinned ? <span className="font-medium text-[var(--accent)]">置顶</span> : null}
                    <span>{ROLE_SET_LABELS[item.roleSet] ?? item.roleSet}</span>
                    <span>·</span>
                    <span className="tabular-nums">{item.roleCount} 角色</span>
                  </div>
                  <h3 className="mt-1 truncate font-manuscript text-[15px] font-semibold text-[var(--ink)]">
                    {item.title}
                  </h3>
                  <p className="text-[12px] text-[var(--ink-muted)]">
                    {item.authorName || item.authorDisplayName} · {item.playerCountLabel}
                  </p>
                  {item.summary ? (
                    <p className="mt-1.5 line-clamp-2 text-[12px] leading-relaxed text-[var(--ink-muted)]">
                      {item.summary}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="mt-auto flex items-center justify-between gap-2 border-t border-[var(--line)] bg-[var(--bg-panel)]/70 px-4 py-2.5 text-[12px]">
                <div className="flex items-center gap-3 tabular-nums">
                  <button
                    type="button"
                    onClick={() => void handleToggle(item, 'like')}
                    className={`inline-flex items-center gap-1 transition-colors ${
                      item.viewerLiked ? 'text-[var(--accent)]' : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <IconHeart size={14} filled={item.viewerLiked} />
                    <span>{item.likeCount}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggle(item, 'bookmark')}
                    className={`inline-flex items-center gap-1 transition-colors ${
                      item.viewerBookmarked ? 'text-[var(--brass)]' : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <IconBookmark size={14} filled={item.viewerBookmarked} />
                    <span>{item.bookmarkCount}</span>
                  </button>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void handleFork(item)}
                    className="btn-primary h-7 rounded-md px-2.5 text-[11px]"
                  >
                    二创
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveLib(item)}
                    className="btn-secondary h-7 rounded-md px-2 text-[11px]"
                  >
                    存库
                  </button>
                  <button
                    type="button"
                    aria-label="下载 JSON"
                    onClick={() => void handleDownloadJson(item)}
                    className="flex size-7 items-center justify-center rounded-md text-[var(--ink-muted)] hover:bg-[var(--bg-desk)]/60 hover:text-[var(--ink)]"
                  >
                    <IconFileJson size={14} />
                  </button>
                  <button
                    type="button"
                    aria-label="复制分享链接"
                    onClick={() => {
                      const url = `${window.location.origin}/maker/s/${item.slug}`
                      void navigator.clipboard.writeText(url).then(() => onNotify('已复制分享链接'))
                    }}
                    className="flex size-7 items-center justify-center rounded-md text-[var(--ink-muted)] hover:bg-[var(--bg-desk)]/60 hover:text-[var(--ink)]"
                  >
                    <IconExternal size={14} />
                  </button>
                  {currentUserId && currentUserId === item.userId ? (
                    <button
                      type="button"
                      aria-label="删除剧本"
                      onClick={() => void handleDelete(item)}
                      className="flex size-7 items-center justify-center rounded-md text-[var(--ink-muted)] hover:bg-[var(--accent)]/10 hover:text-[var(--accent)]"
                    >
                      <IconTrash size={14} />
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
