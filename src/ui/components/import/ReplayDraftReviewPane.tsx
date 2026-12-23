import { useMemo, useState } from 'react'
import type {
  FactionId,
  PhaseKind,
  RoleDef,
  SavedCustomScript,
  ScriptSnapshot,
} from '@/domain'
import {
  officialRoleLibrary,
  type OfficialEditionId,
} from '@/adapters/script/officialRoleLibrary'
import type { ImageSlice } from '@/lib/longImageSlicer'
import {
  deriveLivePlayerStatuses,
  formatPlayerStatusLabels,
} from '@/lib/playerStatusSync'
import { derivePlayerTimeline } from '@/lib/playerTimeline'
import {
  buildMatchFromImportDraft,
  classifyImportedEvent,
  deriveImportedEventEffects,
  normalizeImportedEventText,
  recomputeDraftIssues,
  type ImportedEventEffectSummary,
  type ImportedEventTypeId,
  type ImportedPhaseDraft,
  type ImportedReplayDraft,
} from '@/lib/replayImportParser'
import {
  computeScriptMismatchSummary,
  type ResolvedImportScript,
} from '@/lib/replayImportScriptResolver'
import { localizeRoleName } from '@/lib/roleLocalization'
import { useLocale } from '../../hooks/useLocale'
import { getFactionLabel } from '../../lib/factionColor'
import { EventLogText } from '../EventLogText'
import { RoleIcon } from '../RoleIcon'

export type DraftScriptSwitchChoice =
  | { kind: 'auto' }
  | { kind: 'official'; editionId: OfficialEditionId }
  | { kind: 'custom'; scriptId: string }

export interface ReplayDraftReviewPaneProps {
  draft: ImportedReplayDraft
  script: ScriptSnapshot
  resolvedScript?: ResolvedImportScript
  customScripts?: readonly SavedCustomScript[]
  slices: readonly ImageSlice[]
  savingScript?: boolean
  onChange: (next: ImportedReplayDraft) => void
  onSwitchScript?: (choice: DraftScriptSwitchChoice) => void
  onUpdateAutoScriptName?: (name: string) => void
  onUpdateCustomRoleFaction?: (roleId: string, faction: FactionId) => void
  onSaveAssembledScript?: () => Promise<void>
}

function ImageReferencePane({ slices }: { slices: readonly ImageSlice[] }) {
  const { t } = useLocale('import')
  const [activeIdx, setActiveIdx] = useState(0)
  const [zoom, setZoom] = useState<'fit' | '100' | '140'>('fit')
  const safeIdx = slices.length > 0 ? Math.min(activeIdx, slices.length - 1) : 0
  const activeSlice = slices[safeIdx]

  return (
    <div className="grimoire-sheet flex flex-col overflow-hidden p-3 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)]">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] pb-2">
        <span className="text-xs font-medium text-[var(--ink)]">
          {t('review.imagePaneTitle')}
        </span>
        {slices.length > 0 && (
          <div className="flex items-center gap-1">
            {(['fit', '100', '140'] as const).map((z) => (
              <button
                key={z}
                type="button"
                onClick={() => setZoom(z)}
                className={`min-h-7 rounded-[2px] border px-2 text-[10px] transition-colors ${
                  zoom === z
                    ? 'border-[var(--brass)] bg-[var(--bg-elevated)] font-medium text-[var(--ink)]'
                    : 'border-[var(--line)] bg-[var(--bg-deep)] text-[var(--ink-muted)] hover:border-[var(--brass)]/50'
                }`}
              >
                {z === 'fit' ? t('review.zoomFit') : `${z}%`}
              </button>
            ))}
          </div>
        )}
      </div>

      {slices.length > 1 && (
        <div className="mb-2 flex gap-1 overflow-x-auto pb-1">
          {slices.map((s, idx) => (
            <button
              key={`${s.filename}-${idx}`}
              type="button"
              onClick={() => setActiveIdx(idx)}
              className={`min-h-7 shrink-0 rounded-[2px] border px-2 text-[11px] tabular-nums transition-colors ${
                safeIdx === idx
                  ? 'border-[var(--accent)] bg-[var(--bg-elevated)] font-medium text-[var(--accent)]'
                  : 'border-[var(--line)] bg-[var(--bg-deep)] text-[var(--ink-muted)]'
              }`}
            >
              {t('slicer.sliceLabel', { index: idx + 1, total: slices.length })}
            </button>
          ))}
        </div>
      )}

      {activeSlice ? (
        <div className="min-h-0 flex-1 overflow-auto rounded-[2px] border border-[var(--line)] bg-[var(--bg-desk)]/60 p-1">
          <img
            src={activeSlice.dataUrl}
            alt={activeSlice.filename}
            className="mx-auto block h-auto"
            style={{
              width: zoom === 'fit' ? '100%' : zoom === '100' ? `${activeSlice.width}px` : `${Math.round(activeSlice.width * 1.4)}px`,
              maxWidth: zoom === 'fit' ? '100%' : 'none',
            }}
          />
        </div>
      ) : (
        <div className="flex min-h-40 items-center justify-center rounded-[2px] border border-dashed border-[var(--line)] bg-[var(--bg-deep)]/40 p-4 text-center text-xs leading-relaxed text-[var(--ink-muted)]">
          {t('review.noImageHint')}
        </div>
      )}
    </div>
  )
}

const CUSTOM_FACTION_OPTIONS: readonly FactionId[] = [
  'townsfolk',
  'outsider',
  'minion',
  'demon',
  'traveler',
  'fabled',
  'unknown',
]

/** Split-pane side-by-side review workbench for imported replay drafts. */
export function ReplayDraftReviewPane({
  draft,
  script,
  resolvedScript,
  customScripts = [],
  slices,
  savingScript = false,
  onChange,
  onSwitchScript,
  onUpdateAutoScriptName,
  onUpdateCustomRoleFaction,
  onSaveAssembledScript,
}: ReplayDraftReviewPaneProps) {
  const { locale, t } = useLocale('import')
  const [editingEventId, setEditingEventId] = useState<string | null>(null)
  const [scriptSavedNotice, setScriptSavedNotice] = useState(false)

  const officialEditions = useMemo(
    () => officialRoleLibrary.listEditions(locale),
    [locale],
  )
  const mismatch = useMemo(() => computeScriptMismatchSummary(draft), [draft])
  const showMismatchWarning =
    Boolean(onSwitchScript) &&
    resolvedScript?.source !== 'auto-assembled' &&
    mismatch.unmatchedCount >= 2 &&
    mismatch.ratio >= 0.4

  const currentScriptSelectValue = useMemo(() => {
    if (!resolvedScript || resolvedScript.source === 'auto-assembled') return 'auto'
    if (resolvedScript.savedScript) return `custom:${resolvedScript.savedScript.id}`
    if (script.origin.kind === 'official-library' && script.origin.editionId) {
      return `official:${script.origin.editionId}`
    }
    return 'auto'
  }, [resolvedScript, script.origin])

  function handleScriptSelectChange(val: string) {
    if (!onSwitchScript) return
    setScriptSavedNotice(false)
    if (val === 'auto') {
      onSwitchScript({ kind: 'auto' })
    } else if (val.startsWith('official:')) {
      onSwitchScript({
        kind: 'official',
        editionId: val.slice('official:'.length) as OfficialEditionId,
      })
    } else if (val.startsWith('custom:')) {
      onSwitchScript({
        kind: 'custom',
        scriptId: val.slice('custom:'.length),
      })
    }
  }

  const roleById = useMemo(
    () => new Map(script.roles.map((r) => [r.id, r])),
    [script.roles],
  )
  const groupedRoles = useMemo(() => {
    const map = new Map<string, RoleDef[]>()
    for (const r of script.roles) {
      const list = map.get(r.faction)
      if (list) list.push(r)
      else map.set(r.faction, [r])
    }
    return Array.from(map.entries())
  }, [script.roles])

  const previewMatch = useMemo(
    () => buildMatchFromImportDraft(draft, script, { matchId: 'preview-import', nowIso: '2026-01-01T00:00:00.000Z' }),
    [draft, script],
  )
  const previewTimeline = useMemo(
    () => derivePlayerTimeline(previewMatch),
    [previewMatch],
  )
  const liveStatusSync = useMemo(
    () => deriveLivePlayerStatuses(previewMatch, previewTimeline),
    [previewMatch, previewTimeline],
  )
  const eventEffectsByDraftId = useMemo(() => {
    const rawMap = deriveImportedEventEffects(
      previewMatch,
      liveStatusSync,
      previewTimeline,
    )
    const byDraftId = new Map<string, ImportedEventEffectSummary>()
    let seq = 0
    for (const ph of draft.phases) {
      for (const ev of ph.events) {
        if (!ev.text.trim()) continue
        seq += 1
        const matchEvId = `ev-preview-import-${seq}`
        const eff = rawMap.get(matchEvId)
        if (eff) byDraftId.set(ev.id, eff)
      }
    }
    return byDraftId
  }, [draft.phases, previewMatch, liveStatusSync, previewTimeline])
  const playerNameById = useMemo(
    () => new Map(draft.players.map((p) => [p.id, p.name])),
    [draft.players],
  )

  const aliveCount = useMemo(() => {
    let alive = 0
    for (const p of draft.players) {
      if (!liveStatusSync.byPlayerId.get(p.id)?.dead) alive += 1
    }
    return alive
  }, [draft.players, liveStatusSync])
  const deadCount = Math.max(0, draft.players.length - aliveCount)
  const totalEvents = useMemo(
    () => draft.phases.reduce((acc, p) => acc + p.events.length, 0),
    [draft.phases],
  )

  function updateDraft(next: ImportedReplayDraft, renormalizeEvents = false) {
    onChange(recomputeDraftIssues(next, script, { renormalizeEvents }))
  }

  function updateSeat(seatIndex: number, patch: Partial<ImportedReplayDraft['players'][number]>) {
    const nextPlayers = draft.players.map((p, i) =>
      i === seatIndex ? { ...p, ...patch } : p,
    )
    updateDraft({ ...draft, players: nextPlayers })
  }

  function moveSeat(seatIndex: number, delta: -1 | 1) {
    const target = seatIndex + delta
    if (target < 0 || target >= draft.players.length) return
    const nextPlayers = draft.players.slice()
    const [moved] = nextPlayers.splice(seatIndex, 1)
    nextPlayers.splice(target, 0, moved!)
    const reindexed = nextPlayers.map((p, idx) => ({ ...p, seatIndex: idx }))
    updateDraft({ ...draft, players: reindexed })
  }

  function removeSeat(seatIndex: number) {
    const nextPlayers = draft.players
      .filter((_, i) => i !== seatIndex)
      .map((p, idx) => ({ ...p, seatIndex: idx }))
    updateDraft({ ...draft, players: nextPlayers })
  }

  function addSeat() {
    const nextIdx = draft.players.length
    let idNum = nextIdx + 1
    const existingIds = new Set(draft.players.map((p) => p.id))
    while (existingIds.has(`p${idNum}`)) idNum += 1
    const nextPlayers = [
      ...draft.players,
      { id: `p${idNum}`, seatIndex: nextIdx, name: `${nextIdx + 1}号玩家` },
    ]
    updateDraft({ ...draft, players: nextPlayers })
  }

  function setBluffAt(slotIdx: number, roleId: string) {
    const next = draft.demonBluffRoleIds.slice()
    while (next.length <= slotIdx) next.push('')
    next[slotIdx] = roleId
    const cleaned = next.filter(Boolean).slice(0, 3)
    const deduped = Array.from(new Set(cleaned))
    updateDraft({
      ...draft,
      demonBluffRoleIds: deduped,
      rawDemonBluffs: slotIdx === 0 && roleId ? [] : draft.rawDemonBluffs,
    })
  }

  function updateEventText(phaseId: string, eventId: string, text: string) {
    const nextPhases = draft.phases.map((ph) =>
      ph.id !== phaseId
        ? ph
        : {
            ...ph,
            events: ph.events.map((ev) =>
              ev.id === eventId
                ? {
                    ...ev,
                    text,
                    rawText: text,
                    typeId: ev.typeLocked ? ev.typeId : classifyImportedEvent(text),
                  }
                : ev,
            ),
          },
    )
    updateDraft({ ...draft, phases: nextPhases })
  }

  function toggleEventType(phaseId: string, eventId: string) {
    const nextPhases = draft.phases.map((ph) =>
      ph.id !== phaseId
        ? ph
        : {
            ...ph,
            events: ph.events.map((ev) => {
              if (ev.id !== eventId) return ev
              const nextType: ImportedEventTypeId =
                ev.typeId === 'announce' ? 'custom' : 'announce'
              return { ...ev, typeId: nextType, typeLocked: true }
            }),
          },
    )
    updateDraft({ ...draft, phases: nextPhases })
  }

  function formatPlayerNames(ids: readonly string[]): string {
    return ids.map((id) => playerNameById.get(id) ?? id).join('、')
  }

  function deleteEvent(phaseId: string, eventId: string) {
    const nextPhases = draft.phases.map((ph) =>
      ph.id !== phaseId
        ? ph
        : { ...ph, events: ph.events.filter((ev) => ev.id !== eventId) },
    )
    updateDraft({ ...draft, phases: nextPhases })
  }

  function addEvent(phaseId: string) {
    const newId = `${phaseId}-ev-${Date.now()}`
    const nextPhases = draft.phases.map((ph) =>
      ph.id !== phaseId
        ? ph
        : {
            ...ph,
            events: [
              ...ph.events,
              { id: newId, text: '', rawText: '', typeId: 'announce' as const },
            ],
          },
    )
    updateDraft({ ...draft, phases: nextPhases })
    setEditingEventId(newId)
  }

  function addPhase() {
    const hasSetup = draft.phases.some((p) => p.kind === 'setup')
    let kind: PhaseKind = 'night'
    let index = 1
    if (!hasSetup) {
      kind = 'setup'
      index = 1
    } else {
      const last = draft.phases[draft.phases.length - 1]
      if (last?.kind === 'night') {
        kind = 'day'
        index = last.index
      } else {
        const maxNight = Math.max(
          0,
          ...draft.phases.filter((p) => p.kind === 'night').map((p) => p.index),
        )
        kind = 'night'
        index = maxNight + 1
      }
    }
    const label =
      kind === 'setup'
        ? t('review.phaseSetup')
        : kind === 'night'
          ? t('review.phaseNight', { index })
          : t('review.phaseDay', { index })
    const newPhase: ImportedPhaseDraft = {
      id: `phase-${kind}-${index}-${Date.now()}`,
      kind,
      index,
      label,
      events: [],
    }
    updateDraft({ ...draft, phases: [...draft.phases, newPhase] })
  }

  return (
    <div
      data-testid="import-review-split"
      className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(320px,42%)_minmax(0,1fr)]"
    >
      <ImageReferencePane slices={slices} />

      <div className="flex min-w-0 flex-col gap-4">
        {/* Per-match Script Bar */}
        {onSwitchScript && (
          <section className="grimoire-sheet p-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="shrink-0 font-medium text-[var(--ink)]">
                {t('review.scriptBarTitle')}
              </span>
              <select
                aria-label={t('review.scriptSwitchAria')}
                data-testid="import-review-script-select"
                value={currentScriptSelectValue}
                onChange={(e) => handleScriptSelectChange(e.target.value)}
                className="min-h-8 min-w-44 flex-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
              >
                <option value="auto">{t('review.scriptOptionAuto')}</option>
                <optgroup label={t('review.scriptGroupOfficial')}>
                  {officialEditions.map((ed) => (
                    <option key={ed.id} value={`official:${ed.id}`}>
                      {ed.name}
                    </option>
                  ))}
                </optgroup>
                {customScripts.length > 0 && (
                  <optgroup label={t('review.scriptGroupLibrary')}>
                    {customScripts.map((s) => (
                      <option key={s.id} value={`custom:${s.id}`}>
                        {s.name}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
              {resolvedScript?.source === 'auto-assembled' && (
                <>
                  <input
                    type="text"
                    data-testid="import-auto-script-name-input"
                    value={script.name}
                    onChange={(e) => {
                      setScriptSavedNotice(false)
                      onUpdateAutoScriptName?.(e.target.value)
                    }}
                    placeholder={t('review.scriptAutoNamePlaceholder')}
                    className="min-h-8 w-44 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
                  />
                  {onSaveAssembledScript && (
                    <button
                      type="button"
                      disabled={savingScript}
                      data-testid="import-save-assembled-script-btn"
                      onClick={() => {
                        void onSaveAssembledScript().then(() => setScriptSavedNotice(true))
                      }}
                      className="btn-secondary min-h-8 px-2.5 text-[11px] disabled:opacity-50"
                    >
                      {savingScript ? t('review.savingScript') : t('review.saveScriptBtn')}
                    </button>
                  )}
                </>
              )}
            </div>
            {resolvedScript?.source === 'auto-assembled' && (
              <p className="mt-1.5 text-[11px] text-[var(--ink-muted)]">
                {t('review.scriptAutoSummary', {
                  official: resolvedScript.officialRoleCount,
                  custom: resolvedScript.customRoleCount,
                })}
                {scriptSavedNotice ? ` · ${t('review.scriptSavedHint')}` : ''}
              </p>
            )}
            {showMismatchWarning && (
              <div
                data-testid="import-script-mismatch-warning"
                className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-amber-600/45 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900"
              >
                <span>
                  {t('review.mismatchWarning', {
                    unmatched: mismatch.unmatchedCount,
                    total: mismatch.totalSeatsWithRole,
                  })}
                </span>
                <button
                  type="button"
                  data-testid="import-switch-to-auto-btn"
                  onClick={() => onSwitchScript({ kind: 'auto' })}
                  className="font-medium text-[var(--crystal)] underline"
                >
                  {t('review.switchToAutoBtn')}
                </button>
              </div>
            )}
          </section>
        )}

        {/* Match Meta */}
        <section className="grimoire-sheet p-4">
          <h3 className="heading-card mb-3 flex items-center gap-1.5">
            <span aria-hidden="true" className="size-1.5 rotate-45 bg-[var(--brass)]" />
            {t('review.metaTitle')}
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="flex flex-col gap-1 text-xs sm:col-span-2">
              <span className="text-[11px] text-[var(--ink-muted)]">{t('review.fieldTitle')}</span>
              <input
                type="text"
                data-testid="import-draft-title"
                value={draft.title}
                onChange={(e) => updateDraft({ ...draft, title: e.target.value })}
                className="min-h-9 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs">
              <span className="text-[11px] text-[var(--ink-muted)]">{t('review.fieldDate')}</span>
              <input
                type="date"
                value={draft.playedAt ?? ''}
                onChange={(e) =>
                  updateDraft({
                    ...draft,
                    playedAt: e.target.value || undefined,
                  })
                }
                className="min-h-9 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
              />
            </label>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1 text-xs">
              <span className="text-[11px] text-[var(--ink-muted)]">{t('review.fieldWinner')}</span>
              <div className="flex gap-1.5">
                <select
                  data-testid="import-draft-winner"
                  value={draft.winner}
                  onChange={(e) =>
                    updateDraft({
                      ...draft,
                      winner: e.target.value as ImportedReplayDraft['winner'],
                    })
                  }
                  className="min-h-9 flex-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
                >
                  <option value="unset">{t('review.winnerUnset')}</option>
                  <option value="good">{t('review.winnerGood')}</option>
                  <option value="evil">{t('review.winnerEvil')}</option>
                  <option value="other">{t('review.winnerOther')}</option>
                </select>
                {draft.winner === 'other' && (
                  <input
                    type="text"
                    value={draft.winnerNote ?? ''}
                    onChange={(e) =>
                      updateDraft({ ...draft, winnerNote: e.target.value || undefined })
                    }
                    placeholder={t('review.winnerNotePlaceholder')}
                    className="min-h-9 w-36 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
                  />
                )}
              </div>
            </div>

            <div className="flex flex-col gap-1 text-xs">
              <span className="text-[11px] text-[var(--ink-muted)]">{t('review.bluffsLabel')}</span>
              <div className="grid grid-cols-3 gap-1.5">
                {[0, 1, 2].map((slotIdx) => (
                  <select
                    key={slotIdx}
                    value={draft.demonBluffRoleIds[slotIdx] ?? ''}
                    onChange={(e) => setBluffAt(slotIdx, e.target.value)}
                    className="min-h-9 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-1.5 text-[11px] text-[var(--ink)] outline-none focus:border-[var(--brass)]"
                  >
                    <option value="">{t('review.bluffEmpty')}</option>
                    {groupedRoles.map(([faction, list]) => (
                      <optgroup
                        key={faction}
                        label={getFactionLabel(faction as RoleDef['faction'], locale)}
                      >
                        {list.map((r) => (
                          <option key={r.id} value={r.id}>
                            {localizeRoleName(r, locale)}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                ))}
              </div>
              {draft.rawDemonBluffs.length > 0 && (
                <p className="text-[11px] text-[#9A6314]">
                  {t('review.unmatchedBluffHint', {
                    names: draft.rawDemonBluffs.join('、'),
                  })}
                </p>
              )}
            </div>
          </div>
        </section>

        {/* Seats & Starting Roles */}
        <section className="grimoire-sheet p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="heading-card flex items-center gap-1.5">
              <span aria-hidden="true" className="size-1.5 rotate-45 bg-[var(--crystal)]" />
              {t('review.seatsTitle', { count: draft.players.length })}
            </h3>
            <button
              type="button"
              onClick={addSeat}
              className="btn-secondary min-h-8 px-2.5 text-[11px]"
            >
              {t('review.addSeat')}
            </button>
          </div>

          {draft.players.length === 0 ? (
            <p className="rounded-[2px] border border-amber-600/40 bg-amber-50/70 px-3 py-2 text-xs text-amber-900">
              {t('review.issuesEmptyPlayers')}
            </p>
          ) : (
            <div className="flex flex-col divide-y divide-[var(--line)]/70 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)]/60">
              {draft.players.map((seat, idx) => {
                const role = seat.roleId ? roleById.get(seat.roleId) : undefined
                const overrideRole = seat.cognitiveOverrideRoleId
                  ? roleById.get(seat.cognitiveOverrideRoleId)
                  : undefined
                const hasRoleWarning = !role && Boolean(seat.rawRoleText)
                const hasOverrideWarning = !overrideRole && Boolean(seat.rawOverrideText)
                const seatStatus = liveStatusSync.byPlayerId.get(seat.id)
                const seatCondLabels = formatPlayerStatusLabels(seatStatus, locale)
                return (
                  <div
                    key={seat.id}
                    data-testid={`import-seat-row-${seat.id}`}
                    className={`flex flex-wrap items-center gap-2 px-2.5 py-2 text-xs ${
                      hasRoleWarning || hasOverrideWarning
                        ? 'bg-amber-50/80 ring-1 ring-inset ring-amber-500/45'
                        : ''
                    }`}
                  >
                    <span className="w-6 shrink-0 text-center font-medium text-[var(--ink-muted)] tabular-nums">
                      {idx + 1}
                    </span>
                    <div className="shrink-0">
                      <RoleIcon
                        role={role ?? overrideRole}
                        badgeRole={role ? overrideRole : undefined}
                        seatLabel={String(idx + 1)}
                        size={30}
                      />
                    </div>
                    <input
                      type="text"
                      value={seat.name}
                      onChange={(e) => updateSeat(idx, { name: e.target.value })}
                      placeholder={t('review.seatNamePlaceholder')}
                      className="min-h-8 w-28 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)] sm:w-32"
                    />
                    <select
                      aria-label={`${seat.name} role`}
                      data-testid={`import-seat-role-${seat.id}`}
                      value={seat.roleId ?? ''}
                      onChange={(e) =>
                        updateSeat(idx, {
                          roleId: e.target.value || undefined,
                          rawRoleText: e.target.value ? undefined : seat.rawRoleText,
                        })
                      }
                      className={`min-h-8 min-w-28 flex-1 rounded-[2px] border bg-[var(--bg-panel)] px-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)] ${
                        hasRoleWarning ? 'border-amber-600' : 'border-[var(--line)]'
                      }`}
                    >
                      <option value="">{t('review.roleUnassigned')}</option>
                      {groupedRoles.map(([faction, list]) => (
                        <optgroup
                          key={faction}
                          label={getFactionLabel(faction as RoleDef['faction'], locale)}
                        >
                          {list.map((r) => (
                            <option key={r.id} value={r.id}>
                              {localizeRoleName(r, locale)}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                    {role?.source === 'user' && onUpdateCustomRoleFaction && (
                      <select
                        aria-label={t('review.customRoleFactionAria')}
                        data-testid={`import-custom-faction-${seat.id}`}
                        value={role.faction}
                        onChange={(e) =>
                          onUpdateCustomRoleFaction(role.id, e.target.value as FactionId)
                        }
                        className="min-h-8 w-20 rounded-[2px] border border-[var(--brass)]/60 bg-[var(--bg-panel)] px-1 text-[11px] text-[var(--ink)] outline-none focus:border-[var(--brass)]"
                      >
                        {CUSTOM_FACTION_OPTIONS.map((f) => (
                          <option key={f} value={f}>
                            {getFactionLabel(f, locale)}
                          </option>
                        ))}
                      </select>
                    )}
                    <select
                      aria-label={`${seat.name} override`}
                      value={seat.cognitiveOverrideRoleId ?? ''}
                      onChange={(e) =>
                        updateSeat(idx, {
                          cognitiveOverrideRoleId: e.target.value || undefined,
                          rawOverrideText: e.target.value ? undefined : seat.rawOverrideText,
                        })
                      }
                      className={`min-h-8 w-28 rounded-[2px] border bg-[var(--bg-panel)] px-1.5 text-[11px] text-[var(--ink)] outline-none focus:border-[var(--brass)] ${
                        hasOverrideWarning ? 'border-amber-600' : 'border-[var(--line)]'
                      }`}
                    >
                      <option value="">{t('review.overrideNone')}</option>
                      {groupedRoles.map(([faction, list]) => (
                        <optgroup
                          key={faction}
                          label={getFactionLabel(faction as RoleDef['faction'], locale)}
                        >
                          {list.map((r) => (
                            <option key={r.id} value={r.id}>
                              {t('review.overridePrefix')}
                              {localizeRoleName(r, locale)}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                    {(seatStatus?.dead || seatCondLabels.length > 0) && (
                      <div
                        data-testid={`import-seat-status-${seat.id}`}
                        className="flex shrink-0 flex-wrap items-center gap-1"
                      >
                        {seatStatus?.dead && (
                          <span className="rounded-[2px] border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)]">
                            {t('review.seatStatusDead')}
                          </span>
                        )}
                        {seatCondLabels.map((lbl) => (
                          <span
                            key={lbl}
                            className="rounded-[2px] border border-[var(--brass)]/45 bg-[var(--bg-panel)] px-1.5 py-0.5 text-[10px] text-[var(--ink-muted)]"
                          >
                            {lbl}
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="ml-auto flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        aria-label={t('review.moveUpAria')}
                        disabled={idx === 0}
                        onClick={() => moveSeat(idx, -1)}
                        className="min-h-7 w-7 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-35"
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        aria-label={t('review.moveDownAria')}
                        disabled={idx === draft.players.length - 1}
                        onClick={() => moveSeat(idx, 1)}
                        className="min-h-7 w-7 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-35"
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        aria-label={t('review.removeSeatAria')}
                        onClick={() => removeSeat(idx)}
                        className="min-h-7 w-7 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] text-[11px] text-[var(--accent)] hover:border-[var(--accent)]"
                      >
                        ×
                      </button>
                    </div>
                    {(hasRoleWarning || hasOverrideWarning) && (
                      <div className="flex w-full flex-wrap gap-2 pl-8 text-[11px] text-amber-800">
                        {hasRoleWarning && (
                          <span data-testid={`import-unmatched-role-${seat.id}`}>
                            {t('review.unmatchedRoleBadge', { raw: seat.rawRoleText })}
                          </span>
                        )}
                        {hasOverrideWarning && (
                          <span>
                            {t('review.unmatchedOverrideBadge', { raw: seat.rawOverrideText })}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </section>

        {/* Phases & Events */}
        <section className="grimoire-sheet p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="heading-card flex items-center gap-1.5">
                <span aria-hidden="true" className="size-1.5 rotate-45 bg-[var(--accent)]" />
                {t('review.phasesTitle', { count: totalEvents })}
              </h3>
              <p className="mt-0.5 text-[11px] text-[var(--ink-muted)] tabular-nums">
                {t('review.timelineSummary', { alive: aliveCount, dead: deadCount })}
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => updateDraft(draft, true)}
                className="btn-secondary min-h-8 px-2.5 text-[11px]"
              >
                {t('review.renormalizeBtn')}
              </button>
              <button
                type="button"
                onClick={addPhase}
                className="btn-secondary min-h-8 px-2.5 text-[11px]"
              >
                {t('review.addPhaseBtn')}
              </button>
            </div>
          </div>

          {draft.phases.length === 0 ? (
            <p className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/40 px-3 py-3 text-xs text-[var(--ink-muted)]">
              {t('review.issuesEmptyEvents')}
            </p>
          ) : (
            <div className="flex flex-col gap-3">
              {draft.phases.map((phase) => (
                <div
                  key={phase.id}
                  className="overflow-hidden rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)]/70"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--bg-panel)] px-3 py-1.5">
                    <span className="text-xs font-medium text-[var(--ink)]">
                      {phase.label ||
                        (phase.kind === 'setup'
                          ? t('review.phaseSetup')
                          : phase.kind === 'night'
                            ? t('review.phaseNight', { index: phase.index })
                            : phase.kind === 'end'
                              ? t('review.phaseEnd')
                              : t('review.phaseDay', { index: phase.index }))}
                    </span>
                    <button
                      type="button"
                      onClick={() => addEvent(phase.id)}
                      className="text-[11px] font-medium text-[var(--crystal)] hover:underline"
                    >
                      {t('review.addEventBtn')}
                    </button>
                  </div>
                  {phase.events.length === 0 ? (
                    <p className="px-3 py-2 text-[11px] text-[var(--ink-muted)]">
                      {t('review.emptyEvents')}
                    </p>
                  ) : (
                    <ul className="divide-y divide-[var(--line)]/60">
                      {phase.events.map((ev) => {
                        const isEditing = editingEventId === ev.id
                        const isAnnounce = ev.typeId !== 'custom'
                        const eff = eventEffectsByDraftId.get(ev.id)
                        const effectPills: Array<{ key: string; label: string; tone: 'carmine' | 'crystal' | 'brass' }> = []
                        if (eff) {
                          if (eff.diedPlayerIds.length > 0) {
                            effectPills.push({
                              key: 'died',
                              label: t('review.effectDied', { names: formatPlayerNames(eff.diedPlayerIds) }),
                              tone: 'carmine',
                            })
                          }
                          if (eff.revivedPlayerIds.length > 0) {
                            effectPills.push({
                              key: 'revived',
                              label: t('review.effectRevived', { names: formatPlayerNames(eff.revivedPlayerIds) }),
                              tone: 'crystal',
                            })
                          }
                          if (eff.poisonedPlayerIds.length > 0) {
                            effectPills.push({
                              key: 'poisoned',
                              label: t('review.effectPoisoned', { names: formatPlayerNames(eff.poisonedPlayerIds) }),
                              tone: 'brass',
                            })
                          }
                          if (eff.drunkPlayerIds.length > 0) {
                            effectPills.push({
                              key: 'drunk',
                              label: t('review.effectDrunk', { names: formatPlayerNames(eff.drunkPlayerIds) }),
                              tone: 'brass',
                            })
                          }
                          if (eff.madPlayerIds.length > 0) {
                            effectPills.push({
                              key: 'mad',
                              label: t('review.effectMad', { names: formatPlayerNames(eff.madPlayerIds) }),
                              tone: 'brass',
                            })
                          }
                          if (eff.roleChangedPlayerIds.length > 0) {
                            effectPills.push({
                              key: 'role',
                              label: t('review.effectRoleChanged', { names: formatPlayerNames(eff.roleChangedPlayerIds) }),
                              tone: 'crystal',
                            })
                          }
                          if (eff.alignmentChangedPlayerIds.length > 0) {
                            effectPills.push({
                              key: 'align',
                              label: t('review.effectAlignmentChanged', { names: formatPlayerNames(eff.alignmentChangedPlayerIds) }),
                              tone: 'crystal',
                            })
                          }
                          if (eff.gainedAbilityPlayerIds.length > 0) {
                            effectPills.push({
                              key: 'gain',
                              label: t('review.effectGainedAbility', { names: formatPlayerNames(eff.gainedAbilityPlayerIds) }),
                              tone: 'crystal',
                            })
                          }
                          if (eff.lostAbilityPlayerIds.length > 0) {
                            effectPills.push({
                              key: 'lose',
                              label: t('review.effectLostAbility', { names: formatPlayerNames(eff.lostAbilityPlayerIds) }),
                              tone: 'carmine',
                            })
                          }
                        }
                        return (
                          <li key={ev.id} className="px-3 py-2 text-xs">
                            {isEditing ? (
                              <div className="flex flex-col gap-1.5">
                                <textarea
                                  rows={2}
                                  value={ev.text}
                                  onChange={(e) =>
                                    updateEventText(phase.id, ev.id, e.target.value)
                                  }
                                  placeholder={t('review.eventPlaceholder')}
                                  className="w-full rounded-[2px] border border-[var(--brass)] bg-[var(--bg-panel)] px-2 py-1.5 text-xs text-[var(--ink)] outline-none"
                                />
                                <div className="flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateEventText(
                                        phase.id,
                                        ev.id,
                                        normalizeImportedEventText(
                                          ev.text,
                                          draft.players,
                                          script.roles,
                                        ),
                                      )
                                    }
                                    className="btn-secondary min-h-7 px-2 text-[11px]"
                                  >
                                    {t('review.renormalizeBtn')}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingEventId(null)}
                                    className="btn-primary min-h-7 px-2.5 text-[11px]"
                                  >
                                    {t('review.doneEditBtn')}
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex min-w-0 flex-1 flex-col gap-1">
                                  <div className="flex items-start gap-2 leading-relaxed text-[var(--ink)]">
                                    <button
                                      type="button"
                                      data-testid={`import-event-type-${ev.id}`}
                                      aria-label={t('review.toggleEventTypeAria')}
                                      title={t('review.toggleEventTypeAria')}
                                      onClick={() => toggleEventType(phase.id, ev.id)}
                                      className={`mt-0.5 shrink-0 rounded-[2px] border px-1.5 py-0.5 text-[10px] leading-none transition-colors touch-manipulation ${
                                        isAnnounce
                                          ? 'border-[var(--brass)]/65 bg-[var(--bg-panel)] font-medium text-[var(--brass)] hover:border-[var(--brass)]'
                                          : 'border-[var(--line)] bg-[var(--bg-deep)]/50 text-[var(--ink-muted)] hover:border-[var(--brass)]/50'
                                      }`}
                                    >
                                      {isAnnounce
                                        ? t('review.eventTypeAnnounce')
                                        : t('review.eventTypeCustom')}
                                    </button>
                                    <div className="min-w-0 flex-1">
                                      <EventLogText
                                        text={ev.text || ev.rawText}
                                        roles={script.roles}
                                        players={previewMatch.players}
                                      />
                                    </div>
                                  </div>
                                  {effectPills.length > 0 && (
                                    <div
                                      data-testid={`import-event-effects-${ev.id}`}
                                      className="flex flex-wrap gap-1 pl-11"
                                    >
                                      {effectPills.map((pill) => (
                                        <span
                                          key={pill.key}
                                          className={`rounded-[2px] border px-1.5 py-0.5 text-[10px] leading-tight ${
                                            pill.tone === 'carmine'
                                              ? 'border-[var(--accent)]/40 bg-[var(--accent)]/10 text-[var(--accent)]'
                                              : pill.tone === 'crystal'
                                                ? 'border-[var(--crystal)]/40 bg-[var(--crystal)]/10 text-[var(--crystal)]'
                                                : 'border-[var(--brass)]/45 bg-[var(--brass)]/10 text-[#7A5D28]'
                                          }`}
                                        >
                                          {pill.label}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </div>
                                <div className="flex shrink-0 items-center gap-1.5 text-[11px]">
                                  <button
                                    type="button"
                                    onClick={() => setEditingEventId(ev.id)}
                                    className="text-[var(--crystal)] hover:underline"
                                  >
                                    {t('review.editEventBtn')}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => deleteEvent(phase.id, ev.id)}
                                    className="text-[var(--accent)] hover:underline"
                                  >
                                    {t('review.deleteEventBtn')}
                                  </button>
                                </div>
                              </div>
                            )}
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
