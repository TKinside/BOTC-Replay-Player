import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import type { GroupBadgeTone, ProfileVisibility, UserGroupBadge } from '../accounts/schema.ts'
import { extractMatchFacts } from './extractMatchFacts.ts'
import { OFFICIAL_CATALOG_VERSION } from './officialCatalog.ts'
import {
  resolveTimeRangeCutoffIso,
  type GlobalStatsQuery,
  type GlobalStatsTeaserPayload,
} from './schema.ts'

const CACHE_TTL_MS = 3 * 60 * 1000
const MAX_CACHE_ENTRIES = 128
const BUCKET_ORDER = ['5-6', '7-9', '10-12', '13+'] as const
const STATS_CATALOG_VERSION_KEY = 'stats_facts_catalog_version'

export interface GlobalStatsBucketItem {
  bucket: (typeof BUCKET_ORDER)[number]
  matches: number
  goodWins: number
  evilWins: number
  goodRate: number | null
}

export interface GlobalStatsTrendItem {
  month: string
  matches: number
  goodWins: number
  evilWins: number
  goodRate: number | null
}

export interface GlobalStatsScriptItem {
  scriptKey: string
  nameZh: string
  nameEn: string
  isOfficial: boolean
  matches: number
  storytellerCount: number
  goodWins: number
  evilWins: number
  goodRate: number | null
  avgPlayers: number
  lowDiversity: boolean
}

export interface GlobalStatsRoleItem {
  roleKey: string
  nameZh: string
  nameEn: string
  faction: string
  isOfficial: boolean
  appearances: number
  pickRate: number | null
  storytellerCount: number
  decidedGames: number
  wins: number
  winRate: number | null
  survivedCount: number
  survivalRate: number | null
  lowDiversity: boolean
}

export interface GlobalStatsContributorItem {
  handle: string
  displayName: string
  avatarUrl: string | null
  groupBadge: UserGroupBadge | null
  eligibleMatches: number
  goodRate: number | null
}

export interface GlobalStatsPayload {
  cachedAt: string
  cacheTtlSeconds: number
  overview: {
    eligibleMatches: number
    storytellerCount: number
    goodWins: number
    evilWins: number
    goodRate: number | null
    evilRate: number | null
    avgPlayers: number
    qualifiedScriptsCount: number
    playerBuckets: GlobalStatsBucketItem[]
    monthlyTrend: GlobalStatsTrendItem[]
  }
  scripts: GlobalStatsScriptItem[]
  roles: GlobalStatsRoleItem[]
  contributors: GlobalStatsContributorItem[]
  availableScripts: Array<{ scriptKey: string; nameZh: string; nameEn: string; isOfficial: boolean }>
}

export interface GlobalScriptDetailPayload {
  cachedAt: string
  cacheTtlSeconds: number
  script: GlobalStatsScriptItem
  playerBuckets: GlobalStatsBucketItem[]
  monthlyTrend: GlobalStatsTrendItem[]
  roles: GlobalStatsRoleItem[]
}

export interface MyContributionMatchItem {
  clientId: string
  title: string | null
  scriptName: string
  playedAt: string
  playerCount: number
  effectiveWinner: string
  isEligible: boolean
  includeInGlobalStats: boolean
  visibility: string
}

export interface MyContributionStatusPayload {
  statsOptIn: boolean
  statsExcluded: boolean
  totalCloudMatches: number
  includedMatches: number
  eligibleIncludedMatches: number
  unincludedEligibleMatches: number
  matches: MyContributionMatchItem[]
}

export interface GlobalStatsStore {
  upsertFactsForMatchRow(matchRowId: string, nowIso?: string): void
  backfillMissingFacts(nowIso?: string): number
  rebuildAllFacts(nowIso?: string): number
  ensureCatalogFactsUpToDate(nowIso?: string): number
  invalidateCache(): void
  getGlobalTeaser(nowMs?: number): GlobalStatsTeaserPayload
  getGlobalStats(query: GlobalStatsQuery, nowMs?: number): GlobalStatsPayload
  getGlobalScriptDetail(
    scriptKey: string,
    query: GlobalStatsQuery,
    nowMs?: number,
  ): GlobalScriptDetailPayload | null
  getMyContributionStatus(userId: string): MyContributionStatusPayload
  setUserStatsOptIn(userId: string, statsOptIn: boolean): MyContributionStatusPayload
  batchSetUserMatchesOptIn(userId: string, include: boolean): MyContributionStatusPayload
  setMatchGlobalStatsOptIn(
    userId: string,
    clientId: string,
    include: boolean,
  ): { ok: true; clientId: string; includeInGlobalStats: boolean; isEligible: boolean } | { ok: false; status: number; error: string }
}

function pct(num: number, den: number): number | null {
  if (!den) return null
  return Math.round((num / den) * 1000) / 10
}

function mapGroupBadge(show: number, name: string, tone: string): UserGroupBadge | null {
  if (show !== 1) return null
  return { label: name, tone: tone as GroupBadgeTone }
}

class BoundedTtlCache<T> {
  private readonly store = new Map<string, { expiresAt: number; value: T }>()
  private readonly maxEntries: number
  private readonly ttlMs: number

  constructor(maxEntries: number, ttlMs: number) {
    this.maxEntries = maxEntries
    this.ttlMs = ttlMs
  }

  get(key: string, nowMs: number): T | undefined {
    const entry = this.store.get(key)
    if (!entry) return undefined
    if (entry.expiresAt <= nowMs) {
      this.store.delete(key)
      return undefined
    }
    this.store.delete(key)
    this.store.set(key, entry)
    return entry.value
  }

  set(key: string, value: T, nowMs: number): void {
    if (this.store.has(key)) this.store.delete(key)
    else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value
      if (oldestKey !== undefined) this.store.delete(oldestKey)
    }
    this.store.set(key, { expiresAt: nowMs + this.ttlMs, value })
  }

  clear(): void {
    this.store.clear()
  }
}

function buildBaseFilterClause(
  query: GlobalStatsQuery,
  nowMs: number,
  options?: { includeScriptKey?: boolean; includeScope?: boolean },
): { sql: string; params: SQLInputValue[] } {
  const parts: string[] = [
    'f.is_eligible = 1',
    'm.deleted_at IS NULL',
    'm.include_in_global_stats = 1',
    "u.status = 'active'",
    'u.stats_opt_in = 1',
    'u.stats_excluded = 0',
  ]
  const params: SQLInputValue[] = []

  const cutoff = resolveTimeRangeCutoffIso(query.timeRange, nowMs)
  if (cutoff) {
    parts.push('f.played_at >= ?')
    params.push(cutoff)
  }
  if (query.playerBucket !== 'all') {
    parts.push('f.player_bucket = ?')
    params.push(query.playerBucket)
  }
  if (options?.includeScope !== false) {
    if (query.scope === 'official') parts.push('f.is_official_script = 1')
    else if (query.scope === 'custom') parts.push('f.is_official_script = 0')
  }
  if (options?.includeScriptKey !== false && query.scriptKey) {
    parts.push('f.script_key = ?')
    params.push(query.scriptKey)
  }
  return { sql: parts.join(' AND '), params }
}

/** SQLite repository for Phase 1 global anonymized script and role statistics. */
export function createGlobalStatsStore(
  db: DatabaseSync,
  options?: { resolveAvatarUrl?: (key: string | null) => string | null },
): GlobalStatsStore {
  const resolveAvatarUrl = options?.resolveAvatarUrl ?? (() => null)
  const cache = new BoundedTtlCache<unknown>(MAX_CACHE_ENTRIES, CACHE_TTL_MS)

  const readMatchForFactsStmt = db.prepare(`
    SELECT m.id, m.user_id, m.body_json, m.client_created_at, s.snapshot_json
    FROM user_matches m
    JOIN script_snapshots s ON s.content_hash = m.script_hash
    WHERE m.id = ?
  `)

  const upsertFactStmt = db.prepare(`
    INSERT INTO match_stats_facts (
      match_row_id, user_id, played_at, played_month, player_count, player_bucket,
      assigned_role_count, effective_winner, script_key, script_name_zh, script_name_en,
      script_origin, script_fingerprint, script_version, is_official_script, is_eligible,
      dedupe_signature, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(match_row_id) DO UPDATE SET
      user_id = excluded.user_id,
      played_at = excluded.played_at,
      played_month = excluded.played_month,
      player_count = excluded.player_count,
      player_bucket = excluded.player_bucket,
      assigned_role_count = excluded.assigned_role_count,
      effective_winner = excluded.effective_winner,
      script_key = excluded.script_key,
      script_name_zh = excluded.script_name_zh,
      script_name_en = excluded.script_name_en,
      script_origin = excluded.script_origin,
      script_fingerprint = excluded.script_fingerprint,
      script_version = excluded.script_version,
      is_official_script = excluded.is_official_script,
      is_eligible = excluded.is_eligible,
      dedupe_signature = excluded.dedupe_signature,
      updated_at = excluded.updated_at
  `)

  const deleteRoleFactsStmt = db.prepare('DELETE FROM match_role_facts WHERE match_row_id = ?')
  const insertRoleFactStmt = db.prepare(`
    INSERT INTO match_role_facts (
      match_row_id, user_id, script_key, role_key, role_name_zh, role_name_en,
      role_faction, is_official_role, final_alignment, won, survived
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)

  function upsertFactsForMatchRow(matchRowId: string, nowIso = new Date().toISOString()): void {
    const row = readMatchForFactsStmt.get(matchRowId) as
      | { id: string; user_id: string; body_json: string; client_created_at: string; snapshot_json: string }
      | undefined
    if (!row) return
    const facts = extractMatchFacts(row.body_json, row.snapshot_json, row.client_created_at)
    if (!facts) return

    upsertFactStmt.run(
      row.id,
      row.user_id,
      facts.playedAt,
      facts.playedMonth,
      facts.playerCount,
      facts.playerBucket,
      facts.assignedRoleCount,
      facts.effectiveWinner,
      facts.scriptKey,
      facts.scriptNameZh,
      facts.scriptNameEn,
      facts.scriptOrigin,
      facts.scriptFingerprint,
      facts.scriptVersion,
      facts.isOfficialScript ? 1 : 0,
      facts.isEligible ? 1 : 0,
      facts.dedupeSignature,
      nowIso,
    )
    deleteRoleFactsStmt.run(row.id)
    for (const r of facts.roles) {
      insertRoleFactStmt.run(
        row.id,
        row.user_id,
        facts.scriptKey,
        r.roleKey,
        r.roleNameZh,
        r.roleNameEn,
        r.roleFaction,
        r.isOfficialRole ? 1 : 0,
        r.finalAlignment,
        r.won,
        r.survived,
      )
    }
  }

  function backfillMissingFacts(nowIso = new Date().toISOString()): number {
    const rows = db
      .prepare(`
        SELECT m.id
        FROM user_matches m
        LEFT JOIN match_stats_facts f ON f.match_row_id = m.id
        WHERE m.deleted_at IS NULL AND f.match_row_id IS NULL
      `)
      .all() as unknown as Array<{ id: string }>
    if (rows.length === 0) return 0
    db.exec('BEGIN IMMEDIATE')
    try {
      for (const r of rows) upsertFactsForMatchRow(r.id, nowIso)
      db.exec('COMMIT')
    } catch (err) {
      try {
        db.exec('ROLLBACK')
      } catch {
        // Ignore rollback failure
      }
      throw err
    }
    return rows.length
  }

  function rebuildAllFacts(nowIso = new Date().toISOString()): number {
    const rows = db
      .prepare(`
        SELECT id
        FROM user_matches
        WHERE deleted_at IS NULL
      `)
      .all() as unknown as Array<{ id: string }>
    db.exec('BEGIN IMMEDIATE')
    try {
      for (const r of rows) upsertFactsForMatchRow(r.id, nowIso)
      db.prepare(`
        INSERT INTO site_settings (key, value_json, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET
          value_json = excluded.value_json,
          updated_at = excluded.updated_at
      `).run(STATS_CATALOG_VERSION_KEY, JSON.stringify(OFFICIAL_CATALOG_VERSION), nowIso)
      db.exec('COMMIT')
    } catch (err) {
      try {
        db.exec('ROLLBACK')
      } catch {
        // Ignore rollback failure
      }
      throw err
    }
    cache.clear()
    return rows.length
  }

  function ensureCatalogFactsUpToDate(nowIso = new Date().toISOString()): number {
    const row = db
      .prepare('SELECT value_json FROM site_settings WHERE key = ?')
      .get(STATS_CATALOG_VERSION_KEY) as { value_json: string } | undefined
    let currentVersion = 0
    if (row?.value_json) {
      try {
        const parsed: unknown = JSON.parse(row.value_json)
        if (typeof parsed === 'number' && Number.isInteger(parsed) && parsed > 0) {
          currentVersion = parsed
        }
      } catch {
        currentVersion = 0
      }
    }
    if (currentVersion >= OFFICIAL_CATALOG_VERSION) {
      return 0
    }
    return rebuildAllFacts(nowIso)
  }

  function backfillMissingForUser(userId: string, nowIso = new Date().toISOString()): void {
    const rows = db
      .prepare(`
        SELECT m.id
        FROM user_matches m
        LEFT JOIN match_stats_facts f ON f.match_row_id = m.id
        WHERE m.user_id = ? AND m.deleted_at IS NULL AND f.match_row_id IS NULL
      `)
      .all(userId) as unknown as Array<{ id: string }>
    for (const r of rows) upsertFactsForMatchRow(r.id, nowIso)
  }

  function queryBuckets(whereSql: string, params: SQLInputValue[]): GlobalStatsBucketItem[] {
    const rows = db
      .prepare(`
        SELECT f.player_bucket AS bucket,
               COUNT(*) AS matches,
               SUM(CASE WHEN f.effective_winner = 'good' THEN 1 ELSE 0 END) AS good_wins,
               SUM(CASE WHEN f.effective_winner = 'evil' THEN 1 ELSE 0 END) AS evil_wins
        FROM match_stats_facts f
        JOIN user_matches m ON m.id = f.match_row_id
        JOIN users u ON u.id = f.user_id
        WHERE ${whereSql}
        GROUP BY f.player_bucket
      `)
      .all(...params) as unknown as Array<{
      bucket: string
      matches: number
      good_wins: number
      evil_wins: number
    }>
    const byBucket = new Map(rows.map((r) => [r.bucket, r]))
    return BUCKET_ORDER.map((bucket) => {
      const r = byBucket.get(bucket)
      const matches = Number(r?.matches) || 0
      const goodWins = Number(r?.good_wins) || 0
      const evilWins = Number(r?.evil_wins) || 0
      return { bucket, matches, goodWins, evilWins, goodRate: pct(goodWins, goodWins + evilWins) }
    })
  }

  function queryMonthlyTrend(whereSql: string, params: SQLInputValue[]): GlobalStatsTrendItem[] {
    const rows = db
      .prepare(`
        SELECT f.played_month AS month,
               COUNT(*) AS matches,
               SUM(CASE WHEN f.effective_winner = 'good' THEN 1 ELSE 0 END) AS good_wins,
               SUM(CASE WHEN f.effective_winner = 'evil' THEN 1 ELSE 0 END) AS evil_wins
        FROM match_stats_facts f
        JOIN user_matches m ON m.id = f.match_row_id
        JOIN users u ON u.id = f.user_id
        WHERE ${whereSql}
        GROUP BY f.played_month
        ORDER BY f.played_month DESC
        LIMIT 12
      `)
      .all(...params) as unknown as Array<{
      month: string
      matches: number
      good_wins: number
      evil_wins: number
    }>
    return rows.reverse().map((r) => {
      const goodWins = Number(r.good_wins) || 0
      const evilWins = Number(r.evil_wins) || 0
      return {
        month: r.month,
        matches: Number(r.matches) || 0,
        goodWins,
        evilWins,
        goodRate: pct(goodWins, goodWins + evilWins),
      }
    })
  }

  function queryScripts(
    whereSql: string,
    params: SQLInputValue[],
    minMatches: number,
  ): GlobalStatsScriptItem[] {
    const rows = db
      .prepare(`
        SELECT f.script_key,
               MAX(f.script_name_zh) AS name_zh,
               MAX(f.script_name_en) AS name_en,
               MAX(f.is_official_script) AS is_official,
               COUNT(*) AS matches,
               COUNT(DISTINCT f.user_id) AS storyteller_count,
               SUM(CASE WHEN f.effective_winner = 'good' THEN 1 ELSE 0 END) AS good_wins,
               SUM(CASE WHEN f.effective_winner = 'evil' THEN 1 ELSE 0 END) AS evil_wins,
               AVG(f.player_count) AS avg_players
        FROM match_stats_facts f
        JOIN user_matches m ON m.id = f.match_row_id
        JOIN users u ON u.id = f.user_id
        WHERE ${whereSql}
        GROUP BY f.script_key
        HAVING (MAX(f.is_official_script) = 1 AND COUNT(*) >= ?)
            OR (MAX(f.is_official_script) = 0 AND COUNT(DISTINCT f.user_id) >= 2 AND COUNT(*) >= ?)
        ORDER BY matches DESC, storyteller_count DESC
      `)
      .all(...params, minMatches, minMatches) as unknown as Array<{
      script_key: string
      name_zh: string
      name_en: string
      is_official: number
      matches: number
      storyteller_count: number
      good_wins: number
      evil_wins: number
      avg_players: number
    }>
    return rows.map((r) => {
      const isOfficial = r.is_official === 1
      const storytellerCount = Number(r.storyteller_count) || 0
      const goodWins = Number(r.good_wins) || 0
      const evilWins = Number(r.evil_wins) || 0
      return {
        scriptKey: r.script_key,
        nameZh: r.name_zh,
        nameEn: r.name_en,
        isOfficial,
        matches: Number(r.matches) || 0,
        storytellerCount,
        goodWins,
        evilWins,
        goodRate: pct(goodWins, goodWins + evilWins),
        avgPlayers: Math.round((Number(r.avg_players) || 0) * 10) / 10,
        lowDiversity: isOfficial && storytellerCount < 2,
      }
    })
  }

  function queryRoles(
    whereSql: string,
    params: SQLInputValue[],
    scopeEligibleMatches: number,
    minMatches: number,
    factionFilter: GlobalStatsQuery['faction'],
  ): GlobalStatsRoleItem[] {
    const extraParts: string[] = []
    const extraParams: SQLInputValue[] = []
    if (factionFilter !== 'all') {
      extraParts.push('r.role_faction = ?')
      extraParams.push(factionFilter)
    }
    const fullWhere = extraParts.length > 0 ? `${whereSql} AND ${extraParts.join(' AND ')}` : whereSql

    const rows = db
      .prepare(`
        SELECT r.role_key,
               MAX(r.role_name_zh) AS name_zh,
               MAX(r.role_name_en) AS name_en,
               MAX(r.role_faction) AS faction,
               MAX(r.is_official_role) AS is_official,
               COUNT(*) AS appearances,
               COUNT(DISTINCT r.user_id) AS storyteller_count,
               SUM(CASE WHEN r.won IS NOT NULL THEN 1 ELSE 0 END) AS decided_games,
               SUM(CASE WHEN r.won = 1 THEN 1 ELSE 0 END) AS wins,
               SUM(r.survived) AS survived_count
        FROM match_role_facts r
        JOIN match_stats_facts f ON f.match_row_id = r.match_row_id
        JOIN user_matches m ON m.id = f.match_row_id
        JOIN users u ON u.id = f.user_id
        WHERE ${fullWhere}
        GROUP BY r.role_key
        HAVING (MAX(r.is_official_role) = 1 AND COUNT(*) >= ?)
            OR (MAX(r.is_official_role) = 0 AND COUNT(DISTINCT r.user_id) >= 2 AND COUNT(*) >= ?)
        ORDER BY appearances DESC, wins DESC
      `)
      .all(...params, ...extraParams, minMatches, minMatches) as unknown as Array<{
      role_key: string
      name_zh: string
      name_en: string
      faction: string
      is_official: number
      appearances: number
      storyteller_count: number
      decided_games: number
      wins: number
      survived_count: number
    }>
    return rows.map((r) => {
      const isOfficial = r.is_official === 1
      const appearances = Number(r.appearances) || 0
      const storytellerCount = Number(r.storyteller_count) || 0
      const decidedGames = Number(r.decided_games) || 0
      const wins = Number(r.wins) || 0
      const survivedCount = Number(r.survived_count) || 0
      return {
        roleKey: r.role_key,
        nameZh: r.name_zh,
        nameEn: r.name_en,
        faction: r.faction,
        isOfficial,
        appearances,
        pickRate: pct(appearances, scopeEligibleMatches),
        storytellerCount,
        decidedGames,
        wins,
        winRate: pct(wins, decidedGames),
        survivedCount,
        survivalRate: pct(survivedCount, appearances),
        lowDiversity: isOfficial && storytellerCount < 2,
      }
    })
  }

  function queryContributors(whereSql: string, params: SQLInputValue[]): GlobalStatsContributorItem[] {
    const rows = db
      .prepare(`
        SELECT u.handle,
               u.display_name,
               u.avatar_key,
               u.profile_visibility,
               g.name AS group_name,
               g.show_badge AS group_show_badge,
               g.badge_tone AS group_badge_tone,
               COUNT(*) AS eligible_matches,
               SUM(CASE WHEN f.effective_winner = 'good' THEN 1 ELSE 0 END) AS good_wins,
               SUM(CASE WHEN f.effective_winner = 'evil' THEN 1 ELSE 0 END) AS evil_wins
        FROM match_stats_facts f
        JOIN user_matches m ON m.id = f.match_row_id
        JOIN users u ON u.id = f.user_id
        JOIN user_groups g ON g.id = u.group_id
        WHERE ${whereSql}
          AND g.allow_public_profile = 1
          AND u.profile_visibility IN ('public', 'logged_in')
        GROUP BY u.id
        ORDER BY eligible_matches DESC, u.created_at ASC
        LIMIT 200
      `)
      .all(...params) as unknown as Array<{
      handle: string
      display_name: string
      avatar_key: string | null
      profile_visibility: ProfileVisibility
      group_name: string
      group_show_badge: number
      group_badge_tone: string
      eligible_matches: number
      good_wins: number
      evil_wins: number
    }>
    return rows.map((r) => {
      const goodWins = Number(r.good_wins) || 0
      const evilWins = Number(r.evil_wins) || 0
      return {
        handle: r.handle,
        displayName: r.display_name,
        avatarUrl: resolveAvatarUrl(r.avatar_key),
        groupBadge: mapGroupBadge(r.group_show_badge, r.group_name, r.group_badge_tone),
        eligibleMatches: Number(r.eligible_matches) || 0,
        goodRate: pct(goodWins, goodWins + evilWins),
      }
    })
  }

  function getMyContributionStatus(userId: string): MyContributionStatusPayload {
    const userRow = db
      .prepare('SELECT stats_opt_in, stats_excluded FROM users WHERE id = ?')
      .get(userId) as { stats_opt_in: number; stats_excluded: number } | undefined
    const statsOptIn = userRow?.stats_opt_in === 1
    const statsExcluded = userRow?.stats_excluded === 1

    const rows = db
      .prepare(`
        SELECT m.client_id, m.title, m.script_name, m.player_count,
               m.include_in_global_stats, m.visibility, m.client_created_at,
               f.played_at, f.effective_winner, f.is_eligible
        FROM user_matches m
        LEFT JOIN match_stats_facts f ON f.match_row_id = m.id
        WHERE m.user_id = ? AND m.deleted_at IS NULL
        ORDER BY COALESCE(f.played_at, m.client_created_at) DESC
      `)
      .all(userId) as unknown as Array<{
      client_id: string
      title: string | null
      script_name: string
      player_count: number
      include_in_global_stats: number
      visibility: string
      client_created_at: string
      played_at: string | null
      effective_winner: string | null
      is_eligible: number | null
    }>

    let includedMatches = 0
    let eligibleIncludedMatches = 0
    let unincludedEligibleMatches = 0
    const matches: MyContributionMatchItem[] = rows.map((r) => {
      const include = r.include_in_global_stats === 1
      const eligible = r.is_eligible === 1
      if (include) includedMatches += 1
      if (include && eligible) eligibleIncludedMatches += 1
      if (!include && eligible) unincludedEligibleMatches += 1
      return {
        clientId: r.client_id,
        title: r.title,
        scriptName: r.script_name,
        playedAt: r.played_at ?? r.client_created_at,
        playerCount: Number(r.player_count) || 0,
        effectiveWinner: r.effective_winner ?? 'ongoing',
        isEligible: eligible,
        includeInGlobalStats: include,
        visibility: r.visibility,
      }
    })
    return {
      statsOptIn,
      statsExcluded,
      totalCloudMatches: matches.length,
      includedMatches,
      eligibleIncludedMatches,
      unincludedEligibleMatches,
      matches,
    }
  }

  return {
    upsertFactsForMatchRow,
    backfillMissingFacts,
    rebuildAllFacts,
    ensureCatalogFactsUpToDate,
    invalidateCache: () => cache.clear(),

    getGlobalTeaser(nowMs = Date.now()) {
      const cacheKey = 'teaser:v1'
      const hit = cache.get(cacheKey, nowMs) as GlobalStatsTeaserPayload | undefined
      if (hit) return hit

      const base = buildBaseFilterClause(
        {
          timeRange: 'all',
          playerBucket: 'all',
          scope: 'all',
          minMatches: 3,
          scriptKey: null,
          faction: 'all',
        },
        nowMs,
      )
      const overviewRow = db
        .prepare(`
          SELECT COUNT(*) AS eligible_matches,
                 COUNT(DISTINCT f.user_id) AS storyteller_count,
                 SUM(CASE WHEN f.effective_winner = 'good' THEN 1 ELSE 0 END) AS good_wins,
                 SUM(CASE WHEN f.effective_winner = 'evil' THEN 1 ELSE 0 END) AS evil_wins
          FROM match_stats_facts f
          JOIN user_matches m ON m.id = f.match_row_id
          JOIN users u ON u.id = f.user_id
          WHERE ${base.sql}
        `)
        .get(...base.params) as {
        eligible_matches: number
        storyteller_count: number
        good_wins: number
        evil_wins: number
      }
      const goodWins = Number(overviewRow.good_wins) || 0
      const evilWins = Number(overviewRow.evil_wins) || 0
      const decidedMatches = goodWins + evilWins
      const qualifiedScripts = queryScripts(base.sql, base.params, 3)
      const payload: GlobalStatsTeaserPayload = {
        totalMatches: Number(overviewRow.eligible_matches) || 0,
        decidedMatches,
        storytellerCount: Number(overviewRow.storyteller_count) || 0,
        scriptCount: qualifiedScripts.length,
        goodWins,
        evilWins,
        goodRate: pct(goodWins, decidedMatches),
        evilRate: pct(evilWins, decidedMatches),
        topScripts: qualifiedScripts.slice(0, 3).map((s) => {
          const decided = s.goodWins + s.evilWins
          return {
            scriptKey: s.scriptKey,
            nameZh: s.nameZh,
            nameEn: s.nameEn,
            isOfficial: s.isOfficial,
            matches: s.matches,
            goodRate: pct(s.goodWins, decided),
            evilRate: pct(s.evilWins, decided),
          }
        }),
        generatedAt: new Date(nowMs).toISOString(),
      }
      cache.set(cacheKey, payload, nowMs)
      return payload
    },

    getGlobalStats(query, nowMs = Date.now()) {
      const cacheKey = `global:${JSON.stringify(query)}`
      const hit = cache.get(cacheKey, nowMs) as GlobalStatsPayload | undefined
      if (hit) return hit

      const base = buildBaseFilterClause(query, nowMs)
      const listFilter = buildBaseFilterClause(query, nowMs, { includeScriptKey: false })
      const overviewRow = db
        .prepare(`
          SELECT COUNT(*) AS eligible_matches,
                 COUNT(DISTINCT f.user_id) AS storyteller_count,
                 SUM(CASE WHEN f.effective_winner = 'good' THEN 1 ELSE 0 END) AS good_wins,
                 SUM(CASE WHEN f.effective_winner = 'evil' THEN 1 ELSE 0 END) AS evil_wins,
                 AVG(f.player_count) AS avg_players
          FROM match_stats_facts f
          JOIN user_matches m ON m.id = f.match_row_id
          JOIN users u ON u.id = f.user_id
          WHERE ${base.sql}
        `)
        .get(...base.params) as {
        eligible_matches: number
        storyteller_count: number
        good_wins: number
        evil_wins: number
        avg_players: number
      }

      const eligibleMatches = Number(overviewRow.eligible_matches) || 0
      const goodWins = Number(overviewRow.good_wins) || 0
      const evilWins = Number(overviewRow.evil_wins) || 0
      const scripts = queryScripts(listFilter.sql, listFilter.params, query.minMatches)
      const roles = queryRoles(
        base.sql,
        base.params,
        eligibleMatches,
        query.minMatches,
        query.faction,
      )
      const payload: GlobalStatsPayload = {
        cachedAt: new Date(nowMs).toISOString(),
        cacheTtlSeconds: CACHE_TTL_MS / 1000,
        overview: {
          eligibleMatches,
          storytellerCount: Number(overviewRow.storyteller_count) || 0,
          goodWins,
          evilWins,
          goodRate: pct(goodWins, goodWins + evilWins),
          evilRate: pct(evilWins, goodWins + evilWins),
          avgPlayers: Math.round((Number(overviewRow.avg_players) || 0) * 10) / 10,
          qualifiedScriptsCount: scripts.length,
          playerBuckets: queryBuckets(base.sql, base.params),
          monthlyTrend: queryMonthlyTrend(base.sql, base.params),
        },
        scripts,
        roles,
        contributors: queryContributors(base.sql, base.params),
        availableScripts: scripts.map((s) => ({
          scriptKey: s.scriptKey,
          nameZh: s.nameZh,
          nameEn: s.nameEn,
          isOfficial: s.isOfficial,
        })),
      }
      cache.set(cacheKey, payload, nowMs)
      return payload
    },

    getGlobalScriptDetail(scriptKey, query, nowMs = Date.now()) {
      const cacheKey = `script:${scriptKey}:${query.timeRange}:${query.playerBucket}:${query.minMatches}`
      const hit = cache.get(cacheKey, nowMs) as GlobalScriptDetailPayload | undefined
      if (hit) return hit

      const scriptFilter = buildBaseFilterClause(
        { ...query, scriptKey, scope: 'all' },
        nowMs,
        { includeScope: false },
      )
      const matched = queryScripts(scriptFilter.sql, scriptFilter.params, query.minMatches)
      const script = matched[0]
      if (!script) return null

      const payload: GlobalScriptDetailPayload = {
        cachedAt: new Date(nowMs).toISOString(),
        cacheTtlSeconds: CACHE_TTL_MS / 1000,
        script,
        playerBuckets: queryBuckets(scriptFilter.sql, scriptFilter.params),
        monthlyTrend: queryMonthlyTrend(scriptFilter.sql, scriptFilter.params),
        roles: queryRoles(
          scriptFilter.sql,
          scriptFilter.params,
          script.matches,
          1,
          'all',
        ),
      }
      cache.set(cacheKey, payload, nowMs)
      return payload
    },

    getMyContributionStatus,

    setUserStatsOptIn(userId, statsOptIn) {
      db.prepare('UPDATE users SET stats_opt_in = ? WHERE id = ?').run(statsOptIn ? 1 : 0, userId)
      cache.clear()
      return getMyContributionStatus(userId)
    },

    batchSetUserMatchesOptIn(userId, include) {
      backfillMissingForUser(userId)
      db.prepare(`
        UPDATE user_matches
        SET include_in_global_stats = ?
        WHERE user_id = ? AND deleted_at IS NULL
      `).run(include ? 1 : 0, userId)
      cache.clear()
      return getMyContributionStatus(userId)
    },

    setMatchGlobalStatsOptIn(userId, clientId, include) {
      const row = db
        .prepare(`
          SELECT m.id, f.is_eligible
          FROM user_matches m
          LEFT JOIN match_stats_facts f ON f.match_row_id = m.id
          WHERE m.user_id = ? AND m.client_id = ? AND m.deleted_at IS NULL
        `)
        .get(userId, clientId) as { id: string; is_eligible: number | null } | undefined
      if (!row) {
        return { ok: false, status: 404, error: '云端尚无此对局记录' }
      }
      let isEligible = row.is_eligible === 1
      if (row.is_eligible === null) {
        upsertFactsForMatchRow(row.id)
        const ref = db
          .prepare('SELECT is_eligible FROM match_stats_facts WHERE match_row_id = ?')
          .get(row.id) as { is_eligible: number } | undefined
        isEligible = ref?.is_eligible === 1
      }
      db.prepare('UPDATE user_matches SET include_in_global_stats = ? WHERE id = ?').run(
        include ? 1 : 0,
        row.id,
      )
      cache.clear()
      return { ok: true, clientId, includeInGlobalStats: include, isEligible }
    },
  }
}
