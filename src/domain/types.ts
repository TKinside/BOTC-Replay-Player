/** Schema version for persisted Match documents. */
export type SchemaVersion = 1

export type FactionId =
  | 'townsfolk'
  | 'outsider'
  | 'minion'
  | 'demon'
  | 'traveler'
  | 'fabled'
  | 'loric'
  | 'unknown'

export type PhaseKind = 'setup' | 'night' | 'day' | 'end'

export type ScriptOrigin =
  | { kind: 'townsquare-json'; rawHash?: string }
  | { kind: 'official-library'; editionId?: string }
  | { kind: 'mixed' }

export interface RoleDef {
  id: string
  name: string
  faction: FactionId
  ability?: string
  iconKey?: string
  imageUrl?: string
  /** Positive numeric order for First Night (smaller acts earlier). */
  firstNight?: number
  /** Positive numeric order for Other Nights (smaller acts earlier). */
  otherNight?: number
  reminders?: string[]
  source: 'official' | 'script-json' | 'user'
  raw?: Record<string, unknown>
}

export interface ScriptSnapshot {
  origin: ScriptOrigin
  id: string
  name: string
  version?: string
  author?: string
  /** Optional title/logo image URL parsed from Script JSON `_meta`. */
  logoUrl?: string
  roles: RoleDef[]
  meta?: Record<string, unknown>
}

export type CustomQuickActionTiming =
  | 'any'
  | 'first-night'
  | 'other-nights'
  | 'day'

export type CustomQuickActionStatusTarget = 'target' | 'actor'

export type CustomQuickActionStatusKind =
  | 'dead'
  | 'revived'
  | 'poisoned'
  | 'drunk'
  | 'mad'
  | 'custom'

export interface CustomQuickActionStatusEffect {
  target: CustomQuickActionStatusTarget
  kind: CustomQuickActionStatusKind
  customLabel?: string
}

/** Leaf (depth-2) conditional branch option inside a primary branch option. */
export interface CustomQuickActionLeafBranch {
  id: string
  label: string
  /** Empty or omitted means "skip / no-op" with no trailing separator. */
  template?: string
  statusEffect?: CustomQuickActionStatusEffect
}

/** Primary (depth-1) conditional branch option inside a branch step. */
export interface CustomQuickActionBranchOption {
  id: string
  label: string
  /** Empty or omitted means "skip / no-op" (or delegate entirely to `subBranches`). */
  template?: string
  statusEffect?: CustomQuickActionStatusEffect
  subPrompt?: string
  subMultiSelect?: boolean
  subBranches?: CustomQuickActionLeafBranch[]
}

/** Ordered step inside a multi-step custom quick action pipeline. */
export type CustomQuickActionStep =
  | {
      kind: 'template'
      id: string
      title?: string
      template: string
      statusEffect?: CustomQuickActionStatusEffect
    }
  | {
      kind: 'branch'
      id: string
      title?: string
      prompt?: string
      multiSelect?: boolean
      branches: CustomQuickActionBranchOption[]
    }

export interface CustomRoleQuickAction {
  id: string
  label: string
  template: string
  timing?: CustomQuickActionTiming
  oncePerGame?: boolean
  statusEffect?: CustomQuickActionStatusEffect
  /** Optional multi-step / branching pipeline; when omitted, `template` acts as a single template step. */
  steps?: CustomQuickActionStep[]
}

/** Map from normalized `roleId` to ordered user-defined quick actions for a single script. */
export type ScriptCustomRoleActionsMap = Record<string, CustomRoleQuickAction[]>

/** User-saved custom script persisted in the personal script library. */
export interface SavedCustomScript {
  id: string
  name: string
  version?: string
  /** Deterministic content fingerprint over normalized role mechanics for silent version split/dedup. */
  contentHash?: string
  pinned?: boolean
  createdAt: string
  updatedAt: string
  lastUsedAt?: string
  /** Optional original raw JSON text for lossless single-script export. */
  rawJson?: string
  /** Optional per-role custom quick actions bound strictly to this script. */
  customRoleActions?: ScriptCustomRoleActionsMap
  snapshot: ScriptSnapshot
}

export interface MatchSettings {
  showPrepPhase: boolean
  showSeatNumbers: boolean
  allowAliases: boolean
}

export interface Player {
  id: string
  seatIndex: number
  name: string
  alias?: string
  roleId?: string
  /** Optional cognitive-override actual role (e.g. 酒鬼/疯子/提线木偶); rendered as corner badge while roleId is the main perceived role. */
  cognitiveOverrideRoleId?: string
  tags?: string[]
}

export interface Phase {
  id: string
  kind: PhaseKind
  index: number
  label?: string
}

export interface StatusPatch {
  playerId: string
  statusId: string
  op: 'add' | 'remove' | 'replace'
  stacks?: number
  sourceEventId?: string
}

export interface StatusSourceAttribution {
  sourcePlayerId?: string
  sourceRoleId?: string
  sourceRoleName?: string
  sourceEventId?: string
  sourceKind: 'log' | 'manual'
}

export interface ManualStatusOverrideEntry {
  active: boolean
  /** Last log event ID that affected this `(playerId, statusKey)` at toggle time; yields automatically if a newer log event changes it. */
  overridesLogEventId?: string
  sourcePlayerId?: string
  sourceRoleId?: string
  sourceRoleName?: string
}

/** Per-player manual status/shroud overrides persisted under `match.meta.playerStatusOverrides`. */
export type ManualPlayerStatusOverrides = Record<
  string,
  Record<string, ManualStatusOverrideEntry>
>

/** Mineral seal color tokens used by user-defined per-match awards. */
export type AwardToneId = 'brass' | 'crimson' | 'crystal' | 'sage' | 'plum'

/** Curated copperplate line icons for custom awards (shared between SVG and Canvas). */
export type AwardIconId =
  | 'medal'
  | 'crown'
  | 'eye'
  | 'mask'
  | 'shield'
  | 'flame'
  | 'skull'
  | 'star'
  | 'pig'
  | 'clown'

/** Reusable user-defined award template stored in local preferences and backups. */
export interface CustomAwardDef {
  id: string
  name: string
  tone: AwardToneId
  icon?: AwardIconId
  description?: string
  createdAt: string
  updatedAt: string
}

/** Per-match player award grant persisted under `match.meta.playerAwards`. */
export interface MatchPlayerAwardEntry {
  awardId: string
  playerId: string
  snapshotName: string
  snapshotTone: AwardToneId
  snapshotIcon?: AwardIconId
  snapshotDescription?: string
  note?: string
}

/** Structured payload stored under `event.payload.awardGrant` for bidirectional timeline sync. */
export interface AwardGrantEventPayload {
  awardId: string
  playerId: string
  snapshotName: string
  snapshotTone: AwardToneId
  snapshotIcon?: AwardIconId
  snapshotDescription?: string
  note?: string
}

export interface EventImageAttachment {
  id: string
  /** Offline-safe compressed data URL stored in IndexedDB. */
  dataUrl: string
  width: number
  height: number
  caption?: string
}

export interface GameEvent {
  id: string
  typeId: string
  phaseId: string
  at: string
  actorPlayerIds?: string[]
  targetPlayerIds?: string[]
  payload: Record<string, unknown>
  text?: string
  images?: EventImageAttachment[]
  statusApply?: StatusPatch[]
}

export interface Match {
  schemaVersion: SchemaVersion
  id: string
  createdAt: string
  updatedAt: string
  title?: string
  script: ScriptSnapshot
  settings: MatchSettings
  players: Player[]
  phases: Phase[]
  events: GameEvent[]
  outcome?: {
    winner: 'good' | 'evil' | 'other' | 'unset'
    note?: string
  }
  perspective: 'storyteller-omniscient'
  meta?: Record<string, unknown>
}

/** Derived read model from append-only events. */
export interface MatchView {
  matchId: string
  playerCount: number
  eventCount: number
  currentPhase?: Phase
  winner?: Match['outcome'] extends infer O
    ? O extends { winner: infer W }
      ? W
      : undefined
    : undefined
}
