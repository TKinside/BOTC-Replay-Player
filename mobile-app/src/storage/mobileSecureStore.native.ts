import * as SecureStore from 'expo-secure-store';
import type { MobileSecureStoreAdapter } from './mobileSecureStore';

const SAFE_NATIVE_KEY_RE = /[^a-zA-Z0-9._-]/g;

function normalizeNativeKey(key: string): string {
  const sanitized = key.replace(SAFE_NATIVE_KEY_RE, '_');
  return sanitized.length > 0 ? sanitized : 'botc_secret';
}

/**
 * Create a native iOS/Android `MobileSecureStoreAdapter` backed by `expo-secure-store`,
 * with safe in-memory `Map` fallback if the device keystore is temporarily unavailable.
 */
export function createNativeMobileSecureStore(): MobileSecureStoreAdapter {
  const memoryFallback = new Map<string, string>();

  return {
    async getSecret(key: string): Promise<string | null> {
      const safeKey = normalizeNativeKey(key);
      try {
        const value = await SecureStore.getItemAsync(safeKey);
        if (value !== null) {
          return value;
        }
      } catch {
        // Degrade gracefully to memory fallback when Keychain/Keystore throws.
      }
      return memoryFallback.get(safeKey) ?? null;
    },

    async setSecret(key: string, value: string): Promise<void> {
      const safeKey = normalizeNativeKey(key);
      try {
        await SecureStore.setItemAsync(safeKey, value);
        memoryFallback.delete(safeKey);
        return;
      } catch {
        // Degrade gracefully to memory fallback when Keychain/Keystore throws.
      }
      memoryFallback.set(safeKey, value);
    },

    async deleteSecret(key: string): Promise<void> {
      const safeKey = normalizeNativeKey(key);
      memoryFallback.delete(safeKey);
      try {
        await SecureStore.deleteItemAsync(safeKey);
      } catch {
        // Ignore native deletion errors so logout never stalls.
      }
    },
  };
}

let cachedSecureStore: MobileSecureStoreAdapter | null = null;

export function getMobileSecureStore(): MobileSecureStoreAdapter {
  if (!cachedSecureStore) {
    cachedSecureStore = createNativeMobileSecureStore();
  }
  return cachedSecureStore;
}

export const mobileSecureStore: MobileSecureStoreAdapter = getMobileSecureStore();

export function getSecret(key: string): Promise<string | null> {
  return mobileSecureStore.getSecret(key);
}

export function setSecret(key: string, value: string): Promise<void> {
  return mobileSecureStore.setSecret(key, value);
}

export function deleteSecret(key: string): Promise<void> {
  return mobileSecureStore.deleteSecret(key);
}
