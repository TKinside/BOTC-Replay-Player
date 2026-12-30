import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { getSaoBucketRank, sortRolesBySao } from './saoSort'
import { applyOfficialJinxes } from './jinxes'
import {
  alignNightOrderToOfficial,
  computeAllNightOrderCandidates,
  computeNightOrderStrips,
  diagnoseNightOrderMismatches,
} from './nightOrder'
import { tokenizeAbilityText } from './abilityMarkup'
import { computeAutoFitMetrics, splitRolesIntoColumns } from './autoFit'
import { exportMakerDraftToTownsquareJson, parseRolePackJson, parseTownsquareToMakerDraftFields } from './jsonCodec'
import {
  MAKER_ILLUSTRATED_ORNAMENTS,
  MAKER_THEMES,
  isIllustratedCornerOrnament,
  resolveOrnamentImageUrl,
  resolveThemeDefaultOrnament,
} from './themes'
import {
  MAKER_FRAME_ARTS,
  MAKER_FRAME_UNIFIED_SAFE,
  resolveFrameImageUrl,
  resolveFrameVariantKey,
  resolveThemeDefaultFrame,
} from './frames'
import { resolveSheetFrameLayout } from './frameLayout'
import { MAKER_FONTS } from './fontRegistry'
import { MAKER_OFFICIAL_CATALOG, buildDraftFromPreset, lookupMakerCatalogRole } from './catalog'
import {
  DEFAULT_MAKER_DESIGN,
  hydrateMakerDesign,
  hydrateMakerDraft,
  type MakerDesignConfig,
  type MakerRoleItem,
} from './types'

describe('src/lib/maker engines', () => {
  it('ships 50 zero-external-link themes and 18 self-hosted OFL fonts on disk plus special roles catalog', () => {
    expect(MAKER_THEMES).toHaveLength(50)
    expect(new Set(MAKER_THEMES.map((t) => t.id)).size).toBe(50)
    const illustrationCount = MAKER_THEMES.filter((t) => Boolean(t.imageFile)).length
    expect(illustrationCount).toBe(15)
    const selfHosted = MAKER_FONTS.filter((f) => f.kind === 'self-hosted')
    expect(selfHosted).toHaveLength(18)
    for (const font of selfHosted) {
      const rel = (font.url ?? '').replace(/^\/+/, '')
      const fullPath = path.resolve(process.cwd(), 'public', rel)
      expect(fs.existsSync(fullPath), `Missing font asset: ${fullPath}`).toBe(true)
    }
    // Special roles loaded cleanly without altering wikiRoleIndex.json
    expect(MAKER_OFFICIAL_CATALOG.some((r) => r.id === 'djinn' && r.team === 'fabled')).toBe(true)
    expect(MAKER_OFFICIAL_CATALOG.some((r) => r.id === 'bootlegger' && r.team === 'loric')).toBe(true)
    expect(MAKER_OFFICIAL_CATALOG.some((r) => r.id === 'sentinel' && r.team === 'fabled')).toBe(true)
    expect(MAKER_OFFICIAL_CATALOG.some((r) => r.id === 'fabled')).toBe(false)
  })

  it('sorts roles by faction and Standard Amy Order (SAO)', () => {
    expect(getSaoBucketRank('在你的首个夜晚，你会得知两名玩家。')).toBe(0)
    expect(getSaoBucketRank('每个夜晚，你要选择一名玩家。')).toBe(1)
    expect(getSaoBucketRank('每个夜晚*，你要选择一名玩家：他死亡。')).toBe(2)
    expect(getSaoBucketRank('每个白天，你可以私下拜访说书人。')).toBe(3)
    expect(getSaoBucketRank('每局游戏限一次，在白天时你可以公开选择一名玩家。')).toBe(4)
    expect(getSaoBucketRank('如果你在夜晚死亡，你会得知一名玩家的角色。')).toBe(5)
    expect(getSaoBucketRank('你不知道你是酒鬼。')).toBe(6)

    const sample: MakerRoleItem[] = [
      { id: 'd1', name: '小恶魔', team: 'demon', ability: '每个夜晚*，选择一名玩家：他死亡。' },
      { id: 't_passive', name: '士兵', team: 'townsfolk', ability: '恶魔的负面能力对你无效。' },
      { id: 't_first', name: '洗衣妇', team: 'townsfolk', ability: '在你的首个夜晚，你会得知两名玩家和一个镇民角色。' },
      { id: 't_each', name: '共情者', team: 'townsfolk', ability: '每个夜晚，你会得知邻座有几名邪恶玩家。' },
      { id: 't_once', name: '猎手', team: 'townsfolk', ability: '每局游戏限一次，选择一名玩家：如果他是恶魔，他死亡。' },
    ]
    const sorted = sortRolesBySao(sample)
    expect(sorted.map((r) => r.id)).toEqual(['t_first', 't_each', 't_once', 't_passive', 'd1'])
  })

  it('detects official jinxes while preserving custom jinxes', () => {
    const spy: MakerRoleItem = {
      id: 'spy',
      name: '间谍',
      team: 'minion',
      ability: '每个夜晚，你可以查看魔典。',
      jinxes: [{ targetName: '自定义角色', reason: '自制规则保留测试', official: false }],
    }
    const poppy: MakerRoleItem = {
      id: 'poppygrower',
      name: '罂粟种植者',
      team: 'townsfolk',
      ability: '爪牙和恶魔互相不认识。',
    }
    const res = applyOfficialJinxes([spy, poppy])
    expect(res.pairCount).toBeGreaterThanOrEqual(1)
    const totalJinxes = res.roles.reduce((sum, r) => sum + (r.jinxes?.length ?? 0), 0)
    expect(totalJinxes).toBeGreaterThanOrEqual(2)
    expect(res.roles.find((r) => r.id === 'spy')?.jinxes?.some((j) => j.targetName === '自定义角色')).toBe(true)
  })

  it('computes night order strips, diagnoses mismatches, and aligns to official order', () => {
    const washer = lookupMakerCatalogRole('washerwoman')!
    const customWasher: MakerRoleItem = { ...washer, firstNight: 999 }
    const mismatches = diagnoseNightOrderMismatches([customWasher])
    expect(mismatches.length).toBeGreaterThanOrEqual(1)
    const aligned = alignNightOrderToOfficial([customWasher])
    expect(aligned.updatedCount).toBe(1)
    expect(aligned.roles[0]?.firstNight).toBe(washer.firstNight)

    const strips = computeNightOrderStrips(aligned.roles)
    expect(strips.firstNight[0]?.kind).toBe('dusk')
    expect(strips.firstNight.some((e) => e.kind === 'minion-info')).toBe(true)
    expect(strips.firstNight.some((e) => e.kind === 'demon-info')).toBe(true)
    expect(strips.firstNight[strips.firstNight.length - 1]?.kind).toBe('dawn')
  })

  it('computes auto-fit metrics cleanly for TB (22 roles) and experimental (66 roles)', () => {
    const tb = buildDraftFromPreset('tb')
    const tbFit = computeAutoFitMetrics(tb.roles, DEFAULT_MAKER_DESIGN)
    expect(tbFit.fontSize).toBeGreaterThanOrEqual(9)
    expect(tbFit.estimatedOverflow).toBe(false)

    const [left, right] = splitRolesIntoColumns(tb.roles, 'left_first', false)
    expect(left.length).toBeGreaterThanOrEqual(right.length)

    const exp = buildDraftFromPreset('experimental')
    const expFit = computeAutoFitMetrics(exp.roles, DEFAULT_MAKER_DESIGN)
    expect(expFit.fontSize).toBeLessThanOrEqual(tbFit.fontSize)
  })

  it('adapts all 50 themes with safe insets, valid opacities, high-contrast title colors, and overflow-free TB fit', () => {
    const luminance = (hex: string): number => {
      const clean = hex.replace('#', '')
      const r = Number.parseInt(clean.slice(0, 2), 16) / 255
      const g = Number.parseInt(clean.slice(2, 4), 16) / 255
      const b = Number.parseInt(clean.slice(4, 6), 16) / 255
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const tb = buildDraftFromPreset('tb')

    for (const theme of MAKER_THEMES) {
      expect(theme.frontIllustrationOpacity).toBeGreaterThanOrEqual(26)
      expect(theme.frontIllustrationOpacity).toBeLessThanOrEqual(95)
      expect(theme.backIllustrationOpacity).toBeGreaterThanOrEqual(theme.frontIllustrationOpacity)
      expect(theme.frontContentInset.top).toBeGreaterThanOrEqual(24)
      expect(theme.frontContentInset.bottom).toBeGreaterThanOrEqual(20)
      expect(theme.frontContentInset.left).toBeGreaterThanOrEqual(24)
      expect(theme.frontContentInset.right).toBeGreaterThanOrEqual(24)
      if (theme.isDark) {
        expect(luminance(theme.titleColors.start)).toBeGreaterThan(0.55)
      } else {
        expect(luminance(theme.titleColors.start)).toBeLessThan(0.45)
      }
      const fit = computeAutoFitMetrics(tb.roles, {
        ...DEFAULT_MAKER_DESIGN,
        themeId: theme.id,
        paperBgColor: theme.paperBgColor,
        illustrationOpacity: theme.frontIllustrationOpacity,
      })
      expect(fit.estimatedOverflow).toBe(false)
      expect(fit.fontSize).toBeGreaterThanOrEqual(9.1)
    }
  })

  it('round-trips Townsquare JSON and parses expansion role packs', () => {
    const draft = buildDraftFromPreset('tb')
    draft.author = 'TKinside'
    draft.version = 'v1.4'
    const json = exportMakerDraftToTownsquareJson(draft)
    const imported = parseTownsquareToMakerDraftFields(json, lookupMakerCatalogRole)
    expect(imported.title).toBe(draft.title)
    expect(imported.author).toBe('TKinside')
    expect(imported.version).toBe('v1.4')
    expect(imported.roles.length).toBe(draft.roles.length)

    const pack = parseRolePackJson(
      JSON.stringify({
        name: '奥德赛测试包',
        roles: [{ id: 'ody_1', name: '航海家', team: 'townsfolk', ability: '每个夜晚得知方向。' }],
      }),
    )
    expect(pack.name).toBe('奥德赛测试包')
    expect(pack.roles).toHaveLength(1)
    expect(pack.roles[0]?.isCustom).toBe(true)
  })

  it('hydrates legacy partial drafts, tokenizes semantic keywords, and flags overflow deltas', () => {
    const legacy = buildDraftFromPreset('tb')
    const partialDesign = {
      themeId: 'fantasy-steampunk',
      paperBgColor: '#F3ECE0',
    } as Partial<MakerDesignConfig>
    const hydratedDesign = hydrateMakerDesign(partialDesign)
    expect(hydratedDesign.elements.logo.position).toBe('left')
    expect(hydratedDesign.roleStyle.cardStyle).toBe('soft-tint')
    expect(hydratedDesign.veilOpacity).toBeNull()
    expect(hydratedDesign.veilMarginScale).toBe(1)

    const hydratedDraft = hydrateMakerDraft({
      ...legacy,
      version: undefined,
      design: partialDesign as MakerDesignConfig,
    })
    expect(hydratedDraft.version).toBe('')
    expect(hydratedDraft.design.roleStyle.semanticHighlight).toBe(true)

    const tokens = tokenizeAbilityText('在你的首个夜晚，你会得知一名善良的镇民是否中毒。[+2 外来者]')
    expect(tokens.some((t) => t.tone === 'night' && t.text === '首个夜晚')).toBe(true)
    expect(tokens.some((t) => t.tone === 'good' && t.text === '善良')).toBe(true)
    expect(tokens.some((t) => t.tone === 'good' && t.text === '镇民')).toBe(true)
    expect(tokens.some((t) => t.tone === 'status' && t.text === '中毒')).toBe(true)
    expect(tokens.some((t) => t.tone === 'setup' && t.text === '[+2 外来者]')).toBe(true)

    const boosted = computeAutoFitMetrics(legacy.roles, {
      ...DEFAULT_MAKER_DESIGN,
      roleStyle: { ...DEFAULT_MAKER_DESIGN.roleStyle, abilitySizeDelta: 4.5, nameSizeDelta: 4 },
    })
    expect(boosted.nameFontSize).toBeGreaterThan(boosted.fontSize)
    expect(boosted.estimatedOverflow).toBe(true)
  })

  it('hydrates new ornament, role icon, divider, stroke, and night strip configs and resolves defaults across all 50 themes', () => {
    const partial = hydrateMakerDesign({ themeId: 'fantasy-steampunk' } as Partial<MakerDesignConfig>)
    expect(partial.patternId).toBe('auto')
    expect(partial.ornament.cornerId).toBe('auto')
    expect(partial.ornament.borderLine).toBe('auto')
    expect(partial.ornament.applyToBack).toBe(true)
    expect(partial.ornament.bleedOverNightStrips).toBe(true)
    expect(partial.ornament.artSize).toBe(188)
    expect(partial.ornament.artInset).toBe(0)
    expect(partial.ornament.customCornerUrl).toBe('')
    expect(partial.ornament.customOverlayUrl).toBe('')
    expect(DEFAULT_MAKER_DESIGN.ornament.artInset).toBe(0)

    const legacyPre36 = hydrateMakerDesign({
      ornament: { cornerId: 'auto', borderLine: 'auto', size: 42, inset: 10, opacity: 72, color: '', applyToBack: true },
    } as Partial<MakerDesignConfig>)
    expect(legacyPre36.ornament.inset).toBe(10)
    expect(legacyPre36.ornament.artInset).toBe(0)

    const legacyPost36 = hydrateMakerDesign({
      ornament: {
        cornerId: 'art-astral-compass',
        borderLine: 'none',
        size: 42,
        artSize: 188,
        inset: 10,
        opacity: 96,
        color: '',
        applyToBack: true,
        bleedOverNightStrips: true,
        customCornerUrl: '',
        customOverlayUrl: '',
      },
    } as Partial<MakerDesignConfig>)
    expect(legacyPost36.ornament.artInset).toBe(0)

    expect(
      hydrateMakerDesign({ ornament: { artInset: -6 } } as unknown as Partial<MakerDesignConfig>).ornament.artInset,
    ).toBe(-6)
    expect(
      hydrateMakerDesign({ ornament: { artInset: -99 } } as unknown as Partial<MakerDesignConfig>).ornament.artInset,
    ).toBe(-24)
    expect(
      hydrateMakerDesign({ ornament: { artInset: 99 } } as unknown as Partial<MakerDesignConfig>).ornament.artInset,
    ).toBe(24)
    expect(partial.roleStyle.showIcons).toBe(true)
    expect(partial.roleStyle.iconFrame).toBe('none')
    expect(partial.roleStyle.dividerAlign).toBe('left')
    expect(partial.roleStyle.dividerCustomLabels).toEqual({})
    expect(partial.roleStyle.factionColorOverrides).toEqual({})
    expect(partial.titleArt.strokeWidth).toBe(0)
    expect(partial.nightOrder.stripStyle).toBe('solid')
    expect(partial.nightOrder.showFirstNightStrip).toBe(true)
    expect(partial.nightOrder.showOtherNightStrip).toBe(true)
    expect(partial.nightOrder.hiddenFirstNightIds).toEqual([])

    expect(MAKER_ILLUSTRATED_ORNAMENTS).toHaveLength(12)
    for (const item of MAKER_ILLUSTRATED_ORNAMENTS) {
      const fullPath = path.resolve(process.cwd(), 'public', 'maker-ornaments', item.file)
      expect(fs.existsSync(fullPath), `Missing corner ornament WebP: ${fullPath}`).toBe(true)
      const buf = fs.readFileSync(fullPath)
      expect(buf.subarray(0, 4).toString('ascii')).toBe('RIFF')
      expect(buf.subarray(8, 12).toString('ascii')).toBe('WEBP')
    }

    for (const theme of MAKER_THEMES) {
      const hasBg = Boolean(theme.imageFile)
      const def = resolveThemeDefaultOrnament(theme, hasBg)
      if (theme.category === 'minimal') {
        expect(['none', 'single', 'double']).toContain(def.borderLine)
        expect(['none', 'art-deco']).toContain(def.cornerId)
      } else {
        expect(isIllustratedCornerOrnament(def.cornerId)).toBe(true)
        expect(def.borderLine).toBe('none')
        expect(def.defaultOpacity).toBe(96)
      }
    }

    const steampunk = MAKER_THEMES.find((t) => t.id === 'fantasy-steampunk')!
    expect(resolveThemeDefaultOrnament(steampunk, true).cornerId).toBe('art-rust-clockwork')
  })

  it('filters hidden entries, toggles system markers, and adjusts autoFit for single/wide night strips', () => {
    const tb = buildDraftFromPreset('tb')
    const firstCandidates = computeAllNightOrderCandidates(tb.roles)
    const firstId = firstCandidates.firstNight[0]!.id
    const secondId = firstCandidates.firstNight[1]!.id

    const strips = computeNightOrderStrips(tb.roles, {
      showDusk: false,
      showDawn: false,
      showMinionInfo: false,
      showDemonInfo: false,
      hiddenFirstNightIds: [firstId],
      customFirstNightOrder: [secondId],
    })
    expect(strips.firstNight.some((e) => e.kind === 'dusk')).toBe(false)
    expect(strips.firstNight.some((e) => e.kind === 'dawn')).toBe(false)
    expect(strips.firstNight.some((e) => e.kind === 'minion-info')).toBe(false)
    expect(strips.firstNight.some((e) => e.kind === 'demon-info')).toBe(false)
    expect(strips.firstNight.some((e) => e.id === firstId)).toBe(false)
    expect(strips.firstNight[0]?.id).toBe(secondId)

    const noIconFit = computeAutoFitMetrics(tb.roles, {
      ...DEFAULT_MAKER_DESIGN,
      roleStyle: { ...DEFAULT_MAKER_DESIGN.roleStyle, showIcons: false },
    })
    expect(noIconFit.iconSize).toBe(0)

    const singleStripFit = computeAutoFitMetrics(tb.roles, {
      ...DEFAULT_MAKER_DESIGN,
      nightOrder: { ...DEFAULT_MAKER_DESIGN.nightOrder, showOtherNightStrip: false, stripWidth: 44 },
    })
    expect(singleStripFit.estimatedOverflow).toBe(false)
  })

  it('ships 8 full-page frames × 4 WebP files within unified safe boxes and resolves layout consistently', () => {
    expect(MAKER_FRAME_ARTS).toHaveLength(8)
    for (const spec of MAKER_FRAME_ARTS) {
      const thumbPath = path.resolve(process.cwd(), 'public', 'maker-frames', spec.thumb)
      expect(fs.existsSync(thumbPath), `Missing thumb WebP: ${thumbPath}`).toBe(true)
      const tbuf = fs.readFileSync(thumbPath)
      expect(tbuf.subarray(0, 4).toString('ascii')).toBe('RIFF')
      expect(tbuf.subarray(8, 12).toString('ascii')).toBe('WEBP')

      for (const variant of ['a4', 'mobile', 'wide'] as const) {
        const vSpec = spec.variants[variant]
        const fullPath = path.resolve(process.cwd(), 'public', 'maker-frames', vSpec.file)
        expect(fs.existsSync(fullPath), `Missing frame WebP: ${fullPath}`).toBe(true)
        const buf = fs.readFileSync(fullPath)
        expect(buf.subarray(0, 4).toString('ascii')).toBe('RIFF')
        expect(buf.subarray(8, 12).toString('ascii')).toBe('WEBP')

        const limit = MAKER_FRAME_UNIFIED_SAFE[variant]
        expect(vSpec.safe.top, `${spec.id}/${variant} top`).toBeLessThanOrEqual(limit.top + 4)
        expect(vSpec.safe.right, `${spec.id}/${variant} right`).toBeLessThanOrEqual(limit.right + 4)
        expect(vSpec.safe.bottom, `${spec.id}/${variant} bottom`).toBeLessThanOrEqual(limit.bottom + 4)
        expect(vSpec.safe.left, `${spec.id}/${variant} left`).toBeLessThanOrEqual(limit.left + 4)
      }
    }

    // Unified safe box invariance: any two frames produce identical strip & contentInset
    const a4Dims = { widthPx: 794, heightPx: 1123 }
    const l1 = resolveSheetFrameLayout(
      { ...DEFAULT_MAKER_DESIGN, frame: { mode: 'frame', frameId: 'frame-fog-clocktower', thickness: 100, opacity: 100 } },
      a4Dims,
    )
    const l2 = resolveSheetFrameLayout(
      { ...DEFAULT_MAKER_DESIGN, frame: { mode: 'frame', frameId: 'frame-baroque-gilt', thickness: 100, opacity: 100 } },
      a4Dims,
    )
    expect(l1.strip).toEqual({ x: 0, top: 112, bottom: 104, legacyClearance: false })
    expect(l1.strip).toEqual(l2.strip)
    expect(l1.contentInset).toEqual(l2.contentInset)
    expect(l1.contentInset.left).toBeGreaterThanOrEqual(l1.frameInset.left + 8)
    expect(l1.contentInset.right).toBeGreaterThanOrEqual(l1.frameInset.right + 8)

    // Thickness 120% shrinks safe box strictly inward and TB still fits without overflow
    const l120 = resolveSheetFrameLayout(
      { ...DEFAULT_MAKER_DESIGN, frame: { mode: 'frame', frameId: 'frame-fog-clocktower', thickness: 120, opacity: 100 } },
      a4Dims,
    )
    expect(l120.frameInset.top).toBeGreaterThan(l1.frameInset.top)
    expect(l120.frameInset.left).toBeGreaterThan(l1.frameInset.left)
    expect(l120.frameInset.bottom).toBeGreaterThan(l1.frameInset.bottom)
    expect(l120.strip.x).toBe(0)
    expect(l120.strip.top).toBeGreaterThan(l1.strip.top)
    expect(l120.strip.bottom).toBeGreaterThan(l1.strip.bottom)
    expect(l120.contentInset.left).toBeGreaterThanOrEqual(l120.frameInset.left + 8)
    expect(l120.contentInset.right).toBeGreaterThanOrEqual(l120.frameInset.right + 8)
    const tb = buildDraftFromPreset('tb')
    const tb120Fit = computeAutoFitMetrics(tb.roles, {
      ...DEFAULT_MAKER_DESIGN,
      frame: { mode: 'frame', frameId: 'frame-fog-clocktower', thickness: 120, opacity: 100 },
    })
    expect(tb120Fit.estimatedOverflow).toBe(false)

    // Manual strip offsets pass through verbatim
    const manualLayout = resolveSheetFrameLayout(
      {
        ...DEFAULT_MAKER_DESIGN,
        nightOrder: {
          ...DEFAULT_MAKER_DESIGN.nightOrder,
          stripPlacement: 'manual',
          stripOffsetX: 90,
          stripTop: 180,
          stripBottom: 140,
        },
      },
      a4Dims,
    )
    expect(manualLayout.strip).toEqual({ x: 90, top: 180, bottom: 140, legacyClearance: false })

    // Variant key & asset version query string
    expect(resolveFrameVariantKey({ widthPx: 794, heightPx: 1123 })).toBe('a4')
    expect(resolveFrameVariantKey({ widthPx: 750, heightPx: 1620 })).toBe('mobile')
    expect(resolveFrameVariantKey({ widthPx: 1400, heightPx: 900 })).toBe('wide')
    expect(resolveOrnamentImageUrl('art-astral-compass')).toContain('?v=')
    expect(resolveFrameImageUrl('frame-baroque-gilt', 'a4')).toContain('?v=')

    // Legacy draft hydration compatibility + clamping
    const oldAuto = hydrateMakerDesign({
      ornament: { cornerId: 'auto', borderLine: 'auto', size: 42, inset: 10, opacity: 72, color: '', applyToBack: true },
    } as Partial<MakerDesignConfig>)
    expect(oldAuto.frame.mode).toBe('auto')

    const oldExplicit = hydrateMakerDesign({
      ornament: { cornerId: 'art-winter-plum', borderLine: 'none', size: 42, inset: 10, opacity: 96, color: '', applyToBack: true },
    } as Partial<MakerDesignConfig>)
    expect(oldExplicit.frame.mode).toBe('corners')

    const oldNone = hydrateMakerDesign({
      ornament: { cornerId: 'none', borderLine: 'none', size: 42, inset: 10, opacity: 96, color: '', applyToBack: true },
    } as Partial<MakerDesignConfig>)
    expect(oldNone.frame.mode).toBe('corners')

    const oldCustom = hydrateMakerDesign({
      ornament: {
        cornerId: 'auto', borderLine: 'none', size: 42, artSize: 188, inset: 10, artInset: 0,
        opacity: 96, color: '', applyToBack: true, bleedOverNightStrips: true,
        customCornerUrl: 'data:image/png;base64,AAAA', customOverlayUrl: '',
      },
    } as Partial<MakerDesignConfig>)
    expect(oldCustom.frame.mode).toBe('corners')

    const clamped = hydrateMakerDesign({
      frame: { mode: 'frame', frameId: 'frame-baroque-gilt', thickness: 180, opacity: -20 },
      nightOrder: {
        ...DEFAULT_MAKER_DESIGN.nightOrder,
        stripPlacement: 'manual',
        stripOffsetX: 300,
        stripTop: -10,
        stripBottom: 999,
      },
    } as Partial<MakerDesignConfig>)
    expect(clamped.frame.thickness).toBe(120)
    expect(clamped.frame.opacity).toBe(0)
    expect(clamped.nightOrder.stripOffsetX).toBe(160)
    expect(clamped.nightOrder.stripTop).toBe(0)
    expect(clamped.nightOrder.stripBottom).toBe(480)

    // All 50 themes resolve valid default frame (cyber stays corners)
    for (const theme of MAKER_THEMES) {
      const def = resolveThemeDefaultFrame(theme)
      if (theme.category === 'cyber') {
        expect(def.mode).toBe('corners')
      } else {
        expect(def.mode).toBe('frame')
      }
    }
  })
})
