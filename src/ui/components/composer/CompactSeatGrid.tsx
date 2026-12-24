import type { Match } from '@/domain'
import { resolvePlayerMentionColor } from '@/lib/customTextCompose'
import type { PlayerStatusSyncResult } from '@/lib/playerStatusSync'
import type { EffectivePlayer } from '@/lib/playerTimeline'
import { localizeRoleName } from '@/lib/roleLocalization'
import { useLocale } from '../../hooks/useLocale'

interface CompactSeatGridProps {
  match: Match
  players: readonly EffectivePlayer[]
  liveStatusSync?: PlayerStatusSyncResult
  selectedIds?: readonly string[]
  showQuickDigits?: boolean
  onSelect: (player: EffectivePlayer) => void
  maxHeightClass?: string
}

/**
 * Compact 2-col (mobile) / 3-col (sm+) seat selector grid with seat numbers,
 * alignment-tinted names, role captions, death badges, and 1-9 desktop hints.
 */
export function CompactSeatGrid({
  match,
  players,
  liveStatusSync,
  selectedIds,
  showQuickDigits = false,
  onSelect,
  maxHeightClass = 'max-h-60',
}: CompactSeatGridProps) {
  const { locale, t } = useLocale()

  if (players.length === 0) {
    return (
      <p className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/40 px-3 py-3 text-xs text-[var(--ink-muted)]">
        {t('composer:compactGrid.noPlayers')}
      </p>
    )
  }

  return (
    <div
      className={`grid ${maxHeightClass} grid-cols-2 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-3`}
    >
      {players.map((p, idx) => {
        const role = match.script.roles.find((r) => r.id === p.roleId)
        const color = resolvePlayerMentionColor(
          role,
          p.alignment,
          p.alignmentColor,
        )
        const dead = Boolean(liveStatusSync?.byPlayerId.get(p.id)?.dead)
        const isSelected = selectedIds ? selectedIds.includes(p.id) : false
        const seatPrefix = match.settings.showSeatNumbers
          ? `${p.seatIndex + 1}. `
          : ''

        return (
          <button
            key={p.id}
            type="button"
            aria-pressed={selectedIds ? isSelected : undefined}
            data-quick-pick-index={idx < 9 ? idx + 1 : undefined}
            onClick={() => onSelect(p)}
            className={`flex min-h-11 items-center justify-between gap-1.5 rounded-[2px] border px-2.5 py-1.5 text-left transition active:scale-[0.98] touch-manipulation ${
              isSelected
                ? 'border-[var(--brass)] bg-[var(--bg-elevated)] ring-1 ring-[var(--brass)]/45'
                : 'border-[var(--line)] bg-[var(--bg-deep)]/45 hover:border-[var(--accent-soft)] hover:bg-[var(--bg-elevated)]'
            } ${dead ? 'opacity-70' : ''}`}
          >
            <span className="min-w-0 flex-1">
              <span
                className={`block truncate text-xs font-medium ${
                  dead ? 'line-through' : ''
                }`}
                style={color ? { color } : undefined}
              >
                {seatPrefix}
                {p.name}
              </span>
              <span className="block truncate text-[10px] text-[var(--ink-muted)]">
                {role
                  ? localizeRoleName(role, locale)
                  : t('composer:compactGrid.unassigned')}
                {dead ? t('composer:compactGrid.deadShort') : ''}
              </span>
            </span>
            {showQuickDigits && idx < 9 && (
              <kbd className="hidden shrink-0 rounded border border-[var(--line)] bg-[var(--bg-panel)] px-1 py-0.5 text-[10px] leading-none text-[var(--ink-muted)] lg:inline-flex">
                {idx + 1}
              </kbd>
            )}
          </button>
        )
      })}
    </div>
  )
}
