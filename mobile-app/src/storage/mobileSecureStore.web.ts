import type { MobileSecureStoreAdapter } from './mobileSecureStore';

export const MOBILE_SECRET_STORAGE_PREFIX = 'botc-folio-mobile-secret:v1:';

export interface SecretStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * Create an in-memory `MobileSecureStoreAdapter` backed by a `Map`.
 * Useful for unit tests and restricted browser environments where `localStorage` is unavailable.
 */
export function createMemorySecureStore(): MobileSecureStoreAdapter {
  const memory = new Map<string, string>();
  return {
    async getSecret(key: string): Promise<string | null> {
      return memory.get(key) ?? null;
    },
    async setSecret(key: string, value: string): Promise<void> {
      memory.set(key, value);
    },
    async deleteSecret(key: string): Promise<void> {
      memory.delete(key);
    },
  };
}

function resolveDefaultWebStorage(): SecretStorageLike | null {
  try {
    if (typeof window === 'undefined') {
      return null;
    }
    const candidate = window.localStorage as SecretStorageLike | undefined;
    if (
      candidate &&
      typeof candidate.getItem === 'function' &&
      typeof candidate.setItem === 'function' &&
      typeof candidate.removeItem === 'function'
    ) {
      const probeKey = `${MOBILE_SECRET_STORAGE_PREFIX}__probe__`;
      candidate.setItem(probeKey, '1');
      candidate.removeItem(probeKey);
      return candidate;
    }
  } catch {
    // Fall back to in-memory Map when localStorage is blocked or unavailable.
  }
  return null;
}

/**
 * Create a Web / Vitest `MobileSecureStoreAdapter` using an isolated `localStorage` prefix,
 * automatically degrading to an in-memory `Map` if `localStorage` throws or is absent.
 */
export function createWebMobileSecureStore(
  storage: SecretStorageLike | null = resolveDefaultWebStorage(),
): MobileSecureStoreAdapter {
  const memoryFallback = new Map<string, string>();

  const fullKey = (key: string): string => `${MOBILE_SECRET_STORAGE_PREFIX}${key}`;

  return {
    async getSecret(key: string): Promise<string | null> {
      if (storage) {
        try {
          const val = storage.getItem(fullKey(key));
          if (val !== null) return val;
        } catch {
          // Degrade gracefully to memory fallback.
        }
      }
      return memoryFallback.get(key) ?? null;
    },

    async setSecret(key: string, value: string): Promise<void> {
      if (storage) {
        try {
          storage.setItem(fullKey(key), value);
          memoryFallback.delete(key);
          return;
        } catch {
          // Degrade gracefully to memory fallback.
        }
      }
      memoryFallback.set(key, value);
    },

    async deleteSecret(key: string): Promise<void> {
      memoryFallback.delete(key);
      if (storage) {
        try {
          storage.removeItem(fullKey(key));
        } catch {
          // Ignore storage removal errors in restricted environments.
        }
      }
    },
  };
}

let cachedSecureStore: MobileSecureStoreAdapter | null = null;

export function getMobileSecureStore(): MobileSecureStoreAdapter {
  if (!cachedSecureStore) {
    cachedSecureStore = createWebMobileSecureStore();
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
