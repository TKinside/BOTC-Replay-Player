import { Fragment, type ReactNode } from 'react'
import {
  sanitizeTiptapDoc,
  type TiptapDoc,
  type TiptapMark,
  type TiptapNode,
} from '@/lib/announcementContent'
import { useLocale } from '../../hooks/useLocale'

interface TiptapJsonViewProps {
  doc: TiptapDoc
  className?: string
}

function renderTextWithMarks(
  text: string,
  marks: readonly TiptapMark[] | undefined,
  keyPrefix: string,
): ReactNode {
  let node: ReactNode = text
  if (!marks || marks.length === 0) return node

  for (let i = 0; i < marks.length; i += 1) {
    const mark = marks[i]
    if (!mark) continue
    if (mark.type === 'bold') {
      node = <strong key={`${keyPrefix}-b-${i}`} className="font-semibold text-[var(--ink)]">{node}</strong>
    } else if (mark.type === 'link') {
      node = (
        <a
          key={`${keyPrefix}-l-${i}`}
          href={mark.attrs.href}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[var(--crystal)] underline decoration-[var(--crystal)]/55 underline-offset-2 transition-colors hover:text-[var(--accent)]"
        >
          {node}
        </a>
      )
    }
  }
  return node
}

function renderInlineNodes(
  nodes: readonly TiptapNode[] | undefined,
  keyPrefix: string,
): ReactNode {
  if (!nodes || nodes.length === 0) return null
  return nodes.map((node, idx) => {
    const key = `${keyPrefix}-i-${idx}`
    if (node.type === 'hardBreak') {
      return <br key={key} />
    }
    if (node.type === 'text' && typeof node.text === 'string') {
      return (
        <Fragment key={key}>
          {renderTextWithMarks(node.text, node.marks, key)}
        </Fragment>
      )
    }
    return null
  })
}

function renderBlockNode(
  node: TiptapNode,
  key: string,
  fallbackImageAlt: string,
): ReactNode {
  if (node.type === 'paragraph') {
    const children = renderInlineNodes(node.content, key)
    return (
      <p
        key={key}
        className="my-1.5 min-h-[1.25em] text-sm leading-relaxed text-[var(--ink)] first:mt-0 last:mb-0"
      >
        {children}
      </p>
    )
  }

  if (node.type === 'heading') {
    const level = node.attrs?.level === 2 ? 2 : 3
    const children = renderInlineNodes(node.content, key)
    if (level === 2) {
      return (
        <h2
          key={key}
          className="font-manuscript mt-3 mb-1 text-base font-semibold text-[var(--ink)] first:mt-0"
        >
          {children}
        </h2>
      )
    }
    return (
      <h3
        key={key}
        className="font-manuscript mt-2.5 mb-1 text-sm font-semibold text-[var(--ink)] first:mt-0"
      >
        {children}
      </h3>
    )
  }

  if (node.type === 'bulletList') {
    return (
      <ul
        key={key}
        className="my-1.5 list-disc space-y-1 pl-5 text-sm leading-relaxed text-[var(--ink)]"
      >
        {(node.content ?? []).map((item, idx) =>
          renderBlockNode(item, `${key}-li-${idx}`, fallbackImageAlt),
        )}
      </ul>
    )
  }

  if (node.type === 'orderedList') {
    return (
      <ol
        key={key}
        className="my-1.5 list-decimal space-y-1 pl-5 text-sm leading-relaxed text-[var(--ink)]"
      >
        {(node.content ?? []).map((item, idx) =>
          renderBlockNode(item, `${key}-li-${idx}`, fallbackImageAlt),
        )}
      </ol>
    )
  }

  if (node.type === 'listItem') {
    return (
      <li key={key}>
        {(node.content ?? []).map((child, idx) =>
          renderBlockNode(child, `${key}-b-${idx}`, fallbackImageAlt),
        )}
      </li>
    )
  }

  if (node.type === 'image') {
    const src = typeof node.attrs?.src === 'string' ? node.attrs.src : ''
    if (!src) return null
    const alt =
      typeof node.attrs?.alt === 'string' && node.attrs.alt
        ? node.attrs.alt
        : fallbackImageAlt
    return (
      <figure
        key={key}
        className="my-2.5 overflow-hidden rounded border border-[var(--line)] bg-[var(--bg-panel)]/60 p-1.5"
      >
        <img
          src={src}
          alt={alt}
          loading="lazy"
          className="mx-auto max-h-[420px] w-auto max-w-full rounded-sm object-contain"
        />
      </figure>
    )
  }

  return null
}

/** Strict allowlist renderer for stored Tiptap JSON announcement documents. */
export function TiptapJsonView({ doc, className }: TiptapJsonViewProps) {
  const { locale } = useLocale()
  const cleanDoc = sanitizeTiptapDoc(doc)
  const blocks = cleanDoc.content ?? []
  const fallbackImageAlt =
    locale === 'en' ? 'Announcement image' : '公告配图'

  if (blocks.length === 0) {
    return (
      <p className="text-xs italic text-[var(--ink-muted)]">
        {locale === 'en' ? '(No content)' : '（暂无正文内容）'}
      </p>
    )
  }

  return (
    <div className={className}>
      {blocks.map((node, idx) =>
        renderBlockNode(node, `b-${idx}`, fallbackImageAlt),
      )}
    </div>
  )
}
