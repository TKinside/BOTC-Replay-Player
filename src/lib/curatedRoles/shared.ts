import type { CustomQuickActionStep } from '@/domain'
import type { AppLocale } from '@/i18n'
import type {
  AbilitySuggestion,
  AbilitySuggestionContext,
} from '../abilitySuggestions'
import { isCustomQuickActionStatic } from '../customRoleQuickActions'
import type { WikiRoleMechanics } from '../wikiRoleIndex'

export interface CuratedRoleSpec {
  id: string
  edition: 'tb' | 'bmr' | 'snv' | 'exp' | 'traveler' | 'huadeng' | 'shanyu' | 'other'
  /** Optional fallback ability text for official variant roles absent from wikiRoleIndex.json. */
  fallbackAbility?: { zh: string; en: string }
  mechanics: Pick<WikiRoleMechanics, 'timing' | 'oncePerGame' | 'worksWhileDead'>
  buildSuggestions: (
    ctx: AbilitySuggestionContext,
    locale: AppLocale,
  ) => AbilitySuggestion[]
}

export function makeCuratedActionSuggestion(params: {
  id: string
  label: string
  hint: string
  badge: string
  icon: AbilitySuggestion['icon']
  template: string
  steps?: CustomQuickActionStep[]
  isStatic?: boolean
  oncePerGame?: boolean
  timingOverride?: AbilitySuggestion['timingOverride']
  worksWhileDeadOverride?: boolean
  allowInEndPhase?: boolean
  exemptFromOnceDemotion?: boolean
  statusEffect?: {
    target: 'actor' | 'target'
    kind: 'dead' | 'revived' | 'poisoned' | 'drunk' | 'mad'
  }
}): AbilitySuggestion {
  const hasSteps = Boolean(params.steps && params.steps.length > 0)
  const computedStatic = isCustomQuickActionStatic({
    template: params.template,
    ...(hasSteps ? { steps: params.steps } : {}),
  })
  const isStatic = computedStatic && params.isStatic !== false
  return {
    id: params.id,
    label: params.label,
    hint: params.hint,
    icon: params.icon,
    badge: params.badge,
    ...(params.timingOverride ? { timingOverride: params.timingOverride } : {}),
    ...(params.worksWhileDeadOverride !== undefined
      ? { worksWhileDeadOverride: params.worksWhileDeadOverride }
      : {}),
    ...(params.allowInEndPhase ? { allowInEndPhase: true } : {}),
    ...(params.exemptFromOnceDemotion
      ? { exemptFromOnceDemotion: true }
      : {}),
    action: {
      kind: 'custom-quick-action',
      actionId: params.id,
      label: params.label,
      template: params.template,
      isStatic,
      ...(params.oncePerGame ? { oncePerGame: true } : {}),
      ...(params.statusEffect ? { statusEffect: params.statusEffect } : {}),
      ...(hasSteps ? { steps: params.steps } : {}),
    },
  }
}
