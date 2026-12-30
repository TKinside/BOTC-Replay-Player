import type {
  AuthUser,
  ProfileVisibility,
  RegistrationMode,
  SiteMaintenanceState,
  UserGroupBadge,
} from '@/lib/accountContent';
import type {
  MyMatchVisibilityItem,
  PublicAuthorSummary,
  PublicMatchWinnerFilter,
  PublicMatchesFeedResponse,
  PublicPlazaTeaserResponse,
  PublicShareMeta,
  PublicStorytellersFeedResponse,
  ShareRecordSummary,
  ShareViewResponse,
  SocialItemKind,
  SocialItemVisibility,
  StorytellerDirectoryItem,
} from '@/lib/socialContent';
import type {
  CloudMatchEnvelope,
  CloudPreferencesPayload,
  CloudScriptEnvelope,
  CloudTrashItem,
  CloudUsageSummary,
  SyncBootstrapResponse as SharedSyncBootstrapResponse,
  SyncTrashKind,
} from '@/lib/syncContent';
import type { Match, SavedCustomScript } from '../core/sharedEngine';

export interface SyncBootstrapResponse extends SharedSyncBootstrapResponse {
  user?: AuthUser | null;
}

export const DEFAULT_PRODUCTION_SERVER_BASE_URL = 'https://botc-replayer.top';
export const MOBILE_CLIENT_HEADER_NAME = 'X-Botc-Client';
export const MOBILE_CLIENT_HEADER_VALUE = 'mobile-app';

const SAME_ORIGIN_WEB_HOSTS = new Set<string>([
  'botc-replayer.top',
  'botc-replay-player.vercel.app',
]);

export interface MobileApiRequestOptions {
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  timeoutMs?: number;
}

const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;
export const SYNC_BOOTSTRAP_TIMEOUT_MS = 45_000;
export const SYNC_REQUEST_TIMEOUT_MS = 25_000;

export interface MobileCapabilitiesResponse {
  available: boolean;
  auth: boolean;
  sync: boolean;
  social: boolean;
  liveBridge: boolean;
  media: boolean;
  registrationMode: RegistrationMode;
  cosBackupConfigured: boolean;
  cosMediaConfigured: boolean;
  maintenance: SiteMaintenanceState | null;
  authenticated?: boolean;
  user?: AuthUser | null;
}

export interface MobileAuthMeResponse {
  authenticated: boolean;
  user: AuthUser | null;
}

export interface LoginAccountInput {
  identifier: string;
  password: string;
}

export interface LoginAccountResponse {
  user: AuthUser;
  sessionToken?: string;
}

export interface RegisterAccountInput {
  handle: string;
  password: string;
  displayName?: string;
  inviteCode?: string;
  email?: string;
}

export interface RegisterAccountResponse {
  user: AuthUser;
  recoveryCodes: string[];
  sessionToken?: string;
}

export interface LogoutAccountResponse {
  authenticated: false;
}

export interface UpdateAuthProfileInput {
  displayName?: string;
  folioTitle?: string;
  bio?: string;
  email?: string | null;
  profileVisibility?: ProfileVisibility;
  showStatsOnProfile?: boolean;
}

export interface UpdateAuthProfileResponse {
  user: AuthUser;
}

export interface ChangeAuthPasswordInput {
  currentPassword: string;
  newPassword: string;
}

export interface RegenerateRecoveryCodesResponse {
  recoveryCodes: string[];
}

export type MediaAssetKind = 'avatar' | 'event_image';
export type MediaAssetStatus = 'pending' | 'confirmed' | 'deleted';

export interface MediaAssetRecord {
  id: string;
  userId: string;
  cosKey: string;
  kind: MediaAssetKind;
  mimeType: string;
  byteSize: number;
  status: MediaAssetStatus;
  createdAt: string;
  confirmedAt: string | null;
  deletedAt: string | null;
}

export interface PresignMediaUploadInput {
  kind: MediaAssetKind;
  contentType: string;
  byteSize: number;
}

export interface PresignMediaUploadResponse {
  assetId: string;
  cosKey: string;
  putUrl: string;
  publicUrl: string | null;
  contentType: string;
  expiresSec: number;
}

export interface ConfirmMediaUploadResponse {
  asset: MediaAssetRecord;
  publicUrl: string | null;
  usedMediaBytes: number;
  quotaMediaBytes: number;
  avatarUrl: string | null;
}

export interface DeleteUserAvatarResponse {
  ok: true;
  avatarUrl: null;
  usedMediaBytes: number;
  quotaMediaBytes: number;
}

export interface UploadMediaViaPresignInput {
  kind: MediaAssetKind;
  contentType: string;
  data: Blob | Uint8Array | ArrayBuffer;
  byteSize?: number;
}

export interface UpsertSyncPreferencesResponse {
  ok: true;
  version: number;
  serverUpdatedAt: string;
  deduped: boolean;
}

export interface FetchCloudTrashResponse {
  items: CloudTrashItem[];
  usage: CloudUsageSummary;
}

export interface RestoreCloudTrashItemResponse {
  ok: true;
  kind: SyncTrashKind;
  clientId: string;
  version: number;
  serverUpdatedAt: string;
  item: Match | SavedCustomScript;
  usage: CloudUsageSummary;
}

export interface PurgeCloudTrashItemResponse {
  ok: true;
  usage: CloudUsageSummary;
}

export interface EmptyCloudTrashResponse {
  ok: true;
  deletedMatches: number;
  deletedScripts: number;
  usage: CloudUsageSummary;
}

export interface MyMatchesVisibilityResponse {
  items: MyMatchVisibilityItem[];
}

export interface UpdateItemVisibilityResponse {
  ok: true;
  kind: SocialItemKind;
  clientId: string;
  visibility: SocialItemVisibility;
}

export interface ListShareLinksFilter {
  kind?: SocialItemKind;
  clientId?: string;
}

export interface ListShareLinksResponse {
  items: ShareRecordSummary[];
}

export interface CreateShareLinkInput {
  kind: SocialItemKind;
  clientId: string;
  title?: string | null;
  passcode?: string | null;
  defaultBlind?: boolean;
  allowImport?: boolean;
  expiresInDays?: number | null;
  match?: Match | null;
  script?: SavedCustomScript | null;
}

export interface UpdateShareLinkInput {
  passcode?: string | null;
  defaultBlind?: boolean;
  allowImport?: boolean;
  revoked?: boolean;
}

export interface ShareLinkMutationResponse {
  share: ShareRecordSummary;
}

export interface BookmarksListResponse {
  items: StorytellerDirectoryItem[];
}

export interface BookmarkMutationResponse {
  ok: true;
  handle: string;
  isBookmarked: boolean;
}

export interface UpsertCloudMatchResponse {
  ok: true;
  clientId: string;
  version: number;
  serverUpdatedAt: string;
  created: boolean;
  deduped: boolean;
  usage: CloudUsageSummary;
}

export interface DeleteCloudEntityResponse {
  ok: true;
  version: number;
  serverUpdatedAt: string;
  deleted: boolean;
  usage: CloudUsageSummary;
}

export interface UpsertCloudScriptResponse {
  ok: true;
  clientId: string;
  version: number;
  serverUpdatedAt: string;
  created: boolean;
  deduped: boolean;
  usage: CloudUsageSummary;
}

export interface PublicStorytellersQueryParams {
  q?: string;
  scriptName?: string;
  winner?: PublicMatchWinnerFilter;
  bookmarkedOnly?: boolean;
}

export interface PublicMatchesQueryParams {
  q?: string;
  scriptName?: string;
  winner?: PublicMatchWinnerFilter;
  handle?: string;
  date?: string;
  page?: number;
  pageSize?: number;
}

export interface PublicProfileMatchResponse {
  author: PublicAuthorSummary;
  match: Match;
}

export type MobileGlobalStatsTimeRange = 'all' | '30d' | '90d' | 'year';
export type MobileGlobalStatsPlayerBucket = 'all' | '5-6' | '7-9' | '10-12' | '13+';
export type MobileGlobalStatsScope = 'all' | 'official' | 'custom';
export type MobileGlobalStatsFaction =
  | 'all'
  | 'townsfolk'
  | 'outsider'
  | 'minion'
  | 'demon'
  | 'traveler';

export interface MobileGlobalStatsQuery {
  timeRange?: MobileGlobalStatsTimeRange;
  playerBucket?: MobileGlobalStatsPlayerBucket;
  scope?: MobileGlobalStatsScope;
  minMatches?: number;
  scriptKey?: string | null;
  faction?: MobileGlobalStatsFaction;
}

export interface GlobalStatsTeaserScriptItem {
  scriptKey: string;
  nameZh: string;
  nameEn: string;
  isOfficial: boolean;
  matches: number;
  goodRate: number | null;
  evilRate: number | null;
}

export interface GlobalStatsTeaserResponse {
  totalMatches: number;
  decidedMatches: number;
  storytellerCount: number;
  scriptCount: number;
  goodWins: number;
  evilWins: number;
  goodRate: number | null;
  evilRate: number | null;
  topScripts: GlobalStatsTeaserScriptItem[];
  generatedAt: string;
}

export interface GlobalStatsBucketItem {
  bucket: '5-6' | '7-9' | '10-12' | '13+';
  matches: number;
  goodWins: number;
  evilWins: number;
  goodRate: number | null;
}

export interface GlobalStatsTrendItem {
  month: string;
  matches: number;
  goodWins: number;
  evilWins: number;
  goodRate: number | null;
}

export interface GlobalStatsScriptItem {
  scriptKey: string;
  nameZh: string;
  nameEn: string;
  isOfficial: boolean;
  matches: number;
  storytellerCount: number;
  goodWins: number;
  evilWins: number;
  goodRate: number | null;
  avgPlayers: number;
  lowDiversity: boolean;
}

export interface GlobalStatsRoleItem {
  roleKey: string;
  nameZh: string;
  nameEn: string;
  faction: string;
  isOfficial: boolean;
  appearances: number;
  pickRate: number | null;
  storytellerCount: number;
  decidedGames: number;
  wins: number;
  winRate: number | null;
  survivedCount: number;
  survivalRate: number | null;
  lowDiversity: boolean;
}

export interface GlobalStatsContributorItem {
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  groupBadge: UserGroupBadge | null;
  eligibleMatches: number;
  goodRate: number | null;
}

export interface GlobalStatsResponse {
  cachedAt: string;
  cacheTtlSeconds: number;
  overview: {
    eligibleMatches: number;
    storytellerCount: number;
    goodWins: number;
    evilWins: number;
    goodRate: number | null;
    evilRate: number | null;
    avgPlayers: number;
    qualifiedScriptsCount: number;
    playerBuckets: GlobalStatsBucketItem[];
    monthlyTrend: GlobalStatsTrendItem[];
  };
  scripts: GlobalStatsScriptItem[];
  roles: GlobalStatsRoleItem[];
  contributors: GlobalStatsContributorItem[];
  availableScripts: Array<{
    scriptKey: string;
    nameZh: string;
    nameEn: string;
    isOfficial: boolean;
  }>;
}

export interface MyContributionMatchItem {
  clientId: string;
  title: string | null;
  scriptName: string;
  playedAt: string;
  playerCount: number;
  effectiveWinner: string;
  isEligible: boolean;
  includeInGlobalStats: boolean;
  visibility: string;
}

export interface MyStatsContributionResponse {
  statsOptIn: boolean;
  statsExcluded: boolean;
  totalCloudMatches: number;
  includedMatches: number;
  eligibleIncludedMatches: number;
  unincludedEligibleMatches: number;
  matches: MyContributionMatchItem[];
}

export type MobileAppPlatform = 'android' | 'ios';

export interface MobileAppReleaseInfo {
  id: string;
  platform: MobileAppPlatform;
  channel: string;
  versionName: string;
  versionCode: number;
  minSupportedCode: number;
  forceUpdate: boolean;
  releaseNotes: string;
  sha256: string;
  fileSize: number;
  downloadUrl: string;
  publishedAt: string | null;
}

export interface MobileAppLatestResponse {
  hasUpdate: boolean;
  forceUpdate: boolean;
  downloadUrl?: string;
  sha256?: string;
  fileSize?: number;
  releaseNotes?: string;
  latest: MobileAppReleaseInfo | null;
}

export interface PublicAnnouncementDocNode {
  type?: string;
  text?: string;
  content?: PublicAnnouncementDocNode[];
}

export interface PublicAnnouncementRecord {
  id: string;
  title: string;
  body: PublicAnnouncementDocNode | null;
  kind: 'changelog' | 'maintenance' | 'notice' | string;
  version: string | null;
  showBanner: boolean;
  pinned: boolean;
  status: string;
  startsAt: string | null;
  endsAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PublicAnnouncementsResponse {
  available: boolean;
  announcements: PublicAnnouncementRecord[];
}

export class MobileApiError extends Error {
  status: number;
  code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = 'MobileApiError';
    this.status = status;
    this.code = code;
  }
}

export interface MobileSyncConflictParams {
  message?: string;
  serverVersion: number;
  serverUpdatedAt: string;
  deletedAt: string | null;
  serverMatch?: Match;
  serverScript?: SavedCustomScript;
  serverPreferences?: CloudPreferencesPayload;
}

export class MobileSyncConflictError extends MobileApiError {
  serverVersion: number;
  serverUpdatedAt: string;
  deletedAt: string | null;
  serverMatch?: Match;
  serverScript?: SavedCustomScript;
  serverPreferences?: CloudPreferencesPayload;

  constructor(params: MobileSyncConflictParams) {
    super(409, params.message || '云端版本冲突', 'VERSION_CONFLICT');
    this.name = 'MobileSyncConflictError';
    this.serverVersion = params.serverVersion;
    this.serverUpdatedAt = params.serverUpdatedAt;
    this.deletedAt = params.deletedAt;
    this.serverMatch = params.serverMatch;
    this.serverScript = params.serverScript;
    this.serverPreferences = params.serverPreferences;
  }
}

/** Trim whitespace and strip trailing slashes from any server base URL. */
export function normalizeServerBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '');
}

function buildQueryString(
  entries: ReadonlyArray<readonly [string, string]>,
): string {
  return entries
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
}

function extractQueryParamFallback(search: string, targetKey: string): string | null {
  const raw = search.startsWith('?') ? search.slice(1) : search;
  if (!raw) return null;
  for (const part of raw.split('&')) {
    if (!part) continue;
    const eqIdx = part.indexOf('=');
    const k = eqIdx >= 0 ? part.slice(0, eqIdx) : part;
    const v = eqIdx >= 0 ? part.slice(eqIdx + 1) : '';
    try {
      if (decodeURIComponent(k) === targetKey) {
        return decodeURIComponent(v.replace(/\+/g, ' '));
      }
    } catch {
      if (k === targetKey) return v;
    }
  }
  return null;
}

/**
 * Resolve the default API server base URL:
 * - Web: prefers `?apiBase=` URL query parameter when provided;
 *   returns `''` (same-origin) on `botc-replayer.top` or `botc-replay-player.vercel.app`;
 *   otherwise defaults to `https://botc-replayer.top`.
 * - Native / non-web: defaults to `https://botc-replayer.top`.
 */
export function resolveDefaultServerBaseUrl(
  locationOverride?: { hostname?: string; search?: string } | null,
): string {
  const loc =
    locationOverride !== undefined
      ? locationOverride
      : typeof window !== 'undefined' && window.location
        ? { hostname: window.location.hostname, search: window.location.search }
        : null;

  if (loc) {
    if (typeof loc.search === 'string' && loc.search.length > 0) {
      let rawApiBase: string | null = null;
      try {
        const params = new URLSearchParams(loc.search);
        rawApiBase = params.get('apiBase');
      } catch {
        rawApiBase = extractQueryParamFallback(loc.search, 'apiBase');
      }
      if (rawApiBase !== null && rawApiBase.trim().length > 0) {
        return normalizeServerBaseUrl(rawApiBase);
      }
    }

    const host = (loc.hostname ?? '').trim().toLowerCase();
    if (SAME_ORIGIN_WEB_HOSTS.has(host)) {
      return '';
    }
  }

  const envApiBase =
    typeof process !== 'undefined' && process.env
      ? process.env.EXPO_PUBLIC_API_BASE_URL
      : undefined;
  if (typeof envApiBase === 'string' && envApiBase.trim().length > 0) {
    return normalizeServerBaseUrl(envApiBase);
  }

  return DEFAULT_PRODUCTION_SERVER_BASE_URL;
}

function buildApiUrl(baseUrl: string, path: string): string {
  const normalizedBase = normalizeServerBaseUrl(baseUrl);
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${normalizedBase}${normalizedPath}`;
}

function createAbortError(): Error {
  const err = new Error('Aborted');
  err.name = 'AbortError';
  return err;
}

async function readJsonSafe(
  res: Response,
  signal?: AbortSignal,
): Promise<unknown> {
  const ct = res.headers.get('content-type') ?? '';
  if (!ct.toLowerCase().includes('application/json')) return null;

  if (!signal) {
    try {
      return await res.json();
    } catch {
      return null;
    }
  }

  if (signal.aborted) {
    throw createAbortError();
  }

  let onAbort: (() => void) | null = null;
  const abortPromise = new Promise<never>((_resolve, reject) => {
    onAbort = () => {
      reject(createAbortError());
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });

  let abortedDuringParse = false;
  const jsonPromise = res.json().catch(() => {
    if (signal.aborted) {
      abortedDuringParse = true;
    }
    return null;
  });

  try {
    const parsed = await Promise.race([jsonPromise, abortPromise]);
    if (abortedDuringParse || signal.aborted) {
      throw createAbortError();
    }
    return parsed;
  } finally {
    if (onAbort) {
      signal.removeEventListener('abort', onAbort);
    }
  }
}

function extractErrorDetails(
  data: unknown,
  fallback: string,
): { message: string; code?: string } {
  if (typeof data === 'object' && data !== null) {
    const obj = data as { error?: unknown; code?: unknown };
    return {
      message:
        typeof obj.error === 'string' && obj.error.trim().length > 0
          ? obj.error
          : fallback,
      code:
        typeof obj.code === 'string' && obj.code.trim().length > 0
          ? obj.code
          : undefined,
    };
  }
  return { message: fallback };
}

interface InternalRequestParams {
  baseUrl: string;
  path: string;
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  token?: string | null;
  body?: unknown;
  options?: MobileApiRequestOptions;
}

async function mobileRequest<T>(params: InternalRequestParams): Promise<T> {
  const {
    baseUrl,
    path,
    method = 'GET',
    token,
    body,
    options,
  } = params;
  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    throw new Error('当前运行环境缺少 fetch 实现');
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
    [MOBILE_CLIENT_HEADER_NAME]: MOBILE_CLIENT_HEADER_VALUE,
  };
  if (token && token.trim().length > 0) {
    headers.Authorization = `Bearer ${token.trim()}`;
  }
  const serializedBody = body !== undefined ? JSON.stringify(body) : undefined;
  if (serializedBody !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const url = buildApiUrl(baseUrl, path);
  const timeoutMs =
    options?.timeoutMs !== undefined && options.timeoutMs > 0
      ? options.timeoutMs
      : DEFAULT_REQUEST_TIMEOUT_MS;
  const controller = new AbortController();
  let timedOut = false;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  const externalSignal = options?.signal;
  const handleExternalAbort = () => {
    try {
      controller.abort();
    } catch {
      // Ignore abort errors on already-settled controllers.
    }
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      handleExternalAbort();
    } else {
      externalSignal.addEventListener('abort', handleExternalAbort, {
        once: true,
      });
    }
  }

  timerId = setTimeout(() => {
    timedOut = true;
    try {
      controller.abort();
    } catch {
      // Ignore abort errors on already-settled controllers.
    }
  }, timeoutMs);

  let res: Response;
  let data: unknown;
  try {
    res = await fetchFn(url, {
      method,
      headers,
      ...(serializedBody !== undefined ? { body: serializedBody } : {}),
      signal: controller.signal,
    });
    data = await readJsonSafe(res, controller.signal);
  } catch (err) {
    if (timedOut && !externalSignal?.aborted) {
      throw new MobileApiError(
        408,
        '云端请求超时，请检查网络后重试',
        'REQUEST_TIMEOUT',
      );
    }
    throw err;
  } finally {
    if (timerId !== null) {
      clearTimeout(timerId);
    }
    if (externalSignal) {
      externalSignal.removeEventListener('abort', handleExternalAbort);
    }
  }

  if (res.status === 409 && typeof data === 'object' && data !== null) {
    const obj = data as {
      error?: string;
      serverVersion?: number;
      serverUpdatedAt?: string;
      deletedAt?: string | null;
      serverMatch?: Match;
      serverScript?: SavedCustomScript;
      serverPreferences?: CloudPreferencesPayload;
    };
    throw new MobileSyncConflictError({
      message: obj.error || '云端版本冲突',
      serverVersion: Number(obj.serverVersion) || 1,
      serverUpdatedAt:
        obj.serverUpdatedAt || obj.deletedAt || new Date().toISOString(),
      deletedAt: obj.deletedAt ?? null,
      serverMatch: obj.serverMatch,
      serverScript: obj.serverScript,
      serverPreferences: obj.serverPreferences,
    });
  }

  if (!res.ok) {
    const { message, code } = extractErrorDetails(data, `HTTP ${res.status}`);
    throw new MobileApiError(res.status, message, code);
  }

  return data as T;
}

type RawCloudMatchEnvelope = Omit<CloudMatchEnvelope, 'match'> & {
  scriptHash?: string | null;
  match: (Omit<Match, 'script'> & { script?: Match['script']; scriptHash?: string }) | null;
};

type RawCloudScriptEnvelope = Omit<CloudScriptEnvelope, 'script'> & {
  snapshotHash?: string | null;
  scriptHash?: string | null;
  script:
    | (Omit<SavedCustomScript, 'snapshot'> & {
        snapshot?: SavedCustomScript['snapshot'];
        snapshotHash?: string;
      })
    | null;
};

type RawSyncBootstrapResponse = Omit<SyncBootstrapResponse, 'matches' | 'scripts'> & {
  scriptSnapshots?: Record<string, Match['script']>;
  matches: RawCloudMatchEnvelope[];
  scripts: RawCloudScriptEnvelope[];
};

/**
 * Reconstruct inline `match.script` and `script.snapshot` from the deduplicated
 * `scriptSnapshots` map returned when `?dedupeScripts=1` is requested.
 */
export function hydrateDedupedBootstrap(
  raw: RawSyncBootstrapResponse,
): SyncBootstrapResponse {
  const snapshots =
    raw.scriptSnapshots && typeof raw.scriptSnapshots === 'object'
      ? raw.scriptSnapshots
      : null;

  const matches: CloudMatchEnvelope[] = (raw.matches ?? []).map((env) => {
    const rawMatch = env.match;
    if (!rawMatch) {
      return {
        clientId: env.clientId,
        version: env.version,
        serverUpdatedAt: env.serverUpdatedAt,
        deletedAt: env.deletedAt,
        match: null,
      };
    }

    let resolvedScript = rawMatch.script;
    if (!resolvedScript && snapshots) {
      const hash = env.scriptHash ?? rawMatch.scriptHash;
      if (hash && Object.prototype.hasOwnProperty.call(snapshots, hash)) {
        resolvedScript = snapshots[hash];
      }
    }

    if (!resolvedScript) {
      return {
        clientId: env.clientId,
        version: env.version,
        serverUpdatedAt: env.serverUpdatedAt,
        deletedAt: env.deletedAt,
        match: null,
      };
    }

    let hydratedMatch: Match;
    if ('scriptHash' in rawMatch) {
      const rest = { ...rawMatch };
      delete rest.scriptHash;
      hydratedMatch = { ...rest, script: resolvedScript } as Match;
    } else if (rawMatch.script === resolvedScript) {
      hydratedMatch = rawMatch as Match;
    } else {
      hydratedMatch = { ...rawMatch, script: resolvedScript } as Match;
    }

    return {
      clientId: env.clientId,
      version: env.version,
      serverUpdatedAt: env.serverUpdatedAt,
      deletedAt: env.deletedAt,
      match: hydratedMatch,
    };
  });

  const scripts: CloudScriptEnvelope[] = (raw.scripts ?? []).map((env) => {
    const rawScript = env.script;
    if (!rawScript) {
      return {
        clientId: env.clientId,
        version: env.version,
        serverUpdatedAt: env.serverUpdatedAt,
        deletedAt: env.deletedAt,
        script: null,
      };
    }

    let resolvedSnapshot = rawScript.snapshot;
    if (!resolvedSnapshot && snapshots) {
      const hash = env.snapshotHash ?? env.scriptHash ?? rawScript.snapshotHash;
      if (hash && Object.prototype.hasOwnProperty.call(snapshots, hash)) {
        resolvedSnapshot = snapshots[hash];
      }
    }

    if (!resolvedSnapshot) {
      return {
        clientId: env.clientId,
        version: env.version,
        serverUpdatedAt: env.serverUpdatedAt,
        deletedAt: env.deletedAt,
        script: null,
      };
    }

    let hydratedScript: SavedCustomScript;
    if ('snapshotHash' in rawScript) {
      const rest = { ...rawScript };
      delete rest.snapshotHash;
      hydratedScript = { ...rest, snapshot: resolvedSnapshot } as SavedCustomScript;
    } else if (rawScript.snapshot === resolvedSnapshot) {
      hydratedScript = rawScript as SavedCustomScript;
    } else {
      hydratedScript = { ...rawScript, snapshot: resolvedSnapshot } as SavedCustomScript;
    }

    return {
      clientId: env.clientId,
      version: env.version,
      serverUpdatedAt: env.serverUpdatedAt,
      deletedAt: env.deletedAt,
      script: hydratedScript,
    };
  });

  return {
    incremental: raw.incremental,
    hasCloudData: raw.hasCloudData,
    cursor: raw.cursor,
    serverTime: raw.serverTime,
    trashCount: raw.trashCount,
    usage: raw.usage,
    matches,
    scripts,
    preferences: raw.preferences,
    ...(raw.user !== undefined ? { user: raw.user } : {}),
  };
}

// ---------- Auth & Capabilities ----------

export function fetchCapabilities(
  baseUrl: string,
  token?: string | null,
  options?: MobileApiRequestOptions,
): Promise<MobileCapabilitiesResponse> {
  return mobileRequest<MobileCapabilitiesResponse>({
    baseUrl,
    path: '/api/capabilities',
    method: 'GET',
    token,
    options,
  });
}

export function fetchAuthMe(
  baseUrl: string,
  token: string,
  options?: MobileApiRequestOptions,
): Promise<MobileAuthMeResponse> {
  return mobileRequest<MobileAuthMeResponse>({
    baseUrl,
    path: '/api/auth/me',
    method: 'GET',
    token,
    options,
  });
}

export function loginAccount(
  baseUrl: string,
  input: LoginAccountInput,
  options?: MobileApiRequestOptions,
): Promise<LoginAccountResponse> {
  return mobileRequest<LoginAccountResponse>({
    baseUrl,
    path: '/api/auth/login',
    method: 'POST',
    body: {
      identifier: input.identifier,
      password: input.password,
    },
    options,
  });
}

export function registerAccount(
  baseUrl: string,
  input: RegisterAccountInput,
  options?: MobileApiRequestOptions,
): Promise<RegisterAccountResponse> {
  const payload: Record<string, string> = {
    handle: input.handle,
    password: input.password,
  };
  if (input.displayName !== undefined && input.displayName.trim().length > 0) {
    payload.displayName = input.displayName.trim();
  }
  if (input.inviteCode !== undefined && input.inviteCode.trim().length > 0) {
    payload.inviteCode = input.inviteCode.trim();
  }
  if (input.email !== undefined && input.email.trim().length > 0) {
    payload.email = input.email.trim();
  }

  return mobileRequest<RegisterAccountResponse>({
    baseUrl,
    path: '/api/auth/register',
    method: 'POST',
    body: payload,
    options,
  });
}

export function logoutAccount(
  baseUrl: string,
  token: string,
  options?: MobileApiRequestOptions,
): Promise<LogoutAccountResponse> {
  return mobileRequest<LogoutAccountResponse>({
    baseUrl,
    path: '/api/auth/logout',
    method: 'POST',
    token,
    options,
  });
}

export function updateAuthProfile(
  baseUrl: string,
  token: string,
  patch: UpdateAuthProfileInput,
  options?: MobileApiRequestOptions,
): Promise<UpdateAuthProfileResponse> {
  return mobileRequest<UpdateAuthProfileResponse>({
    baseUrl,
    path: '/api/auth/me',
    method: 'PATCH',
    token,
    body: patch,
    options,
  });
}

export function changeAuthPassword(
  baseUrl: string,
  token: string,
  input: ChangeAuthPasswordInput,
  options?: MobileApiRequestOptions,
): Promise<{ ok: true }> {
  return mobileRequest<{ ok: true }>({
    baseUrl,
    path: '/api/auth/change-password',
    method: 'POST',
    token,
    body: {
      currentPassword: input.currentPassword,
      newPassword: input.newPassword,
    },
    options,
  });
}

export function regenerateRecoveryCodes(
  baseUrl: string,
  token: string,
  currentPassword: string,
  options?: MobileApiRequestOptions,
): Promise<RegenerateRecoveryCodesResponse> {
  return mobileRequest<RegenerateRecoveryCodesResponse>({
    baseUrl,
    path: '/api/auth/regenerate-recovery-codes',
    method: 'POST',
    token,
    body: { currentPassword },
    options,
  });
}

// ---------- Media Upload (Tencent COS Presign) ----------

export function presignMediaUpload(
  baseUrl: string,
  token: string,
  input: PresignMediaUploadInput,
  options?: MobileApiRequestOptions,
): Promise<PresignMediaUploadResponse> {
  return mobileRequest<PresignMediaUploadResponse>({
    baseUrl,
    path: '/api/media/presign',
    method: 'POST',
    token,
    body: {
      kind: input.kind,
      contentType: input.contentType,
      byteSize: Math.floor(input.byteSize),
    },
    options,
  });
}

export function confirmMediaUpload(
  baseUrl: string,
  token: string,
  assetId: string,
  options?: MobileApiRequestOptions,
): Promise<ConfirmMediaUploadResponse> {
  return mobileRequest<ConfirmMediaUploadResponse>({
    baseUrl,
    path: `/api/media/${encodeURIComponent(assetId.trim())}/confirm`,
    method: 'POST',
    token,
    options,
  });
}

export function deleteUserAvatar(
  baseUrl: string,
  token: string,
  options?: MobileApiRequestOptions,
): Promise<DeleteUserAvatarResponse> {
  return mobileRequest<DeleteUserAvatarResponse>({
    baseUrl,
    path: '/api/media/avatar',
    method: 'DELETE',
    token,
    options,
  });
}

function resolveBinaryByteSize(
  data: Blob | Uint8Array | ArrayBuffer,
  override?: number,
): number {
  if (
    typeof override === 'number' &&
    Number.isInteger(override) &&
    override > 0
  ) {
    return override;
  }
  if (data instanceof Uint8Array) return data.byteLength;
  if (data instanceof ArrayBuffer) return data.byteLength;
  if (typeof Blob !== 'undefined' && data instanceof Blob) return data.size;
  return 0;
}

function normalizePutBody(
  data: Blob | Uint8Array | ArrayBuffer,
): Blob | ArrayBuffer {
  if (typeof Blob !== 'undefined' && data instanceof Blob) {
    return data;
  }
  if (data instanceof ArrayBuffer) {
    return data;
  }
  if (data instanceof Uint8Array) {
    // Avoid passing raw Uint8Array views directly to RN Android whatwg-fetch,
    // which can drop or corrupt binary bytes when slicing a pooled buffer.
    const { buffer, byteOffset, byteLength } = data;
    if (typeof ArrayBuffer !== 'undefined' && buffer instanceof ArrayBuffer) {
      return buffer.slice(byteOffset, byteOffset + byteLength);
    }
    const copy = new Uint8Array(byteLength);
    copy.set(data);
    return copy.buffer;
  }
  return data;
}

export async function uploadMediaViaPresign(
  baseUrl: string,
  token: string,
  input: UploadMediaViaPresignInput,
  options?: MobileApiRequestOptions,
): Promise<ConfirmMediaUploadResponse> {
  const byteSize = resolveBinaryByteSize(input.data, input.byteSize);
  const presigned = await presignMediaUpload(
    baseUrl,
    token,
    {
      kind: input.kind,
      contentType: input.contentType,
      byteSize,
    },
    options,
  );

  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    throw new Error('当前运行环境缺少 fetch 实现');
  }

  const timeoutMs =
    options?.timeoutMs !== undefined && options.timeoutMs > 0
      ? options.timeoutMs
      : SYNC_REQUEST_TIMEOUT_MS;
  const controller = new AbortController();
  let timedOut = false;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  const externalSignal = options?.signal;
  const handleExternalAbort = () => {
    try {
      controller.abort();
    } catch {
      // Ignore abort errors on already-settled controllers.
    }
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      handleExternalAbort();
    } else {
      externalSignal.addEventListener('abort', handleExternalAbort, {
        once: true,
      });
    }
  }

  timerId = setTimeout(() => {
    timedOut = true;
    try {
      controller.abort();
    } catch {
      // Ignore abort errors on already-settled controllers.
    }
  }, timeoutMs);

  try {
    const putRes = await fetchFn(presigned.putUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': presigned.contentType || input.contentType,
      },
      body: normalizePutBody(input.data) as unknown as BodyInit,
      signal: controller.signal,
    });
    if (!putRes.ok) {
      throw new MobileApiError(
        putRes.status,
        `上传图片到云端存储失败（HTTP ${putRes.status}）`,
      );
    }
  } catch (err) {
    if (timedOut && !externalSignal?.aborted) {
      throw new MobileApiError(
        408,
        '图片上传超时，请检查网络后重试',
        'REQUEST_TIMEOUT',
      );
    }
    throw err;
  } finally {
    if (timerId !== null) {
      clearTimeout(timerId);
    }
    if (externalSignal) {
      externalSignal.removeEventListener('abort', handleExternalAbort);
    }
  }

  return confirmMediaUpload(baseUrl, token, presigned.assetId, options);
}

// ---------- Cloud Sync ----------

export async function fetchSyncBootstrap(
  baseUrl: string,
  token: string,
  since?: string | null,
  options?: MobileApiRequestOptions,
): Promise<SyncBootstrapResponse> {
  const entries: Array<readonly [string, string]> = [];
  const isIncremental = Boolean(since && since.trim().length > 0);
  if (isIncremental && since) {
    entries.push(['since', since.trim()]);
  }
  entries.push(['dedupeScripts', '1']);
  const defaultTimeoutMs = isIncremental
    ? SYNC_REQUEST_TIMEOUT_MS
    : SYNC_BOOTSTRAP_TIMEOUT_MS;
  const raw = await mobileRequest<RawSyncBootstrapResponse>({
    baseUrl,
    path: `/api/sync/bootstrap?${buildQueryString(entries)}`,
    method: 'GET',
    token,
    options: {
      ...options,
      timeoutMs: options?.timeoutMs ?? defaultTimeoutMs,
    },
  });
  return hydrateDedupedBootstrap(raw);
}

export function upsertCloudMatch(
  baseUrl: string,
  token: string,
  match: Match,
  baseVersion: number | null,
  force = false,
  options?: MobileApiRequestOptions,
): Promise<UpsertCloudMatchResponse> {
  return mobileRequest<UpsertCloudMatchResponse>({
    baseUrl,
    path: `/api/sync/matches/${encodeURIComponent(match.id)}`,
    method: 'PUT',
    token,
    body: {
      match,
      baseVersion,
      force,
      snapshotReason: 'auto',
    },
    options: {
      ...options,
      timeoutMs: options?.timeoutMs ?? SYNC_REQUEST_TIMEOUT_MS,
    },
  });
}

export function deleteCloudMatch(
  baseUrl: string,
  token: string,
  clientId: string,
  options?: MobileApiRequestOptions,
): Promise<DeleteCloudEntityResponse> {
  return mobileRequest<DeleteCloudEntityResponse>({
    baseUrl,
    path: `/api/sync/matches/${encodeURIComponent(clientId)}`,
    method: 'DELETE',
    token,
    options: {
      ...options,
      timeoutMs: options?.timeoutMs ?? SYNC_REQUEST_TIMEOUT_MS,
    },
  });
}

export function upsertCloudScript(
  baseUrl: string,
  token: string,
  script: SavedCustomScript,
  baseVersion: number | null,
  force = false,
  options?: MobileApiRequestOptions,
): Promise<UpsertCloudScriptResponse> {
  return mobileRequest<UpsertCloudScriptResponse>({
    baseUrl,
    path: `/api/sync/scripts/${encodeURIComponent(script.id)}`,
    method: 'PUT',
    token,
    body: {
      script,
      baseVersion,
      force,
    },
    options: {
      ...options,
      timeoutMs: options?.timeoutMs ?? SYNC_REQUEST_TIMEOUT_MS,
    },
  });
}

export function deleteCloudScript(
  baseUrl: string,
  token: string,
  clientId: string,
  options?: MobileApiRequestOptions,
): Promise<DeleteCloudEntityResponse> {
  return mobileRequest<DeleteCloudEntityResponse>({
    baseUrl,
    path: `/api/sync/scripts/${encodeURIComponent(clientId)}`,
    method: 'DELETE',
    token,
    options: {
      ...options,
      timeoutMs: options?.timeoutMs ?? SYNC_REQUEST_TIMEOUT_MS,
    },
  });
}

export function upsertSyncPreferences(
  baseUrl: string,
  token: string,
  preferences: CloudPreferencesPayload,
  baseVersion: number | null = null,
  force = false,
  options?: MobileApiRequestOptions,
): Promise<UpsertSyncPreferencesResponse> {
  return mobileRequest<UpsertSyncPreferencesResponse>({
    baseUrl,
    path: '/api/sync/preferences',
    method: 'PUT',
    token,
    body: {
      preferences,
      baseVersion,
      force,
    },
    options: {
      ...options,
      timeoutMs: options?.timeoutMs ?? SYNC_REQUEST_TIMEOUT_MS,
    },
  });
}

export function fetchCloudTrash(
  baseUrl: string,
  token: string,
  options?: MobileApiRequestOptions,
): Promise<FetchCloudTrashResponse> {
  return mobileRequest<FetchCloudTrashResponse>({
    baseUrl,
    path: '/api/sync/trash',
    method: 'GET',
    token,
    options,
  });
}

export function restoreCloudTrashItem(
  baseUrl: string,
  token: string,
  kind: SyncTrashKind,
  clientId: string,
  options?: MobileApiRequestOptions,
): Promise<RestoreCloudTrashItemResponse> {
  return mobileRequest<RestoreCloudTrashItemResponse>({
    baseUrl,
    path: `/api/sync/trash/${encodeURIComponent(kind)}/${encodeURIComponent(clientId)}/restore`,
    method: 'POST',
    token,
    options,
  });
}

export function purgeCloudTrashItem(
  baseUrl: string,
  token: string,
  kind: SyncTrashKind,
  clientId: string,
  options?: MobileApiRequestOptions,
): Promise<PurgeCloudTrashItemResponse> {
  return mobileRequest<PurgeCloudTrashItemResponse>({
    baseUrl,
    path: `/api/sync/trash/${encodeURIComponent(kind)}/${encodeURIComponent(clientId)}`,
    method: 'DELETE',
    token,
    options,
  });
}

export function emptyCloudTrash(
  baseUrl: string,
  token: string,
  options?: MobileApiRequestOptions,
): Promise<EmptyCloudTrashResponse> {
  return mobileRequest<EmptyCloudTrashResponse>({
    baseUrl,
    path: '/api/sync/trash',
    method: 'DELETE',
    token,
    options,
  });
}

// ---------- Public Plaza & Profiles ----------

export function fetchPublicTeaser(
  baseUrl: string,
  options?: MobileApiRequestOptions,
): Promise<PublicPlazaTeaserResponse> {
  return mobileRequest<PublicPlazaTeaserResponse>({
    baseUrl,
    path: '/api/social/public-teaser',
    method: 'GET',
    options,
  });
}

export function fetchPublicStorytellers(
  baseUrl: string,
  token: string,
  qOrParams?: string | PublicStorytellersQueryParams,
  options?: MobileApiRequestOptions,
): Promise<PublicStorytellersFeedResponse> {
  const entries: Array<readonly [string, string]> = [];
  if (typeof qOrParams === 'string') {
    if (qOrParams.trim()) entries.push(['q', qOrParams.trim()]);
  } else if (qOrParams) {
    if (qOrParams.q?.trim()) entries.push(['q', qOrParams.q.trim()]);
    if (qOrParams.scriptName) entries.push(['scriptName', qOrParams.scriptName]);
    if (qOrParams.winner && qOrParams.winner !== 'all') {
      entries.push(['winner', qOrParams.winner]);
    }
    if (qOrParams.bookmarkedOnly) entries.push(['bookmarkedOnly', '1']);
  }
  const query = buildQueryString(entries);
  return mobileRequest<PublicStorytellersFeedResponse>({
    baseUrl,
    path: `/api/social/public-storytellers${query ? `?${query}` : ''}`,
    method: 'GET',
    token,
    options,
  });
}

export function fetchPublicMatches(
  baseUrl: string,
  token: string,
  params?: PublicMatchesQueryParams,
  options?: MobileApiRequestOptions,
): Promise<PublicMatchesFeedResponse> {
  const entries: Array<readonly [string, string]> = [];
  if (params) {
    if (params.q?.trim()) entries.push(['q', params.q.trim()]);
    if (params.scriptName) entries.push(['scriptName', params.scriptName]);
    if (params.winner && params.winner !== 'all') {
      entries.push(['winner', params.winner]);
    }
    const cleanHandle = params.handle
      ?.trim()
      .replace(/^@+/, '')
      .trim()
      .toLowerCase();
    if (cleanHandle) entries.push(['handle', cleanHandle]);
    const cleanDate = params.date?.trim();
    if (cleanDate && /^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      entries.push(['date', cleanDate]);
    }
    if (params.page && params.page > 1) entries.push(['page', String(params.page)]);
    if (params.pageSize) entries.push(['pageSize', String(params.pageSize)]);
  }
  const query = buildQueryString(entries);
  return mobileRequest<PublicMatchesFeedResponse>({
    baseUrl,
    path: `/api/social/public-matches${query ? `?${query}` : ''}`,
    method: 'GET',
    token,
    options,
  });
}

export function fetchPublicProfileMatch(
  baseUrl: string,
  handle: string,
  clientId: string,
  token?: string | null,
  options?: MobileApiRequestOptions,
): Promise<PublicProfileMatchResponse> {
  const normalizedHandle = handle.trim().replace(/^@+/, '').toLowerCase();
  return mobileRequest<PublicProfileMatchResponse>({
    baseUrl,
    path: `/api/profiles/${encodeURIComponent(normalizedHandle)}/matches/${encodeURIComponent(clientId)}`,
    method: 'GET',
    token,
    options,
  });
}

export function fetchMyMatchesVisibility(
  baseUrl: string,
  token: string,
  options?: MobileApiRequestOptions,
): Promise<MyMatchesVisibilityResponse> {
  return mobileRequest<MyMatchesVisibilityResponse>({
    baseUrl,
    path: '/api/social/my-matches',
    method: 'GET',
    token,
    options,
  });
}

export function updateItemVisibility(
  baseUrl: string,
  token: string,
  kind: SocialItemKind,
  clientId: string,
  visibility: SocialItemVisibility,
  options?: MobileApiRequestOptions,
): Promise<UpdateItemVisibilityResponse> {
  return mobileRequest<UpdateItemVisibilityResponse>({
    baseUrl,
    path: `/api/social/visibility/${encodeURIComponent(kind)}/${encodeURIComponent(clientId)}`,
    method: 'PATCH',
    token,
    body: { visibility },
    options,
  });
}

export function listBookmarks(
  baseUrl: string,
  token: string,
  options?: MobileApiRequestOptions,
): Promise<BookmarksListResponse> {
  return mobileRequest<BookmarksListResponse>({
    baseUrl,
    path: '/api/bookmarks',
    method: 'GET',
    token,
    options,
  });
}

export function addBookmark(
  baseUrl: string,
  token: string,
  handle: string,
  options?: MobileApiRequestOptions,
): Promise<BookmarkMutationResponse> {
  const normalizedHandle = handle.trim().replace(/^@+/, '').toLowerCase();
  return mobileRequest<BookmarkMutationResponse>({
    baseUrl,
    path: `/api/bookmarks/${encodeURIComponent(normalizedHandle)}`,
    method: 'POST',
    token,
    options,
  });
}

export function removeBookmark(
  baseUrl: string,
  token: string,
  handle: string,
  options?: MobileApiRequestOptions,
): Promise<BookmarkMutationResponse> {
  const normalizedHandle = handle.trim().replace(/^@+/, '').toLowerCase();
  return mobileRequest<BookmarkMutationResponse>({
    baseUrl,
    path: `/api/bookmarks/${encodeURIComponent(normalizedHandle)}`,
    method: 'DELETE',
    token,
    options,
  });
}

// ---------- Shared Links ----------

export function listShareLinks(
  baseUrl: string,
  token: string,
  filter?: ListShareLinksFilter,
  options?: MobileApiRequestOptions,
): Promise<ListShareLinksResponse> {
  const entries: Array<readonly [string, string]> = [];
  if (filter?.kind) entries.push(['kind', filter.kind]);
  if (filter?.clientId?.trim()) entries.push(['clientId', filter.clientId.trim()]);
  const query = buildQueryString(entries);
  return mobileRequest<ListShareLinksResponse>({
    baseUrl,
    path: `/api/shares${query ? `?${query}` : ''}`,
    method: 'GET',
    token,
    options,
  });
}

export function createShareLink(
  baseUrl: string,
  token: string,
  input: CreateShareLinkInput,
  options?: MobileApiRequestOptions,
): Promise<ShareLinkMutationResponse> {
  return mobileRequest<ShareLinkMutationResponse>({
    baseUrl,
    path: '/api/shares',
    method: 'POST',
    token,
    body: input,
    options: {
      ...options,
      timeoutMs: options?.timeoutMs ?? SYNC_REQUEST_TIMEOUT_MS,
    },
  });
}

export function updateShareLink(
  baseUrl: string,
  token: string,
  slug: string,
  patch: UpdateShareLinkInput,
  options?: MobileApiRequestOptions,
): Promise<ShareLinkMutationResponse> {
  const cleanSlug = slug.trim();
  return mobileRequest<ShareLinkMutationResponse>({
    baseUrl,
    path: `/api/shares/${encodeURIComponent(cleanSlug)}`,
    method: 'PATCH',
    token,
    body: patch,
    options,
  });
}

export function deleteShareLink(
  baseUrl: string,
  token: string,
  slug: string,
  options?: MobileApiRequestOptions,
): Promise<{ ok: true }> {
  const cleanSlug = slug.trim();
  return mobileRequest<{ ok: true }>({
    baseUrl,
    path: `/api/shares/${encodeURIComponent(cleanSlug)}`,
    method: 'DELETE',
    token,
    options,
  });
}

export function fetchSharedLink(
  baseUrl: string,
  slug: string,
  token?: string | null,
  options?: MobileApiRequestOptions,
): Promise<ShareViewResponse> {
  const cleanSlug = slug.trim();
  return mobileRequest<ShareViewResponse>({
    baseUrl,
    path: `/api/s/${encodeURIComponent(cleanSlug)}`,
    method: 'GET',
    token,
    options,
  });
}

export function verifySharedLinkPasscode(
  baseUrl: string,
  slug: string,
  passcode: string,
  options?: MobileApiRequestOptions,
): Promise<ShareViewResponse> {
  const cleanSlug = slug.trim();
  return mobileRequest<ShareViewResponse>({
    baseUrl,
    path: `/api/s/${encodeURIComponent(cleanSlug)}/verify`,
    method: 'POST',
    body: { passcode },
    options,
  });
}

// ---------- Global Statistics ----------

export function fetchGlobalStatsTeaser(
  baseUrl: string,
  options?: MobileApiRequestOptions,
): Promise<GlobalStatsTeaserResponse> {
  return mobileRequest<GlobalStatsTeaserResponse>({
    baseUrl,
    path: '/api/stats/global/teaser',
    method: 'GET',
    options,
  });
}

export function fetchGlobalStats(
  baseUrl: string,
  token: string,
  query?: MobileGlobalStatsQuery,
  options?: MobileApiRequestOptions,
): Promise<GlobalStatsResponse> {
  const entries: Array<readonly [string, string]> = [];
  if (query) {
    if (query.timeRange && query.timeRange !== 'all') {
      entries.push(['timeRange', query.timeRange]);
    }
    if (query.playerBucket && query.playerBucket !== 'all') {
      entries.push(['playerBucket', query.playerBucket]);
    }
    if (query.scope && query.scope !== 'all') {
      entries.push(['scope', query.scope]);
    }
    if (query.minMatches !== undefined) {
      entries.push(['minMatches', String(query.minMatches)]);
    }
    if (query.scriptKey) {
      entries.push(['scriptKey', query.scriptKey]);
    }
    if (query.faction && query.faction !== 'all') {
      entries.push(['faction', query.faction]);
    }
  }
  const search = buildQueryString(entries);
  return mobileRequest<GlobalStatsResponse>({
    baseUrl,
    path: `/api/stats/global${search ? `?${search}` : ''}`,
    method: 'GET',
    token,
    options,
  });
}

export function fetchMyStatsContribution(
  baseUrl: string,
  token: string,
  options?: MobileApiRequestOptions,
): Promise<MyStatsContributionResponse> {
  return mobileRequest<MyStatsContributionResponse>({
    baseUrl,
    path: '/api/stats/global/me',
    method: 'GET',
    token,
    options,
  });
}

export function updateGlobalStatsPreferences(
  baseUrl: string,
  token: string,
  statsOptIn: boolean,
  options?: MobileApiRequestOptions,
): Promise<MyStatsContributionResponse> {
  return mobileRequest<MyStatsContributionResponse>({
    baseUrl,
    path: '/api/stats/global/preferences',
    method: 'PATCH',
    token,
    body: { statsOptIn },
    options,
  });
}

// ---------- Native App Updates ----------

export interface FetchLatestAppReleaseOptions extends MobileApiRequestOptions {
  currentVersionCode?: number;
}

export function fetchLatestAppRelease(
  baseUrl: string,
  platform: MobileAppPlatform = 'android',
  channel = 'stable',
  currentVersionCodeOrOptions?: number | FetchLatestAppReleaseOptions,
  options?: MobileApiRequestOptions,
): Promise<MobileAppLatestResponse> {
  let currentVersionCode: number | undefined;
  let reqOptions: MobileApiRequestOptions | undefined = options;

  if (typeof currentVersionCodeOrOptions === 'number') {
    currentVersionCode = currentVersionCodeOrOptions;
  } else if (currentVersionCodeOrOptions && typeof currentVersionCodeOrOptions === 'object') {
    currentVersionCode = currentVersionCodeOrOptions.currentVersionCode;
    reqOptions = {
      fetchImpl: currentVersionCodeOrOptions.fetchImpl ?? options?.fetchImpl,
      signal: currentVersionCodeOrOptions.signal ?? options?.signal,
    };
  }

  const entries: Array<readonly [string, string]> = [
    ['platform', platform],
    ['channel', channel],
  ];
  if (
    currentVersionCode !== undefined &&
    Number.isInteger(currentVersionCode) &&
    currentVersionCode >= 0
  ) {
    entries.push(['currentVersionCode', String(currentVersionCode)]);
  }

  return mobileRequest<MobileAppLatestResponse>({
    baseUrl,
    path: `/api/app/latest?${buildQueryString(entries)}`,
    method: 'GET',
    options: reqOptions,
  });
}

// ---------- Site Announcements ----------

export function fetchPublicAnnouncements(
  baseUrl: string,
  options?: MobileApiRequestOptions,
): Promise<PublicAnnouncementsResponse> {
  return mobileRequest<PublicAnnouncementsResponse>({
    baseUrl,
    path: '/api/announcements',
    method: 'GET',
    options,
  });
}

export type {
  AuthUser,
  CloudMatchEnvelope,
  CloudPreferencesPayload,
  CloudScriptEnvelope,
  CloudTrashItem,
  CloudUsageSummary,
  MyMatchVisibilityItem,
  ProfileVisibility,
  PublicAuthorSummary,
  PublicMatchWinnerFilter,
  PublicMatchesFeedResponse,
  PublicPlazaTeaserResponse,
  PublicShareMeta,
  PublicStorytellersFeedResponse,
  ShareRecordSummary,
  ShareViewResponse,
  SocialItemKind,
  SocialItemVisibility,
  StorytellerDirectoryItem,
  SyncTrashKind,
};
