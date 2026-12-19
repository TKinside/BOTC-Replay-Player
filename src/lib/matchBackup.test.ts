import { describe, expect, it } from 'vitest'
import type { Match, SavedCustomScript } from '@/domain'
import { StubLongImageExporter } from '@/adapters/export'
import { officialRoleLibrary } from '@/adapters/script'
import { createEmptyMatch } from '@/application/createEmptyMatch'
import { MatchService } from '@/application/matchService'
import type { MatchRepository } from '@/ports'
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  buildBackupPayload,
  formatBackupFilename,
  parseBackupPayload,
  planMatchImport,
  serializeBackupPayload,
} from './matchBackup'

function makeSampleMatch(
  id: string,
  title: string,
  updatedAt: string,
): Match {
  const m = createEmptyMatch({
    title,
    script: officialRoleLibrary.buildTroubleBrewingSnapshot(),
  })
  return {
    ...m,
    id,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt,
  }
}

class MemoryMatchRepository implements MatchRepository {
  private readonly items = new Map<string, Match>()

  constructor(initial: readonly Match[] = []) {
    for (const m of initial) {
      this.items.set(m.id, m)
    }
  }

  async listMatches(): Promise<Match[]> {
    return Array.from(this.items.values()).sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt),
    )
  }

  async getMatch(id: string): Promise<Match | undefined> {
    return this.items.get(id)
  }

  async saveMatch(match: Match): Promise<void> {
    this.items.set(match.id, match)
  }

  async deleteMatch(id: string): Promise<void> {
    this.items.delete(id)
  }
}

describe('matchBackup serialization, validation, and conflict planning', () => {
  it('round-trips backup payload with matches, aliases, and appSettings', () => {
    const m1 = makeSampleMatch('m-1', '首局暗流', '2026-12-05T12:00:00.000Z')
    const m2 = makeSampleMatch('m-2', '次局暗流', '2026-12-06T12:00:00.000Z')
    const customScripts: SavedCustomScript[] = [
      {
        id: 'script-1',
        name: '常玩自定义本',
        pinned: true,
        createdAt: '2026-12-05T08:00:00.000Z',
        updatedAt: '2026-12-05T08:00:00.000Z',
        snapshot: {
          origin: { kind: 'townsquare-json' },
          id: 'custom-1',
          name: '常玩自定义本',
          roles: [{ id: 'imp', name: '小恶魔', faction: 'demon', source: 'official' }],
        },
        customRoleActions: {
          imp: [{ id: 'qa-imp', label: '传刀', template: '{actor}传刀给{target}', oncePerGame: true }],
        },
      },
    ]

    const payload = buildBackupPayload({
      matches: [m1, m2],
      playerAliases: { 'jack ': '杰克', '': 'ignored' },
      customScripts,
      officialScriptRoleActions: {
        tb: {
          poisoner: [{ id: 'qa-tb-p', label: '下毒', template: '{actor}毒{target}' }],
        },
      },
      appSettings: {
        autoCommitRecordOnClose: false,
        nightGuidedAutoAdvance: false,
        lastNominateVoterMode: 'show',
        enableQuickPickDigits: false,
        shortcuts: { openRecord: 'q' },
        defaultSeatCount: 12,
        defaultPlayerNameTemplate: 'custom',
        defaultPlayerNamePrefix: '座位',
        defaultPlayerNameSuffix: '',
        initialPhaseMode: 'setup-and-night1',
        exportWidth: 960,
        exportScale: 3,
        exportTheme: 'parchment',
        watermarkMode: 'both',
        watermarkText: '自定义落款',
        storytellerName: '川流 · Alice',
        logDensity: 'relaxed',
        showPhaseEnLabel: false,
        showInlineRoleIcons: false,
        showPlayerStatusTags: false,
        deathMarkerStyle: 'strike-only',
      },
      exportedAt: '2026-12-07T08:00:00.000Z',
    })

    expect(payload.format).toBe(BACKUP_FORMAT)
    expect(payload.version).toBe(BACKUP_VERSION)
    expect(formatBackupFilename(new Date(2026, 11, 7))).toBe(
      'botc-replay-backup-2026-12-07.json',
    )

    const text = serializeBackupPayload(payload)
    const parsed = parseBackupPayload(text)
    expect(parsed.ok).toBe(true)
    if (parsed.ok) {
      expect(parsed.value.matches.map((m) => m.id)).toEqual(['m-1', 'm-2'])
      expect(parsed.value.playerAliases).toEqual({ 'jack ': '杰克' })
      expect(parsed.value.customScripts?.map((s) => s.name)).toEqual([
        '常玩自定义本',
      ])
      expect(parsed.value.customScripts?.[0]?.customRoleActions?.imp?.[0]?.id).toBe('qa-imp')
      expect(parsed.value.officialScriptRoleActions?.tb?.poisoner?.[0]?.id).toBe('qa-tb-p')
      expect(parsed.value.appSettings).toEqual({
        autoCommitRecordOnClose: false,
        nightGuidedAutoAdvance: false,
        lastNominateVoterMode: 'show',
        enableQuickPickDigits: false,
        shortcuts: { openRecord: 'q' },
        defaultSeatCount: 12,
        defaultPlayerNameTemplate: 'custom',
        defaultPlayerNamePrefix: '座位',
        defaultPlayerNameSuffix: '',
        initialPhaseMode: 'setup-and-night1',
        exportWidth: 960,
        exportScale: 3,
        exportTheme: 'parchment',
        watermarkMode: 'both',
        watermarkText: '自定义落款',
        storytellerName: '川流 · Alice',
        logDensity: 'relaxed',
        showPhaseEnLabel: false,
        showInlineRoleIcons: false,
        showPlayerStatusTags: false,
        deathMarkerStyle: 'strike-only',
      })
    }
  })

  it('deduplicates duplicate match IDs by newest updatedAt and rejects malformed inputs', () => {
    const older = makeSampleMatch('m-dup', '旧标题', '2026-12-01T10:00:00.000Z')
    const newer = makeSampleMatch('m-dup', '新标题', '2026-12-05T10:00:00.000Z')
    const parsedDup = parseBackupPayload(
      JSON.stringify({
        format: BACKUP_FORMAT,
        version: BACKUP_VERSION,
        matches: [older, newer],
      }),
    )
    expect(parsedDup.ok).toBe(true)
    if (parsedDup.ok) {
      expect(parsedDup.value.matches).toHaveLength(1)
      expect(parsedDup.value.matches[0]?.title).toBe('新标题')
    }

    expect(parseBackupPayload('').ok).toBe(false)
    expect(parseBackupPayload('{invalid').ok).toBe(false)
    expect(
      parseBackupPayload(JSON.stringify({ format: 'wrong', version: 1, matches: [] })).ok,
    ).toBe(false)
    expect(
      parseBackupPayload(JSON.stringify({ format: BACKUP_FORMAT, version: 99, matches: [] })).ok,
    ).toBe(false)
    expect(
      parseBackupPayload(
        JSON.stringify({
          format: BACKUP_FORMAT,
          version: BACKUP_VERSION,
          matches: [{ id: 'bad' }],
        }),
      ).ok,
    ).toBe(false)
  })

  it('plans skip and overwrite imports and preserves timestamps via MatchService.importMatches', async () => {
    const existingM1 = makeSampleMatch('m-1', '本地原版', '2026-12-02T10:00:00.000Z')
    const incomingM1 = makeSampleMatch('m-1', '备份新版', '2026-12-04T10:00:00.000Z')
    const incomingM2 = makeSampleMatch('m-2', '新导入对局', '2026-12-03T10:00:00.000Z')

    const skipPlan = planMatchImport([existingM1], [incomingM1, incomingM2], 'skip')
    expect(skipPlan).toMatchObject({
      addedCount: 1,
      overwrittenCount: 0,
      skippedCount: 1,
    })
    expect(skipPlan.toSave.map((m) => m.id)).toEqual(['m-2'])

    const overwritePlan = planMatchImport([existingM1], [incomingM1, incomingM2], 'overwrite')
    expect(overwritePlan).toMatchObject({
      addedCount: 1,
      overwrittenCount: 1,
      skippedCount: 0,
    })

    const repo = new MemoryMatchRepository([existingM1])
    const service = new MatchService(repo, new StubLongImageExporter())

    const skipRes = await service.importMatches([incomingM1, incomingM2], 'skip')
    expect(skipRes).toEqual({ addedCount: 1, overwrittenCount: 0, skippedCount: 1 })
    expect((await service.get('m-1'))?.title).toBe('本地原版')
    expect((await service.get('m-2'))?.updatedAt).toBe('2026-12-03T10:00:00.000Z')

    const overwriteRes = await service.importMatches([incomingM1, incomingM2], 'overwrite')
    expect(overwriteRes).toEqual({
      addedCount: 0,
      overwrittenCount: 2,
      skippedCount: 0,
    })
    expect((await service.get('m-1'))?.title).toBe('备份新版')
    expect((await service.get('m-1'))?.updatedAt).toBe('2026-12-04T10:00:00.000Z')
  })

  it('accepts matches with omitted optional title and rejects non-string titles', () => {
    const untitled = createEmptyMatch({
      script: officialRoleLibrary.buildTroubleBrewingSnapshot(),
    })
    expect(untitled.title).toBeUndefined()

    const payload = buildBackupPayload({ matches: [untitled] })
    const parsed = parseBackupPayload(serializeBackupPayload(payload))
    expect(parsed.ok).toBe(true)
    if (parsed.ok) {
      expect(parsed.value.matches).toHaveLength(1)
      expect(parsed.value.matches[0]?.id).toBe(untitled.id)
      expect(parsed.value.matches[0]?.title).toBeUndefined()
    }

    const badTitle = parseBackupPayload(
      JSON.stringify({
        format: BACKUP_FORMAT,
        version: BACKUP_VERSION,
        matches: [{ ...untitled, title: 123 }],
      }),
    )
    expect(badTitle.ok).toBe(false)
  })

  it('round-trips customAwards alongside match.meta.playerAwards', () => {
    const m = makeSampleMatch('m-award', '颁奖局', '2026-12-19T10:00:00.000Z')
    m.meta = {
      playerAwards: [
        { awardId: 'award-mvp', playerId: 'p1', snapshotName: 'MVP', snapshotTone: 'brass' },
      ],
    }
    const awards = [
      {
        id: 'award-mvp',
        name: 'MVP',
        tone: 'brass' as const,
        description: '关键带队',
        createdAt: '2026-12-19T09:00:00.000Z',
        updatedAt: '2026-12-19T09:00:00.000Z',
      },
    ]
    const payload = buildBackupPayload({ matches: [m], customAwards: awards })
    const parsed = parseBackupPayload(serializeBackupPayload(payload))
    expect(parsed.ok).toBe(true)
    if (parsed.ok) {
      expect(parsed.value.customAwards).toEqual(awards)
      expect(parsed.value.matches[0]?.meta?.playerAwards).toEqual(m.meta.playerAwards)
    }
  })
})
