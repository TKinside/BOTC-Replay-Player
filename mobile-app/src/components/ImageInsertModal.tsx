import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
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
import { ImagePlus, Trash2, X } from 'lucide-react-native';
import type { EventImageAttachment, GameEvent, Phase } from '@/domain';
import {
  pickMultipleImages,
  uploadOrInlineEventImage,
  type PickedImage,
} from '../core/mobileImagePicker';
import { authSyncStore } from '../storage/authSyncStore';
import { triggerHaptic } from '../motion/haptics';
import { WaxSealButton } from './TarotPrimitives';
import {
  COLORS,
  FONTS,
  RADII,
  SPACING,
  TYPOGRAPHY,
} from '../theme/gothicTarot';

const MAX_EVENT_IMAGES = 3;

export interface ImageInsertModalProps {
  visible: boolean;
  phases: readonly Phase[];
  initialPhaseId?: string;
  onClose: () => void;
  onCommitEvent: (event: GameEvent) => void;
  testID?: string;
}

interface DraftPickedImage extends PickedImage {
  draftId: string;
}

function ImageInsertModalContent({
  phases,
  initialPhaseId,
  onClose,
  onCommitEvent,
  testID = 'image-insert-modal',
  requestCloseRef,
}: Omit<ImageInsertModalProps, 'visible'> & {
  requestCloseRef: React.MutableRefObject<() => void>;
}) {
  const insets = useSafeAreaInsets();
  const defaultPhaseId = useMemo(() => {
    if (initialPhaseId && phases.some((p) => p.id === initialPhaseId)) {
      return initialPhaseId;
    }
    return phases[phases.length - 1]?.id ?? '';
  }, [initialPhaseId, phases]);

  const [pickedImages, setPickedImages] = useState<DraftPickedImage[]>([]);
  const [caption, setCaption] = useState<string>('');
  const [targetPhaseId, setTargetPhaseId] = useState<string>(defaultPhaseId);
  const [picking, setPicking] = useState<boolean>(false);
  const [uploading, setUploading] = useState<boolean>(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState<boolean>(false);

  const mountedRef = useRef<boolean>(true);
  const submittingRef = useRef<boolean>(false);
  const pickingRef = useRef<boolean>(false);
  const opTokenRef = useRef<number>(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  const abortInFlight = useCallback(() => {
    const controller = abortControllerRef.current;
    abortControllerRef.current = null;
    if (controller) {
      controller.abort();
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      opTokenRef.current += 1;
      submittingRef.current = false;
      pickingRef.current = false;
      abortInFlight();
    };
  }, [abortInFlight]);

  const isBusy = picking || uploading;
  const isDirty = pickedImages.length > 0 || caption.trim().length > 0;
  const remainingSlots = Math.max(0, MAX_EVENT_IMAGES - pickedImages.length);

  const forceClose = useCallback(() => {
    opTokenRef.current += 1;
    mountedRef.current = false;
    submittingRef.current = false;
    pickingRef.current = false;
    abortInFlight();
    onClose();
  }, [abortInFlight, onClose]);

  const handleRequestClose = useCallback(() => {
    if (isBusy || submittingRef.current || pickingRef.current) {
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

  const handlePickImages = useCallback(async () => {
    if (
      pickingRef.current ||
      submittingRef.current ||
      remainingSlots <= 0
    ) {
      return;
    }
    pickingRef.current = true;
    const token = ++opTokenRef.current;
    setPicking(true);
    setErrorText(null);
    setShowDiscardConfirm(false);
    try {
      const selected = await pickMultipleImages(remainingSlots);
      if (!mountedRef.current || opTokenRef.current !== token) return;
      if (selected.length > 0) {
        triggerHaptic('light');
        const nextDrafts: DraftPickedImage[] = selected.map((item, idx) => ({
          ...item,
          draftId: `pick-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        }));
        setPickedImages((prev) =>
          [...prev, ...nextDrafts].slice(0, MAX_EVENT_IMAGES),
        );
      }
    } catch (err) {
      if (mountedRef.current && opTokenRef.current === token) {
        setErrorText(
          err instanceof Error && err.message
            ? err.message
            : '选择图片失败，请检查相册权限后重试。',
        );
      }
    } finally {
      pickingRef.current = false;
      if (mountedRef.current && opTokenRef.current === token) {
        setPicking(false);
      }
    }
  }, [remainingSlots]);

  const handleRemoveImage = useCallback((draftId: string) => {
    triggerHaptic('selection');
    setPickedImages((prev) => prev.filter((item) => item.draftId !== draftId));
    setErrorText(null);
  }, []);

  const handleCommit = useCallback(async () => {
    if (
      pickedImages.length === 0 ||
      submittingRef.current ||
      pickingRef.current ||
      uploading
    ) {
      return;
    }
    const resolvedPhaseId =
      targetPhaseId || phases[phases.length - 1]?.id || '';
    if (!resolvedPhaseId) {
      setErrorText('缺少可写入的目标阶段。');
      return;
    }

    submittingRef.current = true;
    const token = ++opTokenRef.current;
    abortInFlight();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setUploading(true);
    setShowDiscardConfirm(false);
    setErrorText(null);

    let committed = false;
    try {
      const authSnap = authSyncStore.getSnapshot();
      const cleanCaption = caption.trim();
      const attachments: EventImageAttachment[] = [];

      for (let i = 0; i < pickedImages.length; i += 1) {
        const picked = pickedImages[i]!;
        const uploaded = await uploadOrInlineEventImage(
          picked,
          {
            authenticated: authSnap.authenticated,
            sessionToken: authSnap.sessionToken,
            serverBaseUrl: authSnap.serverBaseUrl,
            cosMediaConfigured: authSnap.capabilities?.cosMediaConfigured,
            signal: controller.signal,
          },
          i === 0 && cleanCaption ? cleanCaption : undefined,
        );
        if (
          !mountedRef.current ||
          opTokenRef.current !== token ||
          controller.signal.aborted
        ) {
          return;
        }
        attachments.push(uploaded);
      }

      if (
        !mountedRef.current ||
        opTokenRef.current !== token ||
        controller.signal.aborted
      ) {
        return;
      }

      const event: GameEvent = {
        id: `ev-img-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        typeId: 'custom',
        phaseId: resolvedPhaseId,
        at: new Date().toISOString(),
        payload: {},
        text: cleanCaption || `插入了 ${attachments.length} 张图片`,
        images: attachments,
      };
      committed = true;
      triggerHaptic('success');
      onCommitEvent(event);
    } catch (err) {
      if (
        !mountedRef.current ||
        opTokenRef.current !== token ||
        controller.signal.aborted ||
        (err instanceof Error && err.name === 'AbortError')
      ) {
        return;
      }
      setErrorText(
        err instanceof Error && err.message
          ? err.message
          : '上传图片失败，请重试。',
      );
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      if (!committed) {
        submittingRef.current = false;
        if (mountedRef.current && opTokenRef.current === token) {
          setUploading(false);
        }
      }
    }
  }, [
    abortInFlight,
    caption,
    onCommitEvent,
    phases,
    pickedImages,
    targetPhaseId,
    uploading,
  ]);

  const bottomPad = Math.max(insets.bottom, SPACING.md);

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
        style={[styles.sheet, { paddingBottom: bottomPad }]}
      >
        <View style={styles.topDatumBar} />

        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <ImagePlus size={18} strokeWidth={1.7} color={COLORS.klein} />
            <Text style={styles.headerTitle}>插入图片记录</Text>
          </View>
          <Pressable
            testID="image-insert-close-btn"
            accessibilityRole="button"
            accessibilityLabel="关闭插入图片弹窗"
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
              {uploading
                ? '正在处理并写入图片附件…'
                : '正在等待系统相册选择…'}
            </Text>
            <Pressable
              testID="modal-busy-cancel-btn"
              accessibilityRole="button"
              accessibilityLabel="中止当前操作并关闭"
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
              已选择的图片或说明尚未提交，确定放弃并关闭？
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
          {/* Image Picker & Preview Strip */}
          <View style={styles.sectionHeaderRow}>
            <Text style={TYPOGRAPHY.overline}>图片附件（最多 3 张）</Text>
            <Text style={styles.countMeta}>
              {pickedImages.length} / {MAX_EVENT_IMAGES}
            </Text>
          </View>

          <View style={styles.pickerActionRow}>
            <WaxSealButton
              testID="image-insert-pick-btn"
              label={
                picking
                  ? '正在读取相册…'
                  : pickedImages.length === 0
                    ? '从相册选择图片'
                    : `继续添加（剩余 ${remainingSlots} 张）`
              }
              variant="gold"
              size="sm"
              disabled={isBusy || remainingSlots <= 0}
              icon={<ImagePlus size={15} strokeWidth={1.6} color={COLORS.ink} />}
              onPress={() => {
                void handlePickImages();
              }}
              style={styles.flexBtn}
            />
            {pickedImages.length > 0 ? (
              <Pressable
                testID="image-insert-clear-btn"
                accessibilityRole="button"
                accessibilityLabel="清空已选图片"
                disabled={isBusy}
                onPress={() => {
                  triggerHaptic('selection');
                  setPickedImages([]);
                }}
                style={({ pressed }) => [
                  styles.clearBtn,
                  pressed ? styles.pressed : null,
                ]}
              >
                <Trash2 size={15} strokeWidth={1.6} color={COLORS.crimson} />
                <Text style={styles.clearBtnText}>清空</Text>
              </Pressable>
            ) : null}
          </View>

          {pickedImages.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.thumbStrip}
            >
              {pickedImages.map((item, idx) => (
                <View
                  key={item.draftId}
                  testID={`image-insert-thumb-${idx}`}
                  style={styles.thumbCard}
                >
                  <Image
                    source={{ uri: item.dataUrl }}
                    resizeMode="cover"
                    style={styles.thumbImg}
                  />
                  <View style={styles.thumbIndexTag}>
                    <Text style={styles.thumbIndexText}>
                      {String(idx + 1).padStart(2, '0')}
                    </Text>
                  </View>
                  <Pressable
                    testID={`image-insert-remove-${idx}`}
                    accessibilityRole="button"
                    accessibilityLabel={`移除第 ${idx + 1} 张图片`}
                    disabled={isBusy}
                    hitSlop={8}
                    onPress={() => handleRemoveImage(item.draftId)}
                    style={({ pressed }) => [
                      styles.thumbRemoveBtn,
                      pressed ? styles.pressed : null,
                    ]}
                  >
                    <X size={13} strokeWidth={1.8} color="#FFFFFF" />
                  </Pressable>
                </View>
              ))}
            </ScrollView>
          ) : (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyBoxText}>
                可一次选择 1–3 张现场魔典、板子或笔记照片。已登录且开启云媒体时自动上传，离线时自动压缩内嵌保存。
              </Text>
            </View>
          )}

          {/* Optional Caption */}
          <View style={styles.fieldGroup}>
            <Text style={TYPOGRAPHY.overline}>图片说明（可选）</Text>
            <TextInput
              testID="image-insert-caption-input"
              value={caption}
              onChangeText={setCaption}
              editable={!isBusy}
              multiline
              placeholder="例如：第 1 夜结束后魔典全貌 / 关键票型记录…"
              placeholderTextColor={COLORS.inkMuted}
              maxLength={200}
              style={styles.captionInput}
            />
          </View>

          {/* Target Phase Selector */}
          <View style={styles.fieldGroup}>
            <Text style={TYPOGRAPHY.overline}>写入阶段</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.phaseChipRow}
            >
              {phases.map((phase) => {
                const active = phase.id === targetPhaseId;
                return (
                  <Pressable
                    key={phase.id}
                    testID={`image-insert-phase-${phase.id}`}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: active }}
                    disabled={isBusy}
                    onPress={() => {
                      triggerHaptic('selection');
                      setTargetPhaseId(phase.id);
                    }}
                    style={({ pressed }) => [
                      styles.phaseChip,
                      active ? styles.phaseChipActive : null,
                      pressed ? styles.pressed : null,
                    ]}
                  >
                    <Text
                      style={[
                        styles.phaseChipText,
                        active ? styles.phaseChipTextActive : null,
                      ]}
                    >
                      {phase.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          {errorText ? (
            <View testID="image-insert-error" style={styles.errorBox}>
              <Text style={styles.errorBoxText}>{errorText}</Text>
            </View>
          ) : null}
        </ScrollView>

        {/* Footer Commit Bar */}
        <View style={styles.footer}>
          <WaxSealButton
            testID="image-insert-commit-btn"
            label={
              uploading
                ? '正在写入时间线…'
                : pickedImages.length > 0
                  ? `写入时间线（${pickedImages.length} 张）`
                  : '写入时间线'
            }
            variant="klein"
            fullWidth
            disabled={pickedImages.length === 0 || isBusy}
            icon={
              uploading ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : undefined
            }
            onPress={() => {
              void handleCommit();
            }}
          />
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

/**
 * Constructivist Geometry modal for picking, previewing, uploading (or inlining),
 * and committing 1–3 image attachments to a match timeline phase.
 */
export function ImageInsertModal({
  visible,
  phases,
  initialPhaseId,
  onClose,
  onCommitEvent,
  testID = 'image-insert-modal',
}: ImageInsertModalProps) {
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
        <ImageInsertModalContent
          phases={phases}
          initialPhaseId={initialPhaseId}
          onClose={onClose}
          onCommitEvent={onCommitEvent}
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
    backgroundColor: COLORS.canvas,
    borderTopLeftRadius: RADII.sm,
    borderTopRightRadius: RADII.sm,
    borderWidth: 1.5,
    borderBottomWidth: 0,
    borderColor: COLORS.ink,
    maxHeight: '88%',
    overflow: 'hidden',
  },
  topDatumBar: {
    height: 3,
    backgroundColor: COLORS.klein,
  },
  header: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  headerTitle: {
    fontFamily: FONTS.display,
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.ink,
  },
  closeBtn: {
    width: 40,
    height: 40,
    borderRadius: RADII.sm,
    alignItems: 'center',
    justifyContent: 'center',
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
    minHeight: 32,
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
    fontWeight: '500',
    color: COLORS.ink,
  },
  discardActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: SPACING.sm,
  },
  discardKeepBtn: {
    minHeight: 32,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.ink,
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
    minHeight: 32,
    paddingHorizontal: SPACING.md,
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
  scroll: {
    flexGrow: 0,
  },
  scrollContent: {
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  countMeta: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.klein,
    fontVariant: ['tabular-nums'],
  },
  pickerActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  flexBtn: {
    flex: 1,
  },
  clearBtn: {
    minHeight: 40,
    paddingHorizontal: SPACING.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: 'rgba(200, 29, 43, 0.42)',
    backgroundColor: COLORS.crimsonTint,
  },
  clearBtnText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.crimson,
  },
  thumbStrip: {
    gap: SPACING.sm,
    paddingVertical: 2,
  },
  thumbCard: {
    width: 96,
    height: 96,
    borderRadius: RADII.sm,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    backgroundColor: COLORS.surface,
    overflow: 'hidden',
    position: 'relative',
  },
  thumbImg: {
    width: '100%',
    height: '100%',
  },
  thumbIndexTag: {
    position: 'absolute',
    left: 4,
    bottom: 4,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.ink,
  },
  thumbIndexText: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontWeight: '600',
    color: '#FFFFFF',
    fontVariant: ['tabular-nums'],
  },
  thumbRemoveBtn: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 24,
    height: 24,
    borderRadius: RADII.xs,
    backgroundColor: 'rgba(11, 12, 16, 0.86)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyBox: {
    padding: SPACING.md,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
  },
  emptyBoxText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 19,
    color: COLORS.inkSecondary,
  },
  fieldGroup: {
    gap: SPACING.xs,
  },
  captionInput: {
    minHeight: 72,
    maxHeight: 132,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.ink,
    color: COLORS.ink,
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 20,
    textAlignVertical: 'top',
  },
  phaseChipRow: {
    gap: SPACING.sm,
    paddingVertical: 2,
  },
  phaseChip: {
    minHeight: 34,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  phaseChipActive: {
    backgroundColor: COLORS.kleinTint,
    borderColor: COLORS.klein,
  },
  phaseChipText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.inkSecondary,
  },
  phaseChipTextActive: {
    color: COLORS.klein,
    fontWeight: '600',
  },
  errorBox: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.crimsonTint,
    borderWidth: 1,
    borderColor: COLORS.crimson,
  },
  errorBoxText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.crimson,
  },
  footer: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
  },
  pressed: {
    opacity: 0.78,
  },
});
