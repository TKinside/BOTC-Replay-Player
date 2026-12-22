import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence, LayoutGroup, motion, useIsPresent } from 'motion/react'
import {
  readMatchPlayerAwards,
  type AwardIconId,
  type AwardToneId,
  type CustomAwardDef,
  type Match,
  type MatchPlayerAwardEntry,
} from '@/domain'
import {
  AWARD_TONE_IDS,
  AWARD_TONE_PALETTE,
  DEFAULT_AWARD_ICON,
  MAX_AWARD_DESC_LENGTH,
  MAX_AWARD_NAME_LENGTH,
  MAX_AWARD_NOTE_LENGTH,
  normalizeAwardIcon,
} from '@/lib/customAwards'
import { localizeScriptRoles } from '@/lib/roleLocalization'
import { useLocale } from '../hooks/useLocale'
import { useMotionEnabled } from '../hooks/useMotionLevel'
import {
  MOTION_EASE,
  MOTION_EASE_IN,
  MOTION_SPRINGS,
  motionSpring,
} from '../lib/motionPrefs'
import { AwardBadgeIcon } from './AwardBadgeIcon'
import { AwardIconPicker } from './AwardIconPicker'
import { GrimoireDialogSurface } from './motion/GrimoireDialog'
import { GrimoireConfirmDialog } from './motion/GrimoireConfirmDialog'
import { RoleIcon } from './RoleIcon'

type ModalTab = 'award' | 'manage'

export interface MatchAwardsModalProps {
  match: Match
  awards: readonly CustomAwardDef[]
  onToggleAward: (input: {
    award: Pick<CustomAwardDef, 'id' | 'name' | 'tone' | 'icon' | 'description'>
    playerId: string
    note?: string
  }) => void
  onUpdateAwardNote?: (input: {
    awardId: string
    playerId: string
    note?: string
  }) => void
  onSetPlayerAwards: (entries: readonly MatchPlayerAwardEntry[]) => void
  onCreateAward: (input: {
    name: string
    tone: AwardToneId
    icon?: AwardIconId
    description?: string
  }) => CustomAwardDef | null
  onUpdateAward: (
    id: string,
    patch: {
      name?: string
      tone?: AwardToneId
      icon?: AwardIconId
      description?: string
    },
  ) => void
  onDeleteAward: (id: string) => void
  onMoveAward: (id: string, delta: -1 | 1) => void
  onClose: () => void
}

function AwardGrantNoteInput({
  seatNumber,
  playerName,
  initialNote,
  testId,
  onSave,
}: {
  seatNumber: number
  playerName: string
  initialNote: string
  testId: string
  onSave: (note: string) => void
}) {
  const { t } = useLocale()
  const [draft, setDraft] = useState(initialNote)

  function commit() {
    const clean = draft.trim()
    if (clean !== initialNote.trim()) {
      onSave(clean)
    }
  }

  return (
    <label className="flex items-center gap-2 text-[11px]">
      <span className="w-24 shrink-0 truncate text-[var(--ink-muted)]">
        <span className="tabular-nums">{seatNumber}.</span> {playerName}
      </span>
      <input
        type="text"
        maxLength={MAX_AWARD_NOTE_LENGTH}
        data-testid={testId}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            commit()
            ;(e.currentTarget as HTMLInputElement).blur()
          }
        }}
        placeholder={t('editor:awards.notePlaceholder')}
        className="min-h-7 min-w-0 flex-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 text-[11px] text-[var(--ink)] outline-none focus:border-[var(--brass)]"
      />
    </label>
  )
}

function AwardToneSwatches({
  value,
  onChange,
  testIdPrefix,
}: {
  value: AwardToneId
  onChange: (next: AwardToneId) => void
  testIdPrefix: string
}) {
  const { t } = useLocale()
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="radiogroup">
      {AWARD_TONE_IDS.map((toneId) => {
        const style = AWARD_TONE_PALETTE[toneId]
        const active = value === toneId
        return (
          <button
            key={toneId}
            type="button"
            role="radio"
            aria-checked={active}
            data-testid={`${testIdPrefix}-tone-${toneId}`}
            onClick={() => onChange(toneId)}
            className={`inline-flex min-h-7 items-center gap-1.5 rounded-[2px] border px-2 py-0.5 text-[11px] transition-colors touch-manipulation ${
              active
                ? 'font-semibold text-[var(--ink)]'
                : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
            style={
              active
                ? { borderColor: style.bar, backgroundColor: style.bg, color: style.ink }
                : undefined
            }
          >
            <span
              aria-hidden="true"
              className="size-2 shrink-0 rotate-45"
              style={{ backgroundColor: style.bar }}
            />
            <span>{t(`settings:awards.tones.${toneId}`)}</span>
          </button>
        )
      })}
    </div>
  )
}

function AwardCreateForm({
  onSubmit,
  testIdPrefix,
}: {
  onSubmit: (input: {
    name: string
    tone: AwardToneId
    icon?: AwardIconId
    description?: string
  }) => void
  testIdPrefix: string
}) {
  const { t } = useLocale()
  const [name, setName] = useState('')
  const [tone, setTone] = useState<AwardToneId>('brass')
  const [icon, setIcon] = useState<AwardIconId>(DEFAULT_AWARD_ICON)
  const [description, setDescription] = useState('')

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const clean = name.trim()
    if (!clean) return
    onSubmit({
      name: clean,
      tone,
      icon,
      description: description.trim() || undefined,
    })
    setName('')
    setDescription('')
    setTone('brass')
    setIcon(DEFAULT_AWARD_ICON)
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col gap-2.5 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-3"
    >
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-[11px] text-[var(--ink-muted)]">
            {t('settings:awards.nameLabel')}
          </span>
          <input
            type="text"
            maxLength={MAX_AWARD_NAME_LENGTH}
            data-testid={`${testIdPrefix}-name-input`}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('settings:awards.namePlaceholder')}
            className="min-h-8 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-[11px] text-[var(--ink-muted)]">
            {t('settings:awards.descLabel')}
          </span>
          <input
            type="text"
            maxLength={MAX_AWARD_DESC_LENGTH}
            data-testid={`${testIdPrefix}-desc-input`}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t('settings:awards.descPlaceholder')}
            className="min-h-8 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
          />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] text-[var(--ink-muted)]">
          {t('settings:awards.iconLabel')}
        </span>
        <AwardIconPicker
          value={icon}
          tone={tone}
          onChange={setIcon}
          testIdPrefix={testIdPrefix}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <AwardToneSwatches
          value={tone}
          onChange={setTone}
          testIdPrefix={testIdPrefix}
        />
        <button
          type="submit"
          disabled={!name.trim()}
          data-testid={`${testIdPrefix}-submit-btn`}
          className="btn-primary min-h-8 shrink-0 px-3.5 text-xs disabled:opacity-50"
        >
          {t('settings:awards.createBtn')}
        </button>
      </div>
    </form>
  )
}

function MatchAwardManageList({
  awards,
  onCreateAward,
  onUpdateAward,
  onMoveAward,
  onRequestDelete,
}: {
  awards: readonly CustomAwardDef[]
  onCreateAward: (input: {
    name: string
    tone: AwardToneId
    icon?: AwardIconId
    description?: string
  }) => void
  onUpdateAward: (
    id: string,
    patch: {
      name?: string
      tone?: AwardToneId
      icon?: AwardIconId
      description?: string
    },
  ) => void
  onMoveAward: (id: string, delta: -1 | 1) => void
  onRequestDelete: (award: CustomAwardDef) => void
}) {
  const { t } = useLocale()
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editName, setEditName] = useState('')
  const [editTone, setEditTone] = useState<AwardToneId>('brass')
  const [editIcon, setEditIcon] = useState<AwardIconId>(DEFAULT_AWARD_ICON)
  const [editDesc, setEditDesc] = useState('')

  function startEdit(award: CustomAwardDef) {
    setEditingId(award.id)
    setEditName(award.name)
    setEditTone(award.tone)
    setEditIcon(normalizeAwardIcon(award.icon))
    setEditDesc(award.description ?? '')
  }

  function saveEdit() {
    if (!editingId || !editName.trim()) return
    onUpdateAward(editingId, {
      name: editName.trim(),
      tone: editTone,
      icon: editIcon,
      description: editDesc.trim(),
    })
    setEditingId(null)
  }

  return (
    <div className="flex flex-col gap-3">
      <AwardCreateForm onSubmit={onCreateAward} testIdPrefix="modal-award-create" />

      <div className="flex flex-col gap-2">
        {awards.map((award, idx) => {
          const style = AWARD_TONE_PALETTE[award.tone]
          const isEditing = editingId === award.id
          return (
            <div
              key={award.id}
              data-testid={`modal-award-manage-item-${award.id}`}
              className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
            >
              {isEditing ? (
                <div className="flex flex-col gap-2">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      type="text"
                      maxLength={MAX_AWARD_NAME_LENGTH}
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="min-h-8 rounded-[2px] border border-[var(--brass)] bg-[var(--bg-panel)] px-2 text-xs text-[var(--ink)] outline-none"
                    />
                    <input
                      type="text"
                      maxLength={MAX_AWARD_DESC_LENGTH}
                      value={editDesc}
                      onChange={(e) => setEditDesc(e.target.value)}
                      placeholder={t('settings:awards.descPlaceholder')}
                      className="min-h-8 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] text-[var(--ink-muted)]">
                      {t('settings:awards.iconLabel')}
                    </span>
                    <AwardIconPicker
                      value={editIcon}
                      tone={editTone}
                      onChange={setEditIcon}
                      testIdPrefix={`modal-award-edit-${award.id}`}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <AwardToneSwatches
                      value={editTone}
                      onChange={setEditTone}
                      testIdPrefix={`modal-award-edit-${award.id}`}
                    />
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="btn-secondary min-h-7 px-2.5 text-[11px]"
                      >
                        {t('common:actions.cancel')}
                      </button>
                      <button
                        type="button"
                        disabled={!editName.trim()}
                        onClick={saveEdit}
                        className="btn-primary min-h-7 px-2.5 text-[11px] disabled:opacity-50"
                      >
                        {t('common:actions.save')}
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <AwardBadgeIcon
                      icon={award.icon}
                      size={14}
                      style={{ color: style.ink }}
                    />
                    <span className="font-semibold" style={{ color: style.ink }}>
                      {award.name}
                    </span>
                    {award.description ? (
                      <span className="truncate text-[11px] text-[var(--ink-muted)]">
                        {award.description}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      aria-label={t('settings:awards.moveUp')}
                      onClick={() => onMoveAward(award.id, -1)}
                      className="min-h-7 w-7 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-35"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      disabled={idx === awards.length - 1}
                      aria-label={t('settings:awards.moveDown')}
                      onClick={() => onMoveAward(award.id, 1)}
                      className="min-h-7 w-7 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-35"
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      onClick={() => startEdit(award)}
                      className="btn-secondary min-h-7 px-2 text-[11px]"
                    >
                      {t('settings:awards.editBtn')}
                    </button>
                    <button
                      type="button"
                      onClick={() => onRequestDelete(award)}
                      className="min-h-7 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 text-[11px] text-[var(--accent)] hover:border-[var(--accent)]"
                    >
                      {t('settings:awards.deleteBtn')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function MatchAwardsModal({
  match,
  awards,
  onToggleAward,
  onUpdateAwardNote,
  onSetPlayerAwards,
  onCreateAward,
  onUpdateAward,
  onDeleteAward,
  onMoveAward,
  onClose,
}: MatchAwardsModalProps) {
  const { locale, t } = useLocale()
  const motionOn = useMotionEnabled()
  const isPresent = useIsPresent()
  const [tab, setTab] = useState<ModalTab>(() => (awards.length === 0 ? 'manage' : 'award'))
  const [pendingDelete, setPendingDelete] = useState<CustomAwardDef | null>(null)

  const matchEntries = useMemo(() => readMatchPlayerAwards(match), [match])
  const entryByKey = useMemo(
    () => new Map(matchEntries.map((e) => [`${e.awardId}::${e.playerId}`, e])),
    [matchEntries],
  )
  const grantedKeySet = useMemo(
    () => new Set(matchEntries.map((e) => `${e.awardId}::${e.playerId}`)),
    [matchEntries],
  )
  const activeAwardIds = useMemo(() => new Set(awards.map((a) => a.id)), [awards])
  const archivedEntries = useMemo(
    () => matchEntries.filter((e) => !activeAwardIds.has(e.awardId)),
    [matchEntries, activeAwardIds],
  )

  const orderedPlayers = useMemo(
    () => match.players.slice().sort((a, b) => a.seatIndex - b.seatIndex),
    [match.players],
  )
  const playerById = useMemo(
    () => new Map(orderedPlayers.map((p) => [p.id, p])),
    [orderedPlayers],
  )
  const roleById = useMemo(() => {
    const localized = localizeScriptRoles(match.script.roles, locale)
    return new Map(localized.map((r) => [r.id, r]))
  }, [match.script.roles, locale])

  function handleSafeClose() {
    if (!isPresent || pendingDelete) return
    onClose()
  }

  useEffect(() => {
    if (!isPresent || pendingDelete) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isPresent, pendingDelete, onClose])

  function handleCreate(input: {
    name: string
    tone: AwardToneId
    icon?: AwardIconId
    description?: string
  }) {
    const created = onCreateAward(input)
    if (created && awards.length === 0) {
      setTab('award')
    }
  }

  function handleRemoveArchivedEntry(entry: MatchPlayerAwardEntry) {
    onSetPlayerAwards(
      matchEntries.filter(
        (item) => !(item.awardId === entry.awardId && item.playerId === entry.playerId),
      ),
    )
  }

  return (
    <>
      <GrimoireDialogSurface
        variant="center"
        ariaLabel={t('editor:awards.modalTitle')}
        testId="match-awards-modal"
        onBackdropClick={handleSafeClose}
        zIndexClass="z-50"
        panelClassName="grimoire-sheet flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--line)] px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <p className="font-manuscript text-[11px] tracking-[0.1em] text-[var(--brass)]">
              {t('editor:awards.modalEyebrow')}
            </p>
            <h3 className="heading-card mt-0.5 flex items-center gap-2">
              <span>{t('editor:awards.modalTitle')}</span>
              {matchEntries.length > 0 ? (
                <span className="rounded-[2px] border border-[var(--brass)]/55 bg-[var(--bg-panel)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-muted)] tabular-nums">
                  {t('editor:awards.grantedCount', { count: matchEntries.length })}
                </span>
              ) : null}
            </h3>
          </div>
          <button
            type="button"
            data-testid="match-awards-close-btn"
            onClick={handleSafeClose}
            className="btn-secondary min-h-8 shrink-0 px-2.5 text-xs"
          >
            {t('common:actions.close')}
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)]/75 bg-[var(--bg-panel)]/55 px-4 py-2 sm:px-5">
          <LayoutGroup id="match-awards-modal-tabs">
            <div
              role="tablist"
              aria-label={t('editor:awards.tabsAria')}
              className="inline-flex rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-0.5 text-xs"
            >
              {(['award', 'manage'] as const).map((item) => {
                const active = tab === item
                return (
                  <button
                    key={item}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-testid={`match-awards-tab-${item}`}
                    onClick={() => setTab(item)}
                    className={`relative min-h-7 rounded-[2px] px-3 py-1 font-medium transition-colors touch-manipulation ${
                      active ? 'text-[var(--ink)]' : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {active ? (
                      <motion.span
                        layoutId="match-awards-tab-pill"
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/65 bg-[var(--bg-elevated)]"
                        transition={motionSpring(motionOn, MOTION_SPRINGS.snappy)}
                      />
                    ) : null}
                    <span className="relative z-10">
                      {item === 'award'
                        ? t('editor:awards.tabAward', { count: awards.length })
                        : t('editor:awards.tabManage')}
                    </span>
                  </button>
                )
              })}
            </div>
          </LayoutGroup>
          <p className="text-[11px] text-[var(--ink-muted)]">
            {t('editor:awards.multiHint')}
          </p>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 sm:px-5">
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.div
              key={tab}
              initial={motionOn ? { opacity: 0, x: tab === 'manage' ? 10 : -10 } : false}
              animate={{ opacity: 1, x: 0 }}
              exit={
                motionOn
                  ? {
                      opacity: 0,
                      x: tab === 'manage' ? -10 : 10,
                      pointerEvents: 'none',
                      transition: { duration: 0.13, ease: MOTION_EASE_IN },
                    }
                  : { opacity: 0, pointerEvents: 'none' }
              }
              transition={motionOn ? { duration: 0.19, ease: MOTION_EASE } : { duration: 0 }}
            >
              {tab === 'manage' ? (
                <MatchAwardManageList
                  awards={awards}
                  onCreateAward={handleCreate}
                  onUpdateAward={onUpdateAward}
                  onMoveAward={onMoveAward}
                  onRequestDelete={setPendingDelete}
                />
              ) : awards.length === 0 ? (
                <div className="flex flex-col gap-3">
                  <p className="rounded-[2px] border border-dashed border-[var(--brass)]/55 bg-[var(--bg-panel)]/70 px-3 py-2.5 text-xs leading-relaxed text-[var(--ink-muted)]">
                    {t('editor:awards.emptyLibraryHint')}
                  </p>
                  <AwardCreateForm
                    onSubmit={handleCreate}
                    testIdPrefix="modal-award-first"
                  />
                </div>
              ) : orderedPlayers.length === 0 ? (
                <p className="rounded-[2px] border border-dashed border-[var(--line)] bg-[var(--bg-panel)]/65 px-4 py-6 text-center text-xs text-[var(--ink-muted)]">
                  {t('editor:awards.emptyPlayersHint')}
                </p>
              ) : (
                <div className="flex flex-col gap-3">
                  {awards.map((award) => {
                    const style = AWARD_TONE_PALETTE[award.tone]
                    const recipientCount = orderedPlayers.filter((p) =>
                      grantedKeySet.has(`${award.id}::${p.id}`),
                    ).length
                    return (
                      <section
                        key={award.id}
                        data-testid={`match-award-card-${award.id}`}
                        className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] p-3"
                        style={{ borderLeftWidth: 3, borderLeftColor: style.bar }}
                      >
                        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                          <div className="flex min-w-0 flex-wrap items-center gap-2">
                            <AwardBadgeIcon
                              icon={award.icon}
                              size={15}
                              style={{ color: style.ink }}
                            />
                            <h4
                              className="text-xs font-semibold"
                              style={{ color: style.ink }}
                            >
                              {award.name}
                            </h4>
                            {award.description ? (
                              <span className="text-[11px] text-[var(--ink-muted)]">
                                {award.description}
                              </span>
                            ) : null}
                          </div>
                          <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                            {t('editor:awards.recipientCount', { count: recipientCount })}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {orderedPlayers.map((player) => {
                            const selected = grantedKeySet.has(`${award.id}::${player.id}`)
                            const role = player.roleId ? roleById.get(player.roleId) : undefined
                            const overrideRole = player.cognitiveOverrideRoleId
                              ? roleById.get(player.cognitiveOverrideRoleId)
                              : undefined
                            return (
                              <button
                                key={player.id}
                                type="button"
                                aria-pressed={selected}
                                data-testid={`match-award-toggle-${award.id}-${player.id}`}
                                onClick={() =>
                                  onToggleAward({
                                    award: {
                                      id: award.id,
                                      name: award.name,
                                      tone: award.tone,
                                      icon: award.icon,
                                      description: award.description,
                                    },
                                    playerId: player.id,
                                  })
                                }
                                className={`inline-flex min-h-8 items-center gap-1.5 rounded-[2px] border px-2 py-1 text-xs transition-colors touch-manipulation ${
                                  selected
                                    ? 'font-semibold text-[var(--ink)]'
                                    : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink-muted)] hover:border-[var(--brass)]/55 hover:text-[var(--ink)]'
                                }`}
                                style={
                                  selected
                                    ? {
                                        borderColor: style.bar,
                                        backgroundColor: style.bg,
                                        color: style.ink,
                                      }
                                    : undefined
                                }
                              >
                                {role || overrideRole ? (
                                  <span className="text-[10px] opacity-75 tabular-nums">
                                    {player.seatIndex + 1}
                                  </span>
                                ) : null}
                                <RoleIcon
                                  role={role ?? overrideRole}
                                  badgeRole={role ? overrideRole : undefined}
                                  seatLabel={String(player.seatIndex + 1)}
                                  size={18}
                                />
                                <span className="max-w-28 truncate">{player.name}</span>
                                {selected ? (
                                  <span aria-hidden="true" className="text-[10px]">
                                    ✓
                                  </span>
                                ) : null}
                              </button>
                            )
                          })}
                        </div>
                        {onUpdateAwardNote && recipientCount > 0 ? (
                          <div className="mt-2.5 flex flex-col gap-1.5 border-t border-[var(--line)]/65 pt-2">
                            {orderedPlayers
                              .filter((p) => grantedKeySet.has(`${award.id}::${p.id}`))
                              .map((player) => {
                                const entry = entryByKey.get(`${award.id}::${player.id}`)
                                return (
                                  <AwardGrantNoteInput
                                    key={`${award.id}::${player.id}::${entry?.note ?? ''}`}
                                    seatNumber={player.seatIndex + 1}
                                    playerName={player.name}
                                    initialNote={entry?.note ?? ''}
                                    testId={`match-award-note-${award.id}-${player.id}`}
                                    onSave={(nextNote) =>
                                      onUpdateAwardNote({
                                        awardId: award.id,
                                        playerId: player.id,
                                        note: nextNote,
                                      })
                                    }
                                  />
                                )
                              })}
                          </div>
                        ) : null}
                      </section>
                    )
                  })}

                  {archivedEntries.length > 0 ? (
                    <section
                      data-testid="match-awards-archived-section"
                      className="rounded-[2px] border border-dashed border-[var(--line)] bg-[var(--bg-panel)]/55 p-3"
                    >
                      <h4 className="mb-2 text-[11px] font-medium text-[var(--ink-muted)]">
                        {t('editor:awards.archivedTitle')}
                      </h4>
                      <div className="flex flex-wrap gap-1.5">
                        {archivedEntries.map((entry) => {
                          const p = playerById.get(entry.playerId)
                          const style = AWARD_TONE_PALETTE[entry.snapshotTone]
                          return (
                            <span
                              key={`${entry.awardId}::${entry.playerId}`}
                              className="inline-flex items-center gap-1.5 rounded-[2px] border px-2 py-0.5 text-[11px]"
                              style={{
                                borderColor: style.border,
                                backgroundColor: style.bg,
                                color: style.ink,
                              }}
                            >
                              <AwardBadgeIcon icon={entry.snapshotIcon} size={12} />
                              <span className="font-medium">{entry.snapshotName}</span>
                              <span>·</span>
                              <span>{p?.name ?? entry.playerId}</span>
                              {entry.note ? (
                                <span className="max-w-44 truncate opacity-80">
                                  ({entry.note})
                                </span>
                              ) : null}
                              <button
                                type="button"
                                aria-label={t('editor:awards.removeArchivedAria')}
                                onClick={() => handleRemoveArchivedEntry(entry)}
                                className="ml-0.5 opacity-75 hover:opacity-100"
                              >
                                ×
                              </button>
                            </span>
                          )
                        })}
                      </div>
                    </section>
                  ) : null}
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </GrimoireDialogSurface>

      <GrimoireConfirmDialog
        open={pendingDelete !== null}
        dialogKey="modal-award-delete-confirm"
        title={t('settings:awards.deleteConfirmTitle')}
        description={
          pendingDelete
            ? t('settings:awards.deleteConfirmMsg', { name: pendingDelete.name })
            : ''
        }
        confirmLabel={t('settings:awards.deleteBtn')}
        cancelLabel={t('common:actions.cancel')}
        tone="danger"
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) onDeleteAward(pendingDelete.id)
          setPendingDelete(null)
        }}
      />
    </>
  )
}
