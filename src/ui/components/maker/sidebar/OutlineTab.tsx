import { useMemo, useState } from 'react'
import type { MakerRoleItem, MakerRoleTeam, MakerSelection } from '@/lib/maker/types'
import {
  IconArrowDown,
  IconArrowUp,
  IconChevronRight,
  IconClose,
  IconGrip,
  IconLinkJinx,
  IconPlus,
  IconSparkSort,
} from '../MakerIcons'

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

const TEAM_META: Readonly<Record<MakerRoleTeam, { zh: string; en: string; color: string }>> = {
  townsfolk: { zh: '镇民', en: 'Town', color: '#2E5E84' },
  outsider: { zh: '外来', en: 'Out', color: '#367570' },
  minion: { zh: '爪牙', en: 'Min', color: '#9B4B2E' },
  demon: { zh: '恶魔', en: 'Dem', color: '#8E3B36' },
  traveler: { zh: '旅行', en: 'Trav', color: '#6E557A' },
  fabled: { zh: '传奇', en: 'Fab', color: '#8F6F28' },
  loric: { zh: '奇遇', en: 'Lor', color: '#447052' },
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

  const quickBlocks: Array<{ sel: MakerSelection; zh: string; en: string }> = [
    { sel: { kind: 'script' }, zh: '标题与作者信息', en: 'Title & Author' },
    { sel: { kind: 'top-notice' }, zh: '顶部说明牌', en: 'Top Notice' },
    { sel: { kind: 'night-strips' }, zh: '夜晚顺序竖条', en: 'Night Strips' },
    { sel: { kind: 'bottom-hints' }, zh: '底部规则提示', en: 'Bottom Hints' },
    { sel: { kind: 'back-cover' }, zh: '背面封底与人数表', en: 'Back Cover' },
  ]

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Page Layers */}
      <div className="shrink-0 space-y-0.5 border-b border-[var(--line)] p-3">
        <div className="mb-1.5 px-1 text-[11px] font-medium text-[var(--ink-muted)]">
          {locale === 'en' ? 'Page Blocks' : '页面结构'}
        </div>
        {quickBlocks.map((b) => {
          const active = selection?.kind === b.sel.kind
          return (
            <button
              key={b.sel.kind}
              type="button"
              onClick={() => onSelect(b.sel)}
              className={`flex h-8 w-full items-center justify-between rounded-md px-2 text-left text-[12px] transition-colors ${
                active
                  ? 'bg-[var(--bg-elevated)] font-medium text-[var(--ink)] shadow-2xs ring-1 ring-[var(--line)]'
                  : 'text-[var(--ink-muted)] hover:bg-[var(--bg-elevated)]/60 hover:text-[var(--ink)]'
              }`}
            >
              <span>{locale === 'en' ? b.en : b.zh}</span>
              <IconChevronRight size={13} className="opacity-60" />
            </button>
          )
        })}
      </div>

      {/* Role Actions */}
      <div className="shrink-0 space-y-2.5 border-b border-[var(--line)] p-3">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            data-testid="maker-sao-sort-btn"
            onClick={onSaoSort}
            className="flex h-8 items-center justify-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--bg-elevated)] px-2 text-[12px] font-medium text-[var(--ink)] transition-colors hover:bg-[var(--bg-desk)]/60"
          >
            <IconSparkSort size={14} className="text-[var(--ink-muted)]" />
            <span>{locale === 'en' ? 'SAO Sort' : '智能排序'}</span>
          </button>
          <button
            type="button"
            data-testid="maker-jinx-scan-btn"
            onClick={onApplyOfficialJinxes}
            className="flex h-8 items-center justify-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--bg-elevated)] px-2 text-[12px] font-medium text-[var(--ink)] transition-colors hover:bg-[var(--bg-desk)]/60"
          >
            <IconLinkJinx size={14} className="text-[var(--ink-muted)]" />
            <span>{locale === 'en' ? 'Jinxes' : '官方相克'}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => setTeamFilter('all')}
            className={`rounded-md px-2 py-0.5 text-[11px] tabular-nums transition-colors ${
              teamFilter === 'all'
                ? 'bg-[var(--bg-elevated)] font-medium text-[var(--ink)] ring-1 ring-[var(--line)]'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            {locale === 'en' ? 'All' : '全部'} {roles.length}
          </button>
          {(Object.keys(TEAM_META) as MakerRoleTeam[]).map((t) =>
            counts[t] > 0 ? (
              <button
                key={t}
                type="button"
                onClick={() => setTeamFilter(t)}
                className={`rounded-md px-1.5 py-0.5 text-[11px] tabular-nums transition-colors ${
                  teamFilter === t
                    ? 'bg-[var(--bg-elevated)] font-medium text-[var(--ink)] ring-1 ring-[var(--line)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                {locale === 'en' ? TEAM_META[t].en : TEAM_META[t].zh} {counts[t]}
              </button>
            ) : null,
          )}
          <button
            type="button"
            onClick={onOpenNewCustomRole}
            title="新建自制角色"
            className="ml-auto flex size-6 items-center justify-center rounded-md text-[var(--ink-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--accent)]"
          >
            <IconPlus size={14} />
          </button>
        </div>
      </div>

      {/* Drag-Reorderable List */}
      <div className="flex-1 space-y-0.5 overflow-y-auto p-2">
        {visible.length === 0 ? (
          <p className="py-8 text-center text-[12px] text-[var(--ink-muted)]">
            {locale === 'en' ? 'No roles yet' : '尚未添加角色'}
          </p>
        ) : (
          visible.map((role) => {
            const selected = selection?.kind === 'role' && selection.roleId === role.id
            const meta = TEAM_META[role.team]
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
                className={`group flex h-9 cursor-pointer items-center justify-between gap-2 rounded-lg border px-2 text-[13px] transition-colors ${
                  selected
                    ? 'border-[var(--accent)]/40 bg-[var(--bg-elevated)]'
                    : 'border-transparent hover:bg-[var(--bg-elevated)]/75'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <IconGrip size={13} className="shrink-0 cursor-grab text-[var(--ink-muted)]/60" />
                  <span
                    className="size-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: meta.color }}
                  />
                  <span className="truncate text-[var(--ink)]">{role.name}</span>
                  {role.jinxes && role.jinxes.length > 0 ? (
                    <span className="shrink-0 text-[10px] text-[var(--accent)]">相克</span>
                  ) : null}
                </div>
                <div className="hidden shrink-0 items-center gap-0.5 text-[var(--ink-muted)] group-hover:flex">
                  <button
                    type="button"
                    aria-label="上移"
                    onClick={(e) => { e.stopPropagation(); onMoveRole(role.id, -1) }}
                    className="rounded p-1 hover:bg-[var(--bg-desk)]/60 hover:text-[var(--ink)]"
                  >
                    <IconArrowUp size={12} />
                  </button>
                  <button
                    type="button"
                    aria-label="下移"
                    onClick={(e) => { e.stopPropagation(); onMoveRole(role.id, 1) }}
                    className="rounded p-1 hover:bg-[var(--bg-desk)]/60 hover:text-[var(--ink)]"
                  >
                    <IconArrowDown size={12} />
                  </button>
                  <button
                    type="button"
                    aria-label="移出"
                    onClick={(e) => { e.stopPropagation(); onRemoveRole(role.id) }}
                    className="rounded p-1 hover:bg-[var(--accent)]/10 hover:text-[var(--accent)]"
                  >
                    <IconClose size={12} />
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
