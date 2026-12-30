import { Platform } from 'react-native';

export type HapticKind = 'selection' | 'light' | 'medium' | 'success' | 'warning';

export function triggerHaptic(kind: HapticKind = 'selection'): void {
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
