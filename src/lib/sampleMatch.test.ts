import { describe, expect, it } from 'vitest'
import { officialRoleLibrary } from '@/adapters/script'
import { readMatchDemonBluffs, resolveMatchOutcome } from '@/domain'
import { deriveLivePlayerStatuses } from './playerStatusSync'
import { derivePlayerTimeline } from './playerTimeline'
import { buildReplayTimeline, buildReplayVideoSchedule } from './replayPlayback'
import {
  buildSampleMatch,
  findExistingSampleMatch,
  isSampleMatch,
} from './sampleMatch'

describe('sampleMatch onboarding demo builder', () => {
  it('builds a valid 8-player Trouble Brewing demo match in zh-CN and en', () => {
    for (const locale of ['zh-CN', 'en'] as const) {
      const script = officialRoleLibrary.buildEditionSnapshot('tb', locale)
      const match = buildSampleMatch({
        script,
        locale,
        id: `sample-${locale}`,
        now: '2026-12-18T00:30:00.000Z',
      })

      expect(isSampleMatch(match)).toBe(true)
      expect(match.players).toHaveLength(8)
      expect(match.players[1]?.roleId).toBe('fortuneteller')
      expect(match.players[1]?.cognitiveOverrideRoleId).toBe('drunk')
      expect(readMatchDemonBluffs(match)).toEqual(['chef', 'empath', 'saint'])
      expect(match.phases).toHaveLength(5)
      expect(match.events).toHaveLength(12)
      expect(resolveMatchOutcome(match)?.winner).toBe('good')

      const timeline = derivePlayerTimeline(match)
      expect(timeline.latestPlayers).toHaveLength(8)

      const live = deriveLivePlayerStatuses(match)
      expect(live.byPlayerId.get('p1')?.dead).toBe(true)
      expect(live.byPlayerId.get('p2')?.dead).toBe(true)
      expect(live.byPlayerId.get('p8')?.dead).toBe(true)
      expect(live.byPlayerId.get('p3')?.conditions).toContain('poisoned')
      expect(live.byPlayerId.get('p1')?.conditions).not.toContain('poisoned')

      const replayTimeline = buildReplayTimeline(match, { locale })
      const schedule = buildReplayVideoSchedule(replayTimeline, {
        aspectRatio: '16:9',
        speed: 1,
        perspective: 'omniscient',
        locale,
      })
      expect(schedule.segments.length).toBeGreaterThanOrEqual(12)
      expect(schedule.totalDurationMs).toBeGreaterThan(0)
    }
  })

  it('detects and reuses an existing sample match without duplicating', () => {
    const script = officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN')
    const sample = buildSampleMatch({ script, locale: 'zh-CN', id: 'demo-1' })
    const normal = { ...sample, id: 'real-1', meta: undefined }

    expect(isSampleMatch(normal)).toBe(false)
    expect(findExistingSampleMatch([normal])).toBeUndefined()
    expect(findExistingSampleMatch([normal, sample])?.id).toBe('demo-1')
  })
})
