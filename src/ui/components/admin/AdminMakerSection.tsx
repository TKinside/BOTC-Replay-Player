import { useCallback, useEffect, useState } from 'react'
import { useLocale } from '../../hooks/useLocale'
import {
  adminCreateRolePack,
  adminDeleteMakerCommunity,
  adminDeleteRolePack,
  adminPatchMakerCommunity,
  adminUpdateRolePack,
  fetchAdminMakerCommunity,
  fetchAdminRolePacks,
  type AdminMakerRolePackRaw,
  type MakerCommunityScriptItem,
} from '../../lib/makerApi'
import { parseRolePackJson } from '@/lib/maker/jsonCodec'
import { GrimoireConfirmDialog } from '../motion/GrimoireConfirmDialog'

type AdminMakerSubTab = 'role-packs' | 'community'

export interface AdminMakerSectionProps {
  onUnauthorized?: () => void
}

export function AdminMakerSection({ onUnauthorized }: AdminMakerSectionProps) {
  const { t } = useLocale()
  const [subTab, setSubTab] = useState<AdminMakerSubTab>('role-packs')
  const [packs, setPacks] = useState<AdminMakerRolePackRaw[]>([])
  const [scripts, setScripts] = useState<MakerCommunityScriptItem[]>([])
  const [statusFilter, setStatusFilter] = useState<'all' | 'published' | 'hidden'>('all')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  // New role-pack upload form
  const [packSlug, setPackSlug] = useState('')
  const [packName, setPackName] = useState('')
  const [packDesc, setPackDesc] = useState('')
  const [packSort, setPackSort] = useState('100')
  const [packJson, setPackJson] = useState('')
  const [packBusy, setPackBusy] = useState(false)

  const [confirmDelete, setConfirmDelete] = useState<
    | { kind: 'pack'; id: string; label: string }
    | { kind: 'script'; id: string; label: string }
    | null
  >(null)

  const loadData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [packRows, commRes] = await Promise.all([
        fetchAdminRolePacks(),
        fetchAdminMakerCommunity({ status: statusFilter, q: search.trim() || undefined }),
      ])
      setPacks(packRows)
      setScripts(commRes.items)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      if (/401|未登录|过期/.test(msg)) onUnauthorized?.()
      setError(msg)
    } finally {
      setLoading(false)
    }
  }, [onUnauthorized, search, statusFilter])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const handlePackFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const text = await file.text()
    setPackJson(text)
    if (!packName.trim()) {
      setPackName(file.name.replace(/\.json$/i, '').slice(0, 32))
    }
    e.target.value = ''
  }

  const handleCreatePack = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setNotice(null)
    if (!packJson.trim()) {
      setError(t('admin:maker.packJsonRequired'))
      return
    }
    try {
      parseRolePackJson(packJson, packName || 'Pack')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      return
    }
    setPackBusy(true)
    try {
      await adminCreateRolePack({
        slug: packSlug.trim().toLowerCase(),
        name: packName.trim(),
        description: packDesc.trim(),
        rolesJson: packJson,
        enabled: true,
        sortOrder: Number.isFinite(Number(packSort)) ? Number(packSort) : 100,
      })
      setPackSlug('')
      setPackName('')
      setPackDesc('')
      setPackJson('')
      setNotice(t('admin:maker.packCreated'))
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setPackBusy(false)
    }
  }

  const handleTogglePack = async (pack: AdminMakerRolePackRaw) => {
    setError(null)
    try {
      await adminUpdateRolePack(pack.id, { enabled: !pack.enabled })
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const handlePatchScript = async (
    item: MakerCommunityScriptItem,
    patch: { isPinned?: boolean; status?: 'published' | 'hidden' },
  ) => {
    setError(null)
    try {
      await adminPatchMakerCommunity(item.id, patch)
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return
    const target = confirmDelete
    setConfirmDelete(null)
    setError(null)
    try {
      if (target.kind === 'pack') {
        await adminDeleteRolePack(target.id)
      } else {
        await adminDeleteMakerCommunity(target.id)
      }
      setNotice(t('admin:maker.deleted'))
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <div className="space-y-5" data-testid="admin-maker-section">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="heading-section">{t('admin:maker.title')}</h2>
          <p className="mt-0.5 text-xs text-[var(--ink-muted)]">{t('admin:maker.subtitle')}</p>
        </div>
        <div className="inline-flex rounded border border-[var(--line)] bg-[var(--bg-elevated)] p-0.5">
          <button
            type="button"
            data-testid="admin-maker-tab-packs"
            onClick={() => setSubTab('role-packs')}
            className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${
              subTab === 'role-packs'
                ? 'bg-[var(--accent)] text-[#FBF8F0]'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            {t('admin:maker.tabRolePacks')} ({packs.length})
          </button>
          <button
            type="button"
            data-testid="admin-maker-tab-community"
            onClick={() => setSubTab('community')}
            className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${
              subTab === 'community'
                ? 'bg-[var(--accent)] text-[#FBF8F0]'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            {t('admin:maker.tabCommunity')} ({scripts.length})
          </button>
        </div>
      </div>

      {error ? (
        <div className="rounded border border-[#8E3B36]/40 bg-[#8E3B36]/8 px-3 py-2 text-xs text-[#8E3B36]">
          {error}
        </div>
      ) : null}
      {notice ? (
        <div className="rounded border border-[#35536B]/30 bg-[#35536B]/8 px-3 py-2 text-xs text-[#35536B]">
          {notice}
        </div>
      ) : null}

      {subTab === 'role-packs' ? (
        <div className="space-y-5">
          <form onSubmit={handleCreatePack} className="grimoire-card space-y-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[var(--ink)]">
                {t('admin:maker.uploadPackTitle')}
              </h3>
              <label className="btn-secondary cursor-pointer px-2.5 py-1 text-xs">
                {t('admin:maker.chooseJsonFile')}
                <input
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={handlePackFile}
                />
              </label>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="block space-y-1">
                <span className="text-xs text-[var(--ink-muted)]">{t('admin:maker.packSlugLabel')}</span>
                <input
                  data-testid="admin-maker-pack-slug"
                  value={packSlug}
                  onChange={(e) => setPackSlug(e.target.value)}
                  placeholder="odyssey"
                  required
                  className="input-field w-full text-xs"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-[var(--ink-muted)]">{t('admin:maker.packNameLabel')}</span>
                <input
                  data-testid="admin-maker-pack-name"
                  value={packName}
                  onChange={(e) => setPackName(e.target.value)}
                  placeholder="奥德赛 / 群星 / 神踪侠影"
                  required
                  className="input-field w-full text-xs"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-[var(--ink-muted)]">{t('admin:maker.packSortLabel')}</span>
                <input
                  type="number"
                  value={packSort}
                  onChange={(e) => setPackSort(e.target.value)}
                  className="input-field w-full text-xs"
                />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-xs text-[var(--ink-muted)]">{t('admin:maker.packDescLabel')}</span>
              <input
                value={packDesc}
                onChange={(e) => setPackDesc(e.target.value)}
                placeholder={t('admin:maker.packDescPlaceholder')}
                className="input-field w-full text-xs"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-[var(--ink-muted)]">{t('admin:maker.packJsonLabel')}</span>
              <textarea
                data-testid="admin-maker-pack-json"
                rows={5}
                value={packJson}
                onChange={(e) => setPackJson(e.target.value)}
                placeholder='[{"id":"role_1","name":"角色名","team":"townsfolk","ability":"能力描述"}]'
                className="input-field w-full font-mono text-xs"
              />
            </label>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={packBusy}
                data-testid="admin-maker-pack-submit"
                className="btn-primary px-4 py-1.5 text-xs"
              >
                {packBusy ? t('common:loading.generic') : t('admin:maker.createPackBtn')}
              </button>
            </div>
          </form>

          <div className="space-y-2.5">
            {loading && packs.length === 0 ? (
              <p className="text-xs text-[var(--ink-muted)]">{t('common:loading.generic')}</p>
            ) : packs.length === 0 ? (
              <div className="grimoire-card p-6 text-center text-xs text-[var(--ink-muted)]">
                {t('admin:maker.emptyPacks')}
              </div>
            ) : (
              packs.map((pack) => (
                <div
                  key={pack.id}
                  data-testid={`admin-maker-pack-${pack.slug}`}
                  className="grimoire-card flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-[var(--ink)]">{pack.name}</span>
                      <span className="rounded bg-[var(--bg-desk)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-muted)]">
                        {pack.slug}
                      </span>
                      <span className="text-xs text-[var(--ink-muted)]">
                        {pack.roleCount} {t('admin:maker.roleUnit')}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                          pack.enabled
                            ? 'bg-[#35536B]/12 text-[#35536B]'
                            : 'bg-[#8E3B36]/12 text-[#8E3B36]'
                        }`}
                      >
                        {pack.enabled ? t('admin:maker.enabled') : t('admin:maker.disabled')}
                      </span>
                    </div>
                    {pack.description ? (
                      <p className="mt-1 text-xs text-[var(--ink-muted)]">{pack.description}</p>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleTogglePack(pack)}
                      className="btn-secondary px-2.5 py-1 text-xs"
                    >
                      {pack.enabled ? t('admin:maker.disableBtn') : t('admin:maker.enableBtn')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete({ kind: 'pack', id: pack.id, label: pack.name })}
                      className="btn-secondary border-[#8E3B36]/35 px-2.5 py-1 text-xs text-[#8E3B36]"
                    >
                      {t('common:actions.delete')}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('admin:maker.searchPlaceholder')}
              className="input-field min-w-[200px] flex-1 text-xs"
            />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'published' | 'hidden')}
              className="input-field text-xs"
            >
              <option value="all">{t('admin:maker.statusAll')}</option>
              <option value="published">{t('admin:maker.statusPublished')}</option>
              <option value="hidden">{t('admin:maker.statusHidden')}</option>
            </select>
            <button type="button" onClick={() => void loadData()} className="btn-secondary px-3 py-1.5 text-xs">
              {t('admin:maker.refresh')}
            </button>
          </div>

          {scripts.length === 0 ? (
            <div className="grimoire-card p-6 text-center text-xs text-[var(--ink-muted)]">
              {t('admin:maker.emptyCommunity')}
            </div>
          ) : (
            <div className="space-y-2.5">
              {scripts.map((item) => (
                <div
                  key={item.id}
                  className="grimoire-card flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {item.coverUrl ? (
                      <img
                        src={item.coverUrl}
                        alt={item.title}
                        className="h-14 w-10 shrink-0 rounded border border-[var(--line)] object-cover"
                      />
                    ) : (
                      <div className="flex h-14 w-10 shrink-0 items-center justify-center rounded border border-[var(--line)] bg-[var(--bg-desk)] text-[10px] text-[var(--ink-muted)]">
                        PDF
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-semibold text-[var(--ink)]">{item.title}</span>
                        {item.isPinned ? (
                          <span className="rounded bg-[#9C7A3C]/18 px-1.5 py-0.5 text-[10px] text-[#7D5E24]">
                            {t('admin:maker.pinned')}
                          </span>
                        ) : null}
                        {item.status === 'hidden' ? (
                          <span className="rounded bg-[#8E3B36]/15 px-1.5 py-0.5 text-[10px] text-[#8E3B36]">
                            {t('admin:maker.statusHidden')}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                        @{item.authorHandle || item.authorName} · {item.roleCount} {t('admin:maker.roleUnit')} · ♥ {item.likeCount} · ★ {item.bookmarkCount} · /maker/s/{item.slug}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handlePatchScript(item, { isPinned: !item.isPinned })}
                      className="btn-secondary px-2.5 py-1 text-xs"
                    >
                      {item.isPinned ? t('admin:maker.unpinBtn') : t('admin:maker.pinBtn')}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handlePatchScript(item, {
                          status: item.status === 'published' ? 'hidden' : 'published',
                        })
                      }
                      className="btn-secondary px-2.5 py-1 text-xs"
                    >
                      {item.status === 'published' ? t('admin:maker.hideBtn') : t('admin:maker.restoreBtn')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete({ kind: 'script', id: item.id, label: item.title })}
                      className="btn-secondary border-[#8E3B36]/35 px-2.5 py-1 text-xs text-[#8E3B36]"
                    >
                      {t('common:actions.delete')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <GrimoireConfirmDialog
        dialogKey="admin-maker-delete"
        open={confirmDelete !== null}
        title={t('admin:maker.deleteConfirmTitle')}
        description={t('admin:maker.deleteConfirmDesc', { name: confirmDelete?.label ?? '' })}
        confirmLabel={t('common:actions.delete')}
        tone="danger"
        onCancel={() => setConfirmDelete(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  )
}
