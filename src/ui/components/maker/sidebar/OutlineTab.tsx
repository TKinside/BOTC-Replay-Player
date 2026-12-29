import { useMemo, useState } from 'react'
import type { MakerRoleItem, MakerRoleTeam, MakerSelection } from '@/lib/maker/types'

export interface OutlineTabProps {
  roles: readonly MakerRoleItem[]
  selection: MakerSelection | null
  locale: 'zh-CN' | 'en'
  onSelect: (sel: MakerSelection) => void
  onSaoSort: () => void
  onApplyOfficialJinxes: () => void
  onOpenNewCustomRole: () => void
  onReorderRoles: (fromId: string, toId: string) => void
  onMoveRole: (roleId: string, dir: -1 | 1) => void
  onRemoveRole: (roleId: string) => void
}

const TEAM_LABELS: Readonly<Record<MakerRoleTeam, { zh: string; en: string; color: string }>> = {
  townsfolk: { zh: '镇民', en: 'Town', color: '#26547C' },
  outsider: { zh: '外来者', en: 'Out', color: '#2D6B66' },
  minion: { zh: '爪牙', en: 'Min', color: '#9B4828' },
  demon: { zh: '恶魔', en: 'Dem', color: '#8E2A2A' },
  traveler: { zh: '旅行', en: 'Trav', color: '#6B4C7A' },
  fabled: { zh: '传奇', en: 'Fab', color: '#8F6A1E' },
  loric: { zh: '奇遇', en: 'Lor', color: '#3B6E4C' },
}

export function OutlineTab({
  roles,
  selection,
  locale,
  onSelect,
  onSaoSort,
  onApplyOfficialJinxes,
  onOpenNewCustomRole,
  onReorderRoles,
  onMoveRole,
  onRemoveRole,
}: OutlineTabProps) {
  const [teamFilter, setTeamFilter] = useState<'all' | MakerRoleTeam>('all')
  const [draggingId, setDraggingId] = useState<string | null>(null)

  const counts = useMemo(() => {
    const map: Record<MakerRoleTeam, number> = {
      townsfolk: 0,
      outsider: 0,
      minion: 0,
      demon: 0,
      traveler: 0,
      fabled: 0,
      loric: 0,
    }
    for (const r of roles) map[r.team] += 1
    return map
  }, [roles])

  const visible = roles.filter((r) => teamFilter === 'all' || r.team === teamFilter)

  const quickBlocks: Array<{ sel: MakerSelection; labelZh: string; labelEn: string }> = [
    { sel: { kind: 'script' }, labelZh: '剧本标题与作者信息', labelEn: 'Title & Script Info' },
    { sel: { kind: 'top-notice' }, labelZh: '顶部说明牌', labelEn: 'Top Notice Banner' },
    { sel: { kind: 'night-strips' }, labelZh: '左右夜晚顺序竖条', labelEn: 'Night-Order Strips' },
    { sel: { kind: 'bottom-hints' }, labelZh: '底部规则提示框', labelEn: 'Bottom Hints Box' },
    { sel: { kind: 'back-cover' }, labelZh: '背面封底与人数表', labelEn: 'Back Cover & Table' },
  ]

  return (
    <div className="flex h-full flex-col gap-2.5 overflow-hidden p-3">
      {/* Quick block selectors */}
      <div className="space-y-1">
        {quickBlocks.map((b) => {
          const active = selection?.kind === b.sel.kind
          return (
            <button
              key={b.sel.kind}
              type="button"
              onClick={() => onSelect(b.sel)}
              className={`flex w-full items-center justify-between rounded px-2 py-1 text-left text-[11px] transition-colors ${
                active
                  ? 'bg-[var(--accent)]/12 font-semibold text-[var(--accent)]'
                  : 'bg-[var(--bg-elevated)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              <span>{locale === 'en' ? b.labelEn : b.labelZh}</span>
              <span>›</span>
            </button>
          )
        })}
      </div>

      {/* Action toolbar */}
      <div className="grid grid-cols-3 gap-1.5 border-y border-[var(--line)] py-2">
        <button
          type="button"
          data-testid="maker-sao-sort-btn"
          onClick={onSaoSort}
          className="btn-secondary px-1.5 py-1 text-[10px]"
        >
          {locale === 'en' ? 'SAO Sort' : '智能排序'}
        </button>
        <button
          type="button"
          data-testid="maker-jinx-scan-btn"
          onClick={onApplyOfficialJinxes}
          className="btn-secondary px-1.5 py-1 text-[10px]"
        >
          {locale === 'en' ? 'Jinxes' : '官方相克'}
        </button>
        <button
          type="button"
          onClick={onOpenNewCustomRole}
          className="btn-primary px-1.5 py-1 text-[10px]"
        >
          {locale === 'en' ? '+ Role' : '+ 自制角色'}
        </button>
      </div>

      {/* Counts & team filter pills */}
      <div className="flex flex-wrap gap-1">
        <button
          type="button"
          onClick={() => setTeamFilter('all')}
          className={`rounded px-1.5 py-0.5 text-[10px] ${
            teamFilter === 'all' ? 'bg-[var(--ink)] text-[#FBF8F0]' : 'bg-[var(--bg-desk)]/70 text-[var(--ink-muted)]'
          }`}
        >
          {locale === 'en' ? 'All' : '全部'} {roles.length}
        </button>
        {(Object.keys(TEAM_LABELS) as MakerRoleTeam[]).map((t) =>
          counts[t] > 0 ? (
            <button
              key={t}
              type="button"
              onClick={() => setTeamFilter(t)}
              className={`rounded px-1.5 py-0.5 text-[10px] ${
                teamFilter === t ? 'bg-[var(--accent)] text-[#FBF8F0]' : 'bg-[var(--bg-desk)]/70 text-[var(--ink-muted)]'
              }`}
            >
              {locale === 'en' ? TEAM_LABELS[t].en : TEAM_LABELS[t].zh} {counts[t]}
            </button>
          ) : null,
        )}
      </div>

      {/* Reorderable role list */}
      <div className="flex-1 space-y-1 overflow-y-auto pr-1">
        {visible.length === 0 ? (
          <p className="py-6 text-center text-xs text-[var(--ink-muted)]">
            {locale === 'en' ? 'No roles yet' : '尚未添加角色'}
          </p>
        ) : (
          visible.map((role) => {
            const selected = selection?.kind === 'role' && selection.roleId === role.id
            const meta = TEAM_LABELS[role.team]
            return (
              <div
                key={role.id}
                draggable
                onDragStart={() => setDraggingId(role.id)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (draggingId && draggingId !== role.id) {
                    onReorderRoles(draggingId, role.id)
                  }
                  setDraggingId(null)
                }}
                onDragEnd={() => setDraggingId(null)}
                onClick={() => onSelect({ kind: 'role', roleId: role.id })}
                className={`flex cursor-pointer items-center justify-between gap-1.5 rounded border px-2 py-1 text-xs transition-colors ${
                  selected
                    ? 'border-[var(--accent)] bg-[var(--accent)]/10'
                    : 'border-transparent bg-[var(--bg-elevated)] hover:border-[var(--line)]'
                }`}
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="cursor-grab text-[var(--ink-muted)]">⋮⋮</span>
                  <span
                    className="size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: meta.color }}
                  />
                  <span className="truncate font-medium text-[var(--ink)]">{role.name}</span>
                  {role.jinxes && role.jinxes.length > 0 ? (
                    <span className="rounded bg-[#8E3B36]/12 px-1 text-[9px] text-[#8E3B36]">
                      相克
                    </span>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-0.5 text-[10px] text-[var(--ink-muted)]">
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); onMoveRole(role.id, -1) }}
                    className="px-1 hover:text-[var(--ink)]"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); onMoveRole(role.id, 1) }}
                    className="px-1 hover:text-[var(--ink)]"
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); onRemoveRole(role.id) }}
                    className="px-1 hover:text-[#8E3B36]"
                  >
                    ×
                  </button>
                </div>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
