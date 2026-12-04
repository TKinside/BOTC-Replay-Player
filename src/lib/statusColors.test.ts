import { describe, expect, it } from 'vitest'
import {
  BUILTIN_STATUS_COLORS,
  buildCustomStatusColorMap,
  resolveCustomStatusColor,
} from './statusColors'

describe('statusColors', () => {
  it('assigns distinct colors for poisoned, drunk, and mad', () => {
    const colors = [
      BUILTIN_STATUS_COLORS.poisoned.text,
      BUILTIN_STATUS_COLORS.drunk.text,
      BUILTIN_STATUS_COLORS.mad.text,
    ]
    expect(new Set(colors).size).toBe(3)
  })

  it('assigns every distinct custom status in a match its own unique color without colliding with builtins', () => {
    const builtinTexts = new Set([
      BUILTIN_STATUS_COLORS.poisoned.text,
      BUILTIN_STATUS_COLORS.drunk.text,
      BUILTIN_STATUS_COLORS.mad.text,
    ])
    const labels = ['被保护', '红罗刹', '宿敌', '被迷住', '天敌', '守护']
    const colorMap = buildCustomStatusColorMap(labels)

    const assignedTexts = labels.map((l) => resolveCustomStatusColor(l, colorMap).text)
    expect(new Set(assignedTexts).size).toBe(labels.length)
    for (const color of assignedTexts) {
      expect(builtinTexts.has(color)).toBe(false)
    }
  })

  it('supports overflow custom statuses beyond the 10-hue curated palette with unique colors', () => {
    const labels = Array.from({ length: 14 }, (_, i) => `自定义状态${i + 1}`)
    const colorMap = buildCustomStatusColorMap(labels)
    const assignedTexts = labels.map((l) => resolveCustomStatusColor(l, colorMap).text)
    expect(new Set(assignedTexts).size).toBe(14)
  })

  it('falls back deterministically when no match color map is provided', () => {
    const c1 = resolveCustomStatusColor('红罗刹')
    const c2 = resolveCustomStatusColor('红罗刹')
    expect(c1).toEqual(c2)
  })
})
