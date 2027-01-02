import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  buildExportLines,
  clearExportAssetCachesForTest,
  clearExportLogoCacheForTest,
  collectMatchExportAssetUrls,
  collectRoleImageCandidates,
  computeCanvasScale,
  computePreloadBudgetMs,
  extractExternalHost,
  fetchCanvasSafeLogoBlob,
  fetchCanvasSafeRoleIconBlob,
  isHostCircuitOpen,
  isSameOriginOrData,
  measureStructuredList,
  normalizeExportImageUrl,
  preloadExportAssetsForTest,
  tokenizeForWrap,
  warmExportLogoCache,
  warmMatchExportAssets,
  wrapRichRuns,
} from './longImageExporter'
import {
  buildEventRichRuns,
  buildExportDocument,
  EXPORT_PALETTE,
  isMutedReportLine,
  type ExportInlineRun,
} from '@/lib/exportLayout'
import {
  setMatchCustomScriptAuthor,
  setScript,
  type Match,
} from '@/domain'
import { DEFAULT_LONG_IMAGE_STYLE } from '@/lib/exportStyle'
import { officialRoleLibrary } from '@/adapters/script'
import { customStatusKey } from '@/lib/playerStatusSync'
import { BUILTIN_STATUS_COLORS } from '@/lib/statusColors'

function runText(run: ExportInlineRun): string {
  return run.kind === 'text' ? run.text : run.label
}

function sampleMatch(overrides?: Partial<Match>): Match {
  return {
    schemaVersion: 1,
    id: 'match-export',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T01:00:00.000Z',
    script: {
      origin: { kind: 'townsquare-json' },
      id: 'tb',
      name: '暗流涌动',
      logoUrl: 'https://example.com/tb-logo.png',
      roles: [
        {
          id: 'washerwoman',
          name: '洗衣妇',
          faction: 'townsfolk',
          source: 'official',
        },
        {
          id: 'imp',
          name: '小恶魔',
          faction: 'demon',
          source: 'official',
        },
      ],
    },
    settings: {
      showPrepPhase: true,
      showSeatNumbers: true,
      allowAliases: false,
    },
    players: [
      { id: 'p1', seatIndex: 0, name: '阿徒', roleId: 'washerwoman' },
      { id: 'p2', seatIndex: 1, name: '小果', roleId: 'imp' },
    ],
    phases: [
      { id: 'setup', kind: 'setup', index: 0, label: '准备' },
      { id: 'night-1', kind: 'night', index: 1, label: '第一夜' },
      { id: 'day-1', kind: 'day', index: 1, label: '第一天' },
    ],
    events: [
      {
        id: 'e1',
        typeId: 'announce',
        phaseId: 'setup',
        at: '2026-01-01T00:10:00.000Z',
        payload: {},
        text: '说书人告知 @#p2：@洗衣妇 不在场。',
      },
      {
        id: 'e2',
        typeId: 'announce',
        phaseId: 'night-1',
        at: '2026-01-01T00:20:00.000Z',
        payload: { logIcons: ['death-revive'] },
        text: '@#p1死亡了。',
        images: [
          {
            id: 'img-1',
            dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
            width: 640,
            height: 360,
          },
        ],
      },
      {
        id: 'e3',
        typeId: 'announce',
        phaseId: 'day-1',
        at: '2026-01-01T00:30:00.000Z',
        payload: {},
        text: '昨晚夜里，死亡的玩家是 @#p1。',
      },
    ],
    perspective: 'storyteller-omniscient',
    ...overrides,
  }
}

describe('buildExportDocument & buildExportLines', () => {
  it('captures script logoUrl and falls back cleanly when absent', () => {
    const withLogo = buildExportDocument(sampleMatch())
    expect(withLogo.scriptName).toBe('暗流涌动')
    expect(withLogo.logoUrl).toBe('https://example.com/tb-logo.png')

    const noLogoMatch = sampleMatch()
    noLogoMatch.script = { ...noLogoMatch.script, logoUrl: undefined }
    const withoutLogo = buildExportDocument(noLogoMatch)
    expect(withoutLogo.logoUrl).toBeUndefined()
    expect(withoutLogo.scriptName).toBe('暗流涌动')
  })

  it('alternates white (setup/day) and soft gray (night) backgrounds', () => {
    const doc = buildExportDocument(sampleMatch())
    expect(doc.phases).toHaveLength(3)
    expect(doc.phases[0]).toMatchObject({
      zhLabel: '准备阶段',
      enLabel: 'Setup',
      background: EXPORT_PALETTE.phaseWhite,
    })
    expect(doc.phases[1]).toMatchObject({
      zhLabel: '第 1 夜',
      enLabel: 'Night 1',
      background: EXPORT_PALETTE.phaseNightGray,
    })
    expect(doc.phases[2]).toMatchObject({
      zhLabel: '第 1 天',
      enLabel: 'Day 1',
      background: EXPORT_PALETTE.phaseWhite,
    })
  })

  it('resolves player/role runs, keyword highlights, muted report lines, and attached images', () => {
    const doc = buildExportDocument(sampleMatch())
    const setupEvent = doc.phases[0].events[0]
    expect(
      setupEvent.runs.some(
        (r) => runText(r) === '说书人' && r.color === EXPORT_PALETTE.fabledGold,
      ),
    ).toBe(true)
    expect(
      setupEvent.runs.some(
        (r) =>
          runText(r) === '小果(小恶魔)' && r.color === EXPORT_PALETTE.evilRed,
      ),
    ).toBe(true)
    expect(
      setupEvent.runs.some(
        (r) => runText(r) === '洗衣妇' && r.color === EXPORT_PALETTE.goodBlue,
      ),
    ).toBe(true)

    const nightEvent = doc.phases[1].events[0]
    expect(nightEvent.images).toHaveLength(1)
    expect(nightEvent.images[0].id).toBe('img-1')
    expect(nightEvent.mutedBase).toBe(false)

    const dayReport = doc.phases[2].events[0]
    expect(dayReport.mutedBase).toBe(true)
  })

  it('detects muted summary report lines and preserves dynamic alignment colors', () => {
    expect(isMutedReportLine('昨晚夜里，无人死亡。')).toBe(true)
    expect(isMutedReportLine('当前场上共有 8 名存活玩家。')).toBe(true)
    expect(isMutedReportLine('当前场上存活玩家有：阿徒。')).toBe(true)
    expect(isMutedReportLine('阿徒死亡了。')).toBe(false)

    const runs = buildEventRichRuns('说书人宣布善良阵营获胜，而非邪恶阵营。', {
      roles: [],
      players: [],
    })
    expect(runs.find((r) => runText(r) === '善良阵营')?.color).toBe(
      EXPORT_PALETTE.goodBlue,
    )
    expect(runs.find((r) => runText(r) === '邪恶阵营')?.color).toBe(
      EXPORT_PALETTE.evilRed,
    )
  })

  it('resolves custom alignment CSS vars to concrete hex colors so Canvas never drops them', () => {
    const m = sampleMatch({
      events: [
        {
          id: 'e-custom-1',
          typeId: 'announce',
          phaseId: 'setup',
          at: '2026-01-01T00:10:00.000Z',
          payload: {},
          text: '@#p1现在是中立阵营。',
        },
        {
          id: 'e-custom-2',
          typeId: 'announce',
          phaseId: 'night-1',
          at: '2026-01-01T00:20:00.000Z',
          payload: {},
          text: '@#p1提名了@#p2。',
        },
      ],
    })
    const doc = buildExportDocument(m)
    const firstEventRuns = doc.phases[0].events[0].runs
    const neutralRun = firstEventRuns.find((r) => runText(r) === '中立阵营')
    expect(neutralRun?.color).toMatch(/^#[0-9a-f]{6}$/i)
    expect(neutralRun?.color.startsWith('var(')).toBe(false)

    const secondEventRuns = doc.phases[1].events[0].runs
    const playerRun = secondEventRuns.find((r) => runText(r) === '阿徒(洗衣妇)')
    expect(playerRun?.color).toBe(neutralRun?.color)
    expect(playerRun?.color.startsWith('var(')).toBe(false)
  })

  it('buildExportLines includes script name, seats, phases, and real nicknames without masking', () => {
    const lines = buildExportLines(sampleMatch()).map((l) => l.text)
    expect(lines).toContain('暗流涌动')
    expect(lines).toContain('1. 阿徒 · 洗衣妇')
    expect(lines).toContain('2. 小果 · 小恶魔')
    expect(lines).toContain('准备阶段 Setup')
    expect(lines.some((t) => t.includes('阿徒(洗衣妇)死亡了。'))).toBe(true)
    expect(lines.some((t) => t.includes('匿名'))).toBe(false)
  })

  it('never misclassifies protocol-relative URLs as same-origin and normalizes them to https', () => {
    expect(isSameOriginOrData('//clocktower-wiki.gstonegames.com/a.png')).toBe(
      false,
    )
    expect(isSameOriginOrData('/icons/role-disc-bg.png')).toBe(true)
    expect(isSameOriginOrData('data:image/png;base64,abc')).toBe(true)
    expect(
      normalizeExportImageUrl('//clocktower-wiki.gstonegames.com/a.png'),
    ).toBe('https://clocktower-wiki.gstonegames.com/a.png')
  })

  it('collectRoleImageCandidates extracts imageUrl, legacy raw.image array, and local pack fallbacks', () => {
    const candidates = collectRoleImageCandidates({
      id: 'speculator',
      name: '投机者',
      faction: 'minion',
      source: 'script-json',
      raw: {
        id: 'speculator',
        image: ['//cdn.example.com/speculator.png', 'https://cdn.example.com/speculator-alt.webp'],
      },
    })
    expect(candidates[0]).toBe('https://cdn.example.com/speculator.png')
    expect(candidates[1]).toBe('https://cdn.example.com/speculator-alt.webp')
    expect(candidates.some((u) => u.includes('/icons/roles/speculator.'))).toBe(
      true,
    )
  })

  it('syncs custom inline text colors and bold weight into export runs while keeping mention colors intact', () => {
    const match = sampleMatch()
    const runs = buildEventRichRuns(
      '[#9E2A2B|关键陈述：@#p2 伪装为 @洗衣妇]',
      {
        roles: match.script.roles,
        players: match.players,
      },
    )
    expect(runs[0]).toEqual({
      kind: 'text',
      text: '关键陈述：',
      color: '#9E2A2B',
      bold: true,
    })
    expect(runs[1]).toMatchObject({
      kind: 'player',
      label: '小果(小恶魔)',
      color: EXPORT_PALETTE.evilRed,
    })
    expect(runs[2]).toEqual({
      kind: 'text',
      text: ' 伪装为 ',
      color: '#9E2A2B',
      bold: true,
    })
    expect(runs[3]).toMatchObject({
      kind: 'role',
      label: '洗衣妇',
      color: EXPORT_PALETTE.goodBlue,
    })
    expect(isMutedReportLine('[#9E2A2B|昨晚无人死亡。]')).toBe(true)
  })

  it('attaches chronological dead shroud and space-separated statusLabels onto player export runs', () => {
    const m = sampleMatch({
      events: [
        {
          id: 'e1-poison',
          typeId: 'announce',
          phaseId: 'night-1',
          at: '2026-01-01T00:10:00.000Z',
          payload: {},
          text: '@#p1中毒了。',
        },
        {
          id: 'e2-mad',
          typeId: 'announce',
          phaseId: 'night-1',
          at: '2026-01-01T00:15:00.000Z',
          payload: {},
          text: '@#p1疯狂了：自己是@小恶魔。',
        },
        {
          id: 'e3-die',
          typeId: 'announce',
          phaseId: 'night-1',
          at: '2026-01-01T00:20:00.000Z',
          payload: {},
          text: '@#p1死亡了。',
          statusApply: [
            { playerId: 'p1', statusId: customStatusKey('被保护'), op: 'add' },
            { playerId: 'p1', statusId: customStatusKey('红罗刹'), op: 'add' },
          ],
        },
        {
          id: 'e4-trigger',
          typeId: 'announce',
          phaseId: 'day-1',
          at: '2026-01-01T00:30:00.000Z',
          payload: {},
          text: '@#p1选择了@#p2。',
        },
      ],
    })

    const doc = buildExportDocument(m)
    const nightEvents = doc.phases[0].events
    const dayEvents = doc.phases[1].events

    const p1BeforePoison = nightEvents[0].runs.find(
      (r) => r.kind === 'player' && r.player.id === 'p1',
    )
    expect(p1BeforePoison).toMatchObject({ kind: 'player', label: '阿徒(洗衣妇)' })
    if (p1BeforePoison?.kind === 'player') {
      expect(p1BeforePoison.dead).toBeUndefined()
      expect(p1BeforePoison.statusLabels).toBeUndefined()
    }

    const p1BeforeDeath = nightEvents[2].runs.find(
      (r) => r.kind === 'player' && r.player.id === 'p1',
    )
    expect(p1BeforeDeath).toMatchObject({
      kind: 'player',
      label: '阿徒(洗衣妇)',
      statusLabels: ['中毒', '疯狂'],
    })
    if (p1BeforeDeath?.kind === 'player') {
      expect(p1BeforeDeath.dead).toBeUndefined()
      expect(p1BeforeDeath.statusTags).toEqual([
        { label: '中毒', color: BUILTIN_STATUS_COLORS.poisoned.text },
        { label: '疯狂', color: BUILTIN_STATUS_COLORS.mad.text },
      ])
    }

    const p1AfterDeath = dayEvents[0].runs.find(
      (r) => r.kind === 'player' && r.player.id === 'p1',
    )
    expect(p1AfterDeath).toMatchObject({
      kind: 'player',
      label: '阿徒(洗衣妇)',
      dead: true,
      statusLabels: ['中毒', '疯狂', '被保护', '红罗刹'],
    })
    if (p1AfterDeath?.kind === 'player') {
      const tagColors = (p1AfterDeath.statusTags ?? []).map((t) => t.color)
      expect(tagColors).toHaveLength(4)
      expect(tagColors[0]).toBe(BUILTIN_STATUS_COLORS.poisoned.text)
      expect(tagColors[1]).toBe(BUILTIN_STATUS_COLORS.mad.text)
      expect(new Set(tagColors).size).toBe(4)
    }
  })

  it('attaches chronological gainedAbilityTags for script role and custom abilities in export runs', () => {
    const base = sampleMatch()
    const match: Match = {
      ...base,
      script: {
        ...base.script,
        roles: [
          ...base.script.roles,
          { id: 'poisoner', name: '投毒者', faction: 'minion', source: 'official' },
        ],
      },
      events: [
        {
          id: 'e1',
          phaseId: 'night-1',
          typeId: 'announce',
          at: '2026-01-01T00:01:00.000Z',
          text: '@#p2获得了@投毒者的能力。',
          payload: {},
        },
        {
          id: 'e2',
          phaseId: 'night-1',
          typeId: 'announce',
          at: '2026-01-01T00:02:00.000Z',
          text: '@#p1获得了每晚查验一名玩家的能力。',
          payload: {},
        },
        {
          id: 'e3',
          phaseId: 'night-1',
          typeId: 'announce',
          at: '2026-01-01T00:03:00.000Z',
          text: '@#p2中毒了。',
          payload: {},
        },
        {
          id: 'e4',
          phaseId: 'night-1',
          typeId: 'announce',
          at: '2026-01-01T00:04:00.000Z',
          text: '@#p2选择了@#p1。',
          payload: {},
        },
      ],
    }

    const doc = buildExportDocument(match)
    const night1 = doc.phases.find((p) => p.id === 'night-1')!
    const e1 = night1.events.find((e) => e.id === 'e1')!
    const p2Before = e1.runs.find(
      (r) => r.kind === 'player' && r.player.id === 'p2',
    )
    expect(
      p2Before?.kind === 'player' ? p2Before.gainedAbilityTags : undefined,
    ).toBeUndefined()

    const e4 = night1.events.find((e) => e.id === 'e4')!
    const p2After = e4.runs.find(
      (r) => r.kind === 'player' && r.player.id === 'p2',
    )
    expect(p2After).toMatchObject({
      kind: 'player',
      label: '小果(小恶魔)',
      gainedAbilityTags: [{ label: '投毒者', color: EXPORT_PALETTE.evilRed }],
      statusLabels: ['中毒'],
    })

    const p1After = e4.runs.find(
      (r) => r.kind === 'player' && r.player.id === 'p1',
    )
    expect(p1After).toMatchObject({
      kind: 'player',
      label: '阿徒(洗衣妇)',
      gainedAbilityTags: [
        { label: '自定义能力', color: EXPORT_PALETTE.customAbilityInk },
      ],
    })
  })
  it('computeCanvasScale enforces safe cross-browser height and area caps for very tall replays', () => {
    expect(computeCanvasScale(720, 2400, 2)).toBe(2)

    const tallScale = computeCanvasScale(720, 12000, 2)
    expect(Math.ceil(12000 * tallScale)).toBeLessThanOrEqual(16000)
    expect(Math.ceil(720 * tallScale) * Math.ceil(12000 * tallScale)).toBeLessThanOrEqual(
      22_100_000,
    )

    const giantScale = computeCanvasScale(720, 24000, 2)
    expect(giantScale).toBeLessThan(1)
    expect(Math.ceil(24000 * giantScale)).toBeLessThanOrEqual(16000)
  })

  it('extractExternalHost and isHostCircuitOpen trip after repeated timeouts on the same host', () => {
    expect(extractExternalHost('https://CDN.Example.com/icon.png')).toBe(
      'cdn.example.com',
    )
    expect(extractExternalHost('/icons/role-disc-bg.png')).toBeNull()
    expect(extractExternalHost('data:image/png;base64,abc')).toBeNull()

    const timeouts = new Map<string, number>()
    const successes = new Map<string, number>()
    expect(isHostCircuitOpen(timeouts, 'cdn.example.com', successes)).toBe(false)
    timeouts.set('cdn.example.com', 3)
    expect(isHostCircuitOpen(timeouts, 'cdn.example.com', successes)).toBe(false)
    timeouts.set('cdn.example.com', 4)
    expect(isHostCircuitOpen(timeouts, 'cdn.example.com', successes)).toBe(true)

    // Once a host succeeds at least once, transient timeouts no longer trip the circuit breaker
    successes.set('cdn.example.com', 1)
    expect(isHostCircuitOpen(timeouts, 'cdn.example.com', successes)).toBe(false)
  })

  it('wrapRichRuns marks dead player labels with strikethrough alongside shroud without bleeding into tags or trailing text', () => {
    const fakeCtx = {
      font: '',
      measureText: (text: string) => ({ width: text.length * 16 }),
    } as unknown as CanvasRenderingContext2D

    const washerwoman = {
      id: 'washerwoman',
      name: '洗衣妇',
      faction: 'townsfolk' as const,
      source: 'official' as const,
    }
    const runs: ExportInlineRun[] = [
      {
        kind: 'player',
        player: {
          id: 'p1',
          seatIndex: 0,
          name: '阿徒',
          roleId: 'washerwoman',
        },
        role: washerwoman,
        label: '阿徒(洗衣妇)',
        color: EXPORT_PALETTE.goodBlue,
        dead: true,
        gainedAbilityTags: [{ label: '投毒者', color: EXPORT_PALETTE.evilRed }],
        statusTags: [{ label: '中毒', color: BUILTIN_STATUS_COLORS.poisoned.text }],
      },
      // Same color trailing text must NOT merge into the struck player label
      {
        kind: 'text',
        text: '被提及，而',
        color: EXPORT_PALETTE.goodBlue,
      },
      {
        kind: 'player',
        player: { id: 'p3', seatIndex: 2, name: '小三' },
        label: '小三',
        color: EXPORT_PALETTE.bodyText,
        dead: true,
      },
      {
        kind: 'text',
        text: '已死，',
        color: EXPORT_PALETTE.bodyText,
      },
      {
        kind: 'player',
        player: {
          id: 'p2',
          seatIndex: 1,
          name: '小果',
          roleId: 'imp',
        },
        role: {
          id: 'imp',
          name: '小恶魔',
          faction: 'demon',
          source: 'official',
        },
        label: '小果(小恶魔)',
        color: EXPORT_PALETTE.evilRed,
        dead: false,
      },
    ]

    const lines = wrapRichRuns(fakeCtx, runs, 2000)
    expect(lines).toHaveLength(1)
    const pieces = lines[0].pieces

    // Dead role-bearing player: shroud + icon + struck label + unstruck brackets/tags
    expect(pieces[0]).toMatchObject({ kind: 'shroud' })
    expect(pieces[1]).toMatchObject({ kind: 'icon', role: washerwoman })
    expect(pieces[2]).toMatchObject({
      kind: 'text',
      text: '阿徒(洗衣妇)',
      color: EXPORT_PALETTE.goodBlue,
      strikethrough: true,
    })

    // Brackets & tags must NOT have strikethrough
    const gainedBracket = pieces.find(
      (p) => p.kind === 'text' && p.text === '投毒者',
    )
    expect(gainedBracket).toBeDefined()
    expect(gainedBracket?.kind === 'text' ? gainedBracket.strikethrough : undefined).toBeUndefined()

    const statusTag = pieces.find(
      (p) => p.kind === 'text' && p.text === '中毒',
    )
    expect(statusTag).toBeDefined()
    expect(statusTag?.kind === 'text' ? statusTag.strikethrough : undefined).toBeUndefined()

    // Dead roleless player: shroud + struck label, NOT merged with same-color trailing text
    const deadRolelessIdx = pieces.findIndex(
      (p) => p.kind === 'text' && p.text === '小三',
    )
    expect(deadRolelessIdx).toBeGreaterThan(0)
    expect(pieces[deadRolelessIdx - 1]).toMatchObject({ kind: 'shroud' })
    expect(pieces[deadRolelessIdx]).toMatchObject({
      kind: 'text',
      text: '小三',
      strikethrough: true,
    })
    const trailing = pieces[deadRolelessIdx + 1]
    expect(trailing).toMatchObject({
      kind: 'text',
      text: '已死，',
    })
    expect(
      trailing?.kind === 'text' ? trailing.strikethrough : undefined,
    ).toBeUndefined()

    // Alive player: no shroud before icon and no strikethrough
    const aliveIdx = pieces.findIndex(
      (p) => p.kind === 'text' && p.text === '小果(小恶魔)',
    )
    expect(aliveIdx).toBeGreaterThan(0)
    expect(pieces[aliveIdx - 1]).toMatchObject({ kind: 'icon' })
    expect(pieces[aliveIdx - 2]?.kind).not.toBe('shroud')
    const alivePiece = pieces[aliveIdx]
    expect(
      alivePiece?.kind === 'text' ? alivePiece.strikethrough : undefined,
    ).toBeUndefined()

    // Narrow width wrapping keeps strikethrough across wrapped chunks of dead player label
    const wrapped = wrapRichRuns(fakeCtx, [runs[0]], 90)
    expect(wrapped.length).toBeGreaterThan(1)
    const struckChunks = wrapped
      .flatMap((line) => line.pieces)
      .filter((p) => p.kind === 'text' && p.strikethrough)
      .map((p) => (p.kind === 'text' ? p.text : ''))
      .join('')
    expect(struckChunks).toBe('阿徒(洗衣妇)')
  })

  it('applies parchment palette, hideIcon, showPlayerStatusTags, and deathMarkerStyle modes', () => {
    const poisonedMatch = sampleMatch({
      events: [
        {
          id: 'e-poison',
          typeId: 'announce',
          phaseId: 'night-1',
          at: '2026-01-01T00:15:00.000Z',
          payload: {},
          text: '@#p2使@#p1中毒。',
          statusApply: [
            { playerId: 'p1', statusId: 'poisoned', op: 'add' },
            { playerId: 'p1', statusId: 'dead', op: 'add' },
          ],
        },
        {
          id: 'e-day',
          typeId: 'announce',
          phaseId: 'day-1',
          at: '2026-01-01T00:30:00.000Z',
          payload: {},
          text: '@#p1死亡了，@洗衣妇。',
        },
      ],
    })

    const parchmentDoc = buildExportDocument(poisonedMatch, {
      exportTheme: 'parchment',
      exportWidth: 960,
      exportScale: 3,
      showInlineRoleIcons: false,
      showPlayerStatusTags: false,
      deathMarkerStyle: 'strike-only',
    })

    expect(parchmentDoc.theme).toBe('parchment')
    expect(parchmentDoc.phases[0]?.background).toBe('#ece3d0')
    expect(parchmentDoc.phases[1]?.background).toBe('#f6f1e5')
    const dayRuns = parchmentDoc.phases[1]!.events[0]!.runs
    const deadPlayerRun = dayRuns.find((r) => r.kind === 'player')
    expect(deadPlayerRun).toMatchObject({
      kind: 'player',
      dead: true,
      showShroud: false,
      hideIcon: true,
    })
    expect(deadPlayerRun?.kind === 'player' ? deadPlayerRun.statusTags : undefined).toBeUndefined()
    const roleRun = dayRuns.find((r) => r.kind === 'role')
    expect(roleRun).toMatchObject({ kind: 'role', hideIcon: true })

    // Verify wrapRichRuns respects hideIcon & showShroud:false
    const fakeCtx = {
      font: '',
      measureText: (txt: string) => ({ width: [...txt].length * 16 }),
    } as unknown as CanvasRenderingContext2D
    const wrapped = wrapRichRuns(fakeCtx, dayRuns, 2000)
    expect(wrapped[0]?.pieces.some((p) => p.kind === 'shroud')).toBe(false)
    expect(wrapped[0]?.pieces.some((p) => p.kind === 'icon')).toBe(false)
    expect(
      wrapped[0]?.pieces.some((p) => p.kind === 'text' && p.strikethrough),
    ).toBe(true)

    // deathMarkerStyle === 'none' suppresses dead styling altogether
    const hiddenDeathDoc = buildExportDocument(poisonedMatch, {
      deathMarkerStyle: 'none',
    })
    const dayRunHidden = hiddenDeathDoc.phases[1]!.events[0]!.runs.find(
      (r) => r.kind === 'player',
    )
    expect(dayRunHidden?.kind === 'player' ? dayRunHidden.dead : undefined).toBeUndefined()

    // Wide 960px @ 3x scale remains clamped safely under canvas height/area ceilings
    const capped = computeCanvasScale(960, 12000, 3)
    expect(capped).toBeLessThan(3)
    expect(960 * capped * (12000 * capped)).toBeLessThanOrEqual(22_000_005)
  })
})

describe('script logo parallel CORS/proxy race & pre-warm cache', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    clearExportLogoCacheForTest()
  })

  it('wins via fast direct CORS lane, aborts slower proxy, and serves subsequent calls from LRU cache', async () => {
    let proxyAborted = false
    const seenUrls: string[] = []
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString()
      seenUrls.push(url)
      if (!url.includes('/api/image-proxy')) {
        return Promise.resolve(
          new Response(new Blob(['direct-logo'], { type: 'image/png' }), {
            status: 200,
            headers: { 'content-type': 'image/png' },
          }),
        )
      }
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          proxyAborted = true
          reject(new DOMException('Aborted', 'AbortError'))
        })
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    const blob1 = await fetchCanvasSafeLogoBlob('https://img.example.com/logo.png')
    expect(blob1).not.toBeNull()
    expect(await blob1!.text()).toBe('direct-logo')
    expect(proxyAborted).toBe(true)
    expect(seenUrls).toHaveLength(2)

    // Second call hits LRU cache with zero extra network calls
    const blob2 = await fetchCanvasSafeLogoBlob('https://img.example.com/logo.png')
    expect(blob2).toBe(blob1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('falls back to /api/image-proxy when direct CORS fails and retries once on 504 timeout', async () => {
    let proxyCalls = 0
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (!url.includes('/api/image-proxy')) {
        return Promise.reject(new TypeError('CORS blocked'))
      }
      proxyCalls += 1
      if (proxyCalls === 1) {
        return Promise.resolve(new Response('gateway timeout', { status: 504 }))
      }
      return Promise.resolve(
        new Response(new Blob(['proxy-logo'], { type: 'image/webp' }), {
          status: 200,
          headers: { 'content-type': 'image/webp' },
        }),
      )
    })
    vi.stubGlobal('fetch', fetchMock)

    const blob = await fetchCanvasSafeLogoBlob('https://www.helloimg.com/i/logo.png')
    expect(blob).not.toBeNull()
    expect(await blob!.text()).toBe('proxy-logo')
    expect(proxyCalls).toBe(2)
  })

  it('warmExportLogoCache deduplicates concurrent in-flight logo fetches', async () => {
    let resolveDirect!: (res: Response) => void
    let directCalls = 0
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (!url.includes('/api/image-proxy')) {
        directCalls += 1
        return new Promise<Response>((resolve) => {
          resolveDirect = resolve
        })
      }
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'))
        })
      })
    })
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('window', {
      location: {
        origin: 'https://botc-replay-player.vercel.app',
        href: 'https://botc-replay-player.vercel.app/',
        protocol: 'https:',
      },
    })

    warmExportLogoCache('https://cdn.example.com/script-logo.png')
    expect(directCalls).toBe(1)

    const pending = fetchCanvasSafeLogoBlob('https://cdn.example.com/script-logo.png')
    // Must reuse the exact same in-flight race without triggering another direct call
    expect(directCalls).toBe(1)

    resolveDirect(
      new Response(new Blob(['warmed-logo'], { type: 'image/png' }), {
        status: 200,
        headers: { 'content-type': 'image/png' },
      }),
    )
    const blob = await pending
    expect(blob).not.toBeNull()
    expect(await blob!.text()).toBe('warmed-logo')
  })
})

describe('role icon resilient proxy retry, Cache Storage persistence & background pre-warm', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    clearExportAssetCachesForTest()
  })

  it('retries transient 502/504 responses and persists role icons across in-memory cache clears via Cache Storage', async () => {
    const store = new Map<string, Response>()
    const mockCache = {
      match: vi.fn(async (key: RequestInfo | URL) => {
        const res = store.get(typeof key === 'string' ? key : key.toString())
        return res ? res.clone() : undefined
      }),
      put: vi.fn(async (key: RequestInfo | URL, res: Response) => {
        store.set(typeof key === 'string' ? key : key.toString(), res.clone())
      }),
      delete: vi.fn(async (key: RequestInfo | URL) =>
        store.delete(typeof key === 'string' ? key : key.toString()),
      ),
      keys: vi.fn(async () =>
        [...store.keys()].map((url) => ({ url }) as Request),
      ),
    }
    vi.stubGlobal('caches', {
      open: vi.fn(async () => mockCache),
    })

    let proxyCalls = 0
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.includes('/api/image-proxy')) {
        proxyCalls += 1
        if (proxyCalls === 1) {
          return Promise.resolve(new Response('bad gateway', { status: 502 }))
        }
        return Promise.resolve(
          new Response(new Blob(['washerwoman-png'], { type: 'image/png' }), {
            status: 200,
            headers: { 'content-type': 'image/png' },
          }),
        )
      }
      return Promise.reject(new TypeError('Unexpected direct fetch'))
    })
    vi.stubGlobal('fetch', fetchMock)

    const targetUrl = 'https://oss.gstonegames.com/data_file/clocktower/role_icon/washerwoman.png'
    const first = await fetchCanvasSafeRoleIconBlob(targetUrl, { maxRetries: 2 })
    expect(first).not.toBeNull()
    expect(await first!.text()).toBe('washerwoman-png')
    expect(proxyCalls).toBe(2)

    // Allow fire-and-forget writePersistentAssetBlob microtasks to complete
    await new Promise((r) => setTimeout(r, 20))
    expect(store.size).toBe(1)

    // Clear memory caches (simulates page reload) -> must hit persistent Cache Storage with 0 network calls
    clearExportAssetCachesForTest()
    const restored = await fetchCanvasSafeRoleIconBlob(targetUrl, { maxRetries: 0 })
    expect(restored).not.toBeNull()
    expect(await restored!.text()).toBe('washerwoman-png')
    expect(proxyCalls).toBe(2)
  })

  it('collectMatchExportAssetUrls gathers logo, seated, cognitive-override & log-mentioned roles and warmMatchExportAssets deduplicates concurrent fetches', async () => {
    const match = sampleMatch({
      script: {
        origin: { kind: 'townsquare-json' },
        id: 'tb-warm',
        name: '暗流涌动',
        logoUrl: 'https://oss.gstonegames.com/static/image/team/logo.jpg',
        roles: [
          {
            id: 'washerwoman',
            name: '洗衣妇',
            faction: 'townsfolk',
            imageUrl: 'https://oss.gstonegames.com/data_file/clocktower/role_icon/washerwoman.png',
            source: 'official',
          },
          {
            id: 'drunk',
            name: '酒鬼',
            faction: 'outsider',
            imageUrl: 'https://oss.gstonegames.com/data_file/clocktower/role_icon/drunk.png',
            source: 'official',
          },
          {
            id: 'imp',
            name: '小恶魔',
            faction: 'demon',
            imageUrl: 'https://oss.gstonegames.com/data_file/clocktower/role_icon/imp.png',
            source: 'official',
          },
          {
            id: 'monk',
            name: '僧侣',
            faction: 'townsfolk',
            imageUrl: 'https://oss.gstonegames.com/data_file/clocktower/role_icon/monk.png',
            source: 'official',
          },
        ],
      },
      players: [
        {
          id: 'p1',
          seatIndex: 0,
          name: '阿徒',
          roleId: 'washerwoman',
          cognitiveOverrideRoleId: 'drunk',
        },
        { id: 'p2', seatIndex: 1, name: '小果', roleId: 'imp' },
      ],
      events: [
        {
          id: 'e1',
          typeId: 'custom',
          phaseId: 'night-1',
          at: '2026-01-01T00:10:00.000Z',
          payload: {},
          text: '说书人提醒注意 @僧侣 。',
        },
      ],
    })

    const collected = collectMatchExportAssetUrls(match)
    expect(collected.logoUrl).toBe(
      'https://oss.gstonegames.com/static/image/team/logo.jpg',
    )
    expect(collected.roleIconUrls).toEqual([
      'https://oss.gstonegames.com/data_file/clocktower/role_icon/washerwoman.png',
      'https://oss.gstonegames.com/data_file/clocktower/role_icon/drunk.png',
      'https://oss.gstonegames.com/data_file/clocktower/role_icon/imp.png',
      'https://oss.gstonegames.com/data_file/clocktower/role_icon/monk.png',
    ])

    const seenProxyUrls: string[] = []
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.includes('/api/image-proxy')) {
        seenProxyUrls.push(url)
        return Promise.resolve(
          new Response(new Blob(['warmed'], { type: 'image/png' }), {
            status: 200,
            headers: { 'content-type': 'image/png' },
          }),
        )
      }
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'))
        })
      })
    })
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('window', {
      location: {
        origin: 'https://botc-replay-player.vercel.app',
        href: 'https://botc-replay-player.vercel.app/',
        protocol: 'https:',
      },
      setTimeout: (cb: () => void) => {
        cb()
        return 1
      },
    })

    warmMatchExportAssets(match)
    await new Promise((r) => setTimeout(r, 20))
    expect(seenProxyUrls).toHaveLength(5)

    // Subsequent fetches hit LRU memory cache with zero additional proxy requests
    const iconBlob = await fetchCanvasSafeRoleIconBlob(
      'https://oss.gstonegames.com/data_file/clocktower/role_icon/drunk.png',
    )
    expect(await iconBlob!.text()).toBe('warmed')
    expect(seenProxyUrls).toHaveLength(5)
  })
})

describe('longImageExporter English & word-boundary wrapping support', () => {
  it('localizes script, roles, phases, muted reports, and rich runs for locale en', () => {
    const match = sampleMatch({
      script: {
        origin: { kind: 'official-library', editionId: 'tb' },
        id: 'tb',
        name: '暗流涌动',
        roles: [
          {
            id: 'washerwoman',
            name: '洗衣妇',
            faction: 'townsfolk',
            source: 'official',
          },
          {
            id: 'imp',
            name: '小恶魔',
            faction: 'demon',
            source: 'official',
          },
        ],
      },
      events: [
        {
          id: 'en-e1',
          typeId: 'custom',
          phaseId: 'night-1',
          at: '2026-01-01T00:05:00.000Z',
          text: '@#p1 became poisoned. @#p1 gained the ability to check a player each night.',
          payload: {},
        },
        {
          id: 'en-e2',
          typeId: 'custom',
          phaseId: 'night-1',
          at: '2026-01-01T00:06:00.000Z',
          text: '@#p2 chose @#p1 with @洗衣妇.',
          payload: {},
        },
      ],
    })

    const doc = buildExportDocument(match, undefined, 'en')
    expect(doc.locale).toBe('en')
    expect(doc.scriptName).toBe('Trouble Brewing')
    expect(doc.seats[0]?.role?.name).toBe('Washerwoman')
    expect(doc.seats[1]?.role?.name).toBe('Imp')

    const night = doc.phases.find((p) => p.id === 'night-1')!
    expect(night.zhLabel).toBe('Night 1')
    expect(night.enLabel).toBe('Night 1')

    const e2 = night.events.find((e) => e.id === 'en-e2')!
    expect(e2.plainText).toBe(
      '小果(Imp) chose 阿徒(Washerwoman) with Washerwoman.',
    )
    const p1Run = e2.runs.find(
      (r) => r.kind === 'player' && r.player.id === 'p1',
    )
    expect(p1Run).toMatchObject({
      kind: 'player',
      label: '阿徒(Washerwoman)',
      statusLabels: ['Poisoned'],
      gainedAbilityTags: [{ label: 'Custom ability' }],
    })

    expect(isMutedReportLine('Last night, no one died.')).toBe(true)
    expect(isMutedReportLine('Today’s voters (2): Alice, Bob')).toBe(true)
    const hlRuns = buildEventRichRuns(
      'Storyteller announced Good team wins.',
      { roles: [], players: [] },
      new Map(),
      undefined,
      undefined,
      { locale: 'en' },
    )
    expect(hlRuns.find((r) => runText(r) === 'Storyteller')?.color).toBe(
      EXPORT_PALETTE.fabledGold,
    )
    expect(hlRuns.find((r) => runText(r) === 'Good team')?.color).toBe(
      EXPORT_PALETTE.goodBlue,
    )
  })

  it('wraps English text at word boundaries and glues role icons to player tokens while keeping CJK char-by-char', () => {
    const mockCtx = {
      font: '',
      measureText: (s: string) => ({ width: [...s].length * 10 }),
    } as unknown as CanvasRenderingContext2D

    expect(tokenizeForWrap('Alice(Washerwoman) checked Bob.')).toEqual([
      'Alice(Washerwoman)',
      ' ',
      'checked',
      ' ',
      'Bob.',
    ])

    const enLines = wrapRichRuns(
      mockCtx,
      [
        {
          kind: 'text',
          text: 'Washerwoman learned Alice chose Imp',
          color: EXPORT_PALETTE.bodyText,
        },
      ],
      190,
    )
    const renderedLines = enLines.map((line) =>
      line.pieces
        .map((p) => (p.kind === 'text' ? p.text : ''))
        .join(''),
    )
    expect(renderedLines).toEqual([
      'Washerwoman learned',
      'Alice chose Imp',
    ])

    const gluedLines = wrapRichRuns(
      mockCtx,
      [
        {
          kind: 'text',
          text: 'Tonight ',
          color: EXPORT_PALETTE.bodyText,
        },
        {
          kind: 'player',
          player: { id: 'p1', name: 'Alice', roleId: 'washerwoman', seatIndex: 0 },
          role: {
            id: 'washerwoman',
            name: 'Washerwoman',
            faction: 'townsfolk',
            source: 'official',
          },
          label: 'Alice(Washerwoman)',
          color: EXPORT_PALETTE.goodBlue,
        },
      ],
      260,
    )
    expect(gluedLines).toHaveLength(2)
    expect(gluedLines[1]?.pieces[0]?.kind).toBe('icon')
    expect(
      gluedLines[1]?.pieces
        .map((p) => (p.kind === 'text' ? p.text : ''))
        .join(''),
    ).toBe('Alice(Washerwoman)')

    const zhLines = wrapRichRuns(
      mockCtx,
      [
        {
          kind: 'text',
          text: '阿徒选择了小果并且毒害了她',
          color: EXPORT_PALETTE.bodyText,
        },
      ],
      60,
    )
    expect(zhLines.length).toBe(3)
    expect(
      zhLines.map((l) => l.pieces.map((p) => (p.kind === 'text' ? p.text : '')).join('')),
    ).toEqual(['阿徒选择了小', '果并且毒害了', '她'])
  })

  it('resolves scriptAuthor with per-match custom override priority, includes by-line in plain export, and clears override on script switch', () => {
    const base = sampleMatch({
      script: {
        ...sampleMatch().script,
        author: 'The Pandemonium Institute',
      },
    })
    const docDefault = buildExportDocument(base)
    expect(docDefault.scriptAuthor).toBe('The Pandemonium Institute')
    expect(buildExportLines(base).map((l) => l.text)).toContain(
      'by The Pandemonium Institute',
    )

    const withCustom = setMatchCustomScriptAuthor(base, '  自定义作者  ')
    expect(withCustom.script.author).toBe('The Pandemonium Institute')
    const docCustom = buildExportDocument(withCustom)
    expect(docCustom.scriptAuthor).toBe('自定义作者')
    expect(buildExportLines(withCustom).map((l) => l.text)).toContain(
      'by 自定义作者',
    )

    const cleared = setMatchCustomScriptAuthor(withCustom, '   ')
    expect(buildExportDocument(cleared).scriptAuthor).toBe(
      'The Pandemonium Institute',
    )

    const switched = setScript(withCustom, {
      ...base.script,
      id: 'bmr',
      name: '黯月初升',
      author: 'Official BMR',
    })
    expect(buildExportDocument(switched).scriptAuthor).toBe('Official BMR')

    const hiddenDoc = buildExportDocument(withCustom, {
      ...DEFAULT_LONG_IMAGE_STYLE,
      showScriptAuthor: false,
    })
    expect(hiddenDoc.style.showScriptAuthor).toBe(false)
    expect(hiddenDoc.scriptAuthor).toBe('自定义作者')
  })

  it('switches official edition logoUrl & role icons in export document & asset collection when locale is en', () => {
    const tbMatch = sampleMatch({
      script: officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN'),
      players: [
        { id: 'p1', seatIndex: 0, name: 'Alice', roleId: 'washerwoman' },
        { id: 'p2', seatIndex: 1, name: 'Bob', roleId: 'imp' },
      ],
      events: [],
    })

    const docEn = buildExportDocument(tbMatch, undefined, 'en')
    expect(docEn.scriptName).toBe('Trouble Brewing')
    expect(docEn.logoUrl).toBe(
      'https://cdn.jsdelivr.net/gh/bra1n/townsquare@develop/src/assets/editions/tb.png',
    )
    expect(docEn.seats[0]?.role?.imageUrl).toBe(
      'https://wiki.bloodontheclocktower.com/images/8/85/Icon_washerwoman.png',
    )

    const assetsEn = collectMatchExportAssetUrls(tbMatch, 'en')
    expect(assetsEn.logoUrl).toBe(docEn.logoUrl)
    expect(assetsEn.roleIconUrls).toContain(
      'https://wiki.bloodontheclocktower.com/images/8/85/Icon_washerwoman.png',
    )

    const ngjMatch = sampleMatch({
      script: officialRoleLibrary.buildEditionSnapshot('ngj', 'zh-CN'),
      players: [{ id: 'p1', seatIndex: 0, name: 'Alice', roleId: 'clockmaker' }],
      events: [],
    })
    const ngjDocEn = buildExportDocument(ngjMatch, undefined, 'en')
    expect(ngjDocEn.logoUrl).toMatch(/^data:image\/svg\+xml;base64,/)
    expect(isSameOriginOrData(ngjDocEn.logoUrl!)).toBe(true)
  })

  it('includes localized demonBluffs in export document & asset collection when enabled', () => {
    const tbMatch = sampleMatch({
      script: officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN'),
      players: [
        { id: 'p1', seatIndex: 0, name: '阿徒', roleId: 'washerwoman' },
        { id: 'p2', seatIndex: 1, name: '小果', roleId: 'imp' },
      ],
      meta: { demonBluffRoleIds: ['chef', 'slayer'] },
      events: [],
    })

    const docZh = buildExportDocument(tbMatch, undefined, 'zh-CN')
    expect(docZh.demonBluffs?.map((r) => r.name)).toEqual(['厨师', '猎手'])

    const docEn = buildExportDocument(tbMatch, undefined, 'en')
    expect(docEn.demonBluffs?.map((r) => r.name)).toEqual(['Chef', 'Slayer'])

    const hiddenDoc = buildExportDocument(tbMatch, {
      ...DEFAULT_LONG_IMAGE_STYLE,
      showDemonBluffs: false,
    })
    expect(hiddenDoc.demonBluffs).toBeUndefined()

    const assets = collectMatchExportAssetUrls(tbMatch, 'en')
    expect(assets.roleIconUrls).toContain(
      'https://wiki.bloodontheclocktower.com/images/d/d3/Icon_slayer.png',
    )
  })
})

describe('event image attachment fallback, budget & local data URL decoding', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    clearExportAssetCachesForTest()
  })

  it('falls back to direct CORS with strict-origin-when-cross-origin for myqcloud when proxy returns 502 or HTML 404', async () => {
    const seenDirectReferrerPolicies: Array<ReferrerPolicy | undefined> = []
    let proxyStatus = 502
    let proxyContentType = 'text/plain'
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.includes('/api/image-proxy')) {
        return Promise.resolve(
          new Response(proxyStatus === 404 ? '<html>404</html>' : 'bad gateway', {
            status: proxyStatus,
            headers: { 'content-type': proxyContentType },
          }),
        )
      }
      seenDirectReferrerPolicies.push(init?.referrerPolicy)
      return Promise.resolve(
        new Response(new Blob(['cos-photo'], { type: 'image/png' }), {
          status: 200,
          headers: { 'content-type': 'image/png' },
        }),
      )
    })
    vi.stubGlobal('fetch', fetchMock)

    const cosUrl1 = 'https://botc-media.cos.ap-guangzhou.myqcloud.com/events/e1.png'
    const blob1 = await fetchCanvasSafeRoleIconBlob(cosUrl1, { maxRetries: 0 })
    expect(blob1).not.toBeNull()
    expect(await blob1!.text()).toBe('cos-photo')
    expect(seenDirectReferrerPolicies).toEqual(['strict-origin-when-cross-origin'])

    proxyStatus = 404
    proxyContentType = 'text/html; charset=utf-8'
    const cosUrl2 = 'https://botc-media.cos.ap-guangzhou.myqcloud.com/events/e2.png'
    const blob2 = await fetchCanvasSafeRoleIconBlob(cosUrl2, { maxRetries: 0 })
    expect(blob2).not.toBeNull()
    expect(await blob2!.text()).toBe('cos-photo')
    expect(seenDirectReferrerPolicies).toEqual([
      'strict-origin-when-cross-origin',
      'strict-origin-when-cross-origin',
    ])

    // JSON 400/413/415 from proxy still skip direct CORS fallback
    proxyStatus = 415
    proxyContentType = 'application/json'
    const cosUrl3 = 'https://botc-media.cos.ap-guangzhou.myqcloud.com/events/e3.png'
    const blob3 = await fetchCanvasSafeRoleIconBlob(cosUrl3, { maxRetries: 0 })
    expect(blob3).toBeNull()
    expect(seenDirectReferrerPolicies).toHaveLength(2)
  })

  it('retries non-myqcloud direct CORS with strict-origin-when-cross-origin after 403 on no-referrer', async () => {
    const seenPolicies: Array<ReferrerPolicy | undefined> = []
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.includes('/api/image-proxy')) {
        return Promise.resolve(new Response('forbidden', { status: 403 }))
      }
      seenPolicies.push(init?.referrerPolicy)
      if (init?.referrerPolicy === 'strict-origin-when-cross-origin') {
        return Promise.resolve(
          new Response(new Blob(['ok-img'], { type: 'image/png' }), {
            status: 200,
            headers: { 'content-type': 'image/png' },
          }),
        )
      }
      return Promise.resolve(new Response('forbidden', { status: 403 }))
    })
    vi.stubGlobal('fetch', fetchMock)

    const blob = await fetchCanvasSafeRoleIconBlob('https://img.example.org/pic.png', {
      maxRetries: 0,
    })
    expect(blob).not.toBeNull()
    expect(await blob!.text()).toBe('ok-img')
    expect(seenPolicies).toEqual(['no-referrer', 'strict-origin-when-cross-origin'])
  })

  it('computes preload budget with +4000ms per remote event image and 60000ms cap when event images are present', () => {
    expect(computePreloadBudgetMs(0, 0)).toBe(20000)
    expect(computePreloadBudgetMs(20, 0)).toBe(45000)
    expect(computePreloadBudgetMs(2, 3)).toBe(26400)
    expect(computePreloadBudgetMs(20, 5)).toBe(60000)
  })

  it('includes remote event image URLs in collectMatchExportAssetUrls and warmMatchExportAssets', async () => {
    const remoteEventUrl = 'https://botc-media.cos.ap-guangzhou.myqcloud.com/events/photo-1.png'
    const match = sampleMatch({
      events: [
        {
          id: 'e-att',
          typeId: 'custom',
          phaseId: 'night-1',
          at: '2026-01-01T00:10:00.000Z',
          payload: {},
          text: 'attached',
          images: [
            { id: 'img-local', dataUrl: 'data:image/png;base64,iVBORw0KGgo=', width: 100, height: 100 },
            { id: 'img-remote-1', dataUrl: remoteEventUrl, width: 400, height: 300 },
            { id: 'img-remote-2', dataUrl: remoteEventUrl, width: 400, height: 300 },
          ],
        },
      ],
    })

    const collected = collectMatchExportAssetUrls(match)
    expect(collected.eventImageUrls).toEqual([remoteEventUrl])

    const seenUrls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString()
        seenUrls.push(url)
        return Promise.resolve(
          new Response(new Blob(['img-ok'], { type: 'image/png' }), {
            status: 200,
            headers: { 'content-type': 'image/png' },
          }),
        )
      }),
    )
    vi.stubGlobal('window', {
      location: {
        origin: 'https://botc-replay-player.vercel.app',
        href: 'https://botc-replay-player.vercel.app/',
        protocol: 'https:',
      },
      setTimeout: (cb: () => void) => {
        cb()
        return 1
      },
    })

    warmMatchExportAssets(match)
    await new Promise((r) => setTimeout(r, 20))
    expect(seenUrls.some((u) => u.includes(encodeURIComponent(remoteEventUrl)))).toBe(true)
  })

  it('decodes local data: event images with 8000ms timeout and retries via Blob object URL when direct img.src fails', async () => {
    const createdObjectUrls: string[] = []
    const revokedObjectUrls: string[] = []
    const seenSrcs: string[] = []
    const origSetTimeout = globalThis.setTimeout
    const timeoutDelays: number[] = []

    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((
      cb: (...args: unknown[]) => void,
      ms?: number,
      ...args: unknown[]
    ) => {
      if (typeof ms === 'number') timeoutDelays.push(ms)
      return origSetTimeout(cb, ms, ...args)
    }) as typeof setTimeout)

    class MockImage {
      naturalWidth = 0
      naturalHeight = 0
      crossOrigin = ''
      referrerPolicy = ''
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      private _src = ''
      get src() {
        return this._src
      }
      set src(val: string) {
        this._src = val
        seenSrcs.push(val)
        queueMicrotask(() => {
          if (val.startsWith('blob:mock-event-')) {
            this.naturalWidth = 200
            this.naturalHeight = 150
            this.onload?.()
          } else {
            this.onerror?.()
          }
        })
      }
    }
    vi.stubGlobal('Image', MockImage)
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn((blob: Blob) => {
        expect(blob.size).toBeGreaterThan(0)
        const objUrl = `blob:mock-event-${createdObjectUrls.length + 1}`
        createdObjectUrls.push(objUrl)
        return objUrl
      }),
      revokeObjectURL: vi.fn((u: string) => {
        revokedObjectUrls.push(u)
      }),
    })

    const dataUrl = 'data:image/png;base64,iVBORw0KGgo='
    const match = sampleMatch({
      script: {
        origin: { kind: 'townsquare-json' },
        id: 'local-att',
        name: 'Local Attachment Test',
        roles: [],
      },
      players: [],
      events: [
        {
          id: 'e-local',
          typeId: 'custom',
          phaseId: 'night-1',
          at: '2026-01-01T00:10:00.000Z',
          payload: {},
          text: 'local photo',
          images: [{ id: 'att-1', dataUrl, width: 200, height: 150 }],
        },
      ],
    })
    const doc = buildExportDocument(match)
    const assets = await preloadExportAssetsForTest(doc)
    const loaded = assets.eventImages.get('att-1')
    expect(loaded).not.toBeNull()
    expect(loaded?.naturalWidth).toBe(200)
    expect(seenSrcs).toContain(dataUrl)
    expect(createdObjectUrls).toEqual(['blob:mock-event-1'])
    expect(assets.objectUrls).toContain('blob:mock-event-1')
    expect(revokedObjectUrls).toEqual([])
    expect(timeoutDelays).toContain(8000)
  })

  it('logs safe warning without full dataUrl when an event image fails to load', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    class FailingImage {
      naturalWidth = 0
      naturalHeight = 0
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      set src(_val: string) {
        queueMicrotask(() => this.onerror?.())
      }
    }
    vi.stubGlobal('Image', FailingImage)
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn(() => 'blob:mock-fail'),
      revokeObjectURL: vi.fn(),
    })

    const secretLikeDataUrl = 'data:image/png;base64,iVBORw0KGgo='
    const match = sampleMatch({
      script: {
        origin: { kind: 'townsquare-json' },
        id: 'local-fail',
        name: 'Local Fail Test',
        roles: [],
      },
      players: [],
      events: [
        {
          id: 'e-fail',
          typeId: 'custom',
          phaseId: 'night-1',
          at: '2026-01-01T00:10:00.000Z',
          payload: {},
          text: 'fail photo',
          images: [{ id: 'att-fail', dataUrl: secretLikeDataUrl, width: 100, height: 100 }],
        },
      ],
    })
    const doc = buildExportDocument(match)
    const assets = await preloadExportAssetsForTest(doc)
    expect(assets.eventImages.get('att-fail')).toBeNull()
    expect(warnSpy).toHaveBeenCalledWith('[export] event image failed to load', 'data')
    for (const call of warnSpy.mock.calls) {
      expect(JSON.stringify(call)).not.toContain(secretLikeDataUrl)
    }
  })
})

describe('export @@ bluffs, structured 3-column lists, proxy badges, and 3-state death', () => {
  function makeMockCanvasCtx() {
    return {
      font: '',
      measureText: (text: string) => ({
        width: [...text].reduce(
          (acc, ch) => acc + (/[\u4e00-\u9fff]/.test(ch) ? 15 : 8.5),
          0,
        ),
      }),
    } as unknown as CanvasRenderingContext2D
  }

  it('renders @@roleId demon bluffs as icon + localized role runs with zero raw @@', () => {
    const match = sampleMatch({
      script: {
        origin: { kind: 'townsquare-json' },
        id: 'tb-bluff',
        name: '暗流涌动',
        roles: [
          { id: 'washerwoman', name: '洗衣妇', faction: 'townsfolk', source: 'official' },
          { id: 'chef', name: '厨师', faction: 'townsfolk', source: 'official' },
          { id: 'butler', name: '管家', faction: 'outsider', source: 'official' },
          { id: '自制角色', name: '自制角色', faction: 'townsfolk', source: 'user' },
        ],
      },
      events: [
        {
          id: 'e-bluffs',
          typeId: 'announce',
          phaseId: 'setup',
          at: '2026-01-01T00:01:00.000Z',
          payload: {},
          text: '恶魔伪装：@@washerwoman、@@chef、@@butler、@@自制角色。',
        },
      ],
    })
    const doc = buildExportDocument(match)
    const ev = doc.phases[0]!.events[0]!
    expect(ev.plainText).toBe('恶魔伪装：洗衣妇、厨师、管家、自制角色。')
    expect(ev.plainText).not.toContain('@@')
    const roleRuns = ev.runs.filter((r) => r.kind === 'role')
    expect(roleRuns.map((r) => r.label)).toEqual(['洗衣妇', '厨师', '管家', '自制角色'])
    expect(ev.runs.some((r) => r.kind === 'text' && r.text.includes('@@'))).toBe(false)
  })

  it('builds structuredList for Kazali/Juggler/Alsaahir/Fabled and aligns columns cleanly on Canvas 2D', () => {
    const roles = [
      { id: 'kazali', name: '卡扎力', faction: 'demon' as const, source: 'official' as const },
      { id: 'baron', name: '男爵', faction: 'minion' as const, source: 'official' as const },
      { id: 'spy', name: '间谍', faction: 'minion' as const, source: 'official' as const },
      { id: 'poisoner', name: '投毒者', faction: 'minion' as const, source: 'official' as const },
      { id: 'juggler', name: '杂耍艺人', faction: 'townsfolk' as const, source: 'official' as const },
      { id: 'washerwoman', name: '洗衣妇', faction: 'townsfolk' as const, source: 'official' as const },
      { id: 'empath', name: '共情者', faction: 'townsfolk' as const, source: 'official' as const },
      { id: 'drunk', name: '酒鬼', faction: 'outsider' as const, source: 'official' as const },
      { id: 'chef', name: '厨师', faction: 'townsfolk' as const, source: 'official' as const },
    ]
    const players = [
      { id: 'p1', seatIndex: 0, name: '一', roleId: 'kazali' },
      { id: 'p2', seatIndex: 1, name: '名字特别长的玩家二', roleId: 'washerwoman' },
      { id: 'p3', seatIndex: 2, name: '三', roleId: 'empath' },
      { id: 'p4', seatIndex: 3, name: '四', roleId: 'drunk' },
      { id: 'p5', seatIndex: 4, name: '五', roleId: 'juggler' },
    ]
    const match = sampleMatch({
      script: { origin: { kind: 'townsquare-json' }, id: 'exp', name: '测试', roles },
      players,
      events: [
        {
          id: 'e-kazali',
          typeId: 'custom',
          phaseId: 'night-1',
          at: '2026-01-01T00:10:00.000Z',
          payload: {},
          text: '@#p1首夜指派爪牙，@#p2现在是邪恶阵营的@男爵，@#p3现在是邪恶阵营的@间谍，@#p4现在是邪恶阵营的@投毒者。',
        },
        {
          id: 'e-juggler',
          typeId: 'custom',
          phaseId: 'day-1',
          at: '2026-01-01T00:20:00.000Z',
          payload: {},
          text: '@#p5公开杂耍猜测：\n@#p2是@洗衣妇\n@#p3是@共情者\n@#p4是@酒鬼\n@#p1是@厨师',
        },
        {
          id: 'e-prose',
          typeId: 'custom',
          phaseId: 'day-1',
          at: '2026-01-01T00:30:00.000Z',
          payload: {},
          text: '@#p1选择了@#p2，@#p2死亡了。',
        },
      ],
    })
    const doc = buildExportDocument(match)
    const nightPhase = doc.phases.find((p) => p.id === 'night-1')!
    const dayPhase = doc.phases.find((p) => p.id === 'day-1')!
    const kazaliEv = nightPhase.events[0]!
    expect(kazaliEv.structuredList?.kind).toBe('role-change')
    expect(kazaliEv.structuredList?.rows).toHaveLength(3)
    expect(kazaliEv.structuredList?.headerRuns?.length).toBeGreaterThan(0)

    const jugglerEv = dayPhase.events[0]!
    expect(jugglerEv.structuredList?.kind).toBe('guess-pair')
    expect(jugglerEv.structuredList?.rows).toHaveLength(4)

    const proseEv = dayPhase.events[1]!
    expect(proseEv.structuredList).toBeUndefined()

    const mockCtx = makeMockCanvasCtx()
    const measured = measureStructuredList(mockCtx, kazaliEv.structuredList!, 640)
    expect(measured.rows).toHaveLength(3)
    expect(measured.connX).toBeGreaterThan(measured.leftX)
    expect(measured.rightX).toBeGreaterThan(measured.connX)
    expect(measured.rightColWidth).toBeGreaterThanOrEqual(120)
    expect(measured.totalHeight).toBeGreaterThan(measured.rowsHeight)
  })

  it('emits proxy/claim badge runs and 3-state death shrouds (dead / fake-dead / living-corpse)', () => {
    const roles = [
      { id: 'washerwoman', name: '洗衣妇', faction: 'townsfolk' as const, source: 'official' as const },
      { id: 'zombuul', name: '僵怖', faction: 'demon' as const, source: 'official' as const },
      { id: 'imp', name: '小恶魔', faction: 'demon' as const, source: 'official' as const },
    ]
    const players = [
      { id: 'p1', seatIndex: 0, name: '真死甲', roleId: 'washerwoman' },
      { id: 'p2', seatIndex: 1, name: '假死乙', roleId: 'zombuul' },
      { id: 'p3', seatIndex: 2, name: '活尸丙', roleId: 'imp' },
    ]
    const statuses = new Map<string, any>([
      ['p1', { dead: true, conditions: [], customStatuses: [], hasManualOverride: false }],
      ['p2', { dead: false, fakeDead: true, conditions: [], customStatuses: [], hasManualOverride: false }],
      ['p3', { dead: false, livingCorpse: true, conditions: [], customStatuses: [], hasManualOverride: false }],
    ])

    const runs = buildEventRichRuns(
      '@#p1【代报】@#p2 与 @#p3【声称】得知了：1。',
      { roles, players },
      new Map(),
      statuses,
    )
    const proxyBadge = runs.find((r) => r.kind === 'text' && r.badgeKind === 'proxy')
    const claimBadge = runs.find((r) => r.kind === 'text' && r.badgeKind === 'claim')
    expect(proxyBadge).toMatchObject({ kind: 'text', text: '【代报】', badgeKind: 'proxy' })
    expect(claimBadge).toMatchObject({ kind: 'text', text: '【声称】', badgeKind: 'claim' })

    const p1Run = runs.find((r) => r.kind === 'player' && r.player.id === 'p1')
    const p2Run = runs.find((r) => r.kind === 'player' && r.player.id === 'p2')
    const p3Run = runs.find((r) => r.kind === 'player' && r.player.id === 'p3')
    expect(p1Run).toMatchObject({ dead: true, deathState: 'dead' })
    expect(p2Run).toMatchObject({ deathState: 'fake-dead', statusLabels: ['假死'] })
    expect(p2Run && p2Run.kind === 'player' ? p2Run.dead : undefined).toBeUndefined()
    expect(p3Run).toMatchObject({ deathState: 'living-corpse', statusLabels: ['活尸'] })
    expect(p3Run && p3Run.kind === 'player' ? p3Run.dead : undefined).toBeUndefined()

    const mockCtx = makeMockCanvasCtx()
    const lines = wrapRichRuns(mockCtx, runs, 900)
    const allPieces = lines.flatMap((l) => l.pieces)
    const shrouds = allPieces.filter((p) => p.kind === 'shroud')
    expect(shrouds.map((s) => s.variant)).toEqual(['dead', 'fake-dead', 'living-corpse'])
    expect(
      allPieces.some(
        (p) => p.kind === 'text' && p.text.includes('真死甲') && p.strikethrough === true,
      ),
    ).toBe(true)
    expect(
      allPieces.some(
        (p) => p.kind === 'text' && p.text.includes('假死乙') && p.strikethrough === true,
      ),
    ).toBe(false)
    expect(
      allPieces.some(
        (p) => p.kind === 'text' && p.text.includes('活尸丙') && p.strikethrough === true,
      ),
    ).toBe(false)
    expect(
      allPieces.some((p) => p.kind === 'text' && p.badgeKind === 'proxy'),
    ).toBe(true)
  })

  it('resolves non-script official Fabled @@id tokens in export runs and plainText without raw @@', () => {
    const match = sampleMatch({
      events: [
        {
          id: 'e-fabled-manual',
          typeId: 'announce',
          phaseId: 'setup',
          at: '2026-01-01T00:05:00.000Z',
          payload: {},
          text: '@@ferryman：在最后一天，所有死亡玩家重获投票标记。\n@@djinn：使用灯神的相克规则。',
        },
      ],
    })
    const docZh = buildExportDocument(match, undefined, 'zh-CN')
    const evZh = docZh.phases[0]!.events[0]!
    expect(evZh.plainText).not.toContain('@@')
    expect(evZh.plainText).toContain('摆渡人')
    expect(evZh.plainText).toContain('灯神')
    expect(evZh.structuredList?.kind).toBe('ability-list')
    expect(evZh.structuredList?.rows).toHaveLength(2)
    expect(evZh.structuredList?.rows[0]!.leftRuns[0]).toMatchObject({
      kind: 'role',
      label: '摆渡人',
    })

    const docEn = buildExportDocument(match, undefined, 'en')
    const evEn = docEn.phases[0]!.events[0]!
    expect(evEn.plainText).not.toContain('@@')
    expect(evEn.plainText).toContain('Ferryman')
    expect(evEn.structuredList?.rows[0]!.leftRuns[0]).toMatchObject({
      kind: 'role',
      label: 'Ferryman',
    })
  })

  it('keeps dead, living-corpse, and alive mixed rows pixel-aligned with unified leftColWidth and connX (and aligns sibling lists in same phase)', () => {
    const roles = [
      { id: 'kazali', name: '卡扎力', faction: 'demon' as const, source: 'official' as const },
      { id: 'lordoftyphon', name: '堤丰之首', faction: 'demon' as const, source: 'official' as const },
      { id: 'poisoner', name: '投毒者', faction: 'minion' as const, source: 'official' as const },
      { id: 'empath', name: '共情者', faction: 'townsfolk' as const, source: 'official' as const },
      { id: 'washerwoman', name: '洗衣妇', faction: 'townsfolk' as const, source: 'official' as const },
      { id: 'baron', name: '男爵', faction: 'minion' as const, source: 'official' as const },
      { id: 'spy', name: '间谍', faction: 'minion' as const, source: 'official' as const },
      { id: 'scarletwoman', name: '红唇女郎', faction: 'minion' as const, source: 'official' as const },
    ]
    const players = [
      { id: 'p1', seatIndex: 0, name: '1号玩家', roleId: 'kazali' },
      { id: 'p4', seatIndex: 3, name: '4号玩家', roleId: 'lordoftyphon' },
      { id: 'p5', seatIndex: 4, name: '5号玩家', roleId: 'poisoner' },
      { id: 'p7', seatIndex: 6, name: '7号玩家', roleId: 'empath' },
      { id: 'p8', seatIndex: 7, name: '8号玩家', roleId: 'washerwoman' },
    ]
    const statuses = new Map<string, any>([
      ['p5', { dead: false, conditions: [], customStatuses: [], hasManualOverride: false }],
      ['p7', { dead: false, livingCorpse: true, conditions: [], customStatuses: [], hasManualOverride: false }],
      ['p8', { dead: true, conditions: [], customStatuses: [], hasManualOverride: false }],
    ])

    const kazaliStructured = {
      kind: 'role-change' as const,
      headerRuns: buildEventRichRuns('@#p1 选择将', { roles, players }, new Map(), statuses),
      rows: [
        {
          leftRuns: buildEventRichRuns('@#p5', { roles, players }, new Map(), statuses),
          connectorRuns: buildEventRichRuns('变为', { roles, players }),
          rightRuns: buildEventRichRuns('@@poisoner', { roles, players }),
        },
        {
          leftRuns: buildEventRichRuns('@#p7', { roles, players }, new Map(), statuses),
          connectorRuns: buildEventRichRuns('变为', { roles, players }),
          rightRuns: buildEventRichRuns('@@baron', { roles, players }),
        },
        {
          leftRuns: buildEventRichRuns('@#p8', { roles, players }, new Map(), statuses),
          connectorRuns: buildEventRichRuns('变为', { roles, players }),
          rightRuns: buildEventRichRuns('@@spy', { roles, players }),
        },
      ],
    }

    const typhonStructured = {
      kind: 'role-change' as const,
      headerRuns: buildEventRichRuns('@#p4 将相邻玩家变为爪牙：', { roles, players }, new Map(), statuses),
      rows: [
        {
          leftRuns: buildEventRichRuns('@#p7', { roles, players }, new Map(), statuses),
          connectorRuns: buildEventRichRuns('变为', { roles, players }),
          rightRuns: buildEventRichRuns('@@scarletwoman', { roles, players }),
        },
        {
          leftRuns: buildEventRichRuns('@#p8', { roles, players }, new Map(), statuses),
          connectorRuns: buildEventRichRuns('变为', { roles, players }),
          rightRuns: buildEventRichRuns('@@baron', { roles, players }),
        },
      ],
    }

    const mockCtx = makeMockCanvasCtx()
    const measuredKazali = measureStructuredList(mockCtx, kazaliStructured, 640)
    // Every mixed row (alive / living-corpse / dead) stays single-line in leftColWidth without overflow
    expect(measuredKazali.rows.every((r) => r.leftLines.length === 1)).toBe(true)
    const maxActualLeftW = Math.max(
      ...measuredKazali.rows.map((r) =>
        r.leftLines[0]!.pieces.reduce((sum, p) => sum + p.width, 0),
      ),
    )
    expect(measuredKazali.leftColWidth).toBeGreaterThanOrEqual(Math.ceil(maxActualLeftW))
    expect(measuredKazali.connX).toBe(measuredKazali.leftX + measuredKazali.leftColWidth + 12)
    expect(measuredKazali.rightX).toBe(
      measuredKazali.connX + measuredKazali.connColWidth + 12,
    )

    // When sharing phase-level column widths, Kazali and Typhon share identical connX & rightX
    const sharedMin = {
      minLeftColWidth: measuredKazali.leftColWidth,
      minConnColWidth: measuredKazali.connColWidth,
    }
    const measuredTyphon = measureStructuredList(mockCtx, typhonStructured, 640, undefined, undefined, sharedMin)
    expect(measuredTyphon.connX).toBe(measuredKazali.connX)
    expect(measuredTyphon.rightX).toBe(measuredKazali.rightX)
  })
})

