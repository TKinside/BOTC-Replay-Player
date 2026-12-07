export type AnnouncementKind = 'changelog' | 'maintenance' | 'notice'

export type AnnouncementStatus = 'draft' | 'published'

export type TiptapMark =
  | { type: 'bold' }
  | { type: 'link'; attrs: { href: string } }

export interface TiptapNode {
  type:
    | 'paragraph'
    | 'heading'
    | 'bulletList'
    | 'orderedList'
    | 'listItem'
    | 'hardBreak'
    | 'image'
    | 'text'
  attrs?: Record<string, unknown>
  content?: TiptapNode[]
  marks?: TiptapMark[]
  text?: string
}

export interface TiptapDoc {
  type: 'doc'
  content?: TiptapNode[]
}

export interface AnnouncementRecord {
  id: string
  title: string
  body: TiptapDoc
  kind: AnnouncementKind
  version: string | null
  showBanner: boolean
  pinned: boolean
  status: AnnouncementStatus
  startsAt: string | null
  endsAt: string | null
  createdAt: string
  updatedAt: string
}

export interface AnnouncementInput {
  title: string
  body: TiptapDoc
  kind: AnnouncementKind
  version: string | null
  showBanner: boolean
  pinned: boolean
  status: AnnouncementStatus
  startsAt: string | null
  endsAt: string | null
}

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string }

export const MAX_TITLE_LENGTH = 120
export const MAX_VERSION_LENGTH = 32
export const MAX_BODY_JSON_BYTES = 200 * 1024
export const MAX_DOC_DEPTH = 12
export const MAX_IMAGE_ALT_LENGTH = 200
export const MAX_LINK_HREF_LENGTH = 1000

export const SAFE_UPLOAD_URL_RE = /^\/uploads\/[a-f0-9-]+\.(png|jpg|webp|gif)$/i

const ALLOWED_KINDS = new Set<string>(['changelog', 'maintenance', 'notice'])
const ALLOWED_STATUSES = new Set<string>(['draft', 'published'])

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isSafeLinkHref(href: string): boolean {
  if (!href || href.length > MAX_LINK_HREF_LENGTH) return false
  try {
    const parsed = new URL(href)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

export function isSafeUploadImageSrc(src: string): boolean {
  return SAFE_UPLOAD_URL_RE.test(src)
}

function validateMark(rawMark: unknown): ValidationResult<TiptapMark> {
  if (!isPlainObject(rawMark) || typeof rawMark.type !== 'string') {
    return { ok: false, error: '正文包含无效的文本样式标记' }
  }
  if (rawMark.type === 'bold') {
    return { ok: true, value: { type: 'bold' } }
  }
  if (rawMark.type === 'link') {
    if (!isPlainObject(rawMark.attrs) || typeof rawMark.attrs.href !== 'string') {
      return { ok: false, error: '链接缺少有效的地址' }
    }
    const href = rawMark.attrs.href.trim()
    if (!isSafeLinkHref(href)) {
      return { ok: false, error: '链接仅支持 http:// 或 https:// 协议' }
    }
    return { ok: true, value: { type: 'link', attrs: { href } } }
  }
  return { ok: false, error: `不支持的文本样式类型: ${rawMark.type}` }
}

function validateInlineNode(
  rawNode: unknown,
  depth: number,
): ValidationResult<TiptapNode> {
  if (depth > MAX_DOC_DEPTH) {
    return { ok: false, error: '正文嵌套层级超过限制' }
  }
  if (!isPlainObject(rawNode) || typeof rawNode.type !== 'string') {
    return { ok: false, error: '正文包含无效的行内节点' }
  }
  if (rawNode.type === 'hardBreak') {
    return { ok: true, value: { type: 'hardBreak' } }
  }
  if (rawNode.type === 'text') {
    if (typeof rawNode.text !== 'string') {
      return { ok: false, error: '文本节点缺少字符串内容' }
    }
    let marks: TiptapMark[] | undefined
    if (rawNode.marks !== undefined) {
      if (!Array.isArray(rawNode.marks)) {
        return { ok: false, error: '文本样式标记格式无效' }
      }
      const normalizedMarks: TiptapMark[] = []
      for (const m of rawNode.marks) {
        const res = validateMark(m)
        if (!res.ok) return res
        normalizedMarks.push(res.value)
      }
      if (normalizedMarks.length > 0) {
        marks = normalizedMarks
      }
    }
    return {
      ok: true,
      value: marks ? { type: 'text', text: rawNode.text, marks } : { type: 'text', text: rawNode.text },
    }
  }
  return { ok: false, error: `不支持的行内节点类型: ${rawNode.type}` }
}

function validateInlineChildren(
  rawContent: unknown,
  depth: number,
): ValidationResult<TiptapNode[] | undefined> {
  if (rawContent === undefined) {
    return { ok: true, value: undefined }
  }
  if (!Array.isArray(rawContent)) {
    return { ok: false, error: '段落或标题内容必须是数组' }
  }
  const items: TiptapNode[] = []
  for (const child of rawContent) {
    const res = validateInlineNode(child, depth)
    if (!res.ok) return res
    items.push(res.value)
  }
  return { ok: true, value: items.length > 0 ? items : undefined }
}

function validateBlockNode(
  rawNode: unknown,
  depth: number,
  allowedTypes: ReadonlySet<string>,
): ValidationResult<TiptapNode> {
  if (depth > MAX_DOC_DEPTH) {
    return { ok: false, error: '正文嵌套层级超过限制' }
  }
  if (!isPlainObject(rawNode) || typeof rawNode.type !== 'string') {
    return { ok: false, error: '正文包含无效的块级节点' }
  }
  if (!allowedTypes.has(rawNode.type)) {
    return { ok: false, error: `当前位置不支持节点类型: ${rawNode.type}` }
  }

  if (rawNode.type === 'paragraph') {
    const childrenRes = validateInlineChildren(rawNode.content, depth + 1)
    if (!childrenRes.ok) return childrenRes
    return {
      ok: true,
      value: childrenRes.value
        ? { type: 'paragraph', content: childrenRes.value }
        : { type: 'paragraph' },
    }
  }

  if (rawNode.type === 'heading') {
    if (!isPlainObject(rawNode.attrs)) {
      return { ok: false, error: '标题缺少级别属性' }
    }
    const level = rawNode.attrs.level
    if (level !== 2 && level !== 3) {
      return { ok: false, error: '标题仅支持二级或三级标题' }
    }
    const childrenRes = validateInlineChildren(rawNode.content, depth + 1)
    if (!childrenRes.ok) return childrenRes
    return {
      ok: true,
      value: childrenRes.value
        ? { type: 'heading', attrs: { level }, content: childrenRes.value }
        : { type: 'heading', attrs: { level } },
    }
  }

  if (rawNode.type === 'bulletList' || rawNode.type === 'orderedList') {
    if (!Array.isArray(rawNode.content) || rawNode.content.length === 0) {
      return { ok: false, error: '列表节点必须包含至少一个列表项' }
    }
    const items: TiptapNode[] = []
    for (const child of rawNode.content) {
      const res = validateListItemNode(child, depth + 1)
      if (!res.ok) return res
      items.push(res.value)
    }
    return {
      ok: true,
      value: { type: rawNode.type, content: items },
    }
  }

  if (rawNode.type === 'image') {
    if (!isPlainObject(rawNode.attrs) || typeof rawNode.attrs.src !== 'string') {
      return { ok: false, error: '图片节点缺少地址' }
    }
    const src = rawNode.attrs.src.trim()
    if (!isSafeUploadImageSrc(src)) {
      return { ok: false, error: '正文图片仅允许引用已上传的 /uploads/ 资源' }
    }
    let alt: string | undefined
    if (typeof rawNode.attrs.alt === 'string') {
      const trimmedAlt = rawNode.attrs.alt.trim()
      if (trimmedAlt.length > MAX_IMAGE_ALT_LENGTH) {
        return { ok: false, error: `图片替代文本不能超过 ${MAX_IMAGE_ALT_LENGTH} 字` }
      }
      if (trimmedAlt.length > 0) {
        alt = trimmedAlt
      }
    }
    return {
      ok: true,
      value: {
        type: 'image',
        attrs: alt ? { src, alt } : { src },
      },
    }
  }

  return { ok: false, error: `不支持的块级节点类型: ${rawNode.type}` }
}

const DOC_BLOCK_TYPES = new Set([
  'paragraph',
  'heading',
  'bulletList',
  'orderedList',
  'image',
])

const LIST_ITEM_CHILD_TYPES = new Set([
  'paragraph',
  'bulletList',
  'orderedList',
])

function validateListItemNode(
  rawNode: unknown,
  depth: number,
): ValidationResult<TiptapNode> {
  if (depth > MAX_DOC_DEPTH) {
    return { ok: false, error: '列表嵌套层级超过限制' }
  }
  if (!isPlainObject(rawNode) || rawNode.type !== 'listItem') {
    return { ok: false, error: '列表只能包含 listItem 节点' }
  }
  if (!Array.isArray(rawNode.content) || rawNode.content.length === 0) {
    return { ok: false, error: '列表项不能为空' }
  }
  const blocks: TiptapNode[] = []
  for (const child of rawNode.content) {
    const res = validateBlockNode(child, depth + 1, LIST_ITEM_CHILD_TYPES)
    if (!res.ok) return res
    blocks.push(res.value)
  }
  return {
    ok: true,
    value: { type: 'listItem', content: blocks },
  }
}

/** Validate and normalize a Tiptap JSON document against strict node/mark/URL allowlists. */
export function validateTiptapDoc(raw: unknown): ValidationResult<TiptapDoc> {
  if (!isPlainObject(raw) || raw.type !== 'doc') {
    return { ok: false, error: '公告正文必须是有效的富文本文档对象' }
  }

  let serialized: string
  try {
    serialized = JSON.stringify(raw)
  } catch {
    return { ok: false, error: '公告正文无法序列化为 JSON' }
  }
  if (Buffer.byteLength(serialized, 'utf8') > MAX_BODY_JSON_BYTES) {
    return { ok: false, error: '公告正文体积超过 200KB 上限' }
  }

  if (raw.content === undefined) {
    return { ok: true, value: { type: 'doc', content: [] } }
  }
  if (!Array.isArray(raw.content)) {
    return { ok: false, error: '公告正文内容格式无效' }
  }

  const content: TiptapNode[] = []
  for (const node of raw.content) {
    const res = validateBlockNode(node, 1, DOC_BLOCK_TYPES)
    if (!res.ok) return res
    content.push(res.value)
  }
  return { ok: true, value: { type: 'doc', content } }
}

function parseOptionalIsoDate(
  raw: unknown,
  fieldLabel: string,
): ValidationResult<string | null> {
  if (raw === undefined || raw === null || raw === '') {
    return { ok: true, value: null }
  }
  if (typeof raw !== 'string') {
    return { ok: false, error: `${fieldLabel}格式无效` }
  }
  const trimmed = raw.trim()
  if (!trimmed) {
    return { ok: true, value: null }
  }
  const ms = Date.parse(trimmed)
  if (!Number.isFinite(ms)) {
    return { ok: false, error: `${fieldLabel}不是有效的时间格式` }
  }
  return { ok: true, value: new Date(ms).toISOString() }
}

/** Validate and normalize an incoming create/update announcement payload. */
export function validateAnnouncementInput(
  raw: unknown,
): ValidationResult<AnnouncementInput> {
  if (!isPlainObject(raw)) {
    return { ok: false, error: '请求体必须是 JSON 对象' }
  }

  if (typeof raw.title !== 'string') {
    return { ok: false, error: '请填写公告标题' }
  }
  const title = raw.title.trim()
  if (!title) {
    return { ok: false, error: '公告标题不能为空' }
  }
  if (title.length > MAX_TITLE_LENGTH) {
    return { ok: false, error: `公告标题不能超过 ${MAX_TITLE_LENGTH} 字` }
  }

  if (typeof raw.kind !== 'string' || !ALLOWED_KINDS.has(raw.kind)) {
    return { ok: false, error: '公告类型无效' }
  }
  const kind = raw.kind as AnnouncementKind

  if (typeof raw.status !== 'string' || !ALLOWED_STATUSES.has(raw.status)) {
    return { ok: false, error: '公告发布状态无效' }
  }
  const status = raw.status as AnnouncementStatus

  let version: string | null = null
  if (raw.version !== undefined && raw.version !== null) {
    if (typeof raw.version !== 'string') {
      return { ok: false, error: '版本号格式无效' }
    }
    const trimmedVer = raw.version.trim()
    if (trimmedVer.length > MAX_VERSION_LENGTH) {
      return { ok: false, error: `版本号不能超过 ${MAX_VERSION_LENGTH} 字` }
    }
    version = trimmedVer || null
  }

  if (typeof raw.showBanner !== 'boolean') {
    return { ok: false, error: '横幅展示开关必须是布尔值' }
  }
  if (typeof raw.pinned !== 'boolean') {
    return { ok: false, error: '置顶开关必须是布尔值' }
  }

  const startsRes = parseOptionalIsoDate(raw.startsAt, '生效时间')
  if (!startsRes.ok) return startsRes
  const endsRes = parseOptionalIsoDate(raw.endsAt, '失效时间')
  if (!endsRes.ok) return endsRes

  if (
    startsRes.value &&
    endsRes.value &&
    Date.parse(endsRes.value) <= Date.parse(startsRes.value)
  ) {
    return { ok: false, error: '失效时间必须晚于生效时间' }
  }

  const bodyRes = validateTiptapDoc(raw.body)
  if (!bodyRes.ok) return bodyRes

  return {
    ok: true,
    value: {
      title,
      body: bodyRes.value,
      kind,
      version,
      showBanner: raw.showBanner,
      pinned: raw.pinned,
      status,
      startsAt: startsRes.value,
      endsAt: endsRes.value,
    },
  }
}
