import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useIsPresent } from 'motion/react'
import { formatPhaseLabel, type Match, type Phase } from '@/domain'
import { resolvePlayerMentionColor } from '@/lib/customTextCompose'
import type { PlayerStatusSyncResult } from '@/lib/playerStatusSync'
import type { EffectivePlayer } from '@/lib/playerTimeline'
import { localizeRoleName } from '@/lib/roleLocalization'
import { useLocale } from '../hooks/useLocale'
import { toParchmentMentionInk } from '../lib/factionColor'
import { isEditableEventTarget } from '../lib/logShortcuts'
import { buildPrivateChatEventInput } from '../lib/logToolbarUtils'
import type { RecordEventInput } from '../lib/recordComposerMachine'
import { EventLogText } from './EventLogText'
import { GrimoireDialogSurface } from './motion/GrimoireDialog'
import { RoleMentionInput } from './RoleMentionInput'

interface PrivateChatModalProps {
  match: Match
  phase: Phase
  players: readonly EffectivePlayer[]
  liveStatusSync?: PlayerStatusSyncResult
  enableQuickPickDigits?: boolean
  autoCommitOnClose?: boolean
  onCommit: (input: RecordEventInput) => Promise<unknown> | void
  onClose: () => void
}

function participantOrdinalLabel(
  index: number,
  locale: 'zh-CN' | 'en',
): string {
  if (index === 0) return locale === 'en' ? 'A' : '甲'
  if (index === 1) return locale === 'en' ? 'B' : '乙'
  return String(index + 1)
}

/**
 * Lightweight dedicated quick-log modal for two-or-more-player private chats.
 * Reuses `private-chat` log syntax, RoleMentionInput (@/& + coloring),
 * and supports rapid continuous entry via「提交并录下一组」.
 */
export function PrivateChatModal({
  match,
  phase,
  players,
  liveStatusSync,
  enableQuickPickDigits = true,
  autoCommitOnClose = false,
  onCommit,
  onClose,
}: PrivateChatModalProps) {
  const { locale, t } = useLocale()
  const isPresent = useIsPresent()
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [content, setContent] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [loggedBatchCount, setLoggedBatchCount] = useState(0)

  const sortedPlayers = useMemo(
    () => players.slice().sort((a, b) => a.seatIndex - b.seatIndex),
    [players],
  )
  const playerById = useMemo(
    () => new Map(sortedPlayers.map((p) => [p.id, p])),
    [sortedPlayers],
  )

  const previewInput = useMemo(
    () =>
      buildPrivateChatEventInput({
        phaseId: phase.id,
        participantIds: selectedIds,
        content,
        match,
        players: sortedPlayers,
      }),
    [phase.id, selectedIds, content, match, sortedPlayers],
  )

  function toggleParticipant(playerId: string) {
    setSelectedIds((prev) =>
      prev.includes(playerId)
        ? prev.filter((id) => id !== playerId)
        : [...prev, playerId],
    )
  }

  function appendMentionToken(playerId: string) {
    const p = playerById.get(playerId)
    if (!p) return
    const token = `#${p.name} `
    setContent((cur) => {
      if (!cur) return token
      return /\s$/.test(cur) ? `${cur}${token}` : `${cur} ${token}`
    })
  }

  async function submitEntry(keepOpen: boolean) {
    if (!previewInput || submitting) return
    setSubmitting(true)
    try {
      await onCommit(previewInput)
      if (keepOpen) {
        setSelectedIds([])
        setContent('')
        setLoggedBatchCount((c) => c + 1)
      } else {
        onClose()
      }
    } finally {
      setSubmitting(false)
    }
  }

  function handleRequestClose() {
    if (submitting) return
    if (autoCommitOnClose && previewInput) {
      void submitEntry(false)
      return
    }
    onClose()
  }

  const keyHandlerRef = useRef<{
    onRequestClose: () => void
    onQuickDigit: (idx: number) => void
    enableQuickPickDigits: boolean
  }>({
    onRequestClose: () => {},
    onQuickDigit: () => {},
    enableQuickPickDigits,
  })

  useEffect(() => {
    keyHandlerRef.current = {
      onRequestClose: handleRequestClose,
      onQuickDigit: (idx: number) => {
        const target = sortedPlayers[idx]
        if (target) toggleParticipant(target.id)
      },
      enableQuickPickDigits,
    }
  })

  useEffect(() => {
    if (!isPresent) return
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return
        e.preventDefault()
        e.stopPropagation()
        keyHandlerRef.current.onRequestClose()
        return
      }
      if (
        keyHandlerRef.current.enableQuickPickDigits &&
        !isEditableEventTarget(e.target) &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.shiftKey &&
        /^[1-9]$/.test(e.key)
      ) {
        e.preventDefault()
        keyHandlerRef.current.onQuickDigit(Number(e.key) - 1)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [isPresent])

  function handleModalKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && previewInput) {
      e.preventDefault()
      void submitEntry(e.shiftKey)
    }
  }

  return (
    <GrimoireDialogSurface
      variant="sheet"
      zIndexClass="z-40"
      ariaLabelledBy="private-chat-modal-title"
      testId="private-chat-modal"
      onBackdropClick={handleRequestClose}
      onPanelKeyDown={handleModalKeyDown}
      panelClassName="flex max-h-[88dvh] w-full flex-col overflow-hidden sm:max-w-xl"
    >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--bg-panel)] px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <h3
              id="private-chat-modal-title"
              className="heading-card truncate"
            >
              {t('composer:privateChat.title')}
            </h3>
            <span className="shrink-0 rounded border border-[var(--line)] bg-[var(--bg-deep)] px-2 py-0.5 text-[11px] text-[var(--ink-muted)]">
              {formatPhaseLabel(phase.kind, phase.index, locale)}
            </span>
            {loggedBatchCount > 0 && (
              <span
                data-testid="private-chat-batch-toast"
                className="shrink-0 rounded border border-[var(--good)]/35 bg-[var(--good)]/10 px-2 py-0.5 text-[11px] font-medium text-[var(--good)] tabular-nums"
              >
                {t('composer:privateChat.loggedBatchCount', {
                  count: loggedBatchCount,
                })}
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {autoCommitOnClose && previewInput && (
              <button
                type="button"
                data-testid="private-chat-discard"
                disabled={submitting}
                onClick={onClose}
                className="btn-ghost h-8 shrink-0 px-2 text-xs text-[var(--ink-muted)]"
              >
                {t('composer:privateChat.discard')}
              </button>
            )}
            <button
              type="button"
              onClick={handleRequestClose}
              title={
                autoCommitOnClose
                  ? t('composer:privateChat.closeAndAutoCommit')
                  : t('composer:privateChat.close')
              }
              className="btn-ghost h-8 shrink-0 px-2.5 text-xs"
            >
              {t('composer:privateChat.close')}
            </button>
          </div>
        </div>

        {/* Scrollable body */}
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
          {/* Selected participants summary */}
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[var(--ink)]">
                {t('composer:privateChat.participantsLabel')}
              </span>
              {selectedIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="text-[11px] text-[var(--ink-muted)] underline-offset-2 hover:text-[var(--ink)] hover:underline"
                >
                  {t('composer:privateChat.clearSelection')}
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-2">
              {selectedIds.length === 0 ? (
                <>
                  <span className="rounded border border-dashed border-[var(--line-ornament)] px-2 py-0.5 text-xs text-[var(--ink-muted)]">
                    {t('composer:privateChat.slotAWaiting')}
                  </span>
                  <span aria-hidden className="text-xs text-[var(--ink-muted)]">
                    ↔
                  </span>
                  <span className="rounded border border-dashed border-[var(--line-ornament)] px-2 py-0.5 text-xs text-[var(--ink-muted)]">
                    {t('composer:privateChat.slotBWaiting')}
                  </span>
                </>
              ) : (
                <>
                  {selectedIds.map((pid, idx) => {
                    const p = playerById.get(pid)
                    if (!p) return null
                    const role = match.script.roles.find((r) => r.id === p.roleId)
                    const color = toParchmentMentionInk(
                      resolvePlayerMentionColor(role, p.alignment, p.alignmentColor),
                    )
                    return (
                      <span
                        key={pid}
                        className="inline-flex items-center gap-1 rounded border border-[var(--accent)]/40 bg-[var(--bg-elevated)] px-2 py-0.5 text-xs font-medium"
                      >
                        <span className="rounded bg-[var(--accent)]/15 px-1 text-[10px] font-semibold text-[var(--accent)]">
                          {participantOrdinalLabel(idx, locale)}
                        </span>
                        <span style={color ? { color } : undefined}>
                          {match.settings.showSeatNumbers
                            ? `${p.seatIndex + 1}.${p.name}`
                            : p.name}
                        </span>
                        <button
                          type="button"
                          aria-label={t('composer:privateChat.removeAria', {
                            name: p.name,
                          })}
                          onClick={() => toggleParticipant(pid)}
                          className="ml-0.5 inline-flex size-4 items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-black/10 hover:text-[var(--ink)]"
                        >
                          ×
                        </button>
                      </span>
                    )
                  })}
                  {selectedIds.length === 1 && (
                    <>
                      <span aria-hidden className="text-xs text-[var(--ink-muted)]">
                        ↔
                      </span>
                      <span className="rounded border border-dashed border-[var(--line-ornament)] px-2 py-0.5 text-xs text-[var(--ink-muted)]">
                        {t('composer:privateChat.slotBNeedMore')}
                      </span>
                    </>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Seat selection grid */}
          {sortedPlayers.length === 0 ? (
            <p className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/40 px-3 py-3 text-xs text-[var(--ink-muted)]">
              {t('composer:privateChat.emptyTable')}
            </p>
          ) : (
            <div
              data-testid="private-chat-seat-grid"
              className="grid max-h-48 grid-cols-2 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-3"
            >
              {sortedPlayers.map((p, idx) => {
                const role = match.script.roles.find((r) => r.id === p.roleId)
                const color = toParchmentMentionInk(
                  resolvePlayerMentionColor(role, p.alignment, p.alignmentColor),
                )
                const dead = Boolean(liveStatusSync?.byPlayerId.get(p.id)?.dead)
                const selectedIndex = selectedIds.indexOf(p.id)
                const isSelected = selectedIndex !== -1
                return (
                  <button
                    key={p.id}
                    type="button"
                    data-testid={`private-chat-seat-${p.id}`}
                    aria-pressed={isSelected}
                    onClick={() => toggleParticipant(p.id)}
                    className={`flex min-h-10 items-center justify-between gap-1.5 rounded-[2px] border px-2.5 py-1.5 text-left transition active:scale-[0.98] touch-manipulation ${
                      isSelected
                        ? 'border-[var(--accent)] bg-[var(--accent)]/[0.08] ring-1 ring-[var(--accent)]/30'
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
                        {match.settings.showSeatNumbers
                          ? `${p.seatIndex + 1}. `
                          : ''}
                        {p.name}
                      </span>
                      <span className="block truncate text-[10px] text-[var(--ink-muted)]">
                        {role
                          ? localizeRoleName(role, locale)
                          : t('composer:privateChat.unassigned')}
                        {dead ? t('composer:privateChat.deadShort') : ''}
                      </span>
                    </span>
                    {isSelected ? (
                      <span className="inline-flex size-5 shrink-0 items-center justify-center rounded bg-[var(--accent)] text-[10px] font-bold text-[#fbf8f0]">
                        {participantOrdinalLabel(selectedIndex, locale)}
                      </span>
                    ) : (
                      enableQuickPickDigits &&
                      idx < 9 && (
                        <kbd className="hidden shrink-0 rounded border border-[var(--line)] bg-[var(--bg-panel)] px-1 py-0.5 text-[10px] leading-none text-[var(--ink-muted)] lg:inline-flex">
                          {idx + 1}
                        </kbd>
                      )
                    )}
                  </button>
                )
              })}
            </div>
          )}

          {/* Content textarea + quick participant mention buttons */}
          <div>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
              <label
                htmlFor="private-chat-content-input"
                className="text-xs font-medium text-[var(--ink)]"
              >
                {t('composer:privateChat.contentLabel')}
              </label>
              {selectedIds.length > 0 && (
                <div className="flex flex-wrap items-center gap-1">
                  {selectedIds.map((pid) => {
                    const p = playerById.get(pid)
                    if (!p) return null
                    return (
                      <button
                        key={pid}
                        type="button"
                        onClick={() => appendMentionToken(pid)}
                        className="rounded border border-[var(--line)] bg-[var(--bg-deep)] px-2 py-0.5 text-[11px] text-[var(--ink)] transition hover:border-[var(--brass)]"
                        title={t('composer:privateChat.insertPlayerRefTitle', {
                          name: p.name,
                        })}
                      >
                        + {p.seatIndex + 1}.{p.name}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>

            <RoleMentionInput
              id="private-chat-content-input"
              value={content}
              onChange={setContent}
              roles={match.script.roles}
              players={sortedPlayers}
              rows={3}
              aria-label={t('composer:privateChat.contentAria')}
              placeholder={t('composer:privateChat.contentPlaceholder')}
              className="block w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-3 py-2 text-base leading-relaxed text-[var(--ink)] placeholder:text-[var(--ink-muted)]/75 transition-colors focus:border-[var(--brass)] focus:outline-none sm:text-sm"
            />
          </div>

          {/* Live formatted preview */}
          {previewInput && previewInput.text && (
            <div
              data-testid="private-chat-preview"
              className="rounded-[2px] border border-[var(--line-ornament)]/60 bg-[var(--bg-panel)] px-3 py-2 text-xs leading-relaxed text-[var(--ink)]"
            >
              <span className="mr-1.5 text-[10px] font-medium text-[var(--ink-muted)]">
                {t('composer:privateChat.preview')}
              </span>
              <EventLogText
                text={previewInput.text}
                roles={match.script.roles}
                players={sortedPlayers}
              />
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] bg-[var(--bg-panel)] px-4 py-3">
          <span className="hidden text-[11px] text-[var(--ink-muted)] sm:inline">
            {t('composer:privateChat.shortcutHint')}
          </span>
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              data-testid="private-chat-submit-next"
              disabled={!previewInput || submitting}
              onClick={() => void submitEntry(true)}
              className="btn-secondary h-8 px-3 text-xs font-medium"
            >
              {t('composer:privateChat.commitAndNext')}
            </button>
            <button
              type="button"
              data-testid="private-chat-submit"
              disabled={!previewInput || submitting}
              onClick={() => void submitEntry(false)}
              className="btn-primary h-8 px-3.5 text-xs font-medium"
            >
              {t('composer:privateChat.commit')}
            </button>
          </div>
        </div>
    </GrimoireDialogSurface>
  )
}
