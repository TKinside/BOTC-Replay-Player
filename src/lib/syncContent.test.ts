import { describe, expect, it } from 'vitest'
import type { Match, SavedCustomScript } from '@/domain'
import {
  computeTrashRemainingDays,
  planInitialCloudMerge,
  shouldPromptInitialMerge,
} from './syncContent'

function makeMatch(id: string, updatedAt: string, isSample = false): Match {
  return {
    schemaVersion: 1,
    id,
    createdAt: '2026-12-20T00:00:00.000Z',
    updatedAt,
    title: id,
    script: {
      origin: { kind: 'official-library', editionId: 'tb' },
      id: 'tb',
      name: '暗流涌动',
      roles: [],
    },
    settings: { showPrepPhase: true, showSeatNumbers: true, allowAliases: false },
    players: [],
    phases: [],
    events: [],
    perspective: 'storyteller-omniscient',
    ...(isSample ? { meta: { isSampleMatch: true } } : {}),
  }
}

function makeScript(id: string, updatedAt: string): SavedCustomScript {
  return {
    id,
    name: id,
    createdAt: '2026-12-20T00:00:00.000Z',
    updatedAt,
    snapshot: {
      origin: { kind: 'townsquare-json' },
      id,
      name: id,
      roles: [],
    },
  }
}

describe('syncContent helpers', () => {
  it('ignores sample match when determining initial merge prompt mode', () => {
    const sample = makeMatch('sample', '2026-12-20T00:00:00.000Z', true)
    expect(shouldPromptInitialMerge([sample], [], [], [])).toBe('empty-both')
    expect(
      shouldPromptInitialMerge(
        [sample],
        [],
        [
          {
            clientId: 'c1',
            version: 1,
            serverUpdatedAt: '2026-12-20T00:00:00.000Z',
            deletedAt: null,
            match: makeMatch('c1', '2026-12-20T00:00:00.000Z'),
          },
        ],
        [],
      ),
    ).toBe('pull-cloud-only')
    expect(
      shouldPromptInitialMerge([makeMatch('l1', '2026-12-20T00:00:00.000Z')], [], [], []),
    ).toBe('prompt-upload-local')
    expect(
      shouldPromptInitialMerge(
        [makeMatch('l1', '2026-12-20T00:00:00.000Z')],
        [],
        [
          {
            clientId: 'c1',
            version: 1,
            serverUpdatedAt: '2026-12-20T00:00:00.000Z',
            deletedAt: null,
            match: makeMatch('c1', '2026-12-20T00:00:00.000Z'),
          },
        ],
        [],
      ),
    ).toBe('prompt-merge-both')
  })

  it('computes smart-merge, cloud-wins, and local-wins plans correctly', () => {
    const localNewer = makeMatch('overlap-local', '2026-12-21T02:00:00.000Z')
    const cloudOlder = makeMatch('overlap-local', '2026-12-21T01:00:00.000Z')
    const localOlder = makeMatch('overlap-cloud', '2026-12-21T01:00:00.000Z')
    const cloudNewer = makeMatch('overlap-cloud', '2026-12-21T03:00:00.000Z')
    const localOnly = makeMatch('local-only', '2026-12-21T01:00:00.000Z')
    const cloudOnly = makeMatch('cloud-only', '2026-12-21T01:00:00.000Z')

    const smart = planInitialCloudMerge({
      strategy: 'smart-merge',
      localMatches: [localNewer, localOlder, localOnly],
      localScripts: [makeScript('s-local', '2026-12-21T01:00:00.000Z')],
      cloudMatches: [
        { clientId: 'overlap-local', version: 2, serverUpdatedAt: 't1', deletedAt: null, match: cloudOlder },
        { clientId: 'overlap-cloud', version: 3, serverUpdatedAt: 't2', deletedAt: null, match: cloudNewer },
        { clientId: 'cloud-only', version: 1, serverUpdatedAt: 't3', deletedAt: null, match: cloudOnly },
      ],
      cloudScripts: [],
      localPrefs: { playerAliases: { a: 'Alice' } },
      cloudPrefs: { playerAliases: { b: 'Bob' } },
    })
    expect(smart.matchesToPush.map((x) => `${x.match.id}:${x.force}`)).toEqual([
      'overlap-local:true',
      'local-only:false',
    ])
    expect(smart.matchesToPull.map((x) => x.match.id)).toEqual([
      'overlap-cloud',
      'cloud-only',
    ])
    expect(smart.mergedPreferences.playerAliases).toEqual({ a: 'Alice', b: 'Bob' })

    const cloudWins = planInitialCloudMerge({
      strategy: 'cloud-wins',
      localMatches: [localOnly],
      localScripts: [],
      cloudMatches: [
        { clientId: 'cloud-only', version: 1, serverUpdatedAt: 't3', deletedAt: null, match: cloudOnly },
      ],
      cloudScripts: [],
      localPrefs: {},
      cloudPrefs: { playerAliases: { b: 'Bob' } },
    })
    expect(cloudWins.localMatchIdsToDelete).toEqual(['local-only'])
    expect(cloudWins.pushPreferences).toBe(false)

    const localWins = planInitialCloudMerge({
      strategy: 'local-wins',
      localMatches: [localOnly],
      localScripts: [],
      cloudMatches: [
        { clientId: 'cloud-only', version: 1, serverUpdatedAt: 't3', deletedAt: null, match: cloudOnly },
      ],
      cloudScripts: [],
      localPrefs: { playerAliases: { a: 'Alice' } },
      cloudPrefs: {},
    })
    expect(localWins.cloudMatchIdsToTrash).toEqual(['cloud-only'])
    expect(localWins.pushPreferences).toBe(true)
  })

  it('computes remaining trash retention days accurately', () => {
    const now = Date.parse('2026-12-21T00:00:00.000Z')
    expect(computeTrashRemainingDays('2027-01-20T00:00:00.000Z', now)).toBe(30)
    expect(computeTrashRemainingDays('2026-12-21T01:00:00.000Z', now)).toBe(1)
    expect(computeTrashRemainingDays('2026-12-20T23:59:59.000Z', now)).toBe(0)
  })
})
