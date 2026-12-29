import type { OtaUpdateCheckResult } from './mobileOtaUpdater';

export async function checkAndFetchOtaUpdate(): Promise<OtaUpdateCheckResult> {
  return {
    supported: false,
    available: false,
    downloaded: false,
    message: '网页预览模式不支持原生热更新，请在 Android 客户端内检查。',
  };
}

export async function reloadOtaUpdate(): Promise<void> {
  // No-op on web preview.
}
