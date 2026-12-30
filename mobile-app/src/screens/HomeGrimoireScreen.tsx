import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Svg, { Circle, Line, Polygon } from 'react-native-svg';
import {
  Bell,
  BookOpen,
  Camera,
  ChevronRight,
  Moon,
  Play,
  Plus,
  ScrollText,
  Search,
  Share2,
  Trash2,
  X,
} from 'lucide-react-native';
import {
  fetchMyMatchesVisibility,
  fetchPublicAnnouncements,
  type PublicAnnouncementDocNode,
  type PublicAnnouncementRecord,
} from '../api/mobileApiClient';
import type { SocialItemVisibility } from '@/lib/socialContent';
import { MatchInfoShareModal } from '../components/MatchInfoShareModal';
import {
  deriveLivePlayerStatuses,
  derivePlayerTimeline,
  localizeScriptName,
  resolveSeatRoles,
  type Match,
  type MatchSummary,
} from '../core/sharedEngine';
import { triggerHaptic } from '../motion/haptics';
import { useAuthSync } from '../storage/authSyncStore';
import { mobileMatchStore, useMobileMatches } from '../storage/matchStore';
import {
  ClocktowerCrestIcon,
  LunarPhaseStrip,
  SectionHeader,
  WaxSealButton,
} from '../components/TarotPrimitives';
import {
  COLORS,
  FONTS,
  RADII,
  SPACING,
  TYPOGRAPHY,
  getFactionColor,
} from '../theme/gothicTarot';

const READ_ANNOUNCEMENT_IDS_PREF_KEY = 'mobile.readAnnouncementIds.v1';
const EMPTY_STRING_SET: ReadonlySet<string> = new Set();

function collectInlineText(
  node: PublicAnnouncementDocNode | null | undefined,
): string {
  if (!node) return '';
  if (node.type === 'hardBreak') return '\n';
  let out = typeof node.text === 'string' ? node.text : '';
  if (Array.isArray(node.content)) {
    for (const child of node.content) {
      out += collectInlineText(child);
    }
  }
  return out;
}

function extractAnnouncementLines(
  body: PublicAnnouncementDocNode | null,
): string[] {
  if (!body) return [];
  const lines: string[] = [];

  const walk = (node: PublicAnnouncementDocNode, inListItem = false): void => {
    const type = node.type ?? '';
    if (type === 'paragraph' || type === 'heading') {
      const raw = collectInlineText(node).trim();
      if (raw) {
        for (const part of raw.split('\n')) {
          const trimmed = part.trim();
          if (trimmed) {
            lines.push(inListItem ? `· ${trimmed}` : trimmed);
          }
        }
      }
      return;
    }
    if (type === 'listItem') {
      if (Array.isArray(node.content) && node.content.length > 0) {
        for (const child of node.content) {
          walk(child, true);
        }
      } else {
        const raw = collectInlineText(node).trim();
        if (raw) {
          lines.push(`· ${raw}`);
        }
      }
      return;
    }
    if (Array.isArray(node.content)) {
      for (const child of node.content) {
        walk(child, inListItem);
      }
      return;
    }
    if (typeof node.text === 'string' && node.text.trim()) {
      lines.push(inListItem ? `· ${node.text.trim()}` : node.text.trim());
    }
  };

  walk(body);
  return lines;
}

export interface HomeGrimoireScreenProps {
  activeMatch?: Match | null;
  onContinueMatch: (match: Match) => void;
  onOpenReplay?: (match: Match) => void;
  onSelectArchiveMatch: (match: Match) => void;
  onCreateMatch?: () => void;
  onOpenAiImport?: () => void;
  onOpenScriptLibrary?: () => void;
  onRequireLogin?: () => void;
  onMatchUpdated?: (match: Match) => void;
  customScriptCount?: number;
  syncStatusLabel?: string;
  testID?: string;
}

type HomeArchiveFilter = 'all' | 'ongoing' | 'finished' | 'public';

const HOME_FILTER_OPTIONS: ReadonlyArray<{
  key: HomeArchiveFilter;
  label: string;
  testID: string;
}> = [
  { key: 'all', label: '全部', testID: 'home-filter-all' },
  { key: 'ongoing', label: '进行中', testID: 'home-filter-ongoing' },
  { key: 'finished', label: '已完结', testID: 'home-filter-finished' },
  { key: 'public', label: '已公开', testID: 'home-filter-public' },
];

const MINI_DIAL_SIZE = 108;
const MINI_DIAL_CENTER = MINI_DIAL_SIZE / 2;

const MINI_DIAL_TICKS = Array.from({ length: 36 }, (_, idx) => {
  const rad = ((idx * 10 - 90) * Math.PI) / 180;
  const isMajor = idx % 3 === 0;
  const outerR = 49.5;
  const innerR = isMajor ? 43.5 : 46.5;
  return {
    idx,
    isMajor,
    x1: MINI_DIAL_CENTER + Math.cos(rad) * innerR,
    y1: MINI_DIAL_CENTER + Math.sin(rad) * innerR,
    x2: MINI_DIAL_CENTER + Math.cos(rad) * outerR,
    y2: MINI_DIAL_CENTER + Math.sin(rad) * outerR,
  };
});

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--';
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${m}-${day}`;
}

function getOutcomeDisplay(summary: MatchSummary): {
  label: string;
  textColor: string;
  barColor: string;
} {
  if (summary.outcomeKind === 'evil') {
    return {
      label: '邪恶胜',
      textColor: COLORS.evil,
      barColor: COLORS.evil,
    };
  }
  if (summary.outcomeKind === 'good') {
    return {
      label: '善良胜',
      textColor: COLORS.good,
      barColor: COLORS.good,
    };
  }
  if (summary.outcomeKind === 'draw') {
    return {
      label: '平局',
      textColor: COLORS.inkSecondary,
      barColor: COLORS.silverMuted,
    };
  }
  return {
    label: summary.currentPhaseLabel ?? '进行中',
    textColor: COLORS.klein,
    barColor: COLORS.klein,
  };
}

/** Architectural white-marble miniature dial with 36 ticks, Klein Blue datum line & high-contrast dots. */
function MiniHorologyDial({ match }: { match: Match }) {
  const { seatDots, handAngleDeg } = useMemo(() => {
    const timeline = derivePlayerTimeline(match);
    const live = deriveLivePlayerStatuses(match, timeline);
    const players = timeline.latestPlayers;
    const count = Math.max(players.length, 1);
    const radius = 34.5;

    const dots = players.map((player, index) => {
      const angle = (index / count) * Math.PI * 2 - Math.PI / 2;
      const x = MINI_DIAL_CENTER + Math.cos(angle) * radius;
      const y = MINI_DIAL_CENTER + Math.sin(angle) * radius;
      const status = live.byPlayerId.get(player.id);
      const resolved = resolveSeatRoles(player, match.script.roles, 'zh-CN');
      const faction = resolved.trueRole?.faction;
      const dead = Boolean(status?.dead);
      const impaired = Boolean(
        status &&
          (status.conditions.includes('poisoned') ||
            status.conditions.includes('drunk')),
      );
      const fill = dead ? COLORS.elevated : getFactionColor(faction);

      return {
        id: player.id,
        x,
        y,
        dead,
        impaired,
        fill,
      };
    });

    const phaseStep = Math.max(0, match.phases.length - 1);
    const angleDeg = (phaseStep * 30) % 360;
    return { seatDots: dots, handAngleDeg: angleDeg };
  }, [match]);

  const handRad = ((handAngleDeg - 90) * Math.PI) / 180;
  const handTipX = MINI_DIAL_CENTER + Math.cos(handRad) * 25;
  const handTipY = MINI_DIAL_CENTER + Math.sin(handRad) * 25;
  const handTailX = MINI_DIAL_CENTER - Math.cos(handRad) * 7.5;
  const handTailY = MINI_DIAL_CENTER - Math.sin(handRad) * 7.5;

  return (
    <View style={styles.miniDialWrap}>
      <Svg
        width={MINI_DIAL_SIZE}
        height={MINI_DIAL_SIZE}
        viewBox={`0 0 ${MINI_DIAL_SIZE} ${MINI_DIAL_SIZE}`}
        fill="none"
      >
        {/* Pure white marble outer bezel */}
        <Circle
          cx={MINI_DIAL_CENTER}
          cy={MINI_DIAL_CENTER}
          r={52.5}
          fill={COLORS.surface}
          stroke={COLORS.ink}
          strokeWidth={1.15}
        />
        {/* Concentric architectural orbital rings */}
        <Circle
          cx={MINI_DIAL_CENTER}
          cy={MINI_DIAL_CENTER}
          r={49.5}
          stroke={COLORS.hairline}
          strokeWidth={0.75}
        />
        <Circle
          cx={MINI_DIAL_CENTER}
          cy={MINI_DIAL_CENTER}
          r={34.5}
          stroke={COLORS.hairline}
          strokeWidth={0.85}
        />
        <Circle
          cx={MINI_DIAL_CENTER}
          cy={MINI_DIAL_CENTER}
          r={18.5}
          fill={COLORS.surface}
          stroke={COLORS.ink}
          strokeWidth={0.9}
        />

        {/* Klein Blue horizontal calibration datum line */}
        <Line
          x1={4}
          y1={MINI_DIAL_CENTER}
          x2={MINI_DIAL_SIZE - 4}
          y2={MINI_DIAL_CENTER}
          stroke={COLORS.klein}
          strokeWidth={0.9}
          strokeOpacity={0.75}
        />

        {/* 36 crisp charcoal compass graduations */}
        {MINI_DIAL_TICKS.map((tick) => (
          <Line
            key={tick.idx}
            x1={tick.x1}
            y1={tick.y1}
            x2={tick.x2}
            y2={tick.y2}
            stroke={COLORS.ink}
            strokeWidth={tick.isMajor ? 1.05 : 0.65}
            strokeOpacity={tick.isMajor ? 0.9 : 0.35}
          />
        ))}

        {/* 12 o'clock Klein Blue architectural pointer notch */}
        <Polygon
          points="54,2.2 56.2,6 51.8,6"
          fill={COLORS.klein}
        />

        {/* High-contrast faction seat micro-dots */}
        {seatDots.map((dot) => (
          <React.Fragment key={dot.id}>
            {dot.impaired ? (
              <Circle
                cx={dot.x}
                cy={dot.y}
                r={5.2}
                stroke={COLORS.klein}
                strokeWidth={0.85}
                strokeOpacity={0.7}
              />
            ) : null}
            <Circle
              cx={dot.x}
              cy={dot.y}
              r={3.1}
              fill={dot.fill}
              stroke={dot.dead ? COLORS.crimson : COLORS.surface}
              strokeWidth={1}
            />
          </React.Fragment>
        ))}

        {/* Architectural meridian hand + Klein Blue arbor */}
        <Line
          x1={handTailX}
          y1={handTailY}
          x2={handTipX}
          y2={handTipY}
          stroke={COLORS.ink}
          strokeWidth={1.35}
        />
        <Circle
          cx={MINI_DIAL_CENTER}
          cy={MINI_DIAL_CENTER}
          r={3.2}
          fill={COLORS.surface}
          stroke={COLORS.ink}
          strokeWidth={1.1}
        />
        <Circle
          cx={MINI_DIAL_CENTER}
          cy={MINI_DIAL_CENTER}
          r={1.45}
          fill={COLORS.klein}
        />
      </Svg>
    </View>
  );
}

export function HomeGrimoireScreen({
  activeMatch,
  onContinueMatch,
  onOpenReplay,
  onSelectArchiveMatch,
  onCreateMatch,
  onOpenAiImport,
  onOpenScriptLibrary,
  onRequireLogin,
  onMatchUpdated,
  customScriptCount,
  syncStatusLabel,
  testID = 'home-grimoire-screen',
}: HomeGrimoireScreenProps) {
  const {
    summaries,
    customScripts,
    initialized,
    loading,
    getMatch,
    deleteMatch,
  } = useMobileMatches();
  const authSync = useAuthSync();
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [announcements, setAnnouncements] = useState<
    PublicAnnouncementRecord[]
  >([]);
  const [announcementsLoading, setAnnouncementsLoading] = useState(false);
  const [readAnnouncementIds, setReadAnnouncementIds] = useState<string[]>([]);
  const [readIdsLoaded, setReadIdsLoaded] = useState(false);
  const [utilityNote, setUtilityNote] = useState<string | null>(null);
  const [featuredMatch, setFeaturedMatch] = useState<Match | null>(null);
  const [pendingDelete, setPendingDelete] = useState<MatchSummary | null>(null);
  const [deleting, setDeleting] = useState<boolean>(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [archiveQuery, setArchiveQuery] = useState<string>('');
  const [archiveFilter, setArchiveFilter] = useState<HomeArchiveFilter>('all');
  const [publicMatchIdsState, setPublicMatchIdsState] = useState<{
    authKey: string | null;
    ids: ReadonlySet<string>;
  }>({ authKey: null, ids: EMPTY_STRING_SET });
  const [shareModalMatch, setShareModalMatch] = useState<Match | null>(null);
  const openSeqRef = useRef<number>(0);
  const openingSummaryIdRef = useRef<string | null>(null);
  const featuredTapLockUntilRef = useRef<number>(0);
  const mountedRef = useRef<boolean>(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      openSeqRef.current += 1;
      openingSummaryIdRef.current = null;
    };
  }, []);

  const persistReadAnnouncementIds = useCallback(
    (incomingIds: readonly string[]) => {
      if (incomingIds.length === 0) return;
      setReadAnnouncementIds((prev) => {
        const merged = Array.from(new Set([...prev, ...incomingIds]));
        if (merged.length === prev.length) {
          return prev;
        }
        void mobileMatchStore
          .setPreference(READ_ANNOUNCEMENT_IDS_PREF_KEY, merged)
          .catch(() => {});
        return merged;
      });
    },
    [],
  );

  // Load persisted read announcement IDs once on mount.
  useEffect(() => {
    let cancelled = false;
    void mobileMatchStore
      .getPreference<string[]>(READ_ANNOUNCEMENT_IDS_PREF_KEY)
      .then((stored) => {
        if (cancelled) return;
        const clean = Array.isArray(stored)
          ? stored.filter((id): id is string => typeof id === 'string')
          : [];
        setReadAnnouncementIds(clean);
        setReadIdsLoaded(true);
      })
      .catch(() => {
        if (!cancelled) {
          setReadIdsLoaded(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Fetch public announcements from server on mount / serverBaseUrl change.
  useEffect(() => {
    let cancelled = false;
    void fetchPublicAnnouncements(authSync.serverBaseUrl)
      .then((res) => {
        if (cancelled) return;
        if (res.available && Array.isArray(res.announcements)) {
          setAnnouncements(res.announcements);
        } else {
          setAnnouncements([]);
        }
      })
      .catch(() => {
        // Offline or unreachable: keep quiet and show honest empty state when opened.
      });
    return () => {
      cancelled = true;
    };
  }, [authSync.serverBaseUrl]);

  const currentAuthKey =
    authSync.authenticated && authSync.sessionToken
      ? `${authSync.serverBaseUrl}::${authSync.user?.id ?? 'authed'}`
      : null;
  const publicMatchIds =
    currentAuthKey !== null && publicMatchIdsState.authKey === currentAuthKey
      ? publicMatchIdsState.ids
      : EMPTY_STRING_SET;

  // Fetch public visibility IDs when signed in (fail silently offline).
  useEffect(() => {
    if (!currentAuthKey || !authSync.sessionToken) {
      return undefined;
    }
    const controller = new AbortController();
    let cancelled = false;
    const scopeKey = currentAuthKey;
    void fetchMyMatchesVisibility(
      authSync.serverBaseUrl,
      authSync.sessionToken,
      { signal: controller.signal },
    )
      .then((res) => {
        if (cancelled) return;
        const next = new Set<string>();
        if (Array.isArray(res.items)) {
          for (const item of res.items) {
            if (item.visibility === 'public' && typeof item.clientId === 'string') {
              next.add(item.clientId);
            }
          }
        }
        setPublicMatchIdsState({ authKey: scopeKey, ids: next });
      })
      .catch(() => {
        // Offline or unavailable: silently keep current set.
      });
    return () => {
      cancelled = true;
      try {
        controller.abort();
      } catch {
        // Ignore abort errors.
      }
    };
  }, [
    authSync.serverBaseUrl,
    authSync.sessionToken,
    authSync.lastSyncedAt,
    currentAuthKey,
  ]);

  const unreadCount = useMemo(() => {
    if (!readIdsLoaded || announcements.length === 0) return 0;
    const readSet = new Set(readAnnouncementIds);
    let count = 0;
    for (const item of announcements) {
      if (!readSet.has(item.id)) {
        count += 1;
      }
    }
    return count;
  }, [announcements, readAnnouncementIds, readIdsLoaded]);

  // Prefer the most recently updated ongoing match; otherwise fall back to the latest record.
  const featuredSummary = useMemo(
    () => summaries.find((s) => !s.isFinished) ?? summaries[0] ?? null,
    [summaries],
  );
  const normalizedArchiveQuery = archiveQuery.trim().toLowerCase();
  const isFilteringArchive =
    normalizedArchiveQuery.length > 0 || archiveFilter !== 'all';
  const archiveSummaries = useMemo(() => {
    const basePool = isFilteringArchive
      ? summaries
      : featuredSummary
        ? summaries.filter((s) => s.id !== featuredSummary.id)
        : [];
    return basePool.filter((summary) => {
      if (archiveFilter === 'ongoing' && summary.isFinished) return false;
      if (archiveFilter === 'finished' && !summary.isFinished) return false;
      if (archiveFilter === 'public' && !publicMatchIds.has(summary.id)) {
        return false;
      }
      if (!normalizedArchiveQuery) return true;
      const haystack = [
        summary.title ?? '',
        summary.scriptName,
        summary.scriptNameZh,
        summary.scriptNameEn,
        summary.searchText ?? '',
        ...(Array.isArray(summary.playerNames) ? summary.playerNames : []),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(normalizedArchiveQuery);
    });
  }, [
    archiveFilter,
    featuredSummary,
    isFilteringArchive,
    normalizedArchiveQuery,
    publicMatchIds,
    summaries,
  ]);

  // Sync full featured Match object whenever target summary changes; clear when empty.
  const featuredSummaryId = featuredSummary?.id ?? null;
  const featuredSummaryUpdatedAt = featuredSummary?.updatedAt ?? null;
  useEffect(() => {
    if (!featuredSummaryId) {
      return undefined;
    }
    let cancelled = false;
    void getMatch(featuredSummaryId).then((loaded) => {
      if (!cancelled) {
        setFeaturedMatch(loaded);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [featuredSummaryId, featuredSummaryUpdatedAt, getMatch]);

  const resolvedFeaturedMatch = useMemo(() => {
    if (!featuredSummary) return null;
    if (
      activeMatch &&
      activeMatch.id === featuredSummary.id &&
      activeMatch.updatedAt >= featuredSummary.updatedAt
    ) {
      return activeMatch;
    }
    if (featuredMatch && featuredMatch.id === featuredSummary.id) {
      return featuredMatch;
    }
    return null;
  }, [featuredSummary, activeMatch, featuredMatch]);

  const activeStats = useMemo(() => {
    if (!resolvedFeaturedMatch) return null;
    const timeline = derivePlayerTimeline(resolvedFeaturedMatch);
    const live = deriveLivePlayerStatuses(resolvedFeaturedMatch, timeline);
    const total = timeline.latestPlayers.length;
    let alive = 0;
    for (const p of timeline.latestPlayers) {
      const st = live.byPlayerId.get(p.id);
      if (!st?.dead) alive += 1;
    }
    const latestPhase =
      resolvedFeaturedMatch.phases[resolvedFeaturedMatch.phases.length - 1];
    const phaseLabel = latestPhase?.label ?? '准备阶段';
    const scriptName = localizeScriptName(
      resolvedFeaturedMatch.script,
      'zh-CN',
    );
    const rawTitle = resolvedFeaturedMatch.title?.trim() ?? '';
    const shortDate = formatShortDate(resolvedFeaturedMatch.updatedAt);
    const isRepeatedTitle =
      !rawTitle ||
      rawTitle === scriptName ||
      rawTitle.startsWith(scriptName);
    const subtitleLine = isRepeatedTitle
      ? `${total} 人局 · ${shortDate}`
      : rawTitle;
    const lunarPhaseIndex = Math.min(
      4,
      Math.max(0, resolvedFeaturedMatch.phases.length - 1),
    );

    return {
      scriptName,
      subtitleLine,
      phaseLabel,
      lunarPhaseIndex,
      alive,
      total,
      eventCount: resolvedFeaturedMatch.events.length,
    };
  }, [resolvedFeaturedMatch]);

  const handleToggleNotice = () => {
    triggerHaptic('selection');
    if (noticeOpen) {
      setNoticeOpen(false);
      return;
    }
    setNoticeOpen(true);
    if (announcements.length > 0) {
      persistReadAnnouncementIds(announcements.map((item) => item.id));
    }
    setAnnouncementsLoading(true);
    void fetchPublicAnnouncements(authSync.serverBaseUrl)
      .then((res) => {
        const list =
          res.available && Array.isArray(res.announcements)
            ? res.announcements
            : [];
        setAnnouncements(list);
        if (list.length > 0) {
          persistReadAnnouncementIds(list.map((item) => item.id));
        }
      })
      .catch(() => {
        // Offline or unreachable: retain current state / empty fallback.
      })
      .finally(() => {
        setAnnouncementsLoading(false);
      });
  };

  const handlePressFeaturedAction = (
    match: Match,
    mode: 'editor' | 'replay',
  ) => {
    const now = Date.now();
    if (
      now < featuredTapLockUntilRef.current ||
      openingSummaryIdRef.current !== null
    ) {
      return;
    }
    featuredTapLockUntilRef.current = now + 350;
    openSeqRef.current += 1;
    if (mode === 'replay' && onOpenReplay) {
      onOpenReplay(match);
    } else {
      onContinueMatch(match);
    }
  };

  const handleOpenSummaryMatch = async (
    summary: MatchSummary,
    mode: 'editor' | 'replay',
  ) => {
    if (openingSummaryIdRef.current === summary.id) {
      return;
    }
    const seq = openSeqRef.current + 1;
    openSeqRef.current = seq;
    openingSummaryIdRef.current = summary.id;
    try {
      const loaded = await getMatch(summary.id);
      if (!mountedRef.current || openSeqRef.current !== seq) {
        return;
      }
      if (!loaded) {
        triggerHaptic('warning');
        setUtilityNote('未能从本地手札加载该对局。');
        return;
      }
      triggerHaptic('selection');
      if (mode === 'replay' && onOpenReplay) {
        onOpenReplay(loaded);
      } else {
        onSelectArchiveMatch(loaded);
      }
    } catch (err) {
      if (!mountedRef.current || openSeqRef.current !== seq) {
        return;
      }
      triggerHaptic('warning');
      setUtilityNote(
        err instanceof Error ? err.message : '加载本地手札失败，请稍后重试。',
      );
    } finally {
      if (openSeqRef.current === seq) {
        openingSummaryIdRef.current = null;
      }
    }
  };

  const handleOpenShareModalForSummary = useCallback(
    async (summary: MatchSummary) => {
      triggerHaptic('selection');
      try {
        const loaded = await getMatch(summary.id);
        if (!mountedRef.current) return;
        if (!loaded) {
          setUtilityNote('未能从本地手札加载该对局。');
          return;
        }
        setShareModalMatch(loaded);
      } catch (err) {
        if (!mountedRef.current) return;
        setUtilityNote(
          err instanceof Error ? err.message : '加载对局信息失败，请稍后重试。',
        );
      }
    },
    [getMatch],
  );

  const handleSaveShareModalTitle = useCallback(
    async (_nextTitle: string, updatedMatch: Match) => {
      await mobileMatchStore.saveMatch(updatedMatch);
      if (!mountedRef.current) return;
      setFeaturedMatch((prev) =>
        prev && prev.id === updatedMatch.id ? updatedMatch : prev,
      );
      setShareModalMatch((prev) =>
        prev && prev.id === updatedMatch.id ? updatedMatch : prev,
      );
      onMatchUpdated?.(updatedMatch);
    },
    [onMatchUpdated],
  );

  const handleVisibilityChanged = useCallback(
    (matchId: string, nextVisibility: SocialItemVisibility) => {
      setPublicMatchIdsState((prev) => {
        const base =
          prev.authKey === currentAuthKey ? prev.ids : EMPTY_STRING_SET;
        const next = new Set(base);
        if (nextVisibility === 'public') {
          next.add(matchId);
        } else {
          next.delete(matchId);
        }
        return { authKey: currentAuthKey, ids: next };
      });
    },
    [currentAuthKey],
  );

  const handleRequestDelete = (summary: MatchSummary) => {
    triggerHaptic('selection');
    setDeleteError(null);
    setPendingDelete(summary);
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteMatch(pendingDelete.id);
      triggerHaptic('selection');
      setUtilityNote(
        `已删除手札「${pendingDelete.title ?? pendingDelete.scriptNameZh}」`,
      );
      setPendingDelete(null);
    } catch (err) {
      triggerHaptic('warning');
      setDeleteError(
        err instanceof Error ? err.message : '删除本地手札失败，请重试。',
      );
    } finally {
      setDeleting(false);
    }
  };

  const totalScriptsCount = 6 + (customScriptCount ?? customScripts.length);
  const trimmedSyncStatusLabel = syncStatusLabel?.trim() || null;

  return (
    <View testID={testID} style={styles.root}>
      {/* Architectural Masthead: Triglyph + Wordmark + Sync status on left, Notice Bell on right */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <ClocktowerCrestIcon size={22} color={COLORS.ink} />
          <View style={styles.headerTitleCluster}>
            <Text style={styles.headerTitle}>说书人手札</Text>
            {trimmedSyncStatusLabel ? (
              <View style={styles.headerTriglyphRow}>
                <View style={styles.headerTriglyphGroup} pointerEvents="none">
                  <View style={styles.headerTriglyphBar} />
                  <View style={styles.headerTriglyphBar} />
                  <View style={styles.headerTriglyphBar} />
                </View>
                <Text
                  testID="home-sync-status-label"
                  style={styles.headerSyncStatus}
                  numberOfLines={1}
                >
                  {trimmedSyncStatusLabel}
                </Text>
              </View>
            ) : null}
          </View>
        </View>

        <Pressable
          testID="home-notice-bell"
          accessibilityRole="button"
          accessibilityLabel="站点公告"
          onPress={handleToggleNotice}
          style={({ pressed }) => [
            styles.bellButton,
            pressed ? styles.pressed : null,
          ]}
        >
          <Bell size={18} strokeWidth={1.6} color={COLORS.ink} />
          {unreadCount > 0 ? (
            <View testID="home-notice-unread-badge" style={styles.bellBadge}>
              <Text style={styles.bellBadgeText}>{unreadCount}</Text>
            </View>
          ) : null}
        </Pressable>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Expandable Notice Strip */}
        {noticeOpen ? (
          <View testID="home-notice-panel" style={styles.noticePanel}>
            <View style={styles.noticePanelHead}>
              <Text style={TYPOGRAPHY.overline}>站内公告</Text>
              <Pressable
                testID="home-notice-close"
                accessibilityRole="button"
                accessibilityLabel="关闭公告"
                onPress={() => setNoticeOpen(false)}
                style={({ pressed }) => [
                  styles.noticeClose,
                  pressed ? styles.pressed : null,
                ]}
              >
                <X size={16} strokeWidth={1.6} color={COLORS.inkSecondary} />
              </Pressable>
            </View>
            {announcementsLoading && announcements.length === 0 ? (
              <Text style={styles.noticeEmpty}>正在获取站内公告…</Text>
            ) : announcements.length === 0 ? (
              <Text testID="home-notice-empty" style={styles.noticeEmpty}>
                暂无新公告
              </Text>
            ) : (
              announcements.map((item, idx) => {
                const bodyLines = extractAnnouncementLines(item.body);
                const dateLabel = formatShortDate(
                  item.startsAt ?? item.createdAt,
                );
                const isLast = idx === announcements.length - 1;
                return (
                  <View
                    key={item.id}
                    style={[
                      styles.noticeItem,
                      !isLast ? styles.noticeItemDivider : null,
                    ]}
                  >
                    <View style={styles.noticeRow}>
                      <Text style={styles.noticeDate}>{dateLabel}</Text>
                      <Text style={styles.noticeTitle} numberOfLines={2}>
                        {item.title}
                      </Text>
                    </View>
                    {bodyLines.length > 0 ? (
                      <View style={styles.noticeBodyBlock}>
                        {bodyLines.map((line, lineIdx) => (
                          <Text key={lineIdx} style={styles.noticeBodyLine}>
                            {line}
                          </Text>
                        ))}
                      </View>
                    ) : null}
                  </View>
                );
              })
            )}
          </View>
        ) : null}

        {/* Single Architectural Hero Facade Block (sharp 0-2px, 1px charcoal frame, 3px Klein Blue datum bar) */}
        {!initialized && loading ? (
          <View testID="home-loading-card" style={styles.heroFacadeCard}>
            <View pointerEvents="none" style={styles.heroDatumBar} />
            <View style={styles.emptyHero}>
              <Text style={styles.emptyHeroSub}>正在读取本地手札…</Text>
            </View>
          </View>
        ) : featuredSummary && resolvedFeaturedMatch && activeStats ? (
          <View testID="home-featured-match" style={styles.heroFacadeCard}>
            <View pointerEvents="none" style={styles.heroDatumBar} />
            <View style={styles.heroCardContent}>
              <View style={styles.heroTopSplit}>
                <View style={styles.heroLeftCol}>
                  <View style={styles.heroTitleBadgeRow}>
                    <Text style={styles.heroScriptName} numberOfLines={1}>
                      {activeStats.scriptName}
                    </Text>
                    {publicMatchIds.has(featuredSummary.id) ? (
                      <Text
                        testID="home-featured-public-badge"
                        style={styles.publicQuietTag}
                      >
                        公开
                      </Text>
                    ) : null}
                  </View>
                  <Text style={styles.heroMatchTitle} numberOfLines={1}>
                    {activeStats.subtitleLine}
                  </Text>
                  <View style={styles.heroPhaseRow}>
                    <LunarPhaseStrip
                      size={8}
                      activeIndex={activeStats.lunarPhaseIndex}
                      gap={4}
                    />
                    <Text
                      testID="home-active-status-badge"
                      style={styles.heroMetaLine}
                      numberOfLines={1}
                    >
                      {activeStats.phaseLabel} · 存活 {activeStats.alive}/
                      {activeStats.total} · {activeStats.eventCount} 条
                    </Text>
                  </View>
                </View>

                <MiniHorologyDial match={resolvedFeaturedMatch} />
              </View>

              <View style={styles.heroActions}>
                <WaxSealButton
                  testID="home-continue-match"
                  label={featuredSummary.isFinished ? '查看魔典' : '继续记局'}
                  variant="klein"
                  size="sm"
                  icon={<Moon size={14} strokeWidth={1.6} color="#FFFFFF" />}
                  onPress={() =>
                    handlePressFeaturedAction(resolvedFeaturedMatch, 'editor')
                  }
                  style={styles.heroPrimaryBtn}
                />
                <WaxSealButton
                  testID="home-open-replay"
                  label="回放"
                  variant="gold"
                  size="sm"
                  icon={<Play size={14} strokeWidth={1.6} color={COLORS.ink} />}
                  onPress={() =>
                    handlePressFeaturedAction(resolvedFeaturedMatch, 'replay')
                  }
                  style={styles.heroSecondaryBtn}
                />
                <Pressable
                  testID="home-featured-share-btn"
                  accessibilityRole="button"
                  accessibilityLabel="修改标题或分享对局"
                  onPress={() => {
                    triggerHaptic('selection');
                    setShareModalMatch(resolvedFeaturedMatch);
                  }}
                  style={({ pressed }) => [
                    styles.heroIconBtn,
                    pressed ? styles.pressed : null,
                  ]}
                >
                  <Share2
                    size={16}
                    strokeWidth={1.6}
                    color={COLORS.klein}
                  />
                </Pressable>
                <Pressable
                  testID="delete-featured-match"
                  accessibilityRole="button"
                  accessibilityLabel={`删除 ${featuredSummary.title || activeStats.scriptName}`}
                  onPress={() => handleRequestDelete(featuredSummary)}
                  style={({ pressed }) => [
                    styles.heroDeleteBtn,
                    pressed ? styles.pressed : null,
                  ]}
                >
                  <Trash2
                    size={16}
                    strokeWidth={1.6}
                    color={COLORS.inkMuted}
                  />
                </Pressable>
              </View>
            </View>
          </View>
        ) : featuredSummary ? (
          <View testID="home-featured-loading" style={styles.heroFacadeCard}>
            <View pointerEvents="none" style={styles.heroDatumBar} />
            <View style={styles.heroCardContent}>
              <Text style={styles.heroScriptName} numberOfLines={1}>
                {featuredSummary.scriptNameZh || featuredSummary.scriptName}
              </Text>
              <Text style={styles.heroMatchTitle} numberOfLines={1}>
                {(() => {
                  const sName =
                    featuredSummary.scriptNameZh || featuredSummary.scriptName;
                  const raw = featuredSummary.title?.trim() ?? '';
                  return !raw || raw === sName || raw.startsWith(sName)
                    ? `${featuredSummary.playerCount} 人局 · ${formatShortDate(featuredSummary.updatedAt)}`
                    : raw;
                })()}
              </Text>
              <Text style={styles.heroMetaLine} numberOfLines={1}>
                {featuredSummary.playerCount} 人 · {featuredSummary.eventCount} 条 · 正在载入…
              </Text>
            </View>
          </View>
        ) : (
          <View testID="home-empty-card" style={styles.heroFacadeCard}>
            <View pointerEvents="none" style={styles.heroDatumBar} />
            <View style={styles.emptyHero}>
              <Text style={TYPOGRAPHY.h2}>尚无本地手札</Text>
              <Text style={styles.emptyHeroSub}>
                点击下方按钮新建对局，或在「我的」登录账号自动同步网页端记录。
              </Text>
              <WaxSealButton
                testID="home-empty-new-match"
                label="新建第一局魔典"
                variant="klein"
                icon={<Plus size={16} strokeWidth={1.6} color="#FFFFFF" />}
                onPress={onCreateMatch}
                fullWidth
              />
            </View>
          </View>
        )}

        {/* Open Single-Row Utility Bar (hairline dividers, zero boxed double borders) */}
        <View style={styles.utilityOpenBar}>
          <Pressable
            testID="home-util-ai-import"
            accessibilityRole="button"
            accessibilityLabel="相册 AI 搬运"
            onPress={() => {
              triggerHaptic('selection');
              if (onOpenAiImport) {
                onOpenAiImport();
              } else {
                setUtilityNote(
                  '相册截图导入正在准备中，现可使用底部中央按钮一键开桌。',
                );
              }
            }}
            style={({ pressed }) => [
              styles.utilityOpenSlot,
              pressed ? styles.pressed : null,
            ]}
          >
            <Camera size={16} strokeWidth={1.6} color={COLORS.silver} />
            <Text style={styles.utilityLabel} numberOfLines={1}>
              相册 AI 搬运
            </Text>
          </Pressable>

          <View style={styles.utilityCenterDivider} />

          <Pressable
            testID="home-util-scripts"
            accessibilityRole="button"
            accessibilityLabel="剧本库"
            onPress={() => {
              triggerHaptic('selection');
              if (onOpenScriptLibrary) {
                onOpenScriptLibrary();
              } else {
                setUtilityNote(
                  `已就绪 ${totalScriptsCount} 套剧本（含 5 套官方剧本 + 205 全角色合集）。`,
                );
              }
            }}
            style={({ pressed }) => [
              styles.utilityOpenSlot,
              pressed ? styles.pressed : null,
            ]}
          >
            <BookOpen size={16} strokeWidth={1.6} color={COLORS.silver} />
            <Text style={styles.utilityLabel} numberOfLines={1}>
              剧本库 ·{' '}
              <Text style={styles.utilityNum}>{totalScriptsCount}</Text>
            </Text>
          </Pressable>
        </View>

        {utilityNote ? (
          <View style={styles.utilityFeedback}>
            <ScrollText size={14} strokeWidth={1.6} color={COLORS.silver} />
            <Text style={styles.utilityFeedbackText} numberOfLines={2}>
              {utilityNote}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="关闭提示"
              onPress={() => setUtilityNote(null)}
              style={({ pressed }) => [
                styles.noticeClose,
                pressed ? styles.pressed : null,
              ]}
            >
              <X size={14} strokeWidth={1.6} color={COLORS.inkSecondary} />
            </Pressable>
          </View>
        ) : null}

        {/* Archive Folio Open Ledger with Search & Filter Pills */}
        {summaries.length > 0 ? (
          <>
            <SectionHeader
              title={isFilteringArchive ? '检索结果' : '往期手札'}
              meta={`${archiveSummaries.length} 局`}
            />

            <View style={styles.archiveControlsBlock}>
              <View style={styles.archiveSearchBar}>
                <Search
                  size={15}
                  strokeWidth={1.6}
                  color={COLORS.inkSecondary}
                />
                <TextInput
                  testID="home-archive-search"
                  value={archiveQuery}
                  onChangeText={setArchiveQuery}
                  placeholder="检索标题、剧本或玩家名"
                  placeholderTextColor={COLORS.inkMuted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  returnKeyType="search"
                  style={styles.archiveSearchInput}
                />
                {archiveQuery.length > 0 ? (
                  <Pressable
                    testID="home-archive-search-clear"
                    accessibilityRole="button"
                    accessibilityLabel="清空检索词"
                    onPress={() => {
                      triggerHaptic('selection');
                      setArchiveQuery('');
                    }}
                    hitSlop={8}
                    style={styles.archiveSearchClear}
                  >
                    <X size={15} strokeWidth={1.6} color={COLORS.inkSecondary} />
                  </Pressable>
                ) : null}
              </View>

              <View style={styles.archiveFilterRow}>
                {HOME_FILTER_OPTIONS.map((opt) => {
                  const active = archiveFilter === opt.key;
                  return (
                    <Pressable
                      key={opt.key}
                      testID={opt.testID}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: active }}
                      onPress={() => {
                        triggerHaptic('selection');
                        setArchiveFilter(opt.key);
                      }}
                      style={({ pressed }) => [
                        styles.archiveFilterPill,
                        active ? styles.archiveFilterPillActive : null,
                        pressed ? styles.pressed : null,
                      ]}
                    >
                      <Text
                        style={[
                          styles.archiveFilterText,
                          active ? styles.archiveFilterTextActive : null,
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {archiveSummaries.length > 0 ? (
              <View style={styles.archiveOpenList}>
                {archiveSummaries.map((summary, idx) => {
                  const outcome = getOutcomeDisplay(summary);
                  const isLast = idx === archiveSummaries.length - 1;
                  const isPublic = publicMatchIds.has(summary.id);
                  const displayScript =
                    summary.scriptNameZh || summary.scriptName;
                  const rawTitle = summary.title?.trim() ?? '';
                  const displayTitle =
                    !rawTitle || rawTitle === displayScript
                      ? `${summary.playerCount} 人局`
                      : rawTitle.startsWith(displayScript)
                        ? rawTitle.slice(displayScript.length).trim() ||
                          `${summary.playerCount} 人局`
                        : rawTitle;

                  return (
                    <View
                      key={summary.id}
                      style={[
                        styles.archiveRowWrap,
                        !isLast ? styles.archiveRowBorder : null,
                      ]}
                    >
                      <Pressable
                        testID={`archive-match-${summary.id}`}
                        accessibilityRole="button"
                        accessibilityLabel={`${displayScript} ${displayTitle}`}
                        onPress={() =>
                          void handleOpenSummaryMatch(summary, 'editor')
                        }
                        style={({ pressed }) => [
                          styles.archiveRow,
                          pressed ? styles.archiveRowPressed : null,
                        ]}
                      >
                        <View
                          style={[
                            styles.archiveAccentBar,
                            { backgroundColor: outcome.barColor },
                          ]}
                        />

                        <View style={styles.archiveMain}>
                          <View style={styles.archiveTitleLine}>
                            <Text style={styles.archiveScript} numberOfLines={1}>
                              {displayScript}
                            </Text>
                            <Text style={styles.archiveTitle} numberOfLines={1}>
                              {displayTitle}
                            </Text>
                            {isPublic ? (
                              <Text
                                testID={`archive-public-badge-${summary.id}`}
                                style={styles.publicQuietTag}
                              >
                                公开
                              </Text>
                            ) : null}
                          </View>
                          <Text style={styles.archiveMetaNum} numberOfLines={1}>
                            {formatShortDate(summary.updatedAt)} ·{' '}
                            {summary.playerCount}人 · {summary.eventCount}条
                          </Text>
                        </View>

                        <View style={styles.archiveRight}>
                          <Text
                            style={[
                              styles.archiveOutcomeLabel,
                              { color: outcome.textColor },
                            ]}
                            numberOfLines={1}
                          >
                            {outcome.label}
                          </Text>
                          <ChevronRight
                            size={16}
                            strokeWidth={1.6}
                            color={COLORS.inkMuted}
                          />
                        </View>
                      </Pressable>

                      <Pressable
                        testID={`archive-share-match-${summary.id}`}
                        accessibilityRole="button"
                        accessibilityLabel={`分享或修改标题 ${displayScript} ${displayTitle}`}
                        onPress={() =>
                          void handleOpenShareModalForSummary(summary)
                        }
                        style={({ pressed }) => [
                          styles.archiveActionBtn,
                          pressed ? styles.pressed : null,
                        ]}
                      >
                        <Share2
                          size={15}
                          strokeWidth={1.6}
                          color={COLORS.klein}
                        />
                      </Pressable>

                      <Pressable
                        testID={`delete-match-${summary.id}`}
                        accessibilityRole="button"
                        accessibilityLabel={`删除 ${displayScript} ${displayTitle}`}
                        onPress={() => handleRequestDelete(summary)}
                        style={({ pressed }) => [
                          styles.archiveDeleteBtn,
                          pressed ? styles.pressed : null,
                        ]}
                      >
                        <Trash2
                          size={15}
                          strokeWidth={1.6}
                          color={COLORS.inkMuted}
                        />
                      </Pressable>
                    </View>
                  );
                })}
              </View>
            ) : isFilteringArchive ? (
              <View
                testID="home-archive-filter-empty"
                style={styles.archiveEmptyBox}
              >
                <Text style={styles.archiveEmptyText}>
                  {archiveFilter === 'public'
                    ? '暂无已公开的对局手札'
                    : '未检索到匹配的手札记录'}
                </Text>
              </View>
            ) : null}
          </>
        ) : null}
      </ScrollView>

      {/* Match Title, Visibility & Share Links Modal */}
      <MatchInfoShareModal
        visible={shareModalMatch !== null}
        match={shareModalMatch}
        initialVisibility={
          shareModalMatch && publicMatchIds.has(shareModalMatch.id)
            ? 'public'
            : 'private'
        }
        onClose={() => setShareModalMatch(null)}
        onSaveTitle={handleSaveShareModalTitle}
        onVisibilityChanged={handleVisibilityChanged}
        onRequireLogin={onRequireLogin}
      />

      {/* Two-Step Delete Confirmation Modal */}
      <Modal
        visible={Boolean(pendingDelete)}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => {
          if (!deleting) {
            setDeleteError(null);
            setPendingDelete(null);
          }
        }}
      >
        <View testID="delete-confirm-modal" style={styles.confirmBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => {
              if (!deleting) {
                setDeleteError(null);
                setPendingDelete(null);
              }
            }}
          />
          <View style={styles.confirmCard}>
            <Text style={styles.confirmTitle}>确认删除本地手札</Text>
            <Text style={styles.confirmBody}>
              即将删除「
              {pendingDelete?.title ||
                pendingDelete?.scriptNameZh ||
                '未命名对局'}
              」，删除后该局日志与圆桌记录无法恢复。
            </Text>
            {deleteError ? (
              <View
                testID="delete-confirm-error"
                style={styles.confirmErrorBox}
              >
                <Text style={styles.confirmErrorText}>{deleteError}</Text>
              </View>
            ) : null}
            <View style={styles.confirmActions}>
              <WaxSealButton
                testID="cancel-delete-match-btn"
                label="取消"
                variant="ghost"
                size="sm"
                disabled={deleting}
                onPress={() => {
                  setDeleteError(null);
                  setPendingDelete(null);
                }}
                style={styles.confirmBtnFlex}
              />
              <WaxSealButton
                testID="confirm-delete-match-btn"
                label={deleting ? '删除中...' : '确认删除'}
                variant="danger"
                size="sm"
                disabled={deleting}
                onPress={() => void handleConfirmDelete()}
                style={styles.confirmBtnFlex}
              />
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  header: {
    height: 56,
    paddingHorizontal: SPACING.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.ink,
    backgroundColor: COLORS.surface,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  headerTitleCluster: {
    gap: 2,
  },
  headerTitle: {
    fontFamily: FONTS.display,
    fontSize: 18,
    lineHeight: 22,
    fontWeight: '600',
    letterSpacing: 0.4,
    color: COLORS.ink,
  },
  headerTriglyphRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  headerTriglyphGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  headerTriglyphBar: {
    width: 1.5,
    height: 8,
    backgroundColor: COLORS.klein,
  },
  headerSyncStatus: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    lineHeight: 14,
    color: COLORS.inkSecondary,
  },
  bellButton: {
    width: 44,
    height: 44,
    marginRight: -SPACING.xs,
    borderRadius: RADII.sm,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  bellBadge: {
    position: 'absolute',
    top: 4,
    right: 4,
    minWidth: 16,
    height: 16,
    paddingHorizontal: 4,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.klein,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellBadgeText: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontWeight: '600',
    color: '#FFFFFF',
    fontVariant: ['tabular-nums'],
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.xxl,
    gap: SPACING.lg,
  },
  noticePanel: {
    borderLeftWidth: 2,
    borderLeftColor: COLORS.klein,
    backgroundColor: COLORS.surface,
    borderTopWidth: 1,
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.xs,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    gap: SPACING.sm,
  },
  noticePanelHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
    marginVertical: -SPACING.xs,
  },
  noticeClose: {
    width: 44,
    height: 44,
    marginRight: -SPACING.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noticeEmpty: {
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 20,
    color: COLORS.inkSecondary,
    paddingVertical: SPACING.xs,
  },
  noticeItem: {
    gap: SPACING.xs,
    paddingBottom: SPACING.sm,
  },
  noticeItemDivider: {
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  noticeRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.sm,
  },
  noticeDate: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    lineHeight: 18,
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  noticeTitle: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '600',
    color: COLORS.ink,
  },
  noticeBodyBlock: {
    paddingLeft: 44,
    gap: SPACING.xs,
  },
  noticeBodyLine: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.inkSecondary,
  },

  // Architectural Hero Facade Card (0-2px sharp white marble, 1px charcoal frame, 3px Klein Blue datum bar)
  heroFacadeCard: {
    position: 'relative',
    backgroundColor: COLORS.surface,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.ink,
    overflow: 'hidden',
  },
  heroDatumBar: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 3,
    backgroundColor: COLORS.klein,
  },
  heroCardContent: {
    paddingLeft: SPACING.lg + 4,
    paddingRight: SPACING.lg,
    paddingVertical: SPACING.lg,
    gap: SPACING.md,
  },
  heroTopSplit: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
  },
  heroLeftCol: {
    flex: 1,
    gap: SPACING.xs,
  },
  heroTitleBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  heroScriptName: {
    flexShrink: 1,
    fontFamily: FONTS.display,
    fontSize: 22,
    lineHeight: 30,
    fontWeight: '600',
    letterSpacing: 0.4,
    color: COLORS.ink,
  },
  publicQuietTag: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontWeight: '600',
    color: COLORS.klein,
    borderWidth: 1,
    borderColor: COLORS.kleinHairline,
    backgroundColor: COLORS.kleinTint,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: RADII.xs,
    flexShrink: 0,
  },
  heroMatchTitle: {
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 20,
    fontWeight: '400',
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  heroPhaseRow: {
    gap: SPACING.xs,
    marginTop: SPACING.xs,
  },
  heroMetaLine: {
    fontFamily: FONTS.mono,
    fontSize: 12,
    lineHeight: 18,
    fontWeight: '500',
    color: COLORS.klein,
    fontVariant: ['tabular-nums'],
  },
  miniDialWrap: {
    width: MINI_DIAL_SIZE,
    height: MINI_DIAL_SIZE,
    borderRadius: MINI_DIAL_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingTop: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
  },
  heroPrimaryBtn: {
    flex: 1.25,
  },
  heroSecondaryBtn: {
    flex: 0.85,
  },
  heroIconBtn: {
    width: 40,
    height: 44,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.kleinHairline,
    backgroundColor: COLORS.kleinTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroDeleteBtn: {
    width: 40,
    height: 44,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyHero: {
    alignItems: 'center',
    paddingLeft: SPACING.lg + 4,
    paddingRight: SPACING.lg,
    paddingVertical: SPACING.lg,
    gap: SPACING.md,
  },
  emptyHeroSub: {
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 20,
    color: COLORS.inkSecondary,
    textAlign: 'center',
  },

  // Open Single-Row Utility Strip (hairline dividers, zero boxed outer border)
  utilityOpenBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: COLORS.hairline,
  },
  utilityOpenSlot: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.sm,
  },
  utilityCenterDivider: {
    width: 1,
    height: 20,
    backgroundColor: COLORS.hairline,
  },
  utilityLabel: {
    fontFamily: FONTS.body,
    fontSize: 13,
    fontWeight: '500',
    color: COLORS.ink,
  },
  utilityNum: {
    fontFamily: FONTS.mono,
    color: COLORS.klein,
    fontVariant: ['tabular-nums'],
  },
  utilityFeedback: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingLeft: SPACING.md,
    paddingVertical: SPACING.xs,
    borderLeftWidth: 2,
    borderLeftColor: COLORS.klein,
  },
  utilityFeedbackText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.inkSecondary,
  },

  // Archive Architectural Ledger (flat hairline rows, zero box-in-box border)
  archiveOpenList: {
    backgroundColor: COLORS.surface,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: COLORS.hairline,
  },
  archiveRowWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 56,
  },
  archiveRow: {
    flex: 1,
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACING.md,
    paddingLeft: SPACING.md,
    paddingRight: SPACING.xs,
    gap: SPACING.md,
  },
  archiveRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  archiveRowPressed: {
    backgroundColor: COLORS.kleinTint,
  },
  archiveAccentBar: {
    width: 2,
    height: 32,
    borderRadius: RADII.xs,
  },
  archiveMain: {
    flex: 1,
    gap: SPACING.xs,
  },
  archiveTitleLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: SPACING.sm,
  },
  archiveScript: {
    fontFamily: FONTS.display,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.ink,
    flexShrink: 0,
  },
  archiveTitle: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 13,
    fontWeight: '400',
    color: COLORS.ink,
  },
  archiveMetaNum: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  archiveRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  archiveOutcomeLabel: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
  },
  // Archive Search & Filter Controls
  archiveControlsBlock: {
    gap: SPACING.sm,
    marginTop: -SPACING.sm,
  },
  archiveSearchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 38,
    paddingHorizontal: SPACING.md,
    gap: SPACING.sm,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.sm,
  },
  archiveSearchInput: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 13,
    color: COLORS.ink,
    paddingVertical: 0,
  },
  archiveSearchClear: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  archiveFilterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  archiveFilterPill: {
    flex: 1,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.sm,
  },
  archiveFilterPillActive: {
    backgroundColor: COLORS.klein,
    borderColor: COLORS.klein,
  },
  archiveFilterText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  archiveFilterTextActive: {
    color: '#FFFFFF',
  },
  archiveEmptyBox: {
    paddingVertical: SPACING.lg,
    paddingHorizontal: SPACING.md,
    backgroundColor: COLORS.surface,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: COLORS.hairline,
    alignItems: 'center',
  },
  archiveEmptyText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.inkMuted,
  },
  archiveActionBtn: {
    width: 36,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  archiveDeleteBtn: {
    width: 36,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Delete Confirm Modal (sharp 0-2px architectural block, 1px charcoal frame, zero soft shadow)
  confirmBackdrop: {
    flex: 1,
    backgroundColor: COLORS.scrim,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.lg,
  },
  confirmCard: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: COLORS.surface,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.ink,
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  confirmTitle: {
    fontFamily: FONTS.display,
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.ink,
  },
  confirmBody: {
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 20,
    color: COLORS.inkSecondary,
  },
  confirmErrorBox: {
    borderLeftWidth: 3,
    borderLeftColor: COLORS.crimson,
    backgroundColor: COLORS.crimsonTint,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.sm,
  },
  confirmErrorText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.crimson,
  },
  confirmActions: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginTop: SPACING.xs,
  },
  confirmBtnFlex: {
    flex: 1,
  },
  pressed: {
    opacity: 0.78,
  },
});
