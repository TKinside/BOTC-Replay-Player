import { useState } from 'react'
import type { AwardIconId, AwardToneId, CustomAwardDef } from '@/domain'
import {
  AWARD_TONE_IDS,
  AWARD_TONE_PALETTE,
  DEFAULT_AWARD_ICON,
  MAX_AWARD_DESC_LENGTH,
  MAX_AWARD_NAME_LENGTH,
  normalizeAwardIcon,
} from '@/lib/customAwards'
import { useLocale } from '../../hooks/useLocale'
import { AwardBadgeIcon } from '../AwardBadgeIcon'
import { AwardIconPicker } from '../AwardIconPicker'
import { DraftingEmptyEmblem } from '../DraftingEmptyEmblem'
import { GrimoireConfirmDialog } from '../motion/GrimoireConfirmDialog'
import { FeatureUnlockGate } from '../auth/FeatureUnlockGate'
import { SettingsSectionFrame } from './SettingsPrimitives'

export function CustomAwardsSettingsPanel({
  awards,
  locked = false,
  onCreateAward,
  onUpdateAward,
  onDeleteAward,
  onMoveAward,
}: {
  awards: readonly CustomAwardDef[]
  locked?: boolean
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
}) {
  const { t } = useLocale()
  const [name, setName] = useState('')
  const [tone, setTone] = useState<AwardToneId>('brass')
  const [icon, setIcon] = useState<AwardIconId>(DEFAULT_AWARD_ICON)
  const [description, setDescription] = useState('')

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editName, setEditName] = useState('')
  const [editTone, setEditTone] = useState<AwardToneId>('brass')
  const [editIcon, setEditIcon] = useState<AwardIconId>(DEFAULT_AWARD_ICON)
  const [editDesc, setEditDesc] = useState('')

  const [pendingDelete, setPendingDelete] = useState<CustomAwardDef | null>(null)

  function handleCreate(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    onCreateAward({
      name: name.trim(),
      tone,
      icon,
      description: description.trim() || undefined,
    })
    setName('')
    setDescription('')
    setTone('brass')
    setIcon(DEFAULT_AWARD_ICON)
  }

  function startEdit(item: CustomAwardDef) {
    setEditingId(item.id)
    setEditName(item.name)
    setEditTone(item.tone)
    setEditIcon(normalizeAwardIcon(item.icon))
    setEditDesc(item.description ?? '')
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

  function renderTonePicker(
    current: AwardToneId,
    onPick: (next: AwardToneId) => void,
    testIdPrefix: string,
  ) {
    return (
      <div className="flex flex-wrap items-center gap-1.5" role="radiogroup">
        {AWARD_TONE_IDS.map((toneId) => {
          const style = AWARD_TONE_PALETTE[toneId]
          const active = current === toneId
          return (
            <button
              key={toneId}
              type="button"
              role="radio"
              aria-checked={active}
              data-testid={`${testIdPrefix}-tone-${toneId}`}
              onClick={() => onPick(toneId)}
              className={`inline-flex min-h-7 items-center gap-1.5 rounded-[2px] border px-2 py-0.5 text-[11px] transition-colors touch-manipulation ${
                active
                  ? 'font-semibold'
                  : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
              style={
                active
                  ? {
                      borderColor: style.bar,
                      backgroundColor: style.bg,
                      color: style.ink,
                    }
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

  if (locked) {
    return (
      <SettingsSectionFrame
        headingId="settings-awards-heading"
        title={t('settings:awards.title')}
        description={t('settings:awards.description')}
      >
        <div className="mt-4">
          <FeatureUnlockGate
            testId="awards-settings-auth-gate"
            loginBtnTestId="awards-settings-login-btn"
            compact
            title={t('settings:awards.gateTitle')}
            description={t('settings:awards.gateDesc')}
            localSummaryNote={
              awards.length > 0
                ? t('settings:awards.gateLocalNote', { count: awards.length })
                : undefined
            }
            emblemVariant="scroll"
          />
        </div>
      </SettingsSectionFrame>
    )
  }

  return (
    <SettingsSectionFrame
      headingId="settings-awards-heading"
      title={t('settings:awards.title')}
      description={t('settings:awards.description')}
    >
      <form
        onSubmit={handleCreate}
        className="mt-4 flex flex-col gap-3 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-3.5"
      >
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
          <label className="flex flex-col gap-1 text-xs">
            <span className="text-[11px] text-[var(--ink-muted)]">
              {t('settings:awards.nameLabel')}
            </span>
            <input
              type="text"
              maxLength={MAX_AWARD_NAME_LENGTH}
              data-testid="settings-award-name-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('settings:awards.namePlaceholder')}
              className="min-h-9 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="text-[11px] text-[var(--ink-muted)]">
              {t('settings:awards.descLabel')}
            </span>
            <input
              type="text"
              maxLength={MAX_AWARD_DESC_LENGTH}
              data-testid="settings-award-desc-input"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('settings:awards.descPlaceholder')}
              className="min-h-9 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
            />
          </label>
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-[var(--ink-muted)]">
              {t('settings:awards.iconLabel')}
            </span>
            <AwardIconPicker
              value={icon}
              tone={tone}
              onChange={setIcon}
              testIdPrefix="settings-award-create"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            {renderTonePicker(tone, setTone, 'settings-award-create')}
            <button
              type="submit"
              disabled={!name.trim()}
              data-testid="settings-award-create-btn"
              className="btn-primary min-h-8 shrink-0 px-4 text-xs disabled:opacity-50"
            >
              {t('settings:awards.createBtn')}
            </button>
          </div>
        </div>
      </form>

      {awards.length === 0 ? (
        <div
          data-testid="settings-awards-empty"
          className="mt-4 flex flex-col items-center gap-2 rounded-[2px] border border-dashed border-[var(--line)] bg-[var(--bg-deep)]/35 px-4 py-8 text-center"
        >
          <DraftingEmptyEmblem variant="scroll" className="size-9 opacity-75" />
          <p className="text-xs text-[var(--ink-muted)]">
            {t('settings:awards.empty')}
          </p>
        </div>
      ) : (
        <ul className="mt-4 flex flex-col gap-2">
          {awards.map((award, idx) => {
            const style = AWARD_TONE_PALETTE[award.tone]
            const isEditing = editingId === award.id
            return (
              <li
                key={award.id}
                data-testid={`settings-award-item-${award.id}`}
                className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2.5 text-xs"
                style={{ borderLeftWidth: 3, borderLeftColor: style.bar }}
              >
                {isEditing ? (
                  <div className="flex flex-col gap-2.5">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input
                        type="text"
                        maxLength={MAX_AWARD_NAME_LENGTH}
                        data-testid="settings-award-edit-name-input"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="min-h-8 rounded-[2px] border border-[var(--brass)] bg-[var(--bg-panel)] px-2.5 text-xs text-[var(--ink)] outline-none"
                      />
                      <input
                        type="text"
                        maxLength={MAX_AWARD_DESC_LENGTH}
                        value={editDesc}
                        onChange={(e) => setEditDesc(e.target.value)}
                        placeholder={t('settings:awards.descPlaceholder')}
                        className="min-h-8 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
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
                        testIdPrefix="settings-award-edit"
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {renderTonePicker(editTone, setEditTone, 'settings-award-edit')}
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
                          data-testid="settings-award-edit-save-btn"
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
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <AwardBadgeIcon
                          icon={award.icon}
                          size={15}
                          style={{ color: style.ink }}
                        />
                        <span className="font-semibold" style={{ color: style.ink }}>
                          {award.name}
                        </span>
                        <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-1.5 py-0.5 text-[10px] text-[var(--ink-muted)]">
                          {t(`settings:awards.tones.${award.tone}`)}
                        </span>
                      </div>
                      {award.description ? (
                        <p className="mt-1 pl-6 text-[11px] text-[var(--ink-muted)]">
                          {award.description}
                        </p>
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
                        data-testid={`settings-award-edit-btn-${award.id}`}
                        onClick={() => startEdit(award)}
                        className="btn-secondary min-h-7 px-2.5 text-[11px]"
                      >
                        {t('settings:awards.editBtn')}
                      </button>
                      <button
                        type="button"
                        data-testid={`settings-award-delete-btn-${award.id}`}
                        onClick={() => setPendingDelete(award)}
                        className="min-h-7 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 text-[11px] text-[var(--accent)] hover:border-[var(--accent)]"
                      >
                        {t('settings:awards.deleteBtn')}
                      </button>
                    </div>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}

      <p className="mt-3 text-[11px] text-[var(--ink-muted)]">
        {t('settings:awards.footnote')}
      </p>

      <GrimoireConfirmDialog
        open={pendingDelete !== null}
        dialogKey="settings-award-delete-confirm"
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
    </SettingsSectionFrame>
  )
}
