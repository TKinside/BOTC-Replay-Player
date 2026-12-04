import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  EventImageAttachment,
  ManualPlayerStatusOverrides,
  Match,
  Phase,
  Player,
  RoleDef,
  StatusPatch,
  UpdateEventPatch,
} from '@/domain'
import { formatPhaseEnLabel, formatPhaseLabel } from '@/domain'
import {
  CustomTextActionRegistry,
  EventTypeRegistry,
} from '@/registries'
import {
  composeCustomTextLog,
  CUSTOM_ACTION_DEFAULT_COLOR,
  CUSTOM_ACTION_OPTION_ID,
  filterRolesForMention,
  normalizeCustomAlignmentLabel,
  normalizeTextColorHex,
  playerMentionToken,
  resolvePlayerMentionColor,
  TEXT_COLOR_PRESETS,
} from '@/lib/customTextCompose'
import {
  compressImageFileToAttachment,
  MAX_EVENT_IMAGES,
  readEventImages,
} from '@/lib/imageAttachments'
import {
  derivePlayerTimeline,
  previewCustomAlignmentColor,
} from '@/lib/playerTimeline'
import {
  customStatusKey,
  deriveLivePlayerStatuses,
} from '@/lib/playerStatusSync'
import {
  listCognitiveOverrideRoles,
  resolveSeatRoles,
} from '@/lib/cognitiveOverride'
import {
  evaluateAbilityCondition,
  findRecentExecutedPlayerId,
  inferAbilitySuggestionReport,
  type AbilityCondition,
  type AbilitySuggestion,
  type ChoosePlayerAndRoleFollowUp,
  type ChoosePlayersFollowUp,
  type ChooseRoleInPlayFollowUp,
} from '@/lib/abilitySuggestions'
import { FACTION_LABEL } from '../lib/factionColor'
import {
  composeFieldStatsReportOption,
  demonRefs,
  FIELD_STATS_REPORT_OPTIONS,
  minionRefs,
  outsiderRefs,
  townsfolkRefs,
  type FieldStatsReportOptionId,
} from '../lib/fieldStatsReport'
import {
  ANNOUNCE_WINNER_OPTIONS,
  composeAnnounceWinnerSnippet,
  composeGroupSubActionSnippet,
  formatGroupActorLabel,
  getGroupEntity,
  GLOBAL_RECORD_ACTIONS,
  GROUP_ENTITY_OPTIONS,
  GROUP_SUB_ACTIONS,
  groupEntitySelectValue,
  isFactionGroupId,
  isPlayerActorOrTargetId,
  resolveActorOrTargetMention,
  type AnnounceWinnerOption,
  type GlobalRecordActionDef,
  type GroupEntityId,
  type GroupSubAction,
} from '../lib/groupRecordActions'
import {
  ALIGNMENT_CHANGE_OPTIONS,
  appendRecordSnippet,
  CHOOSE_OPTIONS,
  composeChooseSnippet,
  composeClaimRoleSnippet,
  composeDeathReviveSnippet,
  composeGainAbilitySnippet,
  composeLearnSnippet,
  composeMadnessSnippet,
  composeNominateExecuteSnippet,
  composeRoleChangeSnippet,
  composeStatusAnomalySnippet,
  DEATH_REVIVE_CATEGORIES,
  DEATH_REVIVE_OPTIONS,
  formatRecordFinalText,
  isPlayerRecordActionId,
  LEARN_NUMBER_SUFFIX_PRESETS,
  LEARN_OPTIONS,
  MADNESS_OPTIONS,
  mergeRecordIcons,
  NOMINATE_EXECUTE_OPTIONS,
  PLAYER_RECORD_ACTIONS,
  PlayerActionIcon,
  ROLE_CHANGE_OPTIONS,
  STATUS_ANOMALY_GROUPS,
  type AlignmentChangeOption,
  type AlignmentChangeOptionId,
  type ChooseOption,
  type ChooseOptionId,
  type DeathReviveCategory,
  type DeathReviveCategoryId,
  type DeathReviveOption,
  type DeathReviveOptionId,
  type LearnOption,
  type LearnOptionId,
  type MadnessOption,
  type MadnessOptionId,
  type NominateExecuteOption,
  type NominateExecuteOptionId,
  type PlayerRecordAction,
  type PlayerRecordActionId,
  type RoleChangeOption,
  type RoleChangeOptionId,
  type StatusAnomalyOption,
  type StatusAnomalyOptionId,
} from '../lib/playerRecordActions'
import {
  popRecordFlowSnapshot,
  pushRecordFlowSnapshot,
  resolveEntryPlayerOnSeatClick,
  resolveRecordHomeTarget,
  resolveSelectedPhaseId,
  syncSelectedPhaseAfterListChange,
  type RecordFlowSnapshot,
  type RecordPicker,
  type RecordStepPendingState,
} from '../lib/recordFlowHistory'
import { EditEventModal } from './EditEventModal'
import { EventLogText } from './EventLogText'
import { TarotCornerBrackets } from './GrimoireOrnaments'
import { ImageAttachmentPicker } from './ImageAttachmentPicker'
import { RoleChip } from './RoleChip'
import { RoleIcon } from './RoleIcon'
import { RoleMentionInput } from './RoleMentionInput'
import { SeatingStatusPanel } from './SeatingStatusPanel'

type PickField = 'actor' | 'target'

type DragDropTarget = {
  phaseId: string
  index: number
}

interface EventLogPanelProps {
  match: Match
  onAdvancePhase: () => void
  onRemovePhase: (phaseId: string) => void
  onRemoveEvent: (eventId: string) => void
  onReorderEvent: (
    eventId: string,
    targetPhaseId: string,
    targetIndex: number,
  ) => void
  onUpdateEvent: (eventId: string, patch: UpdateEventPatch) => void
  onUpdateStatusOverrides?: (overrides: ManualPlayerStatusOverrides) => void
  onRecordEvent: (input: {
    typeId: string
    text?: string
    phaseId: string
    actorPlayerIds?: string[]
    targetPlayerIds?: string[]
    payload?: Record<string, unknown>
    images?: EventImageAttachment[]
    statusApply?: StatusPatch[]
  }) => void
}

type ComposerMode = 'record' | 'custom' | 'image'

type ComposerState = {
  phaseId: string
  mode: ComposerMode
  /**
   * When opened by clicking a specific player seat on the round table, anchors
   * single-player record mode so 「清空重选」 and 「继续追加」 stay on that player.
   */
  entryPlayerId?: string
  /** When set, locks 行动者 in custom mode to a fixed group/storyteller entity. */
  lockedActorGroupId?: GroupEntityId
  /** When set, locks 行动者 in custom mode to a fixed player seat. */
  lockedActorPlayerId?: string
  /** Return path when custom mode was opened from a group sub-menu. */
  returnToGroup?: {
    groupId: GroupEntityId
    parentActionId?: string
  }
  /** Return path when custom mode was opened from a single player's record menu. */
  returnToPlayerId?: string
  /** Preserves an in-progress record draft when jumping into custom mode and back. */
  returnRecordDraft?: {
    text: string
    draftIcons: PlayerRecordActionId[]
  }
}

const ROLE_FACTION_ORDER = [
  'townsfolk',
  'outsider',
  'minion',
  'demon',
  'traveler',
  'fabled',
  'loric',
  'unknown',
] as const

function groupScriptRoles(roles: readonly RoleDef[]): [string, RoleDef[]][] {
  const map = new Map<string, RoleDef[]>()
  for (const role of roles) {
    const list = map.get(role.faction) ?? []
    list.push(role)
    map.set(role.faction, list)
  }
  return ROLE_FACTION_ORDER.filter((f) => map.has(f)).map(
    (f) => [f, map.get(f)!] as [string, RoleDef[]],
  )
}

function playerLogLabel(match: Match, player: Player): string {
  const role = match.script.roles.find((r) => r.id === player.roleId)
  return role?.name ? `${player.name}（${role.name}）` : player.name
}

function readLogIcons(payload: Record<string, unknown> | undefined): string[] {
  const raw = payload?.logIcons
  if (!Array.isArray(raw)) return []
  return raw.filter(isPlayerRecordActionId)
}

function toneClass(tone: 'neutral' | 'good' | 'evil'): string {
  if (tone === 'good') return 'text-[var(--good)]'
  if (tone === 'evil') return 'text-[var(--evil)]'
  return 'text-[var(--ink)]'
}

function playerOptionLabel(match: Match, player: Player): string {
  const role = match.script.roles.find((r) => r.id === player.roleId)
  const seat = match.settings.showSeatNumbers
    ? `${player.seatIndex + 1}. `
    : ''
  return `${seat}${player.name} · ${role?.name ?? '未指派'}`
}

function PhaseIcon({ kind }: { kind: Phase['kind'] }) {
  if (kind === 'night') {
    return (
      <span aria-hidden className="text-lg leading-none text-[var(--ink-muted)]">
        ◐
      </span>
    )
  }
  if (kind === 'day') {
    return (
      <span aria-hidden className="text-lg leading-none text-[var(--ink-muted)]">
        ☀
      </span>
    )
  }
  return (
    <span aria-hidden className="text-lg leading-none text-[var(--ink-muted)]">
      ⇪
    </span>
  )
}

export function EventLogPanel({
  match,
  onAdvancePhase,
  onRemovePhase,
  onRemoveEvent,
  onReorderEvent,
  onUpdateEvent,
  onUpdateStatusOverrides,
  onRecordEvent,
}: EventLogPanelProps) {
  const [composer, setComposer] = useState<ComposerState | null>(null)
  const [editingEventId, setEditingEventId] = useState<string | null>(null)
  const [draggingEventId, setDraggingEventId] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<DragDropTarget | null>(null)
  const [pendingDeleteEventId, setPendingDeleteEventId] = useState<
    string | null
  >(null)
  /** Actor slots in custom text mode; default one empty「（无）」slot when opening custom. */
  const [actorIds, setActorIds] = useState<string[]>([''])
  const [actorSlotIndex, setActorSlotIndex] = useState(0)
  const [actionId, setActionId] = useState('')
  const [customActionText, setCustomActionText] = useState('')
  const [customActionColor, setCustomActionColor] = useState<string>(
    CUSTOM_ACTION_DEFAULT_COLOR,
  )
  /** Target actor/player/group slots; default one empty「（无）」slot when opening custom. */
  const [targetIds, setTargetIds] = useState<string[]>([''])
  const [targetSlotIndex, setTargetSlotIndex] = useState(0)
  const [text, setText] = useState('')
  const [pickField, setPickField] = useState<PickField>('actor')
  const [endWithPeriod, setEndWithPeriod] = useState(true)
  const [recordPicker, setRecordPicker] = useState<RecordPicker>('root')
  const [pendingPlayerId, setPendingPlayerId] = useState<string | null>(null)
  const [pendingGroupId, setPendingGroupId] = useState<GroupEntityId | null>(
    null,
  )
  const [pendingGroupParentActionId, setPendingGroupParentActionId] = useState<
    string | null
  >(null)
  const [pendingGroupActionId, setPendingGroupActionId] = useState<
    string | null
  >(null)
  const [pendingGroupTargetPlayerId, setPendingGroupTargetPlayerId] = useState<
    string | null
  >(null)
  const [pendingGroupRoleIds, setPendingGroupRoleIds] = useState<string[]>([])
  const [customWinnerText, setCustomWinnerText] = useState('')
  const [pendingNominateOptionId, setPendingNominateOptionId] =
    useState<NominateExecuteOptionId | null>(null)
  const [pendingNominateTargetId, setPendingNominateTargetId] = useState<
    string | null
  >(null)
  const [nominateVoteCount, setNominateVoteCount] = useState('0')
  const [recordNominateVoters, setRecordNominateVoters] = useState(false)
  const [nominateVoterIds, setNominateVoterIds] = useState<string[]>([])
  const [pendingChooseOptionId, setPendingChooseOptionId] =
    useState<ChooseOptionId | null>(null)
  const [choosePlayerIds, setChoosePlayerIds] = useState<string[]>([])
  const [chooseNoteText, setChooseNoteText] = useState('')
  const [customChooseText, setCustomChooseText] = useState('')
  const [chooseExpectedCount, setChooseExpectedCount] = useState<number | null>(
    null,
  )
  const [chooseFollowUp, setChooseFollowUp] =
    useState<ChoosePlayersFollowUp | null>(null)
  const [chooseSyncTargetEffect, setChooseSyncTargetEffect] = useState(true)
  const [chooseRoleGainAbility, setChooseRoleGainAbility] = useState(false)
  const [chooseRoleInPlayFollowUp, setChooseRoleInPlayFollowUp] =
    useState<ChooseRoleInPlayFollowUp | null>(null)
  const [chooseRoleCondition, setChooseRoleCondition] =
    useState<AbilityCondition | null>(null)
  const [choosePlayerRoleFollowUp, setChoosePlayerRoleFollowUp] =
    useState<ChoosePlayerAndRoleFollowUp | null>(null)
  const [choosePlayerRoleCondition, setChoosePlayerRoleCondition] =
    useState<AbilityCondition | null>(null)
  const [chooseRoleAutoCondition, setChooseRoleAutoCondition] = useState(true)
  const [chainOmitActor, setChainOmitActor] = useState(false)
  const [suggestedNumberSuffix, setSuggestedNumberSuffix] = useState<
    string | null
  >(null)
  const lastWizardFollowUpRef = useRef<{
    followUp: ChoosePlayersFollowUp
    expectedCount: number | null
  } | null>(null)
  const [pendingLearnOptionId, setPendingLearnOptionId] =
    useState<LearnOptionId | null>(null)
  const [learnNumberValue, setLearnNumberValue] = useState('0')
  const [learnNumberSuffix, setLearnNumberSuffix] = useState('')
  const [learnYesNoNote, setLearnYesNoNote] = useState('')
  const [learnPlayerIds, setLearnPlayerIds] = useState<string[]>([])
  const [learnRoleIds, setLearnRoleIds] = useState<string[]>([])
  const [learnNoteText, setLearnNoteText] = useState('')
  const [learnAlignmentTargetId, setLearnAlignmentTargetId] = useState('')
  const [customLearnText, setCustomLearnText] = useState('')
  const [pendingStatusOptionId, setPendingStatusOptionId] =
    useState<StatusAnomalyOptionId | null>(null)
  const [customStatusText, setCustomStatusText] = useState('')
  const [pendingDeathReviveCategoryId, setPendingDeathReviveCategoryId] =
    useState<DeathReviveCategoryId | null>(null)
  const [pendingDeathReviveOptionId, setPendingDeathReviveOptionId] =
    useState<DeathReviveOptionId | null>(null)
  const [pendingRoleChangeOptionId, setPendingRoleChangeOptionId] =
    useState<RoleChangeOptionId | null>(null)
  const [pendingRoleChangeRoleId, setPendingRoleChangeRoleId] = useState<
    string | null
  >(null)
  const [pendingRoleChangeOverrideEnabled, setPendingRoleChangeOverrideEnabled] =
    useState(false)
  const [pendingRoleChangeOverrideRoleId, setPendingRoleChangeOverrideRoleId] =
    useState<string | null>(null)
  const [roleChangeQuery, setRoleChangeQuery] = useState('')
  const [pendingAlignmentOptionId, setPendingAlignmentOptionId] =
    useState<AlignmentChangeOptionId | null>(null)
  const [customAlignmentText, setCustomAlignmentText] = useState('')
  const [customClaimText, setCustomClaimText] = useState('')
  const [customAbilityText, setCustomAbilityText] = useState('')
  const [pendingMadOptionId, setPendingMadOptionId] =
    useState<MadnessOptionId | null>(null)
  const [customMadText, setCustomMadText] = useState('')
  const [editingRawText, setEditingRawText] = useState(false)
  const [draftIcons, setDraftIcons] = useState<PlayerRecordActionId[]>([])
  const [draftStatusPatches, setDraftStatusPatches] = useState<StatusPatch[]>(
    [],
  )
  const [recordStepHistory, setRecordStepHistory] = useState<
    RecordFlowSnapshot[]
  >([])
  const [draftImages, setDraftImages] = useState<EventImageAttachment[]>([])
  const [uploadingImages, setUploadingImages] = useState(false)
  const [imageUploadError, setImageUploadError] = useState<string | null>(null)
  const [lightboxImage, setLightboxImage] =
    useState<EventImageAttachment | null>(null)

  const eventsByPhase = useMemo(() => {
    return match.phases.map((phase) => ({
      phase,
      events: match.events.filter((e) => e.phaseId === phase.id),
    }))
  }, [match])

  const [selectedPhaseId, setSelectedPhaseId] = useState<string | null>(
    () => match.phases[match.phases.length - 1]?.id ?? null,
  )
  const prevPhaseIdsRef = useRef<string[]>(match.phases.map((p) => p.id))

  useEffect(() => {
    const nextIds = match.phases.map((p) => p.id)
    const prevIds = prevPhaseIdsRef.current
    prevPhaseIdsRef.current = nextIds
    setSelectedPhaseId((cur) =>
      syncSelectedPhaseAfterListChange({
        currentSelectedPhaseId: cur,
        prevPhaseIds: prevIds,
        nextPhaseIds: nextIds,
      }),
    )
  }, [match.phases])

  const lastPhaseId = match.phases[match.phases.length - 1]?.id
  const canDeleteLast = match.phases.length > 1

  const effectiveSelectedPhaseId = resolveSelectedPhaseId(
    selectedPhaseId,
    match.phases,
  )
  const selectedPhase = effectiveSelectedPhaseId
    ? match.phases.find((p) => p.id === effectiveSelectedPhaseId)
    : undefined

  const activePhase = composer
    ? match.phases.find((p) => p.id === composer.phaseId)
    : undefined

  const isActorLocked = Boolean(
    composer?.lockedActorGroupId || composer?.lockedActorPlayerId,
  )

  const selectedActorId =
    actorIds[actorSlotIndex] !== undefined ? actorIds[actorSlotIndex] : ''
  const selectedTargetId =
    targetIds[targetSlotIndex] !== undefined
      ? targetIds[targetSlotIndex]
      : ''
  const selectedPlayerId = composer?.lockedActorPlayerId
    ? composer.lockedActorPlayerId
    : pickField === 'actor' && !isActorLocked
      ? isPlayerActorOrTargetId(selectedActorId)
        ? selectedActorId
        : undefined
      : isPlayerActorOrTargetId(selectedTargetId)
        ? selectedTargetId
        : undefined

  const pendingDeleteEvent = pendingDeleteEventId
    ? match.events.find((e) => e.id === pendingDeleteEventId)
    : undefined

  const editingEvent = editingEventId
    ? match.events.find((e) => e.id === editingEventId)
    : undefined

  const timeline = useMemo(() => derivePlayerTimeline(match), [match])
  const liveStatusSync = useMemo(
    () => deriveLivePlayerStatuses(match, timeline),
    [match, timeline],
  )

  const activePhasePlayers = useMemo(() => {
    if (!composer) return timeline.latestPlayers
    return (
      timeline.playersAfterPhase.get(composer.phaseId) ?? timeline.latestPlayers
    )
  }, [composer, timeline])

  const sortedPlayers = useMemo(
    () => activePhasePlayers.slice().sort((a, b) => a.seatIndex - b.seatIndex),
    [activePhasePlayers],
  )

  const cognitiveOverrideRoles = useMemo(
    () => listCognitiveOverrideRoles(match.script.roles),
    [match.script.roles],
  )

  const groupedScriptRoles = useMemo(
    () =>
      groupScriptRoles(
        filterRolesForMention(match.script.roles, roleChangeQuery),
      ),
    [match.script.roles, roleChangeQuery],
  )

  const customTextActions = useMemo(
    () => CustomTextActionRegistry.list(),
    [],
  )

  const memberTokensForGroup = useCallback(
    (groupId: GroupEntityId): string[] => {
      switch (groupId) {
        case 'townsfolk':
          return townsfolkRefs(match, activePhasePlayers)
        case 'minions':
          return minionRefs(match, activePhasePlayers)
        case 'outsiders':
          return outsiderRefs(match, activePhasePlayers)
        case 'demons':
          return demonRefs(match, activePhasePlayers)
        default:
          return []
      }
    },
    [match, activePhasePlayers],
  )

  const isPlayerLockedCustom = Boolean(
    composer?.mode === 'custom' && composer.lockedActorPlayerId,
  )

  const customActorMentions = useMemo(() => {
    if (composer?.lockedActorGroupId) {
      return [
        formatGroupActorLabel(
          composer.lockedActorGroupId,
          memberTokensForGroup(composer.lockedActorGroupId),
        ),
      ]
    }
    if (composer?.lockedActorPlayerId) {
      return [playerMentionToken(composer.lockedActorPlayerId)]
    }
    return actorIds.map(resolveActorOrTargetMention)
  }, [composer, actorIds, memberTokensForGroup])

  const composedCustomPreview = useMemo(() => {
    if (composer?.mode !== 'custom') return ''
    if (composer.lockedActorPlayerId) {
      const trimmedBody = text.trim()
      if (!trimmedBody) return ''
      const snippet = composeCustomTextLog({
        actorNames: [playerMentionToken(composer.lockedActorPlayerId)],
        text: trimmedBody,
      })
      return composer.returnRecordDraft?.text.trim()
        ? appendRecordSnippet(composer.returnRecordDraft.text, snippet)
        : snippet
    }
    return composeCustomTextLog({
      actorNames: customActorMentions,
      actionId,
      customActionText,
      customActionColor,
      targetNames: targetIds.map(resolveActorOrTargetMention),
      text,
    })
  }, [
    composer,
    customActorMentions,
    actionId,
    customActionText,
    customActionColor,
    targetIds,
    text,
  ])

  const finalCustomPreview = useMemo(
    () => formatRecordFinalText(composedCustomPreview, endWithPeriod),
    [composedCustomPreview, endWithPeriod],
  )

  useEffect(() => {
    if (!composer && !pendingDeleteEventId && !lightboxImage) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (lightboxImage) {
        setLightboxImage(null)
        return
      }
      if (pendingDeleteEventId) {
        setPendingDeleteEventId(null)
        return
      }
      setComposer(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [composer, pendingDeleteEventId, lightboxImage])

  function clearAbilitySuggestionChain() {
    setChooseExpectedCount(null)
    setChooseFollowUp(null)
    setChooseSyncTargetEffect(true)
    setChooseRoleGainAbility(false)
    setChooseRoleInPlayFollowUp(null)
    setChooseRoleCondition(null)
    setChoosePlayerRoleFollowUp(null)
    setChoosePlayerRoleCondition(null)
    setChooseRoleAutoCondition(true)
    setChainOmitActor(false)
    setSuggestedNumberSuffix(null)
    lastWizardFollowUpRef.current = null
  }

  function clearPendingSteps() {
    clearAbilitySuggestionChain()
    setPendingPlayerId(null)
    setPendingGroupId(null)
    setPendingGroupParentActionId(null)
    setPendingGroupActionId(null)
    setPendingGroupTargetPlayerId(null)
    setPendingGroupRoleIds([])
    setCustomWinnerText('')
    setPendingNominateOptionId(null)
    setPendingNominateTargetId(null)
    setNominateVoteCount('0')
    setRecordNominateVoters(false)
    setNominateVoterIds([])
    setPendingChooseOptionId(null)
    setChoosePlayerIds([])
    setChooseNoteText('')
    setCustomChooseText('')
    setPendingLearnOptionId(null)
    setLearnNumberValue('0')
    setLearnNumberSuffix('')
    setLearnYesNoNote('')
    setLearnPlayerIds([])
    setLearnRoleIds([])
    setLearnNoteText('')
    setLearnAlignmentTargetId('')
    setCustomLearnText('')
    setPendingStatusOptionId(null)
    setCustomStatusText('')
    setPendingDeathReviveCategoryId(null)
    setPendingDeathReviveOptionId(null)
    setPendingRoleChangeOptionId(null)
    setPendingRoleChangeRoleId(null)
    setPendingRoleChangeOverrideEnabled(false)
    setPendingRoleChangeOverrideRoleId(null)
    setRoleChangeQuery('')
    setPendingAlignmentOptionId(null)
    setCustomAlignmentText('')
    setCustomClaimText('')
    setCustomAbilityText('')
    setPendingMadOptionId(null)
    setCustomMadText('')
  }

  function capturePendingState(): RecordStepPendingState {
    return {
      pendingPlayerId,
      pendingGroupId,
      pendingGroupParentActionId,
      pendingGroupActionId,
      pendingGroupTargetPlayerId,
      pendingGroupRoleIds: [...pendingGroupRoleIds],
      customWinnerText,
      pendingNominateOptionId,
      pendingNominateTargetId,
      nominateVoteCount,
      recordNominateVoters,
      nominateVoterIds: [...nominateVoterIds],
      pendingChooseOptionId,
      choosePlayerIds: [...choosePlayerIds],
      chooseNoteText,
      customChooseText,
      pendingLearnOptionId,
      learnNumberValue,
      learnNumberSuffix,
      learnYesNoNote,
      learnPlayerIds: [...learnPlayerIds],
      learnRoleIds: [...learnRoleIds],
      learnNoteText,
      learnAlignmentTargetId,
      customLearnText,
      pendingStatusOptionId,
      customStatusText,
      pendingDeathReviveCategoryId,
      pendingDeathReviveOptionId,
      pendingRoleChangeOptionId,
      pendingRoleChangeRoleId,
      pendingRoleChangeOverrideEnabled,
      pendingRoleChangeOverrideRoleId,
      roleChangeQuery,
      pendingAlignmentOptionId,
      customAlignmentText,
      customClaimText,
      customAbilityText,
      pendingMadOptionId,
      customMadText,
    }
  }

  function restorePendingState(pending: RecordStepPendingState) {
    setPendingPlayerId(pending.pendingPlayerId)
    setPendingGroupId(pending.pendingGroupId)
    setPendingGroupParentActionId(pending.pendingGroupParentActionId)
    setPendingGroupActionId(pending.pendingGroupActionId)
    setPendingGroupTargetPlayerId(pending.pendingGroupTargetPlayerId)
    setPendingGroupRoleIds([...pending.pendingGroupRoleIds])
    setCustomWinnerText(pending.customWinnerText)
    setPendingNominateOptionId(pending.pendingNominateOptionId)
    setPendingNominateTargetId(pending.pendingNominateTargetId)
    setNominateVoteCount(pending.nominateVoteCount)
    setRecordNominateVoters(pending.recordNominateVoters)
    setNominateVoterIds([...pending.nominateVoterIds])
    setPendingChooseOptionId(pending.pendingChooseOptionId)
    setChoosePlayerIds([...pending.choosePlayerIds])
    setChooseNoteText(pending.chooseNoteText)
    setCustomChooseText(pending.customChooseText)
    setPendingLearnOptionId(pending.pendingLearnOptionId)
    setLearnNumberValue(pending.learnNumberValue)
    setLearnNumberSuffix(pending.learnNumberSuffix)
    setLearnYesNoNote(pending.learnYesNoNote)
    setLearnPlayerIds([...pending.learnPlayerIds])
    setLearnRoleIds([...pending.learnRoleIds])
    setLearnNoteText(pending.learnNoteText)
    setLearnAlignmentTargetId(pending.learnAlignmentTargetId)
    setCustomLearnText(pending.customLearnText)
    setPendingStatusOptionId(pending.pendingStatusOptionId)
    setCustomStatusText(pending.customStatusText)
    setPendingDeathReviveCategoryId(pending.pendingDeathReviveCategoryId)
    setPendingDeathReviveOptionId(pending.pendingDeathReviveOptionId)
    setPendingRoleChangeOptionId(pending.pendingRoleChangeOptionId)
    setPendingRoleChangeRoleId(pending.pendingRoleChangeRoleId)
    setPendingRoleChangeOverrideEnabled(pending.pendingRoleChangeOverrideEnabled)
    setPendingRoleChangeOverrideRoleId(pending.pendingRoleChangeOverrideRoleId)
    setRoleChangeQuery(pending.roleChangeQuery)
    setPendingAlignmentOptionId(pending.pendingAlignmentOptionId)
    setCustomAlignmentText(pending.customAlignmentText)
    setCustomClaimText(pending.customClaimText)
    setCustomAbilityText(pending.customAbilityText)
    setPendingMadOptionId(pending.pendingMadOptionId)
    setCustomMadText(pending.customMadText)
  }

  function pushCurrentStepToHistory() {
    setRecordStepHistory((prev) =>
      pushRecordFlowSnapshot(prev, {
        prevText: text,
        prevDraftIcons: draftIcons,
        picker: recordPicker,
        pending: capturePendingState(),
      }),
    )
  }

  function undoLastRecordStep() {
    const popped = popRecordFlowSnapshot(recordStepHistory)
    if (!popped) return
    const savedWizard =
      popped.snapshot.picker === 'choose-players'
        ? lastWizardFollowUpRef.current
        : null
    clearAbilitySuggestionChain()
    if (savedWizard) {
      setChooseFollowUp(savedWizard.followUp)
      setChooseExpectedCount(savedWizard.expectedCount)
    }
    setRecordStepHistory(popped.rest)
    setText(popped.snapshot.prevText)
    setDraftIcons(popped.snapshot.prevDraftIcons)
    setEditingRawText(false)
    restorePendingState(popped.snapshot.pending)
    if (popped.snapshot.pending.pendingPlayerId) {
      setTargetIds([popped.snapshot.pending.pendingPlayerId])
      setTargetSlotIndex(0)
    }
    setRecordPicker(popped.snapshot.picker)
  }

  function goToRecordHome(clearDraft: boolean) {
    if (clearDraft) {
      setText('')
      setDraftIcons([])
      setDraftImages([])
      setImageUploadError(null)
      setUploadingImages(false)
      setRecordStepHistory([])
    }
    setEditingRawText(false)
    clearPendingSteps()
    const target = resolveRecordHomeTarget(
      composer?.entryPlayerId,
      activePhasePlayers.map((p) => p.id),
    )
    if (target.picker === 'player' && target.playerId) {
      setPendingPlayerId(target.playerId)
      setTargetIds([target.playerId])
      setTargetSlotIndex(0)
      setRecordPicker('player')
      return
    }
    setRecordPicker('root')
  }

  function resetRecordComposer() {
    setText('')
    setDraftIcons([])
    setDraftStatusPatches([])
    setDraftImages([])
    setImageUploadError(null)
    setUploadingImages(false)
    setEditingRawText(false)
    setRecordStepHistory([])
    clearPendingSteps()
    setRecordPicker('root')
  }

  function openComposer(phaseId: string, mode: ComposerMode) {
    setSelectedPhaseId(phaseId)
    setComposer({ phaseId, mode })
    setActorIds([''])
    setActorSlotIndex(0)
    setActionId('')
    setCustomActionText('')
    setCustomActionColor(CUSTOM_ACTION_DEFAULT_COLOR)
    setTargetIds([''])
    setTargetSlotIndex(0)
    setPickField(mode === 'custom' ? 'actor' : 'target')
    setEndWithPeriod(true)
    resetRecordComposer()
  }

  async function handleSelectDraftImages(files: FileList | null) {
    if (!files || files.length === 0) return
    const remaining = Math.max(0, MAX_EVENT_IMAGES - draftImages.length)
    if (remaining <= 0) {
      setImageUploadError(`单条记录最多可附 ${MAX_EVENT_IMAGES} 张图片`)
      return
    }
    const picked = Array.from(files).slice(0, remaining)
    const truncated = files.length > remaining
    setUploadingImages(true)
    setImageUploadError(null)
    const added: EventImageAttachment[] = []
    const errors: string[] = []
    for (const file of picked) {
      try {
        added.push(await compressImageFileToAttachment(file))
      } catch (err) {
        errors.push(err instanceof Error ? err.message : '图片读取失败')
      }
    }
    if (added.length > 0) {
      setDraftImages((prev) => [...prev, ...added].slice(0, MAX_EVENT_IMAGES))
    }
    if (errors.length > 0) {
      setImageUploadError(errors[0])
    } else if (truncated) {
      setImageUploadError(`超出上限，已保留前 ${MAX_EVENT_IMAGES} 张图片`)
    }
    setUploadingImages(false)
  }

  function removeDraftImage(id: string) {
    setDraftImages((prev) => prev.filter((img) => img.id !== id))
    setImageUploadError(null)
  }

  function setActorAt(index: number, nextActorId: string) {
    setActorIds((prev) => {
      const next = prev.slice()
      if (index < 0 || index >= next.length) return prev
      next[index] = nextActorId
      return next
    })
    setActorSlotIndex(index)
    setPickField('actor')
  }

  function addActorSlot() {
    setActorIds((prev) => {
      const next = [...prev, '']
      setActorSlotIndex(next.length - 1)
      return next
    })
    setPickField('actor')
  }

  function removeActorSlot(index: number) {
    setActorIds((prev) => {
      if (prev.length === 0) return prev
      const next = prev.filter((_, i) => i !== index)
      setActorSlotIndex((cur) => {
        if (next.length === 0) return 0
        if (cur > index) return Math.min(cur - 1, next.length - 1)
        if (cur >= next.length) return next.length - 1
        return cur
      })
      return next
    })
  }

  function setTargetAt(index: number, playerId: string) {
    setTargetIds((prev) => {
      const next = prev.slice()
      if (index < 0 || index >= next.length) return prev
      next[index] = playerId
      return next
    })
    setTargetSlotIndex(index)
    setPickField('target')
  }

  function addTargetSlot() {
    setTargetIds((prev) => {
      const next = [...prev, '']
      setTargetSlotIndex(next.length - 1)
      return next
    })
    setPickField('target')
  }

  function removeTargetSlot(index: number) {
    setTargetIds((prev) => {
      if (prev.length === 0) return prev
      const next = prev.filter((_, i) => i !== index)
      setTargetSlotIndex((cur) => {
        if (next.length === 0) return 0
        if (cur > index) return Math.min(cur - 1, next.length - 1)
        if (cur >= next.length) return next.length - 1
        return cur
      })
      return next
    })
  }

  function insertIntoDraft(snippet: string) {
    setText((prev) => appendRecordSnippet(prev, snippet))
  }

  function enterReadyState(openEditor = false) {
    clearPendingSteps()
    setEditingRawText(openEditor)
    setRecordPicker('ready')
  }

  function commitRecordEvent(
    draftText: string,
    icons: readonly PlayerRecordActionId[],
    extraStatusPatches?: readonly StatusPatch[],
  ) {
    if (!composer) return
    const finalText = formatRecordFinalText(draftText, endWithPeriod)
    if (!finalText && draftImages.length === 0) return
    const filledActors = actorIds.filter(isPlayerActorOrTargetId)
    const filledTargets = targetIds.filter((id) => id.length > 0)
    const statusApply = [
      ...draftStatusPatches,
      ...(extraStatusPatches ?? []),
    ]
    onRecordEvent({
      phaseId: composer.phaseId,
      typeId: 'announce',
      text: finalText,
      actorPlayerIds: filledActors.length > 0 ? filledActors : undefined,
      targetPlayerIds: filledTargets.length > 0 ? filledTargets : undefined,
      payload: icons.length > 0 ? { logIcons: [...icons] } : undefined,
      images: draftImages.length > 0 ? draftImages : undefined,
      statusApply: statusApply.length > 0 ? statusApply : undefined,
    })
    resetRecordComposer()
    setComposer(null)
  }

  function openGroupPicker(groupId: GroupEntityId) {
    clearPendingSteps()
    setPendingGroupId(groupId)
    setEditingRawText(false)
    setRecordPicker('group-menu')
  }

  function openPlayerActionPicker(player: Player) {
    clearPendingSteps()
    setPendingPlayerId(player.id)
    setTargetIds([player.id])
    setTargetSlotIndex(0)
    setEditingRawText(false)
    setRecordPicker('player')
  }

  function pickGroupSubAction(action: GroupSubAction) {
    if (!pendingGroupId || !composer) {
      setRecordPicker('root')
      return
    }
    switch (action.kind) {
      case 'sub-menu':
        setPendingGroupParentActionId(action.id)
        setPendingGroupActionId(null)
        setRecordPicker('group-submenu')
        return
      case 'instant':
        finishRecordAction(
          composeGroupSubActionSnippet({
            groupId: pendingGroupId,
            actionId: action.id,
            actorMemberTokens: memberTokensForGroup(pendingGroupId),
          }),
        )
        return
      case 'instant-minions':
        finishRecordAction(
          composeGroupSubActionSnippet({
            groupId: pendingGroupId,
            actionId: action.id,
            minionTokens: minionRefs(match, activePhasePlayers),
            actorMemberTokens: memberTokensForGroup(pendingGroupId),
          }),
        )
        return
      case 'pick-player':
      case 'pick-player-then-role':
        setPendingGroupActionId(action.id)
        setPendingGroupTargetPlayerId(null)
        setRecordPicker('group-player-target')
        return
      case 'pick-role':
        setPendingGroupActionId(action.id)
        setRoleChangeQuery('')
        setRecordPicker('group-role-picker')
        return
      case 'pick-multi-roles':
        setPendingGroupActionId(action.id)
        setPendingGroupRoleIds([])
        setRoleChangeQuery('')
        setRecordPicker('group-multi-role-picker')
        return
      case 'custom-composer': {
        const groupId = pendingGroupId
        const parentActionId = pendingGroupParentActionId ?? undefined
        const savedDraft = { text, draftIcons: [...draftIcons] }
        setActorIds([groupEntitySelectValue(groupId)])
        setActorSlotIndex(0)
        setActionId(action.defaultActionId ?? '')
        setCustomActionText('')
        setCustomActionColor(CUSTOM_ACTION_DEFAULT_COLOR)
        setTargetIds([''])
        setTargetSlotIndex(0)
        setPickField('target')
        setText('')
        setComposer({
          phaseId: composer.phaseId,
          mode: 'custom',
          entryPlayerId: composer.entryPlayerId,
          lockedActorGroupId: groupId,
          returnToGroup: { groupId, parentActionId },
          returnRecordDraft: savedDraft,
        })
        return
      }
    }
  }

  function findActiveGroupSubAction(): GroupSubAction | undefined {
    if (!pendingGroupId || !pendingGroupActionId) return undefined
    const list = GROUP_SUB_ACTIONS[pendingGroupId] ?? []
    for (const item of list) {
      if (item.id === pendingGroupActionId) return item
      const child = item.children?.find((c) => c.id === pendingGroupActionId)
      if (child) return child
    }
    return undefined
  }

  function pickGroupTargetPlayer(player: Player) {
    const action = findActiveGroupSubAction()
    if (!pendingGroupId || !action) {
      setRecordPicker('group-menu')
      return
    }
    if (action.kind === 'pick-player-then-role') {
      setPendingGroupTargetPlayerId(player.id)
      setRoleChangeQuery('')
      setRecordPicker('group-role-picker')
      return
    }
    finishRecordAction(
      composeGroupSubActionSnippet({
        groupId: pendingGroupId,
        actionId: action.id,
        playerToken: playerMentionToken(player.id),
        actorMemberTokens: memberTokensForGroup(pendingGroupId),
      }),
    )
  }

  function pickGroupRole(role: RoleDef) {
    const action = findActiveGroupSubAction()
    if (!pendingGroupId || !action) {
      setRecordPicker('group-menu')
      return
    }
    finishRecordAction(
      composeGroupSubActionSnippet({
        groupId: pendingGroupId,
        actionId: action.id,
        playerToken: pendingGroupTargetPlayerId
          ? playerMentionToken(pendingGroupTargetPlayerId)
          : undefined,
        roleMention: `@${role.name}`,
        actorMemberTokens: memberTokensForGroup(pendingGroupId),
      }),
    )
  }

  function toggleGroupMultiRole(roleId: string, maxRoles: number) {
    setPendingGroupRoleIds((prev) => {
      if (prev.includes(roleId)) {
        return prev.filter((id) => id !== roleId)
      }
      if (prev.length >= maxRoles) return prev
      return [...prev, roleId]
    })
  }

  function confirmGroupMultiRoles(commitDirectly = true) {
    const action = findActiveGroupSubAction()
    if (!pendingGroupId || !action || pendingGroupRoleIds.length === 0) return
    const mentions = pendingGroupRoleIds
      .map((id) => match.script.roles.find((r) => r.id === id))
      .filter((r): r is RoleDef => Boolean(r))
      .map((r) => `@${r.name}`)
    const snippet = composeGroupSubActionSnippet({
      groupId: pendingGroupId,
      actionId: action.id,
      roleMentions: mentions,
      actorMemberTokens: memberTokensForGroup(pendingGroupId),
    })
    if (commitDirectly) {
      commitRecordEvent(appendRecordSnippet(text, snippet), draftIcons)
      return
    }
    finishRecordAction(snippet)
  }

  function pickGlobalAction(action: GlobalRecordActionDef) {
    switch (action.id) {
      case 'announce-winner':
        clearPendingSteps()
        setRecordPicker('global-announce-winner')
        return
      case 'field-stats-report':
        clearPendingSteps()
        setRecordPicker('global-field-stats')
        return
      case 'global-announcement':
        pushCurrentStepToHistory()
        enterReadyState(true)
        return
    }
  }

  function pickFieldStatsReportOption(optionId: FieldStatsReportOptionId) {
    if (!composer) return
    finishRecordAction(
      composeFieldStatsReportOption(
        optionId,
        match,
        composer.phaseId,
        activePhasePlayers,
      ),
      undefined,
      false,
    )
  }

  function pickAnnounceWinnerOption(opt: AnnounceWinnerOption) {
    if (opt.needsCustomText) {
      setCustomWinnerText('')
      setRecordPicker('global-announce-winner-custom')
      return
    }
    finishRecordAction(composeAnnounceWinnerSnippet({ optionId: opt.id }))
  }

  function confirmCustomWinner(commitDirectly = true) {
    const trimmed = customWinnerText.trim()
    if (!trimmed) return
    const snippet = composeAnnounceWinnerSnippet({
      optionId: 'custom-wins',
      customAlignment: trimmed,
    })
    if (commitDirectly) {
      commitRecordEvent(appendRecordSnippet(text, snippet), draftIcons)
      return
    }
    finishRecordAction(snippet)
  }

  function finishRecordAction(
    snippet: string,
    icon?: PlayerRecordActionId | readonly PlayerRecordActionId[],
    openEditor = false,
    statusPatches?: readonly StatusPatch[],
  ) {
    pushCurrentStepToHistory()
    insertIntoDraft(snippet)
    if (icon) {
      const iconList = Array.isArray(icon) ? icon : [icon]
      setDraftIcons((prev) => iconList.reduce(mergeRecordIcons, prev))
    }
    if (statusPatches && statusPatches.length > 0) {
      setDraftStatusPatches((prev) => [...prev, ...statusPatches])
    }
    clearAbilitySuggestionChain()
    enterReadyState(openEditor)
  }

  function applyAbilitySuggestion(suggestion: AbilitySuggestion) {
    const player = pendingPlayerId
      ? match.players.find((p) => p.id === pendingPlayerId)
      : undefined
    if (!player) {
      setRecordPicker('root')
      setPendingPlayerId(null)
      return
    }
    clearAbilitySuggestionChain()
    setRoleChangeQuery('')
    const actorToken = playerMentionToken(player.id)
    const { action } = suggestion
    switch (action.kind) {
      case 'instant-snippet':
        finishRecordAction(action.buildSnippet(actorToken), suggestion.icon)
        return
      case 'choose-players':
        setPendingChooseOptionId('choose-players')
        setChoosePlayerIds([])
        setChooseNoteText(action.defaultNote ?? '')
        setChooseExpectedCount(action.expectedCount ?? null)
        setChooseFollowUp(action.followUp ?? null)
        setChooseSyncTargetEffect(!action.followUp?.condition)
        setRecordPicker('choose-players')
        return
      case 'choose-role':
        setPendingChooseOptionId('choose-role')
        setChooseRoleGainAbility(Boolean(action.gainAbilityAfter))
        setChooseRoleInPlayFollowUp(action.inPlayFollowUp ?? null)
        setChooseRoleCondition(action.condition ?? null)
        setChooseRoleAutoCondition(true)
        setRecordPicker('choose-role')
        return
      case 'choose-player-and-role':
        setPendingChooseOptionId('choose-player-and-role')
        setChoosePlayerIds([])
        setChoosePlayerRoleFollowUp(action.followUp ?? null)
        setChoosePlayerRoleCondition(action.condition ?? null)
        setChooseRoleAutoCondition(true)
        setRecordPicker('choose-player-role-target')
        return
      case 'learn-number':
        setPendingLearnOptionId('learn-number')
        setLearnNumberValue('0')
        setLearnNumberSuffix('')
        setSuggestedNumberSuffix(action.suggestedSuffix ?? null)
        setRecordPicker('learn-number')
        return
      case 'learn-yes-no':
        setPendingLearnOptionId('learn-yes-no')
        setLearnYesNoNote(action.defaultNote ?? '')
        setRecordPicker('learn-yes-no')
        return
      case 'learn-two-players-role':
        setPendingLearnOptionId('learn-two-players-role')
        setLearnPlayerIds([])
        setRecordPicker('learn-two-players-targets')
        return
      case 'learn-player-is-role':
        setPendingLearnOptionId('learn-player-is-role')
        if (action.prefillTargetPlayerId) {
          setLearnPlayerIds([action.prefillTargetPlayerId])
          setRecordPicker('learn-player-is-role-role')
        } else {
          setLearnPlayerIds([])
          setRecordPicker('learn-player-is-role-target')
        }
        return
      case 'learn-players':
        setPendingLearnOptionId('learn-players')
        setLearnPlayerIds([])
        setLearnNoteText(action.defaultNote ?? '')
        setRecordPicker('learn-players')
        return
      case 'learn-roles':
        setPendingLearnOptionId('learn-roles')
        setLearnRoleIds([])
        setLearnNoteText(action.defaultNote ?? '')
        setRecordPicker('learn-roles')
        return
      case 'learn-alignment':
        setPendingLearnOptionId('learn-alignment')
        setLearnAlignmentTargetId('')
        setRecordPicker('learn-alignment')
        return
      case 'mad':
        setPendingMadOptionId(null)
        setCustomMadText('')
        setRecordPicker('mad')
        return
      case 'role-change':
        setPendingRoleChangeOptionId(null)
        setPendingRoleChangeRoleId(null)
        setPendingRoleChangeOverrideEnabled(false)
        setPendingRoleChangeOverrideRoleId(null)
        setPendingAlignmentOptionId(null)
        setCustomAlignmentText('')
        setRecordPicker('role-change')
        return
      case 'gain-ability':
        setCustomAbilityText('')
        setRecordPicker('gain-ability-picker')
        return
    }
  }

  function pickPlayerAction(opt: PlayerRecordAction) {
    clearAbilitySuggestionChain()
    const player = pendingPlayerId
      ? match.players.find((p) => p.id === pendingPlayerId)
      : undefined
    if (!player) {
      setRecordPicker('root')
      setPendingPlayerId(null)
      return
    }
    // Prefer @#playerId so draft/log preview can render icon + name(role)
    // even when nicknames are short digits like「1」/「222」.
    const who = playerMentionToken(player.id)
    if (opt.id === 'choose') {
      setPendingChooseOptionId(null)
      setChoosePlayerIds([])
      setChooseNoteText('')
      setCustomChooseText('')
      setRoleChangeQuery('')
      setRecordPicker('choose')
      return
    }
    if (opt.id === 'learn') {
      setPendingLearnOptionId(null)
      setLearnNumberValue('0')
      setLearnNumberSuffix('')
      setLearnYesNoNote('')
      setLearnPlayerIds([])
      setLearnRoleIds([])
      setLearnNoteText('')
      setLearnAlignmentTargetId('')
      setCustomLearnText('')
      setRoleChangeQuery('')
      setRecordPicker('learn')
      return
    }
    if (opt.id === 'nominate-execute') {
      setPendingNominateOptionId(null)
      setPendingNominateTargetId(null)
      setNominateVoteCount('0')
      setRecordNominateVoters(false)
      setNominateVoterIds([])
      setRecordPicker('nominate-execute')
      return
    }
    if (opt.id === 'poison-drunk') {
      setPendingStatusOptionId(null)
      setCustomStatusText('')
      setRecordPicker('status-anomaly')
      return
    }
    if (opt.id === 'death-revive') {
      setPendingDeathReviveCategoryId(null)
      setPendingDeathReviveOptionId(null)
      setRecordPicker('death-revive')
      return
    }
    if (opt.id === 'role-change') {
      setPendingRoleChangeOptionId(null)
      setPendingRoleChangeRoleId(null)
      setPendingRoleChangeOverrideEnabled(false)
      setPendingRoleChangeOverrideRoleId(null)
      setRoleChangeQuery('')
      setPendingAlignmentOptionId(null)
      setCustomAlignmentText('')
      setRecordPicker('role-change')
      return
    }
    if (opt.id === 'claim-role') {
      setRoleChangeQuery('')
      setCustomClaimText('')
      setRecordPicker('claim-role-picker')
      return
    }
    if (opt.id === 'gain-ability') {
      setRoleChangeQuery('')
      setCustomAbilityText('')
      setRecordPicker('gain-ability-picker')
      return
    }
    if (opt.id === 'custom') {
      if (!composer) return
      const savedDraft = { text, draftIcons: [...draftIcons] }
      setActorIds([player.id])
      setActorSlotIndex(0)
      setActionId('')
      setCustomActionText('')
      setCustomActionColor(CUSTOM_ACTION_DEFAULT_COLOR)
      setTargetIds([])
      setTargetSlotIndex(0)
      setPickField('actor')
      setText('')
      setComposer({
        phaseId: composer.phaseId,
        mode: 'custom',
        entryPlayerId: composer.entryPlayerId,
        lockedActorPlayerId: player.id,
        returnToPlayerId: player.id,
        returnRecordDraft: savedDraft,
      })
      return
    }
    finishRecordAction(`${who}${opt.label}`, opt.id, false)
  }

  function pickChooseOption(opt: ChooseOption) {
    clearAbilitySuggestionChain()
    const actor = pendingPlayerId
      ? match.players.find((p) => p.id === pendingPlayerId)
      : undefined
    if (!actor) {
      setRecordPicker('root')
      setPendingPlayerId(null)
      return
    }
    setPendingChooseOptionId(opt.id)
    setChoosePlayerIds([])
    setChooseNoteText('')
    setCustomChooseText('')
    setRoleChangeQuery('')
    if (opt.id === 'choose-no-one') {
      finishRecordAction(
        composeChooseSnippet({
          actorName: playerMentionToken(actor.id),
          optionId: 'choose-no-one',
        }),
        'choose',
      )
      return
    }
    if (opt.id === 'choose-players') {
      setRecordPicker('choose-players')
      return
    }
    if (opt.id === 'choose-role') {
      setRecordPicker('choose-role')
      return
    }
    if (opt.id === 'choose-player-and-role') {
      setRecordPicker('choose-player-role-target')
      return
    }
    setRecordPicker('choose-custom')
  }

  function isChooseWizardFollowUp(
    followUp: ChoosePlayersFollowUp | null,
  ): followUp is Extract<
    ChoosePlayersFollowUp,
    { kind: 'learn-yes-no' | 'learn-number' | 'learn-role-of-chosen' | 'learn-roles' }
  > {
    return (
      followUp !== null &&
      (followUp.kind === 'learn-yes-no' ||
        followUp.kind === 'learn-number' ||
        followUp.kind === 'learn-role-of-chosen' ||
        followUp.kind === 'learn-roles')
    )
  }

  function isChooseTargetEffectFollowUp(
    followUp: ChoosePlayersFollowUp | null,
  ): followUp is Extract<
    ChoosePlayersFollowUp,
    {
      kind:
        | 'target-poisoned'
        | 'target-drunk'
        | 'target-died'
        | 'target-revived'
        | 'actor-died'
        | 'custom-effect'
    }
  > {
    return (
      followUp !== null &&
      (followUp.kind === 'target-poisoned' ||
        followUp.kind === 'target-drunk' ||
        followUp.kind === 'target-died' ||
        followUp.kind === 'target-revived' ||
        followUp.kind === 'actor-died' ||
        followUp.kind === 'custom-effect')
    )
  }

  function buildChoosePlayersSnippet(input: {
    actorToken: string
    targetIds: readonly string[]
    note?: string
    followUp: ChoosePlayersFollowUp | null
    syncTargetEffect: boolean
  }): { snippet: string; icons: PlayerRecordActionId[] } {
    let snippet = composeChooseSnippet({
      actorName: input.actorToken,
      optionId: 'choose-players',
      targetNames: input.targetIds.map(playerMentionToken),
      note: input.note,
    })
    const icons: PlayerRecordActionId[] = ['choose']
    if (input.syncTargetEffect && input.followUp) {
      if (input.followUp.kind === 'target-poisoned') {
        for (const tid of input.targetIds) {
          snippet = appendRecordSnippet(
            snippet,
            composeStatusAnomalySnippet({
              actorName: playerMentionToken(tid),
              optionId: 'poisoned',
            }),
          )
        }
        icons.push('poison-drunk')
      } else if (input.followUp.kind === 'target-drunk') {
        for (const tid of input.targetIds) {
          snippet = appendRecordSnippet(
            snippet,
            composeStatusAnomalySnippet({
              actorName: playerMentionToken(tid),
              optionId: 'drunk',
            }),
          )
        }
        icons.push('poison-drunk')
      } else if (input.followUp.kind === 'target-died') {
        for (const tid of input.targetIds) {
          snippet = appendRecordSnippet(
            snippet,
            composeDeathReviveSnippet({
              actorName: playerMentionToken(tid),
              optionId: 'died',
            }),
          )
        }
        icons.push('death-revive')
      } else if (input.followUp.kind === 'target-revived') {
        for (const tid of input.targetIds) {
          snippet = appendRecordSnippet(
            snippet,
            composeDeathReviveSnippet({
              actorName: playerMentionToken(tid),
              optionId: 'revived',
            }),
          )
        }
        icons.push('death-revive')
      } else if (input.followUp.kind === 'actor-died') {
        snippet = appendRecordSnippet(
          snippet,
          composeDeathReviveSnippet({
            actorName: input.actorToken,
            optionId: 'died',
          }),
        )
        icons.push('death-revive')
      } else if (input.followUp.kind === 'custom-effect') {
        const effectText = input.followUp.buildEffectSnippet({
          actorToken: input.actorToken,
          targetTokens: input.targetIds.map(playerMentionToken),
        })
        if (effectText) {
          snippet = appendRecordSnippet(snippet, effectText)
        }
        icons.push(input.followUp.effectIcon)
        if (input.followUp.extraIcons) {
          icons.push(...input.followUp.extraIcons)
        }
      }
    }
    return { snippet, icons }
  }

  function advanceChoosePlayersFollowUp(selectedTargetIds: readonly string[]) {
    const actor = pendingPlayerId
      ? match.players.find((p) => p.id === pendingPlayerId)
      : undefined
    if (
      !actor ||
      selectedTargetIds.length === 0 ||
      !isChooseWizardFollowUp(chooseFollowUp)
    ) {
      return
    }
    const followUp = chooseFollowUp
    lastWizardFollowUpRef.current = {
      followUp,
      expectedCount: chooseExpectedCount,
    }
    const snippet = composeChooseSnippet({
      actorName: playerMentionToken(actor.id),
      optionId: 'choose-players',
      targetNames: selectedTargetIds.map(playerMentionToken),
      note: chooseNoteText.trim() || undefined,
    })
    pushCurrentStepToHistory()
    insertIntoDraft(snippet)
    setDraftIcons((prev) => mergeRecordIcons(prev, 'choose'))
    setChooseFollowUp(null)
    setChooseExpectedCount(null)
    setChainOmitActor(true)
    setRoleChangeQuery('')

    if (followUp.kind === 'learn-yes-no') {
      setPendingLearnOptionId('learn-yes-no')
      setLearnYesNoNote('')
      setRecordPicker('learn-yes-no')
      return
    }
    if (followUp.kind === 'learn-number') {
      setPendingLearnOptionId('learn-number')
      setLearnNumberValue('0')
      setLearnNumberSuffix('')
      setSuggestedNumberSuffix(followUp.suggestedSuffix ?? null)
      setRecordPicker('learn-number')
      return
    }
    if (followUp.kind === 'learn-role-of-chosen') {
      setPendingLearnOptionId('learn-player-is-role')
      setLearnPlayerIds([selectedTargetIds[0]!])
      setRecordPicker('learn-player-is-role-role')
      return
    }
    if (followUp.kind === 'learn-roles') {
      setPendingLearnOptionId('learn-roles')
      setLearnRoleIds([])
      setLearnNoteText(followUp.note ?? '')
      setRecordPicker('learn-roles')
    }
  }

  const chooseConditionEval = useMemo(() => {
    if (!chooseFollowUp?.condition) return null
    const selectedPlayers = choosePlayerIds
      .map((id) => sortedPlayers.find((p) => p.id === id))
      .filter((p): p is (typeof sortedPlayers)[number] => Boolean(p))
    return evaluateAbilityCondition(chooseFollowUp.condition, {
      selectedPlayers,
      allPlayers: sortedPlayers,
      roles: match.script.roles,
    })
  }, [chooseFollowUp, choosePlayerIds, sortedPlayers, match.script.roles])

  const inPlayRoleIds = useMemo(() => {
    const ids = new Set<string>()
    for (const p of sortedPlayers) {
      if (p.roleId) ids.add(p.roleId)
    }
    return ids
  }, [sortedPlayers])

  function toggleChoosePlayer(playerId: string) {
    const next = choosePlayerIds.includes(playerId)
      ? choosePlayerIds.filter((id) => id !== playerId)
      : [...choosePlayerIds, playerId]
    setChoosePlayerIds(next)
    if (chooseFollowUp?.condition) {
      const nextPlayers = next
        .map((id) => sortedPlayers.find((p) => p.id === id))
        .filter((p): p is (typeof sortedPlayers)[number] => Boolean(p))
      const evalResult = evaluateAbilityCondition(chooseFollowUp.condition, {
        selectedPlayers: nextPlayers,
        allPlayers: sortedPlayers,
        roles: match.script.roles,
      })
      setChooseSyncTargetEffect(evalResult.status === 'met')
    }
    if (
      isChooseWizardFollowUp(chooseFollowUp) &&
      !chooseFollowUp.condition &&
      chooseExpectedCount !== null &&
      next.length === chooseExpectedCount &&
      !chooseNoteText.trim()
    ) {
      advanceChoosePlayersFollowUp(next)
    }
  }

  function confirmChoosePlayers(commitDirectly = true) {
    const actor = pendingPlayerId
      ? match.players.find((p) => p.id === pendingPlayerId)
      : undefined
    if (!actor || choosePlayerIds.length === 0) return
    const { snippet, icons } = buildChoosePlayersSnippet({
      actorToken: playerMentionToken(actor.id),
      targetIds: choosePlayerIds,
      note: chooseNoteText.trim() || undefined,
      followUp: chooseFollowUp,
      syncTargetEffect: chooseSyncTargetEffect,
    })
    if (commitDirectly) {
      commitRecordEvent(
        appendRecordSnippet(text, snippet),
        icons.reduce(mergeRecordIcons, draftIcons),
      )
      return
    }
    finishRecordAction(snippet, icons)
  }

  function pickChoosePlayerRoleTarget(target: Player) {
    setChoosePlayerIds([target.id])
    setRoleChangeQuery('')
    setRecordPicker('choose-player-role-role')
  }

  function pickChooseRole(role: RoleDef) {
    const actor = pendingPlayerId
      ? match.players.find((p) => p.id === pendingPlayerId)
      : undefined
    if (!actor) {
      setRecordPicker('root')
      setPendingPlayerId(null)
      return
    }
    if (pendingChooseOptionId === 'choose-player-and-role') {
      const targetId = choosePlayerIds[0]
      if (!targetId) {
        setRecordPicker('choose-player-role-target')
        return
      }
      const targetToken = playerMentionToken(targetId)
      const targetEffective = sortedPlayers.find((p) => p.id === targetId)
      let snippet = composeChooseSnippet({
        actorName: playerMentionToken(actor.id),
        optionId: 'choose-player-and-role',
        targetNames: [targetToken],
        roleName: `@${role.name}`,
      })
      const icons: PlayerRecordActionId[] = ['choose']
      const condEval = choosePlayerRoleCondition
        ? evaluateAbilityCondition(choosePlayerRoleCondition, {
            selectedPlayers: targetEffective ? [targetEffective] : [],
            selectedRole: role,
            allPlayers: sortedPlayers,
            roles: match.script.roles,
          })
        : null
      const shouldApplyFollowUp = choosePlayerRoleCondition
        ? chooseRoleAutoCondition && condEval?.status === 'met'
        : true

      if (
        choosePlayerRoleFollowUp === 'target-role-change' &&
        shouldApplyFollowUp
      ) {
        snippet = appendRecordSnippet(
          snippet,
          composeRoleChangeSnippet({
            actorName: targetToken,
            optionId: 'role-only',
            roleName: `@${role.name}`,
          }),
        )
        icons.push('role-change')
      } else if (
        choosePlayerRoleFollowUp === 'target-mad-about-role' &&
        shouldApplyFollowUp
      ) {
        snippet = appendRecordSnippet(
          snippet,
          composeMadnessSnippet({
            actorName: targetToken,
            optionId: 'mad-about-role',
            roleName: `@${role.name}`,
          }),
        )
        icons.push('mad')
      } else if (
        choosePlayerRoleFollowUp === 'actor-died-on-wrong-guess' &&
        shouldApplyFollowUp
      ) {
        snippet = appendRecordSnippet(
          snippet,
          composeDeathReviveSnippet({
            actorName: playerMentionToken(actor.id),
            optionId: 'died',
          }),
        )
        icons.push('death-revive')
      }
      finishRecordAction(snippet, icons)
      return
    }
    let snippet = composeChooseSnippet({
      actorName: playerMentionToken(actor.id),
      optionId: 'choose-role',
      roleName: `@${role.name}`,
    })
    const icons: PlayerRecordActionId[] = ['choose']
    if (chooseRoleGainAbility) {
      snippet = appendRecordSnippet(
        snippet,
        composeGainAbilitySnippet({
          actorName: '',
          roleName: `@${role.name}`,
        }),
      )
      icons.push('gain-ability')
    }
    if (chooseRoleInPlayFollowUp && chooseRoleAutoCondition) {
      const condEval = evaluateAbilityCondition(
        chooseRoleCondition ?? { kind: 'role-in-play', label: '所选角色在场' },
        {
          selectedRole: role,
          allPlayers: sortedPlayers,
          roles: match.script.roles,
        },
      )
      if (
        condEval.status === 'met' &&
        condEval.matchedPlayerIds &&
        condEval.matchedPlayerIds.length > 0
      ) {
        for (const holderId of condEval.matchedPlayerIds) {
          const holderToken = playerMentionToken(holderId)
          if (chooseRoleInPlayFollowUp === 'holder-drunk') {
            snippet = appendRecordSnippet(
              snippet,
              composeStatusAnomalySnippet({
                actorName: holderToken,
                optionId: 'drunk',
              }),
            )
            icons.push('poison-drunk')
          } else if (chooseRoleInPlayFollowUp === 'holder-poison-and-death') {
            snippet = appendRecordSnippet(
              snippet,
              composeStatusAnomalySnippet({
                actorName: holderToken,
                optionId: 'poisoned',
              }),
            )
            snippet = appendRecordSnippet(
              snippet,
              composeDeathReviveSnippet({
                actorName: holderToken,
                optionId: 'died',
              }),
            )
            icons.push('poison-drunk', 'death-revive')
          }
        }
      }
    }
    finishRecordAction(snippet, icons)
  }

  function confirmCustomChoose(commitDirectly = true) {
    const actor = pendingPlayerId
      ? match.players.find((p) => p.id === pendingPlayerId)
      : undefined
    if (!actor) {
      setRecordPicker('root')
      setPendingPlayerId(null)
      return
    }
    const trimmed = customChooseText.trim()
    if (!trimmed) return
    const snippet = composeChooseSnippet({
      actorName: playerMentionToken(actor.id),
      optionId: 'choose-custom',
      customText: trimmed,
    })
    if (commitDirectly) {
      commitRecordEvent(
        appendRecordSnippet(text, snippet),
        mergeRecordIcons(draftIcons, 'choose'),
      )
      return
    }
    finishRecordAction(snippet, 'choose')
  }

  function pickLearnOption(opt: LearnOption) {
    clearAbilitySuggestionChain()
    const actor = pendingPlayerId
      ? match.players.find((p) => p.id === pendingPlayerId)
      : undefined
    if (!actor) {
      setRecordPicker('root')
      setPendingPlayerId(null)
      return
    }
    setPendingLearnOptionId(opt.id)
    setLearnNumberValue('0')
    setLearnNumberSuffix('')
    setLearnYesNoNote('')
    setLearnPlayerIds([])
    setLearnRoleIds([])
    setLearnNoteText('')
    setLearnAlignmentTargetId('')
    setCustomLearnText('')
    setRoleChangeQuery('')
    switch (opt.id) {
      case 'learn-number':
        setRecordPicker('learn-number')
        return
      case 'learn-yes-no':
        setRecordPicker('learn-yes-no')
        return
      case 'learn-player-is-role':
        setRecordPicker('learn-player-is-role-target')
        return
      case 'learn-two-players-role':
        setRecordPicker('learn-two-players-targets')
        return
      case 'learn-players':
        setRecordPicker('learn-players')
        return
      case 'learn-roles':
        setRecordPicker('learn-roles')
        return
      case 'learn-alignment':
        setRecordPicker('learn-alignment')
        return
      case 'learn-custom':
        setRecordPicker('learn-custom')
        return
    }
  }

  function confirmLearnNumber(commitDirectly = true) {
    const actor = pendingPlayerId
      ? match.players.find((p) => p.id === pendingPlayerId)
      : undefined
    if (!actor || !learnNumberValue.trim()) return
    const snippet = composeLearnSnippet({
      actorName: chainOmitActor ? '' : playerMentionToken(actor.id),
      optionId: 'learn-number',
      numberValue: learnNumberValue.trim(),
      numberSuffix: learnNumberSuffix.trim() || undefined,
    })
    if (commitDirectly) {
      commitRecordEvent(
        appendRecordSnippet(text, snippet),
        mergeRecordIcons(draftIcons, 'learn'),
      )
      return
    }
    finishRecordAction(snippet, 'learn')
  }

  function pickLearnYesNo(yesNo: 'yes' | 'no') {
    const actor = pendingPlayerId
      ? match.players.find((p) => p.id === pendingPlayerId)
      : undefined
    if (!actor) {
      setRecordPicker('root')
      setPendingPlayerId(null)
      return
    }
    finishRecordAction(
      composeLearnSnippet({
        actorName: chainOmitActor ? '' : playerMentionToken(actor.id),
        optionId: 'learn-yes-no',
        yesNo,
        note: learnYesNoNote.trim() || undefined,
      }),
      'learn',
    )
  }

  function pickLearnPlayerIsRoleTarget(target: Player) {
    setLearnPlayerIds([target.id])
    setRoleChangeQuery('')
    setRecordPicker('learn-player-is-role-role')
  }

  function pickLearnPlayerIsRoleRole(role: RoleDef) {
    const actor = pendingPlayerId
      ? match.players.find((p) => p.id === pendingPlayerId)
      : undefined
    const targetId = learnPlayerIds[0]
    if (!actor || !targetId) {
      setRecordPicker('learn-player-is-role-target')
      return
    }
    finishRecordAction(
      composeLearnSnippet({
        actorName: chainOmitActor ? '' : playerMentionToken(actor.id),
        optionId: 'learn-player-is-role',
        targetNames: [playerMentionToken(targetId)],
        roleNames: [`@${role.name}`],
      }),
      'learn',
    )
  }

  function toggleLearnTwoPlayersTarget(playerId: string) {
    setLearnPlayerIds((prev) => {
      if (prev.includes(playerId)) {
        return prev.filter((id) => id !== playerId)
      }
      if (prev.length >= 2) {
        return [prev[1], playerId]
      }
      const next = [...prev, playerId]
      if (next.length === 2) {
        setRoleChangeQuery('')
        setRecordPicker('learn-two-players-role')
      }
      return next
    })
  }

  function pickLearnTwoPlayersRole(role: RoleDef) {
    const actor = pendingPlayerId
      ? match.players.find((p) => p.id === pendingPlayerId)
      : undefined
    if (!actor || learnPlayerIds.length < 2) {
      setRecordPicker('learn-two-players-targets')
      return
    }
    finishRecordAction(
      composeLearnSnippet({
        actorName: playerMentionToken(actor.id),
        optionId: 'learn-two-players-role',
        targetNames: learnPlayerIds.slice(0, 2).map(playerMentionToken),
        roleNames: [`@${role.name}`],
      }),
      'learn',
    )
  }

  function toggleLearnPlayer(playerId: string) {
    setLearnPlayerIds((prev) =>
      prev.includes(playerId)
        ? prev.filter((id) => id !== playerId)
        : [...prev, playerId],
    )
  }

  function confirmLearnPlayers(commitDirectly = true) {
    const actor = pendingPlayerId
      ? match.players.find((p) => p.id === pendingPlayerId)
      : undefined
    if (!actor || learnPlayerIds.length === 0) return
    const snippet = composeLearnSnippet({
      actorName: playerMentionToken(actor.id),
      optionId: 'learn-players',
      targetNames: learnPlayerIds.map(playerMentionToken),
      note: learnNoteText.trim() || undefined,
    })
    if (commitDirectly) {
      commitRecordEvent(
        appendRecordSnippet(text, snippet),
        mergeRecordIcons(draftIcons, 'learn'),
      )
      return
    }
    finishRecordAction(snippet, 'learn')
  }

  function toggleLearnRole(roleId: string) {
    setLearnRoleIds((prev) =>
      prev.includes(roleId)
        ? prev.filter((id) => id !== roleId)
        : [...prev, roleId],
    )
  }

  function confirmLearnRoles(commitDirectly = true) {
    const actor = pendingPlayerId
      ? match.players.find((p) => p.id === pendingPlayerId)
      : undefined
    if (!actor || learnRoleIds.length === 0) return
    const roleMentions = learnRoleIds
      .map((id) => match.script.roles.find((r) => r.id === id))
      .filter((r): r is RoleDef => Boolean(r))
      .map((r) => `@${r.name}`)
    if (roleMentions.length === 0) return
    const snippet = composeLearnSnippet({
      actorName: chainOmitActor ? '' : playerMentionToken(actor.id),
      optionId: 'learn-roles',
      roleNames: roleMentions,
      note: learnNoteText.trim() || undefined,
    })
    if (commitDirectly) {
      commitRecordEvent(
        appendRecordSnippet(text, snippet),
        mergeRecordIcons(draftIcons, 'learn'),
      )
      return
    }
    finishRecordAction(snippet, 'learn')
  }

  function pickLearnAlignment(alignment: 'good' | 'evil') {
    const actor = pendingPlayerId
      ? match.players.find((p) => p.id === pendingPlayerId)
      : undefined
    if (!actor) {
      setRecordPicker('root')
      setPendingPlayerId(null)
      return
    }
    finishRecordAction(
      composeLearnSnippet({
        actorName: playerMentionToken(actor.id),
        optionId: 'learn-alignment',
        targetNames: learnAlignmentTargetId
          ? [playerMentionToken(learnAlignmentTargetId)]
          : undefined,
        alignment,
      }),
      'learn',
    )
  }

  function confirmCustomLearn(commitDirectly = true) {
    const actor = pendingPlayerId
      ? match.players.find((p) => p.id === pendingPlayerId)
      : undefined
    if (!actor) {
      setRecordPicker('root')
      setPendingPlayerId(null)
      return
    }
    const trimmed = customLearnText.trim()
    if (!trimmed) return
    const snippet = composeLearnSnippet({
      actorName: playerMentionToken(actor.id),
      optionId: 'learn-custom',
      customText: trimmed,
    })
    if (commitDirectly) {
      commitRecordEvent(
        appendRecordSnippet(text, snippet),
        mergeRecordIcons(draftIcons, 'learn'),
      )
      return
    }
    finishRecordAction(snippet, 'learn')
  }

  function pickClaimRole(role: RoleDef) {
    const actor = pendingPlayerId
      ? match.players.find((p) => p.id === pendingPlayerId)
      : undefined
    if (!actor) {
      setRecordPicker('root')
      setPendingPlayerId(null)
      return
    }
    finishRecordAction(
      composeClaimRoleSnippet({
        actorName: playerMentionToken(actor.id),
        roleName: `@${role.name}`,
      }),
      'claim-role',
    )
  }

  function confirmCustomClaim(commitDirectly = true) {
    const actor = pendingPlayerId
      ? match.players.find((p) => p.id === pendingPlayerId)
      : undefined
    if (!actor) {
      setRecordPicker('root')
      setPendingPlayerId(null)
      return
    }
    const trimmed = customClaimText.trim()
    if (!trimmed) return
    const snippet = composeClaimRoleSnippet({
      actorName: playerMentionToken(actor.id),
      customClaim: trimmed,
    })
    if (commitDirectly) {
      commitRecordEvent(
        appendRecordSnippet(text, snippet),
        mergeRecordIcons(draftIcons, 'claim-role'),
      )
      return
    }
    finishRecordAction(snippet, 'claim-role')
  }

  function pickGainAbilityRole(role: RoleDef) {
    const actor = pendingPlayerId
      ? match.players.find((p) => p.id === pendingPlayerId)
      : undefined
    if (!actor) {
      setRecordPicker('root')
      setPendingPlayerId(null)
      return
    }
    finishRecordAction(
      composeGainAbilitySnippet({
        actorName: playerMentionToken(actor.id),
        roleName: `@${role.name}`,
      }),
      'gain-ability',
    )
  }

  function confirmCustomAbility(commitDirectly = true) {
    const actor = pendingPlayerId
      ? match.players.find((p) => p.id === pendingPlayerId)
      : undefined
    if (!actor) {
      setRecordPicker('root')
      setPendingPlayerId(null)
      return
    }
    const trimmed = customAbilityText.trim()
    if (!trimmed) return
    const snippet = composeGainAbilitySnippet({
      actorName: playerMentionToken(actor.id),
      customAbility: trimmed,
    })
    if (commitDirectly) {
      commitRecordEvent(
        appendRecordSnippet(text, snippet),
        mergeRecordIcons(draftIcons, 'gain-ability'),
      )
      return
    }
    finishRecordAction(snippet, 'gain-ability')
  }

  function pickMadnessOption(opt: MadnessOption) {
    const actor = pendingPlayerId
      ? match.players.find((p) => p.id === pendingPlayerId)
      : undefined
    if (!actor) {
      setRecordPicker('root')
      setPendingPlayerId(null)
      return
    }
    if (opt.needsRole) {
      setPendingMadOptionId(opt.id)
      setRoleChangeQuery('')
      setRecordPicker('mad-role')
      return
    }
    if (opt.needsTargetPlayer) {
      setPendingMadOptionId(opt.id)
      setRecordPicker('mad-target')
      return
    }
    if (opt.needsCustomText) {
      setPendingMadOptionId(opt.id)
      setCustomMadText('')
      setRecordPicker('mad-custom')
      return
    }
    finishRecordAction(
      composeMadnessSnippet({
        actorName: playerMentionToken(actor.id),
        optionId: opt.id,
      }),
      'mad',
    )
  }

  function pickMadnessRole(role: RoleDef) {
    const actor = pendingPlayerId
      ? match.players.find((p) => p.id === pendingPlayerId)
      : undefined
    if (!actor) {
      setRecordPicker('root')
      setPendingPlayerId(null)
      return
    }
    finishRecordAction(
      composeMadnessSnippet({
        actorName: playerMentionToken(actor.id),
        optionId: pendingMadOptionId ?? 'mad-about-role',
        roleName: `@${role.name}`,
      }),
      'mad',
    )
  }

  function pickMadnessTarget(target: Player) {
    const actor = pendingPlayerId
      ? match.players.find((p) => p.id === pendingPlayerId)
      : undefined
    if (!actor) {
      setRecordPicker('root')
      setPendingPlayerId(null)
      return
    }
    finishRecordAction(
      composeMadnessSnippet({
        actorName: playerMentionToken(actor.id),
        optionId: pendingMadOptionId ?? 'mad-player-evil',
        targetName: playerMentionToken(target.id),
      }),
      'mad',
    )
  }

  function confirmCustomMad(commitDirectly = true) {
    const actor = pendingPlayerId
      ? match.players.find((p) => p.id === pendingPlayerId)
      : undefined
    if (!actor) {
      setRecordPicker('root')
      setPendingPlayerId(null)
      return
    }
    const trimmed = customMadText.trim()
    if (!trimmed) return
    const snippet = composeMadnessSnippet({
      actorName: playerMentionToken(actor.id),
      optionId: 'mad-custom',
      customText: trimmed,
    })
    if (commitDirectly) {
      commitRecordEvent(
        appendRecordSnippet(text, snippet),
        mergeRecordIcons(draftIcons, 'mad'),
      )
      return
    }
    finishRecordAction(snippet, 'mad')
  }

  function pickRoleChangeOption(opt: RoleChangeOption) {
    const actor = pendingPlayerId
      ? match.players.find((p) => p.id === pendingPlayerId)
      : undefined
    if (!actor) {
      setRecordPicker('root')
      setPendingPlayerId(null)
      return
    }
    setPendingRoleChangeOptionId(opt.id)
    setPendingRoleChangeRoleId(null)
    setPendingRoleChangeOverrideEnabled(false)
    setPendingRoleChangeOverrideRoleId(null)
    setRoleChangeQuery('')
    setPendingAlignmentOptionId(null)
    setCustomAlignmentText('')
    if (opt.needsRole) {
      setRecordPicker('role-change-role')
      return
    }
    setRecordPicker('role-change-alignment')
  }

  function advanceAfterRoleChangeRolePicked(
    actor: Player,
    perceivedRole: RoleDef,
    overrideRole?: RoleDef,
  ) {
    if (!pendingRoleChangeOptionId) {
      setRecordPicker('role-change')
      return
    }
    if (pendingRoleChangeOptionId === 'role-and-alignment') {
      setPendingRoleChangeRoleId(perceivedRole.id)
      setPendingRoleChangeOverrideRoleId(overrideRole?.id ?? null)
      setPendingAlignmentOptionId(null)
      setCustomAlignmentText('')
      setRecordPicker('role-change-alignment')
      return
    }
    finishRecordAction(
      composeRoleChangeSnippet({
        actorName: playerMentionToken(actor.id),
        optionId: pendingRoleChangeOptionId,
        roleName: `@${perceivedRole.name}`,
        overrideRoleName: overrideRole ? `@${overrideRole.name}` : undefined,
      }),
      'role-change',
    )
  }

  function pickRoleChangeRole(role: RoleDef) {
    const actor = pendingPlayerId
      ? match.players.find((p) => p.id === pendingPlayerId)
      : undefined
    if (!actor || !pendingRoleChangeOptionId) {
      setRecordPicker('role-change')
      return
    }
    if (pendingRoleChangeOverrideEnabled) {
      const overrideRole = pendingRoleChangeOverrideRoleId
        ? match.script.roles.find((r) => r.id === pendingRoleChangeOverrideRoleId)
        : undefined
      if (!overrideRole) {
        // Hold the chosen perceived role until the user selects the cognitive-override role above.
        setPendingRoleChangeRoleId(role.id)
        return
      }
      advanceAfterRoleChangeRolePicked(actor, role, overrideRole)
      return
    }
    advanceAfterRoleChangeRolePicked(actor, role, undefined)
  }

  function pickRoleChangeOverrideRole(overrideRole: RoleDef) {
    const actor = pendingPlayerId
      ? match.players.find((p) => p.id === pendingPlayerId)
      : undefined
    if (!actor || !pendingRoleChangeOptionId) {
      setRecordPicker('role-change')
      return
    }
    const nextOverrideId =
      pendingRoleChangeOverrideRoleId === overrideRole.id
        ? null
        : overrideRole.id
    setPendingRoleChangeOverrideEnabled(true)
    setPendingRoleChangeOverrideRoleId(nextOverrideId)

    if (nextOverrideId && pendingRoleChangeRoleId) {
      const perceivedRole = match.script.roles.find(
        (r) => r.id === pendingRoleChangeRoleId,
      )
      if (perceivedRole) {
        advanceAfterRoleChangeRolePicked(actor, perceivedRole, overrideRole)
      }
    }
  }

  function pickAlignmentOption(opt: AlignmentChangeOption) {
    const actor = pendingPlayerId
      ? match.players.find((p) => p.id === pendingPlayerId)
      : undefined
    if (!actor || !pendingRoleChangeOptionId) {
      setRecordPicker('role-change')
      return
    }
    if (opt.needsCustomText) {
      setPendingAlignmentOptionId(opt.id)
      setCustomAlignmentText('')
      setRecordPicker('role-change-alignment-custom')
      return
    }
    const selectedRole = pendingRoleChangeRoleId
      ? match.script.roles.find((r) => r.id === pendingRoleChangeRoleId)
      : undefined
    const selectedOverrideRole =
      pendingRoleChangeOverrideEnabled && pendingRoleChangeOverrideRoleId
        ? match.script.roles.find(
            (r) => r.id === pendingRoleChangeOverrideRoleId,
          )
        : undefined
    finishRecordAction(
      composeRoleChangeSnippet({
        actorName: playerMentionToken(actor.id),
        optionId: pendingRoleChangeOptionId,
        roleName: selectedRole ? `@${selectedRole.name}` : undefined,
        overrideRoleName: selectedOverrideRole
          ? `@${selectedOverrideRole.name}`
          : undefined,
        alignmentId: opt.id,
      }),
      'role-change',
    )
  }

  function confirmCustomAlignment(commitDirectly = true) {
    const actor = pendingPlayerId
      ? match.players.find((p) => p.id === pendingPlayerId)
      : undefined
    if (!actor || !pendingRoleChangeOptionId || !pendingAlignmentOptionId) {
      setRecordPicker('role-change-alignment')
      return
    }
    const custom = customAlignmentText.trim()
    if (!custom) return
    const selectedRole = pendingRoleChangeRoleId
      ? match.script.roles.find((r) => r.id === pendingRoleChangeRoleId)
      : undefined
    const selectedOverrideRole =
      pendingRoleChangeOverrideEnabled && pendingRoleChangeOverrideRoleId
        ? match.script.roles.find(
            (r) => r.id === pendingRoleChangeOverrideRoleId,
          )
        : undefined
    const snippet = composeRoleChangeSnippet({
      actorName: playerMentionToken(actor.id),
      optionId: pendingRoleChangeOptionId,
      roleName: selectedRole ? `@${selectedRole.name}` : undefined,
      overrideRoleName: selectedOverrideRole
        ? `@${selectedOverrideRole.name}`
        : undefined,
      alignmentId: pendingAlignmentOptionId,
      customAlignment: custom,
    })
    if (commitDirectly) {
      commitRecordEvent(
        appendRecordSnippet(text, snippet),
        mergeRecordIcons(draftIcons, 'role-change'),
      )
      return
    }
    finishRecordAction(snippet, 'role-change')
  }

  function pickDeathReviveCategory(category: DeathReviveCategory) {
    const actor = pendingPlayerId
      ? match.players.find((p) => p.id === pendingPlayerId)
      : undefined
    if (!actor) {
      setRecordPicker('root')
      setPendingPlayerId(null)
      return
    }
    setPendingDeathReviveCategoryId(category.id)
    setPendingDeathReviveOptionId(null)
    setRecordPicker('death-revive-option')
  }

  function pickDeathReviveOption(opt: DeathReviveOption) {
    const actor = pendingPlayerId
      ? match.players.find((p) => p.id === pendingPlayerId)
      : undefined
    if (!actor) {
      setRecordPicker('root')
      setPendingPlayerId(null)
      return
    }
    if (opt.needsTargetPlayer) {
      setPendingDeathReviveOptionId(opt.id)
      setRecordPicker('death-revive-target')
      return
    }
    finishRecordAction(
      composeDeathReviveSnippet({
        actorName: playerMentionToken(actor.id),
        optionId: opt.id,
      }),
      'death-revive',
    )
  }

  function pickDeathReviveTarget(target: Player) {
    const actor = pendingPlayerId
      ? match.players.find((p) => p.id === pendingPlayerId)
      : undefined
    if (!actor || !pendingDeathReviveOptionId) {
      setRecordPicker('death-revive-option')
      return
    }
    finishRecordAction(
      composeDeathReviveSnippet({
        actorName: playerMentionToken(actor.id),
        optionId: pendingDeathReviveOptionId,
        targetName: playerMentionToken(target.id),
      }),
      'death-revive',
    )
  }

  function pickStatusAnomalyOption(opt: StatusAnomalyOption) {
    const actor = pendingPlayerId
      ? match.players.find((p) => p.id === pendingPlayerId)
      : undefined
    if (!actor) {
      setRecordPicker('root')
      setPendingPlayerId(null)
      return
    }
    if (opt.opensMadnessMenu) {
      setPendingMadOptionId(null)
      setRoleChangeQuery('')
      setCustomMadText('')
      setRecordPicker('mad')
      return
    }
    if (opt.needsCustomText) {
      setPendingStatusOptionId(opt.id)
      setCustomStatusText('')
      setRecordPicker('status-anomaly-custom')
      return
    }
    finishRecordAction(
      composeStatusAnomalySnippet({
        actorName: playerMentionToken(actor.id),
        optionId: opt.id,
      }),
      'poison-drunk',
    )
  }

  function confirmCustomStatus(commitDirectly = true) {
    const actor = pendingPlayerId
      ? match.players.find((p) => p.id === pendingPlayerId)
      : undefined
    if (!actor || !pendingStatusOptionId) {
      setRecordPicker('status-anomaly')
      return
    }
    const custom = customStatusText.trim()
    if (!custom) return
    const snippet = composeStatusAnomalySnippet({
      actorName: playerMentionToken(actor.id),
      optionId: pendingStatusOptionId,
      customText: custom,
    })
    const statusPatch: StatusPatch | undefined =
      pendingStatusOptionId === 'custom-status'
        ? { playerId: actor.id, statusId: customStatusKey(custom), op: 'add' }
        : undefined
    if (commitDirectly) {
      commitRecordEvent(
        appendRecordSnippet(text, snippet),
        mergeRecordIcons(draftIcons, 'poison-drunk'),
        statusPatch ? [statusPatch] : undefined,
      )
      return
    }
    finishRecordAction(
      snippet,
      'poison-drunk',
      false,
      statusPatch ? [statusPatch] : undefined,
    )
  }

  function toggleNominateVoter(playerId: string) {
    setNominateVoterIds((prev) => {
      const next = prev.includes(playerId)
        ? prev.filter((id) => id !== playerId)
        : [...prev, playerId]
      if (nominateVoteCount === String(prev.length)) {
        setNominateVoteCount(String(next.length))
      }
      return next
    })
  }

  function pickNominateExecuteOption(opt: NominateExecuteOption) {
    const actor = pendingPlayerId
      ? match.players.find((p) => p.id === pendingPlayerId)
      : undefined
    if (!actor) {
      setRecordPicker('root')
      setPendingPlayerId(null)
      return
    }
    if (opt.needsTargetPlayer) {
      setPendingNominateOptionId(opt.id)
      setPendingNominateTargetId(null)
      setNominateVoteCount('0')
      setRecordNominateVoters(false)
      setNominateVoterIds([])
      setRecordPicker('nominate-target')
      return
    }
    if (opt.needsVoteCount) {
      setPendingNominateOptionId(opt.id)
      setPendingNominateTargetId(null)
      setNominateVoteCount('0')
      setRecordNominateVoters(false)
      setNominateVoterIds([])
      setRecordPicker('nominate-votes')
      return
    }
    finishRecordAction(
      composeNominateExecuteSnippet({
        actorName: playerMentionToken(actor.id),
        optionId: opt.id,
      }),
      'nominate-execute',
    )
  }

  function pickNominateTarget(target: Player) {
    const actor = pendingPlayerId
      ? match.players.find((p) => p.id === pendingPlayerId)
      : undefined
    const opt = pendingNominateOptionId
      ? NOMINATE_EXECUTE_OPTIONS.find((o) => o.id === pendingNominateOptionId)
      : undefined
    if (!actor || !opt || !pendingNominateOptionId) {
      setRecordPicker('nominate-execute')
      return
    }
    if (opt.needsVoteCount) {
      setPendingNominateTargetId(target.id)
      setNominateVoteCount('0')
      setRecordNominateVoters(false)
      setNominateVoterIds([])
      setRecordPicker('nominate-votes')
      return
    }
    finishRecordAction(
      composeNominateExecuteSnippet({
        actorName: playerMentionToken(actor.id),
        optionId: pendingNominateOptionId,
        targetName: playerMentionToken(target.id),
      }),
      'nominate-execute',
    )
  }

  function confirmNominateVotes(commitDirectly = true) {
    const actor = pendingPlayerId
      ? match.players.find((p) => p.id === pendingPlayerId)
      : undefined
    const opt = pendingNominateOptionId
      ? NOMINATE_EXECUTE_OPTIONS.find((o) => o.id === pendingNominateOptionId)
      : undefined
    const target = pendingNominateTargetId
      ? match.players.find((p) => p.id === pendingNominateTargetId)
      : undefined
    if (!actor || !opt || !pendingNominateOptionId) {
      setRecordPicker('nominate-execute')
      return
    }
    if (opt.needsTargetPlayer && !target) {
      setRecordPicker('nominate-target')
      return
    }
    const votes = Number.parseInt(nominateVoteCount, 10)
    const voterNames = recordNominateVoters
      ? nominateVoterIds.map(playerMentionToken)
      : undefined
    const snippet = composeNominateExecuteSnippet({
      actorName: playerMentionToken(actor.id),
      optionId: pendingNominateOptionId,
      targetName: target ? playerMentionToken(target.id) : undefined,
      votes: Number.isFinite(votes) ? votes : 0,
      voterNames,
    })
    if (commitDirectly) {
      commitRecordEvent(
        appendRecordSnippet(text, snippet),
        mergeRecordIcons(draftIcons, 'nominate-execute'),
      )
      return
    }
    finishRecordAction(snippet, 'nominate-execute')
  }

  function submitComposer() {
    if (!composer) return

    if (composer.mode === 'image') {
      if (draftImages.length === 0) return
      const caption = formatRecordFinalText(text, endWithPeriod)
      onRecordEvent({
        phaseId: composer.phaseId,
        typeId: 'custom',
        text: caption,
        images: draftImages,
      })
      resetRecordComposer()
      setComposer(null)
      return
    }

    if (composer.mode === 'custom') {
      if (composer.lockedActorPlayerId) {
        const trimmedBody = text.trim()
        const rawSnippet = trimmedBody
          ? composeCustomTextLog({
              actorNames: [playerMentionToken(composer.lockedActorPlayerId)],
              text: trimmedBody,
            })
          : ''
        const mergedDraft = composer.returnRecordDraft?.text.trim()
          ? appendRecordSnippet(composer.returnRecordDraft.text, rawSnippet)
          : rawSnippet
        const finalText = formatRecordFinalText(mergedDraft, endWithPeriod)
        if (!finalText && draftImages.length === 0) return
        const mergedIcons = mergeRecordIcons(
          composer.returnRecordDraft?.draftIcons ?? [],
          'custom',
        )
        onRecordEvent({
          phaseId: composer.phaseId,
          typeId: 'custom',
          text: finalText,
          actorPlayerIds: [composer.lockedActorPlayerId],
          payload: {
            logIcons: mergedIcons,
          },
          images: draftImages.length > 0 ? draftImages : undefined,
        })
      } else {
        const rawText = composeCustomTextLog({
          actorNames: customActorMentions,
          actionId,
          customActionText,
          customActionColor,
          targetNames: targetIds.map(resolveActorOrTargetMention),
          text,
        })
        const finalText = formatRecordFinalText(rawText, endWithPeriod)
        if (!finalText && draftImages.length === 0) return
        const filledActorPlayerIds = actorIds.filter(isPlayerActorOrTargetId)
        const filledTargetPlayerIds = targetIds.filter(isPlayerActorOrTargetId)
        onRecordEvent({
          phaseId: composer.phaseId,
          typeId: 'custom',
          text: finalText,
          actorPlayerIds:
            filledActorPlayerIds.length > 0 ? filledActorPlayerIds : undefined,
          targetPlayerIds:
            filledTargetPlayerIds.length > 0 ? filledTargetPlayerIds : undefined,
          payload: {
            ...(actionId ? { actionId } : {}),
            ...(actionId === CUSTOM_ACTION_OPTION_ID && customActionText.trim()
              ? { customActionText: customActionText.trim() }
              : {}),
          },
          images: draftImages.length > 0 ? draftImages : undefined,
        })
      }
      setComposer(null)
      setText('')
      setActorIds([''])
      setActorSlotIndex(0)
      setActionId('')
      setCustomActionText('')
      setCustomActionColor(CUSTOM_ACTION_DEFAULT_COLOR)
      setTargetIds([''])
      setTargetSlotIndex(0)
      setDraftIcons([])
      setDraftImages([])
      setImageUploadError(null)
      setRecordStepHistory([])
      clearPendingSteps()
      setRecordPicker('root')
      return
    }

    commitRecordEvent(text, draftIcons)
  }

  const entryPlayer = composer?.entryPlayerId
    ? activePhasePlayers.find((p) => p.id === composer.entryPlayerId)
    : undefined
  const pendingPlayer = pendingPlayerId
    ? activePhasePlayers.find((p) => p.id === pendingPlayerId)
    : undefined
  const pendingDeathReviveCategory = pendingDeathReviveCategoryId
    ? DEATH_REVIVE_CATEGORIES.find((c) => c.id === pendingDeathReviveCategoryId)
    : undefined
  const pendingDeathReviveOption = pendingDeathReviveOptionId
    ? DEATH_REVIVE_OPTIONS.find((o) => o.id === pendingDeathReviveOptionId)
    : undefined
  const pendingRoleChangeRole = pendingRoleChangeRoleId
    ? match.script.roles.find((r) => r.id === pendingRoleChangeRoleId)
    : undefined
  const pendingRoleChangeOverrideRole =
    pendingRoleChangeOverrideEnabled && pendingRoleChangeOverrideRoleId
      ? match.script.roles.find((r) => r.id === pendingRoleChangeOverrideRoleId)
      : undefined

  const pendingGroup = pendingGroupId ? getGroupEntity(pendingGroupId) : undefined
  const pendingGroupParentAction =
    pendingGroupId && pendingGroupParentActionId
      ? GROUP_SUB_ACTIONS[pendingGroupId]?.find(
          (a) => a.id === pendingGroupParentActionId,
        )
      : undefined
  const pendingGroupAction = findActiveGroupSubAction()
  const pendingGroupTargetPlayer = pendingGroupTargetPlayerId
    ? activePhasePlayers.find((p) => p.id === pendingGroupTargetPlayerId)
    : undefined

  const lockedActorPlayer = composer?.lockedActorPlayerId
    ? activePhasePlayers.find((p) => p.id === composer.lockedActorPlayerId)
    : undefined

  const pendingPlayerResolved = useMemo(() => {
    if (!pendingPlayer) return undefined
    return resolveSeatRoles(pendingPlayer, match.script.roles)
  }, [pendingPlayer, match.script.roles])

  const pendingPlayerEffectiveRole =
    pendingPlayerResolved?.mainRole ?? pendingPlayerResolved?.overrideRole

  const pendingAbilityReport = useMemo(() => {
    if (!pendingPlayerEffectiveRole || !composer) {
      return {
        suggestions: [] as AbilitySuggestion[],
        abilityText: '',
        source: 'none' as const,
      }
    }
    const recentExecutedPlayerId = findRecentExecutedPlayerId(
      match,
      composer.phaseId,
      activePhasePlayers,
    )
    const recentExecutedPlayer = recentExecutedPlayerId
      ? activePhasePlayers.find((p) => p.id === recentExecutedPlayerId)
      : undefined
    return inferAbilitySuggestionReport(pendingPlayerEffectiveRole, {
      recentExecutedPlayerId,
      recentExecutedPlayerName: recentExecutedPlayer?.name,
    })
  }, [pendingPlayerEffectiveRole, match, composer, activePhasePlayers])

  const pendingAbilitySuggestions = pendingAbilityReport.suggestions
  const pendingPlayerAbilityText = pendingAbilityReport.abilityText

  const learnNumberSuffixChips = useMemo(() => {
    const base = LEARN_NUMBER_SUFFIX_PRESETS.filter(Boolean)
    if (suggestedNumberSuffix && !base.includes(suggestedNumberSuffix)) {
      return [suggestedNumberSuffix, ...base]
    }
    if (suggestedNumberSuffix) {
      return [
        suggestedNumberSuffix,
        ...base.filter((item) => item !== suggestedNumberSuffix),
      ]
    }
    return base
  }, [suggestedNumberSuffix])

  const liveStepPreview = useMemo<{
    snippet: string
    icon?: PlayerRecordActionId
  } | null>(() => {
    if (
      recordPicker === 'group-multi-role-picker' &&
      pendingGroupId &&
      pendingGroupActionId &&
      pendingGroupRoleIds.length > 0
    ) {
      const mentions = pendingGroupRoleIds
        .map((id) => match.script.roles.find((r) => r.id === id))
        .filter((r): r is RoleDef => Boolean(r))
        .map((r) => `@${r.name}`)
      if (mentions.length > 0) {
        return {
          snippet: composeGroupSubActionSnippet({
            groupId: pendingGroupId,
            actionId: pendingGroupActionId,
            roleMentions: mentions,
            actorMemberTokens: memberTokensForGroup(pendingGroupId),
          }),
        }
      }
    }
    if (
      recordPicker === 'global-announce-winner-custom' &&
      customWinnerText.trim()
    ) {
      return {
        snippet: composeAnnounceWinnerSnippet({
          optionId: 'custom-wins',
          customAlignment: customWinnerText.trim(),
        }),
      }
    }
    if (!pendingPlayer) return null
    const actorToken = playerMentionToken(pendingPlayer.id)
    if (recordPicker === 'nominate-votes' && pendingNominateOptionId) {
      const nominateOpt = NOMINATE_EXECUTE_OPTIONS.find(
        (o) => o.id === pendingNominateOptionId,
      )
      if (
        nominateOpt &&
        (!nominateOpt.needsTargetPlayer || pendingNominateTargetId)
      ) {
        const votes = Number.parseInt(nominateVoteCount, 10)
        return {
          snippet: composeNominateExecuteSnippet({
            actorName: actorToken,
            optionId: pendingNominateOptionId,
            targetName: pendingNominateTargetId
              ? playerMentionToken(pendingNominateTargetId)
              : undefined,
            votes: Number.isFinite(votes) ? votes : 0,
            voterNames: recordNominateVoters
              ? nominateVoterIds.map(playerMentionToken)
              : undefined,
          }),
          icon: 'nominate-execute',
        }
      }
    }
    if (recordPicker === 'choose-players' && choosePlayerIds.length > 0) {
      const { snippet } = buildChoosePlayersSnippet({
        actorToken,
        targetIds: choosePlayerIds,
        note: chooseNoteText.trim() || undefined,
        followUp: chooseFollowUp,
        syncTargetEffect: chooseSyncTargetEffect,
      })
      return {
        snippet,
        icon: 'choose',
      }
    }
    if (recordPicker === 'choose-custom' && customChooseText.trim()) {
      return {
        snippet: composeChooseSnippet({
          actorName: actorToken,
          optionId: 'choose-custom',
          customText: customChooseText.trim(),
        }),
        icon: 'choose',
      }
    }
    if (recordPicker === 'learn-number' && learnNumberValue.trim()) {
      return {
        snippet: composeLearnSnippet({
          actorName: chainOmitActor ? '' : actorToken,
          optionId: 'learn-number',
          numberValue: learnNumberValue.trim(),
          numberSuffix: learnNumberSuffix.trim() || undefined,
        }),
        icon: 'learn',
      }
    }
    if (recordPicker === 'learn-players' && learnPlayerIds.length > 0) {
      return {
        snippet: composeLearnSnippet({
          actorName: actorToken,
          optionId: 'learn-players',
          targetNames: learnPlayerIds.map(playerMentionToken),
          note: learnNoteText.trim() || undefined,
        }),
        icon: 'learn',
      }
    }
    if (recordPicker === 'learn-roles' && learnRoleIds.length > 0) {
      const mentions = learnRoleIds
        .map((id) => match.script.roles.find((r) => r.id === id))
        .filter((r): r is RoleDef => Boolean(r))
        .map((r) => `@${r.name}`)
      if (mentions.length > 0) {
        return {
          snippet: composeLearnSnippet({
            actorName: chainOmitActor ? '' : actorToken,
            optionId: 'learn-roles',
            roleNames: mentions,
            note: learnNoteText.trim() || undefined,
          }),
          icon: 'learn',
        }
      }
    }
    if (recordPicker === 'learn-custom' && customLearnText.trim()) {
      return {
        snippet: composeLearnSnippet({
          actorName: actorToken,
          optionId: 'learn-custom',
          customText: customLearnText.trim(),
        }),
        icon: 'learn',
      }
    }
    if (
      recordPicker === 'status-anomaly-custom' &&
      pendingStatusOptionId &&
      customStatusText.trim()
    ) {
      return {
        snippet: composeStatusAnomalySnippet({
          actorName: actorToken,
          optionId: pendingStatusOptionId,
          customText: customStatusText.trim(),
        }),
        icon: 'poison-drunk',
      }
    }
    if (
      recordPicker === 'role-change-alignment-custom' &&
      pendingRoleChangeOptionId &&
      pendingAlignmentOptionId &&
      customAlignmentText.trim()
    ) {
      return {
        snippet: composeRoleChangeSnippet({
          actorName: actorToken,
          optionId: pendingRoleChangeOptionId,
          roleName: pendingRoleChangeRole
            ? `@${pendingRoleChangeRole.name}`
            : undefined,
          overrideRoleName: pendingRoleChangeOverrideRole
            ? `@${pendingRoleChangeOverrideRole.name}`
            : undefined,
          alignmentId: pendingAlignmentOptionId,
          customAlignment: customAlignmentText.trim(),
        }),
        icon: 'role-change',
      }
    }
    if (recordPicker === 'claim-role-custom' && customClaimText.trim()) {
      return {
        snippet: composeClaimRoleSnippet({
          actorName: actorToken,
          customClaim: customClaimText.trim(),
        }),
        icon: 'claim-role',
      }
    }
    if (recordPicker === 'gain-ability-custom' && customAbilityText.trim()) {
      return {
        snippet: composeGainAbilitySnippet({
          actorName: actorToken,
          customAbility: customAbilityText.trim(),
        }),
        icon: 'gain-ability',
      }
    }
    if (recordPicker === 'mad-custom' && customMadText.trim()) {
      return {
        snippet: composeMadnessSnippet({
          actorName: actorToken,
          optionId: 'mad-custom',
          customText: customMadText.trim(),
        }),
        icon: 'mad',
      }
    }
    return null
  }, [
    match.script.roles,
    memberTokensForGroup,
    pendingGroupId,
    pendingGroupActionId,
    pendingGroupRoleIds,
    customWinnerText,
    pendingPlayer,
    recordPicker,
    pendingNominateOptionId,
    pendingNominateTargetId,
    nominateVoteCount,
    recordNominateVoters,
    nominateVoterIds,
    choosePlayerIds,
    chooseNoteText,
    chooseFollowUp,
    chooseSyncTargetEffect,
    chainOmitActor,
    customChooseText,
    learnNumberValue,
    learnNumberSuffix,
    learnPlayerIds,
    learnRoleIds,
    learnNoteText,
    customLearnText,
    pendingStatusOptionId,
    customStatusText,
    pendingRoleChangeOptionId,
    pendingAlignmentOptionId,
    customAlignmentText,
    pendingRoleChangeRole,
    pendingRoleChangeOverrideRole,
    customClaimText,
    customAbilityText,
    customMadText,
  ])

  const previewText = liveStepPreview
    ? appendRecordSnippet(text, liveStepPreview.snippet)
    : text
  const previewIcons = liveStepPreview
    ? mergeRecordIcons(draftIcons, liveStepPreview.icon)
    : draftIcons

  function handleCommitDrop(targetPhaseId: string, targetIndex: number) {
    const draggedId = draggingEventId
    setDraggingEventId(null)
    setDropTarget(null)
    if (!draggedId) return
    onReorderEvent(draggedId, targetPhaseId, targetIndex)
  }

  return (
    <div className="flex flex-col gap-0 lg:grid lg:grid-cols-[minmax(17.5rem,22rem)_minmax(0,1fr)] lg:items-start lg:gap-5 xl:grid-cols-[minmax(20.5rem,27.5rem)_minmax(0,1fr)]">
      <div className="sticky top-11 z-10 mb-3 lg:top-14 lg:mb-0 lg:self-start">
        <SeatingStatusPanel
          match={match}
          effectivePlayers={timeline.latestPlayers}
          initialPlayers={timeline.initialPlayers}
          selectedPlayerId={selectedPlayerId || undefined}
          onUpdateStatusOverrides={onUpdateStatusOverrides}
          pickFieldLabel={
            !composer
              ? selectedPhase
                ? `点选记录至「${formatPhaseLabel(selectedPhase.kind, selectedPhase.index)}」`
                : '点选记录玩家动作'
              : composer.mode === 'record'
                ? '点选选择玩家动作'
                : composer.mode === 'image'
                  ? '正在添加图片'
                  : isPlayerLockedCustom
                    ? '点选插入 &玩家引用'
                    : pickField === 'actor' && !isActorLocked
                      ? actorIds.length === 0
                        ? '点选填入行动者（先点 + 添加）'
                        : `点选填入行动者 ${actorSlotIndex + 1}`
                      : targetIds.length === 0
                        ? '点选填入目标（先点 + 添加）'
                        : `点选填入目标 ${targetSlotIndex + 1}`
          }
          onSelectPlayer={(playerId) => {
            const player = match.players.find((p) => p.id === playerId)
            if (!composer) {
              const phaseId = effectiveSelectedPhaseId
              if (!phaseId || !player) return
              setComposer({
                phaseId,
                mode: 'record',
                entryPlayerId: player.id,
              })
              setActorIds([''])
              setActorSlotIndex(0)
              setActionId('')
              setCustomActionText('')
              setCustomActionColor(CUSTOM_ACTION_DEFAULT_COLOR)
              setPickField('target')
              setEndWithPeriod(true)
              setDraftIcons([])
              setDraftImages([])
              setImageUploadError(null)
              setUploadingImages(false)
              setRecordStepHistory([])
              setText('')
              openPlayerActionPicker(player)
              return
            }
            if (composer.mode === 'record') {
              if (!player) return
              const nextEntryPlayerId = resolveEntryPlayerOnSeatClick({
                currentEntryPlayerId: composer.entryPlayerId,
                draftText: text,
                historyLength: recordStepHistory.length,
                clickedPlayerId: player.id,
              })
              if (nextEntryPlayerId !== composer.entryPlayerId) {
                setComposer({ ...composer, entryPlayerId: nextEntryPlayerId })
              }
              openPlayerActionPicker(player)
              return
            }
            if (composer.mode === 'image') {
              return
            }
            if (isPlayerLockedCustom) {
              if (!player) return
              setText((prev) => `${prev}&${player.name}`)
              return
            }
            if (pickField === 'actor' && !isActorLocked) {
              if (actorIds.length === 0) {
                setActorIds([playerId])
                setActorSlotIndex(0)
                return
              }
              setActorAt(actorSlotIndex, playerId)
              return
            }
            if (targetIds.length === 0) {
              setTargetIds([playerId])
              setTargetSlotIndex(0)
              return
            }
            setTargetAt(targetSlotIndex, playerId)
          }}
        />
      </div>

      <div className="min-w-0">
        <div className="grimoire-card relative overflow-hidden">
          <TarotCornerBrackets className="z-10" />
          {eventsByPhase.map(({ phase, events }, index) => {
            const isLast = phase.id === lastPhaseId
            const isSelected = phase.id === effectiveSelectedPhaseId
            const zh = formatPhaseLabel(phase.kind, phase.index)
            const en = formatPhaseEnLabel(phase.kind, phase.index)
            const striped = index % 2 === 1

            const isPhaseDropEnd =
              draggingEventId !== null &&
              dropTarget?.phaseId === phase.id &&
              dropTarget.index === events.length

            return (
              <section
                key={phase.id}
                aria-label={zh}
                data-selected={isSelected ? 'true' : 'false'}
                onDragOver={(e) => {
                  if (!draggingEventId) return
                  e.preventDefault()
                  e.dataTransfer.dropEffect = 'move'
                  if (events.length === 0) {
                    setDropTarget((cur) =>
                      cur?.phaseId === phase.id && cur.index === 0
                        ? cur
                        : { phaseId: phase.id, index: 0 },
                    )
                  }
                }}
                onDrop={(e) => {
                  const id =
                    draggingEventId || e.dataTransfer.getData('text/plain')
                  if (!id) return
                  e.preventDefault()
                  const targetIdx =
                    dropTarget && dropTarget.phaseId === phase.id
                      ? dropTarget.index
                      : events.length
                  setDraggingEventId(null)
                  setDropTarget(null)
                  onReorderEvent(id, phase.id, targetIdx)
                }}
                className={`border-b border-l-[3px] border-b-[var(--line)] px-4 py-4 transition-colors last:border-b-0 ${
                  isSelected
                    ? 'border-l-[var(--accent)] bg-[var(--accent)]/[0.06]'
                    : `border-l-transparent ${
                        striped
                          ? 'bg-[var(--bg-elevated)]'
                          : 'bg-[var(--bg-panel)]'
                      }`
                } ${
                  isPhaseDropEnd && events.length === 0
                    ? 'ring-2 ring-inset ring-[var(--accent)]/60'
                    : ''
                }`}
              >
                <div className="mb-3">
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setSelectedPhaseId(phase.id)}
                    className="group flex min-h-10 w-full items-center justify-between gap-2 rounded-md px-1 py-1 text-left touch-manipulation focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-soft)]"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <PhaseIcon kind={phase.kind} />
                      <span className="font-manuscript text-lg font-semibold leading-tight text-[var(--ink)]">
                        {zh}{' '}
                        <span className="font-sans text-sm font-normal text-[var(--ink-muted)]">
                          {en}
                        </span>
                      </span>
                    </span>
                    <span
                      className={`shrink-0 rounded border px-2 py-0.5 text-xs transition ${
                        isSelected
                          ? 'border-[var(--brass)]/75 bg-[var(--brass)]/12 font-medium text-[var(--accent-soft)]'
                          : 'border-[var(--line)] text-[var(--ink-muted)] group-hover:border-[var(--brass)]/50 group-hover:text-[var(--ink)]'
                      }`}
                    >
                      {isSelected ? '当前选中' : '选中此阶段'}
                    </span>
                  </button>
                </div>

                {events.length > 0 && (
                  <ul className="mb-3 flex flex-col gap-1.5">
                    {events.map((event, eventIdx) => {
                      const icons = readLogIcons(event.payload)
                      const eventImages = readEventImages(event)
                      const isDragging = draggingEventId === event.id
                      const showDropBefore =
                        draggingEventId !== null &&
                        draggingEventId !== event.id &&
                        dropTarget?.phaseId === phase.id &&
                        dropTarget.index === eventIdx
                      const showDropAfter =
                        draggingEventId !== null &&
                        draggingEventId !== event.id &&
                        eventIdx === events.length - 1 &&
                        dropTarget?.phaseId === phase.id &&
                        dropTarget.index === events.length
                      const badgeLabel =
                        !event.text && eventImages.length > 0
                          ? '图片'
                          : (EventTypeRegistry.get(event.typeId)?.label ??
                            event.typeId)
                      return (
                        <li
                          key={event.id}
                          data-testid="event-log-item"
                          data-event-id={event.id}
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.effectAllowed = 'move'
                            e.dataTransfer.setData('text/plain', event.id)
                            setDraggingEventId(event.id)
                          }}
                          onDragEnd={() => {
                            setDraggingEventId(null)
                            setDropTarget(null)
                          }}
                          onDragOver={(e) => {
                            if (!draggingEventId || draggingEventId === event.id) {
                              return
                            }
                            e.preventDefault()
                            e.stopPropagation()
                            e.dataTransfer.dropEffect = 'move'
                            const rect = e.currentTarget.getBoundingClientRect()
                            const insertAfter =
                              e.clientY >= rect.top + rect.height / 2
                            const nextIdx = insertAfter
                              ? eventIdx + 1
                              : eventIdx
                            setDropTarget((cur) =>
                              cur?.phaseId === phase.id && cur.index === nextIdx
                                ? cur
                                : { phaseId: phase.id, index: nextIdx },
                            )
                          }}
                          onDrop={(e) => {
                            e.preventDefault()
                            e.stopPropagation()
                            const id =
                              draggingEventId ||
                              e.dataTransfer.getData('text/plain')
                            if (!id) return
                            const rect = e.currentTarget.getBoundingClientRect()
                            const insertAfter =
                              e.clientY >= rect.top + rect.height / 2
                            const nextIdx = insertAfter
                              ? eventIdx + 1
                              : eventIdx
                            if (draggingEventId) {
                              handleCommitDrop(phase.id, nextIdx)
                            } else {
                              setDraggingEventId(null)
                              setDropTarget(null)
                              onReorderEvent(id, phase.id, nextIdx)
                            }
                          }}
                          className={`relative flex cursor-grab items-start gap-2 rounded-md bg-[var(--bg-deep)]/60 px-2.5 py-2.5 text-sm leading-snug transition active:cursor-grabbing ${
                            isDragging
                              ? 'opacity-45 ring-1 ring-dashed ring-[var(--accent)]'
                              : ''
                          }`}
                        >
                          {showDropBefore && (
                            <span
                              aria-hidden
                              className="pointer-events-none absolute -top-1 left-1 right-1 h-0.5 rounded-full bg-[var(--accent)]"
                            />
                          )}
                          {showDropAfter && (
                            <span
                              aria-hidden
                              className="pointer-events-none absolute -bottom-1 left-1 right-1 h-0.5 rounded-full bg-[var(--accent)]"
                            />
                          )}
                          <span
                            aria-hidden
                            title="按住拖动调整顺序"
                            className="mt-0.5 shrink-0 select-none text-xs leading-none tracking-tighter text-[var(--ink-muted)]/60"
                          >
                            ⋮⋮
                          </span>
                          <div className="min-w-0 flex-1">
                            <div>
                              <span className="mr-2 inline-flex items-center gap-1 align-middle text-xs text-[var(--accent-soft)]">
                                {icons.map((iconId) => (
                                  <PlayerActionIcon
                                    key={`${event.id}-${iconId}`}
                                    id={iconId}
                                    className="size-3.5 text-[var(--accent-soft)]"
                                  />
                                ))}
                                {badgeLabel}
                              </span>
                              {event.text ? (
                                <EventLogText
                                  text={event.text}
                                  roles={match.script.roles}
                                  players={
                                    timeline.playersBeforeEvent.get(event.id) ??
                                    timeline.initialPlayers
                                  }
                                />
                              ) : null}
                            </div>
                            {eventImages.length > 0 && (
                              <div
                                className={`mt-2 grid gap-2 ${
                                  eventImages.length === 1
                                    ? 'max-w-xs grid-cols-1'
                                    : 'max-w-md grid-cols-2'
                                }`}
                              >
                                {eventImages.map((img, imgIdx) => (
                                  <button
                                    key={img.id}
                                    type="button"
                                    onClick={() => setLightboxImage(img)}
                                    className="group relative overflow-hidden rounded-md border border-[var(--line)] bg-black/5 text-left transition-opacity hover:opacity-95 touch-manipulation"
                                    aria-label={`查看大图 ${imgIdx + 1}`}
                                  >
                                    <img
                                      src={img.dataUrl}
                                      alt={img.caption ?? `日志附图 ${imgIdx + 1}`}
                                      className="max-h-44 w-full object-contain"
                                    />
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => setEditingEventId(event.id)}
                              className="min-h-9 shrink-0 rounded-md px-2 text-xs text-[var(--accent-soft)] touch-manipulation hover:bg-[var(--bg-elevated)]"
                              aria-label="编辑这条记录"
                            >
                              编辑
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingDeleteEventId(event.id)}
                              className="min-h-9 shrink-0 rounded-md px-2 text-xs text-[var(--danger)] touch-manipulation hover:bg-[var(--bg-elevated)]"
                              aria-label="删除这条记录"
                            >
                              删除
                            </button>
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                )}
                {draggingEventId && events.length === 0 && (
                  <p className="mb-3 rounded-md border border-dashed border-[var(--accent)]/50 bg-[var(--accent)]/5 px-3 py-2 text-center text-xs text-[var(--accent-soft)]">
                    松手可将记录移至「{zh}」
                  </p>
                )}

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => openComposer(phase.id, 'record')}
                    className="min-h-10 rounded-md border border-[var(--line)] bg-transparent px-3 py-2 text-sm text-[var(--ink)] touch-manipulation"
                  >
                    添加记录
                  </button>
                  <button
                    type="button"
                    onClick={() => openComposer(phase.id, 'custom')}
                    className="min-h-10 rounded-md border border-[var(--line)] bg-transparent px-3 py-2 text-sm text-[var(--ink)] touch-manipulation"
                  >
                    添加自定义文本
                  </button>
                  <button
                    type="button"
                    onClick={() => openComposer(phase.id, 'image')}
                    className="min-h-10 rounded-md border border-[var(--line)] bg-transparent px-3 py-2 text-sm text-[var(--ink)] touch-manipulation"
                  >
                    添加图片
                  </button>
                  {isLast && canDeleteLast && (
                    <button
                      type="button"
                      onClick={() => onRemovePhase(phase.id)}
                      className="min-h-10 rounded-md border border-[var(--line)] bg-transparent px-3 py-2 text-sm text-[var(--danger)] transition hover:border-[var(--danger)]/60 touch-manipulation"
                    >
                      删除本阶段
                    </button>
                  )}
                </div>
              </section>
            )
          })}
        </div>

        <button
          type="button"
          onClick={onAdvancePhase}
          className="mt-4 min-h-12 w-full rounded-xl bg-[var(--bg-elevated)] px-4 py-3 text-base font-medium text-[var(--ink)] ring-1 ring-[var(--line)] touch-manipulation lg:w-auto lg:min-w-[14rem]"
        >
          + 添加游戏阶段
        </button>
      </div>

      {composer && activePhase && (
        <div
          className="fixed inset-0 z-40 flex items-end justify-center p-3 sm:items-center"
          style={{ background: 'var(--overlay)' }}
          role="presentation"
          onClick={() => setComposer(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="phase-composer-title"
            className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-xl border border-[var(--line)] bg-[var(--bg-panel)] p-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <h3
                  id="phase-composer-title"
                  className="text-base font-medium text-[var(--ink)]"
                >
                  {composer.mode === 'image'
                    ? '添加图片'
                    : composer.mode === 'custom'
                      ? '添加自定义文本'
                      : '添加记录'}
                </h3>
                <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                  {formatPhaseLabel(activePhase.kind, activePhase.index)} ·{' '}
                  {formatPhaseEnLabel(activePhase.kind, activePhase.index)}
                  {composer.mode === 'record' && entryPlayer
                    ? ` · ${playerLogLabel(match, entryPlayer)}`
                    : composer.mode === 'custom' && lockedActorPlayer
                      ? ` · ${playerLogLabel(match, lockedActorPlayer)}`
                      : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setComposer(null)}
                className="min-h-10 shrink-0 rounded-md px-2 text-sm text-[var(--ink-muted)] touch-manipulation"
                aria-label="关闭"
              >
                关闭
              </button>
            </div>

            {composer.mode === 'record' ? (
              <>
                <div className="block text-xs text-[var(--ink-muted)]">
                  记录内容
                  <div
                    className="mt-1 min-h-[4.5rem] w-full rounded-md border border-[var(--line)] bg-[var(--bg-deep)] px-2.5 py-2 text-base leading-snug text-[var(--ink)] sm:text-sm"
                    aria-live="polite"
                  >
                    {previewText.trim() ? (
                      <span className="inline-flex flex-wrap items-center gap-1">
                        {previewIcons.map((iconId) => (
                          <PlayerActionIcon
                            key={iconId}
                            id={iconId}
                            className="size-3.5 text-[var(--accent-soft)]"
                          />
                        ))}
                        <EventLogText
                          text={formatRecordFinalText(
                            previewText,
                            endWithPeriod,
                          )}
                          roles={match.script.roles}
                          players={activePhasePlayers}
                        />
                      </span>
                    ) : (
                      <span className="text-[var(--ink-muted)]">
                        请选择或输入记录内容…
                      </span>
                    )}
                  </div>
                </div>
                <label className="mt-2 flex items-center gap-2 text-xs text-[var(--ink-muted)]">
                  <input
                    type="checkbox"
                    checked={endWithPeriod}
                    onChange={(e) => setEndWithPeriod(e.target.checked)}
                    className="size-4 accent-[var(--accent)]"
                  />
                  句号结尾
                </label>

                <p className="mt-3 mb-2 text-xs text-[var(--ink-muted)]">
                  {recordPicker === 'ready'
                    ? '确认上方预览内容无误后直接写入，也可返回上一级修改、编辑原文或继续追加'
                    : recordPicker === 'group-menu' && pendingGroup
                      ? `${pendingGroup.label} — 点一项继续，或返回改选其他对象`
                      : recordPicker === 'group-submenu' &&
                          pendingGroup &&
                          pendingGroupParentAction
                        ? `${pendingGroup.label} · ${pendingGroupParentAction.label} — 点一项继续`
                        : recordPicker === 'group-player-target' &&
                            pendingGroup &&
                            pendingGroupAction
                          ? `${pendingGroup.label} · ${pendingGroupAction.playerPrompt ?? '点选相关玩家'}`
                          : recordPicker === 'group-role-picker' &&
                              pendingGroup &&
                              pendingGroupAction
                            ? pendingGroupTargetPlayer
                              ? `${pendingGroup.label} · 已选「${playerLogLabel(match, pendingGroupTargetPlayer)}」— ${pendingGroupAction.rolePrompt ?? '点选剧本角色'}`
                              : `${pendingGroup.label} · ${pendingGroupAction.rolePrompt ?? '点选剧本角色'}`
                            : recordPicker === 'group-multi-role-picker' &&
                                pendingGroup &&
                                pendingGroupAction
                              ? `${pendingGroup.label} · ${pendingGroupAction.rolePrompt ?? '点选剧本角色'}`
                              : recordPicker === 'global-announce-winner'
                                ? '宣布胜负 — 选择获胜阵营或平局'
                                : recordPicker ===
                                    'global-announce-winner-custom'
                                  ? '宣布胜负 · 填写自定义获胜阵营后可直接写入记录'
                                  : recordPicker === 'global-field-stats'
                                    ? '插入场上信息统计报告 — 选择要生成的统计内容'
                                    : recordPicker === 'nominate-execute' &&
                                        pendingPlayer
                                      ? `${playerLogLabel(match, pendingPlayer)} · 提名/处决 — 点一项继续`
                                      : recordPicker === 'nominate-target' &&
                                          pendingPlayer
                                        ? `${playerLogLabel(match, pendingPlayer)}提名谁？ — 点选被提名玩家`
                                        : recordPicker === 'nominate-votes'
                                          ? '选择本次提名票数（可选记录投票玩家）后可直接写入记录'
                                          : recordPicker === 'choose' &&
                                              pendingPlayer
                                            ? `${playerLogLabel(match, pendingPlayer)} · 选择 — 点选常用的能力选择格式`
                                            : recordPicker ===
                                                  'choose-players' &&
                                                pendingPlayer
                                              ? `${playerLogLabel(match, pendingPlayer)}选择了哪些玩家？ — 可多选，支持附加简短说明`
                                              : recordPicker ===
                                                    'choose-role' &&
                                                  pendingPlayer
                                                ? `${playerLogLabel(match, pendingPlayer)}选择了哪个角色？ — 点选剧本角色`
                                                : recordPicker ===
                                                      'choose-player-role-target' &&
                                                    pendingPlayer
                                                  ? `${playerLogLabel(match, pendingPlayer)} · 第 1 步：点选目标玩家`
                                                  : recordPicker ===
                                                        'choose-player-role-role' &&
                                                      pendingPlayer
                                                    ? `${playerLogLabel(match, pendingPlayer)} · 第 2 步：点选角色`
                                                    : recordPicker ===
                                                          'choose-custom' &&
                                                        pendingPlayer
                                                      ? `${playerLogLabel(match, pendingPlayer)} · 填写选择内容后可直接写入记录`
                                                      : recordPicker ===
                                                            'learn' &&
                                                          pendingPlayer
                                                        ? `${playerLogLabel(match, pendingPlayer)} · 得知 — 点选常用的信息得知格式`
                                                        : recordPicker ===
                                                              'learn-number' &&
                                                            pendingPlayer
                                                          ? `${playerLogLabel(match, pendingPlayer)}得知了什么数字？ — 可选附加单位说明`
                                                          : recordPicker ===
                                                                'learn-yes-no' &&
                                                              pendingPlayer
                                                            ? `${playerLogLabel(match, pendingPlayer)}得知了「是」还是「否」？`
                                                            : recordPicker ===
                                                                  'learn-player-is-role-target' &&
                                                                pendingPlayer
                                                              ? `${playerLogLabel(match, pendingPlayer)} · 第 1 步：点选得知的玩家`
                                                              : recordPicker ===
                                                                    'learn-player-is-role-role' &&
                                                                  pendingPlayer
                                                                ? `${playerLogLabel(match, pendingPlayer)} · 第 2 步：点选该玩家对应的角色`
                                                                : recordPicker ===
                                                                      'learn-two-players-targets' &&
                                                                    pendingPlayer
                                                                  ? `${playerLogLabel(match, pendingPlayer)} · 第 1 步：点选两名玩家（已选 ${learnPlayerIds.length}/2）`
                                                                  : recordPicker ===
                                                                        'learn-two-players-role' &&
                                                                      pendingPlayer
                                                                    ? `${playerLogLabel(match, pendingPlayer)} · 第 2 步：点选得知的角色`
                                                                    : recordPicker ===
                                                                          'learn-players' &&
                                                                        pendingPlayer
                                                                      ? `${playerLogLabel(match, pendingPlayer)}得知了哪些玩家？ — 可多选`
                                                                      : recordPicker ===
                                                                            'learn-roles' &&
                                                                          pendingPlayer
                                                                        ? `${playerLogLabel(match, pendingPlayer)}得知了哪些角色？ — 可多选`
                                                                        : recordPicker ===
                                                                              'learn-alignment' &&
                                                                            pendingPlayer
                                                                          ? `${playerLogLabel(match, pendingPlayer)}得知了阵营 — 可先选对应玩家或直接点阵营`
                                                                          : recordPicker ===
                                                                                'learn-custom' &&
                                                                              pendingPlayer
                                                                            ? `${playerLogLabel(match, pendingPlayer)} · 填写得知内容后可直接写入记录`
                                          : recordPicker === 'status-anomaly' &&
                                              pendingPlayer
                                            ? `${playerLogLabel(match, pendingPlayer)} · 状态异常（中毒/醉酒/疯狂等） — 点一项继续`
                                            : recordPicker ===
                                                  'status-anomaly-custom' &&
                                                pendingPlayer
                                              ? `${playerLogLabel(match, pendingPlayer)} · 填写自定义状态后可直接写入记录`
                                              : recordPicker ===
                                                    'death-revive' &&
                                                  pendingPlayer
                                                ? `${playerLogLabel(match, pendingPlayer)} · 死亡/不会死亡/复活 — 点一项继续`
                                                : recordPicker ===
                                                      'death-revive-option' &&
                                                    pendingPlayer &&
                                                    pendingDeathReviveCategory
                                                  ? `${playerLogLabel(match, pendingPlayer)} · ${pendingDeathReviveCategory.label} — 点一项继续`
                                                  : recordPicker ===
                                                        'death-revive-target' &&
                                                      pendingPlayer &&
                                                      pendingDeathReviveOption
                                                    ? `${playerLogLabel(match, pendingPlayer)}${pendingDeathReviveOption.targetPrompt ?? ' — 点选相关玩家'}`
                                                    : recordPicker ===
                                                          'role-change' &&
                                                        pendingPlayer
                                                      ? `${playerLogLabel(match, pendingPlayer)} · 角色/阵营变化 — 点一项继续`
                                                      : recordPicker ===
                                                            'role-change-role' &&
                                                          pendingPlayer
                                                        ? `${playerLogLabel(match, pendingPlayer)} · 选择剧本角色`
                                                        : recordPicker ===
                                                              'role-change-alignment' &&
                                                            pendingPlayer
                                                          ? pendingRoleChangeRole
                                                            ? pendingRoleChangeOverrideRole
                                                              ? `${playerLogLabel(match, pendingPlayer)} · 已选「${pendingRoleChangeOverrideRole.name}（以为自己是${pendingRoleChangeRole.name}）」— 选择阵营`
                                                              : `${playerLogLabel(match, pendingPlayer)} · 已选「${pendingRoleChangeRole.name}」— 选择阵营`
                                                            : `${playerLogLabel(match, pendingPlayer)} · 选择阵营`
                                                          : recordPicker ===
                                                                'role-change-alignment-custom' &&
                                                              pendingPlayer
                                                            ? `${playerLogLabel(match, pendingPlayer)} · 填写自定义阵营后可直接写入记录`
                                                            : recordPicker ===
                                                                  'claim-role-picker' &&
                                                                pendingPlayer
                                                              ? `${playerLogLabel(match, pendingPlayer)} · 声称自己是哪个角色？ — 点选剧本角色或自定义`
                                                              : recordPicker ===
                                                                    'claim-role-custom' &&
                                                                  pendingPlayer
                                                                ? `${playerLogLabel(match, pendingPlayer)} · 填写自定义声称内容后可直接写入记录`
                                                                : recordPicker ===
                                                                      'gain-ability-picker' &&
                                                                    pendingPlayer
                                                                  ? `${playerLogLabel(match, pendingPlayer)} · 获得能力 — 点选角色能力或自定义`
                                                                  : recordPicker ===
                                                                        'gain-ability-custom' &&
                                                                      pendingPlayer
                                                                    ? `${playerLogLabel(match, pendingPlayer)} · 填写获得的能力名称后可直接写入记录`
                                                                    : recordPicker ===
                                                                          'mad' &&
                                                                        pendingPlayer
                                                                      ? `${playerLogLabel(match, pendingPlayer)} · 状态异常 › 疯狂 — 点一项继续`
                                                                      : recordPicker ===
                                                                            'mad-role' &&
                                                                          pendingPlayer
                                                                        ? `${playerLogLabel(match, pendingPlayer)} · 疯狂自己是哪个角色？ — 点选剧本角色`
                                                                        : recordPicker ===
                                                                              'mad-target' &&
                                                                            pendingPlayer
                                                                          ? `${playerLogLabel(match, pendingPlayer)} · 疯狂哪名玩家是邪恶的？ — 点选玩家`
                                                                          : recordPicker ===
                                                                                'mad-custom' &&
                                                                              pendingPlayer
                                                                            ? `${playerLogLabel(match, pendingPlayer)} · 填写疯狂内容后可直接写入记录`
                                                                    : recordPicker ===
                                                                          'player' &&
                                                                        pendingPlayer
                                                                      ? `${playerLogLabel(match, pendingPlayer)} · 选择记录动作 — 点一项继续`
                                                                      : text.trim()
                                                                        ? '选择要追加的群体记录或全局功能'
                                                                        : '选择说书人/群体记录或全局功能（单人记录可直接点选左侧圆桌座位）'}
                </p>

                {recordPicker === 'group-menu' && pendingGroup ? (
                  <div className="overflow-hidden rounded-md border border-[var(--line)]">
                    {isFactionGroupId(pendingGroup.id) && (
                      <div className="border-b border-[var(--line)] bg-[var(--bg-elevated)]/60 px-3 py-2 text-xs text-[var(--ink-muted)]">
                        <span>包含玩家：</span>
                        {(() => {
                          const tokens = memberTokensForGroup(pendingGroup.id)
                          if (tokens.length === 0) {
                            return <span>暂无已指派玩家</span>
                          }
                          return (
                            <EventLogText
                              text={tokens.join('、')}
                              roles={match.script.roles}
                              players={activePhasePlayers}
                            />
                          )
                        })()}
                      </div>
                    )}
                    {(GROUP_SUB_ACTIONS[pendingGroup.id] ?? []).map(
                      (opt, i) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => pickGroupSubAction(opt)}
                          className={`flex min-h-12 w-full items-center justify-between px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation ${
                            i > 0 ? 'border-t border-[var(--line)]' : ''
                          } bg-[var(--bg-deep)]/40`}
                        >
                          <span>{opt.label}</span>
                          {opt.kind === 'sub-menu' && (
                            <span
                              aria-hidden
                              className="text-xs text-[var(--ink-muted)]"
                            >
                              ›
                            </span>
                          )}
                        </button>
                      ),
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        clearPendingSteps()
                        setRecordPicker('root')
                      }}
                      className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
                    >
                      返回对象选择
                    </button>
                  </div>
                ) : recordPicker === 'group-submenu' &&
                  pendingGroup &&
                  pendingGroupParentAction?.children ? (
                  <div className="overflow-hidden rounded-md border border-[var(--line)]">
                    {pendingGroupParentAction.children.map((opt, i) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => pickGroupSubAction(opt)}
                        className={`flex min-h-12 w-full items-center px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation ${
                          i > 0 ? 'border-t border-[var(--line)]' : ''
                        } bg-[var(--bg-deep)]/40`}
                      >
                        {opt.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        setPendingGroupParentActionId(null)
                        setPendingGroupActionId(null)
                        setRecordPicker('group-menu')
                      }}
                      className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
                    >
                      返回{pendingGroup.label}
                    </button>
                  </div>
                ) : recordPicker === 'group-player-target' && pendingGroup ? (
                  <div className="overflow-hidden rounded-md border border-[var(--line)]">
                    {sortedPlayers.length > 0 ? (
                      sortedPlayers.map((p, i) => {
                        const role = match.script.roles.find(
                          (r) => r.id === p.roleId,
                        )
                        const color = resolvePlayerMentionColor(
                          role,
                          p.alignment,
                          p.alignmentColor,
                        )
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => pickGroupTargetPlayer(p)}
                            className={`flex min-h-12 w-full items-center px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation ${
                              i > 0 ? 'border-t border-[var(--line)]' : ''
                            } bg-[var(--bg-deep)]/40`}
                            style={color ? { color } : undefined}
                          >
                            {playerOptionLabel(match, p)}
                          </button>
                        )
                      })
                    ) : (
                      <p className="bg-[var(--bg-deep)]/40 px-3 py-3 text-xs text-[var(--ink-muted)]">
                        当前圆桌尚无玩家，请先在「圆桌」添加玩家
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setPendingGroupActionId(null)
                        setPendingGroupTargetPlayerId(null)
                        setRecordPicker(
                          pendingGroupParentActionId
                            ? 'group-submenu'
                            : 'group-menu',
                        )
                      }}
                      className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
                    >
                      返回{pendingGroupParentAction?.label ?? pendingGroup.label}
                    </button>
                  </div>
                ) : recordPicker === 'group-role-picker' && pendingGroup ? (
                  <div className="overflow-hidden rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40">
                    <div className="p-3">
                      {match.script.roles.length > 0 ? (
                        <>
                          <label className="mb-2.5 block text-xs">
                            <span className="sr-only">搜索剧本角色</span>
                            <input
                              type="search"
                              enterKeyHint="search"
                              autoComplete="off"
                              autoCorrect="off"
                              spellCheck={false}
                              placeholder="搜索角色名…"
                              value={roleChangeQuery}
                              onChange={(e) =>
                                setRoleChangeQuery(e.target.value)
                              }
                              className="min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-base text-[var(--ink)] sm:text-sm"
                            />
                          </label>
                          <div className="flex max-h-60 flex-col gap-2.5 overflow-y-auto pr-0.5">
                            {groupedScriptRoles.map(([faction, list]) => (
                              <div key={faction}>
                                <p className="mb-1 text-xs text-[var(--ink-muted)]">
                                  {FACTION_LABEL[
                                    faction as RoleDef['faction']
                                  ] ?? faction}
                                </p>
                                <div className="flex flex-wrap gap-1.5">
                                  {list.map((role) => (
                                    <button
                                      key={role.id}
                                      type="button"
                                      onClick={() => pickGroupRole(role)}
                                      className="min-h-9 rounded-md touch-manipulation"
                                    >
                                      <RoleChip role={role} />
                                    </button>
                                  ))}
                                </div>
                              </div>
                            ))}
                            {groupedScriptRoles.length === 0 && (
                              <p className="text-xs text-[var(--ink-muted)]">
                                没有匹配「{roleChangeQuery.trim()}」的角色
                              </p>
                            )}
                          </div>
                        </>
                      ) : (
                        <p className="text-xs text-[var(--ink-muted)]">
                          当前脚本没有角色 — 请先在「圆桌」导入脚本 JSON
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setRoleChangeQuery('')
                        if (pendingGroupAction?.kind === 'pick-player-then-role') {
                          setPendingGroupTargetPlayerId(null)
                          setRecordPicker('group-player-target')
                        } else {
                          setPendingGroupActionId(null)
                          setRecordPicker(
                            pendingGroupParentActionId
                              ? 'group-submenu'
                              : 'group-menu',
                          )
                        }
                      }}
                      className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
                    >
                      {pendingGroupAction?.kind === 'pick-player-then-role'
                        ? '返回玩家列表'
                        : `返回${pendingGroupParentAction?.label ?? pendingGroup.label}`}
                    </button>
                  </div>
                ) : recordPicker === 'group-multi-role-picker' &&
                  pendingGroup &&
                  pendingGroupAction ? (
                  <div className="overflow-hidden rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40">
                    <div className="p-3">
                      {match.script.roles.length > 0 ? (
                        <>
                          <div className="mb-2 flex items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
                            <span>
                              已选 {pendingGroupRoleIds.length} /{' '}
                              {pendingGroupAction.maxRoles ?? 3} 个角色
                            </span>
                            {pendingGroupRoleIds.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setPendingGroupRoleIds([])}
                                className="text-[var(--accent-soft)] touch-manipulation"
                              >
                                清空已选
                              </button>
                            )}
                          </div>
                          <label className="mb-2.5 block text-xs">
                            <span className="sr-only">搜索剧本角色</span>
                            <input
                              type="search"
                              enterKeyHint="search"
                              autoComplete="off"
                              autoCorrect="off"
                              spellCheck={false}
                              placeholder="搜索角色名…"
                              value={roleChangeQuery}
                              onChange={(e) =>
                                setRoleChangeQuery(e.target.value)
                              }
                              className="min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-base text-[var(--ink)] sm:text-sm"
                            />
                          </label>
                          <div className="flex max-h-52 flex-col gap-2.5 overflow-y-auto pr-0.5">
                            {groupedScriptRoles.map(([faction, list]) => (
                              <div key={faction}>
                                <p className="mb-1 text-xs text-[var(--ink-muted)]">
                                  {FACTION_LABEL[
                                    faction as RoleDef['faction']
                                  ] ?? faction}
                                </p>
                                <div className="flex flex-wrap gap-1.5">
                                  {list.map((role) => {
                                    const selected =
                                      pendingGroupRoleIds.includes(role.id)
                                    const limitReached =
                                      !selected &&
                                      pendingGroupRoleIds.length >=
                                        (pendingGroupAction.maxRoles ?? 3)
                                    return (
                                      <button
                                        key={role.id}
                                        type="button"
                                        disabled={limitReached}
                                        aria-pressed={selected}
                                        onClick={() =>
                                          toggleGroupMultiRole(
                                            role.id,
                                            pendingGroupAction.maxRoles ?? 3,
                                          )
                                        }
                                        className={`min-h-9 rounded-md border px-0.5 py-0.5 touch-manipulation disabled:opacity-45 ${
                                          selected
                                            ? 'border-[var(--accent-soft)] bg-[var(--bg-elevated)]'
                                            : 'border-transparent'
                                        }`}
                                      >
                                        <RoleChip role={role} />
                                      </button>
                                    )
                                  })}
                                </div>
                              </div>
                            ))}
                          </div>
                        </>
                      ) : (
                        <p className="text-xs text-[var(--ink-muted)]">
                          当前脚本没有角色 — 请先在「圆桌」导入脚本 JSON
                        </p>
                      )}
                      <button
                        type="button"
                        disabled={pendingGroupRoleIds.length === 0}
                        onClick={() => confirmGroupMultiRoles(true)}
                        className="mt-3 min-h-11 w-full rounded-md bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white touch-manipulation disabled:opacity-50"
                      >
                        写入记录
                      </button>
                      <div className="mt-2 grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          disabled={pendingGroupRoleIds.length === 0}
                          onClick={() => confirmGroupMultiRoles(false)}
                          className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink)] touch-manipulation disabled:opacity-50"
                        >
                          加入草稿继续编辑
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPendingGroupRoleIds([])
                            setPendingGroupActionId(null)
                            setRoleChangeQuery('')
                            setRecordPicker('group-menu')
                          }}
                          className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
                        >
                          返回{pendingGroup.label}
                        </button>
                      </div>
                    </div>
                  </div>
                ) : recordPicker === 'global-announce-winner' ? (
                  <div className="overflow-hidden rounded-md border border-[var(--line)]">
                    {ANNOUNCE_WINNER_OPTIONS.map((opt, i) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => pickAnnounceWinnerOption(opt)}
                        className={`flex min-h-12 w-full items-center px-3 py-2.5 text-left text-sm touch-manipulation ${
                          i > 0 ? 'border-t border-[var(--line)]' : ''
                        } bg-[var(--bg-deep)]/40 ${toneClass(opt.tone)}`}
                      >
                        {opt.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        clearPendingSteps()
                        setRecordPicker('root')
                      }}
                      className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
                    >
                      返回对象选择
                    </button>
                  </div>
                ) : recordPicker === 'global-announce-winner-custom' ? (
                  <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
                    <label className="block text-xs text-[var(--ink-muted)]">
                      自定义获胜阵营（末尾自动补全「阵营」）
                      <input
                        type="text"
                        autoFocus
                        className="mt-1 min-h-11 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-2 text-base text-[var(--ink)] sm:text-sm"
                        placeholder="例如：中立（自动记为中立阵营获胜）"
                        value={customWinnerText}
                        onChange={(e) => setCustomWinnerText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            confirmCustomWinner(true)
                          }
                        }}
                      />
                    </label>
                    {customWinnerText.trim() && (
                      <p className="mt-2 flex items-center gap-1.5 text-xs text-[var(--ink-muted)]">
                        <span>将记为</span>
                        <span
                          className="inline-flex items-center gap-1 font-medium"
                          style={{
                            color: previewCustomAlignmentColor(
                              customWinnerText,
                              timeline.customAlignmentColors,
                            ),
                          }}
                        >
                          <span
                            aria-hidden
                            className="inline-block size-2.5 rounded-full"
                            style={{
                              backgroundColor: previewCustomAlignmentColor(
                                customWinnerText,
                                timeline.customAlignmentColors,
                              ),
                            }}
                          />
                          {normalizeCustomAlignmentLabel(customWinnerText)}获胜
                        </span>
                      </p>
                    )}
                    <button
                      type="button"
                      disabled={!customWinnerText.trim()}
                      onClick={() => confirmCustomWinner(true)}
                      className="mt-3 min-h-11 w-full rounded-md bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white touch-manipulation disabled:opacity-50"
                    >
                      写入记录
                    </button>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={!customWinnerText.trim()}
                        onClick={() => confirmCustomWinner(false)}
                        className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink)] touch-manipulation disabled:opacity-50"
                      >
                        加入草稿继续编辑
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCustomWinnerText('')
                          setRecordPicker('global-announce-winner')
                        }}
                        className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
                      >
                        返回宣布胜负
                      </button>
                    </div>
                  </div>
                ) : recordPicker === 'global-field-stats' ? (
                  <div className="overflow-hidden rounded-md border border-[var(--line)]">
                    {FIELD_STATS_REPORT_OPTIONS.map((opt, i) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => pickFieldStatsReportOption(opt.id)}
                        className={`flex min-h-12 w-full items-center px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation ${
                          i > 0 ? 'border-t border-[var(--line)]' : ''
                        } bg-[var(--bg-deep)]/40`}
                      >
                        {opt.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        clearPendingSteps()
                        setRecordPicker('root')
                      }}
                      className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
                    >
                      返回对象选择
                    </button>
                  </div>
                ) : recordPicker === 'nominate-execute' ? (
                  <div className="overflow-hidden rounded-md border border-[var(--line)]">
                    {NOMINATE_EXECUTE_OPTIONS.map((opt, i) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => pickNominateExecuteOption(opt)}
                        className={`flex min-h-12 w-full items-center px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation ${
                          i > 0 ? 'border-t border-[var(--line)]' : ''
                        } bg-[var(--bg-deep)]/40`}
                      >
                        {opt.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        setPendingNominateOptionId(null)
                        setRecordPicker('player')
                      }}
                      className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
                    >
                      返回动作选择
                    </button>
                  </div>
                ) : recordPicker === 'nominate-target' ? (
                  <div className="overflow-hidden rounded-md border border-[var(--line)]">
                    {sortedPlayers.map((p, i) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => pickNominateTarget(p)}
                        className={`flex min-h-12 w-full items-center px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation ${
                          i > 0 ? 'border-t border-[var(--line)]' : ''
                        } bg-[var(--bg-deep)]/40`}
                      >
                        {playerOptionLabel(match, p)}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        setPendingNominateTargetId(null)
                        setRecordPicker('nominate-execute')
                      }}
                      className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
                    >
                      返回提名/处决
                    </button>
                  </div>
                ) : recordPicker === 'nominate-votes' ? (
                  <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
                    <p className="mb-2 text-sm text-[var(--ink)]">
                      {pendingPlayer
                        ? playerLogLabel(match, pendingPlayer)
                        : '行动者'}
                      提名了
                      {pendingNominateOptionId === 'nominate-storyteller'
                        ? '说书人'
                        : pendingNominateTargetId
                          ? (() => {
                              const t = activePhasePlayers.find(
                                (p) => p.id === pendingNominateTargetId,
                              )
                              return t ? playerLogLabel(match, t) : '玩家'
                            })()
                          : '玩家'}
                    </p>
                    <label className="block text-xs text-[var(--ink-muted)]">
                      票数
                      <input
                        type="number"
                        min={0}
                        inputMode="numeric"
                        className="mt-1 min-h-11 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-2 text-base text-[var(--ink)] sm:text-sm"
                        value={nominateVoteCount}
                        onChange={(e) => setNominateVoteCount(e.target.value)}
                      />
                    </label>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setNominateVoteCount(String(n))}
                          className={`min-h-9 min-w-9 rounded-md border px-2 text-sm touch-manipulation ${
                            nominateVoteCount === String(n)
                              ? 'border-[var(--accent-soft)] bg-[var(--bg-elevated)] text-[var(--accent-soft)]'
                              : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink)]'
                          }`}
                        >
                          {n}
                        </button>
                      ))}
                    </div>

                    <div className="mt-3 rounded-md border border-[var(--line)] bg-[var(--bg-panel)]/70 p-2.5">
                      <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--ink)] select-none">
                        <input
                          type="checkbox"
                          checked={recordNominateVoters}
                          onChange={(e) => {
                            const checked = e.target.checked
                            setRecordNominateVoters(checked)
                            if (!checked) {
                              setNominateVoterIds([])
                            }
                          }}
                          className="size-4 accent-[var(--accent)]"
                        />
                        <span>记录投票玩家</span>
                        <span className="font-normal text-[var(--ink-muted)]">
                          （可选，同步展示在记录中）
                        </span>
                      </label>

                      {recordNominateVoters && (
                        <div className="mt-2.5 border-t border-[var(--line)] pt-2.5">
                          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--ink-muted)]">
                            <span>已勾选 {nominateVoterIds.length} 人</span>
                            <div className="flex items-center gap-2">
                              {nominateVoteCount !==
                                String(nominateVoterIds.length) && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setNominateVoteCount(
                                      String(nominateVoterIds.length),
                                    )
                                  }
                                  className="text-[var(--accent-soft)] underline-offset-2 hover:underline touch-manipulation"
                                >
                                  同步票数为 {nominateVoterIds.length}
                                </button>
                              )}
                              {nominateVoterIds.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (
                                      nominateVoteCount ===
                                      String(nominateVoterIds.length)
                                    ) {
                                      setNominateVoteCount('0')
                                    }
                                    setNominateVoterIds([])
                                  }}
                                  className="text-[var(--ink-muted)] hover:text-[var(--ink)] touch-manipulation"
                                >
                                  清空
                                </button>
                              )}
                            </div>
                          </div>
                          {sortedPlayers.length > 0 ? (
                            <div className="grid max-h-48 grid-cols-1 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-2">
                              {sortedPlayers.map((p) => {
                                const checked = nominateVoterIds.includes(p.id)
                                const role = match.script.roles.find(
                                  (r) => r.id === p.roleId,
                                )
                                const color = resolvePlayerMentionColor(
                                  role,
                                  p.alignment,
                                  p.alignmentColor,
                                )
                                return (
                                  <label
                                    key={p.id}
                                    className={`flex min-h-9 cursor-pointer items-center gap-2 rounded-md border px-2 py-1.5 text-xs select-none transition ${
                                      checked
                                        ? 'border-[var(--accent-soft)] bg-[var(--bg-elevated)]'
                                        : 'border-[var(--line)] bg-[var(--bg-deep)]/50'
                                    }`}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() => toggleNominateVoter(p.id)}
                                      className="size-3.5 shrink-0 accent-[var(--accent)]"
                                    />
                                    <span
                                      className="truncate"
                                      style={color ? { color } : undefined}
                                    >
                                      {playerOptionLabel(match, p)}
                                    </span>
                                  </label>
                                )
                              })}
                            </div>
                          ) : (
                            <p className="text-xs text-[var(--ink-muted)]">
                              当前圆桌尚无玩家
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => confirmNominateVotes(true)}
                      className="mt-3 min-h-11 w-full rounded-md bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white touch-manipulation"
                    >
                      写入记录
                    </button>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => confirmNominateVotes(false)}
                        className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink)] touch-manipulation"
                      >
                        加入草稿继续编辑
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setNominateVoteCount('0')
                          setRecordNominateVoters(false)
                          setNominateVoterIds([])
                          if (
                            pendingNominateOptionId === 'nominate-storyteller'
                          ) {
                            setPendingNominateOptionId(null)
                            setRecordPicker('nominate-execute')
                          } else {
                            setRecordPicker('nominate-target')
                          }
                        }}
                        className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
                      >
                        {pendingNominateOptionId === 'nominate-storyteller'
                          ? '返回提名/处决'
                          : '返回玩家列表'}
                      </button>
                    </div>
                  </div>
                ) : recordPicker === 'choose' ? (
                  <div className="overflow-hidden rounded-md border border-[var(--line)]">
                    {CHOOSE_OPTIONS.map((opt, i) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => pickChooseOption(opt)}
                        className={`flex min-h-12 w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation ${
                          i > 0 ? 'border-t border-[var(--line)]' : ''
                        } bg-[var(--bg-deep)]/40`}
                      >
                        <span className="min-w-0">
                          <span className="block">{opt.label}</span>
                          {opt.hint && (
                            <span className="block text-[11px] text-[var(--ink-muted)]">
                              {opt.hint}
                            </span>
                          )}
                        </span>
                        <span
                          aria-hidden
                          className="shrink-0 text-xs text-[var(--ink-muted)]"
                        >
                          ›
                        </span>
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        setPendingChooseOptionId(null)
                        setRecordPicker('player')
                      }}
                      className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
                    >
                      返回动作选择
                    </button>
                  </div>
                ) : recordPicker === 'choose-players' ? (
                  <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
                    <div className="mb-2 flex items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
                      <span>
                        已选 {choosePlayerIds.length}
                        {chooseExpectedCount !== null
                          ? ` / ${chooseExpectedCount}`
                          : ''}{' '}
                        名玩家
                        {isChooseWizardFollowUp(chooseFollowUp) &&
                          !chooseFollowUp.condition &&
                          chooseExpectedCount !== null &&
                          !chooseNoteText.trim() && (
                            <span className="ml-1.5 text-[11px] text-[var(--accent-soft)]">
                              （选满后自动进入下一步）
                            </span>
                          )}
                      </span>
                      {choosePlayerIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setChoosePlayerIds([])
                            if (chooseFollowUp?.condition) {
                              setChooseSyncTargetEffect(false)
                            }
                          }}
                          className="text-[var(--accent-soft)] touch-manipulation"
                        >
                          清空已选
                        </button>
                      )}
                    </div>
                    <div className="grid max-h-52 grid-cols-1 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-2">
                      {sortedPlayers.map((p) => {
                        const selected = choosePlayerIds.includes(p.id)
                        const role = match.script.roles.find(
                          (r) => r.id === p.roleId,
                        )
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
                            onClick={() => toggleChoosePlayer(p.id)}
                            className={`flex min-h-10 items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left text-xs touch-manipulation transition ${
                              selected
                                ? 'border-[var(--accent-soft)] bg-[var(--bg-elevated)] font-medium'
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
                                #{choosePlayerIds.indexOf(p.id) + 1}
                              </span>
                            )}
                          </button>
                        )
                      })}
                    </div>
                    {isChooseWizardFollowUp(chooseFollowUp) &&
                      chooseFollowUp.condition && (
                        <div className="mt-3 rounded-md border border-[var(--accent-soft)]/35 bg-[var(--bg-elevated)]/70 px-2.5 py-2 text-xs text-[var(--ink-muted)]">
                          <span className="font-medium text-[var(--accent-soft)]">
                            条件生效 · {chooseFollowUp.condition.label}
                          </span>
                          <p className="mt-0.5 text-[11px] leading-relaxed">
                            满足条件时点下方「下一步」补记得知结果，未满足时点「仅写入选择」即可。
                          </p>
                        </div>
                      )}
                    {isChooseTargetEffectFollowUp(chooseFollowUp) && (
                      <div
                        className={`mt-3 rounded-md border px-2.5 py-2 transition ${
                          chooseConditionEval?.status === 'met'
                            ? 'border-[var(--good)]/55 bg-[var(--good)]/10'
                            : 'border-[var(--accent-soft)]/35 bg-[var(--bg-elevated)]/70'
                        }`}
                      >
                        <label className="flex min-h-8 cursor-pointer items-center gap-2 text-xs text-[var(--ink)]">
                          <input
                            type="checkbox"
                            checked={chooseSyncTargetEffect}
                            onChange={(e) =>
                              setChooseSyncTargetEffect(e.target.checked)
                            }
                            className="size-4 shrink-0 accent-[var(--accent)]"
                          />
                          <span>
                            {chooseFollowUp.kind === 'custom-effect'
                              ? chooseFollowUp.checkboxLabel
                              : chooseFollowUp.kind === 'actor-died'
                                ? '同步追加「自己死亡了」（触发条件时勾选）'
                                : chooseFollowUp.kind === 'target-poisoned'
                                  ? '同步追加「所选玩家中毒了」'
                                  : chooseFollowUp.kind === 'target-drunk'
                                    ? '同步追加「所选玩家醉酒了」'
                                    : chooseFollowUp.kind === 'target-revived'
                                      ? '同步追加「所选玩家复活了」（未复活时可取消）'
                                      : '同步追加「所选玩家死亡了」（未击杀时可取消）'}
                          </span>
                        </label>
                        {chooseConditionEval && (
                          <p
                            className={`mt-1 pl-6 text-[11px] leading-snug ${
                              chooseConditionEval.status === 'met'
                                ? 'font-medium text-[var(--good)]'
                                : 'text-[var(--ink-muted)]'
                            }`}
                          >
                            {chooseConditionEval.status === 'met'
                              ? `已命中条件 · ${chooseConditionEval.reason}`
                              : chooseConditionEval.status === 'unmet'
                                ? `未满足条件 · ${chooseConditionEval.reason}`
                                : `条件判定 · ${chooseConditionEval.reason}`}
                          </p>
                        )}
                      </div>
                    )}
                    <label className="mt-3 block text-xs text-[var(--ink-muted)]">
                      补充说明（可选，如「保护」「毒害」「查验」）
                      <input
                        type="text"
                        className="mt-1 min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-base text-[var(--ink)] sm:text-sm"
                        placeholder="留空则直接记为「选择了…」"
                        value={chooseNoteText}
                        onChange={(e) => setChooseNoteText(e.target.value)}
                      />
                    </label>
                    {isChooseWizardFollowUp(chooseFollowUp) ? (
                      <>
                        <button
                          type="button"
                          disabled={choosePlayerIds.length === 0}
                          onClick={() =>
                            advanceChoosePlayersFollowUp(choosePlayerIds)
                          }
                          className="mt-3 min-h-11 w-full rounded-md bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white touch-manipulation disabled:opacity-50"
                        >
                          {chooseFollowUp.kind === 'learn-yes-no'
                            ? '下一步：得知「是/否」'
                            : chooseFollowUp.kind === 'learn-number'
                              ? '下一步：得知数字'
                              : chooseFollowUp.kind === 'learn-role-of-chosen'
                                ? '下一步：选择得知的角色'
                                : '下一步：选择得知的角色（可多选）'}
                        </button>
                        <div className="mt-2 grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            disabled={choosePlayerIds.length === 0}
                            onClick={() => confirmChoosePlayers(true)}
                            className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink)] touch-manipulation disabled:opacity-50"
                          >
                            仅写入选择
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              clearAbilitySuggestionChain()
                              setChoosePlayerIds([])
                              setChooseNoteText('')
                              setRecordPicker('player')
                            }}
                            className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
                          >
                            返回动作选择
                          </button>
                        </div>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={choosePlayerIds.length === 0}
                          onClick={() => confirmChoosePlayers(true)}
                          className="mt-3 min-h-11 w-full rounded-md bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white touch-manipulation disabled:opacity-50"
                        >
                          写入记录
                        </button>
                        <div className="mt-2 grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            disabled={choosePlayerIds.length === 0}
                            onClick={() => confirmChoosePlayers(false)}
                            className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink)] touch-manipulation disabled:opacity-50"
                          >
                            加入草稿继续编辑
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              clearAbilitySuggestionChain()
                              setChoosePlayerIds([])
                              setChooseNoteText('')
                              setRecordPicker('choose')
                            }}
                            className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
                          >
                            返回选择
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                ) : recordPicker === 'choose-player-role-target' ? (
                  <div className="overflow-hidden rounded-md border border-[var(--line)]">
                    {sortedPlayers.map((p, i) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => pickChoosePlayerRoleTarget(p)}
                        className={`flex min-h-12 w-full items-center px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation ${
                          i > 0 ? 'border-t border-[var(--line)]' : ''
                        } bg-[var(--bg-deep)]/40`}
                      >
                        {playerOptionLabel(match, p)}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        setChoosePlayerIds([])
                        setRecordPicker('choose')
                      }}
                      className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
                    >
                      返回选择
                    </button>
                  </div>
                ) : recordPicker === 'choose-role' ||
                  recordPicker === 'choose-player-role-role' ? (
                  <div className="overflow-hidden rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40">
                    <div className="p-3">
                      {((recordPicker === 'choose-role' &&
                        (chooseRoleGainAbility || chooseRoleInPlayFollowUp)) ||
                        (recordPicker === 'choose-player-role-role' &&
                          choosePlayerRoleFollowUp)) && (
                        <div className="mb-2.5 rounded-md border border-[var(--accent-soft)]/35 bg-[var(--bg-elevated)]/70 px-2.5 py-2 text-xs text-[var(--accent-soft)]">
                          <p>
                            {recordPicker === 'choose-role'
                              ? chooseRoleGainAbility &&
                                chooseRoleInPlayFollowUp === 'holder-drunk'
                                ? '点选角色后将自动追加获得能力；若该角色当前在场，同步追加对应玩家醉酒'
                                : chooseRoleGainAbility
                                  ? '点选角色后，将自动追加「获得了该角色的能力」'
                                  : chooseRoleInPlayFollowUp ===
                                      'holder-poison-and-death'
                                    ? '条件生效：仅当所选角色在场时，自动追加对应玩家中毒并死亡'
                                    : '条件生效：仅当所选角色在场时，自动追加对应玩家醉酒'
                              : choosePlayerRoleFollowUp ===
                                  'actor-died-on-wrong-guess'
                                ? '条件生效：若所选角色与目标当前角色不一致，将自动追加自己死亡'
                                : choosePlayerRoleFollowUp ===
                                    'target-role-change'
                                  ? choosePlayerRoleCondition?.kind ===
                                    'role-not-in-play'
                                    ? '条件生效：仅当所选角色「不在场」时，自动追加角色变化并同步圆桌'
                                    : '点选角色后，将自动追加「所选玩家现在是该角色」并同步圆桌'
                                  : '点选角色后，将自动追加「所选玩家疯狂了：自己是该角色」'}
                          </p>
                          {((recordPicker === 'choose-role' &&
                            chooseRoleCondition) ||
                            (recordPicker === 'choose-player-role-role' &&
                              choosePlayerRoleCondition)) && (
                            <label className="mt-1.5 flex cursor-pointer items-center gap-1.5 text-[11px] text-[var(--ink)]">
                              <input
                                type="checkbox"
                                checked={chooseRoleAutoCondition}
                                onChange={(e) =>
                                  setChooseRoleAutoCondition(e.target.checked)
                                }
                                className="size-3.5 accent-[var(--accent)]"
                              />
                              <span>
                                按圆桌状态自动判定条件并追加效果（受干扰时可取消勾选）
                              </span>
                            </label>
                          )}
                        </div>
                      )}
                      {match.script.roles.length > 0 ? (
                        <>
                          <label className="mb-2.5 block text-xs">
                            <span className="sr-only">搜索剧本角色</span>
                            <input
                              type="search"
                              enterKeyHint="search"
                              autoComplete="off"
                              autoCorrect="off"
                              spellCheck={false}
                              placeholder="搜索角色名…"
                              value={roleChangeQuery}
                              onChange={(e) =>
                                setRoleChangeQuery(e.target.value)
                              }
                              className="min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-base text-[var(--ink)] sm:text-sm"
                            />
                          </label>
                          <div className="flex max-h-60 flex-col gap-2.5 overflow-y-auto pr-0.5">
                            {groupedScriptRoles.map(([faction, list]) => {
                              const showInPlayTag =
                                (recordPicker === 'choose-role' &&
                                  chooseRoleCondition?.kind === 'role-in-play') ||
                                (recordPicker === 'choose-player-role-role' &&
                                  choosePlayerRoleCondition?.kind ===
                                    'role-not-in-play')
                              const targetRoleIdForGuess =
                                recordPicker === 'choose-player-role-role' &&
                                choosePlayerRoleCondition?.kind === 'guess-wrong'
                                  ? sortedPlayers.find(
                                      (p) => p.id === choosePlayerIds[0],
                                    )?.roleId
                                  : undefined
                              return (
                                <div key={faction}>
                                  <p className="mb-1 text-xs text-[var(--ink-muted)]">
                                    {FACTION_LABEL[
                                      faction as RoleDef['faction']
                                    ] ?? faction}
                                  </p>
                                  <div className="flex flex-wrap gap-1.5">
                                    {list.map((role) => {
                                      const isInPlay =
                                        showInPlayTag &&
                                        inPlayRoleIds.has(role.id)
                                      const isTargetActual =
                                        Boolean(targetRoleIdForGuess) &&
                                        targetRoleIdForGuess === role.id
                                      return (
                                        <button
                                          key={role.id}
                                          type="button"
                                          onClick={() => pickChooseRole(role)}
                                          className="inline-flex min-h-9 items-center gap-1 rounded-md touch-manipulation"
                                        >
                                          <RoleChip role={role} />
                                          {isInPlay && (
                                            <span className="rounded bg-[var(--bg-elevated)] px-1 py-0.5 text-[10px] leading-none text-[var(--ink-muted)] ring-1 ring-[var(--line)]">
                                              在场
                                            </span>
                                          )}
                                          {isTargetActual && (
                                            <span className="rounded bg-[var(--good)]/15 px-1 py-0.5 text-[10px] leading-none text-[var(--good)] ring-1 ring-[var(--good)]/45">
                                              当前
                                            </span>
                                          )}
                                        </button>
                                      )
                                    })}
                                  </div>
                                </div>
                              )
                            })}
                            {groupedScriptRoles.length === 0 && (
                              <p className="text-xs text-[var(--ink-muted)]">
                                没有匹配「{roleChangeQuery.trim()}」的角色
                              </p>
                            )}
                          </div>
                        </>
                      ) : (
                        <p className="text-xs text-[var(--ink-muted)]">
                          当前脚本没有角色 — 请先在「圆桌」导入脚本 JSON
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setRoleChangeQuery('')
                        if (recordPicker === 'choose-player-role-role') {
                          setRecordPicker('choose-player-role-target')
                        } else {
                          setRecordPicker('choose')
                        }
                      }}
                      className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
                    >
                      {recordPicker === 'choose-player-role-role'
                        ? '返回玩家列表'
                        : '返回选择'}
                    </button>
                  </div>
                ) : recordPicker === 'choose-custom' ? (
                  <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
                    <label className="block text-xs text-[var(--ink-muted)]">
                      选择内容（自动拼接在「选择了」后，支持 @角色、&amp;玩家，划选文字可上色）
                      <RoleMentionInput
                        className="mt-1 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-2 text-base text-[var(--ink)] sm:text-sm"
                        rows={2}
                        value={customChooseText}
                        onChange={setCustomChooseText}
                        roles={match.script.roles}
                        players={activePhasePlayers}
                        placeholder="例如：发动自身能力并指定…"
                        aria-label="自定义选择内容"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={!customChooseText.trim()}
                      onClick={() => confirmCustomChoose(true)}
                      className="mt-3 min-h-11 w-full rounded-md bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white touch-manipulation disabled:opacity-50"
                    >
                      写入记录
                    </button>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={!customChooseText.trim()}
                        onClick={() => confirmCustomChoose(false)}
                        className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink)] touch-manipulation disabled:opacity-50"
                      >
                        加入草稿继续编辑
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCustomChooseText('')
                          setRecordPicker('choose')
                        }}
                        className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
                      >
                        返回选择
                      </button>
                    </div>
                  </div>
                ) : recordPicker === 'learn' ? (
                  <div className="overflow-hidden rounded-md border border-[var(--line)]">
                    {LEARN_OPTIONS.map((opt, i) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => pickLearnOption(opt)}
                        className={`flex min-h-12 w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation ${
                          i > 0 ? 'border-t border-[var(--line)]' : ''
                        } bg-[var(--bg-deep)]/40`}
                      >
                        <span className="min-w-0">
                          <span className="block">{opt.label}</span>
                          {opt.hint && (
                            <span className="block text-[11px] text-[var(--ink-muted)]">
                              {opt.hint}
                            </span>
                          )}
                        </span>
                        <span
                          aria-hidden
                          className="shrink-0 text-xs text-[var(--ink-muted)]"
                        >
                          ›
                        </span>
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        setPendingLearnOptionId(null)
                        setRecordPicker('player')
                      }}
                      className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
                    >
                      返回动作选择
                    </button>
                  </div>
                ) : recordPicker === 'learn-number' ? (
                  <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
                    <label className="block text-xs text-[var(--ink-muted)]">
                      数字
                      <input
                        type="number"
                        min={0}
                        inputMode="numeric"
                        className="mt-1 min-h-11 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-2 text-base text-[var(--ink)] sm:text-sm"
                        value={learnNumberValue}
                        onChange={(e) => setLearnNumberValue(e.target.value)}
                      />
                    </label>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {[0, 1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setLearnNumberValue(String(n))}
                          className={`min-h-9 min-w-9 rounded-md border px-2 text-sm touch-manipulation ${
                            learnNumberValue === String(n)
                              ? 'border-[var(--accent-soft)] bg-[var(--bg-elevated)] text-[var(--accent-soft)]'
                              : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink)]'
                          }`}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                    <label className="mt-3 block text-xs text-[var(--ink-muted)]">
                      单位 / 说明（可选）
                      <input
                        type="text"
                        className="mt-1 min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-base text-[var(--ink)] sm:text-sm"
                        placeholder="留空则直接记为「得知了一个数字：0」"
                        value={learnNumberSuffix}
                        onChange={(e) => setLearnNumberSuffix(e.target.value)}
                      />
                    </label>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {learnNumberSuffixChips.map((preset) => {
                        const isSuggested = preset === suggestedNumberSuffix
                        return (
                          <button
                            key={preset}
                            type="button"
                            onClick={() =>
                              setLearnNumberSuffix((cur) =>
                                cur === preset ? '' : preset,
                              )
                            }
                            className={`min-h-8 rounded-md border px-2 text-xs touch-manipulation ${
                              learnNumberSuffix === preset
                                ? 'border-[var(--accent-soft)] bg-[var(--bg-elevated)] text-[var(--accent-soft)]'
                                : isSuggested
                                  ? 'border-[var(--accent-soft)]/50 bg-[var(--bg-elevated)]/60 text-[var(--ink)]'
                                  : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink-muted)]'
                            }`}
                          >
                            {preset}
                          </button>
                        )
                      })}
                    </div>
                    <button
                      type="button"
                      disabled={!learnNumberValue.trim()}
                      onClick={() => confirmLearnNumber(true)}
                      className="mt-3 min-h-11 w-full rounded-md bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white touch-manipulation disabled:opacity-50"
                    >
                      写入记录
                    </button>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={!learnNumberValue.trim()}
                        onClick={() => confirmLearnNumber(false)}
                        className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink)] touch-manipulation disabled:opacity-50"
                      >
                        加入草稿继续编辑
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (chainOmitActor) {
                            undoLastRecordStep()
                            return
                          }
                          setSuggestedNumberSuffix(null)
                          setLearnNumberValue('0')
                          setLearnNumberSuffix('')
                          setRecordPicker('learn')
                        }}
                        className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
                      >
                        {chainOmitActor ? '返回上一步' : '返回得知'}
                      </button>
                    </div>
                  </div>
                ) : recordPicker === 'learn-yes-no' ? (
                  <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
                    <label className="block text-xs text-[var(--ink-muted)]">
                      补充说明（可选，如「其中有恶魔」「今天有玩家死亡」）
                      <input
                        type="text"
                        className="mt-1 min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-base text-[var(--ink)] sm:text-sm"
                        placeholder="留空则直接记为「得知了：「是」/「否」」"
                        value={learnYesNoNote}
                        onChange={(e) => setLearnYesNoNote(e.target.value)}
                      />
                    </label>
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => pickLearnYesNo('yes')}
                        className="min-h-12 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm font-medium text-[var(--good)] touch-manipulation"
                      >
                        得知「是」
                      </button>
                      <button
                        type="button"
                        onClick={() => pickLearnYesNo('no')}
                        className="min-h-12 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm font-medium text-[var(--evil)] touch-manipulation"
                      >
                        得知「否」
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (chainOmitActor) {
                          undoLastRecordStep()
                          return
                        }
                        setLearnYesNoNote('')
                        setRecordPicker('learn')
                      }}
                      className="mt-2 min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
                    >
                      {chainOmitActor ? '返回上一步' : '返回得知'}
                    </button>
                  </div>
                ) : recordPicker === 'learn-player-is-role-target' ? (
                  <div className="overflow-hidden rounded-md border border-[var(--line)]">
                    {sortedPlayers.map((p, i) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => pickLearnPlayerIsRoleTarget(p)}
                        className={`flex min-h-12 w-full items-center px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation ${
                          i > 0 ? 'border-t border-[var(--line)]' : ''
                        } bg-[var(--bg-deep)]/40`}
                      >
                        {playerOptionLabel(match, p)}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        setLearnPlayerIds([])
                        setRecordPicker('learn')
                      }}
                      className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
                    >
                      返回得知
                    </button>
                  </div>
                ) : recordPicker === 'learn-two-players-targets' ? (
                  <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
                    <div className="mb-2 flex items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
                      <span>点选两名玩家（{learnPlayerIds.length} / 2）</span>
                      {learnPlayerIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setLearnPlayerIds([])}
                          className="text-[var(--accent-soft)] touch-manipulation"
                        >
                          清空已选
                        </button>
                      )}
                    </div>
                    <div className="grid max-h-56 grid-cols-1 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-2">
                      {sortedPlayers.map((p) => {
                        const selected = learnPlayerIds.includes(p.id)
                        return (
                          <button
                            key={p.id}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => toggleLearnTwoPlayersTarget(p.id)}
                            className={`flex min-h-10 items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left text-xs touch-manipulation ${
                              selected
                                ? 'border-[var(--accent-soft)] bg-[var(--bg-elevated)] font-medium text-[var(--ink)]'
                                : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink)]'
                            }`}
                          >
                            <span className="truncate">
                              {playerOptionLabel(match, p)}
                            </span>
                            {selected && (
                              <span className="shrink-0 text-[10px] text-[var(--accent-soft)]">
                                已选
                              </span>
                            )}
                          </button>
                        )
                      })}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setLearnPlayerIds([])
                        setRecordPicker('learn')
                      }}
                      className="mt-2.5 min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
                    >
                      返回得知
                    </button>
                  </div>
                ) : recordPicker === 'learn-player-is-role-role' ||
                  recordPicker === 'learn-two-players-role' ? (
                  <div className="overflow-hidden rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40">
                    <div className="p-3">
                      {match.script.roles.length > 0 ? (
                        <>
                          <label className="mb-2.5 block text-xs">
                            <span className="sr-only">搜索剧本角色</span>
                            <input
                              type="search"
                              enterKeyHint="search"
                              autoComplete="off"
                              autoCorrect="off"
                              spellCheck={false}
                              placeholder="搜索角色名…"
                              value={roleChangeQuery}
                              onChange={(e) =>
                                setRoleChangeQuery(e.target.value)
                              }
                              className="min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-base text-[var(--ink)] sm:text-sm"
                            />
                          </label>
                          <div className="flex max-h-60 flex-col gap-2.5 overflow-y-auto pr-0.5">
                            {groupedScriptRoles.map(([faction, list]) => (
                              <div key={faction}>
                                <p className="mb-1 text-xs text-[var(--ink-muted)]">
                                  {FACTION_LABEL[
                                    faction as RoleDef['faction']
                                  ] ?? faction}
                                </p>
                                <div className="flex flex-wrap gap-1.5">
                                  {list.map((role) => (
                                    <button
                                      key={role.id}
                                      type="button"
                                      onClick={() =>
                                        recordPicker ===
                                        'learn-two-players-role'
                                          ? pickLearnTwoPlayersRole(role)
                                          : pickLearnPlayerIsRoleRole(role)
                                      }
                                      className="min-h-9 rounded-md touch-manipulation"
                                    >
                                      <RoleChip role={role} />
                                    </button>
                                  ))}
                                </div>
                              </div>
                            ))}
                            {groupedScriptRoles.length === 0 && (
                              <p className="text-xs text-[var(--ink-muted)]">
                                没有匹配「{roleChangeQuery.trim()}」的角色
                              </p>
                            )}
                          </div>
                        </>
                      ) : (
                        <p className="text-xs text-[var(--ink-muted)]">
                          当前脚本没有角色 — 请先在「圆桌」导入脚本 JSON
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setRoleChangeQuery('')
                        if (chainOmitActor) {
                          undoLastRecordStep()
                          return
                        }
                        if (recordPicker === 'learn-two-players-role') {
                          setLearnPlayerIds([])
                          setRecordPicker('learn-two-players-targets')
                        } else {
                          setRecordPicker('learn-player-is-role-target')
                        }
                      }}
                      className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
                    >
                      {chainOmitActor ? '返回上一步' : '返回玩家列表'}
                    </button>
                  </div>
                ) : recordPicker === 'learn-players' ? (
                  <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
                    <div className="mb-2 flex items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
                      <span>已选 {learnPlayerIds.length} 名玩家</span>
                      {learnPlayerIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setLearnPlayerIds([])}
                          className="text-[var(--accent-soft)] touch-manipulation"
                        >
                          清空已选
                        </button>
                      )}
                    </div>
                    <div className="grid max-h-52 grid-cols-1 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-2">
                      {sortedPlayers.map((p) => {
                        const selected = learnPlayerIds.includes(p.id)
                        return (
                          <button
                            key={p.id}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => toggleLearnPlayer(p.id)}
                            className={`flex min-h-10 items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left text-xs touch-manipulation ${
                              selected
                                ? 'border-[var(--accent-soft)] bg-[var(--bg-elevated)] font-medium text-[var(--ink)]'
                                : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink)]'
                            }`}
                          >
                            <span className="truncate">
                              {playerOptionLabel(match, p)}
                            </span>
                            {selected && (
                              <span className="shrink-0 text-[10px] text-[var(--accent-soft)]">
                                已选
                              </span>
                            )}
                          </button>
                        )
                      })}
                    </div>
                    <label className="mt-3 block text-xs text-[var(--ink-muted)]">
                      补充说明（可选，如「在场」「为红罗刹」）
                      <input
                        type="text"
                        className="mt-1 min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-base text-[var(--ink)] sm:text-sm"
                        placeholder="留空则直接记为「得知了：…」"
                        value={learnNoteText}
                        onChange={(e) => setLearnNoteText(e.target.value)}
                      />
                    </label>
                    <button
                      type="button"
                      disabled={learnPlayerIds.length === 0}
                      onClick={() => confirmLearnPlayers(true)}
                      className="mt-3 min-h-11 w-full rounded-md bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white touch-manipulation disabled:opacity-50"
                    >
                      写入记录
                    </button>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={learnPlayerIds.length === 0}
                        onClick={() => confirmLearnPlayers(false)}
                        className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink)] touch-manipulation disabled:opacity-50"
                      >
                        加入草稿继续编辑
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setLearnPlayerIds([])
                          setLearnNoteText('')
                          setRecordPicker('learn')
                        }}
                        className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
                      >
                        返回得知
                      </button>
                    </div>
                  </div>
                ) : recordPicker === 'learn-roles' ? (
                  <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
                    {match.script.roles.length > 0 ? (
                      <>
                        <div className="mb-2 flex items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
                          <span>已选 {learnRoleIds.length} 个角色</span>
                          {learnRoleIds.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setLearnRoleIds([])}
                              className="text-[var(--accent-soft)] touch-manipulation"
                            >
                              清空已选
                            </button>
                          )}
                        </div>
                        <label className="mb-2.5 block text-xs">
                          <span className="sr-only">搜索剧本角色</span>
                          <input
                            type="search"
                            enterKeyHint="search"
                            autoComplete="off"
                            autoCorrect="off"
                            spellCheck={false}
                            placeholder="搜索角色名…"
                            value={roleChangeQuery}
                            onChange={(e) => setRoleChangeQuery(e.target.value)}
                            className="min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-base text-[var(--ink)] sm:text-sm"
                          />
                        </label>
                        <div className="flex max-h-48 flex-col gap-2.5 overflow-y-auto pr-0.5">
                          {groupedScriptRoles.map(([faction, list]) => (
                            <div key={faction}>
                              <p className="mb-1 text-xs text-[var(--ink-muted)]">
                                {FACTION_LABEL[
                                  faction as RoleDef['faction']
                                ] ?? faction}
                              </p>
                              <div className="flex flex-wrap gap-1.5">
                                {list.map((role) => {
                                  const selected = learnRoleIds.includes(
                                    role.id,
                                  )
                                  return (
                                    <button
                                      key={role.id}
                                      type="button"
                                      aria-pressed={selected}
                                      onClick={() => toggleLearnRole(role.id)}
                                      className={`min-h-9 rounded-md border px-0.5 py-0.5 touch-manipulation ${
                                        selected
                                          ? 'border-[var(--accent-soft)] bg-[var(--bg-elevated)]'
                                          : 'border-transparent'
                                      }`}
                                    >
                                      <RoleChip role={role} />
                                    </button>
                                  )
                                })}
                              </div>
                            </div>
                          ))}
                        </div>
                      </>
                    ) : (
                      <p className="text-xs text-[var(--ink-muted)]">
                        当前脚本没有角色 — 请先在「圆桌」导入脚本 JSON
                      </p>
                    )}
                    <label className="mt-3 block text-xs text-[var(--ink-muted)]">
                      补充说明（可选，如「不在场」「为恶魔伪装」）
                      <input
                        type="text"
                        className="mt-1 min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-base text-[var(--ink)] sm:text-sm"
                        placeholder="留空则直接记为「得知了：…」"
                        value={learnNoteText}
                        onChange={(e) => setLearnNoteText(e.target.value)}
                      />
                    </label>
                    <button
                      type="button"
                      disabled={learnRoleIds.length === 0}
                      onClick={() => confirmLearnRoles(true)}
                      className="mt-3 min-h-11 w-full rounded-md bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white touch-manipulation disabled:opacity-50"
                    >
                      写入记录
                    </button>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={learnRoleIds.length === 0}
                        onClick={() => confirmLearnRoles(false)}
                        className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink)] touch-manipulation disabled:opacity-50"
                      >
                        加入草稿继续编辑
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (chainOmitActor) {
                            undoLastRecordStep()
                            return
                          }
                          setLearnRoleIds([])
                          setLearnNoteText('')
                          setRoleChangeQuery('')
                          setRecordPicker('learn')
                        }}
                        className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
                      >
                        {chainOmitActor ? '返回上一步' : '返回得知'}
                      </button>
                    </div>
                  </div>
                ) : recordPicker === 'learn-alignment' ? (
                  <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
                    <label className="block text-xs text-[var(--ink-muted)]">
                      对应玩家（可选，留空则记为「得知了：善良/邪恶阵营」）
                      <select
                        className="mt-1 min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-1.5 text-base text-[var(--ink)] sm:text-sm"
                        value={learnAlignmentTargetId}
                        onChange={(e) =>
                          setLearnAlignmentTargetId(e.target.value)
                        }
                      >
                        <option value="">（不指定玩家）</option>
                        {sortedPlayers.map((p) => (
                          <option key={p.id} value={p.id}>
                            {playerOptionLabel(match, p)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => pickLearnAlignment('good')}
                        className="min-h-12 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm font-medium text-[var(--good)] touch-manipulation"
                      >
                        善良阵营
                      </button>
                      <button
                        type="button"
                        onClick={() => pickLearnAlignment('evil')}
                        className="min-h-12 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm font-medium text-[var(--evil)] touch-manipulation"
                      >
                        邪恶阵营
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setLearnAlignmentTargetId('')
                        setRecordPicker('learn')
                      }}
                      className="mt-2 min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
                    >
                      返回得知
                    </button>
                  </div>
                ) : recordPicker === 'learn-custom' ? (
                  <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
                    <label className="block text-xs text-[var(--ink-muted)]">
                      得知内容（自动拼接在「得知了：」后，支持 @角色、&amp;玩家，划选文字可上色）
                      <RoleMentionInput
                        className="mt-1 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-2 text-base text-[var(--ink)] sm:text-sm"
                        rows={2}
                        value={customLearnText}
                        onChange={setCustomLearnText}
                        roles={match.script.roles}
                        players={activePhasePlayers}
                        placeholder="例如：场上没有外来者…"
                        aria-label="自定义得知内容"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={!customLearnText.trim()}
                      onClick={() => confirmCustomLearn(true)}
                      className="mt-3 min-h-11 w-full rounded-md bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white touch-manipulation disabled:opacity-50"
                    >
                      写入记录
                    </button>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={!customLearnText.trim()}
                        onClick={() => confirmCustomLearn(false)}
                        className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink)] touch-manipulation disabled:opacity-50"
                      >
                        加入草稿继续编辑
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCustomLearnText('')
                          setRecordPicker('learn')
                        }}
                        className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
                      >
                        返回得知
                      </button>
                    </div>
                  </div>
                ) : recordPicker === 'status-anomaly' ? (
                  <div className="flex flex-col gap-2.5">
                    {STATUS_ANOMALY_GROUPS.map((group) => {
                      const activeCustomStatuses =
                        group.id === 'recover' && pendingPlayer
                          ? (liveStatusSync.byPlayerId.get(pendingPlayer.id)
                              ?.customStatuses ?? [])
                          : []
                      return (
                        <div key={group.id}>
                          <p className="mb-1 px-0.5 text-[11px] font-medium text-[var(--ink-muted)]">
                            {group.label}
                          </p>
                          <div className="overflow-hidden rounded-md border border-[var(--line)]">
                            {group.options.map((opt, i) => (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => pickStatusAnomalyOption(opt)}
                                className={`flex min-h-12 w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation ${
                                  i > 0 ? 'border-t border-[var(--line)]' : ''
                                } bg-[var(--bg-deep)]/40 hover:bg-[var(--bg-elevated)]/70`}
                              >
                                <span className="min-w-0 flex-1">
                                  <span className="block">{opt.label}</span>
                                  {opt.hint && (
                                    <span className="mt-0.5 block text-[11px] text-[var(--ink-muted)]">
                                      {opt.hint}
                                    </span>
                                  )}
                                </span>
                                {(opt.opensMadnessMenu || opt.needsCustomText) && (
                                  <span
                                    aria-hidden
                                    className="shrink-0 text-sm text-[var(--ink-muted)]"
                                  >
                                    ›
                                  </span>
                                )}
                              </button>
                            ))}
                            {activeCustomStatuses.map((customLabel) => (
                              <button
                                key={`release-${customLabel}`}
                                type="button"
                                onClick={() => {
                                  const actor = pendingPlayer
                                    ? match.players.find(
                                        (p) => p.id === pendingPlayer.id,
                                      )
                                    : undefined
                                  if (!actor) return
                                  finishRecordAction(
                                    `${playerMentionToken(actor.id)}解除「${customLabel}」状态`,
                                    'poison-drunk',
                                    false,
                                    [
                                      {
                                        playerId: actor.id,
                                        statusId: customStatusKey(customLabel),
                                        op: 'remove',
                                      },
                                    ],
                                  )
                                }}
                                className="flex min-h-12 w-full items-center border-t border-[var(--line)] bg-[var(--crystal)]/[0.08] px-3 py-2.5 text-left text-sm text-[var(--crystal-soft)] touch-manipulation"
                              >
                                解除「{customLabel}」状态
                              </button>
                            ))}
                          </div>
                        </div>
                      )
                    })}
                    <button
                      type="button"
                      onClick={() => {
                        setPendingStatusOptionId(null)
                        setCustomStatusText('')
                        setRecordPicker('player')
                      }}
                      className="flex min-h-11 w-full items-center justify-center rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
                    >
                      返回动作选择
                    </button>
                  </div>
                ) : recordPicker === 'status-anomaly-custom' ? (
                  <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
                    <p className="mb-2 text-sm text-[var(--ink)]">
                      {pendingPlayer
                        ? playerLogLabel(match, pendingPlayer)
                        : '玩家'}
                      …
                    </p>
                    <label className="block text-xs text-[var(--ink-muted)]">
                      自定义状态
                      <input
                        type="text"
                        autoFocus
                        className="mt-1 min-h-11 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-2 text-base text-[var(--ink)] sm:text-sm"
                        placeholder="例如：被迷住了"
                        value={customStatusText}
                        onChange={(e) => setCustomStatusText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            confirmCustomStatus(true)
                          }
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      disabled={!customStatusText.trim()}
                      onClick={() => confirmCustomStatus(true)}
                      className="mt-3 min-h-11 w-full rounded-md bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white touch-manipulation disabled:opacity-50"
                    >
                      写入记录
                    </button>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={!customStatusText.trim()}
                        onClick={() => confirmCustomStatus(false)}
                        className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink)] touch-manipulation disabled:opacity-50"
                      >
                        加入草稿继续编辑
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCustomStatusText('')
                          setPendingStatusOptionId(null)
                          setRecordPicker('status-anomaly')
                        }}
                        className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
                      >
                        返回状态异常
                      </button>
                    </div>
                  </div>
                ) : recordPicker === 'death-revive' ? (
                  <div className="overflow-hidden rounded-md border border-[var(--line)]">
                    {DEATH_REVIVE_CATEGORIES.map((category, i) => (
                      <button
                        key={category.id}
                        type="button"
                        onClick={() => pickDeathReviveCategory(category)}
                        className={`flex min-h-12 w-full items-center px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation ${
                          i > 0 ? 'border-t border-[var(--line)]' : ''
                        } bg-[var(--bg-deep)]/40`}
                      >
                        {category.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        setPendingDeathReviveCategoryId(null)
                        setPendingDeathReviveOptionId(null)
                        setRecordPicker('player')
                      }}
                      className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
                    >
                      返回动作选择
                    </button>
                  </div>
                ) : recordPicker === 'death-revive-option' &&
                  pendingDeathReviveCategory ? (
                  <div className="overflow-hidden rounded-md border border-[var(--line)]">
                    {pendingDeathReviveCategory.options.map((opt, i) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => pickDeathReviveOption(opt)}
                        className={`flex min-h-12 w-full items-center px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation ${
                          i > 0 ? 'border-t border-[var(--line)]' : ''
                        } bg-[var(--bg-deep)]/40`}
                      >
                        {opt.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        setPendingDeathReviveCategoryId(null)
                        setPendingDeathReviveOptionId(null)
                        setRecordPicker('death-revive')
                      }}
                      className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
                    >
                      返回死亡/不会死亡/复活
                    </button>
                  </div>
                ) : recordPicker === 'death-revive-target' ? (
                  <div className="overflow-hidden rounded-md border border-[var(--line)]">
                    {sortedPlayers.map((p, i) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => pickDeathReviveTarget(p)}
                        className={`flex min-h-12 w-full items-center px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation ${
                          i > 0 ? 'border-t border-[var(--line)]' : ''
                        } bg-[var(--bg-deep)]/40`}
                      >
                        {playerOptionLabel(match, p)}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        setPendingDeathReviveOptionId(null)
                        setRecordPicker('death-revive-option')
                      }}
                      className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
                    >
                      {pendingDeathReviveCategory
                        ? `返回${pendingDeathReviveCategory.label}`
                        : '返回上一级'}
                    </button>
                  </div>
                ) : recordPicker === 'role-change' ? (
                  <div className="overflow-hidden rounded-md border border-[var(--line)]">
                    {ROLE_CHANGE_OPTIONS.map((opt, i) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => pickRoleChangeOption(opt)}
                        className={`flex min-h-12 w-full items-center px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation ${
                          i > 0 ? 'border-t border-[var(--line)]' : ''
                        } bg-[var(--bg-deep)]/40`}
                      >
                        {opt.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        setPendingRoleChangeOptionId(null)
                        setPendingRoleChangeRoleId(null)
                        setRoleChangeQuery('')
                        setPendingAlignmentOptionId(null)
                        setCustomAlignmentText('')
                        setRecordPicker('player')
                      }}
                      className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
                    >
                      返回动作选择
                    </button>
                  </div>
                ) : recordPicker === 'role-change-role' ? (
                  <div className="overflow-hidden rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40">
                    <div className="p-3">
                      {match.script.roles.length > 0 ? (
                        <>
                          {/* Cognitive-override toggle & auto-detected「你以为」role selector */}
                          <div className="mb-3 rounded-lg border border-[var(--line)] bg-[var(--bg-panel)] px-3 py-2">
                            <label className="flex cursor-pointer items-center gap-2 select-none">
                              <input
                                type="checkbox"
                                checked={pendingRoleChangeOverrideEnabled}
                                onChange={(e) => {
                                  const checked = e.target.checked
                                  setPendingRoleChangeOverrideEnabled(checked)
                                  if (!checked) {
                                    setPendingRoleChangeOverrideRoleId(null)
                                  }
                                }}
                                className="size-4 shrink-0 accent-[#6d3b9e]"
                              />
                              <span className="text-xs font-medium text-[var(--ink)]">
                                是认知覆盖
                              </span>
                              <span className="text-[11px] text-[var(--ink-muted)]">
                                自动匹配含「你以为」的角色
                              </span>
                            </label>

                            {pendingRoleChangeOverrideEnabled && (
                              <div className="mt-2.5 flex flex-col gap-2.5 border-t border-[var(--line)] pt-2.5">
                                <div className="flex items-center gap-2.5 rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/60 px-2.5 py-1.5">
                                  <div className="shrink-0 pr-0.5 pb-0.5">
                                    <RoleIcon
                                      role={pendingRoleChangeRole}
                                      badgeRole={pendingRoleChangeOverrideRole}
                                      size={38}
                                    />
                                  </div>
                                  <div className="min-w-0 flex-1 text-[11px] leading-relaxed">
                                    <div className="truncate text-[var(--ink)]">
                                      <span className="text-[var(--ink-muted)]">
                                        认知覆盖（实际角色）：
                                      </span>
                                      <span className="font-semibold">
                                        {pendingRoleChangeOverrideRole?.name ??
                                          '请在下方选择'}
                                      </span>
                                    </div>
                                    <div className="truncate text-[var(--ink)]">
                                      <span className="text-[var(--ink-muted)]">
                                        认知角色（以为自己是）：
                                      </span>
                                      <span className="font-medium">
                                        {pendingRoleChangeRole?.name ??
                                          '请在下方列表选择'}
                                      </span>
                                    </div>
                                  </div>
                                </div>

                                <section aria-label="日志角色变化认知覆盖角色">
                                  <p className="mb-1 text-[11px] text-[var(--ink-muted)]">
                                    选择认知覆盖类角色（共{' '}
                                    {cognitiveOverrideRoles.length} 个）
                                  </p>
                                  {cognitiveOverrideRoles.length > 0 ? (
                                    <div className="flex flex-wrap gap-1.5">
                                      {cognitiveOverrideRoles.map((role) => {
                                        const active =
                                          pendingRoleChangeOverrideRoleId ===
                                          role.id
                                        return (
                                          <button
                                            key={role.id}
                                            type="button"
                                            aria-pressed={active}
                                            onClick={() =>
                                              pickRoleChangeOverrideRole(role)
                                            }
                                            className={`inline-flex min-h-9 items-center gap-1.5 rounded-md border px-2 py-1 text-xs touch-manipulation transition ${
                                              active
                                                ? 'border-[#6D3F8C]/70 bg-[#6D3F8C]/10 font-medium text-[var(--ink)]'
                                                : 'border-[var(--line)] bg-[var(--bg-deep)] text-[var(--ink)] hover:border-[#6D3F8C]/50'
                                            }`}
                                          >
                                            <RoleIcon
                                              role={role}
                                              discVariant="override"
                                              size={20}
                                            />
                                            <span>{role.name}</span>
                                          </button>
                                        )
                                      })}
                                    </div>
                                  ) : (
                                    <p className="text-[11px] text-[var(--ink-muted)]">
                                      当前脚本 JSON 中未检测到能力包含「你以为」的角色
                                    </p>
                                  )}
                                </section>
                              </div>
                            )}
                          </div>

                          {pendingRoleChangeOverrideEnabled && (
                            <p className="mb-1.5 text-xs font-medium text-[var(--ink-muted)]">
                              选择认知角色（以为自己是）
                            </p>
                          )}

                          <label className="mb-2.5 block text-xs">
                            <span className="sr-only">搜索剧本角色</span>
                            <input
                              type="search"
                              enterKeyHint="search"
                              autoComplete="off"
                              autoCorrect="off"
                              spellCheck={false}
                              placeholder="搜索角色名…"
                              value={roleChangeQuery}
                              onChange={(e) =>
                                setRoleChangeQuery(e.target.value)
                              }
                              className="min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-base text-[var(--ink)] sm:text-sm"
                            />
                          </label>
                          <div className="flex max-h-60 flex-col gap-2.5 overflow-y-auto pr-0.5">
                            {groupedScriptRoles.map(([faction, list]) => (
                              <div key={faction}>
                                <p className="mb-1 text-xs text-[var(--ink-muted)]">
                                  {FACTION_LABEL[
                                    faction as RoleDef['faction']
                                  ] ?? faction}
                                </p>
                                <div className="flex flex-wrap gap-1.5">
                                  {list.map((role) => (
                                    <button
                                      key={role.id}
                                      type="button"
                                      onClick={() => pickRoleChangeRole(role)}
                                      className={`min-h-9 rounded-md touch-manipulation ${
                                        pendingRoleChangeOverrideEnabled &&
                                        pendingRoleChangeRoleId === role.id
                                          ? 'ring-2 ring-[var(--accent)]'
                                          : ''
                                      }`}
                                    >
                                      <RoleChip role={role} />
                                    </button>
                                  ))}
                                </div>
                              </div>
                            ))}
                            {groupedScriptRoles.length === 0 && (
                              <p className="text-xs text-[var(--ink-muted)]">
                                没有匹配「{roleChangeQuery.trim()}」的角色
                              </p>
                            )}
                          </div>
                        </>
                      ) : (
                        <p className="text-xs text-[var(--ink-muted)]">
                          当前脚本没有角色 — 请先在「圆桌」导入脚本 JSON
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setPendingRoleChangeRoleId(null)
                        setPendingRoleChangeOverrideEnabled(false)
                        setPendingRoleChangeOverrideRoleId(null)
                        setRoleChangeQuery('')
                        setRecordPicker('role-change')
                      }}
                      className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
                    >
                      返回角色/阵营发生变化
                    </button>
                  </div>
                ) : recordPicker === 'role-change-alignment' ? (
                  <div className="overflow-hidden rounded-md border border-[var(--line)]">
                    {ALIGNMENT_CHANGE_OPTIONS.map((opt, i) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => pickAlignmentOption(opt)}
                        className={`flex min-h-12 w-full items-center px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation ${
                          i > 0 ? 'border-t border-[var(--line)]' : ''
                        } bg-[var(--bg-deep)]/40`}
                      >
                        {opt.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        setPendingAlignmentOptionId(null)
                        setCustomAlignmentText('')
                        if (
                          pendingRoleChangeOptionId === 'role-and-alignment'
                        ) {
                          setRecordPicker('role-change-role')
                        } else {
                          setPendingRoleChangeOptionId(null)
                          setRecordPicker('role-change')
                        }
                      }}
                      className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
                    >
                      {pendingRoleChangeOptionId === 'role-and-alignment'
                        ? '返回角色列表'
                        : '返回角色/阵营发生变化'}
                    </button>
                  </div>
                ) : recordPicker === 'role-change-alignment-custom' ? (
                  <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
                    <p className="mb-2 text-sm text-[var(--ink)]">
                      {pendingPlayer
                        ? playerLogLabel(match, pendingPlayer)
                        : '玩家'}
                      现在是
                      {pendingRoleChangeRole
                        ? pendingRoleChangeOverrideRole
                          ? `…的${pendingRoleChangeOverrideRole.name}（以为自己是${pendingRoleChangeRole.name}）`
                          : `…的${pendingRoleChangeRole.name}`
                        : '…'}
                    </p>
                    <label className="block text-xs text-[var(--ink-muted)]">
                      自定义阵营（末尾自动补全「阵营」）
                      <input
                        type="text"
                        autoFocus
                        className="mt-1 min-h-11 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-2 text-base text-[var(--ink)] sm:text-sm"
                        placeholder="例如：中立（自动记为中立阵营）"
                        value={customAlignmentText}
                        onChange={(e) => setCustomAlignmentText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            confirmCustomAlignment(true)
                          }
                        }}
                      />
                    </label>
                    {customAlignmentText.trim() && (
                      <p className="mt-2 flex items-center gap-1.5 text-xs text-[var(--ink-muted)]">
                        <span>将记为</span>
                        <span
                          className="inline-flex items-center gap-1 font-medium"
                          style={{
                            color: previewCustomAlignmentColor(
                              customAlignmentText,
                              timeline.customAlignmentColors,
                            ),
                          }}
                        >
                          <span
                            aria-hidden
                            className="inline-block size-2.5 rounded-full"
                            style={{
                              backgroundColor: previewCustomAlignmentColor(
                                customAlignmentText,
                                timeline.customAlignmentColors,
                              ),
                            }}
                          />
                          {normalizeCustomAlignmentLabel(customAlignmentText)}
                        </span>
                      </p>
                    )}
                    <button
                      type="button"
                      disabled={!customAlignmentText.trim()}
                      onClick={() => confirmCustomAlignment(true)}
                      className="mt-3 min-h-11 w-full rounded-md bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white touch-manipulation disabled:opacity-50"
                    >
                      写入记录
                    </button>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={!customAlignmentText.trim()}
                        onClick={() => confirmCustomAlignment(false)}
                        className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink)] touch-manipulation disabled:opacity-50"
                      >
                        加入草稿继续编辑
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCustomAlignmentText('')
                          setPendingAlignmentOptionId(null)
                          setRecordPicker('role-change-alignment')
                        }}
                        className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
                      >
                        返回阵营选择
                      </button>
                    </div>
                  </div>
                ) : recordPicker === 'claim-role-picker' ? (
                  <div className="overflow-hidden rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40">
                    <div className="p-3">
                      {match.script.roles.length > 0 ? (
                        <>
                          <label className="mb-2.5 block text-xs">
                            <span className="sr-only">搜索剧本角色</span>
                            <input
                              type="search"
                              enterKeyHint="search"
                              autoComplete="off"
                              autoCorrect="off"
                              spellCheck={false}
                              placeholder="搜索角色名…"
                              value={roleChangeQuery}
                              onChange={(e) =>
                                setRoleChangeQuery(e.target.value)
                              }
                              className="min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-base text-[var(--ink)] sm:text-sm"
                            />
                          </label>
                          <div className="flex max-h-60 flex-col gap-2.5 overflow-y-auto pr-0.5">
                            {groupedScriptRoles.map(([faction, list]) => (
                              <div key={faction}>
                                <p className="mb-1 text-xs text-[var(--ink-muted)]">
                                  {FACTION_LABEL[
                                    faction as RoleDef['faction']
                                  ] ?? faction}
                                </p>
                                <div className="flex flex-wrap gap-1.5">
                                  {list.map((role) => (
                                    <button
                                      key={role.id}
                                      type="button"
                                      onClick={() => pickClaimRole(role)}
                                      className="min-h-9 rounded-md touch-manipulation"
                                    >
                                      <RoleChip role={role} />
                                    </button>
                                  ))}
                                </div>
                              </div>
                            ))}
                            {groupedScriptRoles.length === 0 && (
                              <p className="text-xs text-[var(--ink-muted)]">
                                没有匹配「{roleChangeQuery.trim()}」的角色
                              </p>
                            )}
                          </div>
                        </>
                      ) : (
                        <p className="text-xs text-[var(--ink-muted)]">
                          当前脚本没有角色 — 可在「圆桌」导入脚本 JSON，或点下方自定义声称内容
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setCustomClaimText('')
                        setRecordPicker('claim-role-custom')
                      }}
                      className="flex min-h-12 w-full items-center px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation border-t border-[var(--line)] bg-[var(--bg-deep)]/40"
                    >
                      自定义声称内容…
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRoleChangeQuery('')
                        setCustomClaimText('')
                        setRecordPicker('player')
                      }}
                      className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
                    >
                      返回动作选择
                    </button>
                  </div>
                ) : recordPicker === 'claim-role-custom' ? (
                  <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
                    <p className="mb-2 text-sm text-[var(--ink)]">
                      {pendingPlayer
                        ? playerLogLabel(match, pendingPlayer)
                        : '玩家'}
                      声称自己是…
                    </p>
                    <label className="block text-xs text-[var(--ink-muted)]">
                      自定义声称内容
                      <input
                        type="text"
                        autoFocus
                        className="mt-1 min-h-11 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-2 text-base text-[var(--ink)] sm:text-sm"
                        placeholder="例如：外来者、双身份（洗衣妇/共情者）"
                        value={customClaimText}
                        onChange={(e) => setCustomClaimText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            confirmCustomClaim(true)
                          }
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      disabled={!customClaimText.trim()}
                      onClick={() => confirmCustomClaim(true)}
                      className="mt-3 min-h-11 w-full rounded-md bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white touch-manipulation disabled:opacity-50"
                    >
                      写入记录
                    </button>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={!customClaimText.trim()}
                        onClick={() => confirmCustomClaim(false)}
                        className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink)] touch-manipulation disabled:opacity-50"
                      >
                        加入草稿继续编辑
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCustomClaimText('')
                          setRecordPicker('claim-role-picker')
                        }}
                        className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
                      >
                        返回角色列表
                      </button>
                    </div>
                  </div>
                ) : recordPicker === 'gain-ability-picker' ? (
                  <div className="overflow-hidden rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40">
                    <div className="p-3">
                      {match.script.roles.length > 0 ? (
                        <>
                          <label className="mb-2.5 block text-xs">
                            <span className="sr-only">搜索剧本角色</span>
                            <input
                              type="search"
                              enterKeyHint="search"
                              autoComplete="off"
                              autoCorrect="off"
                              spellCheck={false}
                              placeholder="搜索角色名…"
                              value={roleChangeQuery}
                              onChange={(e) =>
                                setRoleChangeQuery(e.target.value)
                              }
                              className="min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-base text-[var(--ink)] sm:text-sm"
                            />
                          </label>
                          <div className="flex max-h-60 flex-col gap-2.5 overflow-y-auto pr-0.5">
                            {groupedScriptRoles.map(([faction, list]) => (
                              <div key={faction}>
                                <p className="mb-1 text-xs text-[var(--ink-muted)]">
                                  {FACTION_LABEL[
                                    faction as RoleDef['faction']
                                  ] ?? faction}
                                </p>
                                <div className="flex flex-wrap gap-1.5">
                                  {list.map((role) => (
                                    <button
                                      key={role.id}
                                      type="button"
                                      onClick={() => pickGainAbilityRole(role)}
                                      className="min-h-9 rounded-md touch-manipulation"
                                    >
                                      <RoleChip role={role} />
                                    </button>
                                  ))}
                                </div>
                              </div>
                            ))}
                            {groupedScriptRoles.length === 0 && (
                              <p className="text-xs text-[var(--ink-muted)]">
                                没有匹配「{roleChangeQuery.trim()}」的角色
                              </p>
                            )}
                          </div>
                        </>
                      ) : (
                        <p className="text-xs text-[var(--ink-muted)]">
                          当前脚本没有角色 — 可在「圆桌」导入脚本 JSON，或点下方自定义能力
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setCustomAbilityText('')
                        setRecordPicker('gain-ability-custom')
                      }}
                      className="flex min-h-12 w-full items-center px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation border-t border-[var(--line)] bg-[var(--bg-deep)]/40"
                    >
                      自定义能力…
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRoleChangeQuery('')
                        setCustomAbilityText('')
                        setRecordPicker('player')
                      }}
                      className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
                    >
                      返回动作选择
                    </button>
                  </div>
                ) : recordPicker === 'gain-ability-custom' ? (
                  <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
                    <p className="mb-2 text-sm text-[var(--ink)]">
                      {pendingPlayer
                        ? playerLogLabel(match, pendingPlayer)
                        : '玩家'}
                      获得了…
                    </p>
                    <label className="block text-xs text-[var(--ink-muted)]">
                      获得的能力（未写「能力」时自动补全「的能力」）
                      <input
                        type="text"
                        autoFocus
                        className="mt-1 min-h-11 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-2 text-base text-[var(--ink)] sm:text-sm"
                        placeholder="例如：杀手（自动记为获得了杀手的能力）"
                        value={customAbilityText}
                        onChange={(e) => setCustomAbilityText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            confirmCustomAbility(true)
                          }
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      disabled={!customAbilityText.trim()}
                      onClick={() => confirmCustomAbility(true)}
                      className="mt-3 min-h-11 w-full rounded-md bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white touch-manipulation disabled:opacity-50"
                    >
                      写入记录
                    </button>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={!customAbilityText.trim()}
                        onClick={() => confirmCustomAbility(false)}
                        className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink)] touch-manipulation disabled:opacity-50"
                      >
                        加入草稿继续编辑
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCustomAbilityText('')
                          setRecordPicker('gain-ability-picker')
                        }}
                        className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
                      >
                        返回角色列表
                      </button>
                    </div>
                  </div>
                ) : recordPicker === 'mad' ? (
                  <div className="overflow-hidden rounded-md border border-[var(--line)]">
                    {MADNESS_OPTIONS.map((opt, i) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => pickMadnessOption(opt)}
                        className={`flex min-h-12 w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation ${
                          i > 0 ? 'border-t border-[var(--line)]' : ''
                        } bg-[var(--bg-deep)]/40 hover:bg-[var(--bg-elevated)]/70`}
                      >
                        <span>{opt.label}</span>
                        {(opt.needsRole ||
                          opt.needsTargetPlayer ||
                          opt.needsCustomText) && (
                          <span
                            aria-hidden
                            className="shrink-0 text-sm text-[var(--ink-muted)]"
                          >
                            ›
                          </span>
                        )}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        setPendingMadOptionId(null)
                        setCustomMadText('')
                        setRecordPicker('status-anomaly')
                      }}
                      className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
                    >
                      返回状态异常
                    </button>
                  </div>
                ) : recordPicker === 'mad-role' ? (
                  <div className="overflow-hidden rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40">
                    <div className="p-3">
                      {match.script.roles.length > 0 ? (
                        <>
                          <label className="mb-2.5 block text-xs">
                            <span className="sr-only">搜索剧本角色</span>
                            <input
                              type="search"
                              enterKeyHint="search"
                              autoComplete="off"
                              autoCorrect="off"
                              spellCheck={false}
                              placeholder="搜索角色名…"
                              value={roleChangeQuery}
                              onChange={(e) =>
                                setRoleChangeQuery(e.target.value)
                              }
                              className="min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-base text-[var(--ink)] sm:text-sm"
                            />
                          </label>
                          <div className="flex max-h-60 flex-col gap-2.5 overflow-y-auto pr-0.5">
                            {groupedScriptRoles.map(([faction, list]) => (
                              <div key={faction}>
                                <p className="mb-1 text-xs text-[var(--ink-muted)]">
                                  {FACTION_LABEL[
                                    faction as RoleDef['faction']
                                  ] ?? faction}
                                </p>
                                <div className="flex flex-wrap gap-1.5">
                                  {list.map((role) => (
                                    <button
                                      key={role.id}
                                      type="button"
                                      onClick={() => pickMadnessRole(role)}
                                      className="min-h-9 rounded-md touch-manipulation"
                                    >
                                      <RoleChip role={role} />
                                    </button>
                                  ))}
                                </div>
                              </div>
                            ))}
                            {groupedScriptRoles.length === 0 && (
                              <p className="text-xs text-[var(--ink-muted)]">
                                没有匹配「{roleChangeQuery.trim()}」的角色
                              </p>
                            )}
                          </div>
                        </>
                      ) : (
                        <p className="text-xs text-[var(--ink-muted)]">
                          当前脚本没有角色 — 可在「圆桌」导入脚本 JSON，或返回选择自定义疯狂内容
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setRoleChangeQuery('')
                        setRecordPicker('mad')
                      }}
                      className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
                    >
                      返回疯狂选项
                    </button>
                  </div>
                ) : recordPicker === 'mad-target' ? (
                  <div className="overflow-hidden rounded-md border border-[var(--line)]">
                    {sortedPlayers.map((p, i) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => pickMadnessTarget(p)}
                        className={`flex min-h-12 w-full items-center px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation ${
                          i > 0 ? 'border-t border-[var(--line)]' : ''
                        } bg-[var(--bg-deep)]/40`}
                      >
                        {playerOptionLabel(match, p)}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setRecordPicker('mad')}
                      className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
                    >
                      返回疯狂选项
                    </button>
                  </div>
                ) : recordPicker === 'mad-custom' ? (
                  <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
                    <p className="mb-2 text-sm text-[var(--ink)]">
                      {pendingPlayer
                        ? playerLogLabel(match, pendingPlayer)
                        : '玩家'}
                      疯狂了：…
                    </p>
                    <label className="block text-xs text-[var(--ink-muted)]">
                      自定义疯狂内容
                      <span className="ml-1 font-normal text-[var(--ink-muted)]/80">
                        （输入 @ 引用角色，&amp; 引用玩家，划选文字可上色）
                      </span>
                      <RoleMentionInput
                        className="mt-1 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-2 text-base text-[var(--ink)] sm:text-sm"
                        rows={2}
                        value={customMadText}
                        onChange={setCustomMadText}
                        roles={match.script.roles}
                        players={activePhasePlayers}
                        placeholder="例如：自己是@洗衣妇、或 &某玩家 是邪恶的"
                        aria-label="自定义疯狂内容"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={!customMadText.trim()}
                      onClick={() => confirmCustomMad(true)}
                      className="mt-3 min-h-11 w-full rounded-md bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white touch-manipulation disabled:opacity-50"
                    >
                      写入记录
                    </button>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={!customMadText.trim()}
                        onClick={() => confirmCustomMad(false)}
                        className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink)] touch-manipulation disabled:opacity-50"
                      >
                        加入草稿继续编辑
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCustomMadText('')
                          setPendingMadOptionId(null)
                          setRecordPicker('mad')
                        }}
                        className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
                      >
                        返回疯狂选项
                      </button>
                    </div>
                  </div>
                ) : recordPicker === 'ready' ? (
                  <div className="flex flex-col gap-2.5">
                    {editingRawText && (
                      <label className="block text-xs text-[var(--ink-muted)]">
                        补充或修改记录原文
                        <span className="ml-1 font-normal text-[var(--ink-muted)]/80">
                          （输入 @ 引用角色，&amp; 引用玩家，划选文字可上色）
                        </span>
                        <RoleMentionInput
                          autoFocus
                          className="mt-1 w-full rounded-md border border-[var(--line)] bg-[var(--bg-deep)] px-2.5 py-2 text-base text-[var(--ink)] sm:text-sm"
                          rows={3}
                          value={text}
                          onChange={setText}
                          roles={match.script.roles}
                          players={activePhasePlayers}
                          placeholder="输入或修改记录内容… 可用 @角色、&玩家"
                          aria-label="记录原文"
                        />
                      </label>
                    )}
                    <ImageAttachmentPicker
                      compact
                      images={draftImages}
                      uploading={uploadingImages}
                      error={imageUploadError}
                      onSelectFiles={(files) => void handleSelectDraftImages(files)}
                      onRemove={removeDraftImage}
                    />
                    <button
                      type="button"
                      disabled={
                        (!text.trim() && draftImages.length === 0) ||
                        uploadingImages
                      }
                      onClick={() => commitRecordEvent(text, draftIcons)}
                      className="min-h-11 w-full rounded-md bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white touch-manipulation disabled:opacity-50"
                    >
                      写入记录
                    </button>
                    <div
                      className={`grid gap-2 ${
                        recordStepHistory.length > 0
                          ? 'grid-cols-2'
                          : 'grid-cols-3'
                      }`}
                    >
                      {recordStepHistory.length > 0 && (
                        <button
                          type="button"
                          onClick={undoLastRecordStep}
                          className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-1.5 text-xs font-medium text-[var(--ink)] touch-manipulation"
                        >
                          返回上一级
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setEditingRawText((v) => !v)}
                        className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-1.5 text-xs text-[var(--ink)] touch-manipulation"
                      >
                        {editingRawText ? '收起编辑' : '编辑原文'}
                      </button>
                      <button
                        type="button"
                        onClick={() => goToRecordHome(false)}
                        className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-1.5 text-xs text-[var(--ink)] touch-manipulation"
                      >
                        继续追加
                      </button>
                      <button
                        type="button"
                        onClick={() => goToRecordHome(true)}
                        className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-1.5 text-xs text-[var(--ink-muted)] touch-manipulation"
                      >
                        清空重选
                      </button>
                    </div>
                  </div>
                ) : recordPicker === 'player' ? (
                  <div className="flex flex-col gap-2.5">
                    {pendingAbilitySuggestions.length > 0 && (
                      <section
                        aria-label="能力快捷推荐"
                        className="overflow-hidden rounded-md border border-[var(--accent-soft)]/40 bg-[var(--bg-elevated)]/70"
                      >
                        <div className="border-b border-[var(--line)]/80 px-3 py-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-[var(--accent-soft)]">
                              能力快捷推荐
                              {pendingPlayerEffectiveRole?.name
                                ? ` · ${pendingPlayerEffectiveRole.name}`
                                : ''}
                            </span>
                            <span className="truncate text-[11px] text-[var(--ink-muted)]">
                              {pendingAbilityReport.wikiEntry &&
                              pendingAbilityReport.wikiEntry.categories.length >
                                0
                                ? `百科词条 · ${pendingAbilityReport.wikiEntry.categories.slice(0, 3).join(' / ')}`
                                : '自动匹配能力关键词'}
                            </span>
                          </div>
                          {pendingPlayerAbilityText && (
                            <p
                              className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-[var(--ink-muted)]"
                              title={pendingPlayerAbilityText}
                            >
                              {pendingPlayerAbilityText}
                            </p>
                          )}
                        </div>
                        <div>
                          {pendingAbilitySuggestions.map((s, idx) => (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => applyAbilitySuggestion(s)}
                              className={`flex min-h-12 w-full items-center gap-2.5 px-3 py-2 text-left touch-manipulation transition hover:bg-[var(--bg-panel)]/70 ${
                                idx > 0 ? 'border-t border-[var(--line)]/70' : ''
                              }`}
                            >
                              <PlayerActionIcon
                                id={s.icon}
                                className="size-4 shrink-0 text-[var(--accent-soft)]"
                              />
                              <span className="min-w-0 flex-1">
                                <span className="block text-sm font-medium text-[var(--ink)]">
                                  {s.label}
                                </span>
                                <span className="block text-[11px] text-[var(--ink-muted)]">
                                  {s.hint}
                                </span>
                              </span>
                              {s.badge && (
                                <span className="shrink-0 rounded border border-[var(--accent-soft)]/40 bg-[var(--bg-deep)]/60 px-1.5 py-0.5 text-[10px] text-[var(--accent-soft)]">
                                  {s.badge}
                                </span>
                              )}
                            </button>
                          ))}
                        </div>
                      </section>
                    )}
                    {pendingAbilitySuggestions.length > 0 && (
                      <p className="px-0.5 text-[11px] text-[var(--ink-muted)]">
                        全部动作
                      </p>
                    )}
                    <div className="overflow-hidden rounded-md border border-[var(--line)]">
                      {PLAYER_RECORD_ACTIONS.map((opt, i) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => pickPlayerAction(opt)}
                          className={`flex min-h-12 w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation ${
                            i > 0 ? 'border-t border-[var(--line)]' : ''
                          } bg-[var(--bg-deep)]/40`}
                        >
                          <PlayerActionIcon
                            id={opt.id}
                            className="size-4 shrink-0 text-[var(--ink-muted)]"
                          />
                          <span className="min-w-0 flex-1">{opt.label}</span>
                          <span className="shrink-0 text-xs text-[var(--ink-muted)]">
                            {opt.tag}
                          </span>
                        </button>
                      ))}
                      {composer.entryPlayerId ? (
                        <button
                          type="button"
                          onClick={() => {
                            setComposer({
                              phaseId: composer.phaseId,
                              mode: 'record',
                            })
                            clearPendingSteps()
                            setRecordPicker('root')
                          }}
                          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
                        >
                          切换为群体 / 全局记录
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            clearPendingSteps()
                            setRecordPicker('root')
                          }}
                          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
                        >
                          返回对象选择
                        </button>
                      )}
                    </div>
                    {text.trim() && (
                      <button
                        type="button"
                        onClick={() => enterReadyState(false)}
                        className="min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
                      >
                        返回当前草稿
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-col gap-3.5">
                    <div>
                      <p className="mb-1.5 text-xs text-[var(--ink-muted)]">
                        说书人 / 群体记录
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        {GROUP_ENTITY_OPTIONS.map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => openGroupPicker(opt.id)}
                            className={`min-h-11 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-sm touch-manipulation ${toneClass(opt.tone)}`}
                          >
                            {opt.label}
                            {opt.hint && (
                              <span className="mt-0.5 block text-[10px] font-normal text-[var(--ink-muted)]">
                                {opt.hint}
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <p className="mb-1.5 text-xs text-[var(--ink-muted)]">
                        全局功能
                      </p>
                      <div className="overflow-hidden rounded-md border border-[var(--line)]">
                        {GLOBAL_RECORD_ACTIONS.map((action, i) => (
                          <button
                            key={action.id}
                            type="button"
                            onClick={() => pickGlobalAction(action)}
                            className={`flex min-h-12 w-full items-center justify-between gap-2 px-3 py-2 text-left touch-manipulation ${
                              i > 0 ? 'border-t border-[var(--line)]' : ''
                            } bg-[var(--bg-deep)]/40`}
                          >
                            <span className="min-w-0">
                              <span className="block text-sm text-[var(--ink)]">
                                {action.label}
                              </span>
                              <span className="block text-[11px] text-[var(--ink-muted)]">
                                {action.hint}
                              </span>
                            </span>
                            <span
                              aria-hidden
                              className="shrink-0 text-xs text-[var(--ink-muted)]"
                            >
                              ›
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>

                    {text.trim() && (
                      <button
                        type="button"
                        onClick={() => enterReadyState(false)}
                        className="min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
                      >
                        返回当前草稿
                      </button>
                    )}
                  </div>
                )}
              </>
            ) : composer.mode === 'image' ? (
              <div className="flex flex-col gap-3">
                <ImageAttachmentPicker
                  images={draftImages}
                  uploading={uploadingImages}
                  error={imageUploadError}
                  onSelectFiles={(files) => void handleSelectDraftImages(files)}
                  onRemove={removeDraftImage}
                />

                <label className="block text-xs text-[var(--ink-muted)]">
                  图片说明（可选）
                  <span className="ml-1 font-normal text-[var(--ink-muted)]/80">
                    （输入 @ 引用角色，&amp; 引用玩家，划选文字可上色）
                  </span>
                  <RoleMentionInput
                    className="mt-1 w-full rounded-md border border-[var(--line)] bg-[var(--bg-deep)] px-2.5 py-2 text-base text-[var(--ink)] sm:text-sm"
                    rows={2}
                    value={text}
                    onChange={setText}
                    roles={match.script.roles}
                    players={activePhasePlayers}
                    placeholder="可补充一句说明，留空则仅插入图片… 可用 @角色、&玩家"
                    aria-label="图片说明"
                  />
                </label>

                <label className="flex items-center gap-2 text-xs text-[var(--ink-muted)]">
                  <input
                    type="checkbox"
                    checked={endWithPeriod}
                    onChange={(e) => setEndWithPeriod(e.target.checked)}
                    className="size-4 accent-[var(--accent)]"
                  />
                  句号结尾
                </label>

                {text.trim() ? (
                  <p className="rounded-md bg-[var(--bg-deep)]/60 px-2.5 py-2 text-sm leading-snug text-[var(--ink)]">
                    <span className="mr-2 text-xs text-[var(--ink-muted)]">
                      预览
                    </span>
                    <EventLogText
                      text={formatRecordFinalText(text, endWithPeriod)}
                      roles={match.script.roles}
                      players={activePhasePlayers}
                    />
                  </p>
                ) : null}

                <button
                  type="button"
                  disabled={draftImages.length === 0 || uploadingImages}
                  className="mt-1 min-h-11 w-full rounded-md bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white touch-manipulation disabled:opacity-50"
                  onClick={submitComposer}
                >
                  写入图片记录
                </button>
              </div>
            ) : isPlayerLockedCustom && lockedActorPlayer ? (
              <div className="flex flex-col gap-3">
                <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
                  行动者已固定为「{playerLogLabel(match, lockedActorPlayer)}」，直接填写记录文本即可。
                </p>

                <div className="text-xs text-[var(--ink-muted)]">
                  <span>行动者</span>
                  <div className="mt-1 flex min-h-11 w-full items-center justify-between gap-2 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-2 text-base text-[var(--ink)] sm:text-sm">
                    <span className="flex min-w-0 items-center gap-1.5 font-medium">
                      {(() => {
                        const resolved = resolveSeatRoles(
                          lockedActorPlayer,
                          match.script.roles,
                        )
                        const displayRole =
                          resolved.mainRole ?? resolved.overrideRole
                        const trueRole =
                          resolved.overrideRole ?? resolved.mainRole
                        const color = resolvePlayerMentionColor(
                          trueRole,
                          lockedActorPlayer.alignment,
                          lockedActorPlayer.alignmentColor,
                        )
                        return (
                          <>
                            {displayRole && (
                              <RoleIcon role={displayRole} size={18} />
                            )}
                            <span
                              className="truncate"
                              style={color ? { color } : undefined}
                            >
                              {playerOptionLabel(match, lockedActorPlayer)}
                            </span>
                          </>
                        )
                      })()}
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
                    value={text}
                    onChange={setText}
                    roles={match.script.roles}
                    players={activePhasePlayers}
                    placeholder="直接续写该玩家的记录内容… 例如：与 &某玩家 私聊并声称自己是 @洗衣妇"
                    aria-label="玩家自定义文本"
                  />
                </label>

                <label className="flex items-center gap-2 text-xs text-[var(--ink-muted)]">
                  <input
                    type="checkbox"
                    checked={endWithPeriod}
                    onChange={(e) => setEndWithPeriod(e.target.checked)}
                    className="size-4 accent-[var(--accent)]"
                  />
                  句号结尾
                </label>

                {finalCustomPreview ? (
                  <p
                    data-testid="custom-text-preview"
                    className="rounded-md bg-[var(--bg-deep)]/60 px-2.5 py-2 text-sm leading-snug text-[var(--ink)]"
                  >
                    <span className="mr-2 text-xs text-[var(--ink-muted)]">
                      预览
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
                  images={draftImages}
                  uploading={uploadingImages}
                  error={imageUploadError}
                  onSelectFiles={(files) => void handleSelectDraftImages(files)}
                  onRemove={removeDraftImage}
                />

                <button
                  type="button"
                  disabled={
                    (!finalCustomPreview && draftImages.length === 0) ||
                    uploadingImages
                  }
                  className="mt-1 min-h-11 w-full rounded-md bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white touch-manipulation disabled:opacity-50"
                  onClick={submitComposer}
                >
                  写入文本
                </button>

                {composer.returnToPlayerId && (
                  <button
                    type="button"
                    onClick={() => {
                      const backPlayerId = composer.returnToPlayerId!
                      const saved = composer.returnRecordDraft
                      setComposer({
                        phaseId: composer.phaseId,
                        mode: 'record',
                        entryPlayerId: composer.entryPlayerId,
                      })
                      setActorIds([''])
                      setActorSlotIndex(0)
                      setActionId('')
                      setCustomActionText('')
                      setCustomActionColor(CUSTOM_ACTION_DEFAULT_COLOR)
                      setTargetIds([backPlayerId])
                      setTargetSlotIndex(0)
                      setText(saved?.text ?? '')
                      setDraftIcons(saved?.draftIcons ?? [])
                      setPendingPlayerId(backPlayerId)
                      setRecordPicker('player')
                    }}
                    className="min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
                  >
                    返回动作选择
                  </button>
                )}
              </div>
            ) : (
              <>
                <p className="mb-2 text-xs text-[var(--ink-muted)]">
                  {composer.lockedActorGroupId ? (
                    <>
                      行动者已固定为「{getGroupEntity(composer.lockedActorGroupId).label}」，点选左侧圆桌座位可填
                      <button
                        type="button"
                        className="mx-1 text-[var(--accent-soft)] underline underline-offset-2 touch-manipulation"
                        onClick={() => {
                          if (targetIds.length === 0) addTargetSlot()
                          else setPickField('target')
                        }}
                      >
                        目标
                        {targetIds.length > 0 ? ` ${targetSlotIndex + 1}` : ''}
                      </button>
                    </>
                  ) : (
                    <>
                      点选左侧圆桌座位可填
                      <button
                        type="button"
                        className={`mx-1 underline-offset-2 touch-manipulation ${
                          pickField === 'actor'
                            ? 'text-[var(--accent-soft)] underline'
                            : 'text-[var(--ink-muted)]'
                        }`}
                        onClick={() => {
                          if (actorIds.length === 0) addActorSlot()
                          else setPickField('actor')
                        }}
                      >
                        行动者
                        {actorIds.length > 0 ? ` ${actorSlotIndex + 1}` : ''}
                      </button>
                      /
                      <button
                        type="button"
                        className={`mx-1 underline-offset-2 touch-manipulation ${
                          pickField === 'target'
                            ? 'text-[var(--accent-soft)] underline'
                            : 'text-[var(--ink-muted)]'
                        }`}
                        onClick={() => {
                          if (targetIds.length === 0) addTargetSlot()
                          else setPickField('target')
                        }}
                      >
                        目标
                        {targetIds.length > 0 ? ` ${targetSlotIndex + 1}` : ''}
                      </button>
                    </>
                  )}
                </p>

                <div className="flex flex-col gap-2.5">
                  <div className="text-xs text-[var(--ink-muted)]">
                    {composer.lockedActorGroupId ? (
                      <>
                        <span>行动者</span>
                        <div className="mt-1 flex min-h-11 w-full items-center justify-between gap-2 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-2 text-base text-[var(--ink)] sm:text-sm">
                          <span
                            className={`min-w-0 font-medium ${toneClass(
                              getGroupEntity(composer.lockedActorGroupId).tone,
                            )}`}
                          >
                            <EventLogText
                              text={formatGroupActorLabel(
                                composer.lockedActorGroupId,
                                memberTokensForGroup(
                                  composer.lockedActorGroupId,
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
                              onClick={addActorSlot}
                              className="min-h-9 min-w-9 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] text-sm text-[var(--ink)] touch-manipulation"
                              aria-label="添加行动者"
                              title="添加行动者"
                            >
                              +
                            </button>
                            <button
                              type="button"
                              disabled={actorIds.length === 0}
                              onClick={() =>
                                removeActorSlot(
                                  Math.min(
                                    actorSlotIndex,
                                    Math.max(0, actorIds.length - 1),
                                  ),
                                )
                              }
                              className="min-h-9 min-w-9 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] text-sm text-[var(--ink)] touch-manipulation disabled:opacity-40"
                              aria-label="移除当前行动者"
                              title="移除当前行动者"
                            >
                              −
                            </button>
                          </div>
                        </div>
                        {actorIds.length === 0 ? (
                          <p className="rounded-md border border-dashed border-[var(--line)] bg-[var(--bg-deep)]/40 px-2 py-2 text-[var(--ink-muted)]">
                            无行动者槽 — 点 + 添加，或仅写文本
                          </p>
                        ) : (
                          <ul className="flex flex-col gap-1.5">
                            {actorIds.map((aid, index) => (
                              <li
                                key={`actor-slot-${index}`}
                                className="flex gap-1.5"
                              >
                                <select
                                  className={`min-h-11 min-w-0 flex-1 rounded-md border px-2 py-2 text-base text-[var(--ink)] sm:text-sm ${
                                    pickField === 'actor' &&
                                    actorSlotIndex === index
                                      ? 'border-[var(--accent-soft)] bg-[var(--bg-deep)]'
                                      : 'border-[var(--line)] bg-[var(--bg-deep)]'
                                  }`}
                                  value={aid}
                                  onFocus={() => {
                                    setPickField('actor')
                                    setActorSlotIndex(index)
                                  }}
                                  onChange={(e) =>
                                    setActorAt(index, e.target.value)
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
                                  onClick={() => removeActorSlot(index)}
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
                        {actionId === CUSTOM_ACTION_OPTION_ID
                          ? '（默认黄色字体，按原文拼接）'
                          : '（预览与写入时自动补全「了」与标点）'}
                      </span>
                      <select
                        aria-label="行动"
                        className="mt-1 min-h-11 w-full rounded-md border border-[var(--line)] bg-[var(--bg-deep)] px-2 py-2 text-base text-[var(--ink)] sm:text-sm"
                        value={actionId}
                        onChange={(e) => {
                          const next = e.target.value
                          setActionId(next)
                          if (next === CUSTOM_ACTION_OPTION_ID && !customActionColor) {
                            setCustomActionColor(CUSTOM_ACTION_DEFAULT_COLOR)
                          }
                        }}
                      >
                        <option value="">（无）</option>
                        {customTextActions.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.label}
                          </option>
                        ))}
                        <option value={CUSTOM_ACTION_OPTION_ID}>
                          自定义行动…
                        </option>
                      </select>
                    </label>
                    {actionId === CUSTOM_ACTION_OPTION_ID && (
                      <div className="mt-1.5 rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/60 p-2">
                        <input
                          type="text"
                          value={customActionText}
                          onChange={(e) => setCustomActionText(e.target.value)}
                          placeholder="输入自定义行动，如：私聊了、交换座位、发动技能…"
                          aria-label="自定义行动内容"
                          className="min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-base font-medium sm:text-sm"
                          style={
                            customActionColor
                              ? { color: customActionColor }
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
                              customActionColor === CUSTOM_ACTION_DEFAULT_COLOR
                            }
                            onClick={() =>
                              setCustomActionColor(CUSTOM_ACTION_DEFAULT_COLOR)
                            }
                            className={`size-4 shrink-0 rounded-full border transition hover:scale-110 touch-manipulation ${
                              customActionColor === CUSTOM_ACTION_DEFAULT_COLOR
                                ? 'border-[var(--ink)] ring-2 ring-[var(--brass)] ring-offset-1'
                                : 'border-black/20'
                            }`}
                            style={{
                              backgroundColor: CUSTOM_ACTION_DEFAULT_COLOR,
                            }}
                          />
                          {TEXT_COLOR_PRESETS.filter(
                            (p) => p.hex !== CUSTOM_ACTION_DEFAULT_COLOR,
                          ).map((preset) => {
                            const active = customActionColor === preset.hex
                            return (
                              <button
                                key={preset.hex}
                                type="button"
                                title={preset.label}
                                aria-label={`行动字色设为${preset.label}`}
                                aria-pressed={active}
                                onClick={() => setCustomActionColor(preset.hex)}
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
                                customActionColor || CUSTOM_ACTION_DEFAULT_COLOR
                              }
                              onChange={(e) => {
                                const hex = normalizeTextColorHex(e.target.value)
                                if (hex) setCustomActionColor(hex)
                              }}
                              className="size-3 cursor-pointer border-0 bg-transparent p-0"
                            />
                            <span>自选</span>
                          </label>
                          {customActionColor && (
                            <button
                              type="button"
                              onClick={() => setCustomActionColor('')}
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
                          onClick={addTargetSlot}
                          className="min-h-9 min-w-9 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] text-sm text-[var(--ink)] touch-manipulation"
                          aria-label="添加目标"
                          title="添加目标"
                        >
                          +
                        </button>
                        <button
                          type="button"
                          disabled={targetIds.length === 0}
                          onClick={() =>
                            removeTargetSlot(
                              Math.min(
                                targetSlotIndex,
                                Math.max(0, targetIds.length - 1),
                              ),
                            )
                          }
                          className="min-h-9 min-w-9 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] text-sm text-[var(--ink)] touch-manipulation disabled:opacity-40"
                          aria-label="移除当前目标"
                          title="移除当前目标"
                        >
                          −
                        </button>
                      </div>
                    </div>
                    {targetIds.length === 0 ? (
                      <p className="rounded-md border border-dashed border-[var(--line)] bg-[var(--bg-deep)]/40 px-2 py-2 text-[var(--ink-muted)]">
                        无目标槽 — 点 + 添加，或仅写文本
                      </p>
                    ) : (
                      <ul className="flex flex-col gap-1.5">
                        {targetIds.map((tid, index) => (
                          <li key={`target-slot-${index}`} className="flex gap-1.5">
                            <select
                              className={`min-h-11 min-w-0 flex-1 rounded-md border px-2 py-2 text-base text-[var(--ink)] sm:text-sm ${
                                pickField === 'target' &&
                                targetSlotIndex === index
                                  ? 'border-[var(--accent-soft)] bg-[var(--bg-deep)]'
                                  : 'border-[var(--line)] bg-[var(--bg-deep)]'
                              }`}
                              value={tid}
                              onFocus={() => {
                                setPickField('target')
                                setTargetSlotIndex(index)
                              }}
                              onChange={(e) =>
                                setTargetAt(index, e.target.value)
                              }
                              aria-label={`目标 ${index + 1}`}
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
                              onClick={() => removeTargetSlot(index)}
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

                <label className="mt-2.5 block text-xs text-[var(--ink-muted)]">
                  文本
                  <span className="ml-1 font-normal text-[var(--ink-muted)]/80">
                    （输入 @ 引用角色，&amp; 引用玩家，划选文字可上色）
                  </span>
                  <RoleMentionInput
                    className="mt-1 w-full rounded-md border border-[var(--line)] bg-[var(--bg-deep)] px-2 py-2 text-base text-[var(--ink)] sm:text-sm"
                    rows={3}
                    value={text}
                    onChange={setText}
                    roles={match.script.roles}
                    players={activePhasePlayers}
                    placeholder="写下本阶段备注… 可用 @角色、&玩家"
                    aria-label="自定义文本"
                  />
                </label>

                <label className="mt-2 flex items-center gap-2 text-xs text-[var(--ink-muted)]">
                  <input
                    type="checkbox"
                    checked={endWithPeriod}
                    onChange={(e) => setEndWithPeriod(e.target.checked)}
                    className="size-4 accent-[var(--accent)]"
                  />
                  句号结尾
                </label>

                {finalCustomPreview ? (
                  <p
                    data-testid="custom-text-preview"
                    className="mt-2 rounded-md bg-[var(--bg-deep)]/60 px-2.5 py-2 text-sm leading-snug text-[var(--ink)]"
                  >
                    <span className="mr-2 text-xs text-[var(--ink-muted)]">
                      预览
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
                    images={draftImages}
                    uploading={uploadingImages}
                    error={imageUploadError}
                    onSelectFiles={(files) => void handleSelectDraftImages(files)}
                    onRemove={removeDraftImage}
                  />
                </div>

                <button
                  type="button"
                  disabled={
                    (!finalCustomPreview && draftImages.length === 0) ||
                    uploadingImages
                  }
                  className="mt-4 min-h-11 w-full rounded-md bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white touch-manipulation disabled:opacity-50"
                  onClick={submitComposer}
                >
                  写入文本
                </button>

                {composer.returnToGroup && (
                  <button
                    type="button"
                    onClick={() => {
                      const back = composer.returnToGroup!
                      const saved = composer.returnRecordDraft
                      setComposer({
                        phaseId: composer.phaseId,
                        mode: 'record',
                        entryPlayerId: composer.entryPlayerId,
                      })
                      setActorIds([''])
                      setActorSlotIndex(0)
                      setActionId('')
                      setCustomActionText('')
                      setCustomActionColor(CUSTOM_ACTION_DEFAULT_COLOR)
                      setTargetIds([''])
                      setTargetSlotIndex(0)
                      setText(saved?.text ?? '')
                      setDraftIcons(saved?.draftIcons ?? [])
                      setPendingGroupId(back.groupId)
                      setPendingGroupParentActionId(back.parentActionId ?? null)
                      setPendingGroupActionId(null)
                      setRecordPicker(
                        back.parentActionId ? 'group-submenu' : 'group-menu',
                      )
                    }}
                    className="mt-2 min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
                  >
                    返回上一级
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {editingEvent && (
        <EditEventModal
          key={editingEvent.id}
          match={match}
          event={editingEvent}
          playersBeforeEvent={
            timeline.playersBeforeEvent.get(editingEvent.id) ??
            timeline.initialPlayers
          }
          onClose={() => setEditingEventId(null)}
          onSave={(eventId, patch) => {
            onUpdateEvent(eventId, patch)
            setEditingEventId(null)
          }}
        />
      )}

      {pendingDeleteEvent && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center p-3 sm:items-center"
          style={{ background: 'var(--overlay)' }}
          role="presentation"
          onClick={() => setPendingDeleteEventId(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-event-dialog-title"
            className="w-full max-w-sm rounded-xl border border-[var(--line)] bg-[var(--bg-panel)] p-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3
              id="delete-event-dialog-title"
              className="text-base font-medium text-[var(--ink)]"
            >
              确认删除这条记录？
            </h3>
            {(pendingDeleteEvent.text ||
              readEventImages(pendingDeleteEvent).length > 0) && (
              <div className="mt-2.5 rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/60 px-3 py-2 text-sm leading-snug text-[var(--ink)]">
                {pendingDeleteEvent.text ? (
                  <EventLogText
                    text={pendingDeleteEvent.text}
                    roles={match.script.roles}
                    players={
                      timeline.playersBeforeEvent.get(pendingDeleteEvent.id) ??
                      timeline.initialPlayers
                    }
                  />
                ) : null}
                {readEventImages(pendingDeleteEvent).length > 0 && (
                  <p className="text-xs text-[var(--ink-muted)]">
                    含 {readEventImages(pendingDeleteEvent).length} 张附图
                  </p>
                )}
              </div>
            )}
            <p className="mt-2.5 text-xs leading-relaxed text-[var(--ink-muted)]">
              删除后无法撤销，相关玩家的角色与阵营状态会按剩余记录重新计算。
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPendingDeleteEventId(null)}
                className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink)] touch-manipulation"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = pendingDeleteEvent.id
                  setPendingDeleteEventId(null)
                  onRemoveEvent(id)
                }}
                className="min-h-10 rounded-md bg-[var(--danger)] px-3 py-2 text-sm font-medium text-white touch-manipulation"
              >
                确认删除
              </button>
            </div>
          </div>
        </div>
      )}

      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(15, 17, 21, 0.82)' }}
          role="presentation"
          onClick={() => setLightboxImage(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="图片预览"
            className="relative flex max-h-[90dvh] max-w-[92vw] flex-col items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={lightboxImage.dataUrl}
              alt={lightboxImage.caption ?? '日志附图大图'}
              className="max-h-[80dvh] max-w-full rounded-lg bg-black/20 object-contain shadow-2xl"
            />
            <button
              type="button"
              onClick={() => setLightboxImage(null)}
              className="min-h-10 rounded-md border border-white/20 bg-black/60 px-4 py-1.5 text-sm text-white touch-manipulation hover:bg-black/80"
            >
              关闭预览
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
