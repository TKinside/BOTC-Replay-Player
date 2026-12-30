import React, { useEffect, useRef, useState } from 'react';
import {
  Linking,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  BookOpen,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Cloud,
  CloudOff,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  Pencil,
  RefreshCw,
  RotateCcw,
  ScrollText,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from 'lucide-react-native';
import type { GroupBadgeTone } from '@/lib/accountContent';
import {
  DEFAULT_PRODUCTION_SERVER_BASE_URL,
  normalizeServerBaseUrl,
  updateGlobalStatsPreferences,
  type MobileAppLatestResponse,
} from '../api/mobileApiClient';
import type { Match, SavedCustomScript } from '../core/sharedEngine';
import { CloudTrashModal } from '../components/CloudTrashModal';
import { ProfileEditModal } from '../components/ProfileEditModal';
import {
  ClocktowerCrestIcon,
  GhostActionButton,
  GothicBadge,
  LunarPhaseStrip,
  SectionHeader,
  WaxSealButton,
  type GothicBadgeTone,
} from '../components/TarotPrimitives';
import { UserAvatar } from '../components/UserAvatar';
import { triggerHaptic } from '../motion/haptics';
import {
  authSyncStore,
  useAuthSync,
  type AuthSyncState,
} from '../storage/authSyncStore';
import { mobileMatchStore } from '../storage/matchStore';
import {
  buildMobileBackupBundleAsync,
  exportBackupJson,
  parseMobileBackupBundleAsync,
} from '../storage/mobileBackup';
import {
  checkAndFetchOtaUpdate,
  reloadOtaUpdate,
  type OtaUpdateCheckResult,
} from '../storage/mobileOtaUpdater';
import {
  useMobileSettings,
  type IntroAnimationMode,
  type MobileDefaultSeatCount,
  type MobileExportTheme,
  type MobileInitialPhaseMode,
  type MobileLogDensity,
  type MobilePlayerNameTemplate,
  type MobileSettings,
  type MobileWatermarkMode,
} from '../storage/mobileSettingsStore';
import {
  COLORS,
  FONTS,
  RADII,
  SPACING,
  TYPOGRAPHY,
} from '../theme/gothicTarot';

const APP_VERSION_LABEL = 'v1.0.0';
const APP_VERSION_CODE = 1;
const HANDLE_RE = /^[a-z0-9][a-z0-9_-]{2,23}$/;
const BACKUP_IO_YIELD_CHUNK = 4;

function yieldUiFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      const timer = setTimeout(done, 16);
      requestAnimationFrame(() => {
        clearTimeout(timer);
        done();
      });
    } else {
      setTimeout(resolve, 0);
    }
  });
}

type AuthFormMode = 'login' | 'register';

type PendingConfirmState =
  | { kind: 'logout' }
  | {
      kind: 'restore';
      matches: Match[];
      customScripts: SavedCustomScript[];
    };

export interface ProfileSettingsScreenProps {
  totalStoredMatches: number;
  customScriptCount: number;
  hasActiveMatch?: boolean;
  onOpenEditor: () => void;
  onOpenScriptLibrary: () => void;
  onOpenAiImport: () => void;
  onBackupRestored?: () => void;
  testID?: string;
}

function mapGroupBadgeTone(tone?: GroupBadgeTone): GothicBadgeTone {
  switch (tone) {
    case 'crystal':
      return 'klein';
    case 'crimson':
      return 'crimson';
    case 'brass':
      return 'ink';
    case 'sage':
      return 'poisoned';
    default:
      return 'muted';
  }
}

function formatMediaBytes(bytes: number | undefined | null): string {
  const safe =
    typeof bytes === 'number' && Number.isFinite(bytes) && bytes > 0
      ? bytes
      : 0;
  if (safe < 1024) return `${Math.round(safe)} B`;
  if (safe < 1024 * 1024) {
    return `${(safe / 1024).toFixed(safe >= 100 * 1024 ? 0 : 1)} KB`;
  }
  return `${(safe / (1024 * 1024)).toFixed(safe >= 10 * 1024 * 1024 ? 1 : 2)} MB`;
}

function getSyncBadgeDisplay(syncState: AuthSyncState): {
  label: string;
  tone: GothicBadgeTone;
} {
  switch (syncState) {
    case 'synced':
      return { label: '已同步', tone: 'klein' };
    case 'syncing':
      return { label: '同步中', tone: 'klein' };
    case 'offline':
      return { label: '离线', tone: 'muted' };
    case 'error':
      return { label: '同步异常', tone: 'crimson' };
    default:
      return { label: '未同步', tone: 'ink' };
  }
}

function formatSyncTimestamp(iso: string | null): string {
  if (!iso) return '尚未同步';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '尚未同步';
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${m}-${day} ${hh}:${mm}`;
}

function buildBackupFilename(): string {
  const now = new Date();
  const yyyy = String(now.getFullYear());
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `botc-folio-mobile-backup-${yyyy}${mm}${dd}.json`;
}

function formatPackageSizeMb(bytes?: number | null): string | null {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) {
    return null;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function resolvePackageDownloadUrl(
  downloadUrl: string,
  serverBaseUrl: string,
): string {
  const trimmed = downloadUrl.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  const normalizedPath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const normalizedBase = normalizeServerBaseUrl(serverBaseUrl);
  if (normalizedBase.length > 0) {
    return `${normalizedBase}${normalizedPath}`;
  }
  if (
    Platform.OS === 'web' &&
    typeof window !== 'undefined' &&
    window.location?.origin
  ) {
    return `${normalizeServerBaseUrl(window.location.origin)}${normalizedPath}`;
  }
  return `${DEFAULT_PRODUCTION_SERVER_BASE_URL}${normalizedPath}`;
}

function pickBackupFileOnWeb(): Promise<string | null> {
  if (
    Platform.OS !== 'web' ||
    typeof document === 'undefined' ||
    typeof document.createElement !== 'function'
  ) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.style.display = 'none';
    const cleanup = () => {
      if (input.parentNode) {
        input.parentNode.removeChild(input);
      }
    };
    input.onchange = () => {
      const file = input.files?.[0];
      cleanup();
      if (!file) {
        resolve(null);
        return;
      }
      void file
        .text()
        .then((text) => resolve(text))
        .catch(() => resolve(null));
    };
    input.oncancel = () => {
      cleanup();
      resolve(null);
    };
    document.body?.appendChild(input);
    input.click();
  });
}

const INTRO_MODE_OPTIONS: ReadonlyArray<{
  value: IntroAnimationMode;
  label: string;
}> = [
  { value: 'auto', label: '自动' },
  { value: 'quick', label: '极速' },
  { value: 'off', label: '关闭' },
];

const SEAT_COUNT_OPTIONS: ReadonlyArray<{
  value: MobileDefaultSeatCount;
  label: string;
}> = [
  { value: 8, label: '8 人' },
  { value: 10, label: '10 人' },
  { value: 12, label: '12 人' },
  { value: 15, label: '15 人' },
];

const INITIAL_PHASE_OPTIONS: ReadonlyArray<{
  value: MobileInitialPhaseMode;
  label: string;
}> = [
  { value: 'setup-only', label: '仅准备阶段' },
  { value: 'night-1', label: '含首夜' },
];

const PLAYER_NAME_TEMPLATE_OPTIONS: ReadonlyArray<{
  value: MobilePlayerNameTemplate;
  label: string;
}> = [
  { value: 'player-prefix', label: '玩家1' },
  { value: 'seat-suffix', label: '1号玩家' },
];

const LOG_DENSITY_OPTIONS: ReadonlyArray<{
  value: MobileLogDensity;
  label: string;
}> = [
  { value: 'comfortable', label: '舒适' },
  { value: 'compact', label: '紧凑' },
];

const EXPORT_THEME_OPTIONS: ReadonlyArray<{
  value: MobileExportTheme;
  label: string;
}> = [
  { value: 'constructivist', label: '构成白' },
  { value: 'obsidian', label: '曜石暗' },
];

const WATERMARK_MODE_OPTIONS: ReadonlyArray<{
  value: MobileWatermarkMode;
  label: string;
}> = [
  { value: 'default', label: '默认' },
  { value: 'custom', label: '自定义' },
  { value: 'none', label: '无水印' },
];

type SettingsGroupKey = 'startup' | 'setup' | 'export' | 'privacy';

interface SettingToggleRowProps {
  testID: string;
  title: string;
  description: string;
  value: boolean;
  onToggle: () => void;
  bordered?: boolean;
  disabled?: boolean;
}

function SettingToggleRow({
  testID,
  title,
  description,
  value,
  onToggle,
  bordered = true,
  disabled = false,
}: SettingToggleRowProps) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="switch"
      accessibilityLabel={title}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      onPress={onToggle}
      style={({ pressed }) => [
        styles.settingRow,
        bordered ? styles.actionRowBorder : null,
        disabled ? styles.settingRowDisabled : null,
        pressed && !disabled ? styles.rowPressed : null,
      ]}
    >
      <View style={styles.settingRowMain}>
        <Text style={styles.actionRowTitle}>{title}</Text>
        <Text style={styles.actionRowMeta}>{description}</Text>
      </View>
      <View
        style={[
          styles.switchTrack,
          value ? styles.switchTrackOn : styles.switchTrackOff,
        ]}
      >
        <View
          style={[
            styles.switchThumb,
            value ? styles.switchThumbOn : styles.switchThumbOff,
          ]}
        />
      </View>
    </Pressable>
  );
}

interface SettingsGroupBlockProps {
  testID: string;
  title: string;
  subtitle: string;
  expanded: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}

function SettingsGroupBlock({
  testID,
  title,
  subtitle,
  expanded,
  onToggle,
  children,
}: SettingsGroupBlockProps) {
  return (
    <View testID={testID} style={styles.settingsGroupCard}>
      <Pressable
        testID={`${testID}-toggle`}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={onToggle}
        style={({ pressed }) => [
          styles.settingsGroupHeader,
          expanded ? styles.actionRowBorder : null,
          pressed ? styles.rowPressed : null,
        ]}
      >
        <View style={styles.settingsGroupHeaderMain}>
          <Text style={styles.settingsGroupTitle}>{title}</Text>
          <Text style={styles.settingsGroupSubtitle}>{subtitle}</Text>
        </View>
        {expanded ? (
          <ChevronUp size={16} strokeWidth={1.6} color={COLORS.inkMuted} />
        ) : (
          <ChevronDown size={16} strokeWidth={1.6} color={COLORS.inkMuted} />
        )}
      </Pressable>
      {expanded ? <View>{children}</View> : null}
    </View>
  );
}

export function ProfileSettingsScreen({
  totalStoredMatches,
  customScriptCount,
  hasActiveMatch,
  onOpenEditor,
  onOpenScriptLibrary,
  onOpenAiImport,
  onBackupRestored,
  testID = 'profile-screen',
}: ProfileSettingsScreenProps) {
  const canResumeEditor = hasActiveMatch ?? totalStoredMatches > 0;
  const authSync = useAuthSync(authSyncStore);
  const settings = useMobileSettings();

  // Auth form state & keyboard focus refs
  const [authMode, setAuthMode] = useState<AuthFormMode>('login');
  const [identifier, setIdentifier] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [displayName, setDisplayName] = useState<string>('');
  const [inviteCode, setInviteCode] = useState<string>('');
  const [authActionError, setAuthActionError] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState<boolean>(false);

  const passwordInputRef = useRef<TextInput | null>(null);
  const displayNameInputRef = useRef<TextInput | null>(null);
  const inviteCodeInputRef = useRef<TextInput | null>(null);

  // Lifecycle & double-tap guards
  const mountedRef = useRef<boolean>(true);
  const authSubmittingRef = useRef<boolean>(false);
  const exportingRef = useRef<boolean>(false);
  const restoringRef = useRef<boolean>(false);
  const parsingRestoreRef = useRef<boolean>(false);
  const loggingOutRef = useRef<boolean>(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (authSync.initialized && authSync.authenticated && authSync.sessionToken) {
      void authSyncStore.refreshProfile();
    }
  }, [authSync.initialized, authSync.authenticated, authSync.sessionToken]);

  // Cloud sync & pull-to-refresh state
  const [syncActionError, setSyncActionError] = useState<string | null>(null);
  const [pullRefreshing, setPullRefreshing] = useState<boolean>(false);
  const [loggingOut, setLoggingOut] = useState<boolean>(false);

  // Profile edit & cloud trash modal state
  const [profileEditVisible, setProfileEditVisible] = useState<boolean>(false);
  const [cloudTrashVisible, setCloudTrashVisible] = useState<boolean>(false);

  // Collapsible settings groups (all expanded by default for immediate discoverability)
  const [expandedGroups, setExpandedGroups] = useState<
    Record<SettingsGroupKey, boolean>
  >({
    startup: true,
    setup: true,
    export: true,
    privacy: true,
  });

  // Export text drafts synchronized with settings store without cascading effect renders
  const [storytellerNameDraft, setStorytellerNameDraft] = useState<
    string | null
  >(null);
  const [watermarkTextDraft, setWatermarkTextDraft] = useState<string | null>(
    null,
  );
  const [statsOptInBusy, setStatsOptInBusy] = useState<boolean>(false);
  const [statsOptInError, setStatsOptInError] = useState<string | null>(null);

  const displayedStorytellerName =
    storytellerNameDraft ?? settings.storytellerName;
  const displayedWatermarkText = watermarkTextDraft ?? settings.watermarkText;

  // Destructive confirmation dialog state
  const [pendingConfirm, setPendingConfirm] =
    useState<PendingConfirmState | null>(null);

  // Backup / restore state
  const [exportingBackup, setExportingBackup] = useState<boolean>(false);
  const [restorePanelOpen, setRestorePanelOpen] = useState<boolean>(false);
  const [restoreBackupText, setRestoreBackupText] = useState<string>('');
  const [restoringBackup, setRestoringBackup] = useState<boolean>(false);
  const [backupNotice, setBackupNotice] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);

  // App update state
  const [checkingUpdate, setCheckingUpdate] = useState<boolean>(false);
  const [updateCheckResult, setUpdateCheckResult] = useState<{
    checked: boolean;
    error: string | null;
    release: MobileAppLatestResponse | null;
  }>({
    checked: false,
    error: null,
    release: authSync.latestRelease,
  });
  const [checkingOta, setCheckingOta] = useState<boolean>(false);
  const [reloadingOta, setReloadingOta] = useState<boolean>(false);
  const [otaReloadError, setOtaReloadError] = useState<string | null>(null);
  const [otaResult, setOtaResult] = useState<OtaUpdateCheckResult | null>(null);

  const handleSwitchAuthMode = (next: AuthFormMode) => {
    triggerHaptic('selection');
    setAuthMode(next);
    setAuthActionError(null);
  };

  const handleAuthSubmit = async () => {
    if (authSubmitting || authSubmittingRef.current) return;
    const trimmedIdentifier = identifier.trim();
    if (!trimmedIdentifier) {
      setAuthActionError(
        authMode === 'login' ? '请输入账号名或邮箱' : '请输入注册用户名',
      );
      return;
    }

    if (authMode === 'register') {
      if (authSync.capabilities?.registrationMode === 'closed') {
        setAuthActionError('当前站点暂未开放新用户注册');
        return;
      }
      const normalizedHandle = trimmedIdentifier.toLowerCase();
      if (!HANDLE_RE.test(normalizedHandle)) {
        setAuthActionError(
          '用户名需为 3–24 位小写字母、数字、下划线或短横线，且以字母或数字开头',
        );
        return;
      }
      if (
        authSync.capabilities?.registrationMode === 'invite_only' &&
        !inviteCode.trim()
      ) {
        setAuthActionError('当前站点需要填写邀请码才能注册');
        return;
      }
    }

    if (password.length < 8) {
      setAuthActionError('密码长度至少需要 8 位');
      return;
    }

    triggerHaptic('light');
    authSubmittingRef.current = true;
    setAuthSubmitting(true);
    setAuthActionError(null);
    setSyncActionError(null);

    try {
      if (authMode === 'login') {
        await authSync.login(trimmedIdentifier, password);
      } else {
        await authSync.register({
          handle: trimmedIdentifier.toLowerCase(),
          password,
          displayName: displayName.trim() || undefined,
          inviteCode: inviteCode.trim() || undefined,
        });
      }
      if (!mountedRef.current) return;
      setPassword('');
      setShowPassword(false);
      triggerHaptic('success');
    } catch (err) {
      if (!mountedRef.current) return;
      triggerHaptic('warning');
      setAuthActionError(
        err instanceof Error
          ? err.message
          : authMode === 'login'
            ? '登录失败，请检查账号和密码'
            : '注册失败，请检查填写内容',
      );
    } finally {
      authSubmittingRef.current = false;
      if (mountedRef.current) {
        setAuthSubmitting(false);
      }
    }
  };

  const handleSyncNow = async () => {
    if (authSync.syncState === 'syncing') return;
    triggerHaptic('selection');
    setSyncActionError(null);
    try {
      await authSyncStore.syncNow(mobileMatchStore);
    } catch (err) {
      if (!mountedRef.current) return;
      triggerHaptic('warning');
      setSyncActionError(
        err instanceof Error ? err.message : '云端同步失败，请稍后重试',
      );
    }
  };

  const handlePullRefresh = async () => {
    if (pullRefreshing) return;
    triggerHaptic('selection');
    setPullRefreshing(true);
    setSyncActionError(null);
    try {
      if (authSync.authenticated) {
        await authSync.refreshProfile();
        await authSyncStore.syncNow(mobileMatchStore, { forceRestart: true });
      } else {
        await authSync.initialize();
      }
    } catch (err) {
      if (!mountedRef.current) return;
      setSyncActionError(
        err instanceof Error ? err.message : '刷新同步状态失败，请稍后重试',
      );
    } finally {
      if (mountedRef.current) {
        setPullRefreshing(false);
      }
    }
  };

  const handleCancelSync = () => {
    triggerHaptic('selection');
    setSyncActionError(null);
    authSync.cancelSync();
  };

  const updateSyncedSettings = (patch: Partial<MobileSettings>) => {
    void settings.update(patch);
    void authSync.pushPreferences(patch);
  };

  const toggleSettingsGroup = (key: SettingsGroupKey) => {
    triggerHaptic('selection');
    setExpandedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleToggleHaptics = () => {
    const next = !settings.hapticsEnabled;
    void settings.update({ hapticsEnabled: next });
    if (next) {
      triggerHaptic('selection');
    }
  };

  const handleTogglePreloadStats = () => {
    triggerHaptic('selection');
    void settings.update({
      preloadStatsInBackground: !settings.preloadStatsInBackground,
    });
  };

  const handleToggleAutoSync = () => {
    triggerHaptic('selection');
    const next = !settings.autoSyncEnabled;
    authSync.setAutoSyncEnabled(next);
    void settings.update({ autoSyncEnabled: next });
  };

  const handleTogglePeriodEnding = () => {
    triggerHaptic('selection');
    updateSyncedSettings({
      defaultPeriodEnding: !settings.defaultPeriodEnding,
    });
  };

  const handleSelectIntroMode = (mode: IntroAnimationMode) => {
    if (settings.introAnimationMode === mode) return;
    triggerHaptic('selection');
    updateSyncedSettings({ introAnimationMode: mode });
  };

  const handleToggleStatsOptIn = async () => {
    if (
      statsOptInBusy ||
      !authSync.authenticated ||
      !authSync.sessionToken ||
      !authSync.user
    ) {
      return;
    }
    triggerHaptic('selection');
    const next = !(authSync.user.statsOptIn ?? true);
    setStatsOptInBusy(true);
    setStatsOptInError(null);
    try {
      const res = await updateGlobalStatsPreferences(
        authSync.serverBaseUrl,
        authSync.sessionToken,
        next,
      );
      if (!mountedRef.current) return;
      await authSync.updateCachedUser({
        ...authSync.user,
        statsOptIn: res.statsOptIn,
      });
    } catch (err) {
      if (!mountedRef.current) return;
      triggerHaptic('warning');
      setStatsOptInError(
        err instanceof Error ? err.message : '更新统计隐私偏好失败',
      );
    } finally {
      if (mountedRef.current) {
        setStatsOptInBusy(false);
      }
    }
  };

  const handleRequestLogout = () => {
    if (loggingOut || loggingOutRef.current) return;
    triggerHaptic('warning');
    setPendingConfirm({ kind: 'logout' });
  };

  const executeLogout = async () => {
    if (loggingOutRef.current) return;
    loggingOutRef.current = true;
    setLoggingOut(true);
    setPendingConfirm(null);
    setSyncActionError(null);
    setAuthActionError(null);
    try {
      await authSync.logout();
    } finally {
      loggingOutRef.current = false;
      if (mountedRef.current) {
        setLoggingOut(false);
      }
    }
  };

  const handleExportBackup = async () => {
    if (exportingBackup || exportingRef.current) return;
    triggerHaptic('selection');
    exportingRef.current = true;
    setExportingBackup(true);
    setBackupNotice(null);
    try {
      const summaries = await mobileMatchStore.ensureSeeded();
      if (!mountedRef.current) return;
      const loadedMatches: Match[] = [];
      for (let i = 0; i < summaries.length; i += 1) {
        const summary = summaries[i]!;
        const full = await mobileMatchStore.readMatchTransient(summary.id);
        if (!mountedRef.current) return;
        if (full) {
          loadedMatches.push(full);
        }
        if ((i + 1) % BACKUP_IO_YIELD_CHUNK === 0 && i + 1 < summaries.length) {
          await yieldUiFrame();
          if (!mountedRef.current) return;
        }
      }
      const scripts = await mobileMatchStore.listCustomScripts();
      if (!mountedRef.current) return;
      const bundleText = await buildMobileBackupBundleAsync(
        loadedMatches,
        scripts,
      );
      if (!mountedRef.current) return;
      const filename = buildBackupFilename();
      const result = await exportBackupJson(filename, bundleText);
      if (!mountedRef.current) return;
      if (result.ok) {
        triggerHaptic('success');
        setBackupNotice({
          kind: 'success',
          text: `${result.message}（${loadedMatches.length} 局手札 · ${scripts.length} 套自定义剧本，不含登录信息与接口密钥）。`,
        });
      } else {
        triggerHaptic('warning');
        setBackupNotice({
          kind: 'error',
          text: result.message,
        });
      }
    } catch (err) {
      if (!mountedRef.current) return;
      triggerHaptic('warning');
      setBackupNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : '导出本地备份失败',
      });
    } finally {
      exportingRef.current = false;
      if (mountedRef.current) {
        setExportingBackup(false);
      }
    }
  };

  const handlePickRestoreFile = async () => {
    triggerHaptic('selection');
    const content = await pickBackupFileOnWeb();
    if (!mountedRef.current) return;
    if (content !== null) {
      setRestoreBackupText(content);
      setBackupNotice(null);
    }
  };

  const handleRequestRestoreBackup = async () => {
    if (restoringBackup || restoringRef.current || parsingRestoreRef.current) {
      return;
    }
    parsingRestoreRef.current = true;
    try {
      const parsed = await parseMobileBackupBundleAsync(restoreBackupText);
      if (!mountedRef.current) return;
      if (!parsed.ok) {
        triggerHaptic('warning');
        setBackupNotice({
          kind: 'error',
          text: parsed.error.replace(/JSON/gi, '手札备份'),
        });
        return;
      }
      triggerHaptic('selection');
      setBackupNotice(null);
      setPendingConfirm({
        kind: 'restore',
        matches: parsed.matches,
        customScripts: parsed.customScripts,
      });
    } finally {
      parsingRestoreRef.current = false;
    }
  };

  const executeRestoreBackup = async (
    matches: Match[],
    customScripts: SavedCustomScript[],
  ) => {
    if (restoringRef.current) return;
    restoringRef.current = true;
    setPendingConfirm(null);
    setRestoringBackup(true);
    setBackupNotice(null);

    let prevScriptsById: Map<string, SavedCustomScript> | null = null;
    let scriptsWritten = false;
    try {
      await mobileMatchStore.ensureSeeded();
      if (customScripts.length > 0) {
        const existingScripts = await mobileMatchStore.listCustomScripts();
        prevScriptsById = new Map(existingScripts.map((s) => [s.id, s]));
        if (typeof mobileMatchStore.saveCustomScriptsBatch === 'function') {
          await mobileMatchStore.saveCustomScriptsBatch(customScripts);
        } else {
          for (let i = 0; i < customScripts.length; i += 1) {
            await mobileMatchStore.saveCustomScript(customScripts[i]!);
            if (
              (i + 1) % BACKUP_IO_YIELD_CHUNK === 0 &&
              i + 1 < customScripts.length
            ) {
              await yieldUiFrame();
            }
          }
        }
        scriptsWritten = true;
        await yieldUiFrame();
      }

      if (matches.length > 0) {
        if (typeof mobileMatchStore.saveMatchesBatch === 'function') {
          await mobileMatchStore.saveMatchesBatch(matches);
        } else {
          for (let i = 0; i < matches.length; i += 1) {
            await mobileMatchStore.saveMatch(matches[i]!);
            if (
              (i + 1) % BACKUP_IO_YIELD_CHUNK === 0 &&
              i + 1 < matches.length
            ) {
              await yieldUiFrame();
            }
          }
        }
      }

      if (!mountedRef.current) return;
      setRestoreBackupText('');
      setRestorePanelOpen(false);
      triggerHaptic('success');
      setBackupNotice({
        kind: 'success',
        text: `已恢复 ${matches.length} 局手札与 ${customScripts.length} 套自定义剧本到本地。`,
      });
      onBackupRestored?.();
    } catch (err) {
      let rolledBack = false;
      if (scriptsWritten && prevScriptsById) {
        try {
          const restoreOverwritten: SavedCustomScript[] = [];
          const removeAddedIds: string[] = [];
          for (const script of customScripts) {
            const prev = prevScriptsById.get(script.id);
            if (prev) {
              restoreOverwritten.push(prev);
            } else {
              removeAddedIds.push(script.id);
            }
          }
          if (restoreOverwritten.length > 0) {
            if (typeof mobileMatchStore.saveCustomScriptsBatch === 'function') {
              await mobileMatchStore.saveCustomScriptsBatch(restoreOverwritten);
            } else {
              for (const prev of restoreOverwritten) {
                await mobileMatchStore.saveCustomScript(prev);
              }
            }
          }
          for (const id of removeAddedIds) {
            await mobileMatchStore.deleteCustomScript(id);
          }
          rolledBack = true;
        } catch {
          rolledBack = false;
        }
      }
      if (!mountedRef.current) return;
      triggerHaptic('warning');
      const detail =
        err instanceof Error && err.message.trim().length > 0
          ? err.message.trim()
          : '写回本地备份失败';
      setBackupNotice({
        kind: 'error',
        text: scriptsWritten
          ? rolledBack
            ? `写回本地备份失败，已回滚本次剧本变更：${detail}`
            : `写回本地备份中断，部分剧本可能已写入，请重新恢复或检查存储空间：${detail}`
          : detail,
      });
    } finally {
      restoringRef.current = false;
      if (mountedRef.current) {
        setRestoringBackup(false);
      }
    }
  };

  const handleCheckUpdate = async () => {
    if (checkingUpdate) return;
    triggerHaptic('selection');
    setCheckingUpdate(true);
    try {
      const release = await authSyncStore.checkAppUpdate({
        currentVersionCode: APP_VERSION_CODE,
      });
      if (!mountedRef.current) return;
      if (!release) {
        setUpdateCheckResult({
          checked: true,
          error:
            authSyncStore.getSnapshot().lastError ||
            '未能连接更新服务，请稍后重试',
          release: null,
        });
      } else {
        setUpdateCheckResult({
          checked: true,
          error: null,
          release,
        });
      }
    } finally {
      if (mountedRef.current) {
        setCheckingUpdate(false);
      }
    }
  };

  const handleCheckOta = async () => {
    if (checkingOta) return;
    triggerHaptic('selection');
    setCheckingOta(true);
    setOtaReloadError(null);
    try {
      const res = await checkAndFetchOtaUpdate();
      if (!mountedRef.current) return;
      setOtaResult(res);
    } catch (err) {
      if (!mountedRef.current) return;
      setOtaResult({
        supported: false,
        available: false,
        downloaded: false,
        message:
          err instanceof Error && err.message.trim().length > 0
            ? `检查应用内更新失败：${err.message.trim()}`
            : '检查应用内更新失败，请稍后重试。',
      });
    } finally {
      if (mountedRef.current) {
        setCheckingOta(false);
      }
    }
  };

  const handleReloadOta = async () => {
    if (reloadingOta) return;
    triggerHaptic('light');
    setReloadingOta(true);
    setOtaReloadError(null);
    try {
      await reloadOtaUpdate();
    } catch (err) {
      if (!mountedRef.current) return;
      triggerHaptic('warning');
      setOtaReloadError(
        err instanceof Error && err.message.trim().length > 0
          ? `重启应用失败：${err.message.trim()}`
          : '重启应用失败，请手动关闭后重新打开。',
      );
    } finally {
      if (mountedRef.current) {
        setReloadingOta(false);
      }
    }
  };

  const syncBadge = getSyncBadgeDisplay(authSync.syncState);
  const activeRelease = updateCheckResult.release ?? authSync.latestRelease;
  const latestPackageInfo =
    activeRelease?.hasUpdate && activeRelease.latest
      ? activeRelease.latest
      : null;
  const latestPackageForceUpdate = Boolean(
    activeRelease?.forceUpdate || latestPackageInfo?.forceUpdate,
  );
  const latestPackageSizeLabel = formatPackageSizeMb(
    latestPackageInfo?.fileSize || activeRelease?.fileSize,
  );
  const latestPackageNotes =
    latestPackageInfo?.releaseNotes?.trim() ||
    activeRelease?.releaseNotes?.trim() ||
    '';
  const latestPackageDownloadUrl =
    latestPackageInfo?.downloadUrl?.trim() ||
    activeRelease?.downloadUrl?.trim() ||
    '';

  const storeLastError = authSync.lastError ?? authSync.error;
  const displayedAuthError = authActionError ?? storeLastError;
  const displayedSyncError = syncActionError ?? storeLastError;

  return (
    <View testID={testID} style={styles.root}>
      {/* Top Masthead */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <ClocktowerCrestIcon size={22} color={COLORS.ink} />
          <Text style={styles.headerTitle}>我的手札</Text>
          <LunarPhaseStrip size={8} activeIndex={4} gap={4} />
        </View>
        <Text style={styles.archiveCount}>{totalStoredMatches} 局归档</Text>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={pullRefreshing}
            onRefresh={() => void handlePullRefresh()}
            tintColor={COLORS.klein}
            colors={[COLORS.klein]}
          />
        }
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Section 1: Cloud Account & Sync */}
        <View style={styles.section}>
          <SectionHeader
            title="云端账号与同步"
            meta={authSync.authenticated ? syncBadge.label : '离线可用'}
          />

          {/* One-time Recovery Codes Panel */}
          {authSync.recoveryCodes && authSync.recoveryCodes.length > 0 ? (
            <View testID="auth-recovery-codes" style={styles.recoveryCard}>
              <View pointerEvents="none" style={styles.datumBarKlein} />
              <View style={styles.recoveryHead}>
                <KeyRound size={16} strokeWidth={1.6} color={COLORS.klein} />
                <Text style={styles.recoveryTitle}>
                  一次性账号恢复码（共 {authSync.recoveryCodes.length} 枚）
                </Text>
              </View>
              <Text style={styles.recoveryHint}>
                请立即抄录或妥善保存以下恢复码，关闭后将不再展示。每枚恢复码仅可使用一次。
              </Text>
              <View style={styles.recoveryGrid}>
                {authSync.recoveryCodes.map((code, idx) => (
                  <View key={`${code}-${idx}`} style={styles.recoveryCell}>
                    <Text style={styles.recoveryIndex}>
                      {String(idx + 1).padStart(2, '0')}
                    </Text>
                    <Text selectable style={styles.recoveryCodeText}>
                      {code}
                    </Text>
                  </View>
                ))}
              </View>
              <WaxSealButton
                testID="auth-recovery-confirm-btn"
                label="我已保存"
                variant="klein"
                size="sm"
                icon={<Check size={16} strokeWidth={1.6} color="#FFFFFF" />}
                fullWidth
                onPress={() => {
                  triggerHaptic('selection');
                  authSync.clearRecoveryCodes();
                }}
              />
            </View>
          ) : null}

          {authSync.authenticated && authSync.user ? (
            <View style={styles.surfaceBlock}>
              <View pointerEvents="none" style={styles.datumBarKlein} />
              <View style={styles.blockInner}>
                <View style={styles.identityRow}>
                  <Pressable
                    testID="profile-avatar-edit-trigger"
                    accessibilityRole="button"
                    accessibilityLabel="编辑头像与个人资料"
                    onPress={() => {
                      triggerHaptic('selection');
                      setProfileEditVisible(true);
                    }}
                    style={({ pressed }) => [
                      styles.avatarTriggerWrap,
                      pressed ? styles.rowPressed : null,
                    ]}
                  >
                    <UserAvatar
                      testID="profile-user-avatar"
                      size={48}
                      avatarUrl={authSync.user.avatarUrl}
                      serverBaseUrl={authSync.serverBaseUrl}
                      displayName={authSync.user.displayName}
                      handle={authSync.user.handle}
                      borderColor={COLORS.lineStrong}
                    />
                  </Pressable>
                  <View style={styles.identityMain}>
                    <View style={styles.identityNameRow}>
                      <Text style={styles.identityName} numberOfLines={1}>
                        {authSync.user.displayName || authSync.user.handle}
                      </Text>
                      {authSync.user.groupBadge ? (
                        <GothicBadge
                          label={authSync.user.groupBadge.label}
                          tone={mapGroupBadgeTone(authSync.user.groupBadge.tone)}
                          compact
                        />
                      ) : authSync.user.groupName ? (
                        <GothicBadge
                          label={authSync.user.groupName}
                          tone="ink"
                          compact
                        />
                      ) : null}
                    </View>
                    <Text style={styles.identityHandle} numberOfLines={1}>
                      @{authSync.user.handle}
                      {authSync.user.folioTitle
                        ? ` · ${authSync.user.folioTitle}`
                        : ''}
                    </Text>
                  </View>
                  <GhostActionButton
                    testID="profile-edit-btn"
                    label="编辑资料"
                    tone="klein"
                    size="sm"
                    icon={<Pencil size={13} strokeWidth={1.6} color={COLORS.klein} />}
                    onPress={() => {
                      triggerHaptic('selection');
                      setProfileEditVisible(true);
                    }}
                  />
                </View>

                {authSync.user.bio?.trim() ? (
                  <Text testID="profile-user-bio" style={styles.identityBio}>
                    {authSync.user.bio.trim()}
                  </Text>
                ) : null}

                <View
                  testID="profile-quota-meta-row"
                  style={styles.profileQuotaRow}
                >
                  <Text
                    testID="profile-media-quota"
                    style={styles.profileQuotaText}
                  >
                    媒体空间 {formatMediaBytes(authSync.user.usedMediaBytes)} /{' '}
                    {formatMediaBytes(authSync.user.quotaMediaBytes)}
                  </Text>
                  <Text
                    testID="profile-recovery-remaining"
                    style={styles.profileQuotaText}
                  >
                    恢复码 {authSync.user.recoveryCodesRemaining ?? 0} 枚
                  </Text>
                </View>

                <View style={styles.syncMetaRow}>
                  <View style={styles.syncMetaLeft}>
                    {authSync.syncState === 'offline' ? (
                      <CloudOff
                        size={16}
                        strokeWidth={1.6}
                        color={COLORS.inkMuted}
                      />
                    ) : (
                      <Cloud
                        size={16}
                        strokeWidth={1.6}
                        color={COLORS.klein}
                      />
                    )}
                    <GothicBadge
                      testID="cloud-sync-status-badge"
                      label={syncBadge.label}
                      tone={syncBadge.tone}
                      compact
                    />
                  </View>
                  <Text style={styles.syncTimeText}>
                    最近同步：{formatSyncTimestamp(authSync.lastSyncedAt)}
                  </Text>
                </View>

                <Text
                  testID="cloud-auto-sync-caption"
                  style={styles.autoSyncCaption}
                >
                  {authSync.syncState === 'offline' &&
                  authSync.pendingChangesCount > 0
                    ? `离线暂存 ${authSync.pendingChangesCount} 项改动，恢复联网后自动同步`
                    : settings.autoSyncEnabled
                      ? '已开启自动同步，登录与改动将与网页端双向同步'
                      : '已关闭自动同步，下拉刷新或点击立即同步可手动同步'}
                </Text>

                {authSync.syncState === 'syncing' ? (
                  <View
                    testID="profile-sync-progress-box"
                    style={styles.syncProgressBox}
                  >
                    <Text
                      testID="profile-sync-progress-text"
                      style={styles.syncProgressText}
                      numberOfLines={2}
                    >
                      {authSync.syncProgressText || '正在同步云端数据…'}
                    </Text>
                    <Pressable
                      testID="profile-sync-cancel-btn"
                      accessibilityRole="button"
                      accessibilityLabel="取消同步"
                      onPress={handleCancelSync}
                      style={({ pressed }) => [
                        styles.syncCancelBtn,
                        pressed ? styles.rowPressed : null,
                      ]}
                    >
                      <X size={13} strokeWidth={1.8} color={COLORS.crimson} />
                      <Text style={styles.syncCancelBtnText}>取消同步</Text>
                    </Pressable>
                  </View>
                ) : null}

                {authSync.lastSyncSummary ? (
                  <View
                    testID="cloud-sync-summary"
                    style={styles.syncSummaryBox}
                  >
                    <Text style={styles.syncSummaryText}>
                      对局：拉取 {authSync.lastSyncSummary.pulledMatches} 局 ·
                      推送 {authSync.lastSyncSummary.pushedMatches} 局
                    </Text>
                    <Text style={styles.syncSummarySub}>
                      剧本：拉取 {authSync.lastSyncSummary.pulledScripts} 套 ·
                      推送 {authSync.lastSyncSummary.pushedScripts} 套
                    </Text>
                  </View>
                ) : null}

                {displayedSyncError ? (
                  <View
                    testID="cloud-sync-error-box"
                    style={styles.inlineErrorBox}
                  >
                    <ShieldAlert
                      size={16}
                      strokeWidth={1.6}
                      color={COLORS.crimson}
                    />
                    <View style={styles.inlineErrorContent}>
                      <Text style={styles.inlineErrorText}>
                        {displayedSyncError}
                      </Text>
                      <Pressable
                        testID="cloud-sync-retry-btn"
                        accessibilityRole="button"
                        accessibilityLabel="重试同步"
                        disabled={authSync.syncState === 'syncing'}
                        onPress={() => void handleSyncNow()}
                        style={({ pressed }) => [
                          styles.inlineRetryBtn,
                          pressed ? styles.rowPressed : null,
                        ]}
                      >
                        <Text style={styles.inlineRetryBtnText}>重试同步</Text>
                      </Pressable>
                    </View>
                  </View>
                ) : null}

                <View style={styles.accountActionsRow}>
                  <WaxSealButton
                    testID="cloud-sync-now-btn"
                    label={
                      authSync.syncState === 'syncing'
                        ? '同步中…'
                        : '立即同步'
                    }
                    variant="klein"
                    size="sm"
                    disabled={authSync.syncState === 'syncing'}
                    icon={
                      <RefreshCw
                        size={16}
                        strokeWidth={1.6}
                        color="#FFFFFF"
                      />
                    }
                    onPress={() => void handleSyncNow()}
                    style={styles.syncPrimaryBtn}
                  />
                  <GhostActionButton
                    testID="auth-logout-btn"
                    label={loggingOut ? '正在退出…' : '退出登录'}
                    tone="crimson"
                    size="sm"
                    disabled={authSync.loading || loggingOut}
                    icon={
                      <LogOut
                        size={16}
                        strokeWidth={1.6}
                        color={COLORS.crimson}
                      />
                    }
                    onPress={handleRequestLogout}
                  />
                </View>

                <Pressable
                  testID="profile-cloud-trash-btn"
                  accessibilityRole="button"
                  accessibilityLabel="云端回收站"
                  onPress={() => {
                    triggerHaptic('selection');
                    setCloudTrashVisible(true);
                  }}
                  style={({ pressed }) => [
                    styles.cloudTrashRow,
                    pressed ? styles.rowPressed : null,
                  ]}
                >
                  <Trash2 size={15} strokeWidth={1.6} color={COLORS.inkSecondary} />
                  <View style={styles.actionRowMain}>
                    <Text style={styles.actionRowTitle}>云端回收站</Text>
                    <Text style={styles.actionRowMeta}>
                      30 天保留 · 当前 {authSync.trashCount} 项已删除记录
                    </Text>
                  </View>
                  <ChevronRight
                    size={16}
                    strokeWidth={1.6}
                    color={COLORS.inkMuted}
                  />
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={styles.surfaceBlock}>
              <View pointerEvents="none" style={styles.datumBarKlein} />
              <View style={styles.blockInner}>
                <View style={styles.modeSwitchRow}>
                  <Pressable
                    testID="auth-mode-login"
                    accessibilityRole="tab"
                    accessibilityState={{ selected: authMode === 'login' }}
                    onPress={() => handleSwitchAuthMode('login')}
                    style={[
                      styles.modeSwitchBtn,
                      authMode === 'login' ? styles.modeSwitchBtnActive : null,
                    ]}
                  >
                    <Text
                      style={[
                        styles.modeSwitchText,
                        authMode === 'login'
                          ? styles.modeSwitchTextActive
                          : null,
                      ]}
                    >
                      登录
                    </Text>
                  </Pressable>
                  <Pressable
                    testID="auth-mode-register"
                    accessibilityRole="tab"
                    accessibilityState={{ selected: authMode === 'register' }}
                    onPress={() => handleSwitchAuthMode('register')}
                    style={[
                      styles.modeSwitchBtn,
                      authMode === 'register'
                        ? styles.modeSwitchBtnActive
                        : null,
                    ]}
                  >
                    <Text
                      style={[
                        styles.modeSwitchText,
                        authMode === 'register'
                          ? styles.modeSwitchTextActive
                          : null,
                      ]}
                    >
                      注册
                    </Text>
                  </Pressable>
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={styles.fieldLabel}>
                    {authMode === 'login' ? '账号 / 邮箱' : '用户名'}
                  </Text>
                  <TextInput
                    testID="auth-identifier-input"
                    value={identifier}
                    onChangeText={setIdentifier}
                    placeholder={
                      authMode === 'login'
                        ? '输入账号名或绑定邮箱'
                        : '3–24 位小写字母、数字、下划线或短横线'
                    }
                    placeholderTextColor={COLORS.inkMuted}
                    autoCapitalize="none"
                    autoCorrect={false}
                    returnKeyType="next"
                    blurOnSubmit={false}
                    onSubmitEditing={() => passwordInputRef.current?.focus()}
                    style={styles.textInput}
                  />
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={styles.fieldLabel}>密码</Text>
                  <View style={styles.passwordInputWrap}>
                    <TextInput
                      ref={passwordInputRef}
                      testID="auth-password-input"
                      value={password}
                      onChangeText={setPassword}
                      placeholder="至少 8 位密码"
                      placeholderTextColor={COLORS.inkMuted}
                      secureTextEntry={!showPassword}
                      autoCapitalize="none"
                      autoCorrect={false}
                      returnKeyType={authMode === 'login' ? 'done' : 'next'}
                      blurOnSubmit={authMode === 'login'}
                      onSubmitEditing={() => {
                        if (authMode === 'login') {
                          void handleAuthSubmit();
                        } else {
                          displayNameInputRef.current?.focus();
                        }
                      }}
                      style={styles.passwordInput}
                    />
                    <Pressable
                      testID="auth-password-toggle"
                      accessibilityRole="button"
                      accessibilityLabel={
                        showPassword ? '隐藏密码' : '显示密码'
                      }
                      onPress={() => {
                        triggerHaptic('selection');
                        setShowPassword((prev) => !prev);
                      }}
                      style={styles.passwordToggleBtn}
                    >
                      {showPassword ? (
                        <EyeOff
                          size={16}
                          strokeWidth={1.6}
                          color={COLORS.inkSecondary}
                        />
                      ) : (
                        <Eye
                          size={16}
                          strokeWidth={1.6}
                          color={COLORS.inkSecondary}
                        />
                      )}
                    </Pressable>
                  </View>
                </View>

                {authMode === 'register' ? (
                  <>
                    <View style={styles.fieldGroup}>
                      <Text style={styles.fieldLabel}>昵称（选填）</Text>
                      <TextInput
                        ref={displayNameInputRef}
                        testID="auth-displayname-input"
                        value={displayName}
                        onChangeText={setDisplayName}
                        placeholder="展示在广场与手札的说书人昵称"
                        placeholderTextColor={COLORS.inkMuted}
                        maxLength={32}
                        returnKeyType="next"
                        blurOnSubmit={false}
                        onSubmitEditing={() =>
                          inviteCodeInputRef.current?.focus()
                        }
                        style={styles.textInput}
                      />
                    </View>

                    <View style={styles.fieldGroup}>
                      <Text style={styles.fieldLabel}>
                        {authSync.capabilities?.registrationMode ===
                        'invite_only'
                          ? '邀请码（必填）'
                          : '邀请码（选填）'}
                      </Text>
                      <TextInput
                        ref={inviteCodeInputRef}
                        testID="auth-invite-input"
                        value={inviteCode}
                        onChangeText={setInviteCode}
                        placeholder={
                          authSync.capabilities?.registrationMode ===
                          'invite_only'
                            ? '请输入站点邀请码'
                            : '如有邀请码请填写'
                        }
                        placeholderTextColor={COLORS.inkMuted}
                        autoCapitalize="none"
                        autoCorrect={false}
                        returnKeyType="done"
                        onSubmitEditing={() => void handleAuthSubmit()}
                        style={styles.textInput}
                      />
                    </View>
                  </>
                ) : null}

                {displayedAuthError ? (
                  <View testID="auth-error-box" style={styles.inlineErrorBox}>
                    <ShieldAlert
                      size={16}
                      strokeWidth={1.6}
                      color={COLORS.crimson}
                    />
                    <Text style={styles.inlineErrorText}>
                      {displayedAuthError}
                    </Text>
                  </View>
                ) : null}

                <WaxSealButton
                  testID="auth-submit-btn"
                  label={
                    authSubmitting
                      ? authMode === 'login'
                        ? '正在登录…'
                        : '正在注册…'
                      : authMode === 'login'
                        ? '登录云端账号'
                        : '注册并登录'
                  }
                  variant="klein"
                  fullWidth
                  disabled={authSubmitting}
                  onPress={() => void handleAuthSubmit()}
                />
              </View>
            </View>
          )}
        </View>

        {/* Section 2: Preferences & Settings */}
        <View testID="settings-section" style={styles.section}>
          <SectionHeader title="设置" meta="偏好配置" />

          <View style={styles.settingsGroupsStack}>
            {/* Group 1: 手感与启动 */}
            <SettingsGroupBlock
              testID="settings-group-startup"
              title="手感与启动"
              subtitle="触感反馈、预热加载、同步与开场动画"
              expanded={expandedGroups.startup}
              onToggle={() => toggleSettingsGroup('startup')}
            >
              <SettingToggleRow
                testID="setting-toggle-haptics"
                title="触感振动反馈"
                description="按钮与记录操作时提供轻触振动反馈（默认关闭）"
                value={settings.hapticsEnabled}
                onToggle={handleToggleHaptics}
              />

              <SettingToggleRow
                testID="setting-toggle-preload-stats"
                title="启动时后台预加载大榜"
                description="进入应用后在后台预热全站大榜与个人统计"
                value={settings.preloadStatsInBackground}
                onToggle={handleTogglePreloadStats}
              />

              <SettingToggleRow
                testID="setting-toggle-autosync"
                title="自动云端同步"
                description="登录、编辑对局或恢复联网时自动双向同步"
                value={settings.autoSyncEnabled}
                onToggle={handleToggleAutoSync}
              />

              <View style={styles.settingSegmentBlock}>
                <View style={styles.settingRowMain}>
                  <Text style={styles.actionRowTitle}>开场动画模式</Text>
                  <Text style={styles.actionRowMeta}>
                    控制启动月蚀过场动画的播放速度
                  </Text>
                </View>
                <View
                  testID="setting-intro-mode"
                  accessibilityRole="radiogroup"
                  accessibilityLabel="开场动画模式"
                  style={styles.segmentRow}
                >
                  {INTRO_MODE_OPTIONS.map((option, index) => {
                    const selected =
                      settings.introAnimationMode === option.value;
                    const isLast = index === INTRO_MODE_OPTIONS.length - 1;
                    return (
                      <Pressable
                        key={option.value}
                        testID={`setting-intro-mode-${option.value}`}
                        accessibilityRole="radio"
                        accessibilityLabel={`开场动画：${option.label}`}
                        accessibilityState={{ selected }}
                        onPress={() => handleSelectIntroMode(option.value)}
                        style={[
                          styles.segmentBtn,
                          !isLast ? styles.segmentBtnDivider : null,
                          selected ? styles.segmentBtnActive : null,
                        ]}
                      >
                        <Text
                          style={[
                            styles.segmentBtnText,
                            selected ? styles.segmentBtnTextActive : null,
                          ]}
                        >
                          {option.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            </SettingsGroupBlock>

            {/* Group 2: 建桌与记录 */}
            <SettingsGroupBlock
              testID="settings-group-setup"
              title="建桌与记录"
              subtitle="默认座位数、初始阶段与时间线展示"
              expanded={expandedGroups.setup}
              onToggle={() => toggleSettingsGroup('setup')}
            >
              <View
                style={[styles.settingSegmentBlock, styles.actionRowBorder]}
              >
                <View style={styles.settingRowMain}>
                  <Text style={styles.actionRowTitle}>默认开局人数</Text>
                  <Text style={styles.actionRowMeta}>
                    新建魔典对局时的默认座位数
                  </Text>
                </View>
                <View
                  testID="setting-default-seat-count"
                  accessibilityRole="radiogroup"
                  accessibilityLabel="默认开局人数"
                  style={styles.segmentRow}
                >
                  {SEAT_COUNT_OPTIONS.map((option, index) => {
                    const selected = settings.defaultSeatCount === option.value;
                    const isLast = index === SEAT_COUNT_OPTIONS.length - 1;
                    return (
                      <Pressable
                        key={option.value}
                        testID={`setting-seat-count-${option.value}`}
                        accessibilityRole="radio"
                        accessibilityState={{ selected }}
                        onPress={() => {
                          if (selected) return;
                          triggerHaptic('selection');
                          updateSyncedSettings({
                            defaultSeatCount: option.value,
                          });
                        }}
                        style={[
                          styles.segmentBtn,
                          !isLast ? styles.segmentBtnDivider : null,
                          selected ? styles.segmentBtnActive : null,
                        ]}
                      >
                        <Text
                          style={[
                            styles.segmentBtnText,
                            selected ? styles.segmentBtnTextActive : null,
                          ]}
                        >
                          {option.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View
                style={[styles.settingSegmentBlock, styles.actionRowBorder]}
              >
                <View style={styles.settingRowMain}>
                  <Text style={styles.actionRowTitle}>建桌初始阶段</Text>
                  <Text style={styles.actionRowMeta}>
                    新建对局时自动生成的起始时间轴阶段
                  </Text>
                </View>
                <View
                  testID="setting-initial-phase-mode"
                  accessibilityRole="radiogroup"
                  style={styles.segmentRow}
                >
                  {INITIAL_PHASE_OPTIONS.map((option, index) => {
                    const selected = settings.initialPhaseMode === option.value;
                    const isLast = index === INITIAL_PHASE_OPTIONS.length - 1;
                    return (
                      <Pressable
                        key={option.value}
                        testID={`setting-phase-mode-${option.value}`}
                        accessibilityRole="radio"
                        accessibilityState={{ selected }}
                        onPress={() => {
                          if (selected) return;
                          triggerHaptic('selection');
                          updateSyncedSettings({
                            initialPhaseMode: option.value,
                          });
                        }}
                        style={[
                          styles.segmentBtn,
                          !isLast ? styles.segmentBtnDivider : null,
                          selected ? styles.segmentBtnActive : null,
                        ]}
                      >
                        <Text
                          style={[
                            styles.segmentBtnText,
                            selected ? styles.segmentBtnTextActive : null,
                          ]}
                        >
                          {option.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View
                style={[styles.settingSegmentBlock, styles.actionRowBorder]}
              >
                <View style={styles.settingRowMain}>
                  <Text style={styles.actionRowTitle}>默认玩家命名格式</Text>
                  <Text style={styles.actionRowMeta}>
                    快速填充空白座位的默认名称样式
                  </Text>
                </View>
                <View
                  testID="setting-name-template"
                  accessibilityRole="radiogroup"
                  style={styles.segmentRow}
                >
                  {PLAYER_NAME_TEMPLATE_OPTIONS.map((option, index) => {
                    const selected =
                      settings.defaultPlayerNameTemplate === option.value;
                    const isLast =
                      index === PLAYER_NAME_TEMPLATE_OPTIONS.length - 1;
                    return (
                      <Pressable
                        key={option.value}
                        testID={`setting-name-template-${option.value}`}
                        accessibilityRole="radio"
                        accessibilityState={{ selected }}
                        onPress={() => {
                          if (selected) return;
                          triggerHaptic('selection');
                          updateSyncedSettings({
                            defaultPlayerNameTemplate: option.value,
                          });
                        }}
                        style={[
                          styles.segmentBtn,
                          !isLast ? styles.segmentBtnDivider : null,
                          selected ? styles.segmentBtnActive : null,
                        ]}
                      >
                        <Text
                          style={[
                            styles.segmentBtnText,
                            selected ? styles.segmentBtnTextActive : null,
                          ]}
                        >
                          {option.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <SettingToggleRow
                testID="setting-toggle-period"
                title="记录默认句号结尾"
                description="添加复盘记录时默认勾选自动补全中文句号"
                value={settings.defaultPeriodEnding}
                onToggle={handleTogglePeriodEnding}
              />

              <View
                style={[styles.settingSegmentBlock, styles.actionRowBorder]}
              >
                <View style={styles.settingRowMain}>
                  <Text style={styles.actionRowTitle}>日志排布密度</Text>
                  <Text style={styles.actionRowMeta}>
                    控制时间线日志条目的行间距与留白
                  </Text>
                </View>
                <View
                  testID="setting-log-density"
                  accessibilityRole="radiogroup"
                  style={styles.segmentRow}
                >
                  {LOG_DENSITY_OPTIONS.map((option, index) => {
                    const selected = settings.logDensity === option.value;
                    const isLast = index === LOG_DENSITY_OPTIONS.length - 1;
                    return (
                      <Pressable
                        key={option.value}
                        testID={`setting-log-density-${option.value}`}
                        accessibilityRole="radio"
                        accessibilityState={{ selected }}
                        onPress={() => {
                          if (selected) return;
                          triggerHaptic('selection');
                          updateSyncedSettings({ logDensity: option.value });
                        }}
                        style={[
                          styles.segmentBtn,
                          !isLast ? styles.segmentBtnDivider : null,
                          selected ? styles.segmentBtnActive : null,
                        ]}
                      >
                        <Text
                          style={[
                            styles.segmentBtnText,
                            selected ? styles.segmentBtnTextActive : null,
                          ]}
                        >
                          {option.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <SettingToggleRow
                testID="setting-toggle-inline-icons"
                title="日志行内显示角色标记"
                description="在复盘日志条目中展示涉及角色的阵营色点与标签"
                value={settings.showInlineRoleIcons}
                onToggle={() => {
                  triggerHaptic('selection');
                  updateSyncedSettings({
                    showInlineRoleIcons: !settings.showInlineRoleIcons,
                  });
                }}
              />

              <SettingToggleRow
                testID="setting-toggle-status-tags"
                title="日志显示状态变更标签"
                description="在条目下方展示中毒、醉酒、死亡等状态徽记"
                value={settings.showPlayerStatusTags}
                onToggle={() => {
                  triggerHaptic('selection');
                  updateSyncedSettings({
                    showPlayerStatusTags: !settings.showPlayerStatusTags,
                  });
                }}
                bordered={false}
              />
            </SettingsGroupBlock>

            {/* Group 3: 长图导出 */}
            <SettingsGroupBlock
              testID="settings-group-export"
              title="长图导出"
              subtitle="默认导出风格、说书人署名、水印与板块"
              expanded={expandedGroups.export}
              onToggle={() => toggleSettingsGroup('export')}
            >
              <View
                style={[styles.settingSegmentBlock, styles.actionRowBorder]}
              >
                <View style={styles.settingRowMain}>
                  <Text style={styles.actionRowTitle}>默认导出配色</Text>
                  <Text style={styles.actionRowMeta}>
                    长图导出弹窗打开时的默认版式主题
                  </Text>
                </View>
                <View
                  testID="setting-export-theme"
                  accessibilityRole="radiogroup"
                  style={styles.segmentRow}
                >
                  {EXPORT_THEME_OPTIONS.map((option, index) => {
                    const selected = settings.exportTheme === option.value;
                    const isLast = index === EXPORT_THEME_OPTIONS.length - 1;
                    return (
                      <Pressable
                        key={option.value}
                        testID={`setting-export-theme-${option.value}`}
                        accessibilityRole="radio"
                        accessibilityState={{ selected }}
                        onPress={() => {
                          if (selected) return;
                          triggerHaptic('selection');
                          updateSyncedSettings({ exportTheme: option.value });
                        }}
                        style={[
                          styles.segmentBtn,
                          !isLast ? styles.segmentBtnDivider : null,
                          selected ? styles.segmentBtnActive : null,
                        ]}
                      >
                        <Text
                          style={[
                            styles.segmentBtnText,
                            selected ? styles.segmentBtnTextActive : null,
                          ]}
                        >
                          {option.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View
                style={[styles.settingSegmentBlock, styles.actionRowBorder]}
              >
                <View style={styles.settingRowMain}>
                  <Text style={styles.actionRowTitle}>默认说书人署名</Text>
                  <Text style={styles.actionRowMeta}>
                    导出复盘长图时预填的说书人称呼（留空则不显示）
                  </Text>
                </View>
                <TextInput
                  testID="setting-storyteller-name-input"
                  value={displayedStorytellerName}
                  onChangeText={setStorytellerNameDraft}
                  onEndEditing={() => {
                    const clean = displayedStorytellerName.trim();
                    setStorytellerNameDraft(null);
                    if (clean !== settings.storytellerName) {
                      updateSyncedSettings({ storytellerName: clean });
                    }
                  }}
                  maxLength={32}
                  placeholder="例如：阿林 / 钟楼老说书人"
                  placeholderTextColor={COLORS.inkMuted}
                  style={styles.settingTextInput}
                />
              </View>

              <View
                style={[styles.settingSegmentBlock, styles.actionRowBorder]}
              >
                <View style={styles.settingRowMain}>
                  <Text style={styles.actionRowTitle}>长图水印样式</Text>
                  <Text style={styles.actionRowMeta}>
                    控制导出长图底栏与角标的水印展示
                  </Text>
                </View>
                <View
                  testID="setting-watermark-mode"
                  accessibilityRole="radiogroup"
                  style={styles.segmentRow}
                >
                  {WATERMARK_MODE_OPTIONS.map((option, index) => {
                    const selected = settings.watermarkMode === option.value;
                    const isLast = index === WATERMARK_MODE_OPTIONS.length - 1;
                    return (
                      <Pressable
                        key={option.value}
                        testID={`setting-watermark-mode-${option.value}`}
                        accessibilityRole="radio"
                        accessibilityState={{ selected }}
                        onPress={() => {
                          if (selected) return;
                          triggerHaptic('selection');
                          updateSyncedSettings({ watermarkMode: option.value });
                        }}
                        style={[
                          styles.segmentBtn,
                          !isLast ? styles.segmentBtnDivider : null,
                          selected ? styles.segmentBtnActive : null,
                        ]}
                      >
                        <Text
                          style={[
                            styles.segmentBtnText,
                            selected ? styles.segmentBtnTextActive : null,
                          ]}
                        >
                          {option.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                {settings.watermarkMode === 'custom' ? (
                  <TextInput
                    testID="setting-watermark-text-input"
                    value={displayedWatermarkText}
                    onChangeText={setWatermarkTextDraft}
                    onEndEditing={() => {
                      const clean = displayedWatermarkText.trim();
                      setWatermarkTextDraft(null);
                      if (clean !== settings.watermarkText) {
                        updateSyncedSettings({ watermarkText: clean });
                      }
                    }}
                    maxLength={64}
                    placeholder="输入自定义水印文案…"
                    placeholderTextColor={COLORS.inkMuted}
                    style={styles.settingTextInput}
                  />
                ) : null}
              </View>

              <SettingToggleRow
                testID="setting-toggle-demon-bluffs"
                title="长图默认包含恶魔伪装"
                description="导出长图时自动附带本局记录的三张恶魔伪装身份"
                value={settings.showDemonBluffs}
                onToggle={() => {
                  triggerHaptic('selection');
                  updateSyncedSettings({
                    showDemonBluffs: !settings.showDemonBluffs,
                  });
                }}
              />

              <SettingToggleRow
                testID="setting-toggle-match-awards"
                title="长图默认包含本局奖项"
                description="导出长图时展示 MVP、整蛊王等对局颁发的奖项"
                value={settings.showMatchAwards}
                onToggle={() => {
                  triggerHaptic('selection');
                  updateSyncedSettings({
                    showMatchAwards: !settings.showMatchAwards,
                  });
                }}
                bordered={false}
              />
            </SettingsGroupBlock>

            {/* Group 4: 隐私与统计 */}
            <SettingsGroupBlock
              testID="settings-group-privacy"
              title="隐私与统计"
              subtitle="全站匿名统计参与开关"
              expanded={expandedGroups.privacy}
              onToggle={() => toggleSettingsGroup('privacy')}
            >
              <SettingToggleRow
                testID="setting-toggle-stats-optin"
                title="参与全站匿名统计"
                description={
                  authSync.authenticated && authSync.user
                    ? '允许将已同步对局以匿名形式计入全站剧本与角色胜率大榜'
                    : '登录云端账号后可配置全站统计参与状态'
                }
                value={Boolean(authSync.user?.statsOptIn ?? true)}
                disabled={
                  !authSync.authenticated || !authSync.user || statsOptInBusy
                }
                onToggle={() => void handleToggleStatsOptIn()}
                bordered={Boolean(statsOptInError)}
              />
              {statsOptInError ? (
                <View style={styles.privacyErrorWrap}>
                  <View style={styles.inlineErrorBox}>
                    <ShieldAlert
                      size={15}
                      strokeWidth={1.6}
                      color={COLORS.crimson}
                    />
                    <Text style={styles.inlineErrorText}>
                      {statsOptInError}
                    </Text>
                  </View>
                </View>
              ) : null}
            </SettingsGroupBlock>
          </View>
        </View>

        {/* Section 3: Common Tools */}
        <View style={styles.section}>
          <SectionHeader title="常用工具" />

          <View style={styles.actionList}>
            <Pressable
              testID="profile-open-scripts-btn"
              accessibilityRole="button"
              accessibilityLabel="剧本库管理"
              onPress={() => {
                triggerHaptic('selection');
                onOpenScriptLibrary();
              }}
              style={({ pressed }) => [
                styles.actionRow,
                styles.actionRowBorder,
                pressed ? styles.rowPressed : null,
              ]}
            >
              <BookOpen size={16} strokeWidth={1.6} color={COLORS.ink} />
              <View style={styles.actionRowMain}>
                <Text style={styles.actionRowTitle}>剧本库管理</Text>
                <Text style={styles.actionRowMeta}>
                  内置 6 套 · 自定义 {customScriptCount} 套
                </Text>
              </View>
              <ChevronRight
                size={16}
                strokeWidth={1.6}
                color={COLORS.inkMuted}
              />
            </Pressable>

            <Pressable
              testID="profile-open-ai-import-btn"
              accessibilityRole="button"
              accessibilityLabel="相册 AI 搬运"
              onPress={() => {
                triggerHaptic('selection');
                onOpenAiImport();
              }}
              style={({ pressed }) => [
                styles.actionRow,
                styles.actionRowBorder,
                pressed ? styles.rowPressed : null,
              ]}
            >
              <Camera size={16} strokeWidth={1.6} color={COLORS.ink} />
              <View style={styles.actionRowMain}>
                <Text style={styles.actionRowTitle}>相册 AI 搬运</Text>
                <Text style={styles.actionRowMeta}>
                  截图识别或粘贴复盘文本快速导入
                </Text>
              </View>
              <ChevronRight
                size={16}
                strokeWidth={1.6}
                color={COLORS.inkMuted}
              />
            </Pressable>

            <Pressable
              testID="profile-open-editor-btn"
              accessibilityRole="button"
              accessibilityLabel={
                canResumeEditor ? '回到进行中魔典' : '新建魔典对局'
              }
              onPress={() => {
                triggerHaptic('selection');
                onOpenEditor();
              }}
              style={({ pressed }) => [
                styles.actionRow,
                pressed ? styles.rowPressed : null,
              ]}
            >
              <ScrollText size={16} strokeWidth={1.6} color={COLORS.ink} />
              <View style={styles.actionRowMain}>
                <Text style={styles.actionRowTitle}>
                  {canResumeEditor ? '回到进行中魔典' : '新建魔典对局'}
                </Text>
                <Text style={styles.actionRowMeta}>
                  {canResumeEditor
                    ? '继续编辑当前圆桌手札与时间线'
                    : '创建第一局圆桌手札与时间线'}
                </Text>
              </View>
              <ChevronRight
                size={16}
                strokeWidth={1.6}
                color={COLORS.inkMuted}
              />
            </Pressable>
          </View>
        </View>

        {/* Section 3: Local Backup */}
        <View style={styles.section}>
          <SectionHeader title="本地备份" meta="手札备份格式" />

          <View style={styles.actionList}>
            <Pressable
              testID="profile-export-backup-btn"
              accessibilityRole="button"
              accessibilityLabel="导出手札备份文件"
              disabled={exportingBackup}
              onPress={() => void handleExportBackup()}
              style={({ pressed }) => [
                styles.actionRow,
                styles.actionRowBorder,
                pressed ? styles.rowPressed : null,
              ]}
            >
              <Download size={16} strokeWidth={1.6} color={COLORS.klein} />
              <View style={styles.actionRowMain}>
                <Text style={styles.actionRowTitle}>
                  {exportingBackup ? '正在生成备份文件…' : '导出本地备份'}
                </Text>
                <Text style={styles.actionRowMeta}>
                  导出全部本地对局与自定义剧本，不含登录信息与接口密钥
                </Text>
              </View>
              <ChevronRight
                size={16}
                strokeWidth={1.6}
                color={COLORS.inkMuted}
              />
            </Pressable>

            <Pressable
              testID="profile-restore-backup-btn"
              accessibilityRole="button"
              accessibilityLabel="恢复本地备份"
              onPress={() => {
                triggerHaptic('selection');
                setRestorePanelOpen((prev) => !prev);
              }}
              style={({ pressed }) => [
                styles.actionRow,
                restorePanelOpen ? styles.actionRowBorder : null,
                pressed ? styles.rowPressed : null,
              ]}
            >
              <Upload size={16} strokeWidth={1.6} color={COLORS.ink} />
              <View style={styles.actionRowMain}>
                <Text style={styles.actionRowTitle}>恢复本地备份</Text>
                <Text style={styles.actionRowMeta}>
                  {Platform.OS === 'web'
                    ? '导入备份文件或粘贴备份文本写回本地手札'
                    : '粘贴备份文本写回本地手札'}
                </Text>
              </View>
              {restorePanelOpen ? (
                <ChevronUp
                  size={16}
                  strokeWidth={1.6}
                  color={COLORS.inkMuted}
                />
              ) : (
                <ChevronDown
                  size={16}
                  strokeWidth={1.6}
                  color={COLORS.inkMuted}
                />
              )}
            </Pressable>

            {restorePanelOpen ? (
              <View testID="profile-restore-panel" style={styles.restorePanel}>
                {Platform.OS === 'web' ? (
                  <GhostActionButton
                    testID="profile-restore-file-btn"
                    label="选择本地备份文件"
                    tone="klein"
                    size="sm"
                    fullWidth
                    icon={
                      <Upload
                        size={16}
                        strokeWidth={1.6}
                        color={COLORS.klein}
                      />
                    }
                    onPress={() => void handlePickRestoreFile()}
                  />
                ) : (
                  <Text style={styles.restoreNativeHint}>
                    请在下方粘贴导出的手札备份文本，解析确认后会合并写入本地记录。
                  </Text>
                )}

                <TextInput
                  testID="profile-restore-input"
                  value={restoreBackupText}
                  onChangeText={setRestoreBackupText}
                  placeholder="粘贴手札备份格式的完整备份文本…"
                  placeholderTextColor={COLORS.inkMuted}
                  multiline
                  numberOfLines={5}
                  textAlignVertical="top"
                  style={styles.multilineInput}
                />

                <View style={styles.restoreActionsRow}>
                  <GhostActionButton
                    label="收起"
                    tone="ink"
                    size="sm"
                    onPress={() => {
                      triggerHaptic('selection');
                      setRestorePanelOpen(false);
                    }}
                  />
                  <WaxSealButton
                    testID="profile-restore-submit-btn"
                    label={restoringBackup ? '正在写入…' : '解析并恢复'}
                    variant="klein"
                    size="sm"
                    disabled={restoringBackup || !restoreBackupText.trim()}
                    onPress={() => void handleRequestRestoreBackup()}
                    style={styles.restoreSubmitBtn}
                  />
                </View>
              </View>
            ) : null}
          </View>

          {backupNotice ? (
            <View
              testID="profile-backup-feedback"
              style={
                backupNotice.kind === 'error'
                  ? styles.inlineErrorBox
                  : styles.inlineSuccessBox
              }
            >
              {backupNotice.kind === 'error' ? (
                <ShieldAlert
                  size={16}
                  strokeWidth={1.6}
                  color={COLORS.crimson}
                />
              ) : (
                <Check size={16} strokeWidth={1.6} color={COLORS.klein} />
              )}
              <Text
                style={
                  backupNotice.kind === 'error'
                    ? styles.inlineErrorText
                    : styles.inlineSuccessText
                }
              >
                {backupNotice.text}
              </Text>
            </View>
          ) : null}
        </View>

        {/* Section 4: About & Updates */}
        <View style={styles.section}>
          <SectionHeader title="关于与更新" meta={APP_VERSION_LABEL} />

          <View style={styles.surfaceBlock}>
            <View style={styles.blockInner}>
              <View style={styles.versionRow}>
                <View style={styles.versionInfo}>
                  <Text style={styles.versionLabel}>当前版本</Text>
                  <Text style={styles.versionValue}>{APP_VERSION_LABEL}</Text>
                </View>
                <GhostActionButton
                  testID="settings-check-update-btn"
                  label={checkingUpdate ? '检查中…' : '检查更新'}
                  tone="klein"
                  size="sm"
                  disabled={checkingUpdate}
                  icon={
                    <RefreshCw
                      size={16}
                      strokeWidth={1.6}
                      color={COLORS.klein}
                    />
                  }
                  onPress={() => void handleCheckUpdate()}
                  style={styles.versionActionBtn}
                />
              </View>

              {updateCheckResult.error ? (
                <View
                  testID="settings-update-status"
                  style={styles.inlineErrorBox}
                >
                  <ShieldAlert
                    size={16}
                    strokeWidth={1.6}
                    color={COLORS.crimson}
                  />
                  <Text style={styles.inlineErrorText}>
                    {updateCheckResult.error}
                  </Text>
                </View>
              ) : latestPackageInfo ? (
                <View
                  testID="settings-update-available-card"
                  style={[
                    styles.updateAvailableInset,
                    latestPackageForceUpdate
                      ? styles.updateAvailableInsetForce
                      : null,
                  ]}
                >
                  <View style={styles.updateTitleRow}>
                    <Text style={styles.updateVersionTitle}>
                      v{latestPackageInfo.versionName}
                    </Text>
                    <View style={styles.updateMetaBadges}>
                      {latestPackageSizeLabel ? (
                        <Text style={styles.updateSizeTag}>
                          {latestPackageSizeLabel}
                        </Text>
                      ) : null}
                      <GothicBadge
                        label={latestPackageForceUpdate ? '强制更新' : '新版本'}
                        tone={latestPackageForceUpdate ? 'crimson' : 'klein'}
                        compact
                      />
                    </View>
                  </View>

                  {latestPackageForceUpdate ? (
                    <View
                      testID="settings-force-update-banner"
                      style={styles.forceUpdateBar}
                    >
                      <ShieldAlert
                        size={16}
                        strokeWidth={1.6}
                        color="#FFFFFF"
                      />
                      <Text style={styles.forceUpdateBarText}>
                        当前版本过低，请先下载安装最新安装包以继续同步。
                      </Text>
                    </View>
                  ) : null}

                  {latestPackageNotes ? (
                    <Text style={styles.updateNotesText}>
                      {latestPackageNotes}
                    </Text>
                  ) : null}

                  {latestPackageDownloadUrl ? (
                    <WaxSealButton
                      testID="settings-download-apk-btn"
                      label="下载新版本安装包"
                      variant="klein"
                      size="sm"
                      fullWidth
                      icon={
                        <Download
                          size={16}
                          strokeWidth={1.6}
                          color="#FFFFFF"
                        />
                      }
                      onPress={() => {
                        triggerHaptic('selection');
                        const resolved = resolvePackageDownloadUrl(
                          latestPackageDownloadUrl,
                          authSync.serverBaseUrl,
                        );
                        void Linking.openURL(resolved);
                      }}
                    />
                  ) : null}
                </View>
              ) : updateCheckResult.checked || activeRelease ? (
                <View
                  testID="settings-update-status"
                  style={styles.updateStatusBox}
                >
                  <Text style={styles.updateUpToDateText}>
                    {activeRelease?.latest?.versionName
                      ? `当前已是最新版本（最新 v${activeRelease.latest.versionName}）。`
                      : '当前已是最新版本，暂未发布更高版本。'}
                  </Text>
                </View>
              ) : null}

              <View style={styles.blockDivider} />

              <View style={styles.versionRow}>
                <View style={styles.versionInfo}>
                  <Text style={styles.versionLabel}>应用内更新</Text>
                  <Text style={styles.otaSubtitleText}>
                    无需重新安装，快速获取界面与规则修复
                  </Text>
                </View>
                <GhostActionButton
                  testID="settings-check-ota-btn"
                  label={checkingOta ? '检查中…' : '检查应用内更新'}
                  tone="klein"
                  size="sm"
                  disabled={checkingOta}
                  icon={
                    <RefreshCw
                      size={16}
                      strokeWidth={1.6}
                      color={COLORS.klein}
                    />
                  }
                  onPress={() => void handleCheckOta()}
                  style={styles.versionActionBtn}
                />
              </View>

              {otaResult ? (
                <View
                  testID="settings-ota-status"
                  style={
                    otaResult.downloaded
                      ? styles.otaDownloadedInset
                      : styles.updateStatusBox
                  }
                >
                  <Text style={styles.updateNotesText}>
                    {otaResult.message}
                  </Text>
                  {otaResult.updateId ? (
                    <Text style={styles.otaUpdateIdText}>
                      账号标识：{otaResult.updateId}
                    </Text>
                  ) : null}
                  {otaReloadError ? (
                    <Text style={styles.inlineErrorText}>{otaReloadError}</Text>
                  ) : null}
                  {otaResult.downloaded ? (
                    <WaxSealButton
                      testID="settings-reload-ota-btn"
                      label={
                        reloadingOta ? '正在重启…' : '立即重启应用更新'
                      }
                      variant="klein"
                      size="sm"
                      fullWidth
                      disabled={reloadingOta}
                      icon={
                        <RotateCcw
                          size={16}
                          strokeWidth={1.6}
                          color="#FFFFFF"
                        />
                      }
                      onPress={() => void handleReloadOta()}
                    />
                  ) : null}
                </View>
              ) : null}
            </View>
          </View>
        </View>
      </ScrollView>

      {/* Profile Edit Modal */}
      {authSync.authenticated && authSync.user && authSync.sessionToken ? (
        <ProfileEditModal
          visible={profileEditVisible}
          user={authSync.user}
          serverBaseUrl={authSync.serverBaseUrl}
          sessionToken={authSync.sessionToken}
          cosMediaConfigured={authSync.capabilities?.cosMediaConfigured ?? true}
          onClose={() => setProfileEditVisible(false)}
        />
      ) : null}

      {/* Cloud 30-Day Trash Modal */}
      {authSync.authenticated && authSync.sessionToken ? (
        <CloudTrashModal
          visible={cloudTrashVisible}
          serverBaseUrl={authSync.serverBaseUrl}
          sessionToken={authSync.sessionToken}
          onClose={() => setCloudTrashVisible(false)}
          onRestored={() => {
            onBackupRestored?.();
          }}
        />
      ) : null}

      {/* Destructive Action Confirmation Modal */}
      <Modal
        visible={pendingConfirm !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setPendingConfirm(null)}
      >
        <View testID="profile-confirm-modal" style={styles.confirmBackdrop}>
          <View style={styles.confirmCard}>
            <Text style={styles.confirmTitle}>
              {pendingConfirm?.kind === 'logout'
                ? '确认退出登录'
                : '确认恢复本地备份'}
            </Text>

            {pendingConfirm?.kind === 'logout' ? (
              <Text style={styles.confirmBody}>
                {authSync.pendingChangesCount > 0
                  ? `当前仍有 ${authSync.pendingChangesCount} 项本地改动尚未同步到云端，退出后将清空待同步队列。本地已保存的对局不会丢失，确定退出吗？`
                  : '退出后本地已保存的对局不会丢失，下次登录可继续同步。确定要退出当前账号吗？'}
              </Text>
            ) : pendingConfirm?.kind === 'restore' ? (
              <Text style={styles.confirmBody}>
                即将写入 {pendingConfirm.matches.length} 局手札与{' '}
                {pendingConfirm.customScripts.length}{' '}
                套自定义剧本。相同编号的本地记录将被备份内容覆盖，其余本地记录会保留。确定继续吗？
              </Text>
            ) : null}

            <View style={styles.confirmActions}>
              <GhostActionButton
                testID="confirm-dialog-cancel-btn"
                label="取消"
                tone="ink"
                size="sm"
                onPress={() => {
                  triggerHaptic('selection');
                  setPendingConfirm(null);
                }}
                style={styles.confirmBtn}
              />
              <WaxSealButton
                testID="confirm-dialog-confirm-btn"
                label={
                  pendingConfirm?.kind === 'logout' ? '确认退出' : '确认恢复'
                }
                variant={
                  pendingConfirm?.kind === 'logout' ? 'danger' : 'klein'
                }
                size="sm"
                disabled={loggingOut || restoringBackup}
                onPress={() => {
                  if (pendingConfirm?.kind === 'logout') {
                    void executeLogout();
                  } else if (pendingConfirm?.kind === 'restore') {
                    void executeRestoreBackup(
                      pendingConfirm.matches,
                      pendingConfirm.customScripts,
                    );
                  }
                }}
                style={styles.confirmBtn}
              />
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  header: {
    height: 52,
    paddingHorizontal: SPACING.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  headerTitle: {
    fontFamily: FONTS.display,
    fontSize: 19,
    fontWeight: '600',
    color: COLORS.ink,
  },
  archiveCount: {
    fontFamily: FONTS.mono,
    fontSize: 12,
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.xxl,
    gap: SPACING.xl,
  },
  section: {
    gap: SPACING.md,
  },

  // Surface block (hairline frame, zero nested dark box-in-box)
  surfaceBlock: {
    position: 'relative',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.sm,
    overflow: 'hidden',
  },
  datumBarKlein: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 3,
    backgroundColor: COLORS.klein,
  },
  blockInner: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.lg,
    gap: SPACING.md,
  },

  // Recovery codes card
  recoveryCard: {
    position: 'relative',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.klein,
    borderRadius: RADII.sm,
    paddingLeft: SPACING.lg + 3,
    paddingRight: SPACING.lg,
    paddingVertical: SPACING.md,
    gap: SPACING.sm,
    overflow: 'hidden',
  },
  recoveryHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  recoveryTitle: {
    fontFamily: FONTS.display,
    fontSize: 15,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    color: COLORS.klein,
  },
  recoveryHint: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.inkSecondary,
  },
  recoveryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
    paddingVertical: SPACING.xs,
  },
  recoveryCell: {
    width: '48.5%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.canvas,
  },
  recoveryIndex: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: COLORS.inkMuted,
    fontVariant: ['tabular-nums'],
  },
  recoveryCodeText: {
    flex: 1,
    fontFamily: FONTS.mono,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.ink,
    fontVariant: ['tabular-nums'],
  },

  // Logged-in identity & sync
  identityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  avatarTriggerWrap: {
    borderRadius: RADII.sm,
  },
  cloudTrashRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    paddingTop: SPACING.md,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
    minHeight: 48,
  },
  identityMain: {
    flex: 1,
    gap: SPACING.xs,
  },
  identityNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    flexWrap: 'wrap',
  },
  identityName: {
    ...TYPOGRAPHY.h2,
    flexShrink: 1,
  },
  identityHandle: {
    fontFamily: FONTS.mono,
    fontSize: 12,
    color: COLORS.inkSecondary,
  },
  identityBio: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.inkSecondary,
  },
  profileQuotaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    paddingTop: SPACING.xs,
  },
  profileQuotaText: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: COLORS.inkMuted,
    fontVariant: ['tabular-nums'],
  },
  syncMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    paddingTop: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
  },
  syncMetaLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  syncTimeText: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  autoSyncCaption: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 18,
    fontVariant: ['tabular-nums'],
    color: COLORS.inkMuted,
  },
  syncSummaryBox: {
    borderLeftWidth: 2,
    borderLeftColor: COLORS.klein,
    backgroundColor: COLORS.kleinTint,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    gap: SPACING.xs,
  },
  syncProgressBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    borderLeftWidth: 3,
    borderLeftColor: COLORS.klein,
    backgroundColor: COLORS.elevated,
    borderRadius: RADII.xs,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  syncProgressText: {
    flex: 1,
    fontFamily: FONTS.mono,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.ink,
    fontVariant: ['tabular-nums'],
  },
  syncCancelBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.sm,
    height: 30,
    borderWidth: 1,
    borderColor: COLORS.crimson,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surface,
  },
  syncCancelBtnText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.crimson,
  },
  syncSummaryText: {
    fontFamily: FONTS.mono,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.ink,
    fontVariant: ['tabular-nums'],
  },
  syncSummarySub: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  accountActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  syncPrimaryBtn: {
    flex: 1,
  },

  // Logged-out auth mode switch & inputs
  modeSwitchRow: {
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.xs,
    overflow: 'hidden',
  },
  modeSwitchBtn: {
    flex: 1,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surface,
  },
  modeSwitchBtnActive: {
    backgroundColor: COLORS.klein,
  },
  modeSwitchText: {
    fontFamily: FONTS.body,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.ink,
  },
  modeSwitchTextActive: {
    color: '#FFFFFF',
  },
  fieldGroup: {
    gap: SPACING.xs,
  },
  fieldLabel: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  textInput: {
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
  passwordInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
    paddingLeft: SPACING.md,
  },
  passwordInput: {
    flex: 1,
    minHeight: 44,
    fontFamily: FONTS.body,
    fontSize: 14,
    color: COLORS.ink,
    paddingVertical: 0,
  },
  passwordToggleBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  multilineInput: {
    minHeight: 112,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    fontFamily: FONTS.mono,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.ink,
  },

  // Feedback boxes
  inlineErrorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.sm,
    borderLeftWidth: 3,
    borderLeftColor: COLORS.crimson,
    backgroundColor: COLORS.crimsonTint,
    borderRadius: RADII.xs,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  inlineErrorContent: {
    flex: 1,
    gap: SPACING.sm,
  },
  inlineErrorText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.crimson,
  },
  inlineRetryBtn: {
    alignSelf: 'flex-start',
    paddingHorizontal: SPACING.md,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.sm,
    backgroundColor: COLORS.crimson,
  },
  inlineRetryBtnText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  inlineSuccessBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.sm,
    borderLeftWidth: 3,
    borderLeftColor: COLORS.klein,
    backgroundColor: COLORS.kleinTint,
    borderRadius: RADII.xs,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  inlineSuccessText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 18,
    fontVariant: ['tabular-nums'],
    color: COLORS.ink,
  },

  // Action lists
  actionList: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.sm,
    overflow: 'hidden',
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.md,
    minHeight: 56,
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.md,
    minHeight: 58,
  },
  settingRowDisabled: {
    opacity: 0.55,
  },
  settingsGroupsStack: {
    gap: SPACING.md,
  },
  settingsGroupCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.sm,
    overflow: 'hidden',
  },
  settingsGroupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.md,
    backgroundColor: COLORS.canvas,
    minHeight: 52,
  },
  settingsGroupHeaderMain: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  settingsGroupTitle: {
    fontFamily: FONTS.display,
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.ink,
  },
  settingsGroupSubtitle: {
    fontFamily: FONTS.body,
    fontSize: 11,
    color: COLORS.inkMuted,
  },
  settingTextInput: {
    minHeight: 40,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
    paddingHorizontal: SPACING.md,
    fontFamily: FONTS.body,
    fontSize: 13,
    color: COLORS.ink,
  },
  privacyErrorWrap: {
    paddingHorizontal: SPACING.md,
    paddingBottom: SPACING.md,
  },
  settingRowMain: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  switchTrack: {
    width: 44,
    height: 24,
    borderRadius: RADII.sm,
    borderWidth: 1,
    padding: 3,
    justifyContent: 'center',
    flexShrink: 0,
  },
  switchTrackOn: {
    backgroundColor: COLORS.klein,
    borderColor: COLORS.klein,
    alignItems: 'flex-end',
  },
  switchTrackOff: {
    backgroundColor: COLORS.elevated,
    borderColor: COLORS.hairline,
    alignItems: 'flex-start',
  },
  switchThumb: {
    width: 16,
    height: 16,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.surface,
  },
  switchThumbOn: {
    borderWidth: 0,
  },
  switchThumbOff: {
    borderWidth: 1,
    borderColor: COLORS.inkMuted,
  },
  settingSegmentBlock: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.md,
    gap: SPACING.sm,
  },
  segmentRow: {
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.xs,
    overflow: 'hidden',
  },
  segmentBtn: {
    flex: 1,
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surface,
  },
  segmentBtnDivider: {
    borderRightWidth: 1,
    borderRightColor: COLORS.hairline,
  },
  segmentBtnActive: {
    backgroundColor: COLORS.klein,
  },
  segmentBtnText: {
    fontFamily: FONTS.body,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.ink,
  },
  segmentBtnTextActive: {
    color: '#FFFFFF',
  },
  actionRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  rowPressed: {
    backgroundColor: COLORS.kleinTint,
  },
  actionRowMain: {
    flex: 1,
    gap: SPACING.xs,
  },
  actionRowTitle: {
    fontFamily: FONTS.body,
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.ink,
  },
  actionRowMeta: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
    color: COLORS.inkSecondary,
  },
  restorePanel: {
    padding: SPACING.md,
    gap: SPACING.sm,
    backgroundColor: COLORS.surface,
  },
  restoreNativeHint: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.inkSecondary,
  },
  restoreActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  restoreSubmitBtn: {
    flex: 1,
  },

  // Version & update block (flattened inset cards with COLORS.elevated, zero nested dark borders)
  blockDivider: {
    height: 1,
    backgroundColor: COLORS.hairline,
  },
  versionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
  },
  versionInfo: {
    flex: 1,
    minWidth: 0,
    gap: SPACING.xs,
  },
  versionActionBtn: {
    flexShrink: 0,
  },
  versionLabel: {
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.inkSecondary,
  },
  versionValue: {
    fontFamily: FONTS.mono,
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.ink,
    fontVariant: ['tabular-nums'],
  },
  updateStatusBox: {
    borderLeftWidth: 2,
    borderLeftColor: COLORS.klein,
    backgroundColor: COLORS.elevated,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    gap: SPACING.xs,
  },
  updateAvailableInset: {
    backgroundColor: COLORS.elevated,
    borderLeftWidth: 3,
    borderLeftColor: COLORS.klein,
    borderRadius: RADII.xs,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.md,
    gap: SPACING.sm,
  },
  updateAvailableInsetForce: {
    borderLeftColor: COLORS.crimson,
  },
  updateTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  updateVersionTitle: {
    fontFamily: FONTS.mono,
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.ink,
    fontVariant: ['tabular-nums'],
  },
  updateMetaBadges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  updateSizeTag: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  forceUpdateBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    backgroundColor: COLORS.crimson,
    borderRadius: RADII.xs,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.sm,
  },
  forceUpdateBarText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 16,
    color: '#FFFFFF',
  },
  updateNotesText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.inkSecondary,
  },
  updateUpToDateText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 18,
    fontVariant: ['tabular-nums'],
    color: COLORS.inkSecondary,
  },
  otaSubtitleText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 16,
    color: COLORS.inkMuted,
  },
  otaDownloadedInset: {
    borderLeftWidth: 3,
    borderLeftColor: COLORS.klein,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.elevated,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.md,
    gap: SPACING.sm,
  },
  otaUpdateIdText: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: COLORS.inkMuted,
    fontVariant: ['tabular-nums'],
  },

  // Confirmation modal
  confirmBackdrop: {
    flex: 1,
    backgroundColor: COLORS.scrim,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.xl,
  },
  confirmCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.ink,
    borderTopWidth: 2,
    borderTopColor: COLORS.klein,
    borderRadius: RADII.sm,
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  confirmTitle: {
    fontFamily: FONTS.display,
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.ink,
  },
  confirmBody: {
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 20,
    fontVariant: ['tabular-nums'],
    color: COLORS.inkSecondary,
  },
  confirmActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: SPACING.sm,
    marginTop: SPACING.xs,
  },
  confirmBtn: {
    minWidth: 96,
  },
});
