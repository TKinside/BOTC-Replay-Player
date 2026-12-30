import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Award,
  BarChart3,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Megaphone,
  Plus,
  ScrollText,
  Search,
  Trash2,
  Trophy,
  Users,
  X,
} from 'lucide-react-native';
import {
  DEFAULT_CUSTOM_AWARDS,
  STORYTELLER_RECORD_SECTIONS,
  allPlayerRefs,
  appendRecordSnippet,
  buildCustomQuickActionStatusPatches,
  composeAnnounceWinnerSnippet,
  composeFieldStatsReportOption,
  composeGrantAwardLogText,
  composeGroupSubActionSnippet,
  composeMultiPlayerSharedActionText,
  customStatusKey,
  demonRefs,
  evilCampRefs,
  extractCustomQuickActionTargetIds,
  formatRecordFinalText,
  getAnnounceWinnerOptions,
  getFieldStatsReportOptions,
  getGlobalRecordActions,
  getGroupEntity,
  getGroupEntityOptions,
  getGroupSubActions,
  goodCampRefs,
  inferAbilitySuggestionReport,
  isCustomQuickActionComplete,
  localizeRoleName,
  minionRefs,
  officialRoleLibrary,
  outsiderRefs,
  parseCustomQuickActionTemplate,
  playerMentionToken,
  readMatchScriptGlobalQuickActions,
  removeMatchScriptGlobalQuickAction,
  renderCustomQuickActionTemplate,
  resolveSeatRoles,
  setMatchDemonBluffs,
  setMatchOutcome,
  townsfolkRefs,
  upsertMatchPlayerAward,
  upsertMatchScriptGlobalQuickAction,
  type AbilitySuggestion,
  type AnnounceWinnerOptionId,
  type CustomRoleQuickAction,
  type EffectivePlayer,
  type FieldStatsReportOptionId,
  type GameEvent,
  type GroupEntityId,
  type GroupSubAction,
  type Match,
  type MultiPlayerSharedActionKind,
  type Phase,
  type PlayerStatusSyncResult,
  type RoleDef,
  type StatusPatch,
} from '../core/sharedEngine';
import { mobileSettingsStore } from '../storage/mobileSettingsStore';
import { triggerHaptic } from '../motion/haptics';
import { AbilityActionSheet, type AbilityActionCommitMeta } from './AbilityActionSheet';
import { RoleMedallion, WaxSealButton } from './TarotPrimitives';
import {
  COLORS,
  FONTS,
  RADII,
  SPACING,
  TYPOGRAPHY,
  getFactionColor,
  getFactionLabel,
} from '../theme/gothicTarot';

export type QuickLogInitialSection = 'main' | 'storyteller';

export interface QuickLogModalProps {
  visible: boolean;
  match: Match;
  phase: Phase;
  allPlayers: readonly EffectivePlayer[];
  liveStatusSync: PlayerStatusSyncResult;
  initialSection?: QuickLogInitialSection;
  initialPhaseId?: string;
  onClose: () => void;
  onCommitEvent: (event: GameEvent, nextMatchOverride?: Match) => void;
  onUpdateMatch?: (updater: (m: Match) => Match) => void;
  onSetOutcome?: (
    winner: 'good' | 'evil' | 'draw' | 'custom',
    note: string,
    customLabel?: string,
  ) => void;
  onOpenRoleAbility?: (seatId: string, phaseId: string) => void;
  onLaunchAbilityAction?: (params: {
    role: RoleDef;
    suggestion: AbilitySuggestion;
    phaseId: string;
  }) => void;
  onOpenSeatManage?: (playerId: string) => void;
}

type SubView =
  | { kind: 'main' }
  | { kind: 'multi-player' }
  | { kind: 'group-menu'; groupId: GroupEntityId; parentAction?: GroupSubAction }
  | { kind: 'group-step'; groupId: GroupEntityId; action: GroupSubAction }
  | { kind: 'custom-action-run'; action: CustomRoleQuickAction }
  | { kind: 'announce-winner' }
  | { kind: 'field-stats' }
  | { kind: 'global-announcement' };

const HIT_SLOP_SM = { top: 4, bottom: 4, left: 4, right: 4 } as const;
const INITIAL_ROLE_LIMIT = 36;

const BUILTIN_GLOBAL_SHORTCUTS: readonly {
  id: string;
  label: string;
  snippet: string;
}[] = [
  {
    id: 'builtin-peaceful-night',
    label: '平安夜宣告',
    snippet: '说书人宣布：昨夜为平安夜，无人死亡',
  },
  {
    id: 'builtin-dusk',
    label: '全员闭眼入夜',
    snippet: '黄昏降临，全体玩家闭眼进入夜晚',
  },
  {
    id: 'builtin-dawn',
    label: '全员睁眼天亮',
    snippet: '天亮了，全体玩家睁眼进入白天讨论',
  },
  {
    id: 'builtin-nomination-open',
    label: '开启提名阶段',
    snippet: '说书人宣布进入提名阶段',
  },
];

const GLOBAL_ANNOUNCEMENT_PRESETS: readonly string[] = [
  '进入自由讨论阶段',
  '进入提名与处决阶段',
  '说书人暂停核对魔典状态',
  '触发相克规则裁定',
  '传奇角色效果触发',
];

const MULTI_ACTION_OPTIONS: readonly {
  id: MultiPlayerSharedActionKind;
  label: string;
}[] = [
  { id: 'choose', label: '选择' },
  { id: 'learn', label: '得知' },
  { id: 'status', label: '状态异常' },
  { id: 'death', label: '死亡' },
  { id: 'custom', label: '自由描述' },
];

const MULTI_STATUS_OPTIONS: readonly {
  id: 'poisoned' | 'drunk' | 'mad' | 'protected' | 'custom';
  label: string;
}[] = [
  { id: 'poisoned', label: '中毒' },
  { id: 'drunk', label: '醉酒' },
  { id: 'mad', label: '疯狂' },
  { id: 'protected', label: '受保护' },
  { id: 'custom', label: '自定义' },
];

const MULTI_DEATH_OPTIONS: readonly {
  id: 'died' | 'executed' | 'no-death' | 'revived';
  label: string;
}[] = [
  { id: 'died', label: '死亡' },
  { id: 'executed', label: '死于处决' },
  { id: 'no-death', label: '不会死亡' },
  { id: 'revived', label: '复活' },
];

function readDefaultPeriodEnding(): boolean {
  try {
    return mobileSettingsStore.getSnapshot().defaultPeriodEnding;
  } catch {
    return true;
  }
}

function makeEventId(tag: string): string {
  return `ev-${tag}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
}

function groupMemberTokensForEntity(
  groupId: GroupEntityId,
  match: Match,
  allPlayers: readonly EffectivePlayer[],
): string[] {
  switch (groupId) {
    case 'all-players':
      return allPlayerRefs(match);
    case 'townsfolk':
      return townsfolkRefs(match, allPlayers);
    case 'outsiders':
      return outsiderRefs(match, allPlayers);
    case 'minions':
      return minionRefs(match, allPlayers);
    case 'demons':
      return demonRefs(match, allPlayers);
    case 'good-players':
      return goodCampRefs(match, allPlayers);
    case 'evil-players':
      return evilCampRefs(match, allPlayers);
    case 'storyteller':
      return [];
  }
}

function buildStatusPatchesForGroupAction(
  action: GroupSubAction,
  playerId: string,
  eventId: string,
): StatusPatch[] {
  switch (action.statusEffect) {
    case 'dead':
      return [{ playerId, statusId: 'dead', op: 'add', sourceEventId: eventId }];
    case 'alive':
      return [{ playerId, statusId: 'dead', op: 'remove', sourceEventId: eventId }];
    case 'poisoned':
      return [{ playerId, statusId: 'poisoned', op: 'add', sourceEventId: eventId }];
    case 'drunk':
      return [{ playerId, statusId: 'drunk', op: 'add', sourceEventId: eventId }];
    case 'mad':
      return [{ playerId, statusId: 'mad', op: 'add', sourceEventId: eventId }];
    case 'clear-anomalies':
      return [
        { playerId, statusId: 'poisoned', op: 'remove', sourceEventId: eventId },
        { playerId, statusId: 'drunk', op: 'remove', sourceEventId: eventId },
        { playerId, statusId: 'mad', op: 'remove', sourceEventId: eventId },
      ];
    default:
      return [];
  }
}

function groupToneColors(tone: string): { accent: string; bg: string; border: string } {
  switch (tone) {
    case 'good':
      return {
        accent: COLORS.townsfolk,
        bg: COLORS.kleinTint,
        border: COLORS.kleinHairline,
      };
    case 'evil':
      return {
        accent: COLORS.crimson,
        bg: COLORS.crimsonTint,
        border: 'rgba(200, 29, 43, 0.28)',
      };
    case 'storyteller':
      return {
        accent: COLORS.ink,
        bg: COLORS.elevated,
        border: COLORS.lineStrong,
      };
    default:
      return {
        accent: COLORS.ink,
        bg: COLORS.canvas,
        border: COLORS.hairline,
      };
  }
}

export function QuickLogModal(props: QuickLogModalProps) {
  const requestCloseRef = useRef<() => void>(props.onClose);
  useEffect(() => {
    if (!props.visible) {
      requestCloseRef.current = props.onClose;
    }
  }, [props.onClose, props.visible]);

  if (!props.visible) return null;
  const resetKey = `${props.initialSection ?? 'main'}-${props.initialPhaseId ?? props.phase.id}`;
  return (
    <Modal
      visible={props.visible}
      transparent
      statusBarTranslucent
      animationType="slide"
      onRequestClose={() => requestCloseRef.current()}
    >
      <QuickLogModalBody
        key={resetKey}
        {...props}
        requestCloseRef={requestCloseRef}
      />
    </Modal>
  );
}

function QuickLogModalBody({
  match,
  phase,
  allPlayers,
  liveStatusSync,
  initialSection = 'main',
  initialPhaseId,
  onClose,
  onCommitEvent,
  onUpdateMatch,
  onSetOutcome,
  onLaunchAbilityAction,
  onOpenSeatManage,
  requestCloseRef,
}: QuickLogModalProps & {
  requestCloseRef: React.MutableRefObject<() => void>;
}) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const mainInputRef = useRef<TextInput | null>(null);
  const submittingRef = useRef<boolean>(false);

  // Target phase (supports backfilling any phase in match.phases)
  const [targetPhaseId, setTargetPhaseId] = useState<string>(() => {
    if (initialPhaseId && match.phases.some((p) => p.id === initialPhaseId)) {
      return initialPhaseId;
    }
    return phase.id;
  });
  const [phasePickerOpen, setPhasePickerOpen] = useState<boolean>(false);

  const targetPhase = useMemo(
    () =>
      match.phases.find((p) => p.id === targetPhaseId) ??
      phase,
    [match.phases, targetPhaseId, phase],
  );

  // Main composer state
  const [draftText, setDraftText] = useState<string>('');
  const [endWithPeriod, setEndWithPeriod] = useState<boolean>(() =>
    readDefaultPeriodEnding(),
  );
  const [showMentionsHelper, setShowMentionsHelper] = useState<boolean>(false);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState<boolean>(false);

  // Navigation sub-view
  const [subView, setSubView] = useState<SubView>(() =>
    initialSection === 'storyteller'
      ? { kind: 'group-menu', groupId: 'storyteller' }
      : { kind: 'main' },
  );

  // Section 1: Inline custom global quick action creator + local mirror
  const [showCustomCreator, setShowCustomCreator] = useState<boolean>(false);
  const [newActionLabel, setNewActionLabel] = useState<string>('');
  const [newActionTemplate, setNewActionTemplate] = useState<string>('');
  const [localCustomActions, setLocalCustomActions] = useState<CustomRoleQuickAction[]>(
    () => readMatchScriptGlobalQuickActions(match),
  );
  const [customSlotValues, setCustomSlotValues] = useState<
    Record<string, string | string[]>
  >({});

  // Section 2: Multi-player shared action state
  const [multiActors, setMultiActors] = useState<string[]>([]);
  const [multiActionKind, setMultiActionKind] =
    useState<MultiPlayerSharedActionKind>('choose');
  const [multiTargets, setMultiTargets] = useState<string[]>([]);
  const [multiStatusKind, setMultiStatusKind] = useState<
    'poisoned' | 'drunk' | 'mad' | 'protected' | 'custom'
  >('poisoned');
  const [multiDeathKind, setMultiDeathKind] = useState<
    'died' | 'executed' | 'no-death' | 'revived'
  >('died');
  const [multiDetail, setMultiDetail] = useState<string>('');

  // Section 3: Group / Storyteller sub-step state
  const [stepPlayerId, setStepPlayerId] = useState<string | null>(null);
  const [stepRecipientId, setStepRecipientId] = useState<string | null>(null);
  const [stepRoleIds, setStepRoleIds] = useState<string[]>([]);
  const [stepAwardId, setStepAwardId] = useState<string>(
    DEFAULT_CUSTOM_AWARDS[0]!.id,
  );
  const [stepNote, setStepNote] = useState<string>('');
  const [roleQuery, setRoleQuery] = useState<string>('');
  const [useAllOfficialRoles, setUseAllOfficialRoles] = useState<boolean>(false);
  const [showAllRoles, setShowAllRoles] = useState<boolean>(false);

  // Inline AbilityActionSheet when Storyteller triggers `st-use-role-ability` and parent didn't pass `onLaunchAbilityAction`
  const [inlineAbilityLaunch, setInlineAbilityLaunch] = useState<{
    role: RoleDef;
    suggestion: AbilitySuggestion;
  } | null>(null);

  // Section 4: Global actions state
  const [winnerOptionId, setWinnerOptionId] =
    useState<AnnounceWinnerOptionId>('good-wins');
  const [customWinnerLabel, setCustomWinnerLabel] = useState<string>('');
  const [winnerNote, setWinnerNote] = useState<string>('');
  const [announcementDraft, setAnnouncementDraft] = useState<string>('');

  const persistedGlobalActions = useMemo(
    () => readMatchScriptGlobalQuickActions(match),
    [match],
  );

  const scriptGlobalActions = useMemo(() => {
    const byId = new Map<string, CustomRoleQuickAction>();
    for (const item of persistedGlobalActions) byId.set(item.id, item);
    for (const item of localCustomActions) byId.set(item.id, item);
    return Array.from(byId.values());
  }, [persistedGlobalActions, localCustomActions]);

  const isDirty =
    draftText.trim().length > 0 ||
    newActionLabel.trim().length > 0 ||
    newActionTemplate.trim().length > 0 ||
    multiDetail.trim().length > 0 ||
    stepNote.trim().length > 0 ||
    winnerNote.trim().length > 0 ||
    customWinnerLabel.trim().length > 0 ||
    announcementDraft.trim().length > 0;

  const handleRequestClose = useCallback(() => {
    if (submittingRef.current) {
      triggerHaptic('warning');
      return;
    }
    if (isDirty) {
      triggerHaptic('selection');
      setShowDiscardConfirm(true);
      return;
    }
    triggerHaptic('selection');
    onClose();
  }, [isDirty, onClose]);

  useEffect(() => {
    requestCloseRef.current = handleRequestClose;
  }, [handleRequestClose, requestCloseRef]);

  const sheetMaxWidth = Math.min(windowWidth, 460);
  const sheetMaxHeight = Math.min(windowHeight * 0.84, 680) + insets.bottom;

  const allOfficialRoles = useMemo(
    () => officialRoleLibrary.listSync('zh-CN'),
    [],
  );

  const filteredRoles = useMemo(() => {
    const pool = useAllOfficialRoles ? allOfficialRoles : match.script.roles;
    const q = roleQuery.trim().toLowerCase();
    if (!q) return pool;
    return pool.filter((r) => {
      const zh = localizeRoleName(r, 'zh-CN').toLowerCase();
      return (
        zh.includes(q) ||
        r.name.toLowerCase().includes(q) ||
        r.id.toLowerCase().includes(q)
      );
    });
  }, [useAllOfficialRoles, allOfficialRoles, match.script.roles, roleQuery]);

  const isSearchingRoles = roleQuery.trim().length > 0;
  const visibleRoles =
    isSearchingRoles || showAllRoles
      ? filteredRoles
      : filteredRoles.slice(0, INITIAL_ROLE_LIMIT);
  const hiddenRoleCount = filteredRoles.length - visibleRoles.length;

  const pickedStUseAbilityRole = useMemo(() => {
    if (
      subView.kind !== 'group-step' ||
      subView.action.id !== 'st-use-role-ability' ||
      stepRoleIds.length === 0
    ) {
      return null;
    }
    const id = stepRoleIds[0]!;
    return (
      match.script.roles.find((r) => r.id === id) ??
      officialRoleLibrary.getRoleSync(id, 'zh-CN') ??
      null
    );
  }, [subView, stepRoleIds, match.script.roles]);

  const stUseAbilitySuggestions = useMemo(() => {
    if (!pickedStUseAbilityRole) return [];
    return inferAbilitySuggestionReport(pickedStUseAbilityRole, {
      phaseKind: targetPhase.kind,
      phaseIndex: targetPhase.index,
      scriptRoles: match.script.roles,
      locale: 'zh-CN',
    }).suggestions;
  }, [pickedStUseAbilityRole, targetPhase.kind, targetPhase.index, match.script.roles]);

  const commitWithLock = useCallback(
    (
      buildPayload: () => {
        event: GameEvent;
        nextMatchOverride?: Match;
        afterCommit?: () => void;
      } | null,
    ) => {
      if (submittingRef.current) return;
      submittingRef.current = true;
      let committed = false;
      try {
        const result = buildPayload();
        if (!result) return;
        result.afterCommit?.();
        onCommitEvent(result.event, result.nextMatchOverride);
        committed = true;
        onClose();
      } finally {
        if (!committed) {
          submittingRef.current = false;
        }
      }
    },
    [onCommitEvent, onClose],
  );

  const handleCommitMainDraft = () => {
    const formatted = formatRecordFinalText(draftText, endWithPeriod, 'zh-CN');
    if (!formatted) return;
    triggerHaptic('light');
    commitWithLock(() => ({
      event: {
        id: makeEventId('custom'),
        typeId: 'custom',
        phaseId: targetPhase.id,
        at: new Date().toISOString(),
        payload: {},
        text: formatted,
      },
    }));
  };

  const resetGroupStepState = () => {
    setStepPlayerId(null);
    setStepRecipientId(null);
    setStepRoleIds([]);
    setStepNote('');
    setRoleQuery('');
    setUseAllOfficialRoles(false);
    setShowAllRoles(false);
  };

  const handleBackNavigation = () => {
    triggerHaptic('selection');
    if (subView.kind === 'group-step') {
      resetGroupStepState();
      setSubView({ kind: 'group-menu', groupId: subView.groupId });
      return;
    }
    if (subView.kind === 'group-menu' && subView.parentAction) {
      setSubView({ kind: 'group-menu', groupId: subView.groupId });
      return;
    }
    setSubView({ kind: 'main' });
  };

  const handleSaveNewCustomGlobalAction = () => {
    const label = newActionLabel.trim();
    const template = newActionTemplate.trim();
    if (!label || !template) return;
    triggerHaptic('light');
    const created: CustomRoleQuickAction = {
      id: `qa-global-${Date.now().toString(36)}`,
      label: label.slice(0, 80),
      template: template.slice(0, 600),
    };
    setLocalCustomActions((prev) => [...prev, created]);
    onUpdateMatch?.((current) =>
      upsertMatchScriptGlobalQuickAction(current, created),
    );
    setNewActionLabel('');
    setNewActionTemplate('');
    setShowCustomCreator(false);
  };

  const handleDeleteCustomGlobalAction = (actionId: string) => {
    triggerHaptic('selection');
    setLocalCustomActions((prev) => prev.filter((a) => a.id !== actionId));
    onUpdateMatch?.((current) =>
      removeMatchScriptGlobalQuickAction(current, actionId),
    );
  };

  const handleTriggerStaticGlobalSnippet = (snippet: string, tag = 'global') => {
    triggerHaptic('light');
    if (draftText.trim().length > 0) {
      setDraftText((prev) => appendRecordSnippet(prev, snippet, 'zh-CN'));
      return;
    }
    const finalText = formatRecordFinalText(snippet, endWithPeriod, 'zh-CN');
    commitWithLock(() => ({
      event: {
        id: makeEventId(tag),
        typeId: 'custom',
        phaseId: targetPhase.id,
        at: new Date().toISOString(),
        payload: { quickLogKind: tag },
        text: finalText,
      },
    }));
  };

  const handleRunCustomGlobalAction = (action: CustomRoleQuickAction) => {
    const parsed = parseCustomQuickActionTemplate(action.template, 'zh-CN');
    if (parsed.isStatic) {
      const rendered = renderCustomQuickActionTemplate(action.template, {
        actorToken: '说书人',
        roles: match.script.roles,
        locale: 'zh-CN',
      });
      handleTriggerStaticGlobalSnippet(rendered || action.label, 'custom-global');
      return;
    }
    triggerHaptic('selection');
    setCustomSlotValues({});
    setSubView({ kind: 'custom-action-run', action });
  };

  const handleCommitCustomGlobalActionRun = (action: CustomRoleQuickAction) => {
    if (!isCustomQuickActionComplete(action.template, customSlotValues)) return;
    triggerHaptic('light');
    const rendered = renderCustomQuickActionTemplate(action.template, {
      actorToken: '说书人',
      values: customSlotValues,
      roles: match.script.roles,
      locale: 'zh-CN',
    });
    const finalText = formatRecordFinalText(rendered, endWithPeriod, 'zh-CN');
    const targetIds = extractCustomQuickActionTargetIds(
      action.template,
      customSlotValues,
      'zh-CN',
      { players: allPlayers, roles: match.script.roles },
    );
    const eventId = makeEventId('cqa');
    const patches = buildCustomQuickActionStatusPatches(action.statusEffect, {
      targetPlayerIds: targetIds,
    }).map((patch) => ({ ...patch, sourceEventId: eventId }));

    commitWithLock(() => ({
      event: {
        id: eventId,
        typeId: 'custom',
        phaseId: targetPhase.id,
        at: new Date().toISOString(),
        ...(targetIds.length > 0 ? { targetPlayerIds: targetIds } : {}),
        ...(patches.length > 0 ? { statusApply: patches } : {}),
        payload: { customQuickActionIds: [action.id] },
        text: finalText,
      },
    }));
  };

  const handleCommitMultiPlayer = () => {
    if (multiActors.length === 0) return;
    triggerHaptic('light');
    const actorTokens = multiActors.map((id) => playerMentionToken(id));
    const targetTokens = multiTargets.map((id) => playerMentionToken(id));
    const raw = composeMultiPlayerSharedActionText({
      actorTokens,
      actionKind: multiActionKind,
      targetTokens,
      detail: multiDetail,
      statusKind: multiStatusKind,
      deathKind: multiDeathKind,
    });
    const finalText = formatRecordFinalText(raw, endWithPeriod, 'zh-CN');
    if (!finalText) return;

    const eventId = makeEventId('multi');
    const statusApply: StatusPatch[] = [];
    if (multiActionKind === 'status') {
      const statusId =
        multiStatusKind === 'poisoned' ||
        multiStatusKind === 'drunk' ||
        multiStatusKind === 'mad'
          ? multiStatusKind
          : multiStatusKind === 'protected'
            ? customStatusKey('受保护')
            : multiDetail.trim()
              ? customStatusKey(multiDetail.trim())
              : null;
      if (statusId) {
        for (const pid of multiActors) {
          statusApply.push({
            playerId: pid,
            statusId,
            op: 'add',
            sourceEventId: eventId,
          });
        }
      }
    } else if (multiActionKind === 'death') {
      if (multiDeathKind === 'died' || multiDeathKind === 'executed') {
        for (const pid of multiActors) {
          statusApply.push({
            playerId: pid,
            statusId: 'dead',
            op: 'add',
            sourceEventId: eventId,
          });
        }
      } else if (multiDeathKind === 'revived') {
        for (const pid of multiActors) {
          statusApply.push({
            playerId: pid,
            statusId: 'dead',
            op: 'remove',
            sourceEventId: eventId,
          });
        }
      }
    }

    commitWithLock(() => ({
      event: {
        id: eventId,
        typeId: 'custom',
        phaseId: targetPhase.id,
        at: new Date().toISOString(),
        actorPlayerIds: multiActors,
        ...(multiTargets.length > 0 ? { targetPlayerIds: multiTargets } : {}),
        ...(statusApply.length > 0 ? { statusApply } : {}),
        payload: { quickLogKind: 'multi-player', multiActionKind },
        text: finalText,
      },
    }));
  };

  const handleSelectGroupSubAction = (
    groupId: GroupEntityId,
    action: GroupSubAction,
  ) => {
    triggerHaptic('selection');
    if (action.kind === 'sub-menu' && action.children && action.children.length > 0) {
      setSubView({ kind: 'group-menu', groupId, parentAction: action });
      return;
    }

    if (action.kind === 'custom-composer') {
      const prefix = getGroupEntity(groupId, 'zh-CN').label;
      setDraftText((prev) => (prev.trim() ? prev : `${prefix}`));
      setSubView({ kind: 'main' });
      setTimeout(() => mainInputRef.current?.focus(), 60);
      return;
    }

    if (action.kind === 'instant') {
      const actorMemberTokens = groupMemberTokensForEntity(
        groupId,
        match,
        allPlayers,
      );
      const snippet = composeGroupSubActionSnippet(
        { groupId, actionId: action.id, actorMemberTokens },
        'zh-CN',
      );
      const finalText = formatRecordFinalText(snippet, endWithPeriod, 'zh-CN');
      commitWithLock(() => ({
        event: {
          id: makeEventId('grp'),
          typeId: 'custom',
          phaseId: targetPhase.id,
          at: new Date().toISOString(),
          payload: { groupId, groupActionId: action.id },
          text: finalText,
        },
      }));
      return;
    }

    if (action.kind === 'instant-minions' && !action.supportsRecipient) {
      const actorMemberTokens = groupMemberTokensForEntity(
        groupId,
        match,
        allPlayers,
      );
      const minions = minionRefs(match, allPlayers);
      const snippet = composeGroupSubActionSnippet(
        {
          groupId,
          actionId: action.id,
          actorMemberTokens,
          minionTokens: minions,
        },
        'zh-CN',
      );
      const finalText = formatRecordFinalText(snippet, endWithPeriod, 'zh-CN');
      commitWithLock(() => ({
        event: {
          id: makeEventId('grp'),
          typeId: 'custom',
          phaseId: targetPhase.id,
          at: new Date().toISOString(),
          payload: { groupId, groupActionId: action.id },
          text: finalText,
        },
      }));
      return;
    }

    resetGroupStepState();
    setSubView({ kind: 'group-step', groupId, action });
  };

  const handleCommitGroupStep = (
    groupId: GroupEntityId,
    action: GroupSubAction,
  ) => {
    const actorMemberTokens = groupMemberTokensForEntity(
      groupId,
      match,
      allPlayers,
    );
    const recipientToken = stepRecipientId
      ? playerMentionToken(stepRecipientId)
      : undefined;
    const eventId = makeEventId('grp');
    const at = new Date().toISOString();

    if (action.id === 'st-change-player-role' && stepPlayerId) {
      triggerHaptic('selection');
      onClose();
      onOpenSeatManage?.(stepPlayerId);
      return;
    }

    if (action.kind === 'instant-minions') {
      const minions = minionRefs(match, allPlayers);
      const snippet = composeGroupSubActionSnippet(
        {
          groupId,
          actionId: action.id,
          actorMemberTokens,
          recipientToken,
          minionTokens: minions,
        },
        'zh-CN',
      );
      commitWithLock(() => ({
        event: {
          id: eventId,
          typeId: 'custom',
          phaseId: targetPhase.id,
          at,
          payload: { groupId, groupActionId: action.id },
          text: formatRecordFinalText(snippet, endWithPeriod, 'zh-CN'),
        },
      }));
      return;
    }

    if (action.kind === 'grant-award') {
      if (!stepPlayerId) return;
      const award =
        DEFAULT_CUSTOM_AWARDS.find((a) => a.id === stepAwardId) ??
        DEFAULT_CUSTOM_AWARDS[0]!;
      const raw = composeGrantAwardLogText(
        {
          awardName: award.name,
          awardTone: award.tone,
          playerToken: playerMentionToken(stepPlayerId),
          note: stepNote.trim() || undefined,
        },
        'zh-CN',
      );
      const nextMatch = upsertMatchPlayerAward(match, {
        awardId: award.id,
        playerId: stepPlayerId,
        snapshotName: award.name,
        snapshotTone: award.tone,
        snapshotIcon: award.icon,
        snapshotDescription: award.description,
        ...(stepNote.trim() ? { note: stepNote.trim() } : {}),
      });
      commitWithLock(() => ({
        event: {
          id: eventId,
          typeId: 'custom',
          phaseId: targetPhase.id,
          at,
          targetPlayerIds: [stepPlayerId],
          payload: { groupId, groupActionId: action.id },
          text: formatRecordFinalText(raw, endWithPeriod, 'zh-CN'),
        },
        nextMatchOverride: nextMatch,
      }));
      return;
    }

    if (action.kind === 'pick-player') {
      if (!stepPlayerId) return;
      const statusApply = buildStatusPatchesForGroupAction(
        action,
        stepPlayerId,
        eventId,
      );
      const snippet = composeGroupSubActionSnippet(
        {
          groupId,
          actionId: action.id,
          actorMemberTokens,
          recipientToken,
          playerToken: playerMentionToken(stepPlayerId),
        },
        'zh-CN',
      );
      commitWithLock(() => ({
        event: {
          id: eventId,
          typeId: 'custom',
          phaseId: targetPhase.id,
          at,
          targetPlayerIds: [stepPlayerId],
          ...(statusApply.length > 0 ? { statusApply } : {}),
          payload: { groupId, groupActionId: action.id },
          text: formatRecordFinalText(snippet, endWithPeriod, 'zh-CN'),
        },
      }));
      return;
    }

    if (action.kind === 'pick-role') {
      if (stepRoleIds.length === 0) return;
      const snippet = composeGroupSubActionSnippet(
        {
          groupId,
          actionId: action.id,
          actorMemberTokens,
          recipientToken,
          roleMention: `@${stepRoleIds[0]!}`,
        },
        'zh-CN',
      );
      commitWithLock(() => ({
        event: {
          id: eventId,
          typeId: 'custom',
          phaseId: targetPhase.id,
          at,
          payload: { groupId, groupActionId: action.id, roleId: stepRoleIds[0] },
          text: formatRecordFinalText(snippet, endWithPeriod, 'zh-CN'),
        },
      }));
      return;
    }

    if (action.kind === 'pick-player-then-role') {
      if (!stepPlayerId || stepRoleIds.length === 0) return;
      const snippet = composeGroupSubActionSnippet(
        {
          groupId,
          actionId: action.id,
          actorMemberTokens,
          recipientToken,
          playerToken: playerMentionToken(stepPlayerId),
          roleMention: `@${stepRoleIds[0]!}`,
        },
        'zh-CN',
      );
      commitWithLock(() => ({
        event: {
          id: eventId,
          typeId: 'custom',
          phaseId: targetPhase.id,
          at,
          targetPlayerIds: [stepPlayerId],
          payload: { groupId, groupActionId: action.id, roleId: stepRoleIds[0] },
          text: formatRecordFinalText(snippet, endWithPeriod, 'zh-CN'),
        },
      }));
      return;
    }

    if (action.kind === 'pick-multi-roles') {
      if (stepRoleIds.length === 0) return;
      const snippet = composeGroupSubActionSnippet(
        {
          groupId,
          actionId: action.id,
          actorMemberTokens,
          recipientToken,
          roleMentions: stepRoleIds.map((id) => `@${id}`),
        },
        'zh-CN',
      );
      const nextMatch =
        action.id === 'st-three-out' || action.id === 'demons-three-bluffs'
          ? setMatchDemonBluffs(match, stepRoleIds)
          : undefined;
      commitWithLock(() => ({
        event: {
          id: eventId,
          typeId: 'custom',
          phaseId: targetPhase.id,
          at,
          payload: {
            groupId,
            groupActionId: action.id,
            demonBluffRoleIds: stepRoleIds,
          },
          text: formatRecordFinalText(snippet, endWithPeriod, 'zh-CN'),
        },
        nextMatchOverride: nextMatch,
      }));
    }
  };

  const handleCommitWinner = () => {
    if (winnerOptionId === 'custom-wins' && !customWinnerLabel.trim()) return;
    triggerHaptic('light');
    const base = composeAnnounceWinnerSnippet(
      {
        optionId: winnerOptionId,
        customAlignment: customWinnerLabel.trim() || undefined,
      },
      'zh-CN',
    );
    const noteClean = winnerNote.trim();
    const rawText = noteClean ? `${base}（${noteClean}）` : base;
    const finalText = formatRecordFinalText(rawText, endWithPeriod, 'zh-CN');

    const mappedWinner: 'good' | 'evil' | 'draw' | 'custom' =
      winnerOptionId === 'good-wins'
        ? 'good'
        : winnerOptionId === 'evil-wins'
          ? 'evil'
          : winnerOptionId === 'draw'
            ? 'draw'
            : 'custom';

    const matchOutcomeWinner: NonNullable<Match['outcome']>['winner'] =
      mappedWinner === 'good' || mappedWinner === 'evil'
        ? mappedWinner
        : 'other';

    const resolvedNote =
      noteClean ||
      (mappedWinner === 'custom'
        ? customWinnerLabel.trim()
        : mappedWinner === 'draw'
          ? '平局'
          : undefined);

    const nextMatch = setMatchOutcome(
      match,
      {
        winner: matchOutcomeWinner,
        ...(resolvedNote ? { note: resolvedNote } : {}),
      },
      'manual',
    );

    commitWithLock(() => ({
      afterCommit: () => {
        onSetOutcome?.(
          mappedWinner,
          noteClean,
          mappedWinner === 'custom' ? customWinnerLabel.trim() : undefined,
        );
      },
      event: {
        id: makeEventId('outcome'),
        typeId: 'custom',
        phaseId: targetPhase.id,
        at: new Date().toISOString(),
        payload: {
          quickLogKind: 'announce-winner',
          winnerOptionId,
          winner: mappedWinner,
        },
        text: finalText,
      },
      nextMatchOverride: nextMatch,
    }));
  };

  const handleCommitFieldStatsOption = (
    optionId: FieldStatsReportOptionId,
    insertIntoDraftOnly = false,
  ) => {
    const snippet = composeFieldStatsReportOption(
      optionId,
      match,
      targetPhase.id,
      allPlayers,
      'zh-CN',
    );
    if (insertIntoDraftOnly) {
      triggerHaptic('selection');
      setDraftText((prev) => appendRecordSnippet(prev, snippet, 'zh-CN'));
      setSubView({ kind: 'main' });
      return;
    }
    triggerHaptic('light');
    const finalText = formatRecordFinalText(snippet, endWithPeriod, 'zh-CN');
    commitWithLock(() => ({
      event: {
        id: makeEventId('stats'),
        typeId: 'custom',
        phaseId: targetPhase.id,
        at: new Date().toISOString(),
        payload: { quickLogKind: 'field-stats', statsOptionId: optionId },
        text: finalText,
      },
    }));
  };

  const handleCommitGlobalAnnouncement = (preset?: string) => {
    const content = (preset ?? announcementDraft).trim();
    if (!content) return;
    triggerHaptic('light');
    const finalText = formatRecordFinalText(content, endWithPeriod, 'zh-CN');
    commitWithLock(() => ({
      event: {
        id: makeEventId('announce'),
        typeId: 'custom',
        phaseId: targetPhase.id,
        at: new Date().toISOString(),
        payload: { quickLogKind: 'global-announcement' },
        text: finalText,
      },
    }));
  };

  const handleInlineAbilityCommit = (
    text: string,
    meta: AbilityActionCommitMeta,
  ) => {
    const eventId = makeEventId('st-ab');
    const statusApply: StatusPatch[] | undefined =
      meta.statusApply && meta.statusApply.length > 0
        ? meta.statusApply.map((patch) => ({
            ...patch,
            sourceEventId: patch.sourceEventId ?? eventId,
          }))
        : undefined;
    setInlineAbilityLaunch(null);
    commitWithLock(() => ({
      event: {
        id: eventId,
        typeId: 'custom',
        phaseId: targetPhase.id,
        at: new Date().toISOString(),
        ...(meta.actorPlayerIds ? { actorPlayerIds: meta.actorPlayerIds } : {}),
        ...(meta.targetPlayerIds ? { targetPlayerIds: meta.targetPlayerIds } : {}),
        ...(statusApply ? { statusApply } : {}),
        payload: meta.payload ?? {},
        text: formatRecordFinalText(text, endWithPeriod, 'zh-CN'),
      },
    }));
  };

  const headerTitle = (() => {
    switch (subView.kind) {
      case 'main':
        return '添加记录';
      case 'multi-player':
        return '多选玩家（共同行动）';
      case 'group-menu':
        return subView.parentAction
          ? subView.parentAction.label
          : getGroupEntity(subView.groupId, 'zh-CN').label;
      case 'group-step':
        return subView.action.label;
      case 'custom-action-run':
        return subView.action.label;
      case 'announce-winner':
        return '宣布胜负';
      case 'field-stats':
        return '插入场上信息统计报告';
      case 'global-announcement':
        return '全局公告 / 特殊事件';
    }
  })();

  const canCommitGroupStep = (() => {
    if (subView.kind !== 'group-step') return false;
    const act = subView.action;
    if (act.id === 'st-use-role-ability') return false;
    switch (act.kind) {
      case 'instant':
      case 'instant-minions':
        return true;
      case 'pick-player':
      case 'grant-award':
        return Boolean(stepPlayerId);
      case 'pick-role':
      case 'pick-multi-roles':
        return stepRoleIds.length > 0;
      case 'pick-player-then-role':
        return Boolean(stepPlayerId && stepRoleIds.length > 0);
      default:
        return false;
    }
  })();

  const groupEntities = useMemo(() => getGroupEntityOptions('zh-CN'), []);
  const globalActions = useMemo(() => getGlobalRecordActions('zh-CN'), []);
  const fieldStatsOptions = useMemo(() => getFieldStatsReportOptions('zh-CN'), []);
  const winnerOptions = useMemo(() => getAnnounceWinnerOptions('zh-CN'), []);

  const multiPreviewText = useMemo(() => {
    if (multiActors.length === 0) return '';
    return composeMultiPlayerSharedActionText({
      actorTokens: multiActors.map((id) => playerMentionToken(id)),
      actionKind: multiActionKind,
      targetTokens: multiTargets.map((id) => playerMentionToken(id)),
      detail: multiDetail,
      statusKind: multiStatusKind,
      deathKind: multiDeathKind,
    });
  }, [
    multiActors,
    multiActionKind,
    multiTargets,
    multiDetail,
    multiStatusKind,
    multiDeathKind,
  ]);

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={
        Platform.OS === 'android' ? Math.max(insets.top, 24) : 0
      }
      style={styles.keyboardWrap}
    >
      <View testID="quick-log-modal" style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={handleRequestClose} />
        <View
          style={[
            styles.sheetCard,
            { maxWidth: sheetMaxWidth, maxHeight: sheetMaxHeight },
          ]}
        >
          {/* Header with Target Phase Pill */}
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              {subView.kind !== 'main' ? (
                <Pressable
                  testID="quick-log-back"
                  accessibilityRole="button"
                  accessibilityLabel="返回上一级"
                  onPress={handleBackNavigation}
                  style={({ pressed }) => [
                    styles.headerIconBtn,
                    pressed ? styles.pressed : null,
                  ]}
                >
                  <ChevronLeft size={18} strokeWidth={1.7} color={COLORS.ink} />
                </Pressable>
              ) : (
                <ScrollText size={16} strokeWidth={1.7} color={COLORS.ink} />
              )}
              <Text style={styles.headerTitle} numberOfLines={1}>
                {headerTitle}
              </Text>
              <Pressable
                testID="quick-log-phase-pill"
                accessibilityRole="button"
                accessibilityLabel="选择目标阶段"
                hitSlop={HIT_SLOP_SM}
                onPress={() => {
                  triggerHaptic('selection');
                  setPhasePickerOpen((prev) => !prev);
                }}
                style={({ pressed }) => [
                  styles.phasePill,
                  phasePickerOpen ? styles.phasePillActive : null,
                  pressed ? styles.pressed : null,
                ]}
              >
                <Text style={styles.phasePillText} numberOfLines={1}>
                  {targetPhase.label}
                </Text>
                <ChevronDown size={12} strokeWidth={1.8} color={COLORS.klein} />
              </Pressable>
            </View>

            <Pressable
              testID="quick-log-close"
              accessibilityRole="button"
              accessibilityLabel="关闭添加记录"
              onPress={handleRequestClose}
              style={({ pressed }) => [
                styles.headerIconBtn,
                pressed ? styles.pressed : null,
              ]}
            >
              <X size={18} strokeWidth={1.7} color={COLORS.ink} />
            </Pressable>
          </View>

          {/* Expandable Phase Backfill Selector */}
          {phasePickerOpen ? (
            <View testID="quick-log-phase-list" style={styles.phasePickerBar}>
              <Text style={styles.phasePickerHint}>选择写入的目标阶段：</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={styles.chipRow}
              >
                {match.phases.map((p) => {
                  const active = p.id === targetPhase.id;
                  return (
                    <Pressable
                      key={p.id}
                      testID={`quick-log-phase-opt-${p.id}`}
                      onPress={() => {
                        triggerHaptic('selection');
                        setTargetPhaseId(p.id);
                        setPhasePickerOpen(false);
                      }}
                      style={({ pressed }) => [
                        styles.phaseOptChip,
                        active ? styles.phaseOptChipActive : null,
                        pressed ? styles.pressed : null,
                      ]}
                    >
                      <Text
                        style={[
                          styles.phaseOptChipText,
                          active ? styles.phaseOptChipTextActive : null,
                        ]}
                      >
                        {p.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          ) : null}

          {/* Dirty-Draft Discard Confirmation Bar */}
          {showDiscardConfirm && isDirty ? (
            <View testID="modal-discard-confirm" style={styles.discardBar}>
              <Text style={styles.discardBarText}>
                有未写入的记录内容，确定放弃并关闭？
              </Text>
              <View style={styles.discardActions}>
                <Pressable
                  testID="modal-discard-keep-btn"
                  accessibilityRole="button"
                  onPress={() => setShowDiscardConfirm(false)}
                  style={({ pressed }) => [
                    styles.discardKeepBtn,
                    pressed ? styles.pressed : null,
                  ]}
                >
                  <Text style={styles.discardKeepText}>继续编辑</Text>
                </Pressable>
                <Pressable
                  testID="modal-discard-confirm-btn"
                  accessibilityRole="button"
                  onPress={onClose}
                  style={({ pressed }) => [
                    styles.discardConfirmBtn,
                    pressed ? styles.pressed : null,
                  ]}
                >
                  <Text style={styles.discardConfirmText}>放弃关闭</Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          {/* MAIN VIEW (Web Screenshot 4 Parity) */}
          {subView.kind === 'main' ? (
            <ScrollView
              style={styles.bodyScroll}
              contentContainerStyle={[
                styles.bodyContent,
                { paddingBottom: Math.max(insets.bottom, SPACING.lg) },
              ]}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              {/* Top Multiline Record Input + Period Checkbox + Primary Add Button */}
              <View style={styles.composerCard}>
                <View style={styles.rowBetween}>
                  <Text style={styles.sectionHeading}>记录内容</Text>
                  <Pressable
                    testID="quick-log-mentions-toggle"
                    hitSlop={HIT_SLOP_SM}
                    onPress={() => {
                      triggerHaptic('selection');
                      setShowMentionsHelper((prev) => !prev);
                    }}
                    style={({ pressed }) => [
                      styles.inlineLinkBtn,
                      pressed ? styles.pressed : null,
                    ]}
                  >
                    <Text style={styles.inlineLinkText}>
                      {showMentionsHelper ? '收起 @提及' : '+ 插入 @玩家/@角色'}
                    </Text>
                  </Pressable>
                </View>

                <TextInput
                  ref={mainInputRef}
                  testID="quick-log-custom-input"
                  value={draftText}
                  onChangeText={(text) => {
                    setShowDiscardConfirm(false);
                    setDraftText(text);
                  }}
                  placeholder={`记入 ${targetPhase.label} 事件，或点选下方快捷模块...`}
                  placeholderTextColor={COLORS.inkMuted}
                  multiline
                  style={styles.textArea}
                />

                {showMentionsHelper ? (
                  <View style={styles.mentionDrawer}>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      keyboardShouldPersistTaps="handled"
                      contentContainerStyle={styles.chipRow}
                    >
                      {allPlayers.map((p) => (
                        <Pressable
                          key={p.id}
                          testID={`quick-insert-seat-${p.id}`}
                          hitSlop={HIT_SLOP_SM}
                          onPress={() => {
                            triggerHaptic('selection');
                            setDraftText((prev) =>
                              prev
                                ? `${prev}${prev.endsWith(' ') ? '' : ' '}${playerMentionToken(p.id)} `
                                : `${playerMentionToken(p.id)} `,
                            );
                          }}
                          style={({ pressed }) => [
                            styles.smallChip,
                            pressed ? styles.pressed : null,
                          ]}
                        >
                          <Text style={styles.smallChipText}>
                            {p.seatIndex + 1}号·{p.name}
                          </Text>
                        </Pressable>
                      ))}
                    </ScrollView>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      keyboardShouldPersistTaps="handled"
                      contentContainerStyle={styles.chipRow}
                    >
                      {match.script.roles.slice(0, 24).map((r) => (
                        <Pressable
                          key={r.id}
                          testID={`quick-insert-role-${r.id}`}
                          hitSlop={HIT_SLOP_SM}
                          onPress={() => {
                            triggerHaptic('selection');
                            setDraftText((prev) =>
                              prev
                                ? `${prev}${prev.endsWith(' ') ? '' : ' '}@${r.id} `
                                : `@${r.id} `,
                            );
                          }}
                          style={({ pressed }) => [
                            styles.smallChip,
                            pressed ? styles.pressed : null,
                          ]}
                        >
                          <Text
                            style={[
                              styles.smallChipText,
                              { color: getFactionColor(r.faction) },
                            ]}
                          >
                            {localizeRoleName(r, 'zh-CN')}
                          </Text>
                        </Pressable>
                      ))}
                    </ScrollView>
                  </View>
                ) : null}

                <View style={styles.composerActionRow}>
                  <Pressable
                    testID="quick-log-period-toggle"
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: endWithPeriod }}
                    hitSlop={HIT_SLOP_SM}
                    onPress={() => {
                      triggerHaptic('selection');
                      setEndWithPeriod((prev) => !prev);
                    }}
                    style={({ pressed }) => [
                      styles.periodCheckBtn,
                      pressed ? styles.pressed : null,
                    ]}
                  >
                    <View
                      style={[
                        styles.checkBox,
                        endWithPeriod ? styles.checkBoxActive : null,
                      ]}
                    >
                      {endWithPeriod ? (
                        <Check size={12} strokeWidth={2} color="#FFFFFF" />
                      ) : null}
                    </View>
                    <Text style={styles.periodCheckLabel}>句号结尾</Text>
                  </Pressable>

                  <Pressable
                    testID="quick-log-commit"
                    accessibilityRole="button"
                    disabled={draftText.trim().length === 0}
                    onPress={handleCommitMainDraft}
                    style={({ pressed }) => [
                      styles.primaryAddBtn,
                      draftText.trim().length === 0
                        ? styles.primaryAddBtnDisabled
                        : null,
                      pressed && draftText.trim().length > 0
                        ? styles.pressed
                        : null,
                    ]}
                  >
                    <Text style={styles.primaryAddBtnText}>添加</Text>
                  </Pressable>
                </View>
              </View>

              {/* Section 1: 本剧本全局快捷操作 */}
              <View
                testID="quick-log-section-global-actions"
                style={styles.sectionBlock}
              >
                <View style={styles.rowBetween}>
                  <Text style={styles.sectionHeading}>本剧本全局快捷操作</Text>
                  <Pressable
                    testID="quick-log-custom-action-add"
                    hitSlop={HIT_SLOP_SM}
                    onPress={() => {
                      triggerHaptic('selection');
                      setShowCustomCreator((prev) => !prev);
                    }}
                    style={({ pressed }) => [
                      styles.outlineSmallBtn,
                      pressed ? styles.pressed : null,
                    ]}
                  >
                    <Plus size={12} strokeWidth={1.8} color={COLORS.klein} />
                    <Text style={styles.outlineSmallBtnText}>自定义</Text>
                  </Pressable>
                </View>

                {showCustomCreator ? (
                  <View style={styles.inlineCreatorCard}>
                    <TextInput
                      testID="quick-log-custom-action-label"
                      value={newActionLabel}
                      onChangeText={setNewActionLabel}
                      placeholder="快捷名称（如：传奇规则触发）"
                      placeholderTextColor={COLORS.inkMuted}
                      style={styles.textInput}
                    />
                    <TextInput
                      testID="quick-log-custom-action-template"
                      value={newActionTemplate}
                      onChangeText={setNewActionTemplate}
                      placeholder="模板内容（支持 {target} / {role} / {text}）"
                      placeholderTextColor={COLORS.inkMuted}
                      style={styles.textInput}
                    />
                    <View style={styles.creatorBtnRow}>
                      <Pressable
                        onPress={() => {
                          setShowCustomCreator(false);
                          setNewActionLabel('');
                          setNewActionTemplate('');
                        }}
                        style={styles.creatorCancelBtn}
                      >
                        <Text style={styles.creatorCancelText}>取消</Text>
                      </Pressable>
                      <Pressable
                        testID="quick-log-custom-action-save"
                        disabled={
                          !newActionLabel.trim() || !newActionTemplate.trim()
                        }
                        onPress={handleSaveNewCustomGlobalAction}
                        style={[
                          styles.creatorSaveBtn,
                          !newActionLabel.trim() || !newActionTemplate.trim()
                            ? styles.primaryAddBtnDisabled
                            : null,
                        ]}
                      >
                        <Text style={styles.creatorSaveText}>保存快捷</Text>
                      </Pressable>
                    </View>
                  </View>
                ) : null}

                <View style={styles.wrapChips}>
                  {scriptGlobalActions.map((item) => (
                    <View key={item.id} style={styles.customShortcutPill}>
                      <Pressable
                        testID={`quick-log-custom-action-${item.id}`}
                        onPress={() => handleRunCustomGlobalAction(item)}
                        style={({ pressed }) => [
                          styles.customShortcutMain,
                          pressed ? styles.pressed : null,
                        ]}
                      >
                        <Text style={styles.customShortcutText}>
                          {item.label}
                        </Text>
                      </Pressable>
                      <Pressable
                        hitSlop={HIT_SLOP_SM}
                        accessibilityLabel={`删除 ${item.label}`}
                        onPress={() => handleDeleteCustomGlobalAction(item.id)}
                        style={styles.customShortcutDel}
                      >
                        <Trash2 size={12} strokeWidth={1.6} color={COLORS.inkMuted} />
                      </Pressable>
                    </View>
                  ))}

                  {BUILTIN_GLOBAL_SHORTCUTS.map((item) => (
                    <Pressable
                      key={item.id}
                      testID={`quick-log-shortcut-${item.id}`}
                      onPress={() =>
                        handleTriggerStaticGlobalSnippet(item.snippet, 'shortcut')
                      }
                      style={({ pressed }) => [
                        styles.shortcutChip,
                        pressed ? styles.pressed : null,
                      ]}
                    >
                      <Text style={styles.shortcutChipText}>{item.label}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              {/* Section 2: 多选玩家（共同行动） */}
              <View style={styles.sectionBlock}>
                <Text style={styles.sectionHeading}>多选玩家（共同行动）</Text>
                <Pressable
                  testID="quick-log-multi-player-btn"
                  accessibilityRole="button"
                  onPress={() => {
                    triggerHaptic('selection');
                    setSubView({ kind: 'multi-player' });
                  }}
                  style={({ pressed }) => [
                    styles.wideActionCard,
                    pressed ? styles.pressed : null,
                  ]}
                >
                  <View style={styles.wideActionLeft}>
                    <Users size={16} strokeWidth={1.7} color={COLORS.klein} />
                    <View style={styles.wideActionTexts}>
                      <Text style={styles.wideActionTitle}>
                        勾选多名玩家共同记录
                      </Text>
                      <Text style={styles.wideActionHint}>
                        选择 / 得知 / 状态异常 / 死亡 / 自由描述
                      </Text>
                    </View>
                  </View>
                  <ChevronRight size={16} strokeWidth={1.6} color={COLORS.inkMuted} />
                </Pressable>
              </View>

              {/* Section 3: 说书人 / 群体记录 (2-column 8-entity grid) */}
              <View style={styles.sectionBlock}>
                <Text style={styles.sectionHeading}>说书人 / 群体记录</Text>
                <View style={styles.twoColGrid}>
                  {groupEntities.map((entity) => {
                    const tone = groupToneColors(entity.tone);
                    return (
                      <Pressable
                        key={entity.id}
                        testID={`quick-log-group-${entity.id}`}
                        accessibilityRole="button"
                        onPress={() => {
                          triggerHaptic('selection');
                          setSubView({ kind: 'group-menu', groupId: entity.id });
                        }}
                        style={({ pressed }) => [
                          styles.groupCard,
                          {
                            borderColor: tone.border,
                            backgroundColor:
                              entity.id === 'storyteller'
                                ? COLORS.elevated
                                : COLORS.surface,
                          },
                          pressed ? styles.pressed : null,
                        ]}
                      >
                        <View
                          style={[
                            styles.groupAccentRail,
                            { backgroundColor: tone.accent },
                          ]}
                        />
                        <View style={styles.groupCardTexts}>
                          <Text
                            style={[
                              styles.groupCardTitle,
                              { color: tone.accent },
                            ]}
                            numberOfLines={1}
                          >
                            {entity.label}
                          </Text>
                          {entity.hint ? (
                            <Text style={styles.groupCardHint} numberOfLines={1}>
                              {entity.hint}
                            </Text>
                          ) : null}
                        </View>
                        <ChevronRight
                          size={14}
                          strokeWidth={1.6}
                          color={COLORS.inkMuted}
                        />
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Section 4: 全局功能 (3 cards) */}
              <View style={styles.sectionBlock}>
                <Text style={styles.sectionHeading}>全局功能</Text>
                <View style={styles.globalList}>
                  {globalActions.map((act) => {
                    const icon =
                      act.id === 'announce-winner' ? (
                        <Trophy size={16} strokeWidth={1.7} color={COLORS.crimson} />
                      ) : act.id === 'field-stats-report' ? (
                        <BarChart3 size={16} strokeWidth={1.7} color={COLORS.klein} />
                      ) : (
                        <Megaphone size={16} strokeWidth={1.7} color={COLORS.ink} />
                      );
                    return (
                      <Pressable
                        key={act.id}
                        testID={`quick-log-global-${act.id}`}
                        accessibilityRole="button"
                        onPress={() => {
                          triggerHaptic('selection');
                          if (act.id === 'announce-winner') {
                            setSubView({ kind: 'announce-winner' });
                          } else if (act.id === 'field-stats-report') {
                            setSubView({ kind: 'field-stats' });
                          } else {
                            setSubView({ kind: 'global-announcement' });
                          }
                        }}
                        style={({ pressed }) => [
                          styles.wideActionCard,
                          pressed ? styles.pressed : null,
                        ]}
                      >
                        <View style={styles.wideActionLeft}>
                          {icon}
                          <View style={styles.wideActionTexts}>
                            <Text style={styles.wideActionTitle}>{act.label}</Text>
                            <Text style={styles.wideActionHint} numberOfLines={1}>
                              {act.hint}
                            </Text>
                          </View>
                        </View>
                        <ChevronRight
                          size={16}
                          strokeWidth={1.6}
                          color={COLORS.inkMuted}
                        />
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            </ScrollView>
          ) : null}

          {/* SUB-VIEW: 多选玩家（共同行动） */}
          {subView.kind === 'multi-player' ? (
            <>
              <ScrollView
                style={styles.bodyScroll}
                contentContainerStyle={styles.bodyContent}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
              >
                <View style={styles.sectionBlock}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.sectionHeading}>
                      勾选行动玩家（已选 {multiActors.length} 人）
                    </Text>
                    <View style={styles.inlineLinkGroup}>
                      <Pressable
                        onPress={() => {
                          triggerHaptic('selection');
                          setMultiActors(
                            allPlayers
                              .filter(
                                (p) => !liveStatusSync.byPlayerId.get(p.id)?.dead,
                              )
                              .map((p) => p.id),
                          );
                        }}
                      >
                        <Text style={styles.inlineLinkText}>全选存活</Text>
                      </Pressable>
                      <Pressable
                        onPress={() => {
                          triggerHaptic('selection');
                          setMultiActors([]);
                        }}
                      >
                        <Text style={styles.inlineLinkText}>清空</Text>
                      </Pressable>
                    </View>
                  </View>

                  <View style={styles.seatGrid}>
                    {allPlayers.map((p) => {
                      const picked = multiActors.includes(p.id);
                      const dead = Boolean(liveStatusSync.byPlayerId.get(p.id)?.dead);
                      return (
                        <Pressable
                          key={p.id}
                          testID={`multi-player-seat-${p.id}`}
                          onPress={() => {
                            triggerHaptic('selection');
                            setMultiActors((prev) =>
                              prev.includes(p.id)
                                ? prev.filter((id) => id !== p.id)
                                : [...prev, p.id],
                            );
                          }}
                          style={({ pressed }) => [
                            styles.seatChip,
                            picked ? styles.seatChipActive : null,
                            dead ? styles.seatChipDead : null,
                            pressed ? styles.pressed : null,
                          ]}
                        >
                          <Text style={styles.seatNum}>
                            {p.seatIndex + 1}号{dead ? '·亡' : ''}
                          </Text>
                          <Text style={styles.seatName} numberOfLines={1}>
                            {p.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  <Text style={styles.sectionHeading}>共同行动类型</Text>
                  <View style={styles.wrapChips}>
                    {MULTI_ACTION_OPTIONS.map((opt) => {
                      const active = multiActionKind === opt.id;
                      return (
                        <Pressable
                          key={opt.id}
                          testID={`multi-action-${opt.id}`}
                          onPress={() => {
                            triggerHaptic('selection');
                            setMultiActionKind(opt.id);
                          }}
                          style={({ pressed }) => [
                            styles.smallChip,
                            active ? styles.smallChipActive : null,
                            pressed ? styles.pressed : null,
                          ]}
                        >
                          <Text
                            style={[
                              styles.smallChipText,
                              active ? styles.smallChipTextActive : null,
                            ]}
                          >
                            {opt.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  {multiActionKind === 'choose' || multiActionKind === 'learn' ? (
                    <View style={styles.sectionBlock}>
                      <Text style={TYPOGRAPHY.overline}>相关目标玩家（可选）</Text>
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        keyboardShouldPersistTaps="handled"
                        contentContainerStyle={styles.chipRow}
                      >
                        {allPlayers.map((p) => {
                          const active = multiTargets.includes(p.id);
                          return (
                            <Pressable
                              key={p.id}
                              onPress={() => {
                                triggerHaptic('selection');
                                setMultiTargets((prev) =>
                                  prev.includes(p.id)
                                    ? prev.filter((id) => id !== p.id)
                                    : [...prev, p.id],
                                );
                              }}
                              style={[
                                styles.smallChip,
                                active ? styles.smallChipActive : null,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.smallChipText,
                                  active ? styles.smallChipTextActive : null,
                                ]}
                              >
                                {p.seatIndex + 1}号·{p.name}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </ScrollView>
                      <TextInput
                        value={multiDetail}
                        onChangeText={setMultiDetail}
                        placeholder={
                          multiActionKind === 'choose'
                            ? '补充说明（可选，如：交换位置）'
                            : '得知内容（可选，如：某角色在场）'
                        }
                        placeholderTextColor={COLORS.inkMuted}
                        style={styles.textInput}
                      />
                    </View>
                  ) : null}

                  {multiActionKind === 'status' ? (
                    <View style={styles.sectionBlock}>
                      <View style={styles.wrapChips}>
                        {MULTI_STATUS_OPTIONS.map((opt) => {
                          const active = multiStatusKind === opt.id;
                          return (
                            <Pressable
                              key={opt.id}
                              onPress={() => {
                                triggerHaptic('selection');
                                setMultiStatusKind(opt.id);
                              }}
                              style={[
                                styles.smallChip,
                                active ? styles.smallChipActive : null,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.smallChipText,
                                  active ? styles.smallChipTextActive : null,
                                ]}
                              >
                                {opt.label}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                      {multiStatusKind === 'custom' || multiStatusKind === 'mad' ? (
                        <TextInput
                          value={multiDetail}
                          onChangeText={setMultiDetail}
                          placeholder={
                            multiStatusKind === 'mad'
                              ? '疯狂内容（可选）'
                              : '自定义状态名（如：被迷住）'
                          }
                          placeholderTextColor={COLORS.inkMuted}
                          style={styles.textInput}
                        />
                      ) : null}
                    </View>
                  ) : null}

                  {multiActionKind === 'death' ? (
                    <View style={styles.wrapChips}>
                      {MULTI_DEATH_OPTIONS.map((opt) => {
                        const active = multiDeathKind === opt.id;
                        return (
                          <Pressable
                            key={opt.id}
                            onPress={() => {
                              triggerHaptic('selection');
                              setMultiDeathKind(opt.id);
                            }}
                            style={[
                              styles.smallChip,
                              active ? styles.smallChipActive : null,
                            ]}
                          >
                            <Text
                              style={[
                                styles.smallChipText,
                                active ? styles.smallChipTextActive : null,
                              ]}
                            >
                              {opt.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  ) : null}

                  {multiActionKind === 'custom' ? (
                    <TextInput
                      value={multiDetail}
                      onChangeText={setMultiDetail}
                      placeholder="自由描述共同行动（如：私聊交换了身份信息）"
                      placeholderTextColor={COLORS.inkMuted}
                      multiline
                      style={styles.textArea}
                    />
                  ) : null}

                  {multiPreviewText ? (
                    <View style={styles.previewBox}>
                      <Text style={TYPOGRAPHY.overline}>预览</Text>
                      <Text style={styles.previewText}>
                        {formatRecordFinalText(
                          multiPreviewText,
                          endWithPeriod,
                          'zh-CN',
                        )}
                      </Text>
                    </View>
                  ) : null}
                </View>
              </ScrollView>

              <View
                style={[
                  styles.footer,
                  { paddingBottom: Math.max(insets.bottom, SPACING.md) },
                ]}
              >
                <WaxSealButton
                  testID="quick-log-sub-commit"
                  label="写入共同记录"
                  variant="klein"
                  fullWidth
                  disabled={
                    multiActors.length === 0 ||
                    (multiActionKind === 'custom' && !multiDetail.trim())
                  }
                  onPress={handleCommitMultiPlayer}
                />
              </View>
            </>
          ) : null}

          {/* SUB-VIEW: GROUP / STORYTELLER SUB-ACTIONS MENU */}
          {subView.kind === 'group-menu' ? (
            <ScrollView
              style={styles.bodyScroll}
              contentContainerStyle={[
                styles.bodyContent,
                { paddingBottom: Math.max(insets.bottom, SPACING.lg) },
              ]}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              {subView.groupId === 'storyteller' && !subView.parentAction ? (
                STORYTELLER_RECORD_SECTIONS.map((section) => (
                  <View key={section.id} style={styles.sectionBlock}>
                    <Text style={styles.sectionHeading}>{section.label}</Text>
                    <View style={styles.openList}>
                      {section.actions.map((action, idx) => (
                        <Pressable
                          key={action.id}
                          testID={`group-subaction-${action.id}`}
                          onPress={() =>
                            handleSelectGroupSubAction('storyteller', action)
                          }
                          style={({ pressed }) => [
                            styles.listRow,
                            idx < section.actions.length - 1
                              ? styles.listRowBorder
                              : null,
                            pressed ? styles.pressed : null,
                          ]}
                        >
                          <View style={styles.listRowTexts}>
                            <Text style={styles.listRowTitle}>
                              {action.label}
                            </Text>
                            {action.hint ? (
                              <Text style={styles.listRowHint} numberOfLines={1}>
                                {action.hint}
                              </Text>
                            ) : null}
                          </View>
                          <ChevronRight
                            size={15}
                            strokeWidth={1.6}
                            color={COLORS.inkMuted}
                          />
                        </Pressable>
                      ))}
                    </View>
                  </View>
                ))
              ) : (
                <View style={styles.openList}>
                  {(
                    subView.parentAction?.children ??
                    getGroupSubActions(subView.groupId, 'zh-CN')
                  ).map((action, idx, arr) => (
                    <Pressable
                      key={action.id}
                      testID={`group-subaction-${action.id}`}
                      onPress={() =>
                        handleSelectGroupSubAction(subView.groupId, action)
                      }
                      style={({ pressed }) => [
                        styles.listRow,
                        idx < arr.length - 1 ? styles.listRowBorder : null,
                        pressed ? styles.pressed : null,
                      ]}
                    >
                      <View style={styles.listRowTexts}>
                        <Text style={styles.listRowTitle}>{action.label}</Text>
                        {action.hint ? (
                          <Text style={styles.listRowHint} numberOfLines={1}>
                            {action.hint}
                          </Text>
                        ) : null}
                      </View>
                      <ChevronRight
                        size={15}
                        strokeWidth={1.6}
                        color={COLORS.inkMuted}
                      />
                    </Pressable>
                  ))}
                </View>
              )}
            </ScrollView>
          ) : null}

          {/* SUB-VIEW: GROUP / STORYTELLER INTERACTIVE STEP */}
          {subView.kind === 'group-step' ? (
            <>
              <ScrollView
                style={styles.bodyScroll}
                contentContainerStyle={styles.bodyContent}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
              >
                <View style={styles.sectionBlock}>
                  {subView.action.supportsRecipient ? (
                    <View style={styles.sectionBlock}>
                      <Text style={TYPOGRAPHY.overline}>
                        告知对象（可选，默认「玩家」）
                      </Text>
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        keyboardShouldPersistTaps="handled"
                        contentContainerStyle={styles.chipRow}
                      >
                        <Pressable
                          onPress={() => {
                            triggerHaptic('selection');
                            setStepRecipientId(null);
                          }}
                          style={[
                            styles.smallChip,
                            stepRecipientId === null ? styles.smallChipActive : null,
                          ]}
                        >
                          <Text
                            style={[
                              styles.smallChipText,
                              stepRecipientId === null
                                ? styles.smallChipTextActive
                                : null,
                            ]}
                          >
                            默认玩家
                          </Text>
                        </Pressable>
                        {allPlayers.map((p) => {
                          const active = stepRecipientId === p.id;
                          return (
                            <Pressable
                              key={p.id}
                              onPress={() => {
                                triggerHaptic('selection');
                                setStepRecipientId(p.id);
                              }}
                              style={[
                                styles.smallChip,
                                active ? styles.smallChipActive : null,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.smallChipText,
                                  active ? styles.smallChipTextActive : null,
                                ]}
                              >
                                {p.seatIndex + 1}号·{p.name}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </ScrollView>
                    </View>
                  ) : null}

                  {subView.action.kind === 'grant-award' ? (
                    <View style={styles.sectionBlock}>
                      <Text style={TYPOGRAPHY.overline}>选择成就</Text>
                      <View style={styles.wrapChips}>
                        {DEFAULT_CUSTOM_AWARDS.map((aw) => {
                          const active = stepAwardId === aw.id;
                          return (
                            <Pressable
                              key={aw.id}
                              onPress={() => {
                                triggerHaptic('selection');
                                setStepAwardId(aw.id);
                              }}
                              style={[
                                styles.smallChip,
                                active ? styles.smallChipActive : null,
                              ]}
                            >
                              <Award
                                size={12}
                                strokeWidth={1.7}
                                color={active ? COLORS.klein : COLORS.inkSecondary}
                              />
                              <Text
                                style={[
                                  styles.smallChipText,
                                  active ? styles.smallChipTextActive : null,
                                ]}
                              >
                                {aw.name}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>
                  ) : null}

                  {subView.action.kind === 'pick-player' ||
                  subView.action.kind === 'pick-player-then-role' ||
                  subView.action.kind === 'grant-award' ? (
                    <View style={styles.sectionBlock}>
                      <Text style={TYPOGRAPHY.overline}>
                        {subView.action.playerPrompt ?? '选择目标玩家'}
                      </Text>
                      <View style={styles.seatGrid}>
                        {allPlayers.map((p) => {
                          const active = stepPlayerId === p.id;
                          const resolved = resolveSeatRoles(
                            p,
                            match.script.roles,
                            'zh-CN',
                          );
                          return (
                            <Pressable
                              key={p.id}
                              testID={`group-step-seat-${p.id}`}
                              onPress={() => {
                                triggerHaptic('selection');
                                setStepPlayerId(p.id);
                              }}
                              style={({ pressed }) => [
                                styles.seatChip,
                                active ? styles.seatChipActive : null,
                                pressed ? styles.pressed : null,
                              ]}
                            >
                              <Text style={styles.seatNum}>
                                {p.seatIndex + 1}号
                              </Text>
                              <Text style={styles.seatName} numberOfLines={1}>
                                {p.name}
                              </Text>
                              <Text
                                style={[
                                  styles.seatSubRole,
                                  {
                                    color: getFactionColor(
                                      resolved.trueRole?.faction,
                                    ),
                                  },
                                ]}
                                numberOfLines={1}
                              >
                                {resolved.seatRoleLabel}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>
                  ) : null}

                  {subView.action.kind === 'grant-award' ? (
                    <TextInput
                      value={stepNote}
                      onChangeText={setStepNote}
                      placeholder="颁奖理由（可选）"
                      placeholderTextColor={COLORS.inkMuted}
                      style={styles.textInput}
                    />
                  ) : null}

                  {subView.action.kind === 'pick-role' ||
                  subView.action.kind === 'pick-player-then-role' ||
                  subView.action.kind === 'pick-multi-roles' ? (
                    <View style={styles.sectionBlock}>
                      <View style={styles.rowBetween}>
                        <Text style={TYPOGRAPHY.overline}>
                          {subView.action.rolePrompt ?? '选择剧本角色'}
                        </Text>
                        <Pressable
                          onPress={() => {
                            triggerHaptic('selection');
                            setUseAllOfficialRoles((prev) => !prev);
                          }}
                        >
                          <Text style={styles.inlineLinkText}>
                            {useAllOfficialRoles ? '仅本剧本' : '全部官方角色'}
                          </Text>
                        </Pressable>
                      </View>

                      <View style={styles.searchBox}>
                        <Search
                          size={14}
                          strokeWidth={1.6}
                          color={COLORS.inkMuted}
                        />
                        <TextInput
                          value={roleQuery}
                          onChangeText={setRoleQuery}
                          placeholder="搜索角色名或 ID..."
                          placeholderTextColor={COLORS.inkMuted}
                          style={styles.searchInput}
                        />
                      </View>

                      <View style={styles.twoColGrid}>
                        {visibleRoles.map((r) => {
                          const maxRoles =
                            subView.action.kind === 'pick-multi-roles'
                              ? (subView.action.maxRoles ?? 3)
                              : 1;
                          const picked = stepRoleIds.includes(r.id);
                          return (
                            <Pressable
                              key={r.id}
                              testID={`group-step-role-${r.id}`}
                              onPress={() => {
                                triggerHaptic('selection');
                                setStepRoleIds((prev) => {
                                  if (prev.includes(r.id)) {
                                    return prev.filter((id) => id !== r.id);
                                  }
                                  if (maxRoles === 1) return [r.id];
                                  if (prev.length >= maxRoles) {
                                    return [...prev.slice(1), r.id];
                                  }
                                  return [...prev, r.id];
                                });
                              }}
                              style={({ pressed }) => [
                                styles.rolePickCard,
                                picked ? styles.rolePickCardActive : null,
                                pressed ? styles.pressed : null,
                              ]}
                            >
                              <RoleMedallion
                                size={28}
                                roleName={localizeRoleName(r, 'zh-CN')}
                                faction={r.faction}
                                imageUrl={r.imageUrl}
                              />
                              <View style={styles.rolePickTexts}>
                                <Text
                                  style={[
                                    styles.rolePickName,
                                    { color: getFactionColor(r.faction) },
                                  ]}
                                  numberOfLines={1}
                                >
                                  {localizeRoleName(r, 'zh-CN')}
                                </Text>
                                <Text style={styles.rolePickFaction}>
                                  {getFactionLabel(r.faction)}
                                </Text>
                              </View>
                            </Pressable>
                          );
                        })}
                      </View>

                      {hiddenRoleCount > 0 ? (
                        <Pressable
                          onPress={() => setShowAllRoles(true)}
                          style={styles.expandAllBtn}
                        >
                          <Text style={styles.expandAllBtnText}>
                            显示全部 {filteredRoles.length} 个角色
                          </Text>
                        </Pressable>
                      ) : null}

                      {subView.action.id === 'st-use-role-ability' &&
                      pickedStUseAbilityRole ? (
                        <View style={styles.sectionBlock}>
                          <Text style={TYPOGRAPHY.overline}>
                            选择要发动的「
                            {localizeRoleName(pickedStUseAbilityRole, 'zh-CN')}
                            」快捷能力
                          </Text>
                          <View style={styles.openList}>
                            {stUseAbilitySuggestions.map((sug, idx) => (
                              <Pressable
                                key={sug.id}
                                onPress={() => {
                                  triggerHaptic('selection');
                                  if (onLaunchAbilityAction) {
                                    onClose();
                                    onLaunchAbilityAction({
                                      role: pickedStUseAbilityRole,
                                      suggestion: sug,
                                      phaseId: targetPhase.id,
                                    });
                                  } else {
                                    setInlineAbilityLaunch({
                                      role: pickedStUseAbilityRole,
                                      suggestion: sug,
                                    });
                                  }
                                }}
                                style={[
                                  styles.listRow,
                                  idx < stUseAbilitySuggestions.length - 1
                                    ? styles.listRowBorder
                                    : null,
                                ]}
                              >
                                <View style={styles.listRowTexts}>
                                  <Text style={styles.listRowTitle}>
                                    {sug.label}
                                  </Text>
                                  {sug.hint ? (
                                    <Text style={styles.listRowHint}>
                                      {sug.hint}
                                    </Text>
                                  ) : null}
                                </View>
                                <ChevronRight
                                  size={15}
                                  strokeWidth={1.6}
                                  color={COLORS.klein}
                                />
                              </Pressable>
                            ))}
                          </View>
                        </View>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              </ScrollView>

              {subView.action.id !== 'st-use-role-ability' ? (
                <View
                  style={[
                    styles.footer,
                    { paddingBottom: Math.max(insets.bottom, SPACING.md) },
                  ]}
                >
                  <WaxSealButton
                    testID="quick-log-sub-commit"
                    label={
                      subView.action.id === 'st-change-player-role'
                        ? '前往座次管理变更角色'
                        : '确认写入日志'
                    }
                    variant={
                      subView.action.statusEffect === 'dead' ? 'danger' : 'klein'
                    }
                    fullWidth
                    disabled={!canCommitGroupStep}
                    onPress={() =>
                      handleCommitGroupStep(subView.groupId, subView.action)
                    }
                  />
                </View>
              ) : null}
            </>
          ) : null}

          {/* SUB-VIEW: RUN PARAMETERIZED CUSTOM GLOBAL QUICK ACTION */}
          {subView.kind === 'custom-action-run' ? (
            <>
              <ScrollView
                style={styles.bodyScroll}
                contentContainerStyle={styles.bodyContent}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
              >
                <View style={styles.sectionBlock}>
                  {parseCustomQuickActionTemplate(
                    subView.action.template,
                    'zh-CN',
                  ).slots.map((slot) => {
                    const current = customSlotValues[slot.key];
                    return (
                      <View key={slot.key} style={styles.sectionBlock}>
                        <Text style={TYPOGRAPHY.overline}>{slot.label}</Text>
                        {slot.kind === 'target' ? (
                          <View style={styles.wrapChips}>
                            {allPlayers.map((p) => {
                              const picked = current === p.id;
                              return (
                                <Pressable
                                  key={p.id}
                                  onPress={() =>
                                    setCustomSlotValues((prev) => ({
                                      ...prev,
                                      [slot.key]: p.id,
                                    }))
                                  }
                                  style={[
                                    styles.smallChip,
                                    picked ? styles.smallChipActive : null,
                                  ]}
                                >
                                  <Text
                                    style={[
                                      styles.smallChipText,
                                      picked ? styles.smallChipTextActive : null,
                                    ]}
                                  >
                                    {p.seatIndex + 1}号·{p.name}
                                  </Text>
                                </Pressable>
                              );
                            })}
                          </View>
                        ) : slot.kind === 'players' ? (
                          <View style={styles.wrapChips}>
                            {allPlayers.map((p) => {
                              const arr = Array.isArray(current) ? current : [];
                              const picked = arr.includes(p.id);
                              return (
                                <Pressable
                                  key={p.id}
                                  onPress={() =>
                                    setCustomSlotValues((prev) => {
                                      const prevArr = Array.isArray(prev[slot.key])
                                        ? (prev[slot.key] as string[])
                                        : [];
                                      return {
                                        ...prev,
                                        [slot.key]: prevArr.includes(p.id)
                                          ? prevArr.filter((id) => id !== p.id)
                                          : [...prevArr, p.id],
                                      };
                                    })
                                  }
                                  style={[
                                    styles.smallChip,
                                    picked ? styles.smallChipActive : null,
                                  ]}
                                >
                                  <Text
                                    style={[
                                      styles.smallChipText,
                                      picked ? styles.smallChipTextActive : null,
                                    ]}
                                  >
                                    {p.seatIndex + 1}号·{p.name}
                                  </Text>
                                </Pressable>
                              );
                            })}
                          </View>
                        ) : slot.kind === 'role' ? (
                          <View style={styles.wrapChips}>
                            {match.script.roles.slice(0, 32).map((r) => {
                              const picked = current === r.id;
                              return (
                                <Pressable
                                  key={r.id}
                                  onPress={() =>
                                    setCustomSlotValues((prev) => ({
                                      ...prev,
                                      [slot.key]: r.id,
                                    }))
                                  }
                                  style={[
                                    styles.smallChip,
                                    picked ? styles.smallChipActive : null,
                                  ]}
                                >
                                  <Text
                                    style={[
                                      styles.smallChipText,
                                      { color: getFactionColor(r.faction) },
                                    ]}
                                  >
                                    {localizeRoleName(r, 'zh-CN')}
                                  </Text>
                                </Pressable>
                              );
                            })}
                          </View>
                        ) : slot.kind === 'choice' || slot.kind === 'choices' ? (
                          <View style={styles.wrapChips}>
                            {(slot.options ?? ['是', '否']).map((opt) => {
                              const isMulti = slot.kind === 'choices';
                              const arr = Array.isArray(current) ? current : [];
                              const picked = isMulti
                                ? arr.includes(opt)
                                : current === opt;
                              return (
                                <Pressable
                                  key={opt}
                                  onPress={() =>
                                    setCustomSlotValues((prev) => {
                                      if (!isMulti) {
                                        return { ...prev, [slot.key]: opt };
                                      }
                                      const prevArr = Array.isArray(prev[slot.key])
                                        ? (prev[slot.key] as string[])
                                        : [];
                                      return {
                                        ...prev,
                                        [slot.key]: prevArr.includes(opt)
                                          ? prevArr.filter((v) => v !== opt)
                                          : [...prevArr, opt],
                                      };
                                    })
                                  }
                                  style={[
                                    styles.smallChip,
                                    picked ? styles.smallChipActive : null,
                                  ]}
                                >
                                  <Text
                                    style={[
                                      styles.smallChipText,
                                      picked ? styles.smallChipTextActive : null,
                                    ]}
                                  >
                                    {opt}
                                  </Text>
                                </Pressable>
                              );
                            })}
                          </View>
                        ) : (
                          <TextInput
                            value={typeof current === 'string' ? current : ''}
                            onChangeText={(text) =>
                              setCustomSlotValues((prev) => ({
                                ...prev,
                                [slot.key]: text,
                              }))
                            }
                            placeholder={`输入${slot.label}`}
                            placeholderTextColor={COLORS.inkMuted}
                            style={styles.textInput}
                          />
                        )}
                      </View>
                    );
                  })}

                  <View style={styles.previewBox}>
                    <Text style={TYPOGRAPHY.overline}>预览</Text>
                    <Text style={styles.previewText}>
                      {renderCustomQuickActionTemplate(subView.action.template, {
                        actorToken: '说书人',
                        values: customSlotValues,
                        roles: match.script.roles,
                        locale: 'zh-CN',
                        previewMode: true,
                      })}
                    </Text>
                  </View>
                </View>
              </ScrollView>

              <View
                style={[
                  styles.footer,
                  { paddingBottom: Math.max(insets.bottom, SPACING.md) },
                ]}
              >
                <WaxSealButton
                  testID="quick-log-sub-commit"
                  label="执行并写入日志"
                  variant="klein"
                  fullWidth
                  disabled={
                    !isCustomQuickActionComplete(
                      subView.action.template,
                      customSlotValues,
                    )
                  }
                  onPress={() =>
                    handleCommitCustomGlobalActionRun(subView.action)
                  }
                />
              </View>
            </>
          ) : null}

          {/* SUB-VIEW: 宣布胜负 */}
          {subView.kind === 'announce-winner' ? (
            <>
              <ScrollView
                style={styles.bodyScroll}
                contentContainerStyle={styles.bodyContent}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
              >
                <View style={styles.sectionBlock}>
                  <Text style={TYPOGRAPHY.overline}>选择胜负结果</Text>
                  <View style={styles.twoColGrid}>
                    {winnerOptions.map((opt) => {
                      const active = winnerOptionId === opt.id;
                      const accent =
                        opt.tone === 'good'
                          ? COLORS.good
                          : opt.tone === 'evil'
                            ? COLORS.evil
                            : COLORS.ink;
                      const activeBg =
                        opt.tone === 'good'
                          ? COLORS.kleinTint
                          : opt.tone === 'evil'
                            ? COLORS.crimsonTint
                            : COLORS.elevated;
                      return (
                        <Pressable
                          key={opt.id}
                          testID={`outcome-opt-${opt.id}`}
                          onPress={() => {
                            triggerHaptic('selection');
                            setWinnerOptionId(opt.id);
                          }}
                          style={({ pressed }) => [
                            styles.outcomeCard,
                            active
                              ? { borderColor: accent, backgroundColor: activeBg }
                              : null,
                            pressed ? styles.pressed : null,
                          ]}
                        >
                          <Text
                            style={[
                              styles.outcomeCardText,
                              active ? { color: accent } : null,
                            ]}
                          >
                            {opt.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  {winnerOptionId === 'custom-wins' ? (
                    <TextInput
                      testID="outcome-custom-label-input"
                      value={customWinnerLabel}
                      onChangeText={setCustomWinnerLabel}
                      placeholder="输入获胜阵营名（如：中立阵营 / 情侣阵营）"
                      placeholderTextColor={COLORS.inkMuted}
                      style={styles.textInput}
                    />
                  ) : null}

                  <Text style={TYPOGRAPHY.overline}>胜负说明（可选）</Text>
                  <TextInput
                    testID="outcome-note-input"
                    value={winnerNote}
                    onChangeText={setWinnerNote}
                    placeholder="例如：决赛圈处决小恶魔"
                    placeholderTextColor={COLORS.inkMuted}
                    style={styles.textInput}
                  />
                </View>
              </ScrollView>

              <View
                style={[
                  styles.footer,
                  { paddingBottom: Math.max(insets.bottom, SPACING.md) },
                ]}
              >
                <WaxSealButton
                  testID="quick-log-sub-commit"
                  label="宣布胜负并写入日志"
                  variant={winnerOptionId === 'evil-wins' ? 'danger' : 'klein'}
                  fullWidth
                  disabled={
                    winnerOptionId === 'custom-wins' &&
                    customWinnerLabel.trim().length === 0
                  }
                  onPress={handleCommitWinner}
                />
              </View>
            </>
          ) : null}

          {/* SUB-VIEW: 插入场上信息统计报告 */}
          {subView.kind === 'field-stats' ? (
            <ScrollView
              style={styles.bodyScroll}
              contentContainerStyle={[
                styles.bodyContent,
                { paddingBottom: Math.max(insets.bottom, SPACING.lg) },
              ]}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              <View style={styles.sectionBlock}>
                <Text style={TYPOGRAPHY.overline}>
                  点击直接写入 {targetPhase.label}，或点右侧填入输入框继续编辑
                </Text>
                <View style={styles.openList}>
                  {fieldStatsOptions.map((opt, idx) => {
                    const preview = composeFieldStatsReportOption(
                      opt.id,
                      match,
                      targetPhase.id,
                      allPlayers,
                      'zh-CN',
                    );
                    return (
                      <View
                        key={opt.id}
                        style={[
                          styles.statsRow,
                          idx < fieldStatsOptions.length - 1
                            ? styles.listRowBorder
                            : null,
                        ]}
                      >
                        <Pressable
                          testID={`field-stats-option-${opt.id}`}
                          accessibilityRole="button"
                          onPress={() => handleCommitFieldStatsOption(opt.id, false)}
                          style={({ pressed }) => [
                            styles.statsRowMain,
                            pressed ? styles.pressed : null,
                          ]}
                        >
                          <Text style={styles.listRowTitle}>{opt.label}</Text>
                          <Text style={styles.statsPreviewText} numberOfLines={2}>
                            {preview}
                          </Text>
                        </Pressable>
                        <Pressable
                          testID={`field-stats-fill-${opt.id}`}
                          hitSlop={HIT_SLOP_SM}
                          onPress={() => handleCommitFieldStatsOption(opt.id, true)}
                          style={({ pressed }) => [
                            styles.fillDraftBtn,
                            pressed ? styles.pressed : null,
                          ]}
                        >
                          <Text style={styles.fillDraftBtnText}>填入</Text>
                        </Pressable>
                      </View>
                    );
                  })}
                </View>
              </View>
            </ScrollView>
          ) : null}

          {/* SUB-VIEW: 全局公告 / 特殊事件 */}
          {subView.kind === 'global-announcement' ? (
            <>
              <ScrollView
                style={styles.bodyScroll}
                contentContainerStyle={styles.bodyContent}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
              >
                <View style={styles.sectionBlock}>
                  <Text style={TYPOGRAPHY.overline}>快捷预设</Text>
                  <View style={styles.wrapChips}>
                    {GLOBAL_ANNOUNCEMENT_PRESETS.map((preset) => (
                      <Pressable
                        key={preset}
                        onPress={() => handleCommitGlobalAnnouncement(preset)}
                        style={({ pressed }) => [
                          styles.shortcutChip,
                          pressed ? styles.pressed : null,
                        ]}
                      >
                        <BookOpen size={12} strokeWidth={1.6} color={COLORS.klein} />
                        <Text style={styles.shortcutChipText}>{preset}</Text>
                      </Pressable>
                    ))}
                  </View>

                  <Text style={TYPOGRAPHY.overline}>自定义全局公告</Text>
                  <TextInput
                    testID="global-announcement-input"
                    value={announcementDraft}
                    onChangeText={setAnnouncementDraft}
                    placeholder="输入本阶段全局公告或特殊事件..."
                    placeholderTextColor={COLORS.inkMuted}
                    multiline
                    style={styles.textArea}
                  />
                </View>
              </ScrollView>

              <View
                style={[
                  styles.footer,
                  { paddingBottom: Math.max(insets.bottom, SPACING.md) },
                ]}
              >
                <WaxSealButton
                  testID="quick-log-sub-commit"
                  label="写入全局公告"
                  variant="klein"
                  fullWidth
                  disabled={announcementDraft.trim().length === 0}
                  onPress={() => handleCommitGlobalAnnouncement()}
                />
              </View>
            </>
          ) : null}
        </View>
      </View>

      {/* Optional inline AbilityActionSheet for Storyteller `st-use-role-ability` */}
      <AbilityActionSheet
        visible={Boolean(inlineAbilityLaunch)}
        match={match}
        phase={targetPhase}
        actor={null}
        actorLabel="说书人"
        role={inlineAbilityLaunch?.role ?? null}
        suggestion={inlineAbilityLaunch?.suggestion ?? null}
        allPlayers={allPlayers}
        liveStatusSync={liveStatusSync}
        onClose={() => setInlineAbilityLaunch(null)}
        onCommit={handleInlineAbilityCommit}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  keyboardWrap: {
    flex: 1,
  },
  backdrop: {
    flex: 1,
    backgroundColor: COLORS.scrim,
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  sheetCard: {
    width: '100%',
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: RADII.sm,
    borderTopRightRadius: RADII.sm,
    borderWidth: 1.5,
    borderBottomWidth: 0,
    borderColor: COLORS.ink,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
    gap: SPACING.sm,
  },
  headerLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    minWidth: 0,
  },
  headerTitle: {
    fontFamily: FONTS.display,
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.ink,
    flexShrink: 1,
  },
  headerIconBtn: {
    width: 40,
    height: 40,
    borderRadius: RADII.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  phasePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: SPACING.sm,
    minHeight: 28,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.kleinHairline,
    backgroundColor: COLORS.kleinTint,
  },
  phasePillActive: {
    borderColor: COLORS.klein,
  },
  phasePillText: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.klein,
  },
  phasePickerBar: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    backgroundColor: COLORS.canvas,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
    gap: SPACING.xs,
  },
  phasePickerHint: {
    fontFamily: FONTS.body,
    fontSize: 11,
    color: COLORS.inkSecondary,
  },
  phaseOptChip: {
    minHeight: 32,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  phaseOptChipActive: {
    borderColor: COLORS.klein,
    backgroundColor: COLORS.klein,
  },
  phaseOptChipText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.ink,
  },
  phaseOptChipTextActive: {
    color: '#FFFFFF',
    fontWeight: '600',
  },
  bodyScroll: {
    flexShrink: 1,
  },
  bodyContent: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    gap: SPACING.lg,
  },
  composerCard: {
    gap: SPACING.sm,
    paddingBottom: SPACING.md,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  sectionBlock: {
    gap: SPACING.sm,
  },
  sectionHeading: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.3,
    color: COLORS.ink,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  inlineLinkGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  inlineLinkBtn: {
    minHeight: 28,
    justifyContent: 'center',
  },
  inlineLinkText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.klein,
  },
  textArea: {
    minHeight: 74,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    color: COLORS.ink,
    fontFamily: FONTS.body,
    fontSize: 13,
    textAlignVertical: 'top',
  },
  textInput: {
    height: 40,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    color: COLORS.ink,
    fontFamily: FONTS.body,
    fontSize: 13,
  },
  mentionDrawer: {
    gap: SPACING.xs,
  },
  composerActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  periodCheckBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    minHeight: 36,
  },
  checkBox: {
    width: 18,
    height: 18,
    borderRadius: RADII.xs,
    borderWidth: 1.2,
    borderColor: COLORS.lineStrong,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkBoxActive: {
    backgroundColor: COLORS.klein,
    borderColor: COLORS.klein,
  },
  periodCheckLabel: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.ink,
  },
  primaryAddBtn: {
    minHeight: 38,
    minWidth: 92,
    paddingHorizontal: SPACING.lg,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.klein,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryAddBtnDisabled: {
    opacity: 0.4,
  },
  primaryAddBtnText: {
    fontFamily: FONTS.body,
    fontSize: 13,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  outlineSmallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 28,
    paddingHorizontal: SPACING.sm,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.kleinHairline,
    backgroundColor: COLORS.kleinTint,
  },
  outlineSmallBtnText: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.klein,
  },
  inlineCreatorCard: {
    padding: SPACING.sm,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.kleinHairline,
    backgroundColor: COLORS.canvas,
    gap: SPACING.sm,
  },
  creatorBtnRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: SPACING.sm,
  },
  creatorCancelBtn: {
    minHeight: 34,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  creatorCancelText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.inkSecondary,
  },
  creatorSaveBtn: {
    minHeight: 34,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.klein,
    alignItems: 'center',
    justifyContent: 'center',
  },
  creatorSaveText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  wrapChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  chipRow: {
    gap: SPACING.sm,
  },
  customShortcutPill: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.kleinHairline,
    backgroundColor: COLORS.kleinTint,
    overflow: 'hidden',
  },
  customShortcutMain: {
    minHeight: 34,
    paddingHorizontal: SPACING.sm,
    justifyContent: 'center',
  },
  customShortcutText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.klein,
  },
  customShortcutDel: {
    width: 28,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderLeftWidth: 1,
    borderLeftColor: COLORS.kleinHairline,
  },
  shortcutChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    minHeight: 34,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
  },
  shortcutChipText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.ink,
  },
  wideActionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    minHeight: 52,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
  },
  wideActionLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    minWidth: 0,
  },
  wideActionTexts: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
  wideActionTitle: {
    fontFamily: FONTS.body,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.ink,
  },
  wideActionHint: {
    fontFamily: FONTS.body,
    fontSize: 11,
    color: COLORS.inkMuted,
  },
  twoColGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: SPACING.sm,
  },
  groupCard: {
    width: '48.5%',
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingRight: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderRadius: RADII.sm,
    borderWidth: 1,
    overflow: 'hidden',
  },
  groupAccentRail: {
    width: 3,
    alignSelf: 'stretch',
  },
  groupCardTexts: {
    flex: 1,
    gap: 1,
    minWidth: 0,
  },
  groupCardTitle: {
    fontFamily: FONTS.body,
    fontSize: 13,
    fontWeight: '600',
  },
  groupCardHint: {
    fontFamily: FONTS.body,
    fontSize: 10,
    color: COLORS.inkMuted,
  },
  globalList: {
    gap: SPACING.sm,
  },
  openList: {
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
    overflow: 'hidden',
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    minHeight: 48,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  listRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  listRowTexts: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
  listRowTitle: {
    fontFamily: FONTS.body,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.ink,
  },
  listRowHint: {
    fontFamily: FONTS.body,
    fontSize: 11,
    color: COLORS.inkMuted,
  },
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  statsRowMain: {
    flex: 1,
    gap: 3,
    minWidth: 0,
  },
  statsPreviewText: {
    fontFamily: FONTS.body,
    fontSize: 11,
    lineHeight: 16,
    color: COLORS.inkSecondary,
  },
  fillDraftBtn: {
    minHeight: 32,
    paddingHorizontal: SPACING.sm,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.kleinHairline,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fillDraftBtnText: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.klein,
  },
  seatGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  seatChip: {
    width: '31%',
    minHeight: 46,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    justifyContent: 'center',
    gap: 1,
  },
  seatChipActive: {
    backgroundColor: COLORS.kleinTint,
    borderColor: COLORS.klein,
  },
  seatChipDead: {
    opacity: 0.56,
  },
  seatNum: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontWeight: '600',
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  seatName: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.ink,
  },
  seatSubRole: {
    fontFamily: FONTS.body,
    fontSize: 10,
    fontWeight: '500',
  },
  smallChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 36,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
  },
  smallChipActive: {
    borderColor: COLORS.klein,
    backgroundColor: COLORS.kleinTint,
  },
  smallChipText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.ink,
  },
  smallChipTextActive: {
    color: COLORS.klein,
    fontWeight: '600',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md,
    minHeight: 40,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  searchInput: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 13,
    color: COLORS.ink,
  },
  rolePickCard: {
    width: '48.5%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    minHeight: 46,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
  },
  rolePickCardActive: {
    borderColor: COLORS.klein,
    backgroundColor: COLORS.kleinTint,
  },
  rolePickTexts: {
    flex: 1,
    gap: 1,
    minWidth: 0,
  },
  rolePickName: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
  },
  rolePickFaction: {
    fontFamily: FONTS.body,
    fontSize: 10,
    color: COLORS.inkMuted,
  },
  expandAllBtn: {
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.kleinHairline,
    backgroundColor: COLORS.canvas,
  },
  expandAllBtnText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.klein,
  },
  outcomeCard: {
    width: '48.5%',
    minHeight: 52,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
    alignItems: 'center',
    justifyContent: 'center',
  },
  outcomeCardText: {
    fontFamily: FONTS.display,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.ink,
  },
  previewBox: {
    padding: SPACING.md,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.elevated,
    gap: SPACING.xs,
  },
  previewText: {
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 20,
    color: COLORS.ink,
  },
  footer: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
  },
  discardBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    backgroundColor: COLORS.crimsonTint,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.crimson,
  },
  discardBarText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.ink,
  },
  discardActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  discardKeepBtn: {
    minHeight: 34,
    paddingHorizontal: SPACING.sm,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  discardKeepText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.ink,
  },
  discardConfirmBtn: {
    minHeight: 34,
    paddingHorizontal: SPACING.sm,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.crimson,
    alignItems: 'center',
    justifyContent: 'center',
  },
  discardConfirmText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  pressed: {
    opacity: 0.72,
  },
});
