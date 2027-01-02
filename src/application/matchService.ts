import {
  addPlayer as domainAddPlayer,
  addPlayers as domainAddPlayers,
  advancePhase as domainAdvancePhase,
  appendEvent,
  assignCognitiveOverrideRole as domainAssignCognitiveOverrideRole,
  assignRole as domainAssignRole,
  moveEvent as domainMoveEvent,
  reorderEvent as domainReorderEvent,
  updateEvent as domainUpdateEvent,
  removeEvent as domainRemoveEvent,
  removePhase as domainRemovePhase,
  type MoveEventDirection,
  type UpdateEventPatch,
  removePlayer as domainRemovePlayer,
  replaceMatchOpeningSetup as domainReplaceMatchOpeningSetup,
  reconcileMatchOpeningSetup as domainReconcileMatchOpeningSetup,
  FABLED_AUTO_IMPORT_PAYLOAD_KEY,
  setMatchCustomScriptAuthor,
  setMatchDemonBluffs,
  setMatchFabledRoles,
  setMatchPlayerAwards,
  toggleMatchPlayerAward,
  updateMatchPlayerAwardNote,
  setMatchOutcome,
  setMatchScriptVersion,
  setScript,
  shufflePlayerSeats as domainShufflePlayerSeats,
  swapPlayerSeats as domainSwapPlayerSeats,
  movePlayerSeat as domainMovePlayerSeat,
  touchMatch,
  updatePlayer as domainUpdatePlayer,
  updatePlayerStatusOverrides as domainUpdatePlayerStatusOverrides,
  type ReplaceOpeningSetupPlayerInput,
  type ReconcileMatchOpeningSetupInput,
  type CustomAwardDef,
  type MatchPlayerAwardEntry,
  type EventImageAttachment,
  type GameEvent,
  type ManualPlayerStatusOverrides,
  type Match,
  type ScriptSnapshot,
  type StatusPatch,
} from '@/domain'
import type { MatchRepository } from '@/ports'
import type {
  LongImageExporter,
  LongImageExportOptions,
} from '@/ports'
import type {
  OfficialEditionId,
  TownsquareParseOutcome,
} from '@/adapters/script'
import {
  planMatchImport,
  type MatchImportConflictMode,
  type MatchImportPlan,
} from '@/lib/matchBackup'
import {
  planBulkPlayerRename,
  type BulkPlayerRenameConflict,
} from '@/lib/playerRename'
import { buildMatchSummary, type MatchSummary } from '@/lib/matchSummary'
import {
  buildFabledAutoImportEvents,
  listScriptFabledRoles,
} from '@/lib/grimoireSetup'
import { buildSampleMatch, findExistingSampleMatch } from '@/lib/sampleMatch'
import type { AppLocale } from '@/i18n'
import {
  createEmptyMatch,
  type CreateEmptyMatchOptions,
} from './createEmptyMatch'
import { newId, nowIso } from './ids'
import { EventTypeRegistry } from '@/registries'

export type MatchChangeEvent =
  | { kind: 'upsert'; matchId: string; match: Match; source: 'local' | 'remote' }
  | { kind: 'delete'; matchId: string; source: 'local' | 'remote' }

export interface BulkPlayerRenameResult {
  affectedMatchCount: number
  renamedSeatCount: number
  rewrittenEventCount: number
  rewrittenMentionCount: number
  skippedConflicts: BulkPlayerRenameConflict[]
}

/** Application façade — UI talks to this, not adapters directly. */
export class MatchService {
  private readonly listeners = new Set<(event: MatchChangeEvent) => void>()

  constructor(
    private readonly repo: MatchRepository,
    private readonly exporter: LongImageExporter,
  ) {}

  subscribe(listener: (event: MatchChangeEvent) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private emit(event: MatchChangeEvent): void {
    for (const listener of this.listeners) {
      listener(event)
    }
  }

  private async persistLocal(match: Match): Promise<void> {
    await this.repo.saveMatch(match)
    this.emit({ kind: 'upsert', matchId: match.id, match, source: 'local' })
  }

  /** Apply a cloud-pulled or snapshot-restored match without touching `updatedAt` or re-queuing push. */
  async applyRemoteMatch(match: Match): Promise<void> {
    await this.repo.saveMatch(match)
    this.emit({ kind: 'upsert', matchId: match.id, match, source: 'remote' })
  }

  /** Remove a match deleted on the server without re-queuing remote deletion. */
  async deleteRemoteMatch(id: string): Promise<void> {
    await this.repo.deleteMatch(id)
    this.emit({ kind: 'delete', matchId: id, source: 'remote' })
  }

  list(): Promise<Match[]> {
    return this.repo.listMatches()
  }

  async listMatchSummaries(): Promise<MatchSummary[]> {
    if (this.repo.listMatchSummaries) {
      return this.repo.listMatchSummaries()
    }
    const all = await this.repo.listMatches()
    return all.map(buildMatchSummary)
  }

  get(id: string): Promise<Match | undefined> {
    return this.repo.getMatch(id)
  }

  async createFromOfficialEdition(
    editionId: OfficialEditionId,
    title?: string,
    options?: Pick<
      CreateEmptyMatchOptions,
      'initialSeatNames' | 'initialPhaseMode' | 'autoImportScriptFabled' | 'locale'
    >,
  ): Promise<Match> {
    const { officialRoleLibrary } = await import(
      '@/adapters/script/officialRoleLibrary'
    )
    const match = createEmptyMatch({
      title,
      script: officialRoleLibrary.buildEditionSnapshot(editionId),
      initialSeatNames: options?.initialSeatNames,
      initialPhaseMode: options?.initialPhaseMode,
      autoImportScriptFabled: options?.autoImportScriptFabled,
      locale: options?.locale,
    })
    await this.persistLocal(match)
    return match
  }

  async createFromScriptSnapshot(
    script: ScriptSnapshot,
    title?: string,
    options?: Pick<
      CreateEmptyMatchOptions,
      'initialSeatNames' | 'initialPhaseMode' | 'autoImportScriptFabled' | 'locale'
    >,
  ): Promise<Match> {
    const match = createEmptyMatch({
      title,
      script,
      initialSeatNames: options?.initialSeatNames,
      initialPhaseMode: options?.initialPhaseMode,
      autoImportScriptFabled: options?.autoImportScriptFabled,
      locale: options?.locale,
    })
    await this.persistLocal(match)
    return match
  }

  async createTroubleBrewing(
    title?: string,
    options?: Pick<
      CreateEmptyMatchOptions,
      'initialSeatNames' | 'initialPhaseMode' | 'autoImportScriptFabled' | 'locale'
    >,
  ): Promise<Match> {
    return this.createFromOfficialEdition('tb', title, options)
  }

  /** Return existing onboarding demo match if present, or create one idempotently. */
  async createOrOpenSampleMatch(
    locale?: AppLocale,
  ): Promise<{ match: Match; created: boolean }> {
    const existing = findExistingSampleMatch(await this.repo.listMatches())
    if (existing) {
      return { match: existing, created: false }
    }
    const { officialRoleLibrary } = await import(
      '@/adapters/script/officialRoleLibrary'
    )
    const script = officialRoleLibrary.buildEditionSnapshot('tb', locale)
    const match = buildSampleMatch({ script, locale })
    await this.persistLocal(match)
    return { match, created: true }
  }

  async createFromScriptJson(
    text: string,
    title?: string,
    options?: Pick<
      CreateEmptyMatchOptions,
      'initialSeatNames' | 'initialPhaseMode' | 'autoImportScriptFabled' | 'locale'
    >,
  ): Promise<{ match?: Match; parse: TownsquareParseOutcome }> {
    const { parseTownsquareScriptText } = await import(
      '@/adapters/script/townsquareJson'
    )
    const parse = parseTownsquareScriptText(text)
    if (!parse.ok) return { parse }
    const match = createEmptyMatch({
      title,
      script: parse.snapshot,
      initialSeatNames: options?.initialSeatNames,
      initialPhaseMode: options?.initialPhaseMode,
      autoImportScriptFabled: options?.autoImportScriptFabled,
      locale: options?.locale,
    })
    await this.persistLocal(match)
    return { match, parse }
  }

  async save(match: Match): Promise<Match> {
    const next = touchMatch(match)
    await this.persistLocal(next)
    return next
  }

  async setTitle(match: Match, rawTitle: string): Promise<Match> {
    const trimmed = rawTitle.trim().slice(0, 80)
    const nextTitle = trimmed.length > 0 ? trimmed : undefined
    if ((match.title ?? undefined) === nextTitle) return match
    return this.save({ ...match, title: nextTitle })
  }

  async delete(id: string): Promise<void> {
    await this.repo.deleteMatch(id)
    this.emit({ kind: 'delete', matchId: id, source: 'local' })
  }

  /** Import validated backup matches preserving original timestamps under skip/overwrite conflict mode. */
  async importMatches(
    matches: readonly Match[],
    mode: MatchImportConflictMode = 'skip',
  ): Promise<Omit<MatchImportPlan, 'toSave'>> {
    const existing = await this.repo.listMatches()
    const plan = planMatchImport(existing, matches, mode)
    for (const match of plan.toSave) {
      await this.persistLocal(match)
    }
    return {
      addedCount: plan.addedCount,
      overwrittenCount: plan.overwrittenCount,
      skippedCount: plan.skippedCount,
    }
  }

  /** Bulk-rename matching player seats and explicit `#`/`&` mentions across local non-sample matches. */
  async bulkRenamePlayers(
    rawRules: Readonly<Record<string, string>>,
  ): Promise<BulkPlayerRenameResult> {
    const existing = await this.repo.listMatches()
    const plan = planBulkPlayerRename(existing, rawRules)
    for (const updated of plan.updatedMatches) {
      await this.save(updated)
    }
    return {
      affectedMatchCount: plan.affectedMatchCount,
      renamedSeatCount: plan.renamedSeatCount,
      rewrittenEventCount: plan.rewrittenEventCount,
      rewrittenMentionCount: plan.rewrittenMentionCount,
      skippedConflicts: plan.skippedConflicts,
    }
  }

  async importScriptIntoMatch(
    match: Match,
    text: string,
    options?: {
      clearIncompatibleRoles?: boolean
      syncScriptFabled?: boolean
      locale?: AppLocale
    },
  ): Promise<{ match?: Match; parse: TownsquareParseOutcome }> {
    const { parseTownsquareScriptText } = await import(
      '@/adapters/script/townsquareJson'
    )
    const parse = parseTownsquareScriptText(text)
    if (!parse.ok) return { parse }
    const switched = applyScriptWithOptionalFabledSync(
      match,
      parse.snapshot,
      options,
    )
    const next = await this.save(switched)
    return { match: next, parse }
  }

  async applyOfficialEdition(
    match: Match,
    editionId: OfficialEditionId,
    options?: {
      clearIncompatibleRoles?: boolean
      syncScriptFabled?: boolean
      locale?: AppLocale
    },
  ): Promise<Match> {
    const { officialRoleLibrary } = await import(
      '@/adapters/script/officialRoleLibrary'
    )
    return this.save(
      applyScriptWithOptionalFabledSync(
        match,
        officialRoleLibrary.buildEditionSnapshot(editionId),
        options,
      ),
    )
  }

  async applyOfficialTroubleBrewing(match: Match): Promise<Match> {
    return this.applyOfficialEdition(match, 'tb')
  }

  async setScriptSnapshot(
    match: Match,
    script: ScriptSnapshot,
    options?: {
      clearIncompatibleRoles?: boolean
      syncScriptFabled?: boolean
      locale?: AppLocale
    },
  ): Promise<Match> {
    return this.save(applyScriptWithOptionalFabledSync(match, script, options))
  }

  async setScriptVersion(
    match: Match,
    rawVersion: string | undefined,
  ): Promise<Match> {
    const next = setMatchScriptVersion(match, rawVersion)
    if (next === match) return match
    return this.save(next)
  }

  async addPlayer(match: Match, name: string): Promise<Match> {
    return this.save(domainAddPlayer(match, name))
  }

  /** Batch-add nicknames (paste-friendly). Persists once after all seats are appended. */
  async addPlayers(match: Match, names: readonly string[]): Promise<Match> {
    return this.save(domainAddPlayers(match, names))
  }

  async updatePlayer(
    match: Match,
    playerId: string,
    patch: Parameters<typeof domainUpdatePlayer>[2],
  ): Promise<Match> {
    return this.save(domainUpdatePlayer(match, playerId, patch))
  }

  async removePlayer(match: Match, playerId: string): Promise<Match> {
    return this.save(domainRemovePlayer(match, playerId))
  }

  async swapPlayerSeats(
    match: Match,
    playerIdA: string,
    playerIdB: string,
  ): Promise<Match> {
    const next = domainSwapPlayerSeats(match, playerIdA, playerIdB)
    if (next === match) return match
    return this.save(next)
  }

  async movePlayerSeat(
    match: Match,
    fromIndex: number,
    toIndex: number,
  ): Promise<Match> {
    const next = domainMovePlayerSeat(match, fromIndex, toIndex)
    if (next === match) return match
    return this.save(next)
  }

  async shufflePlayerSeats(
    match: Match,
    rng?: () => number,
  ): Promise<Match> {
    const next = domainShufflePlayerSeats(match, rng)
    if (next === match) return match
    return this.save(next)
  }

  async setDemonBluffs(
    match: Match,
    roleIds: readonly string[],
  ): Promise<Match> {
    const next = setMatchDemonBluffs(match, roleIds)
    if (next === match) return match
    return this.save(next)
  }

  async setFabledRoles(
    match: Match,
    roleIds: readonly string[],
  ): Promise<Match> {
    const next = setMatchFabledRoles(match, roleIds)
    if (next === match) return match
    return this.save(next)
  }

  async setPlayerAwards(
    match: Match,
    entries: readonly MatchPlayerAwardEntry[],
  ): Promise<Match> {
    const next = setMatchPlayerAwards(match, entries)
    if (next === match) return match
    return this.save(next)
  }

  async togglePlayerAward(
    match: Match,
    input: {
      award: Pick<CustomAwardDef, 'id' | 'name' | 'tone' | 'icon' | 'description'>
      playerId: string
      note?: string
    },
  ): Promise<Match> {
    const next = toggleMatchPlayerAward(match, input)
    if (next === match) return match
    return this.save(next)
  }

  async updatePlayerAwardNote(
    match: Match,
    input: { awardId: string; playerId: string; note?: string },
  ): Promise<Match> {
    const next = updateMatchPlayerAwardNote(match, input)
    if (next === match) return match
    return this.save(next)
  }

  async applyGrimoireOpeningImport(
    match: Match,
    input: {
      script?: ScriptSnapshot
      players: readonly ReplaceOpeningSetupPlayerInput[]
      demonBluffRoleIds?: readonly string[]
    },
  ): Promise<Match> {
    return this.save(domainReplaceMatchOpeningSetup(match, input))
  }

  async reconcileGrimoireSnapshot(
    match: Match,
    input: ReconcileMatchOpeningSetupInput,
  ): Promise<Match> {
    return this.save(domainReconcileMatchOpeningSetup(match, input))
  }

  async assignRole(
    match: Match,
    playerId: string,
    roleId: string | undefined,
  ): Promise<Match> {
    return this.save(domainAssignRole(match, playerId, roleId))
  }

  async assignCognitiveOverrideRole(
    match: Match,
    playerId: string,
    cognitiveOverrideRoleId: string | undefined,
  ): Promise<Match> {
    return this.save(
      domainAssignCognitiveOverrideRole(
        match,
        playerId,
        cognitiveOverrideRoleId,
      ),
    )
  }

  async updatePlayerStatusOverrides(
    match: Match,
    overrides: ManualPlayerStatusOverrides,
  ): Promise<Match> {
    return this.save(domainUpdatePlayerStatusOverrides(match, overrides))
  }

  async setOutcome(
    match: Match,
    outcome: Match['outcome'] | undefined,
    source: 'manual' | 'log' = 'manual',
  ): Promise<Match> {
    return this.save(setMatchOutcome(match, outcome, source))
  }

  async setCustomScriptAuthor(
    match: Match,
    author: string | undefined,
  ): Promise<Match> {
    const next = setMatchCustomScriptAuthor(match, author)
    if (next === match) return match
    return this.save(next)
  }

  async advancePhase(match: Match): Promise<Match> {
    return this.save(domainAdvancePhase(match))
  }

  async removePhase(match: Match, phaseId: string): Promise<Match> {
    return this.save(domainRemovePhase(match, phaseId))
  }

  async removeEvent(match: Match, eventId: string): Promise<Match> {
    return this.save(domainRemoveEvent(match, eventId))
  }

  async moveEvent(
    match: Match,
    eventId: string,
    direction: MoveEventDirection,
  ): Promise<Match> {
    const next = domainMoveEvent(match, eventId, direction)
    if (next === match) return match
    return this.save(next)
  }

  async reorderEvent(
    match: Match,
    eventId: string,
    targetPhaseId: string,
    targetIndex: number,
  ): Promise<Match> {
    const next = domainReorderEvent(match, eventId, targetPhaseId, targetIndex)
    if (next === match) return match
    return this.save(next)
  }

  async updateEvent(
    match: Match,
    eventId: string,
    patch: UpdateEventPatch,
  ): Promise<Match> {
    const next = domainUpdateEvent(match, eventId, patch)
    if (next === match) return match
    return this.save(next)
  }

  async recordEvent(
    match: Match,
    input: {
      typeId: string
      text?: string
      phaseId?: string
      actorPlayerIds?: string[]
      targetPlayerIds?: string[]
      payload?: Record<string, unknown>
      images?: EventImageAttachment[]
      statusApply?: StatusPatch[]
    },
  ): Promise<Match> {
    const phase = input.phaseId
      ? match.phases.find((p) => p.id === input.phaseId)
      : match.phases[match.phases.length - 1]
    if (!phase) throw new Error(input.phaseId ? '阶段不存在' : '对局没有阶段')

    const typeDef = EventTypeRegistry.get(input.typeId)
    const builtPatches = buildStatusPatches(input.typeId, input.targetPlayerIds)
    const mergedPatches = [
      ...(builtPatches ?? []),
      ...(input.statusApply ?? []),
    ]
    const statusApply = mergedPatches.length > 0 ? mergedPatches : undefined
    const images =
      input.images && input.images.length > 0 ? input.images : undefined
    const trimmedText = input.text?.trim()

    const event: GameEvent = {
      id: newId('evt'),
      typeId: input.typeId,
      phaseId: phase.id,
      at: nowIso(),
      actorPlayerIds: input.actorPlayerIds,
      targetPlayerIds: input.targetPlayerIds,
      payload: input.payload ?? {},
      text: images
        ? trimmedText || ''
        : trimmedText ||
          renderTemplate(typeDef?.template, match, input) ||
          typeDef?.label ||
          input.typeId,
      images,
      statusApply,
    }

    return this.save(appendEvent(match, event))
  }

  exportLongImage(
    match: Match,
    options?: LongImageExportOptions,
  ): Promise<Blob> {
    return this.exporter.exportMatch(match, options)
  }
}

function applyScriptWithOptionalFabledSync(
  match: Match,
  script: ScriptSnapshot,
  options?: {
    clearIncompatibleRoles?: boolean
    syncScriptFabled?: boolean
    locale?: AppLocale
  },
): Match {
  const updated = setScript(match, script, {
    clearIncompatibleRoles: options?.clearIncompatibleRoles,
    syncScriptFabled: options?.syncScriptFabled,
  })
  if (!options?.syncScriptFabled) return updated

  const fabledIds = listScriptFabledRoles(script.roles, options.locale).map(
    (r) => r.id,
  )
  const withSyncedFabled = setMatchFabledRoles(updated, fabledIds)
  const setupPhase = withSyncedFabled.phases.find((p) => p.kind === 'setup')
  const withoutOldAuto = withSyncedFabled.events.filter(
    (ev) => ev.payload?.[FABLED_AUTO_IMPORT_PAYLOAD_KEY] !== true,
  )
  if (!setupPhase) {
    return withoutOldAuto.length === withSyncedFabled.events.length
      ? withSyncedFabled
      : { ...withSyncedFabled, events: withoutOldAuto }
  }
  const at = nowIso()
  const drafts = buildFabledAutoImportEvents(
    fabledIds,
    script.roles,
    setupPhase.id,
    options.locale,
  )
  const nextAutoEvents: GameEvent[] = drafts.map((draft) => ({
    id: newId('evt'),
    at,
    ...draft,
  }))
  return {
    ...withSyncedFabled,
    events: [...nextAutoEvents, ...withoutOldAuto],
  }
}

function renderTemplate(
  template: string | undefined,
  match: Match,
  input: {
    actorPlayerIds?: string[]
    targetPlayerIds?: string[]
  },
): string | undefined {
  if (!template) return undefined
  const nameOf = (id?: string) =>
    match.players.find((p) => p.id === id)?.name ?? '?'
  return template
    .replace('{actor}', nameOf(input.actorPlayerIds?.[0]))
    .replace('{target}', nameOf(input.targetPlayerIds?.[0]))
}

function buildStatusPatches(
  typeId: string,
  targetPlayerIds?: string[],
): StatusPatch[] | undefined {
  if (!targetPlayerIds?.length) return undefined
  const map: Record<string, string> = {
    poison: 'poisoned',
    drunk: 'drunk',
    mad: 'mad',
    death: 'dead',
    revive: 'alive',
  }
  const statusId = map[typeId]
  if (!statusId) return undefined

  return targetPlayerIds.map((playerId) => {
    if (typeId === 'revive') {
      return { playerId, statusId: 'dead', op: 'remove' as const }
    }
    return { playerId, statusId, op: 'add' as const }
  })
}
