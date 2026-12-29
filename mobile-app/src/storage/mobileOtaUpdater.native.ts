import type { OtaUpdateCheckResult } from './mobileOtaUpdater';

type ExpoUpdatesModule = typeof import('expo-updates');

function getUpdatesModule(): ExpoUpdatesModule | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-updates') as ExpoUpdatesModule;
  } catch {
    return null;
  }
}

function extractManifestId(manifest: unknown): string | undefined {
  if (typeof manifest !== 'object' || manifest === null) {
    return undefined;
  }
  const maybeId = (manifest as { id?: unknown }).id;
  return typeof maybeId === 'string' && maybeId.trim().length > 0
    ? maybeId
    : undefined;
}

export async function checkAndFetchOtaUpdate(): Promise<OtaUpdateCheckResult> {
  const updates = getUpdatesModule();
  if (!updates || !updates.isEnabled) {
    return {
      supported: false,
      available: false,
      downloaded: false,
      message: '当前构建未启用原生热更新通道，请使用正式发布客户端检查。',
    };
  }

  try {
    const checkResult = await updates.checkForUpdateAsync();
    if (!checkResult.isAvailable) {
      return {
        supported: true,
        available: false,
        downloaded: false,
        ...(updates.updateId ? { updateId: updates.updateId } : {}),
        message: '当前热更新资源已是最新版本。',
      };
    }

    const fetchResult = await updates.fetchUpdateAsync();
    const updateId =
      extractManifestId(fetchResult.manifest) ??
      extractManifestId(checkResult.manifest);

    if (fetchResult.isNew) {
      return {
        supported: true,
        available: true,
        downloaded: true,
        ...(updateId ? { updateId } : {}),
        message: '已下载最新热更新资源包，点击立即重启应用即可生效。',
      };
    }

    return {
      supported: true,
      available: true,
      downloaded: false,
      ...(updateId ? { updateId } : {}),
      message: '检测到更新记录但未获取到新资源包，请稍后重试。',
    };
  } catch (err) {
    const detail =
      err instanceof Error && err.message.trim().length > 0
        ? err.message.trim()
        : '更新服务暂不可用';
    return {
      supported: Boolean(updates.isEnabled),
      available: false,
      downloaded: false,
      message: `检查热更新失败：${detail}`,
    };
  }
}

export async function reloadOtaUpdate(): Promise<void> {
  try {
    const updates = getUpdatesModule();
    if (!updates || !updates.isEnabled) {
      return;
    }
    await updates.reloadAsync();
  } catch {
    // Prevent native reload errors from crashing the settings screen.
  }
}
