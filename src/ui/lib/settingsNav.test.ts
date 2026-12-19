import { describe, expect, it } from 'vitest'
import {
  resolveSettingsSectionFromHash,
  SETTINGS_SECTIONS,
} from './settingsNav'

describe('settingsNav', () => {
  it('defines all eight canonical settings sections', () => {
    expect(SETTINGS_SECTIONS.map((s) => s.id)).toEqual([
      'recording',
      'motion',
      'shortcuts',
      'scripts',
      'awards',
      'backup',
      'seating',
      'export-style',
    ])
  })

  it('resolves canonical anchors and section aliases with or without #', () => {
    expect(resolveSettingsSectionFromHash('#seating-defaults')).toBe('seating')
    expect(resolveSettingsSectionFromHash('seating-defaults')).toBe('seating')
    expect(resolveSettingsSectionFromHash('#settings-seating-heading')).toBe(
      'seating',
    )
    expect(resolveSettingsSectionFromHash('#export-style')).toBe('export-style')
    expect(resolveSettingsSectionFromHash('#settings-export-style-heading')).toBe(
      'export-style',
    )
    expect(resolveSettingsSectionFromHash('#settings-backup-heading')).toBe(
      'backup',
    )
    expect(resolveSettingsSectionFromHash('#motion')).toBe('motion')
    expect(resolveSettingsSectionFromHash('#shortcuts')).toBe('shortcuts')
    expect(resolveSettingsSectionFromHash('#script-library')).toBe('scripts')
    expect(resolveSettingsSectionFromHash('#settings-scripts-heading')).toBe(
      'scripts',
    )
    expect(resolveSettingsSectionFromHash('#awards')).toBe('awards')
    expect(resolveSettingsSectionFromHash('#settings-awards-heading')).toBe(
      'awards',
    )
    expect(resolveSettingsSectionFromHash('#settings-awards-section')).toBe(
      'awards',
    )
  })

  it('falls back to recording for empty or unknown hashes', () => {
    expect(resolveSettingsSectionFromHash('')).toBe('recording')
    expect(resolveSettingsSectionFromHash('#')).toBe('recording')
    expect(resolveSettingsSectionFromHash('#unknown-anchor')).toBe('recording')
  })
})
