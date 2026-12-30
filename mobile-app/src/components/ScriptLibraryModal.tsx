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
import {
  AlertCircle,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Pin,
  PinOff,
  Play,
  Trash2,
  Upload,
  X,
} from 'lucide-react-native';
import {
  localizeRoleName,
  officialRoleLibrary,
  parseTownsquareScriptText,
  resolveScriptAuthor,
  type FactionId,
  type OfficialEdition,
  type OfficialEditionId,
  type RoleDef,
  type SavedCustomScript,
  type ScriptSnapshot,
  type TownsquareParseOutcome,
} from '../core/sharedEngine';
import {
  mobileMatchStore,
  type MobileMatchStore,
} from '../storage/matchStore';
import { triggerHaptic } from '../motion/haptics';
import {
  ClocktowerCrestIcon,
  GothicBadge,
  RoleMedallion,
  WaxSealButton,
} from './TarotPrimitives';
import {
  COLORS,
  FONTS,
  RADII,
  SPACING,
  TYPOGRAPHY,
  getFactionColor,
  getFactionLabel,
} from '../theme/gothicTarot';

export type ScriptLibraryTab = 'custom' | 'official' | 'import';

export interface ScriptLibraryModalProps {
  visible: boolean;
  customScripts: readonly SavedCustomScript[];
  store?: MobileMatchStore;
  onClose: () => void;
  onUseScript?: (script: ScriptSnapshot, saved?: SavedCustomScript) => void;
  onScriptsChanged?: () => void;
  initialTab?: ScriptLibraryTab;
  testID?: string;
}

const FACTION_ORDER: readonly FactionId[] = [
  'townsfolk',
  'outsider',
  'minion',
  'demon',
  'traveler',
  'fabled',
  'loric',
  'unknown',
];

const FACTION_RANK: Record<FactionId, number> = {
  townsfolk: 0,
  outsider: 1,
  minion: 2,
  demon: 3,
  traveler: 4,
  fabled: 5,
  loric: 6,
  unknown: 7,
};

const FILTER_TABS: readonly { id: 'all' | FactionId; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'townsfolk', label: '镇民' },
  { id: 'outsider', label: '外来者' },
  { id: 'minion', label: '爪牙' },
  { id: 'demon', label: '恶魔' },
  { id: 'traveler', label: '旅行者' },
];

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function computeContentHash(snapshot: ScriptSnapshot): string {
  const roleSignature = snapshot.roles
    .map((r) => `${r.id}:${r.faction}:${r.name}:${r.ability ?? ''}`)
    .sort()
    .join('|');
  return fnv1aHex(roleSignature);
}

function buildStableCustomScriptId(
  name: string,
  contentHash: string,
): string {
  const normalizedName = name.trim().toLowerCase();
  const nameHash = fnv1aHex(`${normalizedName}#${contentHash}`);
  return `custom-script-${nameHash}-${contentHash}`;
}

function formatDateLabel(iso: string | undefined): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return iso.slice(0, 10) || '—';
  }
  const yyyy = parsed.getFullYear();
  const mm = String(parsed.getMonth() + 1).padStart(2, '0');
  const dd = String(parsed.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function sortCustomScriptsList(
  scripts: readonly SavedCustomScript[],
): SavedCustomScript[] {
  return scripts.slice().sort((a, b) => {
    const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
    if (pinDiff !== 0) return pinDiff;
    return b.updatedAt.localeCompare(a.updatedAt) || b.id.localeCompare(a.id);
  });
}

function sortRolesByFaction(roles: readonly RoleDef[]): RoleDef[] {
  return roles
    .slice()
    .sort((a, b) => (FACTION_RANK[a.faction] ?? 99) - (FACTION_RANK[b.faction] ?? 99));
}

function summarizeFactions(roles: readonly RoleDef[]): { faction: FactionId; count: number }[] {
  const counts = new Map<FactionId, number>();
  for (const role of roles) {
    counts.set(role.faction, (counts.get(role.faction) ?? 0) + 1);
  }
  return FACTION_ORDER.filter((f) => (counts.get(f) ?? 0) > 0).map((faction) => ({
    faction,
    count: counts.get(faction) ?? 0,
  }));
}

function getOfficialCategoryLabel(edition: OfficialEdition): string {
  if (edition.id === 'all-roles' || edition.category === 'collection') {
    return '205 全角色合集';
  }
  if (edition.category === 'teensyville') {
    return '微型剧本';
  }
  return '官方标准';
}

function stripJsonExtension(filename: string): string {
  return filename.replace(/\.json$/iu, '').trim();
}

interface RoleShelfProps {
  roles: readonly RoleDef[];
  testIDPrefix: string;
}

function ExpandedRoleShelf({ roles, testIDPrefix }: RoleShelfProps) {
  const [factionFilter, setFactionFilter] = useState<'all' | FactionId>('all');
  const sortedRoles = useMemo(() => sortRolesByFaction(roles), [roles]);
  const showFilter = sortedRoles.length > 18;

  const visibleRoles = useMemo(() => {
    if (factionFilter === 'all') return sortedRoles;
    return sortedRoles.filter((r) => r.faction === factionFilter);
  }, [sortedRoles, factionFilter]);

  const factionCounts = useMemo(() => {
    const map = new Map<FactionId, number>();
    for (const r of sortedRoles) {
      map.set(r.faction, (map.get(r.faction) ?? 0) + 1);
    }
    return map;
  }, [sortedRoles]);

  return (
    <View testID={`${testIDPrefix}-roles`} style={styles.roleShelf}>
      {showFilter ? (
        <ScrollView
          horizontal
          keyboardShouldPersistTaps="handled"
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.roleFilterRow}
        >
          {FILTER_TABS.map((tab) => {
            const count =
              tab.id === 'all'
                ? sortedRoles.length
                : (factionCounts.get(tab.id) ?? 0);
            if (tab.id !== 'all' && count === 0) return null;
            const active = factionFilter === tab.id;
            return (
              <Pressable
                key={tab.id}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => setFactionFilter(tab.id)}
                style={[
                  styles.roleFilterBtn,
                  active ? styles.roleFilterBtnActive : null,
                ]}
              >
                <Text
                  style={[
                    styles.roleFilterText,
                    active ? styles.roleFilterTextActive : null,
                  ]}
                >
                  {tab.label} ({count})
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}

      <View style={styles.roleGrid}>
        {visibleRoles.map((role, idx) => {
          const localizedName = localizeRoleName(role, 'zh-CN');
          const factionColor = getFactionColor(role.faction);
          return (
            <View key={`${role.id}-${idx}`} style={styles.roleCell}>
              <RoleMedallion
                roleName={localizedName}
                faction={role.faction}
                imageUrl={role.imageUrl}
                size={34}
              />
              <View style={styles.roleCellText}>
                <Text style={styles.roleCellName} numberOfLines={1}>
                  {localizedName}
                </Text>
                <Text
                  style={[styles.roleCellFaction, { color: factionColor }]}
                  numberOfLines={1}
                >
                  {getFactionLabel(role.faction)}
                </Text>
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
}

function ScriptLibraryModalContent({
  customScripts: customScriptsProp,
  store = mobileMatchStore,
  onClose,
  onUseScript,
  onScriptsChanged,
  initialTab = 'custom',
  testID = 'script-library-modal',
  requestCloseRef,
}: Omit<ScriptLibraryModalProps, 'visible'> & {
  requestCloseRef: React.MutableRefObject<() => void>;
}) {
  const insets = useSafeAreaInsets();
  const [activeTab, setActiveTab] = useState<ScriptLibraryTab>(initialTab);

  // Local optimistic overlay so saves/pins/deletes reflect immediately even before parent re-renders props.
  const [localUpserts, setLocalUpserts] = useState<
    Record<string, SavedCustomScript>
  >({});
  const [localDeletedIds, setLocalDeletedIds] = useState<readonly string[]>([]);

  const [expandedCustomIds, setExpandedCustomIds] = useState<
    Record<string, boolean>
  >({});
  const [expandedOfficialIds, setExpandedOfficialIds] = useState<
    Record<string, boolean>
  >({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);
  const [customTabFeedback, setCustomTabFeedback] = useState<string | null>(
    null,
  );

  // Import JSON tab state
  const [jsonText, setJsonText] = useState<string>('');
  const [scriptNameDraft, setScriptNameDraft] = useState<string>('');
  const [scriptNameEdited, setScriptNameEdited] = useState<boolean>(false);
  const [savingImport, setSavingImport] = useState<boolean>(false);
  const [importFeedback, setImportFeedback] = useState<{
    tone: 'ok' | 'error' | 'info';
    text: string;
  } | null>(null);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState<boolean>(false);

  const submittingRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(true);
  const opTokenRef = useRef<number>(0);
  const activeReaderRef = useRef<FileReader | null>(null);

  const abortActiveFileReader = useCallback(() => {
    const reader = activeReaderRef.current;
    activeReaderRef.current = null;
    if (reader) {
      try {
        reader.abort();
      } catch {
        // Ignore secondary FileReader abort errors
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      opTokenRef.current += 1;
      submittingRef.current = false;
      abortActiveFileReader();
    };
  }, [abortActiveFileReader]);

  const isBusy = savingImport || busyActionId !== null;
  const isDirty =
    jsonText.trim().length > 0 ||
    (scriptNameEdited && scriptNameDraft.trim().length > 0);

  const forceClose = useCallback(() => {
    opTokenRef.current += 1;
    mountedRef.current = false;
    submittingRef.current = false;
    abortActiveFileReader();
    onClose();
  }, [abortActiveFileReader, onClose]);

  const handleRequestClose = useCallback(() => {
    if (isBusy || submittingRef.current) {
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
  }, [forceClose, isBusy, isDirty]);

  const handleBusyCancel = useCallback(() => {
    triggerHaptic('warning');
    forceClose();
  }, [forceClose]);

  useEffect(() => {
    requestCloseRef.current = handleRequestClose;
  }, [handleRequestClose, requestCloseRef]);

  const officialEditions = useMemo(
    () => officialRoleLibrary.listEditions('zh-CN'),
    [],
  );

  const officialSnapshotCache = useMemo(() => {
    const map = new Map<OfficialEditionId, ScriptSnapshot>();
    for (const ed of officialEditions) {
      if (expandedOfficialIds[ed.id]) {
        map.set(ed.id, officialRoleLibrary.buildEditionSnapshot(ed.id, 'zh-CN'));
      }
    }
    return map;
  }, [officialEditions, expandedOfficialIds]);

  const effectiveCustomScripts = useMemo(() => {
    const deletedSet = new Set(localDeletedIds);
    const byId = new Map<string, SavedCustomScript>();
    for (const script of customScriptsProp) {
      if (!deletedSet.has(script.id)) {
        byId.set(script.id, script);
      }
    }
    for (const [id, upserted] of Object.entries(localUpserts)) {
      if (deletedSet.has(id)) continue;
      const existing = byId.get(id);
      if (!existing || upserted.updatedAt >= existing.updatedAt) {
        byId.set(id, upserted);
      }
    }
    return sortCustomScriptsList(Array.from(byId.values()));
  }, [customScriptsProp, localUpserts, localDeletedIds]);

  const parseOutcome = useMemo<TownsquareParseOutcome | null>(() => {
    const trimmed = jsonText.trim();
    if (!trimmed) return null;
    return parseTownsquareScriptText(trimmed);
  }, [jsonText]);

  const importStats = useMemo(() => {
    if (!parseOutcome || !parseOutcome.ok) return null;
    const roles = parseOutcome.snapshot.roles;
    let officialCount = 0;
    for (const role of roles) {
      if (role.source === 'official') {
        officialCount += 1;
      }
    }
    const customCount = roles.length - officialCount;
    const author = resolveScriptAuthor(parseOutcome.snapshot);
    const factions = summarizeFactions(roles);
    return {
      total: roles.length,
      officialCount,
      customCount,
      author,
      factions,
    };
  }, [parseOutcome]);

  const effectiveNameInputValue = scriptNameEdited
    ? scriptNameDraft
    : parseOutcome && parseOutcome.ok
      ? parseOutcome.snapshot.name
      : scriptNameDraft;

  const handleJsonChange = (next: string) => {
    setJsonText(next);
    setImportFeedback(null);
    setShowDiscardConfirm(false);
    if (!next.trim()) {
      setScriptNameDraft('');
      setScriptNameEdited(false);
    }
  };

  const applyJsonTextFromFile = (text: string, filename: string) => {
    setJsonText(text);
    setImportFeedback(null);
    const parsed = parseTownsquareScriptText(text.trim());
    if (parsed.ok) {
      const parsedName = parsed.snapshot.name.trim();
      const fallbackFromFile = stripJsonExtension(filename);
      if ((!parsedName || parsedName === '未命名脚本') && fallbackFromFile) {
        setScriptNameDraft(fallbackFromFile);
        setScriptNameEdited(true);
      } else {
        setScriptNameDraft(parsedName);
        setScriptNameEdited(false);
      }
      setImportFeedback({
        tone: 'info',
        text: `已载入文件 ${filename}`,
      });
    } else {
      setScriptNameEdited(false);
    }
  };

  const handlePickJsonFile = () => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') {
      setImportFeedback({
        tone: 'info',
        text: '当前平台请直接将剧本 JSON 粘贴至下方文本框。',
      });
      return;
    }

    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.style.display = 'none';

    const cleanup = () => {
      if (input.parentNode) {
        input.parentNode.removeChild(input);
      }
    };

    input.addEventListener('cancel', cleanup);
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file || !mountedRef.current) {
        cleanup();
        return;
      }
      abortActiveFileReader();
      const reader = new FileReader();
      activeReaderRef.current = reader;
      reader.onload = () => {
        const isCurrent =
          mountedRef.current && activeReaderRef.current === reader;
        if (activeReaderRef.current === reader) {
          activeReaderRef.current = null;
        }
        cleanup();
        if (!isCurrent) return;
        const content = typeof reader.result === 'string' ? reader.result : '';
        applyJsonTextFromFile(content, file.name);
      };
      reader.onerror = () => {
        const isCurrent =
          mountedRef.current && activeReaderRef.current === reader;
        if (activeReaderRef.current === reader) {
          activeReaderRef.current = null;
        }
        cleanup();
        if (!isCurrent) return;
        setImportFeedback({
          tone: 'error',
          text: '读取 JSON 文件失败，请检查文件或改用粘贴导入。',
        });
      };
      reader.onabort = () => {
        if (activeReaderRef.current === reader) {
          activeReaderRef.current = null;
        }
        cleanup();
      };
      reader.readAsText(file, 'utf-8');
    });

    document.body?.appendChild(input);
    input.click();
  };

  const handleSaveImportedScript = async () => {
    if (!parseOutcome || !parseOutcome.ok || savingImport || submittingRef.current) {
      return;
    }
    submittingRef.current = true;
    const token = ++opTokenRef.current;
    setSavingImport(true);
    setShowDiscardConfirm(false);
    setImportFeedback(null);

    try {
      const resolvedName =
        effectiveNameInputValue.trim() ||
        parseOutcome.snapshot.name.trim() ||
        '未命名脚本';
      const contentHash = computeContentHash(parseOutcome.snapshot);
      const stableId = buildStableCustomScriptId(resolvedName, contentHash);
      const existing = effectiveCustomScripts.find((s) => s.id === stableId);
      const now = new Date().toISOString();
      const version = parseOutcome.snapshot.version;

      const snapshot: ScriptSnapshot = {
        ...parseOutcome.snapshot,
        id: parseOutcome.snapshot.id || stableId,
        name: resolvedName,
        ...(version ? { version } : {}),
      };

      const savedRecord: SavedCustomScript = {
        id: stableId,
        name: resolvedName,
        ...(version ? { version } : {}),
        contentHash,
        pinned: existing?.pinned ?? false,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        rawJson: jsonText.trim(),
        snapshot,
      };

      await store.saveCustomScript(savedRecord);
      if (!mountedRef.current || opTokenRef.current !== token) return;
      setLocalDeletedIds((prev) => prev.filter((item) => item !== stableId));
      setLocalUpserts((prev) => ({ ...prev, [stableId]: savedRecord }));
      onScriptsChanged?.();

      setJsonText('');
      setScriptNameDraft('');
      setScriptNameEdited(false);
      setCustomTabFeedback(`已保存「${resolvedName}」至自定义剧本库`);
      setActiveTab('custom');
    } catch (err) {
      if (mountedRef.current && opTokenRef.current === token) {
        setImportFeedback({
          tone: 'error',
          text: err instanceof Error ? err.message : '保存剧本失败，请重试。',
        });
      }
    } finally {
      submittingRef.current = false;
      if (mountedRef.current && opTokenRef.current === token) {
        setSavingImport(false);
      }
    }
  };

  const handleTogglePin = async (script: SavedCustomScript) => {
    if (busyActionId || submittingRef.current) return;
    submittingRef.current = true;
    const token = ++opTokenRef.current;
    setBusyActionId(script.id);
    try {
      const updated: SavedCustomScript = {
        ...script,
        pinned: !script.pinned,
        updatedAt: new Date().toISOString(),
      };
      await store.saveCustomScript(updated);
      if (!mountedRef.current || opTokenRef.current !== token) return;
      triggerHaptic('selection');
      setLocalUpserts((prev) => ({ ...prev, [updated.id]: updated }));
      onScriptsChanged?.();
    } catch (err) {
      if (mountedRef.current && opTokenRef.current === token) {
        setCustomTabFeedback(
          err instanceof Error ? err.message : '更新置顶状态失败，请重试。',
        );
      }
    } finally {
      submittingRef.current = false;
      if (mountedRef.current && opTokenRef.current === token) {
        setBusyActionId(null);
      }
    }
  };

  const handleConfirmDelete = async (script: SavedCustomScript) => {
    if (busyActionId || submittingRef.current) return;
    submittingRef.current = true;
    const token = ++opTokenRef.current;
    setBusyActionId(script.id);
    try {
      await store.deleteCustomScript(script.id);
      if (!mountedRef.current || opTokenRef.current !== token) return;
      triggerHaptic('warning');
      setLocalDeletedIds((prev) =>
        prev.includes(script.id) ? prev : [...prev, script.id],
      );
      setLocalUpserts((prev) => {
        if (!(script.id in prev)) return prev;
        const next = { ...prev };
        delete next[script.id];
        return next;
      });
      setConfirmDeleteId(null);
      setCustomTabFeedback(`已删除「${script.name}」`);
      onScriptsChanged?.();
    } catch (err) {
      if (mountedRef.current && opTokenRef.current === token) {
        setCustomTabFeedback(
          err instanceof Error ? err.message : '删除剧本失败，请重试。',
        );
      }
    } finally {
      submittingRef.current = false;
      if (mountedRef.current && opTokenRef.current === token) {
        setBusyActionId(null);
      }
    }
  };

  const handleUseOfficialEdition = (editionId: OfficialEditionId) => {
    triggerHaptic('selection');
    const snapshot =
      officialSnapshotCache.get(editionId) ??
      officialRoleLibrary.buildEditionSnapshot(editionId, 'zh-CN');
    onUseScript?.(snapshot);
  };

  const toggleCustomExpanded = (id: string) => {
    triggerHaptic('selection');
    setExpandedCustomIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleOfficialExpanded = (id: OfficialEditionId) => {
    triggerHaptic('selection');
    setExpandedOfficialIds((prev) => ({ ...prev, [id]: !prev[id] }));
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
        testID={testID}
        style={[
          styles.sheet,
          { paddingTop: Math.max(insets.top, SPACING.sm) },
        ]}
      >
        {/* Top 2px Klein Blue architectural datum bar */}
        <View style={styles.topDatumBar} pointerEvents="none" />

        {/* Modal Header */}
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <ClocktowerCrestIcon size={20} color={COLORS.ink} />
            <Text style={styles.headerTitle}>剧本库</Text>
          </View>
          <Pressable
            testID="script-library-close"
            accessibilityRole="button"
            accessibilityLabel="关闭剧本库"
            onPress={handleRequestClose}
            style={({ pressed }) => [
              styles.closeButton,
              pressed ? styles.pressed : null,
            ]}
          >
            <X size={18} strokeWidth={1.6} color={COLORS.ink} />
          </Pressable>
        </View>

        {isBusy ? (
          <View testID="modal-busy-bar" style={styles.busyBar}>
            <Text style={styles.busyBarText}>
              {savingImport ? '正在保存自定义剧本…' : '正在更新剧本库数据…'}
            </Text>
            <Pressable
              testID="modal-busy-cancel-btn"
              accessibilityRole="button"
              accessibilityLabel="取消操作并关闭"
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
              有未保存的导入剧本内容，确定放弃并关闭？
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

        {/* Three-Tab Sharp Architectural Entablature Switcher */}
        <View style={styles.tabBar} accessibilityRole="tablist">
          {(
            [
              {
                key: 'custom' as const,
                label: `自定义剧本 (${effectiveCustomScripts.length})`,
              },
              {
                key: 'official' as const,
                label: `内置官方 (${officialEditions.length})`,
              },
              {
                key: 'import' as const,
                label: '导入 JSON',
              },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.key;
            return (
              <Pressable
                key={tab.key}
                testID={`script-library-tab-${tab.key}`}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                accessibilityLabel={tab.label}
                onPress={() => {
                  triggerHaptic('selection');
                  setActiveTab(tab.key);
                  setConfirmDeleteId(null);
                }}
                style={({ pressed }) => [
                  styles.tabButton,
                  active ? styles.tabButtonActive : null,
                  pressed ? styles.pressed : null,
                ]}
              >
                <Text
                  numberOfLines={1}
                  style={[
                    styles.tabLabel,
                    active ? styles.tabLabelActive : null,
                  ]}
                >
                  {tab.label}
                </Text>
                <View
                  style={[
                    styles.tabUnderline,
                    active ? styles.tabUnderlineActive : null,
                  ]}
                />
              </Pressable>
            );
          })}
        </View>

        {/* Scrollable Tab Body */}
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: bottomPad + SPACING.xl },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* TAB 1: CUSTOM SCRIPTS */}
          {activeTab === 'custom' ? (
            <View style={styles.tabPanel}>
              {customTabFeedback ? (
                <View style={styles.feedbackBar}>
                  <Check size={14} strokeWidth={1.6} color={COLORS.klein} />
                  <Text style={styles.feedbackText}>{customTabFeedback}</Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="关闭提示"
                    onPress={() => setCustomTabFeedback(null)}
                    style={styles.feedbackClose}
                  >
                    <X size={14} strokeWidth={1.6} color={COLORS.inkMuted} />
                  </Pressable>
                </View>
              ) : null}

              {effectiveCustomScripts.length === 0 ? (
                <View style={styles.emptyBlock}>
                  <BookOpen size={24} strokeWidth={1.6} color={COLORS.inkMuted} />
                  <Text style={styles.emptyTitle}>尚未保存自定义剧本</Text>
                  <Text style={styles.emptyDesc}>
                    支持导入 Townsquare 格式剧本 JSON，自动匹配官方角色并保留自定义能力文本。
                  </Text>
                  <WaxSealButton
                    testID="script-library-empty-import-btn"
                    label="前往导入 JSON"
                    variant="klein"
                    size="sm"
                    onPress={() => setActiveTab('import')}
                  />
                </View>
              ) : (
                effectiveCustomScripts.map((script) => {
                  const isExpanded = Boolean(expandedCustomIds[script.id]);
                  const isConfirmingDelete = confirmDeleteId === script.id;
                  const isBusy = busyActionId === script.id;
                  const author = resolveScriptAuthor(script.snapshot);

                  return (
                    <View
                      key={script.id}
                      testID={`script-custom-item-${script.id}`}
                      style={styles.scriptItem}
                    >
                      <View
                        style={[
                          styles.itemAccentRail,
                          script.pinned ? styles.itemAccentRailPinned : null,
                        ]}
                      />
                      <View style={styles.scriptItemInner}>
                        <View style={styles.scriptHeaderRow}>
                          <View style={styles.scriptTitleWrap}>
                            <View style={styles.scriptTitleLine}>
                              <Text
                                style={styles.scriptName}
                                numberOfLines={1}
                              >
                                {script.name}
                              </Text>
                              {script.pinned ? (
                                <GothicBadge label="置顶" tone="klein" compact />
                              ) : null}
                              {script.version ? (
                                <GothicBadge
                                  label={script.version}
                                  tone="muted"
                                  compact
                                />
                              ) : null}
                            </View>
                            <Text style={styles.scriptMetaLine} numberOfLines={1}>
                              {script.snapshot.roles.length} 个角色
                              {author ? ` · ${author}` : ''}
                              {` · 更新于 ${formatDateLabel(script.updatedAt)}`}
                            </Text>
                          </View>

                          <View style={styles.iconActionsRow}>
                            <Pressable
                              testID={`script-custom-pin-${script.id}`}
                              accessibilityRole="button"
                              accessibilityLabel={
                                script.pinned ? '取消置顶剧本' : '置顶剧本'
                              }
                              disabled={isBusy}
                              onPress={() => {
                                void handleTogglePin(script);
                              }}
                              style={({ pressed }) => [
                                styles.iconBtn,
                                script.pinned ? styles.iconBtnPinned : null,
                                pressed ? styles.pressed : null,
                              ]}
                            >
                              {script.pinned ? (
                                <PinOff
                                  size={16}
                                  strokeWidth={1.6}
                                  color={COLORS.klein}
                                />
                              ) : (
                                <Pin
                                  size={16}
                                  strokeWidth={1.6}
                                  color={COLORS.inkSecondary}
                                />
                              )}
                            </Pressable>

                            <Pressable
                              testID={`script-custom-delete-${script.id}`}
                              accessibilityRole="button"
                              accessibilityLabel={`删除剧本 ${script.name}`}
                              disabled={isBusy}
                              onPress={() =>
                                setConfirmDeleteId(
                                  isConfirmingDelete ? null : script.id,
                                )
                              }
                              style={({ pressed }) => [
                                styles.iconBtn,
                                isConfirmingDelete
                                  ? styles.iconBtnDangerActive
                                  : null,
                                pressed ? styles.pressed : null,
                              ]}
                            >
                              <Trash2
                                size={16}
                                strokeWidth={1.6}
                                color={COLORS.crimson}
                              />
                            </Pressable>
                          </View>
                        </View>

                        {/* Action Bar */}
                        <View style={styles.itemActionRow}>
                          <Pressable
                            testID={`script-custom-expand-${script.id}`}
                            accessibilityRole="button"
                            accessibilityLabel={
                              isExpanded ? '收起角色列表' : '查看角色列表'
                            }
                            onPress={() => toggleCustomExpanded(script.id)}
                            style={({ pressed }) => [
                              styles.secondaryBtn,
                              pressed ? styles.pressed : null,
                            ]}
                          >
                            {isExpanded ? (
                              <ChevronUp
                                size={14}
                                strokeWidth={1.6}
                                color={COLORS.ink}
                              />
                            ) : (
                              <ChevronDown
                                size={14}
                                strokeWidth={1.6}
                                color={COLORS.ink}
                              />
                            )}
                            <Text style={styles.secondaryBtnText}>
                              {isExpanded ? '收起角色' : '查看角色'}
                            </Text>
                          </Pressable>

                          {onUseScript ? (
                            <Pressable
                              testID={`script-custom-use-${script.id}`}
                              accessibilityRole="button"
                              accessibilityLabel={`使用 ${script.name} 建桌`}
                              onPress={() => {
                                triggerHaptic('selection');
                                onUseScript(script.snapshot, script);
                              }}
                              style={({ pressed }) => [
                                styles.primaryActionBtn,
                                pressed ? styles.pressed : null,
                              ]}
                            >
                              <Play
                                size={14}
                                strokeWidth={1.6}
                                color="#FFFFFF"
                              />
                              <Text style={styles.primaryActionBtnText}>
                                用此剧本建桌
                              </Text>
                            </Pressable>
                          ) : null}
                        </View>

                        {/* Inline Delete Confirmation (Selective Crimson #C81D2B) */}
                        {isConfirmingDelete ? (
                          <View
                            testID={`script-custom-delete-bar-${script.id}`}
                            style={styles.deleteConfirmBar}
                          >
                            <Text style={styles.deleteConfirmText}>
                              确认删除「{script.name}」？此操作不可撤销。
                            </Text>
                            <View style={styles.deleteConfirmActions}>
                              <Pressable
                                testID={`script-custom-delete-cancel-${script.id}`}
                                accessibilityRole="button"
                                onPress={() => setConfirmDeleteId(null)}
                                style={({ pressed }) => [
                                  styles.deleteCancelBtn,
                                  pressed ? styles.pressed : null,
                                ]}
                              >
                                <Text style={styles.deleteCancelText}>
                                  取消
                                </Text>
                              </Pressable>
                              <Pressable
                                testID={`script-custom-delete-confirm-${script.id}`}
                                accessibilityRole="button"
                                disabled={isBusy}
                                onPress={() => {
                                  void handleConfirmDelete(script);
                                }}
                                style={({ pressed }) => [
                                  styles.deleteConfirmBtn,
                                  pressed ? styles.pressed : null,
                                ]}
                              >
                                <Text style={styles.deleteConfirmBtnText}>
                                  确认删除
                                </Text>
                              </Pressable>
                            </View>
                          </View>
                        ) : null}

                        {/* Expanded Role Shelf */}
                        {isExpanded ? (
                          <ExpandedRoleShelf
                            roles={script.snapshot.roles}
                            testIDPrefix={`script-custom-${script.id}`}
                          />
                        ) : null}
                      </View>
                    </View>
                  );
                })
              )}
            </View>
          ) : null}

          {/* TAB 2: OFFICIAL EDITIONS (6) */}
          {activeTab === 'official' ? (
            <View style={styles.tabPanel}>
              {officialEditions.map((edition) => {
                const isExpanded = Boolean(expandedOfficialIds[edition.id]);
                const isCollection = edition.id === 'all-roles';
                const expandedSnapshot = officialSnapshotCache.get(edition.id);

                return (
                  <View
                    key={edition.id}
                    testID={`script-official-item-${edition.id}`}
                    style={styles.scriptItem}
                  >
                    <View
                      style={[
                        styles.itemAccentRail,
                        isCollection ? styles.itemAccentRailPinned : null,
                      ]}
                    />
                    <View style={styles.scriptItemInner}>
                      <View style={styles.scriptHeaderRow}>
                        <View style={styles.scriptTitleWrap}>
                          <View style={styles.scriptTitleLine}>
                            <Text style={styles.scriptName} numberOfLines={1}>
                              {edition.name}
                            </Text>
                            <GothicBadge
                              label={getOfficialCategoryLabel(edition)}
                              tone={isCollection ? 'klein' : 'ink'}
                              compact
                            />
                          </View>
                          <Text style={styles.scriptMetaLine} numberOfLines={1}>
                            {edition.roleIds.length} 个角色
                            {edition.travelerCount > 0
                              ? `（核心 ${edition.coreRoleCount} · 旅行者 ${edition.travelerCount}）`
                              : ''}
                            {edition.author ? ` · ${edition.author}` : ''}
                          </Text>
                        </View>
                      </View>

                      <Text style={styles.editionSummary} numberOfLines={2}>
                        {edition.summary}
                      </Text>

                      <View style={styles.itemActionRow}>
                        <Pressable
                          testID={`script-official-expand-${edition.id}`}
                          accessibilityRole="button"
                          accessibilityLabel={
                            isExpanded ? '收起角色列表' : '查看角色列表'
                          }
                          onPress={() => toggleOfficialExpanded(edition.id)}
                          style={({ pressed }) => [
                            styles.secondaryBtn,
                            pressed ? styles.pressed : null,
                          ]}
                        >
                          {isExpanded ? (
                            <ChevronUp
                              size={14}
                              strokeWidth={1.6}
                              color={COLORS.ink}
                            />
                          ) : (
                            <ChevronDown
                              size={14}
                              strokeWidth={1.6}
                              color={COLORS.ink}
                            />
                          )}
                          <Text style={styles.secondaryBtnText}>
                            {isExpanded ? '收起角色' : '查看角色'}
                          </Text>
                        </Pressable>

                        {onUseScript ? (
                          <Pressable
                            testID={`script-official-use-${edition.id}`}
                            accessibilityRole="button"
                            accessibilityLabel={`使用 ${edition.name} 建桌`}
                            onPress={() => handleUseOfficialEdition(edition.id)}
                            style={({ pressed }) => [
                              styles.primaryActionBtn,
                              pressed ? styles.pressed : null,
                            ]}
                          >
                            <Play
                              size={14}
                              strokeWidth={1.6}
                              color="#FFFFFF"
                            />
                            <Text style={styles.primaryActionBtnText}>
                              用此剧本建桌
                            </Text>
                          </Pressable>
                        ) : null}
                      </View>

                      {isExpanded && expandedSnapshot ? (
                        <ExpandedRoleShelf
                          roles={expandedSnapshot.roles}
                          testIDPrefix={`script-official-${edition.id}`}
                        />
                      ) : null}
                    </View>
                  </View>
                );
              })}
            </View>
          ) : null}

          {/* TAB 3: IMPORT JSON */}
          {activeTab === 'import' ? (
            <View style={styles.tabPanel}>
              <View style={styles.importHeaderRow}>
                <Text style={TYPOGRAPHY.overline}>剧本代码文本</Text>
                <View style={styles.importHeaderActions}>
                  {jsonText.trim().length > 0 ? (
                    <Pressable
                      testID="script-import-clear-btn"
                      accessibilityRole="button"
                      onPress={() => handleJsonChange('')}
                      style={({ pressed }) => [
                        styles.inlineGhostBtn,
                        pressed ? styles.pressed : null,
                      ]}
                    >
                      <Text style={styles.inlineGhostBtnText}>清空</Text>
                    </Pressable>
                  ) : null}
                  <Pressable
                    testID="script-import-file-btn"
                    accessibilityRole="button"
                    accessibilityLabel="选择本地 JSON 文件"
                    onPress={handlePickJsonFile}
                    style={({ pressed }) => [
                      styles.filePickBtn,
                      pressed ? styles.pressed : null,
                    ]}
                  >
                    <Upload size={14} strokeWidth={1.6} color={COLORS.klein} />
                    <Text style={styles.filePickBtnText}>选择 .json 文件</Text>
                  </Pressable>
                </View>
              </View>

              <TextInput
                testID="script-import-json-input"
                value={jsonText}
                onChangeText={handleJsonChange}
                multiline
                textAlignVertical="top"
                autoCapitalize="none"
                autoCorrect={false}
                placeholder='在此粘贴 Townsquare 剧本 JSON 数组，例如：[{"id":"_meta","name":"自定义剧本"},"washerwoman","imp"]'
                placeholderTextColor={COLORS.inkMuted}
                style={styles.jsonInput}
              />

              {importFeedback ? (
                <View
                  style={[
                    styles.importStatusBanner,
                    importFeedback.tone === 'error'
                      ? styles.importStatusBannerError
                      : null,
                  ]}
                >
                  {importFeedback.tone === 'error' ? (
                    <AlertCircle
                      size={14}
                      strokeWidth={1.6}
                      color={COLORS.crimson}
                    />
                  ) : (
                    <Check size={14} strokeWidth={1.6} color={COLORS.klein} />
                  )}
                  <Text
                    style={[
                      styles.importStatusText,
                      importFeedback.tone === 'error'
                        ? styles.importStatusTextError
                        : null,
                    ]}
                  >
                    {importFeedback.text}
                  </Text>
                </View>
              ) : null}

              {/* Real-time Parse Preview */}
              {parseOutcome && !parseOutcome.ok ? (
                <View
                  testID="script-import-error"
                  style={styles.parseErrorBox}
                >
                  <View style={styles.parseErrorHead}>
                    <AlertCircle
                      size={15}
                      strokeWidth={1.6}
                      color={COLORS.crimson}
                    />
                    <Text style={styles.parseErrorTitle}>剧本解析失败</Text>
                  </View>
                  {parseOutcome.errors.map((err, index) => (
                    <Text key={index} style={styles.parseErrorLine}>
                      · {err}
                    </Text>
                  ))}
                </View>
              ) : null}

              {parseOutcome && parseOutcome.ok && importStats ? (
                <View
                  testID="script-import-preview"
                  style={styles.parsePreviewBox}
                >
                  <View style={styles.parsePreviewTop}>
                    <View style={styles.parsePreviewTitleWrap}>
                      <Text style={styles.parsePreviewName} numberOfLines={1}>
                        {parseOutcome.snapshot.name}
                      </Text>
                      {importStats.author ? (
                        <Text style={styles.parsePreviewSub} numberOfLines={1}>
                          作者：{importStats.author}
                        </Text>
                      ) : null}
                    </View>
                    <GothicBadge
                      label={`${importStats.total} 角色`}
                      tone="klein"
                      compact
                    />
                  </View>

                  {/* Official match vs Custom role counts */}
                  <View style={styles.parseMetricRow}>
                    <View style={styles.parseMetricItem}>
                      <Text style={styles.parseMetricValue}>
                        {importStats.officialCount}
                      </Text>
                      <Text style={styles.parseMetricLabel}>官方匹配</Text>
                    </View>
                    <View style={styles.parseMetricDivider} />
                    <View style={styles.parseMetricItem}>
                      <Text style={styles.parseMetricValue}>
                        {importStats.customCount}
                      </Text>
                      <Text style={styles.parseMetricLabel}>自定义角色</Text>
                    </View>
                    <View style={styles.parseMetricDivider} />
                    <View style={styles.parseMetricItem}>
                      <Text style={styles.parseMetricValue}>
                        {importStats.total}
                      </Text>
                      <Text style={styles.parseMetricLabel}>角色总数</Text>
                    </View>
                  </View>

                  {/* Faction breakdown */}
                  <View style={styles.factionBreakdownRow}>
                    {importStats.factions.map((item) => (
                      <Text
                        key={item.faction}
                        style={[
                          styles.factionBreakdownTag,
                          { color: getFactionColor(item.faction) },
                        ]}
                      >
                        {getFactionLabel(item.faction)} {item.count}
                      </Text>
                    ))}
                  </View>

                  {/* Role medallion sample preview */}
                  <View style={styles.previewMedallionRow}>
                    {sortRolesByFaction(parseOutcome.snapshot.roles)
                      .slice(0, 8)
                      .map((role, idx) => (
                        <View
                          key={`${role.id}-${idx}`}
                          style={styles.previewMedallionChip}
                        >
                          <RoleMedallion
                            roleName={localizeRoleName(role, 'zh-CN')}
                            faction={role.faction}
                            imageUrl={role.imageUrl}
                            size={30}
                          />
                          <Text
                            style={styles.previewMedallionName}
                            numberOfLines={1}
                          >
                            {localizeRoleName(role, 'zh-CN')}
                          </Text>
                        </View>
                      ))}
                    {parseOutcome.snapshot.roles.length > 8 ? (
                      <Text style={styles.previewMoreText}>
                        +{parseOutcome.snapshot.roles.length - 8} 个角色
                      </Text>
                    ) : null}
                  </View>

                  {parseOutcome.warnings.length > 0 ? (
                    <View style={styles.warningList}>
                      {parseOutcome.warnings.slice(0, 3).map((warn, idx) => (
                        <Text key={idx} style={styles.warningText}>
                          提示：{warn}
                        </Text>
                      ))}
                      {parseOutcome.warnings.length > 3 ? (
                        <Text style={styles.warningText}>
                          其余 {parseOutcome.warnings.length - 3} 条兼容提示已折叠
                        </Text>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              ) : null}

              {/* Editable Script Name */}
              <View style={styles.nameFieldBlock}>
                <Text style={TYPOGRAPHY.overline}>剧本名称（可编辑）</Text>
                <TextInput
                  testID="script-import-name-input"
                  value={effectiveNameInputValue}
                  onChangeText={(text) => {
                    setScriptNameDraft(text);
                    setScriptNameEdited(true);
                  }}
                  placeholder="解析后自动填入，或手动输入剧本名"
                  placeholderTextColor={COLORS.inkMuted}
                  maxLength={48}
                  style={styles.nameInput}
                />
              </View>

              {/* Save Primary CTA */}
              <WaxSealButton
                testID="script-import-save-btn"
                label={savingImport ? '正在保存…' : '保存到剧本库'}
                variant="klein"
                fullWidth
                disabled={!parseOutcome || !parseOutcome.ok || savingImport}
                onPress={() => {
                  void handleSaveImportedScript();
                }}
              />
            </View>
          ) : null}
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  );
}

/**
 * Architectural marble Script Library modal:
 * manage saved custom scripts, browse all 6 built-in official editions (including 205 all-roles),
 * and import Townsquare Script JSON with live validation preview.
 */
export function ScriptLibraryModal({
  visible,
  customScripts,
  store,
  onClose,
  onUseScript,
  onScriptsChanged,
  initialTab = 'custom',
  testID = 'script-library-modal',
}: ScriptLibraryModalProps) {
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
        <ScriptLibraryModalContent
          customScripts={customScripts}
          store={store}
          onClose={onClose}
          onUseScript={onUseScript}
          onScriptsChanged={onScriptsChanged}
          initialTab={initialTab}
          testID={testID}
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
  topDatumBar: {
    height: 2,
    backgroundColor: COLORS.klein,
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

  // Architectural 3-tab entablature bar
  tabBar: {
    flexDirection: 'row',
    backgroundColor: COLORS.canvas,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.ink,
  },
  tabButton: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.sm,
    position: 'relative',
  },
  tabButtonActive: {
    backgroundColor: COLORS.surface,
  },
  tabLabel: {
    fontFamily: FONTS.body,
    fontSize: 13,
    fontWeight: '500',
    color: COLORS.inkSecondary,
  },
  tabLabelActive: {
    color: COLORS.klein,
    fontWeight: '600',
  },
  tabUnderline: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 2,
    backgroundColor: 'transparent',
  },
  tabUnderlineActive: {
    backgroundColor: COLORS.klein,
  },

  scroll: {
    flex: 1,
    backgroundColor: COLORS.canvas,
  },
  scrollContent: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
  },
  tabPanel: {
    gap: SPACING.md,
  },

  // Feedback banner
  feedbackBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingLeft: SPACING.md,
    paddingRight: SPACING.xs,
    paddingVertical: SPACING.xs,
    borderRadius: RADII.sm,
    borderLeftWidth: 2,
    borderLeftColor: COLORS.klein,
    backgroundColor: COLORS.kleinTint,
  },
  feedbackText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.klein,
    fontWeight: '500',
  },
  feedbackClose: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Empty state
  emptyBlock: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACING.xxxl,
    paddingHorizontal: SPACING.xl,
    backgroundColor: COLORS.elevated,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.sm,
    gap: SPACING.sm,
  },
  emptyTitle: {
    fontFamily: FONTS.display,
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.ink,
    marginTop: SPACING.xs,
  },
  emptyDesc: {
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 20,
    color: COLORS.inkSecondary,
    textAlign: 'center',
    marginBottom: SPACING.sm,
  },

  // Script architectural card (single hairline frame + left structural rail, zero box-in-box)
  scriptItem: {
    flexDirection: 'row',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.sm,
    overflow: 'hidden',
  },
  itemAccentRail: {
    width: 3,
    backgroundColor: COLORS.ink,
  },
  itemAccentRailPinned: {
    backgroundColor: COLORS.klein,
  },
  scriptItemInner: {
    flex: 1,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.md,
    gap: SPACING.sm,
  },
  scriptHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  scriptTitleWrap: {
    flex: 1,
    gap: SPACING.xs,
  },
  scriptTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  scriptName: {
    fontFamily: FONTS.display,
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.ink,
    flexShrink: 1,
  },
  scriptMetaLine: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  editionSummary: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.inkSecondary,
  },
  iconActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnPinned: {
    borderColor: COLORS.klein,
    backgroundColor: COLORS.kleinTint,
  },
  iconBtnDangerActive: {
    borderColor: COLORS.crimson,
    backgroundColor: COLORS.crimsonTint,
  },
  itemActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    paddingTop: SPACING.xs,
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    minHeight: 44,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
  },
  secondaryBtnText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.ink,
  },
  primaryActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    minHeight: 44,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.klein,
    borderWidth: 1,
    borderColor: COLORS.klein,
  },
  primaryActionBtnText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: '#FFFFFF',
  },

  // Inline delete confirmation (selective crimson #C81D2B)
  deleteConfirmBar: {
    marginTop: SPACING.xs,
    padding: SPACING.sm,
    borderRadius: RADII.xs,
    borderLeftWidth: 3,
    borderLeftColor: COLORS.crimson,
    backgroundColor: COLORS.crimsonTint,
    gap: SPACING.sm,
  },
  deleteConfirmText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.crimson,
  },
  deleteConfirmActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: SPACING.sm,
  },
  deleteCancelBtn: {
    minHeight: 44,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteCancelText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.ink,
  },
  deleteConfirmBtn: {
    minHeight: 44,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.crimson,
    borderWidth: 1,
    borderColor: COLORS.crimson,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteConfirmBtnText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: '#FFFFFF',
  },

  // Expanded role shelf (flat hairline divider, zero nested frame)
  roleShelf: {
    marginTop: SPACING.xs,
    paddingTop: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
    gap: SPACING.sm,
  },
  roleFilterRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
    paddingBottom: SPACING.xs,
  },
  roleFilterBtn: {
    minHeight: 44,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roleFilterBtnActive: {
    borderColor: COLORS.klein,
    backgroundColor: COLORS.kleinTint,
  },
  roleFilterText: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  roleFilterTextActive: {
    color: COLORS.klein,
    fontWeight: '600',
  },
  roleGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  roleCell: {
    width: '47%',
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingVertical: SPACING.xs,
  },
  roleCellText: {
    flex: 1,
    gap: 2,
  },
  roleCellName: {
    fontFamily: FONTS.body,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.ink,
  },
  roleCellFaction: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '500',
  },

  // Import JSON tab
  importHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  importHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  inlineGhostBtn: {
    minHeight: 44,
    paddingHorizontal: SPACING.sm,
    borderRadius: RADII.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inlineGhostBtnText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.inkSecondary,
  },
  filePickBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    minHeight: 44,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.klein,
    backgroundColor: COLORS.surface,
  },
  filePickBtnText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.klein,
  },
  jsonInput: {
    minHeight: 156,
    maxHeight: 240,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
    padding: SPACING.md,
    fontFamily: FONTS.mono,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.ink,
  },
  importStatusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.sm,
    borderLeftWidth: 2,
    borderLeftColor: COLORS.klein,
    backgroundColor: COLORS.kleinTint,
  },
  importStatusBannerError: {
    borderLeftColor: COLORS.crimson,
    backgroundColor: COLORS.crimsonTint,
  },
  importStatusText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.klein,
  },
  importStatusTextError: {
    color: COLORS.crimson,
  },

  // Parse Error
  parseErrorBox: {
    padding: SPACING.md,
    borderRadius: RADII.sm,
    borderLeftWidth: 3,
    borderLeftColor: COLORS.crimson,
    backgroundColor: COLORS.crimsonTint,
    gap: SPACING.xs,
  },
  parseErrorHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    marginBottom: SPACING.xs,
  },
  parseErrorTitle: {
    fontFamily: FONTS.body,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.crimson,
  },
  parseErrorLine: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.crimson,
  },

  // Parse Preview
  parsePreviewBox: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.sm,
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  parsePreviewTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  parsePreviewTitleWrap: {
    flex: 1,
    gap: SPACING.xs,
  },
  parsePreviewName: {
    fontFamily: FONTS.display,
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.ink,
  },
  parsePreviewSub: {
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.inkSecondary,
  },
  parseMetricRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACING.sm,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: COLORS.hairline,
  },
  parseMetricItem: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  parseMetricDivider: {
    width: 1,
    height: 24,
    backgroundColor: COLORS.hairline,
  },
  parseMetricValue: {
    fontFamily: FONTS.mono,
    fontSize: 18,
    fontWeight: '600',
    color: COLORS.ink,
    fontVariant: ['tabular-nums'],
  },
  parseMetricLabel: {
    fontFamily: FONTS.body,
    fontSize: 11,
    color: COLORS.inkSecondary,
  },
  factionBreakdownRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  factionBreakdownTag: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  previewMedallionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingTop: SPACING.xs,
  },
  previewMedallionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingRight: SPACING.xs,
  },
  previewMedallionName: {
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.ink,
    maxWidth: 84,
  },
  previewMoreText: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  warningList: {
    paddingTop: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
    gap: SPACING.xs,
  },
  warningText: {
    fontFamily: FONTS.body,
    fontSize: 11,
    lineHeight: 16,
    color: COLORS.inkSecondary,
  },

  // Editable Name
  nameFieldBlock: {
    gap: SPACING.sm,
  },
  nameInput: {
    minHeight: 44,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
    paddingHorizontal: SPACING.md,
    fontFamily: FONTS.body,
    fontSize: 14,
    color: COLORS.ink,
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
