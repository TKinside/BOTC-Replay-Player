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
  ArrowLeftRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Droplets,
  Edit3,
  Eye,
  Gavel,
  Megaphone,
  Minus,
  Plus,
  RefreshCw,
  Search,
  Skull,
  Sliders,
  Sparkles,
  Users,
  X,
} from 'lucide-react-native';
import {
  PLAYER_STATUS_OVERRIDES_META_KEY,
  applyPlayerRoleChangeToMatch,
  composeAbilityChangeLogText,
  composeRoleChangeLogText,
  computeRoleTruthHint,
  customStatusKey,
  deriveLivePlayerStatuses,
  derivePlayerTimeline,
  formatRecordFinalText,
  inferPlayerAbilitySuggestionReport,
  isCognitiveOverrideRole,
  localizeRoleName,
  officialRoleLibrary,
  playerMentionToken,
  resolveGainedAbilityTags,
  resolveSeatRoles,
  togglePlayerStatusOverride,
  type AbilityChangeMode,
  type AbilitySuggestion,
  type EffectivePlayer,
  type GameEvent,
  type Match,
  type Phase,
  type PlayerStatusSyncResult,
  type RoleDef,
  type StatusPatch,
} from '../core/sharedEngine';
import { mobileSettingsStore } from '../storage/mobileSettingsStore';
import { triggerHaptic } from '../motion/haptics';
import {
  AbilityActionSheet,
  type AbilityActionCommitMeta,
} from './AbilityActionSheet';
import { RoleMedallion, WaxSealButton } from './TarotPrimitives';
import {
  COLORS,
  FONTS,
  RADII,
  SPACING,
  TYPOGRAPHY,
  getFactionColor,
} from '../theme/gothicTarot';

export type PlayerRecordInitialTab = 'abilities' | 'free';

export interface PlayerRecordModalProps {
  visible: boolean;
  match: Match;
  phase: Phase;
  player: EffectivePlayer | null;
  allPlayers: readonly EffectivePlayer[];
  liveStatusSync: PlayerStatusSyncResult;
  initialPhaseId?: string;
  initialTab?: PlayerRecordInitialTab;
  isBlind?: boolean;
  onClose: () => void;
  onCommitEvent: (event: GameEvent, nextMatchOverride?: Match) => void;
  onUpdateMatch?: (updater: (m: Match) => Match) => void;
  onOpenSeatManage: (seatId: string) => void;
  onSwitchToGlobal: (phaseId: string) => void;
  onLaunchAbilityAction?: (params: {
    actor: EffectivePlayer;
    role: RoleDef | null;
    suggestion: AbilitySuggestion;
    phaseId: string;
  }) => void;
}

type FreeActionId =
  | 'choose'
  | 'learn'
  | 'nomination'
  | 'status'
  | 'death'
  | 'role-change'
  | 'claim-role'
  | 'ability-change'
  | 'custom';

type LearnSubKind = 'player' | 'role' | 'number' | 'alignment' | 'yes-no' | 'custom';
type NominationSubKind = 'nominate-votes' | 'nominate-simple' | 'voted' | 'executed';
type StatusSubKind =
  | 'poisoned'
  | 'drunk'
  | 'mad'
  | 'protected'
  | 'recover-poison'
  | 'recover-drunk'
  | 'recover-mad'
  | 'custom';
type DeathSubKind =
  | 'night-death'
  | 'executed'
  | 'no-death'
  | 'executed-no-death'
  | 'revived';

const HIT_SLOP_SM = { top: 4, bottom: 4, left: 4, right: 4 } as const;
const INITIAL_ROLE_LIMIT = 36;

const HEADER_STATUS_CHIPS: readonly {
  key: 'dead' | 'poisoned' | 'drunk' | 'mad';
  label: string;
  color: string;
  bg: string;
  border: string;
}[] = [
  {
    key: 'dead',
    label: '死亡',
    color: COLORS.crimson,
    bg: COLORS.crimsonTint,
    border: 'rgba(200, 29, 43, 0.4)',
  },
  {
    key: 'poisoned',
    label: '中毒',
    color: COLORS.poisoned,
    bg: 'rgba(30, 122, 70, 0.10)',
    border: 'rgba(30, 122, 70, 0.4)',
  },
  {
    key: 'drunk',
    label: '醉酒',
    color: COLORS.drunk,
    bg: 'rgba(138, 99, 29, 0.11)',
    border: 'rgba(138, 99, 29, 0.4)',
  },
  {
    key: 'mad',
    label: '疯狂',
    color: COLORS.loric,
    bg: 'rgba(91, 56, 166, 0.10)',
    border: 'rgba(91, 56, 166, 0.4)',
  },
];

const FREE_RECORD_ACTIONS: readonly {
  id: FreeActionId;
  label: string;
  hint: string;
}[] = [
  { id: 'choose', label: '选择', hint: '选1+目标玩家' },
  { id: 'learn', label: '得知', hint: '玩家/角色/数字/是非' },
  { id: 'nomination', label: '提名/处决', hint: '提名/票数/处决' },
  { id: 'status', label: '状态异常（中毒/醉酒…）', hint: '中毒/醉酒/保护/自定义' },
  { id: 'death', label: '死亡/不会死亡/复活', hint: '同步生死状态' },
  { id: 'role-change', label: '角色/阵营发生变化', hint: '支持以为自己是…' },
  { id: 'claim-role', label: '声称自己的角色', hint: '记录宣称身份' },
  { id: 'ability-change', label: '获得/失去能力', hint: '同步额外能力标签' },
  { id: 'custom', label: '自定义', hint: '快速填入 @该玩家' },
];

const NUMBER_PRESETS = ['0', '1', '2', '3', '4', '5'] as const;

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

function isDirectStaticSuggestion(suggestion: AbilitySuggestion): boolean {
  if (suggestion.action.kind === 'instant-snippet') return true;
  if (
    suggestion.action.kind === 'custom-quick-action' &&
    suggestion.action.isStatic
  ) {
    return true;
  }
  return false;
}

function renderFreeActionIcon(id: FreeActionId) {
  const props = { size: 15, strokeWidth: 1.7 };
  switch (id) {
    case 'choose':
      return <Crosshair {...props} color={COLORS.klein} />;
    case 'learn':
      return <Eye {...props} color={COLORS.klein} />;
    case 'nomination':
      return <Gavel {...props} color={COLORS.ink} />;
    case 'status':
      return <Droplets {...props} color={COLORS.poisoned} />;
    case 'death':
      return <Skull {...props} color={COLORS.crimson} />;
    case 'role-change':
      return <RefreshCw {...props} color={COLORS.klein} />;
    case 'claim-role':
      return <Megaphone {...props} color={COLORS.drunk} />;
    case 'ability-change':
      return <Sparkles {...props} color={COLORS.loric} />;
    case 'custom':
      return <Edit3 {...props} color={COLORS.ink} />;
  }
}

export function PlayerRecordModal(props: PlayerRecordModalProps) {
  const requestCloseRef = useRef<() => void>(props.onClose);
  useEffect(() => {
    if (!props.visible || !props.player) {
      requestCloseRef.current = props.onClose;
    }
  }, [props.onClose, props.player, props.visible]);

  if (!props.visible || !props.player) return null;
  const resetKey = `${props.player.id}-${props.initialPhaseId ?? props.phase.id}-${props.initialTab ?? 'auto'}`;
  return (
    <Modal
      visible={props.visible}
      transparent
      statusBarTranslucent
      animationType="slide"
      onRequestClose={() => requestCloseRef.current()}
    >
      <PlayerRecordModalBody
        key={resetKey}
        {...props}
        player={props.player}
        requestCloseRef={requestCloseRef}
      />
    </Modal>
  );
}

function PlayerRecordModalBody({
  match,
  phase,
  player,
  allPlayers,
  liveStatusSync,
  initialPhaseId,
  initialTab,
  isBlind = false,
  onClose,
  onCommitEvent,
  onUpdateMatch,
  onOpenSeatManage,
  onSwitchToGlobal,
  onLaunchAbilityAction,
  requestCloseRef,
}: Omit<PlayerRecordModalProps, 'player'> & {
  player: EffectivePlayer;
  requestCloseRef: React.MutableRefObject<() => void>;
}) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const freeInputRef = useRef<TextInput | null>(null);
  const submittingRef = useRef<boolean>(false);

  // Target phase
  const [targetPhaseId, setTargetPhaseId] = useState<string>(() => {
    if (initialPhaseId && match.phases.some((p) => p.id === initialPhaseId)) {
      return initialPhaseId;
    }
    return phase.id;
  });
  const [phasePickerOpen, setPhasePickerOpen] = useState<boolean>(false);
  const targetPhase = useMemo(
    () => match.phases.find((p) => p.id === targetPhaseId) ?? phase,
    [match.phases, targetPhaseId, phase],
  );

  // Seat roles, live status, gained abilities, truth hint, and quick suggestions
  const resolved = useMemo(
    () => resolveSeatRoles(player, match.script.roles, 'zh-CN'),
    [player, match.script.roles],
  );
  const liveStatus = liveStatusSync.byPlayerId.get(player.id);
  const gainedAbilityTags = useMemo(
    () => resolveGainedAbilityTags(player.gainedAbilities, match.script.roles, 'zh-CN'),
    [player.gainedAbilities, match.script.roles],
  );

  const gainedRoleDefs = useMemo(
    () =>
      gainedAbilityTags
        .map((t) => t.role)
        .filter((r): r is RoleDef => Boolean(r)),
    [gainedAbilityTags],
  );

  const truthHint = useMemo(() => {
    const roleForTruth = resolved.mainRole ?? resolved.trueRole;
    if (!roleForTruth) return null;
    return computeRoleTruthHint({
      match,
      phase: targetPhase,
      actorPlayer: player,
      actorRole: roleForTruth,
      allPlayers,
      liveStatusSync,
      locale: 'zh-CN',
    });
  }, [match, targetPhase, player, resolved, allPlayers, liveStatusSync]);

  const suggestionReport = useMemo(() => {
    const ctx = {
      phaseKind: targetPhase.kind,
      phaseIndex: targetPhase.index,
      actorDead: liveStatus?.dead ?? false,
      actorConditions: liveStatus?.conditions ?? [],
      actorOverrideRoleName: resolved.overrideRole?.name,
      scriptRoles: match.script.roles,
      locale: 'zh-CN' as const,
    };
    const primary = inferPlayerAbilitySuggestionReport(
      resolved.trueRole,
      gainedRoleDefs,
      ctx,
    );
    if (
      primary.suggestions.length === 0 &&
      resolved.mainRole &&
      resolved.mainRole.id !== resolved.trueRole?.id
    ) {
      return inferPlayerAbilitySuggestionReport(
        resolved.mainRole,
        gainedRoleDefs,
        ctx,
      );
    }
    return primary;
  }, [
    resolved.trueRole,
    resolved.mainRole,
    resolved.overrideRole?.name,
    gainedRoleDefs,
    targetPhase.kind,
    targetPhase.index,
    liveStatus?.dead,
    liveStatus?.conditions,
    match.script.roles,
  ]);

  const hasQuickAbilities = suggestionReport.suggestions.length > 0;

  // 2-Tab State: defaults to 'abilities' if role has quick actions, else 'free'
  const [activeTab, setActiveTab] = useState<PlayerRecordInitialTab>(() => {
    if (initialTab) return initialTab;
    return hasQuickAbilities ? 'abilities' : 'free';
  });

  // Free-record composer state
  const [draftText, setDraftText] = useState<string>('');
  const [endWithPeriod, setEndWithPeriod] = useState<boolean>(() =>
    readDefaultPeriodEnding(),
  );
  const [activeSubAction, setActiveSubAction] = useState<FreeActionId | null>(null);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState<boolean>(false);

  // Inline AbilityActionSheet when parent doesn't supply onLaunchAbilityAction
  const [inlineAbility, setInlineAbility] = useState<{
    role: RoleDef | null;
    suggestion: AbilitySuggestion;
  } | null>(null);

  // Sub-action working states
  const [pickedTargetIds, setPickedTargetIds] = useState<string[]>([]);
  const [pickedRoleId, setPickedRoleId] = useState<string | null>(null);
  const [pickedOverrideRoleId, setPickedOverrideRoleId] = useState<string | null>(
    null,
  );
  const [usePerceivedOverride, setUsePerceivedOverride] =
    useState<boolean>(false);
  const [subNote, setSubNote] = useState<string>('');
  const [learnKind, setLearnKind] = useState<LearnSubKind>('player');
  const [learnNumber, setLearnNumber] = useState<string>('1');
  const [learnAlignment, setLearnAlignment] = useState<'good' | 'evil'>('good');
  const [learnYesNo, setLearnYesNo] = useState<'yes' | 'no'>('yes');
  const [nomKind, setNomKind] = useState<NominationSubKind>('nominate-votes');
  const [nomVotes, setNomVotes] = useState<number>(() =>
    Math.max(1, Math.ceil(allPlayers.length / 2)),
  );
  const [nomExecuted, setNomExecuted] = useState<boolean>(false);
  const [statusKind, setStatusKind] = useState<StatusSubKind>('poisoned');
  const [deathKind, setDeathKind] = useState<DeathSubKind>('night-death');
  const [roleChangeMode, setRoleChangeMode] = useState<
    'role-only' | 'alignment-only' | 'role-and-alignment'
  >('role-only');
  const [changeAlignment, setChangeAlignment] = useState<
    'good' | 'evil' | 'custom'
  >('evil');
  const [customAlignmentText, setCustomAlignmentText] = useState<string>('');
  const [abilityMode, setAbilityMode] = useState<AbilityChangeMode>('gain-role');
  const [roleQuery, setRoleQuery] = useState<string>('');
  const [useAllOfficialRoles, setUseAllOfficialRoles] = useState<boolean>(false);
  const [showAllRoles, setShowAllRoles] = useState<boolean>(false);

  const actorToken = playerMentionToken(player.id);

  const isDirty =
    draftText.trim().length > 0 ||
    subNote.trim().length > 0 ||
    customAlignmentText.trim().length > 0;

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

  const visibleRoles =
    roleQuery.trim().length > 0 || showAllRoles
      ? filteredRoles
      : filteredRoles.slice(0, INITIAL_ROLE_LIMIT);
  const hiddenRoleCount = filteredRoles.length - visibleRoles.length;

  const findRoleById = useCallback(
    (id: string | null): RoleDef | undefined => {
      if (!id) return undefined;
      return (
        match.script.roles.find((r) => r.id === id) ??
        officialRoleLibrary.getRoleSync(id, 'zh-CN') ??
        undefined
      );
    },
    [match.script.roles],
  );

  const resetSubActionState = () => {
    setPickedTargetIds([]);
    setPickedRoleId(null);
    setPickedOverrideRoleId(null);
    setUsePerceivedOverride(false);
    setSubNote('');
    setCustomAlignmentText('');
    setRoleQuery('');
    setUseAllOfficialRoles(false);
    setShowAllRoles(false);
  };

  const commitWithLock = useCallback(
    (
      buildPayload: () => {
        event: GameEvent;
        nextMatchOverride?: Match;
      } | null,
    ) => {
      if (submittingRef.current) return;
      submittingRef.current = true;
      let committed = false;
      try {
        const result = buildPayload();
        if (!result) return;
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

  const handleToggleHeaderStatus = (
    statusKey: 'dead' | 'poisoned' | 'drunk' | 'mad',
  ) => {
    if (!onUpdateMatch) return;
    triggerHaptic('light');
    onUpdateMatch((current) => {
      const currentTimeline = derivePlayerTimeline(current);
      const currentLiveSync = deriveLivePlayerStatuses(current, currentTimeline);
      const nextOverrides = togglePlayerStatusOverride(
        current,
        currentLiveSync,
        player.id,
        statusKey,
      );
      const nextMeta = { ...(current.meta ?? {}) };
      if (Object.keys(nextOverrides).length === 0) {
        delete nextMeta[PLAYER_STATUS_OVERRIDES_META_KEY];
      } else {
        nextMeta[PLAYER_STATUS_OVERRIDES_META_KEY] = nextOverrides;
      }
      return {
        ...current,
        updatedAt: new Date().toISOString(),
        meta: Object.keys(nextMeta).length > 0 ? nextMeta : undefined,
      };
    });
  };

  const handleTriggerAbilitySuggestion = (suggestion: AbilitySuggestion) => {
    if (isDirectStaticSuggestion(suggestion)) {
      triggerHaptic('light');
      const snippet =
        suggestion.action.kind === 'instant-snippet'
          ? suggestion.action.buildSnippet(actorToken)
          : suggestion.action.kind === 'custom-quick-action'
            ? suggestion.action.template.replace(/\{actor\}/g, actorToken)
            : `${actorToken} 执行了「${suggestion.label}」`;
      const finalText = formatRecordFinalText(snippet, endWithPeriod, 'zh-CN');
      commitWithLock(() => ({
        event: {
          id: makeEventId('quick'),
          typeId: 'custom',
          phaseId: targetPhase.id,
          at: new Date().toISOString(),
          actorPlayerIds: [player.id],
          payload: { quickActionId: suggestion.id },
          text: finalText,
        },
      }));
      return;
    }

    triggerHaptic('selection');
    const actorRole = resolved.trueRole ?? resolved.mainRole ?? null;
    if (onLaunchAbilityAction) {
      onClose();
      onLaunchAbilityAction({
        actor: player,
        role: actorRole,
        suggestion,
        phaseId: targetPhase.id,
      });
    } else {
      setInlineAbility({ role: actorRole, suggestion });
    }
  };

  const handleInlineAbilityCommit = (
    text: string,
    meta: AbilityActionCommitMeta,
  ) => {
    const eventId = makeEventId('ab');
    const statusApply: StatusPatch[] | undefined =
      meta.statusApply && meta.statusApply.length > 0
        ? meta.statusApply.map((patch) => ({
            ...patch,
            sourceEventId: patch.sourceEventId ?? eventId,
          }))
        : undefined;
    setInlineAbility(null);
    commitWithLock(() => ({
      event: {
        id: eventId,
        typeId: 'custom',
        phaseId: targetPhase.id,
        at: new Date().toISOString(),
        actorPlayerIds: meta.actorPlayerIds ?? [player.id],
        ...(meta.targetPlayerIds ? { targetPlayerIds: meta.targetPlayerIds } : {}),
        ...(statusApply ? { statusApply } : {}),
        payload: meta.payload ?? {},
        text: formatRecordFinalText(text, endWithPeriod, 'zh-CN'),
      },
    }));
  };

  const handleCommitFreeDraft = () => {
    const finalText = formatRecordFinalText(draftText, endWithPeriod, 'zh-CN');
    if (!finalText) return;
    triggerHaptic('light');
    commitWithLock(() => ({
      event: {
        id: makeEventId('player'),
        typeId: 'custom',
        phaseId: targetPhase.id,
        at: new Date().toISOString(),
        actorPlayerIds: [player.id],
        payload: {},
        text: finalText,
      },
    }));
  };

  const handleSelectFreeAction = (id: FreeActionId) => {
    triggerHaptic('selection');
    if (id === 'custom') {
      setDraftText((prev) =>
        prev.trim() ? `${prev}${prev.endsWith(' ') ? '' : ' '}${actorToken} ` : `${actorToken} `,
      );
      setTimeout(() => freeInputRef.current?.focus(), 50);
      return;
    }
    resetSubActionState();
    setActiveSubAction(id);
  };

  const handleCommitSubAction = () => {
    if (!activeSubAction) return;
    triggerHaptic('light');
    const eventId = makeEventId(`p-${activeSubAction}`);
    const at = new Date().toISOString();
    const targetTokens = pickedTargetIds.map((id) => playerMentionToken(id));
    const noteClean = subNote.trim();

    if (activeSubAction === 'choose') {
      if (pickedTargetIds.length === 0) return;
      const raw = noteClean
        ? `${actorToken}选择了${targetTokens.join('、')}，${noteClean}`
        : `${actorToken}选择了${targetTokens.join('、')}`;
      commitWithLock(() => ({
        event: {
          id: eventId,
          typeId: 'custom',
          phaseId: targetPhase.id,
          at,
          actorPlayerIds: [player.id],
          targetPlayerIds: pickedTargetIds,
          payload: { playerActionId: 'choose' },
          text: formatRecordFinalText(raw, endWithPeriod, 'zh-CN'),
        },
      }));
      return;
    }

    if (activeSubAction === 'learn') {
      let raw = '';
      if (learnKind === 'player') {
        if (pickedTargetIds.length === 0) return;
        raw = noteClean
          ? `${actorToken}得知了：${targetTokens.join('、')}（${noteClean}）`
          : `${actorToken}得知了：${targetTokens.join('、')}`;
      } else if (learnKind === 'role') {
        if (!pickedRoleId) return;
        const targetPrefix =
          pickedTargetIds.length > 0 ? `${targetTokens.join('、')}是` : '';
        raw = noteClean
          ? `${actorToken}得知了：${targetPrefix}@${pickedRoleId}（${noteClean}）`
          : `${actorToken}得知了：${targetPrefix}@${pickedRoleId}`;
      } else if (learnKind === 'number') {
        const num = learnNumber.trim() || '0';
        raw = noteClean
          ? `${actorToken}得知了：${num}${noteClean}`
          : `${actorToken}得知了一个数字：${num}`;
      } else if (learnKind === 'alignment') {
        const label = learnAlignment === 'good' ? '善良阵营' : '邪恶阵营';
        raw =
          pickedTargetIds.length > 0
            ? `${actorToken}得知了：${targetTokens[0]}是${label}`
            : `${actorToken}得知了：${label}`;
      } else if (learnKind === 'yes-no') {
        const word = learnYesNo === 'yes' ? '是' : '否';
        raw = noteClean
          ? `${actorToken}得知了：「${word}」（${noteClean}）`
          : `${actorToken}得知了：「${word}」`;
      } else {
        if (!noteClean) return;
        raw = `${actorToken}得知了：${noteClean}`;
      }
      commitWithLock(() => ({
        event: {
          id: eventId,
          typeId: 'custom',
          phaseId: targetPhase.id,
          at,
          actorPlayerIds: [player.id],
          ...(pickedTargetIds.length > 0
            ? { targetPlayerIds: pickedTargetIds }
            : {}),
          payload: { playerActionId: 'learn', learnKind },
          text: formatRecordFinalText(raw, endWithPeriod, 'zh-CN'),
        },
      }));
      return;
    }

    if (activeSubAction === 'nomination') {
      const statusApply: StatusPatch[] = [];
      let raw = '';
      if (nomKind === 'nominate-votes') {
        const targetId = pickedTargetIds[0];
        if (!targetId) return;
        const t = playerMentionToken(targetId);
        raw = nomExecuted
          ? `${actorToken}提名了${t}（${nomVotes}票），${t}被处决了`
          : `${actorToken}提名了${t}（${nomVotes}票）`;
        if (nomExecuted) {
          statusApply.push({
            playerId: targetId,
            statusId: 'dead',
            op: 'add',
            sourceEventId: eventId,
          });
        }
      } else if (nomKind === 'nominate-simple') {
        const targetId = pickedTargetIds[0];
        if (!targetId) return;
        raw = `${actorToken}提名了${playerMentionToken(targetId)}`;
      } else if (nomKind === 'voted') {
        raw = `${actorToken}投了票`;
      } else {
        raw = `${actorToken}被处决了`;
        statusApply.push({
          playerId: player.id,
          statusId: 'dead',
          op: 'add',
          sourceEventId: eventId,
        });
      }
      commitWithLock(() => ({
        event: {
          id: eventId,
          typeId: nomExecuted || nomKind === 'executed' ? 'nominate-execute' : 'custom',
          phaseId: targetPhase.id,
          at,
          actorPlayerIds: [player.id],
          ...(pickedTargetIds.length > 0
            ? { targetPlayerIds: pickedTargetIds }
            : {}),
          ...(statusApply.length > 0 ? { statusApply } : {}),
          payload: {
            playerActionId: 'nomination',
            nomKind,
            ...(nomKind === 'nominate-votes' ? { votes: nomVotes, executed: nomExecuted } : {}),
          },
          text: formatRecordFinalText(raw, endWithPeriod, 'zh-CN'),
        },
      }));
      return;
    }

    if (activeSubAction === 'status') {
      const statusApply: StatusPatch[] = [];
      let raw = '';
      switch (statusKind) {
        case 'poisoned':
          raw = `${actorToken}中毒了`;
          statusApply.push({ playerId: player.id, statusId: 'poisoned', op: 'add', sourceEventId: eventId });
          break;
        case 'drunk':
          raw = `${actorToken}醉酒了`;
          statusApply.push({ playerId: player.id, statusId: 'drunk', op: 'add', sourceEventId: eventId });
          break;
        case 'mad':
          raw = noteClean ? `${actorToken}疯狂了：${noteClean}` : `${actorToken}疯狂了`;
          statusApply.push({ playerId: player.id, statusId: 'mad', op: 'add', sourceEventId: eventId });
          break;
        case 'protected':
          raw = `${actorToken}获得状态：【受保护】`;
          statusApply.push({ playerId: player.id, statusId: customStatusKey('受保护'), op: 'add', sourceEventId: eventId });
          break;
        case 'recover-poison':
          raw = `${actorToken}恢复健康了（不再中毒）`;
          statusApply.push({ playerId: player.id, statusId: 'poisoned', op: 'remove', sourceEventId: eventId });
          break;
        case 'recover-drunk':
          raw = `${actorToken}恢复清醒了（不再醉酒）`;
          statusApply.push({ playerId: player.id, statusId: 'drunk', op: 'remove', sourceEventId: eventId });
          break;
        case 'recover-mad':
          raw = `${actorToken}恢复正常了（不再疯狂）`;
          statusApply.push({ playerId: player.id, statusId: 'mad', op: 'remove', sourceEventId: eventId });
          break;
        case 'custom': {
          if (!noteClean) return;
          raw = `${actorToken}获得状态：【${noteClean}】`;
          statusApply.push({ playerId: player.id, statusId: customStatusKey(noteClean), op: 'add', sourceEventId: eventId });
          break;
        }
      }
      commitWithLock(() => ({
        event: {
          id: eventId,
          typeId: 'custom',
          phaseId: targetPhase.id,
          at,
          actorPlayerIds: [player.id],
          statusApply,
          payload: { playerActionId: 'status', statusKind },
          text: formatRecordFinalText(raw, endWithPeriod, 'zh-CN'),
        },
      }));
      return;
    }

    if (activeSubAction === 'death') {
      const statusApply: StatusPatch[] = [];
      let raw = '';
      switch (deathKind) {
        case 'night-death':
          raw = `${actorToken}死亡了`;
          statusApply.push({ playerId: player.id, statusId: 'dead', op: 'add', sourceEventId: eventId });
          break;
        case 'executed':
          raw = `${actorToken}死于处决`;
          statusApply.push({ playerId: player.id, statusId: 'dead', op: 'add', sourceEventId: eventId });
          break;
        case 'no-death':
          raw = `${actorToken}不会死亡`;
          break;
        case 'executed-no-death':
          raw = `${actorToken}被处决，但不会死亡`;
          break;
        case 'revived':
          raw = `${actorToken}复活了`;
          statusApply.push({ playerId: player.id, statusId: 'dead', op: 'remove', sourceEventId: eventId });
          break;
      }
      commitWithLock(() => ({
        event: {
          id: eventId,
          typeId: 'custom',
          phaseId: targetPhase.id,
          at,
          actorPlayerIds: [player.id],
          ...(statusApply.length > 0 ? { statusApply } : {}),
          payload: { playerActionId: 'death', deathKind },
          text: formatRecordFinalText(raw, endWithPeriod, 'zh-CN'),
        },
      }));
      return;
    }

    if (activeSubAction === 'role-change') {
      const needsRole =
        roleChangeMode === 'role-only' || roleChangeMode === 'role-and-alignment';
      const needsAlign =
        roleChangeMode === 'alignment-only' ||
        roleChangeMode === 'role-and-alignment';
      if (needsRole && !pickedRoleId) return;
      if (needsAlign && changeAlignment === 'custom' && !customAlignmentText.trim()) {
        return;
      }

      const trueRoleDef = findRoleById(pickedRoleId);
      const perceivedRoleDef =
        usePerceivedOverride && pickedOverrideRoleId
          ? findRoleById(pickedOverrideRoleId)
          : undefined;

      // Cognitive override convention: `overrideRoleMention` is actual role (e.g. @drunk),
      // `roleMention` is perceived role (e.g. @washerwoman).
      const hasOverridePair = Boolean(
        trueRoleDef &&
          perceivedRoleDef &&
          perceivedRoleDef.id !== trueRoleDef.id,
      );

      const raw = composeRoleChangeLogText({
        actorToken,
        mode: roleChangeMode,
        roleMention: hasOverridePair
          ? `@${perceivedRoleDef!.id}`
          : trueRoleDef
            ? `@${trueRoleDef.id}`
            : undefined,
        overrideRoleMention: hasOverridePair ? `@${trueRoleDef!.id}` : undefined,
        alignment: needsAlign ? changeAlignment : undefined,
        customAlignment:
          needsAlign && changeAlignment === 'custom'
            ? customAlignmentText.trim()
            : undefined,
      });

      const ensureRoles: RoleDef[] = [];
      if (trueRoleDef) ensureRoles.push(trueRoleDef);
      if (perceivedRoleDef) ensureRoles.push(perceivedRoleDef);

      const nextMatchOverride = needsRole
        ? applyPlayerRoleChangeToMatch(match, player.id, {
            roleId: hasOverridePair ? perceivedRoleDef!.id : trueRoleDef!.id,
            cognitiveOverrideRoleId: hasOverridePair ? trueRoleDef!.id : null,
            ensureRoles,
          })
        : undefined;

      commitWithLock(() => ({
        event: {
          id: eventId,
          typeId: 'custom',
          phaseId: targetPhase.id,
          at,
          actorPlayerIds: [player.id],
          payload: {
            playerActionId: 'role-change',
            roleChangeMode,
            ...(pickedRoleId ? { roleId: pickedRoleId } : {}),
            ...(hasOverridePair ? { perceivedRoleId: perceivedRoleDef!.id } : {}),
          },
          text: formatRecordFinalText(raw, endWithPeriod, 'zh-CN'),
        },
        nextMatchOverride,
      }));
      return;
    }

    if (activeSubAction === 'claim-role') {
      if (!pickedRoleId) return;
      const raw = `${actorToken}声称自己是@${pickedRoleId}`;
      commitWithLock(() => ({
        event: {
          id: eventId,
          typeId: 'custom',
          phaseId: targetPhase.id,
          at,
          actorPlayerIds: [player.id],
          payload: { playerActionId: 'claim-role', roleId: pickedRoleId },
          text: formatRecordFinalText(raw, endWithPeriod, 'zh-CN'),
        },
      }));
      return;
    }

    if (activeSubAction === 'ability-change') {
      const needsRole =
        abilityMode === 'gain-role' || abilityMode === 'lose-role';
      const needsCustom =
        abilityMode === 'gain-custom' || abilityMode === 'lose-custom';
      if (needsRole && !pickedRoleId) return;
      if (needsCustom && !noteClean) return;

      const raw = composeAbilityChangeLogText({
        actorToken,
        mode: abilityMode,
        roleMention: pickedRoleId ? `@${pickedRoleId}` : undefined,
        customAbility: noteClean || undefined,
      });

      commitWithLock(() => ({
        event: {
          id: eventId,
          typeId: 'custom',
          phaseId: targetPhase.id,
          at,
          actorPlayerIds: [player.id],
          payload: {
            playerActionId: 'ability-change',
            abilityMode,
            ...(pickedRoleId ? { roleId: pickedRoleId } : {}),
          },
          text: formatRecordFinalText(raw, endWithPeriod, 'zh-CN'),
        },
      }));
    }
  };

  const canCommitSubAction = (() => {
    switch (activeSubAction) {
      case 'choose':
        return pickedTargetIds.length > 0;
      case 'learn':
        if (learnKind === 'player') return pickedTargetIds.length > 0;
        if (learnKind === 'role') return Boolean(pickedRoleId);
        if (learnKind === 'custom') return subNote.trim().length > 0;
        return true;
      case 'nomination':
        if (nomKind === 'nominate-votes' || nomKind === 'nominate-simple') {
          return pickedTargetIds.length > 0;
        }
        return true;
      case 'status':
        return statusKind !== 'custom' || subNote.trim().length > 0;
      case 'death':
        return true;
      case 'role-change': {
        const needsRole =
          roleChangeMode === 'role-only' ||
          roleChangeMode === 'role-and-alignment';
        const needsAlign =
          roleChangeMode === 'alignment-only' ||
          roleChangeMode === 'role-and-alignment';
        if (needsRole && !pickedRoleId) return false;
        if (needsAlign && changeAlignment === 'custom' && !customAlignmentText.trim()) {
          return false;
        }
        return true;
      }
      case 'claim-role':
        return Boolean(pickedRoleId);
      case 'ability-change':
        if (abilityMode === 'gain-role' || abilityMode === 'lose-role') {
          return Boolean(pickedRoleId);
        }
        if (abilityMode === 'gain-custom' || abilityMode === 'lose-custom') {
          return subNote.trim().length > 0;
        }
        return true;
      default:
        return false;
    }
  })();

  const selectedTrueRoleDef = findRoleById(pickedRoleId);
  const roleSuggestsCognitiveOverride = Boolean(
    selectedTrueRoleDef && isCognitiveOverrideRole(selectedTrueRoleDef),
  );

  const hasInterference =
    !isBlind && Boolean(truthHint && truthHint.interferenceWarnings.length > 0);

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={
        Platform.OS === 'android' ? Math.max(insets.top, 24) : 0
      }
      style={styles.keyboardWrap}
    >
      <View testID="player-record-modal" style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={handleRequestClose} />
        <View
          style={[
            styles.sheetCard,
            { maxWidth: sheetMaxWidth, maxHeight: sheetMaxHeight },
          ]}
        >
          {/* Compact Seat Header */}
          <View style={styles.headerBlock}>
            <View style={styles.headerTopRow}>
              <RoleMedallion
                size={46}
                seatNumber={player.seatIndex + 1}
                roleName={isBlind ? '？' : (resolved.mainRole?.name ?? '未知')}
                faction={isBlind ? undefined : resolved.mainRole?.faction}
                imageUrl={isBlind ? undefined : resolved.mainRole?.imageUrl}
                overrideRoleName={
                  isBlind ? undefined : resolved.overrideRole?.name
                }
                overrideImageUrl={
                  isBlind ? undefined : resolved.overrideRole?.imageUrl
                }
                overrideFaction={
                  isBlind ? undefined : resolved.overrideRole?.faction
                }
                selected
                dead={Boolean(liveStatus?.dead)}
              />

              <View style={styles.headerInfo}>
                <View style={styles.headerNameLine}>
                  <Text style={styles.seatTitle} numberOfLines={1}>
                    {player.seatIndex + 1}号 · {player.name}
                  </Text>
                </View>
                <View style={styles.headerMetaLine}>
                  <Text
                    style={[
                      styles.seatRoleLabel,
                      {
                        color: isBlind
                          ? COLORS.inkSecondary
                          : getFactionColor(resolved.mainRole?.faction),
                      },
                    ]}
                    numberOfLines={1}
                  >
                    {isBlind ? '盲视隐藏' : resolved.seatRoleLabel}
                  </Text>
                  <Pressable
                    testID="player-phase-pill"
                    hitSlop={HIT_SLOP_SM}
                    onPress={() => {
                      triggerHaptic('selection');
                      setPhasePickerOpen((prev) => !prev);
                    }}
                    style={({ pressed }) => [
                      styles.phasePill,
                      pressed ? styles.pressed : null,
                    ]}
                  >
                    <Text style={styles.phasePillText}>{targetPhase.label}</Text>
                    <ChevronDown size={11} strokeWidth={1.8} color={COLORS.klein} />
                  </Pressable>
                </View>
              </View>

              <View style={styles.headerActions}>
                <Pressable
                  testID="player-open-seat-manage-btn"
                  accessibilityRole="button"
                  accessibilityLabel="座次管理"
                  onPress={() => {
                    triggerHaptic('selection');
                    onClose();
                    onOpenSeatManage(player.id);
                  }}
                  style={({ pressed }) => [
                    styles.seatManageBtn,
                    pressed ? styles.pressed : null,
                  ]}
                >
                  <Sliders size={12} strokeWidth={1.7} color={COLORS.ink} />
                  <Text style={styles.seatManageBtnText}>座次管理</Text>
                </Pressable>

                <Pressable
                  testID="player-record-close"
                  accessibilityRole="button"
                  accessibilityLabel="关闭玩家记录"
                  onPress={handleRequestClose}
                  style={({ pressed }) => [
                    styles.closeBtn,
                    pressed ? styles.pressed : null,
                  ]}
                >
                  <X size={18} strokeWidth={1.7} color={COLORS.ink} />
                </Pressable>
              </View>
            </View>

            {/* Quick Alive/Dead & Drunk/Poison/Mad Status Chips */}
            <View style={styles.statusRow}>
              {HEADER_STATUS_CHIPS.map((item) => {
                const isActive =
                  item.key === 'dead'
                    ? Boolean(liveStatus?.dead)
                    : Boolean(liveStatus?.conditions.includes(item.key));
                return (
                  <Pressable
                    key={item.key}
                    testID={`status-toggle-${item.key}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isActive }}
                    onPress={() => handleToggleHeaderStatus(item.key)}
                    style={({ pressed }) => [
                      styles.statusChip,
                      isActive
                        ? { backgroundColor: item.bg, borderColor: item.border }
                        : null,
                      pressed ? styles.pressed : null,
                    ]}
                  >
                    <View
                      style={[
                        styles.statusDot,
                        {
                          backgroundColor: isActive
                            ? item.color
                            : COLORS.silverMuted,
                        },
                      ]}
                    />
                    <Text
                      style={[
                        styles.statusChipText,
                        isActive ? { color: item.color } : null,
                      ]}
                    >
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Gained Ability & Custom Reminder Tag Strip */}
            {!isBlind &&
            (gainedAbilityTags.length > 0 ||
              (liveStatus?.customStatuses.length ?? 0) > 0) ? (
              <View style={styles.tagStrip}>
                {gainedAbilityTags.map((tag) => (
                  <View key={tag.key} style={styles.abilityTagChip}>
                    <Sparkles size={10} strokeWidth={1.8} color={COLORS.klein} />
                    <Text style={styles.abilityTagText}>能力·{tag.label}</Text>
                  </View>
                ))}
                {(liveStatus?.customStatuses ?? []).map((label) => (
                  <View key={label} style={styles.reminderTagChip}>
                    <Text style={styles.reminderTagText}>{label}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </View>

          {/* Expandable Phase Selector */}
          {phasePickerOpen ? (
            <View testID="player-phase-list" style={styles.phasePickerBar}>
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
                      testID={`player-phase-opt-${p.id}`}
                      onPress={() => {
                        triggerHaptic('selection');
                        setTargetPhaseId(p.id);
                        setPhasePickerOpen(false);
                      }}
                      style={[
                        styles.phaseOptChip,
                        active ? styles.phaseOptChipActive : null,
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

          {/* Dirty-Draft Discard Bar */}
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

          {/* Segmented 2-Tab Bar: 快捷能力 | 自由记录 */}
          <View style={styles.tabBar}>
            <Pressable
              testID="player-tab-abilities"
              accessibilityRole="tab"
              accessibilityState={{ selected: activeTab === 'abilities' }}
              onPress={() => {
                triggerHaptic('selection');
                setActiveSubAction(null);
                setActiveTab('abilities');
              }}
              style={[
                styles.tabBtn,
                activeTab === 'abilities' ? styles.tabBtnActive : null,
              ]}
            >
              <Text
                style={[
                  styles.tabBtnText,
                  activeTab === 'abilities' ? styles.tabBtnTextActive : null,
                ]}
              >
                快捷能力 ({suggestionReport.suggestions.length})
              </Text>
            </Pressable>

            <Pressable
              testID="player-tab-free"
              accessibilityRole="tab"
              accessibilityState={{ selected: activeTab === 'free' }}
              onPress={() => {
                triggerHaptic('selection');
                setActiveTab('free');
              }}
              style={[
                styles.tabBtn,
                activeTab === 'free' ? styles.tabBtnActive : null,
              ]}
            >
              <Text
                style={[
                  styles.tabBtnText,
                  activeTab === 'free' ? styles.tabBtnTextActive : null,
                ]}
              >
                自由记录
              </Text>
            </Pressable>
          </View>

          {/* TAB 1: 快捷能力 */}
          {activeTab === 'abilities' ? (
            <ScrollView
              style={styles.bodyScroll}
              contentContainerStyle={[
                styles.bodyContent,
                { paddingBottom: Math.max(insets.bottom, SPACING.lg) },
              ]}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              {/* Grimoire Truth & Interference Rail */}
              <View
                testID="tarot-truth-hint"
                style={[
                  styles.truthBlock,
                  hasInterference ? styles.truthBlockWarn : null,
                ]}
              >
                <Text style={styles.truthLabel}>魔典真值</Text>
                <Text style={styles.truthSummary}>
                  {isBlind
                    ? '盲视模式下已隐去真值提示'
                    : (truthHint?.summary ??
                      `${resolved.seatRoleLabel}当前无自动真值结论，可直接记入行动。`)}
                </Text>
                {!isBlind && truthHint?.detail ? (
                  <Text style={styles.truthDetail}>{truthHint.detail}</Text>
                ) : null}
                {hasInterference && truthHint ? (
                  <Text style={styles.truthWarnText}>
                    干扰提醒：{truthHint.interferenceWarnings[0]}
                  </Text>
                ) : null}
              </View>

              {hasQuickAbilities ? (
                <View style={styles.openList}>
                  {suggestionReport.suggestions.map((suggestion, index, arr) => {
                    const isPrimary = index === 0;
                    const isLast = index === arr.length - 1;
                    return (
                      <Pressable
                        key={suggestion.id}
                        testID={`quick-action-btn-${index}`}
                        accessibilityRole="button"
                        onPress={() => handleTriggerAbilitySuggestion(suggestion)}
                        style={({ pressed }) => [
                          styles.abilityRow,
                          !isLast ? styles.listRowBorder : null,
                          isPrimary ? styles.abilityRowPrimary : null,
                          pressed ? styles.pressed : null,
                        ]}
                      >
                        <View
                          style={[
                            styles.abilityRail,
                            isPrimary ? styles.abilityRailPrimary : null,
                          ]}
                        />
                        <View style={styles.listRowTexts}>
                          <Text
                            style={[
                              styles.listRowTitle,
                              isPrimary ? { color: COLORS.klein } : null,
                            ]}
                            numberOfLines={1}
                          >
                            {suggestion.label}
                          </Text>
                          {suggestion.hint ? (
                            <Text style={styles.listRowHint} numberOfLines={1}>
                              {suggestion.hint}
                            </Text>
                          ) : null}
                        </View>
                        <ChevronRight
                          size={15}
                          strokeWidth={1.6}
                          color={isPrimary ? COLORS.klein : COLORS.inkMuted}
                        />
                      </Pressable>
                    );
                  })}
                </View>
              ) : (
                <View style={styles.emptyAbilitiesBox}>
                  <Text style={styles.emptyAbilitiesText}>
                    当前角色在 {targetPhase.label} 暂无专属快捷能力提示。
                  </Text>
                  <Pressable
                    onPress={() => {
                      triggerHaptic('selection');
                      setActiveTab('free');
                    }}
                    style={styles.switchFreeBtn}
                  >
                    <Text style={styles.switchFreeBtnText}>前往「自由记录」</Text>
                  </Pressable>
                </View>
              )}

              {/* Bottom Global Switch */}
              <Pressable
                testID="player-switch-to-global-btn"
                accessibilityRole="button"
                onPress={() => {
                  triggerHaptic('selection');
                  onClose();
                  onSwitchToGlobal(targetPhase.id);
                }}
                style={({ pressed }) => [
                  styles.switchGlobalBtn,
                  pressed ? styles.pressed : null,
                ]}
              >
                <Users size={14} strokeWidth={1.7} color={COLORS.ink} />
                <Text style={styles.switchGlobalBtnText}>
                  切换为群体 / 全局记录
                </Text>
                <ArrowLeftRight size={13} strokeWidth={1.6} color={COLORS.inkMuted} />
              </Pressable>
            </ScrollView>
          ) : null}

          {/* TAB 2: 自由记录 — MAIN (Web Screenshot 5 Parity) */}
          {activeTab === 'free' && !activeSubAction ? (
            <ScrollView
              style={styles.bodyScroll}
              contentContainerStyle={[
                styles.bodyContent,
                { paddingBottom: Math.max(insets.bottom, SPACING.lg) },
              ]}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              {/* Top Multiline Input + Period Checkbox + Add Button */}
              <View style={styles.composerCard}>
                <Text style={styles.sectionHeading}>记录内容</Text>
                <TextInput
                  ref={freeInputRef}
                  testID="player-record-input"
                  value={draftText}
                  onChangeText={(text) => {
                    setShowDiscardConfirm(false);
                    setDraftText(text);
                  }}
                  placeholder={`记入 ${player.seatIndex + 1}号·${player.name} 在 ${targetPhase.label} 的行动...`}
                  placeholderTextColor={COLORS.inkMuted}
                  multiline
                  style={styles.textArea}
                />

                <View style={styles.composerActionRow}>
                  <Pressable
                    testID="player-record-period-toggle"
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
                    testID="player-record-commit"
                    accessibilityRole="button"
                    disabled={draftText.trim().length === 0}
                    onPress={handleCommitFreeDraft}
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

              {/* 2-Column 9-Action Structured Grid */}
              <View style={styles.sectionBlock}>
                <Text style={styles.sectionHeading}>结构化快捷记录（9 项）</Text>
                <View style={styles.twoColGrid}>
                  {FREE_RECORD_ACTIONS.map((item) => (
                    <Pressable
                      key={item.id}
                      testID={`player-action-${item.id}`}
                      accessibilityRole="button"
                      onPress={() => handleSelectFreeAction(item.id)}
                      style={({ pressed }) => [
                        styles.actionGridCard,
                        pressed ? styles.pressed : null,
                      ]}
                    >
                      <View style={styles.actionGridHead}>
                        {renderFreeActionIcon(item.id)}
                        <Text
                          style={styles.actionGridTitle}
                          numberOfLines={2}
                        >
                          {item.label}
                        </Text>
                      </View>
                      <Text style={styles.actionGridHint} numberOfLines={1}>
                        {item.hint}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              {/* Bottom Switch to Global/Group Button */}
              <Pressable
                testID="player-switch-to-global-btn"
                accessibilityRole="button"
                onPress={() => {
                  triggerHaptic('selection');
                  onClose();
                  onSwitchToGlobal(targetPhase.id);
                }}
                style={({ pressed }) => [
                  styles.switchGlobalBtn,
                  pressed ? styles.pressed : null,
                ]}
              >
                <Users size={14} strokeWidth={1.7} color={COLORS.ink} />
                <Text style={styles.switchGlobalBtnText}>
                  切换为群体 / 全局记录
                </Text>
                <ArrowLeftRight size={13} strokeWidth={1.6} color={COLORS.inkMuted} />
              </Pressable>
            </ScrollView>
          ) : null}

          {/* TAB 2: 自由记录 — STRUCTURED SUB-STEP */}
          {activeTab === 'free' && activeSubAction ? (
            <>
              <View style={styles.subStepBar}>
                <Pressable
                  testID="player-subaction-back"
                  onPress={() => {
                    triggerHaptic('selection');
                    setActiveSubAction(null);
                  }}
                  style={({ pressed }) => [
                    styles.subBackBtn,
                    pressed ? styles.pressed : null,
                  ]}
                >
                  <ChevronLeft size={16} strokeWidth={1.7} color={COLORS.ink} />
                  <Text style={styles.subBackText}>返回</Text>
                </Pressable>
                <Text style={styles.subStepTitle} numberOfLines={1}>
                  {FREE_RECORD_ACTIONS.find((a) => a.id === activeSubAction)
                    ?.label ?? ''}
                </Text>
              </View>

              <ScrollView
                style={styles.bodyScroll}
                contentContainerStyle={styles.bodyContent}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
              >
                {/* 1. CHOOSE */}
                {activeSubAction === 'choose' ? (
                  <View style={styles.sectionBlock}>
                    <Text style={TYPOGRAPHY.overline}>
                      选择 1 名或多名目标玩家（已选 {pickedTargetIds.length} 人）
                    </Text>
                    <View style={styles.seatGrid}>
                      {allPlayers.map((p) => {
                        const active = pickedTargetIds.includes(p.id);
                        return (
                          <Pressable
                            key={p.id}
                            testID={`sub-seat-${p.id}`}
                            onPress={() => {
                              triggerHaptic('selection');
                              setPickedTargetIds((prev) =>
                                prev.includes(p.id)
                                  ? prev.filter((id) => id !== p.id)
                                  : [...prev, p.id],
                              );
                            }}
                            style={[
                              styles.seatChip,
                              active ? styles.seatChipActive : null,
                            ]}
                          >
                            <Text style={styles.seatNum}>{p.seatIndex + 1}号</Text>
                            <Text style={styles.seatName} numberOfLines={1}>
                              {p.name}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                    <TextInput
                      value={subNote}
                      onChangeText={setSubNote}
                      placeholder="可选结果或说明（如：施加保护 / 交换座位）"
                      placeholderTextColor={COLORS.inkMuted}
                      style={styles.textInput}
                    />
                  </View>
                ) : null}

                {/* 2. LEARN */}
                {activeSubAction === 'learn' ? (
                  <View style={styles.sectionBlock}>
                    <Text style={TYPOGRAPHY.overline}>选择得知类型</Text>
                    <View style={styles.wrapChips}>
                      {(
                        [
                          { id: 'player', label: '玩家' },
                          { id: 'role', label: '角色' },
                          { id: 'number', label: '数字' },
                          { id: 'alignment', label: '阵营' },
                          { id: 'yes-no', label: '是 / 否' },
                          { id: 'custom', label: '自定义文本' },
                        ] as const
                      ).map((opt) => (
                        <Pressable
                          key={opt.id}
                          testID={`learn-kind-${opt.id}`}
                          onPress={() => {
                            triggerHaptic('selection');
                            setLearnKind(opt.id);
                          }}
                          style={[
                            styles.smallChip,
                            learnKind === opt.id ? styles.smallChipActive : null,
                          ]}
                        >
                          <Text
                            style={[
                              styles.smallChipText,
                              learnKind === opt.id
                                ? styles.smallChipTextActive
                                : null,
                            ]}
                          >
                            {opt.label}
                          </Text>
                        </Pressable>
                      ))}
                    </View>

                    {learnKind === 'player' ||
                    learnKind === 'role' ||
                    learnKind === 'alignment' ? (
                      <View style={styles.sectionBlock}>
                        <Text style={TYPOGRAPHY.overline}>
                          {learnKind === 'player'
                            ? '选择得知的玩家（可多选）'
                            : '相关玩家（可选）'}
                        </Text>
                        <View style={styles.seatGrid}>
                          {allPlayers.map((p) => {
                            const active = pickedTargetIds.includes(p.id);
                            return (
                              <Pressable
                                key={p.id}
                                onPress={() => {
                                  triggerHaptic('selection');
                                  setPickedTargetIds((prev) =>
                                    prev.includes(p.id)
                                      ? prev.filter((id) => id !== p.id)
                                      : learnKind === 'alignment'
                                        ? [p.id]
                                        : [...prev, p.id],
                                  );
                                }}
                                style={[
                                  styles.seatChip,
                                  active ? styles.seatChipActive : null,
                                ]}
                              >
                                <Text style={styles.seatNum}>
                                  {p.seatIndex + 1}号
                                </Text>
                                <Text style={styles.seatName} numberOfLines={1}>
                                  {p.name}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </View>
                      </View>
                    ) : null}

                    {learnKind === 'role' ? (
                      <View style={styles.sectionBlock}>
                        <Text style={TYPOGRAPHY.overline}>选择得知的角色</Text>
                        <View style={styles.wrapChips}>
                          {match.script.roles.slice(0, 36).map((r) => {
                            const active = pickedRoleId === r.id;
                            return (
                              <Pressable
                                key={r.id}
                                onPress={() => {
                                  triggerHaptic('selection');
                                  setPickedRoleId(r.id);
                                }}
                                style={[
                                  styles.smallChip,
                                  active ? styles.smallChipActive : null,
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
                      </View>
                    ) : null}

                    {learnKind === 'number' ? (
                      <View style={styles.sectionBlock}>
                        <View style={styles.wrapChips}>
                          {NUMBER_PRESETS.map((num) => (
                            <Pressable
                              key={num}
                              onPress={() => {
                                triggerHaptic('selection');
                                setLearnNumber(num);
                              }}
                              style={[
                                styles.smallChip,
                                learnNumber === num ? styles.smallChipActive : null,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.smallChipText,
                                  learnNumber === num
                                    ? styles.smallChipTextActive
                                    : null,
                                ]}
                              >
                                {num}
                              </Text>
                            </Pressable>
                          ))}
                        </View>
                        <TextInput
                          value={subNote}
                          onChangeText={setSubNote}
                          placeholder="单位或说明（可选，如：名邪恶玩家）"
                          placeholderTextColor={COLORS.inkMuted}
                          style={styles.textInput}
                        />
                      </View>
                    ) : null}

                    {learnKind === 'alignment' ? (
                      <View style={styles.rowGap}>
                        {(
                          [
                            { id: 'good', label: '善良阵营' },
                            { id: 'evil', label: '邪恶阵营' },
                          ] as const
                        ).map((opt) => (
                          <Pressable
                            key={opt.id}
                            onPress={() => {
                              triggerHaptic('selection');
                              setLearnAlignment(opt.id);
                            }}
                            style={[
                              styles.flexOptionBtn,
                              learnAlignment === opt.id
                                ? styles.smallChipActive
                                : null,
                            ]}
                          >
                            <Text
                              style={[
                                styles.smallChipText,
                                learnAlignment === opt.id
                                  ? styles.smallChipTextActive
                                  : null,
                              ]}
                            >
                              {opt.label}
                            </Text>
                          </Pressable>
                        ))}
                      </View>
                    ) : null}

                    {learnKind === 'yes-no' ? (
                      <View style={styles.sectionBlock}>
                        <View style={styles.rowGap}>
                          {(
                            [
                              { id: 'yes', label: '是' },
                              { id: 'no', label: '否' },
                            ] as const
                          ).map((opt) => (
                            <Pressable
                              key={opt.id}
                              onPress={() => {
                                triggerHaptic('selection');
                                setLearnYesNo(opt.id);
                              }}
                              style={[
                                styles.flexOptionBtn,
                                learnYesNo === opt.id
                                  ? styles.smallChipActive
                                  : null,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.smallChipText,
                                  learnYesNo === opt.id
                                    ? styles.smallChipTextActive
                                    : null,
                                ]}
                              >
                                {opt.label}
                              </Text>
                            </Pressable>
                          ))}
                        </View>
                        <TextInput
                          value={subNote}
                          onChangeText={setSubNote}
                          placeholder="备注（可选，如：其中有恶魔）"
                          placeholderTextColor={COLORS.inkMuted}
                          style={styles.textInput}
                        />
                      </View>
                    ) : null}

                    {learnKind === 'player' ||
                    learnKind === 'role' ||
                    learnKind === 'custom' ? (
                      <TextInput
                        value={subNote}
                        onChangeText={setSubNote}
                        placeholder={
                          learnKind === 'custom'
                            ? '输入得知的信息内容...'
                            : '补充说明（可选）'
                        }
                        placeholderTextColor={COLORS.inkMuted}
                        style={styles.textInput}
                      />
                    ) : null}
                  </View>
                ) : null}

                {/* 3. NOMINATION */}
                {activeSubAction === 'nomination' ? (
                  <View style={styles.sectionBlock}>
                    <View style={styles.wrapChips}>
                      {(
                        [
                          { id: 'nominate-votes', label: '提名玩家（记票）' },
                          { id: 'nominate-simple', label: '提名玩家（不记票）' },
                          { id: 'voted', label: '投票' },
                          { id: 'executed', label: '被处决' },
                        ] as const
                      ).map((opt) => (
                        <Pressable
                          key={opt.id}
                          onPress={() => {
                            triggerHaptic('selection');
                            setNomKind(opt.id);
                          }}
                          style={[
                            styles.smallChip,
                            nomKind === opt.id ? styles.smallChipActive : null,
                          ]}
                        >
                          <Text
                            style={[
                              styles.smallChipText,
                              nomKind === opt.id
                                ? styles.smallChipTextActive
                                : null,
                            ]}
                          >
                            {opt.label}
                          </Text>
                        </Pressable>
                      ))}
                    </View>

                    {nomKind === 'nominate-votes' ||
                    nomKind === 'nominate-simple' ? (
                      <View style={styles.sectionBlock}>
                        <Text style={TYPOGRAPHY.overline}>选择被提名者</Text>
                        <View style={styles.seatGrid}>
                          {allPlayers.map((p) => {
                            const active = pickedTargetIds[0] === p.id;
                            return (
                              <Pressable
                                key={p.id}
                                onPress={() => {
                                  triggerHaptic('selection');
                                  setPickedTargetIds([p.id]);
                                }}
                                style={[
                                  styles.seatChip,
                                  active ? styles.seatChipActive : null,
                                ]}
                              >
                                <Text style={styles.seatNum}>
                                  {p.seatIndex + 1}号
                                </Text>
                                <Text style={styles.seatName} numberOfLines={1}>
                                  {p.name}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </View>
                      </View>
                    ) : null}

                    {nomKind === 'nominate-votes' ? (
                      <View style={styles.sectionBlock}>
                        <View style={styles.rowBetween}>
                          <Text style={TYPOGRAPHY.overline}>得票数</Text>
                          <View style={styles.stepper}>
                            <Pressable
                              onPress={() => setNomVotes((v) => Math.max(0, v - 1))}
                              style={styles.stepBtn}
                            >
                              <Minus size={14} strokeWidth={1.7} color={COLORS.ink} />
                            </Pressable>
                            <Text style={styles.voteNum}>{nomVotes} 票</Text>
                            <Pressable
                              onPress={() => setNomVotes((v) => v + 1)}
                              style={styles.stepBtn}
                            >
                              <Plus size={14} strokeWidth={1.7} color={COLORS.ink} />
                            </Pressable>
                          </View>
                        </View>

                        <Pressable
                          onPress={() => setNomExecuted((prev) => !prev)}
                          style={styles.periodCheckBtn}
                        >
                          <View
                            style={[
                              styles.checkBox,
                              nomExecuted ? styles.checkBoxDanger : null,
                            ]}
                          >
                            {nomExecuted ? (
                              <Check size={12} strokeWidth={2} color="#FFFFFF" />
                            ) : null}
                          </View>
                          <Text style={styles.periodCheckLabel}>
                            处决生效（自动同步死亡标记）
                          </Text>
                        </Pressable>
                      </View>
                    ) : null}
                  </View>
                ) : null}

                {/* 4. STATUS ANOMALY */}
                {activeSubAction === 'status' ? (
                  <View style={styles.sectionBlock}>
                    <Text style={TYPOGRAPHY.overline}>
                      选择异常或恢复状态（自动同步圆桌标记）
                    </Text>
                    <View style={styles.wrapChips}>
                      {(
                        [
                          { id: 'poisoned', label: '中毒' },
                          { id: 'drunk', label: '醉酒' },
                          { id: 'mad', label: '疯狂' },
                          { id: 'protected', label: '受保护' },
                          { id: 'recover-poison', label: '不再中毒' },
                          { id: 'recover-drunk', label: '恢复清醒' },
                          { id: 'recover-mad', label: '不再疯狂' },
                          { id: 'custom', label: '自定义标签' },
                        ] as const
                      ).map((opt) => (
                        <Pressable
                          key={opt.id}
                          onPress={() => {
                            triggerHaptic('selection');
                            setStatusKind(opt.id);
                          }}
                          style={[
                            styles.smallChip,
                            statusKind === opt.id ? styles.smallChipActive : null,
                          ]}
                        >
                          <Text
                            style={[
                              styles.smallChipText,
                              statusKind === opt.id
                                ? styles.smallChipTextActive
                                : null,
                            ]}
                          >
                            {opt.label}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                    {statusKind === 'custom' || statusKind === 'mad' ? (
                      <TextInput
                        value={subNote}
                        onChangeText={setSubNote}
                        placeholder={
                          statusKind === 'mad'
                            ? '疯狂内容（可选，如：自己是占卜师）'
                            : '输入自定义状态标签（如：红鲱鱼 / 宿敌）'
                        }
                        placeholderTextColor={COLORS.inkMuted}
                        style={styles.textInput}
                      />
                    ) : null}
                  </View>
                ) : null}

                {/* 5. DEATH / NO-DEATH / REVIVE */}
                {activeSubAction === 'death' ? (
                  <View style={styles.sectionBlock}>
                    <Text style={TYPOGRAPHY.overline}>
                      选择生死变化（同步存活状态）
                    </Text>
                    <View style={styles.openList}>
                      {(
                        [
                          { id: 'night-death', label: '夜间死亡', hint: '添加死亡帷幕' },
                          { id: 'executed', label: '死于处决', hint: '添加死亡帷幕' },
                          { id: 'no-death', label: '不会死亡', hint: '保持存活' },
                          { id: 'executed-no-death', label: '被处决，但不会死亡', hint: '保持存活' },
                          { id: 'revived', label: '复活', hint: '移除死亡帷幕' },
                        ] as const
                      ).map((opt, idx, arr) => {
                        const active = deathKind === opt.id;
                        return (
                          <Pressable
                            key={opt.id}
                            onPress={() => {
                              triggerHaptic('selection');
                              setDeathKind(opt.id);
                            }}
                            style={[
                              styles.abilityRow,
                              idx < arr.length - 1 ? styles.listRowBorder : null,
                              active ? styles.abilityRowPrimary : null,
                            ]}
                          >
                            <View
                              style={[
                                styles.abilityRail,
                                active ? styles.abilityRailPrimary : null,
                              ]}
                            />
                            <View style={styles.listRowTexts}>
                              <Text
                                style={[
                                  styles.listRowTitle,
                                  active ? { color: COLORS.klein } : null,
                                ]}
                              >
                                {opt.label}
                              </Text>
                              <Text style={styles.listRowHint}>{opt.hint}</Text>
                            </View>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                ) : null}

                {/* 6. ROLE / ALIGNMENT CHANGE (with optional cognitive override) */}
                {activeSubAction === 'role-change' ? (
                  <View style={styles.sectionBlock}>
                    <View style={styles.wrapChips}>
                      {(
                        [
                          { id: 'role-only', label: '角色变化' },
                          { id: 'alignment-only', label: '阵营变化' },
                          { id: 'role-and-alignment', label: '角色和阵营都变化' },
                        ] as const
                      ).map((opt) => (
                        <Pressable
                          key={opt.id}
                          onPress={() => {
                            triggerHaptic('selection');
                            setRoleChangeMode(opt.id);
                          }}
                          style={[
                            styles.smallChip,
                            roleChangeMode === opt.id
                              ? styles.smallChipActive
                              : null,
                          ]}
                        >
                          <Text
                            style={[
                              styles.smallChipText,
                              roleChangeMode === opt.id
                                ? styles.smallChipTextActive
                                : null,
                            ]}
                          >
                            {opt.label}
                          </Text>
                        </Pressable>
                      ))}
                    </View>

                    {roleChangeMode !== 'role-only' ? (
                      <View style={styles.sectionBlock}>
                        <Text style={TYPOGRAPHY.overline}>新阵营</Text>
                        <View style={styles.wrapChips}>
                          {(
                            [
                              { id: 'good', label: '善良阵营' },
                              { id: 'evil', label: '邪恶阵营' },
                              { id: 'custom', label: '自定义阵营' },
                            ] as const
                          ).map((opt) => (
                            <Pressable
                              key={opt.id}
                              onPress={() => {
                                triggerHaptic('selection');
                                setChangeAlignment(opt.id);
                              }}
                              style={[
                                styles.smallChip,
                                changeAlignment === opt.id
                                  ? styles.smallChipActive
                                  : null,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.smallChipText,
                                  changeAlignment === opt.id
                                    ? styles.smallChipTextActive
                                    : null,
                                ]}
                              >
                                {opt.label}
                              </Text>
                            </Pressable>
                          ))}
                        </View>
                        {changeAlignment === 'custom' ? (
                          <TextInput
                            value={customAlignmentText}
                            onChangeText={setCustomAlignmentText}
                            placeholder="输入自定义阵营名（如：中立阵营）"
                            placeholderTextColor={COLORS.inkMuted}
                            style={styles.textInput}
                          />
                        ) : null}
                      </View>
                    ) : null}

                    {roleChangeMode !== 'alignment-only' ? (
                      <View style={styles.sectionBlock}>
                        <View style={styles.rowBetween}>
                          <Text style={TYPOGRAPHY.overline}>
                            选择新真实角色（同步座位）
                          </Text>
                          <Pressable
                            onPress={() =>
                              setUseAllOfficialRoles((prev) => !prev)
                            }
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
                            placeholder="搜索角色..."
                            placeholderTextColor={COLORS.inkMuted}
                            style={styles.searchInput}
                          />
                        </View>

                        <View style={styles.wrapChips}>
                          {visibleRoles.map((r) => {
                            const active = pickedRoleId === r.id;
                            return (
                              <Pressable
                                key={r.id}
                                onPress={() => {
                                  triggerHaptic('selection');
                                  setPickedRoleId(r.id);
                                  if (isCognitiveOverrideRole(r)) {
                                    setUsePerceivedOverride(true);
                                  }
                                }}
                                style={[
                                  styles.smallChip,
                                  active ? styles.smallChipActive : null,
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

                        {/* Cognitive Override: "以为自己是…" */}
                        {pickedRoleId ? (
                          <View style={styles.overrideBox}>
                            <Pressable
                              testID="role-change-override-toggle"
                              onPress={() =>
                                setUsePerceivedOverride((prev) => !prev)
                              }
                              style={styles.periodCheckBtn}
                            >
                              <View
                                style={[
                                  styles.checkBox,
                                  usePerceivedOverride
                                    ? styles.checkBoxActive
                                    : null,
                                ]}
                              >
                                {usePerceivedOverride ? (
                                  <Check
                                    size={12}
                                    strokeWidth={2}
                                    color="#FFFFFF"
                                  />
                                ) : null}
                              </View>
                              <Text style={styles.periodCheckLabel}>
                                顺手选择「以为自己是…」（
                                {roleSuggestsCognitiveOverride
                                  ? '推荐：酒鬼/疯子/提线木偶'
                                  : '可选认知覆盖'}
                                ）
                              </Text>
                            </Pressable>

                            {usePerceivedOverride ? (
                              <View style={styles.wrapChips}>
                                {match.script.roles
                                  .filter((r) => r.id !== pickedRoleId)
                                  .slice(0, 28)
                                  .map((r) => {
                                    const active = pickedOverrideRoleId === r.id;
                                    return (
                                      <Pressable
                                        key={r.id}
                                        onPress={() => {
                                          triggerHaptic('selection');
                                          setPickedOverrideRoleId(
                                            active ? null : r.id,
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
                                            { color: getFactionColor(r.faction) },
                                          ]}
                                        >
                                          {localizeRoleName(r, 'zh-CN')}
                                        </Text>
                                      </Pressable>
                                    );
                                  })}
                              </View>
                            ) : null}
                          </View>
                        ) : null}
                      </View>
                    ) : null}
                  </View>
                ) : null}

                {/* 7. CLAIM ROLE */}
                {activeSubAction === 'claim-role' ? (
                  <View style={styles.sectionBlock}>
                    <View style={styles.rowBetween}>
                      <Text style={TYPOGRAPHY.overline}>选择声称的角色</Text>
                      <Pressable
                        onPress={() => setUseAllOfficialRoles((prev) => !prev)}
                      >
                        <Text style={styles.inlineLinkText}>
                          {useAllOfficialRoles ? '仅本剧本' : '全部官方角色'}
                        </Text>
                      </Pressable>
                    </View>
                    <View style={styles.searchBox}>
                      <Search size={14} strokeWidth={1.6} color={COLORS.inkMuted} />
                      <TextInput
                        value={roleQuery}
                        onChangeText={setRoleQuery}
                        placeholder="搜索角色..."
                        placeholderTextColor={COLORS.inkMuted}
                        style={styles.searchInput}
                      />
                    </View>
                    <View style={styles.wrapChips}>
                      {visibleRoles.map((r) => {
                        const active = pickedRoleId === r.id;
                        return (
                          <Pressable
                            key={r.id}
                            onPress={() => {
                              triggerHaptic('selection');
                              setPickedRoleId(r.id);
                            }}
                            style={[
                              styles.smallChip,
                              active ? styles.smallChipActive : null,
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
                  </View>
                ) : null}

                {/* 8. GAIN / LOSE ABILITY */}
                {activeSubAction === 'ability-change' ? (
                  <View style={styles.sectionBlock}>
                    <Text style={TYPOGRAPHY.overline}>选择能力变化方式</Text>
                    <View style={styles.wrapChips}>
                      {(
                        [
                          { id: 'gain-role', label: '获得某角色能力' },
                          { id: 'gain-custom', label: '获得自定义能力' },
                          { id: 'lose-role', label: '失去某角色能力' },
                          { id: 'lose-all', label: '失去所有额外能力' },
                          { id: 'lose-own', label: '失去自身能力' },
                          { id: 'restore-own', label: '恢复自身能力' },
                        ] as const
                      ).map((opt) => (
                        <Pressable
                          key={opt.id}
                          onPress={() => {
                            triggerHaptic('selection');
                            setAbilityMode(opt.id);
                          }}
                          style={[
                            styles.smallChip,
                            abilityMode === opt.id
                              ? styles.smallChipActive
                              : null,
                          ]}
                        >
                          <Text
                            style={[
                              styles.smallChipText,
                              abilityMode === opt.id
                                ? styles.smallChipTextActive
                                : null,
                            ]}
                          >
                            {opt.label}
                          </Text>
                        </Pressable>
                      ))}
                    </View>

                    {abilityMode === 'gain-role' ||
                    abilityMode === 'lose-role' ? (
                      <View style={styles.sectionBlock}>
                        <Text style={TYPOGRAPHY.overline}>选择角色能力</Text>
                        <View style={styles.wrapChips}>
                          {match.script.roles.slice(0, 36).map((r) => {
                            const active = pickedRoleId === r.id;
                            return (
                              <Pressable
                                key={r.id}
                                onPress={() => {
                                  triggerHaptic('selection');
                                  setPickedRoleId(r.id);
                                }}
                                style={[
                                  styles.smallChip,
                                  active ? styles.smallChipActive : null,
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
                      </View>
                    ) : null}

                    {abilityMode === 'gain-custom' ||
                    abilityMode === 'lose-custom' ? (
                      <TextInput
                        value={subNote}
                        onChangeText={setSubNote}
                        placeholder="输入自定义能力描述（如：每夜查验一名玩家）"
                        placeholderTextColor={COLORS.inkMuted}
                        style={styles.textInput}
                      />
                    ) : null}
                  </View>
                ) : null}
              </ScrollView>

              <View
                style={[
                  styles.footer,
                  { paddingBottom: Math.max(insets.bottom, SPACING.md) },
                ]}
              >
                <WaxSealButton
                  testID="player-subaction-commit"
                  label="确认写入日志"
                  variant={
                    activeSubAction === 'death' &&
                    (deathKind === 'night-death' || deathKind === 'executed')
                      ? 'danger'
                      : 'klein'
                  }
                  fullWidth
                  disabled={!canCommitSubAction}
                  onPress={handleCommitSubAction}
                />
              </View>
            </>
          ) : null}
        </View>
      </View>

      {/* Inline AbilityActionSheet fallback when onLaunchAbilityAction is omitted */}
      <AbilityActionSheet
        visible={Boolean(inlineAbility)}
        match={match}
        phase={targetPhase}
        actor={player}
        role={inlineAbility?.role ?? null}
        suggestion={inlineAbility?.suggestion ?? null}
        allPlayers={allPlayers}
        liveStatusSync={liveStatusSync}
        truthHint={truthHint}
        onClose={() => setInlineAbility(null)}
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
  headerBlock: {
    paddingHorizontal: SPACING.md,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
    gap: SPACING.sm,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  headerInfo: {
    flex: 1,
    gap: 3,
    minWidth: 0,
  },
  headerNameLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  seatTitle: {
    fontFamily: FONTS.display,
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.ink,
  },
  headerMetaLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    flexWrap: 'wrap',
  },
  seatRoleLabel: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
  },
  phasePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    minHeight: 22,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.kleinHairline,
    backgroundColor: COLORS.kleinTint,
  },
  phasePillText: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontWeight: '600',
    color: COLORS.klein,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  seatManageBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 34,
    paddingHorizontal: SPACING.sm,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
  },
  seatManageBtnText: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.ink,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: RADII.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  statusChip: {
    flex: 1,
    minHeight: 32,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusChipText: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  tagStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
  },
  abilityTagChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.kleinHairline,
    backgroundColor: COLORS.kleinTint,
  },
  abilityTagText: {
    fontFamily: FONTS.body,
    fontSize: 10,
    fontWeight: '600',
    color: COLORS.klein,
  },
  reminderTagChip: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.elevated,
  },
  reminderTagText: {
    fontFamily: FONTS.body,
    fontSize: 10,
    fontWeight: '500',
    color: COLORS.inkSecondary,
  },
  phasePickerBar: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    backgroundColor: COLORS.canvas,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  chipRow: {
    gap: SPACING.sm,
  },
  phaseOptChip: {
    minHeight: 30,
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
  tabBar: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
  },
  tabBtn: {
    flex: 1,
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  tabBtnActive: {
    borderBottomColor: COLORS.klein,
    backgroundColor: COLORS.surface,
  },
  tabBtnText: {
    fontFamily: FONTS.body,
    fontSize: 13,
    fontWeight: '500',
    color: COLORS.inkSecondary,
  },
  tabBtnTextActive: {
    color: COLORS.klein,
    fontWeight: '700',
  },
  bodyScroll: {
    flexShrink: 1,
  },
  bodyContent: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    gap: SPACING.md,
  },
  truthBlock: {
    paddingLeft: SPACING.md,
    paddingVertical: SPACING.xs,
    borderLeftWidth: 2.5,
    borderLeftColor: COLORS.klein,
    gap: 3,
  },
  truthBlockWarn: {
    borderLeftColor: COLORS.crimson,
  },
  truthLabel: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.klein,
  },
  truthSummary: {
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 20,
    color: COLORS.ink,
  },
  truthDetail: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.inkSecondary,
  },
  truthWarnText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.crimson,
  },
  openList: {
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
    overflow: 'hidden',
  },
  abilityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    minHeight: 48,
    paddingRight: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  abilityRowPrimary: {
    backgroundColor: COLORS.kleinTint,
  },
  listRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  abilityRail: {
    width: 3,
    alignSelf: 'stretch',
    backgroundColor: 'transparent',
  },
  abilityRailPrimary: {
    backgroundColor: COLORS.klein,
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
  emptyAbilitiesBox: {
    padding: SPACING.md,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
    alignItems: 'center',
    gap: SPACING.sm,
  },
  emptyAbilitiesText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.inkSecondary,
  },
  switchFreeBtn: {
    minHeight: 36,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.klein,
    backgroundColor: COLORS.kleinTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  switchFreeBtnText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.klein,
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
    color: COLORS.ink,
  },
  textArea: {
    minHeight: 70,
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
  checkBoxDanger: {
    backgroundColor: COLORS.crimson,
    borderColor: COLORS.crimson,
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
  twoColGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: SPACING.sm,
  },
  actionGridCard: {
    width: '48.5%',
    minHeight: 58,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
    justifyContent: 'space-between',
    gap: 4,
  },
  actionGridHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  actionGridTitle: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.ink,
  },
  actionGridHint: {
    fontFamily: FONTS.body,
    fontSize: 10,
    color: COLORS.inkMuted,
  },
  switchGlobalBtn: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.lineStrong,
    backgroundColor: COLORS.elevated,
  },
  switchGlobalBtnText: {
    fontFamily: FONTS.body,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.ink,
  },
  subStepBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
  },
  subBackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    minHeight: 34,
    paddingRight: SPACING.sm,
  },
  subBackText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.ink,
  },
  subStepTitle: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.ink,
  },
  seatGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  seatChip: {
    width: '31%',
    minHeight: 44,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
    justifyContent: 'center',
  },
  seatChipActive: {
    borderColor: COLORS.klein,
    backgroundColor: COLORS.kleinTint,
  },
  seatNum: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  seatName: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.ink,
  },
  wrapChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  smallChip: {
    minHeight: 34,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
    alignItems: 'center',
    justifyContent: 'center',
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
  rowGap: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  flexOptionBtn: {
    flex: 1,
    minHeight: 40,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  inlineLinkText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.klein,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  stepBtn: {
    width: 38,
    height: 38,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
    alignItems: 'center',
    justifyContent: 'center',
  },
  voteNum: {
    fontFamily: FONTS.mono,
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.ink,
    minWidth: 48,
    textAlign: 'center',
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
  expandAllBtn: {
    minHeight: 38,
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
  overrideBox: {
    padding: SPACING.sm,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.kleinHairline,
    backgroundColor: COLORS.kleinTint,
    gap: SPACING.sm,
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
