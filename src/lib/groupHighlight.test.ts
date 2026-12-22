import { describe, expect, it } from 'vitest'
import {
  ALL_PLAYERS_GREEN_INK,
  GROUP_HIGHLIGHT_UI_COLOR,
  STORYTELLER_GOLD_INK,
  getGroupEntityLabel,
  getGroupEntityTone,
  groupEntitySelectValue,
  isFactionGroupId,
  isPlayerGroupId,
  parseGroupEntitySelectValue,
  splitGroupHighlightedText,
} from './groupHighlight'
import { buildEventRichRuns } from './exportLayout'
import {
  CLASSIC_EXPORT_PALETTE,
  PARCHMENT_EXPORT_PALETTE,
} from './exportStyle'

describe('groupHighlight', () => {
  it('highlights all-players in green along with evil, good, and storyteller terms in Chinese', () => {
    const segs = splitGroupHighlightedText(
      '说书人告知了全体玩家：邪恶玩家、爪牙们与恶魔们今晚击败了善良玩家、镇民们与外来者们',
    )
    const byText = new Map(segs.filter((s) => s.highlight).map((s) => [s.text, s.highlight]))
    expect(byText.get('说书人')).toBe('storyteller')
    expect(byText.get('全体玩家')).toBe('all')
    expect(byText.get('邪恶玩家')).toBe('evil')
    expect(byText.get('爪牙们')).toBe('evil')
    expect(byText.get('恶魔们')).toBe('evil')
    expect(byText.get('善良玩家')).toBe('good')
    expect(byText.get('镇民们')).toBe('good')
    expect(byText.get('外来者们')).toBe('good')
    expect(GROUP_HIGHLIGHT_UI_COLOR.all).toBe(ALL_PLAYERS_GREEN_INK)
    expect(GROUP_HIGHLIGHT_UI_COLOR.storyteller).toBe(STORYTELLER_GOLD_INK)
  })

  it('enforces ASCII word boundaries and preserves casing on English terms', () => {
    const segs = splitGroupHighlightedText(
      "Storyteller's note: All players heard evil players, minions, and demons beat good players, townsfolk, and outsiders. Demon is singular.",
    )
    const hits = segs
      .filter((s) => s.highlight)
      .map((s) => [s.text, s.highlight] as const)
    expect(hits).toEqual([
      ['Storyteller', 'storyteller'],
      ['All players', 'all'],
      ['evil players', 'evil'],
      ['minions', 'evil'],
      ['demons', 'evil'],
      ['good players', 'good'],
      ['townsfolk', 'good'],
      ['outsiders', 'good'],
    ])
  })

  it('exposes consistent entity metadata helpers', () => {
    expect(getGroupEntityTone('storyteller')).toBe('storyteller')
    expect(getGroupEntityTone('evil-players')).toBe('evil')
    expect(getGroupEntityTone('minions')).toBe('evil')
    expect(getGroupEntityTone('demons')).toBe('evil')
    expect(getGroupEntityTone('good-players')).toBe('good')
    expect(getGroupEntityTone('townsfolk')).toBe('good')
    expect(getGroupEntityTone('outsiders')).toBe('good')
    expect(getGroupEntityTone('all-players')).toBe('all')
    expect(isPlayerGroupId('storyteller')).toBe(false)
    expect(isPlayerGroupId('minions')).toBe(true)
    expect(isFactionGroupId('minions')).toBe(true)
    expect(isFactionGroupId('evil-players')).toBe(false)
    expect(parseGroupEntitySelectValue(groupEntitySelectValue('evil-players'))).toBe(
      'evil-players',
    )
    expect(parseGroupEntitySelectValue('p1')).toBeNull()
    expect(getGroupEntityLabel('storyteller', 'en')).toBe('Storyteller')
  })

  it('applies matching Storyteller gold, all-players green, and red/blue group colors in long-image export runs', () => {
    for (const palette of [CLASSIC_EXPORT_PALETTE, PARCHMENT_EXPORT_PALETTE]) {
      const runs = buildEventRichRuns(
        '说书人告知全体玩家：邪恶玩家、爪牙们、恶魔们与善良玩家、镇民们、外来者们',
        { roles: [], players: [] },
        new Map(),
        undefined,
        undefined,
        { palette, locale: 'zh-CN' },
      )
      const colorOf = (label: string) =>
        runs.find((r) => r.kind === 'text' && r.text === label)?.color
      expect(colorOf('说书人')).toBe(palette.fabledGold)
      expect(colorOf('全体玩家')).toBe(palette.allPlayersGreen)
      expect(colorOf('邪恶玩家')).toBe(palette.evilRed)
      expect(colorOf('爪牙们')).toBe(palette.evilRed)
      expect(colorOf('恶魔们')).toBe(palette.evilRed)
      expect(colorOf('善良玩家')).toBe(palette.goodBlue)
      expect(colorOf('镇民们')).toBe(palette.goodBlue)
      expect(colorOf('外来者们')).toBe(palette.goodBlue)
    }

    const enRuns = buildEventRichRuns(
      'Storyteller told All players, Evil players and Good players',
      { roles: [], players: [] },
      new Map(),
      undefined,
      undefined,
      { palette: PARCHMENT_EXPORT_PALETTE, locale: 'en' },
    )
    const enColorOf = (label: string) =>
      enRuns.find((r) => r.kind === 'text' && r.text === label)?.color
    expect(enColorOf('Storyteller')).toBe(PARCHMENT_EXPORT_PALETTE.fabledGold)
    expect(enColorOf('All players')).toBe(PARCHMENT_EXPORT_PALETTE.allPlayersGreen)
    expect(enColorOf('Evil players')).toBe(PARCHMENT_EXPORT_PALETTE.evilRed)
    expect(enColorOf('Good players')).toBe(PARCHMENT_EXPORT_PALETTE.goodBlue)

    const overridden = buildEventRichRuns(
      '[#16A34A|说书人]宣布结束',
      { roles: [], players: [] },
      new Map(),
      undefined,
      undefined,
      { palette: PARCHMENT_EXPORT_PALETTE, locale: 'zh-CN' },
    )
    const first = overridden[0]
    expect(first?.kind === 'text' ? first.color : undefined).toBe('#16A34A')
  })
})
