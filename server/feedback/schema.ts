import { MAX_UPLOAD_BYTES } from '../announcements/uploads.ts'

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

export interface FeedbackAttachment {
  filename: string
  mime: string
  size: number
}

export interface FeedbackContext {
  route?: string
  locale?: string
  viewport?: string
  userAgent?: string
}

export interface FeedbackRecord {
  id: string
  category: FeedbackCategory
  content: string
  contact: string | null
  attachments: FeedbackAttachment[]
  context: FeedbackContext | null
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

export interface ValidatedFeedbackSubmission {
  category: FeedbackCategory
  content: string
  contact: string | null
  context: FeedbackContext | null
  imageBuffers: Buffer[]
}

export type FeedbackSubmissionResult =
  | { ok: true; honeypot: true }
  | { ok: true; honeypot: false; value: ValidatedFeedbackSubmission }
  | { ok: false; status: number; error: string }

export interface AdminFeedbackPatch {
  status?: FeedbackStatus
  adminNote?: string | null
}

export type AdminFeedbackPatchResult =
  | { ok: true; value: AdminFeedbackPatch }
  | { ok: false; status: number; error: string }

const DATA_URL_IMAGE_RE =
  /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=]+)$/i

const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function sanitizeOptionalField(raw: unknown, maxLen: number): string | undefined {
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  return trimmed.length > maxLen ? trimmed.slice(0, maxLen) : trimmed
}

function parseFeedbackContext(raw: unknown): FeedbackContext | null {
  if (raw === undefined || raw === null) return null
  if (!isRecord(raw)) return null
  const ctx: FeedbackContext = {}
  const route = sanitizeOptionalField(raw.route, 200)
  const locale = sanitizeOptionalField(raw.locale, 16)
  const viewport = sanitizeOptionalField(raw.viewport, 32)
  const userAgent = sanitizeOptionalField(raw.userAgent, 300)
  if (route) ctx.route = route
  if (locale) ctx.locale = locale
  if (viewport) ctx.viewport = viewport
  if (userAgent) ctx.userAgent = userAgent
  return Object.keys(ctx).length > 0 ? ctx : null
}

function decodeBase64DataUrl(
  rawUrl: unknown,
): { ok: true; buffer: Buffer } | { ok: false; status: number; error: string } {
  if (typeof rawUrl !== 'string') {
    return { ok: false, status: 400, error: '附图格式无效，仅支持图片文件' }
  }
  const trimmed = rawUrl.trim()
  const match = DATA_URL_IMAGE_RE.exec(trimmed)
  if (!match || !match[1]) {
    return {
      ok: false,
      status: 400,
      error: '附图必须为 PNG、JPEG、WebP 或 GIF 图片',
    }
  }
  const b64 = match[1]
  if (b64.length % 4 !== 0 || !BASE64_RE.test(b64)) {
    return { ok: false, status: 400, error: '附图编码格式损坏' }
  }
  const approxBytes = Math.floor((b64.length * 3) / 4)
  if (approxBytes > MAX_UPLOAD_BYTES + 16) {
    return { ok: false, status: 413, error: '单张截图不能超过 2MB' }
  }
  const buffer = Buffer.from(b64, 'base64')
  if (buffer.byteLength === 0) {
    return { ok: false, status: 400, error: '上传图片不能为空' }
  }
  if (buffer.byteLength > MAX_UPLOAD_BYTES) {
    return { ok: false, status: 413, error: '单张截图不能超过 2MB' }
  }
  return { ok: true, buffer }
}

/** Validate a public user feedback submission payload before disk writes or DB insertion. */
export function validateFeedbackSubmission(raw: unknown): FeedbackSubmissionResult {
  if (!isRecord(raw)) {
    return { ok: false, status: 400, error: '请求体必须为 JSON 对象' }
  }

  if (typeof raw.website === 'string' && raw.website.trim().length > 0) {
    return { ok: true, honeypot: true }
  }

  const category = raw.category
  if (
    typeof category !== 'string' ||
    !(FEEDBACK_CATEGORIES as readonly string[]).includes(category)
  ) {
    return { ok: false, status: 400, error: '反馈分类无效' }
  }

  const content = typeof raw.content === 'string' ? raw.content.trim() : ''
  if (content.length < MIN_FEEDBACK_CONTENT_LENGTH) {
    return {
      ok: false,
      status: 400,
      error: `反馈正文至少需要 ${MIN_FEEDBACK_CONTENT_LENGTH} 个字符`,
    }
  }
  if (content.length > MAX_FEEDBACK_CONTENT_LENGTH) {
    return {
      ok: false,
      status: 400,
      error: `反馈正文不能超过 ${MAX_FEEDBACK_CONTENT_LENGTH} 个字符`,
    }
  }

  if (
    raw.contact !== undefined &&
    raw.contact !== null &&
    typeof raw.contact !== 'string'
  ) {
    return { ok: false, status: 400, error: '联系方式格式无效' }
  }
  const contactTrimmed =
    typeof raw.contact === 'string' ? raw.contact.trim() : ''
  if (contactTrimmed.length > MAX_FEEDBACK_CONTACT_LENGTH) {
    return {
      ok: false,
      status: 400,
      error: `联系方式不能超过 ${MAX_FEEDBACK_CONTACT_LENGTH} 个字符`,
    }
  }

  const imageBuffers: Buffer[] = []
  if (raw.images !== undefined && raw.images !== null) {
    if (!Array.isArray(raw.images)) {
      return { ok: false, status: 400, error: '附图列表格式无效' }
    }
    if (raw.images.length > MAX_FEEDBACK_IMAGES) {
      return {
        ok: false,
        status: 400,
        error: `最多上传 ${MAX_FEEDBACK_IMAGES} 张截图`,
      }
    }
    for (const item of raw.images) {
      const decoded = decodeBase64DataUrl(item)
      if (!decoded.ok) return decoded
      imageBuffers.push(decoded.buffer)
    }
  }

  return {
    ok: true,
    honeypot: false,
    value: {
      category: category as FeedbackCategory,
      content,
      contact: contactTrimmed ? contactTrimmed : null,
      context: parseFeedbackContext(raw.context),
      imageBuffers,
    },
  }
}

/** Validate admin status/note update payload. */
export function validateAdminFeedbackPatch(raw: unknown): AdminFeedbackPatchResult {
  if (!isRecord(raw)) {
    return { ok: false, status: 400, error: '请求体必须为 JSON 对象' }
  }

  const patch: AdminFeedbackPatch = {}
  if (raw.status !== undefined) {
    if (
      typeof raw.status !== 'string' ||
      !(FEEDBACK_STATUSES as readonly string[]).includes(raw.status)
    ) {
      return { ok: false, status: 400, error: '反馈状态无效' }
    }
    patch.status = raw.status as FeedbackStatus
  }

  if (raw.adminNote !== undefined) {
    if (raw.adminNote !== null && typeof raw.adminNote !== 'string') {
      return { ok: false, status: 400, error: '管理员备注格式无效' }
    }
    const note = typeof raw.adminNote === 'string' ? raw.adminNote.trim() : ''
    if (note.length > MAX_FEEDBACK_ADMIN_NOTE_LENGTH) {
      return {
        ok: false,
        status: 400,
        error: `管理员备注不能超过 ${MAX_FEEDBACK_ADMIN_NOTE_LENGTH} 个字符`,
      }
    }
    patch.adminNote = note ? note : null
  }

  if (patch.status === undefined && patch.adminNote === undefined) {
    return { ok: false, status: 400, error: '请至少修改状态或备注中的一项' }
  }

  return { ok: true, value: patch }
}
