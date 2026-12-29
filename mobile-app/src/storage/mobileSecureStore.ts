import {
  MOBILE_SECRET_STORAGE_PREFIX,
  createMemorySecureStore,
  createWebMobileSecureStore,
  deleteSecret,
  getMobileSecureStore,
  getSecret,
  mobileSecureStore,
  setSecret,
  type SecretStorageLike,
} from './mobileSecureStore.web';

/**
 * Unified secure credential storage contract for the mobile app.
 *
 * Platform resolution:
 * - iOS / Android (Metro): resolves `mobileSecureStore.native.ts` (`expo-secure-store`).
 * - Web (Metro): resolves `mobileSecureStore.web.ts` (`localStorage` + memory fallback).
 * - Node / Vitest / TypeScript: resolves this entry and re-exports `mobileSecureStore.web.ts`.
 */
export interface MobileSecureStoreAdapter {
  getSecret(key: string): Promise<string | null>;
  setSecret(key: string, value: string): Promise<void>;
  deleteSecret(key: string): Promise<void>;
}

export {
  MOBILE_SECRET_STORAGE_PREFIX,
  createMemorySecureStore,
  createWebMobileSecureStore,
  getMobileSecureStore,
  mobileSecureStore,
  getSecret,
  setSecret,
  deleteSecret,
};

export type { SecretStorageLike };
