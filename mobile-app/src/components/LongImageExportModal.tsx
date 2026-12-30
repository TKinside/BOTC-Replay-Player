import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Award,
  Check,
  Clock,
  Download,
  EyeOff,
  Flame,
  RefreshCw,
  ScrollText,
  Share2,
  X,
} from 'lucide-react-native';
import {
  localizeScriptName,
  readMatchDemonBluffs,
  readMatchPlayerAwards,
  type Match,
} from '../core/sharedEngine';
import {
  buildMobileLongImagePlan,
  type MobileLongImageOptions,
  type MobileLongImageTheme,
} from '../export/mobileLongImageLayout';
import {
  renderMobileLongImage,
  saveLongImageToLibrary,
  shareLongImage,
  type RenderedLongImage,
} from '../export/mobileLongImageRenderer';
import {
  mobileSettingsStore,
  useMobileSettings,
} from '../storage/mobileSettingsStore';
import {
  ClocktowerCrestIcon,
  GothicBadge,
  TarotCard,
  WaxSealButton,
} from './TarotPrimitives';
import { triggerHaptic } from '../motion/haptics';
import {
  COLORS,
  FONTS,
  RADII,
  SPACING,
  TYPOGRAPHY,
} from '../theme/gothicTarot';

export interface LongImageExportModalProps {
  visible: boolean;
  match: Match;
  onClose: () => void;
  initialTheme?: MobileLongImageTheme;
}

interface RenderState {
  key: string;
  theme: MobileLongImageTheme | null;
  image: RenderedLongImage | null;
  error: string | null;
}

function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

function mapExportThemeSetting(
  settingTheme: 'constructivist' | 'obsidian',
): MobileLongImageTheme {
  return settingTheme === 'obsidian' ? 'classic-vellum' : 'gothic-tarot';
}

function LongImageExportModalContent({
  match,
  onClose,
  initialTheme,
  requestCloseRef,
}: Omit<LongImageExportModalProps, 'visible'> & {
  requestCloseRef: React.MutableRefObject<() => void>;
}) {
  const insets = useSafeAreaInsets();
  const settings = useMobileSettings(mobileSettingsStore);
  const [themeOverride, setThemeOverride] =
    useState<MobileLongImageTheme | null>(null);
  const [showBluffsOverride, setShowBluffsOverride] = useState<boolean | null>(
    null,
  );
  const [showAwardsOverride, setShowAwardsOverride] = useState<boolean | null>(
    null,
  );
  const [maskPlayerNames, setMaskPlayerNames] = useState(false);
  const [retryToken, setRetryToken] = useState(0);

  const theme: MobileLongImageTheme =
    themeOverride ??
    initialTheme ??
    mapExportThemeSetting(settings.exportTheme);
  const showBluffs: boolean = showBluffsOverride ?? settings.showDemonBluffs;
  const showAwards: boolean = showAwardsOverride ?? settings.showMatchAwards;

  const [previewContainerW, setPreviewContainerW] = useState<number>(() => {
    const winW = Dimensions.get('window').width;
    return Math.max(260, Math.min(winW - 40, 480));
  });

  const [renderState, setRenderState] = useState<RenderState>({
    key: '',
    theme: null,
    image: null,
    error: null,
  });

  const [actionBusy, setActionBusy] = useState<'save' | 'share' | null>(null);
  const [statusFeedback, setStatusFeedback] = useState<{
    tone: 'ok' | 'warn';
    text: string;
  } | null>(null);

  const submittingRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(true);
  const opTokenRef = useRef<number>(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      opTokenRef.current += 1;
      submittingRef.current = false;
    };
  }, []);

  const options = useMemo<MobileLongImageOptions>(
    () => ({
      theme,
      showBluffs,
      showAwards,
      maskPlayerNames,
      storytellerName: settings.storytellerName,
      watermarkMode: settings.watermarkMode,
      watermarkText: settings.watermarkText,
    }),
    [
      theme,
      showBluffs,
      showAwards,
      maskPlayerNames,
      settings.storytellerName,
      settings.watermarkMode,
      settings.watermarkText,
    ],
  );

  // Instant pure-TS dimension calculation so header size badge updates without waiting.
  const planPreviewMeta = useMemo(() => {
    const plan = buildMobileLongImagePlan(match, options);
    return {
      width: plan.width,
      height: plan.height,
      truncated: plan.truncated,
    };
  }, [match, options]);

  const hasBluffData = useMemo(
    () => readMatchDemonBluffs(match).length > 0,
    [match],
  );
  const hasAwardData = useMemo(
    () => readMatchPlayerAwards(match).length > 0,
    [match],
  );

  const renderKey = `${match.id}|${match.updatedAt}|${match.events.length}|${theme}|${showBluffs ? 1 : 0}|${showAwards ? 1 : 0}|${maskPlayerNames ? 1 : 0}|${settings.storytellerName}|${settings.watermarkMode}|${settings.watermarkText}|${retryToken}`;
  const isRendering = renderState.key !== renderKey;
  const isBusy = isRendering || actionBusy !== null;

  const forceClose = useCallback(() => {
    opTokenRef.current += 1;
    mountedRef.current = false;
    submittingRef.current = false;
    onClose();
  }, [onClose]);

  const handleRequestClose = useCallback(() => {
    if (isBusy || submittingRef.current) {
      triggerHaptic('warning');
      return;
    }
    triggerHaptic('selection');
    forceClose();
  }, [forceClose, isBusy]);

  const handleBusyCancel = useCallback(() => {
    triggerHaptic('warning');
    forceClose();
  }, [forceClose]);

  useEffect(() => {
    requestCloseRef.current = handleRequestClose;
  }, [handleRequestClose, requestCloseRef]);

  useEffect(() => {
    let cancelled = false;
    const token = opTokenRef.current;
    void renderMobileLongImage(match, options)
      .then((rendered) => {
        if (cancelled || !mountedRef.current || opTokenRef.current !== token) {
          return;
        }
        setRenderState({
          key: renderKey,
          theme,
          image: rendered,
          error: null,
        });
      })
      .catch((err: unknown) => {
        if (cancelled || !mountedRef.current || opTokenRef.current !== token) {
          return;
        }
        const msg =
          err instanceof Error && err.message
            ? err.message
            : '长图渲染失败，请重试。';
        // Clear cached image on render failure so Save/Share can never export a stale theme.
        setRenderState({
          key: renderKey,
          theme: null,
          image: null,
          error: msg,
        });
      });

    return () => {
      cancelled = true;
    };
  }, [match, options, renderKey, theme]);

  const handlePreviewLayout = useCallback((event: LayoutChangeEvent) => {
    const w = Math.floor(event.nativeEvent.layout.width);
    if (w > 120) {
      setPreviewContainerW(w);
    }
  }, []);

  const exportBaseTitle = useMemo(() => {
    const scriptName = localizeScriptName(match.script, 'zh-CN') || match.script.name;
    const rawTitle = (match.title ?? '').trim() || scriptName || '复盘长图';
    return `说书人手札-${rawTitle}`;
  }, [match]);

  const activeError = renderState.key === renderKey ? renderState.error : null;
  const activeImage =
    !activeError && renderState.theme === theme ? renderState.image : null;
  const actionsDisabled = Boolean(
    activeError || isRendering || !activeImage || actionBusy !== null,
  );

  const handleSave = useCallback(async () => {
    if (
      !activeImage ||
      activeError ||
      isRendering ||
      actionBusy ||
      submittingRef.current
    ) {
      return;
    }
    submittingRef.current = true;
    const token = ++opTokenRef.current;
    setActionBusy('save');
    setStatusFeedback(null);
    try {
      const result = await saveLongImageToLibrary(
        activeImage,
        `${exportBaseTitle}.png`,
      );
      if (!mountedRef.current || opTokenRef.current !== token) return;
      triggerHaptic(result.saved ? 'success' : 'warning');
      setStatusFeedback({
        tone: result.saved ? 'ok' : 'warn',
        text: result.message,
      });
    } catch (err: unknown) {
      if (!mountedRef.current || opTokenRef.current !== token) return;
      triggerHaptic('warning');
      const msg =
        err instanceof Error && err.message
          ? err.message
          : '保存长图失败，请稍后重试。';
      setStatusFeedback({ tone: 'warn', text: msg });
    } finally {
      submittingRef.current = false;
      if (mountedRef.current && opTokenRef.current === token) {
        setActionBusy(null);
      }
    }
  }, [actionBusy, activeError, activeImage, exportBaseTitle, isRendering]);

  const handleShare = useCallback(async () => {
    if (
      !activeImage ||
      activeError ||
      isRendering ||
      actionBusy ||
      submittingRef.current
    ) {
      return;
    }
    submittingRef.current = true;
    const token = ++opTokenRef.current;
    setActionBusy('share');
    setStatusFeedback(null);
    try {
      const result = await shareLongImage(activeImage, exportBaseTitle);
      if (!mountedRef.current || opTokenRef.current !== token) return;
      triggerHaptic(result.shared ? 'success' : 'warning');
      setStatusFeedback({
        tone: result.shared ? 'ok' : 'warn',
        text: result.message,
      });
    } catch (err: unknown) {
      if (!mountedRef.current || opTokenRef.current !== token) return;
      triggerHaptic('warning');
      const msg =
        err instanceof Error && err.message
          ? err.message
          : '调起分享失败，请稍后重试。';
      setStatusFeedback({ tone: 'warn', text: msg });
    } finally {
      submittingRef.current = false;
      if (mountedRef.current && opTokenRef.current === token) {
        setActionBusy(null);
      }
    }
  }, [actionBusy, activeError, activeImage, exportBaseTitle, isRendering]);

  const displayWidth = activeImage?.width ?? planPreviewMeta.width;
  const displayHeight = activeImage?.height ?? planPreviewMeta.height;
  const previewInnerW = Math.max(220, previewContainerW - 24);
  const previewInnerH = Math.max(
    260,
    Math.round((previewInnerW * displayHeight) / Math.max(1, displayWidth)),
  );

  const toggleChip = (
    active: boolean,
    label: string,
    onPress: () => void,
    testID: string,
    icon: React.ReactNode,
    dimmed?: boolean,
  ) => (
    <Pressable
      testID={testID}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: active }}
      onPress={() => {
        triggerHaptic('selection');
        setStatusFeedback(null);
        onPress();
      }}
      style={({ pressed }) => [
        styles.toggleChip,
        active ? styles.toggleChipActive : null,
        dimmed ? styles.toggleChipDimmed : null,
        pressed ? styles.pressed : null,
      ]}
    >
      <View style={styles.toggleChipIcon}>{icon}</View>
      <Text
        numberOfLines={1}
        style={[
          styles.toggleChipLabel,
          active ? styles.toggleChipLabelActive : null,
        ]}
      >
        {label}
      </Text>
      {active ? (
        <Check size={12} strokeWidth={1.6} color={COLORS.klein} />
      ) : null}
    </Pressable>
  );

  return (
    <View
      testID="long-image-export-modal"
      style={[
        styles.modalRoot,
        {
          paddingTop: Math.max(insets.top, SPACING.md),
          paddingBottom: Math.max(insets.bottom, SPACING.md),
        },
      ]}
    >
      {/* Top header */}
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <ClocktowerCrestIcon size={20} color={COLORS.ink} />
          <View style={styles.headerTitleWrap}>
            <Text numberOfLines={1} style={styles.headerTitle}>
              导出复盘长图
            </Text>
            <Text
              testID="export-dimensions-label"
              numberOfLines={1}
              style={styles.dimensionsText}
            >
              {displayWidth} × {displayHeight} px
              {activeImage ? ` · ${formatByteSize(activeImage.byteSize)}` : ''}
            </Text>
          </View>
        </View>

        <Pressable
          testID="export-close-btn"
          accessibilityRole="button"
          accessibilityLabel="关闭导出弹窗"
          onPress={handleRequestClose}
          style={({ pressed }) => [
            styles.closeBtn,
            pressed ? styles.pressed : null,
          ]}
        >
          <X size={18} strokeWidth={1.6} color={COLORS.ink} />
        </Pressable>
      </View>

      {isBusy ? (
        <View testID="modal-busy-bar" style={styles.busyBar}>
          <Text style={styles.busyBarText}>
            {actionBusy === 'save'
              ? '正在保存长图至系统相册…'
              : actionBusy === 'share'
                ? '正在调起系统分享面板…'
                : '正在渲染 1080px 复盘长图…'}
          </Text>
          <Pressable
            testID="modal-busy-cancel-btn"
            accessibilityRole="button"
            accessibilityLabel="取消导出并关闭"
            onPress={handleBusyCancel}
            style={({ pressed }) => [
              styles.busyCancelBtn,
              pressed ? styles.pressed : null,
            ]}
          >
            <Text style={styles.busyCancelBtnText}>取消操作</Text>
          </Pressable>
        </View>
      ) : null}

      {/* Controls: segmented theme switcher + flat display toggles */}
      <View style={styles.controlsWrap}>
        <View style={styles.themeSwitchTrack}>
          <Pressable
            testID="export-theme-gothic"
            accessibilityRole="radio"
            accessibilityState={{ selected: theme === 'gothic-tarot' }}
            onPress={() => {
              triggerHaptic('selection');
              setStatusFeedback(null);
              setThemeOverride('gothic-tarot');
            }}
            style={({ pressed }) => [
              styles.themeBtn,
              theme === 'gothic-tarot' ? styles.themeBtnActive : null,
              pressed ? styles.pressed : null,
            ]}
          >
            <Clock
              size={14}
              strokeWidth={1.6}
              color={
                theme === 'gothic-tarot' ? '#FFFFFF' : COLORS.inkSecondary
              }
            />
            <Text
              style={[
                styles.themeBtnLabel,
                theme === 'gothic-tarot' ? styles.themeBtnLabelActive : null,
              ]}
            >
              建筑结构白
            </Text>
          </Pressable>

          <Pressable
            testID="export-theme-classic"
            accessibilityRole="radio"
            accessibilityState={{ selected: theme === 'classic-vellum' }}
            onPress={() => {
              triggerHaptic('selection');
              setStatusFeedback(null);
              setThemeOverride('classic-vellum');
            }}
            style={({ pressed }) => [
              styles.themeBtn,
              theme === 'classic-vellum' ? styles.themeBtnActive : null,
              pressed ? styles.pressed : null,
            ]}
          >
            <ScrollText
              size={14}
              strokeWidth={1.6}
              color={
                theme === 'classic-vellum' ? '#FFFFFF' : COLORS.inkSecondary
              }
            />
            <Text
              style={[
                styles.themeBtnLabel,
                theme === 'classic-vellum' ? styles.themeBtnLabelActive : null,
              ]}
            >
              暖羊皮纸
            </Text>
          </Pressable>
        </View>

        <View style={styles.chipsRow}>
          {toggleChip(
            showBluffs,
            '展示伪装',
            () => {
              setShowBluffsOverride(!showBluffs);
            },
            'export-toggle-bluffs',
            <Flame
              size={14}
              strokeWidth={1.6}
              color={showBluffs ? COLORS.klein : COLORS.inkMuted}
            />,
            !hasBluffData,
          )}
          {toggleChip(
            showAwards,
            '展示荣誉墙',
            () => {
              setShowAwardsOverride(!showAwards);
            },
            'export-toggle-awards',
            <Award
              size={14}
              strokeWidth={1.6}
              color={showAwards ? COLORS.klein : COLORS.inkMuted}
            />,
            !hasAwardData,
          )}
          {toggleChip(
            maskPlayerNames,
            '匿名座号',
            () => {
              setMaskPlayerNames((prev) => !prev);
            },
            'export-toggle-mask',
            <EyeOff
              size={14}
              strokeWidth={1.6}
              color={maskPlayerNames ? COLORS.klein : COLORS.inkMuted}
            />,
          )}
        </View>
      </View>

      {/* Scrollable real-time image preview */}
      <View style={styles.previewFrame} onLayout={handlePreviewLayout}>
        <ScrollView
          style={styles.previewScroll}
          contentContainerStyle={styles.previewScrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator
        >
          {activeError ? (
            <TarotCard variant="inset" style={styles.stateCard}>
              <Text style={styles.errorTitle}>长图渲染失败</Text>
              <Text style={styles.errorDetail}>{activeError}</Text>
              <WaxSealButton
                label="重新生成"
                variant="gold"
                size="sm"
                icon={<RefreshCw size={14} strokeWidth={1.6} color={COLORS.ink} />}
                onPress={() => {
                  triggerHaptic('selection');
                  setRetryToken((t) => t + 1);
                }}
              />
            </TarotCard>
          ) : activeImage ? (
            <View style={styles.imageStage}>
              <Image
                testID="export-preview-image"
                source={{ uri: activeImage.uri }}
                resizeMode="contain"
                style={[
                  styles.previewImage,
                  {
                    width: previewInnerW,
                    height: previewInnerH,
                  },
                ]}
              />
              {planPreviewMeta.truncated ? (
                <GothicBadge
                  label="内容已按 16000px 安全上限截断"
                  tone="gold"
                  compact
                  style={styles.truncatedBadge}
                />
              ) : null}
            </View>
          ) : (
            <View style={styles.loadingStage}>
              <ActivityIndicator size="small" color={COLORS.klein} />
              <Text style={styles.loadingText}>正在绘制 1080px 复盘长图...</Text>
            </View>
          )}
        </ScrollView>

        {/* Subtle non-blocking re-render indicator when toggling options on same theme */}
        {isRendering && activeImage ? (
          <View pointerEvents="none" style={styles.rerenderPill}>
            <ActivityIndicator size="small" color={COLORS.klein} />
            <Text style={styles.rerenderText}>刷新预览中</Text>
          </View>
        ) : null}
      </View>

      {statusFeedback ? (
        <View
          testID="export-status-banner"
          style={
            statusFeedback.tone === 'ok'
              ? styles.statusBannerOk
              : styles.statusBannerWarn
          }
        >
          <Text
            style={
              statusFeedback.tone === 'ok'
                ? styles.statusTextOk
                : styles.statusTextWarn
            }
          >
            {statusFeedback.text}
          </Text>
        </View>
      ) : null}

      {/* Bottom dual actions */}
      <View style={styles.footerActions}>
        <WaxSealButton
          testID="export-save-btn"
          label={actionBusy === 'save' ? '保存中...' : '存入系统相册'}
          variant="klein"
          disabled={actionsDisabled}
          icon={<Download size={16} strokeWidth={1.6} color="#FFFFFF" />}
          onPress={handleSave}
          style={styles.footerBtnFlex}
        />
        <WaxSealButton
          testID="export-share-btn"
          label={actionBusy === 'share' ? '分享中...' : '转发分享'}
          variant="gold"
          disabled={actionsDisabled}
          icon={<Share2 size={16} strokeWidth={1.6} color={COLORS.ink} />}
          onPress={handleShare}
          style={styles.footerBtnFlex}
        />
      </View>
    </View>
  );
}

/**
 * Mobile dual-theme long-image export studio modal.
 * Avoids any background canvas/Skia rendering when `visible === false`.
 */
export function LongImageExportModal({
  visible,
  match,
  onClose,
  initialTheme,
}: LongImageExportModalProps) {
  const requestCloseRef = useRef<() => void>(onClose);
  useEffect(() => {
    if (!visible) {
      requestCloseRef.current = onClose;
    }
  }, [onClose, visible]);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={false}
      onRequestClose={() => requestCloseRef.current()}
      statusBarTranslucent
    >
      {visible ? (
        <LongImageExportModalContent
          match={match}
          onClose={onClose}
          initialTheme={initialTheme}
          requestCloseRef={requestCloseRef}
        />
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalRoot: {
    flex: 1,
    backgroundColor: COLORS.surface,
    paddingHorizontal: SPACING.md,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    flex: 1,
    minWidth: 0,
  },
  headerTitleWrap: {
    flex: 1,
    minWidth: 0,
  },
  headerTitle: {
    ...TYPOGRAPHY.h2,
    color: COLORS.ink,
  },
  dimensionsText: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    lineHeight: 16,
    fontVariant: ['tabular-nums'],
    color: COLORS.inkSecondary,
    marginTop: 2,
  },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: RADII.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    marginLeft: SPACING.sm,
  },
  controlsWrap: {
    paddingVertical: SPACING.sm,
    gap: SPACING.sm,
  },
  themeSwitchTrack: {
    flexDirection: 'row',
    gap: SPACING.xs,
    padding: SPACING.xs,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.ink,
  },
  themeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
    height: 40,
    borderRadius: RADII.xs,
    backgroundColor: 'transparent',
  },
  themeBtnActive: {
    backgroundColor: COLORS.klein,
  },
  themeBtnLabel: {
    fontFamily: FONTS.body,
    fontSize: 13,
    fontWeight: '500',
    color: COLORS.inkSecondary,
  },
  themeBtnLabelActive: {
    fontWeight: '600',
    color: '#FFFFFF',
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  toggleChip: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 40,
    gap: SPACING.xs,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  toggleChipActive: {
    backgroundColor: COLORS.kleinTint,
    borderColor: COLORS.klein,
  },
  toggleChipDimmed: {
    opacity: 0.68,
  },
  toggleChipIcon: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  toggleChipLabel: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.inkSecondary,
  },
  toggleChipLabelActive: {
    fontWeight: '600',
    color: COLORS.klein,
  },
  previewFrame: {
    flex: 1,
    minHeight: 200,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    overflow: 'hidden',
    position: 'relative',
  },
  previewScroll: {
    flex: 1,
  },
  previewScrollContent: {
    padding: SPACING.md,
    alignItems: 'center',
  },
  imageStage: {
    alignItems: 'center',
    width: '100%',
  },
  previewImage: {
    borderRadius: RADII.xs,
    backgroundColor: COLORS.elevated,
  },
  truncatedBadge: {
    marginTop: SPACING.sm,
  },
  loadingStage: {
    paddingVertical: 72,
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
  },
  loadingText: {
    ...TYPOGRAPHY.caption,
    fontVariant: ['tabular-nums'],
    color: COLORS.inkSecondary,
  },
  stateCard: {
    width: '100%',
    alignItems: 'center',
    gap: SPACING.sm,
    marginVertical: SPACING.lg,
  },
  errorTitle: {
    ...TYPOGRAPHY.h3,
    color: COLORS.crimson,
  },
  errorDetail: {
    ...TYPOGRAPHY.caption,
    color: COLORS.inkSecondary,
    textAlign: 'center',
  },
  rerenderPill: {
    position: 'absolute',
    top: SPACING.md,
    right: SPACING.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  rerenderText: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '500',
    color: COLORS.ink,
  },
  statusBannerOk: {
    marginTop: SPACING.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.sm,
    backgroundColor: 'rgba(30, 122, 70, 0.08)',
    borderWidth: 1,
    borderColor: COLORS.poisoned,
  },
  statusTextOk: {
    ...TYPOGRAPHY.caption,
    color: COLORS.poisoned,
    textAlign: 'center',
  },
  statusBannerWarn: {
    marginTop: SPACING.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.crimsonTint,
    borderWidth: 1,
    borderColor: COLORS.crimson,
  },
  statusTextWarn: {
    ...TYPOGRAPHY.caption,
    color: COLORS.crimson,
    textAlign: 'center',
  },
  footerActions: {
    flexDirection: 'row',
    gap: SPACING.sm,
    paddingTop: SPACING.md,
    marginTop: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
  },
  footerBtnFlex: {
    flex: 1,
  },
  busyBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    marginTop: SPACING.xs,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.kleinTint,
    borderWidth: 1,
    borderColor: COLORS.klein,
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
  pressed: {
    opacity: 0.78,
  },
});
