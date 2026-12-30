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
import { Check, Minus, Plus, ScrollText, Search, X } from 'lucide-react-native';
import { customStatusKey } from '@/lib/playerStatusSync';
import {
  composeAnnounceWinnerSnippet,
  localizeRoleName,
  playerMentionToken,
  setMatchOutcome,
  type EffectivePlayer,
  type GameEvent,
  type Match,
  type Phase,
  type PlayerStatusSyncResult,
  type StatusPatch,
} from '../core/sharedEngine';
import { triggerHaptic } from '../motion/haptics';
import { WaxSealButton } from './TarotPrimitives';
import {
  COLORS,
  FONTS,
  RADII,
  SPACING,
  TYPOGRAPHY,
  getFactionColor,
} from '../theme/gothicTarot';

export interface QuickLogModalProps {
  visible: boolean;
  match: Match;
  phase: Phase;
  allPlayers: readonly EffectivePlayer[];
  liveStatusSync: PlayerStatusSyncResult;
  onClose: () => void;
  onCommitEvent: (event: GameEvent, nextMatchOverride?: Match) => void;
}

type QuickLogTabId = 'custom' | 'whisper' | 'deaths' | 'vote' | 'outcome';

const GHOST_VOTE_SPENT_LABEL = '已用幽灵票';
const INITIAL_ROLE_LIMIT = 36;
const HIT_SLOP_SM = { top: 4, bottom: 4, left: 4, right: 4 } as const;

const TABS: readonly { id: QuickLogTabId; label: string }[] = [
  { id: 'custom', label: '自定义' },
  { id: 'whisper', label: '私聊' },
  { id: 'deaths', label: '昨夜死活' },
  { id: 'vote', label: '今日投票' },
  { id: 'outcome', label: '宣布胜负' },
];

export function QuickLogModal(props: QuickLogModalProps) {
  const requestCloseRef = useRef<() => void>(props.onClose);
  useEffect(() => {
    if (!props.visible) {
      requestCloseRef.current = props.onClose;
    }
  }, [props.onClose, props.visible]);

  if (!props.visible) return null;
  return (
    <Modal
      visible={props.visible}
      transparent
      statusBarTranslucent
      animationType="fade"
      onRequestClose={() => requestCloseRef.current()}
    >
      <QuickLogModalBody {...props} requestCloseRef={requestCloseRef} />
    </Modal>
  );
}

function QuickLogModalBody({
  match,
  phase,
  allPlayers,
  liveStatusSync,
  onClose,
  onCommitEvent,
  requestCloseRef,
}: QuickLogModalProps & {
  requestCloseRef: React.MutableRefObject<() => void>;
}) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  const [tab, setTab] = useState<QuickLogTabId>('custom');
  // Custom
  const [customText, setCustomText] = useState<string>('');
  const [roleQuery, setRoleQuery] = useState<string>('');
  const [showAllRoles, setShowAllRoles] = useState<boolean>(false);
  // Whisper
  const [whisperSeats, setWhisperSeats] = useState<string[]>([]);
  const [whisperNote, setWhisperNote] = useState<string>('');
  // Night deaths
  const [deathSeats, setDeathSeats] = useState<string[]>([]);
  const [syncDeathsToTable, setSyncDeathsToTable] = useState<boolean>(true);
  // Vote
  const [nominatorId, setNominatorId] = useState<string | null>(null);
  const [nomineeId, setNomineeId] = useState<string | null>(null);
  const [voteCount, setVoteCount] = useState<number>(() =>
    Math.max(1, Math.ceil(allPlayers.length / 2)),
  );
  const [voteExecuted, setVoteExecuted] = useState<boolean>(true);
  const [selectedGhostVoterIds, setSelectedGhostVoterIds] = useState<string[]>(
    [],
  );
  // Outcome
  const [winnerKind, setWinnerKind] = useState<'good' | 'evil' | 'draw'>('good');
  const [outcomeNote, setOutcomeNote] = useState<string>('');
  const [showDiscardConfirm, setShowDiscardConfirm] = useState<boolean>(false);
  const submittingRef = useRef<boolean>(false);

  const isDirty =
    customText.trim().length > 0 ||
    whisperNote.trim().length > 0 ||
    outcomeNote.trim().length > 0;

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
  const sheetMaxHeight = Math.min(windowHeight * 0.72, 560) + insets.bottom;
  const contentInnerWidth = Math.max(280, sheetMaxWidth - SPACING.lg * 2);
  const seatChipWidth = Math.floor((contentInnerWidth - SPACING.sm * 2) / 3);

  const filteredRoles = useMemo(() => {
    const q = roleQuery.trim().toLowerCase();
    if (!q) return match.script.roles;
    return match.script.roles.filter((r) => {
      const zh = localizeRoleName(r, 'zh-CN').toLowerCase();
      return (
        zh.includes(q) ||
        r.name.toLowerCase().includes(q) ||
        r.id.toLowerCase().includes(q)
      );
    });
  }, [match.script.roles, roleQuery]);

  const isSearchingRoles = roleQuery.trim().length > 0;
  const visibleRoles =
    isSearchingRoles || showAllRoles
      ? filteredRoles
      : filteredRoles.slice(0, INITIAL_ROLE_LIMIT);
  const hiddenRoleCount = filteredRoles.length - visibleRoles.length;

  const deadPlayers = useMemo(
    () =>
      allPlayers.filter((p) => Boolean(liveStatusSync.byPlayerId.get(p.id)?.dead)),
    [allPlayers, liveStatusSync],
  );

  const spentGhostVoterIds = useMemo(() => {
    const spent = new Set<string>();
    for (const p of deadPlayers) {
      const live = liveStatusSync.byPlayerId.get(p.id);
      if (live?.customStatuses.includes(GHOST_VOTE_SPENT_LABEL)) {
        spent.add(p.id);
      }
    }
    for (const ev of match.events) {
      const raw = ev.payload?.ghostVoterIds;
      if (Array.isArray(raw)) {
        for (const id of raw) {
          if (typeof id === 'string') spent.add(id);
        }
      }
    }
    return spent;
  }, [deadPlayers, liveStatusSync, match.events]);

  const availableGhostCount = useMemo(
    () => deadPlayers.filter((p) => !spentGhostVoterIds.has(p.id)).length,
    [deadPlayers, spentGhostVoterIds],
  );

  const toggleSeatInList = (
    list: readonly string[],
    id: string,
    setter: (next: string[]) => void,
  ) => {
    triggerHaptic('selection');
    if (list.includes(id)) {
      setter(list.filter((item) => item !== id));
    } else {
      setter([...list, id]);
    }
  };

  const handleSelectNominator = (playerId: string) => {
    triggerHaptic('selection');
    setNominatorId(playerId);
    if (nomineeId === playerId) {
      setNomineeId(null);
    }
  };

  const handleToggleGhostVoter = (playerId: string) => {
    if (spentGhostVoterIds.has(playerId)) return;
    triggerHaptic('selection');
    setSelectedGhostVoterIds((prev) =>
      prev.includes(playerId)
        ? prev.filter((id) => id !== playerId)
        : [...prev, playerId],
    );
  };

  const makeEventId = (tag: string) =>
    `ev-${tag}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

  const handleCommit = () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    let committed = false;
    try {
      const at = new Date().toISOString();

      if (tab === 'custom') {
        const clean = customText.trim();
        if (!clean) return;
        onCommitEvent({
          id: makeEventId('custom'),
          typeId: 'custom',
          phaseId: phase.id,
          at,
          payload: {},
          text: clean,
        });
        committed = true;
        onClose();
        return;
      }

      if (tab === 'whisper') {
        if (whisperSeats.length < 2) return;
        const tokens = whisperSeats
          .map((id) => playerMentionToken(id))
          .join(' 与 ');
        const detail = whisperNote.trim();
        const text = detail
          ? `${tokens} 私聊：${detail.replace(/[。.]$/, '')}。`
          : `${tokens} 进行了私聊交流。`;
        onCommitEvent({
          id: makeEventId('whisper'),
          typeId: 'custom',
          phaseId: phase.id,
          at,
          actorPlayerIds: whisperSeats,
          payload: { quickLogTab: 'whisper' },
          text,
        });
        committed = true;
        onClose();
        return;
      }

      if (tab === 'deaths') {
        const eventId = makeEventId('deaths');
        if (deathSeats.length === 0) {
          onCommitEvent({
            id: eventId,
            typeId: 'custom',
            phaseId: phase.id,
            at,
            payload: { quickLogTab: 'deaths', peacefulNight: true },
            text: '说书人宣布：昨夜为平安夜，无人死亡。',
          });
          committed = true;
          onClose();
          return;
        }
        const tokens = deathSeats.map((id) => playerMentionToken(id)).join('、');
        const statusApply: StatusPatch[] = syncDeathsToTable
          ? deathSeats.map((pid) => ({
              playerId: pid,
              statusId: 'dead',
              op: 'add',
              sourceEventId: eventId,
            }))
          : [];
        onCommitEvent({
          id: eventId,
          typeId: 'custom',
          phaseId: phase.id,
          at,
          targetPlayerIds: deathSeats,
          ...(statusApply.length > 0 ? { statusApply } : {}),
          payload: { quickLogTab: 'deaths' },
          text: `说书人宣布：昨夜 ${tokens} 死亡了。`,
        });
        committed = true;
        onClose();
        return;
      }

      if (tab === 'vote') {
        if (!nominatorId || !nomineeId || nominatorId === nomineeId) return;
        const eventId = makeEventId('vote');
        const a = playerMentionToken(nominatorId);
        const b = playerMentionToken(nomineeId);
        const ghostTokens = selectedGhostVoterIds.map((id) =>
          playerMentionToken(id),
        );
        const ghostSuffix =
          ghostTokens.length > 0
            ? `（${ghostTokens.join('、')} 使用了幽灵票）`
            : '';
        const text = voteExecuted
          ? `${a} 提名了 ${b}，获得 ${voteCount} 票${ghostSuffix}，${b} 被处决死亡。`
          : `${a} 提名了 ${b}，获得 ${voteCount} 票${ghostSuffix}，未能处决。`;
        const statusApply: StatusPatch[] = [];
        if (voteExecuted) {
          statusApply.push({
            playerId: nomineeId,
            statusId: 'dead',
            op: 'add',
            sourceEventId: eventId,
          });
        }
        for (const ghostId of selectedGhostVoterIds) {
          statusApply.push({
            playerId: ghostId,
            statusId: customStatusKey(GHOST_VOTE_SPENT_LABEL),
            op: 'add',
            sourceEventId: eventId,
          });
        }
        onCommitEvent({
          id: eventId,
          typeId: voteExecuted ? 'nominate-execute' : 'custom',
          phaseId: phase.id,
          at,
          actorPlayerIds: [nominatorId],
          targetPlayerIds: [nomineeId],
          ...(statusApply.length > 0 ? { statusApply } : {}),
          payload: {
            quickLogTab: 'vote',
            votes: voteCount,
            executed: voteExecuted,
            ...(selectedGhostVoterIds.length > 0
              ? { ghostVoterIds: selectedGhostVoterIds }
              : {}),
          },
          text,
        });
        committed = true;
        onClose();
        return;
      }

      if (tab === 'outcome') {
        const optionId =
          winnerKind === 'good'
            ? 'good-wins'
            : winnerKind === 'evil'
              ? 'evil-wins'
              : 'draw';
        const base = composeAnnounceWinnerSnippet({ optionId }, 'zh-CN');
        const noteClean = outcomeNote.trim();
        const text = noteClean
          ? `说书人宣布：${base}（${noteClean}）。`
          : `说书人宣布：${base}。`;
        const outcomeWinner: NonNullable<Match['outcome']>['winner'] =
          winnerKind === 'draw' ? 'other' : winnerKind;
        const resolvedNote =
          noteClean || (winnerKind === 'draw' ? '平局' : undefined);
        const nextMatch = setMatchOutcome(
          match,
          {
            winner: outcomeWinner,
            ...(resolvedNote ? { note: resolvedNote } : {}),
          },
          'manual',
        );
        onCommitEvent(
          {
            id: makeEventId('outcome'),
            typeId: 'custom',
            phaseId: phase.id,
            at,
            payload: { quickLogTab: 'outcome', winner: winnerKind },
            text,
          },
          nextMatch,
        );
        committed = true;
        onClose();
      }
    } finally {
      if (!committed) {
        submittingRef.current = false;
      }
    }
  };

  const canCommit = (() => {
    switch (tab) {
      case 'custom':
        return customText.trim().length > 0;
      case 'whisper':
        return whisperSeats.length >= 2;
      case 'deaths':
        return true;
      case 'vote':
        return Boolean(nominatorId && nomineeId && nominatorId !== nomineeId);
      case 'outcome':
        return true;
    }
  })();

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
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <ScrollText size={16} strokeWidth={1.6} color={COLORS.silver} />
              <Text style={styles.headerTitle}>记一笔 · {phase.label}</Text>
            </View>
            <Pressable
              testID="quick-log-close"
              accessibilityRole="button"
              accessibilityLabel="关闭快速记录"
              onPress={handleRequestClose}
              style={({ pressed }) => [
                styles.closeBtn,
                pressed ? styles.pressed : null,
              ]}
            >
              <X size={18} strokeWidth={1.6} color={COLORS.silver} />
            </Pressable>
          </View>

          {showDiscardConfirm && isDirty ? (
            <View testID="modal-discard-confirm" style={styles.discardBar}>
              <Text style={styles.discardBarText}>
                有未写入的日志文本，确定放弃并关闭？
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

          {/* 5 Clean Underline Tabs */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.tabRow}
            style={styles.tabScroll}
          >
            {TABS.map((item) => {
              const active = tab === item.id;
              return (
                <Pressable
                  key={item.id}
                  testID={`quick-log-tab-${item.id}`}
                  onPress={() => {
                    triggerHaptic('selection');
                    setTab(item.id);
                  }}
                  style={({ pressed }) => [
                    styles.tabItem,
                    active ? styles.tabItemActive : null,
                    pressed ? styles.pressed : null,
                  ]}
                >
                  <Text
                    style={[
                      styles.tabItemText,
                      active ? styles.tabItemTextActive : null,
                    ]}
                  >
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <ScrollView
            style={styles.bodyScroll}
            contentContainerStyle={styles.bodyContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {tab === 'custom' ? (
              <View style={styles.sectionBlock}>
                <Text style={TYPOGRAPHY.overline}>日志内容</Text>
                <TextInput
                  testID="quick-log-custom-input"
                  value={customText}
                  onChangeText={(text) => {
                    setShowDiscardConfirm(false);
                    setCustomText(text);
                  }}
                  placeholder={`记入 ${phase.label} 事件，可点击下方芯片快速插入 @玩家 或 @角色`}
                  placeholderTextColor={COLORS.inkMuted}
                  multiline
                  style={styles.textArea}
                />

                <Text style={TYPOGRAPHY.overline}>快捷插入 @玩家</Text>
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
                        setCustomText((prev) =>
                          prev
                            ? `${prev}${prev.endsWith(' ') ? '' : ' '}${playerMentionToken(p.id)} `
                            : `${playerMentionToken(p.id)} `,
                        );
                      }}
                      style={({ pressed }) => [
                        styles.insertChip,
                        pressed ? styles.pressed : null,
                      ]}
                    >
                      <Text style={styles.insertChipText}>
                        {p.seatIndex + 1}号·{p.name}
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>

                <Text style={TYPOGRAPHY.overline}>快捷插入 @角色</Text>
                <View style={styles.searchBox}>
                  <Search size={14} strokeWidth={1.6} color={COLORS.inkMuted} />
                  <TextInput
                    testID="quick-log-role-search"
                    value={roleQuery}
                    onChangeText={setRoleQuery}
                    placeholder="搜索本局全部角色..."
                    placeholderTextColor={COLORS.inkMuted}
                    style={styles.searchInput}
                  />
                  {roleQuery ? (
                    <Pressable
                      hitSlop={HIT_SLOP_SM}
                      onPress={() => {
                        triggerHaptic('selection');
                        setRoleQuery('');
                      }}
                      style={styles.clearSearchBtn}
                    >
                      <X size={14} strokeWidth={1.6} color={COLORS.inkMuted} />
                    </Pressable>
                  ) : null}
                </View>

                <View style={styles.roleWrapGrid}>
                  {visibleRoles.map((r) => (
                    <Pressable
                      key={r.id}
                      testID={`quick-insert-role-${r.id}`}
                      hitSlop={HIT_SLOP_SM}
                      onPress={() => {
                        triggerHaptic('selection');
                        setCustomText((prev) =>
                          prev
                            ? `${prev}${prev.endsWith(' ') ? '' : ' '}@${r.id} `
                            : `@${r.id} `,
                        );
                      }}
                      style={({ pressed }) => [
                        styles.insertChip,
                        pressed ? styles.pressed : null,
                      ]}
                    >
                      <Text
                        style={[
                          styles.insertChipText,
                          { color: getFactionColor(r.faction) },
                        ]}
                      >
                        {localizeRoleName(r, 'zh-CN')}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                {hiddenRoleCount > 0 ? (
                  <Pressable
                    testID="quick-log-role-expand-all"
                    onPress={() => {
                      triggerHaptic('selection');
                      setShowAllRoles(true);
                    }}
                    style={({ pressed }) => [
                      styles.expandAllBtn,
                      pressed ? styles.pressed : null,
                    ]}
                  >
                    <Text style={styles.expandAllBtnText}>
                      显示全部 {filteredRoles.length} 个角色
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            ) : tab === 'whisper' ? (
              <View style={styles.sectionBlock}>
                <Text style={[TYPOGRAPHY.overline, styles.tabularText]}>
                  选择私聊双方（已选 {whisperSeats.length} 人，至少 2 人）
                </Text>
                <View style={styles.seatGrid}>
                  {allPlayers.map((p) => {
                    const picked = whisperSeats.includes(p.id);
                    return (
                      <Pressable
                        key={p.id}
                        testID={`whisper-seat-${p.id}`}
                        onPress={() =>
                          toggleSeatInList(whisperSeats, p.id, setWhisperSeats)
                        }
                        style={({ pressed }) => [
                          styles.seatChip,
                          { width: seatChipWidth },
                          picked ? styles.seatChipActive : null,
                          pressed ? styles.pressed : null,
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

                <Text style={TYPOGRAPHY.overline}>私聊摘要（可选）</Text>
                <TextInput
                  testID="whisper-note-input"
                  value={whisperNote}
                  onChangeText={(text) => {
                    setShowDiscardConfirm(false);
                    setWhisperNote(text);
                  }}
                  placeholder="例如：互换首夜信息并排除了 3 号嫌疑"
                  placeholderTextColor={COLORS.inkMuted}
                  style={styles.textInput}
                />
              </View>
            ) : tab === 'deaths' ? (
              <View style={styles.sectionBlock}>
                <View style={styles.rowBetween}>
                  <Text style={TYPOGRAPHY.overline}>
                    点选昨夜死亡玩家（不选即记为平安夜）
                  </Text>
                  {deathSeats.length > 0 ? (
                    <Pressable
                      hitSlop={HIT_SLOP_SM}
                      onPress={() => {
                        triggerHaptic('selection');
                        setDeathSeats([]);
                      }}
                      style={({ pressed }) => [
                        styles.inlineTextBtn,
                        pressed ? styles.pressed : null,
                      ]}
                    >
                      <Text style={styles.clearLink}>改为平安夜</Text>
                    </Pressable>
                  ) : null}
                </View>

                <View style={styles.seatGrid}>
                  {allPlayers.map((p) => {
                    const picked = deathSeats.includes(p.id);
                    const alreadyDead = Boolean(
                      liveStatusSync.byPlayerId.get(p.id)?.dead,
                    );
                    return (
                      <Pressable
                        key={p.id}
                        testID={`deaths-seat-${p.id}`}
                        onPress={() =>
                          toggleSeatInList(deathSeats, p.id, setDeathSeats)
                        }
                        style={({ pressed }) => [
                          styles.seatChip,
                          { width: seatChipWidth },
                          picked ? styles.seatChipDangerActive : null,
                          alreadyDead ? styles.seatChipDead : null,
                          pressed ? styles.pressed : null,
                        ]}
                      >
                        <Text style={styles.seatNum}>
                          {p.seatIndex + 1}号{alreadyDead ? '·亡' : ''}
                        </Text>
                        <Text style={styles.seatName} numberOfLines={1}>
                          {p.name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                {deathSeats.length > 0 ? (
                  <Pressable
                    onPress={() => {
                      triggerHaptic('selection');
                      setSyncDeathsToTable((prev) => !prev);
                    }}
                    style={({ pressed }) => [
                      styles.toggleRow,
                      syncDeathsToTable ? styles.toggleRowActive : null,
                      pressed ? styles.pressed : null,
                    ]}
                  >
                    <View
                      style={[
                        styles.checkBox,
                        syncDeathsToTable ? styles.checkBoxDangerActive : null,
                      ]}
                    >
                      {syncDeathsToTable ? (
                        <Check size={12} strokeWidth={1.6} color="#FFFFFF" />
                      ) : null}
                    </View>
                    <Text style={styles.toggleText}>
                      同步为所选座位添加死亡标记
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            ) : tab === 'vote' ? (
              <View style={styles.sectionBlock}>
                <Text style={TYPOGRAPHY.overline}>提名者</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={styles.chipRow}
                >
                  {allPlayers.map((p) => {
                    const active = nominatorId === p.id;
                    return (
                      <Pressable
                        key={p.id}
                        testID={`vote-nominator-${p.id}`}
                        hitSlop={HIT_SLOP_SM}
                        onPress={() => handleSelectNominator(p.id)}
                        style={({ pressed }) => [
                          styles.insertChip,
                          active ? styles.insertChipActive : null,
                          pressed ? styles.pressed : null,
                        ]}
                      >
                        <Text
                          style={[
                            styles.insertChipText,
                            active ? styles.insertChipTextActive : null,
                          ]}
                        >
                          {p.seatIndex + 1}号·{p.name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                <View style={styles.rowBetween}>
                  <Text style={TYPOGRAPHY.overline}>被提名者</Text>
                  {nominatorId ? (
                    <Text style={styles.selfNomHint}>
                      不可提名自己，已禁用本人座位
                    </Text>
                  ) : null}
                </View>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={styles.chipRow}
                >
                  {allPlayers.map((p) => {
                    const isSelf = nominatorId === p.id;
                    const active = !isSelf && nomineeId === p.id;
                    return (
                      <Pressable
                        key={p.id}
                        testID={`vote-nominee-${p.id}`}
                        disabled={isSelf}
                        accessibilityState={{ disabled: isSelf, selected: active }}
                        hitSlop={HIT_SLOP_SM}
                        onPress={() => {
                          if (isSelf) return;
                          triggerHaptic('selection');
                          setNomineeId(p.id);
                        }}
                        style={({ pressed }) => [
                          styles.insertChip,
                          active ? styles.insertChipActive : null,
                          isSelf ? styles.insertChipDisabled : null,
                          pressed && !isSelf ? styles.pressed : null,
                        ]}
                      >
                        <Text
                          style={[
                            styles.insertChipText,
                            active ? styles.insertChipTextActive : null,
                            isSelf ? styles.insertChipTextDisabled : null,
                          ]}
                        >
                          {p.seatIndex + 1}号·{p.name}
                          {isSelf ? '（本人）' : ''}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                <View style={styles.voteControlRow}>
                  <Text style={TYPOGRAPHY.overline}>得票数</Text>
                  <View style={styles.stepper}>
                    <Pressable
                      testID="vote-count-dec"
                      onPress={() => {
                        triggerHaptic('selection');
                        setVoteCount((v) => Math.max(0, v - 1));
                      }}
                      style={({ pressed }) => [
                        styles.stepBtn,
                        pressed ? styles.pressed : null,
                      ]}
                    >
                      <Minus
                        size={14}
                        strokeWidth={1.6}
                        color={COLORS.silverBright}
                      />
                    </Pressable>
                    <Text style={styles.voteNum}>{voteCount} 票</Text>
                    <Pressable
                      testID="vote-count-inc"
                      onPress={() => {
                        triggerHaptic('selection');
                        setVoteCount((v) => v + 1);
                      }}
                      style={({ pressed }) => [
                        styles.stepBtn,
                        pressed ? styles.pressed : null,
                      ]}
                    >
                      <Plus
                        size={14}
                        strokeWidth={1.6}
                        color={COLORS.silverBright}
                      />
                    </Pressable>
                  </View>
                </View>

                {/* Dead-Player Ghost Vote Availability Indicator & Toggle */}
                <View style={styles.ghostSection}>
                  <View style={styles.rowBetween}>
                    <Text style={TYPOGRAPHY.overline}>死亡玩家幽灵票</Text>
                    <Text style={styles.ghostCountText}>
                      可用 {availableGhostCount}/{deadPlayers.length}
                      {selectedGhostVoterIds.length > 0
                        ? ` · 本次消耗 ${selectedGhostVoterIds.length}`
                        : ''}
                    </Text>
                  </View>

                  {deadPlayers.length === 0 ? (
                    <Text style={styles.ghostEmptyHint}>
                      当前场上无死亡玩家，暂无可用幽灵票。
                    </Text>
                  ) : (
                    <View style={styles.roleWrapGrid}>
                      {deadPlayers.map((p) => {
                        const alreadySpent = spentGhostVoterIds.has(p.id);
                        const pickedNow = selectedGhostVoterIds.includes(p.id);
                        return (
                          <Pressable
                            key={p.id}
                            testID={`vote-ghost-${p.id}`}
                            disabled={alreadySpent}
                            accessibilityState={{
                              disabled: alreadySpent,
                              selected: pickedNow,
                            }}
                            onPress={() => handleToggleGhostVoter(p.id)}
                            style={({ pressed }) => [
                              styles.ghostChip,
                              pickedNow ? styles.ghostChipActive : null,
                              alreadySpent ? styles.ghostChipSpent : null,
                              pressed && !alreadySpent ? styles.pressed : null,
                            ]}
                          >
                            <Text
                              style={[
                                styles.ghostChipSeat,
                                pickedNow ? styles.ghostChipTextActive : null,
                              ]}
                            >
                              {p.seatIndex + 1}号·{p.name}
                            </Text>
                            <Text
                              style={[
                                styles.ghostChipBadge,
                                pickedNow
                                  ? styles.ghostChipTextActive
                                  : alreadySpent
                                    ? styles.ghostChipBadgeSpent
                                    : null,
                              ]}
                            >
                              {alreadySpent
                                ? '已用'
                                : pickedNow
                                  ? '本次使用'
                                  : '可用'}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  )}
                </View>

                <Pressable
                  testID="vote-executed-toggle"
                  onPress={() => {
                    triggerHaptic('selection');
                    setVoteExecuted((prev) => !prev);
                  }}
                  style={({ pressed }) => [
                    styles.toggleRow,
                    voteExecuted ? styles.toggleRowActive : null,
                    pressed ? styles.pressed : null,
                  ]}
                >
                  <View
                    style={[
                      styles.checkBox,
                      voteExecuted ? styles.checkBoxDangerActive : null,
                    ]}
                  >
                    {voteExecuted ? (
                      <Check size={12} strokeWidth={1.6} color="#FFFFFF" />
                    ) : null}
                  </View>
                  <Text style={styles.toggleText}>
                    处决生效（自动标记被提名者死亡）
                  </Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.sectionBlock}>
                <Text style={TYPOGRAPHY.overline}>选择本局胜负结果</Text>
                <View style={styles.outcomeRow}>
                  {(
                    [
                      {
                        id: 'good',
                        label: '善良胜',
                        color: COLORS.good,
                        activeBg: COLORS.kleinTint,
                      },
                      {
                        id: 'evil',
                        label: '邪恶胜',
                        color: COLORS.evil,
                        activeBg: COLORS.crimsonTint,
                      },
                      {
                        id: 'draw',
                        label: '平局',
                        color: COLORS.ink,
                        activeBg: COLORS.elevated,
                      },
                    ] as const
                  ).map((item) => {
                    const active = winnerKind === item.id;
                    return (
                      <Pressable
                        key={item.id}
                        testID={`outcome-opt-${item.id}`}
                        onPress={() => {
                          triggerHaptic('selection');
                          setWinnerKind(item.id);
                        }}
                        style={({ pressed }) => [
                          styles.outcomeBtn,
                          active
                            ? {
                                borderColor: item.color,
                                backgroundColor: item.activeBg,
                              }
                            : null,
                          pressed ? styles.pressed : null,
                        ]}
                      >
                        <Text
                          style={[
                            styles.outcomeBtnText,
                            active ? { color: item.color } : null,
                          ]}
                        >
                          {item.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <Text style={TYPOGRAPHY.overline}>胜负说明（可选）</Text>
                <TextInput
                  testID="outcome-note-input"
                  value={outcomeNote}
                  onChangeText={(text) => {
                    setShowDiscardConfirm(false);
                    setOutcomeNote(text);
                  }}
                  placeholder="例如：决赛圈成功处决小恶魔"
                  placeholderTextColor={COLORS.inkMuted}
                  style={styles.textInput}
                />
              </View>
            )}
          </ScrollView>

          <View
            style={[
              styles.footer,
              { paddingBottom: Math.max(insets.bottom, SPACING.lg) },
            ]}
          >
            <WaxSealButton
              testID="quick-log-commit"
              label={
                tab === 'deaths' && deathSeats.length === 0
                  ? '写入平安夜宣告'
                  : tab === 'outcome'
                    ? '宣布胜负并写入日志'
                    : '写入本阶段日志'
              }
              variant={
                (tab === 'deaths' && deathSeats.length > 0) ||
                (tab === 'vote' && voteExecuted) ||
                (tab === 'outcome' && winnerKind === 'evil')
                  ? 'danger'
                  : 'klein'
              }
              fullWidth
              disabled={!canCommit}
              onPress={handleCommit}
            />
          </View>
        </View>
      </View>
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
    paddingLeft: SPACING.lg,
    paddingRight: SPACING.sm,
    paddingVertical: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  headerTitle: {
    fontFamily: FONTS.display,
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.ink,
  },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: RADII.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabScroll: {
    flexGrow: 0,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
  },
  tabRow: {
    paddingHorizontal: SPACING.lg,
    gap: SPACING.lg,
  },
  tabItem: {
    minHeight: 44,
    justifyContent: 'center',
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  tabItemActive: {
    borderBottomColor: COLORS.klein,
  },
  tabItemText: {
    fontFamily: FONTS.body,
    fontSize: 13,
    fontWeight: '500',
    color: COLORS.inkSecondary,
  },
  tabItemTextActive: {
    color: COLORS.klein,
    fontWeight: '600',
  },
  bodyScroll: {
    flexShrink: 1,
  },
  bodyContent: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
  },
  sectionBlock: {
    gap: SPACING.md,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  tabularText: {
    fontVariant: ['tabular-nums'],
  },
  inlineTextBtn: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: SPACING.xs,
  },
  clearLink: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.klein,
  },
  selfNomHint: {
    fontFamily: FONTS.body,
    fontSize: 11,
    color: COLORS.inkMuted,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingLeft: SPACING.md,
    paddingRight: SPACING.xs,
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
  clearSearchBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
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
  textArea: {
    height: 96,
    paddingHorizontal: SPACING.md,
    paddingTop: SPACING.md,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    color: COLORS.ink,
    fontFamily: FONTS.body,
    fontSize: 13,
    textAlignVertical: 'top',
  },
  chipRow: {
    gap: SPACING.sm,
  },
  roleWrapGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  insertChip: {
    paddingHorizontal: SPACING.md,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  insertChipActive: {
    backgroundColor: COLORS.kleinTint,
    borderColor: COLORS.klein,
  },
  insertChipDisabled: {
    opacity: 0.42,
    backgroundColor: COLORS.elevated,
  },
  insertChipText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.ink,
    fontVariant: ['tabular-nums'],
  },
  insertChipTextActive: {
    color: COLORS.klein,
    fontWeight: '600',
  },
  insertChipTextDisabled: {
    color: COLORS.inkMuted,
  },
  expandAllBtn: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.kleinHairline,
  },
  expandAllBtnText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.klein,
    fontVariant: ['tabular-nums'],
  },
  seatGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  seatChip: {
    minHeight: 44,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    justifyContent: 'center',
    gap: 2,
  },
  seatChipActive: {
    backgroundColor: COLORS.kleinTint,
    borderColor: COLORS.klein,
  },
  seatChipDangerActive: {
    backgroundColor: COLORS.crimsonTint,
    borderColor: COLORS.crimson,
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
    fontWeight: '500',
    color: COLORS.ink,
  },
  voteControlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: SPACING.xs,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  stepBtn: {
    width: 44,
    height: 44,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  voteNum: {
    fontFamily: FONTS.mono,
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.ink,
    minWidth: 52,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  ghostSection: {
    gap: SPACING.sm,
    paddingTop: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
  },
  ghostCountText: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  ghostEmptyHint: {
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.inkMuted,
  },
  ghostChip: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  ghostChipActive: {
    backgroundColor: COLORS.kleinTint,
    borderColor: COLORS.klein,
  },
  ghostChipSpent: {
    opacity: 0.48,
    backgroundColor: COLORS.elevated,
  },
  ghostChipSeat: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.ink,
    fontVariant: ['tabular-nums'],
  },
  ghostChipBadge: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  ghostChipTextActive: {
    color: COLORS.klein,
  },
  ghostChipBadgeSpent: {
    color: COLORS.inkMuted,
  },
  toggleRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    paddingVertical: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
  },
  toggleRowActive: {
    opacity: 1,
  },
  checkBox: {
    width: 20,
    height: 20,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.lineStrong,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkBoxDangerActive: {
    backgroundColor: COLORS.crimson,
    borderColor: COLORS.crimson,
  },
  toggleText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.ink,
  },
  outcomeRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  outcomeBtn: {
    flex: 1,
    height: 48,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  outcomeBtnText: {
    fontFamily: FONTS.display,
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.ink,
  },
  footer: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.lg,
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
