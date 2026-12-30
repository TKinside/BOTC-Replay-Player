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
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  KeyRound,
  Lock,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react-native';
import {
  changeAuthPassword,
  deleteUserAvatar,
  regenerateRecoveryCodes,
  updateAuthProfile,
  type AuthUser,
  type ProfileVisibility,
} from '../api/mobileApiClient';
import { pickSingleImage, uploadUserAvatar } from '../core/mobileImagePicker';
import { triggerHaptic } from '../motion/haptics';
import { authSyncStore } from '../storage/authSyncStore';
import { COLORS, FONTS, RADII, SPACING } from '../theme/gothicTarot';
import { GhostActionButton, WaxSealButton } from './TarotPrimitives';
import { UserAvatar } from './UserAvatar';

export interface ProfileEditModalProps {
  visible: boolean;
  user: AuthUser;
  serverBaseUrl: string;
  sessionToken: string;
  cosMediaConfigured?: boolean;
  onClose: () => void;
  onSaved?: (user: AuthUser) => void;
}

const VISIBILITY_OPTIONS: ReadonlyArray<{
  value: ProfileVisibility;
  label: string;
}> = [
  { value: 'private', label: '私密' },
  { value: 'logged_in', label: '登录可见' },
  { value: 'public', label: '公开' },
];

function ProfileEditModalContent({
  user,
  serverBaseUrl,
  sessionToken,
  cosMediaConfigured = true,
  onClose,
  onSaved,
  requestCloseRef,
}: Omit<ProfileEditModalProps, 'visible'> & {
  requestCloseRef: React.MutableRefObject<() => void>;
}) {
  const insets = useSafeAreaInsets();

  const [displayName, setDisplayName] = useState<string>(user.displayName || '');
  const [folioTitle, setFolioTitle] = useState<string>(user.folioTitle || '');
  const [bio, setBio] = useState<string>(user.bio || '');
  const [email, setEmail] = useState<string>(user.email || '');
  const [profileVisibility, setProfileVisibility] = useState<ProfileVisibility>(
    user.profileVisibility || 'private',
  );
  const [showStatsOnProfile, setShowStatsOnProfile] = useState<boolean>(
    Boolean(user.showStatsOnProfile),
  );
  const [currentAvatarUrl, setCurrentAvatarUrl] = useState<string | null>(
    user.avatarUrl ?? null,
  );

  // Expandable password panel
  const [passwordOpen, setPasswordOpen] = useState<boolean>(false);
  const [currentPassword, setCurrentPassword] = useState<string>('');
  const [newPassword, setNewPassword] = useState<string>('');
  const [confirmPassword, setConfirmPassword] = useState<string>('');
  const [passwordFeedback, setPasswordFeedback] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);

  // Expandable recovery codes panel
  const [recoveryOpen, setRecoveryOpen] = useState<boolean>(false);
  const [recoveryPassword, setRecoveryPassword] = useState<string>('');
  const [newRecoveryCodes, setNewRecoveryCodes] = useState<string[] | null>(null);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);

  // Busy & feedback states
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileNotice, setProfileNotice] = useState<string | null>(null);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState<boolean>(false);

  const mountedRef = useRef<boolean>(true);
  const busyRef = useRef<boolean>(false);
  const activeAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      activeAbortRef.current?.abort();
      activeAbortRef.current = null;
      busyRef.current = false;
    };
  }, []);

  const isDirty = useMemo(() => {
    return (
      displayName.trim() !== (user.displayName || '').trim() ||
      folioTitle.trim() !== (user.folioTitle || '').trim() ||
      bio.trim() !== (user.bio || '').trim() ||
      email.trim().toLowerCase() !== (user.email || '').trim().toLowerCase() ||
      profileVisibility !== (user.profileVisibility || 'private') ||
      showStatsOnProfile !== Boolean(user.showStatsOnProfile) ||
      currentPassword.length > 0 ||
      newPassword.length > 0 ||
      confirmPassword.length > 0 ||
      recoveryPassword.length > 0
    );
  }, [
    bio,
    confirmPassword,
    currentPassword,
    displayName,
    email,
    folioTitle,
    newPassword,
    profileVisibility,
    recoveryPassword,
    showStatsOnProfile,
    user.bio,
    user.displayName,
    user.email,
    user.folioTitle,
    user.profileVisibility,
    user.showStatsOnProfile,
  ]);

  const forceClose = useCallback(() => {
    activeAbortRef.current?.abort();
    activeAbortRef.current = null;
    busyRef.current = false;
    onClose();
  }, [onClose]);

  const handleRequestClose = useCallback(() => {
    if (busyRef.current || busyLabel !== null) {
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
  }, [busyLabel, forceClose, isDirty]);

  const handleBusyCancel = useCallback(() => {
    triggerHaptic('warning');
    forceClose();
  }, [forceClose]);

  useEffect(() => {
    requestCloseRef.current = handleRequestClose;
  }, [handleRequestClose, requestCloseRef]);

  const startBusy = (label: string): AbortController | null => {
    if (busyRef.current) return null;
    busyRef.current = true;
    setBusyLabel(label);
    setShowDiscardConfirm(false);
    const controller = new AbortController();
    activeAbortRef.current = controller;
    return controller;
  };

  const endBusy = (controller: AbortController) => {
    if (activeAbortRef.current === controller) {
      activeAbortRef.current = null;
    }
    busyRef.current = false;
    if (mountedRef.current) {
      setBusyLabel(null);
    }
  };

  const handlePickAndUploadAvatar = async () => {
    if (busyRef.current) return;
    setProfileError(null);
    setProfileNotice(null);
    triggerHaptic('selection');

    const picked = await pickSingleImage({
      maxDimension: 512,
      quality: 0.82,
      allowsEditing: true,
      aspect: [1, 1],
    });
    if (!mountedRef.current || !picked) return;

    const controller = startBusy('正在上传头像…');
    if (!controller) return;
    try {
      const result = await uploadUserAvatar(picked, {
        authenticated: true,
        sessionToken,
        serverBaseUrl,
        cosMediaConfigured,
        signal: controller.signal,
      });
      if (!mountedRef.current || controller.signal.aborted) return;
      if (!result.ok) {
        triggerHaptic('warning');
        setProfileError(result.error || '头像上传失败');
        return;
      }
      const nextUrl = result.avatarUrl;
      setCurrentAvatarUrl(nextUrl);
      const latestUser: AuthUser = {
        ...(authSyncStore.getSnapshot().user ?? user),
        avatarUrl: nextUrl,
        ...(typeof result.usedMediaBytes === 'number'
          ? { usedMediaBytes: result.usedMediaBytes }
          : {}),
      };
      await authSyncStore.updateCachedUser(latestUser);
      const refreshed = await authSyncStore.refreshProfile();
      if (!mountedRef.current || controller.signal.aborted) return;
      const syncedUser = refreshed ?? latestUser;
      setCurrentAvatarUrl(syncedUser.avatarUrl ?? null);
      triggerHaptic('success');
      setProfileNotice('头像已更新。');
      onSaved?.(syncedUser);
    } catch (err) {
      if (!mountedRef.current || controller.signal.aborted) return;
      triggerHaptic('warning');
      setProfileError(err instanceof Error ? err.message : '头像上传失败');
    } finally {
      endBusy(controller);
    }
  };

  const handleRemoveAvatar = async () => {
    if (busyRef.current) return;
    setProfileError(null);
    setProfileNotice(null);
    const controller = startBusy('正在移除头像…');
    if (!controller) return;
    try {
      const res = await deleteUserAvatar(serverBaseUrl, sessionToken, {
        signal: controller.signal,
      });
      if (!mountedRef.current || controller.signal.aborted) return;
      setCurrentAvatarUrl(null);
      const latestUser: AuthUser = {
        ...(authSyncStore.getSnapshot().user ?? user),
        avatarKey: null,
        avatarUrl: null,
        usedMediaBytes: res.usedMediaBytes,
      };
      await authSyncStore.updateCachedUser(latestUser);
      const refreshed = await authSyncStore.refreshProfile();
      if (!mountedRef.current || controller.signal.aborted) return;
      const syncedUser = refreshed ?? latestUser;
      setCurrentAvatarUrl(syncedUser.avatarUrl ?? null);
      triggerHaptic('success');
      setProfileNotice('已恢复默认文字头像。');
      onSaved?.(syncedUser);
    } catch (err) {
      if (!mountedRef.current || controller.signal.aborted) return;
      triggerHaptic('warning');
      setProfileError(err instanceof Error ? err.message : '移除头像失败');
    } finally {
      endBusy(controller);
    }
  };

  const handleSaveProfile = async () => {
    if (busyRef.current) return;
    const cleanDisplayName = displayName.trim();
    if (!cleanDisplayName) {
      setProfileError('昵称不能为空');
      return;
    }

    setProfileError(null);
    setProfileNotice(null);
    const controller = startBusy('正在保存资料…');
    if (!controller) return;
    try {
      const cleanEmail = email.trim().toLowerCase();
      const res = await updateAuthProfile(
        serverBaseUrl,
        sessionToken,
        {
          displayName: cleanDisplayName,
          folioTitle: folioTitle.trim(),
          bio: bio.trim(),
          email: cleanEmail.length > 0 ? cleanEmail : null,
          profileVisibility: user.allowPublicProfile
            ? profileVisibility
            : 'private',
          showStatsOnProfile,
        },
        { signal: controller.signal },
      );
      if (!mountedRef.current || controller.signal.aborted) return;
      await authSyncStore.updateCachedUser(res.user);
      if (!mountedRef.current) return;
      triggerHaptic('success');
      onSaved?.(res.user);
      endBusy(controller);
      onClose();
    } catch (err) {
      if (!mountedRef.current || controller.signal.aborted) return;
      triggerHaptic('warning');
      setProfileError(err instanceof Error ? err.message : '保存个人资料失败');
      endBusy(controller);
    }
  };

  const handleChangePassword = async () => {
    if (busyRef.current) return;
    setPasswordFeedback(null);
    if (!currentPassword) {
      setPasswordFeedback({ kind: 'error', text: '请输入当前密码' });
      return;
    }
    if (newPassword.length < 8) {
      setPasswordFeedback({ kind: 'error', text: '新密码长度至少为 8 位' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordFeedback({ kind: 'error', text: '两次输入的新密码不一致' });
      return;
    }

    const controller = startBusy('正在更新密码…');
    if (!controller) return;
    try {
      await changeAuthPassword(
        serverBaseUrl,
        sessionToken,
        { currentPassword, newPassword },
        { signal: controller.signal },
      );
      if (!mountedRef.current || controller.signal.aborted) return;
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      triggerHaptic('success');
      setPasswordFeedback({ kind: 'success', text: '登录密码已更新。' });
    } catch (err) {
      if (!mountedRef.current || controller.signal.aborted) return;
      triggerHaptic('warning');
      setPasswordFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : '修改密码失败',
      });
    } finally {
      endBusy(controller);
    }
  };

  const handleRegenerateRecoveryCodes = async () => {
    if (busyRef.current) return;
    setRecoveryError(null);
    if (!recoveryPassword) {
      setRecoveryError('请输入当前密码以重新生成恢复码');
      return;
    }

    const controller = startBusy('正在生成恢复码…');
    if (!controller) return;
    try {
      const res = await regenerateRecoveryCodes(
        serverBaseUrl,
        sessionToken,
        recoveryPassword,
        { signal: controller.signal },
      );
      if (!mountedRef.current || controller.signal.aborted) return;
      setRecoveryPassword('');
      setNewRecoveryCodes(res.recoveryCodes);
      const latestUser: AuthUser = {
        ...(authSyncStore.getSnapshot().user ?? user),
        recoveryCodesRemaining: res.recoveryCodes.length,
      };
      await authSyncStore.updateCachedUser(latestUser);
      triggerHaptic('success');
    } catch (err) {
      if (!mountedRef.current || controller.signal.aborted) return;
      triggerHaptic('warning');
      setRecoveryError(
        err instanceof Error ? err.message : '重新生成恢复码失败',
      );
    } finally {
      endBusy(controller);
    }
  };

  const isBusy = busyLabel !== null;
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
        testID="profile-edit-modal"
        style={[
          styles.sheet,
          { paddingTop: Math.max(insets.top, SPACING.sm) },
        ]}
      >
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <Text style={styles.headerTitle}>编辑个人资料</Text>
            <Text style={styles.headerHandle}>@{user.handle}</Text>
          </View>
          <Pressable
            testID="profile-edit-close-btn"
            accessibilityRole="button"
            accessibilityLabel="关闭编辑资料弹窗"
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
            <Text style={styles.busyBarText}>{busyLabel}</Text>
            <Pressable
              testID="modal-busy-cancel-btn"
              accessibilityRole="button"
              accessibilityLabel="取消当前操作并关闭"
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
              资料修改尚未保存，确定放弃并关闭？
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
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: bottomPad + SPACING.md },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Avatar Block */}
          <View style={styles.avatarBlock}>
            <UserAvatar
              testID="profile-edit-avatar-preview"
              size={64}
              avatarUrl={currentAvatarUrl}
              serverBaseUrl={serverBaseUrl}
              displayName={displayName || user.displayName}
              handle={user.handle}
              borderColor={COLORS.lineStrong}
            />
            <View style={styles.avatarActions}>
              <Text style={styles.avatarHint}>
                支持 JPG / PNG / WebP，自动裁切压缩后上传
              </Text>
              <View style={styles.avatarBtnRow}>
                <GhostActionButton
                  testID="profile-edit-avatar-btn"
                  label="更换头像"
                  tone="klein"
                  size="sm"
                  disabled={isBusy}
                  icon={<Camera size={14} strokeWidth={1.6} color={COLORS.klein} />}
                  onPress={() => void handlePickAndUploadAvatar()}
                />
                {currentAvatarUrl ? (
                  <GhostActionButton
                    testID="profile-edit-avatar-remove-btn"
                    label="移除"
                    tone="crimson"
                    size="sm"
                    disabled={isBusy}
                    icon={
                      <Trash2 size={14} strokeWidth={1.6} color={COLORS.crimson} />
                    }
                    onPress={() => void handleRemoveAvatar()}
                  />
                ) : null}
              </View>
            </View>
          </View>

          {profileError ? (
            <View testID="profile-edit-error" style={styles.errorBox}>
              <ShieldAlert size={16} strokeWidth={1.6} color={COLORS.crimson} />
              <Text style={styles.errorText}>{profileError}</Text>
            </View>
          ) : null}

          {profileNotice ? (
            <View testID="profile-edit-notice" style={styles.noticeBox}>
              <Check size={16} strokeWidth={1.6} color={COLORS.klein} />
              <Text style={styles.noticeText}>{profileNotice}</Text>
            </View>
          ) : null}

          {/* Basic Fields */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>昵称</Text>
            <TextInput
              testID="profile-edit-displayname-input"
              value={displayName}
              onChangeText={(text) => {
                setShowDiscardConfirm(false);
                setDisplayName(text);
              }}
              maxLength={32}
              placeholder="展示在广场与手札的说书人昵称"
              placeholderTextColor={COLORS.inkMuted}
              style={styles.textInput}
            />
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>公开复盘库名称</Text>
            <TextInput
              testID="profile-edit-foliotitle-input"
              value={folioTitle}
              onChangeText={(text) => {
                setShowDiscardConfirm(false);
                setFolioTitle(text);
              }}
              maxLength={24}
              placeholder="例如：阿林的钟楼手札（选填）"
              placeholderTextColor={COLORS.inkMuted}
              style={styles.textInput}
            />
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>个人简介</Text>
            <TextInput
              testID="profile-edit-bio-input"
              value={bio}
              onChangeText={(text) => {
                setShowDiscardConfirm(false);
                setBio(text);
              }}
              maxLength={200}
              multiline
              numberOfLines={3}
              textAlignVertical="top"
              placeholder="介绍常驻剧本、说书风格或开桌时间（最多 200 字）"
              placeholderTextColor={COLORS.inkMuted}
              style={styles.multilineInput}
            />
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>绑定邮箱（选填）</Text>
            <TextInput
              testID="profile-edit-email-input"
              value={email}
              onChangeText={(text) => {
                setShowDiscardConfirm(false);
                setEmail(text);
              }}
              maxLength={120}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              placeholder="name@example.com"
              placeholderTextColor={COLORS.inkMuted}
              style={styles.textInput}
            />
          </View>

          {/* Privacy Controls */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>个人主页可见性</Text>
            <View
              testID="profile-edit-visibility-group"
              style={styles.segmentRow}
            >
              {VISIBILITY_OPTIONS.map((option, idx) => {
                const selected = profileVisibility === option.value;
                const locked =
                  !user.allowPublicProfile && option.value !== 'private';
                const isLast = idx === VISIBILITY_OPTIONS.length - 1;
                return (
                  <Pressable
                    key={option.value}
                    testID={`profile-edit-visibility-${option.value}`}
                    accessibilityRole="radio"
                    accessibilityState={{ selected, disabled: locked }}
                    disabled={locked}
                    onPress={() => {
                      triggerHaptic('selection');
                      setShowDiscardConfirm(false);
                      setProfileVisibility(option.value);
                    }}
                    style={[
                      styles.segmentBtn,
                      !isLast ? styles.segmentBtnDivider : null,
                      selected ? styles.segmentBtnActive : null,
                      locked ? styles.segmentBtnDisabled : null,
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
            {!user.allowPublicProfile ? (
              <Text style={styles.fieldHint}>
                当前账号分组仅支持私密主页。
              </Text>
            ) : null}
          </View>

          <Pressable
            testID="profile-edit-show-stats-toggle"
            accessibilityRole="switch"
            accessibilityState={{ checked: showStatsOnProfile }}
            onPress={() => {
              triggerHaptic('selection');
              setShowDiscardConfirm(false);
              setShowStatsOnProfile((prev) => !prev);
            }}
            style={({ pressed }) => [
              styles.toggleRow,
              pressed ? styles.pressed : null,
            ]}
          >
            <View style={styles.toggleRowMain}>
              <Text style={styles.toggleTitle}>主页展示对局统计</Text>
              <Text style={styles.toggleMeta}>
                在公开主页展示公开对局的阵营胜率与常用剧本
              </Text>
            </View>
            <View
              style={[
                styles.switchTrack,
                showStatsOnProfile
                  ? styles.switchTrackOn
                  : styles.switchTrackOff,
              ]}
            >
              <View
                style={[
                  styles.switchThumb,
                  showStatsOnProfile
                    ? styles.switchThumbOn
                    : styles.switchThumbOff,
                ]}
              />
            </View>
          </Pressable>

          <WaxSealButton
            testID="profile-edit-save-btn"
            label={isBusy ? '正在处理…' : '保存个人资料'}
            variant="klein"
            fullWidth
            disabled={isBusy}
            icon={<Check size={16} strokeWidth={1.6} color="#FFFFFF" />}
            onPress={() => void handleSaveProfile()}
          />

          {/* Expandable Security: Change Password */}
          <View style={styles.securityBlock}>
            <Pressable
              testID="profile-edit-password-toggle"
              accessibilityRole="button"
              onPress={() => {
                triggerHaptic('selection');
                setPasswordOpen((prev) => !prev);
              }}
              style={({ pressed }) => [
                styles.accordionHeader,
                pressed ? styles.pressed : null,
              ]}
            >
              <View style={styles.accordionLeft}>
                <Lock size={15} strokeWidth={1.6} color={COLORS.ink} />
                <Text style={styles.accordionTitle}>修改密码</Text>
              </View>
              {passwordOpen ? (
                <ChevronUp size={16} strokeWidth={1.6} color={COLORS.inkMuted} />
              ) : (
                <ChevronDown
                  size={16}
                  strokeWidth={1.6}
                  color={COLORS.inkMuted}
                />
              )}
            </Pressable>

            {passwordOpen ? (
              <View style={styles.accordionBody}>
                <TextInput
                  testID="profile-edit-current-password-input"
                  value={currentPassword}
                  onChangeText={setCurrentPassword}
                  secureTextEntry
                  placeholder="当前密码"
                  placeholderTextColor={COLORS.inkMuted}
                  style={styles.textInput}
                />
                <TextInput
                  testID="profile-edit-new-password-input"
                  value={newPassword}
                  onChangeText={setNewPassword}
                  secureTextEntry
                  placeholder="新密码（至少 8 位）"
                  placeholderTextColor={COLORS.inkMuted}
                  style={styles.textInput}
                />
                <TextInput
                  testID="profile-edit-confirm-password-input"
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  secureTextEntry
                  placeholder="再次输入新密码"
                  placeholderTextColor={COLORS.inkMuted}
                  style={styles.textInput}
                />
                {passwordFeedback ? (
                  <View
                    style={
                      passwordFeedback.kind === 'error'
                        ? styles.errorBox
                        : styles.noticeBox
                    }
                  >
                    <Text
                      style={
                        passwordFeedback.kind === 'error'
                          ? styles.errorText
                          : styles.noticeText
                      }
                    >
                      {passwordFeedback.text}
                    </Text>
                  </View>
                ) : null}
                <GhostActionButton
                  testID="profile-edit-password-submit"
                  label="确认修改密码"
                  tone="klein"
                  size="sm"
                  fullWidth
                  disabled={isBusy}
                  onPress={() => void handleChangePassword()}
                />
              </View>
            ) : null}
          </View>

          {/* Expandable Security: Regenerate Recovery Codes */}
          <View style={styles.securityBlock}>
            <Pressable
              testID="profile-edit-recovery-toggle"
              accessibilityRole="button"
              onPress={() => {
                triggerHaptic('selection');
                setRecoveryOpen((prev) => !prev);
              }}
              style={({ pressed }) => [
                styles.accordionHeader,
                pressed ? styles.pressed : null,
              ]}
            >
              <View style={styles.accordionLeft}>
                <KeyRound size={15} strokeWidth={1.6} color={COLORS.ink} />
                <Text style={styles.accordionTitle}>
                  重新生成恢复码（剩余 {user.recoveryCodesRemaining} 枚）
                </Text>
              </View>
              {recoveryOpen ? (
                <ChevronUp size={16} strokeWidth={1.6} color={COLORS.inkMuted} />
              ) : (
                <ChevronDown
                  size={16}
                  strokeWidth={1.6}
                  color={COLORS.inkMuted}
                />
              )}
            </Pressable>

            {recoveryOpen ? (
              <View style={styles.accordionBody}>
                <Text style={styles.fieldHint}>
                  重新生成后，原有未使用的恢复码将立即失效。
                </Text>
                <TextInput
                  testID="profile-edit-recovery-password-input"
                  value={recoveryPassword}
                  onChangeText={setRecoveryPassword}
                  secureTextEntry
                  placeholder="请输入当前密码确认"
                  placeholderTextColor={COLORS.inkMuted}
                  style={styles.textInput}
                />
                {recoveryError ? (
                  <View style={styles.errorBox}>
                    <Text style={styles.errorText}>{recoveryError}</Text>
                  </View>
                ) : null}
                <GhostActionButton
                  testID="profile-edit-recovery-submit"
                  label="重新生成 8 枚恢复码"
                  tone="crimson"
                  size="sm"
                  fullWidth
                  disabled={isBusy}
                  onPress={() => void handleRegenerateRecoveryCodes()}
                />

                {newRecoveryCodes && newRecoveryCodes.length > 0 ? (
                  <View
                    testID="profile-edit-recovery-codes-list"
                    style={styles.recoveryCodesBox}
                  >
                    <Text style={styles.recoveryCodesTitle}>
                      新恢复码（请立即抄录保存）
                    </Text>
                    <View style={styles.recoveryGrid}>
                      {newRecoveryCodes.map((code, idx) => (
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
                  </View>
                ) : null}
              </View>
            ) : null}
          </View>
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  );
}

export function ProfileEditModal({
  visible,
  ...rest
}: ProfileEditModalProps) {
  const requestCloseRef = useRef<() => void>(rest.onClose);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={() => requestCloseRef.current()}
    >
      {visible ? (
        <ProfileEditModalContent
          {...rest}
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
    maxHeight: '92%',
    backgroundColor: COLORS.surface,
    borderTopWidth: 2,
    borderTopColor: COLORS.klein,
    borderTopLeftRadius: RADII.sm,
    borderTopRightRadius: RADII.sm,
    overflow: 'hidden',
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
    alignItems: 'baseline',
    gap: SPACING.sm,
    flex: 1,
    minWidth: 0,
  },
  headerTitle: {
    fontFamily: FONTS.display,
    fontSize: 17,
    fontWeight: '600',
    color: COLORS.ink,
  },
  headerHandle: {
    fontFamily: FONTS.mono,
    fontSize: 12,
    color: COLORS.inkMuted,
  },
  closeButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.sm,
  },
  pressed: {
    backgroundColor: COLORS.kleinTint,
  },
  busyBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    backgroundColor: COLORS.elevated,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  busyBarText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.ink,
  },
  busyCancelBtn: {
    paddingHorizontal: SPACING.sm,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: COLORS.crimson,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surface,
  },
  busyCancelBtnText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.crimson,
  },
  discardBar: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    backgroundColor: COLORS.crimsonTint,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.crimson,
    gap: SPACING.sm,
  },
  discardBarText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.crimson,
  },
  discardActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: SPACING.sm,
  },
  discardKeepBtn: {
    paddingHorizontal: SPACING.md,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: COLORS.lineStrong,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surface,
  },
  discardKeepText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.ink,
  },
  discardConfirmBtn: {
    paddingHorizontal: SPACING.md,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.sm,
    backgroundColor: COLORS.crimson,
  },
  discardConfirmText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  scroll: {
    flexGrow: 0,
  },
  scrollContent: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
    gap: SPACING.md,
  },
  avatarBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    padding: SPACING.md,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
  },
  avatarActions: {
    flex: 1,
    minWidth: 0,
    gap: SPACING.sm,
  },
  avatarHint: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 16,
    color: COLORS.inkSecondary,
  },
  avatarBtnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    flexWrap: 'wrap',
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
  fieldHint: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.inkMuted,
  },
  textInput: {
    minHeight: 42,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
    paddingHorizontal: SPACING.md,
    fontFamily: FONTS.body,
    fontSize: 14,
    color: COLORS.ink,
  },
  multilineInput: {
    minHeight: 78,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    fontFamily: FONTS.body,
    fontSize: 14,
    lineHeight: 20,
    color: COLORS.ink,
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
    minHeight: 38,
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
  segmentBtnDisabled: {
    opacity: 0.45,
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
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
    padding: SPACING.md,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surface,
  },
  toggleRowMain: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  toggleTitle: {
    fontFamily: FONTS.body,
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.ink,
  },
  toggleMeta: {
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.inkSecondary,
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
  errorBox: {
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
  errorText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.crimson,
  },
  noticeBox: {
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
  noticeText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.ink,
  },
  securityBlock: {
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surface,
    overflow: 'hidden',
  },
  accordionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.md,
    minHeight: 46,
  },
  accordionLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    flex: 1,
  },
  accordionTitle: {
    fontFamily: FONTS.body,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.ink,
  },
  accordionBody: {
    paddingHorizontal: SPACING.md,
    paddingBottom: SPACING.md,
    gap: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
    paddingTop: SPACING.sm,
  },
  recoveryCodesBox: {
    borderLeftWidth: 2,
    borderLeftColor: COLORS.klein,
    backgroundColor: COLORS.canvas,
    padding: SPACING.sm,
    gap: SPACING.xs,
  },
  recoveryCodesTitle: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.klein,
  },
  recoveryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
  },
  recoveryCell: {
    width: '48%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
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
});
