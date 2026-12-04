import type { Dispatch } from 'react'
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
  if (!session) return null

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
          className="mt-1 min-h-11 w-full rounded-md bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white touch-manipulation disabled:opacity-50"
          onClick={() => dispatch({ type: 'SUBMIT_COMPOSER' })}
        >
          写入图片记录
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

  if (isPlayerLockedCustom && lockedActorPlayer) {
    const resolved = resolveSeatRoles(lockedActorPlayer, match.script.roles)
    const displayRole = resolved.mainRole ?? resolved.overrideRole
    const trueRole = resolved.overrideRole ?? resolved.mainRole
    const lockedColor = resolvePlayerMentionColor(
      trueRole,
      lockedActorPlayer.alignment,
      lockedActorPlayer.alignmentColor,
    )
    return (
      <div className="flex flex-col gap-3">
        <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
          行动者已固定为「{playerLogLabel(match, lockedActorPlayer)}
          」，直接填写记录文本即可。
        </p>

        <div className="text-xs text-[var(--ink-muted)]">
          <span>行动者</span>
          <div className="mt-1 flex min-h-11 w-full items-center justify-between gap-2 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-2 text-base text-[var(--ink)] sm:text-sm">
            <span className="flex min-w-0 items-center gap-1.5 font-medium">
              {displayRole && <RoleIcon role={displayRole} size={18} />}
              <span
                className="truncate"
                style={lockedColor ? { color: lockedColor } : undefined}
              >
                {playerOptionLabel(match, lockedActorPlayer)}
              </span>
            </span>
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
            placeholder="直接续写该玩家的记录内容… 例如：与 &某玩家 私聊并声称自己是 @洗衣妇"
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
          className="mt-1 min-h-11 w-full rounded-md bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white touch-manipulation disabled:opacity-50"
          onClick={() => dispatch({ type: 'SUBMIT_COMPOSER' })}
        >
          写入文本
        </button>

        {session.returnToPlayerId && (
          <button
            type="button"
            onClick={() => dispatch({ type: 'RETURN_FROM_CUSTOM_TO_PLAYER' })}
            className="min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
          >
            返回动作选择
          </button>
        )}
      </div>
    )
  }

  const handleFocusActor = () => {
    if (state.actorIds.length === 0) {
      dispatch({ type: 'ADD_ACTOR_SLOT' })
    } else {
      dispatch({ type: 'SET_PICK_FIELD', pickField: 'actor' })
    }
  }

  const handleFocusTarget = () => {
    if (state.targetIds.length === 0) {
      dispatch({ type: 'ADD_TARGET_SLOT' })
    } else {
      dispatch({ type: 'SET_PICK_FIELD', pickField: 'target' })
    }
  }

  return (
    <>
      <p className="mb-2 text-xs text-[var(--ink-muted)]">
        {session.lockedActorGroupId ? (
          <>
            行动者已固定为「{getGroupEntity(session.lockedActorGroupId).label}」，点选左侧圆桌座位可填
            <button
              type="button"
              className="mx-1 text-[var(--accent-soft)] underline underline-offset-2 touch-manipulation"
              onClick={handleFocusTarget}
            >
              目标
              {state.targetIds.length > 0 ? ` ${state.targetSlotIndex + 1}` : ''}
            </button>
          </>
        ) : (
          <>
            点选左侧圆桌座位可填
            <button
              type="button"
              className={`mx-1 underline-offset-2 touch-manipulation ${
                state.pickField === 'actor'
                  ? 'text-[var(--accent-soft)] underline'
                  : 'text-[var(--ink-muted)]'
              }`}
              onClick={handleFocusActor}
            >
              行动者
              {state.actorIds.length > 0 ? ` ${state.actorSlotIndex + 1}` : ''}
            </button>
            /
            <button
              type="button"
              className={`mx-1 underline-offset-2 touch-manipulation ${
                state.pickField === 'target'
                  ? 'text-[var(--accent-soft)] underline'
                  : 'text-[var(--ink-muted)]'
              }`}
              onClick={handleFocusTarget}
            >
              目标
              {state.targetIds.length > 0 ? ` ${state.targetSlotIndex + 1}` : ''}
            </button>
          </>
        )}
      </p>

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
        className="mt-4 min-h-11 w-full rounded-md bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white touch-manipulation disabled:opacity-50"
        onClick={() => dispatch({ type: 'SUBMIT_COMPOSER' })}
      >
        写入文本
      </button>

      {session.returnToGroup && (
        <button
          type="button"
          onClick={() => dispatch({ type: 'RETURN_FROM_CUSTOM_TO_GROUP' })}
          className="mt-2 min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          返回上一级
        </button>
      )}

      {session.returnToPlayerId && (
        <button
          type="button"
          onClick={() => dispatch({ type: 'RETURN_FROM_CUSTOM_TO_PLAYER' })}
          className="mt-2 min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          返回动作选择
        </button>
      )}
    </>
  )
}
