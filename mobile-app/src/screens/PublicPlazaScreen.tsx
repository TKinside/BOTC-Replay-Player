import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Pressable,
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
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Eye,
  Feather,
  Heart,
  LogIn,
  RefreshCw,
  Search,
  X,
} from 'lucide-react-native';
import {
  fetchPublicMatches,
  fetchPublicProfileMatch,
  fetchPublicStorytellers,
  fetchPublicTeaser,
  type PublicMatchesFeedResponse,
  type PublicPlazaTeaserResponse,
  type PublicStorytellersFeedResponse,
} from '../api/mobileApiClient';
import {
  CelestialBackdrop,
  SectionHeader,
} from '../components/TarotPrimitives';
import type { Match } from '../core/sharedEngine';
import {
  PREVIEW_ARCHIVE_MATCHES,
  PREVIEW_STORYTELLERS,
  PREVIEW_TIMELINE_ENTRIES,
  type PreviewTimelineEntry,
} from '../data/previewFixtures';
import {
  HOROLOGY_SPRINGS,
  USE_NATIVE_DRIVER,
  useReducedMotionPref,
} from '../motion/horologyMotion';
import { useAuthSync } from '../storage/authSyncStore';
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
  handle: string;
  displayName: string;
  guildName: string;
  publicMatchCount: number;
  goodWinRatePct: number;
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
  dateKey: string;
  dateHeading: string;
  likeCount: number | null;
  viewCount: number | null;
  liveHandle?: string;
  liveClientId?: string;
}

type PublicStorytellerFolioItem =
  PublicStorytellersFeedResponse['items'][number];
type PublicMatchFeedItem = PublicMatchesFeedResponse['items'][number];

interface PlazaLiveFetchState {
  requestKey: string | null;
  storytellers: PlazaStorytellerView[] | null;
  timeline: PlazaTimelineEntryView[] | null;
  totals: { storytellers: number; matches: number } | null;
  error: string | null;
}

const INITIAL_LIVE_FETCH_STATE: PlazaLiveFetchState = {
  requestKey: null,
  storytellers: null,
  timeline: null,
  totals: null,
  error: null,
};

interface TimelineGroup {
  dateKey: string;
  dateHeading: string;
  entries: PlazaTimelineEntryView[];
}

const ROMAN_NUMERALS = [
  'I',
  'II',
  'III',
  'IV',
  'V',
  'VI',
  'VII',
  'VIII',
  'IX',
  'X',
  'XI',
  'XII',
] as const;

const OFFICIAL_SCRIPT_NAMES = new Set<string>([
  '暗流涌动',
  '梦殒春宵',
  '黯月初升',
  'Trouble Brewing',
  'Sects & Violets',
  'Bad Moon Rising',
]);

const STORYTELLER_ARCHIVE_PAIRING: Record<string, string[]> = {
  'st-laolin': ['archive-tb-01'],
  'st-qingdeng': ['archive-snv-02'],
  'st-ahuai': ['archive-bmr-03'],
  'st-hechuan': ['archive-tb-04', 'archive-snv-05'],
};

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

function derivePreviewTimelineDateBucket(entry: PreviewTimelineEntry): {
  dateKey: string;
  dateHeading: string;
} {
  const slugDate = /(\d{2})(\d{2})$/.exec(entry.shareSlug);
  if (slugDate) {
    const month = Number(slugDate[1]);
    const day = Number(slugDate[2]);
    return {
      dateKey: `${month}-${day}`,
      dateHeading: `${month} 月 ${day} 日 · ${entry.publishedAtLabel}`,
    };
  }
  return {
    dateKey: entry.publishedAtLabel,
    dateHeading: entry.publishedAtLabel,
  };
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

function buildPreviewStorytellerReplays(storytellerId: string): FolioReplayRow[] {
  const fromTimeline: FolioReplayRow[] = PREVIEW_TIMELINE_ENTRIES.filter(
    (entry) => entry.storytellerId === storytellerId,
  ).map((entry) => ({
    id: entry.id,
    title: entry.title,
    scriptName: entry.scriptName,
    editionType: entry.editionType,
    playerCount: entry.playerCount,
    outcome:
      entry.outcome === 'evil'
        ? 'evil'
        : entry.outcome === 'good'
          ? 'good'
          : 'ongoing',
    outcomeLabel: entry.outcomeLabel,
    dateLabel: entry.publishedAtLabel,
  }));

  const pairedIds = STORYTELLER_ARCHIVE_PAIRING[storytellerId] ?? [];
  const fromArchive: FolioReplayRow[] = pairedIds
    .map((id) => PREVIEW_ARCHIVE_MATCHES.find((m) => m.id === id))
    .filter((m): m is NonNullable<typeof m> => Boolean(m))
    .map((m) => {
      const winner = m.outcome?.winner === 'evil' ? 'evil' : 'good';
      return {
        id: m.id,
        title: m.title ?? m.script.name,
        scriptName: m.script.name,
        editionType: 'official',
        playerCount: m.players.length,
        outcome: winner,
        outcomeLabel: winner === 'good' ? '善良胜' : '邪恶胜',
        dateLabel: formatArchiveDateLabel(m.createdAt),
      };
    });

  return [...fromTimeline, ...fromArchive].slice(0, 3);
}

function buildPreviewStorytellers(): PlazaStorytellerView[] {
  return PREVIEW_STORYTELLERS.map((st) => ({
    id: st.id,
    handle: st.handle,
    displayName: st.displayName,
    guildName: st.guildName,
    publicMatchCount: st.publicMatchCount,
    goodWinRatePct: st.goodWinRatePct,
    latestUpdatedLabel: st.latestUpdatedLabel,
    favoriteScripts: st.favoriteScripts,
    replays: buildPreviewStorytellerReplays(st.id),
  }));
}

function buildPreviewTimelineEntries(): PlazaTimelineEntryView[] {
  return PREVIEW_TIMELINE_ENTRIES.map((entry) => {
    const { dateKey, dateHeading } = derivePreviewTimelineDateBucket(entry);
    return {
      id: entry.id,
      title: entry.title,
      scriptName: entry.scriptName,
      editionType: entry.editionType,
      playerCount: entry.playerCount,
      secondaryMetricLabel: `${entry.nightCount}夜`,
      outcome:
        entry.outcome === 'evil'
          ? 'evil'
          : entry.outcome === 'good'
            ? 'good'
            : 'ongoing',
      outcomeLabel: entry.outcomeLabel,
      storytellerName: entry.storytellerName,
      storytellerHandle: entry.storytellerHandle,
      dateKey,
      dateHeading,
      likeCount: entry.likeCount,
      viewCount: entry.viewCount,
    };
  });
}

function mapLiveStorytellers(
  items: readonly PublicStorytellerFolioItem[],
): PlazaStorytellerView[] {
  return items.map((item) => {
    const cleanHandle = item.handle.replace(/^@+/, '');
    const decided = item.goodWins + item.evilWins;
    const goodWinRatePct =
      decided > 0 ? Math.round((item.goodWins / decided) * 100) : 50;
    const favoriteScripts =
      item.topScripts.length > 0
        ? item.topScripts.slice(0, 3).map((s) => s.scriptName)
        : ['公开手札'];

    const replays: FolioReplayRow[] = item.previewMatches.map((m) => {
      const { outcome, outcomeLabel } = mapWinnerToOutcome(m.winner);
      return {
        id: `${cleanHandle}-${m.clientId}`,
        title: m.title?.trim() || m.scriptName,
        scriptName: m.scriptName,
        editionType: inferEditionType(m.scriptName),
        playerCount: m.playerCount,
        outcome,
        outcomeLabel,
        dateLabel: formatRelativeOrDate(m.updatedAt),
        liveHandle: cleanHandle,
        liveClientId: m.clientId,
      };
    });

    return {
      id: cleanHandle,
      handle: `@${cleanHandle}`,
      displayName: item.displayName.trim() || cleanHandle,
      guildName:
        item.groupBadge?.label ||
        item.folioTitle?.trim() ||
        `@${cleanHandle}`,
      publicMatchCount: item.publicMatchCount,
      goodWinRatePct,
      latestUpdatedLabel: formatRelativeOrDate(item.latestUpdatedAt),
      favoriteScripts,
      replays,
    };
  });
}

function mapLiveTimelineEntries(
  items: readonly PublicMatchFeedItem[],
): PlazaTimelineEntryView[] {
  return items.map((item) => {
    const cleanHandle = item.author.handle.replace(/^@+/, '');
    const { outcome, outcomeLabel } = mapWinnerToOutcome(item.winner);
    const { dateKey, dateHeading } = deriveLiveDateBucket(
      item.updatedAt || item.createdAt,
    );
    return {
      id: `${cleanHandle}-${item.clientId}`,
      title: item.title?.trim() || item.scriptName,
      scriptName: item.scriptName,
      editionType: inferEditionType(item.scriptName),
      playerCount: item.playerCount,
      secondaryMetricLabel: `${item.eventCount}条记录`,
      outcome,
      outcomeLabel,
      storytellerName: item.author.displayName.trim() || cleanHandle,
      storytellerHandle: `@${cleanHandle}`,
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
  const [lastInitialQuery, setLastInitialQuery] = useState(
    normalizedInitialQuery,
  );
  if (normalizedInitialQuery !== lastInitialQuery) {
    setLastInitialQuery(normalizedInitialQuery);
    setSearchQuery(normalizedInitialQuery);
  }
  const [expandedId, setExpandedId] = useState<string | null>(
    PREVIEW_STORYTELLERS[0]?.id ?? null,
  );
  const [segmentWidth, setSegmentWidth] = useState(0);
  const [indicatorX] = useState(() => new Animated.Value(0));
  const indicatorInitializedRef = useRef(false);
  const indicatorAnimRef = useRef<Animated.CompositeAnimation | null>(null);

  const [refreshNonce, setRefreshNonce] = useState(0);
  const [forceDemoPreview, setForceDemoPreview] = useState(false);
  const [liveState, setLiveState] = useState<PlazaLiveFetchState>(
    INITIAL_LIVE_FETCH_STATE,
  );
  const [teaser, setTeaser] = useState<PublicPlazaTeaserResponse | null>(null);

  const [openingReplayId, setOpeningReplayId] = useState<string | null>(null);
  const [openMatchError, setOpenMatchError] = useState<string | null>(null);
  const openMatchAbortRef = useRef<AbortController | null>(null);

  const isLoggedIn = Boolean(auth.user && auth.sessionToken);
  const activeRequestKey =
    isLoggedIn && auth.sessionToken
      ? `${auth.serverBaseUrl}::${auth.sessionToken}::${refreshNonce}`
      : null;
  const normalizedQuery = searchQuery.trim().toLowerCase();

  const previewStorytellers = useMemo(() => buildPreviewStorytellers(), []);
  const previewTimeline = useMemo(() => buildPreviewTimelineEntries(), []);

  useEffect(() => {
    return () => {
      openMatchAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    if (activeRequestKey && auth.sessionToken) {
      const token = auth.sessionToken;
      const reqKey = activeRequestKey;

      void Promise.all([
        fetchPublicStorytellers(auth.serverBaseUrl, token, undefined, {
          signal: controller.signal,
        }),
        fetchPublicMatches(
          auth.serverBaseUrl,
          token,
          { pageSize: 40 },
          { signal: controller.signal },
        ),
      ])
        .then(([storytellersRes, matchesRes]) => {
          if (!active) return;
          const mappedStorytellers = mapLiveStorytellers(
            storytellersRes.items ?? [],
          );
          const mappedTimeline = mapLiveTimelineEntries(matchesRes.items ?? []);
          setLiveState({
            requestKey: reqKey,
            storytellers: mappedStorytellers,
            timeline: mappedTimeline,
            totals: {
              storytellers:
                storytellersRes.totalStorytellers ?? mappedStorytellers.length,
              matches: matchesRes.total ?? mappedTimeline.length,
            },
            error: null,
          });
        })
        .catch((err: unknown) => {
          if (!active || isAbortError(err)) return;
          setLiveState({
            requestKey: reqKey,
            storytellers: null,
            timeline: null,
            totals: null,
            error:
              err instanceof Error ? err.message : '无法连接全站公开广场',
          });

          void fetchPublicTeaser(auth.serverBaseUrl, {
            signal: controller.signal,
          })
            .then((teaserRes) => {
              if (!active) return;
              setTeaser(teaserRes);
            })
            .catch(() => {
              // Silent degrade when offline
            });
        });
    } else {
      void fetchPublicTeaser(auth.serverBaseUrl, { signal: controller.signal })
        .then((teaserRes) => {
          if (!active) return;
          setTeaser(teaserRes);
        })
        .catch(() => {
          // Silent degrade when offline or server unreachable
        });
    }

    return () => {
      active = false;
      controller.abort();
    };
  }, [activeRequestKey, auth.serverBaseUrl, auth.sessionToken]);

  const liveLoading =
    activeRequestKey !== null && liveState.requestKey !== activeRequestKey;
  const liveReadyForCurrent =
    activeRequestKey !== null && liveState.requestKey === activeRequestKey;
  const liveStorytellers = liveReadyForCurrent ? liveState.storytellers : null;
  const liveTimeline = liveReadyForCurrent ? liveState.timeline : null;
  const liveTotals = liveReadyForCurrent ? liveState.totals : null;
  const liveError = liveReadyForCurrent ? liveState.error : null;

  const isLiveMode =
    isLoggedIn &&
    !forceDemoPreview &&
    liveStorytellers !== null &&
    liveTimeline !== null;

  const activeStorytellers = isLiveMode ? liveStorytellers : previewStorytellers;
  const activeTimeline = isLiveMode ? liveTimeline : previewTimeline;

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

  const filteredStorytellers = useMemo(() => {
    if (!normalizedQuery) return activeStorytellers;
    return activeStorytellers.filter((storyteller) => {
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
  }, [activeStorytellers, normalizedQuery]);

  const effectiveExpandedId = useMemo(() => {
    if (expandedId === null) return null;
    const stillVisible = filteredStorytellers.some(
      (item) => item.id === expandedId,
    );
    if (stillVisible) return expandedId;
    return filteredStorytellers[0]?.id ?? null;
  }, [expandedId, filteredStorytellers]);

  const filteredTimelineGroups = useMemo<TimelineGroup[]>(() => {
    const matched = normalizedQuery
      ? activeTimeline.filter(
          (entry) =>
            entry.title.toLowerCase().includes(normalizedQuery) ||
            entry.scriptName.toLowerCase().includes(normalizedQuery) ||
            entry.storytellerName.toLowerCase().includes(normalizedQuery) ||
            entry.storytellerHandle.toLowerCase().includes(normalizedQuery),
        )
      : activeTimeline;

    const groups: TimelineGroup[] = [];
    const byKey = new Map<string, TimelineGroup>();
    for (const entry of matched) {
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
  }, [activeTimeline, normalizedQuery]);

  const filteredTimelineCount = useMemo(
    () => filteredTimelineGroups.reduce((sum, g) => sum + g.entries.length, 0),
    [filteredTimelineGroups],
  );

  const handleRefresh = useCallback(() => {
    setOpenMatchError(null);
    setForceDemoPreview(false);
    setRefreshNonce((n) => n + 1);
  }, []);

  const handleToggleStoryteller = (id: string) => {
    setExpandedId((prev) => (prev === id ? null : id));
  };

  const handleOpenReplay = useCallback(
    async (target: {
      id: string;
      liveHandle?: string;
      liveClientId?: string;
    }) => {
      if (target.liveHandle && target.liveClientId) {
        openMatchAbortRef.current?.abort();
        const controller = new AbortController();
        openMatchAbortRef.current = controller;
        setOpeningReplayId(target.id);
        setOpenMatchError(null);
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
      onOpenMatch?.(target.id);
    },
    [auth.serverBaseUrl, auth.sessionToken, onOpenLiveMatch, onOpenMatch],
  );

  const statusBannerText = useMemo(() => {
    if (isLoggedIn) {
      if (liveLoading) {
        return '正在同步全站实时公开复盘…';
      }
      if (forceDemoPreview) {
        return '演示档案 · 当前为精选离线样本';
      }
      if (isLiveMode && liveTotals) {
        return `实时广场 · 全站 ${liveTotals.storytellers} 位说书人 · ${liveTotals.matches} 局公开复盘`;
      }
      if (liveError) {
        return '演示档案 · 实时广场暂不可用，已切换本地演示';
      }
    }
    if (teaser && teaser.totalPublicMatches > 0) {
      return `演示档案 · 全站已公开 ${teaser.totalStorytellers} 位说书人 / ${teaser.totalPublicMatches} 局 · 登录同步实时数据`;
    }
    return '演示档案 · 登录同步全站实时公开复盘';
  }, [
    forceDemoPreview,
    isLiveMode,
    isLoggedIn,
    liveError,
    liveLoading,
    liveTotals,
    teaser,
  ]);

  const renderExpandedStoryteller = (
    storyteller: PlazaStorytellerView,
    index: number,
  ) => {
    const numeral = ROMAN_NUMERALS[index] ?? String(index + 1);
    return (
      <View
        key={storyteller.id}
        testID={`plaza-storyteller-expanded-${storyteller.id}`}
        style={styles.expandedSection}
      >
        {/* Architectural entablature header tap area to collapse */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`收起 ${storyteller.displayName}`}
          onPress={() => handleToggleStoryteller(storyteller.id)}
          style={styles.expandedHeaderBtn}
        >
          <View style={styles.expandedTitleRow}>
            <View style={styles.expandedNameGroup}>
              <View style={styles.numeralStampActive}>
                <Text style={styles.expandedNumeral}>{numeral}</Text>
              </View>
              <Text style={styles.expandedName} numberOfLines={1}>
                {storyteller.displayName}
              </Text>
              <Text style={styles.expandedGuild} numberOfLines={1}>
                {storyteller.guildName}
              </Text>
            </View>
            <ChevronUp size={16} color={COLORS.klein} strokeWidth={1.8} />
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
              善胜 {storyteller.goodWinRatePct}%
            </Text>
            <Text style={styles.updatedLabel}>
              {storyteller.latestUpdatedLabel}
            </Text>
          </View>
        </Pressable>

        {/* Individual architectural replay cards with 1px ink frame + left faction bar */}
        {storyteller.replays.length > 0 ? (
          <View style={styles.replayList}>
            {storyteller.replays.map((replay) => {
              const isEvil = replay.outcome === 'evil';
              const isOpening = openingReplayId === replay.id;
              return (
                <Pressable
                  key={replay.id}
                  testID={`plaza-replay-${replay.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={replay.title}
                  onPress={() => void handleOpenReplay(replay)}
                  style={({ pressed }) => [
                    styles.replayCard,
                    isEvil ? styles.factionBarEvil : styles.factionBarGood,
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
                          size={14}
                          color={COLORS.ink}
                          strokeWidth={1.6}
                        />
                      </>
                    )}
                  </View>
                </Pressable>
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
    index: number,
    needsTopDivider: boolean,
  ) => {
    const numeral = ROMAN_NUMERALS[index] ?? String(index + 1);

    return (
      <Pressable
        key={storyteller.id}
        testID={`plaza-storyteller-spine-${storyteller.id}`}
        accessibilityRole="button"
        accessibilityLabel={`展开 ${storyteller.displayName} 的手札卷宗`}
        onPress={() => handleToggleStoryteller(storyteller.id)}
        style={({ pressed }) => [
          styles.collapsedRow,
          needsTopDivider ? styles.collapsedRowDivider : null,
          pressed ? styles.rowPressed : null,
        ]}
      >
        <View style={styles.numeralStamp}>
          <Text style={styles.collapsedNumeral}>{numeral}</Text>
        </View>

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
              size={14}
              color={COLORS.inkSecondary}
              strokeWidth={1.6}
            />
          </View>
        </View>
      </Pressable>
    );
  };

  const renderEmptyOnlineState = (kind: 'storytellers' | 'timeline') => {
    const isOnlineEmpty = isLiveMode && !normalizedQuery;
    if (isOnlineEmpty) {
      return (
        <View style={styles.emptyState} testID="plaza-empty-live">
          <Text style={styles.emptyTitle}>
            {kind === 'storytellers'
              ? '全站暂无公开说书人档案'
              : '全站暂无公开复盘记录'}
          </Text>
          <Text style={styles.emptyHint}>
            可稍后刷新同步，或切换查看本地精选演示档案
          </Text>
          <View style={styles.emptyActionRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="刷新公开广场"
              onPress={handleRefresh}
              style={styles.emptyActionBtn}
            >
              <Text style={styles.emptyActionText}>刷新</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="查看演示档案"
              onPress={() => setForceDemoPreview(true)}
              style={[styles.emptyActionBtn, styles.emptyActionBtnAccent]}
            >
              <Text style={styles.emptyActionTextAccent}>查看演示档案</Text>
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
            ? '请调整关键词或切换至时间编年视图'
            : '请更换说书人、剧本名或清空搜索词'}
        </Text>
      </View>
    );
  };

  const renderTimelineMode = () => {
    if (filteredTimelineGroups.length === 0) {
      return renderEmptyOnlineState('timeline');
    }

    return (
      <View style={styles.timelineWrap} testID="plaza-timeline-list">
        {/* Continuous 1px charcoal architectural axis */}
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
                          {entry.playerCount}人 · {entry.secondaryMetricLabel}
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
                        <Feather
                          size={11}
                          color={COLORS.inkSecondary}
                          strokeWidth={1.6}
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
                              size={11}
                              color={COLORS.inkMuted}
                              strokeWidth={1.6}
                            />
                            <Text style={styles.counterText}>
                              {entry.likeCount}
                            </Text>
                          </View>
                          <View style={styles.counterItem}>
                            <Eye
                              size={11}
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

  return (
    <View testID={testID ?? 'public-plaza-screen'} style={styles.root}>
      <CelestialBackdrop tone="light" />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingTop: Math.max(insets.top, 14) },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* Architectural entablature triglyph header */}
        <SectionHeader
          title="公开广场"
          meta={
            viewMode === 'storytellers'
              ? `${filteredStorytellers.length} 位说书人`
              : `${filteredTimelineCount} 局复盘`
          }
          style={styles.sectionHeader}
        />

        {/* Architectural data source banner (Live / Demo / Offline) */}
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
          <View style={styles.statusBannerActions}>
            {!isLoggedIn && onRequireLogin ? (
              <Pressable
                testID="plaza-login-btn"
                accessibilityRole="button"
                accessibilityLabel="登录同步实时公开复盘"
                onPress={onRequireLogin}
                style={({ pressed }) => [
                  styles.bannerPrimaryBtn,
                  pressed ? styles.rowPressed : null,
                ]}
              >
                <LogIn size={12} color="#FFFFFF" strokeWidth={1.8} />
                <Text style={styles.bannerPrimaryBtnText}>登录</Text>
              </Pressable>
            ) : null}
            {isLoggedIn && forceDemoPreview ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="返回实时广场"
                onPress={() => setForceDemoPreview(false)}
                style={({ pressed }) => [
                  styles.bannerSecondaryBtn,
                  pressed ? styles.rowPressed : null,
                ]}
              >
                <Text style={styles.bannerSecondaryBtnText}>实时</Text>
              </Pressable>
            ) : null}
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
              <RefreshCw size={12} color={COLORS.ink} strokeWidth={1.7} />
              <Text style={styles.bannerSecondaryBtnText}>刷新</Text>
            </Pressable>
          </View>
        </View>

        {/* Lightweight feedback strip when fetching a live replay fails or is in flight */}
        {openingReplayId !== null ? (
          <View testID="plaza-live-loading-banner" style={styles.feedbackStrip}>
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
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="关闭错误提示"
              onPress={() => setOpenMatchError(null)}
              hitSlop={8}
            >
              <X size={13} color={COLORS.crimson} strokeWidth={1.8} />
            </Pressable>
          </View>
        ) : null}

        {/* Crisp marble search input */}
        <View style={styles.searchBar}>
          <Search size={15} color={COLORS.inkSecondary} strokeWidth={1.6} />
          <TextInput
            testID="plaza-search-input"
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="检索说书人、剧本或对局标题"
            placeholderTextColor={COLORS.inkMuted}
            style={styles.searchInput}
            returnKeyType="search"
            autoCorrect={false}
            autoCapitalize="none"
          />
          {searchQuery.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="清空检索词"
              onPress={() => setSearchQuery('')}
              hitSlop={8}
              style={styles.clearBtn}
            >
              <X size={14} color={COLORS.ink} strokeWidth={1.8} />
            </Pressable>
          ) : null}
        </View>

        {/* Architectural entablature dual-segment filter bar */}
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
            onPress={() => setViewMode('storytellers')}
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
                viewMode === 'storytellers' ? styles.segmentLabelActive : null,
              ]}
            >
              按说书人
            </Text>
          </Pressable>
          <Pressable
            testID="plaza-mode-timeline"
            accessibilityRole="tab"
            accessibilityState={{ selected: viewMode === 'timeline' }}
            onPress={() => setViewMode('timeline')}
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

        {/* Main view body */}
        {viewMode === 'storytellers' ? (
          filteredStorytellers.length > 0 ? (
            <View style={styles.storytellerList} testID="plaza-storyteller-list">
              {filteredStorytellers.map((storyteller, idx) => {
                if (storyteller.id === effectiveExpandedId) {
                  return renderExpandedStoryteller(storyteller, idx);
                }
                const prev = filteredStorytellers[idx - 1];
                const prevWasExpanded =
                  prev !== undefined && prev.id === effectiveExpandedId;
                return renderCollapsedRow(
                  storyteller,
                  idx,
                  idx > 0 && !prevWasExpanded,
                );
              })}
            </View>
          ) : (
            renderEmptyOnlineState('storytellers')
          )
        ) : (
          renderTimelineMode()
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
    paddingBottom: 28,
  },

  // Header
  sectionHeader: {
    marginBottom: SPACING.sm,
  },

  // Architectural live/demo source banner (single 1px frame + 3px left bar, zero shadow)
  statusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 8,
    paddingHorizontal: 10,
    marginBottom: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.ink,
    borderLeftWidth: 3,
    borderRadius: RADII.sm,
  },
  statusBannerLive: {
    borderLeftColor: COLORS.klein,
  },
  statusBannerDemo: {
    borderLeftColor: COLORS.ink,
  },
  statusBannerTextWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  statusBannerText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 11,
    lineHeight: 16,
    fontWeight: '500',
    color: COLORS.inkSecondary,
  },
  statusBannerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  bannerPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    height: 26,
    backgroundColor: COLORS.klein,
    borderRadius: RADII.sm,
  },
  bannerPrimaryBtnText: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  bannerSecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    height: 26,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.ink,
    borderRadius: RADII.sm,
  },
  bannerSecondaryBtnText: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.ink,
  },

  // Lightweight live replay loading / error strip
  feedbackStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 7,
    paddingHorizontal: 10,
    marginBottom: 10,
    backgroundColor: COLORS.kleinTint,
    borderWidth: 1,
    borderColor: COLORS.kleinHairline,
    borderLeftWidth: 3,
    borderLeftColor: COLORS.klein,
    borderRadius: RADII.sm,
  },
  feedbackStripError: {
    backgroundColor: COLORS.crimsonTint,
    borderColor: COLORS.crimson,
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

  // Architectural marble search bar (zero shadow, sharp 2px)
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 40,
    paddingHorizontal: SPACING.md,
    backgroundColor: COLORS.surface,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.ink,
    gap: 8,
    marginBottom: 10,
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
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Entablature dual-segment filter bar (#0B0C10 ink, #1434EA active fill/border, sharp 0-2px)
  entablatureSegmentShell: {
    position: 'relative',
    flexDirection: 'row',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.ink,
    borderRadius: RADII.sm,
    marginBottom: SPACING.lg,
    overflow: 'hidden',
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
    borderLeftColor: COLORS.ink,
  },
  segmentBtnFallbackActive: {
    backgroundColor: COLORS.klein,
  },
  segmentLabel: {
    fontFamily: FONTS.body,
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: 0.4,
    color: COLORS.ink,
  },
  segmentLabelActive: {
    color: '#FFFFFF',
  },

  // Storyteller list (architectural catalog index, zero nested double boxes)
  storytellerList: {
    gap: 0,
  },
  expandedSection: {
    paddingTop: 12,
    paddingBottom: 14,
    borderTopWidth: 1.5,
    borderTopColor: COLORS.ink,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.goldLine,
    marginBottom: 6,
  },
  expandedHeaderBtn: {
    gap: 6,
    paddingBottom: 12,
  },
  expandedTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  expandedNameGroup: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  numeralStampActive: {
    minWidth: 24,
    height: 22,
    paddingHorizontal: 4,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.klein,
    alignItems: 'center',
    justifyContent: 'center',
  },
  expandedNumeral: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    color: '#FFFFFF',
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
    gap: 6,
    paddingLeft: 32,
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
    color: COLORS.inkMuted,
  },

  // Architectural replay cards: 1px #0B0C10 frame + 3px left Klein/Crimson faction bar
  replayList: {
    gap: 8,
  },
  replayCard: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 11,
    paddingHorizontal: 12,
    gap: 10,
    backgroundColor: COLORS.surface,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.ink,
    borderLeftWidth: 3,
  },
  factionBarGood: {
    borderLeftColor: COLORS.klein,
  },
  factionBarEvil: {
    borderLeftColor: COLORS.crimson,
  },
  replayBody: {
    flex: 1,
    gap: 4,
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
    gap: 5,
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
    paddingHorizontal: 4,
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
    color: COLORS.inkMuted,
  },
  replayRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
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
    paddingVertical: 12,
    paddingHorizontal: 10,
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

  // Open architectural index rows for collapsed storytellers
  collapsedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 4,
    gap: 10,
  },
  collapsedRowDivider: {
    borderTopWidth: 1,
    borderTopColor: COLORS.goldLine,
  },
  numeralStamp: {
    minWidth: 24,
    height: 22,
    paddingHorizontal: 4,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.ink,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  collapsedNumeral: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    color: COLORS.ink,
    textAlign: 'center',
  },
  collapsedCenter: {
    flex: 1,
    gap: 4,
  },
  collapsedTopRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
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
    gap: 5,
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
    gap: 3,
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
    gap: 4,
  },
  collapsedTime: {
    fontFamily: FONTS.body,
    fontSize: 10,
    color: COLORS.inkMuted,
  },

  rowPressed: {
    opacity: 0.78,
  },

  // Timeline mode (1px charcoal vertical axis + square architectural nodes + framed replay cards)
  timelineWrap: {
    position: 'relative',
    paddingLeft: 18,
  },
  timelineAxisLine: {
    position: 'absolute',
    top: 8,
    bottom: 12,
    left: 4.5,
    width: 1,
    backgroundColor: COLORS.ink,
  },
  timelineGroup: {
    marginBottom: 18,
  },
  timelineDateHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
    marginLeft: -18,
    gap: 10,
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
    letterSpacing: 0.4,
    color: COLORS.ink,
  },
  timelineEntryStack: {
    gap: 8,
  },
  timelineEntryCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.ink,
    borderLeftWidth: 3,
    paddingVertical: 11,
    paddingHorizontal: 12,
    gap: 6,
  },
  timelineEntryTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  timelineScriptGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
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
    lineHeight: 21,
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
    gap: 5,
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
    gap: 12,
  },
  counterItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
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
    paddingVertical: 44,
    gap: 6,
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
    gap: 8,
    marginTop: 10,
  },
  emptyActionBtn: {
    paddingHorizontal: 12,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.ink,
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
});
