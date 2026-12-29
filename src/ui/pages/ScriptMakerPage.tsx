import { useMemo, useRef, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import '@/ui/styles/makerPrint.css'
import { applyOfficialJinxes } from '@/lib/maker/jinxes'
import { sortRolesBySao } from '@/lib/maker/saoSort'
import { exportMakerDraftToTownsquareJson } from '@/lib/maker/jsonCodec'
import {
  captureSheetNodeToPngBlob,
  exportSheetsToPdf,
  sanitizeMakerFilename,
  triggerBlobDownload,
} from '@/lib/maker/exportCapture'
import type {
  MakerDraft,
  MakerPageTab,
  MakerRoleItem,
  MakerSelection,
} from '@/lib/maker/types'
import { useAuth } from '../hooks/useAuth'
import { useCustomScripts } from '../hooks/useCustomScripts'
import { useScriptMakerGate } from '../hooks/useDesktopOnlyGate'
import { useLocale } from '../hooks/useLocale'
import { useMakerWorkspace } from '../hooks/useMakerWorkspace'
import { ScriptMakerExperimentalGate } from '../components/maker/ScriptMakerGate'
import { RoleLibraryTab } from '../components/maker/sidebar/RoleLibraryTab'
import { OutlineTab } from '../components/maker/sidebar/OutlineTab'
import { ComponentsTab } from '../components/maker/sidebar/ComponentsTab'
import { SourceJsonTab } from '../components/maker/sidebar/SourceJsonTab'
import { MakerCanvasStage } from '../components/maker/canvas/MakerCanvasStage'
import { ContentPropertiesTab } from '../components/maker/inspector/ContentPropertiesTab'
import { ThemeLayoutTab, type ThemeSubTab } from '../components/maker/inspector/ThemeLayoutTab'
import { CustomRoleModal } from '../components/maker/modals/CustomRoleModal'
import { ImportScriptModal } from '../components/maker/modals/ImportScriptModal'
import { PublishScriptModal } from '../components/maker/modals/PublishScriptModal'
import { CommunityScriptsView } from '../components/maker/community/CommunityScriptsView'
import { GrimoireSkeleton } from '../components/GrimoireSkeleton'
import {
  IconBlocks,
  IconCheck,
  IconChevronDown,
  IconCode,
  IconCompress,
  IconCopy,
  IconExpand,
  IconExport,
  IconFileJson,
  IconFilePdf,
  IconFolder,
  IconImage,
  IconImport,
  IconOutline,
  IconPlus,
  IconPrint,
  IconRedo,
  IconRoles,
  IconSidebarRight,
  IconTrash,
  IconUndo,
} from '../components/maker/MakerIcons'
import { MakerDropdown } from '../components/maker/MakerPrimitives'

type LeftTab = 'roles' | 'outline' | 'components' | 'source'
type RightTab = 'content' | 'style'
type WorkspaceMode = 'studio' | 'community'

interface MakerOutletContext {
  makerFocusMode?: boolean
  setMakerFocusMode?: (next: boolean) => void
}

export function ScriptMakerPage() {
  const { locale, t } = useLocale()
  const auth = useAuth()
  const allowed = useScriptMakerGate()
  const customScripts = useCustomScripts()
  const workspace = useMakerWorkspace(allowed)
  const outletCtx = useOutletContext<MakerOutletContext | null>()
  const focusMode = Boolean(outletCtx?.makerFocusMode)
  const setFocusMode = outletCtx?.setMakerFocusMode

  const [mode, setMode] = useState<WorkspaceMode>('studio')
  const [leftTab, setLeftTab] = useState<LeftTab>('roles')
  const [rightTab, setRightTab] = useState<RightTab>('style')
  const [styleSubTab, setStyleSubTab] = useState<ThemeSubTab>('themes')
  const [activePage, setActivePage] = useState<MakerPageTab>('front')
  const [selection, setSelection] = useState<MakerSelection | null>({ kind: 'script' })
  const [leftOpen, setLeftOpen] = useState(true)
  const [rightOpen, setRightOpen] = useState(true)

  const [customRoleModalOpen, setCustomRoleModalOpen] = useState(false)
  const [editingRole, setEditingRole] = useState<MakerRoleItem | null>(null)
  const [importModalOpen, setImportModalOpen] = useState(false)
  const [publishModalOpen, setPublishModalOpen] = useState(false)
  const [exportScale, setExportScale] = useState<number>(2)
  const [exportBusy, setExportBusy] = useState(false)
  const [toast, setToast] = useState<string | null>(null)

  const frontRef = useRef<HTMLDivElement | null>(null)
  const backRef = useRef<HTMLDivElement | null>(null)
  const nightOrderRef = useRef<HTMLDivElement | null>(null)

  const notify = (msg: string) => {
    setToast(msg)
    window.setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur))
    }, 3200)
  }

  const draft = workspace.activeDraft
  const selectedRoleIds = useMemo(
    () => new Set(draft.roles.map((r) => r.id.toLowerCase())),
    [draft.roles],
  )

  if (auth.loading) {
    return <GrimoireSkeleton variant="panel" label={t('common:loading.generic')} />
  }

  if (!allowed) {
    return <ScriptMakerExperimentalGate />
  }

  if (workspace.loading) {
    return <GrimoireSkeleton variant="panel" label={t('maker:loading')} />
  }

  const handleToggleRole = (role: MakerRoleItem) => {
    workspace.updateDraft((prev) => {
      const exists = prev.roles.some((r) => r.id.toLowerCase() === role.id.toLowerCase())
      return {
        ...prev,
        roles: exists
          ? prev.roles.filter((r) => r.id.toLowerCase() !== role.id.toLowerCase())
          : [...prev.roles, { ...role }],
      }
    })
  }

  const handleMoveRole = (roleId: string, dir: -1 | 1) => {
    workspace.updateDraft((prev) => {
      const idx = prev.roles.findIndex((r) => r.id === roleId)
      if (idx === -1) return prev
      const target = idx + dir
      if (target < 0 || target >= prev.roles.length) return prev
      const next = [...prev.roles]
      const [item] = next.splice(idx, 1)
      next.splice(target, 0, item!)
      return { ...prev, roles: next }
    })
  }

  const handleReorderRoles = (fromId: string, toId: string) => {
    workspace.updateDraft((prev) => {
      const fromIdx = prev.roles.findIndex((r) => r.id === fromId)
      const toIdx = prev.roles.findIndex((r) => r.id === toId)
      if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return prev
      const next = [...prev.roles]
      const [moved] = next.splice(fromIdx, 1)
      next.splice(toIdx, 0, moved!)
      return { ...prev, roles: next }
    })
  }

  const handlePromoteToNotice = (roleId: string) => {
    workspace.updateDraft((prev) => ({
      ...prev,
      design: {
        ...prev.design,
        components: { ...prev.design.components, showTopNotice: true },
      },
      roles: prev.roles.map((r) =>
        r.id === roleId ? { ...r, movedToTopNotice: !r.movedToTopNotice } : r,
      ),
    }))
    notify(locale === 'en' ? 'Moved to top notice' : '已切换顶部说明牌显示')
  }

  const handleSaveCustomRole = (role: MakerRoleItem) => {
    workspace.updateDraft((prev) => {
      const idx = prev.roles.findIndex((r) => r.id === role.id)
      if (idx >= 0) {
        const next = [...prev.roles]
        next[idx] = role
        return { ...prev, roles: next }
      }
      return { ...prev, roles: [...prev.roles, role] }
    })
    setSelection({ kind: 'role', roleId: role.id })
    notify(locale === 'en' ? `Saved role ${role.name}` : `已保存角色「${role.name}」`)
  }

  const handleSaoSort = () => {
    workspace.updateDraft((prev) => ({
      ...prev,
      roles: sortRolesBySao(prev.roles),
    }))
    notify(locale === 'en' ? 'Sorted by SAO order' : '已按标准 SAO 顺序智能排序')
  }

  const handleOfficialJinxes = () => {
    const res = applyOfficialJinxes(draft.roles)
    workspace.updateDraft((prev) => ({ ...prev, roles: res.roles }))
    notify(
      locale === 'en'
        ? `Matched ${res.pairCount} jinx pairs (${res.addedCount} added)`
        : `已检测 ${res.pairCount} 组官方相克，新补全 ${res.addedCount} 条规则`,
    )
  }

  const handleExportJson = () => {
    const json = exportMakerDraftToTownsquareJson(draft)
    triggerBlobDownload(
      new Blob([json], { type: 'application/json;charset=utf-8' }),
      `${sanitizeMakerFilename(draft.title)}.json`,
    )
    notify(locale === 'en' ? 'Exported JSON' : '已导出剧本 JSON')
  }

  const handleSaveToMyLibrary = async (rawJson?: string, fallbackName?: string) => {
    try {
      const json = rawJson ?? exportMakerDraftToTownsquareJson(draft)
      const res = await customScripts.importFromJsonText(json)
      if (!res.parse.ok) {
        notify(res.parse.errors.join('；') || (locale === 'en' ? 'Failed to save' : '存入剧本库失败'))
        return
      }
      notify(
        locale === 'en'
          ? 'Saved to My Scripts'
          : `已将「${fallbackName ?? draft.title}」存入我的剧本库`,
      )
    } catch (err) {
      notify(err instanceof Error ? err.message : '存入剧本库失败')
    }
  }

  const handleExportPng = async () => {
    const targetRef =
      activePage === 'back' ? backRef : activePage === 'night-order' ? nightOrderRef : frontRef
    if (!targetRef.current) return
    setExportBusy(true)
    try {
      const blob = await captureSheetNodeToPngBlob(targetRef.current, {
        pixelRatio: exportScale,
        fontId: draft.design.titleArt.fontId,
        customFonts: workspace.customFonts,
        backgroundColor: draft.design.paperBgColor,
      })
      const suffix = activePage === 'back' ? '背面' : activePage === 'night-order' ? '夜序表' : '正面'
      triggerBlobDownload(blob, `${sanitizeMakerFilename(draft.title)}-${suffix}.png`)
      notify(locale === 'en' ? `Exported ${exportScale}x PNG` : `已导出 ${exportScale}× 高清 PNG`)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'PNG 导出失败')
    } finally {
      setExportBusy(false)
    }
  }

  const handleExportPdf = async () => {
    const nodes = [frontRef.current, backRef.current]
    if (draft.design.components.showNightOrderPage && nightOrderRef.current) {
      nodes.push(nightOrderRef.current)
    }
    const ready = nodes.filter((n): n is HTMLDivElement => Boolean(n))
    if (ready.length === 0) return
    setExportBusy(true)
    try {
      const blob = await exportSheetsToPdf(ready, draft, workspace.customFonts, 2.2)
      triggerBlobDownload(blob, `${sanitizeMakerFilename(draft.title)}.pdf`)
      notify(locale === 'en' ? `Exported ${ready.length}-page PDF` : `已导出 ${ready.length} 页 PDF`)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'PDF 导出失败')
    } finally {
      setExportBusy(false)
    }
  }

  const handlePrint = () => {
    document.body.classList.add('botc-maker-printing')
    const cleanup = () => {
      document.body.classList.remove('botc-maker-printing')
      window.removeEventListener('afterprint', cleanup)
    }
    window.addEventListener('afterprint', cleanup)
    window.print()
  }

  const handleSelectBlock = (sel: MakerSelection) => {
    setSelection(sel)
    if (sel.kind === 'back-cover') {
      setActivePage('back')
    } else if (activePage === 'back' && sel.kind === 'role') {
      setActivePage('front')
    }
    setRightTab('content')
    setRightOpen(true)
  }

  const handleLoadCommunityDraft = (next: MakerDraft) => {
    workspace.replaceActiveDraftContent(next)
    setMode('studio')
    setActivePage('front')
  }

  const handleRailClick = (tab: LeftTab) => {
    if (leftOpen && leftTab === tab) {
      setLeftOpen(false)
    } else {
      setLeftTab(tab)
      setLeftOpen(true)
    }
  }

  const pageTabs: Array<{ id: MakerPageTab; label: string }> = [
    { id: 'front', label: locale === 'en' ? 'Front' : '正面' },
    { id: 'back', label: locale === 'en' ? 'Back' : '背面' },
  ]
  if (draft.design.components.showNightOrderPage) {
    pageTabs.push({ id: 'night-order', label: locale === 'en' ? 'Night' : '夜序表' })
  }

  const railItems: Array<{ id: LeftTab; label: string; icon: React.ReactNode }> = [
    { id: 'roles', label: locale === 'en' ? 'Roles' : '角色', icon: <IconRoles size={17} /> },
    { id: 'outline', label: locale === 'en' ? 'Order' : '大纲', icon: <IconOutline size={17} /> },
    { id: 'components', label: locale === 'en' ? 'Parts' : '组件', icon: <IconBlocks size={17} /> },
    { id: 'source', label: locale === 'en' ? 'JSON' : '源码', icon: <IconCode size={17} /> },
  ]

  return (
    <div
      data-testid="script-maker-page"
      className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-[#D5CBB9]"
    >
      {/* Single 48px Studio Toolbar */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-[var(--line)] bg-[var(--bg-elevated)] px-3">
        {/* Left cluster: Draft menu + Undo/Redo + quiet save text */}
        <div className="flex min-w-0 items-center gap-1.5">
          {mode === 'studio' ? (
            <>
              <MakerDropdown
                align="left"
                panelClassName="w-64"
                trigger={({ open, toggle }) => (
                  <button
                    type="button"
                    data-testid="maker-draft-menu-btn"
                    onClick={toggle}
                    className={`flex h-8 max-w-[196px] items-center gap-1.5 rounded-lg border px-2.5 text-[13px] font-medium text-[var(--ink)] transition-colors ${
                      open
                        ? 'border-[var(--brass)]/70 bg-[var(--bg-panel)]'
                        : 'border-transparent hover:bg-[var(--bg-panel)]'
                    }`}
                  >
                    <span className="truncate">{draft.title || '未命名剧本'}</span>
                    <IconChevronDown size={14} className="shrink-0 text-[var(--ink-muted)]" />
                  </button>
                )}
              >
                {({ close }) => (
                  <div className="space-y-1 text-[12px]">
                    <div className="px-2 py-1 text-[11px] font-medium text-[var(--ink-muted)]">
                      {locale === 'en' ? 'Draft Name' : '当前剧本名称'}
                    </div>
                    <input
                      value={draft.title}
                      onChange={(e) => workspace.updateDraft((prev) => ({ ...prev, title: e.target.value }))}
                      className="input-field h-8 w-full px-2 text-[12px]"
                    />
                    <div className="my-1 border-t border-[var(--line)]" />
                    <div className="max-h-48 space-y-0.5 overflow-y-auto">
                      {workspace.drafts.map((d) => {
                        const active = d.id === draft.id
                        return (
                          <div
                            key={d.id}
                            className={`flex items-center justify-between gap-1 rounded-md px-2 py-1.5 ${
                              active ? 'bg-[var(--bg-panel)] font-medium text-[var(--ink)]' : 'text-[var(--ink-muted)] hover:bg-[var(--bg-panel)]/60 hover:text-[var(--ink)]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => { workspace.selectDraft(d.id); close() }}
                              className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                            >
                              <span className="truncate">{d.title || '未命名剧本'}</span>
                              {active ? <IconCheck size={13} className="shrink-0 text-[var(--accent)]" /> : null}
                            </button>
                            {workspace.drafts.length > 1 ? (
                              <button
                                type="button"
                                aria-label="删除草稿"
                                onClick={() => void workspace.deleteDraftById(d.id)}
                                className="rounded p-0.5 text-[var(--ink-muted)] hover:text-[var(--accent)]"
                              >
                                <IconTrash size={13} />
                              </button>
                            ) : null}
                          </div>
                        )
                      })}
                    </div>
                    <div className="my-1 border-t border-[var(--line)]" />
                    <button
                      type="button"
                      onClick={() => { workspace.createNewDraft(); close() }}
                      className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[var(--ink)] transition-colors hover:bg-[var(--bg-panel)]"
                    >
                      <IconPlus size={14} className="text-[var(--ink-muted)]" />
                      {locale === 'en' ? 'New Blank Script' : '新建空白剧本'}
                    </button>
                    <button
                      type="button"
                      onClick={() => { workspace.duplicateActiveDraft(); close() }}
                      className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[var(--ink)] transition-colors hover:bg-[var(--bg-panel)]"
                    >
                      <IconCopy size={14} className="text-[var(--ink-muted)]" />
                      {locale === 'en' ? 'Duplicate Draft' : '另存为副本'}
                    </button>
                  </div>
                )}
              </MakerDropdown>

              <div className="h-4 w-px bg-[var(--line)]" />

              <button
                type="button"
                disabled={!workspace.canUndo}
                onClick={workspace.undo}
                title="撤销 (Ctrl+Z)"
                aria-label="撤销"
                className="flex size-8 items-center justify-center rounded-lg text-[var(--ink-muted)] transition-colors hover:bg-[var(--bg-panel)] hover:text-[var(--ink)] disabled:opacity-35"
              >
                <IconUndo size={15} />
              </button>
              <button
                type="button"
                disabled={!workspace.canRedo}
                onClick={workspace.redo}
                title="重做 (Ctrl+Shift+Z)"
                aria-label="重做"
                className="flex size-8 items-center justify-center rounded-lg text-[var(--ink-muted)] transition-colors hover:bg-[var(--bg-panel)] hover:text-[var(--ink)] disabled:opacity-35"
              >
                <IconRedo size={15} />
              </button>

              <span className="ml-1 hidden text-[12px] text-[var(--ink-muted)] lg:inline">
                {workspace.saveState === 'saving'
                  ? (locale === 'en' ? 'Saving…' : '保存中…')
                  : workspace.saveState === 'saved'
                    ? (locale === 'en' ? 'Saved' : '已保存')
                    : ''}
              </span>
            </>
          ) : (
            <span className="px-2 font-manuscript text-sm font-semibold text-[var(--ink)]">
              {t('maker:modeCommunity')}
            </span>
          )}
        </div>

        {/* Center cluster: Front / Back / Night-Order segmented tabs */}
        {mode === 'studio' ? (
          <div className="flex items-center rounded-lg border border-[var(--line)] bg-[var(--bg-panel)] p-0.5">
            {pageTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                data-testid={`maker-page-tab-${tab.id}`}
                onClick={() => setActivePage(tab.id)}
                className={`h-7 rounded-md px-3 text-[12px] font-medium transition-colors ${
                  activePage === tab.id
                    ? 'bg-[var(--bg-elevated)] text-[var(--ink)] shadow-2xs'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        ) : null}

        {/* Right cluster: Mode switcher + Import + Export Menu + Publish + Focus toggle */}
        <div className="flex shrink-0 items-center gap-2">
          <div className="inline-flex items-center rounded-lg border border-[var(--line)] bg-[var(--bg-panel)] p-0.5">
            <button
              type="button"
              data-testid="maker-mode-studio"
              onClick={() => setMode('studio')}
              className={`h-7 rounded-md px-2.5 text-[12px] font-medium transition-colors ${
                mode === 'studio'
                  ? 'bg-[var(--bg-elevated)] text-[var(--ink)] shadow-2xs'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {t('maker:modeStudio')}
            </button>
            <button
              type="button"
              data-testid="maker-mode-community"
              onClick={() => setMode('community')}
              className={`h-7 rounded-md px-2.5 text-[12px] font-medium transition-colors ${
                mode === 'community'
                  ? 'bg-[var(--bg-elevated)] text-[var(--ink)] shadow-2xs'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {t('maker:modeCommunity')}
            </button>
          </div>

          {mode === 'studio' ? (
            <>
              <button
                type="button"
                data-testid="maker-pure-toggle-btn"
                onClick={() => {
                  const isRich =
                    draft.design.roleStyle?.cardStyle !== 'none' ||
                    draft.design.roleStyle?.semanticHighlight !== false
                  workspace.updateDraft((prev) => ({
                    ...prev,
                    design: {
                      ...prev.design,
                      roleStyle: {
                        ...prev.design.roleStyle,
                        cardStyle: isRich ? 'none' : 'soft-tint',
                        semanticHighlight: !isRich,
                      },
                    },
                  }))
                  notify(
                    isRich
                      ? (locale === 'en' ? 'Switched to Pure mode' : '已切换为纯净模式（无底纹无染色）')
                      : (locale === 'en' ? 'Switched to Rich mode' : '已恢复轻雕版质感'),
                  )
                }}
                title={locale === 'en' ? 'Toggle rich / pure role cards' : '一键切换角色底纹与关键词着色'}
                className={`flex h-8 items-center rounded-lg border px-2.5 text-[12px] font-medium transition-colors ${
                  draft.design.roleStyle?.cardStyle === 'none'
                    ? 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    : 'border-[var(--brass)]/60 bg-[var(--bg-panel)] text-[var(--accent)]'
                }`}
              >
                {draft.design.roleStyle?.cardStyle === 'none'
                  ? (locale === 'en' ? 'Pure' : '纯净')
                  : (locale === 'en' ? 'Rich' : '质感')}
              </button>

              <button
                type="button"
                onClick={() => setImportModalOpen(true)}
                className="flex h-8 items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 text-[12px] font-medium text-[var(--ink)] transition-colors hover:bg-[var(--bg-panel)]"
              >
                <IconImport size={14} className="text-[var(--ink-muted)]" />
                <span className="hidden sm:inline">{locale === 'en' ? 'Import' : '导入'}</span>
              </button>

              <MakerDropdown
                align="right"
                panelClassName="w-60"
                trigger={({ open, toggle }) => (
                  <button
                    type="button"
                    data-testid="maker-export-menu-btn"
                    disabled={exportBusy}
                    onClick={toggle}
                    className={`flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-medium text-[var(--ink)] transition-colors disabled:opacity-50 ${
                      open
                        ? 'border-[var(--brass)]/70 bg-[var(--bg-panel)]'
                        : 'border-[var(--line)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-panel)]'
                    }`}
                  >
                    <IconExport size={14} className="text-[var(--ink-muted)]" />
                    <span>{exportBusy ? '导出中…' : (locale === 'en' ? 'Export' : '导出')}</span>
                    <IconChevronDown size={13} className="text-[var(--ink-muted)]" />
                  </button>
                )}
              >
                {({ close }) => (
                  <div className="space-y-1 text-[12px]">
                    <div className="flex items-center justify-between px-2 py-1">
                      <span className="text-[11px] text-[var(--ink-muted)]">
                        {locale === 'en' ? 'PNG Scale' : 'PNG 倍率'}
                      </span>
                      <div className="inline-flex rounded-md border border-[var(--line)] bg-[var(--bg-panel)] p-0.5">
                        {[1, 2, 3, 4].map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => setExportScale(s)}
                            className={`rounded px-1.5 py-0.5 text-[11px] tabular-nums transition-colors ${
                              exportScale === s
                                ? 'bg-[var(--bg-elevated)] font-medium text-[var(--ink)] shadow-2xs'
                                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                            }`}
                          >
                            {s}×
                          </button>
                        ))}
                      </div>
                    </div>
                    <button
                      type="button"
                      data-testid="maker-export-png-btn"
                      onClick={() => { close(); void handleExportPng() }}
                      className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[var(--ink)] transition-colors hover:bg-[var(--bg-panel)]"
                    >
                      <IconImage size={15} className="text-[var(--ink-muted)]" />
                      <span>{locale === 'en' ? `Export PNG (${exportScale}×)` : `导出当前页 PNG (${exportScale}×)`}</span>
                    </button>
                    <button
                      type="button"
                      data-testid="maker-export-pdf-btn"
                      onClick={() => { close(); void handleExportPdf() }}
                      className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[var(--ink)] transition-colors hover:bg-[var(--bg-panel)]"
                    >
                      <IconFilePdf size={15} className="text-[var(--ink-muted)]" />
                      <span>{locale === 'en' ? 'Export Multi-page PDF' : '导出多页 PDF'}</span>
                    </button>
                    <button
                      type="button"
                      data-testid="maker-export-json-btn"
                      onClick={() => { close(); handleExportJson() }}
                      className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[var(--ink)] transition-colors hover:bg-[var(--bg-panel)]"
                    >
                      <IconFileJson size={15} className="text-[var(--ink-muted)]" />
                      <span>{locale === 'en' ? 'Export Script JSON' : '导出标准 JSON'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => { close(); handlePrint() }}
                      className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[var(--ink)] transition-colors hover:bg-[var(--bg-panel)]"
                    >
                      <IconPrint size={15} className="text-[var(--ink-muted)]" />
                      <span>{locale === 'en' ? 'Print Sheet' : '系统打印'}</span>
                    </button>
                    <div className="my-1 border-t border-[var(--line)]" />
                    <button
                      type="button"
                      data-testid="maker-save-library-btn"
                      onClick={() => { close(); void handleSaveToMyLibrary() }}
                      className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[var(--ink)] transition-colors hover:bg-[var(--bg-panel)]"
                    >
                      <IconFolder size={15} className="text-[var(--ink-muted)]" />
                      <span>{locale === 'en' ? 'Save to My Scripts' : '存入我的剧本库'}</span>
                    </button>
                  </div>
                )}
              </MakerDropdown>

              <button
                type="button"
                data-testid="maker-publish-btn"
                onClick={() => setPublishModalOpen(true)}
                className="btn-primary h-8 rounded-lg px-3.5 text-[12px] font-medium"
              >
                {locale === 'en' ? 'Publish' : '发布剧本'}
              </button>

              {setFocusMode ? (
                <button
                  type="button"
                  data-testid="maker-focus-mode-btn"
                  title={focusMode ? '退出专注全屏' : '专注全屏'}
                  aria-label={focusMode ? '退出专注全屏' : '专注全屏'}
                  onClick={() => setFocusMode(!focusMode)}
                  className="flex size-8 items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink-muted)] transition-colors hover:bg-[var(--bg-panel)] hover:text-[var(--ink)]"
                >
                  {focusMode ? <IconCompress size={15} /> : <IconExpand size={15} />}
                </button>
              ) : null}
            </>
          ) : null}
        </div>
      </header>

      {/* Main Content */}
      {mode === 'community' ? (
        <div className="flex-1 overflow-y-auto bg-[var(--bg-desk)]">
          <CommunityScriptsView
            currentUserId={auth.user?.id ?? null}
            locale={locale}
            onLoadDraft={handleLoadCommunityDraft}
            onSaveToMyLibrary={(json, name) => handleSaveToMyLibrary(json, name)}
            onNotify={notify}
          />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* Far-Left 48px Icon Rail */}
          <nav
            aria-label="工坊工具栏"
            className="flex w-12 shrink-0 flex-col items-center justify-between border-r border-[var(--line)] bg-[var(--bg-elevated)] py-2"
          >
            <div className="flex flex-col items-center gap-1">
              {railItems.map((item) => {
                const active = leftOpen && leftTab === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`maker-left-tab-${item.id}`}
                    onClick={() => handleRailClick(item.id)}
                    title={item.label}
                    className={`relative flex h-12 w-10 flex-col items-center justify-center gap-0.5 rounded-lg text-[10px] transition-colors ${
                      active
                        ? 'bg-[var(--bg-panel)] font-medium text-[var(--accent)]'
                        : 'text-[var(--ink-muted)] hover:bg-[var(--bg-panel)]/70 hover:text-[var(--ink)]'
                    }`}
                  >
                    {active ? (
                      <span
                        aria-hidden="true"
                        className="absolute inset-y-2.5 left-0 w-[2px] rounded-full bg-[var(--accent)]"
                      />
                    ) : null}
                    {item.icon}
                    <span className="leading-none">{item.label}</span>
                  </button>
                )
              })}
            </div>

            <button
              type="button"
              title={rightOpen ? '收起右侧属性' : '展开右侧属性'}
              aria-label={rightOpen ? '收起右侧属性' : '展开右侧属性'}
              onClick={() => setRightOpen((v) => !v)}
              className={`flex size-9 items-center justify-center rounded-lg transition-colors ${
                rightOpen
                  ? 'text-[var(--ink-muted)] hover:bg-[var(--bg-panel)] hover:text-[var(--ink)]'
                  : 'bg-[var(--bg-panel)] text-[var(--accent)]'
              }`}
            >
              <IconSidebarRight size={16} />
            </button>
          </nav>

          {/* Left Collapsible Drawer (304px) */}
          {leftOpen ? (
            <aside className="flex w-[304px] shrink-0 flex-col border-r border-[var(--line)] bg-[var(--bg-panel)]">
              <div className="min-h-0 flex-1 overflow-hidden">
                {leftTab === 'roles' ? (
                  <RoleLibraryTab
                    selectedRoleIds={selectedRoleIds}
                    adminPacks={workspace.adminPacks}
                    personalPacks={workspace.personalPacks}
                    locale={locale}
                    onToggleRole={handleToggleRole}
                    onOpenNewCustomRole={() => { setEditingRole(null); setCustomRoleModalOpen(true) }}
                    onAddPersonalPack={workspace.addPersonalPack}
                    onRemovePersonalPack={workspace.removePersonalPack}
                    onNotify={notify}
                  />
                ) : leftTab === 'outline' ? (
                  <OutlineTab
                    roles={draft.roles}
                    selection={selection}
                    locale={locale}
                    onSelect={handleSelectBlock}
                    onSaoSort={handleSaoSort}
                    onApplyOfficialJinxes={handleOfficialJinxes}
                    onOpenNewCustomRole={() => { setEditingRole(null); setCustomRoleModalOpen(true) }}
                    onReorderRoles={handleReorderRoles}
                    onMoveRole={handleMoveRole}
                    onRemoveRole={(id) =>
                      workspace.updateDraft((prev) => ({
                        ...prev,
                        roles: prev.roles.filter((r) => r.id !== id),
                      }))
                    }
                  />
                ) : leftTab === 'components' ? (
                  <ComponentsTab
                    components={draft.design.components}
                    publishedSlug={draft.publishedSlug}
                    mechanicsMode={draft.design.elements?.mechanics.mode}
                    frontQrEnabled={draft.design.elements?.frontQr.enabled}
                    showFirstNightStrip={draft.design.nightOrder?.showFirstNightStrip !== false}
                    showOtherNightStrip={draft.design.nightOrder?.showOtherNightStrip !== false}
                    ornamentEnabled={draft.design.ornament?.cornerId !== 'none'}
                    locale={locale}
                    onChange={(patch) =>
                      workspace.updateDraft((prev) => ({
                        ...prev,
                        design: {
                          ...prev.design,
                          components: { ...prev.design.components, ...patch },
                        },
                      }))
                    }
                    onChangeMechanicsMode={(m) =>
                      workspace.updateDraft((prev) => ({
                        ...prev,
                        design: {
                          ...prev.design,
                          elements: {
                            ...prev.design.elements,
                            mechanics: { ...prev.design.elements.mechanics, mode: m },
                          },
                        },
                      }))
                    }
                    onToggleFrontQr={(enabled) =>
                      workspace.updateDraft((prev) => ({
                        ...prev,
                        design: {
                          ...prev.design,
                          elements: {
                            ...prev.design.elements,
                            frontQr: { ...prev.design.elements.frontQr, enabled },
                          },
                        },
                      }))
                    }
                    onToggleFirstNightStrip={(enabled) =>
                      workspace.updateDraft((prev) => ({
                        ...prev,
                        design: {
                          ...prev.design,
                          nightOrder: {
                            ...prev.design.nightOrder,
                            showFirstNightStrip: enabled,
                          },
                        },
                      }))
                    }
                    onToggleOtherNightStrip={(enabled) =>
                      workspace.updateDraft((prev) => ({
                        ...prev,
                        design: {
                          ...prev.design,
                          nightOrder: {
                            ...prev.design.nightOrder,
                            showOtherNightStrip: enabled,
                          },
                        },
                      }))
                    }
                    onToggleOrnament={(enabled) =>
                      workspace.updateDraft((prev) => ({
                        ...prev,
                        design: {
                          ...prev.design,
                          ornament: {
                            ...prev.design.ornament,
                            cornerId: enabled ? 'auto' : 'none',
                            borderLine: enabled ? 'auto' : 'none',
                          },
                        },
                      }))
                    }
                  />
                ) : (
                  <SourceJsonTab
                    draft={draft}
                    locale={locale}
                    onApplyJson={(fields) =>
                      workspace.updateDraft((prev) => ({
                        ...prev,
                        title: fields.title,
                        subtitle: fields.subtitle,
                        author: fields.author,
                        logoUrl: fields.logoUrl,
                        almanacUrl: fields.almanacUrl,
                        roles: fields.roles,
                      }))
                    }
                    onNotify={notify}
                  />
                )}
              </div>
            </aside>
          ) : null}

          {/* Center WYSIWYG Canvas (Maximum Breathing Room) */}
          <MakerCanvasStage
            draft={draft}
            customFonts={workspace.customFonts}
            activePage={activePage}
            selection={selection}
            onSelect={handleSelectBlock}
            onMoveRole={handleMoveRole}
            onPromoteToNotice={handlePromoteToNotice}
            onRemoveRole={(id) =>
              workspace.updateDraft((prev) => ({
                ...prev,
                roles: prev.roles.filter((r) => r.id !== id),
              }))
            }
            locale={locale}
            frontRef={frontRef}
            backRef={backRef}
            nightOrderRef={nightOrderRef}
          />

          {/* Right Collapsible Inspector (304px) */}
          {rightOpen ? (
            <aside className="flex w-[304px] shrink-0 flex-col border-l border-[var(--line)] bg-[var(--bg-panel)]">
              <div className="shrink-0 px-3 pb-2 pt-3">
                <div className="grid grid-cols-2 rounded-lg border border-[var(--line)] bg-[var(--bg-desk)]/50 p-0.5">
                  <button
                    type="button"
                    data-testid="maker-right-tab-content"
                    onClick={() => setRightTab('content')}
                    className={`h-7 rounded-md text-[12px] font-medium transition-colors ${
                      rightTab === 'content'
                        ? 'bg-[var(--bg-elevated)] text-[var(--ink)] shadow-2xs'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {locale === 'en' ? 'Content' : '内容属性'}
                  </button>
                  <button
                    type="button"
                    data-testid="maker-right-tab-style"
                    onClick={() => setRightTab('style')}
                    className={`h-7 rounded-md text-[12px] font-medium transition-colors ${
                      rightTab === 'style'
                        ? 'bg-[var(--bg-elevated)] text-[var(--ink)] shadow-2xs'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {locale === 'en' ? 'Design' : '主题版式'}
                  </button>
                </div>
              </div>
              <div className="min-h-0 flex-1 overflow-hidden">
                {rightTab === 'content' ? (
                  <ContentPropertiesTab
                    draft={draft}
                    selection={selection}
                    locale={locale}
                    onUpdateDraft={workspace.updateDraft}
                    onOpenRoleEditor={(r) => { setEditingRole(r); setCustomRoleModalOpen(true) }}
                    onSelect={handleSelectBlock}
                    onJumpToTitleArt={() => { setStyleSubTab('title'); setRightTab('style') }}
                    onJumpToLayoutStyle={() => { setStyleSubTab('layout'); setRightTab('style') }}
                    onNotify={notify}
                  />
                ) : (
                  <ThemeLayoutTab
                    design={draft.design}
                    customFonts={workspace.customFonts}
                    locale={locale}
                    activeSubTab={styleSubTab}
                    onSubTabChange={setStyleSubTab}
                    onUpdateDesign={(updater) =>
                      workspace.updateDraft((prev) => ({
                        ...prev,
                        design: updater(prev.design),
                      }))
                    }
                    onAddCustomFont={workspace.addCustomFont}
                    onNotify={notify}
                  />
                )}
              </div>
            </aside>
          ) : null}
        </div>
      )}

      {/* Calm Toast Notification */}
      {toast ? (
        <div
          data-testid="maker-toast"
          className="fixed bottom-14 left-1/2 z-50 -translate-x-1/2 rounded-lg border border-[var(--line)] bg-[#282018] px-4 py-2 text-[12px] text-[#FBF8F0] shadow-[0_8px_24px_rgba(40,30,18,0.2)]"
        >
          {toast}
        </div>
      ) : null}

      <CustomRoleModal
        open={customRoleModalOpen}
        editingRole={editingRole}
        locale={locale}
        onClose={() => setCustomRoleModalOpen(false)}
        onSave={handleSaveCustomRole}
      />

      <ImportScriptModal
        open={importModalOpen}
        myScripts={customScripts.scripts}
        locale={locale}
        onClose={() => setImportModalOpen(false)}
        onImportDraft={(next) => {
          workspace.replaceActiveDraftContent(next)
          setActivePage('front')
          notify(`已载入剧本「${next.title}」`)
        }}
      />

      <PublishScriptModal
        open={publishModalOpen}
        draft={draft}
        frontRef={frontRef}
        customFonts={workspace.customFonts}
        locale={locale}
        onClose={() => setPublishModalOpen(false)}
        onPublished={(saved, bindQr) => {
          workspace.updateDraft((prev) => ({
            ...prev,
            publishedId: saved.id,
            publishedSlug: saved.slug,
            design: bindQr
              ? {
                  ...prev.design,
                  components: {
                    ...prev.design.components,
                    showBackQrCode: true,
                    backQrMode: 'published',
                  },
                }
              : prev.design,
          }))
          notify(`已发布！扫码链接：/maker/s/${saved.slug}`)
        }}
      />
    </div>
  )
}

export default ScriptMakerPage
