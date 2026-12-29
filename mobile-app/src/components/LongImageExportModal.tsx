import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
  ClocktowerCrestIcon,
  GothicBadge,
  TarotCard,
  WaxSealButton,
} from './TarotPrimitives';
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

function LongImageExportModalContent({
  match,
  onClose,
  initialTheme = 'gothic-tarot',
}: Omit<LongImageExportModalProps, 'visible'>) {
  const insets = useSafeAreaInsets();
  const [theme, setTheme] = useState<MobileLongImageTheme>(initialTheme);
  const [showBluffs, setShowBluffs] = useState(true);
  const [showAwards, setShowAwards] = useState(true);
  const [maskPlayerNames, setMaskPlayerNames] = useState(false);
  const [retryToken, setRetryToken] = useState(0);

  const [previewContainerW, setPreviewContainerW] = useState<number>(() => {
    const winW = Dimensions.get('window').width;
    return Math.max(260, Math.min(winW - 40, 480));
  });

  const [renderState, setRenderState] = useState<RenderState>({
    key: '',
    image: null,
    error: null,
  });

  const [actionBusy, setActionBusy] = useState<'save' | 'share' | null>(null);
  const [statusFeedback, setStatusFeedback] = useState<{
    tone: 'ok' | 'warn';
    text: string;
  } | null>(null);

  const options = useMemo<MobileLongImageOptions>(
    () => ({
      theme,
      showBluffs,
      showAwards,
      maskPlayerNames,
    }),
    [theme, showBluffs, showAwards, maskPlayerNames],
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

  const renderKey = `${match.id}|${match.updatedAt}|${match.events.length}|${theme}|${showBluffs ? 1 : 0}|${showAwards ? 1 : 0}|${maskPlayerNames ? 1 : 0}|${retryToken}`;
  const isRendering = renderState.key !== renderKey;

  useEffect(() => {
    let cancelled = false;
    void renderMobileLongImage(match, options)
      .then((rendered) => {
        if (cancelled) return;
        setRenderState({
          key: renderKey,
          image: rendered,
          error: null,
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const msg =
          err instanceof Error && err.message
            ? err.message
            : '长图渲染失败，请重试。';
        setRenderState((prev) => ({
          key: renderKey,
          image: prev.image,
          error: msg,
        }));
      });

    return () => {
      cancelled = true;
    };
  }, [match, options, renderKey]);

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

  const handleSave = useCallback(async () => {
    const currentImage = renderState.image;
    if (!currentImage || actionBusy) return;
    setActionBusy('save');
    setStatusFeedback(null);
    try {
      const result = await saveLongImageToLibrary(
        currentImage,
        `${exportBaseTitle}.png`,
      );
      setStatusFeedback({
        tone: result.saved ? 'ok' : 'warn',
        text: result.message,
      });
    } catch (err: unknown) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : '保存长图失败，请稍后重试。';
      setStatusFeedback({ tone: 'warn', text: msg });
    } finally {
      setActionBusy(null);
    }
  }, [actionBusy, exportBaseTitle, renderState.image]);

  const handleShare = useCallback(async () => {
    const currentImage = renderState.image;
    if (!currentImage || actionBusy) return;
    setActionBusy('share');
    setStatusFeedback(null);
    try {
      const result = await shareLongImage(currentImage, exportBaseTitle);
      setStatusFeedback({
        tone: result.shared ? 'ok' : 'warn',
        text: result.message,
      });
    } catch (err: unknown) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : '调起分享失败，请稍后重试。';
      setStatusFeedback({ tone: 'warn', text: msg });
    } finally {
      setActionBusy(null);
    }
  }, [actionBusy, exportBaseTitle, renderState.image]);

  const activeImage = renderState.image;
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
        <Check size={12} strokeWidth={2.2} color={COLORS.klein} />
      ) : null}
    </Pressable>
  );

  return (
    <View
      testID="long-image-export-modal"
      style={[
        styles.modalRoot,
        {
          paddingTop: Math.max(insets.top, 10),
          paddingBottom: Math.max(insets.bottom, 12),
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
          onPress={onClose}
          style={({ pressed }) => [
            styles.closeBtn,
            pressed ? styles.pressed : null,
          ]}
        >
          <X size={18} strokeWidth={1.7} color={COLORS.ink} />
        </Pressable>
      </View>

      {/* Controls: segmented theme switcher + flat display toggles */}
      <View style={styles.controlsWrap}>
        <View style={styles.themeSwitchTrack}>
          <Pressable
            testID="export-theme-gothic"
            accessibilityRole="radio"
            accessibilityState={{ selected: theme === 'gothic-tarot' }}
            onPress={() => {
              setStatusFeedback(null);
              setTheme('gothic-tarot');
            }}
            style={({ pressed }) => [
              styles.themeBtn,
              theme === 'gothic-tarot' ? styles.themeBtnActive : null,
              pressed ? styles.pressed : null,
            ]}
          >
            <Clock
              size={14}
              strokeWidth={1.7}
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
              setStatusFeedback(null);
              setTheme('classic-vellum');
            }}
            style={({ pressed }) => [
              styles.themeBtn,
              theme === 'classic-vellum' ? styles.themeBtnActive : null,
              pressed ? styles.pressed : null,
            ]}
          >
            <ScrollText
              size={14}
              strokeWidth={1.7}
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
            () => setShowBluffs((prev) => !prev),
            'export-toggle-bluffs',
            <Flame
              size={13}
              strokeWidth={1.7}
              color={showBluffs ? COLORS.klein : COLORS.inkMuted}
            />,
            !hasBluffData,
          )}
          {toggleChip(
            showAwards,
            '展示荣誉墙',
            () => setShowAwards((prev) => !prev),
            'export-toggle-awards',
            <Award
              size={13}
              strokeWidth={1.7}
              color={showAwards ? COLORS.klein : COLORS.inkMuted}
            />,
            !hasAwardData,
          )}
          {toggleChip(
            maskPlayerNames,
            '匿名座号',
            () => setMaskPlayerNames((prev) => !prev),
            'export-toggle-mask',
            <EyeOff
              size={13}
              strokeWidth={1.7}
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
          showsVerticalScrollIndicator
        >
          {renderState.error && !activeImage ? (
            <TarotCard variant="inset" style={styles.stateCard}>
              <Text style={styles.errorTitle}>长图渲染失败</Text>
              <Text style={styles.errorDetail}>{renderState.error}</Text>
              <WaxSealButton
                label="重新生成"
                variant="gold"
                size="sm"
                icon={<RefreshCw size={14} strokeWidth={1.8} color={COLORS.ink} />}
                onPress={() => setRetryToken((t) => t + 1)}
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

        {/* Subtle non-blocking re-render indicator when toggling theme/options */}
        {isRendering && activeImage ? (
          <View pointerEvents="none" style={styles.rerenderPill}>
            <ActivityIndicator size="small" color={COLORS.klein} />
            <Text style={styles.rerenderText}>刷新预览中</Text>
          </View>
        ) : null}
      </View>

      {/* Inline error / action status feedback */}
      {renderState.error && activeImage ? (
        <View style={styles.statusBannerWarn}>
          <Text style={styles.statusTextWarn}>{renderState.error}</Text>
        </View>
      ) : null}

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
          disabled={!activeImage || isRendering || actionBusy !== null}
          icon={<Download size={16} strokeWidth={1.8} color="#FFFFFF" />}
          onPress={handleSave}
          style={styles.footerBtnFlex}
        />
        <WaxSealButton
          testID="export-share-btn"
          label={actionBusy === 'share' ? '分享中...' : '转发分享'}
          variant="gold"
          disabled={!activeImage || isRendering || actionBusy !== null}
          icon={<Share2 size={16} strokeWidth={1.8} color={COLORS.ink} />}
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
  initialTheme = 'gothic-tarot',
}: LongImageExportModalProps) {
  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={false}
      onRequestClose={onClose}
      statusBarTranslucent
    >
      {visible ? (
        <LongImageExportModalContent
          match={match}
          onClose={onClose}
          initialTheme={initialTheme}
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
    borderBottomWidth: 1.5,
    borderBottomColor: COLORS.ink,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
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
    lineHeight: 15,
    fontVariant: ['tabular-nums'],
    color: COLORS.inkSecondary,
    marginTop: 2,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: RADII.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    marginLeft: SPACING.sm,
  },
  controlsWrap: {
    paddingVertical: SPACING.sm,
    gap: SPACING.sm,
  },
  themeSwitchTrack: {
    flexDirection: 'row',
    gap: 4,
    padding: 3,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
  },
  themeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 36,
    borderRadius: RADII.xs,
    backgroundColor: 'transparent',
  },
  themeBtnActive: {
    backgroundColor: COLORS.klein,
    borderWidth: 1,
    borderColor: COLORS.klein,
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
    gap: 8,
  },
  toggleChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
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
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    overflow: 'hidden',
    position: 'relative',
  },
  previewScroll: {
    flex: 1,
  },
  previewScrollContent: {
    padding: 12,
    alignItems: 'center',
  },
  imageStage: {
    alignItems: 'center',
    width: '100%',
  },
  previewImage: {
    borderRadius: RADII.xs,
    backgroundColor: COLORS.elevated,
    borderWidth: 1,
    borderColor: COLORS.hairline,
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
    top: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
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
    paddingVertical: 8,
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
    paddingVertical: 8,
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
    borderTopWidth: 1.5,
    borderTopColor: COLORS.ink,
  },
  footerBtnFlex: {
    flex: 1,
  },
  pressed: {
    opacity: 0.78,
  },
});
