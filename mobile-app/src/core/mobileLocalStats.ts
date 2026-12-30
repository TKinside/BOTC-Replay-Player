import {
  derivePlayerTimeline,
  isSampleMatch,
  localizeScriptName,
  localizeScriptRoles,
  resolveMatchOutcome,
  resolveSeatRoles,
  type FactionId,
  type Match,
  type RoleDef,
  type StatsTimeRange,
} from './sharedEngine';

const DAY_MS = 24 * 60 * 60 * 1000;
const SLICE_MATCH_BUDGET = 2;
const SLICE_TIME_BUDGET_MS = 8;
const PROGRESS_INTERVAL_COUNT = 6;
const PROGRESS_INTERVAL_MS = 100;

export interface MobileLocalScriptRow {
  scriptName: string;
  games: number;
  goodWins: number;
  evilWins: number;
  goodWinRate: number | null;
  avgPlayers: number;
}

export interface MobileLocalRoleRow {
  groupKey: string;
  roleId: string;
  role: RoleDef;
  games: number;
  decidedGames: number;
  wins: number;
  winRate: number | null;
}

export interface MobileLocalStatsModel {
  sourceLabel: string;
  totalMatches: number;
  decidedMatches: number;
  ongoingMatches: number;
  goodWins: number;
  evilWins: number;
  goodWinRatePct: number;
  evilWinRatePct: number;
  favoriteScript: string;
  recentStreakLabel: string;
  scripts: MobileLocalScriptRow[];
  roles: MobileLocalRoleRow[];
  totalRolesCount: number;
}

export interface AggregateLocalStatsOptions {
  summaryIds: readonly string[];
  loadMatch: (id: string) => Promise<Match | null>;
  timeRange: StatsTimeRange;
  isCancelled: () => boolean;
  onProgress?: (done: number, total: number) => void;
  nowMs?: number;
  yieldFn?: () => Promise<void>;
}

/**
 * Yield at least one real UI frame so Android touch dispatch and tab switches
 * can interrupt long-running local stats aggregation or background sync loops.
 */
export function yieldToNextFrame(): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };

    const failsafe = setTimeout(finish, 32);

    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        clearTimeout(failsafe);
        setTimeout(finish, 0);
      });
    } else {
      clearTimeout(failsafe);
      setTimeout(finish, 16);
    }
  });
}

function clampPct(value: number): number {
  return Math.max(0, Math.min(100, value));
}

function resolveTimeCutoff(range: StatsTimeRange, nowMs: number): number | null {
  if (range === 'all') return null;
  if (range === '30d') return nowMs - 30 * DAY_MS;
  if (range === '90d') return nowMs - 90 * DAY_MS;
  const nowDate = new Date(nowMs);
  return new Date(nowDate.getFullYear(), 0, 1).getTime();
}

function resolveMatchTimestampMs(match: Match): number {
  const createdMs = Date.parse(match.createdAt);
  if (Number.isFinite(createdMs)) return createdMs;
  const updatedMs = Date.parse(match.updatedAt);
  if (Number.isFinite(updatedMs)) return updatedMs;
  return 0;
}

function defaultAlignmentForFaction(
  faction?: FactionId,
): 'good' | 'evil' | 'unknown' {
  if (faction === 'townsfolk' || faction === 'outsider') return 'good';
  if (faction === 'minion' || faction === 'demon') return 'evil';
  return 'unknown';
}

interface EffectiveAlignmentInfo {
  kind: 'good' | 'evil' | 'custom' | 'unknown';
  label: string;
}

function extractCustomAlignmentName(alignment: string | undefined): string | undefined {
  if (!alignment || !alignment.startsWith('custom:')) return undefined;
  return alignment.slice('custom:'.length);
}

function normalizeCustomAlignmentLabelZh(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  if (lower === 'good' || lower === 'good team') return '善良阵营';
  if (lower === 'evil' || lower === 'evil team') return '邪恶阵营';
  return trimmed.endsWith('阵营') ? trimmed : `${trimmed}阵营`;
}

function resolveEffectiveAlignmentInfo(
  alignment: string | undefined,
  trueRole: RoleDef | undefined,
): EffectiveAlignmentInfo {
  if (alignment === 'good') return { kind: 'good', label: '善良阵营' };
  if (alignment === 'evil') return { kind: 'evil', label: '邪恶阵营' };
  if (alignment) {
    const customRaw = extractCustomAlignmentName(alignment) ?? '';
    const label = normalizeCustomAlignmentLabelZh(customRaw);
    if (label) return { kind: 'custom', label };
  }
  const fallback = defaultAlignmentForFaction(trueRole?.faction);
  if (fallback === 'good') return { kind: 'good', label: '善良阵营' };
  if (fallback === 'evil') return { kind: 'evil', label: '邪恶阵营' };
  return { kind: 'unknown', label: '未知' };
}

function normalizeNameKey(name: string): string {
  return name.trim().toLowerCase();
}

function buildRoleGroupKey(role: Pick<RoleDef, 'name' | 'faction'>): string {
  return `${normalizeNameKey(role.name)}::${role.faction}`;
}

function hasRoleOrAlignmentChangeEvent(match: Match): boolean {
  for (const ev of match.events) {
    const typeId = ev.typeId.toLowerCase();
    if (
      typeId.includes('role') ||
      typeId.includes('align') ||
      typeId.includes('faction') ||
      typeId.includes('swap') ||
      typeId.includes('transform')
    ) {
      return true;
    }
    if (ev.payload) {
      if (
        'newRoleId' in ev.payload ||
        'toRoleId' in ev.payload ||
        'targetRoleId' in ev.payload ||
        'roleId' in ev.payload ||
        'alignment' in ev.payload ||
        'newAlignment' in ev.payload
      ) {
        return true;
      }
    }
    if (
      ev.text &&
      /现在是|转变|变成|变回|转为|改为|改成|成为|交换角色|变为|阵营|is now|became|turned/i.test(
        ev.text,
      )
    ) {
      return true;
    }
  }
  return false;
}

interface ScriptAccumulator {
  scriptName: string;
  games: number;
  goodWins: number;
  evilWins: number;
  totalPlayers: number;
}

interface RoleAccumulator {
  groupKey: string;
  roleId: string;
  role: RoleDef;
  games: number;
  decidedGames: number;
  wins: number;
  lastPlayedMs: number;
}

interface RecentDecidedEntry {
  ms: number;
  outcomeKind: 'good' | 'evil';
}

/**
 * Streaming, time-sliced local match stats aggregator designed for Hermes Android.
 * Holds only 1 `Match` document in memory at a time and yields between frames so
 * bottom-bar navigation remains immediately responsive even with 100+ matches.
 */
export async function aggregateLocalMatchStatsAsync(
  options: AggregateLocalStatsOptions,
): Promise<MobileLocalStatsModel | null> {
  const {
    summaryIds,
    loadMatch,
    timeRange,
    isCancelled,
    onProgress,
    nowMs = Date.now(),
    yieldFn = yieldToNextFrame,
  } = options;

  const totalIds = summaryIds.length;
  if (totalIds === 0 || isCancelled()) {
    return null;
  }

  const cutoffMs = resolveTimeCutoff(timeRange, nowMs);
  const scriptMap = new Map<string, ScriptAccumulator>();
  const roleMap = new Map<string, RoleAccumulator>();
  const recentDecided: RecentDecidedEntry[] = [];

  let totalMatches = 0;
  let ongoingMatches = 0;
  let goodWins = 0;
  let evilWins = 0;

  let sliceStart = Date.now();
  let sliceCount = 0;
  let lastProgressAt = sliceStart;
  let lastProgressDone = 0;

  onProgress?.(0, totalIds);

  for (let i = 0; i < totalIds; i += 1) {
    if (isCancelled()) return null;

    const match = await loadMatch(summaryIds[i]!);
    if (isCancelled()) return null;

    if (match && !isSampleMatch(match)) {
      const ms = resolveMatchTimestampMs(match);
      if (cutoffMs === null || ms >= cutoffMs) {
        totalMatches += 1;

        const scriptName =
          localizeScriptName(match.script, 'zh-CN').trim() || '未命名剧本';
        const outcome = resolveMatchOutcome(match);

        let scriptAcc = scriptMap.get(scriptName);
        if (!scriptAcc) {
          scriptAcc = {
            scriptName,
            games: 0,
            goodWins: 0,
            evilWins: 0,
            totalPlayers: 0,
          };
          scriptMap.set(scriptName, scriptAcc);
        }
        scriptAcc.games += 1;
        scriptAcc.totalPlayers += match.players.length;

        let outcomeKind: 'good' | 'evil' | 'draw' | 'ended' | 'custom' | 'ongoing' =
          'ongoing';
        let outcomeCustomLabel = '';
        if (!outcome) {
          ongoingMatches += 1;
        } else {
          outcomeKind = outcome.kind;
          if (outcome.kind === 'custom') {
            outcomeCustomLabel = normalizeCustomAlignmentLabelZh(
              outcome.customLabel ?? outcome.note ?? '',
            );
          }
          if (outcome.kind === 'good') {
            goodWins += 1;
            scriptAcc.goodWins += 1;
            recentDecided.push({ ms, outcomeKind: 'good' });
          } else if (outcome.kind === 'evil') {
            evilWins += 1;
            scriptAcc.evilWins += 1;
            recentDecided.push({ ms, outcomeKind: 'evil' });
          }
          if (recentDecided.length > 10) {
            recentDecided.sort((a, b) => b.ms - a.ms);
            recentDecided.length = 5;
          }
        }

        // Fast path avoids full timeline replay when no role/alignment change events exist.
        const localizedRoles = localizeScriptRoles(match.script.roles, 'zh-CN');
        const roleById = new Map<string, RoleDef>();
        for (const r of localizedRoles) {
          roleById.set(r.id, r);
        }

        const needsTimeline =
          outcomeKind === 'custom' || hasRoleOrAlignmentChangeEvent(match);
        const timeline = needsTimeline ? derivePlayerTimeline(match) : null;
        const initialById = timeline
          ? new Map(timeline.initialPlayers.map((p) => [p.id, p]))
          : null;
        const latestById = timeline
          ? new Map(timeline.latestPlayers.map((p) => [p.id, p]))
          : null;

        for (const seat of match.players) {
          const initialSeat = initialById?.get(seat.id) ?? seat;
          const latestSeat = latestById?.get(seat.id) ?? seat;
          const initialRole = resolveSeatRoles(
            initialSeat,
            roleById,
            'zh-CN',
          ).trueRole;
          if (!initialRole) continue;

          const latestRole =
            latestSeat === initialSeat
              ? initialRole
              : resolveSeatRoles(latestSeat, roleById, 'zh-CN').trueRole;
          const alignmentInfo = resolveEffectiveAlignmentInfo(
            (latestSeat as { alignment?: string }).alignment,
            latestRole,
          );

          let result: 'win' | 'loss' | 'draw' | 'ongoing' = 'ongoing';
          if (outcomeKind === 'draw' || outcomeKind === 'ended') {
            result = 'draw';
          } else if (outcomeKind === 'good') {
            result =
              alignmentInfo.kind === 'unknown'
                ? 'ongoing'
                : alignmentInfo.kind === 'good'
                  ? 'win'
                  : 'loss';
          } else if (outcomeKind === 'evil') {
            result =
              alignmentInfo.kind === 'unknown'
                ? 'ongoing'
                : alignmentInfo.kind === 'evil'
                  ? 'win'
                  : 'loss';
          } else if (outcomeKind === 'custom') {
            result =
              alignmentInfo.kind === 'unknown'
                ? 'ongoing'
                : alignmentInfo.kind === 'custom' &&
                    alignmentInfo.label === outcomeCustomLabel
                  ? 'win'
                  : 'loss';
          }

          const groupKey = buildRoleGroupKey(initialRole);
          let roleAcc = roleMap.get(groupKey);
          if (!roleAcc) {
            roleAcc = {
              groupKey,
              roleId: initialRole.id,
              role: initialRole,
              games: 0,
              decidedGames: 0,
              wins: 0,
              lastPlayedMs: ms,
            };
            roleMap.set(groupKey, roleAcc);
          } else if (ms >= roleAcc.lastPlayedMs) {
            roleAcc.roleId = initialRole.id;
            roleAcc.role = initialRole;
            roleAcc.lastPlayedMs = ms;
          }

          roleAcc.games += 1;
          if (result === 'win' || result === 'loss') {
            roleAcc.decidedGames += 1;
            if (result === 'win') roleAcc.wins += 1;
          }
        }
      }
    }

    sliceCount += 1;
    const now = Date.now();
    const shouldReport =
      i + 1 === totalIds ||
      i + 1 - lastProgressDone >= PROGRESS_INTERVAL_COUNT ||
      now - lastProgressAt >= PROGRESS_INTERVAL_MS;
    if (shouldReport) {
      lastProgressDone = i + 1;
      lastProgressAt = now;
      onProgress?.(i + 1, totalIds);
    }

    if (
      i + 1 < totalIds &&
      (sliceCount >= SLICE_MATCH_BUDGET || now - sliceStart >= SLICE_TIME_BUDGET_MS)
    ) {
      await yieldFn();
      if (isCancelled()) return null;
      sliceStart = Date.now();
      sliceCount = 0;
    }
  }

  if (isCancelled() || totalMatches <= 0) {
    return null;
  }

  const decidedMatches = goodWins + evilWins;
  let goodWinRatePct = 50;
  let evilWinRatePct = 50;
  if (decidedMatches > 0) {
    goodWinRatePct = clampPct(
      Math.round((goodWins / decidedMatches) * 1000) / 10,
    );
    evilWinRatePct = Math.round((100 - goodWinRatePct) * 10) / 10;
  }

  const scripts: MobileLocalScriptRow[] = Array.from(scriptMap.values())
    .map((acc) => {
      const binTotal = acc.goodWins + acc.evilWins;
      return {
        scriptName: acc.scriptName,
        games: acc.games,
        goodWins: acc.goodWins,
        evilWins: acc.evilWins,
        goodWinRate: binTotal > 0 ? acc.goodWins / binTotal : null,
        avgPlayers: acc.games > 0 ? acc.totalPlayers / acc.games : 0,
      };
    })
    .sort(
      (a, b) =>
        b.games - a.games ||
        a.scriptName.localeCompare(b.scriptName, 'zh-Hans-CN'),
    );

  const roles: MobileLocalRoleRow[] = Array.from(roleMap.values())
    .map((acc) => ({
      groupKey: acc.groupKey,
      roleId: acc.roleId,
      role: acc.role,
      games: acc.games,
      decidedGames: acc.decidedGames,
      wins: acc.wins,
      winRate: acc.decidedGames > 0 ? acc.wins / acc.decidedGames : null,
    }))
    .sort(
      (a, b) =>
        b.games - a.games ||
        (b.winRate ?? -1) - (a.winRate ?? -1) ||
        a.role.name.localeCompare(b.role.name, 'zh-Hans-CN'),
    );

  recentDecided.sort((a, b) => b.ms - a.ms);
  const top5 = recentDecided.slice(0, 5);
  let recentStreakLabel = '暂无已完结局';
  if (top5.length > 0) {
    let g = 0;
    let e = 0;
    for (const item of top5) {
      if (item.outcomeKind === 'good') g += 1;
      else e += 1;
    }
    recentStreakLabel = `近 ${top5.length} 局善良 ${g} 胜 ${e} 负`;
  } else if (ongoingMatches > 0) {
    recentStreakLabel = `${ongoingMatches} 局进行中`;
  }

  return {
    sourceLabel: `本地 ${totalMatches} 局真实记录`,
    totalMatches,
    decidedMatches,
    ongoingMatches,
    goodWins,
    evilWins,
    goodWinRatePct,
    evilWinRatePct,
    favoriteScript: scripts[0]?.scriptName ?? '待开局',
    recentStreakLabel,
    scripts,
    roles,
    totalRolesCount: roles.length,
  };
}
