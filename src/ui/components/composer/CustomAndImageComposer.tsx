import { useState, type Dispatch } from 'react'
import type { Match } from '@/domain'
import {
  CUSTOM_ACTION_DEFAULT_COLOR,
  CUSTOM_ACTION_OPTION_ID,
  normalizeTextColorHex,
  resolvePlayerMentionColor,
  TEXT_COLOR_PRESETS,
} from '@/lib/customTextCompose'
import { resolveSeatRoles } from '@/lib/cognitiveOverride'
import type { EffectivePlayer } from '@/lib/playerTimeline'
import type { CustomTextActionDef } from '@/registries'
import {
  formatGroupActorLabel,
  getGroupEntity,
  GROUP_ENTITY_OPTIONS,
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
}: Props) {
  const { session } = state
  const [showQuickMultiActor, setShowQuickMultiActor] = useState(false)
  if (!session) return null
  const isEditing = Boolean(session.editingEventId)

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
          图片说明（可选）
          <span className="ml-1 font-normal text-[var(--ink-muted)]/80">
            （输入 @ 引用角色，&amp; 引用玩家，划选文字可上色）
          </span>
          <RoleMentionInput
            className="mt-1 w-full rounded-md border border-[var(--line)] bg-[var(--bg-deep)] px-2.5 py-2 text-base text-[var(--ink)] sm:text-sm"
            rows={2}
            value={state.text}
            onChange={(val) => dispatch({ type: 'SET_TEXT', text: val })}
            roles={match.script.roles}
            players={activePhasePlayers}
            placeholder="可补充一句说明，留空则仅插入图片… 可用 @角色、&玩家"
            aria-label="图片说明"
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
          句号结尾
        </label>

        {state.text.trim() ? (
          <p className="rounded-md bg-[var(--bg-deep)]/60 px-2.5 py-2 text-sm leading-snug text-[var(--ink)]">
            <span className="mr-2 text-xs text-[var(--ink-muted)]">预览</span>
            <EventLogText
              text={formatRecordFinalText(state.text, state.endWithPeriod)}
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
          {isEditing ? '保存修改' : '写入图片记录'}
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
    const backLabel = isMultiPlayerLockedCustom ? '返回多选动作' : '返回动作选择'
    const backAction = isMultiPlayerLockedCustom
      ? () => dispatch({ type: 'RETURN_FROM_CUSTOM_TO_MULTI_PLAYER' })
      : () => dispatch({ type: 'RETURN_FROM_CUSTOM_TO_PLAYER' })
    return (
      <div className="flex flex-col gap-3">
        <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
          {lockedActorPlayer
            ? `行动者已固定为「${playerLogLabel(match, lockedActorPlayer)}」，直接填写记录文本即可。`
            : `行动者已固定为「已选 ${lockedMultiActors.length} 名玩家」，直接填写记录文本即可。`}
        </p>

        <div className="text-xs text-[var(--ink-muted)]">
          <span>行动者</span>
          <div className="mt-1 flex min-h-11 w-full items-center justify-between gap-2 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-2 text-base text-[var(--ink)] sm:text-sm">
            {lockedActorPlayer ? (
              <span className="flex min-w-0 items-center gap-1.5 font-medium">
                {displayRole && <RoleIcon role={displayRole} size={18} />}
                <span
                  className="truncate"
                  style={lockedColor ? { color: lockedColor } : undefined}
                >
                  {playerOptionLabel(match, lockedActorPlayer)}
                </span>
              </span>
            ) : (
              <span className="min-w-0 flex-1 font-medium text-[var(--ink)]">
                <EventLogText
                  text={lockedMultiActors
                    .map((p) => `@#${p.id}`)
                    .join('、')}
                  roles={match.script.roles}
                  players={activePhasePlayers}
                />
              </span>
            )}
            <span className="shrink-0 text-[11px] text-[var(--ink-muted)]">
              已固定
            </span>
          </div>
        </div>

        <label className="block text-xs text-[var(--ink-muted)]">
          文本
          <span className="ml-1 font-normal text-[var(--ink-muted)]/80">
            （输入 @ 引用角色，&amp; 引用玩家，划选文字可上色）
          </span>
          <RoleMentionInput
            autoFocus
            className="mt-1 w-full rounded-md border border-[var(--line)] bg-[var(--bg-deep)] px-2.5 py-2 text-base text-[var(--ink)] sm:text-sm"
            rows={4}
            value={state.text}
            onChange={(val) => dispatch({ type: 'SET_TEXT', text: val })}
            roles={match.script.roles}
            players={activePhasePlayers}
            placeholder="直接续写记录内容… 例如：与 &某玩家 私聊并声称自己是 @洗衣妇"
            aria-label="玩家自定义文本"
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
          句号结尾
        </label>

        {finalCustomPreview ? (
          <p
            data-testid="custom-text-preview"
            className="rounded-md bg-[var(--bg-deep)]/60 px-2.5 py-2 text-sm leading-snug text-[var(--ink)]"
          >
            <span className="mr-2 text-xs text-[var(--ink-muted)]">预览</span>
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
          {isEditing ? '保存修改' : '写入文本'}
        </button>

        {(session.returnToPlayerId || session.returnToMultiPlayerIds?.length) && (
          <button
            type="button"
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
              <span>行动者</span>
              <div className="mt-1 flex min-h-11 w-full items-center justify-between gap-2 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-2 text-base text-[var(--ink)] sm:text-sm">
                <span
                  className={`min-w-0 font-medium ${toneClass(
                    getGroupEntity(session.lockedActorGroupId).tone,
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
                    )}
                    roles={match.script.roles}
                    players={activePhasePlayers}
                  />
                </span>
                <span className="shrink-0 text-[11px] text-[var(--ink-muted)]">
                  已固定
                </span>
              </div>
            </>
          ) : (
            <>
              <div className="mb-1 flex items-center justify-between gap-2">
                <span>行动者</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    data-testid="custom-quick-multi-actor-toggle"
                    onClick={() => setShowQuickMultiActor((prev) => !prev)}
                    className={`min-h-9 rounded-md border px-2 text-[11px] touch-manipulation ${
                      showQuickMultiActor
                        ? 'border-[var(--accent-soft)] bg-[var(--bg-elevated)] text-[var(--accent-soft)]'
                        : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink-muted)]'
                    }`}
                  >
                    快速勾选多人
                  </button>
                  <button
                    type="button"
                    onClick={() => dispatch({ type: 'ADD_ACTOR_SLOT' })}
                    className="min-h-9 min-w-9 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] text-sm text-[var(--ink)] touch-manipulation"
                    aria-label="添加行动者"
                    title="添加行动者"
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
                    className="min-h-9 min-w-9 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] text-sm text-[var(--ink)] touch-manipulation disabled:opacity-40"
                    aria-label="移除当前行动者"
                    title="移除当前行动者"
                  >
                    −
                  </button>
                </div>
              </div>
              {showQuickMultiActor && sortedPlayers.length > 0 && (
                <div
                  data-testid="custom-quick-multi-actor-grid"
                  className="mb-2 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)]/70 p-2"
                >
                  <div className="mb-1.5 flex items-center justify-between text-[11px] text-[var(--ink-muted)]">
                    <span>
                      勾选多名玩家将同步填入下方行动者（已选{' '}
                      {state.actorIds.filter((id) =>
                        sortedPlayers.some((p) => p.id === id),
                      ).length}{' '}
                      人）
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        dispatch({ type: 'SET_CUSTOM_ACTOR_IDS', actorIds: [] })
                      }
                      className="text-[var(--accent-soft)] hover:underline"
                    >
                      清空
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
                            {playerOptionLabel(match, p)}
                          </span>
                        </label>
                      )
                    })}
                  </div>
                </div>
              )}
              {state.actorIds.length === 0 ? (
                <p className="rounded-md border border-dashed border-[var(--line)] bg-[var(--bg-deep)]/40 px-2 py-2 text-[var(--ink-muted)]">
                  无行动者槽 — 点 + 添加，或仅写文本
                </p>
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {state.actorIds.map((aid, index) => (
                    <li key={`actor-slot-${index}`} className="flex gap-1.5">
                      <select
                        className={`min-h-11 min-w-0 flex-1 rounded-md border px-2 py-2 text-base text-[var(--ink)] sm:text-sm ${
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
                        aria-label={`行动者 ${index + 1}`}
                      >
                        <option value="">（无）</option>
                        <optgroup label="群体 / 说书人">
                          {GROUP_ENTITY_OPTIONS.map((g) => (
                            <option
                              key={g.id}
                              value={groupEntitySelectValue(g.id)}
                            >
                              {g.label}
                            </option>
                          ))}
                        </optgroup>
                        <optgroup label="玩家座位">
                          {sortedPlayers.map((p) => (
                            <option key={p.id} value={p.id}>
                              {playerOptionLabel(match, p)}
                            </option>
                          ))}
                        </optgroup>
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          dispatch({ type: 'REMOVE_ACTOR_SLOT', index })
                        }
                        className="min-h-11 shrink-0 rounded-md border border-[var(--line)] px-2 text-xs text-[var(--ink-muted)] touch-manipulation"
                        aria-label={`移除行动者 ${index + 1}`}
                      >
                        移除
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
            行动
            <span className="ml-1 font-normal text-[var(--ink-muted)]/80">
              {state.actionId === CUSTOM_ACTION_OPTION_ID
                ? '（默认黄色字体，按原文拼接）'
                : state.actionId === 'private-chat'
                  ? '（选择下方「目标」自动替换到 X 位置）'
                  : '（预览与写入时自动补全「了」与标点）'}
            </span>
            <select
              aria-label="行动"
              className="mt-1 min-h-11 w-full rounded-md border border-[var(--line)] bg-[var(--bg-deep)] px-2 py-2 text-base text-[var(--ink)] sm:text-sm"
              value={state.actionId}
              onChange={(e) =>
                dispatch({ type: 'SET_ACTION_ID', actionId: e.target.value })
              }
            >
              <option value="">（无）</option>
              {customTextActions.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
              <option value={CUSTOM_ACTION_OPTION_ID}>自定义行动…</option>
            </select>
          </label>
          {state.actionId === CUSTOM_ACTION_OPTION_ID && (
            <div className="mt-1.5 rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/60 p-2">
              <input
                type="text"
                value={state.customActionText}
                onChange={(e) =>
                  dispatch({
                    type: 'SET_CUSTOM_ACTION_TEXT',
                    value: e.target.value,
                  })
                }
                placeholder="输入自定义行动，如：私聊了、交换座位、发动技能…"
                aria-label="自定义行动内容"
                className="min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-base font-medium sm:text-sm"
                style={
                  state.customActionColor
                    ? { color: state.customActionColor }
                    : undefined
                }
              />
              <div className="mt-1.5 flex flex-wrap items-center gap-1">
                <span className="mr-0.5 text-[11px] text-[var(--ink-muted)]">
                  字色
                </span>
                <button
                  type="button"
                  title="默认黄色"
                  aria-label="默认黄色"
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
                {TEXT_COLOR_PRESETS.filter(
                  (p) => p.hex !== CUSTOM_ACTION_DEFAULT_COLOR,
                ).map((preset) => {
                  const active = state.customActionColor === preset.hex
                  return (
                    <button
                      key={preset.hex}
                      type="button"
                      title={preset.label}
                      aria-label={`行动字色设为${preset.label}`}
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
                  title="自定义行动字色"
                >
                  <input
                    type="color"
                    aria-label="自定义行动字体颜色"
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
                  <span>自选</span>
                </label>
                {state.customActionColor && (
                  <button
                    type="button"
                    onClick={() =>
                      dispatch({ type: 'SET_CUSTOM_ACTION_COLOR', value: '' })
                    }
                    className="inline-flex h-5 items-center rounded border border-[var(--line)] bg-[var(--bg-elevated)] px-1.5 text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink)] touch-manipulation"
                  >
                    默认黑
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="text-xs text-[var(--ink-muted)]">
          <div className="mb-1 flex items-center justify-between gap-2">
            <span>目标</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => dispatch({ type: 'ADD_TARGET_SLOT' })}
                className="min-h-9 min-w-9 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] text-sm text-[var(--ink)] touch-manipulation"
                aria-label="添加目标"
                title="添加目标"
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
                className="min-h-9 min-w-9 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] text-sm text-[var(--ink)] touch-manipulation disabled:opacity-40"
                aria-label="移除当前目标"
                title="移除当前目标"
              >
                −
              </button>
            </div>
          </div>
          {state.targetIds.length === 0 ? (
            <p className="rounded-md border border-dashed border-[var(--line)] bg-[var(--bg-deep)]/40 px-2 py-2 text-[var(--ink-muted)]">
              无目标槽 — 点 + 添加，或仅写文本
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {state.targetIds.map((tid, index) => (
                <li key={`target-slot-${index}`} className="flex gap-1.5">
                  <select
                    className={`min-h-11 min-w-0 flex-1 rounded-md border px-2 py-2 text-base text-[var(--ink)] sm:text-sm ${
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
                    aria-label={`目标 ${index + 1}`}
                  >
                    <option value="">（无）</option>
                    <optgroup label="群体 / 说书人">
                      {GROUP_ENTITY_OPTIONS.map((g) => (
                        <option key={g.id} value={groupEntitySelectValue(g.id)}>
                          {g.label}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="玩家座位">
                      {sortedPlayers.map((p) => (
                        <option key={p.id} value={p.id}>
                          {playerOptionLabel(match, p)}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      dispatch({ type: 'REMOVE_TARGET_SLOT', index })
                    }
                    className="min-h-11 shrink-0 rounded-md border border-[var(--line)] px-2 text-xs text-[var(--ink-muted)] touch-manipulation"
                    aria-label={`移除目标 ${index + 1}`}
                  >
                    移除
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <label className="mt-2 block text-xs text-[var(--ink-muted)]">
        文本
        <span className="ml-1 font-normal text-[var(--ink-muted)]/80">
          （输入 @ 引用角色，&amp; 引用玩家，划选文字可上色）
        </span>
        <RoleMentionInput
          className="mt-1 w-full rounded-md border border-[var(--line)] bg-[var(--bg-deep)] px-2 py-2 text-base text-[var(--ink)] sm:text-sm"
          rows={3}
          value={state.text}
          onChange={(val) => dispatch({ type: 'SET_TEXT', text: val })}
          roles={match.script.roles}
          players={activePhasePlayers}
          placeholder="写下本阶段备注… 可用 @角色、&玩家"
          aria-label="自定义文本"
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
        句号结尾
      </label>

      {finalCustomPreview ? (
        <p
          data-testid="custom-text-preview"
          className="mt-2 rounded-md bg-[var(--bg-deep)]/60 px-2.5 py-2 text-sm leading-snug text-[var(--ink)]"
        >
          <span className="mr-2 text-xs text-[var(--ink-muted)]">预览</span>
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
        {isEditing ? '保存修改' : '写入文本'}
      </button>

      {session.returnToGroup && (
        <button
          type="button"
          onClick={() => dispatch({ type: 'RETURN_FROM_CUSTOM_TO_GROUP' })}
          className="btn-secondary mt-2 min-h-10 w-full px-3 py-2 text-sm text-[var(--ink-muted)]"
        >
          返回上一级
        </button>
      )}

      {session.returnToPlayerId && (
        <button
          type="button"
          onClick={() => dispatch({ type: 'RETURN_FROM_CUSTOM_TO_PLAYER' })}
          className="btn-secondary mt-2 min-h-10 w-full px-3 py-2 text-sm text-[var(--ink-muted)]"
        >
          返回动作选择
        </button>
      )}
    </>
  )
}
