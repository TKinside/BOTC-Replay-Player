import type zhCommon from './locales/zh-CN/common.json'
import type zhHome from './locales/zh-CN/home.json'
import type zhStats from './locales/zh-CN/stats.json'
import type zhSettings from './locales/zh-CN/settings.json'
import type zhAdmin from './locales/zh-CN/admin.json'
import type zhEditor from './locales/zh-CN/editor.json'
import type zhComposer from './locales/zh-CN/composer.json'
import type zhExport from './locales/zh-CN/export.json'
import type zhImport from './locales/zh-CN/import.json'
import type zhMaker from './locales/zh-CN/maker.json'

import type enCommon from './locales/en/common.json'
import type enHome from './locales/en/home.json'
import type enStats from './locales/en/stats.json'
import type enSettings from './locales/en/settings.json'
import type enAdmin from './locales/en/admin.json'
import type enEditor from './locales/en/editor.json'
import type enComposer from './locales/en/composer.json'
import type enExport from './locales/en/export.json'
import type enImport from './locales/en/import.json'
import type enMaker from './locales/en/maker.json'

export interface AppI18nResources {
  common: typeof zhCommon
  home: typeof zhHome
  stats: typeof zhStats
  settings: typeof zhSettings
  admin: typeof zhAdmin
  editor: typeof zhEditor
  composer: typeof zhComposer
  export: typeof zhExport
  import: typeof zhImport
  maker: typeof zhMaker
}

type KeyShape<T> = T extends string
  ? string
  : T extends Record<string, unknown>
    ? { [K in keyof T]: KeyShape<T[K]> }
    : T

type AssertBidirectionalMatch<A, B> = [A] extends [KeyShape<B>]
  ? [B] extends [KeyShape<A>]
    ? true
    : false
  : false

type AssertAllTrue<T extends readonly true[]> = T

/** Compile-time bidirectional key parity check between `zh-CN` and `en` bundles. */
export type VerifyEnMatchesZh = AssertAllTrue<
  [
    AssertBidirectionalMatch<typeof enCommon, typeof zhCommon>,
    AssertBidirectionalMatch<typeof enHome, typeof zhHome>,
    AssertBidirectionalMatch<typeof enStats, typeof zhStats>,
    AssertBidirectionalMatch<typeof enSettings, typeof zhSettings>,
    AssertBidirectionalMatch<typeof enAdmin, typeof zhAdmin>,
    AssertBidirectionalMatch<typeof enEditor, typeof zhEditor>,
    AssertBidirectionalMatch<typeof enComposer, typeof zhComposer>,
    AssertBidirectionalMatch<typeof enExport, typeof zhExport>,
    AssertBidirectionalMatch<typeof enImport, typeof zhImport>,
    AssertBidirectionalMatch<typeof enMaker, typeof zhMaker>,
  ]
>

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'common'
    resources: AppI18nResources
  }
}
