import React, { useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Check, Minus, Plus, ScrollText, X } from 'lucide-react-native';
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

const TABS: readonly { id: QuickLogTabId; label: string }[] = [
  { id: 'custom', label: '自定义' },
  { id: 'whisper', label: '私聊' },
  { id: 'deaths', label: '昨夜死活' },
  { id: 'vote', label: '今日投票' },
  { id: 'outcome', label: '宣布胜负' },
];

export function QuickLogModal(props: QuickLogModalProps) {
  if (!props.visible) return null;
  return (
    <Modal
      visible={props.visible}
      transparent
      animationType="fade"
      onRequestClose={props.onClose}
    >
      <QuickLogModalBody {...props} />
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
}: QuickLogModalProps) {
  const [tab, setTab] = useState<QuickLogTabId>('custom');
  // Custom
  const [customText, setCustomText] = useState<string>('');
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
  // Outcome
  const [winnerKind, setWinnerKind] = useState<'good' | 'evil' | 'draw'>('good');
  const [outcomeNote, setOutcomeNote] = useState<string>('');

  const toggleSeatInList = (
    list: readonly string[],
    id: string,
    setter: (next: string[]) => void,
  ) => {
    if (list.includes(id)) {
      setter(list.filter((item) => item !== id));
    } else {
      setter([...list, id]);
    }
  };

  const makeEventId = (tag: string) =>
    `ev-${tag}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

  const handleCommit = () => {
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
      onClose();
      return;
    }

    if (tab === 'vote') {
      if (!nominatorId || !nomineeId) return;
      const eventId = makeEventId('vote');
      const a = playerMentionToken(nominatorId);
      const b = playerMentionToken(nomineeId);
      const text = voteExecuted
        ? `${a} 提名了 ${b}，获得 ${voteCount} 票，${b} 被处决死亡。`
        : `${a} 提名了 ${b}，获得 ${voteCount} 票，未能处决。`;
      const statusApply: StatusPatch[] = voteExecuted
        ? [
            {
              playerId: nomineeId,
              statusId: 'dead',
              op: 'add',
              sourceEventId: eventId,
            },
          ]
        : [];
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
        },
        text,
      });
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
      onClose();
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
        return Boolean(nominatorId && nomineeId);
      case 'outcome':
        return true;
    }
  })();

  return (
    <View testID="quick-log-modal" style={styles.backdrop}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
      <View style={styles.sheetCard}>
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
            onPress={onClose}
            style={styles.closeBtn}
          >
            <X size={16} strokeWidth={1.6} color={COLORS.silver} />
          </Pressable>
        </View>

        {/* 5 Clean Underline Tabs */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabRow}
          style={styles.tabScroll}
        >
          {TABS.map((item) => {
            const active = tab === item.id;
            return (
              <Pressable
                key={item.id}
                testID={`quick-log-tab-${item.id}`}
                onPress={() => setTab(item.id)}
                style={[styles.tabItem, active ? styles.tabItemActive : null]}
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
        >
          {tab === 'custom' ? (
            <View style={styles.sectionBlock}>
              <Text style={TYPOGRAPHY.overline}>日志内容</Text>
              <TextInput
                testID="quick-log-custom-input"
                value={customText}
                onChangeText={setCustomText}
                placeholder={`记入 ${phase.label} 事件，可点击下方芯片快速插入 @玩家 或 @角色`}
                placeholderTextColor={COLORS.inkMuted}
                multiline
                style={styles.textArea}
              />

              <Text style={TYPOGRAPHY.overline}>快捷插入 @玩家</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipRow}
              >
                {allPlayers.map((p) => (
                  <Pressable
                    key={p.id}
                    testID={`quick-insert-seat-${p.id}`}
                    onPress={() =>
                      setCustomText((prev) =>
                        prev
                          ? `${prev}${prev.endsWith(' ') ? '' : ' '}${playerMentionToken(p.id)} `
                          : `${playerMentionToken(p.id)} `,
                      )
                    }
                    style={styles.insertChip}
                  >
                    <Text style={styles.insertChipText}>
                      {p.seatIndex + 1}号·{p.name}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>

              <Text style={TYPOGRAPHY.overline}>快捷插入 @角色</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipRow}
              >
                {match.script.roles.slice(0, 24).map((r) => (
                  <Pressable
                    key={r.id}
                    testID={`quick-insert-role-${r.id}`}
                    onPress={() =>
                      setCustomText((prev) =>
                        prev
                          ? `${prev}${prev.endsWith(' ') ? '' : ' '}@${r.id} `
                          : `@${r.id} `,
                      )
                    }
                    style={styles.insertChip}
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
              </ScrollView>
            </View>
          ) : tab === 'whisper' ? (
            <View style={styles.sectionBlock}>
              <Text style={TYPOGRAPHY.overline}>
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
                      style={[
                        styles.seatChip,
                        picked ? styles.seatChipActive : null,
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
                onChangeText={setWhisperNote}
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
                  <Pressable onPress={() => setDeathSeats([])}>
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
                      style={[
                        styles.seatChip,
                        picked ? styles.seatChipDangerActive : null,
                        alreadyDead ? styles.seatChipDead : null,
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
                  onPress={() => setSyncDeathsToTable((prev) => !prev)}
                  style={[
                    styles.toggleRow,
                    syncDeathsToTable ? styles.toggleRowActive : null,
                  ]}
                >
                  <View
                    style={[
                      styles.checkBox,
                      syncDeathsToTable ? styles.checkBoxDangerActive : null,
                    ]}
                  >
                    {syncDeathsToTable ? (
                      <Check size={12} color="#FFFFFF" />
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
                contentContainerStyle={styles.chipRow}
              >
                {allPlayers.map((p) => {
                  const active = nominatorId === p.id;
                  return (
                    <Pressable
                      key={p.id}
                      testID={`vote-nominator-${p.id}`}
                      onPress={() => setNominatorId(p.id)}
                      style={[
                        styles.insertChip,
                        active ? styles.insertChipActive : null,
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

              <Text style={TYPOGRAPHY.overline}>被提名者</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipRow}
              >
                {allPlayers.map((p) => {
                  const active = nomineeId === p.id;
                  return (
                    <Pressable
                      key={p.id}
                      testID={`vote-nominee-${p.id}`}
                      onPress={() => setNomineeId(p.id)}
                      style={[
                        styles.insertChip,
                        active ? styles.insertChipActive : null,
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

              <View style={styles.voteControlRow}>
                <Text style={TYPOGRAPHY.overline}>得票数</Text>
                <View style={styles.stepper}>
                  <Pressable
                    testID="vote-count-dec"
                    onPress={() => setVoteCount((v) => Math.max(0, v - 1))}
                    style={styles.stepBtn}
                  >
                    <Minus size={14} color={COLORS.silverBright} />
                  </Pressable>
                  <Text style={styles.voteNum}>{voteCount} 票</Text>
                  <Pressable
                    testID="vote-count-inc"
                    onPress={() => setVoteCount((v) => v + 1)}
                    style={styles.stepBtn}
                  >
                    <Plus size={14} color={COLORS.silverBright} />
                  </Pressable>
                </View>
              </View>

              <Pressable
                testID="vote-executed-toggle"
                onPress={() => setVoteExecuted((prev) => !prev)}
                style={[
                  styles.toggleRow,
                  voteExecuted ? styles.toggleRowActive : null,
                ]}
              >
                <View
                  style={[
                    styles.checkBox,
                    voteExecuted ? styles.checkBoxDangerActive : null,
                  ]}
                >
                  {voteExecuted ? <Check size={12} color="#FFFFFF" /> : null}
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
                      onPress={() => setWinnerKind(item.id)}
                      style={[
                        styles.outcomeBtn,
                        active
                          ? {
                              borderColor: item.color,
                              backgroundColor: item.activeBg,
                            }
                          : null,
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
                onChangeText={setOutcomeNote}
                placeholder="例如：决赛圈成功处决小恶魔"
                placeholderTextColor={COLORS.inkMuted}
                style={styles.textInput}
              />
            </View>
          )}
        </ScrollView>

        <View style={styles.footer}>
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
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: COLORS.scrim,
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  sheetCard: {
    width: '100%',
    maxWidth: 390,
    maxHeight: '86%',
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
    paddingHorizontal: SPACING.lg,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.ink,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerTitle: {
    fontFamily: FONTS.display,
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.ink,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: RADII.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabScroll: {
    maxHeight: 42,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
  },
  tabRow: {
    paddingHorizontal: SPACING.lg,
    gap: 18,
  },
  tabItem: {
    height: 41,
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
    maxHeight: 400,
  },
  bodyContent: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
  },
  sectionBlock: {
    gap: 10,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  clearLink: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '500',
    color: COLORS.klein,
  },
  textInput: {
    height: 38,
    paddingHorizontal: 10,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.lineStrong,
    color: COLORS.ink,
    fontFamily: FONTS.body,
    fontSize: 13,
  },
  textArea: {
    height: 92,
    paddingHorizontal: 10,
    paddingTop: 10,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.lineStrong,
    color: COLORS.ink,
    fontFamily: FONTS.body,
    fontSize: 13,
    textAlignVertical: 'top',
  },
  chipRow: {
    gap: 6,
  },
  insertChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.lineStrong,
  },
  insertChipActive: {
    backgroundColor: COLORS.kleinTint,
    borderColor: COLORS.klein,
  },
  insertChipText: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '500',
    color: COLORS.ink,
  },
  insertChipTextActive: {
    color: COLORS.klein,
    fontWeight: '600',
  },
  seatGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  seatChip: {
    width: '31.5%',
    paddingHorizontal: 8,
    paddingVertical: 7,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.lineStrong,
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
    paddingVertical: 4,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  stepBtn: {
    width: 34,
    height: 34,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.lineStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  voteNum: {
    fontFamily: FONTS.mono,
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.ink,
    minWidth: 48,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
  },
  toggleRowActive: {
    opacity: 1,
  },
  checkBox: {
    width: 18,
    height: 18,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.lineStrong,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkBoxActive: {
    backgroundColor: COLORS.klein,
    borderColor: COLORS.klein,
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
    gap: 8,
  },
  outcomeBtn: {
    flex: 1,
    height: 46,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.lineStrong,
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
    paddingTop: 10,
    paddingBottom: SPACING.lg,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
  },
});
