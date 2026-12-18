import { getCurrentLocale, type AppLocale } from '@/i18n'

export const FEEDBACK_CATEGORIES = [
  'bug',
  'suggestion',
  'role_rule',
  'other',
] as const

export type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number]

export const FEEDBACK_STATUSES = [
  'new',
  'reviewing',
  'planned',
  'resolved',
  'closed',
] as const

export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number]

export const MIN_FEEDBACK_CONTENT_LENGTH = 5
export const MAX_FEEDBACK_CONTENT_LENGTH = 2000
export const MAX_FEEDBACK_CONTACT_LENGTH = 120
export const MAX_FEEDBACK_ADMIN_NOTE_LENGTH = 2000
export const MAX_FEEDBACK_IMAGES = 3

export interface FeedbackAttachmentItem {
  filename: string
  mime: string
  size: number
}

export interface FeedbackContextSnapshot {
  route?: string
  locale?: string
  viewport?: string
  userAgent?: string
}

export interface FeedbackItem {
  id: string
  category: FeedbackCategory
  content: string
  contact: string | null
  attachments: FeedbackAttachmentItem[]
  context: FeedbackContextSnapshot | null
  status: FeedbackStatus
  adminNote: string | null
  createdAt: string
  updatedAt: string
}

export interface FeedbackCounts {
  total: number
  new: number
  reviewing: number
  planned: number
  resolved: number
  closed: number
}

export interface FeedbackSubmitPayload {
  category: FeedbackCategory
  content: string
  contact?: string
  images?: string[]
  context?: FeedbackContextSnapshot
  website?: string
}

export interface AdminFeedbackPatchPayload {
  status?: FeedbackStatus
  adminNote?: string | null
}

export type FeedbackDraftValidationError =
  | 'contentTooShort'
  | 'contentTooLong'
  | 'contactTooLong'
  | 'tooManyImages'

export function validateFeedbackDraft(input: {
  content: string
  contact?: string
  imageCount?: number
}):
  | { ok: true; content: string; contact: string }
  | { ok: false; code: FeedbackDraftValidationError } {
  const content = input.content.trim()
  if (content.length < MIN_FEEDBACK_CONTENT_LENGTH) {
    return { ok: false, code: 'contentTooShort' }
  }
  if (content.length > MAX_FEEDBACK_CONTENT_LENGTH) {
    return { ok: false, code: 'contentTooLong' }
  }
  const contact = (input.contact ?? '').trim()
  if (contact.length > MAX_FEEDBACK_CONTACT_LENGTH) {
    return { ok: false, code: 'contactTooLong' }
  }
  if ((input.imageCount ?? 0) > MAX_FEEDBACK_IMAGES) {
    return { ok: false, code: 'tooManyImages' }
  }
  return { ok: true, content, contact }
}

export function getFeedbackCategoryLabel(
  category: FeedbackCategory,
  locale?: AppLocale,
): string {
  const isEn = (locale ?? getCurrentLocale()) === 'en'
  switch (category) {
    case 'bug':
      return isEn ? 'Bug Report' : 'Bug 反馈'
    case 'suggestion':
      return isEn ? 'Suggestion' : '功能建议'
    case 'role_rule':
      return isEn ? 'Role / Script' : '角色与规则'
    case 'other':
      return isEn ? 'Other' : '其他交流'
  }
}

export function getFeedbackStatusLabel(
  status: FeedbackStatus,
  locale?: AppLocale,
): string {
  const isEn = (locale ?? getCurrentLocale()) === 'en'
  switch (status) {
    case 'new':
      return isEn ? 'New' : '待处理'
    case 'reviewing':
      return isEn ? 'Reviewing' : '处理中'
    case 'planned':
      return isEn ? 'Planned' : '已采纳'
    case 'resolved':
      return isEn ? 'Resolved' : '已解决'
    case 'closed':
      return isEn ? 'Closed' : '已忽略'
  }
}

export function buildFeedbackUploadUrl(filename: string): string {
  return `/api/admin/feedback/uploads/${encodeURIComponent(filename)}`
}

export function formatFeedbackContextSummary(
  ctx: FeedbackContextSnapshot | null | undefined,
): string {
  if (!ctx) return ''
  const parts: string[] = []
  if (ctx.route) parts.push(ctx.route)
  if (ctx.locale) parts.push(ctx.locale)
  if (ctx.viewport) parts.push(ctx.viewport)
  return parts.join(' · ')
}
