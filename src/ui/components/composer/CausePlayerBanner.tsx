import { useState, type Dispatch } from 'react'
import type { Match } from '@/domain'
import { resolvePlayerMentionColor } from '@/lib/customTextCompose'
import type { EffectivePlayer } from '@/lib/playerTimeline'
import { useLocale } from '../../hooks/useLocale'
import {
  playerOptionLabel,
  type RecordComposerAction,
} from '../../lib/recordComposerMachine'

interface CausePlayerBannerProps {
  match: Match
  sortedPlayers: readonly EffectivePlayer[]
  causePlayerId: string | null
  dispatch: Dispatch<RecordComposerAction>
  note?: string
}

/**
 * Compact optional attribution bar for universal record steps (需求①):
 * lets the storyteller attribute an effect to a player's ability (`因X的能力而…`)
 * without bloating every action sub-menu into duplicate rows.
 */
export function CausePlayerBanner({
  match,
  sortedPlayers,
  causePlayerId,
  dispatch,
  note,
}: CausePlayerBannerProps) {
  const { t } = useLocale()
  const [expanded, setExpanded] = useState(false)
  const selectedCause = causePlayerId
    ? sortedPlayers.find((p) => p.id === causePlayerId)
    : undefined

  return (
    <div
      data-testid="cause-player-banner"
      className="mb-2.5 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)]/70 px-2.5 py-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="min-w-0 flex-1">
          <span className="text-[var(--ink-muted)]">
            {t('composer:causeBanner.label')}
          </span>
          {selectedCause ? (
            <span className="font-medium text-[var(--accent-soft)]">
              {playerOptionLabel(match, selectedCause)}
            </span>
          ) : (
            <span className="text-[var(--ink-muted)]/85">
              {t('composer:causeBanner.none')}
            </span>
          )}
          {note && (
            <span className="ml-1.5 text-[11px] text-[var(--ink-muted)]">
              {note}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {selectedCause && (
            <button
              type="button"
              onClick={() => {
                dispatch({ type: 'SET_CAUSE_PLAYER_ID', playerId: null })
                setExpanded(false)
              }}
              className="btn-ghost min-h-7 px-1.5 text-[11px] text-[var(--ink-muted)]"
            >
              {t('composer:causeBanner.clear')}
            </button>
          )}
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="btn-secondary min-h-7 px-2 py-0.5 text-[11px]"
          >
            {expanded
              ? t('composer:causeBanner.collapse')
              : selectedCause
                ? t('composer:causeBanner.change')
                : t('composer:causeBanner.pickPlayer')}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="mt-2 grid max-h-44 grid-cols-1 gap-1.5 overflow-y-auto border-t border-[var(--line)] pt-2 sm:grid-cols-2">
          {sortedPlayers.map((p) => {
            const selected = causePlayerId === p.id
            const role = match.script.roles.find((r) => r.id === p.roleId)
            const color = resolvePlayerMentionColor(
              role,
              p.alignment,
              p.alignmentColor,
            )
            return (
              <button
                key={p.id}
                type="button"
                aria-pressed={selected}
                onClick={() => {
                  dispatch({
                    type: 'SET_CAUSE_PLAYER_ID',
                    playerId: selected ? null : p.id,
                  })
                  setExpanded(false)
                }}
                className={`flex min-h-9 items-center justify-between gap-2 rounded-[2px] border px-2 py-1 text-left text-xs touch-manipulation ${
                  selected
                    ? 'border-[var(--accent-soft)] bg-[var(--bg-deep)] font-medium'
                    : 'border-[var(--line)] bg-[var(--bg-panel)]'
                }`}
              >
                <span
                  className="truncate"
                  style={color ? { color } : undefined}
                >
                  {playerOptionLabel(match, p)}
                </span>
                {selected && (
                  <span className="shrink-0 text-[10px] text-[var(--accent-soft)]">
                    {t('composer:causeBanner.selected')}
                  </span>
                )}
              </button>
            )
          })}
          {sortedPlayers.length === 0 && (
            <p className="col-span-full text-xs text-[var(--ink-muted)]">
              {t('composer:causeBanner.noPlayers')}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
