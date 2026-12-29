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
  Award,
  BookOpen,
  Brain,
  ChevronLeft,
  ChevronRight,
  Compass,
  Droplets,
  Edit3,
  Eye,
  Heart,
  Layers,
  RotateCcw,
  Search,
  Skull,
  Sliders,
  Users,
  Wine,
  X,
} from 'lucide-react-native';
import {
  DEFAULT_CUSTOM_AWARDS,
  STORYTELLER_RECORD_SECTIONS,
  composeGrantAwardLogText,
  composeGroupSubActionSnippet,
  inferAbilitySuggestionReport,
  localizeRoleName,
  officialRoleLibrary,
  playerMentionToken,
  resolveSeatRoles,
  setMatchDemonBluffs,
  upsertMatchPlayerAward,
  type AbilitySuggestion,
  type EffectivePlayer,
  type GameEvent,
  type GroupSubAction,
  type Match,
  type Phase,
  type PlayerStatusSyncResult,
  type RoleDef,
  type StatusPatch,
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

export interface StorytellerActionSheetProps {
  visible: boolean;
  match: Match;
  phase: Phase;
  allPlayers: readonly EffectivePlayer[];
  liveStatusSync: PlayerStatusSyncResult;
  onClose: () => void;
  onCommitEvent: (event: GameEvent, nextMatchOverride?: Match) => void;
  onLaunchAbilityAction?: (params: {
    role: RoleDef;
    suggestion: AbilitySuggestion;
  }) => void;
  onOpenSeatManage?: (playerId: string) => void;
}

function makeEventId(prefix: string): string {
  return `ev-${prefix}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
}

function renderActionIcon(action: GroupSubAction, highlighted: boolean) {
  const isDangerIcon = action.statusEffect === 'dead';
  const color = highlighted
    ? COLORS.klein
    : isDangerIcon
      ? COLORS.crimson
      : COLORS.ink;
  const props = { size: 16, strokeWidth: 1.6, color };

  if (action.id === 'st-use-role-ability') return <Compass {...props} />;
  if (action.id === 'st-change-player-role') return <Sliders {...props} />;
  if (action.id === 'st-three-out') return <Layers {...props} />;
  if (action.kind === 'instant-minions') return <Users {...props} />;
  if (action.kind === 'grant-award') return <Award {...props} />;
  if (action.kind === 'custom-composer') return <Edit3 {...props} />;

  switch (action.statusEffect) {
    case 'dead':
      return <Skull {...props} />;
    case 'alive':
      return <Heart {...props} />;
    case 'poisoned':
      return <Droplets {...props} />;
    case 'drunk':
      return <Wine {...props} />;
    case 'mad':
      return <Brain {...props} />;
    case 'clear-anomalies':
      return <RotateCcw {...props} />;
    default:
      break;
  }

  if (action.category === 'inform') return <Eye {...props} />;
  return <BookOpen {...props} />;
}

function buildStatusPatchesForAction(
  action: GroupSubAction,
  playerId: string,
  eventId: string,
): StatusPatch[] {
  const effect = action.statusEffect;
  if (!effect) return [];
  switch (effect) {
    case 'dead':
      return [{ playerId, statusId: 'dead', op: 'add', sourceEventId: eventId }];
    case 'alive':
      return [
        { playerId, statusId: 'dead', op: 'remove', sourceEventId: eventId },
      ];
    case 'poisoned':
      return [
        { playerId, statusId: 'poisoned', op: 'add', sourceEventId: eventId },
      ];
    case 'drunk':
      return [
        { playerId, statusId: 'drunk', op: 'add', sourceEventId: eventId },
      ];
    case 'mad':
      return [{ playerId, statusId: 'mad', op: 'add', sourceEventId: eventId }];
    case 'clear-anomalies':
      return [
        {
          playerId,
          statusId: 'poisoned',
          op: 'remove',
          sourceEventId: eventId,
        },
        { playerId, statusId: 'drunk', op: 'remove', sourceEventId: eventId },
        { playerId, statusId: 'mad', op: 'remove', sourceEventId: eventId },
      ];
  }
}

export function StorytellerActionSheet(props: StorytellerActionSheetProps) {
  if (!props.visible) return null;
  return (
    <Modal
      visible={props.visible}
      transparent
      animationType="fade"
      onRequestClose={props.onClose}
    >
      <StorytellerActionSheetBody {...props} />
    </Modal>
  );
}

function StorytellerActionSheetBody({
  match,
  phase,
  allPlayers,
  onClose,
  onCommitEvent,
  onLaunchAbilityAction,
  onOpenSeatManage,
}: StorytellerActionSheetProps) {
  const [activeAction, setActiveAction] = useState<GroupSubAction | null>(null);
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);
  const [selectedRecipientId, setSelectedRecipientId] = useState<string | null>(
    null,
  );
  const [selectedRoleIds, setSelectedRoleIds] = useState<string[]>([]);
  const [selectedAwardId, setSelectedAwardId] = useState<string>(
    DEFAULT_CUSTOM_AWARDS[0]!.id,
  );
  const [noteInput, setNoteInput] = useState<string>('');
  const [roleSearch, setRoleSearch] = useState<string>('');
  const [useAllOfficial, setUseAllOfficial] = useState<boolean>(false);

  const allOfficialRoles = useMemo(
    () => officialRoleLibrary.listSync('zh-CN'),
    [],
  );

  const filteredRoles = useMemo(() => {
    const pool = useAllOfficial ? allOfficialRoles : match.script.roles;
    const q = roleSearch.trim().toLowerCase();
    if (!q) return pool;
    return pool.filter((r) => {
      const zh = localizeRoleName(r, 'zh-CN').toLowerCase();
      return (
        zh.includes(q) ||
        r.name.toLowerCase().includes(q) ||
        r.id.toLowerCase().includes(q)
      );
    });
  }, [useAllOfficial, allOfficialRoles, match.script.roles, roleSearch]);

  const pickedUseAbilityRole = useMemo(() => {
    if (
      activeAction?.id !== 'st-use-role-ability' ||
      selectedRoleIds.length === 0
    ) {
      return null;
    }
    const id = selectedRoleIds[0]!;
    return (
      match.script.roles.find((r) => r.id === id) ??
      officialRoleLibrary.getRoleSync(id, 'zh-CN') ??
      null
    );
  }, [activeAction?.id, selectedRoleIds, match.script.roles]);

  const useAbilitySuggestions = useMemo(() => {
    if (!pickedUseAbilityRole) return [];
    const report = inferAbilitySuggestionReport(pickedUseAbilityRole, {
      phaseKind: phase.kind,
      phaseIndex: phase.index,
      scriptRoles: match.script.roles,
      locale: 'zh-CN',
    });
    return report.suggestions;
  }, [pickedUseAbilityRole, phase.kind, phase.index, match.script.roles]);

  const resetStep = () => {
    setActiveAction(null);
    setSelectedPlayerId(null);
    setSelectedRecipientId(null);
    setSelectedRoleIds([]);
    setNoteInput('');
    setRoleSearch('');
    setUseAllOfficial(false);
  };

  const commitInstantMinions = (action: GroupSubAction) => {
    const minionTokens = allPlayers
      .filter((p) => {
        const res = resolveSeatRoles(p, match.script.roles, 'zh-CN');
        return res.trueRole?.faction === 'minion';
      })
      .map((p) => playerMentionToken(p.id));
    const recipientToken = selectedRecipientId
      ? playerMentionToken(selectedRecipientId)
      : undefined;
    const text = `${composeGroupSubActionSnippet(
      {
        groupId: 'storyteller',
        actionId: action.id,
        recipientToken,
        minionTokens,
      },
      'zh-CN',
    )}。`;
    const ev: GameEvent = {
      id: makeEventId('st'),
      typeId: 'custom',
      phaseId: phase.id,
      at: new Date().toISOString(),
      payload: { storytellerActionId: action.id },
      text,
    };
    onCommitEvent(ev);
    onClose();
  };

  const handleSelectMenuAction = (action: GroupSubAction) => {
    setActiveAction(action);
    setSelectedPlayerId(null);
    setSelectedRecipientId(null);
    setSelectedRoleIds([]);
    setNoteInput('');
    setRoleSearch('');
  };

  const toggleMultiRole = (roleId: string, max: number) => {
    setSelectedRoleIds((prev) => {
      if (prev.includes(roleId)) return prev.filter((id) => id !== roleId);
      if (max === 1) return [roleId];
      if (prev.length >= max) return [...prev.slice(1), roleId];
      return [...prev, roleId];
    });
  };

  const handleCommitStep = () => {
    if (!activeAction) return;
    const eventId = makeEventId('st');
    const at = new Date().toISOString();
    const recipientToken = selectedRecipientId
      ? playerMentionToken(selectedRecipientId)
      : undefined;

    if (activeAction.id === 'st-change-player-role' && selectedPlayerId) {
      onClose();
      onOpenSeatManage?.(selectedPlayerId);
      return;
    }

    if (activeAction.kind === 'instant-minions') {
      commitInstantMinions(activeAction);
      return;
    }

    if (activeAction.kind === 'custom-composer') {
      const clean = noteInput.trim();
      if (!clean) return;
      onCommitEvent({
        id: eventId,
        typeId: 'custom',
        phaseId: phase.id,
        at,
        payload: { storytellerActionId: activeAction.id },
        text: clean.startsWith('说书人') ? clean : `说书人：${clean}`,
      });
      onClose();
      return;
    }

    if (activeAction.kind === 'grant-award') {
      if (!selectedPlayerId) return;
      const award =
        DEFAULT_CUSTOM_AWARDS.find((a) => a.id === selectedAwardId) ??
        DEFAULT_CUSTOM_AWARDS[0]!;
      const text = `${composeGrantAwardLogText(
        {
          awardName: award.name,
          awardTone: award.tone,
          playerToken: playerMentionToken(selectedPlayerId),
          note: noteInput.trim() || undefined,
        },
        'zh-CN',
      )}。`;
      const nextMatch = upsertMatchPlayerAward(match, {
        awardId: award.id,
        playerId: selectedPlayerId,
        snapshotName: award.name,
        snapshotTone: award.tone,
        snapshotIcon: award.icon,
        snapshotDescription: award.description,
        ...(noteInput.trim() ? { note: noteInput.trim() } : {}),
      });
      onCommitEvent(
        {
          id: eventId,
          typeId: 'custom',
          phaseId: phase.id,
          at,
          targetPlayerIds: [selectedPlayerId],
          payload: { storytellerActionId: activeAction.id },
          text,
        },
        nextMatch,
      );
      onClose();
      return;
    }

    if (activeAction.kind === 'pick-player') {
      if (!selectedPlayerId) return;
      const statusApply = buildStatusPatchesForAction(
        activeAction,
        selectedPlayerId,
        eventId,
      );
      const text = `${composeGroupSubActionSnippet(
        {
          groupId: 'storyteller',
          actionId: activeAction.id,
          playerToken: playerMentionToken(selectedPlayerId),
          recipientToken,
        },
        'zh-CN',
      )}。`;
      onCommitEvent({
        id: eventId,
        typeId: 'custom',
        phaseId: phase.id,
        at,
        targetPlayerIds: [selectedPlayerId],
        ...(statusApply.length > 0 ? { statusApply } : {}),
        payload: { storytellerActionId: activeAction.id },
        text,
      });
      onClose();
      return;
    }

    if (activeAction.kind === 'pick-role') {
      if (selectedRoleIds.length === 0) return;
      const text = `${composeGroupSubActionSnippet(
        {
          groupId: 'storyteller',
          actionId: activeAction.id,
          roleMention: `@${selectedRoleIds[0]!}`,
          recipientToken,
        },
        'zh-CN',
      )}。`;
      onCommitEvent({
        id: eventId,
        typeId: 'custom',
        phaseId: phase.id,
        at,
        payload: {
          storytellerActionId: activeAction.id,
          roleId: selectedRoleIds[0],
        },
        text,
      });
      onClose();
      return;
    }

    if (activeAction.kind === 'pick-player-then-role') {
      if (!selectedPlayerId || selectedRoleIds.length === 0) return;
      const text = `${composeGroupSubActionSnippet(
        {
          groupId: 'storyteller',
          actionId: activeAction.id,
          playerToken: playerMentionToken(selectedPlayerId),
          roleMention: `@${selectedRoleIds[0]!}`,
          recipientToken,
        },
        'zh-CN',
      )}。`;
      onCommitEvent({
        id: eventId,
        typeId: 'custom',
        phaseId: phase.id,
        at,
        targetPlayerIds: [selectedPlayerId],
        payload: {
          storytellerActionId: activeAction.id,
          roleId: selectedRoleIds[0],
        },
        text,
      });
      onClose();
      return;
    }

    if (activeAction.kind === 'pick-multi-roles') {
      if (selectedRoleIds.length === 0) return;
      const text = `${composeGroupSubActionSnippet(
        {
          groupId: 'storyteller',
          actionId: activeAction.id,
          roleMentions: selectedRoleIds.map((id) => `@${id}`),
          recipientToken,
        },
        'zh-CN',
      )}。`;
      const nextMatch =
        activeAction.id === 'st-three-out'
          ? setMatchDemonBluffs(match, selectedRoleIds)
          : undefined;
      onCommitEvent(
        {
          id: eventId,
          typeId: 'custom',
          phaseId: phase.id,
          at,
          payload: {
            storytellerActionId: activeAction.id,
            demonBluffRoleIds: selectedRoleIds,
          },
          text,
        },
        nextMatch,
      );
      onClose();
    }
  };

  const canCommitCurrentStep = (() => {
    if (!activeAction) return false;
    switch (activeAction.kind) {
      case 'instant':
      case 'instant-minions':
        return true;
      case 'pick-player':
      case 'grant-award':
        return Boolean(selectedPlayerId);
      case 'pick-role':
      case 'pick-multi-roles':
        return selectedRoleIds.length > 0;
      case 'pick-player-then-role':
        return Boolean(selectedPlayerId && selectedRoleIds.length > 0);
      case 'custom-composer':
        return noteInput.trim().length > 0;
      default:
        return false;
    }
  })();

  return (
    <View testID="storyteller-action-sheet" style={styles.backdrop}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
      <View style={styles.sheetCard}>
        {/* Quiet Header */}
        <View style={styles.header}>
          {activeAction ? (
            <Pressable
              testID="st-step-back"
              accessibilityRole="button"
              accessibilityLabel="返回上一级"
              onPress={resetStep}
              style={styles.iconBtn}
            >
              <ChevronLeft size={17} strokeWidth={1.6} color={COLORS.silver} />
            </Pressable>
          ) : null}

          <Text style={styles.headerTitle} numberOfLines={1}>
            {activeAction ? activeAction.label : '说书人记录'}
          </Text>

          <Pressable
            testID="st-sheet-close"
            accessibilityRole="button"
            accessibilityLabel="关闭说书人菜单"
            onPress={onClose}
            style={styles.iconBtn}
          >
            <X size={16} strokeWidth={1.6} color={COLORS.silver} />
          </Pressable>
        </View>

        {!activeAction ? (
          <ScrollView
            style={styles.bodyScroll}
            contentContainerStyle={styles.bodyScrollContent}
            showsVerticalScrollIndicator={false}
          >
            {STORYTELLER_RECORD_SECTIONS.map((section) => (
              <View key={section.id} style={styles.sectionBlock}>
                <Text style={styles.sectionTitle}>{section.label}</Text>

                <View style={styles.openList}>
                  {section.actions.map((action, idx) => {
                    const isHighlighted = action.id === 'st-use-role-ability';
                    const isLast = idx === section.actions.length - 1;
                    return (
                      <Pressable
                        key={action.id}
                        testID={action.id}
                        accessibilityRole="button"
                        onPress={() => handleSelectMenuAction(action)}
                        style={({ pressed }) => [
                          styles.actionRow,
                          !isLast ? styles.actionRowBorder : null,
                          isHighlighted ? styles.actionRowHighlighted : null,
                          pressed ? styles.pressed : null,
                        ]}
                      >
                        <View
                          style={[
                            styles.actionLeadRail,
                            isHighlighted ? styles.actionLeadRailActive : null,
                          ]}
                        />
                        {renderActionIcon(action, isHighlighted)}
                        <Text
                          style={[
                            styles.actionLabel,
                            isHighlighted ? styles.actionLabelHighlighted : null,
                          ]}
                          numberOfLines={1}
                        >
                          {action.label}
                        </Text>
                        <ChevronRight
                          size={15}
                          strokeWidth={1.6}
                          color={
                            isHighlighted ? COLORS.klein : COLORS.inkMuted
                          }
                        />
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ))}
          </ScrollView>
        ) : (
          <>
            <ScrollView
              style={styles.bodyScroll}
              contentContainerStyle={styles.bodyScrollContent}
              showsVerticalScrollIndicator={false}
            >
              {/* Optional Recipient Selector */}
              {activeAction.supportsRecipient ? (
                <View style={styles.sectionBlock}>
                  <Text style={TYPOGRAPHY.overline}>
                    告知对象（可选，默认「玩家」）
                  </Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.chipRow}
                  >
                    <Pressable
                      onPress={() => setSelectedRecipientId(null)}
                      style={[
                        styles.smallChip,
                        selectedRecipientId === null
                          ? styles.smallChipActive
                          : null,
                      ]}
                    >
                      <Text
                        style={[
                          styles.smallChipText,
                          selectedRecipientId === null
                            ? styles.smallChipTextActive
                            : null,
                        ]}
                      >
                        默认玩家
                      </Text>
                    </Pressable>
                    {allPlayers.map((p) => {
                      const active = selectedRecipientId === p.id;
                      return (
                        <Pressable
                          key={p.id}
                          onPress={() => setSelectedRecipientId(p.id)}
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

              {/* Player Grid */}
              {activeAction.kind === 'pick-player' ||
              activeAction.kind === 'pick-player-then-role' ||
              activeAction.kind === 'grant-award' ? (
                <View style={styles.sectionBlock}>
                  <Text style={TYPOGRAPHY.overline}>
                    {activeAction.playerPrompt ?? '选择目标玩家'}
                  </Text>
                  <View style={styles.seatGrid}>
                    {allPlayers.map((p) => {
                      const active = selectedPlayerId === p.id;
                      const resolved = resolveSeatRoles(
                        p,
                        match.script.roles,
                        'zh-CN',
                      );
                      return (
                        <Pressable
                          key={p.id}
                          testID={`st-seat-${p.id}`}
                          onPress={() => setSelectedPlayerId(p.id)}
                          style={[
                            styles.seatChip,
                            active ? styles.seatChipActive : null,
                          ]}
                        >
                          <Text style={styles.seatNum}>{p.seatIndex + 1}号</Text>
                          <Text style={styles.seatName} numberOfLines={1}>
                            {p.name}
                          </Text>
                          <Text
                            style={[
                              styles.seatRole,
                              {
                                color: getFactionColor(
                                  resolved.trueRole?.faction,
                                ),
                              },
                            ]}
                            numberOfLines={1}
                          >
                            {resolved.mainRole?.name ?? '未指派'}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ) : null}

              {/* Award Picker */}
              {activeAction.kind === 'grant-award' ? (
                <View style={styles.sectionBlock}>
                  <Text style={TYPOGRAPHY.overline}>选择颁发成就</Text>
                  <View style={styles.openList}>
                    {DEFAULT_CUSTOM_AWARDS.map((award, idx) => {
                      const active = selectedAwardId === award.id;
                      const isLast = idx === DEFAULT_CUSTOM_AWARDS.length - 1;
                      return (
                        <Pressable
                          key={award.id}
                          onPress={() => setSelectedAwardId(award.id)}
                          style={[
                            styles.awardRow,
                            !isLast ? styles.actionRowBorder : null,
                            active ? styles.awardRowActive : null,
                          ]}
                        >
                          <Text style={styles.awardName}>{award.name}</Text>
                          <Text style={styles.awardDesc} numberOfLines={1}>
                            {award.description}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  <TextInput
                    value={noteInput}
                    onChangeText={setNoteInput}
                    placeholder="颁奖词 / 备注（可选）"
                    placeholderTextColor={COLORS.inkMuted}
                    style={styles.textInput}
                  />
                </View>
              ) : null}

              {/* Role Picker */}
              {activeAction.kind === 'pick-role' ||
              activeAction.kind === 'pick-player-then-role' ||
              activeAction.kind === 'pick-multi-roles' ? (
                <View style={styles.sectionBlock}>
                  <View style={styles.roleHeadRow}>
                    <Text style={TYPOGRAPHY.overline}>
                      {activeAction.rolePrompt ?? '选择角色'}
                    </Text>
                    <Pressable
                      onPress={() => setUseAllOfficial((prev) => !prev)}
                      style={styles.catalogToggle}
                    >
                      <Text style={styles.catalogToggleText}>
                        {useAllOfficial ? '切回本局剧本' : '205官方全库'}
                      </Text>
                    </Pressable>
                  </View>

                  <View style={styles.searchBox}>
                    <Search size={14} color={COLORS.inkMuted} />
                    <TextInput
                      testID="st-role-search"
                      value={roleSearch}
                      onChangeText={setRoleSearch}
                      placeholder="搜索角色名..."
                      placeholderTextColor={COLORS.inkMuted}
                      style={styles.searchInput}
                    />
                  </View>

                  <View style={styles.roleGrid}>
                    {filteredRoles.slice(0, 48).map((r) => {
                      const isPicked = selectedRoleIds.includes(r.id);
                      const zh = localizeRoleName(r, 'zh-CN');
                      const max =
                        activeAction.kind === 'pick-multi-roles'
                          ? (activeAction.maxRoles ?? 3)
                          : 1;
                      return (
                        <Pressable
                          key={r.id}
                          testID={`st-role-${r.id}`}
                          onPress={() => toggleMultiRole(r.id, max)}
                          style={[
                            styles.roleChip,
                            isPicked ? styles.roleChipActive : null,
                          ]}
                        >
                          <RoleMedallion
                            size={26}
                            roleName={zh}
                            faction={r.faction}
                            imageUrl={r.imageUrl}
                            selected={isPicked}
                            onDarkDial={false}
                          />
                          <View style={styles.roleChipTexts}>
                            <Text
                              style={[
                                styles.roleChipName,
                                { color: getFactionColor(r.faction) },
                              ]}
                              numberOfLines={1}
                            >
                              {zh}
                            </Text>
                            <Text style={styles.roleChipFaction}>
                              {getFactionLabel(r.faction)}
                            </Text>
                          </View>
                        </Pressable>
                      );
                    })}
                  </View>

                  {/* Official Quick Abilities Expansion for st-use-role-ability */}
                  {activeAction.id === 'st-use-role-ability' &&
                  pickedUseAbilityRole ? (
                    <View
                      testID="st-role-abilities-panel"
                      style={styles.roleAbilityPanel}
                    >
                      <View style={styles.roleAbilityHead}>
                        <Text style={TYPOGRAPHY.overline}>
                          {localizeRoleName(pickedUseAbilityRole, 'zh-CN')}{' '}
                          官方快捷能力
                        </Text>
                        <Text style={styles.roleAbilityCount}>
                          {useAbilitySuggestions.length} 项
                        </Text>
                      </View>
                      <View style={styles.openList}>
                        {useAbilitySuggestions.map((sug, idx) => {
                          const isLast =
                            idx === useAbilitySuggestions.length - 1;
                          return (
                            <Pressable
                              key={sug.id}
                              testID={`st-role-ability-item-${idx}`}
                              onPress={() => {
                                if (sug.action.kind === 'instant-snippet') {
                                  const text = `${sug.action.buildSnippet('说书人')}。`;
                                  onCommitEvent({
                                    id: makeEventId('st-role'),
                                    typeId: 'custom',
                                    phaseId: phase.id,
                                    at: new Date().toISOString(),
                                    payload: {
                                      storytellerActionId:
                                        'st-use-role-ability',
                                      roleId: pickedUseAbilityRole.id,
                                      quickActionId: sug.id,
                                    },
                                    text,
                                  });
                                  onClose();
                                } else {
                                  onClose();
                                  onLaunchAbilityAction?.({
                                    role: pickedUseAbilityRole,
                                    suggestion: sug,
                                  });
                                }
                              }}
                              style={[
                                styles.roleAbilityItem,
                                !isLast ? styles.actionRowBorder : null,
                              ]}
                            >
                              <View style={styles.roleAbilityTexts}>
                                <Text
                                  style={styles.roleAbilityLabel}
                                  numberOfLines={1}
                                >
                                  {sug.label}
                                </Text>
                                {sug.hint ? (
                                  <Text
                                    style={styles.roleAbilityHint}
                                    numberOfLines={1}
                                  >
                                    {sug.hint}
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
                  ) : null}
                </View>
              ) : null}

              {/* Minions Auto Preview */}
              {activeAction.kind === 'instant-minions' ? (
                <View style={styles.infoNote}>
                  <Text style={styles.infoNoteText}>
                    将自动列举当前场上全部爪牙座位，并记入「说书人告知爪牙名单」。
                  </Text>
                </View>
              ) : null}

              {/* Freeform Custom Storyteller Log */}
              {activeAction.kind === 'custom-composer' ? (
                <View style={styles.sectionBlock}>
                  <Text style={TYPOGRAPHY.overline}>自定义说书人事件</Text>
                  <TextInput
                    testID="st-custom-input"
                    value={noteInput}
                    onChangeText={setNoteInput}
                    placeholder="输入说书人裁决或事件说明..."
                    placeholderTextColor={COLORS.inkMuted}
                    multiline
                    style={[styles.textInput, styles.textArea]}
                  />
                </View>
              ) : null}
            </ScrollView>

            <View style={styles.footer}>
              <WaxSealButton
                testID={
                  activeAction.id === 'st-use-role-ability'
                    ? 'st-use-role-direct-commit'
                    : 'st-step-commit'
                }
                label={
                  activeAction.id === 'st-change-player-role'
                    ? '打开该座角色调整'
                    : activeAction.id === 'st-use-role-ability' &&
                        pickedUseAbilityRole
                      ? `直接记下：使用了 ${localizeRoleName(pickedUseAbilityRole, 'zh-CN')} 的能力`
                      : '确认写入日志'
                }
                variant={
                  activeAction.statusEffect === 'dead' ? 'danger' : 'klein'
                }
                fullWidth
                disabled={!canCommitCurrentStep}
                onPress={handleCommitStep}
              />
            </View>
          </>
        )}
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
    gap: 8,
    paddingHorizontal: SPACING.lg,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.ink,
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: RADII.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    flex: 1,
    fontFamily: FONTS.display,
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.ink,
  },
  bodyScroll: {
    maxHeight: 500,
  },
  bodyScrollContent: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    gap: SPACING.lg,
  },
  sectionBlock: {
    gap: 8,
  },
  sectionTitle: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 1,
    color: COLORS.ink,
  },
  openList: {
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingRight: 2,
    minHeight: 44,
  },
  actionRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  actionRowHighlighted: {
    backgroundColor: COLORS.kleinTint,
  },
  actionLeadRail: {
    width: 2.5,
    height: 18,
    borderRadius: RADII.xs,
    backgroundColor: 'transparent',
  },
  actionLeadRailActive: {
    backgroundColor: COLORS.klein,
  },
  actionLabel: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.ink,
  },
  actionLabelHighlighted: {
    color: COLORS.klein,
    fontWeight: '600',
  },
  chipRow: {
    gap: 6,
  },
  smallChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.lineStrong,
  },
  smallChipActive: {
    backgroundColor: COLORS.kleinTint,
    borderColor: COLORS.klein,
  },
  smallChipText: {
    fontFamily: FONTS.body,
    fontSize: 11,
    color: COLORS.inkSecondary,
  },
  smallChipTextActive: {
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
    paddingVertical: 6,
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
  seatRole: {
    fontFamily: FONTS.body,
    fontSize: 10,
    fontWeight: '500',
  },
  roleHeadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  catalogToggle: {
    paddingVertical: 2,
  },
  catalogToggleText: {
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
  roleGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  roleChip: {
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
  roleChipActive: {
    backgroundColor: COLORS.kleinTint,
    borderColor: COLORS.klein,
  },
  roleChipTexts: {
    flex: 1,
    gap: 1,
  },
  roleChipName: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
  },
  roleChipFaction: {
    fontFamily: FONTS.body,
    fontSize: 10,
    color: COLORS.inkSecondary,
  },
  roleAbilityPanel: {
    marginTop: 8,
    gap: 6,
  },
  roleAbilityHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  roleAbilityCount: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  roleAbilityItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
  },
  roleAbilityTexts: {
    flex: 1,
    gap: 2,
  },
  roleAbilityLabel: {
    fontFamily: FONTS.display,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.ink,
  },
  roleAbilityHint: {
    fontFamily: FONTS.body,
    fontSize: 11,
    color: COLORS.inkSecondary,
  },
  awardRow: {
    paddingVertical: 10,
    paddingHorizontal: 6,
    gap: 2,
  },
  awardRowActive: {
    backgroundColor: COLORS.kleinTint,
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
  infoNote: {
    borderLeftWidth: 2,
    borderLeftColor: COLORS.klein,
    paddingLeft: 10,
    paddingVertical: 2,
  },
  infoNoteText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 19,
    color: COLORS.inkSecondary,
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
    paddingTop: 10,
    textAlignVertical: 'top',
  },
  footer: {
    paddingHorizontal: SPACING.lg,
    paddingTop: 10,
    paddingBottom: SPACING.lg,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
  },
  pressed: {
    opacity: 0.78,
  },
});
