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
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Line, Path, Polygon, Rect } from 'react-native-svg';
import { LogIn, RefreshCw, Search, X } from 'lucide-react-native';
import {
  fetchGlobalStats,
  fetchGlobalStatsTeaser,
  type GlobalStatsResponse,
  type GlobalStatsTeaserResponse,
} from '../api/mobileApiClient';
import {
  CelestialBackdrop,
  RoleMedallion,
  SectionHeader,
} from '../components/TarotPrimitives';
import {
  computeMatchStats,
  officialRoleLibrary,
  type FactionId,
  type Match,
  type MatchStatsSummary,
} from '../core/sharedEngine';
import {
  HOROLOGY_SPRINGS,
  USE_NATIVE_DRIVER,
  useReducedMotionPref,
} from '../motion/horologyMotion';
import { useAuthSync } from '../storage/authSyncStore';
import { useMobileMatches } from '../storage/matchStore';
import {
  COLORS,
  FONTS,
  RADII,
  SPACING,
  TYPOGRAPHY,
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

interface LeaderboardScriptRow {
  scriptId: string;
  scriptName: string;
  editionType: 'official' | 'custom';
  matches: number;
  goodWinRatePct: number;
  evilWinRatePct: number;
  avgPlayers: number;
}

interface LeaderboardRoleRow {
  roleId: string;
  roleName: string;
  faction: FactionId;
  isOfficial: boolean;
  appearances: number;
  winRatePct: number;
  survivalRatePct: number;
}

interface LeaderboardContributorRow {
  storytellerId: string;
  displayName: string;
  handle: string;
  publicMatches: number;
  goodWinRatePct: number;
  badgeLabel: string;
  subtitleText: string;
  trailingMetricText: string;
  editionHint: 'official' | 'custom' | 'all';
}

interface MyStatsDisplayModel {
  computed: MatchStatsSummary;
  isRealLocal: boolean;
  sourceLabel: string;
  totalMatches: number;
  goodWins: number;
  evilWins: number;
  goodWinRatePct: number;
  evilWinRatePct: number;
  favoriteScript: string;
  recentStreakLabel: string;
}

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

const GLOBAL_STATS_CACHE_TTL_MS = 60_000;
const STATS_PAGE_SIZE = 30;
const LOCAL_STATS_READ_CHUNK_SIZE = 12;

let globalStatsCache: {
  key: string;
  data: GlobalStatsResponse;
  fetchedAt: number;
} | null = null;

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

const EMPTY_LOCAL_MATCHES: readonly Match[] = [];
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

function formatNumber(n: number): string {
  return n.toLocaleString('en-US');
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

function buildRecentStreakLabel(computed: MatchStatsSummary): string {
  const recentDecided = computed.recentMatches
    .filter((m) => m.outcomeKind === 'good' || m.outcomeKind === 'evil')
    .slice(0, 5);
  if (recentDecided.length > 0) {
    let g = 0;
    let e = 0;
    for (const item of recentDecided) {
      if (item.outcomeKind === 'good') g += 1;
      else if (item.outcomeKind === 'evil') e += 1;
    }
    return `近 ${recentDecided.length} 局善良 ${g} 胜 ${e} 负`;
  }
  if (computed.ongoingMatches > 0) {
    return `${computed.ongoingMatches} 局进行中`;
  }
  return '暂无已完结局';
}

function buildRealMyStatsModel(
  computed: MatchStatsSummary,
): MyStatsDisplayModel {
  const decided = computed.goodWins + computed.evilWins;
  let goodWinRatePct = 50;
  let evilWinRatePct = 50;
  if (computed.goodWinRate !== null) {
    goodWinRatePct = clamp(
      Math.round(computed.goodWinRate * 1000) / 10,
      0,
      100,
    );
    evilWinRatePct = Math.round((100 - goodWinRatePct) * 10) / 10;
  } else if (decided > 0) {
    goodWinRatePct = clamp(
      Math.round((computed.goodWins / decided) * 1000) / 10,
      0,
      100,
    );
    evilWinRatePct = Math.round((100 - goodWinRatePct) * 10) / 10;
  }

  return {
    computed,
    isRealLocal: true,
    sourceLabel: `本地 ${computed.totalMatches} 局真实记录`,
    totalMatches: computed.totalMatches,
    goodWins: computed.goodWins,
    evilWins: computed.evilWins,
    goodWinRatePct,
    evilWinRatePct,
    favoriteScript: computed.scripts[0]?.scriptName ?? '待开局',
    recentStreakLabel: buildRecentStreakLabel(computed),
  };
}

function mapLiveGlobalRows(res: GlobalStatsResponse): {
  scripts: LeaderboardScriptRow[];
  roles: LeaderboardRoleRow[];
  contributors: LeaderboardContributorRow[];
} {
  const scripts: LeaderboardScriptRow[] = (res.scripts ?? []).map((item) => {
    const goodPct = normalizeServerPct(item.goodRate, 50);
    const evilPct = Math.round((100 - goodPct) * 10) / 10;
    return {
      scriptId: item.scriptKey,
      scriptName: item.nameZh || item.nameEn || item.scriptKey,
      editionType: item.isOfficial ? 'official' : 'custom',
      matches: item.matches,
      goodWinRatePct: goodPct,
      evilWinRatePct: evilPct,
      avgPlayers: item.avgPlayers,
    };
  });

  const roles: LeaderboardRoleRow[] = (res.roles ?? []).map((item) => ({
    roleId: item.roleKey,
    roleName: item.nameZh || item.nameEn || item.roleKey,
    faction: normalizeFactionId(item.faction),
    isOfficial: item.isOfficial,
    appearances: item.appearances,
    winRatePct: normalizeServerPct(item.winRate, 0),
    survivalRatePct: normalizeServerPct(item.survivalRate, 0),
  }));

  const contributors: LeaderboardContributorRow[] = (res.contributors ?? []).map(
    (item) => {
      const cleanHandle = item.handle.replace(/^@+/, '');
      const goodPct = normalizeServerPct(item.goodRate, 50);
      return {
        storytellerId: cleanHandle,
        displayName: item.displayName.trim() || cleanHandle,
        handle: `@${cleanHandle}`,
        publicMatches: item.eligibleMatches,
        goodWinRatePct: goodPct,
        badgeLabel: item.groupBadge?.label ?? '统计贡献者',
        subtitleText: `@${cleanHandle} · 全站统计贡献`,
        trailingMetricText:
          item.goodRate !== null ? `善胜 ${goodPct}%` : '待完结',
        editionHint: 'all',
      };
    },
  );

  return { scripts, roles, contributors };
}

/* -------------------------------------------------------------------------- */
/* Doric Column 1px Geometric Architectural Balance Scale                     */
/* -------------------------------------------------------------------------- */

const SCALE_W = 300;
const SCALE_H = 148;
const PIVOT_X = 150;
const PIVOT_Y = 38;
const BEAM_W = 196;
const BEAM_H = 24;
const HALF_BEAM = 84;
const PAN_BOX_W = 64;
const PAN_BOX_H = 140; // Center at y=70 aligns strictly with beam tip; pan hangs strictly below y=70

const SCALE_INK = COLORS.ink;
const SCALE_MUTED = COLORS.inkMuted;
const SCALE_GOOD = COLORS.klein;
const SCALE_EVIL = COLORS.crimson;

const CALIBRATION_ANGLES = [-12, -6, 0, 6, 12] as const;

interface HorologicalBalanceScaleProps {
  goodPct: number;
  evilPct: number;
  totalMatches: number;
  contextLabel: string;
}

function HorologicalBalanceScale({
  goodPct,
  evilPct,
  totalMatches,
  contextLabel,
}: HorologicalBalanceScaleProps) {
  const reducedMotion = useReducedMotionPref();
  // Positive diff (goodPct > evilPct) => left pan sinks => counter-clockwise negative angle.
  const diff = goodPct - evilPct;
  const targetAngle = clamp(-diff * 0.6, -12, 12);

  const [tiltAnim] = useState(() => new Animated.Value(0));
  const springRef = useRef<Animated.CompositeAnimation | null>(null);

  useEffect(() => {
    springRef.current?.stop();
    if (reducedMotion) {
      tiltAnim.setValue(targetAngle);
      return undefined;
    }
    const anim = Animated.spring(tiltAnim, {
      toValue: targetAngle,
      ...HOROLOGY_SPRINGS.mechanical,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    springRef.current = anim;
    anim.start();
    return () => {
      anim.stop();
    };
  }, [reducedMotion, targetAngle, tiltAnim]);

  const beamRotate = tiltAnim.interpolate({
    inputRange: [-12, 12],
    outputRange: ['-12deg', '12deg'],
  });

  // Exact counter-rotation keeps suspension cords vertical and pans horizontal under gravity.
  const panCounterRotate = tiltAnim.interpolate({
    inputRange: [-12, 12],
    outputRange: ['12deg', '-12deg'],
  });

  const balanceTag =
    Math.abs(diff) <= 2 ? '势均力敌' : diff > 0 ? '善良占优' : '邪恶占优';
  const balanceColor =
    Math.abs(diff) <= 2
      ? SCALE_INK
      : diff > 0
        ? SCALE_GOOD
        : SCALE_EVIL;

  const renderPanHanger = (side: 'left' | 'right') => {
    const tipX = side === 'left' ? BEAM_W / 2 - HALF_BEAM : BEAM_W / 2 + HALF_BEAM;
    const tipY = BEAM_H / 2;
    const accent = side === 'left' ? SCALE_GOOD : SCALE_EVIL;
    const cx = PAN_BOX_W / 2;
    const cy = PAN_BOX_H / 2; // Exact pivot center == beam tip
    const panY = cy + 44;

    return (
      <Animated.View
        pointerEvents="none"
        style={[
          styles.panHangerWrap,
          {
            width: PAN_BOX_W,
            height: PAN_BOX_H,
            left: tipX - cx,
            top: tipY - cy,
            transform: [{ rotate: panCounterRotate }],
          },
        ]}
      >
        <Svg
          width={PAN_BOX_W}
          height={PAN_BOX_H}
          viewBox={`0 0 ${PAN_BOX_W} ${PAN_BOX_H}`}
          fill="none"
        >
          {/* Strictly vertical suspension rod */}
          <Line
            x1={cx}
            y1={cy + 2.5}
            x2={cx}
            y2={panY - 16}
            stroke={SCALE_INK}
            strokeWidth={1}
          />
          {/* Dual symmetric suspension wires */}
          <Line
            x1={cx}
            y1={panY - 16}
            x2={cx - 22}
            y2={panY}
            stroke={SCALE_INK}
            strokeWidth={0.85}
            strokeOpacity={0.78}
          />
          <Line
            x1={cx}
            y1={panY - 16}
            x2={cx + 22}
            y2={panY}
            stroke={SCALE_INK}
            strokeWidth={0.85}
            strokeOpacity={0.78}
          />
          {/* Geometric poise marker */}
          <Rect
            x={cx - 3}
            y={panY - 11}
            width={6}
            height={6}
            fill={accent}
          />
          {/* Architectural horizontal trapezoidal pan */}
          <Polygon
            points={`${cx - 24},${panY} ${cx + 24},${panY} ${cx + 18},${panY + 7} ${cx - 18},${panY + 7}`}
            fill={COLORS.surface}
            stroke={accent}
            strokeWidth={1.25}
          />
          <Line
            x1={cx - 20}
            y1={panY + 2.5}
            x2={cx + 20}
            y2={panY + 2.5}
            stroke={accent}
            strokeWidth={1.3}
          />
        </Svg>
      </Animated.View>
    );
  };

  return (
    <View testID="stats-balance-scale-card" style={styles.heroScaleCard}>
      <View style={styles.heroTopRow}>
        <Text style={styles.heroOverline}>阵营胜率天平</Text>
        <Text style={[styles.heroBalanceLabel, { color: balanceColor }]}>
          {balanceTag}
        </Text>
      </View>

      <View style={styles.scaleStageWrap}>
        <View style={styles.scaleStage}>
          {/* Static Doric fluted column, calibration arc & stepped plinth */}
          <Svg
            width={SCALE_W}
            height={SCALE_H}
            viewBox={`0 0 ${SCALE_W} ${SCALE_H}`}
            fill="none"
            style={StyleSheet.absoluteFill}
          >
            {/* Horizontal precision datum reference line */}
            <Line
              x1={42}
              y1={PIVOT_Y}
              x2={258}
              y2={PIVOT_Y}
              stroke={SCALE_INK}
              strokeWidth={0.65}
              strokeOpacity={0.18}
              strokeDasharray="3 4"
            />

            {/* Precision calibration arc behind pivot */}
            <Path
              d={`M ${PIVOT_X - 30} ${PIVOT_Y} A 30 30 0 0 1 ${PIVOT_X + 30} ${PIVOT_Y}`}
              stroke={SCALE_MUTED}
              strokeWidth={0.85}
              strokeDasharray="2 3"
            />
            {CALIBRATION_ANGLES.map((deg) => {
              const rad = ((deg - 90) * Math.PI) / 180;
              const rIn = deg === 0 ? 24 : 27;
              const rOut = 33;
              return (
                <Line
                  key={deg}
                  x1={PIVOT_X + Math.cos(rad) * rIn}
                  y1={PIVOT_Y + Math.sin(rad) * rIn}
                  x2={PIVOT_X + Math.cos(rad) * rOut}
                  y2={PIVOT_Y + Math.sin(rad) * rOut}
                  stroke={deg === 0 ? SCALE_GOOD : SCALE_INK}
                  strokeWidth={deg === 0 ? 1.25 : 0.85}
                  strokeOpacity={deg === 0 ? 1 : 0.65}
                />
              );
            })}

            {/* Upper finial spire above pivot */}
            <Line
              x1={PIVOT_X}
              y1={14}
              x2={PIVOT_X}
              y2={PIVOT_Y - 4}
              stroke={SCALE_INK}
              strokeWidth={1}
            />
            <Polygon
              points={`${PIVOT_X},9 ${PIVOT_X + 3},13 ${PIVOT_X},17 ${PIVOT_X - 3},13`}
              fill={SCALE_GOOD}
            />

            {/* Doric abacus & echinus capital under pivot */}
            <Rect
              x={PIVOT_X - 10}
              y={42}
              width={20}
              height={3.5}
              fill={COLORS.surface}
              stroke={SCALE_INK}
              strokeWidth={1}
            />
            <Polygon
              points={`${PIVOT_X - 9},45.5 ${PIVOT_X + 9},45.5 ${PIVOT_X + 6.5},49 ${PIVOT_X - 6.5},49`}
              fill={COLORS.elevated}
              stroke={SCALE_INK}
              strokeWidth={1}
            />

            {/* Doric fluted column shaft (1px #0B0C10 edges + 3 vertical flutes) */}
            <Rect
              x={PIVOT_X - 6.5}
              y={49}
              width={13}
              height={73}
              fill={COLORS.surface}
              stroke={SCALE_INK}
              strokeWidth={1}
            />
            <Line
              x1={PIVOT_X - 3}
              y1={51}
              x2={PIVOT_X - 3}
              y2={120}
              stroke={SCALE_INK}
              strokeWidth={0.75}
              strokeOpacity={0.7}
            />
            <Line
              x1={PIVOT_X}
              y1={51}
              x2={PIVOT_X}
              y2={120}
              stroke={SCALE_INK}
              strokeWidth={0.75}
              strokeOpacity={0.7}
            />
            <Line
              x1={PIVOT_X + 3}
              y1={51}
              x2={PIVOT_X + 3}
              y2={120}
              stroke={SCALE_INK}
              strokeWidth={0.75}
              strokeOpacity={0.7}
            />

            {/* Stepped architectural plinth base */}
            <Rect
              x={PIVOT_X - 22}
              y={122}
              width={44}
              height={5.5}
              fill={COLORS.surface}
              stroke={SCALE_INK}
              strokeWidth={1}
            />
            <Rect
              x={PIVOT_X - 34}
              y={127.5}
              width={68}
              height={6.5}
              fill={COLORS.elevated}
              stroke={SCALE_INK}
              strokeWidth={1}
            />
            <Line
              x1={PIVOT_X - 52}
              y1={137}
              x2={PIVOT_X + 52}
              y2={137}
              stroke={SCALE_INK}
              strokeWidth={1.2}
            />
            <Line
              x1={PIVOT_X - 10}
              y1={137}
              x2={PIVOT_X + 10}
              y2={137}
              stroke={SCALE_GOOD}
              strokeWidth={1.6}
            />
          </Svg>

          {/* Animated mechanical beam rotating purely on GPU around (PIVOT_X, PIVOT_Y) */}
          <Animated.View
            pointerEvents="none"
            style={[
              styles.beamLayer,
              {
                width: BEAM_W,
                height: BEAM_H,
                left: PIVOT_X - BEAM_W / 2,
                top: PIVOT_Y - BEAM_H / 2,
                transform: [{ rotate: beamRotate }],
              },
            ]}
          >
            <Svg
              width={BEAM_W}
              height={BEAM_H}
              viewBox={`0 0 ${BEAM_W} ${BEAM_H}`}
              fill="none"
            >
              {/* 1px charcoal architectural beam */}
              <Line
                x1={BEAM_W / 2 - HALF_BEAM}
                y1={BEAM_H / 2}
                x2={BEAM_W / 2 + HALF_BEAM}
                y2={BEAM_H / 2}
                stroke={SCALE_INK}
                strokeWidth={1.35}
              />
              {/* Klein Blue precision pointer needle rising from pivot */}
              <Line
                x1={BEAM_W / 2}
                y1={BEAM_H / 2}
                x2={BEAM_W / 2}
                y2={2}
                stroke={SCALE_GOOD}
                strokeWidth={1.2}
                strokeLinecap="square"
              />
              {/* Center pivot bearing */}
              <Circle
                cx={BEAM_W / 2}
                cy={BEAM_H / 2}
                r={4}
                fill={COLORS.surface}
                stroke={SCALE_INK}
                strokeWidth={1.15}
              />
              <Circle
                cx={BEAM_W / 2}
                cy={BEAM_H / 2}
                r={1.9}
                fill={SCALE_GOOD}
              />
              {/* Tip bearings */}
              <Circle
                cx={BEAM_W / 2 - HALF_BEAM}
                cy={BEAM_H / 2}
                r={2.4}
                fill={COLORS.surface}
                stroke={SCALE_GOOD}
                strokeWidth={1.15}
              />
              <Circle
                cx={BEAM_W / 2 + HALF_BEAM}
                cy={BEAM_H / 2}
                r={2.4}
                fill={COLORS.surface}
                stroke={SCALE_EVIL}
                strokeWidth={1.15}
              />
            </Svg>

            {renderPanHanger('left')}
            {renderPanHanger('right')}
          </Animated.View>
        </View>
      </View>

      {/* Left / Center / Right numeric readout */}
      <View style={styles.scaleReadoutRow}>
        <View style={styles.scaleSideLeft}>
          <Text style={styles.scaleSideLabelGood}>善良阵营</Text>
          <Text style={styles.scalePctGood}>{goodPct.toFixed(1)}%</Text>
        </View>

        <View style={styles.scaleCenterCol}>
          <Text style={styles.scaleTotalNum}>{formatNumber(totalMatches)}</Text>
          <Text style={styles.scaleTotalLabel}>{contextLabel}</Text>
        </View>

        <View style={styles.scaleSideRight}>
          <Text style={styles.scaleSideLabelEvil}>邪恶阵营</Text>
          <Text style={styles.scalePctEvil}>{evilPct.toFixed(1)}%</Text>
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
  const { summaries: localSummaries, getMatch: loadLocalMatch } =
    useMobileMatches();

  const [scopeTab, setScopeTab] = useState<StatsScopeTab>('global');
  const [subTab, setSubTab] = useState<LeaderboardSubTab>('scripts');
  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [sortMode, setSortMode] = useState<SortMode>('matches');
  const [visibleLimit, setVisibleLimit] = useState<number>(STATS_PAGE_SIZE);

  // Local matches loaded lazily when viewing "我的统计"
  const [localLoadState, setLocalLoadState] = useState<{
    fingerprint: string;
    matches: Match[];
    loading: boolean;
  }>({ fingerprint: '', matches: [], loading: false });

  // Cloud global stats & teaser state for "全站大榜"
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [globalFetchState, setGlobalFetchState] =
    useState<GlobalStatsFetchState>(INITIAL_GLOBAL_FETCH_STATE);
  const [globalTeaser, setGlobalTeaser] =
    useState<GlobalStatsTeaserResponse | null>(null);

  const isLoggedIn = Boolean(auth.user && auth.sessionToken);
  const cacheKey =
    isLoggedIn && auth.user
      ? `${auth.serverBaseUrl}::${auth.user.id}`
      : null;
  const activeGlobalRequestKey =
    isLoggedIn && auth.sessionToken
      ? `${cacheKey}::${refreshNonce}`
      : null;
  const normalizedQuery = searchQuery.trim().toLowerCase();

  const localSummaryFingerprint = useMemo(
    () => localSummaries.map((s) => `${s.id}:${s.updatedAt}`).join('|'),
    [localSummaries],
  );

  // Clear module-level cache on logout.
  useEffect(() => {
    if (!isLoggedIn) {
      globalStatsCache = null;
    }
  }, [isLoggedIn]);

  // Load full Match documents lazily in chunks ONLY when user opens "我的统计".
  useEffect(() => {
    if (scopeTab !== 'mine' || localSummaries.length === 0) {
      return undefined;
    }
    if (localLoadState.fingerprint === localSummaryFingerprint) {
      return undefined;
    }

    let cancelled = false;
    const summaryIds = localSummaries.map((s) => s.id);
    const targetFingerprint = localSummaryFingerprint;

    void (async () => {
      try {
        const loaded: Match[] = [];
        for (let i = 0; i < summaryIds.length; i += 1) {
          if (cancelled) return;
          const m = await loadLocalMatch(summaryIds[i]!);
          if (m) loaded.push(m);
          if (
            (i + 1) % LOCAL_STATS_READ_CHUNK_SIZE === 0 &&
            i + 1 < summaryIds.length
          ) {
            await yieldToEventLoop();
          }
        }
        if (cancelled) return;
        setLocalLoadState({
          fingerprint: targetFingerprint,
          matches: loaded,
          loading: false,
        });
      } catch {
        if (cancelled) return;
        setLocalLoadState({
          fingerprint: targetFingerprint,
          matches: [],
          loading: false,
        });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    loadLocalMatch,
    localLoadState.fingerprint,
    localSummaries,
    localSummaryFingerprint,
    scopeTab,
  ]);

  // Fetch live global stats when signed in (using 60s module cache), or real teaser when guest.
  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    if (activeGlobalRequestKey && auth.sessionToken && cacheKey) {
      const token = auth.sessionToken;
      const reqKey = activeGlobalRequestKey;
      const forceRefresh = refreshNonce > 0;

      if (
        !forceRefresh &&
        globalStatsCache &&
        globalStatsCache.key === cacheKey &&
        Date.now() - globalStatsCache.fetchedAt < GLOBAL_STATS_CACHE_TTL_MS
      ) {
        return () => {
          active = false;
        };
      }

      void fetchGlobalStats(
        auth.serverBaseUrl,
        token,
        { timeRange: 'all', scope: 'all' },
        { signal: controller.signal },
      )
        .then((res) => {
          if (!active) return;
          globalStatsCache = {
            key: cacheKey,
            data: res,
            fetchedAt: Date.now(),
          };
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

          void fetchGlobalStatsTeaser(auth.serverBaseUrl, {
            signal: controller.signal,
          })
            .then((teaserRes) => {
              if (!active) return;
              setGlobalTeaser(teaserRes);
            })
            .catch(() => {
              // Silent degrade
            });
        });
    } else {
      void fetchGlobalStatsTeaser(auth.serverBaseUrl, {
        signal: controller.signal,
      })
        .then((teaserRes) => {
          if (!active) return;
          setGlobalTeaser(teaserRes);
        })
        .catch(() => {
          // Silent degrade when offline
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
    cacheKey,
    refreshNonce,
  ]);

  const handleRefreshGlobal = useCallback(() => {
    globalStatsCache = null;
    setRefreshNonce((n) => n + 1);
  }, []);

  const handleChangeSubTab = useCallback((next: LeaderboardSubTab) => {
    setSubTab(next);
    setVisibleLimit(STATS_PAGE_SIZE);
  }, []);

  const handleChangeSearch = useCallback((text: string) => {
    setSearchQuery(text);
    setVisibleLimit(STATS_PAGE_SIZE);
  }, []);

  const handleChangeSource = useCallback((next: SourceFilter) => {
    setSourceFilter(next);
    setVisibleLimit(STATS_PAGE_SIZE);
  }, []);

  const handleChangeSort = useCallback((next: SortMode) => {
    setSortMode(next);
    setVisibleLimit(STATS_PAGE_SIZE);
  }, []);

  const cachedDataForUser =
    cacheKey && globalStatsCache && globalStatsCache.key === cacheKey
      ? globalStatsCache.data
      : null;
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

  const effectiveLocalMatches =
    localSummaries.length === 0 ? EMPTY_LOCAL_MATCHES : localLoadState.matches;
  const localStatsLoading =
    scopeTab === 'mine' &&
    localSummaries.length > 0 &&
    (localLoadState.loading ||
      localLoadState.fingerprint !== localSummaryFingerprint);

  // Compute "我的统计" strictly from real local matches (never inject fake sample stats).
  const myStatsModel = useMemo<MyStatsDisplayModel | null>(() => {
    if (effectiveLocalMatches.length === 0) {
      return null;
    }
    const computed = computeMatchStats(effectiveLocalMatches, {
      timeRange: 'all',
      minGames: 1,
    });
    if (computed.totalMatches <= 0) {
      return null;
    }
    return buildRealMyStatsModel(computed);
  }, [effectiveLocalMatches]);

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
      if (sortMode === 'goodRate') return b.goodWinRatePct - a.goodWinRatePct;
      if (sortMode === 'balance') {
        return Math.abs(a.goodWinRatePct - 50) - Math.abs(b.goodWinRatePct - 50);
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
      if (sortMode === 'goodRate') return b.winRatePct - a.winRatePct;
      if (sortMode === 'balance') {
        return Math.abs(a.winRatePct - 50) - Math.abs(b.winRatePct - 50);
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
      if (sortMode === 'goodRate') {
        return b.goodWinRatePct - a.goodWinRatePct;
      }
      if (sortMode === 'balance') {
        return (
          Math.abs(a.goodWinRatePct - 50) - Math.abs(b.goodWinRatePct - 50)
        );
      }
      return b.publicMatches - a.publicMatches;
    });
  }, [activeGlobalRows.contributors, normalizedQuery, sourceFilter, sortMode]);

  const scaleMetrics = useMemo(() => {
    if (scopeTab === 'mine') {
      if (!myStatsModel) {
        return {
          goodPct: 50,
          evilPct: 50,
          totalMatches: 0,
          contextLabel: '本地总场次',
        };
      }
      return {
        goodPct: myStatsModel.goodWinRatePct,
        evilPct: myStatsModel.evilWinRatePct,
        totalMatches: myStatsModel.totalMatches,
        contextLabel: '本地总场次',
      };
    }

    if (
      isGlobalLive &&
      liveGlobalStats &&
      sourceFilter === 'all' &&
      !normalizedQuery
    ) {
      const ov = liveGlobalStats.overview;
      const goodPct = normalizeServerPct(ov.goodRate, 50);
      const evilPct =
        ov.evilRate !== null
          ? normalizeServerPct(ov.evilRate, Math.round((100 - goodPct) * 10) / 10)
          : Math.round((100 - goodPct) * 10) / 10;
      return {
        goodPct,
        evilPct,
        totalMatches: ov.eligibleMatches,
        contextLabel: '全站有效局',
      };
    }

    if (!isGlobalLive && globalTeaser) {
      const goodPct = normalizeServerPct(globalTeaser.goodRate, 50);
      const evilPct =
        globalTeaser.evilRate !== null
          ? normalizeServerPct(
              globalTeaser.evilRate,
              Math.round((100 - goodPct) * 10) / 10,
            )
          : Math.round((100 - goodPct) * 10) / 10;
      return {
        goodPct,
        evilPct,
        totalMatches: globalTeaser.totalMatches,
        contextLabel: '全站累计局',
      };
    }

    const sourcePool =
      filteredScripts.length > 0 ? filteredScripts : activeGlobalRows.scripts;
    const total = sourcePool.reduce((sum, s) => sum + s.matches, 0);
    if (total <= 0) {
      return {
        goodPct: 50,
        evilPct: 50,
        totalMatches:
          isGlobalLive && liveGlobalStats
            ? liveGlobalStats.overview.eligibleMatches
            : 0,
        contextLabel: '全站有效局',
      };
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
    liveGlobalStats,
    myStatsModel,
    normalizedQuery,
    scopeTab,
    sourceFilter,
  ]);

  const globalBannerText = useMemo(() => {
    if (isLoggedIn) {
      if (globalLoading) {
        return '正在同步全站实时统计大榜…';
      }
      if (isGlobalLive && liveGlobalStats) {
        const ov = liveGlobalStats.overview;
        return `全站实时统计 · ${formatNumber(ov.eligibleMatches)} 局有效样本 · ${formatNumber(ov.storytellerCount)} 位说书人`;
      }
      if (globalError) {
        return `全站统计暂不可用：${globalError}`;
      }
    }
    if (globalTeaser && globalTeaser.totalMatches > 0) {
      return `全站已累计 ${formatNumber(globalTeaser.totalMatches)} 局 / ${formatNumber(globalTeaser.storytellerCount)} 位说书人 · 登录查看完整榜单`;
    }
    return '登录账号后查看全站实时统计大榜';
  }, [
    globalError,
    globalLoading,
    globalTeaser,
    isGlobalLive,
    isLoggedIn,
    liveGlobalStats,
  ]);

  const searchPlaceholder =
    subTab === 'scripts'
      ? '检索剧本名称'
      : subTab === 'roles'
        ? '检索角色名或阵营'
        : '检索说书人或代表剧本';

  const renderLoadMoreButton = (totalCount: number) => {
    const remaining = totalCount - visibleLimit;
    if (remaining <= 0) return null;
    return (
      <Pressable
        testID="stats-load-more-btn"
        accessibilityRole="button"
        accessibilityLabel={`展开更多，剩余 ${remaining} 项`}
        onPress={() => setVisibleLimit((prev) => prev + STATS_PAGE_SIZE)}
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
          <View
            key={item.scriptId}
            testID={`stats-script-row-${item.scriptId}`}
            style={[styles.rankRow, idx > 0 ? styles.rankRowDivider : null]}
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
                <Text style={styles.rankCountNumeric}>
                  {formatNumber(item.matches)} 局
                </Text>
              </View>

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
            </View>
          </View>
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
            <View
              key={item.roleId}
              testID={`stats-role-row-${item.roleId}`}
              style={[styles.rankRow, idx > 0 ? styles.rankRowDivider : null]}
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
                  <Text style={styles.rankCountNumeric}>
                    {formatNumber(item.appearances)} 场
                  </Text>
                </View>

                <View style={styles.singleBarRow}>
                  <View style={styles.singleBarTrack}>
                    <View
                      style={[
                        styles.singleBarFill,
                        {
                          width: `${item.winRatePct}%`,
                          backgroundColor: isEvilFaction
                            ? COLORS.demon
                            : COLORS.townsfolk,
                        },
                      ]}
                    />
                  </View>
                  <Text style={styles.roleWinRateText}>
                    胜 {item.winRatePct}%
                  </Text>
                  <Text style={styles.roleSurvivalText}>
                    存 {item.survivalRatePct}%
                  </Text>
                </View>
              </View>
            </View>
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
            <View style={styles.rankMain}>
              <View style={styles.rankTitleLine}>
                <View style={styles.rankNameWrap}>
                  <Text style={styles.rankPrimaryName} numberOfLines={1}>
                    {item.displayName}
                  </Text>
                  <Text style={styles.roleFactionTag}>{item.badgeLabel}</Text>
                </View>
                <Text style={styles.rankCountNumeric}>
                  {item.publicMatches} 局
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
      return (
        <View testID="stats-login-required-card" style={styles.gateCard}>
          <Text style={styles.gateTitle}>登录账号查看完整全站大榜</Text>
          <Text style={styles.gateSub}>
            全站剧本胜率、角色登场率与贡献榜仅对已登录说书人开放，登录后自动与网页端同步。
          </Text>
          {onRequireLogin ? (
            <Pressable
              testID="stats-gate-login-btn"
              accessibilityRole="button"
              accessibilityLabel="前往登录"
              onPress={onRequireLogin}
              style={({ pressed }) => [
                styles.gatePrimaryBtn,
                pressed ? styles.rowPressed : null,
              ]}
            >
              <LogIn size={13} color="#FFFFFF" strokeWidth={1.8} />
              <Text style={styles.gatePrimaryBtnText}>前往登录</Text>
            </Pressable>
          ) : null}
          {globalTeaser && globalTeaser.topScripts.length > 0 ? (
            <View style={styles.teaserSection}>
              <Text style={styles.teaserHeading}>热门剧本概览</Text>
              {globalTeaser.topScripts.slice(0, 5).map((item, idx) => {
                const gPct = normalizeServerPct(item.goodRate, 50);
                const ePct = Math.round((100 - gPct) * 10) / 10;
                return (
                  <View
                    key={item.scriptKey}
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
        <View testID="stats-global-loading" style={styles.emptyState}>
          <ActivityIndicator size="small" color={COLORS.klein} />
          <Text style={styles.emptyTitle}>正在同步全站实时统计大榜…</Text>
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
            <RefreshCw size={13} color="#FFFFFF" strokeWidth={1.8} />
            <Text style={styles.gatePrimaryBtnText}>重试</Text>
          </Pressable>
        </View>
      );
    }

    return null;
  };

  const renderMyStatsSection = () => {
    if (localStatsLoading) {
      return (
        <View style={styles.emptyState} testID="stats-mine-loading">
          <ActivityIndicator size="small" color={COLORS.klein} />
          <Text style={styles.emptyTitle}>正在汇总本地对局统计…</Text>
        </View>
      );
    }

    if (!myStatsModel) {
      return (
        <View style={styles.myStatsStack} testID="stats-mine-empty">
          <View style={styles.kpiRow}>
            <View style={styles.kpiCell}>
              <Text style={styles.kpiValueSilver}>0</Text>
              <Text style={styles.kpiLabel}>总局数</Text>
            </View>
            <View style={styles.kpiDivider} />
            <View style={styles.kpiCell}>
              <Text style={styles.kpiValueGood}>0</Text>
              <Text style={styles.kpiLabel}>善良胜</Text>
            </View>
            <View style={styles.kpiDivider} />
            <View style={styles.kpiCell}>
              <Text style={styles.kpiValueEvil}>0</Text>
              <Text style={styles.kpiLabel}>邪恶胜</Text>
            </View>
          </View>
          <View style={styles.gateCard}>
            <Text style={styles.gateTitle}>暂无本地对局统计</Text>
            <Text style={styles.gateSub}>
              新建对局或登录同步云端记录后，这里会自动统计个人剧本与角色胜率。
            </Text>
          </View>
        </View>
      );
    }

    const computed = myStatsModel.computed;
    const topPersonalRoles = computed.roles.slice(0, 6);

    return (
      <View style={styles.myStatsStack} testID="stats-mine-content">
        {/* Data provenance strip (strictly real local matches) */}
        <View
          testID="stats-mine-source-badge"
          style={[styles.statusBanner, styles.statusBannerLive]}
        >
          <Text style={styles.statusBannerText}>本地对局实时统计</Text>
          <View style={[styles.sourceTagStamp, styles.sourceTagStampLive]}>
            <Text
              style={[
                styles.sourceTagStampText,
                styles.sourceTagStampTextLive,
              ]}
            >
              {myStatsModel.totalMatches} 局有效记录
            </Text>
          </View>
        </View>

        {/* Architectural KPI summary band */}
        <View style={styles.mySectionBlock}>
          <SectionHeader
            title="手札战绩概览"
            meta={myStatsModel.sourceLabel}
          />

          <View style={styles.kpiRow}>
            <View style={styles.kpiCell}>
              <Text style={styles.kpiValueSilver}>
                {myStatsModel.totalMatches}
              </Text>
              <Text style={styles.kpiLabel}>总局数</Text>
            </View>
            <View style={styles.kpiDivider} />
            <View style={styles.kpiCell}>
              <Text style={styles.kpiValueGood}>{myStatsModel.goodWins}</Text>
              <Text style={styles.kpiLabel}>善良胜</Text>
            </View>
            <View style={styles.kpiDivider} />
            <View style={styles.kpiCell}>
              <Text style={styles.kpiValueEvil}>{myStatsModel.evilWins}</Text>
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

        {/* Open-list personal script distribution */}
        <View style={styles.mySectionBlock}>
          <SectionHeader
            title="个人剧本分布"
            meta={`${computed.scripts.length} 套剧本`}
          />

          {computed.scripts.length > 0 ? (
            <View style={styles.rankList}>
              {computed.scripts.map((sc, idx) => {
                const gRate =
                  sc.goodWinRate !== null
                    ? Math.round(sc.goodWinRate * 100)
                    : 50;
                const eRate = 100 - gRate;
                return (
                  <View
                    key={sc.scriptName}
                    style={[
                      styles.myScriptRow,
                      idx > 0 ? styles.rankRowDivider : null,
                    ]}
                  >
                    <View style={styles.rankTitleLine}>
                      <Text style={styles.rankPrimaryName}>
                        {sc.scriptName}
                      </Text>
                      <Text style={styles.rankCountNumeric}>
                        {sc.games} 局 · 均 {sc.avgPlayers.toFixed(1)} 人
                      </Text>
                    </View>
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
                  </View>
                );
              })}
            </View>
          ) : (
            <View style={styles.emptyState}>
              <Text style={styles.emptyTitle}>暂无剧本统计记录</Text>
            </View>
          )}
        </View>

        {/* Open-list personal frequent roles with pure white RoleMedallion */}
        <View style={styles.mySectionBlock}>
          <SectionHeader
            title="个人常驻角色分布"
            meta={`共 ${computed.roles.length} 角色`}
          />

          {topPersonalRoles.length > 0 ? (
            <View style={styles.rankList}>
              {topPersonalRoles.map((row, idx) => {
                const factionInk = getFactionColor(row.role.faction);
                const winPct =
                  row.winRate !== null ? Math.round(row.winRate * 100) : 0;
                const isEvil =
                  row.role.faction === 'minion' || row.role.faction === 'demon';

                return (
                  <View
                    key={row.groupKey}
                    style={[
                      styles.rankRow,
                      idx > 0 ? styles.rankRowDivider : null,
                    ]}
                  >
                    <RoleMedallion
                      roleName={row.role.name}
                      faction={row.role.faction}
                      imageUrl={row.role.imageUrl}
                      size={38}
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
                        <Text style={styles.rankCountNumeric}>
                          {row.games} 局
                        </Text>
                      </View>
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
                    </View>
                  </View>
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
          { paddingTop: Math.max(insets.top, 14) },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* Top architectural entablature header + sharp scope switch */}
        <SectionHeader
          title="对局统计"
          style={styles.headerSection}
          right={
            <View style={styles.scopeSwitchShell}>
              <Pressable
                testID="stats-tab-global"
                accessibilityRole="tab"
                accessibilityState={{ selected: scopeTab === 'global' }}
                onPress={() => setScopeTab('global')}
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
                onPress={() => setScopeTab('mine')}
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

        {/* Global live/demo status banner above balance scale when viewing 全站大榜 */}
        {scopeTab === 'global' ? (
          <View
            testID="stats-status-banner"
            style={[
              styles.statusBanner,
              isGlobalLive ? styles.statusBannerLive : styles.statusBannerDemo,
            ]}
          >
            <View style={styles.statusBannerTextWrap}>
              {globalLoading ? (
                <ActivityIndicator size="small" color={COLORS.klein} />
              ) : null}
              <Text style={styles.statusBannerText} numberOfLines={2}>
                {globalBannerText}
              </Text>
            </View>
            <View style={styles.statusBannerActions}>
              {!isLoggedIn && onRequireLogin ? (
                <Pressable
                  testID="stats-login-btn"
                  accessibilityRole="button"
                  accessibilityLabel="登录查看全站实时统计"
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
                <RefreshCw size={12} color={COLORS.ink} strokeWidth={1.7} />
                <Text style={styles.bannerSecondaryBtnText}>刷新</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {/* Precision 1px geometric architectural balance scale */}
        <HorologicalBalanceScale
          goodPct={scaleMetrics.goodPct}
          evilPct={scaleMetrics.evilPct}
          totalMatches={scaleMetrics.totalMatches}
          contextLabel={scaleMetrics.contextLabel}
        />

        {scopeTab === 'global' ? (
          isGlobalLive ? (
            <>
              {/* Underline sub-leaderboard tabs */}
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

              {/* Concise search row + frameless source/sort text selectors */}
              <View style={styles.filterBlock}>
                <View style={styles.searchBar}>
                  <Search
                    size={14}
                    color={COLORS.silverMuted}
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
                      onPress={() => handleChangeSearch('')}
                      hitSlop={8}
                    >
                      <X
                        size={14}
                        color={COLORS.inkSecondary}
                        strokeWidth={1.8}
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

              {/* Open hairline leaderboard (zero outer framing box) */}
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
  headerSection: {
    marginBottom: SPACING.sm,
  },
  scopeSwitchShell: {
    flexDirection: 'row',
    backgroundColor: COLORS.surface,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.ink,
    overflow: 'hidden',
  },
  scopeBtn: {
    paddingHorizontal: 11,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scopeBtnDivider: {
    borderLeftWidth: 1,
    borderLeftColor: COLORS.ink,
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
  rowPressed: {
    opacity: 0.78,
  },
  sourceTagStamp: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: RADII.xs,
    borderWidth: 1,
  },
  sourceTagStampLive: {
    borderColor: COLORS.klein,
    backgroundColor: COLORS.kleinTint,
  },
  sourceTagStampDemo: {
    borderColor: COLORS.ink,
    backgroundColor: COLORS.elevated,
  },
  sourceTagStampText: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    color: COLORS.ink,
  },
  sourceTagStampTextLive: {
    color: COLORS.klein,
  },

  // Hero Doric column balance scale card (sharp 0-2px marble block, 1px #0B0C10 frame, zero shadow)
  heroScaleCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.ink,
    borderTopWidth: 2,
    borderTopColor: COLORS.klein,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 14,
    marginBottom: SPACING.lg,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  heroOverline: {
    ...TYPOGRAPHY.overline,
    color: COLORS.ink,
    fontWeight: '600',
  },
  heroBalanceLabel: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '700',
  },
  scaleStageWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 2,
  },
  scaleStage: {
    position: 'relative',
    width: SCALE_W,
    height: SCALE_H,
  },
  beamLayer: {
    position: 'absolute',
    overflow: 'visible',
  },
  panHangerWrap: {
    position: 'absolute',
    overflow: 'visible',
  },
  scaleReadoutRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.goldLine,
  },
  scaleSideLeft: {
    flex: 1,
    alignItems: 'flex-start',
    gap: 2,
  },
  scaleSideRight: {
    flex: 1,
    alignItems: 'flex-end',
    gap: 2,
  },
  scaleSideLabelGood: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.klein,
  },
  scaleSideLabelEvil: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.crimson,
  },
  scalePctGood: {
    fontFamily: FONTS.mono,
    fontSize: 18,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    color: COLORS.klein,
  },
  scalePctEvil: {
    fontFamily: FONTS.mono,
    fontSize: 18,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    color: COLORS.crimson,
  },
  scaleCenterCol: {
    alignItems: 'center',
    paddingHorizontal: 8,
    gap: 2,
  },
  scaleTotalNum: {
    fontFamily: FONTS.mono,
    fontSize: 14,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    color: COLORS.ink,
  },
  scaleTotalLabel: {
    fontFamily: FONTS.body,
    fontSize: 10,
    color: COLORS.inkMuted,
  },

  // Sub-leaderboard architectural underline tabs
  subTabBar: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.ink,
    marginBottom: 12,
  },
  subTabBtn: {
    flex: 1,
    paddingVertical: 9,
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

  // Search & sharp filter/sort entablature row
  filterBlock: {
    gap: 8,
    marginBottom: 8,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 36,
    paddingHorizontal: 10,
    backgroundColor: COLORS.surface,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.ink,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '400',
    color: COLORS.ink,
    paddingVertical: 0,
  },
  inlineControlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 2,
  },
  inlineGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  quietFilterBtn: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  quietFilterBtnActive: {
    borderColor: COLORS.ink,
    backgroundColor: COLORS.surface,
  },
  quietSortBtnActive: {
    borderColor: COLORS.klein,
    backgroundColor: COLORS.kleinTint,
  },
  quietFilterText: {
    fontFamily: FONTS.body,
    fontSize: 11,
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

  // Open hairline leaderboard (zero outer framing box)
  openBoardWrap: {
    borderTopWidth: 1,
    borderTopColor: COLORS.ink,
  },
  rankList: {
    gap: 0,
  },
  rankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    gap: 10,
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
    borderWidth: 1.5,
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
    gap: 6,
  },
  rankTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  rankNameWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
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
    paddingHorizontal: 3,
  },
  rankCountNumeric: {
    fontFamily: FONTS.mono,
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    color: COLORS.ink,
  },

  // Sharp architectural fluted groove progress bars (0px radius)
  dualBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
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
    width: 1.5,
    backgroundColor: COLORS.ink,
    zIndex: 2,
  },
  goodPctMicro: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    color: COLORS.klein,
    minWidth: 42,
  },
  evilPctMicro: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    color: COLORS.crimson,
    minWidth: 42,
    textAlign: 'right',
  },

  // Role fluted groove bar
  roleFactionTag: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '500',
    color: COLORS.inkMuted,
  },
  singleBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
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
    fontSize: 10,
    fontVariant: ['tabular-nums'],
    color: COLORS.inkMuted,
  },

  // Contributor sub-row
  contributorSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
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
    gap: 8,
  },
  kpiRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    backgroundColor: COLORS.surface,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.ink,
  },
  kpiCell: {
    flex: 1,
    alignItems: 'center',
    gap: 3,
  },
  kpiDivider: {
    width: 1,
    height: 26,
    backgroundColor: COLORS.goldLine,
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
    fontSize: 11,
    color: COLORS.inkSecondary,
  },
  myFavoriteStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingTop: 2,
  },
  myFavoritePair: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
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
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.klein,
  },
  myScriptRow: {
    paddingVertical: 11,
    gap: 6,
  },

  // Empty state & gate cards
  emptyState: {
    paddingVertical: 32,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  emptyTitle: {
    fontFamily: FONTS.display,
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.inkMuted,
  },
  gateCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.ink,
    borderLeftWidth: 3,
    borderLeftColor: COLORS.klein,
    borderRadius: RADII.sm,
    padding: SPACING.lg,
    gap: 10,
  },
  gateTitle: {
    fontFamily: FONTS.display,
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.ink,
  },
  gateSub: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.inkSecondary,
  },
  gatePrimaryBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    height: 34,
    backgroundColor: COLORS.klein,
    borderRadius: RADII.sm,
  },
  gatePrimaryBtnText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  teaserSection: {
    marginTop: 8,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
  },
  teaserHeading: {
    ...TYPOGRAPHY.overline,
    color: COLORS.inkSecondary,
    marginBottom: 4,
  },
  loadMoreBtn: {
    marginTop: 12,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.ink,
    borderRadius: RADII.sm,
  },
  loadMoreBtnText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.ink,
  },
});
