import { describe, expect, it } from 'vitest'
import type { ScriptSnapshot } from '@/domain'
import { derivePlayerTimeline } from '@/lib/playerTimeline'
import { deriveLivePlayerStatuses } from '@/lib/playerStatusSync'
import {
  buildMatchFromImportDraft,
  extractJsonPayloadFromAiText,
  mergeContinuationReplayDraft,
  normalizeImportedEventText,
  parseImportedReplaysForScript,
  parseRawReplayForScript,
} from './replayImportParser'
import { buildReplayImportPrompt } from './replayImportPrompt'

const TEST_SCRIPT: ScriptSnapshot = {
  origin: { kind: 'townsquare-json' },
  id: 'custom-mem',
  name: '全员追忆（无华山）',
  roles: [
    { id: 'alchemist', name: '炼金术士', faction: 'townsfolk', source: 'official' },
    { id: 'summoner', name: '召唤师', faction: 'minion', source: 'official' },
    { id: 'fortuneteller', name: '占卜师', faction: 'townsfolk', source: 'official' },
    { id: 'atheist', name: '无神论者', faction: 'townsfolk', source: 'official' },
    { id: 'savant', name: '博学者', faction: 'townsfolk', source: 'official' },
    { id: 'flowergirl', name: '卖花女孩', faction: 'townsfolk', source: 'official' },
    { id: 'noble', name: '贵族', faction: 'townsfolk', source: 'official' },
    { id: 'drunk', name: '酒鬼', faction: 'outsider', source: 'official' },
    { id: 'shabaloth', name: '沙巴洛斯', faction: 'demon', source: 'official' },
    { id: 'snitch', name: '告密者', faction: 'outsider', source: 'official' },
    { id: 'goblin', name: '哥布林', faction: 'minion', source: 'official' },
    { id: 'baron', name: '男爵', faction: 'minion', source: 'official' },
  ],
}

describe('replayImportPrompt & replayImportParser', () => {
  it('injects the selected script roster and clockwise calibration rules into the prompt', () => {
    const prompt = buildReplayImportPrompt(TEST_SCRIPT, {
      locale: 'zh-CN',
      sliceCount: 4,
    })
    expect(prompt).toContain('炼金术士')
    expect(prompt).toContain('沙巴洛斯')
    expect(prompt).toContain('12 点钟正上方')
    expect(prompt).toContain('4 张')
    expect(prompt).toContain('botc-replay-import/v1')
  })

  it('extracts JSON wrapped in markdown fences and tolerates trailing commas', () => {
    const noisy = `好的，我已整理完成：\n\`\`\`json\n{\n  "title": "测试对局",\n  "winner": "evil",\n}\n\`\`\`\n请核对！`
    const res = extractJsonPayloadFromAiText(noisy)
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.items).toHaveLength(1)
      expect(res.items[0]?.title).toBe('测试对局')
    }
  })

  it('parses a realistic 12-player mini-program replay with override, role change, dialogue, votes, and unmatched role issue', () => {
    const rawAiJson = JSON.stringify({
      schema: 'botc-replay-import/v1',
      title: '全员追忆（无华山）',
      playedAt: '2026-12-19',
      winner: 'evil',
      demonBluffs: ['博学者', '告密者', '不存在伪装'],
      players: [
        { seat: 1, name: '少白', role: '炼金术士' },
        { seat: 2, name: '318', role: '占卜师' },
        { seat: 3, name: '水月空', role: '卖花女孩' },
        { seat: 4, name: '小酒', role: '贵族', overrideRole: '酒鬼' },
        { seat: 5, name: '错名玩家', role: '神秘未知角色' },
      ],
      phases: [
        {
          kind: 'setup',
          index: 1,
          label: '准备阶段',
          events: [
            '少白(炼金术士)[召唤师] 获得了 召唤师 的能力。',
            '说书人：今晚准备开始。',
          ],
        },
        {
          kind: 'night',
          index: 3,
          label: '第 3 夜',
          events: [
            '318(占卜师) 变成了 邪恶阵营的 沙巴洛斯。',
            '水月空(卖花女孩) 死亡了。',
          ],
        },
        {
          kind: 'day',
          index: 3,
          label: '第 3 天',
          events: [
            '小酒(贵族) 说：我觉得 318 不太对劲。',
            '投票：1-3-4。',
            '邪恶阵营获胜。',
          ],
        },
      ],
    })

    const parsed = parseImportedReplaysForScript(rawAiJson, TEST_SCRIPT)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return

    const draft = parsed.drafts[0]!
    expect(draft.players).toHaveLength(5)
    expect(draft.players[0]?.roleId).toBe('alchemist')
    expect(draft.players[3]?.roleId).toBe('noble')
    expect(draft.players[3]?.cognitiveOverrideRoleId).toBe('drunk')
    expect(draft.players[4]?.roleId).toBeUndefined()
    expect(draft.players[4]?.rawRoleText).toBe('神秘未知角色')

    // Issues highlight both unmatched seat role and unmatched demon bluff
    expect(draft.issues.some((i) => i.scope === 'seat' && i.rawText === '神秘未知角色')).toBe(true)
    expect(draft.issues.some((i) => i.scope === 'bluff' && i.rawText === '不存在伪装')).toBe(true)

    // Dialogue and vote lines preserved while player/role mentions normalized
    expect(draft.phases[0]?.events[0]?.text).toBe('@#p1 获得了@召唤师的能力。')
    expect(draft.phases[0]?.events[1]?.text).toBe('说书人：今晚准备开始。')
    expect(draft.phases[1]?.events[0]?.text).toBe('@#p2 现在是邪恶阵营的@沙巴洛斯。')
    expect(draft.phases[2]?.events[0]?.text).toBe('@#p4 说：我觉得 @#p2 不太对劲。')
    expect(draft.phases[2]?.events[1]?.text).toBe('投票：1-3-4。')

    const match = buildMatchFromImportDraft(draft, TEST_SCRIPT)
    expect(match.outcome?.winner).toBe('evil')
    expect(match.meta?.demonBluffRoleIds).toEqual(['savant', 'snitch'])

    // Verify timeline & live status sync consume the imported match cleanly
    const timeline = derivePlayerTimeline(match)
    const p1Latest = timeline.latestPlayers.find((p) => p.id === 'p1')
    expect(
      p1Latest?.gainedAbilities?.some((g) => g.kind === 'role' && g.roleId === 'summoner'),
    ).toBe(true)
    const p2Latest = timeline.latestPlayers.find((p) => p.id === 'p2')
    expect(p2Latest?.roleId).toBe('shabaloth')
    const statusSync = deriveLivePlayerStatuses(match)
    expect(statusSync.byPlayerId.get('p3')?.dead).toBe(true)
  })

  it('supports multi-game batch arrays and deduplicates continuation slice overlaps', () => {
    const batch = extractJsonPayloadFromAiText(
      JSON.stringify([
        { title: '第一局', players: [{ seat: 1, name: '甲', role: '占卜师' }], phases: [] },
        { title: '第二局', players: [{ seat: 1, name: '乙', role: '博学者' }], phases: [] },
      ]),
    )
    expect(batch.ok).toBe(true)
    if (batch.ok) expect(batch.items).toHaveLength(2)

    const part1 = parseImportedReplaysForScript(
      JSON.stringify({
        title: '分片局',
        players: [{ seat: 1, name: '少白', role: '炼金术士' }],
        phases: [{ kind: 'night', index: 1, events: ['事件A', '事件B'] }],
      }),
      TEST_SCRIPT,
    )
    const part2 = parseImportedReplaysForScript(
      JSON.stringify({
        winner: 'good',
        players: [{ seat: 1, name: '少白', role: '炼金术士' }],
        phases: [
          { kind: 'night', index: 1, events: ['事件B', '事件C'] },
          { kind: 'day', index: 1, events: ['事件D'] },
        ],
      }),
      TEST_SCRIPT,
    )
    expect(part1.ok && part2.ok).toBe(true)
    if (!part1.ok || !part2.ok) return

    const merged = mergeContinuationReplayDraft(part1.drafts[0]!, part2.drafts[0]!)
    expect(merged.winner).toBe('good')
    expect(merged.phases).toHaveLength(2)
    expect(merged.phases[0]?.events.map((e) => e.rawText)).toEqual(['事件A', '事件B', '事件C'])
    expect(merged.phases[1]?.events.map((e) => e.rawText)).toEqual(['事件D'])
  })

  it('does not corrupt existing @# tokens when normalizing seat references', () => {
    const text = normalizeImportedEventText(
      '少白(炼金术士) 选择了 318，1号发言。',
      [
        { id: 'p1', seatIndex: 0, name: '少白' },
        { id: 'p2', seatIndex: 1, name: '318' },
      ],
      TEST_SCRIPT.roles,
    )
    expect(text).toBe('@#p1 选择了 @#p2，@#p1发言。')
  })

  it('repairs truncated JSON outputs and escapes raw newlines inside strings', () => {
    const truncated = '```json\n{"scriptName":"截断测试局","title":"周五局","players":[{"seat":1,"name":"甲","role":"占卜师"}],"phases":[{"kind":"night","index":1,"events":["第一行\n第二行","'
    const res = extractJsonPayloadFromAiText(truncated)
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.items[0]?.scriptName).toBe('截断测试局')
    expect(res.items[0]?.players).toHaveLength(1)

    const draft = parseRawReplayForScript(res.items[0]!, TEST_SCRIPT)
    expect(draft.scriptName).toBe('截断测试局')
    expect(draft.rawReplay?.title).toBe('周五局')
  })
})
