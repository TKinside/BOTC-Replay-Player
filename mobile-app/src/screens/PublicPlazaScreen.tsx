import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Rect } from 'react-native-svg';
import {
  Bookmark,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  Eye,
  Heart,
  LogIn,
  RefreshCw,
  Search,
  X,
} from 'lucide-react-native';
import {
  addBookmark,
  fetchPublicMatches,
  fetchPublicProfileMatch,
  fetchPublicStorytellers,
  fetchPublicTeaser,
  listBookmarks,
  removeBookmark,
  type PublicMatchesFeedResponse,
  type PublicPlazaTeaserResponse,
  type PublicStorytellersFeedResponse,
} from '../api/mobileApiClient';
import {
  CelestialBackdrop,
  SectionHeader,
} from '../components/TarotPrimitives';
import { UserAvatar } from '../components/UserAvatar';
import {
  SAMPLE_MATCH_META_KEY,
  localizeScriptName,
  type Match,
} from '../core/sharedEngine';
import { triggerHaptic } from '../motion/haptics';
import {
  HOROLOGY_SPRINGS,
  USE_NATIVE_DRIVER,
  useReducedMotionPref,
} from '../motion/horologyMotion';
import { useAuthSync } from '../storage/authSyncStore';
import { mobileMatchStore } from '../storage/matchStore';
import {
  COLORS,
  FONTS,
  RADII,
  SPACING,
  TYPOGRAPHY,
} from '../theme/gothicTarot';

export interface PublicPlazaScreenProps {
  initialSearchQuery?: string;
  onOpenMatch?: (matchId: string) => void;
  onOpenLiveMatch?: (match: Match) => void;
  onRequireLogin?: () => void;
  testID?: string;
}

type PlazaViewMode = 'storytellers' | 'timeline';

interface FolioReplayRow {
  id: string;
  title: string;
  scriptName: string;
  editionType: 'official' | 'custom';
  playerCount: number;
  outcome: 'good' | 'evil' | 'ongoing';
  outcomeLabel: string;
  dateLabel: string;
  liveHandle?: string;
  liveClientId?: string;
}

interface PlazaStorytellerView {
  id: string;
  cleanHandle: string;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  isBookmarked: boolean;
  guildName: string;
  publicMatchCount: number;
  goodWinRatePct: number | null;
  latestUpdatedLabel: string;
  favoriteScripts: string[];
  replays: FolioReplayRow[];
}

interface PlazaTimelineEntryView {
  id: string;
  title: string;
  scriptName: string;
  editionType: 'official' | 'custom';
  playerCount: number;
  secondaryMetricLabel: string;
  outcome: 'good' | 'evil' | 'ongoing';
  outcomeLabel: string;
  storytellerName: string;
  storytellerHandle: string;
  cleanHandle: string;
  storytellerAvatarUrl: string | null;
  dateKey: string;
  dateHeading: string;
  likeCount: number | null;
  viewCount: number | null;
  liveHandle?: string;
  liveClientId?: string;
}

interface ReplayOpenTarget {
  id: string;
  liveHandle?: string;
  liveClientId?: string;
}

type PublicStorytellerFolioItem =
  PublicStorytellersFeedResponse['items'][number];
type PublicMatchFeedItem = PublicMatchesFeedResponse['items'][number];

interface PlazaLiveFetchState {
  authScopeKey: string | null;
  requestKey: string | null;
  storytellers: PlazaStorytellerView[] | null;
  timeline: PlazaTimelineEntryView[] | null;
  totals: { storytellers: number; matches: number } | null;
  timelinePage: number;
  timelineHasMore: boolean;
  error: string | null;
}

const INITIAL_LIVE_FETCH_STATE: PlazaLiveFetchState = {
  authScopeKey: null,
  requestKey: null,
  storytellers: null,
  timeline: null,
  totals: null,
  timelinePage: 1,
  timelineHasMore: false,
  error: null,
};

const PLAZA_CACHE_TTL_MS = 60_000;
const PLAZA_CACHE_MAX_ENTRIES = 6;
const PLAZA_PAGE_SIZE = 25;
const PLAZA_MATCHES_PAGE_SIZE = 40;
const SEARCH_DEBOUNCE_MS = 300;

interface PlazaCacheEntry {
  storytellers: PlazaStorytellerView[];
  timeline: PlazaTimelineEntryView[];
  totals: { storytellers: number; matches: number };
  timelinePage: number;
  timelineHasMore: boolean;
  fetchedAt: number;
}

const plazaCache = new Map<string, PlazaCacheEntry>();

function getFreshPlazaCache(key: string): PlazaCacheEntry | null {
  const entry = plazaCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.fetchedAt >= PLAZA_CACHE_TTL_MS) {
    plazaCache.delete(key);
    return null;
  }
  return entry;
}

function setPlazaCacheEntry(key: string, entry: PlazaCacheEntry): void {
  if (plazaCache.has(key)) {
    plazaCache.delete(key);
  }
  plazaCache.set(key, entry);
  while (plazaCache.size > PLAZA_CACHE_MAX_ENTRIES) {
    let evictKey: string | undefined;
    for (const candidate of plazaCache.keys()) {
      if (!candidate.endsWith('::')) {
        evictKey = candidate;
        break;
      }
    }
    if (evictKey === undefined) {
      evictKey = plazaCache.keys().next().value;
    }
    if (evictKey === undefined) break;
    plazaCache.delete(evictKey);
  }
}

const EMPTY_STORYTELLERS: PlazaStorytellerView[] = [];
const EMPTY_TIMELINE: PlazaTimelineEntryView[] = [];
const EMPTY_BOOKMARKS: ReadonlySet<string> = new Set();

interface TimelineGroup {
  dateKey: string;
  dateHeading: string;
  entries: PlazaTimelineEntryView[];
}

const OFFICIAL_SCRIPT_NAMES = new Set<string>([
  '暗流涌动',
  '梦殒春宵',
  '黯月初升',
  'Trouble Brewing',
  'Sects & Violets',
  'Bad Moon Rising',
]);

function inferEditionType(scriptName: string): 'official' | 'custom' {
  return OFFICIAL_SCRIPT_NAMES.has(scriptName.trim()) ? 'official' : 'custom';
}

function formatArchiveDateLabel(iso: string | null | undefined): string {
  if (!iso) return '近期';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return '近期';
  return `${Number(match[2])} 月 ${Number(match[3])} 日`;
}

function formatRelativeOrDate(iso: string | null | undefined): string {
  if (!iso) return '近期';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return formatArchiveDateLabel(iso);
  const diffMs = Math.max(0, Date.now() - ts);
  const minuteMs = 60_000;
  const hourMs = 3_600_000;
  const dayMs = 86_400_000;
  if (diffMs < hourMs) {
    const mins = Math.max(1, Math.floor(diffMs / minuteMs));
    return `${mins} 分钟前`;
  }
  if (diffMs < dayMs) {
    const hours = Math.floor(diffMs / hourMs);
    return `${hours} 小时前`;
  }
  if (diffMs < 7 * dayMs) {
    const days = Math.floor(diffMs / dayMs);
    return `${days} 天前`;
  }
  return formatArchiveDateLabel(iso);
}

function mapWinnerToOutcome(
  winner: 'good' | 'evil' | 'other' | 'unset' | null | undefined,
): { outcome: 'good' | 'evil' | 'ongoing'; outcomeLabel: string } {
  if (winner === 'evil') {
    return { outcome: 'evil', outcomeLabel: '邪恶胜' };
  }
  if (winner === 'good') {
    return { outcome: 'good', outcomeLabel: '善良胜' };
  }
  return { outcome: 'ongoing', outcomeLabel: '进行中' };
}

function deriveLiveDateBucket(iso: string): {
  dateKey: string;
  dateHeading: string;
} {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  const relative = formatRelativeOrDate(iso);
  if (match) {
    const dateKey = `${match[1]}-${match[2]}-${match[3]}`;
    const monthDay = `${Number(match[2])} 月 ${Number(match[3])} 日`;
    return {
      dateKey,
      dateHeading:
        relative === monthDay ? monthDay : `${monthDay} · ${relative}`,
    };
  }
  return {
    dateKey: relative,
    dateHeading: relative,
  };
}

function mapLiveStorytellers(
  items: readonly PublicStorytellerFolioItem[] | null | undefined,
): PlazaStorytellerView[] {
  if (!Array.isArray(items)) return [];
  return items.map((item) => {
    const rawHandle = typeof item.handle === 'string' ? item.handle : '';
    const cleanHandle = rawHandle.replace(/^@+/, '') || 'storyteller';
    const goodWins =
      typeof item.goodWins === 'number' && Number.isFinite(item.goodWins)
        ? item.goodWins
        : 0;
    const evilWins =
      typeof item.evilWins === 'number' && Number.isFinite(item.evilWins)
        ? item.evilWins
        : 0;
    const decided = goodWins + evilWins;
    const goodWinRatePct =
      decided > 0 ? Math.round((goodWins / decided) * 100) : null;
    const topScripts: PublicStorytellerFolioItem['topScripts'] = Array.isArray(
      item.topScripts,
    )
      ? item.topScripts
      : [];
    const favoriteScripts =
      topScripts.length > 0
        ? topScripts.slice(0, 3).map((s) => s.scriptName)
        : ['公开手札'];

    const previewMatches: PublicStorytellerFolioItem['previewMatches'] =
      Array.isArray(item.previewMatches) ? item.previewMatches : [];
    const replays: FolioReplayRow[] = previewMatches.map((m) => {
      const { outcome, outcomeLabel } = mapWinnerToOutcome(m.winner);
      const scriptName = m.scriptName || '未命名剧本';
      return {
        id: `${cleanHandle}-${m.clientId}`,
        title: m.title?.trim() || scriptName,
        scriptName,
        editionType: inferEditionType(scriptName),
        playerCount:
          typeof m.playerCount === 'number' && Number.isFinite(m.playerCount)
            ? m.playerCount
            : 0,
        outcome,
        outcomeLabel,
        dateLabel: formatRelativeOrDate(m.updatedAt),
        liveHandle: cleanHandle,
        liveClientId: m.clientId,
      };
    });

    const displayName =
      typeof item.displayName === 'string' ? item.displayName.trim() : '';
    return {
      id: cleanHandle,
      cleanHandle,
      handle: `@${cleanHandle}`,
      displayName: displayName || cleanHandle,
      avatarUrl:
        typeof item.avatarUrl === 'string' && item.avatarUrl.trim().length > 0
          ? item.avatarUrl.trim()
          : null,
      isBookmarked: Boolean(item.isBookmarked),
      guildName:
        item.groupBadge?.label ||
        item.folioTitle?.trim() ||
        `@${cleanHandle}`,
      publicMatchCount:
        typeof item.publicMatchCount === 'number' &&
        Number.isFinite(item.publicMatchCount)
          ? item.publicMatchCount
          : replays.length,
      goodWinRatePct,
      latestUpdatedLabel: formatRelativeOrDate(item.latestUpdatedAt),
      favoriteScripts,
      replays,
    };
  });
}

function mapLiveTimelineEntries(
  items: readonly PublicMatchFeedItem[] | null | undefined,
): PlazaTimelineEntryView[] {
  if (!Array.isArray(items)) return [];
  return items.map((item) => {
    const rawHandle =
      typeof item.author?.handle === 'string' ? item.author.handle : '';
    const cleanHandle = rawHandle.replace(/^@+/, '') || 'storyteller';
    const { outcome, outcomeLabel } = mapWinnerToOutcome(item.winner);
    const { dateKey, dateHeading } = deriveLiveDateBucket(
      item.updatedAt || item.createdAt || '',
    );
    const scriptName = item.scriptName || '未命名剧本';
    const displayName =
      typeof item.author?.displayName === 'string'
        ? item.author.displayName.trim()
        : '';
    const eventCount =
      typeof item.eventCount === 'number' && Number.isFinite(item.eventCount)
        ? item.eventCount
        : 0;
    const playerCount =
      typeof item.playerCount === 'number' && Number.isFinite(item.playerCount)
        ? item.playerCount
        : 0;
    return {
      id: `${cleanHandle}-${item.clientId}`,
      title: item.title?.trim() || scriptName,
      scriptName,
      editionType: inferEditionType(scriptName),
      playerCount,
      secondaryMetricLabel: `${eventCount} 条记录`,
      outcome,
      outcomeLabel,
      storytellerName: displayName || cleanHandle,
      storytellerHandle: `@${cleanHandle}`,
      cleanHandle,
      storytellerAvatarUrl:
        typeof item.author?.avatarUrl === 'string' &&
        item.author.avatarUrl.trim().length > 0
          ? item.author.avatarUrl.trim()
          : null,
      dateKey,
      dateHeading,
      likeCount: null,
      viewCount: null,
      liveHandle: cleanHandle,
      liveClientId: item.clientId,
    };
  });
}

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

function buildClonedLocalMatch(source: Match): Match {
  const now = new Date().toISOString();
  const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const cloned = JSON.parse(JSON.stringify(source)) as Match;
  const baseTitle =
    cloned.title?.trim() || localizeScriptName(cloned.script, 'zh-CN');
  const nextTitle = baseTitle.endsWith('（副本）')
    ? baseTitle
    : `${baseTitle}（副本）`;
  const nextMeta = cloned.meta ? { ...cloned.meta } : undefined;
  if (nextMeta && SAMPLE_MATCH_META_KEY in nextMeta) {
    delete nextMeta[SAMPLE_MATCH_META_KEY];
  }
  return {
    ...cloned,
    id: `match-copy-${suffix}`,
    title: nextTitle,
    createdAt: now,
    updatedAt: now,
    ...(nextMeta ? { meta: nextMeta } : {}),
  };
}

function TimelineSquareNode({ accent }: { accent?: boolean }) {
  return (
    <Svg width={10} height={10} viewBox="0 0 10 10" fill="none">
      <Rect
        x={1.5}
        y={1.5}
        width={7}
        height={7}
        fill={accent ? COLORS.klein : COLORS.surface}
        stroke={accent ? COLORS.klein : COLORS.ink}
        strokeWidth={1.2}
      />
    </Svg>
  );
}

export function PublicPlazaScreen({
  initialSearchQuery,
  onOpenMatch,
  onOpenLiveMatch,
  onRequireLogin,
  testID,
}: PublicPlazaScreenProps) {
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotionPref();
  const auth = useAuthSync();

  const normalizedInitialQuery = initialSearchQuery?.trim() ?? '';
  const [viewMode, setViewMode] = useState<PlazaViewMode>('storytellers');
  const [searchQuery, setSearchQuery] = useState(normalizedInitialQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(normalizedInitialQuery);
  const prevInitialQueryRef = useRef(normalizedInitialQuery);

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [visibleLimit, setVisibleLimit] = useState<number>(PLAZA_PAGE_SIZE);
  const [segmentWidth, setSegmentWidth] = useState(0);
  const [indicatorX] = useState(() => new Animated.Value(0));
  const indicatorInitializedRef = useRef(false);
  const indicatorAnimRef = useRef<Animated.CompositeAnimation | null>(null);

  const [refreshNonce, setRefreshNonce] = useState(0);
  const [pullRefreshNonce, setPullRefreshNonce] = useState(0);
  const consumedRefreshNonceRef = useRef<number>(0);
  const [liveState, setLiveState] = useState<PlazaLiveFetchState>(
    INITIAL_LIVE_FETCH_STATE,
  );
  const [teaserState, setTeaserState] = useState<{
    nonce: number;
    data: PublicPlazaTeaserResponse | null;
  }>({ nonce: -1, data: null });

  const [openingReplayId, setOpeningReplayId] = useState<string | null>(null);
  const [forkingReplayId, setForkingReplayId] = useState<string | null>(null);
  const [forkFeedback, setForkFeedback] = useState<string | null>(null);
  const [bookmarkedOnly, setBookmarkedOnly] = useState<boolean>(false);
  const [serverBookmarksState, setServerBookmarksState] = useState<{
    scopeKey: string | null;
    handles: ReadonlySet<string>;
  }>({ scopeKey: null, handles: EMPTY_BOOKMARKS });
  const [bookmarkOverrides, setBookmarkOverrides] = useState<
    Record<string, boolean>
  >({});
  const [togglingBookmarkHandle, setTogglingBookmarkHandle] = useState<
    string | null
  >(null);
  const [openMatchError, setOpenMatchError] = useState<string | null>(null);
  const [lastFailedReplay, setLastFailedReplay] =
    useState<ReplayOpenTarget | null>(null);
  const openMatchAbortRef = useRef<AbortController | null>(null);
  const forkAbortRef = useRef<AbortController | null>(null);
  const [loadMoreState, setLoadMoreState] = useState<{
    requestKey: string | null;
    loading: boolean;
    error: string | null;
  }>({ requestKey: null, loading: false, error: null });
  const loadMoreAbortRef = useRef<AbortController | null>(null);

  const isLoggedIn = Boolean(auth.user && auth.sessionToken);
  const authScopeKey =
    isLoggedIn && auth.user ? `${auth.serverBaseUrl}::${auth.user.id}` : null;
  const prevAuthScopeKeyRef = useRef<string | null>(authScopeKey);
  const serverSearchQuery = debouncedQuery.trim();
  const cacheKey = authScopeKey
    ? `${authScopeKey}::${serverSearchQuery}`
    : null;
  const activeRequestKey =
    isLoggedIn && auth.sessionToken && cacheKey
      ? `${cacheKey}::${refreshNonce}`
      : null;
  const normalizedQuery = searchQuery.trim().toLowerCase();

  // Sync external initialSearchQuery updates asynchronously without setState in render.
  useEffect(() => {
    if (prevInitialQueryRef.current === normalizedInitialQuery) {
      return undefined;
    }
    prevInitialQueryRef.current = normalizedInitialQuery;
    const timer = setTimeout(() => {
      setSearchQuery(normalizedInitialQuery);
      setDebouncedQuery(normalizedInitialQuery);
      setVisibleLimit(PLAZA_PAGE_SIZE);
    }, 0);
    return () => clearTimeout(timer);
  }, [normalizedInitialQuery]);

  // Debounce server search query by 300ms.
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed === debouncedQuery) {
      return undefined;
    }
    const timer = setTimeout(() => {
      setDebouncedQuery(trimmed);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [debouncedQuery, searchQuery]);

  // Reset cached/live state and abort in-flight match fetches on logout or account switch.
  useEffect(() => {
    if (prevAuthScopeKeyRef.current === authScopeKey) {
      return;
    }
    prevAuthScopeKeyRef.current = authScopeKey;
    plazaCache.clear();
    consumedRefreshNonceRef.current = 0;
    try {
      openMatchAbortRef.current?.abort();
    } catch {
      // Ignore abort errors on Hermes/RN.
    }
    openMatchAbortRef.current = null;
    try {
      loadMoreAbortRef.current?.abort();
    } catch {
      // Ignore abort errors on Hermes/RN.
    }
    loadMoreAbortRef.current = null;
    setLiveState(INITIAL_LIVE_FETCH_STATE);
    setOpeningReplayId(null);
    setForkingReplayId(null);
    setForkFeedback(null);
    setBookmarkedOnly(false);
    setServerBookmarksState({ scopeKey: null, handles: EMPTY_BOOKMARKS });
    setBookmarkOverrides({});
    setTogglingBookmarkHandle(null);
    setOpenMatchError(null);
    setLastFailedReplay(null);
    setExpandedId(null);
    setLoadMoreState({ requestKey: null, loading: false, error: null });
    setPullRefreshNonce(0);
  }, [authScopeKey]);

  const serverBookmarks =
    authScopeKey !== null && serverBookmarksState.scopeKey === authScopeKey
      ? serverBookmarksState.handles
      : EMPTY_BOOKMARKS;

  // Sync user's bookmarked storytellers when signed in (fail silently offline).
  useEffect(() => {
    if (!isLoggedIn || !auth.sessionToken || !authScopeKey) {
      return undefined;
    }
    const controller = new AbortController();
    let active = true;
    const scopeKey = authScopeKey;
    void listBookmarks(auth.serverBaseUrl, auth.sessionToken, {
      signal: controller.signal,
    })
      .then((res) => {
        if (!active) return;
        const next = new Set<string>();
        if (Array.isArray(res.items)) {
          for (const item of res.items) {
            if (typeof item.handle === 'string' && item.handle.trim()) {
              next.add(item.handle.trim().replace(/^@+/, '').toLowerCase());
            }
          }
        }
        setServerBookmarksState({ scopeKey, handles: next });
      })
      .catch(() => {
        // Offline or unavailable: rely on storyteller feed `isBookmarked`.
      });
    return () => {
      active = false;
      try {
        controller.abort();
      } catch {
        // Ignore abort errors.
      }
    };
  }, [auth.serverBaseUrl, auth.sessionToken, authScopeKey, isLoggedIn, refreshNonce]);

  useEffect(() => {
    return () => {
      try {
        openMatchAbortRef.current?.abort();
      } catch {
        // Ignore abort errors on Hermes/RN.
      }
      try {
        forkAbortRef.current?.abort();
      } catch {
        // Ignore abort errors on Hermes/RN.
      }
      try {
        loadMoreAbortRef.current?.abort();
      } catch {
        // Ignore abort errors on Hermes/RN.
      }
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    try {
      loadMoreAbortRef.current?.abort();
    } catch {
      // Ignore abort errors on Hermes/RN.
    }
    loadMoreAbortRef.current = null;

    if (activeRequestKey && auth.sessionToken && cacheKey && authScopeKey) {
      const token = auth.sessionToken;
      const reqKey = activeRequestKey;
      const scopeKey = authScopeKey;
      const forceRefresh = refreshNonce > consumedRefreshNonceRef.current;
      if (forceRefresh) {
        consumedRefreshNonceRef.current = refreshNonce;
      }
      const queryText = serverSearchQuery || undefined;

      if (!forceRefresh && getFreshPlazaCache(cacheKey)) {
        return () => {
          active = false;
        };
      }

      void Promise.all([
        fetchPublicStorytellers(
          auth.serverBaseUrl,
          token,
          queryText ? { q: queryText } : undefined,
          { signal: controller.signal },
        ),
        fetchPublicMatches(
          auth.serverBaseUrl,
          token,
          {
            ...(queryText ? { q: queryText } : {}),
            page: 1,
            pageSize: PLAZA_MATCHES_PAGE_SIZE,
          },
          { signal: controller.signal },
        ),
      ])
        .then(([storytellersRes, matchesRes]) => {
          if (!active) return;
          const mappedStorytellers = mapLiveStorytellers(
            storytellersRes.items ?? [],
          );
          const mappedTimeline = mapLiveTimelineEntries(matchesRes.items ?? []);
          const totalMatches = matchesRes.total ?? mappedTimeline.length;
          const totals = {
            storytellers:
              storytellersRes.totalStorytellers ?? mappedStorytellers.length,
            matches: totalMatches,
          };
          const timelinePage =
            typeof matchesRes.page === 'number' && matchesRes.page >= 1
              ? matchesRes.page
              : 1;
          const timelineHasMore =
            mappedTimeline.length > 0 && mappedTimeline.length < totalMatches;
          setPlazaCacheEntry(cacheKey, {
            storytellers: mappedStorytellers,
            timeline: mappedTimeline,
            totals,
            timelinePage,
            timelineHasMore,
            fetchedAt: Date.now(),
          });
          setLiveState({
            authScopeKey: scopeKey,
            requestKey: reqKey,
            storytellers: mappedStorytellers,
            timeline: mappedTimeline,
            totals,
            timelinePage,
            timelineHasMore,
            error: null,
          });
        })
        .catch((err: unknown) => {
          if (!active || isAbortError(err)) return;
          setLiveState({
            authScopeKey: scopeKey,
            requestKey: reqKey,
            storytellers: null,
            timeline: null,
            totals: null,
            timelinePage: 1,
            timelineHasMore: false,
            error:
              err instanceof Error ? err.message : '无法连接全站公开广场',
          });

          void fetchPublicTeaser(auth.serverBaseUrl, {
            signal: controller.signal,
          })
            .then((teaserRes) => {
              if (!active) return;
              setTeaserState({ nonce: refreshNonce, data: teaserRes });
            })
            .catch(() => {
              // Silent degrade when offline
            });
        });
    } else {
      const currentNonce = refreshNonce;
      void fetchPublicTeaser(auth.serverBaseUrl, { signal: controller.signal })
        .then((teaserRes) => {
          if (!active) return;
          setTeaserState({ nonce: currentNonce, data: teaserRes });
        })
        .catch(() => {
          if (!active) return;
          setTeaserState((prev) => ({ nonce: currentNonce, data: prev.data }));
        });
    }

    return () => {
      active = false;
      try {
        controller.abort();
      } catch {
        // Ignore abort errors on Hermes/RN.
      }
    };
  }, [
    activeRequestKey,
    auth.serverBaseUrl,
    auth.sessionToken,
    authScopeKey,
    cacheKey,
    refreshNonce,
    serverSearchQuery,
  ]);

  const teaser = teaserState.data;
  const cachedPlaza = cacheKey ? getFreshPlazaCache(cacheKey) : null;
  const liveReadyForCurrent =
    activeRequestKey !== null && liveState.requestKey === activeRequestKey;
  const hasRetainedLiveData =
    authScopeKey !== null &&
    liveState.authScopeKey === authScopeKey &&
    liveState.storytellers !== null &&
    liveState.timeline !== null;
  const liveStorytellers = liveReadyForCurrent
    ? liveState.storytellers
    : (cachedPlaza?.storytellers ??
      (hasRetainedLiveData ? liveState.storytellers : null));
  const liveTimeline = liveReadyForCurrent
    ? liveState.timeline
    : (cachedPlaza?.timeline ??
      (hasRetainedLiveData ? liveState.timeline : null));
  const liveTotals = liveReadyForCurrent
    ? liveState.totals
    : (cachedPlaza?.totals ?? (hasRetainedLiveData ? liveState.totals : null));
  const currentTimelinePage = liveReadyForCurrent
    ? liveState.timelinePage
    : (cachedPlaza?.timelinePage ??
      (hasRetainedLiveData ? liveState.timelinePage : 1));
  const currentTimelineHasMore = liveReadyForCurrent
    ? liveState.timelineHasMore
    : (cachedPlaza?.timelineHasMore ??
      (hasRetainedLiveData ? liveState.timelineHasMore : false));
  const liveError = liveReadyForCurrent ? liveState.error : null;
  const isFetchingLive =
    activeRequestKey !== null &&
    liveState.requestKey !== activeRequestKey &&
    !cachedPlaza;
  const liveLoading = isFetchingLive && !hasRetainedLiveData;
  const isSearchSyncing =
    isLoggedIn &&
    (searchQuery.trim() !== debouncedQuery ||
      (isFetchingLive && hasRetainedLiveData));
  const isPullRefreshing =
    pullRefreshNonce > 0 &&
    pullRefreshNonce === refreshNonce &&
    (isLoggedIn ? isFetchingLive : teaserState.nonce !== refreshNonce);
  const loadingMoreTimeline =
    activeRequestKey !== null &&
    loadMoreState.requestKey === activeRequestKey &&
    loadMoreState.loading;
  const loadMoreError =
    activeRequestKey !== null && loadMoreState.requestKey === activeRequestKey
      ? loadMoreState.error
      : null;

  const isLiveMode =
    isLoggedIn && liveStorytellers !== null && liveTimeline !== null;

  const activeStorytellers = isLiveMode ? liveStorytellers : EMPTY_STORYTELLERS;
  const activeTimeline = isLiveMode ? liveTimeline : EMPTY_TIMELINE;

  const handleSegmentLayout = (event: LayoutChangeEvent) => {
    const nextWidth = event.nativeEvent.layout.width;
    if (nextWidth > 0 && Math.abs(nextWidth - segmentWidth) > 0.5) {
      setSegmentWidth(nextWidth);
    }
  };

  useEffect(() => {
    if (segmentWidth <= 0) return undefined;
    const halfWidth = segmentWidth / 2;
    const targetX = viewMode === 'storytellers' ? 0 : halfWidth;
    indicatorAnimRef.current?.stop();

    if (!indicatorInitializedRef.current || reducedMotion) {
      indicatorInitializedRef.current = true;
      indicatorX.setValue(targetX);
      return undefined;
    }

    const anim = Animated.spring(indicatorX, {
      toValue: targetX,
      ...HOROLOGY_SPRINGS.smooth,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    indicatorAnimRef.current = anim;
    anim.start();
    return () => {
      anim.stop();
    };
  }, [indicatorX, reducedMotion, segmentWidth, viewMode]);

  const isHandleBookmarked = useCallback(
    (cleanHandle: string, feedFlag?: boolean): boolean => {
      const norm = cleanHandle.trim().replace(/^@+/, '').toLowerCase();
      if (Object.prototype.hasOwnProperty.call(bookmarkOverrides, norm)) {
        return Boolean(bookmarkOverrides[norm]);
      }
      return Boolean(feedFlag) || serverBookmarks.has(norm);
    },
    [bookmarkOverrides, serverBookmarks],
  );

  const bookmarkedCount = useMemo(() => {
    const handles = new Set<string>();
    for (const s of activeStorytellers) {
      if (isHandleBookmarked(s.cleanHandle, s.isBookmarked)) {
        handles.add(s.cleanHandle.toLowerCase());
      }
    }
    for (const h of serverBookmarks) {
      if (
        !Object.prototype.hasOwnProperty.call(bookmarkOverrides, h) ||
        bookmarkOverrides[h]
      ) {
        handles.add(h);
      }
    }
    for (const [h, flag] of Object.entries(bookmarkOverrides)) {
      if (flag) handles.add(h);
      else handles.delete(h);
    }
    return handles.size;
  }, [activeStorytellers, bookmarkOverrides, isHandleBookmarked, serverBookmarks]);

  const filteredStorytellers = useMemo(() => {
    return activeStorytellers.filter((storyteller) => {
      if (
        bookmarkedOnly &&
        !isHandleBookmarked(storyteller.cleanHandle, storyteller.isBookmarked)
      ) {
        return false;
      }
      if (!normalizedQuery) return true;
      if (
        storyteller.displayName.toLowerCase().includes(normalizedQuery) ||
        storyteller.guildName.toLowerCase().includes(normalizedQuery) ||
        storyteller.handle.toLowerCase().includes(normalizedQuery) ||
        storyteller.favoriteScripts.some((s) =>
          s.toLowerCase().includes(normalizedQuery),
        )
      ) {
        return true;
      }
      return storyteller.replays.some(
        (r) =>
          r.title.toLowerCase().includes(normalizedQuery) ||
          r.scriptName.toLowerCase().includes(normalizedQuery),
      );
    });
  }, [
    activeStorytellers,
    bookmarkedOnly,
    isHandleBookmarked,
    normalizedQuery,
  ]);

  const effectiveExpandedId = useMemo(() => {
    if (expandedId === null) return null;
    return filteredStorytellers.some((item) => item.id === expandedId)
      ? expandedId
      : null;
  }, [expandedId, filteredStorytellers]);

  const filteredTimelineEntries = useMemo<PlazaTimelineEntryView[]>(() => {
    return activeTimeline.filter((entry) => {
      if (bookmarkedOnly && !isHandleBookmarked(entry.cleanHandle)) {
        return false;
      }
      if (!normalizedQuery) return true;
      return (
        entry.title.toLowerCase().includes(normalizedQuery) ||
        entry.scriptName.toLowerCase().includes(normalizedQuery) ||
        entry.storytellerName.toLowerCase().includes(normalizedQuery) ||
        entry.storytellerHandle.toLowerCase().includes(normalizedQuery)
      );
    });
  }, [activeTimeline, bookmarkedOnly, isHandleBookmarked, normalizedQuery]);

  const filteredTimelineGroups = useMemo<TimelineGroup[]>(() => {
    const groups: TimelineGroup[] = [];
    const byKey = new Map<string, TimelineGroup>();
    for (const entry of filteredTimelineEntries) {
      let group = byKey.get(entry.dateKey);
      if (!group) {
        group = {
          dateKey: entry.dateKey,
          dateHeading: entry.dateHeading,
          entries: [],
        };
        byKey.set(entry.dateKey, group);
        groups.push(group);
      }
      group.entries.push(entry);
    }
    return groups;
  }, [filteredTimelineEntries]);

  const filteredTimelineCount = filteredTimelineEntries.length;
  const serverTotalMatches = liveTotals?.matches ?? activeTimeline.length;
  const canLoadMoreServerTimeline =
    isLiveMode &&
    !isSearchSyncing &&
    currentTimelineHasMore &&
    activeTimeline.length < serverTotalMatches;

  const handleRefresh = useCallback(() => {
    triggerHaptic('selection');
    setOpenMatchError(null);
    setLastFailedReplay(null);
    setLoadMoreState({ requestKey: null, loading: false, error: null });
    if (cacheKey) {
      plazaCache.delete(cacheKey);
    } else {
      plazaCache.clear();
    }
    setRefreshNonce((n) => n + 1);
  }, [cacheKey]);

  const handlePullRefresh = useCallback(() => {
    triggerHaptic('selection');
    setOpenMatchError(null);
    setLastFailedReplay(null);
    setLoadMoreState({ requestKey: null, loading: false, error: null });
    if (cacheKey) {
      plazaCache.delete(cacheKey);
    } else {
      plazaCache.clear();
    }
    const nextNonce = refreshNonce + 1;
    setPullRefreshNonce(nextNonce);
    setRefreshNonce(nextNonce);
  }, [cacheKey, refreshNonce]);

  const handleLoadMoreTimeline = useCallback(async () => {
    if (
      loadingMoreTimeline ||
      !isLoggedIn ||
      !auth.sessionToken ||
      !cacheKey ||
      !activeRequestKey ||
      !authScopeKey
    ) {
      return;
    }
    const reqKey = activeRequestKey;
    const nextPage = currentTimelinePage + 1;
    triggerHaptic('selection');
    try {
      loadMoreAbortRef.current?.abort();
    } catch {
      // Ignore abort errors on Hermes/RN.
    }
    const controller = new AbortController();
    loadMoreAbortRef.current = controller;
    setLoadMoreState({ requestKey: reqKey, loading: true, error: null });
    try {
      const res = await fetchPublicMatches(
        auth.serverBaseUrl,
        auth.sessionToken,
        {
          ...(serverSearchQuery ? { q: serverSearchQuery } : {}),
          page: nextPage,
          pageSize: PLAZA_MATCHES_PAGE_SIZE,
        },
        { signal: controller.signal },
      );
      if (loadMoreAbortRef.current !== controller) return;
      const incoming = mapLiveTimelineEntries(res.items ?? []);
      const seenIds = new Set(activeTimeline.map((item) => item.id));
      const mergedTimeline = [
        ...activeTimeline,
        ...incoming.filter((item) => !seenIds.has(item.id)),
      ];
      const nextTotalMatches =
        typeof res.total === 'number' && Number.isFinite(res.total)
          ? res.total
          : Math.max(serverTotalMatches, mergedTimeline.length);
      const nextTotals = {
        storytellers: liveTotals?.storytellers ?? activeStorytellers.length,
        matches: nextTotalMatches,
      };
      const nextHasMore =
        incoming.length > 0 && mergedTimeline.length < nextTotalMatches;
      setPlazaCacheEntry(cacheKey, {
        storytellers: activeStorytellers,
        timeline: mergedTimeline,
        totals: nextTotals,
        timelinePage: nextPage,
        timelineHasMore: nextHasMore,
        fetchedAt: Date.now(),
      });
      setLiveState({
        authScopeKey,
        requestKey: reqKey,
        storytellers: activeStorytellers,
        timeline: mergedTimeline,
        totals: nextTotals,
        timelinePage: nextPage,
        timelineHasMore: nextHasMore,
        error: null,
      });
      setLoadMoreState({ requestKey: reqKey, loading: false, error: null });
    } catch (err: unknown) {
      if (isAbortError(err) || loadMoreAbortRef.current !== controller) {
        return;
      }
      setLoadMoreState({
        requestKey: reqKey,
        loading: false,
        error: err instanceof Error ? err.message : '加载更多公开复盘失败',
      });
    }
  }, [
    activeRequestKey,
    activeStorytellers,
    activeTimeline,
    auth.serverBaseUrl,
    auth.sessionToken,
    authScopeKey,
    cacheKey,
    currentTimelinePage,
    isLoggedIn,
    liveTotals,
    loadingMoreTimeline,
    serverSearchQuery,
    serverTotalMatches,
  ]);

  const handleChangeViewMode = useCallback((next: PlazaViewMode) => {
    triggerHaptic('selection');
    setViewMode(next);
    setVisibleLimit(PLAZA_PAGE_SIZE);
  }, []);

  const handleChangeSearch = useCallback((text: string) => {
    setSearchQuery(text);
    setVisibleLimit(PLAZA_PAGE_SIZE);
  }, []);

  const handleToggleStoryteller = (id: string) => {
    triggerHaptic('selection');
    setExpandedId((prev) => (prev === id ? null : id));
  };

  const handleToggleBookmark = useCallback(
    async (cleanHandle: string, currentFlag: boolean) => {
      if (!isLoggedIn || !auth.sessionToken) return;
      const norm = cleanHandle.trim().replace(/^@+/, '').toLowerCase();
      if (!norm || togglingBookmarkHandle === norm) return;
      const nextFlag = !currentFlag;
      triggerHaptic('selection');
      setTogglingBookmarkHandle(norm);
      setBookmarkOverrides((prev) => ({ ...prev, [norm]: nextFlag }));
      setOpenMatchError(null);
      try {
        if (nextFlag) {
          await addBookmark(auth.serverBaseUrl, auth.sessionToken, norm);
        } else {
          await removeBookmark(auth.serverBaseUrl, auth.sessionToken, norm);
        }
        setServerBookmarksState((prev) => {
          const base =
            prev.scopeKey === authScopeKey ? prev.handles : EMPTY_BOOKMARKS;
          const next = new Set(base);
          if (nextFlag) next.add(norm);
          else next.delete(norm);
          return { scopeKey: authScopeKey, handles: next };
        });
        setForkFeedback(nextFlag ? `已收藏 @${norm}` : `已取消收藏 @${norm}`);
      } catch (err: unknown) {
        setBookmarkOverrides((prev) => ({ ...prev, [norm]: currentFlag }));
        triggerHaptic('warning');
        setOpenMatchError(
          err instanceof Error ? err.message : '更新收藏状态失败',
        );
      } finally {
        setTogglingBookmarkHandle((prev) => (prev === norm ? null : prev));
      }
    },
    [
      auth.serverBaseUrl,
      auth.sessionToken,
      authScopeKey,
      isLoggedIn,
      togglingBookmarkHandle,
    ],
  );

  const handleForkReplay = useCallback(
    async (target: ReplayOpenTarget) => {
      if (forkingReplayId === target.id) return;
      triggerHaptic('selection');
      try {
        forkAbortRef.current?.abort();
      } catch {
        // Ignore abort errors.
      }
      const controller = new AbortController();
      forkAbortRef.current = controller;
      setForkingReplayId(target.id);
      setOpenMatchError(null);
      try {
        let sourceMatch: Match | null = null;
        if (target.liveHandle && target.liveClientId) {
          const res = await fetchPublicProfileMatch(
            auth.serverBaseUrl,
            target.liveHandle,
            target.liveClientId,
            auth.sessionToken,
            { signal: controller.signal },
          );
          if (forkAbortRef.current !== controller) return;
          sourceMatch = res.match;
        } else {
          sourceMatch = await mobileMatchStore.getMatch(target.id);
        }
        if (forkAbortRef.current !== controller) return;
        if (!sourceMatch) {
          setOpenMatchError('未能读取该公开对局，无法存为本地副本。');
          return;
        }
        const cloned = buildClonedLocalMatch(sourceMatch);
        await mobileMatchStore.saveMatch(cloned);
        if (forkAbortRef.current !== controller) return;
        setForkFeedback(`已存为本地副本：${cloned.title ?? cloned.script.name}`);
      } catch (err: unknown) {
        if (isAbortError(err)) return;
        triggerHaptic('warning');
        setOpenMatchError(
          err instanceof Error ? err.message : '存为本地副本失败，请稍后重试',
        );
      } finally {
        if (forkAbortRef.current === controller) {
          setForkingReplayId(null);
        }
      }
    },
    [auth.serverBaseUrl, auth.sessionToken, forkingReplayId],
  );

  const handleOpenReplay = useCallback(
    async (target: ReplayOpenTarget) => {
      triggerHaptic('selection');
      if (target.liveHandle && target.liveClientId) {
        openMatchAbortRef.current?.abort();
        const controller = new AbortController();
        openMatchAbortRef.current = controller;
        setOpeningReplayId(target.id);
        setOpenMatchError(null);
        setLastFailedReplay(null);
        try {
          const res = await fetchPublicProfileMatch(
            auth.serverBaseUrl,
            target.liveHandle,
            target.liveClientId,
            auth.sessionToken,
            { signal: controller.signal },
          );
          if (openMatchAbortRef.current !== controller) return;
          if (onOpenLiveMatch) {
            onOpenLiveMatch(res.match);
          } else {
            onOpenMatch?.(res.match.id);
          }
        } catch (err: unknown) {
          if (isAbortError(err)) return;
          setLastFailedReplay(target);
          setOpenMatchError(
            err instanceof Error ? err.message : '读取公开复盘详情失败',
          );
        } finally {
          if (openMatchAbortRef.current === controller) {
            setOpeningReplayId(null);
          }
        }
        return;
      }

      setOpenMatchError(null);
      setLastFailedReplay(null);
      onOpenMatch?.(target.id);
    },
    [auth.serverBaseUrl, auth.sessionToken, onOpenLiveMatch, onOpenMatch],
  );

  const statusBannerText = useMemo(() => {
    if (liveLoading) {
      return '正在同步全站公开复盘…';
    }
    if (isLiveMode && liveTotals) {
      return `全站 ${liveTotals.storytellers} 位说书人 · ${liveTotals.matches} 局公开复盘`;
    }
    if (liveError) {
      return `公开广场暂不可用：${liveError}`;
    }
    return '全站公开复盘广场';
  }, [isLiveMode, liveError, liveLoading, liveTotals]);

  const renderGuestInvitation = () => {
    const totalStorytellers =
      typeof teaser?.totalStorytellers === 'number' &&
      Number.isFinite(teaser.totalStorytellers)
        ? teaser.totalStorytellers
        : 0;
    const totalPublicMatches =
      typeof teaser?.totalPublicMatches === 'number' &&
      Number.isFinite(teaser.totalPublicMatches)
        ? teaser.totalPublicMatches
        : 0;
    const hasTeaserCounts = totalStorytellers > 0 || totalPublicMatches > 0;
    return (
      <View style={styles.guestCard} testID="plaza-login-required-card">
        <View style={styles.guestHeadRow}>
          <Text style={styles.guestTitle}>登录后浏览公开复盘广场</Text>
          <Pressable
            testID="plaza-refresh-btn"
            accessibilityRole="button"
            accessibilityLabel="刷新公开广场统计"
            onPress={handleRefresh}
            style={({ pressed }) => [
              styles.iconOnlyBtn,
              pressed ? styles.rowPressed : null,
            ]}
          >
            <RefreshCw size={16} color={COLORS.inkSecondary} strokeWidth={1.6} />
          </Pressable>
        </View>

        {hasTeaserCounts ? (
          <Text style={styles.guestTeaserCount}>
            全站已公开 {totalStorytellers} 位说书人 · {totalPublicMatches} 局
          </Text>
        ) : null}

        <Text style={styles.guestDescription}>
          登录后可按说书人卷宗或时间顺序浏览其他说书人公开的对局复盘，并同步云端手札。
        </Text>

        {onRequireLogin ? (
          <Pressable
            testID="plaza-login-btn"
            accessibilityRole="button"
            accessibilityLabel="登录账号"
            onPress={() => {
              triggerHaptic('selection');
              onRequireLogin();
            }}
            style={({ pressed }) => [
              styles.guestPrimaryBtn,
              pressed ? styles.rowPressed : null,
            ]}
          >
            <LogIn size={16} color="#FFFFFF" strokeWidth={1.6} />
            <Text style={styles.guestPrimaryBtnText}>登录账号</Text>
          </Pressable>
        ) : null}
      </View>
    );
  };

  const renderExpandedStoryteller = (storyteller: PlazaStorytellerView) => {
    const bookmarked = isHandleBookmarked(
      storyteller.cleanHandle,
      storyteller.isBookmarked,
    );
    return (
      <View
        key={storyteller.id}
        testID={`plaza-storyteller-expanded-${storyteller.id}`}
        style={styles.expandedSection}
      >
        <View style={styles.expandedHeaderRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`收起 ${storyteller.displayName}`}
            onPress={() => handleToggleStoryteller(storyteller.id)}
            style={styles.expandedHeaderBtn}
          >
            <View style={styles.expandedTitleRow}>
              <UserAvatar
                size={38}
                avatarUrl={storyteller.avatarUrl}
                serverBaseUrl={auth.serverBaseUrl}
                displayName={storyteller.displayName}
                handle={storyteller.cleanHandle}
                borderColor={COLORS.klein}
                testID={`plaza-avatar-${storyteller.cleanHandle}`}
              />
              <View style={styles.expandedNameGroup}>
                <Text style={styles.expandedName} numberOfLines={1}>
                  {storyteller.displayName}
                </Text>
                <Text style={styles.expandedGuild} numberOfLines={1}>
                  {storyteller.guildName}
                </Text>
              </View>
              <ChevronUp size={16} color={COLORS.klein} strokeWidth={1.6} />
            </View>

            <View style={styles.expandedSubRow}>
              <Text style={styles.expandedScripts} numberOfLines={1}>
                {storyteller.favoriteScripts.join(' · ')}
              </Text>
              <Text style={styles.metaDot}>·</Text>
              <Text style={styles.numericMeta}>
                {storyteller.publicMatchCount} 局
              </Text>
              <Text style={styles.metaDot}>·</Text>
              <Text style={styles.numericMetaGood}>
                {storyteller.goodWinRatePct !== null
                  ? `善胜 ${storyteller.goodWinRatePct}%`
                  : '待完结'}
              </Text>
              <Text style={styles.updatedLabel}>
                {storyteller.latestUpdatedLabel}
              </Text>
            </View>
          </Pressable>

          <Pressable
            testID={`plaza-bookmark-${storyteller.cleanHandle}`}
            accessibilityRole="button"
            accessibilityState={{ selected: bookmarked }}
            accessibilityLabel={
              bookmarked
                ? `取消收藏 ${storyteller.displayName}`
                : `收藏 ${storyteller.displayName}`
            }
            disabled={togglingBookmarkHandle === storyteller.cleanHandle}
            onPress={() =>
              void handleToggleBookmark(storyteller.cleanHandle, bookmarked)
            }
            style={({ pressed }) => [
              styles.bookmarkBtn,
              bookmarked ? styles.bookmarkBtnActive : null,
              pressed ? styles.rowPressed : null,
            ]}
          >
            <Bookmark
              size={16}
              strokeWidth={1.6}
              color={bookmarked ? COLORS.klein : COLORS.inkMuted}
              fill={bookmarked ? COLORS.klein : 'none'}
            />
          </Pressable>
        </View>

        {storyteller.replays.length > 0 ? (
          <View style={styles.replayList}>
            {storyteller.replays.map((replay, rIdx) => {
              const isEvil = replay.outcome === 'evil';
              const isOpening = openingReplayId === replay.id;
              const isForking = forkingReplayId === replay.id;
              return (
                <View
                  key={replay.id}
                  style={[
                    styles.replayCardShell,
                    isEvil ? styles.factionBarEvil : styles.factionBarGood,
                  ]}
                >
                  <Pressable
                    testID={`plaza-replay-${replay.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={replay.title}
                    onPress={() => void handleOpenReplay(replay)}
                    style={({ pressed }) => [
                      styles.replayCardMain,
                      pressed ? styles.rowPressed : null,
                    ]}
                  >
                    <View style={styles.replayBody}>
                      <Text style={styles.replayTitle} numberOfLines={1}>
                        {replay.title}
                      </Text>
                      <View style={styles.replayMetaLine}>
                        <Text style={styles.replayScriptTag}>
                          {replay.scriptName}
                        </Text>
                        {replay.editionType === 'custom' ? (
                          <Text style={styles.customEditionTag}>自制</Text>
                        ) : null}
                        <Text style={styles.metaDot}>·</Text>
                        <Text style={styles.replayNumeric}>
                          {replay.playerCount} 人
                        </Text>
                        <Text style={styles.metaDot}>·</Text>
                        <Text style={styles.replayDate}>{replay.dateLabel}</Text>
                      </View>
                    </View>

                    <View style={styles.replayRight}>
                      {isOpening ? (
                        <ActivityIndicator size="small" color={COLORS.klein} />
                      ) : (
                        <>
                          <Text
                            style={[
                              styles.outcomeText,
                              isEvil
                                ? styles.outcomeTextEvil
                                : styles.outcomeTextGood,
                            ]}
                          >
                            {replay.outcomeLabel}
                          </Text>
                          <ChevronRight
                            size={16}
                            color={COLORS.inkSecondary}
                            strokeWidth={1.6}
                          />
                        </>
                      )}
                    </View>
                  </Pressable>

                  <View style={styles.replayCardFooter}>
                    <Pressable
                      testID={
                        rIdx === 0
                          ? 'plaza-fork-match-btn'
                          : `plaza-fork-match-btn-${replay.id}`
                      }
                      accessibilityRole="button"
                      accessibilityLabel={`将 ${replay.title} 存为本地副本`}
                      disabled={isForking}
                      onPress={() => void handleForkReplay(replay)}
                      style={({ pressed }) => [
                        styles.forkMatchBtn,
                        pressed ? styles.rowPressed : null,
                      ]}
                    >
                      {isForking ? (
                        <ActivityIndicator size="small" color={COLORS.klein} />
                      ) : (
                        <Copy
                          size={13}
                          strokeWidth={1.6}
                          color={COLORS.klein}
                        />
                      )}
                      <Text style={styles.forkMatchBtnText}>
                        {isForking ? '正在保存…' : '存为本地副本'}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              );
            })}
          </View>
        ) : (
          <View style={styles.storytellerNoReplays}>
            <Text style={styles.storytellerNoReplaysText}>
              该说书人暂无可展示的公开对局摘要
            </Text>
          </View>
        )}
      </View>
    );
  };

  const renderCollapsedRow = (
    storyteller: PlazaStorytellerView,
    needsTopDivider: boolean,
  ) => {
    const bookmarked = isHandleBookmarked(
      storyteller.cleanHandle,
      storyteller.isBookmarked,
    );
    return (
      <View
        key={storyteller.id}
        style={[
          styles.collapsedRowWrap,
          needsTopDivider ? styles.collapsedRowDivider : null,
        ]}
      >
        <Pressable
          testID={`plaza-storyteller-spine-${storyteller.id}`}
          accessibilityRole="button"
          accessibilityLabel={`展开 ${storyteller.displayName} 的手札卷宗`}
          onPress={() => handleToggleStoryteller(storyteller.id)}
          style={({ pressed }) => [
            styles.collapsedRow,
            pressed ? styles.rowPressed : null,
          ]}
        >
          <UserAvatar
            size={36}
            avatarUrl={storyteller.avatarUrl}
            serverBaseUrl={auth.serverBaseUrl}
            displayName={storyteller.displayName}
            handle={storyteller.cleanHandle}
            testID={`plaza-avatar-${storyteller.cleanHandle}`}
          />

          <View style={styles.collapsedCenter}>
            <View style={styles.collapsedTopRow}>
              <Text style={styles.collapsedName} numberOfLines={1}>
                {storyteller.displayName}
              </Text>
              <Text style={styles.collapsedGuild} numberOfLines={1}>
                {storyteller.guildName}
              </Text>
            </View>
            <View style={styles.collapsedBottomRow}>
              <Text style={styles.collapsedScripts} numberOfLines={1}>
                {storyteller.favoriteScripts.join(' · ')}
              </Text>
              <Text style={styles.metaDot}>·</Text>
              <Text style={styles.collapsedHint}>
                {storyteller.replays.length} 局精选
              </Text>
            </View>
          </View>

          <View style={styles.collapsedRight}>
            <Text style={styles.collapsedCount}>
              {storyteller.publicMatchCount} 局
            </Text>
            <View style={styles.collapsedChevronRow}>
              <Text style={styles.collapsedTime}>
                {storyteller.latestUpdatedLabel}
              </Text>
              <ChevronDown
                size={16}
                color={COLORS.inkSecondary}
                strokeWidth={1.6}
              />
            </View>
          </View>
        </Pressable>

        <Pressable
          testID={`plaza-bookmark-${storyteller.cleanHandle}`}
          accessibilityRole="button"
          accessibilityState={{ selected: bookmarked }}
          accessibilityLabel={
            bookmarked
              ? `取消收藏 ${storyteller.displayName}`
              : `收藏 ${storyteller.displayName}`
          }
          disabled={togglingBookmarkHandle === storyteller.cleanHandle}
          onPress={() =>
            void handleToggleBookmark(storyteller.cleanHandle, bookmarked)
          }
          style={({ pressed }) => [
            styles.bookmarkBtn,
            bookmarked ? styles.bookmarkBtnActive : null,
            pressed ? styles.rowPressed : null,
          ]}
        >
          <Bookmark
            size={16}
            strokeWidth={1.6}
            color={bookmarked ? COLORS.klein : COLORS.inkMuted}
            fill={bookmarked ? COLORS.klein : 'none'}
          />
        </Pressable>
      </View>
    );
  };

  const renderEmptyOnlineState = (kind: 'storytellers' | 'timeline') => {
    if (liveLoading && !isLiveMode) {
      return (
        <View style={styles.emptyState} testID="plaza-live-loading">
          <ActivityIndicator size="small" color={COLORS.klein} />
          <Text style={styles.emptyHint}>正在同步全站公开复盘…</Text>
        </View>
      );
    }

    if (liveError && !isLiveMode) {
      return (
        <View style={styles.emptyState} testID="plaza-live-error">
          <Text style={styles.emptyTitle}>无法连接全站公开广场</Text>
          <Text style={styles.emptyHint}>{liveError}</Text>
          <View style={styles.emptyActionRow}>
            <Pressable
              testID="plaza-retry-btn"
              accessibilityRole="button"
              accessibilityLabel="重试"
              onPress={handleRefresh}
              style={[styles.emptyActionBtn, styles.emptyActionBtnAccent]}
            >
              <Text style={styles.emptyActionTextAccent}>重试</Text>
            </Pressable>
          </View>
        </View>
      );
    }

    if (bookmarkedOnly) {
      return (
        <View style={styles.emptyState} testID="plaza-bookmarked-empty">
          <Text style={styles.emptyTitle}>暂无已收藏说书人的公开记录</Text>
          <Text style={styles.emptyHint}>
            点击说书人右侧书签图标即可收藏，随时筛选关注的手札
          </Text>
          <View style={styles.emptyActionRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="查看全部说书人"
              onPress={() => setBookmarkedOnly(false)}
              style={styles.emptyActionBtn}
            >
              <Text style={styles.emptyActionText}>查看全部</Text>
            </Pressable>
          </View>
        </View>
      );
    }

    const isOnlineEmpty = isLiveMode && !normalizedQuery;
    if (isOnlineEmpty) {
      return (
        <View style={styles.emptyState} testID="plaza-empty-live">
          <Text style={styles.emptyTitle}>
            {kind === 'storytellers'
              ? '全站暂无公开说书人档案'
              : '全站暂无公开复盘记录'}
          </Text>
          <Text style={styles.emptyHint}>可稍后下拉刷新同步最新公开内容</Text>
          <View style={styles.emptyActionRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="刷新公开广场"
              onPress={handleRefresh}
              style={styles.emptyActionBtn}
            >
              <Text style={styles.emptyActionText}>刷新</Text>
            </Pressable>
          </View>
        </View>
      );
    }

    return (
      <View style={styles.emptyState}>
        <Text style={styles.emptyTitle}>
          {kind === 'storytellers'
            ? '未找到对应说书人卷宗'
            : '未检索到匹配复盘'}
        </Text>
        <Text style={styles.emptyHint}>
          {kind === 'storytellers'
            ? '请调整关键词或切换至时间视图'
            : '请更换说书人、剧本名或清空搜索词'}
        </Text>
      </View>
    );
  };

  const renderLoadMoreButton = (totalCount: number) => {
    const remaining = totalCount - visibleLimit;
    if (remaining <= 0) return null;
    return (
      <View style={styles.loadMoreWrap}>
        <Pressable
          testID="plaza-load-more-btn"
          accessibilityRole="button"
          accessibilityLabel={`展开更多，剩余 ${remaining} 项`}
          onPress={() => {
            triggerHaptic('selection');
            setVisibleLimit((prev) => prev + PLAZA_PAGE_SIZE);
          }}
          style={({ pressed }) => [
            styles.emptyActionBtn,
            pressed ? styles.rowPressed : null,
          ]}
        >
          <Text style={styles.emptyActionText}>
            展开更多（剩余 {remaining} 项）
          </Text>
        </Pressable>
      </View>
    );
  };

  const renderTimelineLoadMoreButton = () => {
    if (!canLoadMoreServerTimeline && !loadMoreError) return null;
    const remaining = Math.max(0, serverTotalMatches - activeTimeline.length);
    return (
      <View style={styles.loadMoreWrap}>
        {loadMoreError ? (
          <Text style={styles.loadMoreErrorText}>{loadMoreError}</Text>
        ) : null}
        <Pressable
          testID="plaza-load-more-btn"
          accessibilityRole="button"
          accessibilityLabel={
            loadingMoreTimeline
              ? '正在加载更多复盘'
              : `加载更多，剩余 ${remaining} 局`
          }
          disabled={loadingMoreTimeline}
          onPress={() => void handleLoadMoreTimeline()}
          style={({ pressed }) => [
            styles.emptyActionBtn,
            pressed && !loadingMoreTimeline ? styles.rowPressed : null,
          ]}
        >
          {loadingMoreTimeline ? (
            <View style={styles.loadMoreLoadingRow}>
              <ActivityIndicator size="small" color={COLORS.klein} />
              <Text style={styles.emptyActionText}>加载中…</Text>
            </View>
          ) : (
            <Text style={styles.emptyActionText}>
              {loadMoreError
                ? '重试加载更多'
                : remaining > 0
                  ? `加载更多（剩余 ${remaining} 局）`
                  : '加载更多'}
            </Text>
          )}
        </Pressable>
      </View>
    );
  };
  const renderTimelineMode = () => {
    if (filteredTimelineGroups.length === 0) {
      return renderEmptyOnlineState('timeline');
    }

    return (
      <View style={styles.timelineWrap} testID="plaza-timeline-list">
        <View pointerEvents="none" style={styles.timelineAxisLine} />

        {filteredTimelineGroups.map((group, gIdx) => (
          <View key={group.dateKey} style={styles.timelineGroup}>
            <View style={styles.timelineDateHeader}>
              <View style={styles.timelineNodeWrap}>
                <TimelineSquareNode accent={gIdx === 0} />
              </View>
              <Text style={styles.timelineDateLabel}>{group.dateHeading}</Text>
            </View>

            <View style={styles.timelineEntryStack}>
              {group.entries.map((entry) => {
                const isEvil = entry.outcome === 'evil';
                const isCustom = entry.editionType === 'custom';
                const isOpening = openingReplayId === entry.id;
                return (
                  <Pressable
                    key={entry.id}
                    testID={`plaza-timeline-entry-${entry.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={entry.title}
                    onPress={() => void handleOpenReplay(entry)}
                    style={({ pressed }) => [
                      styles.timelineEntryCard,
                      isEvil ? styles.factionBarEvil : styles.factionBarGood,
                      pressed ? styles.rowPressed : null,
                    ]}
                  >
                    <View style={styles.timelineEntryTop}>
                      <View style={styles.timelineScriptGroup}>
                        <Text style={styles.timelineScriptName}>
                          {entry.scriptName}
                        </Text>
                        {isCustom ? (
                          <Text style={styles.customEditionTag}>自制</Text>
                        ) : null}
                        <Text style={styles.metaDot}>·</Text>
                        <Text style={styles.timelineMetrics}>
                          {entry.playerCount} 人 · {entry.secondaryMetricLabel}
                        </Text>
                      </View>
                      {isOpening ? (
                        <ActivityIndicator size="small" color={COLORS.klein} />
                      ) : (
                        <Text
                          style={[
                            styles.outcomeText,
                            isEvil
                              ? styles.outcomeTextEvil
                              : styles.outcomeTextGood,
                          ]}
                        >
                          {entry.outcomeLabel}
                        </Text>
                      )}
                    </View>

                    <Text style={styles.timelineTitle} numberOfLines={2}>
                      {entry.title}
                    </Text>

                    <View style={styles.timelineFooter}>
                      <View style={styles.timelineAuthor}>
                        <UserAvatar
                          size={22}
                          avatarUrl={entry.storytellerAvatarUrl}
                          serverBaseUrl={auth.serverBaseUrl}
                          displayName={entry.storytellerName}
                          handle={entry.cleanHandle}
                          testID={`plaza-timeline-avatar-${entry.id}`}
                        />
                        <Text
                          style={styles.timelineAuthorText}
                          numberOfLines={1}
                        >
                          {entry.storytellerName}
                        </Text>
                      </View>
                      {entry.likeCount !== null && entry.viewCount !== null ? (
                        <View style={styles.timelineCounters}>
                          <View style={styles.counterItem}>
                            <Heart
                              size={16}
                              color={COLORS.inkMuted}
                              strokeWidth={1.6}
                            />
                            <Text style={styles.counterText}>
                              {entry.likeCount}
                            </Text>
                          </View>
                          <View style={styles.counterItem}>
                            <Eye
                              size={16}
                              color={COLORS.inkMuted}
                              strokeWidth={1.6}
                            />
                            <Text style={styles.counterText}>
                              {entry.viewCount}
                            </Text>
                          </View>
                        </View>
                      ) : (
                        <Text style={styles.counterText}>
                          {entry.storytellerHandle}
                        </Text>
                      )}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ))}
      </View>
    );
  };

  const headerMeta = !isLoggedIn
    ? teaser && teaser.totalPublicMatches > 0
      ? `${teaser.totalPublicMatches} 局公开`
      : undefined
    : viewMode === 'storytellers'
      ? `${filteredStorytellers.length} 位说书人`
      : `${filteredTimelineCount} 局复盘`;

  return (
    <View testID={testID ?? 'public-plaza-screen'} style={styles.root}>
      <CelestialBackdrop tone="light" />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingTop: Math.max(insets.top, SPACING.lg) },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={isPullRefreshing}
            onRefresh={handlePullRefresh}
            tintColor={COLORS.klein}
            colors={[COLORS.klein]}
          />
        }
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <SectionHeader
          title="公开广场"
          meta={headerMeta}
          style={styles.sectionHeader}
        />

        {!isLoggedIn ? (
          renderGuestInvitation()
        ) : (
          <>
            {/* Compact live status bar */}
            <View
              testID="plaza-status-banner"
              style={[
                styles.statusBanner,
                isLiveMode ? styles.statusBannerLive : styles.statusBannerDemo,
              ]}
            >
              <View style={styles.statusBannerTextWrap}>
                {liveLoading ? (
                  <ActivityIndicator size="small" color={COLORS.klein} />
                ) : null}
                <Text style={styles.statusBannerText} numberOfLines={2}>
                  {statusBannerText}
                </Text>
              </View>
              <Pressable
                testID="plaza-refresh-btn"
                accessibilityRole="button"
                accessibilityLabel="刷新公开广场"
                onPress={handleRefresh}
                disabled={liveLoading}
                style={({ pressed }) => [
                  styles.bannerSecondaryBtn,
                  pressed ? styles.rowPressed : null,
                ]}
              >
                <RefreshCw size={16} color={COLORS.ink} strokeWidth={1.6} />
                <Text style={styles.bannerSecondaryBtnText}>刷新</Text>
              </Pressable>
            </View>

            {/* Fork / Bookmark feedback strip */}
            {forkFeedback !== null ? (
              <View
                testID="plaza-fork-feedback-banner"
                style={styles.feedbackStrip}
              >
                <Text style={styles.feedbackStripText} numberOfLines={2}>
                  {forkFeedback}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="关闭提示"
                  onPress={() => setForkFeedback(null)}
                  hitSlop={8}
                >
                  <X size={15} color={COLORS.klein} strokeWidth={1.6} />
                </Pressable>
              </View>
            ) : null}

            {/* Lightweight feedback strip when fetching a live replay fails or is in flight */}
            {openingReplayId !== null ? (
              <View
                testID="plaza-live-loading-banner"
                style={styles.feedbackStrip}
              >
                <ActivityIndicator size="small" color={COLORS.klein} />
                <Text style={styles.feedbackStripText}>
                  正在载入云端复盘详情…
                </Text>
              </View>
            ) : null}
            {openMatchError !== null ? (
              <View
                testID="plaza-live-error-banner"
                style={[styles.feedbackStrip, styles.feedbackStripError]}
              >
                <Text style={styles.feedbackStripErrorText} numberOfLines={2}>
                  拉取复盘失败：{openMatchError}
                </Text>
                <View style={styles.errorBannerActions}>
                  {lastFailedReplay ? (
                    <Pressable
                      testID="plaza-open-match-retry-btn"
                      accessibilityRole="button"
                      accessibilityLabel="重试拉取复盘"
                      onPress={() => void handleOpenReplay(lastFailedReplay)}
                      style={({ pressed }) => [
                        styles.errorRetryBtn,
                        pressed ? styles.rowPressed : null,
                      ]}
                    >
                      <Text style={styles.errorRetryBtnText}>重试</Text>
                    </Pressable>
                  ) : null}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="关闭错误提示"
                    onPress={() => {
                      setOpenMatchError(null);
                      setLastFailedReplay(null);
                    }}
                    hitSlop={8}
                  >
                    <X size={16} color={COLORS.crimson} strokeWidth={1.6} />
                  </Pressable>
                </View>
              </View>
            ) : null}

            {/* Search input backed by debounced server query */}
            <View style={styles.searchBar}>
              <Search size={16} color={COLORS.inkSecondary} strokeWidth={1.6} />
              <TextInput
                testID="plaza-search-input"
                value={searchQuery}
                onChangeText={handleChangeSearch}
                placeholder="检索说书人、剧本或对局标题"
                placeholderTextColor={COLORS.inkMuted}
                style={styles.searchInput}
                returnKeyType="search"
                autoCorrect={false}
                autoCapitalize="none"
              />
              {isSearchSyncing ? (
                <ActivityIndicator
                  testID="plaza-search-loading"
                  size="small"
                  color={COLORS.klein}
                />
              ) : null}
              {searchQuery.length > 0 ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="清空检索词"
                  onPress={() => {
                    triggerHaptic('selection');
                    handleChangeSearch('');
                  }}
                  hitSlop={8}
                  style={styles.clearBtn}
                >
                  <X size={16} color={COLORS.inkSecondary} strokeWidth={1.6} />
                </Pressable>
              ) : null}
            </View>

            {/* Dual-segment view mode switch + Bookmarked filter chip */}
            <View style={styles.modeAndBookmarkRow}>
              <View
                onLayout={handleSegmentLayout}
                style={styles.entablatureSegmentShell}
              >
                {segmentWidth > 0 ? (
                  <Animated.View
                    pointerEvents="none"
                    style={[
                      styles.segmentActiveSlab,
                      {
                        width: segmentWidth / 2,
                        transform: [{ translateX: indicatorX }],
                      },
                    ]}
                  />
                ) : null}
                <Pressable
                  testID="plaza-mode-storytellers"
                  accessibilityRole="tab"
                  accessibilityState={{ selected: viewMode === 'storytellers' }}
                  onPress={() => handleChangeViewMode('storytellers')}
                  style={[
                    styles.segmentBtn,
                    segmentWidth === 0 && viewMode === 'storytellers'
                      ? styles.segmentBtnFallbackActive
                      : null,
                  ]}
                >
                  <Text
                    style={[
                      styles.segmentLabel,
                      viewMode === 'storytellers'
                        ? styles.segmentLabelActive
                        : null,
                    ]}
                  >
                    按说书人
                  </Text>
                </Pressable>
                <Pressable
                  testID="plaza-mode-timeline"
                  accessibilityRole="tab"
                  accessibilityState={{ selected: viewMode === 'timeline' }}
                  onPress={() => handleChangeViewMode('timeline')}
                  style={[
                    styles.segmentBtn,
                    styles.segmentBtnRightDivider,
                    segmentWidth === 0 && viewMode === 'timeline'
                      ? styles.segmentBtnFallbackActive
                      : null,
                  ]}
                >
                  <Text
                    style={[
                      styles.segmentLabel,
                      viewMode === 'timeline' ? styles.segmentLabelActive : null,
                    ]}
                  >
                    按时间看
                  </Text>
                </Pressable>
              </View>

              <Pressable
                testID="plaza-filter-bookmarked"
                accessibilityRole="button"
                accessibilityState={{ selected: bookmarkedOnly }}
                accessibilityLabel="仅看已收藏说书人"
                onPress={() => {
                  triggerHaptic('selection');
                  setBookmarkedOnly((prev) => !prev);
                  setVisibleLimit(PLAZA_PAGE_SIZE);
                }}
                style={({ pressed }) => [
                  styles.bookmarkedChip,
                  bookmarkedOnly ? styles.bookmarkedChipActive : null,
                  pressed ? styles.rowPressed : null,
                ]}
              >
                <Bookmark
                  size={13}
                  strokeWidth={1.6}
                  color={bookmarkedOnly ? '#FFFFFF' : COLORS.klein}
                  fill={bookmarkedOnly ? '#FFFFFF' : 'none'}
                />
                <Text
                  style={[
                    styles.bookmarkedChipText,
                    bookmarkedOnly ? styles.bookmarkedChipTextActive : null,
                  ]}
                >
                  {bookmarkedCount > 0 ? `已收藏 ${bookmarkedCount}` : '已收藏'}
                </Text>
              </Pressable>
            </View>

            {/* Main view body */}
            {viewMode === 'storytellers' ? (
              filteredStorytellers.length > 0 ? (
                <View
                  style={styles.storytellerList}
                  testID="plaza-storyteller-list"
                >
                  {filteredStorytellers
                    .slice(0, visibleLimit)
                    .map((storyteller, idx) => {
                      if (storyteller.id === effectiveExpandedId) {
                        return renderExpandedStoryteller(storyteller);
                      }
                      const prev = filteredStorytellers[idx - 1];
                      const prevWasExpanded =
                        prev !== undefined && prev.id === effectiveExpandedId;
                      return renderCollapsedRow(
                        storyteller,
                        idx > 0 && !prevWasExpanded,
                      );
                    })}
                  {renderLoadMoreButton(filteredStorytellers.length)}
                </View>
              ) : (
                renderEmptyOnlineState('storytellers')
              )
            ) : (
              <>
                {renderTimelineMode()}
                {renderTimelineLoadMoreButton()}
              </>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.canvas,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: SPACING.lg,
    paddingBottom: SPACING.xxl,
  },

  // Header
  sectionHeader: {
    marginBottom: SPACING.md,
  },

  // Single calm guest invitation card
  guestCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderLeftWidth: 3,
    borderLeftColor: COLORS.klein,
    borderRadius: RADII.sm,
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  guestHeadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  guestTitle: {
    flex: 1,
    fontFamily: FONTS.display,
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.ink,
  },
  guestTeaserCount: {
    fontFamily: FONTS.mono,
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    color: COLORS.klein,
  },
  guestDescription: {
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 20,
    color: COLORS.inkSecondary,
  },
  guestPrimaryBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    height: 40,
    backgroundColor: COLORS.klein,
    borderRadius: RADII.sm,
  },
  guestPrimaryBtnText: {
    fontFamily: FONTS.body,
    fontSize: 13,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  iconOnlyBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surface,
  },

  // Compact live status strip
  statusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
    marginBottom: SPACING.md,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderLeftWidth: 3,
    borderRadius: RADII.sm,
  },
  statusBannerLive: {
    borderLeftColor: COLORS.klein,
  },
  statusBannerDemo: {
    borderLeftColor: COLORS.inkMuted,
  },
  statusBannerTextWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  statusBannerText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
    color: COLORS.inkSecondary,
  },
  bannerSecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.sm,
    height: 32,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.sm,
  },
  bannerSecondaryBtnText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.ink,
  },

  // Lightweight live replay loading / error strip
  feedbackStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
    marginBottom: SPACING.md,
    backgroundColor: COLORS.kleinTint,
    borderWidth: 1,
    borderColor: COLORS.kleinHairline,
    borderLeftWidth: 3,
    borderLeftColor: COLORS.klein,
    borderRadius: RADII.sm,
  },
  feedbackStripError: {
    backgroundColor: COLORS.crimsonTint,
    borderColor: 'rgba(200, 29, 43, 0.28)',
    borderLeftColor: COLORS.crimson,
  },
  feedbackStripText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.klein,
  },
  feedbackStripErrorText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.crimson,
  },
  errorBannerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  errorRetryBtn: {
    paddingHorizontal: SPACING.sm,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.sm,
    backgroundColor: COLORS.crimson,
  },
  errorRetryBtnText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: '#FFFFFF',
  },

  // Search bar
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 40,
    paddingHorizontal: SPACING.md,
    backgroundColor: COLORS.surface,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    gap: SPACING.sm,
    marginBottom: SPACING.md,
  },
  searchInput: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 13,
    fontWeight: '400',
    color: COLORS.ink,
    paddingVertical: 0,
  },
  clearBtn: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Dual-segment filter bar + bookmarked chip
  modeAndBookmarkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    marginBottom: SPACING.lg,
  },
  entablatureSegmentShell: {
    flex: 1,
    position: 'relative',
    flexDirection: 'row',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.sm,
    overflow: 'hidden',
  },
  bookmarkedChip: {
    height: 38,
    paddingHorizontal: SPACING.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.kleinHairline,
    borderRadius: RADII.sm,
  },
  bookmarkedChipActive: {
    backgroundColor: COLORS.klein,
    borderColor: COLORS.klein,
  },
  bookmarkedChipText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    color: COLORS.klein,
  },
  bookmarkedChipTextActive: {
    color: '#FFFFFF',
  },
  segmentActiveSlab: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    backgroundColor: COLORS.klein,
  },
  segmentBtn: {
    flex: 1,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentBtnRightDivider: {
    borderLeftWidth: 1,
    borderLeftColor: COLORS.hairline,
  },
  segmentBtnFallbackActive: {
    backgroundColor: COLORS.klein,
  },
  segmentLabel: {
    fontFamily: FONTS.body,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.ink,
  },
  segmentLabelActive: {
    color: '#FFFFFF',
  },

  // Storyteller list
  storytellerList: {
    gap: 0,
  },
  expandedSection: {
    paddingTop: SPACING.md,
    paddingBottom: SPACING.lg,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
    marginBottom: SPACING.sm,
  },
  expandedHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.sm,
    paddingBottom: SPACING.md,
  },
  expandedHeaderBtn: {
    flex: 1,
    gap: SPACING.sm,
  },
  bookmarkBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surface,
    flexShrink: 0,
  },
  bookmarkBtnActive: {
    borderColor: COLORS.kleinHairline,
    backgroundColor: COLORS.kleinTint,
  },
  expandedTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  expandedNameGroup: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  expandedName: {
    ...TYPOGRAPHY.cardTitle,
    color: COLORS.ink,
    flexShrink: 1,
  },
  expandedGuild: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '400',
    color: COLORS.inkMuted,
    flexShrink: 1,
  },
  expandedSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: SPACING.xs,
  },
  expandedScripts: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '400',
    color: COLORS.inkSecondary,
    flexShrink: 1,
  },
  metaDot: {
    fontSize: 11,
    color: COLORS.inkMuted,
  },
  numericMeta: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    color: COLORS.ink,
  },
  numericMetaGood: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    color: COLORS.klein,
  },
  updatedLabel: {
    marginLeft: 'auto',
    fontFamily: FONTS.body,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
    color: COLORS.inkMuted,
  },

  // Replay cards: hairline outer frame + 3px left Klein/Crimson faction bar
  replayList: {
    gap: SPACING.sm,
  },
  replayCardShell: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderLeftWidth: 3,
    overflow: 'hidden',
  },
  replayCardMain: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.md,
    gap: SPACING.md,
  },
  replayCardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
  },
  forkMatchBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.sm,
    height: 28,
    borderWidth: 1,
    borderColor: COLORS.kleinHairline,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surface,
  },
  forkMatchBtnText: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.klein,
  },
  factionBarGood: {
    borderLeftColor: COLORS.klein,
  },
  factionBarEvil: {
    borderLeftColor: COLORS.crimson,
  },
  replayBody: {
    flex: 1,
    gap: SPACING.xs,
  },
  replayTitle: {
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 20,
    fontWeight: '600',
    color: COLORS.ink,
  },
  replayMetaLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  replayScriptTag: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.ink,
  },
  customEditionTag: {
    fontFamily: FONTS.body,
    fontSize: 10,
    fontWeight: '600',
    color: COLORS.loric,
    borderWidth: 1,
    borderColor: COLORS.loric,
    borderRadius: RADII.xs,
    paddingHorizontal: SPACING.xs,
    paddingVertical: 0,
  },
  replayNumeric: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
    color: COLORS.inkSecondary,
  },
  replayDate: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
    color: COLORS.inkMuted,
  },
  replayRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  outcomeText: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '700',
  },
  outcomeTextGood: {
    color: COLORS.klein,
  },
  outcomeTextEvil: {
    color: COLORS.crimson,
  },
  storytellerNoReplays: {
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.md,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.elevated,
    borderRadius: RADII.sm,
  },
  storytellerNoReplaysText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.inkMuted,
  },

  // Collapsed storyteller rows
  collapsedRowWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingVertical: SPACING.xs,
  },
  collapsedRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.xs,
    gap: SPACING.sm,
  },
  collapsedRowDivider: {
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
  },
  collapsedCenter: {
    flex: 1,
    gap: SPACING.xs,
  },
  collapsedTopRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: SPACING.sm,
  },
  collapsedName: {
    fontFamily: FONTS.display,
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.ink,
    flexShrink: 1,
  },
  collapsedGuild: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '400',
    color: COLORS.inkMuted,
    flexShrink: 1,
  },
  collapsedBottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  collapsedScripts: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '400',
    color: COLORS.inkSecondary,
    flexShrink: 1,
  },
  collapsedHint: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontVariant: ['tabular-nums'],
    color: COLORS.inkMuted,
  },
  collapsedRight: {
    alignItems: 'flex-end',
    gap: SPACING.xs,
  },
  collapsedCount: {
    fontFamily: FONTS.mono,
    fontSize: 13,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    color: COLORS.ink,
  },
  collapsedChevronRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  collapsedTime: {
    fontFamily: FONTS.body,
    fontSize: 10,
    fontVariant: ['tabular-nums'],
    color: COLORS.inkMuted,
  },

  rowPressed: {
    opacity: 0.78,
  },

  // Timeline mode
  timelineWrap: {
    position: 'relative',
    paddingLeft: SPACING.xl,
  },
  timelineAxisLine: {
    position: 'absolute',
    top: SPACING.sm,
    bottom: SPACING.md,
    left: 4.5,
    width: 1,
    backgroundColor: COLORS.hairline,
  },
  timelineGroup: {
    marginBottom: SPACING.lg,
  },
  timelineDateHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.sm,
    marginLeft: -SPACING.xl,
    gap: SPACING.md,
  },
  timelineNodeWrap: {
    width: 10,
    height: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timelineDateLabel: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    color: COLORS.ink,
  },
  timelineEntryStack: {
    gap: SPACING.sm,
  },
  timelineEntryCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderLeftWidth: 3,
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.md,
    gap: SPACING.sm,
  },
  timelineEntryTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  timelineScriptGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    flexShrink: 1,
  },
  timelineScriptName: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.ink,
  },
  timelineMetrics: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
    color: COLORS.inkMuted,
  },
  timelineTitle: {
    fontFamily: FONTS.body,
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 20,
    color: COLORS.ink,
  },
  timelineFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  timelineAuthor: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    flex: 1,
  },
  timelineAuthorText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.inkSecondary,
  },
  timelineCounters: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  counterItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  counterText: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
    color: COLORS.inkMuted,
  },

  // Empty state
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACING.xxxl,
    gap: SPACING.sm,
  },
  emptyTitle: {
    fontFamily: FONTS.display,
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  emptyHint: {
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.inkMuted,
    textAlign: 'center',
  },
  emptyActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    marginTop: SPACING.sm,
  },
  emptyActionBtn: {
    paddingHorizontal: SPACING.md,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.sm,
  },
  emptyActionBtnAccent: {
    backgroundColor: COLORS.klein,
    borderColor: COLORS.klein,
  },
  emptyActionText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.ink,
  },
  emptyActionTextAccent: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  loadMoreWrap: {
    marginTop: SPACING.md,
    alignItems: 'center',
    gap: SPACING.xs,
  },
  loadMoreLoadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  loadMoreErrorText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.crimson,
  },
});
