import { useMemo, useState } from 'react'
import {
  MAKER_CORE_EDITION_FILTERS,
  MAKER_OFFICIAL_CATALOG,
  matchesEditionFilter,
  type MakerEditionFilterId,
} from '@/lib/maker/catalog'
import { parseRolePackJson } from '@/lib/maker/jsonCodec'
import type { MakerRoleItem, MakerRolePack, MakerRoleTeam } from '@/lib/maker/types'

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
  { id: 'townsfolk', zh: '镇民', en: 'Town' },
  { id: 'outsider', zh: '外来', en: 'Out' },
  { id: 'minion', zh: '爪牙', en: 'Min' },
  { id: 'demon', zh: '恶魔', en: 'Dem' },
  { id: 'traveler', zh: '旅行', en: 'Trav' },
  { id: 'fabled', zh: '传奇', en: 'Fab' },
  { id: 'loric', zh: '奇遇', en: 'Lor' },
]

const TEAM_BADGE_COLOR: Readonly<Record<MakerRoleTeam, string>> = {
  townsfolk: '#26547C',
  outsider: '#2D6B66',
  minion: '#9B4828',
  demon: '#8E2A2A',
  traveler: '#6B4C7A',
  fabled: '#8F6A1E',
  loric: '#3B6E4C',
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
      : sourceId === 'personal-all'
        ? personalPacks.flatMap((p) => p.roles)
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
  }, [activePack, editionFilter, personalPacks, query, sourceId, teamFilter])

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
      onNotify(locale === 'en' ? `Imported ${pack.roles.length} roles` : `已导入个人角色包「${pack.name}」（${pack.roles.length} 个角色）`)
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err))
    } finally {
      e.target.value = ''
    }
  }

  return (
    <div className="flex h-full flex-col gap-2.5 overflow-hidden p-3">
      <div className="flex items-center gap-1.5">
        <input
          data-testid="maker-role-search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={locale === 'en' ? 'Search roles / ability…' : '搜索角色名或能力…'}
          className="input-field min-w-0 flex-1 py-1 text-xs"
        />
        <button
          type="button"
          data-testid="maker-new-custom-role-btn"
          onClick={onOpenNewCustomRole}
          className="btn-primary shrink-0 px-2 py-1 text-[11px]"
        >
          {locale === 'en' ? '+ Custom' : '+ 自制'}
        </button>
      </div>

      {/* Source Tabs: Official + Admin Packs + Personal Packs */}
      <div className="flex flex-wrap gap-1">
        <button
          type="button"
          onClick={() => setSourceId('official')}
          className={`rounded border px-2 py-0.5 text-[11px] transition-colors ${
            sourceId === 'official'
              ? 'border-[var(--accent)] bg-[var(--accent)] text-[#FBF8F0]'
              : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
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
            className={`rounded border px-2 py-0.5 text-[11px] transition-colors ${
              sourceId === pack.id
                ? 'border-[var(--accent)] bg-[var(--accent)] text-[#FBF8F0]'
                : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            {pack.name}
          </button>
        ))}
        {personalPacks.map((pack) => (
          <div key={pack.id} className="inline-flex items-center">
            <button
              type="button"
              onClick={() => setSourceId(pack.id)}
              className={`rounded-l border px-2 py-0.5 text-[11px] transition-colors ${
                sourceId === pack.id
                  ? 'border-[var(--accent)] bg-[var(--accent)] text-[#FBF8F0]'
                  : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink-muted)]'
              }`}
            >
              {pack.name}
            </button>
            <button
              type="button"
              title="删除个人包"
              onClick={() => {
                void onRemovePersonalPack(pack.id)
                if (sourceId === pack.id) setSourceId('official')
              }}
              className="rounded-r border border-l-0 border-[var(--line)] bg-[var(--bg-elevated)] px-1 py-0.5 text-[11px] text-[var(--ink-muted)] hover:text-[#8E3B36]"
            >
              ×
            </button>
          </div>
        ))}
        <label className="cursor-pointer rounded border border-dashed border-[var(--brass)] px-2 py-0.5 text-[11px] text-[var(--brass)] hover:bg-[var(--brass)]/10">
          {locale === 'en' ? '+ Pack JSON' : '+ 导入包'}
          <input type="file" accept=".json,application/json" className="hidden" onChange={handleImportPackFile} />
        </label>
      </div>

      {/* Edition Sub-Filters (for official source) */}
      {sourceId === 'official' ? (
        <div className="flex flex-wrap gap-1">
          {MAKER_CORE_EDITION_FILTERS.map((ef) => (
            <button
              key={ef.id}
              type="button"
              onClick={() => setEditionFilter(ef.id)}
              className={`rounded px-1.5 py-0.5 text-[10px] ${
                editionFilter === ef.id
                  ? 'bg-[#35536B] text-[#FBF8F0]'
                  : 'bg-[var(--bg-desk)]/70 text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {locale === 'en' ? ef.labelEn : ef.labelZh}
            </button>
          ))}
        </div>
      ) : null}

      {/* Team Filter Pills */}
      <div className="flex flex-wrap gap-1 border-b border-[var(--line)] pb-2">
        {TEAM_FILTERS.map((tf) => (
          <button
            key={tf.id}
            type="button"
            onClick={() => setTeamFilter(tf.id)}
            className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
              teamFilter === tf.id
                ? 'bg-[var(--ink)] text-[#FBF8F0]'
                : 'text-[var(--ink-muted)] hover:bg-[var(--bg-desk)]/60'
            }`}
          >
            {locale === 'en' ? tf.en : tf.zh}
          </button>
        ))}
      </div>

      {/* Role List */}
      <div className="flex-1 space-y-1 overflow-y-auto pr-1">
        {filteredRoles.length === 0 ? (
          <p className="py-8 text-center text-xs text-[var(--ink-muted)]">
            {locale === 'en' ? 'No matching roles' : '未找到匹配角色'}
          </p>
        ) : (
          filteredRoles.map((role) => {
            const added = selectedRoleIds.has(role.id.toLowerCase())
            const dotColor = TEAM_BADGE_COLOR[role.team] || '#52483F'
            return (
              <button
                key={`${role.sourcePack ?? 'off'}-${role.id}`}
                type="button"
                data-testid={`maker-lib-role-${role.id}`}
                onClick={() => onToggleRole(role)}
                className={`flex w-full items-start gap-2 rounded border px-2 py-1.5 text-left transition-colors ${
                  added
                    ? 'border-[var(--accent)]/60 bg-[var(--accent)]/8'
                    : 'border-transparent bg-[var(--bg-elevated)] hover:border-[var(--line)]'
                }`}
              >
                <span
                  className="mt-1 size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: dotColor }}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate text-xs font-semibold text-[var(--ink)]">
                      {role.name}
                    </span>
                    <span className="shrink-0 text-[10px] text-[var(--ink-muted)]">
                      {added ? (locale === 'en' ? 'Added ✓' : '已加入 ✓') : '+'}
                    </span>
                  </div>
                  <p className="line-clamp-2 text-[10px] leading-snug text-[var(--ink-muted)]">
                    {role.ability}
                  </p>
                </div>
              </button>
            )
          })
        )}
      </div>
    </div>
  )
}
