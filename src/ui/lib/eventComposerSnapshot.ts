import type { GameEvent, Match, RoleDef, StatusPatch } from '@/domain'
import {
  CUSTOM_ACTION_DEFAULT_COLOR,
  playerMentionToken,
} from '@/lib/customTextCompose'
import { readEventImages } from '@/lib/imageAttachments'
import { CLAIM_PREFIX_TAG } from '@/lib/logSubjectParse'
import type { EffectivePlayer } from '@/lib/playerTimeline'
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
const PLAYER_LIST_TOKEN_REGEX = /^(?:@#[A-Za-z0-9_-]+(?:、@#[A-Za-z0-9_-]+)*)$/

function isRecordObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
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
    ...(raw.abilityChainSnapshot
      ? { abilityChainSnapshot: { ...raw.abilityChainSnapshot } }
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
    abilityChain: { ...state.abilityChain },
    draftIcons: [...state.draftIcons],
    draftStatusPatches: cloneStatusPatches(state.draftStatusPatches),
    draftVoteRecords: cloneVoteRecords(state.draftVoteRecords),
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
  merged.choosePlayerIds = sanitizeIdList(merged.choosePlayerIds, validPlayerIds)
  merged.learnPlayerIds = sanitizeIdList(merged.learnPlayerIds, validPlayerIds)
  merged.learnRoleIds = sanitizeIdList(merged.learnRoleIds, validRoleIds)
  merged.learnAlignmentTargetId =
    merged.learnAlignmentTargetId &&
    validPlayerIds.has(merged.learnAlignmentTargetId)
      ? merged.learnAlignmentTargetId
      : ''
  return merged
}

function isSubjectlessPicker(picker: RecordPicker): boolean {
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

  if (!isSubjectlessPicker(picker) && !hasSubject) {
    if (entryPlayerId) {
      return {
        picker: 'player',
        pending: { ...pending, pendingPlayerId: entryPlayerId },
      }
    }
    return { picker: 'root', pending }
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
          learnYesNoNote: learn.yesNo === 'no' ? '否' : '是',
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
      const followUp = meta.effect ? ({ kind: meta.effect } as const) : null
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
      })
  }
}

function parsePlayerTokenList(
  raw: string,
  validPlayerIds: ReadonlySet<string>,
): string[] | null {
  if (!PLAYER_LIST_TOKEN_REGEX.test(raw.trim())) return null
  const parts = raw.trim().split('、')
  const ids: string[] = []
  for (const part of parts) {
    const m = part.match(PLAYER_TOKEN_REGEX)
    if (!m || !validPlayerIds.has(m[1]!)) return null
    ids.push(m[1]!)
  }
  return ids
}

function findRoleByName(roles: readonly RoleDef[], rawName: string): RoleDef | undefined {
  const clean = rawName.replace(/^@/, '').trim()
  return roles.find((r) => r.name === clean)
}

function parseLearnTextClause(
  clauseRaw: string,
  validPlayerIds: ReadonlySet<string>,
  roles: readonly RoleDef[],
): ShorthandLearnMeta | null {
  // Number without suffix
  const numOnly = clauseRaw.match(/^得知了一个数字：(\d+)$/)
  if (numOnly) {
    return { kind: 'number', numberValue: numOnly[1]!, numberSuffix: '' }
  }

  // Yes / No
  const yesNo = clauseRaw.match(/^得知了：「(是|否)」(?:（([^）]+)）)?$/)
  if (yesNo) {
    return {
      kind: 'yes-no',
      yesNo: yesNo[1] === '否' ? 'no' : 'yes',
    }
  }

  // Number with suffix (starts with digits after colon)
  const numWithSuffix = clauseRaw.match(/^得知了：(\d+)([^\s].*)$/)
  if (numWithSuffix) {
    return {
      kind: 'number',
      numberValue: numWithSuffix[1]!,
      numberSuffix: numWithSuffix[2]!,
    }
  }

  // Two players one of whom is @Role
  const twoPlayersRole = clauseRaw.match(
    /^得知了：(@#[A-Za-z0-9_-]+)和(@#[A-Za-z0-9_-]+)之一是@(.+)$/,
  )
  if (twoPlayersRole) {
    const p1 = twoPlayersRole[1]!.slice(2)
    const p2 = twoPlayersRole[2]!.slice(2)
    const role = findRoleByName(roles, twoPlayersRole[3]!)
    if (validPlayerIds.has(p1) && validPlayerIds.has(p2) && role) {
      return {
        kind: 'two-players-role',
        targetIds: [p1, p2],
        roleId: role.id,
      }
    }
  }

  // Single player alignment / role
  const playerIs = clauseRaw.match(/^得知了：(@#[A-Za-z0-9_-]+)是(.+)$/)
  if (playerIs) {
    const pid = playerIs[1]!.slice(2)
    if (validPlayerIds.has(pid)) {
      const val = playerIs[2]!.trim()
      if (val === '善良阵营') {
        return { kind: 'alignment', targetId: pid, alignment: 'good' }
      }
      if (val === '邪恶阵营') {
        return { kind: 'alignment', targetId: pid, alignment: 'evil' }
      }
      const role = findRoleByName(roles, val)
      if (role) {
        return { kind: 'player-is-role', targetId: pid, roleId: role.id }
      }
    }
  }

  // Alignment only
  if (clauseRaw === '得知了：善良阵营') {
    return { kind: 'alignment', alignment: 'good' }
  }
  if (clauseRaw === '得知了：邪恶阵营') {
    return { kind: 'alignment', alignment: 'evil' }
  }

  // Players list
  const playersMatch = clauseRaw.match(
    /^得知了：(@#[A-Za-z0-9_-]+(?:、@#[A-Za-z0-9_-]+)*)(?:（([^）]+)）)?$/,
  )
  if (playersMatch) {
    const ids = parsePlayerTokenList(playersMatch[1]!, validPlayerIds)
    if (ids && ids.length > 0) {
      return { kind: 'players', targetIds: ids }
    }
  }

  // Roles list
  const rolesMatch = clauseRaw.match(
    /^得知了：(@[^、（）]+(?:、@[^、（）]+)*)(?:（([^）]+)）)?$/,
  )
  if (rolesMatch) {
    const roleTokens = rolesMatch[1]!.split('、')
    const matchedIds: string[] = []
    for (const token of roleTokens) {
      if (!token.startsWith('@') || token.startsWith('@#')) {
        matchedIds.length = 0
        break
      }
      const r = findRoleByName(roles, token.slice(1))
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
    /^(@#[A-Za-z0-9_-]+(?:、@#[A-Za-z0-9_-]+)*)(【声称】|一起)?(.+)$/,
  )
  if (!actorMatch) return null

  const actorIds = parsePlayerTokenList(actorMatch[1]!, validPlayerIds)
  if (!actorIds || actorIds.length === 0) return null

  const prefixTag = actorMatch[2] ?? ''
  const claimActionMode = prefixTag === CLAIM_PREFIX_TAG
  const togetherMode = prefixTag === '一起' ? 'on' : 'auto'
  const rest = actorMatch[3]!.trim()

  const singleActorId = actorIds.length === 1 ? actorIds[0] : undefined
  const multiActorIds = actorIds.length > 1 ? actorIds : undefined
  const common = {
    entryPlayerId: singleActorId,
    pendingPlayerIds: multiActorIds,
    endWithPeriod,
    claimActionMode,
    togetherMode: togetherMode as 'auto' | 'on',
  }

  // 1. Choose player AND role (Figure 1 flow: `选择了@#p2和@角色`)
  const choosePlayerRoleMatch = rest.match(
    /^选择了(@#[A-Za-z0-9_-]+)和(@[^、，。（）]+)$/,
  )
  if (choosePlayerRoleMatch) {
    const targetId = choosePlayerRoleMatch[1]!.slice(2)
    const role = findRoleByName(roles, choosePlayerRoleMatch[2]!.slice(1))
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

  // 2. Choose + Learn compound (`选择了@#p1、@#p2，得知了...`)
  const chooseLearnMatch = rest.match(
    /^选择了(@#[A-Za-z0-9_-]+(?:、@#[A-Za-z0-9_-]+)*)(?:（([^）]+)）)?，(得知了.*)$/,
  )
  if (chooseLearnMatch) {
    const targetIds = parsePlayerTokenList(chooseLearnMatch[1]!, validPlayerIds)
    const learnMeta = parseLearnTextClause(
      chooseLearnMatch[3]!,
      validPlayerIds,
      roles,
    )
    if (targetIds && targetIds.length > 0 && learnMeta) {
      const mapped = mapLearnMetaToSnapshotFields(learnMeta)
      const chooseSnippet = composeChooseSnippet({
        actorName: actorIds.map(playerMentionToken).join('、'),
        optionId: 'choose-players',
        targetNames: targetIds.map(playerMentionToken),
        note: chooseLearnMatch[2],
      })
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
          chooseNoteText: chooseLearnMatch[2] ?? '',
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

  // 3. Choose players (+ optional note or side-effect clause) (Figure 2 flow)
  const choosePlayersMatch = rest.match(
    /^选择了(@#[A-Za-z0-9_-]+(?:、@#[A-Za-z0-9_-]+)*)(?:（([^）]+)）)?(?:，(.+))?$/,
  )
  if (choosePlayersMatch) {
    const targetIds = parsePlayerTokenList(choosePlayersMatch[1]!, validPlayerIds)
    if (targetIds && targetIds.length > 0) {
      let note = choosePlayersMatch[2] ? `（${choosePlayersMatch[2]}）` : ''
      let followUpKind:
        | 'target-poisoned'
        | 'target-drunk'
        | 'target-died'
        | 'target-revived'
        | null = null
      const trailing = choosePlayersMatch[3]?.trim() ?? ''
      if (trailing) {
        const effMatch = trailing.match(
          /^(@#[A-Za-z0-9_-]+(?:、@#[A-Za-z0-9_-]+)*)(中毒了|醉酒了|死亡了|复活了)$/,
        )
        if (effMatch) {
          const effVerb = effMatch[2]
          followUpKind =
            effVerb === '中毒了'
              ? 'target-poisoned'
              : effVerb === '醉酒了'
                ? 'target-drunk'
                : effVerb === '死亡了'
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
  if (rest === '没有选择任何玩家') {
    return makeBaseSnapshot({
      ...common,
      recordPicker: 'choose',
      pending: { pendingChooseOptionId: 'choose-no-one' },
    })
  }
  const chooseRoleMatch = rest.match(/^选择了(@[^#、，。（）]+)$/)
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
    /^提名了(@#[A-Za-z0-9_-]+|说书人)(?:（(-?\d+)票(?:，投票：(@#[A-Za-z0-9_-]+(?:、@#[A-Za-z0-9_-]+)*))?）)?$/,
  )
  if (nomMatch) {
    const rawTarget = nomMatch[1]!
    const isSt = rawTarget === '说书人'
    const targetId = !isSt ? rawTarget.slice(2) : undefined
    if (isSt || (targetId && validPlayerIds.has(targetId))) {
      const payloadVotes = Array.isArray(event.payload?.voteRecords)
        ? (event.payload.voteRecords as PhaseVoteRecord[])[0]
        : undefined
      const textVoters = nomMatch[3]
        ? parsePlayerTokenList(nomMatch[3], validPlayerIds) ?? []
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

      if (nomMatch[2] === undefined && !isSt) {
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
          nominateVoteCount: nomMatch[2] ?? String(payloadVotes?.votes ?? 0),
          nominateVoteCountManual: true,
          nominateVoterMode: voterMode,
          nominateVoterIds: voterIds,
        },
      })
    }
  }

  // 6. Direct learn
  if (rest.startsWith('得知了')) {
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
    /^(?:因(@#[A-Za-z0-9_-]+)的能力(?:而)?)?(死亡了|死于处决|复活了|不会死亡|被处决了|被处决，但(?:因(@#[A-Za-z0-9_-]+)的能力)?不会死亡)$/,
  )
  if (causeDiedExec) {
    const rawCause = causeDiedExec[1] ?? causeDiedExec[3]
    const causeId = rawCause ? rawCause.slice(2) : null
    const pendingCausePlayerId =
      causeId && validPlayerIds.has(causeId) ? causeId : null
    const phrase = causeDiedExec[2]!
    if (phrase === '被处决了') {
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
      phrase === '复活了'
        ? 'revive'
        : phrase.includes('不会死亡')
          ? 'no-death'
          : 'death'
    const optionId =
      phrase === '死亡了'
        ? 'died'
        : phrase === '死于处决'
          ? 'died-by-execution'
          : phrase === '复活了'
            ? 'revived'
            : phrase === '不会死亡'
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
    /^(?:因(@#[A-Za-z0-9_-]+)的能力而)?(中毒了|醉酒了|疯狂了|恢复健康了（不再中毒）|恢复清醒了（不再醉酒）|恢复正常了（不再疯狂）)$/,
  )
  if (statusMatch) {
    const causeId = statusMatch[1] ? statusMatch[1].slice(2) : null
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
    }
    return makeBaseSnapshot({
      ...common,
      recordPicker: 'status-anomaly',
      pending: {
        pendingCausePlayerId,
        pendingStatusOptionId: mapOption[statusMatch[2]!] ?? null,
      },
    })
  }

  const madRoleMatch = rest.match(
    /^(?:因(@#[A-Za-z0-9_-]+)的能力而)?疯狂了：自己是@(.+)$/,
  )
  if (madRoleMatch) {
    const causeId = madRoleMatch[1] ? madRoleMatch[1].slice(2) : null
    const role = findRoleByName(roles, madRoleMatch[2]!)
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
    /^(?:因(@#[A-Za-z0-9_-]+)的能力而)?疯狂了：(@#[A-Za-z0-9_-]+)是邪恶的$/,
  )
  if (madTargetMatch) {
    const causeId = madTargetMatch[1] ? madTargetMatch[1].slice(2) : null
    const targetId = madTargetMatch[2]!.slice(2)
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
  const claimMatch = rest.match(/^声称自己是(@[^#、。（）]+)$/)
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
    /^(?:因(@#[A-Za-z0-9_-]+)的能力)?现在是@([^#、。（）]+)$/,
  )
  if (roleChangeMatch) {
    const causeId = roleChangeMatch[1] ? roleChangeMatch[1].slice(2) : null
    const role = findRoleByName(roles, roleChangeMatch[2]!)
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
    /^(?:因(@#[A-Za-z0-9_-]+)的能力)?现在是(善良阵营|邪恶阵营)$/,
  )
  if (alignChangeMatch) {
    const causeId = alignChangeMatch[1] ? alignChangeMatch[1].slice(2) : null
    return makeBaseSnapshot({
      ...common,
      recordPicker: 'role-change-alignment',
      pending: {
        pendingCausePlayerId:
          causeId && validPlayerIds.has(causeId) ? causeId : null,
        pendingRoleChangeOptionId: 'alignment-only',
        pendingAlignmentOptionId:
          alignChangeMatch[2] === '邪恶阵营' ? 'evil' : 'good',
      },
    })
  }

  const gainMatch = rest.match(
    /^(?:因(@#[A-Za-z0-9_-]+)的能力)?获得了@([^#、。（）]+)的能力$/,
  )
  if (gainMatch) {
    const causeId = gainMatch[1] ? gainMatch[1].slice(2) : null
    const role = findRoleByName(roles, gainMatch[2]!)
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
    recordStepHistory: [],
    draftImages: images,
    uploadingImages: false,
    imageUploadError: null,
    editDirty: false,
  }
}

export type { GroupEntityId }
