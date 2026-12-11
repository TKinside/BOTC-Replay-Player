import { getCurrentLocale, type AppLocale } from '@/i18n'

export interface EventTypeDef {
  id: string
  label: string
  labelEn: string
  /** Optional copy template for quick entry. */
  template?: string
}

/**
 * EventTypeRegistry stub.
 * New types = schema + copy template + optional form (later).
 */
const EVENT_TYPES: EventTypeDef[] = [
  { id: 'nomination', label: '提名', labelEn: 'Nomination', template: '{actor}提名了{target}' },
  { id: 'execution', label: '处决', labelEn: 'Execution', template: '{target}被处决了' },
  { id: 'death', label: '死亡', labelEn: 'Death', template: '{target}死亡了' },
  { id: 'poison', label: '中毒', labelEn: 'Poisoned', template: '{target}中毒了' },
  { id: 'drunk', label: '醉酒', labelEn: 'Drunk', template: '{target}醉酒了' },
  { id: 'mad', label: '疯狂', labelEn: 'Mad', template: '{target}疯狂了' },
  { id: 'revive', label: '复活', labelEn: 'Revived', template: '{target}复活了' },
  { id: 'announce', label: '宣告', labelEn: 'Announce' },
  { id: 'ability', label: '能力', labelEn: 'Ability' },
  { id: 'custom', label: '自定义', labelEn: 'Custom' },
]

export const EventTypeRegistry = {
  list(): EventTypeDef[] {
    return [...EVENT_TYPES]
  },
  get(id: string): EventTypeDef | undefined {
    return EVENT_TYPES.find((t) => t.id === id)
  },
  getLabel(id: string, locale: AppLocale = getCurrentLocale()): string {
    const def = EVENT_TYPES.find((t) => t.id === id)
    if (!def) return id
    return locale === 'en' ? def.labelEn : def.label
  },
}
