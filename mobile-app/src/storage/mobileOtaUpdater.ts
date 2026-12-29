import {
  checkAndFetchOtaUpdate,
  reloadOtaUpdate,
} from './mobileOtaUpdater.web';

/**
 * Unified OTA hot-update contract for the mobile app.
 *
 * Platform resolution:
 * - iOS / Android (Metro): resolves `mobileOtaUpdater.native.ts` (native OTA updater).
 * - Web (Metro): resolves `mobileOtaUpdater.web.ts` (unsupported preview stub).
 * - Node / Vitest / TypeScript: resolves this entry and re-exports `mobileOtaUpdater.web.ts`.
 */
export interface OtaUpdateCheckResult {
  supported: boolean;
  available: boolean;
  downloaded: boolean;
  updateId?: string;
  message: string;
}

export { checkAndFetchOtaUpdate, reloadOtaUpdate };
