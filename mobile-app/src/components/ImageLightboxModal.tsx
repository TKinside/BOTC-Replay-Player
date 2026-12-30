import React, {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft, ChevronRight, ImageOff, X } from 'lucide-react-native';
import type { EventImageAttachment } from '@/domain';
import {
  buildImageSource,
  buildProxiedImageUri,
  resolveImageUri,
} from '../core/mobileImagePicker';
import { triggerHaptic } from '../motion/haptics';
import { authSyncStore } from '../storage/authSyncStore';
import { COLORS, FONTS, RADII, SPACING } from '../theme/gothicTarot';

export interface ImageLightboxModalProps {
  visible: boolean;
  images: readonly EventImageAttachment[];
  initialIndex?: number;
  serverBaseUrl?: string;
  onClose: () => void;
  testID?: string;
}

function resolveAttachmentUri(rawUrl: string, serverBaseUrl?: string): string {
  return resolveImageUri(rawUrl, serverBaseUrl) ?? '';
}

function ProxiedLightboxThumb({
  uri,
  serverBaseUrl,
}: {
  uri: string;
  serverBaseUrl?: string;
}) {
  const proxiedUri = useMemo(
    () => buildProxiedImageUri(uri, serverBaseUrl),
    [uri, serverBaseUrl],
  );
  const stageKey = `${uri}|${serverBaseUrl ?? ''}`;
  const [stageState, setStageState] = useState<{
    key: string;
    stage: 0 | 1 | 2;
  }>({ key: '', stage: 0 });
  const stage: 0 | 1 | 2 = stageState.key === stageKey ? stageState.stage : 0;
  const activeUri = stage === 0 ? uri : stage === 1 ? proxiedUri : null;

  if (!activeUri) {
    return (
      <View style={styles.thumbFallback}>
        <ImageOff size={14} strokeWidth={1.6} color={COLORS.inkMuted} />
      </View>
    );
  }

  return (
    <Image
      key={`${stageKey}-${stage}`}
      source={buildImageSource(activeUri, serverBaseUrl)}
      resizeMode="cover"
      onError={() => {
        if (stage === 0 && proxiedUri) {
          setStageState({ key: stageKey, stage: 1 });
        } else {
          setStageState({ key: stageKey, stage: 2 });
        }
      }}
      style={styles.thumbImg}
    />
  );
}

interface ImageLightboxContentProps {
  images: readonly EventImageAttachment[];
  initialIndex: number;
  serverBaseUrl?: string;
  onClose: () => void;
  testID: string;
}

function ImageLightboxContent({
  images,
  initialIndex,
  serverBaseUrl,
  onClose,
  testID,
}: ImageLightboxContentProps) {
  const insets = useSafeAreaInsets();
  const { width: winW, height: winH } = useWindowDimensions();
  const storeServerBaseUrl = useSyncExternalStore(
    authSyncStore.subscribe,
    () => authSyncStore.getSnapshot().serverBaseUrl,
    () => authSyncStore.getSnapshot().serverBaseUrl,
  );
  const effectiveServerBaseUrl = serverBaseUrl ?? storeServerBaseUrl;

  const safeInitial = useMemo(() => {
    if (images.length === 0) return 0;
    return Math.max(0, Math.min(images.length - 1, initialIndex));
  }, [images.length, initialIndex]);

  const [currentIndex, setCurrentIndex] = useState<number>(safeInitial);
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [imageStageState, setImageStageState] = useState<{
    key: string;
    stage: 0 | 1 | 2;
  }>({ key: '', stage: 0 });

  const clampedIndex =
    images.length === 0
      ? 0
      : Math.max(0, Math.min(images.length - 1, currentIndex));
  const activeImage = images[clampedIndex] ?? null;
  const resolvedUri = activeImage
    ? resolveAttachmentUri(activeImage.dataUrl, effectiveServerBaseUrl)
    : '';
  const proxiedUri = useMemo(
    () =>
      resolvedUri
        ? buildProxiedImageUri(resolvedUri, effectiveServerBaseUrl)
        : null,
    [resolvedUri, effectiveServerBaseUrl],
  );
  const activeStageKey = `${resolvedUri}|${effectiveServerBaseUrl ?? ''}`;
  const activeStage: 0 | 1 | 2 =
    imageStageState.key === activeStageKey ? imageStageState.stage : 0;
  const displayUri =
    activeStage === 0
      ? resolvedUri
      : activeStage === 1
        ? (proxiedUri ?? '')
        : '';
  const displayLoadKey = `${activeStageKey}-${activeStage}`;
  const hasMultiple = images.length > 1;
  const isCurrentFailed = !displayUri;
  const isCurrentLoading = Boolean(displayUri && loadingKey === displayLoadKey);

  const handlePrev = useCallback(() => {
    if (images.length <= 1) return;
    triggerHaptic('selection');
    setCurrentIndex((prev) => (prev <= 0 ? images.length - 1 : prev - 1));
  }, [images.length]);

  const handleNext = useCallback(() => {
    if (images.length <= 1) return;
    triggerHaptic('selection');
    setCurrentIndex((prev) => (prev >= images.length - 1 ? 0 : prev + 1));
  }, [images.length]);

  const handleClose = useCallback(() => {
    triggerHaptic('selection');
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') {
      return undefined;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        handleClose();
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        handlePrev();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        handleNext();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [handleClose, handleNext, handlePrev]);

  const stageW = Math.max(240, winW - SPACING.lg * 2);
  const stageH = Math.max(
    220,
    winH - Math.max(insets.top, 20) - Math.max(insets.bottom, 20) - 210,
  );

  const imageDimensions = useMemo(() => {
    const rawW = activeImage?.width && activeImage.width > 0 ? activeImage.width : 4;
    const rawH =
      activeImage?.height && activeImage.height > 0 ? activeImage.height : 3;
    const ratio = rawW / rawH;
    const boxRatio = stageW / stageH;
    if (ratio > boxRatio) {
      return { width: stageW, height: Math.max(120, Math.round(stageW / ratio)) };
    }
    return { width: Math.max(120, Math.round(stageH * ratio)), height: stageH };
  }, [activeImage?.height, activeImage?.width, stageH, stageW]);

  const captionText = activeImage?.caption?.trim() ?? '';

  return (
    <View
      testID={testID}
      style={[
        styles.backdrop,
        {
          paddingTop: Math.max(insets.top, SPACING.md),
          paddingBottom: Math.max(insets.bottom, SPACING.md),
        },
      ]}
    >
      {/* Architectural Top Bar */}
      <View style={styles.topBar}>
        <View style={styles.counterBadge}>
          <View style={styles.counterAccent} />
          <Text testID="image-lightbox-counter" style={styles.counterText}>
            {images.length > 0
              ? `${String(clampedIndex + 1).padStart(2, '0')} / ${String(images.length).padStart(2, '0')}`
              : '00 / 00'}
          </Text>
        </View>

        <Pressable
          testID="image-lightbox-close"
          accessibilityRole="button"
          accessibilityLabel="关闭图片预览"
          onPress={handleClose}
          style={({ pressed }) => [
            styles.closeBtn,
            pressed ? styles.pressed : null,
          ]}
        >
          <X size={20} strokeWidth={2} color={COLORS.ink} />
        </Pressable>
      </View>

      {/* Main Image Stage */}
      <View style={styles.stageWrap}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="点击背景关闭预览"
          onPress={handleClose}
          style={StyleSheet.absoluteFill}
        />

        {activeImage && displayUri && !isCurrentFailed ? (
          <View style={styles.imageFrame}>
            <Image
              key={displayLoadKey}
              testID="image-lightbox-active-img"
              source={buildImageSource(displayUri, effectiveServerBaseUrl)}
              resizeMode="contain"
              onLoadStart={() => setLoadingKey(displayLoadKey)}
              onLoadEnd={() =>
                setLoadingKey((prev) => (prev === displayLoadKey ? null : prev))
              }
              onError={() => {
                setLoadingKey((prev) => (prev === displayLoadKey ? null : prev));
                if (activeStage === 0 && proxiedUri) {
                  setImageStageState({ key: activeStageKey, stage: 1 });
                } else {
                  setImageStageState({ key: activeStageKey, stage: 2 });
                }
              }}
              style={[
                styles.mainImage,
                {
                  width: imageDimensions.width,
                  height: imageDimensions.height,
                },
              ]}
            />
            {isCurrentLoading ? (
              <View pointerEvents="none" style={styles.loadingOverlay}>
                <ActivityIndicator size="small" color={COLORS.klein} />
              </View>
            ) : null}
          </View>
        ) : (
          <View testID="image-lightbox-error" style={styles.errorBox}>
            <ImageOff size={28} strokeWidth={1.6} color={COLORS.inkSecondary} />
            <Text style={styles.errorText}>图片暂无法加载</Text>
          </View>
        )}

        {hasMultiple ? (
          <>
            <Pressable
              testID="image-lightbox-prev"
              accessibilityRole="button"
              accessibilityLabel="上一张图片"
              onPress={handlePrev}
              style={({ pressed }) => [
                styles.navBtn,
                styles.navBtnLeft,
                pressed ? styles.pressed : null,
              ]}
            >
              <ChevronLeft size={22} strokeWidth={1.8} color={COLORS.ink} />
            </Pressable>

            <Pressable
              testID="image-lightbox-next"
              accessibilityRole="button"
              accessibilityLabel="下一张图片"
              onPress={handleNext}
              style={({ pressed }) => [
                styles.navBtn,
                styles.navBtnRight,
                pressed ? styles.pressed : null,
              ]}
            >
              <ChevronRight size={22} strokeWidth={1.8} color={COLORS.ink} />
            </Pressable>
          </>
        ) : null}
      </View>

      {/* Bottom Caption & Thumbnail Strip */}
      <View style={styles.bottomDock}>
        {captionText ? (
          <View testID="image-lightbox-caption" style={styles.captionCard}>
            <View style={styles.captionAccent} />
            <Text style={styles.captionText}>{captionText}</Text>
          </View>
        ) : null}

        {hasMultiple ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.thumbStrip}
          >
            {images.map((item, idx) => {
              const active = idx === clampedIndex;
              const thumbUri = resolveAttachmentUri(
                item.dataUrl,
                effectiveServerBaseUrl,
              );
              return (
                <Pressable
                  key={`${item.id}-${idx}`}
                  testID={`image-lightbox-thumb-${idx}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`切换至第 ${idx + 1} 张图片`}
                  onPress={() => {
                    triggerHaptic('selection');
                    setCurrentIndex(idx);
                  }}
                  style={({ pressed }) => [
                    styles.thumbItem,
                    active ? styles.thumbItemActive : null,
                    pressed ? styles.pressed : null,
                  ]}
                >
                  {thumbUri ? (
                    <ProxiedLightboxThumb
                      uri={thumbUri}
                      serverBaseUrl={effectiveServerBaseUrl}
                    />
                  ) : (
                    <View style={styles.thumbFallback}>
                      <ImageOff
                        size={14}
                        strokeWidth={1.6}
                        color={COLORS.inkMuted}
                      />
                    </View>
                  )}
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}
      </View>
    </View>
  );
}

/**
 * High-contrast Constructivist Geometry full-screen image preview modal.
 */
export function ImageLightboxModal({
  visible,
  images,
  initialIndex = 0,
  serverBaseUrl,
  onClose,
  testID = 'image-lightbox-modal',
}: ImageLightboxModalProps) {
  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      animationType="fade"
      onRequestClose={onClose}
    >
      {visible ? (
        <ImageLightboxContent
          key={`${initialIndex}-${images.length}`}
          images={images}
          initialIndex={initialIndex}
          serverBaseUrl={serverBaseUrl}
          onClose={onClose}
          testID={testID}
        />
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(11, 12, 16, 0.92)',
    paddingHorizontal: SPACING.md,
    justifyContent: 'space-between',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
    zIndex: 10,
  },
  counterBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md,
    height: 36,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
  },
  counterAccent: {
    width: 3,
    height: 14,
    backgroundColor: COLORS.klein,
  },
  counterText: {
    fontFamily: FONTS.mono,
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.ink,
    fontVariant: ['tabular-nums'],
  },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stageWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    marginVertical: SPACING.sm,
  },
  imageFrame: {
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    borderRadius: RADII.sm,
    overflow: 'hidden',
    position: 'relative',
  },
  mainImage: {
    backgroundColor: COLORS.canvas,
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(246, 246, 243, 0.72)',
  },
  errorBox: {
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.lg,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    alignItems: 'center',
    gap: SPACING.sm,
  },
  errorText: {
    fontFamily: FONTS.body,
    fontSize: 13,
    fontWeight: '500',
    color: COLORS.inkSecondary,
  },
  navBtn: {
    position: 'absolute',
    top: '50%',
    marginTop: -22,
    width: 44,
    height: 44,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 12,
  },
  navBtnLeft: {
    left: 0,
  },
  navBtnRight: {
    right: 0,
  },
  bottomDock: {
    gap: SPACING.sm,
    zIndex: 10,
  },
  captionCard: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
  },
  captionAccent: {
    width: 3,
    backgroundColor: COLORS.klein,
    borderRadius: RADII.xs,
  },
  captionText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 20,
    color: COLORS.ink,
  },
  thumbStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
    paddingVertical: SPACING.xs,
    flexGrow: 1,
  },
  thumbItem: {
    width: 52,
    height: 52,
    borderRadius: RADII.sm,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.48)',
    backgroundColor: COLORS.canvas,
    overflow: 'hidden',
  },
  thumbItemActive: {
    borderColor: COLORS.klein,
    borderWidth: 2,
  },
  thumbImg: {
    width: '100%',
    height: '100%',
  },
  thumbFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.8,
  },
});
