import { describe, expect, it } from 'vitest'
import {
  buildFeedbackUploadUrl,
  formatFeedbackContextSummary,
  getFeedbackCategoryLabel,
  getFeedbackStatusLabel,
  MAX_FEEDBACK_IMAGES,
  validateFeedbackDraft,
} from './feedbackContent'

describe('feedbackContent pure domain helpers', () => {
  it('validates draft content, contact, and screenshot count limits', () => {
    expect(validateFeedbackDraft({ content: 'abcd' })).toEqual({
      ok: false,
      code: 'contentTooShort',
    })
    expect(
      validateFeedbackDraft({ content: 'x'.repeat(2001) }),
    ).toEqual({ ok: false, code: 'contentTooLong' })
    expect(
      validateFeedbackDraft({
        content: 'valid text',
        contact: 'c'.repeat(121),
      }),
    ).toEqual({ ok: false, code: 'contactTooLong' })
    expect(
      validateFeedbackDraft({
        content: 'valid text',
        imageCount: MAX_FEEDBACK_IMAGES + 1,
      }),
    ).toEqual({ ok: false, code: 'tooManyImages' })
    expect(
      validateFeedbackDraft({
        content: '  导出长图时手机端偏移  ',
        contact: '  wechat  ',
        imageCount: 2,
      }),
    ).toEqual({
      ok: true,
      content: '导出长图时手机端偏移',
      contact: 'wechat',
    })
  })

  it('localizes category & status labels and formats screenshot URL & context', () => {
    expect(getFeedbackCategoryLabel('bug', 'zh-CN')).toBe('Bug 反馈')
    expect(getFeedbackCategoryLabel('role_rule', 'en')).toBe('Role / Script')
    expect(getFeedbackStatusLabel('planned', 'zh-CN')).toBe('已采纳')
    expect(getFeedbackStatusLabel('resolved', 'en')).toBe('Resolved')
    expect(buildFeedbackUploadUrl('abc-123.png')).toBe(
      '/api/admin/feedback/uploads/abc-123.png',
    )
    expect(
      formatFeedbackContextSummary({
        route: '/matches/1',
        locale: 'zh-CN',
        viewport: '1440x900',
      }),
    ).toBe('/matches/1 · zh-CN · 1440x900')
    expect(formatFeedbackContextSummary(null)).toBe('')
  })
})
