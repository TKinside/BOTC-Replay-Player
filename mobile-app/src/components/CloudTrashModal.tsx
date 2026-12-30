import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react-native';
import { computeTrashRemainingDays } from '@/lib/syncContent';
import {
  emptyCloudTrash,
  fetchCloudTrash,
  purgeCloudTrashItem,
  restoreCloudTrashItem,
  type CloudTrashItem,
} from '../api/mobileApiClient';
import type { Match, SavedCustomScript } from '../core/sharedEngine';
import { triggerHaptic } from '../motion/haptics';
import { authSyncStore } from '../storage/authSyncStore';
import { mobileMatchStore } from '../storage/matchStore';
import { COLORS, FONTS, RADII, SPACING } from '../theme/gothicTarot';
import {
  GhostActionButton,
  GothicBadge,
  WaxSealButton,
} from './TarotPrimitives';

export interface CloudTrashModalProps {
  visible: boolean;
  serverBaseUrl: string;
  sessionToken: string;
  onClose: () => void;
  onRestored?: () => void;
}

function CloudTrashModalContent({
  serverBaseUrl,
  sessionToken,
  onClose,
  onRestored,
  requestCloseRef,
}: Omit<CloudTrashModalProps, 'visible'> & {
  requestCloseRef: React.MutableRefObject<() => void>;
}) {
  const insets = useSafeAreaInsets();
  const [items, setItems] = useState<CloudTrashItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [noticeText, setNoticeText] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [confirmEmpty, setConfirmEmpty] = useState<boolean>(false);
  const [confirmPurgeKey, setConfirmPurgeKey] = useState<string | null>(null);

  const mountedRef = useRef<boolean>(true);
  const abortRef = useRef<AbortController | null>(null);

  const loadTrash = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setErrorText(null);
    try {
      const res = await fetchCloudTrash(serverBaseUrl, sessionToken, {
        signal: controller.signal,
      });
      if (!mountedRef.current || controller.signal.aborted) return;
      const list = Array.isArray(res.items) ? res.items : [];
      setItems(list);
      authSyncStore.setTrashCount(list.length);
    } catch (err) {
      if (!mountedRef.current || controller.signal.aborted) return;
      setErrorText(
        err instanceof Error ? err.message : '加载云端回收站失败，请稍后重试',
      );
    } finally {
      if (mountedRef.current && abortRef.current === controller) {
        setLoading(false);
      }
    }
  }, [serverBaseUrl, sessionToken]);

  useEffect(() => {
    mountedRef.current = true;
    const controller = new AbortController();
    abortRef.current = controller;
    void fetchCloudTrash(serverBaseUrl, sessionToken, {
      signal: controller.signal,
    })
      .then((res) => {
        if (!mountedRef.current || controller.signal.aborted) return;
        const list = Array.isArray(res.items) ? res.items : [];
        setItems(list);
        authSyncStore.setTrashCount(list.length);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!mountedRef.current || controller.signal.aborted) return;
        setErrorText(
          err instanceof Error ? err.message : '加载云端回收站失败，请稍后重试',
        );
        setLoading(false);
      });
    return () => {
      mountedRef.current = false;
      controller.abort();
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    };
  }, [serverBaseUrl, sessionToken]);

  const handleRequestClose = useCallback(() => {
    if (busyKey !== null) {
      triggerHaptic('warning');
      return;
    }
    triggerHaptic('selection');
    onClose();
  }, [busyKey, onClose]);

  useEffect(() => {
    requestCloseRef.current = handleRequestClose;
  }, [handleRequestClose, requestCloseRef]);

  const handleRestore = async (item: CloudTrashItem) => {
    if (busyKey !== null) return;
    const key = `${item.kind}:${item.clientId}`;
    setBusyKey(key);
    setErrorText(null);
    setNoticeText(null);
    setConfirmPurgeKey(null);
    setConfirmEmpty(false);
    try {
      const res = await restoreCloudTrashItem(
        serverBaseUrl,
        sessionToken,
        item.kind,
        item.clientId,
      );
      if (!mountedRef.current) return;
      if (res.kind === 'matches' && res.item) {
        await mobileMatchStore.saveMatch(res.item as Match, {
          origin: 'remote',
        });
      } else if (res.kind === 'scripts' && res.item) {
        await mobileMatchStore.saveCustomScript(res.item as SavedCustomScript, {
          origin: 'remote',
        });
      }
      if (!mountedRef.current) return;
      setItems((prev) => {
        const next = prev.filter(
          (entry) =>
            !(entry.kind === item.kind && entry.clientId === item.clientId),
        );
        authSyncStore.setTrashCount(next.length);
        return next;
      });
      triggerHaptic('success');
      setNoticeText(`已恢复「${item.title}」到本地与云端。`);
      onRestored?.();
    } catch (err) {
      if (!mountedRef.current) return;
      triggerHaptic('warning');
      setErrorText(err instanceof Error ? err.message : '恢复项目失败');
    } finally {
      if (mountedRef.current) {
        setBusyKey(null);
      }
    }
  };

  const handlePurge = async (item: CloudTrashItem) => {
    if (busyKey !== null) return;
    const key = `${item.kind}:${item.clientId}`;
    setBusyKey(key);
    setErrorText(null);
    setNoticeText(null);
    setConfirmPurgeKey(null);
    try {
      await purgeCloudTrashItem(
        serverBaseUrl,
        sessionToken,
        item.kind,
        item.clientId,
      );
      if (!mountedRef.current) return;
      setItems((prev) => {
        const next = prev.filter(
          (entry) =>
            !(entry.kind === item.kind && entry.clientId === item.clientId),
        );
        authSyncStore.setTrashCount(next.length);
        return next;
      });
      triggerHaptic('success');
      setNoticeText(`已彻底删除「${item.title}」。`);
    } catch (err) {
      if (!mountedRef.current) return;
      triggerHaptic('warning');
      setErrorText(err instanceof Error ? err.message : '彻底删除失败');
    } finally {
      if (mountedRef.current) {
        setBusyKey(null);
      }
    }
  };

  const handleEmptyTrash = async () => {
    if (busyKey !== null) return;
    setBusyKey('empty');
    setErrorText(null);
    setNoticeText(null);
    setConfirmEmpty(false);
    try {
      const res = await emptyCloudTrash(serverBaseUrl, sessionToken);
      if (!mountedRef.current) return;
      setItems([]);
      authSyncStore.setTrashCount(0);
      triggerHaptic('success');
      setNoticeText(
        `已清空回收站（清除 ${res.deletedMatches} 局对局、${res.deletedScripts} 套剧本）。`,
      );
    } catch (err) {
      if (!mountedRef.current) return;
      triggerHaptic('warning');
      setErrorText(err instanceof Error ? err.message : '清空回收站失败');
    } finally {
      if (mountedRef.current) {
        setBusyKey(null);
      }
    }
  };

  const bottomPad = Math.max(insets.bottom, SPACING.lg);

  return (
    <View style={styles.backdrop}>
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={handleRequestClose}
      />
      <View
        testID="cloud-trash-modal"
        style={[
          styles.sheet,
          { paddingTop: Math.max(insets.top, SPACING.sm) },
        ]}
      >
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <Trash2 size={17} strokeWidth={1.6} color={COLORS.ink} />
            <Text style={styles.headerTitle}>云端回收站</Text>
            <Text style={styles.headerMeta}>30 天保留</Text>
          </View>
          <View style={styles.headerRight}>
            <Pressable
              testID="cloud-trash-refresh-btn"
              accessibilityRole="button"
              accessibilityLabel="刷新回收站"
              disabled={loading || busyKey !== null}
              onPress={() => {
                triggerHaptic('selection');
                void loadTrash();
              }}
              style={({ pressed }) => [
                styles.iconBtn,
                pressed ? styles.pressed : null,
              ]}
            >
              <RefreshCw size={16} strokeWidth={1.6} color={COLORS.inkSecondary} />
            </Pressable>
            <Pressable
              testID="cloud-trash-close-btn"
              accessibilityRole="button"
              accessibilityLabel="关闭回收站"
              onPress={handleRequestClose}
              style={({ pressed }) => [
                styles.iconBtn,
                pressed ? styles.pressed : null,
              ]}
            >
              <X size={18} strokeWidth={1.6} color={COLORS.ink} />
            </Pressable>
          </View>
        </View>

        {confirmEmpty ? (
          <View testID="trash-empty-confirm-bar" style={styles.confirmBar}>
            <Text style={styles.confirmBarText}>
              确定彻底清空回收站内全部 {items.length} 项记录？此操作不可撤销。
            </Text>
            <View style={styles.confirmActions}>
              <Pressable
                onPress={() => setConfirmEmpty(false)}
                style={styles.cancelSmallBtn}
              >
                <Text style={styles.cancelSmallText}>取消</Text>
              </Pressable>
              <Pressable
                testID="trash-empty-confirm-btn"
                onPress={() => void handleEmptyTrash()}
                style={styles.dangerSmallBtn}
              >
                <Text style={styles.dangerSmallText}>确认清空</Text>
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
          showsVerticalScrollIndicator={false}
        >
          {errorText ? (
            <View testID="cloud-trash-error" style={styles.errorBox}>
              <ShieldAlert size={16} strokeWidth={1.6} color={COLORS.crimson} />
              <Text style={styles.errorText}>{errorText}</Text>
            </View>
          ) : null}

          {noticeText ? (
            <View testID="cloud-trash-notice" style={styles.noticeBox}>
              <Text style={styles.noticeText}>{noticeText}</Text>
            </View>
          ) : null}

          {loading ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyText}>正在加载云端回收站…</Text>
            </View>
          ) : items.length === 0 ? (
            <View testID="cloud-trash-empty" style={styles.emptyBox}>
              <Text style={styles.emptyTitle}>回收站为空</Text>
              <Text style={styles.emptyText}>
                云端删除的对局与自定义剧本会在此保留 30 天，到期后自动清理。
              </Text>
            </View>
          ) : (
            <View style={styles.list}>
              {items.map((item) => {
                const key = `${item.kind}:${item.clientId}`;
                const remainingDays = computeTrashRemainingDays(item.expiresAt);
                const isItemBusy = busyKey === key;
                const confirmingPurge = confirmPurgeKey === key;
                return (
                  <View
                    key={key}
                    testID={`trash-item-${item.clientId}`}
                    style={styles.itemCard}
                  >
                    <View style={styles.itemHead}>
                      <GothicBadge
                        label={item.kind === 'matches' ? '对局' : '剧本'}
                        tone={item.kind === 'matches' ? 'klein' : 'ink'}
                        compact
                      />
                      <Text style={styles.itemTitle} numberOfLines={1}>
                        {item.title}
                      </Text>
                    </View>

                    <Text style={styles.itemMeta} numberOfLines={1}>
                      {[
                        item.subtitle,
                        item.kind === 'matches' &&
                        typeof item.playerCount === 'number'
                          ? `${item.playerCount} 人`
                          : null,
                        `剩余 ${remainingDays} 天`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>

                    {confirmingPurge ? (
                      <View style={styles.purgeConfirmRow}>
                        <Text style={styles.purgeConfirmText}>
                          彻底删除后无法找回？
                        </Text>
                        <View style={styles.confirmActions}>
                          <Pressable
                            onPress={() => setConfirmPurgeKey(null)}
                            style={styles.cancelSmallBtn}
                          >
                            <Text style={styles.cancelSmallText}>取消</Text>
                          </Pressable>
                          <Pressable
                            testID={`trash-purge-confirm-${item.clientId}`}
                            onPress={() => void handlePurge(item)}
                            style={styles.dangerSmallBtn}
                          >
                            <Text style={styles.dangerSmallText}>彻底删除</Text>
                          </Pressable>
                        </View>
                      </View>
                    ) : (
                      <View style={styles.itemActions}>
                        <WaxSealButton
                          testID={`trash-restore-${item.clientId}`}
                          label={isItemBusy ? '处理中…' : '恢复'}
                          variant="klein"
                          size="sm"
                          disabled={busyKey !== null}
                          icon={
                            <RotateCcw
                              size={14}
                              strokeWidth={1.6}
                              color="#FFFFFF"
                            />
                          }
                          onPress={() => void handleRestore(item)}
                          style={styles.restoreBtn}
                        />
                        <GhostActionButton
                          testID={`trash-purge-${item.clientId}`}
                          label="彻底删除"
                          tone="crimson"
                          size="sm"
                          disabled={busyKey !== null}
                          onPress={() => {
                            triggerHaptic('warning');
                            setConfirmPurgeKey(key);
                          }}
                        />
                      </View>
                    )}
                  </View>
                );
              })}

              <GhostActionButton
                testID="trash-empty-btn"
                label={busyKey === 'empty' ? '正在清空…' : '清空回收站'}
                tone="crimson"
                size="sm"
                fullWidth
                disabled={busyKey !== null}
                icon={
                  <Trash2 size={15} strokeWidth={1.6} color={COLORS.crimson} />
                }
                onPress={() => {
                  triggerHaptic('warning');
                  setConfirmEmpty(true);
                }}
              />
            </View>
          )}
        </ScrollView>
      </View>
    </View>
  );
}

export function CloudTrashModal({ visible, ...rest }: CloudTrashModalProps) {
  const requestCloseRef = useRef<() => void>(rest.onClose);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={() => requestCloseRef.current()}
    >
      {visible ? (
        <CloudTrashModalContent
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
    maxHeight: '86%',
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
    alignItems: 'center',
    gap: SPACING.sm,
  },
  headerTitle: {
    fontFamily: FONTS.display,
    fontSize: 17,
    fontWeight: '600',
    color: COLORS.ink,
  },
  headerMeta: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: COLORS.inkMuted,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  iconBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.sm,
  },
  pressed: {
    backgroundColor: COLORS.kleinTint,
  },
  confirmBar: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    backgroundColor: COLORS.crimsonTint,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.crimson,
    gap: SPACING.sm,
  },
  confirmBarText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.crimson,
  },
  confirmActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: SPACING.sm,
  },
  cancelSmallBtn: {
    paddingHorizontal: SPACING.md,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: COLORS.lineStrong,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surface,
  },
  cancelSmallText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.ink,
  },
  dangerSmallBtn: {
    paddingHorizontal: SPACING.md,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.sm,
    backgroundColor: COLORS.crimson,
  },
  dangerSmallText: {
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
  list: {
    gap: SPACING.md,
  },
  itemCard: {
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  itemHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  itemTitle: {
    flex: 1,
    fontFamily: FONTS.display,
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.ink,
  },
  itemMeta: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  itemActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  restoreBtn: {
    flex: 1,
  },
  purgeConfirmRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    paddingTop: SPACING.xs,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
  },
  purgeConfirmText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.crimson,
    fontWeight: '600',
  },
  emptyBox: {
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    padding: SPACING.xl,
    alignItems: 'center',
    gap: SPACING.xs,
  },
  emptyTitle: {
    fontFamily: FONTS.display,
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.ink,
  },
  emptyText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
    color: COLORS.inkSecondary,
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
    borderLeftWidth: 3,
    borderLeftColor: COLORS.klein,
    backgroundColor: COLORS.kleinTint,
    borderRadius: RADII.xs,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  noticeText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.ink,
  },
});
