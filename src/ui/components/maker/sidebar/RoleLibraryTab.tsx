import { useMemo, useState } from 'react'
import {
  MAKER_CORE_EDITION_FILTERS,
  MAKER_OFFICIAL_CATALOG,
  matchesEditionFilter,
  type MakerEditionFilterId,
} from '@/lib/maker/catalog'
import { parseRolePackJson } from '@/lib/maker/jsonCodec'
import type { MakerRoleItem, MakerRolePack, MakerRoleTeam } from '@/lib/maker/types'
import { IconCheck, IconClose, IconPlus, IconSearch, IconUpload } from '../MakerIcons'

export interface RoleLibraryTabProps {
  selectedRoleIds: ReadonlySet<string>
  adminPacks: readonly MakerRolePack[]
  personalPacks: readonly MakerRolePack[]
  locale: 'zh-CN' | 'en'
  onToggleRole: (role: MakerRoleItem) => void
  onOpenNewCustomRole: () => void
  onAddPersonalPack: (pack: MakerRolePack) => Promise<void>
  onRemovePersonalPack: (id: string) => Promise<void>
  onNotify: (msg: string) => void
}

const TEAM_FILTERS: readonly { id: 'all' | MakerRoleTeam; zh: string; en: string }[] = [
  { id: 'all', zh: '全', en: 'All' },
  { id: 'townsfolk', zh: '镇', en: 'T' },
  { id: 'outsider', zh: '外', en: 'O' },
  { id: 'minion', zh: '爪', en: 'M' },
  { id: 'demon', zh: '恶', en: 'D' },
  { id: 'traveler', zh: '旅', en: 'Tr' },
  { id: 'fabled', zh: '传', en: 'F' },
  { id: 'loric', zh: '奇', en: 'L' },
]

const TEAM_DOT_COLOR: Readonly<Record<MakerRoleTeam, string>> = {
  townsfolk: '#2E5E84',
  outsider: '#367570',
  minion: '#9B4B2E',
  demon: '#8E3B36',
  traveler: '#6E557A',
  fabled: '#8F6F28',
  loric: '#447052',
}

export function RoleLibraryTab({
  selectedRoleIds,
  adminPacks,
  personalPacks,
  locale,
  onToggleRole,
  onOpenNewCustomRole,
  onAddPersonalPack,
  onRemovePersonalPack,
  onNotify,
}: RoleLibraryTabProps) {
  const [sourceId, setSourceId] = useState<string>('official')
  const [editionFilter, setEditionFilter] = useState<MakerEditionFilterId>('all')
  const [teamFilter, setTeamFilter] = useState<'all' | MakerRoleTeam>('all')
  const [query, setQuery] = useState('')

  const activePack = useMemo(
    () => [...adminPacks, ...personalPacks].find((p) => p.id === sourceId) ?? null,
    [adminPacks, personalPacks, sourceId],
  )

  const filteredRoles = useMemo(() => {
    const baseList = sourceId === 'official'
      ? MAKER_OFFICIAL_CATALOG
      : (activePack?.roles ?? [])
    const q = query.trim().toLowerCase()
    return baseList.filter((role) => {
      if (sourceId === 'official' && !matchesEditionFilter(role, editionFilter)) return false
      if (teamFilter !== 'all' && role.team !== teamFilter) return false
      if (!q) return true
      return (
        role.name.toLowerCase().includes(q) ||
        (role.enName?.toLowerCase().includes(q) ?? false) ||
        role.ability.toLowerCase().includes(q) ||
        role.id.toLowerCase().includes(q)
      )
    })
  }, [activePack, editionFilter, query, sourceId, teamFilter])

  const handleImportPackFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      const text = await file.text()
      const parsed = parseRolePackJson(text, file.name.replace(/\.json$/i, ''))
      const pack: MakerRolePack = {
        id: `pack_${Date.now().toString(36)}`,
        slug: `local-${Date.now().toString(36)}`,
        name: parsed.name.slice(0, 24),
        description: parsed.description,
        source: 'personal',
        roles: parsed.roles,
      }
      await onAddPersonalPack(pack)
      setSourceId(pack.id)
      onNotify(locale === 'en' ? `Imported ${pack.roles.length} roles` : `已导入角色包「${pack.name}」（${pack.roles.length} 个角色）`)
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err))
    } finally {
      e.target.value = ''
    }
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Compact Search & Filter Header */}
      <div className="shrink-0 space-y-2.5 border-b border-[var(--line)] p-3">
        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <IconSearch
              size={14}
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--ink-muted)]"
            />
            <input
              data-testid="maker-role-search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={locale === 'en' ? 'Search roles' : '搜索角色'}
              className="input-field h-8 w-full rounded-lg pl-8 pr-2.5 text-[12px]"
            />
          </div>
          <button
            type="button"
            data-testid="maker-new-custom-role-btn"
            onClick={onOpenNewCustomRole}
            className="flex h-8 shrink-0 items-center gap-1 rounded-lg border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 text-[12px] font-medium text-[var(--ink)] transition-colors hover:bg-[var(--bg-desk)]/60"
          >
            <IconPlus size={14} className="text-[var(--accent)]" />
            <span>{locale === 'en' ? 'Custom' : '自制'}</span>
          </button>
        </div>

        {/* Source chips (Official + expansion packs + import) */}
        <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
          <button
            type="button"
            onClick={() => setSourceId('official')}
            className={`shrink-0 rounded-md px-2 py-1 text-[12px] transition-colors ${
              sourceId === 'official'
                ? 'bg-[var(--bg-elevated)] font-medium text-[var(--ink)] shadow-2xs ring-1 ring-[var(--line)]'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            {locale === 'en' ? 'Official' : '官方'}
          </button>
          {adminPacks.map((pack) => (
            <button
              key={pack.id}
              type="button"
              data-testid={`maker-pack-tab-${pack.slug}`}
              onClick={() => setSourceId(pack.id)}
              className={`shrink-0 rounded-md px-2 py-1 text-[12px] transition-colors ${
                sourceId === pack.id
                  ? 'bg-[var(--bg-elevated)] font-medium text-[var(--ink)] shadow-2xs ring-1 ring-[var(--line)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {pack.name}
            </button>
          ))}
          {personalPacks.map((pack) => (
            <div key={pack.id} className="inline-flex shrink-0 items-center">
              <button
                type="button"
                onClick={() => setSourceId(pack.id)}
                className={`rounded-l-md px-2 py-1 text-[12px] transition-colors ${
                  sourceId === pack.id
                    ? 'bg-[var(--bg-elevated)] font-medium text-[var(--ink)] ring-1 ring-[var(--line)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                {pack.name}
              </button>
              <button
                type="button"
                aria-label="删除个人包"
                onClick={() => {
                  void onRemovePersonalPack(pack.id)
                  if (sourceId === pack.id) setSourceId('official')
                }}
                className="rounded-r-md px-1 py-1 text-[var(--ink-muted)] hover:text-[var(--accent)]"
              >
                <IconClose size={12} />
              </button>
            </div>
          ))}
          <label
            title={locale === 'en' ? 'Import Role Pack JSON' : '导入个人角色包 JSON'}
            className="ml-auto inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-1.5 py-1 text-[11px] text-[var(--ink-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--ink)]"
          >
            <IconUpload size={13} />
            <span>{locale === 'en' ? 'Pack' : '导入包'}</span>
            <input type="file" accept=".json,application/json" className="hidden" onChange={handleImportPackFile} />
          </label>
        </div>

        {/* Edition dropdown + single monochrome team strip */}
        <div className="space-y-2">
          {sourceId === 'official' ? (
            <select
              aria-label="版本筛选"
              value={editionFilter}
              onChange={(e) => setEditionFilter(e.target.value as MakerEditionFilterId)}
              className="input-field h-7 w-full rounded-md px-2 py-0 text-[11px]"
            >
              {MAKER_CORE_EDITION_FILTERS.map((ef) => (
                <option key={ef.id} value={ef.id}>
                  {locale === 'en' ? ef.labelEn : ef.labelZh}
                </option>
              ))}
            </select>
          ) : null}

          <div className="grid w-full grid-cols-8 rounded-md border border-[var(--line)] bg-[var(--bg-desk)]/45 p-0.5">
            {TEAM_FILTERS.map((tf) => {
              const active = teamFilter === tf.id
              return (
                <button
                  key={tf.id}
                  type="button"
                  onClick={() => setTeamFilter(tf.id)}
                  className={`h-6 rounded text-[11px] transition-colors ${
                    active
                      ? 'bg-[var(--bg-elevated)] font-medium text-[var(--ink)] shadow-2xs'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {locale === 'en' ? tf.en : tf.zh}
                </button>
              )
            })}
          </div>
        </div>
      </div>

      {/* Role List */}
      <div className="flex-1 space-y-1 overflow-y-auto p-2">
        {filteredRoles.length === 0 ? (
          <p className="py-10 text-center text-[12px] text-[var(--ink-muted)]">
            {locale === 'en' ? 'No matching roles' : '未找到匹配角色'}
          </p>
        ) : (
          filteredRoles.map((role) => {
            const added = selectedRoleIds.has(role.id.toLowerCase())
            const dotColor = TEAM_DOT_COLOR[role.team]
            const thumb = role.imageDataUrl || role.imageUrl
            return (
              <button
                key={`${role.sourcePack ?? 'off'}-${role.id}`}
                type="button"
                data-testid={`maker-lib-role-${role.id}`}
                onClick={() => onToggleRole(role)}
                className={`flex w-full items-center gap-2.5 rounded-lg border px-2 py-2 text-left transition-colors ${
                  added
                    ? 'border-[var(--accent)]/35 bg-[var(--bg-elevated)]'
                    : 'border-transparent hover:border-[var(--line)] hover:bg-[var(--bg-elevated)]/80'
                }`}
              >
                {/* 28px Role Thumbnail */}
                <div className="flex size-7 shrink-0 items-center justify-center">
                  {thumb ? (
                    <img
                      src={thumb}
                      alt=""
                      loading="lazy"
                      className="size-7 object-contain"
                    />
                  ) : (
                    <span
                      className="flex size-6 items-center justify-center rounded-full text-[11px] font-medium"
                      style={{
                        backgroundColor: `${dotColor}18`,
                        color: dotColor,
                      }}
                    >
                      {role.name.slice(0, 1)}
                    </span>
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-[13px] font-medium text-[var(--ink)]">
                      {role.name}
                    </span>
                    <span
                      className="size-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: dotColor }}
                    />
                  </div>
                  <p className="truncate text-[11px] text-[var(--ink-muted)]">
                    {role.ability}
                  </p>
                </div>

                <span
                  className={`flex size-6 shrink-0 items-center justify-center rounded-md ${
                    added ? 'text-[var(--accent)]' : 'text-[var(--ink-muted)]'
                  }`}
                >
                  {added ? <IconCheck size={14} /> : <IconPlus size={14} />}
                </span>
              </button>
            )
          })
        )}
      </div>
    </div>
  )
}
