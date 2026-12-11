import { getCurrentLocale, type AppLocale } from '@/i18n'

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

export interface AnnouncementItem {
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

export interface AnnouncementInputPayload {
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

export const ANNOUNCEMENT_KIND_LABEL: Readonly<Record<AnnouncementKind, string>> = {
  changelog: '更新日志',
  maintenance: '停机维护',
  notice: '普通通知',
}

export function getAnnouncementKindLabel(
  kind: AnnouncementKind,
  locale?: AppLocale,
): string {
  const lng = locale ?? getCurrentLocale()
  if (lng === 'en') {
    if (kind === 'changelog') return 'Changelog'
    if (kind === 'maintenance') return 'Maintenance'
    return 'Notice'
  }
  return ANNOUNCEMENT_KIND_LABEL[kind]
}

export const EMPTY_TIPTAP_DOC: TiptapDoc = {
  type: 'doc',
  content: [{ type: 'paragraph' }],
}

export const SAFE_UPLOAD_URL_RE = /^\/uploads\/[a-f0-9-]+\.(png|jpg|webp|gif)$/i
const MAX_DOC_DEPTH = 12
const MAX_LINK_HREF_LENGTH = 1000
const MAX_IMAGE_ALT_LENGTH = 200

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

function sanitizeMarks(rawMarks: unknown): TiptapMark[] | undefined {
  if (!Array.isArray(rawMarks)) return undefined
  const out: TiptapMark[] = []
  for (const raw of rawMarks) {
    if (!isPlainObject(raw) || typeof raw.type !== 'string') continue
    if (raw.type === 'bold') {
      out.push({ type: 'bold' })
    } else if (
      raw.type === 'link' &&
      isPlainObject(raw.attrs) &&
      typeof raw.attrs.href === 'string'
    ) {
      const href = raw.attrs.href.trim()
      if (isSafeLinkHref(href)) {
        out.push({ type: 'link', attrs: { href } })
      }
    }
  }
  return out.length > 0 ? out : undefined
}

function sanitizeInlineChildren(rawContent: unknown, depth: number): TiptapNode[] {
  if (!Array.isArray(rawContent) || depth > MAX_DOC_DEPTH) return []
  const out: TiptapNode[] = []
  for (const raw of rawContent) {
    if (!isPlainObject(raw) || typeof raw.type !== 'string') continue
    if (raw.type === 'hardBreak') {
      out.push({ type: 'hardBreak' })
    } else if (raw.type === 'text' && typeof raw.text === 'string') {
      const marks = sanitizeMarks(raw.marks)
      out.push(
        marks ? { type: 'text', text: raw.text, marks } : { type: 'text', text: raw.text },
      )
    }
  }
  return out
}

function sanitizeListItem(rawNode: unknown, depth: number): TiptapNode | null {
  if (
    depth > MAX_DOC_DEPTH ||
    !isPlainObject(rawNode) ||
    rawNode.type !== 'listItem' ||
    !Array.isArray(rawNode.content)
  ) {
    return null
  }
  const children: TiptapNode[] = []
  for (const rawChild of rawNode.content) {
    const clean = sanitizeBlockNode(rawChild, depth + 1, LIST_ITEM_CHILD_TYPES)
    if (clean) children.push(clean)
  }
  if (children.length === 0) return null
  return { type: 'listItem', content: children }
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

function sanitizeBlockNode(
  rawNode: unknown,
  depth: number,
  allowedTypes: ReadonlySet<string>,
): TiptapNode | null {
  if (
    depth > MAX_DOC_DEPTH ||
    !isPlainObject(rawNode) ||
    typeof rawNode.type !== 'string' ||
    !allowedTypes.has(rawNode.type)
  ) {
    return null
  }

  if (rawNode.type === 'paragraph') {
    const content = sanitizeInlineChildren(rawNode.content, depth + 1)
    return content.length > 0 ? { type: 'paragraph', content } : { type: 'paragraph' }
  }

  if (rawNode.type === 'heading') {
    if (!isPlainObject(rawNode.attrs)) return null
    const level = rawNode.attrs.level
    if (level !== 2 && level !== 3) return null
    const content = sanitizeInlineChildren(rawNode.content, depth + 1)
    return content.length > 0
      ? { type: 'heading', attrs: { level }, content }
      : { type: 'heading', attrs: { level } }
  }

  if (rawNode.type === 'bulletList' || rawNode.type === 'orderedList') {
    if (!Array.isArray(rawNode.content)) return null
    const items: TiptapNode[] = []
    for (const child of rawNode.content) {
      const cleanItem = sanitizeListItem(child, depth + 1)
      if (cleanItem) items.push(cleanItem)
    }
    if (items.length === 0) return null
    return { type: rawNode.type, content: items }
  }

  if (rawNode.type === 'image') {
    if (!isPlainObject(rawNode.attrs) || typeof rawNode.attrs.src !== 'string') {
      return null
    }
    const src = rawNode.attrs.src.trim()
    if (!isSafeUploadImageSrc(src)) return null
    const rawAlt = typeof rawNode.attrs.alt === 'string' ? rawNode.attrs.alt.trim() : ''
    const alt = rawAlt.slice(0, MAX_IMAGE_ALT_LENGTH)
    return {
      type: 'image',
      attrs: alt ? { src, alt } : { src },
    }
  }

  return null
}

/** Whitelist-filter a raw Tiptap JSON document for safe client-side rendering. */
export function sanitizeTiptapDoc(raw: unknown): TiptapDoc {
  if (!isPlainObject(raw) || raw.type !== 'doc' || !Array.isArray(raw.content)) {
    return { type: 'doc', content: [] }
  }
  const content: TiptapNode[] = []
  for (const rawNode of raw.content) {
    const clean = sanitizeBlockNode(rawNode, 1, DOC_BLOCK_TYPES)
    if (clean) content.push(clean)
  }
  return { type: 'doc', content }
}

function collectNodeText(node: TiptapNode, chunks: string[]): void {
  if (node.type === 'text' && typeof node.text === 'string') {
    chunks.push(node.text)
    return
  }
  if (node.type === 'hardBreak') {
    chunks.push(' ')
    return
  }
  if (node.type === 'image') {
    if (typeof node.attrs?.alt === 'string' && node.attrs.alt.trim()) {
      chunks.push(`[图:${node.attrs.alt.trim()}]`)
    }
    return
  }
  if (Array.isArray(node.content)) {
    for (const child of node.content) {
      collectNodeText(child, chunks)
    }
    if (
      node.type === 'paragraph' ||
      node.type === 'heading' ||
      node.type === 'listItem'
    ) {
      chunks.push(' ')
    }
  }
}

/** Extract a concise single-line plain text summary from a sanitized Tiptap document. */
export function extractPlainSummary(doc: TiptapDoc, maxLen = 90): string {
  const clean = sanitizeTiptapDoc(doc)
  const chunks: string[] = []
  for (const node of clean.content ?? []) {
    collectNodeText(node, chunks)
  }
  const text = chunks.join('').replace(/\s+/g, ' ').trim()
  if (!text) return ''
  if (text.length <= maxLen) return text
  const cut = text
    .slice(0, Math.max(1, maxLen - 1))
    .replace(/[，,。.!！？?;；、:\s]+$/, '')
  return `${cut || text.slice(0, Math.max(1, maxLen - 1))}…`
}

export type AnnouncementLifecycle = 'draft' | 'scheduled' | 'active' | 'expired'

export function resolveAnnouncementLifecycle(
  item: Pick<AnnouncementItem, 'status' | 'startsAt' | 'endsAt'>,
  nowMs = Date.now(),
): AnnouncementLifecycle {
  if (item.status === 'draft') return 'draft'
  if (item.startsAt) {
    const startMs = Date.parse(item.startsAt)
    if (Number.isFinite(startMs) && startMs > nowMs) return 'scheduled'
  }
  if (item.endsAt) {
    const endMs = Date.parse(item.endsAt)
    if (Number.isFinite(endMs) && endMs <= nowMs) return 'expired'
  }
  return 'active'
}
