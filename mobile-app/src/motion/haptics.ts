import { Platform } from 'react-native';

export type HapticKind = 'selection' | 'light' | 'medium' | 'success' | 'warning';

let hapticsEnabledFlag = false;

/** Synchronously update the global haptic feedback gate (synced by `mobileSettingsStore`). */
export function setHapticsEnabled(enabled: boolean): void {
  hapticsEnabledFlag = Boolean(enabled);
}

/** Read the current synchronous haptic feedback gate state (defaults to `false`). */
export function isHapticsEnabled(): boolean {
  return hapticsEnabledFlag;
}

export function triggerHaptic(kind: HapticKind = 'selection'): void {
  if (!hapticsEnabledFlag) return;
  if (Platform.OS === 'web') return;
  void import('expo-haptics')
    .then((haptics) => {
      switch (kind) {
        case 'light':
          return haptics.impactAsync(haptics.ImpactFeedbackStyle.Light);
        case 'medium':
          return haptics.impactAsync(haptics.ImpactFeedbackStyle.Medium);
        case 'success':
          return haptics.notificationAsync(
            haptics.NotificationFeedbackType.Success,
          );
        case 'warning':
          return haptics.notificationAsync(
            haptics.NotificationFeedbackType.Warning,
          );
        case 'selection':
        default:
          return haptics.selectionAsync();
      }
    })
    .catch(() => {});
}
