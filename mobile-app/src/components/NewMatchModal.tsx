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
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BookOpen, Minus, Plus, X } from 'lucide-react-native';
import {
  createEmptyMatch,
  officialRoleLibrary,
  type Match,
  type MatchInitialPhaseMode,
  type OfficialEditionId,
  type SavedCustomScript,
  type ScriptSnapshot,
} from '../core/sharedEngine';
import {
  mobileMatchStore,
  useMobileMatches,
  type MobileMatchStore,
} from '../storage/matchStore';
import {
  formatDefaultPlayerName,
  mobileSettingsStore,
  useMobileSettings,
  type DefaultPlayerNameTemplate,
} from '../storage/mobileSettingsStore';
import { triggerHaptic } from '../motion/haptics';
import {
  ClocktowerCrestIcon,
  GothicBadge,
  WaxSealButton,
} from './TarotPrimitives';
import {
  COLORS,
  FONTS,
  RADII,
  SPACING,
  TYPOGRAPHY,
} from '../theme/gothicTarot';

const MIN_PLAYER_COUNT = 5;
const MAX_PLAYER_COUNT = 20;
const QUICK_PLAYER_COUNTS = [8, 10, 12, 15] as const;

interface ScriptChoiceItem {
  id: string;
  name: string;
  subtitle: string;
  roleCount: number;
  kind: 'official' | 'collection' | 'custom';
  pinned?: boolean;
  editionId?: OfficialEditionId;
  customScript?: SavedCustomScript;
  snapshotOverride?: ScriptSnapshot;
}

export interface InitialSelectedScript {
  id?: string;
  snapshot: ScriptSnapshot;
  customScript?: SavedCustomScript;
}

export interface NewMatchModalProps {
  visible: boolean;
  onClose: () => void;
  onCreated: (match: Match) => void;
  customScripts?: readonly SavedCustomScript[];
  initialScriptId?: string;
  initialSelectedScript?: InitialSelectedScript | null;
  initialPlayerCount?: number;
  onOpenScriptLibrary?: () => void;
  store?: MobileMatchStore;
}

function clampPlayerCount(count: number): number {
  return Math.max(
    MIN_PLAYER_COUNT,
    Math.min(MAX_PLAYER_COUNT, Math.round(count)),
  );
}

function getStandardSetupHint(count: number): string {
  const table: Record<number, [number, number, number, number]> = {
    5: [3, 0, 1, 1],
    6: [3, 1, 1, 1],
    7: [5, 0, 1, 1],
    8: [5, 1, 1, 1],
    9: [5, 2, 1, 1],
    10: [7, 0, 2, 1],
    11: [7, 1, 2, 1],
    12: [7, 2, 2, 1],
    13: [9, 0, 3, 1],
    14: [9, 1, 3, 1],
    15: [9, 2, 3, 1],
  };
  const baseCount = Math.min(15, Math.max(5, count));
  const [townsfolk, outsider, minion, demon] = table[baseCount] ?? [7, 2, 2, 1];
  const travelers = Math.max(0, count - 15);
  return travelers > 0
    ? `${townsfolk} 镇民 · ${outsider} 外来者 · ${minion} 爪牙 · ${demon} 恶魔 · ${travelers} 旅行者`
    : `${townsfolk} 镇民 · ${outsider} 外来者 · ${minion} 爪牙 · ${demon} 恶魔`;
}

function mapSettingPhaseMode(
  mode: 'setup-only' | 'night-1',
): MatchInitialPhaseMode {
  return mode === 'night-1' ? 'night1-only' : 'setup-only';
}

function resizeSeatNames(
  prev: readonly string[],
  nextCount: number,
  template: DefaultPlayerNameTemplate,
): string[] {
  const out: string[] = [];
  for (let i = 0; i < nextCount; i += 1) {
    out.push(prev[i] ?? formatDefaultPlayerName(i + 1, template));
  }
  return out;
}

function NewMatchModalContent({
  onClose,
  onCreated,
  customScripts: customScriptsProp,
  initialScriptId = 'tb',
  initialSelectedScript = null,
  initialPlayerCount,
  onOpenScriptLibrary,
  store = mobileMatchStore,
  requestCloseRef,
}: Omit<NewMatchModalProps, 'visible'> & {
  requestCloseRef: React.MutableRefObject<() => void>;
}) {
  const insets = useSafeAreaInsets();
  const { customScripts: storeCustomScripts } = useMobileMatches(store);
  const settings = useMobileSettings(mobileSettingsStore);
  const customScripts = customScriptsProp ?? storeCustomScripts;

  const { scriptChoices, resolvedInitialId } = useMemo<{
    scriptChoices: ScriptChoiceItem[];
    resolvedInitialId: string;
  }>(() => {
    const customItems: ScriptChoiceItem[] = customScripts.map((script) => ({
      id: script.id,
      name: script.name,
      subtitle: script.version
        ? `自定义剧本 · ${script.version}`
        : '本地自定义剧本',
      roleCount: script.snapshot.roles.length,
      kind: 'custom',
      pinned: Boolean(script.pinned),
      customScript: script,
    }));

    const officialItems: ScriptChoiceItem[] = officialRoleLibrary
      .listEditions('zh-CN')
      .map((ed) => ({
        id: ed.id,
        name: ed.name,
        subtitle:
          ed.id === 'all-roles'
            ? '收录全部官方角色，自由检索指派'
            : ed.summary,
        roleCount: ed.roleIds.length,
        kind: ed.id === 'all-roles' ? 'collection' : 'official',
        editionId: ed.id,
      }));

    const combined: ScriptChoiceItem[] = [...customItems, ...officialItems];

    let initialId = combined.some((item) => item.id === initialScriptId)
      ? initialScriptId
      : (combined[0]?.id ?? 'tb');

    if (initialSelectedScript) {
      const candidateIds = [
        initialSelectedScript.id,
        initialSelectedScript.customScript?.id,
        initialSelectedScript.snapshot.origin.kind === 'official-library'
          ? initialSelectedScript.snapshot.origin.editionId
          : undefined,
        initialSelectedScript.snapshot.id,
      ].filter((v): v is string => typeof v === 'string' && v.trim().length > 0);

      const matched = candidateIds
        .map((cid) => combined.find((item) => item.id === cid))
        .find((item): item is ScriptChoiceItem => Boolean(item));

      if (matched) {
        initialId = matched.id;
      } else {
        const syntheticId =
          candidateIds[0] ?? 'selected-custom-script';
        combined.unshift({
          id: syntheticId,
          name:
            initialSelectedScript.customScript?.name ??
            initialSelectedScript.snapshot.name,
          subtitle: initialSelectedScript.snapshot.version
            ? `已选剧本 · ${initialSelectedScript.snapshot.version}`
            : '来自剧本库',
          roleCount: initialSelectedScript.snapshot.roles.length,
          kind: 'custom',
          pinned: Boolean(initialSelectedScript.customScript?.pinned),
          customScript: initialSelectedScript.customScript,
          snapshotOverride: initialSelectedScript.snapshot,
        });
        initialId = syntheticId;
      }
    }

    return { scriptChoices: combined, resolvedInitialId: initialId };
  }, [customScripts, initialScriptId, initialSelectedScript]);

  const [manualSelection, setManualSelection] = useState<{
    forInitial: InitialSelectedScript | null;
    scriptId: string;
  } | null>(null);

  const selectedScriptId =
    manualSelection && manualSelection.forInitial === initialSelectedScript
      ? manualSelection.scriptId
      : resolvedInitialId;
  const resolvedDefaultCount = clampPlayerCount(
    initialPlayerCount ?? settings.defaultSeatCount,
  );
  const nameTemplate = settings.defaultPlayerNameTemplate;
  const [playerCount, setPlayerCount] = useState<number>(resolvedDefaultCount);
  const [title, setTitle] = useState<string>('');
  const [seatNames, setSeatNames] = useState<string[]>(() =>
    resizeSeatNames([], resolvedDefaultCount, nameTemplate),
  );
  const [phaseMode, setPhaseMode] = useState<MatchInitialPhaseMode>(() =>
    mapSettingPhaseMode(settings.initialPhaseMode),
  );
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState<boolean>(false);

  const userModifiedDefaultsRef = useRef<boolean>(false);
  const hydratedAppliedRef = useRef<boolean>(settings.initialized);
  const submittingRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(true);
  const submitTokenRef = useRef<number>(0);

  useEffect(() => {
    if (
      !settings.initialized ||
      hydratedAppliedRef.current ||
      userModifiedDefaultsRef.current
    ) {
      return;
    }
    hydratedAppliedRef.current = true;
    const nextCount = clampPlayerCount(
      initialPlayerCount ?? settings.defaultSeatCount,
    );
    setPlayerCount(nextCount);
    setSeatNames(resizeSeatNames([], nextCount, settings.defaultPlayerNameTemplate));
    setPhaseMode(mapSettingPhaseMode(settings.initialPhaseMode));
  }, [
    initialPlayerCount,
    settings.defaultPlayerNameTemplate,
    settings.defaultSeatCount,
    settings.initialPhaseMode,
    settings.initialized,
  ]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      submitTokenRef.current += 1;
      submittingRef.current = false;
    };
  }, []);

  const selectedScript =
    scriptChoices.find((item) => item.id === selectedScriptId) ??
    scriptChoices[0]!;

  const isDirty = useMemo(() => {
    if (title.trim().length > 0) return true;
    for (let i = 0; i < playerCount; i += 1) {
      const expected = formatDefaultPlayerName(i + 1, nameTemplate);
      if ((seatNames[i] ?? expected) !== expected) {
        return true;
      }
    }
    return false;
  }, [nameTemplate, playerCount, seatNames, title]);

  const forceClose = useCallback(() => {
    submitTokenRef.current += 1;
    mountedRef.current = false;
    submittingRef.current = false;
    onClose();
  }, [onClose]);

  const handleRequestClose = useCallback(() => {
    if (submitting || submittingRef.current) {
      triggerHaptic('warning');
      return;
    }
    if (isDirty) {
      triggerHaptic('selection');
      setShowDiscardConfirm(true);
      return;
    }
    triggerHaptic('selection');
    forceClose();
  }, [forceClose, isDirty, submitting]);

  const handleBusyCancel = useCallback(() => {
    triggerHaptic('warning');
    forceClose();
  }, [forceClose]);

  useEffect(() => {
    requestCloseRef.current = handleRequestClose;
  }, [handleRequestClose, requestCloseRef]);

  const updatePlayerCount = (next: number) => {
    userModifiedDefaultsRef.current = true;
    const clamped = clampPlayerCount(next);
    if (clamped !== playerCount) {
      triggerHaptic('selection');
    }
    setPlayerCount(clamped);
    setSeatNames((prev) => resizeSeatNames(prev, clamped, nameTemplate));
  };

  const handleSeatNameChange = (index: number, value: string) => {
    userModifiedDefaultsRef.current = true;
    setShowDiscardConfirm(false);
    setSeatNames((prev) => {
      const next = prev.slice();
      next[index] = value;
      return next;
    });
  };

  const handleSubmit = async () => {
    if (submittingRef.current || submitting) return;
    submittingRef.current = true;
    const token = ++submitTokenRef.current;
    let committed = false;
    setSubmitting(true);
    setShowDiscardConfirm(false);
    setErrorText(null);
    try {
      let snapshot: ScriptSnapshot;
      if (selectedScript.snapshotOverride) {
        snapshot = selectedScript.snapshotOverride;
      } else if (selectedScript.customScript) {
        snapshot = selectedScript.customScript.snapshot;
      } else {
        snapshot = officialRoleLibrary.buildEditionSnapshot(
          selectedScript.editionId ?? 'tb',
          'zh-CN',
        );
      }

      const finalNames = seatNames.slice(0, playerCount).map((raw, idx) => {
        const cleaned = raw.trim();
        return cleaned.length > 0
          ? cleaned
          : formatDefaultPlayerName(idx + 1, nameTemplate);
      });
      const resolvedTitle =
        title.trim() || `${selectedScript.name} ${playerCount} 人局`;

      const match = createEmptyMatch({
        title: resolvedTitle,
        script: snapshot,
        initialSeatNames: finalNames,
        initialPhaseMode: phaseMode,
      });

      if (!mountedRef.current || submitTokenRef.current !== token) return;
      await store.saveMatch(match);
      if (!mountedRef.current || submitTokenRef.current !== token) return;
      await store.setActiveMatchId(match.id);
      if (!mountedRef.current || submitTokenRef.current !== token) return;
      committed = true;
      onCreated(match);
    } catch (err) {
      if (mountedRef.current && submitTokenRef.current === token) {
        setErrorText(err instanceof Error ? err.message : '建桌保存失败，请重试');
      }
    } finally {
      if (!committed) {
        submittingRef.current = false;
        if (mountedRef.current && submitTokenRef.current === token) {
          setSubmitting(false);
        }
      }
    }
  };

  const bottomPad = Math.max(insets.bottom, SPACING.lg);

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={
        Platform.OS === 'android' ? Math.max(insets.top, 24) : 0
      }
      style={styles.backdrop}
    >
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={handleRequestClose}
      />
      <View
        testID="new-match-modal"
        style={[
          styles.sheet,
          { paddingTop: Math.max(insets.top, SPACING.sm) },
        ]}
      >
        {/* Quiet Top Header (no verbose subtitle) */}
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <ClocktowerCrestIcon size={20} color={COLORS.ink} />
            <Text style={styles.headerTitle}>开局建桌</Text>
          </View>
          <Pressable
            testID="new-match-close"
            accessibilityRole="button"
            accessibilityLabel="关闭建桌弹窗"
            onPress={handleRequestClose}
            style={({ pressed }) => [
              styles.closeButton,
              pressed ? styles.pressed : null,
            ]}
          >
            <X size={18} strokeWidth={1.6} color={COLORS.silver} />
          </Pressable>
        </View>

        {submitting ? (
          <View testID="modal-busy-bar" style={styles.busyBar}>
            <Text style={styles.busyBarText}>正在创建并保存对局，请稍候…</Text>
            <Pressable
              testID="modal-busy-cancel-btn"
              accessibilityRole="button"
              accessibilityLabel="取消建桌并关闭"
              onPress={handleBusyCancel}
              style={({ pressed }) => [
                styles.busyCancelBtn,
                pressed ? styles.pressed : null,
              ]}
            >
              <Text style={styles.busyCancelBtnText}>取消操作</Text>
            </Pressable>
          </View>
        ) : showDiscardConfirm && isDirty ? (
          <View testID="modal-discard-confirm" style={styles.discardBar}>
            <Text style={styles.discardBarText}>
              有未保存的建桌输入，确定放弃并关闭？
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
                onPress={forceClose}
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

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Section 1: Open Script List (custom scripts surfaced on top with Klein wireframe badge) */}
          <View style={styles.sectionBlock}>
            <View style={styles.sectionHeaderRow}>
              <Text style={TYPOGRAPHY.overline}>选择剧本</Text>
              <View style={styles.sectionHeaderRight}>
                <Text style={styles.sectionMeta}>{scriptChoices.length} 套</Text>
                {onOpenScriptLibrary ? (
                  <Pressable
                    testID="new-match-open-script-library"
                    accessibilityRole="button"
                    accessibilityLabel="管理或导入剧本"
                    onPress={onOpenScriptLibrary}
                    style={({ pressed }) => [
                      styles.manageScriptsBtn,
                      pressed ? styles.pressed : null,
                    ]}
                  >
                    <BookOpen
                      size={14}
                      strokeWidth={1.6}
                      color={COLORS.klein}
                    />
                    <Text style={styles.manageScriptsBtnText}>管理/导入</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>

            <View style={styles.openList}>
              {scriptChoices.map((item, idx) => {
                const isSelected = item.id === selectedScript.id;
                const isLast = idx === scriptChoices.length - 1;

                return (
                  <Pressable
                    key={item.id}
                    testID={`new-match-script-${item.id}`}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: isSelected }}
                    accessibilityLabel={item.name}
                    onPress={() => {
                      triggerHaptic('selection');
                      setManualSelection({
                        forInitial: initialSelectedScript,
                        scriptId: item.id,
                      });
                    }}
                    style={({ pressed }) => [
                      styles.scriptOption,
                      !isLast ? styles.rowBorder : null,
                      isSelected ? styles.scriptOptionSelected : null,
                      pressed ? styles.pressed : null,
                    ]}
                  >
                    <View
                      style={[
                        styles.selectionRail,
                        isSelected ? styles.selectionRailActive : null,
                      ]}
                    />
                    <View style={styles.scriptOptionMain}>
                      <View style={styles.scriptOptionTop}>
                        <Text
                          style={[
                            styles.scriptOptionName,
                            isSelected ? styles.scriptOptionNameSelected : null,
                          ]}
                          numberOfLines={1}
                        >
                          {item.name}
                        </Text>
                        {item.kind === 'custom' ? (
                          <View style={styles.customWireBadge}>
                            <Text style={styles.customWireBadgeText}>
                              自定义
                            </Text>
                          </View>
                        ) : item.kind === 'collection' ? (
                          <GothicBadge label="205" tone="gold" compact />
                        ) : null}
                      </View>
                      <Text style={styles.scriptOptionDesc} numberOfLines={1}>
                        {item.subtitle}
                      </Text>
                    </View>
                    <Text style={styles.scriptRoleCount}>
                      {item.roleCount} 角
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={styles.sectionDivider} />

          {/* Section 2: Flat Player Count Stepper */}
          <View style={styles.sectionBlock}>
            <View style={styles.sectionHeaderRow}>
              <Text style={TYPOGRAPHY.overline}>座次人数</Text>
              <Text style={styles.sectionMeta}>5–20 人</Text>
            </View>

            <View style={styles.stepperRow}>
              <Pressable
                testID="new-match-count-dec"
                accessibilityRole="button"
                accessibilityLabel="减少一名玩家"
                disabled={playerCount <= MIN_PLAYER_COUNT}
                onPress={() => updatePlayerCount(playerCount - 1)}
                style={({ pressed }) => [
                  styles.stepperBtn,
                  playerCount <= MIN_PLAYER_COUNT ? styles.disabledBtn : null,
                  pressed ? styles.pressed : null,
                ]}
              >
                <Minus size={16} strokeWidth={1.6} color={COLORS.silverBright} />
              </Pressable>

              <View style={styles.stepperValueWrap}>
                <Text style={styles.stepperValue}>{playerCount}</Text>
                <Text style={styles.stepperUnit}>人局</Text>
              </View>

              <Pressable
                testID="new-match-count-inc"
                accessibilityRole="button"
                accessibilityLabel="增加一名玩家"
                disabled={playerCount >= MAX_PLAYER_COUNT}
                onPress={() => updatePlayerCount(playerCount + 1)}
                style={({ pressed }) => [
                  styles.stepperBtn,
                  playerCount >= MAX_PLAYER_COUNT ? styles.disabledBtn : null,
                  pressed ? styles.pressed : null,
                ]}
              >
                <Plus size={16} strokeWidth={1.6} color={COLORS.silverBright} />
              </Pressable>
            </View>

            <Text style={styles.setupDistributionText}>
              {getStandardSetupHint(playerCount)}
            </Text>

            <View style={styles.quickCountRow}>
              {QUICK_PLAYER_COUNTS.map((count) => {
                const active = playerCount === count;
                return (
                  <Pressable
                    key={count}
                    testID={`new-match-count-${count}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={`${count} 人局`}
                    onPress={() => updatePlayerCount(count)}
                    style={({ pressed }) => [
                      styles.quickCountPill,
                      active ? styles.quickCountPillActive : null,
                      pressed ? styles.pressed : null,
                    ]}
                  >
                    <Text
                      style={[
                        styles.quickCountText,
                        active ? styles.quickCountTextActive : null,
                      ]}
                    >
                      {count} 人
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={styles.sectionDivider} />

          {/* Section 3: Initial Phase Mode */}
          <View style={styles.sectionBlock}>
            <Text style={TYPOGRAPHY.overline}>起始阶段</Text>

            <View style={styles.phaseModeRow}>
              <Pressable
                testID="new-match-phase-setup"
                accessibilityRole="radio"
                accessibilityState={{ selected: phaseMode === 'setup-only' }}
                onPress={() => {
                  userModifiedDefaultsRef.current = true;
                  triggerHaptic('selection');
                  setPhaseMode('setup-only');
                }}
                style={({ pressed }) => [
                  styles.phaseModeBtn,
                  phaseMode === 'setup-only' ? styles.phaseModeBtnActive : null,
                  pressed ? styles.pressed : null,
                ]}
              >
                <Text
                  style={[
                    styles.phaseModeTitle,
                    phaseMode === 'setup-only'
                      ? styles.phaseModeTitleActive
                      : null,
                  ]}
                >
                  从准备阶段开始
                </Text>
                <Text style={styles.phaseModeHint}>
                  先记录恶魔伪装与开局调整
                </Text>
              </Pressable>

              <Pressable
                testID="new-match-phase-night1"
                accessibilityRole="radio"
                accessibilityState={{ selected: phaseMode === 'night1-only' }}
                onPress={() => {
                  userModifiedDefaultsRef.current = true;
                  triggerHaptic('selection');
                  setPhaseMode('night1-only');
                }}
                style={({ pressed }) => [
                  styles.phaseModeBtn,
                  phaseMode === 'night1-only' ? styles.phaseModeBtnActive : null,
                  pressed ? styles.pressed : null,
                ]}
              >
                <Text
                  style={[
                    styles.phaseModeTitle,
                    phaseMode === 'night1-only'
                      ? styles.phaseModeTitleActive
                      : null,
                  ]}
                >
                  直接第 1 夜
                </Text>
                <Text style={styles.phaseModeHint}>跳过准备直接进入首夜</Text>
              </Pressable>
            </View>
          </View>

          <View style={styles.sectionDivider} />

          {/* Section 4: Match Title & Seat Nicknames */}
          <View style={styles.sectionBlock}>
            <Text style={TYPOGRAPHY.overline}>对局标题与座次名单</Text>

            <TextInput
              testID="new-match-title-input"
              value={title}
              onChangeText={(text) => {
                setShowDiscardConfirm(false);
                setTitle(text);
              }}
              placeholder={`${selectedScript.name} ${playerCount} 人局`}
              placeholderTextColor={COLORS.inkMuted}
              style={styles.titleInput}
              maxLength={48}
            />

            <View style={styles.seatGrid}>
              {seatNames.slice(0, playerCount).map((name, idx) => (
                <View key={idx} style={styles.seatInputCell}>
                  <Text style={styles.seatBadgeText}>{idx + 1}</Text>
                  <TextInput
                    testID={`new-match-seat-input-${idx + 1}`}
                    value={name}
                    onChangeText={(text) => handleSeatNameChange(idx, text)}
                    placeholder={formatDefaultPlayerName(idx + 1, nameTemplate)}
                    placeholderTextColor={COLORS.inkMuted}
                    style={styles.seatInput}
                    maxLength={18}
                  />
                </View>
              ))}
            </View>
          </View>

          {errorText ? (
            <Text style={styles.errorText}>{errorText}</Text>
          ) : null}
        </ScrollView>

        {/* Sticky Footer CTA */}
        <View style={[styles.footer, { paddingBottom: bottomPad }]}>
          <WaxSealButton
            testID="new-match-submit"
            label={submitting ? '正在建桌…' : '开局入座'}
            variant="klein"
            fullWidth
            disabled={submitting}
            onPress={() => {
              void handleSubmit();
            }}
          />
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

/**
 * Full-height architectural marble modal for creating and persisting a new local match.
 */
export function NewMatchModal({
  visible,
  onClose,
  onCreated,
  customScripts,
  initialScriptId,
  initialSelectedScript,
  initialPlayerCount,
  onOpenScriptLibrary,
  store,
}: NewMatchModalProps) {
  const requestCloseRef = useRef<() => void>(onClose);
  useEffect(() => {
    if (!visible) {
      requestCloseRef.current = onClose;
    }
  }, [onClose, visible]);

  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      animationType="slide"
      onRequestClose={() => requestCloseRef.current()}
    >
      {visible ? (
        <NewMatchModalContent
          onClose={onClose}
          onCreated={onCreated}
          customScripts={customScripts}
          initialScriptId={initialScriptId}
          initialSelectedScript={initialSelectedScript}
          initialPlayerCount={initialPlayerCount}
          onOpenScriptLibrary={onOpenScriptLibrary}
          store={store}
          requestCloseRef={requestCloseRef}
        />
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: COLORS.scrim,
    justifyContent: 'flex-end',
  },
  sheet: {
    flex: 1,
    marginTop: 24,
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: RADII.sm,
    borderTopRightRadius: RADII.sm,
    borderWidth: 1.5,
    borderBottomWidth: 0,
    borderColor: COLORS.ink,
    overflow: 'hidden',
  },
  header: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.ink,
    backgroundColor: COLORS.surface,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  headerTitle: {
    fontFamily: FONTS.display,
    fontSize: 18,
    fontWeight: '600',
    color: COLORS.ink,
    letterSpacing: 0.4,
  },
  closeButton: {
    width: 44,
    height: 44,
    marginRight: -SPACING.sm,
    borderRadius: RADII.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.xxl,
    gap: SPACING.lg,
  },
  sectionBlock: {
    gap: SPACING.sm,
  },
  sectionDivider: {
    height: 1,
    backgroundColor: COLORS.hairline,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  sectionHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  sectionMeta: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  manageScriptsBtn: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.klein,
    backgroundColor: COLORS.surface,
  },
  manageScriptsBtnText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.klein,
  },
  customWireBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.klein,
    backgroundColor: COLORS.surface,
  },
  customWireBadgeText: {
    fontFamily: FONTS.body,
    fontSize: 10,
    fontWeight: '600',
    color: COLORS.klein,
    letterSpacing: 0.2,
  },
  openList: {
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
  },
  rowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  scriptOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingVertical: SPACING.md,
    paddingRight: SPACING.xs,
    minHeight: 52,
  },
  scriptOptionSelected: {
    backgroundColor: COLORS.kleinTint,
  },
  selectionRail: {
    width: 2,
    height: 28,
    borderRadius: RADII.xs,
    backgroundColor: 'transparent',
  },
  selectionRailActive: {
    backgroundColor: COLORS.klein,
  },
  scriptOptionMain: {
    flex: 1,
    gap: SPACING.xs,
  },
  scriptOptionTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  scriptOptionName: {
    fontFamily: FONTS.display,
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.ink,
    flexShrink: 1,
  },
  scriptOptionNameSelected: {
    color: COLORS.klein,
  },
  scriptOptionDesc: {
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.inkSecondary,
  },
  scriptRoleCount: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: SPACING.xs,
  },
  stepperBtn: {
    width: 44,
    height: 44,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabledBtn: {
    opacity: 0.42,
  },
  stepperValueWrap: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: SPACING.xs,
  },
  stepperValue: {
    fontFamily: FONTS.mono,
    fontSize: 28,
    fontWeight: '600',
    color: COLORS.silverBright,
    fontVariant: ['tabular-nums'],
  },
  stepperUnit: {
    fontFamily: FONTS.body,
    fontSize: 13,
    color: COLORS.inkSecondary,
  },
  setupDistributionText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.inkSecondary,
    textAlign: 'center',
  },
  quickCountRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginTop: SPACING.xs,
  },
  quickCountPill: {
    flex: 1,
    minHeight: 44,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickCountPillActive: {
    borderColor: COLORS.klein,
    backgroundColor: COLORS.kleinTint,
  },
  quickCountText: {
    fontFamily: FONTS.mono,
    fontSize: 13,
    fontWeight: '500',
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  quickCountTextActive: {
    color: COLORS.klein,
    fontWeight: '600',
  },
  phaseModeRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  phaseModeBtn: {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.md,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
    gap: SPACING.xs,
  },
  phaseModeBtnActive: {
    borderColor: COLORS.klein,
    backgroundColor: COLORS.kleinTint,
  },
  phaseModeTitle: {
    fontFamily: FONTS.display,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.ink,
  },
  phaseModeTitleActive: {
    color: COLORS.klein,
  },
  phaseModeHint: {
    fontFamily: FONTS.body,
    fontSize: 11,
    lineHeight: 16,
    color: COLORS.inkSecondary,
  },
  titleInput: {
    minHeight: 44,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
    paddingHorizontal: SPACING.md,
    fontFamily: FONTS.body,
    fontSize: 14,
    color: COLORS.ink,
  },
  seatGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  seatInputCell: {
    width: '48%',
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
    paddingHorizontal: SPACING.xs,
    minHeight: 44,
  },
  seatBadgeText: {
    width: 20,
    fontFamily: FONTS.mono,
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
    textAlign: 'right',
  },
  seatInput: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 13,
    color: COLORS.ink,
    paddingVertical: SPACING.sm,
  },
  errorText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.demon,
    textAlign: 'center',
  },
  footer: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
  },
  busyBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    backgroundColor: COLORS.kleinTint,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.klein,
  },
  busyBarText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.ink,
  },
  busyCancelBtn: {
    minHeight: 34,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.crimson,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  busyCancelBtnText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.crimson,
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
    opacity: 0.78,
  },
});
