import { getCurrentLocale, type AppLocale } from '@/i18n'

/**
 * Actions available in「添加自定义文本」between 行动者 and 目标.
 * Add new rows here — UI reads this list; do not hard-code options in the modal.
 */
export interface CustomTextActionDef {
  id: string
  /** Concise Chinese verb shown in the dropdown while composing; output conjugation adds「了」/ punctuation automatically. */
  label: string
  /** English verb label for English UI / logs. */
  labelEn: string
}

export const CUSTOM_TEXT_ACTIONS: CustomTextActionDef[] = [
  { id: 'learn', label: '得知', labelEn: 'learned' },
  { id: 'choose', label: '选择', labelEn: 'chose' },
  { id: 'death', label: '死亡', labelEn: 'died' },
  { id: 'revive', label: '复活', labelEn: 'was resurrected' },
  { id: 'poison', label: '中毒', labelEn: 'became poisoned' },
  { id: 'drunk', label: '醉酒', labelEn: 'became drunk' },
  { id: 'mad', label: '疯狂', labelEn: 'became mad' },
  { id: 'check', label: '查看', labelEn: 'checked' },
  { id: 'guess', label: '猜测', labelEn: 'guessed' },
  { id: 'claim', label: '声称', labelEn: 'claimed' },
  { id: 'private-chat', label: '与X私聊', labelEn: 'chatted with' },
  { id: 'visit-storyteller', label: '拜访说书人', labelEn: 'visited the Storyteller' },
]

export function getCustomTextActionLabel(
  action: Pick<CustomTextActionDef, 'label' | 'labelEn'>,
  locale?: AppLocale,
): string {
  return (locale ?? getCurrentLocale()) === 'en' ? action.labelEn : action.label
}

export const CustomTextActionRegistry = {
  list(): CustomTextActionDef[] {
    return [...CUSTOM_TEXT_ACTIONS]
  },
  get(id: string): CustomTextActionDef | undefined {
    return CUSTOM_TEXT_ACTIONS.find((a) => a.id === id)
  },
}
