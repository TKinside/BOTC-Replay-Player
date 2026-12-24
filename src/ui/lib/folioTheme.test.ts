import { describe, expect, it } from 'vitest'
import {
  resolveFolioBinding,
  type FolioBindingId,
  type FolioBindingPalette,
} from './folioTheme'
import type { UserGroupBadge } from '../../lib/accountContent'

const ALL_BINDING_IDS: readonly FolioBindingId[] = [
  'spruce',
  'crimson',
  'sapphire',
  'ochre',
  'charcoal',
]

const REQUIRED_PALETTE_FIELDS: readonly (keyof FolioBindingPalette)[] = [
  'id',
  'coverBg',
  'coverEdge',
  'spineBg',
  'foilInk',
  'foilBorder',
  'coverText',
  'coverMuted',
  'ribbonBg',
  'pocketBg',
]

describe('folioTheme', () => {
  it('maps each user group tone to its canonical binding palette regardless of seed', () => {
    const expected: Record<UserGroupBadge['tone'], FolioBindingId> = {
      sage: 'spruce',
      crimson: 'crimson',
      crystal: 'sapphire',
      brass: 'ochre',
      neutral: 'charcoal',
    }

    for (const [tone, bindingId] of Object.entries(expected) as Array<
      [UserGroupBadge['tone'], FolioBindingId]
    >) {
      const paletteA = resolveFolioBinding('storyteller-a', tone)
      const paletteB = resolveFolioBinding('different-seed', tone)
      expect(paletteA.id).toBe(bindingId)
      expect(paletteB).toEqual(paletteA)
    }
  })

  it('deterministically hashes seeds across all bindings when groupTone is omitted or null', () => {
    const first = resolveFolioBinding('alice_clocktower')
    const second = resolveFolioBinding('alice_clocktower', undefined)
    const third = resolveFolioBinding('alice_clocktower', null)
    expect(first).toEqual(second)
    expect(first).toEqual(third)

    const seen = new Set<FolioBindingId>()
    for (let i = 0; i < 64; i += 1) {
      seen.add(resolveFolioBinding(`storyteller-${i}`).id)
    }
    for (const id of ALL_BINDING_IDS) {
      expect(seen.has(id)).toBe(true)
    }
  })

  it('treats seed hashing case-insensitively', () => {
    expect(resolveFolioBinding('RavenswoodKeeper')).toEqual(
      resolveFolioBinding('ravenswoodkeeper'),
    )
    expect(resolveFolioBinding('STORYTELLER_01')).toEqual(
      resolveFolioBinding('storyteller_01'),
    )
  })

  it('handles empty seed gracefully with a deterministic palette', () => {
    const emptyA = resolveFolioBinding('')
    const emptyB = resolveFolioBinding('', null)
    expect(ALL_BINDING_IDS).toContain(emptyA.id)
    expect(emptyA).toEqual(emptyB)
  })

  it('populates every palette field with non-empty values across all bindings', () => {
    const tones: readonly UserGroupBadge['tone'][] = [
      'sage',
      'crimson',
      'crystal',
      'brass',
      'neutral',
    ]

    for (const tone of tones) {
      const palette = resolveFolioBinding('check', tone)
      for (const field of REQUIRED_PALETTE_FIELDS) {
        const value = palette[field]
        expect(typeof value).toBe('string')
        expect(value.trim().length).toBeGreaterThan(0)
      }
    }
  })
})
