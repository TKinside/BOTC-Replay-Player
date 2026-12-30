import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Copy,
  Globe,
  Link2,
  Lock,
  LogIn,
  Share2,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react-native';
import {
  createShareLink,
  deleteShareLink,
  fetchMyMatchesVisibility,
  listShareLinks,
  updateItemVisibility,
} from '../api/mobileApiClient';
import {
  formatShareExpiry,
  isShareActive,
  isValidSharePasscode,
  normalizeSharePasscode,
  type ShareRecordSummary,
  type SocialItemVisibility,
} from '@/lib/socialContent';
import {
  localizeScriptName,
  type Match,
} from '../core/sharedEngine';
import { triggerHaptic } from '../motion/haptics';
import { useAuthSync } from '../storage/authSyncStore';
import { mobileMatchStore } from '../storage/matchStore';
import { WaxSealButton } from './TarotPrimitives';
import {
  COLORS,
  FONTS,
  RADII,
  SPACING,
  TYPOGRAPHY,
} from '../theme/gothicTarot';

const SHARE_PUBLIC_ORIGIN = 'https://botc-replayer.top';

export interface MatchInfoShareModalProps {
  visible: boolean;
  match: Match | null;
  onClose: () => void;
  onSaveTitle?: (nextTitle: string, updatedMatch: Match) => void | Promise<void>;
  initialVisibility?: SocialItemVisibility;
  onVisibilityChanged?: (
    matchId: string,
    visibility: SocialItemVisibility,
  ) => void;
  onRequireLogin?: () => void;
}

function buildPublicShareUrl(slug: string): string {
  return `${SHARE_PUBLIC_ORIGIN}/s/${encodeURIComponent(slug.trim())}`;
}

async function copyOrShareUrl(url: string, title: string): Promise<string> {
  if (Platform.OS === 'web') {
    if (
      typeof navigator !== 'undefined' &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === 'function'
    ) {
      try {
        await navigator.clipboard.writeText(url);
        return '已复制分享链接';
      } catch {
        // Fallback below
      }
    }
    if (typeof document !== 'undefined') {
      try {
        const ta = document.createElement('textarea');
        ta.value = url;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        return '已复制分享链接';
      } catch {
        return `分享链接：${url}`;
      }
    }
    return `分享链接：${url}`;
  }

  await Share.share({
    title,
    message: `${title}\n${url}`,
    url,
  });
  return '已调起系统分享';
}

function MatchInfoShareModalContent({
  match,
  onClose,
  onSaveTitle,
  initialVisibility = 'private',
  onVisibilityChanged,
  onRequireLogin,
  requestCloseRef,
}: Omit<MatchInfoShareModalProps, 'visible' | 'match'> & {
  match: Match;
  requestCloseRef: React.MutableRefObject<() => void>;
}) {
  const insets = useSafeAreaInsets();
  const auth = useAuthSync();
  const isSignedIn = Boolean(auth.authenticated && auth.user && auth.sessionToken);
  const scriptName = useMemo(
    () => localizeScriptName(match.script, 'zh-CN'),
    [match.script],
  );
  const defaultPlaceholderTitle = `${scriptName} ${match.players.length} 人局`;

  const [savedTitle, setSavedTitle] = useState<string>(match.title?.trim() ?? '');
  const [titleInput, setTitleInput] = useState<string>(match.title?.trim() ?? '');
  const [visibility, setVisibility] = useState<SocialItemVisibility>(initialVisibility);
  const [passcodeInput, setPasscodeInput] = useState<string>('');
  const [shares, setShares] = useState<ShareRecordSummary[]>([]);
  const [cloudLoadedKey, setCloudLoadedKey] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState<boolean>(false);

  const mountedRef = useRef<boolean>(true);
  const actionTokenRef = useRef<number>(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      actionTokenRef.current += 1;
      try {
        abortControllerRef.current?.abort();
      } catch {
        // Ignore abort errors.
      }
    };
  }, []);

  const targetCloudKey =
    isSignedIn && auth.sessionToken
      ? `${auth.serverBaseUrl}::${match.id}`
      : null;
  const loadingCloud =
    targetCloudKey !== null && cloudLoadedKey !== targetCloudKey;

  // Load latest visibility and share links from cloud when signed in.
  useEffect(() => {
    if (!targetCloudKey || !auth.sessionToken) {
      return undefined;
    }

    const controller = new AbortController();
    let active = true;

    const token = auth.sessionToken;
    const reqKey = targetCloudKey;
    void Promise.all([
      fetchMyMatchesVisibility(auth.serverBaseUrl, token, {
        signal: controller.signal,
      }).catch(() => null),
      listShareLinks(
        auth.serverBaseUrl,
        token,
        { kind: 'match', clientId: match.id },
        { signal: controller.signal },
      ).catch(() => null),
    ])
      .then(([visRes, sharesRes]) => {
        if (!active || !mountedRef.current) return;
        if (visRes && Array.isArray(visRes.items)) {
          const found = visRes.items.find((item) => item.clientId === match.id);
          if (found) {
            setVisibility(found.visibility);
          }
        }
        if (sharesRes && Array.isArray(sharesRes.items)) {
          setShares(
            sharesRes.items.filter((item) => isShareActive(item)),
          );
        }
      })
      .finally(() => {
        if (active && mountedRef.current) {
          setCloudLoadedKey(reqKey);
        }
      });

    return () => {
      active = false;
      try {
        controller.abort();
      } catch {
        // Ignore abort errors.
      }
    };
  }, [auth.serverBaseUrl, auth.sessionToken, match.id, targetCloudKey]);

  const isBusy = busyAction !== null;
  const isDirty = useMemo(() => {
    return (
      titleInput.trim() !== savedTitle.trim() ||
      passcodeInput.trim().length > 0
    );
  }, [passcodeInput, savedTitle, titleInput]);

  const forceClose = useCallback(() => {
    actionTokenRef.current += 1;
    try {
      abortControllerRef.current?.abort();
    } catch {
      // Ignore abort errors.
    }
    abortControllerRef.current = null;
    mountedRef.current = false;
    onClose();
  }, [onClose]);

  const handleRequestClose = useCallback(() => {
    if (isBusy) {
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

  const handleSaveTitle = async () => {
    if (isBusy) return;
    const trimmed = titleInput.trim();
    const token = ++actionTokenRef.current;
    setBusyAction('正在保存对局标题…');
    setFeedback(null);
    setShowDiscardConfirm(false);
    try {
      const updatedMatch: Match = {
        ...match,
        title: trimmed || undefined,
        updatedAt: new Date().toISOString(),
      };
      if (onSaveTitle) {
        await onSaveTitle(trimmed, updatedMatch);
      } else {
        await mobileMatchStore.saveMatch(updatedMatch);
      }
      if (!mountedRef.current || actionTokenRef.current !== token) return;
      setSavedTitle(trimmed);
      setTitleInput(trimmed);
      triggerHaptic('selection');
      setFeedback({ kind: 'success', text: '已保存对局标题' });
    } catch (err) {
      if (!mountedRef.current || actionTokenRef.current !== token) return;
      triggerHaptic('warning');
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : '保存标题失败，请重试',
      });
    } finally {
      if (mountedRef.current && actionTokenRef.current === token) {
        setBusyAction(null);
      }
    }
  };

  const handleToggleVisibility = async () => {
    if (isBusy || !isSignedIn || !auth.sessionToken) return;
    const nextVis: SocialItemVisibility =
      visibility === 'public' ? 'private' : 'public';
    const token = ++actionTokenRef.current;
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setBusyAction(nextVis === 'public' ? '正在设为公开…' : '正在设为私密…');
    setFeedback(null);
    try {
      const res = await updateItemVisibility(
        auth.serverBaseUrl,
        auth.sessionToken,
        'match',
        match.id,
        nextVis,
        { signal: controller.signal },
      );
      if (!mountedRef.current || actionTokenRef.current !== token) return;
      const resolvedVis = res.visibility ?? nextVis;
      setVisibility(resolvedVis);
      onVisibilityChanged?.(match.id, resolvedVis);
      triggerHaptic('selection');
      setFeedback({
        kind: 'success',
        text: resolvedVis === 'public' ? '已公开到说书人广场' : '已设为仅自己可见',
      });
    } catch (err) {
      if (!mountedRef.current || actionTokenRef.current !== token) return;
      triggerHaptic('warning');
      setFeedback({
        kind: 'error',
        text:
          err instanceof Error
            ? err.message
            : '更新可见性失败，请确认对局已同步到云端',
      });
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      if (mountedRef.current && actionTokenRef.current === token) {
        setBusyAction(null);
      }
    }
  };

  const handleCreateShare = async () => {
    if (isBusy || !isSignedIn || !auth.sessionToken) return;
    const cleanPasscode = normalizeSharePasscode(passcodeInput);
    if (!isValidSharePasscode(cleanPasscode)) {
      triggerHaptic('warning');
      setFeedback({
        kind: 'error',
        text: '访问口令长度须为 4–32 位，或留空公开访问',
      });
      return;
    }

    const token = ++actionTokenRef.current;
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setBusyAction('正在生成分享链接…');
    setFeedback(null);
    setShowDiscardConfirm(false);

    try {
      const effectiveTitle = titleInput.trim() || savedTitle.trim() || undefined;
      const res = await createShareLink(
        auth.serverBaseUrl,
        auth.sessionToken,
        {
          kind: 'match',
          clientId: match.id,
          title: effectiveTitle ?? null,
          passcode: cleanPasscode || null,
          defaultBlind: false,
          allowImport: true,
          match: effectiveTitle
            ? { ...match, title: effectiveTitle }
            : match,
        },
        { signal: controller.signal },
      );
      if (!mountedRef.current || actionTokenRef.current !== token) return;
      const created = res.share;
      setShares((prev) => [
        created,
        ...prev.filter((item) => item.slug !== created.slug),
      ]);
      setPasscodeInput('');
      triggerHaptic('selection');
      setFeedback({
        kind: 'success',
        text: created.hasPasscode
          ? '已生成口令保护的分享链接'
          : '已生成在线分享链接',
      });
    } catch (err) {
      if (!mountedRef.current || actionTokenRef.current !== token) return;
      triggerHaptic('warning');
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : '生成分享链接失败，请重试',
      });
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      if (mountedRef.current && actionTokenRef.current === token) {
        setBusyAction(null);
      }
    }
  };

  const handleCopyShare = async (share: ShareRecordSummary) => {
    const url = buildPublicShareUrl(share.slug);
    const shareTitle =
      share.title?.trim() || savedTitle.trim() || defaultPlaceholderTitle;
    try {
      const message = await copyOrShareUrl(url, shareTitle);
      if (!mountedRef.current) return;
      triggerHaptic('selection');
      setFeedback({ kind: 'success', text: message });
    } catch (err) {
      if (!mountedRef.current) return;
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : '复制分享链接失败',
      });
    }
  };

  const handleRevokeShare = async (share: ShareRecordSummary) => {
    if (isBusy || !isSignedIn || !auth.sessionToken) return;
    const token = ++actionTokenRef.current;
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setBusyAction('正在撤销分享链接…');
    setFeedback(null);
    try {
      await deleteShareLink(
        auth.serverBaseUrl,
        auth.sessionToken,
        share.slug,
        { signal: controller.signal },
      );
      if (!mountedRef.current || actionTokenRef.current !== token) return;
      setShares((prev) => prev.filter((item) => item.slug !== share.slug));
      triggerHaptic('selection');
      setFeedback({ kind: 'success', text: '已撤销该分享链接' });
    } catch (err) {
      if (!mountedRef.current || actionTokenRef.current !== token) return;
      triggerHaptic('warning');
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : '撤销分享链接失败',
      });
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      if (mountedRef.current && actionTokenRef.current === token) {
        setBusyAction(null);
      }
    }
  };

  const isPublic = visibility === 'public';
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
        testID="match-info-share-modal"
        style={[
          styles.sheet,
          { paddingTop: Math.max(insets.top, SPACING.sm) },
        ]}
      >
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <Share2 size={18} strokeWidth={1.6} color={COLORS.klein} />
            <View style={styles.headerTitleCol}>
              <Text style={styles.headerTitle}>标题与分享</Text>
              <Text style={styles.headerSub} numberOfLines={1}>
                {scriptName} · {match.players.length} 人局
              </Text>
            </View>
          </View>
          <Pressable
            testID="match-info-close"
            accessibilityRole="button"
            accessibilityLabel="关闭标题与分享弹窗"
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
            <View style={styles.busyBarLeft}>
              <ActivityIndicator size="small" color={COLORS.klein} />
              <Text style={styles.busyBarText}>{busyAction}</Text>
            </View>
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
              有未保存的标题或口令草稿，确定放弃并关闭？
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
          contentContainerStyle={[styles.scrollContent, { paddingBottom: bottomPad }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {feedback ? (
            <View
              testID="match-info-feedback"
              style={[
                styles.feedbackBar,
                feedback.kind === 'error'
                  ? styles.feedbackBarError
                  : styles.feedbackBarSuccess,
              ]}
            >
              {feedback.kind === 'error' ? (
                <ShieldAlert size={15} strokeWidth={1.6} color={COLORS.crimson} />
              ) : null}
              <Text
                style={[
                  styles.feedbackText,
                  feedback.kind === 'error' ? styles.feedbackTextError : null,
                ]}
              >
                {feedback.text}
              </Text>
            </View>
          ) : null}

          {/* Section 1: Match Title */}
          <View style={styles.sectionBlock}>
            <Text style={TYPOGRAPHY.overline}>对局标题</Text>
            <View style={styles.titleInputRow}>
              <TextInput
                testID="match-info-title-input"
                value={titleInput}
                onChangeText={(text) => {
                  setShowDiscardConfirm(false);
                  setTitleInput(text);
                }}
                placeholder={defaultPlaceholderTitle}
                placeholderTextColor={COLORS.inkMuted}
                editable={!isBusy}
                maxLength={64}
                style={styles.textInput}
              />
              <WaxSealButton
                testID="match-info-save-title-btn"
                label="保存标题"
                variant="klein"
                size="sm"
                disabled={isBusy}
                onPress={() => void handleSaveTitle()}
                style={styles.saveTitleBtn}
              />
            </View>
          </View>

          <View style={styles.sectionDivider} />

          {/* Section 2: Public Plaza Visibility */}
          <View style={styles.sectionBlock}>
            <Text style={TYPOGRAPHY.overline}>广场公开状态</Text>
            {isSignedIn ? (
              <Pressable
                testID="match-info-visibility-toggle"
                accessibilityRole="switch"
                accessibilityState={{ checked: isPublic, disabled: isBusy }}
                accessibilityLabel={isPublic ? '已公开到广场，点击改为私密' : '仅自己可见，点击公开到广场'}
                disabled={isBusy}
                onPress={() => void handleToggleVisibility()}
                style={({ pressed }) => [
                  styles.visibilityRow,
                  isPublic ? styles.visibilityRowPublic : null,
                  pressed ? styles.pressed : null,
                ]}
              >
                <View style={styles.visibilityLeft}>
                  {isPublic ? (
                    <Globe size={16} strokeWidth={1.6} color={COLORS.klein} />
                  ) : (
                    <Lock size={16} strokeWidth={1.6} color={COLORS.inkSecondary} />
                  )}
                  <View style={styles.visibilityTextCol}>
                    <Text style={styles.visibilityTitle}>
                      {isPublic ? '已公开到广场' : '仅自己可见'}
                    </Text>
                    <Text style={styles.visibilitySub}>
                      {isPublic
                        ? '其他已登录说书人可在公开广场查看本局复盘'
                        : '仅存于你的手札，不会出现在公开广场'}
                    </Text>
                  </View>
                </View>

                <View
                  style={[
                    styles.switchTrack,
                    isPublic ? styles.switchTrackOn : null,
                  ]}
                >
                  <View
                    style={[
                      styles.switchThumb,
                      isPublic ? styles.switchThumbOn : null,
                    ]}
                  />
                </View>
              </Pressable>
            ) : (
              <View style={styles.guestNoticeCard}>
                <Text style={styles.guestNoticeText}>
                  登录后可将本局公开至广场，或生成在线分享链接给同桌玩家查看。
                </Text>
                {onRequireLogin ? (
                  <Pressable
                    testID="match-info-login-btn"
                    accessibilityRole="button"
                    onPress={() => {
                      forceClose();
                      onRequireLogin();
                    }}
                    style={({ pressed }) => [
                      styles.guestLoginBtn,
                      pressed ? styles.pressed : null,
                    ]}
                  >
                    <LogIn size={14} strokeWidth={1.6} color="#FFFFFF" />
                    <Text style={styles.guestLoginBtnText}>前往登录</Text>
                  </Pressable>
                ) : null}
              </View>
            )}
          </View>

          {/* Section 3: Online Share Links */}
          {isSignedIn ? (
            <>
              <View style={styles.sectionDivider} />
              <View style={styles.sectionBlock}>
                <View style={styles.sectionHeaderRow}>
                  <Text style={TYPOGRAPHY.overline}>在线分享链接</Text>
                  <Text style={styles.sectionMeta}>
                    {shares.length} 条有效
                  </Text>
                </View>

                <View style={styles.shareCreateRow}>
                  <TextInput
                    testID="match-share-passcode-input"
                    value={passcodeInput}
                    onChangeText={(text) => {
                      setShowDiscardConfirm(false);
                      setPasscodeInput(text);
                    }}
                    placeholder="可选：4–32 位访问口令（留空免口令）"
                    placeholderTextColor={COLORS.inkMuted}
                    autoCapitalize="none"
                    autoCorrect={false}
                    editable={!isBusy}
                    maxLength={32}
                    style={styles.textInput}
                  />
                  <WaxSealButton
                    testID="match-share-create-btn"
                    label="生成链接"
                    variant="klein"
                    size="sm"
                    icon={<Link2 size={14} strokeWidth={1.6} color="#FFFFFF" />}
                    disabled={isBusy}
                    onPress={() => void handleCreateShare()}
                    style={styles.createShareBtn}
                  />
                </View>

                {loadingCloud && shares.length === 0 ? (
                  <View style={styles.loadingRow}>
                    <ActivityIndicator size="small" color={COLORS.klein} />
                    <Text style={styles.loadingText}>正在读取已有分享链接…</Text>
                  </View>
                ) : shares.length === 0 ? (
                  <Text style={styles.emptySharesText}>
                    尚未创建在线分享链接。
                  </Text>
                ) : (
                  <View style={styles.shareList}>
                    {shares.map((item) => {
                      const url = buildPublicShareUrl(item.slug);
                      return (
                        <View
                          key={item.slug}
                          testID={`match-share-item-${item.slug}`}
                          style={styles.shareItemCard}
                        >
                          <View style={styles.shareItemMain}>
                            <Text style={styles.shareItemUrl} numberOfLines={1}>
                              {url}
                            </Text>
                            <View style={styles.shareItemMetaRow}>
                              {item.hasPasscode ? (
                                <Text style={styles.shareLockBadge}>需口令</Text>
                              ) : (
                                <Text style={styles.shareOpenBadge}>免口令</Text>
                              )}
                              <Text style={styles.shareMetaText}>
                                {item.viewCount} 次浏览 ·{' '}
                                {formatShareExpiry(item.expiresAt, 'zh-CN')}
                              </Text>
                            </View>
                          </View>

                          <View style={styles.shareItemActions}>
                            <Pressable
                              testID={`match-share-copy-${item.slug}`}
                              accessibilityRole="button"
                              accessibilityLabel={`复制或分享 ${url}`}
                              disabled={isBusy}
                              onPress={() => void handleCopyShare(item)}
                              style={({ pressed }) => [
                                styles.shareActionBtn,
                                pressed ? styles.pressed : null,
                              ]}
                            >
                              <Copy
                                size={15}
                                strokeWidth={1.6}
                                color={COLORS.klein}
                              />
                            </Pressable>
                            <Pressable
                              testID={`match-share-revoke-${item.slug}`}
                              accessibilityRole="button"
                              accessibilityLabel={`撤销分享链接 ${item.slug}`}
                              disabled={isBusy}
                              onPress={() => void handleRevokeShare(item)}
                              style={({ pressed }) => [
                                styles.shareActionBtn,
                                styles.shareRevokeBtn,
                                pressed ? styles.pressed : null,
                              ]}
                            >
                              <Trash2
                                size={15}
                                strokeWidth={1.6}
                                color={COLORS.crimson}
                              />
                            </Pressable>
                          </View>
                        </View>
                      );
                    })}
                  </View>
                )}
              </View>
            </>
          ) : null}
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  );
}

/**
 * Unified Constructivist Geometry modal for editing a match title,
 * toggling Public Plaza visibility, and managing share links.
 */
export function MatchInfoShareModal({
  visible,
  match,
  onClose,
  onSaveTitle,
  initialVisibility,
  onVisibilityChanged,
  onRequireLogin,
}: MatchInfoShareModalProps) {
  const requestCloseRef = useRef<() => void>(onClose);
  useEffect(() => {
    if (!visible) {
      requestCloseRef.current = onClose;
    }
  }, [onClose, visible]);

  return (
    <Modal
      visible={visible && match !== null}
      transparent
      statusBarTranslucent
      animationType="slide"
      onRequestClose={() => requestCloseRef.current()}
    >
      {visible && match ? (
        <MatchInfoShareModalContent
          key={match.id}
          match={match}
          onClose={onClose}
          onSaveTitle={onSaveTitle}
          initialVisibility={initialVisibility}
          onVisibilityChanged={onVisibilityChanged}
          onRequireLogin={onRequireLogin}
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
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: RADII.sm,
    borderTopRightRadius: RADII.sm,
    borderTopWidth: 2,
    borderTopColor: COLORS.klein,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: COLORS.ink,
    maxHeight: '88%',
    minHeight: 340,
  },
  header: {
    minHeight: 56,
    paddingHorizontal: SPACING.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
    gap: SPACING.sm,
  },
  headerLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  headerTitleCol: {
    flex: 1,
    gap: 2,
  },
  headerTitle: {
    fontFamily: FONTS.display,
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.ink,
  },
  headerSub: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: COLORS.inkSecondary,
  },
  closeButton: {
    width: 40,
    height: 40,
    marginRight: -SPACING.xs,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.sm,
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
    borderBottomColor: COLORS.kleinHairline,
  },
  busyBarLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  busyBarText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.klein,
  },
  busyCancelBtn: {
    paddingHorizontal: SPACING.sm,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: COLORS.klein,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surface,
  },
  busyCancelBtnText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.klein,
  },
  discardBar: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    backgroundColor: COLORS.crimsonTint,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(200, 29, 43, 0.28)',
    gap: SPACING.sm,
  },
  discardBarText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.crimson,
  },
  discardActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: SPACING.sm,
  },
  discardKeepBtn: {
    paddingHorizontal: SPACING.md,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: COLORS.hairline,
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
    height: 32,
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
  feedbackBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderWidth: 1,
    borderLeftWidth: 3,
    borderRadius: RADII.sm,
  },
  feedbackBarSuccess: {
    backgroundColor: COLORS.kleinTint,
    borderColor: COLORS.kleinHairline,
    borderLeftColor: COLORS.klein,
  },
  feedbackBarError: {
    backgroundColor: COLORS.crimsonTint,
    borderColor: 'rgba(200, 29, 43, 0.28)',
    borderLeftColor: COLORS.crimson,
  },
  feedbackText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 18,
    fontWeight: '500',
    color: COLORS.klein,
  },
  feedbackTextError: {
    color: COLORS.crimson,
  },
  sectionBlock: {
    gap: SPACING.sm,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionMeta: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  sectionDivider: {
    height: 1,
    backgroundColor: COLORS.hairline,
  },
  titleInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  shareCreateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  textInput: {
    flex: 1,
    height: 40,
    paddingHorizontal: SPACING.md,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.sm,
    fontFamily: FONTS.body,
    fontSize: 13,
    color: COLORS.ink,
  },
  saveTitleBtn: {
    minWidth: 88,
  },
  createShareBtn: {
    minWidth: 96,
  },
  visibilityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.md,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderLeftWidth: 3,
    borderLeftColor: COLORS.inkMuted,
    borderRadius: RADII.sm,
  },
  visibilityRowPublic: {
    backgroundColor: COLORS.kleinTint,
    borderColor: COLORS.kleinHairline,
    borderLeftColor: COLORS.klein,
  },
  visibilityLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  visibilityTextCol: {
    flex: 1,
    gap: 2,
  },
  visibilityTitle: {
    fontFamily: FONTS.body,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.ink,
  },
  visibilitySub: {
    fontFamily: FONTS.body,
    fontSize: 11,
    lineHeight: 16,
    color: COLORS.inkSecondary,
  },
  switchTrack: {
    width: 42,
    height: 24,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.ink,
    backgroundColor: COLORS.elevated,
    padding: 2,
    justifyContent: 'center',
  },
  switchTrackOn: {
    backgroundColor: COLORS.klein,
    borderColor: COLORS.klein,
  },
  switchThumb: {
    width: 18,
    height: 18,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.ink,
  },
  switchThumbOn: {
    alignSelf: 'flex-end',
    borderColor: COLORS.kleinDeep,
  },
  guestNoticeCard: {
    padding: SPACING.md,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.sm,
    gap: SPACING.sm,
  },
  guestNoticeText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.inkSecondary,
  },
  guestLoginBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.md,
    height: 34,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.klein,
  },
  guestLoginBtnText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingVertical: SPACING.sm,
  },
  loadingText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.inkSecondary,
  },
  emptySharesText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.inkMuted,
    paddingVertical: SPACING.xs,
  },
  shareList: {
    gap: SPACING.sm,
  },
  shareItemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    padding: SPACING.md,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderLeftWidth: 2,
    borderLeftColor: COLORS.klein,
    borderRadius: RADII.sm,
  },
  shareItemMain: {
    flex: 1,
    gap: SPACING.xs,
  },
  shareItemUrl: {
    fontFamily: FONTS.mono,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.ink,
  },
  shareItemMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  shareLockBadge: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontWeight: '600',
    color: COLORS.klein,
    borderWidth: 1,
    borderColor: COLORS.kleinHairline,
    backgroundColor: COLORS.kleinTint,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: RADII.xs,
  },
  shareOpenBadge: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontWeight: '600',
    color: COLORS.inkSecondary,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: RADII.xs,
  },
  shareMetaText: {
    flex: 1,
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  shareItemActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  shareActionBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: COLORS.kleinHairline,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surface,
  },
  shareRevokeBtn: {
    borderColor: 'rgba(200, 29, 43, 0.28)',
  },
  pressed: {
    opacity: 0.72,
  },
});
