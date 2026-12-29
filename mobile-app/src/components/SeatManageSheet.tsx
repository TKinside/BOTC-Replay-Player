import React, { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  ArrowLeftRight,
  Award,
  Check,
  Search,
  Sliders,
  X,
} from 'lucide-react-native';
import {
  DEFAULT_CUSTOM_AWARDS,
  assignCognitiveOverrideRole,
  assignRole,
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
  type RoleDef,
} from '../core/sharedEngine';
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
  onClose: () => void;
  onChangeMatch: (next: Match) => void;
  onSelectSeat?: (playerId: string) => void;
}

type SeatManageTab = 'role' | 'override' | 'seat-award';

const FACTION_TABS: readonly { id: 'all' | FactionId; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'townsfolk', label: '镇民' },
  { id: 'outsider', label: '外来者' },
  { id: 'minion', label: '爪牙' },
  { id: 'demon', label: '恶魔' },
  { id: 'traveler', label: '旅行者' },
];

const QUICK_OVERRIDE_IDS = ['drunk', 'lunatic', 'marionette'] as const;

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
  if (!props.visible || !props.player) return null;
  return (
    <Modal
      visible={props.visible}
      transparent
      animationType="fade"
      onRequestClose={props.onClose}
    >
      <SeatManageSheetBody
        key={props.player.id}
        {...props}
        player={props.player}
      />
    </Modal>
  );
}

function SeatManageSheetBody({
  match,
  player,
  allPlayers,
  onClose,
  onChangeMatch,
  onSelectSeat,
}: Omit<SeatManageSheetProps, 'player'> & { player: EffectivePlayer }) {
  const [activeTab, setActiveTab] = useState<SeatManageTab>('role');
  const [nameDraft, setNameDraft] = useState<string>(() => player.name);
  const [roleQuery, setRoleQuery] = useState<string>('');
  const [factionFilter, setFactionFilter] = useState<'all' | FactionId>('all');
  const [showOfficialCatalog, setShowOfficialCatalog] =
    useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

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

  const handleRename = () => {
    const clean = nameDraft.trim();
    if (!clean || clean === player.name) return;
    onChangeMatch(renamePlayer(match, player.id, clean));
    setStatusMessage(`已更新昵称为「${clean}」`);
  };

  const handleAssignMainRole = (role: RoleDef | undefined) => {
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
    if (!role) {
      onChangeMatch(assignCognitiveOverrideRole(match, player.id, undefined));
      setStatusMessage('已清除认知覆盖');
      return;
    }
    const base = ensureRoleInMatchScript(match, role);
    onChangeMatch(assignCognitiveOverrideRole(base, player.id, role.id));
    setStatusMessage(`已设置真实身份为「${localizeRoleName(role, 'zh-CN')}」`);
  };

  const handleSwapSeat = (otherPlayer: EffectivePlayer) => {
    onChangeMatch(swapPlayerSeats(match, player.id, otherPlayer.id));
    setStatusMessage(
      `已与 ${otherPlayer.seatIndex + 1}号·${otherPlayer.name} 互换座位`,
    );
    onSelectSeat?.(player.id);
  };

  const handleToggleAward = (award: (typeof DEFAULT_CUSTOM_AWARDS)[number]) => {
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
    <View testID="seat-manage-sheet" style={styles.backdrop}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
      <View style={styles.sheetCard}>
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
            onPress={onClose}
            style={styles.closeBtn}
          >
            <X size={16} strokeWidth={1.6} color={COLORS.silver} />
          </Pressable>
        </View>

        {/* Rename Strip */}
        <View style={styles.renameStrip}>
          <TextInput
            testID="seat-rename-input"
            value={nameDraft}
            onChangeText={setNameDraft}
            placeholder="输入玩家昵称"
            placeholderTextColor={COLORS.inkMuted}
            style={styles.renameInput}
            returnKeyType="done"
            onSubmitEditing={handleRename}
          />
          <Pressable
            testID="seat-rename-save"
            onPress={handleRename}
            style={styles.renameBtn}
          >
            <Text style={styles.renameBtnText}>改名</Text>
          </Pressable>
        </View>

        {/* Clean Underline Sub-Tabs */}
        <View style={styles.tabRow}>
          {(
            [
              { id: 'role', label: '角色指派' },
              { id: 'override', label: '认知覆盖' },
              { id: 'seat-award', label: '换座与成就' },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <Pressable
                key={tab.id}
                testID={`seat-manage-tab-${tab.id}`}
                onPress={() => setActiveTab(tab.id)}
                style={[styles.tabBtn, active ? styles.tabBtnActive : null]}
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
        </View>

        {statusMessage ? (
          <View style={styles.statusBanner}>
            <Check size={12} color={COLORS.klein} />
            <Text style={styles.statusBannerText}>{statusMessage}</Text>
          </View>
        ) : null}

        <ScrollView
          style={styles.bodyScroll}
          contentContainerStyle={styles.bodyScrollContent}
          showsVerticalScrollIndicator={false}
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
                    onPress={() => setShowOfficialCatalog((prev) => !prev)}
                    style={styles.smallTextBtn}
                  >
                    <Text style={styles.smallTextBtnLabel}>
                      {showOfficialCatalog ? '切回剧本' : '205全库'}
                    </Text>
                  </Pressable>
                  {player.roleId ? (
                    <Pressable
                      testID="seat-role-clear"
                      onPress={() => handleAssignMainRole(undefined)}
                      style={styles.smallTextBtn}
                    >
                      <Text style={styles.smallTextBtnLabel}>清空</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>

              <View style={styles.searchBox}>
                <Search size={14} color={COLORS.inkMuted} />
                <TextInput
                  testID="seat-role-search"
                  value={roleQuery}
                  onChangeText={setRoleQuery}
                  placeholder="按中文或英文搜索角色..."
                  placeholderTextColor={COLORS.inkMuted}
                  style={styles.searchInput}
                />
                {roleQuery ? (
                  <Pressable onPress={() => setRoleQuery('')}>
                    <X size={13} color={COLORS.inkMuted} />
                  </Pressable>
                ) : null}
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.filterRow}
              >
                {FACTION_TABS.map((f) => {
                  const active = factionFilter === f.id;
                  return (
                    <Pressable
                      key={f.id}
                      onPress={() => setFactionFilter(f.id)}
                      style={[
                        styles.filterChip,
                        active ? styles.filterChipActive : null,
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
                {filteredRoles.slice(0, 60).map((r) => {
                  const isSelected = player.roleId === r.id;
                  const zh = localizeRoleName(r, 'zh-CN');
                  return (
                    <Pressable
                      key={r.id}
                      testID={`seat-assign-role-${r.id}`}
                      onPress={() => handleAssignMainRole(r)}
                      style={[
                        styles.roleCard,
                        isSelected ? styles.roleCardActive : null,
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
                    onPress={() => handleAssignOverride(undefined)}
                    style={styles.smallTextBtn}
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
                      style={[
                        styles.quickOverrideBtn,
                        isSelected ? styles.roleCardActive : null,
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
                {match.script.roles.map((r) => {
                  const isSelected = player.cognitiveOverrideRoleId === r.id;
                  const zh = localizeRoleName(r, 'zh-CN');
                  return (
                    <Pressable
                      key={r.id}
                      testID={`seat-override-role-${r.id}`}
                      onPress={() => handleAssignOverride(r)}
                      style={[
                        styles.roleCard,
                        isSelected ? styles.roleCardActive : null,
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
            </View>
          ) : (
            <View style={styles.sectionBlock}>
              <View style={styles.sectionHead}>
                <View style={styles.inlineIconTitle}>
                  <ArrowLeftRight
                    size={13}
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
                      style={styles.swapChip}
                    >
                      <Text style={styles.swapNum}>{other.seatIndex + 1}号</Text>
                      <Text style={styles.swapName} numberOfLines={1}>
                        {other.name}
                      </Text>
                    </Pressable>
                  ))}
              </View>

              <View style={styles.divider} />

              <View style={styles.sectionHead}>
                <View style={styles.inlineIconTitle}>
                  <Award size={13} strokeWidth={1.6} color={COLORS.silver} />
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
                      style={[
                        styles.awardRow,
                        !isLast ? styles.awardRowBorder : null,
                        granted ? styles.awardRowActive : null,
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

        <View style={styles.footer}>
          <WaxSealButton
            testID="seat-manage-done"
            label="完成并返回魔典"
            variant="klein"
            fullWidth
            onPress={onClose}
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
    maxHeight: '88%',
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
    paddingHorizontal: SPACING.lg,
    paddingTop: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.ink,
  },
  headerLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerTexts: {
    flex: 1,
    gap: 1,
  },
  headerTitle: {
    fontFamily: FONTS.display,
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.ink,
  },
  headerSub: {
    fontFamily: FONTS.body,
    fontSize: 11,
    color: COLORS.inkSecondary,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: RADII.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  renameStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: SPACING.lg,
    paddingVertical: 8,
    backgroundColor: COLORS.canvas,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  renameInput: {
    flex: 1,
    height: 36,
    paddingHorizontal: 10,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.lineStrong,
    color: COLORS.ink,
    fontFamily: FONTS.body,
    fontSize: 13,
  },
  renameBtn: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.klein,
    alignItems: 'center',
    justifyContent: 'center',
  },
  renameBtnText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  tabRow: {
    flexDirection: 'row',
    paddingHorizontal: SPACING.lg,
    gap: 18,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
  },
  tabBtn: {
    height: 38,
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
  },
  tabBtnTextActive: {
    color: COLORS.klein,
    fontWeight: '600',
  },
  statusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: SPACING.lg,
    paddingVertical: 6,
    backgroundColor: COLORS.kleinTint,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.kleinHairline,
  },
  statusBannerText: {
    fontFamily: FONTS.body,
    fontSize: 11,
    color: COLORS.ink,
  },
  bodyScroll: {
    maxHeight: 380,
  },
  bodyScrollContent: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
  },
  sectionBlock: {
    gap: 10,
  },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  inlineIconTitle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  headActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  smallTextBtn: {
    paddingVertical: 2,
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
    gap: 8,
    paddingHorizontal: 10,
    height: 36,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.lineStrong,
  },
  searchInput: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.ink,
  },
  filterRow: {
    gap: 6,
  },
  filterChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.lineStrong,
  },
  filterChipActive: {
    backgroundColor: COLORS.kleinTint,
    borderColor: COLORS.klein,
  },
  filterChipText: {
    fontFamily: FONTS.body,
    fontSize: 11,
    color: COLORS.inkSecondary,
  },
  filterChipTextActive: {
    color: COLORS.klein,
    fontWeight: '600',
  },
  roleGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  roleCard: {
    width: '48.5%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.lineStrong,
  },
  roleCardActive: {
    backgroundColor: COLORS.kleinTint,
    borderColor: COLORS.klein,
  },
  roleCardTexts: {
    flex: 1,
    gap: 1,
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
  overrideExplain: {
    borderLeftWidth: 2,
    borderLeftColor: COLORS.klein,
    paddingLeft: 10,
    paddingVertical: 2,
  },
  overrideExplainDesc: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.inkSecondary,
  },
  quickOverrideRow: {
    flexDirection: 'row',
    gap: 8,
  },
  quickOverrideBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
    gap: 5,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.lineStrong,
  },
  swapGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  swapChip: {
    width: '31.5%',
    paddingHorizontal: 8,
    paddingVertical: 7,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.lineStrong,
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
    marginVertical: 4,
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 11,
    paddingHorizontal: 6,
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
    paddingTop: 10,
    paddingBottom: SPACING.lg,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
  },
});
