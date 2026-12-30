import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, {
  Circle,
  Defs,
  Ellipse,
  G,
  Line,
  Mask,
  Polygon,
  Rect,
} from 'react-native-svg';
import { ChevronRight, LogIn, RefreshCw, Search, X } from 'lucide-react-native';
import {
  updateGlobalStatsPreferences,
  type GlobalStatsResponse,
  type GlobalStatsTeaserResponse,
  type MobileGlobalStatsTimeRange,
} from '../api/mobileApiClient';
import {
  CelestialBackdrop,
  RoleMedallion,
  SectionHeader,
} from '../components/TarotPrimitives';
import { UserAvatar } from '../components/UserAvatar';
import type {
  MobileLocalRoleRow,
  MobileLocalScriptRow,
  MobileLocalStatsModel,
} from '../core/mobileLocalStats';
import {
  buildGlobalStatsCacheKey,
  buildLocalStatsCacheKey,
  buildNonSampleIdsUpdatedAt,
  clearAllStatsCaches,
  getOrAggregateLocalStats,
  getOrFetchGlobalStats,
  getOrFetchGlobalTeaser,
  invalidateGlobalStatsCache,
  invalidateGlobalTeaserCache,
  invalidateLocalStatsCache,
  peekGlobalStats,
  peekGlobalTeaser,
  peekLocalStats,
} from '../core/statsPreloadCache';
import {
  officialRoleLibrary,
  type FactionId,
  type MatchSummary,
} from '../core/sharedEngine';
import { triggerHaptic } from '../motion/haptics';
import { authSyncStore, useAuthSync } from '../storage/authSyncStore';
import { useMobileMatches } from '../storage/matchStore';
import {
  COLORS,
  FONTS,
  RADII,
  SPACING,
  getFactionColor,
  getFactionLabel,
} from '../theme/gothicTarot';

export interface StatsLeaderboardScreenProps {
  onRequireLogin?: () => void;
  testID?: string;
}

type StatsScopeTab = 'global' | 'mine';
type LeaderboardSubTab = 'scripts' | 'roles' | 'contributors';
type SourceFilter = 'all' | 'official' | 'custom';
type SortMode = 'matches' | 'goodRate' | 'balance';

const TIME_RANGE_OPTIONS: ReadonlyArray<{
  key: MobileGlobalStatsTimeRange;
  label: string;
}> = [
  { key: 'all', label: '全部' },
  { key: '30d', label: '近30天' },
  { key: '90d', label: '近90天' },
  { key: 'year', label: '今年' },
];

interface LeaderboardScriptRow {
  scriptId: string;
  scriptName: string;
  editionType: 'official' | 'custom';
  matches: number;
  goodWins: number;
  evilWins: number;
  storytellerCount: number;
  goodWinRatePct: number | null;
  evilWinRatePct: number | null;
  avgPlayers: number;
}

interface LeaderboardRoleRow {
  roleId: string;
  roleName: string;
  faction: FactionId;
  isOfficial: boolean;
  appearances: number;
  decidedGames: number;
  wins: number;
  survivedCount: number;
  pickRatePct: number | null;
  winRatePct: number | null;
  survivalRatePct: number | null;
}

interface LeaderboardContributorRow {
  storytellerId: string;
  cleanHandle: string;
  displayName: string;
  handle: string;
  avatarUrl: string | null;
  publicMatches: number;
  goodWinRatePct: number | null;
  badgeLabel: string;
  subtitleText: string;
  trailingMetricText: string;
  editionHint: 'official' | 'custom' | 'all';
}

type StatsDetailModalTarget =
  | { kind: 'global-script'; row: LeaderboardScriptRow }
  | { kind: 'global-role'; row: LeaderboardRoleRow; imageUrl?: string }
  | { kind: 'local-script'; row: MobileLocalScriptRow }
  | { kind: 'local-role'; row: MobileLocalRoleRow };

interface GlobalStatsFetchState {
  requestKey: string | null;
  data: GlobalStatsResponse | null;
  error: string | null;
}

const INITIAL_GLOBAL_FETCH_STATE: GlobalStatsFetchState = {
  requestKey: null,
  data: null,
  error: null,
};

const STATS_PAGE_SIZE = 30;

const EMPTY_GLOBAL_ROWS: {
  scripts: LeaderboardScriptRow[];
  roles: LeaderboardRoleRow[];
  contributors: LeaderboardContributorRow[];
} = {
  scripts: [],
  roles: [],
  contributors: [],
};

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function toSafeCount(val: number | null | undefined): number {
  return typeof val === 'number' && Number.isFinite(val) ? val : 0;
}

function formatNumber(n: number | null | undefined): string {
  return toSafeCount(n).toLocaleString('en-US');
}

function normalizeServerPct(
  val: number | null | undefined,
  fallback: number,
): number {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return fallback;
  }
  return clamp(Math.round(val * 10) / 10, 0, 100);
}

function normalizeOptionalServerPct(
  val: number | null | undefined,
): number | null {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return null;
  }
  return clamp(Math.round(val * 10) / 10, 0, 100);
}

function compareNullableRate(
  a: number | null,
  b: number | null,
  mode: 'goodRate' | 'balance',
): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  if (mode === 'goodRate') return b - a;
  return Math.abs(a - 50) - Math.abs(b - 50);
}

function normalizeFactionId(raw: string): FactionId {
  switch (raw) {
    case 'townsfolk':
    case 'outsider':
    case 'minion':
    case 'demon':
    case 'traveler':
    case 'fabled':
    case 'loric':
      return raw;
    default:
      return 'unknown';
  }
}

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

function mapLiveGlobalRows(res: GlobalStatsResponse | null | undefined): {
  scripts: LeaderboardScriptRow[];
  roles: LeaderboardRoleRow[];
  contributors: LeaderboardContributorRow[];
} {
  const rawScripts = Array.isArray(res?.scripts) ? res.scripts : [];
  const rawRoles = Array.isArray(res?.roles) ? res.roles : [];
  const rawContributors = Array.isArray(res?.contributors)
    ? res.contributors
    : [];

  const scripts: LeaderboardScriptRow[] = rawScripts.map((item) => {
    const goodPct = normalizeOptionalServerPct(item.goodRate);
    const evilPct =
      goodPct !== null ? Math.round((100 - goodPct) * 10) / 10 : null;
    const key = typeof item.scriptKey === 'string' ? item.scriptKey : '';
    return {
      scriptId: key || item.nameZh || item.nameEn || 'script',
      scriptName: item.nameZh || item.nameEn || key || '未命名剧本',
      editionType: item.isOfficial ? 'official' : 'custom',
      matches: toSafeCount(item.matches),
      goodWins: toSafeCount(item.goodWins),
      evilWins: toSafeCount(item.evilWins),
      storytellerCount: toSafeCount(item.storytellerCount),
      goodWinRatePct: goodPct,
      evilWinRatePct: evilPct,
      avgPlayers: toSafeCount(item.avgPlayers),
    };
  });

  const roles: LeaderboardRoleRow[] = rawRoles.map((item) => {
    const key = typeof item.roleKey === 'string' ? item.roleKey : '';
    return {
      roleId: key || item.nameZh || item.nameEn || 'role',
      roleName: item.nameZh || item.nameEn || key || '未知角色',
      faction: normalizeFactionId(
        typeof item.faction === 'string' ? item.faction : 'unknown',
      ),
      isOfficial: Boolean(item.isOfficial),
      appearances: toSafeCount(item.appearances),
      decidedGames: toSafeCount(item.decidedGames),
      wins: toSafeCount(item.wins),
      survivedCount: toSafeCount(item.survivedCount),
      pickRatePct: normalizeOptionalServerPct(item.pickRate),
      winRatePct: normalizeOptionalServerPct(item.winRate),
      survivalRatePct: normalizeOptionalServerPct(item.survivalRate),
    };
  });

  const contributors: LeaderboardContributorRow[] = rawContributors.map(
    (item) => {
      const rawHandle = typeof item.handle === 'string' ? item.handle : '';
      const cleanHandle = rawHandle.replace(/^@+/, '') || 'storyteller';
      const goodPct = normalizeOptionalServerPct(item.goodRate);
      const rawDisplayName =
        typeof item.displayName === 'string' ? item.displayName.trim() : '';
      return {
        storytellerId: cleanHandle,
        cleanHandle,
        displayName: rawDisplayName || cleanHandle,
        handle: `@${cleanHandle}`,
        avatarUrl:
          typeof item.avatarUrl === 'string' && item.avatarUrl.trim().length > 0
            ? item.avatarUrl.trim()
            : null,
        publicMatches: toSafeCount(item.eligibleMatches),
        goodWinRatePct: goodPct,
        badgeLabel: item.groupBadge?.label ?? '统计贡献者',
        subtitleText: `@${cleanHandle} · 全站统计贡献`,
        trailingMetricText:
          goodPct !== null ? `善胜 ${goodPct}%` : '待完结',
        editionHint: 'all',
      };
    },
  );

  return { scripts, roles, contributors };
}

/* -------------------------------------------------------------------------- */
/* Celestial Syzygy Win-Rate Artwork (Hero Card)                              */
/* -------------------------------------------------------------------------- */

const SYZYGY_W = 324;
const SYZYGY_H = 156;
const SYZYGY_CY = SYZYGY_H / 2 + 2;

const SYZYGY_INK = COLORS.ink;
const SYZYGY_GOOD = COLORS.klein;
const SYZYGY_EVIL = COLORS.crimson;

const SYZYGY_HATCH_INDICES = [0, 1, 2, 3, 4, 5, 6, 7] as const;
const SYZYGY_HALFTONE_DOTS = Array.from({ length: 12 }, (_, idx) => {
  const row = Math.floor(idx / 4);
  const col = idx % 4;
  return {
    key: `ht-${row}-${col}`,
    cx: 16 + col * 9,
    cy: SYZYGY_H - 12 - row * 9,
    r: 3 - col >= row ? 1.5 : 0.9,
  };
});

interface CelestialSyzygyChartProps {
  goodPct: number;
  evilPct: number;
  totalMatches: number;
  contextLabel: string;
  maskIdSuffix: string;
}

function CelestialSyzygyChart({
  goodPct,
  evilPct,
  totalMatches,
  contextLabel,
  maskIdSuffix,
}: CelestialSyzygyChartProps) {
  const clampedGood = clamp(goodPct, 0, 100);
  const clampedEvil = clamp(100 - clampedGood, 0, 100);
  const diff = goodPct - evilPct;
  const balanceTag =
    Math.abs(diff) <= 2 ? '势均力敌' : diff > 0 ? '善良占优' : '邪恶占优';
  const balanceColor =
    Math.abs(diff) <= 2
      ? SYZYGY_INK
      : diff > 0
        ? SYZYGY_GOOD
        : SYZYGY_EVIL;

  const rGood = 27 + (clampedGood / 100) * 25;
  const rEvil = 27 + (clampedEvil / 100) * 25;
  const delta = (clampedGood - clampedEvil) * 0.34;
  const cxGood = 132 + delta * 0.34;
  const cxEvil = 196 + delta * 0.34;
  const pivotX = (cxGood + rGood + (cxEvil - rEvil)) / 2;
  const maskId = `syzygy-moon-mask-${maskIdSuffix}`;

  const solarRays = Array.from({ length: 17 }, (_, i) => {
    const deg = 100 + (i / 16) * 160;
    const rad = (deg * Math.PI) / 180;
    const isMajor = i % 2 === 0;
    const len = isMajor
      ? 13 + (clampedGood / 100) * 13
      : 6 + (clampedGood / 100) * 6;
    const r0 = rGood + 2.5;
    const r1 = r0 + len;
    const spread = isMajor ? 0.045 : 0.025;
    const x0a = cxGood + Math.cos(rad - spread) * r0;
    const y0a = SYZYGY_CY + Math.sin(rad - spread) * r0;
    const x0b = cxGood + Math.cos(rad + spread) * r0;
    const y0b = SYZYGY_CY + Math.sin(rad + spread) * r0;
    const xt = cxGood + Math.cos(rad) * r1;
    const yt = SYZYGY_CY + Math.sin(rad) * r1;
    return {
      key: `ray-${i}`,
      isMajor,
      points: `${x0a.toFixed(1)},${y0a.toFixed(1)} ${xt.toFixed(1)},${yt.toFixed(1)} ${x0b.toFixed(1)},${y0b.toFixed(1)}`,
    };
  });

  return (
    <View testID="stats-balance-scale-card" style={styles.heroScaleCard}>
      <View style={styles.heroTopRow}>
        <Text style={styles.heroOverline}>阵营胜率</Text>
        <Text style={[styles.heroBalanceLabel, { color: balanceColor }]}>
          {balanceTag}
        </Text>
      </View>

      <View style={styles.syzygyStageWrap}>
        <Svg
          width="100%"
          height={SYZYGY_H}
          viewBox={`0 0 ${SYZYGY_W} ${SYZYGY_H}`}
          fill="none"
        >
          <Defs>
            <Mask id={maskId}>
              <Rect x={0} y={0} width={SYZYGY_W} height={SYZYGY_H} fill="#FFFFFF" />
              <Circle
                cx={cxEvil - rEvil * 0.28}
                cy={SYZYGY_CY - rEvil * 0.06}
                r={rEvil * 0.88}
                fill="#000000"
              />
            </Mask>
          </Defs>

          {/* Corner architectural registration ticks */}
          <Line
            x1={8}
            y1={8}
            x2={18}
            y2={8}
            stroke={SYZYGY_INK}
            strokeWidth={0.85}
            strokeOpacity={0.35}
          />
          <Line
            x1={8}
            y1={8}
            x2={8}
            y2={18}
            stroke={SYZYGY_INK}
            strokeWidth={0.85}
            strokeOpacity={0.35}
          />
          <Line
            x1={SYZYGY_W - 18}
            y1={SYZYGY_H - 8}
            x2={SYZYGY_W - 8}
            y2={SYZYGY_H - 8}
            stroke={SYZYGY_INK}
            strokeWidth={0.85}
            strokeOpacity={0.35}
          />
          <Line
            x1={SYZYGY_W - 8}
            y1={SYZYGY_H - 18}
            x2={SYZYGY_W - 8}
            y2={SYZYGY_H - 8}
            stroke={SYZYGY_INK}
            strokeWidth={0.85}
            strokeOpacity={0.35}
          />

          {/* Top-right crimson architectural hatching & bottom-left Klein halftone dots */}
          {SYZYGY_HATCH_INDICES.map((i) => {
            const ox = 228 + i * 11;
            return (
              <Line
                key={`h-${i}`}
                x1={ox}
                y1={14}
                x2={ox + 26}
                y2={40}
                stroke={SYZYGY_EVIL}
                strokeWidth={0.7}
                strokeOpacity={0.28}
              />
            );
          })}
          {SYZYGY_HALFTONE_DOTS.map((dot) => (
            <Circle
              key={dot.key}
              cx={dot.cx}
              cy={dot.cy}
              r={dot.r}
              fill={SYZYGY_GOOD}
              fillOpacity={0.26}
            />
          ))}

          {/* Tilted celestial orbital ellipses */}
          <G transform={`rotate(-14 ${SYZYGY_W / 2} ${SYZYGY_CY})`}>
            <Ellipse
              cx={SYZYGY_W / 2}
              cy={SYZYGY_CY}
              rx={136}
              ry={36}
              stroke={SYZYGY_GOOD}
              strokeWidth={0.85}
              strokeOpacity={0.45}
            />
            <Ellipse
              cx={SYZYGY_W / 2}
              cy={SYZYGY_CY}
              rx={120}
              ry={52}
              stroke={SYZYGY_INK}
              strokeWidth={0.65}
              strokeOpacity={0.16}
              strokeDasharray="2 5"
            />
            <Circle
              cx={SYZYGY_W / 2 - 136}
              cy={SYZYGY_CY}
              r={2.5}
              fill={SYZYGY_GOOD}
            />
            <Rect
              x={SYZYGY_W / 2 + 133.5}
              y={SYZYGY_CY - 2.5}
              width={5}
              height={5}
              fill={SYZYGY_EVIL}
            />
          </G>

          {/* Horizontal Klein Blue calibration datum line */}
          <Line
            x1={12}
            y1={SYZYGY_CY}
            x2={SYZYGY_W - 12}
            y2={SYZYGY_CY}
            stroke={SYZYGY_GOOD}
            strokeWidth={0.9}
            strokeOpacity={0.55}
          />

          {/* Good daylight sun disc & tapered rays */}
          {solarRays.map((ray) => (
            <Polygon
              key={ray.key}
              points={ray.points}
              fill={ray.isMajor ? SYZYGY_GOOD : SYZYGY_INK}
              fillOpacity={ray.isMajor ? 0.88 : 0.32}
            />
          ))}
          <Circle
            cx={cxGood}
            cy={SYZYGY_CY}
            r={rGood}
            fill={COLORS.surface}
            stroke={SYZYGY_GOOD}
            strokeWidth={1.35}
          />
          <Circle
            cx={cxGood}
            cy={SYZYGY_CY}
            r={rGood * 0.72}
            stroke={SYZYGY_GOOD}
            strokeWidth={0.7}
            strokeOpacity={0.4}
            strokeDasharray="2 4"
          />
          <Circle
            cx={cxGood}
            cy={SYZYGY_CY}
            r={rGood * 0.34}
            fill={SYZYGY_GOOD}
          />
          <Circle
            cx={cxGood}
            cy={SYZYGY_CY}
            r={rGood * 0.13}
            fill={COLORS.surface}
          />

          {/* Evil eclipse body: charcoal core + razor crimson crescent limb */}
          <Circle
            cx={cxEvil}
            cy={SYZYGY_CY}
            r={rEvil}
            fill={SYZYGY_INK}
            fillOpacity={0.96}
          />
          <Circle
            cx={cxEvil}
            cy={SYZYGY_CY}
            r={rEvil}
            fill={SYZYGY_EVIL}
            mask={`url(#${maskId})`}
          />
          <Circle
            cx={cxEvil}
            cy={SYZYGY_CY}
            r={rEvil + 4.5}
            stroke={SYZYGY_EVIL}
            strokeWidth={0.75}
            strokeOpacity={0.5}
            strokeDasharray="1.5 4"
          />

          {/* Vertical syzygy meridian needle & diamond pivot */}
          <Line
            x1={pivotX}
            y1={12}
            x2={pivotX}
            y2={SYZYGY_H - 12}
            stroke={SYZYGY_INK}
            strokeWidth={1}
          />
          <Polygon
            points={`${pivotX.toFixed(1)},${(SYZYGY_CY - 5.5).toFixed(1)} ${(pivotX + 4.5).toFixed(1)},${SYZYGY_CY.toFixed(1)} ${pivotX.toFixed(1)},${(SYZYGY_CY + 5.5).toFixed(1)} ${(pivotX - 4.5).toFixed(1)},${SYZYGY_CY.toFixed(1)}`}
            fill={COLORS.surface}
            stroke={SYZYGY_GOOD}
            strokeWidth={1.3}
          />
          <Circle cx={pivotX} cy={SYZYGY_CY} r={1.6} fill={SYZYGY_GOOD} />
        </Svg>
      </View>

      <View style={styles.editorialReadoutRow}>
        <View style={styles.readoutSideLeft}>
          <View style={styles.readoutLabelRow}>
            <View style={styles.readoutDotGood} />
            <Text style={styles.readoutLabelGood}>善良阵营</Text>
          </View>
          <Text style={styles.readoutPctGood}>{goodPct.toFixed(1)}%</Text>
        </View>

        <View style={styles.readoutCenter}>
          <Text style={styles.readoutTotalNum}>{formatNumber(totalMatches)}</Text>
          <Text style={styles.readoutTotalLabel} numberOfLines={1}>
            {contextLabel}
          </Text>
        </View>

        <View style={styles.readoutSideRight}>
          <View style={styles.readoutLabelRow}>
            <Text style={styles.readoutLabelEvil}>邪恶阵营</Text>
            <View style={styles.readoutDotEvil} />
          </View>
          <Text style={styles.readoutPctEvil}>{evilPct.toFixed(1)}%</Text>
        </View>
      </View>
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* Architectural Square Rank Stamp (01 / 02 / 03 in Klein Blue & Charcoal)    */
/* -------------------------------------------------------------------------- */

function RankIndexCell({ rank }: { rank: number }) {
  const code = String(rank).padStart(2, '0');

  if (rank === 1) {
    return (
      <View style={[styles.rankStampBase, styles.rankStampFirst]}>
        <Text style={styles.rankStampSolidText}>{code}</Text>
      </View>
    );
  }

  if (rank === 2) {
    return (
      <View style={[styles.rankStampBase, styles.rankStampSecond]}>
        <Text style={styles.rankStampSolidText}>{code}</Text>
      </View>
    );
  }

  if (rank === 3) {
    return (
      <View style={[styles.rankStampBase, styles.rankStampThird]}>
        <Text style={styles.rankStampOutlineText}>{code}</Text>
      </View>
    );
  }

  return (
    <View style={[styles.rankStampBase, styles.rankStampPlain]}>
      <Text style={styles.rankPlainText}>{code}</Text>
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* Main Screen                                                                */
/* -------------------------------------------------------------------------- */

export function StatsLeaderboardScreen({
  onRequireLogin,
  testID,
}: StatsLeaderboardScreenProps) {
  const insets = useSafeAreaInsets();
  const auth = useAuthSync();
  const { summaries: localSummaries, readMatchTransient } =
    useMobileMatches();

  const [scopeTab, setScopeTab] = useState<StatsScopeTab>('global');
  const [subTab, setSubTab] = useState<LeaderboardSubTab>('scripts');
  const [timeRange, setTimeRange] =
    useState<MobileGlobalStatsTimeRange>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [sortMode, setSortMode] = useState<SortMode>('matches');
  const [visibleLimit, setVisibleLimit] = useState<number>(STATS_PAGE_SIZE);
  const [detailTarget, setDetailTarget] =
    useState<StatsDetailModalTarget | null>(null);
  const [optInSaving, setOptInSaving] = useState<boolean>(false);
  const [optInError, setOptInError] = useState<string | null>(null);

  // Streaming, interruptible local stats state for "我的统计"
  const [localReloadNonce, setLocalReloadNonce] = useState(0);
  const [minePullRefreshNonce, setMinePullRefreshNonce] = useState(0);
  const [localStatsState, setLocalStatsState] = useState<{
    key: string;
    model: MobileLocalStatsModel | null;
  }>({ key: '', model: null });
  const [localProgress, setLocalProgress] = useState<{
    key: string;
    done: number;
    total: number;
  }>({ key: '', done: 0, total: 0 });

  // Cloud global stats & teaser state for "全站大榜"
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [globalPullRefreshNonce, setGlobalPullRefreshNonce] = useState(0);
  const consumedRefreshNonceRef = useRef<number>(0);
  const [globalFetchState, setGlobalFetchState] =
    useState<GlobalStatsFetchState>(INITIAL_GLOBAL_FETCH_STATE);
  const [teaserState, setTeaserState] = useState<{
    nonce: number;
    data: GlobalStatsTeaserResponse | null;
  }>({ nonce: -1, data: null });

  const isLoggedIn = Boolean(auth.user && auth.sessionToken);
  const authScopeKey =
    isLoggedIn && auth.user
      ? `${auth.serverBaseUrl}::${auth.user.id}`
      : 'guest';
  const prevAuthScopeKeyRef = useRef<string>(authScopeKey);
  const cacheKey =
    isLoggedIn && auth.user
      ? buildGlobalStatsCacheKey(auth.serverBaseUrl, auth.user.id, timeRange)
      : null;
  const activeGlobalRequestKey =
    isLoggedIn && auth.sessionToken && cacheKey
      ? `${cacheKey}::${refreshNonce}`
      : null;
  const normalizedQuery = searchQuery.trim().toLowerCase();

  const nonSampleSummaries = useMemo(
    () => localSummaries.filter((s) => !s.isSample),
    [localSummaries],
  );
  const hasOnlySampleSummaries =
    localSummaries.length > 0 && nonSampleSummaries.length === 0;

  const nonSampleIdsUpdatedAt = useMemo(
    () => buildNonSampleIdsUpdatedAt(nonSampleSummaries),
    [nonSampleSummaries],
  );
  const localCacheKey = buildLocalStatsCacheKey(
    authScopeKey,
    localReloadNonce,
    nonSampleIdsUpdatedAt,
    timeRange,
  );

  // Clear caches and reset fetch state on logout or user switch.
  useEffect(() => {
    if (prevAuthScopeKeyRef.current === authScopeKey) {
      return;
    }
    prevAuthScopeKeyRef.current = authScopeKey;
    clearAllStatsCaches();
    consumedRefreshNonceRef.current = 0;
    setGlobalFetchState(INITIAL_GLOBAL_FETCH_STATE);
    setTeaserState({ nonce: -1, data: null });
    setLocalStatsState({ key: '', model: null });
    setLocalProgress({ key: '', done: 0, total: 0 });
    setGlobalPullRefreshNonce(0);
    setMinePullRefreshNonce(0);
  }, [authScopeKey]);

  // Aggregate "我的统计" incrementally via shared statsPreloadCache (0ms hit or attach to inflight prewarm).
  useEffect(() => {
    if (scopeTab !== 'mine' || nonSampleSummaries.length === 0) {
      return undefined;
    }
    if (
      peekLocalStats(localCacheKey) !== undefined ||
      localStatsState.key === localCacheKey
    ) {
      return undefined;
    }

    let cancelled = false;
    const summaryIds = nonSampleSummaries.map((s) => s.id);
    const targetKey = localCacheKey;

    void getOrAggregateLocalStats({
      cacheKey: targetKey,
      summaryIds,
      loadMatch: readMatchTransient,
      timeRange,
      isCancelled: () => cancelled,
      onProgress: (done, total) => {
        if (cancelled) return;
        setLocalProgress({ key: targetKey, done, total });
      },
    })
      .then((model) => {
        if (cancelled) return;
        setLocalStatsState({ key: targetKey, model });
      })
      .catch(() => {
        if (cancelled) return;
        setLocalStatsState({ key: targetKey, model: null });
      });

    return () => {
      cancelled = true;
    };
  }, [
    localCacheKey,
    localStatsState.key,
    nonSampleSummaries,
    readMatchTransient,
    scopeTab,
    timeRange,
  ]);

  // Fetch live global stats via shared statsPreloadCache (0ms hit or inflight deduplication), or real teaser when guest.
  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    if (activeGlobalRequestKey && auth.sessionToken && auth.user && cacheKey) {
      const token = auth.sessionToken;
      const userId = auth.user.id;
      const reqKey = activeGlobalRequestKey;
      const forceRefresh = refreshNonce > consumedRefreshNonceRef.current;
      if (forceRefresh) {
        consumedRefreshNonceRef.current = refreshNonce;
      }

      if (!forceRefresh && peekGlobalStats(cacheKey)) {
        return () => {
          active = false;
        };
      }

      void getOrFetchGlobalStats({
        serverBaseUrl: auth.serverBaseUrl,
        userId,
        token,
        timeRange,
        forceRefresh,
        signal: controller.signal,
      })
        .then((res) => {
          if (!active) return;
          setGlobalFetchState({
            requestKey: reqKey,
            data: res,
            error: null,
          });
        })
        .catch((err: unknown) => {
          if (!active || isAbortError(err)) return;
          setGlobalFetchState({
            requestKey: reqKey,
            data: null,
            error:
              err instanceof Error ? err.message : '无法获取全站实时统计',
          });

          void getOrFetchGlobalTeaser({
            serverBaseUrl: auth.serverBaseUrl,
            signal: controller.signal,
          })
            .then((teaserRes) => {
              if (!active) return;
              setTeaserState({ nonce: refreshNonce, data: teaserRes });
            })
            .catch(() => {
              // Silent degrade
            });
        });
    } else {
      const currentNonce = refreshNonce;
      const forceRefresh = refreshNonce > consumedRefreshNonceRef.current;
      if (forceRefresh) {
        consumedRefreshNonceRef.current = refreshNonce;
      }

      if (!forceRefresh && peekGlobalTeaser(auth.serverBaseUrl)) {
        return () => {
          active = false;
        };
      }

      void getOrFetchGlobalTeaser({
        serverBaseUrl: auth.serverBaseUrl,
        forceRefresh,
        signal: controller.signal,
      })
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
    activeGlobalRequestKey,
    auth.serverBaseUrl,
    auth.sessionToken,
    auth.user,
    cacheKey,
    refreshNonce,
    timeRange,
  ]);

  const cachedTeaser = peekGlobalTeaser(auth.serverBaseUrl);
  const globalTeaser =
    teaserState.nonce === refreshNonce
      ? (teaserState.data ?? cachedTeaser)
      : (cachedTeaser ?? teaserState.data);

  const handleRefreshGlobal = useCallback(() => {
    triggerHaptic('selection');
    if (cacheKey) {
      invalidateGlobalStatsCache(cacheKey);
    } else {
      invalidateGlobalTeaserCache(auth.serverBaseUrl);
    }
    setRefreshNonce((n) => n + 1);
  }, [auth.serverBaseUrl, cacheKey]);

  const handlePullRefresh = useCallback(() => {
    triggerHaptic('selection');
    if (scopeTab === 'mine') {
      invalidateLocalStatsCache();
      const nextLocalNonce = localReloadNonce + 1;
      setMinePullRefreshNonce(nextLocalNonce);
      setLocalReloadNonce(nextLocalNonce);
      return;
    }
    if (cacheKey) {
      invalidateGlobalStatsCache(cacheKey);
    } else {
      invalidateGlobalTeaserCache(auth.serverBaseUrl);
    }
    const nextNonce = refreshNonce + 1;
    setGlobalPullRefreshNonce(nextNonce);
    setRefreshNonce(nextNonce);
  }, [auth.serverBaseUrl, cacheKey, localReloadNonce, refreshNonce, scopeTab]);

  const handleChangeScopeTab = useCallback((next: StatsScopeTab) => {
    triggerHaptic('selection');
    setScopeTab(next);
    setGlobalPullRefreshNonce(0);
    setMinePullRefreshNonce(0);
  }, []);

  const handleChangeSubTab = useCallback((next: LeaderboardSubTab) => {
    triggerHaptic('selection');
    setSubTab(next);
    setVisibleLimit(STATS_PAGE_SIZE);
  }, []);

  const handleChangeTimeRange = useCallback(
    (next: MobileGlobalStatsTimeRange) => {
      triggerHaptic('selection');
      setTimeRange(next);
      setVisibleLimit(STATS_PAGE_SIZE);
      setGlobalPullRefreshNonce(0);
      setMinePullRefreshNonce(0);
    },
    [],
  );

  const handleChangeSearch = useCallback((text: string) => {
    setSearchQuery(text);
    setVisibleLimit(STATS_PAGE_SIZE);
  }, []);

  const handleChangeSource = useCallback((next: SourceFilter) => {
    triggerHaptic('selection');
    setSourceFilter(next);
    setVisibleLimit(STATS_PAGE_SIZE);
  }, []);

  const handleChangeSort = useCallback((next: SortMode) => {
    triggerHaptic('selection');
    setSortMode(next);
    setVisibleLimit(STATS_PAGE_SIZE);
  }, []);

  const handleToggleStatsOptIn = useCallback(async () => {
    if (!isLoggedIn || !auth.user || !auth.sessionToken || optInSaving) return;
    const nextOptIn = !(auth.user.statsOptIn ?? true);
    triggerHaptic('selection');
    setOptInSaving(true);
    setOptInError(null);
    try {
      const res = await updateGlobalStatsPreferences(
        auth.serverBaseUrl,
        auth.sessionToken,
        nextOptIn,
      );
      const resolvedOptIn =
        typeof res?.statsOptIn === 'boolean' ? res.statsOptIn : nextOptIn;
      await authSyncStore.updateCachedUser({
        ...auth.user,
        statsOptIn: resolvedOptIn,
      });
    } catch (err) {
      triggerHaptic('warning');
      setOptInError(
        err instanceof Error ? err.message : '更新全站匿名统计偏好失败',
      );
    } finally {
      setOptInSaving(false);
    }
  }, [auth.serverBaseUrl, auth.sessionToken, auth.user, isLoggedIn, optInSaving]);

  const recentMatchingLocalMatches = useMemo<MatchSummary[]>(() => {
    if (!detailTarget) return [];
    if (detailTarget.kind === 'local-script') {
      const targetName = detailTarget.row.scriptName.trim().toLowerCase();
      return nonSampleSummaries
        .filter((s) => {
          const zh = (s.scriptNameZh || s.scriptName || '').trim().toLowerCase();
          const raw = (s.scriptName || '').trim().toLowerCase();
          return zh === targetName || raw === targetName;
        })
        .slice(0, 6);
    }
    if (detailTarget.kind === 'local-role') {
      const targetRoleId = detailTarget.row.roleId.trim().toLowerCase();
      const targetRoleName = detailTarget.row.role.name.trim().toLowerCase();
      return nonSampleSummaries
        .filter((s) =>
          Array.isArray(s.seatRolePreviews) &&
          s.seatRolePreviews.some((seat) => {
            const rId = seat.role.id.trim().toLowerCase();
            const rName = seat.role.name.trim().toLowerCase();
            return rId === targetRoleId || rName === targetRoleName;
          }),
        )
        .slice(0, 6);
    }
    return [];
  }, [detailTarget, nonSampleSummaries]);

  const cachedDataForUser = cacheKey ? peekGlobalStats(cacheKey) : null;
  const globalReadyForCurrent =
    activeGlobalRequestKey !== null &&
    globalFetchState.requestKey === activeGlobalRequestKey;
  const liveGlobalStats = globalReadyForCurrent
    ? globalFetchState.data
    : cachedDataForUser;
  const globalLoading =
    activeGlobalRequestKey !== null &&
    globalFetchState.requestKey !== activeGlobalRequestKey &&
    !cachedDataForUser;
  const globalError = globalReadyForCurrent ? globalFetchState.error : null;

  const cachedLocal = peekLocalStats(localCacheKey);
  const hasCachedLocal = cachedLocal !== undefined;
  const localStatsLoading =
    scopeTab === 'mine' &&
    nonSampleSummaries.length > 0 &&
    !hasCachedLocal &&
    localStatsState.key !== localCacheKey;

  const isPullRefreshing =
    scopeTab === 'mine'
      ? minePullRefreshNonce > 0 &&
        minePullRefreshNonce === localReloadNonce &&
        localStatsLoading
      : globalPullRefreshNonce > 0 &&
        globalPullRefreshNonce === refreshNonce &&
        (isLoggedIn ? globalLoading : teaserState.nonce !== refreshNonce);

  // Resolve pre-aggregated "我的统计" model (0ms cache hit or completed async result).
  const myStatsModel: MobileLocalStatsModel | null =
    nonSampleSummaries.length === 0
      ? null
      : hasCachedLocal
        ? cachedLocal
        : localStatsState.key === localCacheKey
          ? localStatsState.model
          : null;
  const activeLocalProgress =
    localProgress.key === localCacheKey
      ? localProgress
      : { done: 0, total: nonSampleSummaries.length };

  const isGlobalLive = isLoggedIn && liveGlobalStats !== null;

  const activeGlobalRows = useMemo(() => {
    if (isGlobalLive && liveGlobalStats) {
      return mapLiveGlobalRows(liveGlobalStats);
    }
    return EMPTY_GLOBAL_ROWS;
  }, [isGlobalLive, liveGlobalStats]);

  const filteredScripts = useMemo<LeaderboardScriptRow[]>(() => {
    const list = activeGlobalRows.scripts.filter((item) => {
      if (sourceFilter !== 'all' && item.editionType !== sourceFilter) {
        return false;
      }
      if (
        normalizedQuery &&
        !item.scriptName.toLowerCase().includes(normalizedQuery)
      ) {
        return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortMode === 'goodRate' || sortMode === 'balance') {
        const rateCmp = compareNullableRate(
          a.goodWinRatePct,
          b.goodWinRatePct,
          sortMode,
        );
        if (rateCmp !== 0) return rateCmp;
      }
      return b.matches - a.matches;
    });
  }, [activeGlobalRows.scripts, normalizedQuery, sourceFilter, sortMode]);

  const filteredRoles = useMemo<LeaderboardRoleRow[]>(() => {
    const list = activeGlobalRows.roles.filter((item) => {
      if (sourceFilter === 'official' && !item.isOfficial) return false;
      if (sourceFilter === 'custom' && item.isOfficial) return false;
      if (
        normalizedQuery &&
        !item.roleName.toLowerCase().includes(normalizedQuery) &&
        !getFactionLabel(item.faction).includes(normalizedQuery)
      ) {
        return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortMode === 'goodRate' || sortMode === 'balance') {
        const rateCmp = compareNullableRate(
          a.winRatePct,
          b.winRatePct,
          sortMode,
        );
        if (rateCmp !== 0) return rateCmp;
      }
      return b.appearances - a.appearances;
    });
  }, [activeGlobalRows.roles, normalizedQuery, sourceFilter, sortMode]);

  const filteredContributors = useMemo<LeaderboardContributorRow[]>(() => {
    const list = activeGlobalRows.contributors.filter((item) => {
      if (
        sourceFilter !== 'all' &&
        item.editionHint !== 'all' &&
        item.editionHint !== sourceFilter
      ) {
        return false;
      }
      if (
        normalizedQuery &&
        !item.displayName.toLowerCase().includes(normalizedQuery) &&
        !item.subtitleText.toLowerCase().includes(normalizedQuery) &&
        !item.handle.toLowerCase().includes(normalizedQuery)
      ) {
        return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortMode === 'goodRate' || sortMode === 'balance') {
        const rateCmp = compareNullableRate(
          a.goodWinRatePct,
          b.goodWinRatePct,
          sortMode,
        );
        if (rateCmp !== 0) return rateCmp;
      }
      return b.publicMatches - a.publicMatches;
    });
  }, [activeGlobalRows.contributors, normalizedQuery, sourceFilter, sortMode]);

  const scaleMetrics = useMemo(() => {
    if (scopeTab === 'mine') {
      if (!myStatsModel) {
        return null;
      }
      return {
        goodPct: myStatsModel.goodWinRatePct,
        evilPct: myStatsModel.evilWinRatePct,
        totalMatches: myStatsModel.totalMatches,
        decidedMatches: myStatsModel.decidedMatches,
        contextLabel: '本地总场次',
      };
    }

    if (
      isGlobalLive &&
      liveGlobalStats?.overview &&
      sourceFilter === 'all' &&
      !normalizedQuery
    ) {
      const ov = liveGlobalStats.overview;
      const totalMatches = toSafeCount(ov.eligibleMatches);
      const rawDecided = toSafeCount(ov.goodWins) + toSafeCount(ov.evilWins);
      const hasRate =
        typeof ov.goodRate === 'number' && Number.isFinite(ov.goodRate);
      const goodPct = normalizeServerPct(ov.goodRate, 50);
      const evilPct =
        ov.evilRate !== null && ov.evilRate !== undefined
          ? normalizeServerPct(
              ov.evilRate,
              Math.round((100 - goodPct) * 10) / 10,
            )
          : Math.round((100 - goodPct) * 10) / 10;
      return {
        goodPct,
        evilPct,
        totalMatches,
        decidedMatches:
          rawDecided > 0 ? rawDecided : hasRate ? totalMatches : 0,
        contextLabel: '全站有效局',
      };
    }

    const teaserTotal = toSafeCount(globalTeaser?.totalMatches);
    if (!isLoggedIn && globalTeaser && teaserTotal > 0) {
      const goodPct = normalizeServerPct(globalTeaser.goodRate, 50);
      const evilPct =
        globalTeaser.evilRate !== null && globalTeaser.evilRate !== undefined
          ? normalizeServerPct(
              globalTeaser.evilRate,
              Math.round((100 - goodPct) * 10) / 10,
            )
          : Math.round((100 - goodPct) * 10) / 10;
      const teaserDecided = toSafeCount(globalTeaser.decidedMatches);
      return {
        goodPct,
        evilPct,
        totalMatches: teaserTotal,
        decidedMatches: teaserDecided > 0 ? teaserDecided : teaserTotal,
        contextLabel: '全站累计局',
      };
    }

    if (!isGlobalLive) {
      return null;
    }

    const sourcePool = (
      filteredScripts.length > 0 ? filteredScripts : activeGlobalRows.scripts
    ).filter(
      (s): s is LeaderboardScriptRow & { goodWinRatePct: number } =>
        s.goodWinRatePct !== null,
    );
    const total = sourcePool.reduce((sum, s) => sum + s.matches, 0);
    if (total <= 0) {
      return null;
    }
    const weightedGood = sourcePool.reduce(
      (sum, s) => sum + s.matches * s.goodWinRatePct,
      0,
    );
    const goodPct = Math.round((weightedGood / total) * 10) / 10;
    const evilPct = Math.round((100 - goodPct) * 10) / 10;
    return {
      goodPct,
      evilPct,
      totalMatches: total,
      decidedMatches: total,
      contextLabel:
        sourceFilter === 'all' && !normalizedQuery
          ? '全站有效局'
          : '筛选范围场次',
    };
  }, [
    activeGlobalRows.scripts,
    filteredScripts,
    globalTeaser,
    isGlobalLive,
    isLoggedIn,
    liveGlobalStats,
    myStatsModel,
    normalizedQuery,
    scopeTab,
    sourceFilter,
  ]);

  const showBalanceScale = useMemo(() => {
    if (!scaleMetrics || scaleMetrics.totalMatches <= 0) {
      return false;
    }
    if (scopeTab === 'mine') {
      return (
        !localStatsLoading &&
        myStatsModel !== null &&
        myStatsModel.decidedMatches > 0
      );
    }
    if (!isLoggedIn) {
      return toSafeCount(globalTeaser?.totalMatches) > 0;
    }
    return isGlobalLive && scaleMetrics.decidedMatches > 0;
  }, [
    globalTeaser,
    isGlobalLive,
    isLoggedIn,
    localStatsLoading,
    myStatsModel,
    scaleMetrics,
    scopeTab,
  ]);

  const searchPlaceholder =
    subTab === 'scripts'
      ? '检索剧本名称'
      : subTab === 'roles'
        ? '检索角色名或阵营'
        : '检索说书人或代表剧本';

  const renderTimeRangePills = () => (
    <View style={styles.timeRangeRow} testID="stats-time-range-bar">
      {TIME_RANGE_OPTIONS.map((opt) => {
        const active = timeRange === opt.key;
        return (
          <Pressable
            key={opt.key}
            testID={`stats-range-${opt.key}`}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => handleChangeTimeRange(opt.key)}
            style={[
              styles.timeRangePill,
              active ? styles.timeRangePillActive : null,
            ]}
          >
            <Text
              style={[
                styles.timeRangeText,
                active ? styles.timeRangeTextActive : null,
              ]}
            >
              {opt.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );

  const renderLoadMoreButton = (totalCount: number) => {
    const remaining = totalCount - visibleLimit;
    if (remaining <= 0) return null;
    return (
      <Pressable
        testID="stats-load-more-btn"
        accessibilityRole="button"
        accessibilityLabel={`展开更多，剩余 ${remaining} 项`}
        onPress={() => {
          triggerHaptic('selection');
          setVisibleLimit((prev) => prev + STATS_PAGE_SIZE);
        }}
        style={({ pressed }) => [
          styles.loadMoreBtn,
          pressed ? styles.rowPressed : null,
        ]}
      >
        <Text style={styles.loadMoreBtnText}>
          展开更多（剩余 {remaining} 项）
        </Text>
      </Pressable>
    );
  };

  const renderScriptLeaderboard = () => {
    if (filteredScripts.length === 0) {
      return (
        <View style={styles.emptyState}>
          <Text style={styles.emptyTitle}>暂无符合条件的剧本记录</Text>
        </View>
      );
    }

    const visibleScripts = filteredScripts.slice(0, visibleLimit);

    return (
      <View style={styles.rankList} testID="stats-list-scripts">
        {visibleScripts.map((item, idx) => (
          <Pressable
            key={item.scriptId}
            testID={`stats-script-row-${item.scriptId}`}
            accessibilityRole="button"
            accessibilityLabel={`查看 ${item.scriptName} 统计详情`}
            onPress={() => {
              triggerHaptic('selection');
              setDetailTarget({ kind: 'global-script', row: item });
            }}
            style={({ pressed }) => [
              styles.rankRow,
              idx > 0 ? styles.rankRowDivider : null,
              pressed ? styles.rowPressed : null,
            ]}
          >
            <RankIndexCell rank={idx + 1} />
            <View style={styles.rankMain}>
              <View style={styles.rankTitleLine}>
                <View style={styles.rankNameWrap}>
                  <Text style={styles.rankPrimaryName} numberOfLines={1}>
                    {item.scriptName}
                  </Text>
                  {item.editionType === 'custom' ? (
                    <Text style={styles.customQuietTag}>自制</Text>
                  ) : null}
                </View>
                <View style={styles.rankTrailingCluster}>
                  <Text style={styles.rankCountNumeric}>
                    {formatNumber(item.matches)} 局
                  </Text>
                  <ChevronRight
                    size={14}
                    strokeWidth={1.6}
                    color={COLORS.inkMuted}
                  />
                </View>
              </View>

              {item.goodWinRatePct !== null && item.evilWinRatePct !== null ? (
                <View style={styles.dualBarRow}>
                  <Text style={styles.goodPctMicro}>
                    善 {item.goodWinRatePct}%
                  </Text>
                  <View style={styles.dualBarTrack}>
                    <View
                      style={[
                        styles.dualBarGood,
                        { width: `${item.goodWinRatePct}%` },
                      ]}
                    />
                    <View style={styles.dualBarMidTick} />
                    <View
                      style={[
                        styles.dualBarEvil,
                        { width: `${item.evilWinRatePct}%` },
                      ]}
                    />
                  </View>
                  <Text style={styles.evilPctMicro}>
                    恶 {item.evilWinRatePct}%
                  </Text>
                </View>
              ) : (
                <View style={styles.neutralBarRow}>
                  <View style={styles.neutralBarTrack} />
                  <Text style={styles.neutralBarLabel}>待完结</Text>
                </View>
              )}
            </View>
          </Pressable>
        ))}
        {renderLoadMoreButton(filteredScripts.length)}
      </View>
    );
  };

  const renderRoleLeaderboard = () => {
    if (filteredRoles.length === 0) {
      return (
        <View style={styles.emptyState}>
          <Text style={styles.emptyTitle}>暂无符合条件的角色记录</Text>
        </View>
      );
    }

    const visibleRoles = filteredRoles.slice(0, visibleLimit);

    return (
      <View style={styles.rankList} testID="stats-list-roles">
        {visibleRoles.map((item, idx) => {
          const officialDef = officialRoleLibrary.getRoleSync(
            item.roleId,
            'zh-CN',
          );
          const isCustomRole = !item.isOfficial && !officialDef;
          const factionInk = getFactionColor(item.faction);
          const isEvilFaction =
            item.faction === 'minion' || item.faction === 'demon';

          return (
            <Pressable
              key={item.roleId}
              testID={`stats-role-row-${item.roleId}`}
              accessibilityRole="button"
              accessibilityLabel={`查看 ${item.roleName} 统计详情`}
              onPress={() => {
                triggerHaptic('selection');
                setDetailTarget({
                  kind: 'global-role',
                  row: item,
                  imageUrl: officialDef?.imageUrl,
                });
              }}
              style={({ pressed }) => [
                styles.rankRow,
                idx > 0 ? styles.rankRowDivider : null,
                pressed ? styles.rowPressed : null,
              ]}
            >
              <RankIndexCell rank={idx + 1} />
              <RoleMedallion
                roleName={item.roleName}
                faction={item.faction}
                imageUrl={officialDef?.imageUrl}
                size={40}
                onDarkDial={false}
              />
              <View style={styles.rankMain}>
                <View style={styles.rankTitleLine}>
                  <View style={styles.rankNameWrap}>
                    <Text
                      style={[styles.rankPrimaryName, { color: factionInk }]}
                      numberOfLines={1}
                    >
                      {item.roleName}
                    </Text>
                    <Text style={styles.roleFactionTag}>
                      {getFactionLabel(item.faction)}
                    </Text>
                    {isCustomRole ? (
                      <Text style={styles.customQuietTag}>自制</Text>
                    ) : null}
                  </View>
                  <View style={styles.rankTrailingCluster}>
                    <Text style={styles.rankCountNumeric}>
                      {formatNumber(item.appearances)} 场
                    </Text>
                    <ChevronRight
                      size={14}
                      strokeWidth={1.6}
                      color={COLORS.inkMuted}
                    />
                  </View>
                </View>

                <View style={styles.singleBarRow}>
                  <View style={styles.singleBarTrack}>
                    <View
                      style={[
                        styles.singleBarFill,
                        {
                          width: `${item.winRatePct ?? 0}%`,
                          backgroundColor: isEvilFaction
                            ? COLORS.demon
                            : COLORS.townsfolk,
                        },
                      ]}
                    />
                  </View>
                  <Text style={styles.roleWinRateText}>
                    {item.winRatePct !== null ? `胜 ${item.winRatePct}%` : '胜 --'}
                  </Text>
                  <Text style={styles.roleSurvivalText}>
                    {item.survivalRatePct !== null
                      ? `存 ${item.survivalRatePct}%`
                      : '存 --'}
                  </Text>
                </View>
              </View>
            </Pressable>
          );
        })}
        {renderLoadMoreButton(filteredRoles.length)}
      </View>
    );
  };

  const renderContributorLeaderboard = () => {
    if (filteredContributors.length === 0) {
      return (
        <View style={styles.emptyState}>
          <Text style={styles.emptyTitle}>暂无符合条件的贡献榜记录</Text>
        </View>
      );
    }

    const visibleContributors = filteredContributors.slice(0, visibleLimit);

    return (
      <View style={styles.rankList} testID="stats-list-contributors">
        {visibleContributors.map((item, idx) => (
          <View
            key={item.storytellerId}
            testID={`stats-contributor-row-${item.storytellerId}`}
            style={[styles.rankRow, idx > 0 ? styles.rankRowDivider : null]}
          >
            <RankIndexCell rank={idx + 1} />
            {item.avatarUrl ? (
              <UserAvatar
                size={34}
                avatarUrl={item.avatarUrl}
                serverBaseUrl={auth.serverBaseUrl}
                displayName={item.displayName}
                handle={item.cleanHandle}
                testID={`stats-contributor-avatar-${item.storytellerId}`}
              />
            ) : null}
            <View style={styles.rankMain}>
              <View style={styles.rankTitleLine}>
                <View style={styles.rankNameWrap}>
                  <Text style={styles.rankPrimaryName} numberOfLines={1}>
                    {item.displayName}
                  </Text>
                  <Text style={styles.roleFactionTag}>{item.badgeLabel}</Text>
                </View>
                <Text style={styles.rankCountNumeric}>
                  {formatNumber(item.publicMatches)} 局
                </Text>
              </View>

              <View style={styles.contributorSubRow}>
                <Text style={styles.contributorFolio} numberOfLines={1}>
                  {item.subtitleText}
                </Text>
                <Text style={styles.contributorLikes}>
                  {item.trailingMetricText}
                </Text>
              </View>
            </View>
          </View>
        ))}
        {renderLoadMoreButton(filteredContributors.length)}
      </View>
    );
  };

  const renderGlobalGateOrState = () => {
    if (!isLoggedIn) {
      const teaserTotal = toSafeCount(globalTeaser?.totalMatches);
      const teaserStorytellers = toSafeCount(globalTeaser?.storytellerCount);
      const teaserTopScripts = Array.isArray(globalTeaser?.topScripts)
        ? globalTeaser.topScripts
        : [];
      return (
        <View testID="stats-login-required-card" style={styles.gateCard}>
          <View style={styles.gateHeadRow}>
            <Text style={styles.gateTitle}>登录账号查看完整全站大榜</Text>
            <Pressable
              testID="stats-refresh-btn"
              accessibilityRole="button"
              accessibilityLabel="刷新全站统计概览"
              onPress={handleRefreshGlobal}
              style={({ pressed }) => [
                styles.iconOnlyBtn,
                pressed ? styles.rowPressed : null,
              ]}
            >
              <RefreshCw
                size={16}
                color={COLORS.inkSecondary}
                strokeWidth={1.6}
              />
            </Pressable>
          </View>

          {teaserTotal > 0 ? (
            <Text style={styles.gateCountText}>
              {teaserStorytellers > 0
                ? `全站已累计 ${formatNumber(teaserTotal)} 局 · ${formatNumber(teaserStorytellers)} 位说书人`
                : `全站已累计 ${formatNumber(teaserTotal)} 局`}
            </Text>
          ) : null}

          <Text style={styles.gateSub}>
            全站剧本胜率、角色登场率与贡献榜面向已登录说书人开放，登录后自动与网页端同步。
          </Text>

          {onRequireLogin ? (
            <Pressable
              testID="stats-gate-login-btn"
              accessibilityRole="button"
              accessibilityLabel="登录账号"
              onPress={() => {
                triggerHaptic('selection');
                onRequireLogin();
              }}
              style={({ pressed }) => [
                styles.gatePrimaryBtn,
                pressed ? styles.rowPressed : null,
              ]}
            >
              <LogIn size={16} color="#FFFFFF" strokeWidth={1.6} />
              <Text style={styles.gatePrimaryBtnText}>登录账号</Text>
            </Pressable>
          ) : null}

          {teaserTopScripts.length > 0 ? (
            <View style={styles.teaserSection}>
              <Text style={styles.teaserHeading}>热门剧本概览</Text>
              {teaserTopScripts.slice(0, 5).map((item, idx) => {
                const gPct = normalizeServerPct(item.goodRate, 50);
                const ePct = Math.round((100 - gPct) * 10) / 10;
                return (
                  <View
                    key={item.scriptKey || `teaser-script-${idx}`}
                    style={[
                      styles.rankRow,
                      idx > 0 ? styles.rankRowDivider : null,
                    ]}
                  >
                    <RankIndexCell rank={idx + 1} />
                    <View style={styles.rankMain}>
                      <View style={styles.rankTitleLine}>
                        <Text style={styles.rankPrimaryName} numberOfLines={1}>
                          {item.nameZh || item.nameEn || item.scriptKey}
                        </Text>
                        <Text style={styles.rankCountNumeric}>
                          {formatNumber(item.matches)} 局
                        </Text>
                      </View>
                      <View style={styles.dualBarRow}>
                        <Text style={styles.goodPctMicro}>善 {gPct}%</Text>
                        <View style={styles.dualBarTrack}>
                          <View
                            style={[styles.dualBarGood, { width: `${gPct}%` }]}
                          />
                          <View style={styles.dualBarMidTick} />
                          <View
                            style={[styles.dualBarEvil, { width: `${ePct}%` }]}
                          />
                        </View>
                        <Text style={styles.evilPctMicro}>恶 {ePct}%</Text>
                      </View>
                    </View>
                  </View>
                );
              })}
            </View>
          ) : null}
        </View>
      );
    }

    if (globalLoading && !liveGlobalStats) {
      return (
        <View testID="stats-global-loading" style={styles.loadingCard}>
          <ActivityIndicator size="small" color={COLORS.klein} />
          <Text style={styles.loadingCardText}>正在同步全站统计大榜…</Text>
        </View>
      );
    }

    if (globalError && !liveGlobalStats) {
      return (
        <View testID="stats-global-error" style={styles.gateCard}>
          <Text style={styles.gateTitle}>无法获取全站实时统计</Text>
          <Text style={styles.gateSub}>{globalError}</Text>
          <Pressable
            testID="stats-retry-btn"
            accessibilityRole="button"
            accessibilityLabel="重试加载"
            onPress={handleRefreshGlobal}
            style={({ pressed }) => [
              styles.gatePrimaryBtn,
              pressed ? styles.rowPressed : null,
            ]}
          >
            <RefreshCw size={16} color="#FFFFFF" strokeWidth={1.6} />
            <Text style={styles.gatePrimaryBtnText}>重试</Text>
          </Pressable>
        </View>
      );
    }

    return null;
  };

  const renderMyStatsSection = () => {
    if (localStatsLoading) {
      const progressText =
        activeLocalProgress.total > 0
          ? `正在汇总本地对局统计（${activeLocalProgress.done}/${activeLocalProgress.total} 局）…`
          : '正在汇总本地对局统计…';
      return (
        <View style={styles.loadingCard} testID="stats-mine-loading">
          <ActivityIndicator size="small" color={COLORS.klein} />
          <Text style={styles.loadingCardText}>{progressText}</Text>
        </View>
      );
    }

    if (localSummaries.length === 0) {
      return (
        <View style={styles.gateCard} testID="stats-mine-empty">
          <Text style={styles.gateTitle}>暂无本地对局统计</Text>
          <Text style={styles.gateSub}>
            新建对局或登录同步云端记录后，这里会自动汇总个人剧本与角色胜率。
          </Text>
        </View>
      );
    }

    if (hasOnlySampleSummaries || (!myStatsModel && timeRange === 'all')) {
      return (
        <View style={styles.gateCard} testID="stats-mine-sample-only">
          <Text style={styles.gateTitle}>暂无真实对局统计</Text>
          <Text style={styles.gateSub}>
            当前本地仅包含示例对局，示例局不计入个人战绩；新建真实对局或登录同步云端记录后会自动汇总。
          </Text>
        </View>
      );
    }

    if (!myStatsModel) {
      return (
        <View style={styles.myStatsStack} testID="stats-mine-empty">
          {renderTimeRangePills()}
          <View style={styles.gateCard}>
            <Text style={styles.gateTitle}>所选时间范围内暂无对局统计</Text>
            <Text style={styles.gateSub}>
              可切换时间范围查看全部历史对局数据。
            </Text>
            {timeRange !== 'all' ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="查看全部时间"
                onPress={() => handleChangeTimeRange('all')}
                style={({ pressed }) => [
                  styles.gatePrimaryBtn,
                  pressed ? styles.rowPressed : null,
                ]}
              >
                <Text style={styles.gatePrimaryBtnText}>查看全部时间</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      );
    }

    const topPersonalRoles = myStatsModel.roles.slice(0, 6);

    return (
      <View style={styles.myStatsStack} testID="stats-mine-content">
        {/* Data provenance strip */}
        <View
          testID="stats-mine-source-badge"
          style={[styles.statusBanner, styles.statusBannerLive]}
        >
          <Text style={styles.statusBannerText}>本地对局统计</Text>
          <View style={[styles.sourceTagStamp, styles.sourceTagStampLive]}>
            <Text
              style={[
                styles.sourceTagStampText,
                styles.sourceTagStampTextLive,
              ]}
            >
              {formatNumber(myStatsModel.totalMatches)} 局有效记录
            </Text>
          </View>
        </View>

        {/* KPI summary band */}
        <View style={styles.mySectionBlock}>
          <SectionHeader
            title="手札战绩概览"
            meta={myStatsModel.sourceLabel}
          />

          <View style={styles.kpiRow}>
            <View style={styles.kpiCell}>
              <Text style={styles.kpiValueSilver}>
                {formatNumber(myStatsModel.totalMatches)}
              </Text>
              <Text style={styles.kpiLabel}>总局数</Text>
            </View>
            <View style={styles.kpiDivider} />
            <View style={styles.kpiCell}>
              <Text style={styles.kpiValueGood}>
                {formatNumber(myStatsModel.goodWins)}
              </Text>
              <Text style={styles.kpiLabel}>善良胜</Text>
            </View>
            <View style={styles.kpiDivider} />
            <View style={styles.kpiCell}>
              <Text style={styles.kpiValueEvil}>
                {formatNumber(myStatsModel.evilWins)}
              </Text>
              <Text style={styles.kpiLabel}>邪恶胜</Text>
            </View>
          </View>

          <View style={styles.myFavoriteStrip}>
            <View style={styles.myFavoritePair}>
              <Text style={styles.myFavoriteKey}>最常带剧本</Text>
              <Text style={styles.myFavoriteVal}>
                {myStatsModel.favoriteScript}
              </Text>
            </View>
            <Text style={styles.myStreakText}>
              {myStatsModel.recentStreakLabel}
            </Text>
          </View>
        </View>

        {/* Personal script distribution */}
        <View style={styles.mySectionBlock}>
          <SectionHeader
            title="个人剧本分布"
            meta={`${myStatsModel.scripts.length} 套剧本`}
          />

          {myStatsModel.scripts.length > 0 ? (
            <View style={styles.rankList}>
              {myStatsModel.scripts.map((sc, idx) => {
                const hasDecided = sc.goodWinRate !== null;
                const gRate = hasDecided
                  ? Math.round((sc.goodWinRate ?? 0) * 100)
                  : 0;
                const eRate = hasDecided ? 100 - gRate : 0;
                return (
                  <Pressable
                    key={sc.scriptName}
                    testID={`stats-mine-script-row-${idx}`}
                    accessibilityRole="button"
                    accessibilityLabel={`查看 ${sc.scriptName} 本地统计详情`}
                    onPress={() => {
                      triggerHaptic('selection');
                      setDetailTarget({ kind: 'local-script', row: sc });
                    }}
                    style={({ pressed }) => [
                      styles.myScriptRow,
                      idx > 0 ? styles.rankRowDivider : null,
                      pressed ? styles.rowPressed : null,
                    ]}
                  >
                    <View style={styles.rankTitleLine}>
                      <Text style={styles.rankPrimaryName}>
                        {sc.scriptName}
                      </Text>
                      <View style={styles.rankTrailingCluster}>
                        <Text style={styles.rankCountNumeric}>
                          {sc.games} 局 · 均 {sc.avgPlayers.toFixed(1)} 人
                        </Text>
                        <ChevronRight
                          size={14}
                          strokeWidth={1.6}
                          color={COLORS.inkMuted}
                        />
                      </View>
                    </View>
                    {hasDecided ? (
                      <View style={styles.dualBarRow}>
                        <Text style={styles.goodPctMicro}>
                          善 {sc.goodWins} 胜
                        </Text>
                        <View style={styles.dualBarTrack}>
                          <View
                            style={[styles.dualBarGood, { width: `${gRate}%` }]}
                          />
                          <View style={styles.dualBarMidTick} />
                          <View
                            style={[styles.dualBarEvil, { width: `${eRate}%` }]}
                          />
                        </View>
                        <Text style={styles.evilPctMicro}>
                          恶 {sc.evilWins} 胜
                        </Text>
                      </View>
                    ) : (
                      <View style={styles.neutralBarRow}>
                        <View style={styles.neutralBarTrack} />
                        <Text style={styles.neutralBarLabel}>暂无完结局</Text>
                      </View>
                    )}
                  </Pressable>
                );
              })}
            </View>
          ) : (
            <View style={styles.emptyState}>
              <Text style={styles.emptyTitle}>暂无剧本统计记录</Text>
            </View>
          )}
        </View>

        {/* Personal frequent roles with marble RoleMedallion */}
        <View style={styles.mySectionBlock}>
          <SectionHeader
            title="个人常驻角色分布"
            meta={`共 ${myStatsModel.totalRolesCount} 角色`}
          />

          {topPersonalRoles.length > 0 ? (
            <View style={styles.rankList}>
              {topPersonalRoles.map((row, idx) => {
                const factionInk = getFactionColor(row.role.faction);
                const hasDecided = row.winRate !== null;
                const winPct = hasDecided
                  ? Math.round((row.winRate ?? 0) * 100)
                  : 0;
                const isEvil =
                  row.role.faction === 'minion' || row.role.faction === 'demon';

                return (
                  <Pressable
                    key={row.groupKey}
                    testID={`stats-mine-role-row-${row.roleId}`}
                    accessibilityRole="button"
                    accessibilityLabel={`查看 ${row.role.name} 本地统计详情`}
                    onPress={() => {
                      triggerHaptic('selection');
                      setDetailTarget({ kind: 'local-role', row });
                    }}
                    style={({ pressed }) => [
                      styles.rankRow,
                      idx > 0 ? styles.rankRowDivider : null,
                      pressed ? styles.rowPressed : null,
                    ]}
                  >
                    <RoleMedallion
                      roleName={row.role.name}
                      faction={row.role.faction}
                      imageUrl={row.role.imageUrl}
                      size={40}
                      onDarkDial={false}
                    />
                    <View style={styles.rankMain}>
                      <View style={styles.rankTitleLine}>
                        <View style={styles.rankNameWrap}>
                          <Text
                            style={[
                              styles.rankPrimaryName,
                              { color: factionInk },
                            ]}
                            numberOfLines={1}
                          >
                            {row.role.name}
                          </Text>
                          <Text style={styles.roleFactionTag}>
                            {getFactionLabel(row.role.faction)}
                          </Text>
                        </View>
                        <View style={styles.rankTrailingCluster}>
                          <Text style={styles.rankCountNumeric}>
                            {row.games} 局
                          </Text>
                          <ChevronRight
                            size={14}
                            strokeWidth={1.6}
                            color={COLORS.inkMuted}
                          />
                        </View>
                      </View>
                      {hasDecided ? (
                        <View style={styles.singleBarRow}>
                          <View style={styles.singleBarTrack}>
                            <View
                              style={[
                                styles.singleBarFill,
                                {
                                  width: `${winPct}%`,
                                  backgroundColor: isEvil
                                    ? COLORS.demon
                                    : COLORS.townsfolk,
                                },
                              ]}
                            />
                          </View>
                          <Text style={styles.roleWinRateText}>
                            胜率 {winPct}%
                          </Text>
                        </View>
                      ) : (
                        <View style={styles.neutralBarRow}>
                          <View style={styles.neutralBarTrack} />
                          <Text style={styles.neutralBarLabel}>暂无完结局</Text>
                        </View>
                      )}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ) : (
            <View style={styles.emptyState}>
              <Text style={styles.emptyTitle}>暂无高频角色记录</Text>
            </View>
          )}
        </View>
      </View>
    );
  };

  return (
    <View testID={testID ?? 'stats-leaderboard-screen'} style={styles.root}>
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
        {/* Top header + scope switch */}
        <SectionHeader
          title="对局统计"
          style={styles.headerSection}
          right={
            <View style={styles.scopeSwitchShell}>
              <Pressable
                testID="stats-tab-global"
                accessibilityRole="tab"
                accessibilityState={{ selected: scopeTab === 'global' }}
                onPress={() => handleChangeScopeTab('global')}
                style={[
                  styles.scopeBtn,
                  scopeTab === 'global' ? styles.scopeBtnActive : null,
                ]}
              >
                <Text
                  style={[
                    styles.scopeLabel,
                    scopeTab === 'global' ? styles.scopeLabelActive : null,
                  ]}
                >
                  全站大榜
                </Text>
              </Pressable>
              <Pressable
                testID="stats-tab-mine"
                accessibilityRole="tab"
                accessibilityState={{ selected: scopeTab === 'mine' }}
                onPress={() => handleChangeScopeTab('mine')}
                style={[
                  styles.scopeBtn,
                  styles.scopeBtnDivider,
                  scopeTab === 'mine' ? styles.scopeBtnActive : null,
                ]}
              >
                <Text
                  style={[
                    styles.scopeLabel,
                    scopeTab === 'mine' ? styles.scopeLabelActive : null,
                  ]}
                >
                  我的统计
                </Text>
              </Pressable>
            </View>
          }
        />

        {/* Compact live summary strip when signed-in global stats are loaded */}
        {scopeTab === 'global' && isGlobalLive && liveGlobalStats?.overview ? (
          <View
            testID="stats-status-banner"
            style={[styles.statusBanner, styles.statusBannerLive]}
          >
            <View style={styles.statusBannerTextWrap}>
              <Text style={styles.statusBannerText} numberOfLines={1}>
                全站 {formatNumber(liveGlobalStats.overview.eligibleMatches)} 局有效样本 ·{' '}
                {formatNumber(liveGlobalStats.overview.storytellerCount)} 位说书人
              </Text>
            </View>
            <Pressable
              testID="stats-refresh-btn"
              accessibilityRole="button"
              accessibilityLabel="刷新全站统计"
              onPress={handleRefreshGlobal}
              disabled={globalLoading}
              style={({ pressed }) => [
                styles.bannerSecondaryBtn,
                pressed ? styles.rowPressed : null,
              ]}
            >
              <RefreshCw size={16} color={COLORS.ink} strokeWidth={1.6} />
              <Text style={styles.bannerSecondaryBtnText}>刷新</Text>
            </Pressable>
          </View>
        ) : null}

        {/* Compact global anonymous stats opt-in strip when signed in */}
        {scopeTab === 'global' && isLoggedIn && auth.user ? (
          <View style={styles.optInStrip}>
            <View style={styles.optInTextCol}>
              <Text style={styles.optInLabel}>参与全站匿名统计</Text>
              <Text style={styles.optInHint} numberOfLines={1}>
                {optInError
                  ? optInError
                  : (auth.user.statsOptIn ?? true)
                    ? '已开启，云端完结局将匿名计入大榜'
                    : '已关闭，你的对局不计入全站大榜'}
              </Text>
            </View>
            <Pressable
              testID="stats-optin-toggle"
              accessibilityRole="switch"
              accessibilityState={{
                checked: Boolean(auth.user.statsOptIn ?? true),
                disabled: optInSaving,
              }}
              accessibilityLabel="参与全站匿名统计开关"
              disabled={optInSaving}
              onPress={() => void handleToggleStatsOptIn()}
              style={({ pressed }) => [
                styles.optInSwitchTrack,
                (auth.user?.statsOptIn ?? true) ? styles.optInSwitchTrackOn : null,
                pressed ? styles.rowPressed : null,
              ]}
            >
              <View
                style={[
                  styles.optInSwitchThumb,
                  (auth.user?.statsOptIn ?? true) ? styles.optInSwitchThumbOn : null,
                ]}
              />
            </Pressable>
          </View>
        ) : null}

        {/* Time-range segmented pills for logged-in global (kept visible even on error) or non-empty local stats */}
        {(scopeTab === 'global' && isLoggedIn) ||
        (scopeTab === 'mine' &&
          !localStatsLoading &&
          myStatsModel !== null) ? (
          renderTimeRangePills()
        ) : null}

        {/* Hero Celestial Syzygy artwork (only when real decided data exists) */}
        {showBalanceScale && scaleMetrics ? (
          <CelestialSyzygyChart
            goodPct={scaleMetrics.goodPct}
            evilPct={scaleMetrics.evilPct}
            totalMatches={scaleMetrics.totalMatches}
            contextLabel={scaleMetrics.contextLabel}
            maskIdSuffix={scopeTab}
          />
        ) : null}

        {scopeTab === 'global' ? (
          isGlobalLive ? (
            <>
              <View style={styles.subTabBar}>
                {(
                  [
                    { key: 'scripts', label: '剧本榜' },
                    { key: 'roles', label: '角色榜' },
                    { key: 'contributors', label: '贡献榜' },
                  ] as const
                ).map((tab) => {
                  const active = subTab === tab.key;
                  return (
                    <Pressable
                      key={tab.key}
                      testID={`stats-subtab-${tab.key}`}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: active }}
                      onPress={() => handleChangeSubTab(tab.key)}
                      style={[
                        styles.subTabBtn,
                        active ? styles.subTabBtnActive : null,
                      ]}
                    >
                      <Text
                        style={[
                          styles.subTabText,
                          active ? styles.subTabTextActive : null,
                        ]}
                      >
                        {tab.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={styles.filterBlock}>
                <View style={styles.searchBar}>
                  <Search
                    size={16}
                    color={COLORS.inkSecondary}
                    strokeWidth={1.6}
                  />
                  <TextInput
                    testID="stats-search-input"
                    value={searchQuery}
                    onChangeText={handleChangeSearch}
                    placeholder={searchPlaceholder}
                    placeholderTextColor={COLORS.inkMuted}
                    style={styles.searchInput}
                    autoCorrect={false}
                    autoCapitalize="none"
                  />
                  {searchQuery.length > 0 ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="清空搜索"
                      onPress={() => {
                        triggerHaptic('selection');
                        handleChangeSearch('');
                      }}
                      hitSlop={8}
                    >
                      <X
                        size={16}
                        color={COLORS.inkSecondary}
                        strokeWidth={1.6}
                      />
                    </Pressable>
                  ) : null}
                </View>

                <View style={styles.inlineControlRow}>
                  <View style={styles.inlineGroup}>
                    {(
                      [
                        { key: 'all', label: '全部' },
                        { key: 'official', label: '官方' },
                        { key: 'custom', label: '自制' },
                      ] as const
                    ).map((opt) => {
                      const active = sourceFilter === opt.key;
                      return (
                        <Pressable
                          key={opt.key}
                          testID={`stats-source-${opt.key}`}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                          onPress={() => handleChangeSource(opt.key)}
                          style={[
                            styles.quietFilterBtn,
                            active ? styles.quietFilterBtnActive : null,
                          ]}
                        >
                          <Text
                            style={[
                              styles.quietFilterText,
                              active ? styles.quietFilterTextActive : null,
                            ]}
                          >
                            {opt.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  <View style={styles.inlineGroup}>
                    {(
                      [
                        { key: 'matches', label: '场次' },
                        { key: 'goodRate', label: '善良胜率' },
                        { key: 'balance', label: '平衡度' },
                      ] as const
                    ).map((opt) => {
                      const active = sortMode === opt.key;
                      return (
                        <Pressable
                          key={opt.key}
                          testID={`stats-sort-${opt.key}`}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                          onPress={() => handleChangeSort(opt.key)}
                          style={[
                            styles.quietFilterBtn,
                            active ? styles.quietSortBtnActive : null,
                          ]}
                        >
                          <Text
                            style={[
                              styles.quietFilterText,
                              active ? styles.quietSortTextActive : null,
                            ]}
                          >
                            {opt.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              </View>

              <View style={styles.openBoardWrap}>
                {subTab === 'scripts'
                  ? renderScriptLeaderboard()
                  : subTab === 'roles'
                    ? renderRoleLeaderboard()
                    : renderContributorLeaderboard()}
              </View>
            </>
          ) : (
            renderGlobalGateOrState()
          )
        ) : (
          renderMyStatsSection()
        )}
      </ScrollView>

      {/* Script / Role Row Drilldown Detail Modal */}
      <Modal
        visible={detailTarget !== null}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => setDetailTarget(null)}
      >
        <View style={styles.detailBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setDetailTarget(null)}
          />
          {detailTarget ? (
            <View testID="stats-detail-modal" style={styles.detailCard}>
              <View pointerEvents="none" style={styles.detailDatumBar} />
              <View style={styles.detailHeader}>
                <View style={styles.detailHeaderLeft}>
                  {detailTarget.kind === 'global-role' ? (
                    <RoleMedallion
                      roleName={detailTarget.row.roleName}
                      faction={detailTarget.row.faction}
                      imageUrl={detailTarget.imageUrl}
                      size={36}
                      onDarkDial={false}
                    />
                  ) : detailTarget.kind === 'local-role' ? (
                    <RoleMedallion
                      roleName={detailTarget.row.role.name}
                      faction={detailTarget.row.role.faction}
                      imageUrl={detailTarget.row.role.imageUrl}
                      size={36}
                      onDarkDial={false}
                    />
                  ) : null}
                  <View style={styles.detailTitleCol}>
                    <Text style={styles.detailTitle} numberOfLines={1}>
                      {detailTarget.kind === 'global-script'
                        ? detailTarget.row.scriptName
                        : detailTarget.kind === 'global-role'
                          ? detailTarget.row.roleName
                          : detailTarget.kind === 'local-script'
                            ? detailTarget.row.scriptName
                            : detailTarget.row.role.name}
                    </Text>
                    <Text style={styles.detailSubtitle}>
                      {detailTarget.kind === 'global-script'
                        ? `全站剧本统计 · ${detailTarget.row.editionType === 'official' ? '官方剧本' : '自制剧本'}`
                        : detailTarget.kind === 'global-role'
                          ? `全站角色统计 · ${getFactionLabel(detailTarget.row.faction)}`
                          : detailTarget.kind === 'local-script'
                            ? '我的本地剧本统计'
                            : `我的本地角色统计 · ${getFactionLabel(detailTarget.row.role.faction)}`}
                    </Text>
                  </View>
                </View>

                <Pressable
                  testID="stats-detail-close"
                  accessibilityRole="button"
                  accessibilityLabel="关闭统计详情"
                  onPress={() => setDetailTarget(null)}
                  style={({ pressed }) => [
                    styles.detailCloseBtn,
                    pressed ? styles.rowPressed : null,
                  ]}
                >
                  <X size={18} strokeWidth={1.6} color={COLORS.ink} />
                </Pressable>
              </View>

              <ScrollView
                style={styles.detailBodyScroll}
                contentContainerStyle={styles.detailBodyContent}
                showsVerticalScrollIndicator={false}
              >
                {detailTarget.kind === 'global-script' ? (
                  <>
                    <View style={styles.detailKpiGrid}>
                      <View style={styles.detailKpiCell}>
                        <Text style={styles.detailKpiNum}>
                          {formatNumber(detailTarget.row.matches)}
                        </Text>
                        <Text style={styles.detailKpiLabel}>总场次</Text>
                      </View>
                      <View style={styles.detailKpiCell}>
                        <Text style={styles.detailKpiNumGood}>
                          {formatNumber(detailTarget.row.goodWins)}
                        </Text>
                        <Text style={styles.detailKpiLabel}>善良胜</Text>
                      </View>
                      <View style={styles.detailKpiCell}>
                        <Text style={styles.detailKpiNumEvil}>
                          {formatNumber(detailTarget.row.evilWins)}
                        </Text>
                        <Text style={styles.detailKpiLabel}>邪恶胜</Text>
                      </View>
                      <View style={styles.detailKpiCell}>
                        <Text style={styles.detailKpiNum}>
                          {detailTarget.row.avgPlayers.toFixed(1)}
                        </Text>
                        <Text style={styles.detailKpiLabel}>场均人数</Text>
                      </View>
                    </View>

                    {detailTarget.row.goodWinRatePct !== null &&
                    detailTarget.row.evilWinRatePct !== null ? (
                      <View style={styles.detailBarSection}>
                        <View style={styles.dualBarRow}>
                          <Text style={styles.goodPctMicro}>
                            善 {detailTarget.row.goodWinRatePct}%
                          </Text>
                          <View style={styles.dualBarTrack}>
                            <View
                              style={[
                                styles.dualBarGood,
                                { width: `${detailTarget.row.goodWinRatePct}%` },
                              ]}
                            />
                            <View style={styles.dualBarMidTick} />
                            <View
                              style={[
                                styles.dualBarEvil,
                                { width: `${detailTarget.row.evilWinRatePct}%` },
                              ]}
                            />
                          </View>
                          <Text style={styles.evilPctMicro}>
                            恶 {detailTarget.row.evilWinRatePct}%
                          </Text>
                        </View>
                        <Text style={styles.detailFootMeta}>
                          共 {formatNumber(detailTarget.row.storytellerCount)} 位说书人贡献样本
                        </Text>
                      </View>
                    ) : null}
                  </>
                ) : detailTarget.kind === 'global-role' ? (
                  <>
                    <View style={styles.detailKpiGrid}>
                      <View style={styles.detailKpiCell}>
                        <Text style={styles.detailKpiNum}>
                          {formatNumber(detailTarget.row.appearances)}
                        </Text>
                        <Text style={styles.detailKpiLabel}>登场次数</Text>
                      </View>
                      <View style={styles.detailKpiCell}>
                        <Text style={styles.detailKpiNumGood}>
                          {detailTarget.row.winRatePct !== null
                            ? `${detailTarget.row.winRatePct}%`
                            : '--'}
                        </Text>
                        <Text style={styles.detailKpiLabel}>综合胜率</Text>
                      </View>
                      <View style={styles.detailKpiCell}>
                        <Text style={styles.detailKpiNum}>
                          {detailTarget.row.survivalRatePct !== null
                            ? `${detailTarget.row.survivalRatePct}%`
                            : '--'}
                        </Text>
                        <Text style={styles.detailKpiLabel}>存活率</Text>
                      </View>
                      <View style={styles.detailKpiCell}>
                        <Text style={styles.detailKpiNum}>
                          {detailTarget.row.pickRatePct !== null
                            ? `${detailTarget.row.pickRatePct}%`
                            : '--'}
                        </Text>
                        <Text style={styles.detailKpiLabel}>登场占比</Text>
                      </View>
                    </View>
                    <Text style={styles.detailFootMeta}>
                      决胜 {formatNumber(detailTarget.row.decidedGames)} 场 · 胜{' '}
                      {formatNumber(detailTarget.row.wins)} 场 · 负{' '}
                      {formatNumber(
                        Math.max(
                          0,
                          detailTarget.row.decidedGames - detailTarget.row.wins,
                        ),
                      )}{' '}
                      场 · 存活 {formatNumber(detailTarget.row.survivedCount)} 次
                    </Text>
                  </>
                ) : detailTarget.kind === 'local-script' ? (
                  <>
                    <View style={styles.detailKpiGrid}>
                      <View style={styles.detailKpiCell}>
                        <Text style={styles.detailKpiNum}>
                          {formatNumber(detailTarget.row.games)}
                        </Text>
                        <Text style={styles.detailKpiLabel}>总局数</Text>
                      </View>
                      <View style={styles.detailKpiCell}>
                        <Text style={styles.detailKpiNumGood}>
                          {formatNumber(detailTarget.row.goodWins)}
                        </Text>
                        <Text style={styles.detailKpiLabel}>善良胜</Text>
                      </View>
                      <View style={styles.detailKpiCell}>
                        <Text style={styles.detailKpiNumEvil}>
                          {formatNumber(detailTarget.row.evilWins)}
                        </Text>
                        <Text style={styles.detailKpiLabel}>邪恶胜</Text>
                      </View>
                      <View style={styles.detailKpiCell}>
                        <Text style={styles.detailKpiNum}>
                          {detailTarget.row.avgPlayers.toFixed(1)}
                        </Text>
                        <Text style={styles.detailKpiLabel}>场均人数</Text>
                      </View>
                    </View>

                    <View style={styles.detailRecentBlock}>
                      <Text style={styles.detailRecentHeading}>
                        近期本地匹配对局（{recentMatchingLocalMatches.length}）
                      </Text>
                      {recentMatchingLocalMatches.length === 0 ? (
                        <Text style={styles.detailFootMeta}>
                          暂无可展示的近期匹配记录
                        </Text>
                      ) : (
                        recentMatchingLocalMatches.map((m) => (
                          <View key={m.id} style={styles.detailMatchRow}>
                            <View style={styles.detailMatchMain}>
                              <Text style={styles.detailMatchTitle} numberOfLines={1}>
                                {m.title?.trim() ||
                                  m.scriptNameZh ||
                                  m.scriptName}
                              </Text>
                              <Text style={styles.detailMatchMeta}>
                                {m.playerCount} 人 · {m.eventCount} 条记录
                              </Text>
                            </View>
                            <Text
                              style={[
                                styles.detailMatchOutcome,
                                m.outcomeKind === 'evil'
                                  ? styles.detailKpiNumEvil
                                  : m.outcomeKind === 'good'
                                    ? styles.detailKpiNumGood
                                    : null,
                              ]}
                            >
                              {m.outcomeKind === 'good'
                                ? '善良胜'
                                : m.outcomeKind === 'evil'
                                  ? '邪恶胜'
                                  : m.isFinished
                                    ? '已完结'
                                    : '进行中'}
                            </Text>
                          </View>
                        ))
                      )}
                    </View>
                  </>
                ) : (
                  <>
                    <View style={styles.detailKpiGrid}>
                      <View style={styles.detailKpiCell}>
                        <Text style={styles.detailKpiNum}>
                          {formatNumber(detailTarget.row.games)}
                        </Text>
                        <Text style={styles.detailKpiLabel}>登场局数</Text>
                      </View>
                      <View style={styles.detailKpiCell}>
                        <Text style={styles.detailKpiNumGood}>
                          {formatNumber(detailTarget.row.wins)}
                        </Text>
                        <Text style={styles.detailKpiLabel}>胜利</Text>
                      </View>
                      <View style={styles.detailKpiCell}>
                        <Text style={styles.detailKpiNumEvil}>
                          {formatNumber(
                            Math.max(
                              0,
                              detailTarget.row.decidedGames -
                                detailTarget.row.wins,
                            ),
                          )}
                        </Text>
                        <Text style={styles.detailKpiLabel}>失利</Text>
                      </View>
                      <View style={styles.detailKpiCell}>
                        <Text style={styles.detailKpiNum}>
                          {detailTarget.row.winRate !== null
                            ? `${Math.round(detailTarget.row.winRate * 100)}%`
                            : '--'}
                        </Text>
                        <Text style={styles.detailKpiLabel}>胜率</Text>
                      </View>
                    </View>

                    <View style={styles.detailRecentBlock}>
                      <Text style={styles.detailRecentHeading}>
                        近期本地匹配对局（{recentMatchingLocalMatches.length}）
                      </Text>
                      {recentMatchingLocalMatches.length === 0 ? (
                        <Text style={styles.detailFootMeta}>
                          暂无可展示的近期匹配记录
                        </Text>
                      ) : (
                        recentMatchingLocalMatches.map((m) => (
                          <View key={m.id} style={styles.detailMatchRow}>
                            <View style={styles.detailMatchMain}>
                              <Text style={styles.detailMatchTitle} numberOfLines={1}>
                                {m.title?.trim() ||
                                  m.scriptNameZh ||
                                  m.scriptName}
                              </Text>
                              <Text style={styles.detailMatchMeta}>
                                {m.scriptNameZh || m.scriptName} · {m.playerCount} 人
                              </Text>
                            </View>
                            <Text
                              style={[
                                styles.detailMatchOutcome,
                                m.outcomeKind === 'evil'
                                  ? styles.detailKpiNumEvil
                                  : m.outcomeKind === 'good'
                                    ? styles.detailKpiNumGood
                                    : null,
                              ]}
                            >
                              {m.outcomeKind === 'good'
                                ? '善良胜'
                                : m.outcomeKind === 'evil'
                                  ? '邪恶胜'
                                  : m.isFinished
                                    ? '已完结'
                                    : '进行中'}
                            </Text>
                          </View>
                        ))
                      )}
                    </View>
                  </>
                )}
              </ScrollView>
            </View>
          ) : null}
        </View>
      </Modal>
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
  headerSection: {
    marginBottom: SPACING.md,
  },
  scopeSwitchShell: {
    flexDirection: 'row',
    backgroundColor: COLORS.surface,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    overflow: 'hidden',
  },
  scopeBtn: {
    paddingHorizontal: SPACING.md,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scopeBtnDivider: {
    borderLeftWidth: 1,
    borderLeftColor: COLORS.hairline,
  },
  scopeBtnActive: {
    backgroundColor: COLORS.klein,
  },
  scopeLabel: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.ink,
  },
  scopeLabelActive: {
    color: '#FFFFFF',
  },

  // Time-range compact segmented pills
  timeRangeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    marginBottom: SPACING.md,
  },
  timeRangePill: {
    flex: 1,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.sm,
  },
  timeRangePillActive: {
    backgroundColor: COLORS.klein,
    borderColor: COLORS.klein,
  },
  timeRangeText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    color: COLORS.inkSecondary,
  },
  timeRangeTextActive: {
    color: '#FFFFFF',
  },

  // Live status banner (hairline outer frame + 3px Klein datum bar)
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
  iconOnlyBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.sm,
  },
  rowPressed: {
    opacity: 0.78,
  },
  sourceTagStamp: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderRadius: RADII.xs,
    borderWidth: 1,
  },
  sourceTagStampLive: {
    borderColor: COLORS.kleinHairline,
    backgroundColor: COLORS.kleinTint,
  },
  sourceTagStampText: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    color: COLORS.ink,
  },
  sourceTagStampTextLive: {
    color: COLORS.klein,
  },

  // Hero Celestial Syzygy card (exclusively keeps 1px #0B0C10 frame)
  heroScaleCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.ink,
    borderTopWidth: 2,
    borderTopColor: COLORS.klein,
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.lg,
    marginBottom: SPACING.lg,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACING.xs,
  },
  heroOverline: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.ink,
  },
  heroBalanceLabel: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '700',
  },
  syzygyStageWrap: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: SPACING.xs,
    marginBottom: SPACING.sm,
  },
  editorialReadoutRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingTop: SPACING.md,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
  },
  readoutSideLeft: {
    flex: 1,
    alignItems: 'flex-start',
    gap: SPACING.xs,
  },
  readoutSideRight: {
    flex: 1,
    alignItems: 'flex-end',
    gap: SPACING.xs,
  },
  readoutLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  readoutDotGood: {
    width: 4,
    height: 4,
    backgroundColor: COLORS.klein,
  },
  readoutDotEvil: {
    width: 4,
    height: 4,
    backgroundColor: COLORS.crimson,
  },
  readoutLabelGood: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.klein,
  },
  readoutLabelEvil: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.crimson,
  },
  readoutPctGood: {
    fontFamily: FONTS.mono,
    fontSize: 20,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    color: COLORS.klein,
  },
  readoutPctEvil: {
    fontFamily: FONTS.mono,
    fontSize: 20,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    color: COLORS.crimson,
  },
  readoutCenter: {
    alignItems: 'center',
    paddingHorizontal: SPACING.sm,
    gap: 2,
  },
  readoutTotalNum: {
    fontFamily: FONTS.mono,
    fontSize: 14,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    color: COLORS.ink,
  },
  readoutTotalLabel: {
    fontFamily: FONTS.body,
    fontSize: 10,
    color: COLORS.inkMuted,
  },

  // Sub-leaderboard underline tabs
  subTabBar: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
    marginBottom: SPACING.md,
  },
  subTabBtn: {
    flex: 1,
    paddingVertical: SPACING.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
    marginBottom: -1,
  },
  subTabBtnActive: {
    borderBottomColor: COLORS.klein,
  },
  subTabText: {
    fontFamily: FONTS.body,
    fontSize: 13,
    fontWeight: '500',
    color: COLORS.inkMuted,
  },
  subTabTextActive: {
    color: COLORS.klein,
    fontWeight: '700',
  },

  // Search & filter/sort row
  filterBlock: {
    gap: SPACING.sm,
    marginBottom: SPACING.sm,
  },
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
  },
  searchInput: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 13,
    fontWeight: '400',
    color: COLORS.ink,
    paddingVertical: 0,
  },
  inlineControlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    paddingVertical: SPACING.xs,
  },
  inlineGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  quietFilterBtn: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  quietFilterBtnActive: {
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
  },
  quietSortBtnActive: {
    borderColor: COLORS.kleinHairline,
    backgroundColor: COLORS.kleinTint,
  },
  quietFilterText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.inkMuted,
  },
  quietFilterTextActive: {
    color: COLORS.ink,
    fontWeight: '700',
  },
  quietSortTextActive: {
    color: COLORS.klein,
    fontWeight: '700',
  },

  // Open hairline leaderboard
  openBoardWrap: {
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
  },
  rankList: {
    gap: 0,
  },
  rankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACING.md,
    gap: SPACING.md,
  },
  rankRowDivider: {
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
  },
  rankStampBase: {
    width: 24,
    height: 24,
    borderRadius: RADII.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rankStampFirst: {
    backgroundColor: COLORS.klein,
  },
  rankStampSecond: {
    backgroundColor: COLORS.ink,
  },
  rankStampThird: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.ink,
  },
  rankStampPlain: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  rankStampSolidText: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    color: '#FFFFFF',
  },
  rankStampOutlineText: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    color: COLORS.ink,
  },
  rankPlainText: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    color: COLORS.inkMuted,
  },
  rankMain: {
    flex: 1,
    gap: SPACING.xs,
  },
  rankTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  rankNameWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: SPACING.xs,
  },
  rankPrimaryName: {
    fontFamily: FONTS.display,
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.ink,
    flexShrink: 1,
  },
  customQuietTag: {
    fontFamily: FONTS.body,
    fontSize: 10,
    fontWeight: '600',
    color: COLORS.loric,
    borderWidth: 1,
    borderColor: COLORS.loric,
    borderRadius: RADII.xs,
    paddingHorizontal: SPACING.xs,
  },
  rankCountNumeric: {
    fontFamily: FONTS.mono,
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    color: COLORS.ink,
  },

  // Progress bars
  dualBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  dualBarTrack: {
    flex: 1,
    height: 6,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.elevated,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    overflow: 'hidden',
    flexDirection: 'row',
    position: 'relative',
  },
  dualBarGood: {
    height: '100%',
    backgroundColor: COLORS.klein,
  },
  dualBarEvil: {
    height: '100%',
    backgroundColor: COLORS.crimson,
  },
  dualBarMidTick: {
    position: 'absolute',
    left: '50%',
    top: 0,
    bottom: 0,
    width: 1,
    backgroundColor: COLORS.ink,
    zIndex: 2,
  },
  goodPctMicro: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    color: COLORS.klein,
    minWidth: 48,
  },
  evilPctMicro: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    color: COLORS.crimson,
    minWidth: 48,
    textAlign: 'right',
  },
  neutralBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  neutralBarTrack: {
    flex: 1,
    height: 6,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.elevated,
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  neutralBarLabel: {
    fontFamily: FONTS.body,
    fontSize: 11,
    color: COLORS.inkMuted,
  },

  // Role bar
  roleFactionTag: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '500',
    color: COLORS.inkMuted,
  },
  singleBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  singleBarTrack: {
    flex: 1,
    height: 6,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.elevated,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    overflow: 'hidden',
  },
  singleBarFill: {
    height: '100%',
    borderRadius: RADII.xs,
  },
  roleWinRateText: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
    color: COLORS.inkSecondary,
  },
  roleSurvivalText: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
    color: COLORS.inkMuted,
  },

  // Contributor sub-row
  contributorSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  contributorFolio: {
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.inkSecondary,
    flex: 1,
  },
  contributorLikes: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
    color: COLORS.inkMuted,
  },

  // My Stats open sections
  myStatsStack: {
    gap: SPACING.xl,
  },
  mySectionBlock: {
    gap: SPACING.sm,
  },
  kpiRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACING.md,
    backgroundColor: COLORS.surface,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  kpiCell: {
    flex: 1,
    alignItems: 'center',
    gap: SPACING.xs,
  },
  kpiDivider: {
    width: 1,
    height: 28,
    backgroundColor: COLORS.hairline,
  },
  kpiValueSilver: {
    fontFamily: FONTS.mono,
    fontSize: 20,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    color: COLORS.ink,
  },
  kpiValueGood: {
    fontFamily: FONTS.mono,
    fontSize: 20,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    color: COLORS.klein,
  },
  kpiValueEvil: {
    fontFamily: FONTS.mono,
    fontSize: 20,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    color: COLORS.crimson,
  },
  kpiLabel: {
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.inkSecondary,
  },
  myFavoriteStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    paddingTop: SPACING.xs,
  },
  myFavoritePair: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  myFavoriteKey: {
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.inkMuted,
  },
  myFavoriteVal: {
    fontFamily: FONTS.display,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.ink,
  },
  myStreakText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    color: COLORS.klein,
  },
  myScriptRow: {
    paddingVertical: SPACING.md,
    gap: SPACING.sm,
  },

  // Empty, loading & gate cards (softened hairline border)
  emptyState: {
    paddingVertical: SPACING.xxl,
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
  },
  emptyTitle: {
    fontFamily: FONTS.display,
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.inkMuted,
  },
  loadingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
    paddingVertical: SPACING.xl,
    paddingHorizontal: SPACING.lg,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.sm,
  },
  loadingCardText: {
    fontFamily: FONTS.body,
    fontSize: 13,
    color: COLORS.inkSecondary,
  },
  gateCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderLeftWidth: 3,
    borderLeftColor: COLORS.klein,
    borderRadius: RADII.sm,
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  gateHeadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  gateTitle: {
    flex: 1,
    fontFamily: FONTS.display,
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.ink,
  },
  gateCountText: {
    fontFamily: FONTS.mono,
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    color: COLORS.klein,
  },
  gateSub: {
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 20,
    color: COLORS.inkSecondary,
  },
  gatePrimaryBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    height: 40,
    backgroundColor: COLORS.klein,
    borderRadius: RADII.sm,
  },
  gatePrimaryBtnText: {
    fontFamily: FONTS.body,
    fontSize: 13,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  teaserSection: {
    marginTop: SPACING.xs,
    paddingTop: SPACING.md,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
  },
  teaserHeading: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.inkSecondary,
    marginBottom: SPACING.xs,
  },
  loadMoreBtn: {
    marginTop: SPACING.md,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.sm,
  },
  loadMoreBtnText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    color: COLORS.ink,
  },
  rankTrailingCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 0,
  },
  optInStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    marginBottom: SPACING.md,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.sm,
  },
  optInTextCol: {
    flex: 1,
    gap: 2,
  },
  optInLabel: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.ink,
  },
  optInHint: {
    fontFamily: FONTS.body,
    fontSize: 11,
    color: COLORS.inkSecondary,
  },
  optInSwitchTrack: {
    width: 40,
    height: 22,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.ink,
    backgroundColor: COLORS.elevated,
    padding: 2,
    justifyContent: 'center',
  },
  optInSwitchTrackOn: {
    backgroundColor: COLORS.klein,
    borderColor: COLORS.klein,
  },
  optInSwitchThumb: {
    width: 16,
    height: 16,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.ink,
  },
  optInSwitchThumbOn: {
    alignSelf: 'flex-end',
    borderColor: COLORS.kleinDeep,
  },
  detailBackdrop: {
    flex: 1,
    backgroundColor: COLORS.scrim,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.lg,
  },
  detailCard: {
    position: 'relative',
    width: '100%',
    maxWidth: 356,
    maxHeight: '78%',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.ink,
    borderRadius: RADII.sm,
    overflow: 'hidden',
  },
  detailDatumBar: {
    height: 3,
    backgroundColor: COLORS.klein,
  },
  detailHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  detailHeaderLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  detailTitleCol: {
    flex: 1,
    gap: 2,
  },
  detailTitle: {
    fontFamily: FONTS.display,
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.ink,
  },
  detailSubtitle: {
    fontFamily: FONTS.body,
    fontSize: 11,
    color: COLORS.inkSecondary,
  },
  detailCloseBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: -SPACING.xs,
  },
  detailBodyScroll: {
    flexGrow: 0,
  },
  detailBodyContent: {
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  detailKpiGrid: {
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    overflow: 'hidden',
  },
  detailKpiCell: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.xs,
    gap: 2,
  },
  detailKpiNum: {
    fontFamily: FONTS.mono,
    fontSize: 16,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    color: COLORS.ink,
  },
  detailKpiNumGood: {
    fontFamily: FONTS.mono,
    fontSize: 16,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    color: COLORS.klein,
  },
  detailKpiNumEvil: {
    fontFamily: FONTS.mono,
    fontSize: 16,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    color: COLORS.crimson,
  },
  detailKpiLabel: {
    fontFamily: FONTS.body,
    fontSize: 10,
    color: COLORS.inkSecondary,
  },
  detailBarSection: {
    gap: SPACING.xs,
  },
  detailFootMeta: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.inkSecondary,
  },
  detailRecentBlock: {
    gap: SPACING.xs,
    paddingTop: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
  },
  detailRecentHeading: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.ink,
    marginBottom: 2,
  },
  detailMatchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  detailMatchMain: {
    flex: 1,
    gap: 2,
  },
  detailMatchTitle: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.ink,
  },
  detailMatchMeta: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    color: COLORS.inkMuted,
    fontVariant: ['tabular-nums'],
  },
  detailMatchOutcome: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
});
