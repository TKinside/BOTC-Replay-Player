import { useState, type Dispatch } from 'react'
import type { Match } from '@/domain'
import {
  CUSTOM_ACTION_DEFAULT_COLOR,
  CUSTOM_ACTION_OPTION_ID,
  getTextColorPresets,
  normalizeTextColorHex,
  resolvePlayerMentionColor,
} from '@/lib/customTextCompose'
import { resolveSeatRoles } from '@/lib/cognitiveOverride'
import type { EffectivePlayer } from '@/lib/playerTimeline'
import { shouldAutoFocusRoleSearch } from '@/lib/roleAssignFlow'
import { getCustomTextActionLabel, type CustomTextActionDef } from '@/registries'
import { useLocale } from '../../hooks/useLocale'
import {
  formatGroupActorLabel,
  getGroupEntity,
  getGroupEntityOptions,
  groupEntitySelectValue,
} from '../../lib/groupRecordActions'
import { formatRecordFinalText } from '../../lib/playerRecordActions'
import {
  memberTokensForGroup,
  playerLogLabel,
  playerOptionLabel,
  toneClass,
  type RecordComposerAction,
  type RecordComposerState,
} from '../../lib/recordComposerMachine'
import { EventLogText } from '../EventLogText'
import { ImageAttachmentPicker } from '../ImageAttachmentPicker'
import { RoleIcon } from '../RoleIcon'
import { RoleMentionInput } from '../RoleMentionInput'

interface Props {
  match: Match
  state: RecordComposerState
  dispatch: Dispatch<RecordComposerAction>
  activePhasePlayers: readonly EffectivePlayer[]
  sortedPlayers: readonly EffectivePlayer[]
  customTextActions: readonly CustomTextActionDef[]
  finalCustomPreview: string
  onSelectDraftImages: (files: FileList | null) => void
  onSaveAsQuickAction?: (draft: {
    text: string
    actorPlayerIds?: string[]
    targetPlayerIds?: string[]
  }) => void
}

function shouldAutoFocusInput(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  return shouldAutoFocusRoleSearch({
    hasFineHoverPointer: window.matchMedia('(hover: hover) and (pointer: fine)')
      .matches,
    hasCoarsePointer: window.matchMedia('(pointer: coarse)').matches,
  })
}

export function CustomAndImageComposer({
  match,
  state,
  dispatch,
  activePhasePlayers,
  sortedPlayers,
  customTextActions,
  finalCustomPreview,
  onSelectDraftImages,
  onSaveAsQuickAction,
}: Props) {
  const { locale, t } = useLocale('composer')
  const { session } = state
  const [showQuickMultiActor, setShowQuickMultiActor] = useState(false)
  if (!session) return null
  const isEditing = Boolean(session.editingEventId)
  const groupEntityOptions = getGroupEntityOptions(locale)
  const textColorPresets = getTextColorPresets(locale)

  if (session.mode === 'image') {
    return (
      <div className="flex flex-col gap-3">
        <ImageAttachmentPicker
          images={state.draftImages}
          uploading={state.uploadingImages}
          error={state.imageUploadError}
          onSelectFiles={onSelectDraftImages}
          onRemove={(id) => dispatch({ type: 'REMOVE_DRAFT_IMAGE', id })}
        />

        <label className="block text-xs text-[var(--ink-muted)]">
          {t('customAndImage.imageNoteLabel')}
          <span className="ml-1 font-normal text-[var(--ink-muted)]/80">
            {t('customAndImage.syntaxHint')}
          </span>
          <RoleMentionInput
            className="mt-1 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-2.5 py-2 text-base text-[var(--ink)] sm:text-sm"
            rows={2}
            value={state.text}
            onChange={(val) => dispatch({ type: 'SET_TEXT', text: val })}
            roles={match.script.roles}
            players={activePhasePlayers}
            placeholder={t('customAndImage.imagePlaceholder')}
            aria-label={t('customAndImage.imageNoteAria')}
          />
        </label>

        <label className="flex items-center gap-2 text-xs text-[var(--ink-muted)]">
          <input
            type="checkbox"
            checked={state.endWithPeriod}
            onChange={(e) =>
              dispatch({
                type: 'SET_END_WITH_PERIOD',
                endWithPeriod: e.target.checked,
              })
            }
            className="size-4 accent-[var(--accent)]"
          />
          {t('modal.endWithPeriod')}
        </label>

        {state.text.trim() ? (
          <p className="rounded-[2px] bg-[var(--bg-deep)]/60 px-2.5 py-2 text-sm leading-snug text-[var(--ink)]">
            <span className="mr-2 text-xs text-[var(--ink-muted)]">
              {t('customAndImage.preview')}
            </span>
            <EventLogText
              text={formatRecordFinalText(state.text, state.endWithPeriod, locale)}
              roles={match.script.roles}
              players={activePhasePlayers}
            />
          </p>
        ) : null}

        <button
          type="button"
          disabled={state.draftImages.length === 0 || state.uploadingImages}
          className="btn-primary mt-1 min-h-11 w-full px-3 py-2 text-sm"
          onClick={() => dispatch({ type: 'SUBMIT_COMPOSER' })}
        >
          {isEditing ? t('modal.saveChanges') : t('customAndImage.writeImage')}
        </button>
      </div>
    )
  }

  const lockedActorPlayer = session.lockedActorPlayerId
    ? activePhasePlayers.find((p) => p.id === session.lockedActorPlayerId)
    : undefined
  const isPlayerLockedCustom = Boolean(
    session.mode === 'custom' && session.lockedActorPlayerId,
  )

  const lockedMultiActors =
    session.lockedActorPlayerIds && session.lockedActorPlayerIds.length > 0
      ? session.lockedActorPlayerIds
          .map((id) => activePhasePlayers.find((p) => p.id === id))
          .filter((p): p is EffectivePlayer => Boolean(p))
      : []
  const isMultiPlayerLockedCustom = Boolean(
    session.mode === 'custom' && lockedMultiActors.length > 0,
  )

  if ((isPlayerLockedCustom && lockedActorPlayer) || isMultiPlayerLockedCustom) {
    const resolved = lockedActorPlayer
      ? resolveSeatRoles(lockedActorPlayer, match.script.roles)
      : undefined
    const displayRole = resolved?.mainRole ?? resolved?.overrideRole
    const trueRole = resolved?.overrideRole ?? resolved?.mainRole
    const lockedColor = lockedActorPlayer
      ? resolvePlayerMentionColor(
          trueRole,
          lockedActorPlayer.alignment,
          lockedActorPlayer.alignmentColor,
        )
      : undefined
    const backLabel = isMultiPlayerLockedCustom
      ? t('customAndImage.backToMultiActions')
      : t('customAndImage.backToActions')
    const backAction = isMultiPlayerLockedCustom
      ? () => dispatch({ type: 'RETURN_FROM_CUSTOM_TO_MULTI_PLAYER' })
      : () => dispatch({ type: 'RETURN_FROM_CUSTOM_TO_PLAYER' })
    return (
      <div className="flex flex-col gap-3">
        <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
          {lockedActorPlayer
            ? t('customAndImage.lockedSingleHint', {
                label: playerLogLabel(match, lockedActorPlayer, locale),
              })
            : t('customAndImage.lockedMultiHint', {
                count: lockedMultiActors.length,
              })}
        </p>

        <div className="text-xs text-[var(--ink-muted)]">
          <span>{t('customAndImage.actorLabel')}</span>
          <div className="mt-1 flex min-h-11 w-full items-center justify-between gap-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-2 text-base text-[var(--ink)] sm:text-sm">
            {lockedActorPlayer ? (
              <span className="flex min-w-0 items-center gap-1.5 font-medium">
                {displayRole && <RoleIcon role={displayRole} size={18} />}
                <span
                  className="truncate"
                  style={lockedColor ? { color: lockedColor } : undefined}
                >
                  {playerOptionLabel(match, lockedActorPlayer, locale)}
                </span>
              </span>
            ) : (
              <span className="min-w-0 flex-1 font-medium text-[var(--ink)]">
                <EventLogText
                  text={lockedMultiActors
                    .map((p) => `@#${p.id}`)
                    .join(locale === 'en' ? ', ' : '、')}
                  roles={match.script.roles}
                  players={activePhasePlayers}
                />
              </span>
            )}
            <span className="shrink-0 text-[11px] text-[var(--ink-muted)]">
              {t('customAndImage.lockedBadge')}
            </span>
          </div>
        </div>

        <label className="block text-xs text-[var(--ink-muted)]">
          {t('customAndImage.textLabel')}
          <span className="ml-1 font-normal text-[var(--ink-muted)]/80">
            {t('customAndImage.syntaxHint')}
          </span>
          <RoleMentionInput
            autoFocus={shouldAutoFocusInput()}
            className="mt-1 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-2.5 py-2 text-base text-[var(--ink)] sm:text-sm"
            rows={4}
            value={state.text}
            onChange={(val) => dispatch({ type: 'SET_TEXT', text: val })}
            roles={match.script.roles}
            players={activePhasePlayers}
            placeholder={t('customAndImage.lockedTextPlaceholder')}
            aria-label={t('customAndImage.playerCustomAria')}
          />
        </label>

        <label className="flex items-center gap-2 text-xs text-[var(--ink-muted)]">
          <input
            type="checkbox"
            checked={state.endWithPeriod}
            onChange={(e) =>
              dispatch({
                type: 'SET_END_WITH_PERIOD',
                endWithPeriod: e.target.checked,
              })
            }
            className="size-4 accent-[var(--accent)]"
          />
          {t('modal.endWithPeriod')}
        </label>

        {finalCustomPreview ? (
          <p
            data-testid="custom-text-preview"
            className="rounded-[2px] bg-[var(--bg-deep)]/60 px-2.5 py-2 text-sm leading-snug text-[var(--ink)]"
          >
            <span className="mr-2 text-xs text-[var(--ink-muted)]">
              {t('customAndImage.preview')}
            </span>
            <EventLogText
              text={finalCustomPreview}
              roles={match.script.roles}
              players={activePhasePlayers}
            />
          </p>
        ) : null}

        <ImageAttachmentPicker
          compact
          images={state.draftImages}
          uploading={state.uploadingImages}
          error={state.imageUploadError}
          onSelectFiles={onSelectDraftImages}
          onRemove={(id) => dispatch({ type: 'REMOVE_DRAFT_IMAGE', id })}
        />

        <button
          type="button"
          disabled={
            (!finalCustomPreview && state.draftImages.length === 0) ||
            state.uploadingImages
          }
          className="btn-primary mt-1 min-h-11 w-full px-3 py-2 text-sm"
          onClick={() => dispatch({ type: 'SUBMIT_COMPOSER' })}
        >
          {isEditing ? t('modal.saveChanges') : t('customAndImage.writeText')}
        </button>

        {(session.returnToPlayerId || session.returnToMultiPlayerIds?.length) && (
          <button
            type="button"
            data-composer-back="true"
            onClick={backAction}
            className="btn-secondary min-h-10 w-full px-3 py-2 text-sm text-[var(--ink-muted)]"
          >
            {backLabel}
          </button>
        )}
      </div>
    )
  }

  return (
    <>
      <div className="flex flex-col gap-2">
        <div className="text-xs text-[var(--ink-muted)]">
          {session.lockedActorGroupId ? (
            <>
              <span>{t('customAndImage.actorLabel')}</span>
              <div className="mt-1 flex min-h-11 w-full items-center justify-between gap-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-2 text-base text-[var(--ink)] sm:text-sm">
                <span
                  className={`min-w-0 font-medium ${toneClass(
                    getGroupEntity(session.lockedActorGroupId, locale).tone,
                  )}`}
                >
                  <EventLogText
                    text={formatGroupActorLabel(
                      session.lockedActorGroupId,
                      memberTokensForGroup(
                        match,
                        activePhasePlayers,
                        session.lockedActorGroupId,
                      ),
                      locale,
                    )}
                    roles={match.script.roles}
                    players={activePhasePlayers}
                  />
                </span>
                <span className="shrink-0 text-[11px] text-[var(--ink-muted)]">
                  {t('customAndImage.lockedBadge')}
                </span>
              </div>
            </>
          ) : (
            <>
              <div className="mb-1 flex items-center justify-between gap-2">
                <span>{t('customAndImage.actorLabel')}</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    data-testid="custom-quick-multi-actor-toggle"
                    onClick={() => setShowQuickMultiActor((prev) => !prev)}
                    className={`min-h-9 rounded-[2px] border px-2 text-[11px] touch-manipulation ${
                      showQuickMultiActor
                        ? 'border-[var(--accent-soft)] bg-[var(--bg-elevated)] text-[var(--accent-soft)]'
                        : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink-muted)]'
                    }`}
                  >
                    {t('customAndImage.quickPickMulti')}
                  </button>
                  <button
                    type="button"
                    onClick={() => dispatch({ type: 'ADD_ACTOR_SLOT' })}
                    className="min-h-9 min-w-9 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] text-sm text-[var(--ink)] touch-manipulation"
                    aria-label={t('customAndImage.addActorAria')}
                    title={t('customAndImage.addActorAria')}
                  >
                    +
                  </button>
                  <button
                    type="button"
                    disabled={state.actorIds.length === 0}
                    onClick={() =>
                      dispatch({
                        type: 'REMOVE_ACTOR_SLOT',
                        index: Math.min(
                          state.actorSlotIndex,
                          Math.max(0, state.actorIds.length - 1),
                        ),
                      })
                    }
                    className="min-h-9 min-w-9 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] text-sm text-[var(--ink)] touch-manipulation disabled:opacity-40"
                    aria-label={t('customAndImage.removeCurrentActorAria')}
                    title={t('customAndImage.removeCurrentActorAria')}
                  >
                    −
                  </button>
                </div>
              </div>
              {showQuickMultiActor && sortedPlayers.length > 0 && (
                <div
                  data-testid="custom-quick-multi-actor-grid"
                  className="mb-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)]/70 p-2"
                >
                  <div className="mb-1.5 flex items-center justify-between text-[11px] text-[var(--ink-muted)]">
                    <span>
                      {t('customAndImage.multiActorSyncHint', {
                        count: state.actorIds.filter((id) =>
                          sortedPlayers.some((p) => p.id === id),
                        ).length,
                      })}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        dispatch({ type: 'SET_CUSTOM_ACTOR_IDS', actorIds: [] })
                      }
                      className="text-[var(--accent-soft)] hover:underline"
                    >
                      {t('customAndImage.clear')}
                    </button>
                  </div>
                  <div className="grid max-h-40 grid-cols-1 gap-1.5 overflow-y-auto sm:grid-cols-2">
                    {sortedPlayers.map((p) => {
                      const checked = state.actorIds.includes(p.id)
                      return (
                        <label
                          key={p.id}
                          className={`flex min-h-8 cursor-pointer items-center gap-1.5 rounded border px-2 py-1 text-xs select-none ${
                            checked
                              ? 'border-[var(--accent-soft)] bg-[var(--bg-panel)] font-medium text-[var(--ink)]'
                              : 'border-[var(--line)] bg-[var(--bg-deep)]/50 text-[var(--ink)]'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              const selectedSet = new Set(
                                state.actorIds.filter((id) =>
                                  sortedPlayers.some((sp) => sp.id === id),
                                ),
                              )
                              if (checked) selectedSet.delete(p.id)
                              else selectedSet.add(p.id)
                              const ordered = sortedPlayers
                                .filter((sp) => selectedSet.has(sp.id))
                                .map((sp) => sp.id)
                              dispatch({
                                type: 'SET_CUSTOM_ACTOR_IDS',
                                actorIds: ordered,
                              })
                            }}
                            className="size-3.5 shrink-0 accent-[var(--accent)]"
                          />
                          <span className="truncate">
                            {playerOptionLabel(match, p, locale)}
                          </span>
                        </label>
                      )
                    })}
                  </div>
                </div>
              )}
              {state.actorIds.length === 0 ? (
                <p className="rounded-[2px] border border-dashed border-[var(--line)] bg-[var(--bg-deep)]/40 px-2 py-2 text-[var(--ink-muted)]">
                  {t('customAndImage.noActorSlot')}
                </p>
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {state.actorIds.map((aid, index) => (
                    <li key={`actor-slot-${index}`} className="flex gap-1.5">
                      <select
                        className={`min-h-11 min-w-0 flex-1 rounded-[2px] border px-2 py-2 text-base text-[var(--ink)] sm:text-sm ${
                          state.pickField === 'actor' &&
                          state.actorSlotIndex === index
                            ? 'border-[var(--accent-soft)] bg-[var(--bg-deep)]'
                            : 'border-[var(--line)] bg-[var(--bg-deep)]'
                        }`}
                        value={aid}
                        onFocus={() => {
                          dispatch({ type: 'SET_PICK_FIELD', pickField: 'actor' })
                          dispatch({ type: 'SET_ACTOR_SLOT_INDEX', index })
                        }}
                        onChange={(e) =>
                          dispatch({
                            type: 'SET_ACTOR_AT',
                            index,
                            actorId: e.target.value,
                          })
                        }
                        aria-label={t('customAndImage.actorSlotAria', {
                          index: index + 1,
                        })}
                      >
                        <option value="">{t('customAndImage.emptyOption')}</option>
                        <optgroup label={t('customAndImage.groupOrSt')}>
                          {groupEntityOptions.map((g) => (
                            <option
                              key={g.id}
                              value={groupEntitySelectValue(g.id)}
                            >
                              {g.label}
                            </option>
                          ))}
                        </optgroup>
                        <optgroup label={t('customAndImage.playerSeats')}>
                          {sortedPlayers.map((p) => (
                            <option key={p.id} value={p.id}>
                              {playerOptionLabel(match, p, locale)}
                            </option>
                          ))}
                        </optgroup>
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          dispatch({ type: 'REMOVE_ACTOR_SLOT', index })
                        }
                        className="min-h-11 shrink-0 rounded-[2px] border border-[var(--line)] px-2 text-xs text-[var(--ink-muted)] touch-manipulation"
                        aria-label={t('customAndImage.removeActorAria', {
                          index: index + 1,
                        })}
                      >
                        {t('customAndImage.remove')}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>

        <div className="text-xs text-[var(--ink-muted)]">
          <label className="block">
            {t('customAndImage.actionLabel')}
            <span className="ml-1 font-normal text-[var(--ink-muted)]/80">
              {state.actionId === CUSTOM_ACTION_OPTION_ID
                ? t('customAndImage.actionCustomHint')
                : state.actionId === 'private-chat'
                  ? t('customAndImage.actionPlaceholderHint')
                  : t('customAndImage.actionAutoHint')}
            </span>
            <select
              aria-label={t('customAndImage.actionLabel')}
              className="mt-1 min-h-11 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-2 py-2 text-base text-[var(--ink)] sm:text-sm"
              value={state.actionId}
              onChange={(e) =>
                dispatch({ type: 'SET_ACTION_ID', actionId: e.target.value })
              }
            >
              <option value="">{t('customAndImage.emptyOption')}</option>
              {customTextActions.map((a) => (
                <option key={a.id} value={a.id}>
                  {getCustomTextActionLabel(a, locale)}
                </option>
              ))}
              <option value={CUSTOM_ACTION_OPTION_ID}>
                {t('customAndImage.customActionOption')}
              </option>
            </select>
          </label>
          {state.actionId === CUSTOM_ACTION_OPTION_ID && (
            <div className="mt-1.5 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/60 p-2">
              <input
                type="text"
                value={state.customActionText}
                onChange={(e) =>
                  dispatch({
                    type: 'SET_CUSTOM_ACTION_TEXT',
                    value: e.target.value,
                  })
                }
                placeholder={t('customAndImage.customActionPlaceholder')}
                aria-label={t('customAndImage.customActionAria')}
                className="min-h-10 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-base font-medium sm:text-sm"
                style={
                  state.customActionColor
                    ? { color: state.customActionColor }
                    : undefined
                }
              />
              <div className="mt-1.5 flex flex-wrap items-center gap-1">
                <span className="mr-0.5 text-[11px] text-[var(--ink-muted)]">
                  {t('customAndImage.fontColor')}
                </span>
                <button
                  type="button"
                  title={t('customAndImage.defaultYellow')}
                  aria-label={t('customAndImage.defaultYellow')}
                  aria-pressed={
                    state.customActionColor === CUSTOM_ACTION_DEFAULT_COLOR
                  }
                  onClick={() =>
                    dispatch({
                      type: 'SET_CUSTOM_ACTION_COLOR',
                      value: CUSTOM_ACTION_DEFAULT_COLOR,
                    })
                  }
                  className={`size-4 shrink-0 rounded-full border transition hover:scale-110 touch-manipulation ${
                    state.customActionColor === CUSTOM_ACTION_DEFAULT_COLOR
                      ? 'border-[var(--ink)] ring-2 ring-[var(--brass)] ring-offset-1'
                      : 'border-black/20'
                  }`}
                  style={{ backgroundColor: CUSTOM_ACTION_DEFAULT_COLOR }}
                />
                {textColorPresets.filter(
                  (p) => p.hex !== CUSTOM_ACTION_DEFAULT_COLOR,
                ).map((preset) => {
                  const active = state.customActionColor === preset.hex
                  return (
                    <button
                      key={preset.hex}
                      type="button"
                      title={preset.label}
                      aria-label={t('customAndImage.setActionColorAria', {
                        label: preset.label,
                      })}
                      aria-pressed={active}
                      onClick={() =>
                        dispatch({
                          type: 'SET_CUSTOM_ACTION_COLOR',
                          value: preset.hex,
                        })
                      }
                      className={`size-4 shrink-0 rounded-full border transition hover:scale-110 touch-manipulation ${
                        active
                          ? 'border-[var(--ink)] ring-2 ring-[var(--brass)] ring-offset-1'
                          : 'border-black/20'
                      }`}
                      style={{ backgroundColor: preset.hex }}
                    />
                  )
                })}
                <label
                  className="ml-0.5 inline-flex h-5 cursor-pointer items-center gap-1 rounded border border-[var(--line)] bg-[var(--bg-panel)] px-1.5 text-[11px] text-[var(--ink)] hover:border-[var(--brass)]"
                  title={t('customAndImage.customActionColorTitle')}
                >
                  <input
                    type="color"
                    aria-label={t('customAndImage.customActionColorAria')}
                    value={
                      state.customActionColor || CUSTOM_ACTION_DEFAULT_COLOR
                    }
                    onChange={(e) => {
                      const hex = normalizeTextColorHex(e.target.value)
                      if (hex) {
                        dispatch({
                          type: 'SET_CUSTOM_ACTION_COLOR',
                          value: hex,
                        })
                      }
                    }}
                    className="size-3 cursor-pointer border-0 bg-transparent p-0"
                  />
                  <span>{t('customAndImage.pickSelf')}</span>
                </label>
                {state.customActionColor && (
                  <button
                    type="button"
                    onClick={() =>
                      dispatch({ type: 'SET_CUSTOM_ACTION_COLOR', value: '' })
                    }
                    className="inline-flex h-5 items-center rounded border border-[var(--line)] bg-[var(--bg-elevated)] px-1.5 text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink)] touch-manipulation"
                  >
                    {t('customAndImage.defaultInk')}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="text-xs text-[var(--ink-muted)]">
          <div className="mb-1 flex items-center justify-between gap-2">
            <span>{t('customAndImage.targetLabel')}</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => dispatch({ type: 'ADD_TARGET_SLOT' })}
                className="min-h-9 min-w-9 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] text-sm text-[var(--ink)] touch-manipulation"
                aria-label={t('customAndImage.addTargetAria')}
                title={t('customAndImage.addTargetAria')}
              >
                +
              </button>
              <button
                type="button"
                disabled={state.targetIds.length === 0}
                onClick={() =>
                  dispatch({
                    type: 'REMOVE_TARGET_SLOT',
                    index: Math.min(
                      state.targetSlotIndex,
                      Math.max(0, state.targetIds.length - 1),
                    ),
                  })
                }
                className="min-h-9 min-w-9 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] text-sm text-[var(--ink)] touch-manipulation disabled:opacity-40"
                aria-label={t('customAndImage.removeCurrentTargetAria')}
                title={t('customAndImage.removeCurrentTargetAria')}
              >
                −
              </button>
            </div>
          </div>
          {state.targetIds.length === 0 ? (
            <p className="rounded-[2px] border border-dashed border-[var(--line)] bg-[var(--bg-deep)]/40 px-2 py-2 text-[var(--ink-muted)]">
              {t('customAndImage.noTargetSlot')}
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {state.targetIds.map((tid, index) => (
                <li key={`target-slot-${index}`} className="flex gap-1.5">
                  <select
                    className={`min-h-11 min-w-0 flex-1 rounded-[2px] border px-2 py-2 text-base text-[var(--ink)] sm:text-sm ${
                      state.pickField === 'target' &&
                      state.targetSlotIndex === index
                        ? 'border-[var(--accent-soft)] bg-[var(--bg-deep)]'
                        : 'border-[var(--line)] bg-[var(--bg-deep)]'
                    }`}
                    value={tid}
                    onFocus={() => {
                      dispatch({ type: 'SET_PICK_FIELD', pickField: 'target' })
                      dispatch({ type: 'SET_TARGET_SLOT_INDEX', index })
                    }}
                    onChange={(e) =>
                      dispatch({
                        type: 'SET_TARGET_AT',
                        index,
                        playerId: e.target.value,
                      })
                    }
                    aria-label={t('customAndImage.targetSlotAria', {
                      index: index + 1,
                    })}
                  >
                    <option value="">{t('customAndImage.emptyOption')}</option>
                    <optgroup label={t('customAndImage.groupOrSt')}>
                      {groupEntityOptions.map((g) => (
                        <option key={g.id} value={groupEntitySelectValue(g.id)}>
                          {g.label}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label={t('customAndImage.playerSeats')}>
                      {sortedPlayers.map((p) => (
                        <option key={p.id} value={p.id}>
                          {playerOptionLabel(match, p, locale)}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      dispatch({ type: 'REMOVE_TARGET_SLOT', index })
                    }
                    className="min-h-11 shrink-0 rounded-[2px] border border-[var(--line)] px-2 text-xs text-[var(--ink-muted)] touch-manipulation"
                    aria-label={t('customAndImage.removeTargetAria', {
                      index: index + 1,
                    })}
                  >
                    {t('customAndImage.remove')}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <label className="mt-2 block text-xs text-[var(--ink-muted)]">
        {t('customAndImage.textLabel')}
        <span className="ml-1 font-normal text-[var(--ink-muted)]/80">
          {t('customAndImage.syntaxHint')}
        </span>
        <RoleMentionInput
          className="mt-1 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-2 py-2 text-base text-[var(--ink)] sm:text-sm"
          rows={3}
          value={state.text}
          onChange={(val) => dispatch({ type: 'SET_TEXT', text: val })}
          roles={match.script.roles}
          players={activePhasePlayers}
          placeholder={t('customAndImage.customTextPlaceholder')}
          aria-label={t('customAndImage.customTextAria')}
        />
      </label>

      <label className="mt-2 flex items-center gap-2 text-xs text-[var(--ink-muted)]">
        <input
          type="checkbox"
          checked={state.endWithPeriod}
          onChange={(e) =>
            dispatch({
              type: 'SET_END_WITH_PERIOD',
              endWithPeriod: e.target.checked,
            })
          }
          className="size-4 accent-[var(--accent)]"
        />
        {t('modal.endWithPeriod')}
      </label>

      {finalCustomPreview ? (
        <p
          data-testid="custom-text-preview"
          className="mt-2 rounded-[2px] bg-[var(--bg-deep)]/60 px-2.5 py-2 text-sm leading-snug text-[var(--ink)]"
        >
          <span className="mr-2 text-xs text-[var(--ink-muted)]">
            {t('customAndImage.preview')}
          </span>
          <EventLogText
            text={finalCustomPreview}
            roles={match.script.roles}
            players={activePhasePlayers}
          />
        </p>
      ) : null}

      <div className="mt-3">
        <ImageAttachmentPicker
          compact
          images={state.draftImages}
          uploading={state.uploadingImages}
          error={state.imageUploadError}
          onSelectFiles={onSelectDraftImages}
          onRemove={(id) => dispatch({ type: 'REMOVE_DRAFT_IMAGE', id })}
        />
      </div>

      <button
        type="button"
        disabled={
          (!finalCustomPreview && state.draftImages.length === 0) ||
          state.uploadingImages
        }
        className="btn-primary mt-4 min-h-11 w-full px-3 py-2 text-sm"
        onClick={() => dispatch({ type: 'SUBMIT_COMPOSER' })}
      >
        {isEditing ? t('modal.saveChanges') : t('customAndImage.writeText')}
      </button>

      {onSaveAsQuickAction && finalCustomPreview ? (
        <button
          type="button"
          data-testid="custom-composer-save-qa-btn"
          onClick={() =>
            onSaveAsQuickAction({
              text: finalCustomPreview,
              actorPlayerIds: state.actorIds.filter((id) =>
                activePhasePlayers.some((p) => p.id === id),
              ),
              targetPlayerIds: state.targetIds.filter((id) =>
                activePhasePlayers.some((p) => p.id === id),
              ),
            })
          }
          className="btn-secondary mt-2 min-h-9 w-full px-3 py-1.5 text-xs text-[var(--ink-muted)]"
        >
          {t('customAndImage.saveAsQuickAction')}
        </button>
      ) : null}

      {session.returnToGroup && (
        <button
          type="button"
          data-composer-back="true"
          onClick={() => dispatch({ type: 'RETURN_FROM_CUSTOM_TO_GROUP' })}
          className="btn-secondary mt-2 min-h-10 w-full px-3 py-2 text-sm text-[var(--ink-muted)]"
        >
          {t('customAndImage.backPrev')}
        </button>
      )}

      {session.returnToPlayerId && (
        <button
          type="button"
          data-composer-back="true"
          onClick={() => dispatch({ type: 'RETURN_FROM_CUSTOM_TO_PLAYER' })}
          className="btn-secondary mt-2 min-h-10 w-full px-3 py-2 text-sm text-[var(--ink-muted)]"
        >
          {t('customAndImage.backToActions')}
        </button>
      )}
    </>
  )
}
