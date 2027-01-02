import { describe, expect, it } from 'vitest'
import { parseStructuredList } from './structuredListFormat'

describe('parseStructuredList', () => {
  it('parses Kazali 3-minion legacy single-line and new multi-line logs', () => {
    const legacy =
      '@#p1首夜指派爪牙，@#p2现在是邪恶阵营的@男爵，@#p3现在是邪恶阵营的@间谍，@#p4现在是邪恶阵营的@投毒者。'
    const parsedLegacy = parseStructuredList(legacy)
    expect(parsedLegacy).toEqual({
      kind: 'role-change',
      headerText: '@#p1首夜指派爪牙',
      rows: [
        { leftText: '@#p2', connectorText: '现在是', rightText: '邪恶阵营的@男爵' },
        { leftText: '@#p3', connectorText: '现在是', rightText: '邪恶阵营的@间谍' },
        { leftText: '@#p4', connectorText: '现在是', rightText: '邪恶阵营的@投毒者' },
      ],
    })

    const multiLine = [
      '@#p1首夜指派爪牙：',
      '@#p2现在是邪恶阵营的@男爵',
      '@#p3现在是邪恶阵营的@间谍',
      '@#p4现在是邪恶阵营的@投毒者',
    ].join('\n')
    const parsedMulti = parseStructuredList(multiLine)
    expect(parsedMulti).toEqual({
      kind: 'role-change',
      headerText: '@#p1首夜指派爪牙：',
      rows: [
        { leftText: '@#p2', connectorText: '现在是', rightText: '邪恶阵营的@男爵' },
        { leftText: '@#p3', connectorText: '现在是', rightText: '邪恶阵营的@间谍' },
        { leftText: '@#p4', connectorText: '现在是', rightText: '邪恶阵营的@投毒者' },
      ],
    })

    const enSingle =
      '@#p1 assigned Minions on Night 1: @#p2 is now Evil @Baron, @#p3 is now Evil @Spy.'
    expect(parseStructuredList(enSingle)).toEqual({
      kind: 'role-change',
      headerText: '@#p1 assigned Minions on Night 1:',
      rows: [
        { leftText: '@#p2', connectorText: 'is now', rightText: 'Evil @Baron' },
        { leftText: '@#p3', connectorText: 'is now', rightText: 'Evil @Spy' },
      ],
    })
  })

  it('parses Lord of Typhon neighbor transforms in legacy and multi-line formats', () => {
    const legacy =
      '受@#p1能力影响，邻座@#p2现在是邪恶阵营的@男爵，邻座@#p3现在是邪恶阵营的@红唇女郎，邻座@#p4现在是邪恶阵营的@间谍。'
    expect(parseStructuredList(legacy)).toEqual({
      kind: 'role-change',
      headerText: '受@#p1能力影响',
      rows: [
        { leftText: '邻座@#p2', connectorText: '现在是', rightText: '邪恶阵营的@男爵' },
        { leftText: '邻座@#p3', connectorText: '现在是', rightText: '邪恶阵营的@红唇女郎' },
        { leftText: '邻座@#p4', connectorText: '现在是', rightText: '邪恶阵营的@间谍' },
      ],
    })

    const multi = [
      '受@#p1能力影响：',
      '邻座@#p2现在是邪恶阵营的@男爵',
      '邻座@#p3现在是邪恶阵营的@间谍',
    ].join('\n')
    expect(parseStructuredList(multi)?.rows).toHaveLength(2)

    const shortTransform = 'A变为@男爵，B变为@间谍'
    expect(parseStructuredList(shortTransform)).toEqual({
      kind: 'role-change',
      rows: [
        { leftText: 'A', connectorText: '变为', rightText: '@男爵' },
        { leftText: 'B', connectorText: '变为', rightText: '@间谍' },
      ],
    })
  })

  it('parses Juggler 4-pair guesses across legacy顿号, multi-line, arrow, and English as formats', () => {
    const legacy4 =
      '@#p1公开杂耍猜测：@#p2是@洗衣妇、@#p3是@共情者、@#p4是@酒鬼、@#p5是@厨师。'
    expect(parseStructuredList(legacy4)).toEqual({
      kind: 'guess-pair',
      headerText: '@#p1公开杂耍猜测：',
      rows: [
        { leftText: '@#p2', connectorText: '是', rightText: '@洗衣妇' },
        { leftText: '@#p3', connectorText: '是', rightText: '@共情者' },
        { leftText: '@#p4', connectorText: '是', rightText: '@酒鬼' },
        { leftText: '@#p5', connectorText: '是', rightText: '@厨师' },
      ],
    })

    const arrowPairs = 'A→@洗衣妇、B→@共情者、C→@酒鬼'
    expect(parseStructuredList(arrowPairs)).toEqual({
      kind: 'guess-pair',
      rows: [
        { leftText: 'A', connectorText: '→', rightText: '@洗衣妇' },
        { leftText: 'B', connectorText: '→', rightText: '@共情者' },
        { leftText: 'C', connectorText: '→', rightText: '@酒鬼' },
      ],
    })

    const enAs =
      '@#p1 publicly juggled: @#p2 as @Clockmaker, @#p3 as @Dreamer, @#p4 as @Vortox.'
    expect(parseStructuredList(enAs)).toEqual({
      kind: 'guess-pair',
      headerText: '@#p1 publicly juggled:',
      rows: [
        { leftText: '@#p2', connectorText: 'as', rightText: '@Clockmaker' },
        { leftText: '@#p3', connectorText: 'as', rightText: '@Dreamer' },
        { leftText: '@#p4', connectorText: 'as', rightText: '@Vortox' },
      ],
    })
  })

  it('parses Alsaahir public guesses with multi-player left groups and trailing outcome footer', () => {
    const legacy =
      '@#p1公开猜测：@#p2、@#p3是恶魔，@#p4、@#p5是爪牙，猜测全部正确，善良阵营获胜。'
    expect(parseStructuredList(legacy)).toEqual({
      kind: 'guess-pair',
      headerText: '@#p1公开猜测：',
      rows: [
        { leftText: '@#p2、@#p3', connectorText: '是', rightText: '恶魔' },
        { leftText: '@#p4、@#p5', connectorText: '是', rightText: '爪牙' },
      ],
      footerText: '猜测全部正确，善良阵营获胜。',
    })

    const multi =
      '@#p1公开猜测：\n@#p2、@#p3是恶魔\n@#p4是爪牙，猜测未完全正确。'
    expect(parseStructuredList(multi)).toEqual({
      kind: 'guess-pair',
      headerText: '@#p1公开猜测：',
      rows: [
        { leftText: '@#p2、@#p3', connectorText: '是', rightText: '恶魔' },
        { leftText: '@#p4', connectorText: '是', rightText: '爪牙' },
      ],
      footerText: '猜测未完全正确。',
    })

    const noDemon = '@#p1公开猜测：\n场上无恶魔\n@#p4、@#p5是爪牙，猜测未完全正确。'
    expect(parseStructuredList(noDemon)).toEqual({
      kind: 'guess-pair',
      headerText: '@#p1公开猜测：',
      rows: [
        { leftText: '场上', connectorText: '无', rightText: '恶魔' },
        { leftText: '@#p4、@#p5', connectorText: '是', rightText: '爪牙' },
      ],
      footerText: '猜测未完全正确。',
    })

    const enAlsaahir =
      '@#p1 publicly guessed: @#p2, @#p3 as Demon(s), @#p4, @#p5 as Minion(s).'
    expect(parseStructuredList(enAlsaahir)).toEqual({
      kind: 'guess-pair',
      headerText: '@#p1 publicly guessed:',
      rows: [
        { leftText: '@#p2, @#p3', connectorText: 'as', rightText: 'Demon(s)' },
        { leftText: '@#p4, @#p5', connectorText: 'as', rightText: 'Minion(s)' },
      ],
    })
  })

  it('parses multi-line fabled/loric role ability entries preserving @@roleId and @role tokens', () => {
    const fabled = [
      '@@bootlegger：本局启用自制角色规则。',
      '@@fibbin：每局限一次，一名善良玩家可能会获得错误信息。',
    ].join('\n')
    expect(parseStructuredList(fabled)).toEqual({
      kind: 'ability-list',
      rows: [
        {
          leftText: '@@bootlegger',
          connectorText: '：',
          rightText: '本局启用自制角色规则。',
        },
        {
          leftText: '@@fibbin',
          connectorText: '：',
          rightText: '每局限一次，一名善良玩家可能会获得错误信息。',
        },
      ],
    })

    const withHeader = [
      '本局传奇角色：',
      '@私货贩子：剧本包含自制角色。',
      '@哨兵：可能会增加或减少一名外来者。',
    ].join('\n')
    expect(parseStructuredList(withHeader)).toEqual({
      kind: 'ability-list',
      headerText: '本局传奇角色：',
      rows: [
        { leftText: '@私货贩子', connectorText: '：', rightText: '剧本包含自制角色。' },
        { leftText: '@哨兵', connectorText: '：', rightText: '可能会增加或减少一名外来者。' },
      ],
    })
  })

  it('does NOT misclassify ordinary comma-separated narrative sentences or single-item entries', () => {
    expect(parseStructuredList('@#p1选择了@#p2，@#p2死亡了。')).toBeNull()
    expect(
      parseStructuredList('@#p1中毒了，@#p2死亡了，@#p3复活了。'),
    ).toBeNull()
    expect(
      parseStructuredList('昨晚@#p1、@#p2死亡了，今日无人处决。'),
    ).toBeNull()
    expect(parseStructuredList('今天是第一天，昨天是晴天。')).toBeNull()
    expect(parseStructuredList('@#p1公开杂耍猜测：@#p2是@洗衣妇。')).toBeNull()
    expect(
      parseStructuredList('恶魔伪装：@@washerwoman、@@chef、@@butler。'),
    ).toBeNull()
    expect(
      parseStructuredList('@#p1选择了@#p2，因为@#p3是善良阵营，所以未投票。'),
    ).toBeNull()
  })

  it('handles verifier regression cases C (no-colon 选择将 header), D (action-verb colon header), and E (trailing 得知 footer)', () => {
    // Regression C: `#1号玩家 选择将\n#5号玩家 变为 @@poisoner\n...`
    const caseC = [
      '#1号玩家 选择将',
      '#5号玩家 变为 @@poisoner',
      '#7号玩家 变为 @@baron',
      '#8号玩家 变为 @@spy。',
    ].join('\n')
    expect(parseStructuredList(caseC)).toEqual({
      kind: 'role-change',
      headerText: '#1号玩家 选择将',
      rows: [
        { leftText: '#5号玩家', connectorText: '变为', rightText: '@@poisoner' },
        { leftText: '#7号玩家', connectorText: '变为', rightText: '@@baron' },
        { leftText: '#8号玩家', connectorText: '变为', rightText: '@@spy' },
      ],
    })

    // Regression D: `#4号玩家 将相邻玩家变为爪牙：\n#7号玩家 变为 @@scarletwoman\n#8号玩家 变为 @@baron。`
    const caseD = [
      '#4号玩家 将相邻玩家变为爪牙：',
      '#7号玩家 变为 @@scarletwoman',
      '#8号玩家 变为 @@baron。',
    ].join('\n')
    expect(parseStructuredList(caseD)).toEqual({
      kind: 'role-change',
      headerText: '#4号玩家 将相邻玩家变为爪牙：',
      rows: [
        { leftText: '#7号玩家', connectorText: '变为', rightText: '@@scarletwoman' },
        { leftText: '#8号玩家', connectorText: '变为', rightText: '@@baron' },
      ],
    })

    // Regression E: `#3号玩家 猜测：\n#1号玩家 是 @@kazali\n#5号玩家 是 @@poisoner，得知「否」。`
    const caseE = [
      '#3号玩家 猜测：',
      '#1号玩家 是 @@kazali',
      '#5号玩家 是 @@poisoner，得知「否」。',
    ].join('\n')
    expect(parseStructuredList(caseE)).toEqual({
      kind: 'guess-pair',
      headerText: '#3号玩家 猜测：',
      rows: [
        { leftText: '#1号玩家', connectorText: '是', rightText: '@@kazali' },
        { leftText: '#5号玩家', connectorText: '是', rightText: '@@poisoner' },
      ],
      footerText: '得知「否」。',
    })
  })
})
