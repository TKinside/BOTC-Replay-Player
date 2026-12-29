import { useMemo, useRef, useState } from 'react'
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
import { ThemeLayoutTab } from '../components/maker/inspector/ThemeLayoutTab'
import { CustomRoleModal } from '../components/maker/modals/CustomRoleModal'
import { ImportScriptModal } from '../components/maker/modals/ImportScriptModal'
import { PublishScriptModal } from '../components/maker/modals/PublishScriptModal'
import { CommunityScriptsView } from '../components/maker/community/CommunityScriptsView'
import { GrimoireSkeleton } from '../components/GrimoireSkeleton'

type LeftTab = 'roles' | 'outline' | 'components' | 'source'
type RightTab = 'content' | 'style'
type WorkspaceMode = 'studio' | 'community'

export function ScriptMakerPage() {
  const { locale, t } = useLocale()
  const auth = useAuth()
  const allowed = useScriptMakerGate()
  const customScripts = useCustomScripts()
  const workspace = useMakerWorkspace(allowed)

  const [mode, setMode] = useState<WorkspaceMode>('studio')
  const [leftTab, setLeftTab] = useState<LeftTab>('roles')
  const [rightTab, setRightTab] = useState<RightTab>('style')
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
  }

  const handleLoadCommunityDraft = (next: MakerDraft) => {
    workspace.replaceActiveDraftContent(next)
    setMode('studio')
    setActivePage('front')
  }

  return (
    <div
      data-testid="script-maker-page"
      className="flex h-[calc(100vh-76px)] min-h-[640px] flex-col overflow-hidden bg-[var(--bg-desk)]"
    >
      {/* Top Studio Toolbar */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          {/* Studio / Community switcher */}
          <div className="inline-flex rounded border border-[var(--line)] bg-[var(--bg-panel)] p-0.5">
            <button
              type="button"
              data-testid="maker-mode-studio"
              onClick={() => setMode('studio')}
              className={`rounded px-2.5 py-1 text-xs font-medium ${
                mode === 'studio' ? 'bg-[var(--accent)] text-[#FBF8F0]' : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {t('maker:modeStudio')}
            </button>
            <button
              type="button"
              data-testid="maker-mode-community"
              onClick={() => setMode('community')}
              className={`rounded px-2.5 py-1 text-xs font-medium ${
                mode === 'community' ? 'bg-[var(--accent)] text-[#FBF8F0]' : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {t('maker:modeCommunity')}
            </button>
          </div>

          <span className="rounded border border-[#9C7A3C]/40 bg-[#9C7A3C]/12 px-1.5 py-0.5 text-[10px] font-medium text-[#7D5E24]">
            {t('maker:experimentalBadge')}
          </span>

          {mode === 'studio' ? (
            <>
              <select
                value={draft.id}
                onChange={(e) => workspace.selectDraft(e.target.value)}
                className="input-field max-w-[160px] py-1 text-xs"
              >
                {workspace.drafts.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title || '未命名剧本'}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => workspace.createNewDraft()}
                className="btn-secondary px-2 py-1 text-[11px]"
              >
                {locale === 'en' ? 'New' : '新建'}
              </button>
              <button
                type="button"
                onClick={() => workspace.duplicateActiveDraft()}
                className="btn-secondary px-2 py-1 text-[11px]"
              >
                {locale === 'en' ? 'Copy' : '副本'}
              </button>
              <button
                type="button"
                disabled={!workspace.canUndo}
                onClick={workspace.undo}
                title="Ctrl+Z"
                className="btn-secondary px-2 py-1 text-[11px] disabled:opacity-40"
              >
                ↶
              </button>
              <button
                type="button"
                disabled={!workspace.canRedo}
                onClick={workspace.redo}
                title="Ctrl+Shift+Z"
                className="btn-secondary px-2 py-1 text-[11px] disabled:opacity-40"
              >
                ↷
              </button>
            </>
          ) : null}
        </div>

        {mode === 'studio' ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={() => setLeftOpen((v) => !v)} className="btn-secondary px-2 py-1 text-[11px]">
              {leftOpen ? '◧' : '◻'}
            </button>
            <button type="button" onClick={() => setRightOpen((v) => !v)} className="btn-secondary px-2 py-1 text-[11px]">
              {rightOpen ? '◨' : '◻'}
            </button>
            <button
              type="button"
              onClick={() => setImportModalOpen(true)}
              className="btn-secondary px-2.5 py-1 text-xs"
            >
              {locale === 'en' ? 'Import' : '导入剧本'}
            </button>
            <button
              type="button"
              data-testid="maker-save-library-btn"
              onClick={() => void handleSaveToMyLibrary()}
              className="btn-secondary px-2.5 py-1 text-xs"
            >
              {locale === 'en' ? 'Save to Library' : '存剧本库'}
            </button>
            <button
              type="button"
              data-testid="maker-export-json-btn"
              onClick={handleExportJson}
              className="btn-secondary px-2.5 py-1 text-xs"
            >
              JSON
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="btn-secondary px-2.5 py-1 text-xs"
            >
              {locale === 'en' ? 'Print' : '打印'}
            </button>
            <button
              type="button"
              disabled={exportBusy}
              data-testid="maker-export-pdf-btn"
              onClick={() => void handleExportPdf()}
              className="btn-secondary px-2.5 py-1 text-xs disabled:opacity-50"
            >
              PDF
            </button>
            <div className="inline-flex items-center overflow-hidden rounded border border-[var(--line)]">
              <select
                value={exportScale}
                onChange={(e) => setExportScale(Number(e.target.value))}
                className="bg-[var(--bg-panel)] px-1.5 py-1 text-[11px] text-[var(--ink)] outline-none"
              >
                <option value={1}>1×</option>
                <option value={2}>2×</option>
                <option value={3}>3×</option>
                <option value={4}>4×</option>
              </select>
              <button
                type="button"
                disabled={exportBusy}
                data-testid="maker-export-png-btn"
                onClick={() => void handleExportPng()}
                className="bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--ink)] hover:bg-[var(--accent)]/10 disabled:opacity-50"
              >
                {exportBusy ? '导出中…' : (locale === 'en' ? 'PNG' : '导出 PNG')}
              </button>
            </div>
            <button
              type="button"
              data-testid="maker-publish-btn"
              onClick={() => setPublishModalOpen(true)}
              className="btn-primary px-3 py-1 text-xs"
            >
              {locale === 'en' ? 'Publish' : '发布剧本'}
            </button>
          </div>
        ) : null}
      </header>

      {/* Main Content */}
      {mode === 'community' ? (
        <div className="flex-1 overflow-y-auto">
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
          {/* Left Sidebar: 4 Tabs */}
          {leftOpen ? (
            <aside className="flex w-[272px] shrink-0 flex-col border-r border-[var(--line)] bg-[var(--bg-panel)]">
              <div className="grid grid-cols-4 border-b border-[var(--line)] bg-[var(--bg-elevated)]">
                {([
                  ['roles', locale === 'en' ? 'Roles' : '角色库'],
                  ['outline', locale === 'en' ? 'Outline' : '大纲'],
                  ['components', locale === 'en' ? 'Blocks' : '组件'],
                  ['source', locale === 'en' ? 'JSON' : '源码'],
                ] as const).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    data-testid={`maker-left-tab-${id}`}
                    onClick={() => setLeftTab(id)}
                    className={`border-b-2 py-2 text-[11px] font-medium transition-colors ${
                      leftTab === id
                        ? 'border-[var(--accent)] text-[var(--accent)]'
                        : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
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

          {/* Center WYSIWYG Canvas */}
          <MakerCanvasStage
            draft={draft}
            customFonts={workspace.customFonts}
            activePage={activePage}
            onPageChange={setActivePage}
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
            saveState={workspace.saveState}
            locale={locale}
            frontRef={frontRef}
            backRef={backRef}
            nightOrderRef={nightOrderRef}
          />

          {/* Right Inspector: 2 Tabs */}
          {rightOpen ? (
            <aside className="flex w-[288px] shrink-0 flex-col border-l border-[var(--line)] bg-[var(--bg-panel)]">
              <div className="grid grid-cols-2 border-b border-[var(--line)] bg-[var(--bg-elevated)]">
                <button
                  type="button"
                  data-testid="maker-right-tab-content"
                  onClick={() => setRightTab('content')}
                  className={`border-b-2 py-2 text-xs font-medium ${
                    rightTab === 'content'
                      ? 'border-[var(--accent)] text-[var(--accent)]'
                      : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {locale === 'en' ? 'Properties' : '内容属性'}
                </button>
                <button
                  type="button"
                  data-testid="maker-right-tab-style"
                  onClick={() => setRightTab('style')}
                  className={`border-b-2 py-2 text-xs font-medium ${
                    rightTab === 'style'
                      ? 'border-[var(--accent)] text-[var(--accent)]'
                      : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {locale === 'en' ? 'Theme & Style' : '主题与版式'}
                </button>
              </div>
              <div className="min-h-0 flex-1 overflow-hidden">
                {rightTab === 'content' ? (
                  <ContentPropertiesTab
                    draft={draft}
                    selection={selection}
                    locale={locale}
                    onUpdateDraft={workspace.updateDraft}
                    onOpenRoleEditor={(r) => { setEditingRole(r); setCustomRoleModalOpen(true) }}
                    onNotify={notify}
                  />
                ) : (
                  <ThemeLayoutTab
                    design={draft.design}
                    customFonts={workspace.customFonts}
                    locale={locale}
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

      {/* Toast Feedback */}
      {toast ? (
        <div
          data-testid="maker-toast"
          className="fixed bottom-12 left-1/2 z-50 -translate-x-1/2 rounded border border-[#9C7A3C]/50 bg-[#282018] px-4 py-2 text-xs text-[#FBF8F0] shadow-lg"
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
