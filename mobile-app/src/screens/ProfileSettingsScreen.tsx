import React, { useState } from 'react';
import {
  Linking,
  Platform,
  Pressable,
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
  KeyRound,
  LogOut,
  RefreshCw,
  RotateCcw,
  ScrollText,
  ShieldAlert,
  Upload,
} from 'lucide-react-native';
import type { GroupBadgeTone } from '@/lib/accountContent';
import {
  DEFAULT_PRODUCTION_SERVER_BASE_URL,
  normalizeServerBaseUrl,
  type MobileAppLatestResponse,
} from '../api/mobileApiClient';
import type { Match } from '../core/sharedEngine';
import {
  ClocktowerCrestIcon,
  GhostActionButton,
  GothicBadge,
  LunarPhaseStrip,
  SectionHeader,
  WaxSealButton,
  type GothicBadgeTone,
} from '../components/TarotPrimitives';
import {
  authSyncStore,
  useAuthSync,
  type AuthSyncState,
} from '../storage/authSyncStore';
import { mobileMatchStore } from '../storage/matchStore';
import {
  buildMobileBackupBundle,
  exportBackupJsonOnWeb,
  parseMobileBackupBundle,
} from '../storage/mobileBackup';
import {
  checkAndFetchOtaUpdate,
  reloadOtaUpdate,
  type OtaUpdateCheckResult,
} from '../storage/mobileOtaUpdater';
import {
  COLORS,
  FONTS,
  RADII,
  SPACING,
  TYPOGRAPHY,
} from '../theme/gothicTarot';

const APP_VERSION_LABEL = 'v1.0.0';
const APP_VERSION_CODE = 1;

type AuthFormMode = 'login' | 'register';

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

function formatApkSizeMb(bytes?: number | null): string | null {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) {
    return null;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function resolveApkDownloadUrl(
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

function pickJsonFileOnWeb(): Promise<string | null> {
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

  // Auth form state
  const [authMode, setAuthMode] = useState<AuthFormMode>('login');
  const [identifier, setIdentifier] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [displayName, setDisplayName] = useState<string>('');
  const [inviteCode, setInviteCode] = useState<string>('');
  const [authActionError, setAuthActionError] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState<boolean>(false);

  // Cloud sync action state
  const [syncActionError, setSyncActionError] = useState<string | null>(null);

  // Backup / restore state
  const [exportingBackup, setExportingBackup] = useState<boolean>(false);
  const [restorePanelOpen, setRestorePanelOpen] = useState<boolean>(false);
  const [restoreJsonText, setRestoreJsonText] = useState<string>('');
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
  const [otaResult, setOtaResult] = useState<OtaUpdateCheckResult | null>(null);

  const handleSwitchAuthMode = (next: AuthFormMode) => {
    setAuthMode(next);
    setAuthActionError(null);
  };

  const handleAuthSubmit = async () => {
    if (authSubmitting) return;
    const trimmedIdentifier = identifier.trim();
    if (!trimmedIdentifier) {
      setAuthActionError(
        authMode === 'login' ? '请输入账号名或邮箱' : '请输入注册用户名',
      );
      return;
    }
    if (password.length < 8) {
      setAuthActionError('密码长度至少需要 8 位');
      return;
    }

    setAuthSubmitting(true);
    setAuthActionError(null);
    setSyncActionError(null);

    try {
      if (authMode === 'login') {
        await authSync.login(trimmedIdentifier, password);
      } else {
        await authSync.register({
          handle: trimmedIdentifier,
          password,
          displayName: displayName.trim() || undefined,
          inviteCode: inviteCode.trim() || undefined,
        });
      }
      setPassword('');
    } catch (err) {
      setAuthActionError(
        err instanceof Error
          ? err.message
          : authMode === 'login'
            ? '登录失败，请检查账号和密码'
            : '注册失败，请检查填写内容',
      );
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleSyncNow = async () => {
    if (authSync.syncState === 'syncing') return;
    setSyncActionError(null);
    try {
      await authSyncStore.syncNow(mobileMatchStore);
    } catch (err) {
      setSyncActionError(
        err instanceof Error ? err.message : '云端同步失败，请稍后重试',
      );
    }
  };

  const handleLogout = async () => {
    setSyncActionError(null);
    setAuthActionError(null);
    await authSync.logout();
  };

  const handleExportBackup = async () => {
    if (exportingBackup) return;
    setExportingBackup(true);
    setBackupNotice(null);
    try {
      const summaries = await mobileMatchStore.ensureSeeded();
      const loadedMatches: Match[] = [];
      for (const summary of summaries) {
        const full = await mobileMatchStore.getMatch(summary.id);
        if (full) {
          loadedMatches.push(full);
        }
      }
      const scripts = await mobileMatchStore.listCustomScripts();
      const bundleJson = buildMobileBackupBundle(loadedMatches, scripts);
      const filename = buildBackupFilename();
      const downloaded = exportBackupJsonOnWeb(filename, bundleJson);
      if (downloaded) {
        setBackupNotice({
          kind: 'success',
          text: `已导出本地备份 ${filename}（${loadedMatches.length} 局手札 · ${scripts.length} 套自定义剧本，不含账号凭证与 API Key）。`,
        });
      } else {
        setBackupNotice({
          kind: 'success',
          text: `已生成本地备份 JSON（${loadedMatches.length} 局手札 · ${scripts.length} 套自定义剧本，当前环境不支持直接浏览器下载）。`,
        });
      }
    } catch (err) {
      setBackupNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : '导出本地备份失败',
      });
    } finally {
      setExportingBackup(false);
    }
  };

  const handlePickRestoreFile = async () => {
    const content = await pickJsonFileOnWeb();
    if (content !== null) {
      setRestoreJsonText(content);
      setBackupNotice(null);
    }
  };

  const handleRestoreBackup = async () => {
    if (restoringBackup) return;
    const parsed = parseMobileBackupBundle(restoreJsonText);
    if (!parsed.ok) {
      setBackupNotice({ kind: 'error', text: parsed.error });
      return;
    }

    setRestoringBackup(true);
    setBackupNotice(null);
    try {
      await mobileMatchStore.ensureSeeded();
      for (const script of parsed.customScripts) {
        await mobileMatchStore.saveCustomScript(script);
      }
      for (const match of parsed.matches) {
        await mobileMatchStore.saveMatch(match);
      }
      setRestoreJsonText('');
      setRestorePanelOpen(false);
      setBackupNotice({
        kind: 'success',
        text: `已恢复 ${parsed.matches.length} 局手札与 ${parsed.customScripts.length} 套自定义剧本到本地。`,
      });
      onBackupRestored?.();
    } catch (err) {
      setBackupNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : '写回本地备份失败',
      });
    } finally {
      setRestoringBackup(false);
    }
  };

  const handleCheckUpdate = async () => {
    if (checkingUpdate) return;
    setCheckingUpdate(true);
    try {
      const release = await authSyncStore.checkAppUpdate({
        currentVersionCode: APP_VERSION_CODE,
      });
      if (!release) {
        setUpdateCheckResult({
          checked: true,
          error:
            authSyncStore.getSnapshot().error ||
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
      setCheckingUpdate(false);
    }
  };

  const handleCheckOta = async () => {
    if (checkingOta) return;
    setCheckingOta(true);
    try {
      const res = await checkAndFetchOtaUpdate();
      setOtaResult(res);
    } finally {
      setCheckingOta(false);
    }
  };

  const handleReloadOta = async () => {
    if (reloadingOta) return;
    setReloadingOta(true);
    try {
      await reloadOtaUpdate();
    } finally {
      setReloadingOta(false);
    }
  };

  const syncBadge = getSyncBadgeDisplay(authSync.syncState);
  const activeRelease = updateCheckResult.release ?? authSync.latestRelease;
  const latestApkInfo =
    activeRelease?.hasUpdate && activeRelease.latest
      ? activeRelease.latest
      : null;
  const latestApkForceUpdate = Boolean(
    activeRelease?.forceUpdate || latestApkInfo?.forceUpdate,
  );
  const latestApkSizeLabel = formatApkSizeMb(
    latestApkInfo?.fileSize || activeRelease?.fileSize,
  );
  const latestApkNotes =
    latestApkInfo?.releaseNotes?.trim() ||
    activeRelease?.releaseNotes?.trim() ||
    '';
  const latestApkDownloadUrl =
    latestApkInfo?.downloadUrl?.trim() ||
    activeRelease?.downloadUrl?.trim() ||
    '';
  const displayedAuthError =
    authActionError ??
    (authSync.syncState === 'error' ? authSync.error : null);
  const displayedSyncError =
    syncActionError ??
    (authSync.syncState === 'error' ? authSync.error : null);

  return (
    <View testID={testID} style={styles.root}>
      {/* Architectural Top Masthead */}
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
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Section 1: Cloud Account & Sync */}
        <View style={styles.section}>
          <SectionHeader
            title="云端账号与同步"
            meta={authSync.authenticated ? syncBadge.label : '离线可用'}
          />

          {/* One-time Recovery Codes Panel (shown right after registration) */}
          {authSync.recoveryCodes && authSync.recoveryCodes.length > 0 ? (
            <View testID="auth-recovery-codes" style={styles.recoveryCard}>
              <View pointerEvents="none" style={styles.datumBarKlein} />
              <View style={styles.recoveryHead}>
                <KeyRound size={15} strokeWidth={1.7} color={COLORS.klein} />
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
                icon={<Check size={14} strokeWidth={1.8} color="#FFFFFF" />}
                fullWidth
                onPress={authSync.clearRecoveryCodes}
              />
            </View>
          ) : null}

          {authSync.authenticated && authSync.user ? (
            <View style={styles.surfaceBlock}>
              <View pointerEvents="none" style={styles.datumBarKlein} />
              <View style={styles.blockInner}>
                <View style={styles.identityRow}>
                  <View style={styles.crestSeal}>
                    <ClocktowerCrestIcon size={24} color={COLORS.ink} />
                  </View>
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
                    </Text>
                  </View>
                </View>

                <View style={styles.syncMetaRow}>
                  <View style={styles.syncMetaLeft}>
                    {authSync.syncState === 'offline' ? (
                      <CloudOff
                        size={14}
                        strokeWidth={1.6}
                        color={COLORS.inkMuted}
                      />
                    ) : (
                      <Cloud
                        size={14}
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
                    : '已开启自动同步 · 登录与改动将与网页端双向同步'}
                </Text>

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
                  <View style={styles.inlineErrorBox}>
                    <ShieldAlert
                      size={14}
                      strokeWidth={1.7}
                      color={COLORS.crimson}
                    />
                    <Text style={styles.inlineErrorText}>
                      {displayedSyncError}
                    </Text>
                  </View>
                ) : null}

                <View style={styles.accountActionsRow}>
                  <WaxSealButton
                    testID="cloud-sync-now-btn"
                    label={
                      authSync.syncState === 'syncing'
                        ? '同步中…'
                        : '立即刷新'
                    }
                    variant="klein"
                    size="sm"
                    disabled={authSync.syncState === 'syncing'}
                    icon={
                      <RefreshCw
                        size={14}
                        strokeWidth={1.8}
                        color="#FFFFFF"
                      />
                    }
                    onPress={() => void handleSyncNow()}
                    style={styles.syncPrimaryBtn}
                  />
                  <GhostActionButton
                    testID="auth-logout-btn"
                    label="退出登录"
                    tone="crimson"
                    size="sm"
                    disabled={authSync.loading}
                    icon={
                      <LogOut
                        size={14}
                        strokeWidth={1.7}
                        color={COLORS.crimson}
                      />
                    }
                    onPress={() => void handleLogout()}
                  />
                </View>
              </View>
            </View>
          ) : (
            <View style={styles.surfaceBlock}>
              <View pointerEvents="none" style={styles.datumBarKlein} />
              <View style={styles.blockInner}>
                {/* Sharp 0-2px Login / Register Switch */}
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
                        : '3–24 位小写字母、数字或下划线'
                    }
                    placeholderTextColor={COLORS.inkMuted}
                    autoCapitalize="none"
                    autoCorrect={false}
                    style={styles.textInput}
                  />
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={styles.fieldLabel}>密码</Text>
                  <TextInput
                    testID="auth-password-input"
                    value={password}
                    onChangeText={setPassword}
                    placeholder="至少 8 位密码"
                    placeholderTextColor={COLORS.inkMuted}
                    secureTextEntry
                    autoCapitalize="none"
                    autoCorrect={false}
                    style={styles.textInput}
                  />
                </View>

                {authMode === 'register' ? (
                  <>
                    <View style={styles.fieldGroup}>
                      <Text style={styles.fieldLabel}>昵称（选填）</Text>
                      <TextInput
                        testID="auth-displayname-input"
                        value={displayName}
                        onChangeText={setDisplayName}
                        placeholder="展示在广场与手札的说书人昵称"
                        placeholderTextColor={COLORS.inkMuted}
                        maxLength={32}
                        style={styles.textInput}
                      />
                    </View>

                    <View style={styles.fieldGroup}>
                      <Text style={styles.fieldLabel}>
                        {authSync.capabilities?.registrationMode ===
                        'invite_only'
                          ? '邀请码（当前站点必填）'
                          : '邀请码（选填）'}
                      </Text>
                      <TextInput
                        testID="auth-invite-input"
                        value={inviteCode}
                        onChangeText={setInviteCode}
                        placeholder="如有邀请码请填写"
                        placeholderTextColor={COLORS.inkMuted}
                        autoCapitalize="none"
                        autoCorrect={false}
                        style={styles.textInput}
                      />
                    </View>
                  </>
                ) : null}

                {authSync.syncState === 'offline' && !displayedAuthError ? (
                  <View style={styles.offlineHintRow}>
                    <CloudOff
                      size={13}
                      strokeWidth={1.6}
                      color={COLORS.inkMuted}
                    />
                    <Text style={styles.offlineHintText}>
                      当前处于离线状态，本地手札仍可正常记录与导出。
                    </Text>
                  </View>
                ) : null}

                {displayedAuthError ? (
                  <View testID="auth-error-box" style={styles.inlineErrorBox}>
                    <ShieldAlert
                      size={14}
                      strokeWidth={1.7}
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

        {/* Section 2: Workbench & Local Backup */}
        <View style={styles.section}>
          <SectionHeader title="工作台与本地备份" />

          <View style={styles.actionList}>
            <Pressable
              testID="profile-open-scripts-btn"
              accessibilityRole="button"
              accessibilityLabel="剧本库管理"
              onPress={onOpenScriptLibrary}
              style={({ pressed }) => [
                styles.actionRow,
                styles.actionRowBorder,
                pressed ? styles.rowPressed : null,
              ]}
            >
              <BookOpen size={16} strokeWidth={1.65} color={COLORS.ink} />
              <View style={styles.actionRowMain}>
                <Text style={styles.actionRowTitle}>剧本库管理</Text>
                <Text style={styles.actionRowMeta}>
                  内置 6 套 · 自定义 {customScriptCount} 套
                </Text>
              </View>
              <ChevronRight
                size={15}
                strokeWidth={1.6}
                color={COLORS.inkMuted}
              />
            </Pressable>

            <Pressable
              testID="profile-open-ai-import-btn"
              accessibilityRole="button"
              accessibilityLabel="相册 AI 搬运"
              onPress={onOpenAiImport}
              style={({ pressed }) => [
                styles.actionRow,
                styles.actionRowBorder,
                pressed ? styles.rowPressed : null,
              ]}
            >
              <Camera size={16} strokeWidth={1.65} color={COLORS.ink} />
              <View style={styles.actionRowMain}>
                <Text style={styles.actionRowTitle}>相册 AI 搬运</Text>
                <Text style={styles.actionRowMeta}>
                  截图识别或粘贴 JSON 快速导入复盘
                </Text>
              </View>
              <ChevronRight
                size={15}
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
              onPress={onOpenEditor}
              style={({ pressed }) => [
                styles.actionRow,
                styles.actionRowBorder,
                pressed ? styles.rowPressed : null,
              ]}
            >
              <ScrollText size={16} strokeWidth={1.65} color={COLORS.ink} />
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
                size={15}
                strokeWidth={1.6}
                color={COLORS.inkMuted}
              />
            </Pressable>

            <Pressable
              testID="profile-export-backup-btn"
              accessibilityRole="button"
              accessibilityLabel="导出本地备份 (.json)"
              disabled={exportingBackup}
              onPress={() => void handleExportBackup()}
              style={({ pressed }) => [
                styles.actionRow,
                styles.actionRowBorder,
                pressed ? styles.rowPressed : null,
              ]}
            >
              <Download size={16} strokeWidth={1.65} color={COLORS.klein} />
              <View style={styles.actionRowMain}>
                <Text style={styles.actionRowTitle}>
                  {exportingBackup
                    ? '正在生成备份…'
                    : '导出本地备份 (.json)'}
                </Text>
                <Text style={styles.actionRowMeta}>
                  全量本地对局与自定义剧本 · 绝不含登录凭证与 API Key
                </Text>
              </View>
              <ChevronRight
                size={15}
                strokeWidth={1.6}
                color={COLORS.inkMuted}
              />
            </Pressable>

            <Pressable
              testID="profile-restore-backup-btn"
              accessibilityRole="button"
              accessibilityLabel="恢复 JSON 备份"
              onPress={() => setRestorePanelOpen((prev) => !prev)}
              style={({ pressed }) => [
                styles.actionRow,
                restorePanelOpen ? styles.actionRowBorder : null,
                pressed ? styles.rowPressed : null,
              ]}
            >
              <Upload size={16} strokeWidth={1.65} color={COLORS.ink} />
              <View style={styles.actionRowMain}>
                <Text style={styles.actionRowTitle}>恢复 JSON 备份</Text>
                <Text style={styles.actionRowMeta}>
                  导入或粘贴 .json 备份写回本地手札
                </Text>
              </View>
              {restorePanelOpen ? (
                <ChevronUp
                  size={15}
                  strokeWidth={1.6}
                  color={COLORS.inkMuted}
                />
              ) : (
                <ChevronDown
                  size={15}
                  strokeWidth={1.6}
                  color={COLORS.inkMuted}
                />
              )}
            </Pressable>

            {restorePanelOpen ? (
              <View
                testID="profile-restore-panel"
                style={styles.restorePanel}
              >
                {Platform.OS === 'web' ? (
                  <GhostActionButton
                    testID="profile-restore-file-btn"
                    label="选择本地 .json 备份文件"
                    tone="klein"
                    size="sm"
                    fullWidth
                    icon={
                      <Upload
                        size={14}
                        strokeWidth={1.6}
                        color={COLORS.klein}
                      />
                    }
                    onPress={() => void handlePickRestoreFile()}
                  />
                ) : null}

                <TextInput
                  testID="profile-restore-input"
                  value={restoreJsonText}
                  onChangeText={setRestoreJsonText}
                  placeholder='粘贴 botc-folio-mobile-backup-v1 的完整 JSON 内容…'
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
                    onPress={() => setRestorePanelOpen(false)}
                  />
                  <WaxSealButton
                    testID="profile-restore-submit-btn"
                    label={restoringBackup ? '正在写入…' : '解析并恢复'}
                    variant="klein"
                    size="sm"
                    disabled={restoringBackup || !restoreJsonText.trim()}
                    onPress={() => void handleRestoreBackup()}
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
                  size={14}
                  strokeWidth={1.7}
                  color={COLORS.crimson}
                />
              ) : (
                <Check size={14} strokeWidth={1.8} color={COLORS.klein} />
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

        {/* Section 3: App Version & Updates */}
        <View style={styles.section}>
          <SectionHeader title="版本与更新" meta={APP_VERSION_LABEL} />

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
                      size={13}
                      strokeWidth={1.7}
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
                    size={14}
                    strokeWidth={1.7}
                    color={COLORS.crimson}
                  />
                  <Text style={styles.inlineErrorText}>
                    {updateCheckResult.error}
                  </Text>
                </View>
              ) : latestApkInfo ? (
                <View
                  testID="settings-update-available-card"
                  style={[
                    styles.updateAvailableCard,
                    latestApkForceUpdate
                      ? styles.updateAvailableCardForce
                      : null,
                  ]}
                >
                  <View
                    pointerEvents="none"
                    style={
                      latestApkForceUpdate
                        ? styles.datumBarCrimson
                        : styles.datumBarKlein
                    }
                  />
                  <View style={styles.updateAvailableInner}>
                    <View style={styles.updateTitleRow}>
                      <Text style={styles.updateVersionTitle}>
                        v{latestApkInfo.versionName}
                      </Text>
                      <View style={styles.updateMetaBadges}>
                        {latestApkSizeLabel ? (
                          <Text style={styles.updateSizeTag}>
                            {latestApkSizeLabel}
                          </Text>
                        ) : null}
                        <GothicBadge
                          label={latestApkForceUpdate ? '强制更新' : '新版本'}
                          tone={latestApkForceUpdate ? 'crimson' : 'klein'}
                          compact
                        />
                      </View>
                    </View>

                    {latestApkForceUpdate ? (
                      <View
                        testID="settings-force-update-banner"
                        style={styles.forceUpdateBar}
                      >
                        <ShieldAlert
                          size={13}
                          strokeWidth={1.8}
                          color="#FFFFFF"
                        />
                        <Text style={styles.forceUpdateBarText}>
                          当前客户端版本过低，请先下载安装最新安装包以继续同步。
                        </Text>
                      </View>
                    ) : null}

                    {latestApkNotes ? (
                      <Text style={styles.updateNotesText}>
                        {latestApkNotes}
                      </Text>
                    ) : null}

                    {latestApkDownloadUrl ? (
                      <WaxSealButton
                        testID="settings-download-apk-btn"
                        label="下载新版本 APK"
                        variant="klein"
                        size="sm"
                        fullWidth
                        icon={
                          <Download
                            size={14}
                            strokeWidth={1.8}
                            color="#FFFFFF"
                          />
                        }
                        onPress={() => {
                          const resolved = resolveApkDownloadUrl(
                            latestApkDownloadUrl,
                            authSync.serverBaseUrl,
                          );
                          void Linking.openURL(resolved);
                        }}
                      />
                    ) : null}
                  </View>
                </View>
              ) : updateCheckResult.checked || activeRelease ? (
                <View
                  testID="settings-update-status"
                  style={styles.updateStatusBox}
                >
                  <Text style={styles.updateUpToDateText}>
                    {activeRelease?.latest?.versionName
                      ? `当前已是最新版本（服务端最新 v${activeRelease.latest.versionName}）。`
                      : '当前已是最新版本，暂未发布更高版本。'}
                  </Text>
                </View>
              ) : null}

              <View style={styles.blockDivider} />

              <View style={styles.versionRow}>
                <View style={styles.versionInfo}>
                  <Text style={styles.versionLabel}>增量热更新</Text>
                  <Text style={styles.otaSubtitleText}>
                    无需重装安装包，同步轻量界面与规则修复
                  </Text>
                </View>
                <GhostActionButton
                  testID="settings-check-ota-btn"
                  label={checkingOta ? '检查中…' : '检查热更新 (OTA)'}
                  tone="klein"
                  size="sm"
                  disabled={checkingOta}
                  icon={
                    <RefreshCw
                      size={13}
                      strokeWidth={1.7}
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
                      ? styles.otaDownloadedBox
                      : styles.updateStatusBox
                  }
                >
                  <Text style={styles.updateNotesText}>
                    {otaResult.message}
                  </Text>
                  {otaResult.updateId ? (
                    <Text style={styles.otaUpdateIdText}>
                      ID: {otaResult.updateId}
                    </Text>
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
                          size={14}
                          strokeWidth={1.8}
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
    borderBottomWidth: 1.5,
    borderBottomColor: COLORS.ink,
    backgroundColor: COLORS.surface,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerTitle: {
    fontFamily: FONTS.display,
    fontSize: 19,
    fontWeight: '600',
    letterSpacing: 0.5,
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

  // Architectural sharp surface block (single 1px #0B0C10 frame, zero soft shadow)
  surfaceBlock: {
    position: 'relative',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.ink,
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
  datumBarCrimson: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 3,
    backgroundColor: COLORS.crimson,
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
    borderWidth: 1.5,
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
    gap: 8,
  },
  recoveryTitle: {
    fontFamily: FONTS.display,
    fontSize: 15,
    fontWeight: '600',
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
    gap: 6,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.canvas,
  },
  recoveryIndex: {
    fontFamily: FONTS.mono,
    fontSize: 10,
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
  crestSeal: {
    width: 42,
    height: 42,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.ink,
    backgroundColor: COLORS.canvas,
    alignItems: 'center',
    justifyContent: 'center',
  },
  identityMain: {
    flex: 1,
    gap: 3,
  },
  identityNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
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
    gap: 6,
  },
  syncTimeText: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  autoSyncCaption: {
    fontFamily: FONTS.body,
    fontSize: 11,
    lineHeight: 16,
    color: COLORS.inkMuted,
  },
  syncSummaryBox: {
    borderLeftWidth: 2,
    borderLeftColor: COLORS.klein,
    backgroundColor: COLORS.kleinTint,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    gap: 2,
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
    borderColor: COLORS.ink,
    borderRadius: RADII.xs,
    overflow: 'hidden',
  },
  modeSwitchBtn: {
    flex: 1,
    minHeight: 38,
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
    gap: 6,
  },
  fieldLabel: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  textInput: {
    minHeight: 42,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.lineStrong,
    backgroundColor: COLORS.canvas,
    paddingHorizontal: SPACING.md,
    fontFamily: FONTS.body,
    fontSize: 14,
    color: COLORS.ink,
  },
  multilineInput: {
    minHeight: 112,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.lineStrong,
    backgroundColor: COLORS.canvas,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    fontFamily: FONTS.mono,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.ink,
  },
  offlineHintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  offlineHintText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.inkSecondary,
  },

  // Feedback boxes
  inlineErrorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderWidth: 1,
    borderColor: 'rgba(200, 29, 43, 0.36)',
    borderLeftWidth: 3,
    borderLeftColor: COLORS.crimson,
    backgroundColor: COLORS.crimsonTint,
    borderRadius: RADII.xs,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  inlineErrorText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.crimson,
  },
  inlineSuccessBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderWidth: 1,
    borderColor: COLORS.kleinHairline,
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
    color: COLORS.ink,
  },

  // Workbench & backup action list
  actionList: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.ink,
    borderRadius: RADII.sm,
    overflow: 'hidden',
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: 13,
    minHeight: 54,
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
    gap: 2,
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
    color: COLORS.inkSecondary,
  },
  restorePanel: {
    padding: SPACING.md,
    gap: SPACING.sm,
    backgroundColor: COLORS.surface,
  },
  restoreActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  restoreSubmitBtn: {
    flex: 1,
  },

  // Version & update block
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
    gap: 2,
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
    backgroundColor: COLORS.canvas,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    gap: SPACING.xs,
  },
  updateAvailableCard: {
    position: 'relative',
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.ink,
    borderRadius: RADII.sm,
    overflow: 'hidden',
  },
  updateAvailableCardForce: {
    borderColor: COLORS.crimson,
  },
  updateAvailableInner: {
    paddingLeft: SPACING.md + 3,
    paddingRight: SPACING.md,
    paddingVertical: SPACING.md,
    gap: SPACING.sm,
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
    gap: 6,
    backgroundColor: COLORS.crimson,
    borderRadius: RADII.xs,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 6,
  },
  forceUpdateBarText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 11,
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
    color: COLORS.inkSecondary,
  },
  otaSubtitleText: {
    fontFamily: FONTS.body,
    fontSize: 11,
    lineHeight: 16,
    color: COLORS.inkMuted,
  },
  otaDownloadedBox: {
    borderWidth: 1,
    borderColor: COLORS.klein,
    borderLeftWidth: 3,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.kleinTint,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    gap: SPACING.sm,
  },
  otaUpdateIdText: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    color: COLORS.inkMuted,
    fontVariant: ['tabular-nums'],
  },
});
