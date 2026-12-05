/**
 * Actions available in「添加自定义文本」between 行动者 and 目标.
 * Add new rows here — UI reads this list; do not hard-code options in the modal.
 */
export interface CustomTextActionDef {
  id: string
  /** Concise Chinese verb shown in the dropdown while composing; output conjugation adds「了」/ punctuation automatically. */
  label: string
}

export const CUSTOM_TEXT_ACTIONS: CustomTextActionDef[] = [
  { id: 'learn', label: '得知' },
  { id: 'choose', label: '选择' },
  { id: 'death', label: '死亡' },
  { id: 'revive', label: '复活' },
  { id: 'poison', label: '中毒' },
  { id: 'drunk', label: '醉酒' },
  { id: 'mad', label: '疯狂' },
  { id: 'check', label: '查看' },
  { id: 'guess', label: '猜测' },
  { id: 'claim', label: '声称' },
  { id: 'private-chat', label: '与X私聊' },
  { id: 'visit-storyteller', label: '拜访说书人' },
]

export const CustomTextActionRegistry = {
  list(): CustomTextActionDef[] {
    return [...CUSTOM_TEXT_ACTIONS]
  },
  get(id: string): CustomTextActionDef | undefined {
    return CUSTOM_TEXT_ACTIONS.find((a) => a.id === id)
  },
}
