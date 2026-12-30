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
  Award,
  Check,
  Plus,
  Search,
  Sliders,
  Tag,
  X,
} from 'lucide-react-native';
import {
  addPlayerCustomStatusOverride,
  customStatusKey,
  removePlayerStatusOverride,
} from '@/lib/playerStatusSync';
import {
  DEFAULT_CUSTOM_AWARDS,
  assignCognitiveOverrideRole,
  assignRole,
  deriveLivePlayerStatuses,
  localizeRoleDef,
  localizeRoleName,
  officialRoleLibrary,
  readMatchPlayerAwards,
  renamePlayer,
  resolveSeatRoles,
  swapPlayerSeats,
  toggleMatchPlayerAward,
  type EffectivePlayer,
  type FactionId,
  type Match,
  type PlayerStatusSyncResult,
  type RoleDef,
} from '../core/sharedEngine';
import { triggerHaptic } from '../motion/haptics';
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

export interface SeatManageSheetProps {
  visible: boolean;
  match: Match;
  player: EffectivePlayer | null;
  allPlayers: readonly EffectivePlayer[];
  liveStatusSync?: PlayerStatusSyncResult;
  onClose: () => void;
  onChangeMatch: (next: Match) => void;
  onSelectSeat?: (playerId: string) => void;
}

type SeatManageTab = 'role' | 'override' | 'reminders' | 'seat-award';

const PLAYER_STATUS_OVERRIDES_META_KEY = 'playerStatusOverrides';
const INITIAL_ROLE_LIMIT = 36;
const HIT_SLOP_SM = { top: 4, bottom: 4, left: 4, right: 4 } as const;

const FACTION_TABS: readonly { id: 'all' | FactionId; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'townsfolk', label: '镇民' },
  { id: 'outsider', label: '外来者' },
  { id: 'minion', label: '爪牙' },
  { id: 'demon', label: '恶魔' },
  { id: 'traveler', label: '旅行者' },
];

const QUICK_OVERRIDE_IDS = ['drunk', 'lunatic', 'marionette'] as const;
const COMMON_REMINDER_PRESETS = [
  '受保护',
  '红鲱鱼',
  '宿敌',
  '失能',
  '已用技能',
  '已用幽灵票',
] as const;

function ensureRoleInMatchScript(match: Match, role: RoleDef): Match {
  if (match.script.roles.some((r) => r.id === role.id)) {
    return match;
  }
  return {
    ...match,
    script: {
      ...match.script,
      roles: [...match.script.roles, role],
    },
  };
}

export function SeatManageSheet(props: SeatManageSheetProps) {
  const requestCloseRef = useRef<() => void>(props.onClose);
  useEffect(() => {
    if (!props.visible || !props.player) {
      requestCloseRef.current = props.onClose;
    }
  }, [props.onClose, props.player, props.visible]);

  if (!props.visible || !props.player) return null;
  return (
    <Modal
      visible={props.visible}
      transparent
      statusBarTranslucent
      animationType="fade"
      onRequestClose={() => requestCloseRef.current()}
    >
      <SeatManageSheetBody
        key={props.player.id}
        {...props}
        player={props.player}
        requestCloseRef={requestCloseRef}
      />
    </Modal>
  );
}

function SeatManageSheetBody({
  match,
  player,
  allPlayers,
  liveStatusSync: externalLiveStatusSync,
  onClose,
  onChangeMatch,
  onSelectSeat,
  requestCloseRef,
}: Omit<SeatManageSheetProps, 'player'> & {
  player: EffectivePlayer;
  requestCloseRef: React.MutableRefObject<() => void>;
}) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  const [activeTab, setActiveTab] = useState<SeatManageTab>('role');
  const [nameEdit, setNameEdit] = useState<{
    sourceKey: string;
    value: string;
  } | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [roleQuery, setRoleQuery] = useState<string>('');
  const [factionFilter, setFactionFilter] = useState<'all' | FactionId>('all');
  const [showOfficialCatalog, setShowOfficialCatalog] =
    useState<boolean>(false);
  const [showAllRoles, setShowAllRoles] = useState<boolean>(false);
  const [showAllOverrideRoles, setShowAllOverrideRoles] =
    useState<boolean>(false);
  const [reminderDraft, setReminderDraft] = useState<string>('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState<boolean>(false);

  const playerNameKey = `${player.id}:${player.name}`;
  const nameDraft =
    nameEdit && nameEdit.sourceKey === playerNameKey
      ? nameEdit.value
      : player.name;

  const setNameDraft = (next: string) => {
    setShowDiscardConfirm(false);
    setNameEdit({ sourceKey: playerNameKey, value: next });
    if (nameError) setNameError(null);
  };

  const isDirty = nameDraft !== player.name || reminderDraft.trim().length > 0;

  const handleRequestClose = useCallback(() => {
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
  const roleCardWidth = Math.floor((contentInnerWidth - SPACING.sm) / 2);
  const swapChipWidth = Math.floor((contentInnerWidth - SPACING.sm * 2) / 3);

  const effectiveLiveStatusSync = useMemo(
    () => externalLiveStatusSync ?? deriveLivePlayerStatuses(match),
    [externalLiveStatusSync, match],
  );

  const activeReminders = useMemo(
    () => effectiveLiveStatusSync.byPlayerId.get(player.id)?.customStatuses ?? [],
    [effectiveLiveStatusSync, player.id],
  );

  const presetReminders = useMemo(() => {
    const out: string[] = [];
    const seen = new Set<string>();
    const pushUnique = (label: string) => {
      const clean = label.trim();
      if (!clean || seen.has(clean)) return;
      seen.add(clean);
      out.push(clean);
    };

    const inPlayRoleIds = new Set<string>();
    for (const seat of allPlayers) {
      if (seat.roleId) inPlayRoleIds.add(seat.roleId);
      if (seat.cognitiveOverrideRoleId) {
        inPlayRoleIds.add(seat.cognitiveOverrideRoleId);
      }
    }

    const orderedRoles = [
      ...match.script.roles.filter((r) => inPlayRoleIds.has(r.id)),
      ...match.script.roles.filter((r) => !inPlayRoleIds.has(r.id)),
    ];

    for (const rawRole of orderedRoles) {
      const localized = localizeRoleDef(rawRole, 'zh-CN');
      const roleTitle = localizeRoleName(localized, 'zh-CN');
      for (const rem of localized.reminders ?? []) {
        const cleanRem = rem.trim();
        if (!cleanRem) continue;
        pushUnique(`${roleTitle}·${cleanRem}`);
      }
    }

    for (const common of COMMON_REMINDER_PRESETS) {
      pushUnique(common);
    }

    return out;
  }, [allPlayers, match.script.roles]);

  const allOfficialRoles = useMemo(
    () => officialRoleLibrary.listSync('zh-CN'),
    [],
  );

  const filteredRoles = useMemo(() => {
    const pool = showOfficialCatalog ? allOfficialRoles : match.script.roles;
    const q = roleQuery.trim().toLowerCase();
    return pool.filter((r) => {
      if (factionFilter !== 'all' && r.faction !== factionFilter) return false;
      if (!q) return true;
      const zh = localizeRoleName(r, 'zh-CN').toLowerCase();
      return (
        zh.includes(q) ||
        r.name.toLowerCase().includes(q) ||
        r.id.toLowerCase().includes(q)
      );
    });
  }, [
    showOfficialCatalog,
    allOfficialRoles,
    match.script.roles,
    roleQuery,
    factionFilter,
  ]);

  const isSearchingRoles = roleQuery.trim().length > 0;
  const visibleRoles =
    isSearchingRoles || showAllRoles
      ? filteredRoles
      : filteredRoles.slice(0, INITIAL_ROLE_LIMIT);
  const hiddenRoleCount = filteredRoles.length - visibleRoles.length;

  const visibleOverrideRoles = showAllOverrideRoles
    ? match.script.roles
    : match.script.roles.slice(0, INITIAL_ROLE_LIMIT);
  const hiddenOverrideCount =
    match.script.roles.length - visibleOverrideRoles.length;

  const quickOverrideRoles = useMemo(() => {
    const list: RoleDef[] = [];
    for (const id of QUICK_OVERRIDE_IDS) {
      const fromScript = match.script.roles.find((r) => r.id === id);
      const fromLib = officialRoleLibrary.getRoleSync(id, 'zh-CN');
      const resolved = fromScript ?? fromLib;
      if (resolved) list.push(resolved);
    }
    return list;
  }, [match.script.roles]);

  const awardedIds = useMemo(() => {
    const entries = readMatchPlayerAwards(match);
    return new Set(
      entries.filter((e) => e.playerId === player.id).map((e) => e.awardId),
    );
  }, [match, player]);

  const resolved = resolveSeatRoles(player, match.script.roles, 'zh-CN');

  const commitOverridesToMatch = (
    nextOverrides: ReturnType<typeof addPlayerCustomStatusOverride>,
  ) => {
    const nextMeta = { ...(match.meta ?? {}) };
    if (Object.keys(nextOverrides).length === 0) {
      delete nextMeta[PLAYER_STATUS_OVERRIDES_META_KEY];
    } else {
      nextMeta[PLAYER_STATUS_OVERRIDES_META_KEY] = nextOverrides;
    }
    onChangeMatch({
      ...match,
      updatedAt: new Date().toISOString(),
      meta: Object.keys(nextMeta).length > 0 ? nextMeta : undefined,
    });
  };

  const handleRename = () => {
    const clean = nameDraft.trim();
    if (!clean) {
      triggerHaptic('warning');
      setNameError('请输入玩家昵称，不能为空');
      return;
    }
    setNameError(null);
    if (clean === player.name) {
      setNameEdit(null);
      return;
    }
    triggerHaptic('light');
    setNameEdit(null);
    setShowDiscardConfirm(false);
    onChangeMatch(renamePlayer(match, player.id, clean));
    setStatusMessage(`已更新昵称为「${clean}」`);
  };

  const handleAssignMainRole = (role: RoleDef | undefined) => {
    triggerHaptic('selection');
    if (!role) {
      onChangeMatch(assignRole(match, player.id, undefined));
      setStatusMessage('已清除该座主角色');
      return;
    }
    const base = ensureRoleInMatchScript(match, role);
    onChangeMatch(assignRole(base, player.id, role.id));
    setStatusMessage(`已指派为「${localizeRoleName(role, 'zh-CN')}」`);
  };

  const handleAssignOverride = (role: RoleDef | undefined) => {
    triggerHaptic('selection');
    if (!role) {
      onChangeMatch(assignCognitiveOverrideRole(match, player.id, undefined));
      setStatusMessage('已清除认知覆盖');
      return;
    }
    const base = ensureRoleInMatchScript(match, role);
    onChangeMatch(assignCognitiveOverrideRole(base, player.id, role.id));
    setStatusMessage(`已设置真实身份为「${localizeRoleName(role, 'zh-CN')}」`);
  };

  const handleAddReminder = (rawLabel: string) => {
    const clean = rawLabel.trim();
    if (!clean) return;
    triggerHaptic('selection');
    const nextOverrides = addPlayerCustomStatusOverride(
      match,
      effectiveLiveStatusSync,
      player.id,
      clean,
    );
    commitOverridesToMatch(nextOverrides);
    setStatusMessage(`已添加提醒「${clean}」`);
  };

  const handleRemoveReminder = (label: string) => {
    triggerHaptic('selection');
    const nextOverrides = removePlayerStatusOverride(
      match,
      effectiveLiveStatusSync,
      player.id,
      customStatusKey(label),
    );
    commitOverridesToMatch(nextOverrides);
    setStatusMessage(`已移除提醒「${label}」`);
  };

  const handleClearAllReminders = () => {
    if (activeReminders.length === 0) return;
    triggerHaptic('light');
    let nextMatch = match;
    let currentSync = effectiveLiveStatusSync;
    for (const label of activeReminders) {
      const nextOverrides = removePlayerStatusOverride(
        nextMatch,
        currentSync,
        player.id,
        customStatusKey(label),
      );
      const nextMeta = { ...(nextMatch.meta ?? {}) };
      if (Object.keys(nextOverrides).length === 0) {
        delete nextMeta[PLAYER_STATUS_OVERRIDES_META_KEY];
      } else {
        nextMeta[PLAYER_STATUS_OVERRIDES_META_KEY] = nextOverrides;
      }
      nextMatch = {
        ...nextMatch,
        updatedAt: new Date().toISOString(),
        meta: Object.keys(nextMeta).length > 0 ? nextMeta : undefined,
      };
      currentSync = deriveLivePlayerStatuses(nextMatch);
    }
    onChangeMatch(nextMatch);
    setStatusMessage('已清空该座全部提醒标记');
  };

  const handleSwapSeat = (otherPlayer: EffectivePlayer) => {
    triggerHaptic('light');
    onChangeMatch(swapPlayerSeats(match, player.id, otherPlayer.id));
    setStatusMessage(
      `已与 ${otherPlayer.seatIndex + 1}号·${otherPlayer.name} 互换座位`,
    );
    onSelectSeat?.(player.id);
  };

  const handleToggleAward = (award: (typeof DEFAULT_CUSTOM_AWARDS)[number]) => {
    triggerHaptic('selection');
    const isAlready = awardedIds.has(award.id);
    onChangeMatch(
      toggleMatchPlayerAward(match, {
        award,
        playerId: player.id,
      }),
    );
    setStatusMessage(
      isAlready ? `已撤销「${award.name}」` : `已颁发「${award.name}」`,
    );
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={
        Platform.OS === 'android' ? Math.max(insets.top, 24) : 0
      }
      style={styles.keyboardWrap}
    >
      <View testID="seat-manage-sheet" style={styles.backdrop}>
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
              <Sliders size={16} strokeWidth={1.6} color={COLORS.silver} />
              <View style={styles.headerTexts}>
                <Text style={styles.headerTitle} numberOfLines={1}>
                  {player.seatIndex + 1}号 · {player.name}
                </Text>
                <Text style={styles.headerSub} numberOfLines={1}>
                  {resolved.seatRoleLabel}
                </Text>
              </View>
            </View>
            <Pressable
              testID="seat-manage-close"
              accessibilityRole="button"
              accessibilityLabel="关闭座位调整"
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
                有未保存的改名或提醒草稿，确定放弃并关闭？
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

          {/* Rename Strip */}
          <View style={styles.renameBlock}>
            <View style={styles.renameStrip}>
              <TextInput
                testID="seat-rename-input"
                value={nameDraft}
                onChangeText={setNameDraft}
                placeholder="输入玩家昵称"
                placeholderTextColor={COLORS.inkMuted}
                style={[
                  styles.renameInput,
                  nameError ? styles.renameInputError : null,
                ]}
                returnKeyType="done"
                onSubmitEditing={handleRename}
              />
              <Pressable
                testID="seat-rename-save"
                onPress={handleRename}
                style={({ pressed }) => [
                  styles.renameBtn,
                  pressed ? styles.pressed : null,
                ]}
              >
                <Text style={styles.renameBtnText}>改名</Text>
              </Pressable>
            </View>
            {nameError ? (
              <Text testID="seat-rename-error" style={styles.renameErrorText}>
                {nameError}
              </Text>
            ) : null}
          </View>

          {/* Clean Underline Sub-Tabs */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            style={styles.tabScroll}
            contentContainerStyle={styles.tabRow}
          >
            {(
              [
                { id: 'role', label: '角色指派' },
                { id: 'override', label: '认知覆盖' },
                {
                  id: 'reminders',
                  label:
                    activeReminders.length > 0
                      ? `提醒标记 (${activeReminders.length})`
                      : '提醒标记',
                },
                { id: 'seat-award', label: '换座与成就' },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <Pressable
                  key={tab.id}
                  testID={`seat-manage-tab-${tab.id}`}
                  onPress={() => {
                    triggerHaptic('selection');
                    setActiveTab(tab.id);
                  }}
                  style={({ pressed }) => [
                    styles.tabBtn,
                    active ? styles.tabBtnActive : null,
                    pressed ? styles.pressed : null,
                  ]}
                >
                  <Text
                    style={[
                      styles.tabBtnText,
                      active ? styles.tabBtnTextActive : null,
                    ]}
                  >
                    {tab.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {statusMessage ? (
            <View style={styles.statusBanner}>
              <Check size={14} strokeWidth={1.6} color={COLORS.klein} />
              <Text style={styles.statusBannerText}>{statusMessage}</Text>
            </View>
          ) : null}

          <ScrollView
            style={styles.bodyScroll}
            contentContainerStyle={styles.bodyScrollContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {activeTab === 'role' ? (
              <View style={styles.sectionBlock}>
                <View style={styles.sectionHead}>
                  <Text style={TYPOGRAPHY.overline}>
                    {showOfficialCatalog ? '205 官方全库' : '本局剧本角色'}
                  </Text>
                  <View style={styles.headActions}>
                    <Pressable
                      testID="seat-role-catalog-toggle"
                      hitSlop={HIT_SLOP_SM}
                      onPress={() => {
                        triggerHaptic('selection');
                        setShowOfficialCatalog((prev) => !prev);
                        setShowAllRoles(false);
                      }}
                      style={({ pressed }) => [
                        styles.smallTextBtn,
                        pressed ? styles.pressed : null,
                      ]}
                    >
                      <Text style={styles.smallTextBtnLabel}>
                        {showOfficialCatalog ? '切回剧本' : '205全库'}
                      </Text>
                    </Pressable>
                    {player.roleId ? (
                      <Pressable
                        testID="seat-role-clear"
                        hitSlop={HIT_SLOP_SM}
                        onPress={() => handleAssignMainRole(undefined)}
                        style={({ pressed }) => [
                          styles.smallTextBtn,
                          pressed ? styles.pressed : null,
                        ]}
                      >
                        <Text style={styles.smallTextBtnLabel}>清空</Text>
                      </Pressable>
                    ) : null}
                  </View>
                </View>

                <View style={styles.searchBox}>
                  <Search size={14} strokeWidth={1.6} color={COLORS.inkMuted} />
                  <TextInput
                    testID="seat-role-search"
                    value={roleQuery}
                    onChangeText={setRoleQuery}
                    placeholder="按中文或英文搜索全部角色..."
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

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={styles.filterRow}
                >
                  {FACTION_TABS.map((f) => {
                    const active = factionFilter === f.id;
                    return (
                      <Pressable
                        key={f.id}
                        hitSlop={HIT_SLOP_SM}
                        onPress={() => {
                          triggerHaptic('selection');
                          setFactionFilter(f.id);
                          setShowAllRoles(false);
                        }}
                        style={({ pressed }) => [
                          styles.filterChip,
                          active ? styles.filterChipActive : null,
                          pressed ? styles.pressed : null,
                        ]}
                      >
                        <Text
                          style={[
                            styles.filterChipText,
                            active ? styles.filterChipTextActive : null,
                          ]}
                        >
                          {f.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                <View style={styles.roleGrid}>
                  {visibleRoles.map((r) => {
                    const isSelected = player.roleId === r.id;
                    const zh = localizeRoleName(r, 'zh-CN');
                    return (
                      <Pressable
                        key={r.id}
                        testID={`seat-assign-role-${r.id}`}
                        onPress={() => handleAssignMainRole(r)}
                        style={({ pressed }) => [
                          styles.roleCard,
                          { width: roleCardWidth },
                          isSelected ? styles.roleCardActive : null,
                          pressed ? styles.pressed : null,
                        ]}
                      >
                        <RoleMedallion
                          size={28}
                          roleName={zh}
                          faction={r.faction}
                          imageUrl={r.imageUrl}
                          selected={isSelected}
                          onDarkDial={false}
                        />
                        <View style={styles.roleCardTexts}>
                          <Text
                            style={[
                              styles.roleCardName,
                              { color: getFactionColor(r.faction) },
                            ]}
                            numberOfLines={1}
                          >
                            {zh}
                          </Text>
                          <Text style={styles.roleCardFaction}>
                            {getFactionLabel(r.faction)}
                          </Text>
                        </View>
                      </Pressable>
                    );
                  })}
                </View>

                {hiddenRoleCount > 0 ? (
                  <Pressable
                    testID="seat-role-expand-all"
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
            ) : activeTab === 'override' ? (
              <View style={styles.sectionBlock}>
                <View style={styles.overrideExplain}>
                  <Text style={styles.overrideExplainDesc}>
                    适用于酒鬼、疯子、提线木偶等「以为自己是主角色、实际为另一身份」的座位。设置后圆桌将叠加真实身份角标并同步真值提示。
                  </Text>
                </View>

                <View style={styles.sectionHead}>
                  <Text style={TYPOGRAPHY.overline}>常用真实身份</Text>
                  {player.cognitiveOverrideRoleId ? (
                    <Pressable
                      testID="seat-override-clear"
                      hitSlop={HIT_SLOP_SM}
                      onPress={() => handleAssignOverride(undefined)}
                      style={({ pressed }) => [
                        styles.smallTextBtn,
                        pressed ? styles.pressed : null,
                      ]}
                    >
                      <Text style={styles.smallTextBtnLabel}>清除覆盖</Text>
                    </Pressable>
                  ) : null}
                </View>

                <View style={styles.quickOverrideRow}>
                  {quickOverrideRoles.map((r) => {
                    const isSelected = player.cognitiveOverrideRoleId === r.id;
                    const zh = localizeRoleName(r, 'zh-CN');
                    return (
                      <Pressable
                        key={r.id}
                        testID={`seat-override-quick-${r.id}`}
                        onPress={() => handleAssignOverride(r)}
                        style={({ pressed }) => [
                          styles.quickOverrideBtn,
                          isSelected ? styles.roleCardActive : null,
                          pressed ? styles.pressed : null,
                        ]}
                      >
                        <RoleMedallion
                          size={30}
                          roleName={zh}
                          faction={r.faction}
                          imageUrl={r.imageUrl}
                          selected={isSelected}
                          onDarkDial={false}
                        />
                        <Text
                          style={[
                            styles.roleCardName,
                            { color: getFactionColor(r.faction) },
                          ]}
                        >
                          {zh}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <Text style={TYPOGRAPHY.overline}>从本局剧本选择</Text>
                <View style={styles.roleGrid}>
                  {visibleOverrideRoles.map((r) => {
                    const isSelected = player.cognitiveOverrideRoleId === r.id;
                    const zh = localizeRoleName(r, 'zh-CN');
                    return (
                      <Pressable
                        key={r.id}
                        testID={`seat-override-role-${r.id}`}
                        onPress={() => handleAssignOverride(r)}
                        style={({ pressed }) => [
                          styles.roleCard,
                          { width: roleCardWidth },
                          isSelected ? styles.roleCardActive : null,
                          pressed ? styles.pressed : null,
                        ]}
                      >
                        <RoleMedallion
                          size={26}
                          roleName={zh}
                          faction={r.faction}
                          imageUrl={r.imageUrl}
                          selected={isSelected}
                          onDarkDial={false}
                        />
                        <View style={styles.roleCardTexts}>
                          <Text
                            style={[
                              styles.roleCardName,
                              { color: getFactionColor(r.faction) },
                            ]}
                            numberOfLines={1}
                          >
                            {zh}
                          </Text>
                          <Text style={styles.roleCardFaction}>
                            {getFactionLabel(r.faction)}
                          </Text>
                        </View>
                      </Pressable>
                    );
                  })}
                </View>

                {hiddenOverrideCount > 0 ? (
                  <Pressable
                    testID="seat-override-expand-all"
                    onPress={() => {
                      triggerHaptic('selection');
                      setShowAllOverrideRoles(true);
                    }}
                    style={({ pressed }) => [
                      styles.expandAllBtn,
                      pressed ? styles.pressed : null,
                    ]}
                  >
                    <Text style={styles.expandAllBtnText}>
                      显示全部 {match.script.roles.length} 个角色
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            ) : activeTab === 'reminders' ? (
              <View style={styles.sectionBlock}>
                <View style={styles.sectionHead}>
                  <View style={styles.inlineIconTitle}>
                    <Tag size={14} strokeWidth={1.6} color={COLORS.silver} />
                    <Text style={TYPOGRAPHY.overline}>
                      当前提醒标记（{activeReminders.length}）
                    </Text>
                  </View>
                  {activeReminders.length > 0 ? (
                    <Pressable
                      testID="seat-reminder-clear-all"
                      hitSlop={HIT_SLOP_SM}
                      onPress={handleClearAllReminders}
                      style={({ pressed }) => [
                        styles.smallTextBtn,
                        pressed ? styles.pressed : null,
                      ]}
                    >
                      <Text style={styles.smallTextBtnLabel}>清空全部</Text>
                    </Pressable>
                  ) : null}
                </View>

                {activeReminders.length > 0 ? (
                  <View style={styles.reminderChipWrap}>
                    {activeReminders.map((label) => (
                      <Pressable
                        key={label}
                        testID={`seat-reminder-active-${label}`}
                        onPress={() => handleRemoveReminder(label)}
                        style={({ pressed }) => [
                          styles.activeReminderChip,
                          pressed ? styles.pressed : null,
                        ]}
                      >
                        <Text style={styles.activeReminderText}>{label}</Text>
                        <X size={13} strokeWidth={1.6} color={COLORS.klein} />
                      </Pressable>
                    ))}
                  </View>
                ) : (
                  <Text style={styles.emptyReminderHint}>
                    该座位暂无提醒标记，可从下方输入或点选预设直接挂载。
                  </Text>
                )}

                <View style={styles.reminderInputRow}>
                  <TextInput
                    testID="seat-reminder-input"
                    value={reminderDraft}
                    onChangeText={(text) => {
                      setShowDiscardConfirm(false);
                      setReminderDraft(text);
                    }}
                    placeholder="输入自定义提醒标记（如：受保护、红鲱鱼）"
                    placeholderTextColor={COLORS.inkMuted}
                    style={styles.renameInput}
                    returnKeyType="done"
                    onSubmitEditing={() => {
                      const clean = reminderDraft.trim();
                      if (!clean) return;
                      handleAddReminder(clean);
                      setReminderDraft('');
                    }}
                  />
                  <Pressable
                    testID="seat-reminder-add"
                    onPress={() => {
                      const clean = reminderDraft.trim();
                      if (!clean) return;
                      handleAddReminder(clean);
                      setReminderDraft('');
                    }}
                    style={({ pressed }) => [
                      styles.renameBtn,
                      pressed ? styles.pressed : null,
                    ]}
                  >
                    <Plus size={14} strokeWidth={1.6} color="#FFFFFF" />
                    <Text style={styles.renameBtnText}>添加</Text>
                  </Pressable>
                </View>

                <Text style={TYPOGRAPHY.overline}>常用与本局角色提醒</Text>
                <View style={styles.reminderChipWrap}>
                  {presetReminders.map((label) => {
                    const active = activeReminders.includes(label);
                    return (
                      <Pressable
                        key={label}
                        testID={`seat-reminder-preset-${label}`}
                        onPress={() => {
                          if (active) {
                            handleRemoveReminder(label);
                          } else {
                            handleAddReminder(label);
                          }
                        }}
                        style={({ pressed }) => [
                          styles.presetReminderChip,
                          active ? styles.presetReminderChipActive : null,
                          pressed ? styles.pressed : null,
                        ]}
                      >
                        <Text
                          style={[
                            styles.presetReminderText,
                            active ? styles.presetReminderTextActive : null,
                          ]}
                        >
                          {label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : (
              <View style={styles.sectionBlock}>
                <View style={styles.sectionHead}>
                  <View style={styles.inlineIconTitle}>
                    <ArrowLeftRight
                      size={14}
                      strokeWidth={1.6}
                      color={COLORS.silver}
                    />
                    <Text style={TYPOGRAPHY.overline}>与其他座位互换</Text>
                  </View>
                </View>
                <View style={styles.swapGrid}>
                  {allPlayers
                    .filter((other) => other.id !== player.id)
                    .map((other) => (
                      <Pressable
                        key={other.id}
                        testID={`seat-swap-${other.id}`}
                        onPress={() => handleSwapSeat(other)}
                        style={({ pressed }) => [
                          styles.swapChip,
                          { width: swapChipWidth },
                          pressed ? styles.pressed : null,
                        ]}
                      >
                        <Text style={styles.swapNum}>
                          {other.seatIndex + 1}号
                        </Text>
                        <Text style={styles.swapName} numberOfLines={1}>
                          {other.name}
                        </Text>
                      </Pressable>
                    ))}
                </View>

                <View style={styles.divider} />

                <View style={styles.sectionHead}>
                  <View style={styles.inlineIconTitle}>
                    <Award size={14} strokeWidth={1.6} color={COLORS.silver} />
                    <Text style={TYPOGRAPHY.overline}>自定义成就</Text>
                  </View>
                  <Text style={styles.awardCountText}>
                    已获 {awardedIds.size}
                  </Text>
                </View>

                <View style={styles.awardList}>
                  {DEFAULT_CUSTOM_AWARDS.map((award, idx) => {
                    const granted = awardedIds.has(award.id);
                    const isLast = idx === DEFAULT_CUSTOM_AWARDS.length - 1;
                    return (
                      <Pressable
                        key={award.id}
                        testID={`seat-award-${award.id}`}
                        onPress={() => handleToggleAward(award)}
                        style={({ pressed }) => [
                          styles.awardRow,
                          !isLast ? styles.awardRowBorder : null,
                          granted ? styles.awardRowActive : null,
                          pressed ? styles.pressed : null,
                        ]}
                      >
                        <View style={styles.awardTexts}>
                          <Text style={styles.awardName}>{award.name}</Text>
                          {award.description ? (
                            <Text style={styles.awardDesc} numberOfLines={1}>
                              {award.description}
                            </Text>
                          ) : null}
                        </View>
                        <Text
                          style={[
                            styles.awardStateText,
                            granted ? styles.awardStateActive : null,
                          ]}
                        >
                          {granted ? '已颁发' : '颁发'}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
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
              testID="seat-manage-done"
              label="完成并返回魔典"
              variant="klein"
              fullWidth
              onPress={handleRequestClose}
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
    gap: SPACING.sm,
    paddingLeft: SPACING.lg,
    paddingRight: SPACING.sm,
    paddingVertical: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  headerLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  headerTexts: {
    flex: 1,
    gap: 2,
  },
  headerTitle: {
    fontFamily: FONTS.display,
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.ink,
    fontVariant: ['tabular-nums'],
  },
  headerSub: {
    fontFamily: FONTS.body,
    fontSize: 11,
    color: COLORS.inkSecondary,
  },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: RADII.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  renameBlock: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    backgroundColor: COLORS.canvas,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
    gap: SPACING.xs,
  },
  renameStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  renameInput: {
    flex: 1,
    height: 40,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    color: COLORS.ink,
    fontFamily: FONTS.body,
    fontSize: 13,
  },
  renameInputError: {
    borderColor: COLORS.crimson,
  },
  renameErrorText: {
    fontFamily: FONTS.body,
    fontSize: 11,
    color: COLORS.crimson,
  },
  renameBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
    minHeight: 40,
    paddingHorizontal: SPACING.lg,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.klein,
  },
  renameBtnText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: '#FFFFFF',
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
  tabBtn: {
    minHeight: 44,
    justifyContent: 'center',
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  tabBtnActive: {
    borderBottomColor: COLORS.klein,
  },
  tabBtnText: {
    fontFamily: FONTS.body,
    fontSize: 13,
    fontWeight: '500',
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  tabBtnTextActive: {
    color: COLORS.klein,
    fontWeight: '600',
  },
  statusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    backgroundColor: COLORS.kleinTint,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.kleinHairline,
  },
  statusBannerText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.ink,
  },
  bodyScroll: {
    flexShrink: 1,
  },
  bodyScrollContent: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
  },
  sectionBlock: {
    gap: SPACING.md,
  },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  inlineIconTitle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  headActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  smallTextBtn: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: SPACING.xs,
  },
  smallTextBtnLabel: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.klein,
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
  filterRow: {
    gap: SPACING.sm,
  },
  filterChip: {
    paddingHorizontal: SPACING.md,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  filterChipActive: {
    backgroundColor: COLORS.kleinTint,
    borderColor: COLORS.klein,
  },
  filterChipText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.inkSecondary,
  },
  filterChipTextActive: {
    color: COLORS.klein,
    fontWeight: '600',
  },
  roleGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  roleCard: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  roleCardActive: {
    backgroundColor: COLORS.kleinTint,
    borderColor: COLORS.klein,
  },
  roleCardTexts: {
    flex: 1,
    gap: 2,
  },
  roleCardName: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
  },
  roleCardFaction: {
    fontFamily: FONTS.body,
    fontSize: 10,
    color: COLORS.inkSecondary,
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
  overrideExplain: {
    borderLeftWidth: 2,
    borderLeftColor: COLORS.klein,
    paddingLeft: SPACING.md,
    paddingVertical: SPACING.xs,
  },
  overrideExplainDesc: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.inkSecondary,
  },
  quickOverrideRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  quickOverrideBtn: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    paddingVertical: SPACING.md,
    gap: SPACING.xs,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  reminderChipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  activeReminderChip: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.kleinTint,
    borderWidth: 1,
    borderColor: COLORS.klein,
  },
  activeReminderText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.klein,
  },
  emptyReminderHint: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.inkSecondary,
  },
  reminderInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  presetReminderChip: {
    minHeight: 40,
    paddingHorizontal: SPACING.md,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  presetReminderChipActive: {
    backgroundColor: COLORS.kleinTint,
    borderColor: COLORS.klein,
  },
  presetReminderText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.ink,
  },
  presetReminderTextActive: {
    color: COLORS.klein,
    fontWeight: '600',
  },
  swapGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  swapChip: {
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
  swapNum: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontWeight: '600',
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  swapName: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.ink,
  },
  divider: {
    height: 1,
    backgroundColor: COLORS.hairline,
    marginVertical: SPACING.xs,
  },
  awardCountText: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  awardList: {
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
  },
  awardRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.sm,
  },
  awardRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  awardRowActive: {
    backgroundColor: COLORS.kleinTint,
  },
  awardTexts: {
    flex: 1,
    gap: 2,
  },
  awardName: {
    fontFamily: FONTS.display,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.ink,
  },
  awardDesc: {
    fontFamily: FONTS.body,
    fontSize: 11,
    color: COLORS.inkSecondary,
  },
  awardStateText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.inkSecondary,
  },
  awardStateActive: {
    color: COLORS.klein,
    fontWeight: '600',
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
