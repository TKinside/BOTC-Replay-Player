import type {
  Match,
  MatchSummary,
  SavedCustomScript,
} from '../core/sharedEngine';
import {
  MOBILE_DB_NAME,
  MOBILE_DB_SCHEMA_VERSION,
  createWebMobileDatabase,
  getMobileDatabase,
  mobileDatabase,
  type StorageLike,
} from './mobileDatabase.web';

/**
 * Unified local offline persistence contract for the mobile app.
 *
 * Platform resolution:
 * - iOS / Android (Metro): automatically resolves `mobileDatabase.native.ts` (`expo-sqlite`).
 * - Web (Metro): automatically resolves `mobileDatabase.web.ts` (`localStorage`).
 * - Node / Vitest / TypeScript: resolves this file and falls back to `mobileDatabase.web.ts`.
 */
export interface MobileDatabaseAdapter {
  listMatchSummaries(): Promise<MatchSummary[]>;
  getMatch(id: string): Promise<Match | null>;
  saveMatch(match: Match): Promise<MatchSummary>;
  saveMatchesBatch?(matches: readonly Match[]): Promise<MatchSummary[]>;
  deleteMatch(id: string): Promise<void>;
  deleteMatchesBatch?(ids: readonly string[]): Promise<void>;
  listCustomScripts(): Promise<SavedCustomScript[]>;
  saveCustomScript(script: SavedCustomScript): Promise<void>;
  saveCustomScriptsBatch?(scripts: readonly SavedCustomScript[]): Promise<void>;
  deleteCustomScript(id: string): Promise<void>;
  getPreference<T = unknown>(key: string): Promise<T | null>;
  setPreference<T = unknown>(key: string, value: T | null): Promise<void>;
}

export {
  MOBILE_DB_NAME,
  MOBILE_DB_SCHEMA_VERSION,
  createWebMobileDatabase,
  getMobileDatabase,
  mobileDatabase,
};

export type { StorageLike };
