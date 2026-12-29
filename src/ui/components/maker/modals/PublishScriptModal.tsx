import { useEffect, useState } from 'react'
import { captureCoverThumbnailWebp } from '@/lib/maker/exportCapture'
import { exportMakerDraftToTownsquareJson } from '@/lib/maker/jsonCodec'
import type { MakerCustomFontAsset, MakerDraft } from '@/lib/maker/types'
import {
  publishCommunityScript,
  updateCommunityScript,
  uploadMakerCover,
  type MakerCommunityScriptDetail,
  type MakerDifficulty,
  type MakerRoleSet,
} from '@/ui/lib/makerApi'
import { IconClose } from '../MakerIcons'

export interface PublishScriptModalProps {
  open: boolean
  draft: MakerDraft
  frontRef: React.RefObject<HTMLDivElement | null>
  customFonts: readonly MakerCustomFontAsset[]
  locale: 'zh-CN' | 'en'
  onClose: () => void
  onPublished: (item: MakerCommunityScriptDetail, bindQr: boolean) => void
}

export function PublishScriptModal({
  open,
  draft,
  frontRef,
  customFonts,
  locale,
  onClose,
  onPublished,
}: PublishScriptModalProps) {
  const [title, setTitle] = useState(draft.title)
  const [subtitle, setSubtitle] = useState(draft.subtitle)
  const [authorName, setAuthorName] = useState(draft.author)
  const [summary, setSummary] = useState('')
  const [roleSet, setRoleSet] = useState<MakerRoleSet>('official')
  const [difficulty, setDifficulty] = useState<MakerDifficulty>('normal')
  const [playerCountLabel, setPlayerCountLabel] = useState(draft.playerCountLabel || '7-15人')
  const [tagsText, setTagsText] = useState('')
  const [bindQr, setBindQr] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setTitle(draft.title)
    setSubtitle(draft.subtitle)
    setAuthorName(draft.author)
    setPlayerCountLabel(draft.playerCountLabel || '7-15人')
    setError(null)
  }, [draft, open])

  if (!open) return null

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim()) {
      setError('请填写剧本标题')
      return
    }
    if (draft.roles.length === 0) {
      setError('请至少添加一个角色后再发布')
      return
    }
    setBusy(true)
    setError(null)
    try {
      let coverFilename: string | null = null
      if (frontRef.current) {
        const thumb = await captureCoverThumbnailWebp(
          frontRef.current,
          draft.design.titleArt.fontId,
          customFonts,
        )
        if (thumb && thumb.size > 0 && thumb.size <= 1.5 * 1024 * 1024) {
          const uploaded = await uploadMakerCover(thumb)
          coverFilename = uploaded.filename
        }
      }
      const scriptJson = exportMakerDraftToTownsquareJson({
        ...draft,
        title: title.trim(),
        subtitle: subtitle.trim(),
        author: authorName.trim(),
      })
      const payload = {
        title: title.trim(),
        subtitle: subtitle.trim(),
        authorName: authorName.trim(),
        summary: summary.trim(),
        roleSet,
        playerCountLabel: playerCountLabel.trim() || '7-15人',
        difficulty,
        tags: tagsText
          .split(/[,，\s]+/)
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 10),
        scriptJson,
        designJson: JSON.stringify(draft.design),
        coverFilename,
        status: 'published' as const,
      }
      const saved = draft.publishedId
        ? await updateCommunityScript(draft.publishedId, payload)
        : await publishCommunityScript(payload)
      onPublished(saved, bindQr)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1812]/55 p-4 backdrop-blur-[2px]">
      <form
        onSubmit={handleSubmit}
        data-testid="maker-publish-modal"
        className="grimoire-card flex max-h-[88vh] w-full max-w-md flex-col overflow-hidden"
      >
        <header className="flex items-center justify-between border-b border-[var(--line)] px-4 py-3">
          <h3 className="font-manuscript text-base font-semibold text-[var(--ink)]">
            {draft.publishedId
              ? (locale === 'en' ? 'Update Published Script' : '更新已发布剧本')
              : (locale === 'en' ? 'Publish to Community' : '发布至社区剧本库')}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={locale === 'en' ? 'Close' : '关闭'}
            className="rounded p-1 text-[var(--ink-muted)] transition-colors hover:bg-[var(--bg-desk)]/60 hover:text-[var(--ink)]"
          >
            <IconClose size={16} />
          </button>
        </header>

        <div className="space-y-3 overflow-y-auto p-4 text-xs">
          {error ? (
            <div className="rounded border border-[#8E3B36]/40 bg-[#8E3B36]/10 px-3 py-2 text-[#8E3B36]">
              {error}
            </div>
          ) : null}

          <label className="block space-y-1">
            <span className="text-[var(--ink-muted)]">标题 *</span>
            <input required value={title} onChange={(e) => setTitle(e.target.value)} className="input-field w-full py-1 text-xs" />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-1">
              <span className="text-[var(--ink-muted)]">副标题</span>
              <input value={subtitle} onChange={(e) => setSubtitle(e.target.value)} className="input-field w-full py-1 text-xs" />
            </label>
            <label className="block space-y-1">
              <span className="text-[var(--ink-muted)]">署名</span>
              <input value={authorName} onChange={(e) => setAuthorName(e.target.value)} className="input-field w-full py-1 text-xs" />
            </label>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <label className="block space-y-1">
              <span className="text-[var(--ink-muted)]">角色集</span>
              <select value={roleSet} onChange={(e) => setRoleSet(e.target.value as MakerRoleSet)} className="input-field w-full py-1 text-xs">
                <option value="official">官方</option>
                <option value="huadeng">华灯</option>
                <option value="shanyu">山雨</option>
                <option value="experimental">实验性</option>
                <option value="homebrew">自制</option>
                <option value="mixed">混搭</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-[var(--ink-muted)]">难度</span>
              <select value={difficulty} onChange={(e) => setDifficulty(e.target.value as MakerDifficulty)} className="input-field w-full py-1 text-xs">
                <option value="beginner">新手</option>
                <option value="normal">进阶</option>
                <option value="advanced">高难</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-[var(--ink-muted)]">人数</span>
              <input value={playerCountLabel} onChange={(e) => setPlayerCountLabel(e.target.value)} className="input-field w-full py-1 text-xs" />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-[var(--ink-muted)]">标签（空格或逗号分隔）</span>
            <input value={tagsText} onChange={(e) => setTagsText(e.target.value)} placeholder="推理 社交 处决流" className="input-field w-full py-1 text-xs" />
          </label>
          <label className="block space-y-1">
            <span className="text-[var(--ink-muted)]">简介</span>
            <textarea rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="简要介绍剧本特色与说书人建议…" className="input-field w-full text-xs" />
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={bindQr} onChange={(e) => setBindQr(e.target.checked)} className="accent-[var(--accent)]" />
            <span>发布后自动开启背面二维码并绑定此链接</span>
          </label>
        </div>

        <footer className="flex justify-end gap-2 border-t border-[var(--line)] px-4 py-2.5">
          <button type="button" onClick={onClose} className="btn-secondary px-3 py-1.5 text-xs">取消</button>
          <button type="submit" disabled={busy} data-testid="maker-publish-submit" className="btn-primary px-4 py-1.5 text-xs">
            {busy ? '发布中…' : '确认发布'}
          </button>
        </footer>
      </form>
    </div>
  )
}
