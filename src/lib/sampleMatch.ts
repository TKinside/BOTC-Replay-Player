import {
  DEMON_BLUFFS_META_KEY,
  syncMatchOutcome,
  type GameEvent,
  type Match,
  type Phase,
  type Player,
  type ScriptSnapshot,
} from '@/domain'
import { getCurrentLocale, type AppLocale } from '@/i18n'

export const SAMPLE_MATCH_META_KEY = 'isSampleMatch'

const SAMPLE_DEMON_BLUFFS = ['chef', 'empath', 'saint'] as const

const SAMPLE_SEAT_SPECS: readonly {
  id: string
  zhName: string
  enName: string
  roleId: string
  cognitiveOverrideRoleId?: string
}[] = [
  { id: 'p1', zhName: '1号·阿文', enName: '1 · Alice', roleId: 'washerwoman' },
  {
    id: 'p2',
    zhName: '2号·青栀',
    enName: '2 · Brian',
    roleId: 'fortuneteller',
    cognitiveOverrideRoleId: 'drunk',
  },
  { id: 'p3', zhName: '3号·南风', enName: '3 · Clara', roleId: 'monk' },
  { id: 'p4', zhName: '4号·墨白', enName: '4 · David', roleId: 'undertaker' },
  { id: 'p5', zhName: '5号·云起', enName: '5 · Elena', roleId: 'slayer' },
  { id: 'p6', zhName: '6号·星沉', enName: '6 · Frank', roleId: 'soldier' },
  { id: 'p7', zhName: '7号·夜雨', enName: '7 · Grace', roleId: 'poisoner' },
  { id: 'p8', zhName: '8号·寒山', enName: '8 · Henry', roleId: 'imp' },
]

/** Whether a match was generated as a guided onboarding demo match. */
export function isSampleMatch(match: Pick<Match, 'meta'>): boolean {
  return match.meta?.[SAMPLE_MATCH_META_KEY] === true
}

/** Find an existing guided demo match so repeated triggers reuse instead of duplicating. */
export function findExistingSampleMatch(
  matches: readonly Match[],
): Match | undefined {
  return matches.find((m) => isSampleMatch(m))
}

function buildSamplePlayers(locale: AppLocale): Player[] {
  return SAMPLE_SEAT_SPECS.map((spec, seatIndex) => ({
    id: spec.id,
    seatIndex,
    name: locale === 'en' ? spec.enName : spec.zhName,
    roleId: spec.roleId,
    ...(spec.cognitiveOverrideRoleId
      ? { cognitiveOverrideRoleId: spec.cognitiveOverrideRoleId }
      : {}),
  }))
}

function buildSamplePhases(locale: AppLocale): Phase[] {
  const isEn = locale === 'en'
  return [
    { id: 'phase-setup', kind: 'setup', index: 0, label: isEn ? 'Setup' : '准备阶段' },
    { id: 'phase-n1', kind: 'night', index: 1, label: isEn ? 'Night 1' : '第 1 夜' },
    { id: 'phase-d1', kind: 'day', index: 1, label: isEn ? 'Day 1' : '第 1 天' },
    { id: 'phase-n2', kind: 'night', index: 2, label: isEn ? 'Night 2' : '第 2 夜' },
    { id: 'phase-d2', kind: 'day', index: 2, label: isEn ? 'Day 2' : '第 2 天' },
  ]
}

interface SampleEventSpec {
  id: string
  typeId: string
  phaseId: string
  actorPlayerIds?: string[]
  targetPlayerIds?: string[]
  payload?: Record<string, unknown>
  statusApply?: GameEvent['statusApply']
  zhText: string
  enText: string
}

const SAMPLE_EVENT_SPECS: readonly SampleEventSpec[] = [
  {
    id: 'sample-ev-1',
    typeId: 'custom',
    phaseId: 'phase-setup',
    payload: { demonBluffRoleIds: [...SAMPLE_DEMON_BLUFFS] },
    zhText: '恶魔的伪装为 @chef、@empath、@saint。',
    enText: 'Demon Bluffs: @chef, @empath, @saint.',
  },
  {
    id: 'sample-ev-2',
    typeId: 'custom',
    phaseId: 'phase-n1',
    actorPlayerIds: ['p7'],
    targetPlayerIds: ['p1'],
    statusApply: [{ playerId: 'p1', statusId: 'poisoned', op: 'add', sourceEventId: 'sample-ev-2' }],
    zhText: '@#p7 选择了 @#p1 ，@#p1 中毒了。',
    enText: '@#p7 chose @#p1; @#p1 became poisoned.',
  },
  {
    id: 'sample-ev-3',
    typeId: 'custom',
    phaseId: 'phase-n1',
    actorPlayerIds: ['p1'],
    targetPlayerIds: ['p3', 'p8'],
    zhText: '@#p1 得知了 @#p3 或 @#p8 中有一名 @monk 。',
    enText: '@#p1 learned @#p3 or @#p8 is @monk.',
  },
  {
    id: 'sample-ev-4',
    typeId: 'custom',
    phaseId: 'phase-n1',
    actorPlayerIds: ['p2'],
    targetPlayerIds: ['p6', 'p8'],
    zhText: '@#p2 查验了 @#p6 与 @#p8 ，因自身实际为 @drunk 得知「是」。',
    enText: '@#p2 checked @#p6 and @#p8 and learned "Yes" (secretly @drunk).',
  },
  {
    id: 'sample-ev-5',
    typeId: 'custom',
    phaseId: 'phase-d1',
    actorPlayerIds: ['p5', 'p3'],
    zhText: '@#p5 与 @#p3 私聊交流了首夜信息。',
    enText: '@#p5 and @#p3 spoke privately to share Night 1 info.',
  },
  {
    id: 'sample-ev-6',
    typeId: 'nominate-execute',
    phaseId: 'phase-d1',
    actorPlayerIds: ['p7'],
    targetPlayerIds: ['p1'],
    statusApply: [{ playerId: 'p1', statusId: 'dead', op: 'add', sourceEventId: 'sample-ev-6' }],
    zhText: '@#p7 提名了 @#p1 ，投票过半，@#p1 被处决死亡。',
    enText: '@#p7 nominated @#p1; with a majority vote, @#p1 was executed and died.',
  },
  {
    id: 'sample-ev-7',
    typeId: 'custom',
    phaseId: 'phase-n2',
    actorPlayerIds: ['p7'],
    targetPlayerIds: ['p3'],
    statusApply: [
      { playerId: 'p1', statusId: 'poisoned', op: 'remove', sourceEventId: 'sample-ev-7' },
      { playerId: 'p3', statusId: 'poisoned', op: 'add', sourceEventId: 'sample-ev-7' },
    ],
    zhText: '@#p7 选择了 @#p3 ，@#p3 中毒了。',
    enText: '@#p7 chose @#p3; @#p3 became poisoned.',
  },
  {
    id: 'sample-ev-8',
    typeId: 'custom',
    phaseId: 'phase-n2',
    actorPlayerIds: ['p3'],
    targetPlayerIds: ['p4'],
    zhText: '@#p3 选择保护了 @#p4 。',
    enText: '@#p3 chose to protect @#p4.',
  },
  {
    id: 'sample-ev-9',
    typeId: 'custom',
    phaseId: 'phase-n2',
    actorPlayerIds: ['p8'],
    targetPlayerIds: ['p2'],
    statusApply: [{ playerId: 'p2', statusId: 'dead', op: 'add', sourceEventId: 'sample-ev-9' }],
    zhText: '@#p8 选择击杀了 @#p2 ，@#p2 死亡了。',
    enText: '@#p8 attacked @#p2; @#p2 died.',
  },
  {
    id: 'sample-ev-10',
    typeId: 'custom',
    phaseId: 'phase-n2',
    actorPlayerIds: ['p4'],
    targetPlayerIds: ['p1'],
    zhText: '@#p4 得知了今日被处决的 @#p1 是 @washerwoman 。',
    enText: "@#p4 learned today's executed @#p1 is @washerwoman.",
  },
  {
    id: 'sample-ev-11',
    typeId: 'custom',
    phaseId: 'phase-d2',
    actorPlayerIds: ['p5'],
    targetPlayerIds: ['p8'],
    statusApply: [{ playerId: 'p8', statusId: 'dead', op: 'add', sourceEventId: 'sample-ev-11' }],
    zhText: '@#p5 公开选择对 @#p8 使用能力开枪，@#p8 死亡了。',
    enText: '@#p5 publicly shot @#p8 as Slayer; @#p8 died.',
  },
  {
    id: 'sample-ev-12',
    typeId: 'custom',
    phaseId: 'phase-d2',
    zhText: '说书人宣布：善良阵营获得胜利。',
    enText: 'Storyteller announced: Good team wins.',
  },
]

function buildSampleEvents(locale: AppLocale, baseMs: number): GameEvent[] {
  const isEn = locale === 'en'
  return SAMPLE_EVENT_SPECS.map((spec, idx) => ({
    id: spec.id,
    typeId: spec.typeId,
    phaseId: spec.phaseId,
    at: new Date(baseMs + idx * 60_000).toISOString(),
    ...(spec.actorPlayerIds ? { actorPlayerIds: [...spec.actorPlayerIds] } : {}),
    ...(spec.targetPlayerIds ? { targetPlayerIds: [...spec.targetPlayerIds] } : {}),
    payload: spec.payload ? { ...spec.payload } : {},
    text: isEn ? spec.enText : spec.zhText,
    ...(spec.statusApply
      ? { statusApply: spec.statusApply.map((patch) => ({ ...patch })) }
      : {}),
  }))
}

/**
 * Construct an 8-player Trouble Brewing onboarding demo match featuring a Drunk
 * cognitive override, poisoner/monk/slayer flow, Demon Bluffs, and full replay log.
 */
export function buildSampleMatch(input: {
  script: ScriptSnapshot
  locale?: AppLocale
  id?: string
  now?: string
}): Match {
  const lng = input.locale ?? getCurrentLocale()
  const nowIso = input.now ?? new Date().toISOString()
  const parsedMs = Date.parse(nowIso)
  const baseMs = Number.isFinite(parsedMs) ? parsedMs : Date.now()
  const match: Match = {
    schemaVersion: 1,
    id: input.id ?? `match-sample-${baseMs}`,
    createdAt: nowIso,
    updatedAt: nowIso,
    title:
      lng === 'en'
        ? '[Demo] Trouble Brewing · Guided Match'
        : '[示例] 暗流涌动 · 入门示范局',
    script: input.script,
    settings: {
      showPrepPhase: true,
      showSeatNumbers: true,
      allowAliases: false,
    },
    players: buildSamplePlayers(lng),
    phases: buildSamplePhases(lng),
    events: buildSampleEvents(lng, baseMs),
    perspective: 'storyteller-omniscient',
    meta: {
      [SAMPLE_MATCH_META_KEY]: true,
      [DEMON_BLUFFS_META_KEY]: [...SAMPLE_DEMON_BLUFFS],
    },
  }
  return syncMatchOutcome(match)
}
