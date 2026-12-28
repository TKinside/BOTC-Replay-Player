import type { ChoosePlayersFollowUp } from '@/lib/abilitySuggestions'
import {
  collectEditorSlotsBeforeStep,
  normalizeQuickActionSteps,
} from '@/lib/customRoleQuickActions'
import type { GameEvent, Match, RoleDef, StatusPatch } from '@/domain'
import { getCurrentLocale } from '@/i18n'
import {
  CUSTOM_ACTION_DEFAULT_COLOR,
  playerMentionToken,
} from '@/lib/customTextCompose'
import { readEventImages } from '@/lib/imageAttachments'
import {
  CLAIM_PREFIX_TAG,
  CLAIM_PREFIX_TAG_EN,
} from '@/lib/logSubjectParse'
import type { EffectivePlayer } from '@/lib/playerTimeline'
import { getRoleMentionSearchNames } from '@/lib/roleLocalization'
import type {
  ShorthandLearnMeta,
  ShorthandNominateVoterMode,
  ShorthandParseResult,
} from '@/lib/shorthandLogParser'
import type { PhaseVoteRecord } from './fieldStatsReport'
import {
  GROUP_ENTITY_VALUE_PREFIX,
  parseGroupEntitySelectValue,
  type GroupEntityId,
} from './groupRecordActions'
import { composeChooseSnippet, type PlayerRecordActionId } from './playerRecordActions'
import type {
  AbilityChainState,
  ComposerMode,
  ComposerSession,
  RecordComposerState,
} from './recordComposerMachine'
import {
  clonePendingState,
  EMPTY_RECORD_STEP_PENDING,
  popRecordFlowSnapshot,
  type NominateVoterRecordMode,
  type RecordFlowSnapshot,
  type RecordPicker,
  type RecordStepPendingState,
} from './recordFlowHistory'

export const COMPOSER_SNAPSHOT_PAYLOAD_KEY = 'composerSnapshot'
export const COMPOSER_SNAPSHOT_VERSION = 1

const MAX_HISTORY_IN_SNAPSHOT = 8

export type ComposerSessionMeta = Omit<
  ComposerSession,
  'phaseId' | 'mode' | 'editingEventId' | 'editingOriginal'
>

export interface EventComposerSnapshotV1 {
  v: typeof COMPOSER_SNAPSHOT_VERSION
  mode: ComposerMode
  sessionMeta?: ComposerSessionMeta
  actorIds: string[]
  actionId: string
  customActionText: string
  customActionColor: string
  targetIds: string[]
  text: string
  endWithPeriod: boolean
  recordPicker: RecordPicker
  pending: RecordStepPendingState
  abilityChain: AbilityChainState
  draftIcons: PlayerRecordActionId[]
  draftStatusPatches: StatusPatch[]
  draftVoteRecords: PhaseVoteRecord[]
  draftFangGuJump?: boolean
  draftCustomQuickActionIds?: string[]
  recordStepHistory: RecordFlowSnapshot[]
}

export interface EventEditResolveResult {
  state: RecordComposerState
  source: 'snapshot' | 'inferred'
}

const DEFAULT_ABILITY_CHAIN: AbilityChainState = {
  chooseExpectedCount: null,
  chooseFollowUp: null,
  chooseSyncTargetEffect: true,
  chooseFangGuMode: 'kill',
  chooseRoleGainAbility: false,
  chooseRoleInPlayFollowUp: null,
  chooseRoleCondition: null,
  choosePlayerRoleFollowUp: null,
  choosePlayerRoleCondition: null,
  chooseRoleAutoCondition: true,
  chooseSuppressAutoSync: false,
  chainOmitActor: false,
  suggestedNumberSuffix: null,
  lastWizardFollowUp: null,
}

const PLAYER_TOKEN_REGEX = /^@#([A-Za-z0-9_-]+)$/
const PLAYER_LIST_TOKEN_REGEX =
  /^(?:@#[A-Za-z0-9_-]+(?:(?:\s*,\s*(?:and\s+)?|\s+(?:and|&)\s+|、)@#[A-Za-z0-9_-]+)*)$/i

function isRecordObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function cloneSerializableValue<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value
  }
  if (Array.isArray(value)) {
    return value
      .filter((item) => typeof item !== 'function' && typeof item !== 'symbol')
      .map((item) => cloneSerializableValue(item)) as unknown as T
  }
  const out: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === 'function' || typeof entry === 'symbol') {
      continue
    }
    if (entry !== undefined) {
      out[key] = cloneSerializableValue(entry)
    }
  }
  return out as T
}

function cloneVoteRecords(
  records: readonly PhaseVoteRecord[] | undefined,
): PhaseVoteRecord[] {
  if (!Array.isArray(records)) return []
  return records
    .filter(
      (r): r is PhaseVoteRecord => isRecordObject(r) && Array.isArray(r.voterIds),
    )
    .map((r) => ({
      ...r,
      voterIds: (r.voterIds as unknown[]).filter(
        (id): id is string => typeof id === 'string',
      ),
    }))
}

function cloneStatusPatches(
  patches: readonly StatusPatch[] | undefined,
): StatusPatch[] {
  if (!Array.isArray(patches)) return []
  return patches.map((p) => ({ ...p }))
}

function sanitizeHistorySnapshot(
  raw: RecordFlowSnapshot,
): RecordFlowSnapshot {
  return {
    prevText: typeof raw.prevText === 'string' ? raw.prevText : '',
    prevDraftIcons: Array.isArray(raw.prevDraftIcons)
      ? [...raw.prevDraftIcons]
      : [],
    ...(raw.prevDraftStatusPatches
      ? { prevDraftStatusPatches: cloneStatusPatches(raw.prevDraftStatusPatches) }
      : {}),
    ...(raw.prevDraftVoteRecords
      ? { prevDraftVoteRecords: cloneVoteRecords(raw.prevDraftVoteRecords) }
      : {}),
    ...(typeof raw.prevDraftFangGuJump === 'boolean'
      ? { prevDraftFangGuJump: raw.prevDraftFangGuJump }
      : {}),
    ...(Array.isArray(raw.prevDraftCustomQuickActionIds)
      ? {
          prevDraftCustomQuickActionIds: raw.prevDraftCustomQuickActionIds.filter(
            (id): id is string => typeof id === 'string' && id.trim().length > 0,
          ),
        }
      : {}),
    ...(raw.abilityChainSnapshot
      ? {
          abilityChainSnapshot: cloneSerializableValue({
            ...raw.abilityChainSnapshot,
          }),
        }
      : {}),
    picker: raw.picker,
    pending: clonePendingState({
      ...EMPTY_RECORD_STEP_PENDING,
      ...(isRecordObject(raw.pending) ? raw.pending : {}),
    }),
  }
}

/** Capture a slim serializable snapshot of the composer right before commit (omits base64 images). */
export function captureComposerSnapshot(
  state: RecordComposerState,
): EventComposerSnapshotV1 | undefined {
  if (!state.session) return undefined
  const sessionMeta: ComposerSessionMeta = {}
  if (state.session.entryPlayerId) {
    sessionMeta.entryPlayerId = state.session.entryPlayerId
  }
  if (state.session.lockedActorGroupId) {
    sessionMeta.lockedActorGroupId = state.session.lockedActorGroupId
  }
  if (state.session.lockedActorPlayerId) {
    sessionMeta.lockedActorPlayerId = state.session.lockedActorPlayerId
  }
  if (
    state.session.lockedActorPlayerIds &&
    state.session.lockedActorPlayerIds.length > 0
  ) {
    sessionMeta.lockedActorPlayerIds = [...state.session.lockedActorPlayerIds]
  }
  if (state.session.returnToGroup) {
    sessionMeta.returnToGroup = { ...state.session.returnToGroup }
  }
  if (state.session.returnToPlayerId) {
    sessionMeta.returnToPlayerId = state.session.returnToPlayerId
  }
  if (
    state.session.returnToMultiPlayerIds &&
    state.session.returnToMultiPlayerIds.length > 0
  ) {
    sessionMeta.returnToMultiPlayerIds = [
      ...state.session.returnToMultiPlayerIds,
    ]
  }
  if (state.session.returnRecordDraft) {
    sessionMeta.returnRecordDraft = {
      text: state.session.returnRecordDraft.text,
      draftIcons: [...state.session.returnRecordDraft.draftIcons],
    }
  }

  return {
    v: COMPOSER_SNAPSHOT_VERSION,
    mode: state.session.mode,
    ...(Object.keys(sessionMeta).length > 0 ? { sessionMeta } : {}),
    actorIds: [...state.actorIds],
    actionId: state.actionId,
    customActionText: state.customActionText,
    customActionColor: state.customActionColor,
    targetIds: [...state.targetIds],
    text: state.text,
    endWithPeriod: state.endWithPeriod,
    recordPicker: state.recordPicker,
    pending: clonePendingState(state.pending),
    abilityChain: cloneSerializableValue({ ...state.abilityChain }),
    draftIcons: [...state.draftIcons],
    draftStatusPatches: cloneStatusPatches(state.draftStatusPatches),
    draftVoteRecords: cloneVoteRecords(state.draftVoteRecords),
    ...(state.draftFangGuJump ? { draftFangGuJump: true } : {}),
    ...(state.draftCustomQuickActionIds.length > 0
      ? { draftCustomQuickActionIds: [...state.draftCustomQuickActionIds] }
      : {}),
    recordStepHistory: state.recordStepHistory
      .slice(-MAX_HISTORY_IN_SNAPSHOT)
      .map(sanitizeHistorySnapshot),
  }
}

function sanitizeIdList(
  ids: readonly string[] | undefined,
  validIds: ReadonlySet<string>,
): string[] {
  if (!Array.isArray(ids)) return []
  return ids.filter((id) => typeof id === 'string' && validIds.has(id))
}

function sanitizePendingState(
  rawPending: RecordStepPendingState,
  validPlayerIds: ReadonlySet<string>,
  validRoleIds: ReadonlySet<string>,
): RecordStepPendingState {
  const merged = clonePendingState({
    ...EMPTY_RECORD_STEP_PENDING,
    ...(isRecordObject(rawPending) ? rawPending : {}),
  })
  merged.pendingPlayerId =
    merged.pendingPlayerId && validPlayerIds.has(merged.pendingPlayerId)
      ? merged.pendingPlayerId
      : null
  merged.pendingMultiPlayerIds = sanitizeIdList(
    merged.pendingMultiPlayerIds,
    validPlayerIds,
  )
  merged.pendingCausePlayerId =
    merged.pendingCausePlayerId && validPlayerIds.has(merged.pendingCausePlayerId)
      ? merged.pendingCausePlayerId
      : null
  merged.pendingClaimFollowUpRoleId =
    merged.pendingClaimFollowUpRoleId &&
    validRoleIds.has(merged.pendingClaimFollowUpRoleId)
      ? merged.pendingClaimFollowUpRoleId
      : null
  merged.selectedClaimedRoleId =
    merged.selectedClaimedRoleId &&
    validRoleIds.has(merged.selectedClaimedRoleId)
      ? merged.selectedClaimedRoleId
      : null
  merged.pendingGroupTargetPlayerId =
    merged.pendingGroupTargetPlayerId &&
    validPlayerIds.has(merged.pendingGroupTargetPlayerId)
      ? merged.pendingGroupTargetPlayerId
      : null
  if (typeof merged.pendingGroupRecipient === 'string' && merged.pendingGroupRecipient) {
    if (merged.pendingGroupRecipient.startsWith(GROUP_ENTITY_VALUE_PREFIX)) {
      merged.pendingGroupRecipient = parseGroupEntitySelectValue(
        merged.pendingGroupRecipient,
      )
        ? merged.pendingGroupRecipient
        : null
    } else if (!validPlayerIds.has(merged.pendingGroupRecipient)) {
      merged.pendingGroupRecipient = null
    }
  } else {
    merged.pendingGroupRecipient = null
  }
  merged.pendingGroupRoleIds = sanitizeIdList(
    merged.pendingGroupRoleIds,
    validRoleIds,
  )
  merged.pendingStorytellerAbilityRoleId =
    merged.pendingStorytellerAbilityRoleId &&
    validRoleIds.has(merged.pendingStorytellerAbilityRoleId)
      ? merged.pendingStorytellerAbilityRoleId
      : null
  merged.todayVotesAutoIds = sanitizeIdList(
    merged.todayVotesAutoIds,
    validPlayerIds,
  )
  merged.todayVotesSelectedIds = sanitizeIdList(
    merged.todayVotesSelectedIds,
    validPlayerIds,
  )
  merged.pendingNominateTargetId =
    merged.pendingNominateTargetId &&
    validPlayerIds.has(merged.pendingNominateTargetId)
      ? merged.pendingNominateTargetId
      : null
  merged.nominateVoterIds = sanitizeIdList(
    merged.nominateVoterIds,
    validPlayerIds,
  )
  merged.pendingRoleChangeRoleId =
    merged.pendingRoleChangeRoleId &&
    validRoleIds.has(merged.pendingRoleChangeRoleId)
      ? merged.pendingRoleChangeRoleId
      : null
  merged.pendingRoleChangeOverrideRoleId =
    merged.pendingRoleChangeOverrideRoleId &&
    validRoleIds.has(merged.pendingRoleChangeOverrideRoleId)
      ? merged.pendingRoleChangeOverrideRoleId
      : null
  merged.pendingRoleChangeTargetPlayerId =
    merged.pendingRoleChangeTargetPlayerId &&
    validPlayerIds.has(merged.pendingRoleChangeTargetPlayerId)
      ? merged.pendingRoleChangeTargetPlayerId
      : null
  merged.pendingRoleChangeFromStoryteller = Boolean(
    merged.pendingRoleChangeFromStoryteller,
  )
  merged.pendingChooseRoleAlignmentId =
    merged.pendingChooseRoleAlignmentId === 'good' ||
    merged.pendingChooseRoleAlignmentId === 'evil' ||
    merged.pendingChooseRoleAlignmentId === 'custom'
      ? merged.pendingChooseRoleAlignmentId
      : null
  merged.pendingChooseRoleCustomAlignment =
    typeof merged.pendingChooseRoleCustomAlignment === 'string'
      ? merged.pendingChooseRoleCustomAlignment
      : ''
  merged.pendingAbilityMode =
    merged.pendingAbilityMode === 'lose' ? 'lose' : 'gain'
  merged.pendingAbilityTargetPlayerId =
    merged.pendingAbilityTargetPlayerId &&
    validPlayerIds.has(merged.pendingAbilityTargetPlayerId)
      ? merged.pendingAbilityTargetPlayerId
      : null
  merged.choosePlayerIds = sanitizeIdList(merged.choosePlayerIds, validPlayerIds)
  merged.learnPlayerIds = sanitizeIdList(merged.learnPlayerIds, validPlayerIds)
  merged.learnRoleIds = sanitizeIdList(merged.learnRoleIds, validRoleIds)
  merged.learnAlignmentTargetId =
    merged.learnAlignmentTargetId &&
    validPlayerIds.has(merged.learnAlignmentTargetId)
      ? merged.learnAlignmentTargetId
      : ''
  if (merged.pendingCustomQuickAction) {
    const steps = normalizeQuickActionSteps(merged.pendingCustomQuickAction)
    const allSlots = collectEditorSlotsBeforeStep(steps, steps.length)
    const slotKindByKey = new Map(allSlots.map((s) => [s.key, s.kind]))
    const cleanedVals: Record<string, string | string[]> = {}
    for (const [k, rawVal] of Object.entries(merged.customQuickActionValues)) {
      const kind = slotKindByKey.get(k)
      if (!kind) continue
      if (kind === 'players' && Array.isArray(rawVal)) {
        const cleanIds = sanitizeIdList(rawVal, validPlayerIds)
        if (cleanIds.length > 0) cleanedVals[k] = cleanIds
      } else if (kind === 'choices' && Array.isArray(rawVal)) {
        const cleanOpts = rawVal.filter(
          (item): item is string =>
            typeof item === 'string' && item.trim().length > 0,
        )
        if (cleanOpts.length > 0) cleanedVals[k] = cleanOpts
      } else if (typeof rawVal === 'string' && rawVal.trim()) {
        if (kind === 'target' && !validPlayerIds.has(rawVal)) continue
        if (kind === 'role' && !validRoleIds.has(rawVal)) continue
        cleanedVals[k] = rawVal
      }
    }
    merged.customQuickActionValues = cleanedVals
    const maxStepIdx = Math.max(0, steps.length - 1)
    const rawStepIdx =
      typeof merged.customQuickActionStepIndex === 'number' &&
      Number.isFinite(merged.customQuickActionStepIndex)
        ? Math.floor(merged.customQuickActionStepIndex)
        : 0
    merged.customQuickActionStepIndex = Math.max(0, Math.min(rawStepIdx, maxStepIdx))
    const rawPicks = merged.customQuickActionBranchPicks
    const cleanPicks: Record<string, string[]> = {}
    if (rawPicks && typeof rawPicks === 'object' && !Array.isArray(rawPicks)) {
      for (const [pk, pv] of Object.entries(rawPicks)) {
        if (!Array.isArray(pv)) continue
        const valid = pv.filter(
          (id): id is string => typeof id === 'string' && id.trim().length > 0,
        )
        if (valid.length > 0) cleanPicks[pk] = valid
      }
    }
    merged.customQuickActionBranchPicks = cleanPicks
  } else {
    merged.customQuickActionValues = {}
    merged.customQuickActionStepIndex = 0
    merged.customQuickActionBranchPicks = {}
  }
  return merged
}

function isSubjectlessPicker(
  picker: RecordPicker,
  pending?: RecordStepPendingState,
): boolean {
  if (
    picker === 'custom-quick-action' &&
    pending?.pendingCustomQuickAction?.isScriptGlobal
  ) {
    return true
  }
  return (
    picker === 'root' ||
    picker === 'ready' ||
    picker === 'multi-player-select' ||
    picker.startsWith('group-') ||
    picker.startsWith('global-')
  )
}

function normalizeRestoredPickerAndPending(
  picker: RecordPicker,
  pending: RecordStepPendingState,
  entryPlayerId: string | undefined,
): { picker: RecordPicker; pending: RecordStepPendingState } {
  const hasSubject =
    Boolean(pending.pendingPlayerId) ||
    pending.pendingMultiPlayerIds.length > 0 ||
    Boolean(pending.pendingGroupId)

  if (!isSubjectlessPicker(picker, pending) && !hasSubject) {
    if (entryPlayerId) {
      return {
        picker: 'player',
        pending: { ...pending, pendingPlayerId: entryPlayerId },
      }
    }
    return { picker: 'root', pending }
  }

  if (
    picker === 'group-storyteller-ability' &&
    !pending.pendingStorytellerAbilityRoleId
  ) {
    return { picker: 'group-menu', pending }
  }
  if (
    picker === 'choose-player-role-role' &&
    pending.choosePlayerIds.length === 0
  ) {
    return { picker: 'choose-player-role-target', pending }
  }
  if (
    picker === 'learn-player-is-role-role' &&
    pending.learnPlayerIds.length === 0
  ) {
    return { picker: 'learn-player-is-role-target', pending }
  }
  if (
    picker === 'learn-two-players-role' &&
    pending.learnPlayerIds.length < 2
  ) {
    return { picker: 'learn-two-players-targets', pending }
  }
  if (
    picker === 'nominate-votes' &&
    pending.pendingNominateOptionId === 'nominate-player-with-votes' &&
    !pending.pendingNominateTargetId
  ) {
    return { picker: 'nominate-target', pending }
  }
  if (picker === 'nominate-votes' && !pending.pendingNominateOptionId) {
    return {
      picker: 'nominate-execute',
      pending: { ...pending, pendingNominateTargetId: null },
    }
  }
  return { picker, pending }
}

/**
 * Restore an editable `RecordComposerState` from a saved/inferred snapshot,
 * automatically rewinding from `'ready'` to the last interactive step when available.
 */
export function restoreComposerStateFromSnapshot(
  rawSnapshot: unknown,
  event: GameEvent,
  match: Match,
  playersBeforeEvent: readonly EffectivePlayer[],
): RecordComposerState | null {
  if (!isRecordObject(rawSnapshot) || rawSnapshot.v !== COMPOSER_SNAPSHOT_VERSION) {
    return null
  }
  const mode = rawSnapshot.mode
  if (mode !== 'record' && mode !== 'custom' && mode !== 'image') {
    return null
  }

  const validPlayerIds = new Set<string>([
    ...match.players.map((p) => p.id),
    ...playersBeforeEvent.map((p) => p.id),
  ])
  const validRoleIds = new Set<string>(match.script.roles.map((r) => r.id))

  const rawSessionMeta = isRecordObject(rawSnapshot.sessionMeta)
    ? (rawSnapshot.sessionMeta as ComposerSessionMeta)
    : undefined

  const entryPlayerId =
    rawSessionMeta?.entryPlayerId && validPlayerIds.has(rawSessionMeta.entryPlayerId)
      ? rawSessionMeta.entryPlayerId
      : undefined
  const lockedActorPlayerId =
    rawSessionMeta?.lockedActorPlayerId &&
    validPlayerIds.has(rawSessionMeta.lockedActorPlayerId)
      ? rawSessionMeta.lockedActorPlayerId
      : undefined
  const lockedActorPlayerIds = sanitizeIdList(
    rawSessionMeta?.lockedActorPlayerIds,
    validPlayerIds,
  )
  const returnToPlayerId =
    rawSessionMeta?.returnToPlayerId &&
    validPlayerIds.has(rawSessionMeta.returnToPlayerId)
      ? rawSessionMeta.returnToPlayerId
      : undefined
  const returnToMultiPlayerIds = sanitizeIdList(
    rawSessionMeta?.returnToMultiPlayerIds,
    validPlayerIds,
  )

  const rawHistory = Array.isArray(rawSnapshot.recordStepHistory)
    ? (rawSnapshot.recordStepHistory as RecordFlowSnapshot[]).map((item) => ({
        ...sanitizeHistorySnapshot(item),
        pending: sanitizePendingState(
          item.pending,
          validPlayerIds,
          validRoleIds,
        ),
      }))
    : []

  let targetPicker: RecordPicker =
    typeof rawSnapshot.recordPicker === 'string'
      ? (rawSnapshot.recordPicker as RecordPicker)
      : 'root'
  let targetPending = sanitizePendingState(
    (rawSnapshot.pending as RecordStepPendingState) ?? EMPTY_RECORD_STEP_PENDING,
    validPlayerIds,
    validRoleIds,
  )
  let targetText =
    typeof rawSnapshot.text === 'string' ? rawSnapshot.text : ''
  let targetIcons: PlayerRecordActionId[] = Array.isArray(rawSnapshot.draftIcons)
    ? [...(rawSnapshot.draftIcons as PlayerRecordActionId[])]
    : []
  let targetPatches = cloneStatusPatches(
    rawSnapshot.draftStatusPatches as StatusPatch[] | undefined,
  )
  let targetVoteRecords = cloneVoteRecords(
    rawSnapshot.draftVoteRecords as PhaseVoteRecord[] | undefined,
  )
  let targetFangGuJump = Boolean(rawSnapshot.draftFangGuJump)
  let targetCustomQuickActionIds = Array.isArray(
    rawSnapshot.draftCustomQuickActionIds,
  )
    ? rawSnapshot.draftCustomQuickActionIds.filter(
        (id): id is string => typeof id === 'string' && id.trim().length > 0,
      )
    : []
  let targetChain: AbilityChainState = {
    ...DEFAULT_ABILITY_CHAIN,
    ...(isRecordObject(rawSnapshot.abilityChain)
      ? (rawSnapshot.abilityChain as Partial<AbilityChainState>)
      : {}),
  }
  let targetHistory = rawHistory

  // Smart rewind: if committed from `'ready'` or `'claim-role-followup'`, jump right back
  // onto the last interactive step so the Storyteller can adjust selections in 1 click.
  if (
    mode === 'record' &&
    (targetPicker === 'ready' || targetPicker === 'claim-role-followup') &&
    targetHistory.length > 0
  ) {
    const popped = popRecordFlowSnapshot(targetHistory)
    if (popped) {
      targetPicker = popped.snapshot.picker
      targetPending = popped.snapshot.pending
      targetText = popped.snapshot.prevText
      targetIcons = popped.snapshot.prevDraftIcons
      if (popped.snapshot.prevDraftStatusPatches !== undefined) {
        targetPatches = popped.snapshot.prevDraftStatusPatches
      }
      if (popped.snapshot.prevDraftVoteRecords !== undefined) {
        targetVoteRecords = popped.snapshot.prevDraftVoteRecords
      }
      if (popped.snapshot.prevDraftFangGuJump !== undefined) {
        targetFangGuJump = popped.snapshot.prevDraftFangGuJump
      }
      if (popped.snapshot.prevDraftCustomQuickActionIds !== undefined) {
        targetCustomQuickActionIds = popped.snapshot.prevDraftCustomQuickActionIds
      }
      if (popped.snapshot.abilityChainSnapshot) {
        targetChain = {
          ...DEFAULT_ABILITY_CHAIN,
          ...(popped.snapshot.abilityChainSnapshot as Partial<AbilityChainState>),
        }
      }
      targetHistory = popped.rest
    }
  }

  const normalized = normalizeRestoredPickerAndPending(
    targetPicker,
    targetPending,
    entryPlayerId,
  )
  targetPicker = normalized.picker
  targetPending = normalized.pending

  const rawActorIds = Array.isArray(rawSnapshot.actorIds)
    ? (rawSnapshot.actorIds as string[])
    : ['']
  const actorIds =
    mode === 'custom'
      ? rawActorIds
      : ['']
  const targetIds =
    mode === 'custom'
      ? Array.isArray(rawSnapshot.targetIds)
        ? (rawSnapshot.targetIds as string[])
        : ['']
      : targetPending.pendingPlayerId
        ? [targetPending.pendingPlayerId]
        : ['']

  const images = readEventImages(event)

  const session: ComposerSession = {
    phaseId: event.phaseId,
    mode,
    ...(entryPlayerId ? { entryPlayerId } : {}),
    ...(rawSessionMeta?.lockedActorGroupId
      ? { lockedActorGroupId: rawSessionMeta.lockedActorGroupId }
      : {}),
    ...(lockedActorPlayerId ? { lockedActorPlayerId } : {}),
    ...(lockedActorPlayerIds.length > 0 ? { lockedActorPlayerIds } : {}),
    ...(rawSessionMeta?.returnToGroup
      ? { returnToGroup: { ...rawSessionMeta.returnToGroup } }
      : {}),
    ...(returnToPlayerId ? { returnToPlayerId } : {}),
    ...(returnToMultiPlayerIds.length > 0 ? { returnToMultiPlayerIds } : {}),
    ...(rawSessionMeta?.returnRecordDraft
      ? {
          returnRecordDraft: {
            text: rawSessionMeta.returnRecordDraft.text,
            draftIcons: [...rawSessionMeta.returnRecordDraft.draftIcons],
          },
        }
      : {}),
    editingEventId: event.id,
    editingOriginal: {
      phaseId: event.phaseId,
      text: (event.text ?? '').trim(),
      imagesCount: images.length,
    },
  }

  return {
    session,
    actorIds: actorIds.length > 0 ? actorIds : [''],
    actorSlotIndex: 0,
    actionId: typeof rawSnapshot.actionId === 'string' ? rawSnapshot.actionId : '',
    customActionText:
      typeof rawSnapshot.customActionText === 'string'
        ? rawSnapshot.customActionText
        : '',
    customActionColor:
      typeof rawSnapshot.customActionColor === 'string' &&
      rawSnapshot.customActionColor
        ? rawSnapshot.customActionColor
        : CUSTOM_ACTION_DEFAULT_COLOR,
    targetIds: targetIds.length > 0 ? targetIds : [''],
    targetSlotIndex: 0,
    pickField: mode === 'custom' ? 'actor' : 'target',
    text: targetText,
    endWithPeriod:
      typeof rawSnapshot.endWithPeriod === 'boolean'
        ? rawSnapshot.endWithPeriod
        : true,
    editingRawText: false,
    recordPicker: targetPicker,
    pending: targetPending,
    abilityChain: targetChain,
    draftIcons: targetIcons,
    draftStatusPatches: targetPatches,
    draftVoteRecords: targetVoteRecords,
    draftFangGuJump: targetFangGuJump,
    draftCustomQuickActionIds: targetCustomQuickActionIds,
    recordStepHistory: targetHistory,
    draftImages: images,
    uploadingImages: false,
    imageUploadError: null,
    editDirty: false,
  }
}

function makeBaseSnapshot(input: {
  mode?: ComposerMode
  entryPlayerId?: string
  pendingPlayerIds?: string[]
  pending?: Partial<RecordStepPendingState>
  abilityChain?: Partial<AbilityChainState>
  recordPicker: RecordPicker
  text?: string
  endWithPeriod?: boolean
  draftIcons?: PlayerRecordActionId[]
  draftVoteRecords?: PhaseVoteRecord[]
  recordStepHistory?: RecordFlowSnapshot[]
  claimActionMode?: boolean
  togetherMode?: 'auto' | 'on' | 'off'
}): EventComposerSnapshotV1 {
  const singleActorId = input.entryPlayerId ?? null
  const multiIds = input.pendingPlayerIds ?? []
  const pending: RecordStepPendingState = clonePendingState({
    ...EMPTY_RECORD_STEP_PENDING,
    pendingPlayerId: multiIds.length > 0 ? null : singleActorId,
    pendingMultiPlayerIds: multiIds,
    multiPlayerTogetherMode: input.togetherMode ?? 'auto',
    claimActionMode: Boolean(input.claimActionMode),
    ...input.pending,
  })
  return {
    v: COMPOSER_SNAPSHOT_VERSION,
    mode: input.mode ?? 'record',
    ...(singleActorId ? { sessionMeta: { entryPlayerId: singleActorId } } : {}),
    actorIds: [''],
    actionId: '',
    customActionText: '',
    customActionColor: CUSTOM_ACTION_DEFAULT_COLOR,
    targetIds: singleActorId ? [singleActorId] : [''],
    text: input.text ?? '',
    endWithPeriod: input.endWithPeriod ?? true,
    recordPicker: input.recordPicker,
    pending,
    abilityChain: {
      ...DEFAULT_ABILITY_CHAIN,
      ...input.abilityChain,
    },
    draftIcons: input.draftIcons ? [...input.draftIcons] : [],
    draftStatusPatches: [],
    draftVoteRecords: input.draftVoteRecords ? [...input.draftVoteRecords] : [],
    recordStepHistory: input.recordStepHistory
      ? input.recordStepHistory.map(sanitizeHistorySnapshot)
      : [],
  }
}

function mapLearnMetaToSnapshotFields(learn: ShorthandLearnMeta): {
  picker: RecordPicker
  pending: Partial<RecordStepPendingState>
} {
  switch (learn.kind) {
    case 'number':
      return {
        picker: 'learn-number',
        pending: {
          pendingLearnOptionId: 'learn-number',
          learnNumberValue: learn.numberValue,
          learnNumberSuffix: learn.numberSuffix,
        },
      }
    case 'yes-no':
      return {
        picker: 'learn-yes-no',
        pending: {
          pendingLearnOptionId: 'learn-yes-no',
          learnYesNoNote:
            learn.yesNo === 'no'
              ? getCurrentLocale() === 'en'
                ? 'No'
                : '否'
              : getCurrentLocale() === 'en'
                ? 'Yes'
                : '是',
        },
      }
    case 'player-is-role':
      return {
        picker: 'learn-player-is-role-role',
        pending: {
          pendingLearnOptionId: 'learn-player-is-role',
          learnPlayerIds: [learn.targetId],
        },
      }
    case 'two-players-role':
      return {
        picker: 'learn-two-players-role',
        pending: {
          pendingLearnOptionId: 'learn-two-players-role',
          learnPlayerIds: [...learn.targetIds],
        },
      }
    case 'players':
      return {
        picker: 'learn-players',
        pending: {
          pendingLearnOptionId: 'learn-players',
          learnPlayerIds: [...learn.targetIds],
        },
      }
    case 'roles':
      return {
        picker: 'learn-roles',
        pending: {
          pendingLearnOptionId: 'learn-roles',
          learnRoleIds: [...learn.roleIds],
        },
      }
    case 'alignment':
      return {
        picker: 'learn-alignment',
        pending: {
          pendingLearnOptionId: 'learn-alignment',
          learnAlignmentTargetId: learn.targetId ?? '',
        },
      }
    case 'custom':
      return {
        picker: 'learn-custom',
        pending: {
          pendingLearnOptionId: 'learn-custom',
          customLearnText: learn.customText,
        },
      }
  }
}

/** Synthesize a `composerSnapshot` from a structured shorthand commit so editing opens directly in the wizard. */
export function buildSnapshotFromShorthand(
  parsed: Extract<ShorthandParseResult, { kind: 'event' }>,
  defaultNominateVoterMode: ShorthandNominateVoterMode = 'none',
): EventComposerSnapshotV1 | undefined {
  const meta = parsed.shorthandMeta
  if (!meta) return undefined

  switch (meta.kind) {
    case 'choose-players': {
      const isFangGuJump = meta.effect === 'fanggu-jump'
      const followUp: ChoosePlayersFollowUp | null = isFangGuJump
        ? { kind: 'fanggu-kill' }
        : meta.effect && meta.effect !== 'fanggu-jump'
          ? { kind: meta.effect }
          : null
      return makeBaseSnapshot({
        entryPlayerId: meta.actorId,
        recordPicker: 'choose-players',
        pending: {
          pendingChooseOptionId: 'choose-players',
          choosePlayerIds: [...meta.targetIds],
          chooseNoteText: meta.note ?? '',
        },
        abilityChain: {
          chooseFollowUp: followUp,
          chooseExpectedCount: isFangGuJump ? 1 : null,
          chooseFangGuMode: isFangGuJump ? 'jump' : 'kill',
          chooseSyncTargetEffect: Boolean(followUp),
        },
      })
    }
    case 'choose-no-one':
      return makeBaseSnapshot({
        entryPlayerId: meta.actorId,
        recordPicker: 'choose',
        pending: { pendingChooseOptionId: 'choose-no-one' },
      })
    case 'choose-role':
      return makeBaseSnapshot({
        entryPlayerId: meta.actorId,
        recordPicker: 'choose-role',
        pending: { pendingChooseOptionId: 'choose-role' },
      })
    case 'choose-learn': {
      const learnMapped = mapLearnMetaToSnapshotFields(meta.learn)
      const chooseHistory: RecordFlowSnapshot = {
        prevText: '',
        prevDraftIcons: [],
        picker: 'choose-players',
        pending: clonePendingState({
          ...EMPTY_RECORD_STEP_PENDING,
          pendingPlayerId: meta.actorId,
          pendingChooseOptionId: 'choose-players',
          choosePlayerIds: [...meta.targetIds],
        }),
      }
      return makeBaseSnapshot({
        entryPlayerId: meta.actorId,
        recordPicker: learnMapped.picker,
        pending: learnMapped.pending,
        abilityChain: { chainOmitActor: true },
        text: meta.chooseSnippet,
        draftIcons: ['choose'],
        recordStepHistory: [chooseHistory],
      })
    }
    case 'learn': {
      const learnMapped = mapLearnMetaToSnapshotFields(meta.learn)
      return makeBaseSnapshot({
        entryPlayerId: meta.actorId,
        recordPicker: learnMapped.picker,
        pending: learnMapped.pending,
      })
    }
    case 'nominate': {
      if (meta.optionId === 'nominate-player-no-votes') {
        return makeBaseSnapshot({
          entryPlayerId: meta.actorId,
          recordPicker: 'nominate-target',
          pending: {
            pendingNominateOptionId: 'nominate-player-no-votes',
            pendingNominateTargetId: meta.targetId ?? null,
          },
        })
      }
      const mode: NominateVoterRecordMode =
        meta.voterMode ?? defaultNominateVoterMode
      return makeBaseSnapshot({
        entryPlayerId: meta.actorId,
        recordPicker: 'nominate-votes',
        pending: {
          pendingNominateOptionId: meta.optionId,
          pendingNominateTargetId: meta.targetId ?? null,
          nominateVoteCount: String(meta.votes ?? 0),
          nominateVoteCountManual: true,
          nominateVoterMode: mode,
          nominateVoterIds: [...meta.voterIds],
        },
      })
    }
    case 'death-revive':
      return makeBaseSnapshot({
        entryPlayerId: meta.actorId,
        recordPicker: 'death-revive-option',
        pending: {
          pendingDeathReviveCategoryId: meta.categoryId,
          pendingDeathReviveOptionId: meta.optionId,
        },
      })
    case 'executed-simple':
      return makeBaseSnapshot({
        entryPlayerId: meta.actorId,
        recordPicker: 'nominate-execute',
        pending: { pendingNominateOptionId: 'executed-simple' },
      })
    case 'status':
      return makeBaseSnapshot({
        entryPlayerId: meta.actorId,
        recordPicker: 'status-anomaly',
        pending: { pendingStatusOptionId: meta.optionId },
      })
    case 'claim':
      return makeBaseSnapshot({
        entryPlayerId: meta.actorId,
        recordPicker: 'claim-role-picker',
        pending: {
          ...(meta.customText ? { customClaimText: meta.customText } : {}),
        },
      })
    case 'role-change':
      return makeBaseSnapshot({
        entryPlayerId: meta.actorId,
        recordPicker: 'role-change-role',
        pending: {
          pendingRoleChangeOptionId: 'role-only',
          pendingRoleChangeRoleId: meta.roleId,
          ...(meta.overrideRoleId
            ? {
                pendingRoleChangeOverrideEnabled: true,
                pendingRoleChangeOverrideRoleId: meta.overrideRoleId,
              }
            : {}),
        },
      })
    case 'alignment-change':
      return makeBaseSnapshot({
        entryPlayerId: meta.actorId,
        recordPicker: 'role-change-alignment',
        pending: {
          pendingRoleChangeOptionId: 'alignment-only',
          pendingAlignmentOptionId: meta.alignment,
        },
      })
    case 'gain-ability':
      return makeBaseSnapshot({
        entryPlayerId: meta.actorId,
        recordPicker: 'gain-ability-picker',
        pending: { pendingAbilityMode: 'gain' },
      })
    case 'lose-ability':
      return makeBaseSnapshot({
        entryPlayerId: meta.actorId,
        recordPicker: 'gain-ability-picker',
        pending: { pendingAbilityMode: 'lose' },
      })
  }
}

function parsePlayerTokenList(
  raw: string,
  validPlayerIds: ReadonlySet<string>,
): string[] | null {
  if (!PLAYER_LIST_TOKEN_REGEX.test(raw.trim())) return null
  const parts = raw
    .trim()
    .split(/(?:\s*,\s*(?:and\s+)?|\s+(?:and|&)\s+|、)/i)
  const ids: string[] = []
  for (const part of parts) {
    const m = part.trim().match(PLAYER_TOKEN_REGEX)
    if (!m || !validPlayerIds.has(m[1]!)) return null
    ids.push(m[1]!)
  }
  return ids
}

function findRoleByName(
  roles: readonly RoleDef[],
  rawName: string,
): RoleDef | undefined {
  const clean = rawName.replace(/^@/, '').trim()
  if (!clean) return undefined
  const lower = clean.toLowerCase()
  return roles.find((r) => {
    const names = getRoleMentionSearchNames(r)
    return names.some((n) => n === clean || n.toLowerCase() === lower)
  })
}

function parseLearnTextClause(
  clauseRaw: string,
  validPlayerIds: ReadonlySet<string>,
  roles: readonly RoleDef[],
): ShorthandLearnMeta | null {
  // Number without suffix
  const numOnly = clauseRaw.match(
    /^(?:得知了一个数字：|learned a number:\s*)(\d+)$/i,
  )
  if (numOnly) {
    return { kind: 'number', numberValue: numOnly[1]!, numberSuffix: '' }
  }

  // Yes / No
  const yesNo = clauseRaw.match(
    /^(?:得知了：「(是|否)」(?:（([^）]+)）)?|learned:\s*"(Yes|No)"(?:\s*\(([^)]+)\))?)$/i,
  )
  if (yesNo) {
    const ans = (yesNo[1] ?? yesNo[3] ?? '').toLowerCase()
    return {
      kind: 'yes-no',
      yesNo: ans === '否' || ans === 'no' ? 'no' : 'yes',
    }
  }

  // Number with suffix (starts with digits after colon)
  const numWithSuffix = clauseRaw.match(
    /^(?:得知了：(\d+)([^\s].*)|learned:\s*(\d+)\s*(.+))$/i,
  )
  if (numWithSuffix) {
    const numberValue = numWithSuffix[1] ?? numWithSuffix[3] ?? ''
    const numberSuffix = (numWithSuffix[2] ?? numWithSuffix[4] ?? '').trim()
    if (numberValue && numberSuffix) {
      return {
        kind: 'number',
        numberValue,
        numberSuffix,
      }
    }
  }

  // Two players one of whom is @Role
  const twoPlayersRole = clauseRaw.match(
    /^(?:得知了：(@#[A-Za-z0-9_-]+)和(@#[A-Za-z0-9_-]+)之一是@(.+)|learned:\s*(@#[A-Za-z0-9_-]+)\s+and\s+(@#[A-Za-z0-9_-]+)\s*(?:—|--|-|,)\s*(?:1|one)\s+is\s+@(.+))$/i,
  )
  if (twoPlayersRole) {
    const rawP1 = twoPlayersRole[1] ?? twoPlayersRole[4]
    const rawP2 = twoPlayersRole[2] ?? twoPlayersRole[5]
    const rawRole = twoPlayersRole[3] ?? twoPlayersRole[6]
    if (rawP1 && rawP2 && rawRole) {
      const p1 = rawP1.slice(2)
      const p2 = rawP2.slice(2)
      const role = findRoleByName(roles, rawRole)
      if (validPlayerIds.has(p1) && validPlayerIds.has(p2) && role) {
        return {
          kind: 'two-players-role',
          targetIds: [p1, p2],
          roleId: role.id,
        }
      }
    }
  }

  // Single player alignment / role
  const playerIs = clauseRaw.match(
    /^(?:得知了：(@#[A-Za-z0-9_-]+)是(.+)|learned:\s*(@#[A-Za-z0-9_-]+)\s+is\s+(.+))$/i,
  )
  if (playerIs) {
    const rawP = playerIs[1] ?? playerIs[3]
    const rawVal = playerIs[2] ?? playerIs[4]
    if (rawP && rawVal) {
      const pid = rawP.slice(2)
      if (validPlayerIds.has(pid)) {
        const val = rawVal.trim()
        if (val === '善良阵营' || /^good(?:\s+alignment)?$/i.test(val)) {
          return { kind: 'alignment', targetId: pid, alignment: 'good' }
        }
        if (val === '邪恶阵营' || /^evil(?:\s+alignment)?$/i.test(val)) {
          return { kind: 'alignment', targetId: pid, alignment: 'evil' }
        }
        const role = findRoleByName(roles, val)
        if (role) {
          return { kind: 'player-is-role', targetId: pid, roleId: role.id }
        }
      }
    }
  }

  // Alignment only
  if (/^(?:得知了：善良阵营|learned:\s*good(?:\s+alignment)?)$/i.test(clauseRaw)) {
    return { kind: 'alignment', alignment: 'good' }
  }
  if (/^(?:得知了：邪恶阵营|learned:\s*evil(?:\s+alignment)?)$/i.test(clauseRaw)) {
    return { kind: 'alignment', alignment: 'evil' }
  }

  // Players list
  const playersMatch = clauseRaw.match(
    /^(?:得知了：|learned:\s*)(@#[A-Za-z0-9_-]+(?:(?:\s*,\s*(?:and\s+)?|\s+(?:and|&)\s+|、)@#[A-Za-z0-9_-]+)*)(?:（([^）]+)）|\s*\(([^)]+)\))?$/i,
  )
  if (playersMatch) {
    const ids = parsePlayerTokenList(playersMatch[1]!, validPlayerIds)
    if (ids && ids.length > 0) {
      return { kind: 'players', targetIds: ids }
    }
  }

  // Roles list
  const rolesMatch = clauseRaw.match(
    /^(?:得知了：|learned:\s*)(@[^、,（）()\n]+(?:(?:、|\s*,\s*)@[^、,（）()\n]+)*)(?:（([^）]+)）|\s*\(([^)]+)\))?$/i,
  )
  if (rolesMatch) {
    const roleTokens = rolesMatch[1]!.split(/(?:、|\s*,\s*)/)
    const matchedIds: string[] = []
    for (const token of roleTokens) {
      const cleanToken = token.trim()
      if (!cleanToken.startsWith('@') || cleanToken.startsWith('@#')) {
        matchedIds.length = 0
        break
      }
      const r = findRoleByName(roles, cleanToken.slice(1))
      if (!r) {
        matchedIds.length = 0
        break
      }
      matchedIds.push(r.id)
    }
    if (matchedIds.length > 0) {
      return { kind: 'roles', roleIds: matchedIds }
    }
  }

  return null
}

/**
 * Best-effort inference of an editable wizard snapshot for legacy events that were
 * saved before `composerSnapshot` existed. Returns `null` for color-formatted or
 * unrecognized freeform text (which should open in `EditEventModal`).
 */
export function inferComposerSnapshotFromEvent(
  event: GameEvent,
  match: Match,
  playersBeforeEvent: readonly EffectivePlayer[],
): EventComposerSnapshotV1 | null {
  const rawText = (event.text ?? '').trim()
  const images = readEventImages(event)

  // Pure image event -> image composer mode
  if (!rawText && images.length > 0) {
    return makeBaseSnapshot({
      mode: 'image',
      recordPicker: 'root',
      text: '',
      endWithPeriod: true,
    })
  }
  if (!rawText) return null

  // Inline text color markup is preserved in EditEventModal
  if (/\{#[0-9a-fA-F]{3,8}\|/.test(rawText)) {
    return null
  }

  const endWithPeriod = /[。.!！？?]$/.test(rawText)
  const stripped = rawText.replace(/[。.!！？?]+$/, '').trim()
  if (!stripped) return null

  const validPlayerIds = new Set<string>([
    ...match.players.map((p) => p.id),
    ...playersBeforeEvent.map((p) => p.id),
  ])
  const roles = match.script.roles

  const actorMatch = stripped.match(
    /^(@#[A-Za-z0-9_-]+(?:(?:\s*,\s*(?:and\s+)?|\s+(?:and|&)\s+|、)@#[A-Za-z0-9_-]+)*)(?:\s*(?:(【声称】|一起)|(\[Claimed\]|together\b)\s+))?(.+)$/i,
  )
  if (!actorMatch) return null

  const actorIds = parsePlayerTokenList(actorMatch[1]!, validPlayerIds)
  if (!actorIds || actorIds.length === 0) return null

  const prefixTag = (actorMatch[2] ?? actorMatch[3] ?? '').trim()
  const claimActionMode =
    prefixTag === CLAIM_PREFIX_TAG || prefixTag === CLAIM_PREFIX_TAG_EN
  const togetherMode =
    prefixTag === '一起' || prefixTag.toLowerCase() === 'together'
      ? 'on'
      : 'auto'
  const rest = actorMatch[4]!.trim()

  const singleActorId = actorIds.length === 1 ? actorIds[0] : undefined
  const multiActorIds = actorIds.length > 1 ? actorIds : undefined
  const common = {
    entryPlayerId: singleActorId,
    pendingPlayerIds: multiActorIds,
    endWithPeriod,
    claimActionMode,
    togetherMode: togetherMode as 'auto' | 'on',
  }

  // 1. Choose player AND role (`选择了@#p2和@角色` / `chose @#p2 and @Role`)
  const choosePlayerRoleMatch = rest.match(
    /^(?:选择了(@#[A-Za-z0-9_-]+)和(@[^、，。（）]+)|chose\s+(@#[A-Za-z0-9_-]+)\s+and\s+(@[^,().]+))$/i,
  )
  if (choosePlayerRoleMatch) {
    const rawTarget = choosePlayerRoleMatch[1] ?? choosePlayerRoleMatch[3]
    const rawRole = choosePlayerRoleMatch[2] ?? choosePlayerRoleMatch[4]
    if (rawTarget && rawRole) {
      const targetId = rawTarget.slice(2)
      const role = findRoleByName(roles, rawRole.slice(1))
      if (validPlayerIds.has(targetId) && role) {
        return makeBaseSnapshot({
          ...common,
          recordPicker: 'choose-player-role-role',
          pending: {
            pendingChooseOptionId: 'choose-player-and-role',
            choosePlayerIds: [targetId],
          },
        })
      }
    }
  }

  // 2. Choose + Learn compound (`选择了@#p1、@#p2，得知了...` / `chose @#p1, @#p2, learned...`)
  const chooseLearnMatch = rest.match(
    /^(?:选择了(@#[A-Za-z0-9_-]+(?:、@#[A-Za-z0-9_-]+)*)(?:（([^）]+)）)?，(得知了.*)|chose\s+(@#[A-Za-z0-9_-]+(?:(?:\s*,\s*(?:and\s+)?|\s+(?:and|&)\s+)@#[A-Za-z0-9_-]+)*)(?:\s*\(([^)]+)\))?,\s*(learned\b.*))$/i,
  )
  if (chooseLearnMatch) {
    const isEnClause = Boolean(chooseLearnMatch[4])
    const targetListRaw = chooseLearnMatch[1] ?? chooseLearnMatch[4]!
    const noteRaw = chooseLearnMatch[2] ?? chooseLearnMatch[5]
    const learnClauseRaw = chooseLearnMatch[3] ?? chooseLearnMatch[6]!
    const targetIds = parsePlayerTokenList(targetListRaw, validPlayerIds)
    const learnMeta = parseLearnTextClause(
      learnClauseRaw,
      validPlayerIds,
      roles,
    )
    if (targetIds && targetIds.length > 0 && learnMeta) {
      const mapped = mapLearnMetaToSnapshotFields(learnMeta)
      const locale = isEnClause ? 'en' : 'zh-CN'
      const chooseSnippet = composeChooseSnippet(
        {
          actorName: actorIds
            .map(playerMentionToken)
            .join(isEnClause ? ', ' : '、'),
          optionId: 'choose-players',
          targetNames: targetIds.map(playerMentionToken),
          note: noteRaw,
        },
        locale,
      )
      const chooseHistory: RecordFlowSnapshot = {
        prevText: '',
        prevDraftIcons: [],
        picker: 'choose-players',
        pending: clonePendingState({
          ...EMPTY_RECORD_STEP_PENDING,
          pendingPlayerId: singleActorId ?? null,
          pendingMultiPlayerIds: multiActorIds ?? [],
          pendingChooseOptionId: 'choose-players',
          choosePlayerIds: targetIds,
          chooseNoteText: noteRaw ?? '',
        }),
      }
      return makeBaseSnapshot({
        ...common,
        recordPicker: mapped.picker,
        pending: mapped.pending,
        abilityChain: { chainOmitActor: true },
        text: chooseSnippet,
        draftIcons: ['choose'],
        recordStepHistory: [chooseHistory],
      })
    }
  }

  // 3. Choose players (+ optional note or side-effect clause)
  const choosePlayersMatch = rest.match(
    /^(?:选择了(@#[A-Za-z0-9_-]+(?:、@#[A-Za-z0-9_-]+)*)(?:（([^）]+)）)?(?:，(.+))?|chose\s+(@#[A-Za-z0-9_-]+(?:(?:\s*,\s*(?:and\s+)?|\s+(?:and|&)\s+)@#[A-Za-z0-9_-]+)*)(?:\s*\(([^)]+)\))?(?:,\s*(.+))?)$/i,
  )
  if (choosePlayersMatch) {
    const rawTargets = choosePlayersMatch[1] ?? choosePlayersMatch[4]!
    const rawNote = choosePlayersMatch[2] ?? choosePlayersMatch[5]
    const rawTrailing = choosePlayersMatch[3] ?? choosePlayersMatch[6]
    const targetIds = parsePlayerTokenList(rawTargets, validPlayerIds)
    if (targetIds && targetIds.length > 0) {
      let note = rawNote
        ? choosePlayersMatch[2]
          ? `（${rawNote}）`
          : `(${rawNote})`
        : ''
      let followUpKind:
        | 'target-poisoned'
        | 'target-drunk'
        | 'target-died'
        | 'target-revived'
        | null = null
      const trailing = rawTrailing?.trim() ?? ''
      if (trailing) {
        const effMatch = trailing.match(
          /^(@#[A-Za-z0-9_-]+(?:(?:\s*,\s*|、)@#[A-Za-z0-9_-]+)*)\s*(中毒了|醉酒了|死亡了|复活了|became poisoned|became drunk|died|(?:was|were) resurrected)$/i,
        )
        if (effMatch) {
          const effVerb = effMatch[2]!.toLowerCase()
          followUpKind =
            effVerb === '中毒了' || effVerb === 'became poisoned'
              ? 'target-poisoned'
              : effVerb === '醉酒了' || effVerb === 'became drunk'
                ? 'target-drunk'
                : effVerb === '死亡了' || effVerb === 'died'
                  ? 'target-died'
                  : 'target-revived'
        } else if (!note) {
          note = trailing
        }
      }
      return makeBaseSnapshot({
        ...common,
        recordPicker: 'choose-players',
        pending: {
          pendingChooseOptionId: 'choose-players',
          choosePlayerIds: targetIds,
          chooseNoteText: note,
        },
        abilityChain: {
          chooseFollowUp: followUpKind ? { kind: followUpKind } : null,
          chooseSyncTargetEffect: Boolean(followUpKind),
        },
      })
    }
  }

  // 4. Choose role / choose no one
  if (rest === '没有选择任何玩家' || /^chose no players?$/i.test(rest)) {
    return makeBaseSnapshot({
      ...common,
      recordPicker: 'choose',
      pending: { pendingChooseOptionId: 'choose-no-one' },
    })
  }
  const chooseRoleMatch = rest.match(
    /^(?:选择了|chose\s+)(@[^#、，,。（）()\n]+)$/i,
  )
  if (chooseRoleMatch) {
    const role = findRoleByName(roles, chooseRoleMatch[1]!.slice(1))
    if (role) {
      return makeBaseSnapshot({
        ...common,
        recordPicker: 'choose-role',
        pending: { pendingChooseOptionId: 'choose-role' },
      })
    }
  }

  // 5. Nomination (+ optional votes + optional voters from text or payload)
  const nomMatch = rest.match(
    /^(?:提名了(@#[A-Za-z0-9_-]+|说书人)(?:（(-?\d+)票(?:，投票：(@#[A-Za-z0-9_-]+(?:、@#[A-Za-z0-9_-]+)*))?）)?|nominated\s+(@#[A-Za-z0-9_-]+|the\s+Storyteller)(?:\s*\((-?\d+)\s+votes?(?:,\s*voters?:\s*(@#[A-Za-z0-9_-]+(?:(?:\s*,\s*|、)@#[A-Za-z0-9_-]+)*))?\))?)$/i,
  )
  if (nomMatch) {
    const rawTarget = (nomMatch[1] ?? nomMatch[4])!
    const rawVotes = nomMatch[2] ?? nomMatch[5]
    const rawVoters = nomMatch[3] ?? nomMatch[6]
    const isSt =
      rawTarget === '说书人' || rawTarget.toLowerCase() === 'the storyteller'
    const targetId = !isSt ? rawTarget.slice(2) : undefined
    if (isSt || (targetId && validPlayerIds.has(targetId))) {
      const payloadVotes = Array.isArray(event.payload?.voteRecords)
        ? (event.payload.voteRecords as PhaseVoteRecord[])[0]
        : undefined
      const textVoters = rawVoters
        ? parsePlayerTokenList(rawVoters, validPlayerIds) ?? []
        : []
      const payloadVoters = payloadVotes
        ? payloadVotes.voterIds.filter((id) => validPlayerIds.has(id))
        : []
      const voterIds = textVoters.length > 0 ? textVoters : payloadVoters
      const voterMode: NominateVoterRecordMode =
        textVoters.length > 0
          ? 'show'
          : payloadVoters.length > 0
            ? 'stats-only'
            : 'none'

      if (rawVotes === undefined && !isSt) {
        return makeBaseSnapshot({
          ...common,
          recordPicker: 'nominate-target',
          pending: {
            pendingNominateOptionId: 'nominate-player-no-votes',
            pendingNominateTargetId: targetId ?? null,
          },
        })
      }
      return makeBaseSnapshot({
        ...common,
        recordPicker: 'nominate-votes',
        pending: {
          pendingNominateOptionId: isSt
            ? 'nominate-storyteller'
            : 'nominate-player-with-votes',
          pendingNominateTargetId: targetId ?? null,
          nominateVoteCount: rawVotes ?? String(payloadVotes?.votes ?? 0),
          nominateVoteCountManual: true,
          nominateVoterMode: voterMode,
          nominateVoterIds: voterIds,
        },
      })
    }
  }

  // 6. Direct learn
  if (rest.startsWith('得知了') || /^learned(?:\s*:|\s+a\s+number:)/i.test(rest)) {
    const learnMeta = parseLearnTextClause(rest, validPlayerIds, roles)
    if (learnMeta) {
      const mapped = mapLearnMetaToSnapshotFields(learnMeta)
      return makeBaseSnapshot({
        ...common,
        recordPicker: mapped.picker,
        pending: mapped.pending,
      })
    }
  }

  // 7. Death / Revive / Execution
  const causeDiedExec = rest.match(
    /^(?:(?:因(@#[A-Za-z0-9_-]+)的能力(?:而)?)|due to (@#[A-Za-z0-9_-]+)'s ability,\s*)?(死亡了|死于处决|复活了|不会死亡|被处决了|被处决，但(?:因(@#[A-Za-z0-9_-]+)的能力)?不会死亡|died|died by execution|was executed and died|was resurrected|cannot die|was executed|was executed, but (?:due to (@#[A-Za-z0-9_-]+)'s ability,\s*)?did not die)$/i,
  )
  if (causeDiedExec) {
    const rawCause =
      causeDiedExec[1] ??
      causeDiedExec[2] ??
      causeDiedExec[4] ??
      causeDiedExec[5]
    const causeId = rawCause ? rawCause.slice(2) : null
    const pendingCausePlayerId =
      causeId && validPlayerIds.has(causeId) ? causeId : null
    const phrase = causeDiedExec[3]!
    const phraseLower = phrase.toLowerCase()
    if (phrase === '被处决了' || phraseLower === 'was executed') {
      return makeBaseSnapshot({
        ...common,
        recordPicker: 'nominate-execute',
        pending: {
          pendingCausePlayerId,
          pendingNominateOptionId: 'executed-simple',
        },
      })
    }
    const categoryId =
      phrase === '复活了' || phraseLower === 'was resurrected'
        ? 'revive'
        : phrase.includes('不会死亡') ||
            phraseLower.includes('cannot die') ||
            phraseLower.includes('did not die')
          ? 'no-death'
          : 'death'
    const optionId =
      phrase === '死亡了' || phraseLower === 'died'
        ? 'died'
        : phrase === '死于处决' ||
            phraseLower === 'died by execution' ||
            phraseLower === 'was executed and died'
          ? 'died-by-execution'
          : phrase === '复活了' || phraseLower === 'was resurrected'
            ? 'revived'
            : phrase === '不会死亡' || phraseLower === 'cannot die'
              ? 'no-death'
              : 'executed-no-death-simple'
    return makeBaseSnapshot({
      ...common,
      recordPicker: 'death-revive-option',
      pending: {
        pendingCausePlayerId,
        pendingDeathReviveCategoryId: categoryId,
        pendingDeathReviveOptionId: optionId,
      },
    })
  }

  // 8. Status anomaly & madness
  const statusMatch = rest.match(
    /^(?:(?:因(@#[A-Za-z0-9_-]+)的能力而)|due to (@#[A-Za-z0-9_-]+)'s ability,\s*)?(中毒了|醉酒了|疯狂了|恢复健康了（不再中毒）|恢复清醒了（不再醉酒）|恢复正常了（不再疯狂）|became poisoned|became drunk|became mad|is no longer poisoned|recovered from poison|is no longer drunk|sobered up|is no longer mad|recovered from madness)$/i,
  )
  if (statusMatch) {
    const rawCause = statusMatch[1] ?? statusMatch[2]
    const causeId = rawCause ? rawCause.slice(2) : null
    const pendingCausePlayerId =
      causeId && validPlayerIds.has(causeId) ? causeId : null
    const mapOption: Record<
      string,
      NonNullable<RecordStepPendingState['pendingStatusOptionId']>
    > = {
      中毒了: 'poisoned',
      醉酒了: 'drunk',
      疯狂了: 'mad',
      '恢复健康了（不再中毒）': 'recover-poison',
      '恢复清醒了（不再醉酒）': 'recover-drunk',
      '恢复正常了（不再疯狂）': 'recover-mad',
      'became poisoned': 'poisoned',
      'became drunk': 'drunk',
      'became mad': 'mad',
      'is no longer poisoned': 'recover-poison',
      'recovered from poison': 'recover-poison',
      'is no longer drunk': 'recover-drunk',
      'sobered up': 'recover-drunk',
      'is no longer mad': 'recover-mad',
      'recovered from madness': 'recover-mad',
    }
    return makeBaseSnapshot({
      ...common,
      recordPicker: 'status-anomaly',
      pending: {
        pendingCausePlayerId,
        pendingStatusOptionId:
          mapOption[statusMatch[3]!] ??
          mapOption[statusMatch[3]!.toLowerCase()] ??
          null,
      },
    })
  }

  const madRoleMatch = rest.match(
    /^(?:(?:因(@#[A-Za-z0-9_-]+)的能力而)|due to (@#[A-Za-z0-9_-]+)'s ability,\s*)?(?:疯狂了：自己是|became mad about being )@(.+)$/i,
  )
  if (madRoleMatch) {
    const rawCause = madRoleMatch[1] ?? madRoleMatch[2]
    const causeId = rawCause ? rawCause.slice(2) : null
    const role = findRoleByName(roles, madRoleMatch[3]!)
    if (role) {
      return makeBaseSnapshot({
        ...common,
        recordPicker: 'mad-role',
        pending: {
          pendingCausePlayerId:
            causeId && validPlayerIds.has(causeId) ? causeId : null,
          pendingMadOptionId: 'mad-about-role',
        },
      })
    }
  }

  const madTargetMatch = rest.match(
    /^(?:(?:因(@#[A-Za-z0-9_-]+)的能力而)|due to (@#[A-Za-z0-9_-]+)'s ability,\s*)?(?:疯狂了：(@#[A-Za-z0-9_-]+)是邪恶的|became mad that (@#[A-Za-z0-9_-]+) is Evil)$/i,
  )
  if (madTargetMatch) {
    const rawCause = madTargetMatch[1] ?? madTargetMatch[2]
    const rawTarget = (madTargetMatch[3] ?? madTargetMatch[4])!
    const causeId = rawCause ? rawCause.slice(2) : null
    const targetId = rawTarget.slice(2)
    if (validPlayerIds.has(targetId)) {
      return makeBaseSnapshot({
        ...common,
        recordPicker: 'mad-target',
        pending: {
          pendingCausePlayerId:
            causeId && validPlayerIds.has(causeId) ? causeId : null,
          pendingMadOptionId: 'mad-player-evil',
        },
      })
    }
  }

  // 9. Claim role
  const claimMatch = rest.match(
    /^(?:声称自己是|claimed to be )(@[^#、,。（）()\n]+)$/i,
  )
  if (claimMatch) {
    const role = findRoleByName(roles, claimMatch[1]!.slice(1))
    if (role) {
      return makeBaseSnapshot({
        ...common,
        recordPicker: 'claim-role-picker',
      })
    }
  }

  // 10. Role / Alignment Change & Gain Ability
  const roleChangeMatch = rest.match(
    /^(?:(?:因(@#[A-Za-z0-9_-]+)的能力)|due to (@#[A-Za-z0-9_-]+)'s ability,\s*)?(?:现在是|became )@([^#、,。（）()\n]+)$/i,
  )
  if (roleChangeMatch) {
    const rawCause = roleChangeMatch[1] ?? roleChangeMatch[2]
    const causeId = rawCause ? rawCause.slice(2) : null
    const role = findRoleByName(roles, roleChangeMatch[3]!)
    if (role) {
      return makeBaseSnapshot({
        ...common,
        recordPicker: 'role-change-role',
        pending: {
          pendingCausePlayerId:
            causeId && validPlayerIds.has(causeId) ? causeId : null,
          pendingRoleChangeOptionId: 'role-only',
          pendingRoleChangeRoleId: role.id,
        },
      })
    }
  }

  const alignChangeMatch = rest.match(
    /^(?:(?:因(@#[A-Za-z0-9_-]+)的能力)|due to (@#[A-Za-z0-9_-]+)'s ability,\s*)?(?:现在是(善良阵营|邪恶阵营)|became (Good|Evil))$/i,
  )
  if (alignChangeMatch) {
    const rawCause = alignChangeMatch[1] ?? alignChangeMatch[2]
    const causeId = rawCause ? rawCause.slice(2) : null
    const alignRaw = (alignChangeMatch[3] ?? alignChangeMatch[4] ?? '').toLowerCase()
    return makeBaseSnapshot({
      ...common,
      recordPicker: 'role-change-alignment',
      pending: {
        pendingCausePlayerId:
          causeId && validPlayerIds.has(causeId) ? causeId : null,
        pendingRoleChangeOptionId: 'alignment-only',
        pendingAlignmentOptionId:
          alignRaw === '邪恶阵营' || alignRaw === 'evil' ? 'evil' : 'good',
      },
    })
  }

  const gainMatch = rest.match(
    /^(?:(?:因(@#[A-Za-z0-9_-]+)的能力)|due to (@#[A-Za-z0-9_-]+)'s ability,\s*)?(?:获得了@([^#、。（）]+)的能力|gained @([^#、,。（）()\n]+?)'s ability|gained the ability of @([^#、,。（）()\n]+))$/i,
  )
  if (gainMatch) {
    const rawCause = gainMatch[1] ?? gainMatch[2]
    const rawRole = gainMatch[3] ?? gainMatch[4] ?? gainMatch[5]
    const causeId = rawCause ? rawCause.slice(2) : null
    const role = rawRole ? findRoleByName(roles, rawRole) : undefined
    if (role) {
      return makeBaseSnapshot({
        ...common,
        recordPicker: 'gain-ability-picker',
        pending: {
          pendingCausePlayerId:
            causeId && validPlayerIds.has(causeId) ? causeId : null,
        },
      })
    }
  }

  return null
}

/**
 * Resolve an editable `RecordComposerState` for an existing event:
 * 1) Saved `event.payload.composerSnapshot`, or
 * 2) Best-effort regex inference for legacy/older logs.
 * Returns `null` if the event should open in the plain-text `EditEventModal`.
 */
export function resolveEventEditState(
  event: GameEvent,
  match: Match,
  playersBeforeEvent: readonly EffectivePlayer[],
): EventEditResolveResult | null {
  const savedRaw = event.payload?.[COMPOSER_SNAPSHOT_PAYLOAD_KEY]
  if (savedRaw !== undefined) {
    const restored = restoreComposerStateFromSnapshot(
      savedRaw,
      event,
      match,
      playersBeforeEvent,
    )
    if (restored) {
      return { state: restored, source: 'snapshot' }
    }
  }

  const inferred = inferComposerSnapshotFromEvent(
    event,
    match,
    playersBeforeEvent,
  )
  if (inferred) {
    const restored = restoreComposerStateFromSnapshot(
      inferred,
      event,
      match,
      playersBeforeEvent,
    )
    if (restored) {
      return { state: restored, source: 'inferred' }
    }
  }

  return null
}

/** Return a shallow copy of `payload` without `composerSnapshot` when hand-editing plain text. */
export function stripComposerSnapshotFromPayload(
  payload: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (!payload) return {}
  const next = { ...payload }
  delete next[COMPOSER_SNAPSHOT_PAYLOAD_KEY]
  return next
}

/** Build an initial edit-mode re-record state for fallback plain-text events. */
export function buildReRecordEditState(
  event: GameEvent,
  match: Match,
  playersBeforeEvent: readonly EffectivePlayer[],
  anchorPlayerId?: string,
): RecordComposerState {
  const validPlayerIds = new Set<string>([
    ...match.players.map((p) => p.id),
    ...playersBeforeEvent.map((p) => p.id),
  ])
  const validAnchor =
    (anchorPlayerId && validPlayerIds.has(anchorPlayerId)
      ? anchorPlayerId
      : undefined) ??
    event.actorPlayerIds?.find((id) => validPlayerIds.has(id))
  const images = readEventImages(event)

  const session: ComposerSession = {
    phaseId: event.phaseId,
    mode: 'record',
    ...(validAnchor ? { entryPlayerId: validAnchor } : {}),
    editingEventId: event.id,
    editingOriginal: {
      phaseId: event.phaseId,
      text: (event.text ?? '').trim(),
      imagesCount: images.length,
    },
  }

  return {
    session,
    actorIds: [''],
    actorSlotIndex: 0,
    actionId: '',
    customActionText: '',
    customActionColor: CUSTOM_ACTION_DEFAULT_COLOR,
    targetIds: validAnchor ? [validAnchor] : [''],
    targetSlotIndex: 0,
    pickField: 'target',
    text: '',
    endWithPeriod: true,
    editingRawText: false,
    recordPicker: validAnchor ? 'player' : 'root',
    pending: clonePendingState({
      ...EMPTY_RECORD_STEP_PENDING,
      pendingPlayerId: validAnchor ?? null,
    }),
    abilityChain: { ...DEFAULT_ABILITY_CHAIN },
    draftIcons: [],
    draftStatusPatches: [],
    draftVoteRecords: [],
    draftFangGuJump: false,
    draftCustomQuickActionIds: [],
    recordStepHistory: [],
    draftImages: images,
    uploadingImages: false,
    imageUploadError: null,
    editDirty: false,
  }
}

export type { GroupEntityId }
