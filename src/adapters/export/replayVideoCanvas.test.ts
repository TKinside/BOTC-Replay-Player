import { describe, expect, it } from 'vitest'
import type { Match, RoleDef } from '@/domain'
import { buildReplayTimeline, buildReplayVideoSchedule } from '@/lib/replayPlayback'
import {
  buildReplayVideoFilename,
  computeArcCometProgress,
  computeBezierArcSubpath,
  computeReplaySeatReveal,
  formatReplayEventPlainText,
  getReplayVideoMetrics,
  renderReplayVideoFrame,
  REPLAY_VELLUM_PALETTE,
  wrapCanvasTextLines,
} from './replayVideoCanvas'

const TEST_ROLES: RoleDef[] = [
  { id: 'imp', name: '小恶魔', faction: 'demon', source: 'official' },
  { id: 'poisoner', name: '投毒者', faction: 'minion', source: 'official' },
  { id: 'washerwoman', name: '洗衣妇', faction: 'townsfolk', source: 'official' },
]

const SAMPLE_MATCH: Match = {
  schemaVersion: 1,
  id: 'm-canvas-1',
  createdAt: '2026-12-15T10:00:00.000Z',
  updatedAt: '2026-12-15T10:05:00.000Z',
  title: '暗流涌动·夜谈',
  script: {
    origin: { kind: 'official-library', editionId: 'tb' },
    id: 'tb',
    name: '暗流涌动',
    roles: TEST_ROLES,
  },
  settings: {
    showPrepPhase: true,
    showSeatNumbers: true,
    allowAliases: false,
  },
  players: [
    { id: 'p1', seatIndex: 0, name: '阿明', roleId: 'washerwoman' },
    { id: 'p2', seatIndex: 1, name: '小红', roleId: 'poisoner' },
  ],
  phases: [{ id: 'ph-n1', kind: 'night', index: 1 }],
  events: [
    {
      id: 'e1',
      typeId: 'poison',
      phaseId: 'ph-n1',
      at: '2026-12-15T10:01:00.000Z',
      actorPlayerIds: ['p2'],
      targetPlayerIds: ['p1'],
      payload: {},
      text: '@#p2 对 @#p1 下毒。',
    },
  ],
  perspective: 'storyteller-omniscient',
}

describe('replayVideoCanvas pure helpers', () => {
  it('provides even H.264-compatible dimensions for both 16:9 and 9:16 metrics', () => {
    const landscape = getReplayVideoMetrics('16:9')
    expect(landscape.width).toBe(1280)
    expect(landscape.height).toBe(720)
    expect(landscape.width % 2).toBe(0)
    expect(landscape.height % 2).toBe(0)

    const portrait = getReplayVideoMetrics('9:16')
    expect(portrait.width).toBe(720)
    expect(portrait.height).toBe(1280)
    expect(portrait.width % 2).toBe(0)
    expect(portrait.height % 2).toBe(0)
  })

  it('uses concrete hex/rgba palette values with zero CSS var()', () => {
    const serialized = JSON.stringify(REPLAY_VELLUM_PALETTE)
    expect(serialized).not.toContain('var(')
  })

  it('interpolates quadratic Bezier subpaths cleanly at 0, 0.5, and 1', () => {
    const p0 = { x: 0, y: 0 }
    const p1 = { x: 50, y: 100 }
    const p2 = { x: 100, y: 0 }

    const start = computeBezierArcSubpath(p0, p1, p2, 0)
    expect(start.end).toEqual(p0)

    const mid = computeBezierArcSubpath(p0, p1, p2, 0.5)
    expect(mid.end.x).toBeCloseTo(50, 5)
    expect(mid.end.y).toBeCloseTo(50, 5)
    expect(Math.hypot(mid.tangentX, mid.tangentY)).toBeCloseTo(1, 5)

    const end = computeBezierArcSubpath(p0, p1, p2, 1)
    expect(end.end).toEqual(p2)
  })

  it('formats event subtitles differently for omniscient vs blind perspective', () => {
    const tl = buildReplayTimeline(SAMPLE_MATCH, { locale: 'zh-CN' })
    const frame = tl.frames[1]!
    const ev = frame.event!

    const omni = formatReplayEventPlainText(
      ev,
      frame.playersBefore,
      SAMPLE_MATCH.script.roles,
      'omniscient',
      'zh-CN',
    )
    expect(omni).toContain('小红(投毒者)')
    expect(omni).toContain('阿明(洗衣妇)')

    const blind = formatReplayEventPlainText(
      ev,
      frame.playersBefore,
      SAMPLE_MATCH.script.roles,
      'blind',
      'zh-CN',
    )
    expect(blind).toBe('小红 对 阿明 下毒。')
    expect(blind).not.toContain('投毒者')
    expect(blind).not.toContain('洗衣妇')
  })

  it('wraps text lines cleanly and truncates with ellipsis at maxLines', () => {
    const lines = wrapCanvasTextLines(
      '第一夜投毒者选择了一号玩家并且改变了局势走向还需要继续换行测试截断',
      100,
      (s) => s.length * 10,
      2,
    )
    expect(lines).toHaveLength(2)
    expect(lines[0]!.length).toBeLessThanOrEqual(10)
    expect(lines[1]!.endsWith('…')).toBe(true)
  })

  it('builds sanitized export filenames for mp4 and webm', () => {
    expect(
      buildReplayVideoFilename(
        SAMPLE_MATCH,
        { aspectRatio: '16:9', perspective: 'omniscient', locale: 'zh-CN' },
        'mp4',
      ),
    ).toBe('暗流涌动·夜谈-回放-16x9.mp4')

    expect(
      buildReplayVideoFilename(
        SAMPLE_MATCH,
        { aspectRatio: '9:16', perspective: 'blind', locale: 'en' },
        'webm',
      ),
    ).toBe('暗流涌动·夜谈-replay-9x16-blind.webm')
  })

  it('computes proportional clockwise seat reveal and calm cubic arc comet across 1x and 4x speeds', () => {
    // Seat 0 reveals earlier than Seat 5 during 850ms 1x opening
    const s0Early = computeReplaySeatReveal(0, 6, 220, 850)
    const s5Early = computeReplaySeatReveal(5, 6, 220, 850)
    expect(s0Early.opacity).toBeGreaterThan(0.3)
    expect(s5Early.opacity).toBe(0)

    // Scales cleanly down to 280ms 4x opening and finishes before end
    const s5FastDone = computeReplaySeatReveal(5, 6, 280, 280)
    expect(s5FastDone).toEqual({ opacity: 1, scale: 1 })

    // 1x step (900ms): smooth cubic draw -> ease-in-out comet -> arrival ripple
    const cometStart = computeArcCometProgress(100, 900)
    expect(cometStart.drawProgress).toBeGreaterThan(0.5)
    expect(cometStart.cometOpacity).toBe(0)

    const cometMid = computeArcCometProgress(450, 900)
    expect(cometMid.drawProgress).toBe(1)
    expect(cometMid.cometProgress).toBeCloseTo(0.5, 4)
    expect(cometMid.cometOpacity).toBe(1)

    const cometArrive = computeArcCometProgress(720, 900)
    expect(cometArrive.targetRingPulse).toBeGreaterThan(0)

    // 4x step (240ms): still completes comet & arrival pulse cleanly without truncation
    const fastMid = computeArcCometProgress(120, 240)
    expect(fastMid.drawProgress).toBe(1)
    expect(fastMid.cometOpacity).toBe(1)
    const fastArrive = computeArcCometProgress(192, 240)
    expect(fastArrive.targetRingPulse).toBeGreaterThan(0)
  })

  it('renders opening, seat-anchored step, and ending frames with in-table bubble without var()', () => {
    const filledColors: string[] = []
    const strokedColors: string[] = []
    const noop = () => {}
    const mockCtx = {
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      globalAlpha: 1,
      font: '',
      textAlign: 'left',
      textBaseline: 'top',
      save: noop,
      restore: noop,
      beginPath: noop,
      closePath: noop,
      moveTo: noop,
      lineTo: noop,
      arc: noop,
      arcTo: noop,
      rect: noop,
      clip: noop,
      quadraticCurveTo: noop,
      setLineDash: noop,
      translate: noop,
      rotate: noop,
      scale: noop,
      drawImage: noop,
      fillRect: () => {
        filledColors.push(String(mockCtx.fillStyle))
      },
      fill: () => {
        filledColors.push(String(mockCtx.fillStyle))
      },
      stroke: () => {
        strokedColors.push(String(mockCtx.strokeStyle))
      },
      fillText: noop,
      measureText: (s: string) => ({ width: s.length * 8 }),
    } as unknown as CanvasRenderingContext2D

    const tl = buildReplayTimeline(SAMPLE_MATCH, { locale: 'zh-CN' })
    const config = {
      aspectRatio: '16:9' as const,
      perspective: 'omniscient' as const,
      speed: 1 as const,
      locale: 'zh-CN' as const,
    }
    const schedule = buildReplayVideoSchedule(tl, config)
    const assets = {
      roleDiscBg: null,
      overrideDiscBg: null,
      logoImg: null,
      roleIcons: new Map(),
    }

    const openCur = renderReplayVideoFrame(mockCtx, {
      match: SAMPLE_MATCH,
      timeline: tl,
      schedule,
      timeMs: 400,
      config,
      assets,
    })
    expect(openCur.segment.kind).toBe('opening')

    const stepCur = renderReplayVideoFrame(mockCtx, {
      match: SAMPLE_MATCH,
      timeline: tl,
      schedule,
      timeMs: 2200,
      config,
      assets,
    })
    expect(stepCur.segment.kind).toBe('step')

    const endCur = renderReplayVideoFrame(mockCtx, {
      match: SAMPLE_MATCH,
      timeline: tl,
      schedule,
      timeMs: schedule.totalDurationMs - 100,
      config,
      assets,
    })
    expect(endCur.segment.kind).toBe('ending')

    for (const c of [...filledColors, ...strokedColors]) {
      expect(c).not.toContain('var(')
    }
  })
})
