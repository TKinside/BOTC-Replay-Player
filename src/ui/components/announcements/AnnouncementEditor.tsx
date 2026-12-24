import Image from '@tiptap/extension-image'
import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { useRef, useState } from 'react'
import {
  isSafeLinkHref,
  type TiptapDoc,
} from '@/lib/announcementContent'
import { useLocale } from '@/ui/hooks/useLocale'
import { compressAndUploadAnnouncementImage } from '@/ui/lib/announcementApi'
import { TiptapJsonView } from './TiptapJsonView'

interface AnnouncementEditorProps {
  value: TiptapDoc
  onChange: (nextDoc: TiptapDoc) => void
}

/**
 * Grimoire-styled Tiptap rich text editor scoped strictly to headings (H2/H3),
 * bold, lists, http(s) links, and server-uploaded raster images.
 */
export function AnnouncementEditor({
  value,
  onChange,
}: AnnouncementEditorProps) {
  const { t } = useLocale()
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [showPreview, setShowPreview] = useState(false)
  const [linkPopoverOpen, setLinkPopoverOpen] = useState(false)
  const [linkUrlInput, setLinkUrlInput] = useState('')
  const [linkError, setLinkError] = useState<string | null>(null)

  const handleUploadFiles = async (
    files: File[],
    insertAtPos?: number,
  ): Promise<void> => {
    const imageFile = files.find((f) => f.type.startsWith('image/'))
    if (!imageFile || !editor) return
    setUploading(true)
    setUploadError(null)
    try {
      const uploaded = await compressAndUploadAnnouncementImage(imageFile)
      if (typeof insertAtPos === 'number') {
        editor
          .chain()
          .focus()
          .insertContentAt(insertAtPos, {
            type: 'image',
            attrs: { src: uploaded.url },
          })
          .run()
      } else {
        editor.chain().focus().setImage({ src: uploaded.url }).run()
      }
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : t('admin:editor.uploadFailed'),
      )
    } finally {
      setUploading(false)
    }
  }

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        blockquote: false,
        code: false,
        codeBlock: false,
        horizontalRule: false,
        italic: false,
        strike: false,
        underline: false,
        heading: { levels: [2, 3] },
        link: {
          openOnClick: false,
          autolink: true,
          protocols: ['http', 'https'],
        },
      }),
      Image.configure({
        allowBase64: false,
        inline: false,
      }),
    ],
    content: value,
    shouldRerenderOnTransaction: true,
    editorProps: {
      attributes: {
        class: 'tiptap-grimoire-editor',
        'data-testid': 'announcement-editor-content',
      },
      handleDrop(view, event) {
        const files = Array.from(event.dataTransfer?.files ?? [])
        const hasImage = files.some((f) => f.type.startsWith('image/'))
        if (!hasImage) return false
        event.preventDefault()
        const coords = view.posAtCoords({
          left: event.clientX,
          top: event.clientY,
        })
        void handleUploadFiles(files, coords?.pos)
        return true
      },
      handlePaste(_view, event) {
        const files = Array.from(event.clipboardData?.files ?? [])
        const hasImage = files.some((f) => f.type.startsWith('image/'))
        if (!hasImage) return false
        event.preventDefault()
        void handleUploadFiles(files)
        return true
      },
    },
    onUpdate({ editor: current }) {
      onChange(current.getJSON() as TiptapDoc)
    },
  })

  function openLinkEditor() {
    if (!editor) return
    const previousUrl =
      typeof editor.getAttributes('link').href === 'string'
        ? editor.getAttributes('link').href
        : ''
    setLinkUrlInput(previousUrl)
    setLinkError(null)
    setLinkPopoverOpen((prev) => !prev)
  }

  function applyLink() {
    if (!editor) return
    const trimmed = linkUrlInput.trim()
    if (!trimmed) {
      editor.chain().focus().extendMarkRange('link').unsetLink().run()
      setLinkPopoverOpen(false)
      setLinkError(null)
      return
    }
    if (!isSafeLinkHref(trimmed)) {
      setLinkError(t('admin:editor.invalidLink'))
      return
    }
    editor
      .chain()
      .focus()
      .extendMarkRange('link')
      .setLink({ href: trimmed })
      .run()
    setLinkPopoverOpen(false)
    setLinkError(null)
  }

  function clearLink() {
    if (!editor) return
    editor.chain().focus().extendMarkRange('link').unsetLink().run()
    setLinkPopoverOpen(false)
    setLinkUrlInput('')
    setLinkError(null)
  }

  const toolbarBtnClass = (active: boolean) =>
    `rounded border px-2 py-1 text-xs font-medium transition ${
      active
        ? 'border-[var(--brass)] bg-[var(--bg-elevated)] text-[var(--accent)] shadow-2xs'
        : 'border-transparent text-[var(--ink-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--ink)]'
    }`

  return (
    <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-2">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            disabled={!editor || showPreview}
            onClick={() =>
              editor?.chain().focus().toggleHeading({ level: 2 }).run()
            }
            className={toolbarBtnClass(
              Boolean(editor?.isActive('heading', { level: 2 })),
            )}
          >
            H2
          </button>
          <button
            type="button"
            disabled={!editor || showPreview}
            onClick={() =>
              editor?.chain().focus().toggleHeading({ level: 3 }).run()
            }
            className={toolbarBtnClass(
              Boolean(editor?.isActive('heading', { level: 3 })),
            )}
          >
            H3
          </button>
          <button
            type="button"
            disabled={!editor || showPreview}
            onClick={() => editor?.chain().focus().toggleBold().run()}
            className={toolbarBtnClass(Boolean(editor?.isActive('bold')))}
          >
            {t('admin:editor.bold')}
          </button>
          <button
            type="button"
            disabled={!editor || showPreview}
            onClick={() => editor?.chain().focus().toggleBulletList().run()}
            className={toolbarBtnClass(Boolean(editor?.isActive('bulletList')))}
          >
            {t('admin:editor.bulletList')}
          </button>
          <button
            type="button"
            disabled={!editor || showPreview}
            onClick={() => editor?.chain().focus().toggleOrderedList().run()}
            className={toolbarBtnClass(
              Boolean(editor?.isActive('orderedList')),
            )}
          >
            {t('admin:editor.orderedList')}
          </button>
          <button
            type="button"
            disabled={!editor || showPreview}
            onClick={openLinkEditor}
            className={toolbarBtnClass(
              Boolean(editor?.isActive('link')) || linkPopoverOpen,
            )}
          >
            {t('admin:editor.link')}
          </button>
          <button
            type="button"
            disabled={!editor || uploading || showPreview}
            onClick={() => fileInputRef.current?.click()}
            className="btn-secondary min-h-7 px-2 py-1 text-xs"
          >
            {uploading ? t('admin:editor.uploading') : t('admin:editor.uploadImage')}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            data-testid="announcement-image-input"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) {
                void handleUploadFiles([file])
              }
            }}
          />
        </div>

        <button
          type="button"
          data-testid="announcement-preview-toggle"
          onClick={() => setShowPreview((prev) => !prev)}
          className="btn-secondary min-h-7 px-2.5 py-1 text-xs"
        >
          {showPreview ? t('admin:editor.backToEdit') : t('admin:editor.preview')}
        </button>
      </div>

      {linkPopoverOpen && !showPreview ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-[var(--line)] bg-[var(--bg-deep)] px-3 py-2">
          <input
            type="url"
            value={linkUrlInput}
            onChange={(e) => setLinkUrlInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                applyLink()
              }
            }}
            placeholder="https://example.com"
            className="min-w-52 flex-1 rounded border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
          />
          <button
            type="button"
            onClick={applyLink}
            className="btn-primary px-2.5 py-1 text-xs"
          >
            {t('admin:editor.applyLink')}
          </button>
          <button
            type="button"
            onClick={clearLink}
            className="btn-ghost px-2 py-1 text-xs"
          >
            {t('admin:editor.clearLink')}
          </button>
          {linkError ? (
            <span className="w-full text-xs text-[var(--danger)]">
              {linkError}
            </span>
          ) : null}
        </div>
      ) : null}

      {uploadError ? (
        <div className="border-b border-[var(--danger)]/30 bg-[#F4E6E3] px-3 py-1.5 text-xs text-[var(--danger)]">
          {uploadError}
        </div>
      ) : null}

      <div className="p-3.5">
        {showPreview ? (
          <div data-testid="announcement-editor-preview">
            <TiptapJsonView doc={value} />
          </div>
        ) : (
          <EditorContent editor={editor} />
        )}
      </div>

      <div className="border-t border-[var(--line)]/70 bg-[var(--bg-panel)]/60 px-3 py-1.5 text-[11px] text-[var(--ink-muted)]">
        {t('admin:editor.footerHint')}
      </div>
    </div>
  )
}
