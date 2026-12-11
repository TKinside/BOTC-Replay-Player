/**
 * Pure navigation metadata and hash resolution for the categorized `/settings`
 * workbench. No React or DOM access.
 */

export type SettingsSectionId =
  | 'recording'
  | 'motion'
  | 'shortcuts'
  | 'scripts'
  | 'backup'
  | 'seating'
  | 'export-style'

export interface SettingsSectionMeta {
  id: SettingsSectionId
  label: string
  shortDesc: string
  hash: string
}

export const SETTINGS_SECTIONS: readonly SettingsSectionMeta[] = [
  {
    id: 'recording',
    label: '记录录入体验',
    shortDesc: '防误触提交、夜序连录、数字快选',
    hash: '#settings-recording-heading',
  },
  {
    id: 'motion',
    label: '界面动效',
    shortDesc: '动效强度、开场动画开关与预览',
    hash: '#settings-motion-section',
  },
  {
    id: 'shortcuts',
    label: '桌面快捷键',
    shortDesc: '日志页与录单弹窗按键绑定',
    hash: '#settings-shortcuts-section',
  },
  {
    id: 'scripts',
    label: '剧本库',
    shortDesc: '管理个人常用剧本与内置官方目录',
    hash: '#script-library',
  },
  {
    id: 'backup',
    label: '备份与恢复',
    shortDesc: '导出与导入全部对局与设置',
    hash: '#settings-backup-heading',
  },
  {
    id: 'seating',
    label: '圆桌与阶段',
    shortDesc: '默认座位数、命名格式与起始阶段',
    hash: '#seating-defaults',
  },
  {
    id: 'export-style',
    label: '导出与日志',
    shortDesc: '长图尺寸、主题、说书人签名与密度',
    hash: '#export-style',
  },
] as const

const HASH_ALIAS_MAP: Readonly<Record<string, SettingsSectionId>> = {
  recording: 'recording',
  'settings-recording-heading': 'recording',
  motion: 'motion',
  'settings-motion-heading': 'motion',
  'settings-motion-section': 'motion',
  shortcuts: 'shortcuts',
  'settings-shortcuts-heading': 'shortcuts',
  'settings-shortcuts-section': 'shortcuts',
  scripts: 'scripts',
  'script-library': 'scripts',
  'settings-scripts-heading': 'scripts',
  'settings-scripts-section': 'scripts',
  backup: 'backup',
  'settings-backup-heading': 'backup',
  seating: 'seating',
  'seating-defaults': 'seating',
  'settings-seating-heading': 'seating',
  'settings-seating-section': 'seating',
  'export-style': 'export-style',
  'settings-export-style-heading': 'export-style',
  'settings-export-style-section': 'export-style',
}

/** Resolves a URL hash (with or without leading `#`) to a settings section id. */
export function resolveSettingsSectionFromHash(
  rawHash: string,
): SettingsSectionId {
  const clean = rawHash.trim().replace(/^#/, '').toLowerCase()
  if (!clean) return 'recording'
  return HASH_ALIAS_MAP[clean] ?? 'recording'
}
