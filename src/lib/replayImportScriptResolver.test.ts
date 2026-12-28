import { describe, expect, it } from 'vitest'
import type { SavedCustomScript } from '@/domain'
import {
  computeScriptMismatchSummary,
  findCatalogRoleByName,
  resolveScriptForRawReplay,
} from './replayImportScriptResolver'
import { parseRawReplayForScript } from './replayImportParser'

const SAMPLE_CUSTOM_SCRIPT: SavedCustomScript = {
  id: 'saved-custom-1',
  name: '全员追忆',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  snapshot: {
    origin: { kind: 'townsquare-json' },
    id: 'saved-custom-1',
    name: '全员追忆',
    roles: [
      { id: 'alchemist', name: '炼金术士', faction: 'townsfolk', source: 'official' },
      { id: 'summoner', name: '召唤师', faction: 'minion', source: 'official' },
      { id: 'fortuneteller', name: '占卜师', faction: 'townsfolk', source: 'official' },
      { id: 'shabaloth', name: '沙巴洛斯', faction: 'demon', source: 'official' },
      { id: 'noble', name: '贵族', faction: 'townsfolk', source: 'official' },
    ],
  },
}

describe('replayImportScriptResolver', () => {
  it('resolves roles across core official library and 205-role Wiki index', () => {
    const imp = findCatalogRoleByName('小恶魔', 'zh-CN')
    expect(imp?.id).toBe('imp')
    expect(imp?.faction).toBe('demon')

    const dianxiaoer = findCatalogRoleByName('店小二', 'zh-CN')
    expect(dianxiaoer?.id).toBe('dianxiaoer')
    expect(dianxiaoer?.faction).toBe('townsfolk')

    const jianning = findCatalogRoleByName('奸佞', 'zh-CN')
    expect(jianning?.faction).toBe('demon')

    const ogre = findCatalogRoleByName('食人魔', 'zh-CN')
    expect(ogre?.id).toBe('ogre')
    expect(ogre?.faction).toBe('outsider')

    const cannibal = findCatalogRoleByName('食人族', 'zh-CN')
    expect(cannibal?.id).toBe('cannibal')
    expect(cannibal?.faction).toBe('townsfolk')

    expect(findCatalogRoleByName('完全不存在的自制怪', 'zh-CN')).toBeUndefined()
  })

  it('auto-matches official editions by role overlap and script name', () => {
    const resolved = resolveScriptForRawReplay({
      raw: {
        scriptName: '暗流涌动',
        players: [
          { seat: 1, name: 'A', role: '洗衣妇' },
          { seat: 2, name: 'B', role: '占卜师' },
          { seat: 3, name: 'C', role: '小恶魔' },
          { seat: 4, name: 'D', role: '男爵' },
        ],
        phases: [],
      },
      customScripts: [SAMPLE_CUSTOM_SCRIPT],
      locale: 'zh-CN',
    })

    expect(resolved.source).toBe('official-match')
    expect(resolved.snapshot.origin.kind).toBe('official-library')
    expect(resolved.snapshot.name).toBe('暗流涌动')
  })

  it('prefers matching saved custom scripts from the local library', () => {
    const resolved = resolveScriptForRawReplay({
      raw: {
        scriptName: '全员追忆',
        players: [
          { seat: 1, name: 'A', role: '炼金术士' },
          { seat: 2, name: 'B', role: '召唤师' },
          { seat: 3, name: 'C', role: '占卜师' },
          { seat: 4, name: 'D', role: '沙巴洛斯' },
        ],
        phases: [],
      },
      customScripts: [SAMPLE_CUSTOM_SCRIPT],
      locale: 'zh-CN',
    })

    expect(resolved.source).toBe('library-match')
    expect(resolved.savedScript?.id).toBe('saved-custom-1')
  })

  it('auto-assembles unknown scripts from the 205-role Wiki plus stable temp custom roles', () => {
    const raw = {
      scriptName: '群友魔改局',
      title: '周五深夜局',
      players: [
        { seat: 1, name: '甲', role: '店小二' },
        { seat: 2, name: '乙', role: '钦天监' },
        { seat: 3, name: '丙', role: '奸佞' },
        { seat: 4, name: '丁', role: '大西瓜怪', roleFaction: 'demon' },
      ],
      phases: [
        {
          kind: 'night',
          index: 1,
          label: '第 1 夜',
          events: ['甲(店小二) 得知了信息。', '乙(钦天监) 查验了邻座。'],
        },
      ],
    }

    const resolved = resolveScriptForRawReplay({
      raw,
      customScripts: [SAMPLE_CUSTOM_SCRIPT],
      locale: 'zh-CN',
    })

    expect(resolved.source).toBe('auto-assembled')
    expect(resolved.snapshot.name).toBe('群友魔改局')
    expect(resolved.snapshot.origin.kind).toBe('mixed')
    expect(resolved.officialRoleCount).toBe(3)
    expect(resolved.customRoleCount).toBe(1)

    const melon = resolved.snapshot.roles.find((r) => r.name === '大西瓜怪')
    expect(melon?.source).toBe('user')
    expect(melon?.faction).toBe('demon')
    expect(melon?.id).toMatch(/^custom-imp-[0-9a-f]{8}$/)

    const draft = parseRawReplayForScript(raw, resolved.snapshot)
    expect(draft.issues.filter((i) => i.severity === 'warning')).toHaveLength(0)
    expect(draft.players.every((p) => Boolean(p.roleId))).toBe(true)
  })

  it('computes mismatch ratio accurately when a replay is parsed against the wrong script', () => {
    const draft = parseRawReplayForScript(
      {
        players: [
          { seat: 1, name: 'A', role: '店小二' },
          { seat: 2, name: 'B', role: '钦天监' },
          { seat: 3, name: 'C', role: '奸佞' },
          { seat: 4, name: 'D', role: '占卜师' },
        ],
        phases: [],
      },
      SAMPLE_CUSTOM_SCRIPT.snapshot,
    )
    const summary = computeScriptMismatchSummary(draft)
    expect(summary.totalSeatsWithRole).toBe(4)
    expect(summary.unmatchedCount).toBe(3)
    expect(summary.ratio).toBe(0.75)
  })

  it('never auto-matches custom official-role mixes to the all-roles collection edition', () => {
    const resolved = resolveScriptForRawReplay({
      raw: {
        scriptName: '自定义混搭剧本',
        players: [
          { seat: 1, name: 'A', role: '店小二' },
          { seat: 2, name: 'B', role: '小怪宝' },
          { seat: 3, name: 'C', role: '哈迪寂亚' },
          { seat: 4, name: 'D', role: '钦天监' },
        ],
        phases: [],
      },
      customScripts: [],
      locale: 'zh-CN',
    })

    expect(resolved.source).toBe('auto-assembled')
    expect(resolved.snapshot.id).not.toBe('all-roles')
    expect(resolved.officialRoleCount).toBe(4)
  })
})
