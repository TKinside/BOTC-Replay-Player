import { describe, expect, it } from 'vitest'
import type { ScriptSnapshot } from '@/domain'
import {
  filterQuickReviewIds,
  getQuickReviewScopeCounts,
  resolveNextReviewId,
  type QuickReviewCandidate,
} from './importQuickReview'
import { buildMatchFromImportDraft, parseRawReplayForScript } from './replayImportParser'

const TEST_SCRIPT: ScriptSnapshot = {
  origin: { kind: 'official-library', editionId: 'tb' },
  id: 'tb',
  name: '暗流涌动',
  roles: [
    { id: 'imp', name: '小恶魔', faction: 'demon', source: 'official' },
    { id: 'washerwoman', name: '洗衣妇', faction: 'townsfolk', source: 'official' },
  ],
}

const SAMPLE_ITEMS: QuickReviewCandidate[] = [
  { id: 'a', status: 'ready', hasDraft: true, warningCount: 0 },
  { id: 'b', status: 'ready', hasDraft: true, warningCount: 2 },
  { id: 'c', status: 'saved', hasDraft: true, warningCount: 0, dirty: false },
  { id: 'd', status: 'saved', hasDraft: true, warningCount: 1, dirty: true },
  { id: 'e', status: 'error', hasDraft: false, warningCount: 0 },
  { id: 'f', status: 'pending', hasDraft: false, warningCount: 0 },
]

describe('importQuickReview', () => {
  it('computes scope counts and includes dirty saved items in unsaved', () => {
    expect(getQuickReviewScopeCounts(SAMPLE_ITEMS)).toEqual({
      unsaved: 3,
      warnings: 2,
      all: 4,
    })
    expect(filterQuickReviewIds(SAMPLE_ITEMS, 'unsaved')).toEqual(['a', 'b', 'd'])
    expect(filterQuickReviewIds(SAMPLE_ITEMS, 'warnings')).toEqual(['b', 'd'])
    expect(filterQuickReviewIds(SAMPLE_ITEMS, 'all')).toEqual(['a', 'b', 'c', 'd'])
  })

  it('resolves next active id when leaving or staying in scope', () => {
    expect(resolveNextReviewId(['a', 'b', 'c'], 'a', true)).toBe('b')
    expect(resolveNextReviewId(['a', 'b', 'c'], 'b', true)).toBe('c')
    expect(resolveNextReviewId(['a', 'b', 'c'], 'c', true)).toBe('b')
    expect(resolveNextReviewId(['a'], 'a', true)).toBeNull()

    expect(resolveNextReviewId(['a', 'b', 'c'], 'a', false)).toBe('b')
    expect(resolveNextReviewId(['a', 'b', 'c'], 'c', false)).toBeNull()
  })

  it('preserves original matchId for in-place overwrite of saved matches', () => {
    const draft = parseRawReplayForScript(
      {
        title: '微调前标题',
        players: [{ seat: 1, name: '甲', role: '洗衣妇' }],
        phases: [],
      },
      TEST_SCRIPT,
    )
    const first = buildMatchFromImportDraft(draft, TEST_SCRIPT, {
      matchId: 'match-fixed-123',
      nowIso: '2026-12-22T12:00:00.000Z',
    })
    const updated = buildMatchFromImportDraft(
      { ...draft, title: '微调后标题' },
      TEST_SCRIPT,
      { matchId: first.id, nowIso: '2026-12-22T12:05:00.000Z' },
    )
    expect(updated.id).toBe('match-fixed-123')
    expect(updated.title).toBe('微调后标题')
  })
})
