import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import { officialRoleLibrary } from '@/adapters/script/officialRoleLibrary'
import { getMatchService } from '@/application/container'
import type { FactionId } from '@/domain'
import {
  downloadSliceImages,
  sliceLongImageFile,
  type ImageSlice,
} from '@/lib/longImageSlicer'
import {
  buildMatchFromImportDraft,
  extractJsonPayloadFromAiText,
  parseRawReplayForScript,
} from '@/lib/replayImportParser'
import { buildReplayImportPrompt } from '@/lib/replayImportPrompt'
import {
  resolveScriptForRawReplay,
  type ResolvedImportScript,
} from '@/lib/replayImportScriptResolver'
import { localizeScriptName } from '@/lib/roleLocalization'
import { useCustomScripts } from '../hooks/useCustomScripts'
import { useLocale } from '../hooks/useLocale'
import { useMotionEnabled } from '../hooks/useMotionLevel'
import { usePageTransition } from '../hooks/usePageTransition'
import {
  MOTION_EASE,
  MOTION_EASE_IN,
  MOTION_SPRINGS,
  motionSpring,
} from '../lib/motionPrefs'
import {
  probeVisionProxyAvailable,
  recognizeReplayImages,
  sleepWithCountdown,
  VisionClientError,
} from '../lib/visionImportClient'
import {
  loadVisionImportConfig,
  saveVisionImportConfig,
  type VisionImportConfig,
} from '../lib/visionImportConfig'
import { TarotCornerBrackets } from '../components/GrimoireOrnaments'
import {
  HomeScriptSelector,
  type HomeLaunchScriptChoice,
} from '../components/home/StorytellerHomeRail'
import {
  filterQuickReviewIds,
  getQuickReviewScopeCounts,
  resolveNextReviewId,
  type QuickReviewScope,
} from '@/lib/importQuickReview'
import {
  ImportQueuePanel,
  type ImportQueueViewItem,
} from '../components/import/ImportQueuePanel'
import { QuickReviewBar } from '../components/import/QuickReviewBar'
import {
  ReplayDraftReviewPane,
  type DraftScriptSwitchChoice,
} from '../components/import/ReplayDraftReviewPane'
import { VisionConfigPanel } from '../components/import/VisionConfigPanel'

type ImportTrack = 'external-ai' | 'byok'
type ByokGroupMode = 'per-image' | 'combine'
type ScriptDetectMode = 'auto-script' | 'fixed-script'

type ImportQueueItem = ImportQueueViewItem

export function ReplayImportPage() {
  const { locale, t } = useLocale('import')
  const navigate = useNavigate()
  const pageTransition = usePageTransition()
  const motionOn = useMotionEnabled()
  const { scripts: customScripts, saveFromSnapshot } = useCustomScripts()

  const [scriptMode, setScriptMode] = useState<ScriptDetectMode>('auto-script')
  const [selectedScript, setSelectedScript] = useState<HomeLaunchScriptChoice>({
    kind: 'official',
    editionId: 'tb',
  })
  const [track, setTrack] = useState<ImportTrack>('external-ai')

  // External AI track state
  const [extSlices, setExtSlices] = useState<ImageSlice[]>([])
  const [extSlicing, setExtSlicing] = useState(false)
  const [extSliceError, setExtSliceError] = useState<string | null>(null)
  const [promptCopied, setPromptCopied] = useState(false)
  const [showPrompt, setShowPrompt] = useState(false)
  const [pasteText, setPasteText] = useState('')
  const [pasteError, setPasteError] = useState<string | null>(null)
  const extFileRef = useRef<HTMLInputElement>(null)

  // BYOK track state
  const [visionConfig, setVisionConfig] = useState<VisionImportConfig>(() =>
    loadVisionImportConfig(),
  )
  const [proxyAvailable, setProxyAvailable] = useState(false)
  const [byokGroupMode, setByokGroupMode] = useState<ByokGroupMode>('per-image')
  const [runningByok, setRunningByok] = useState(false)
  const abortRef = useRef<AbortController | null>(null)
  const byokFileRef = useRef<HTMLInputElement>(null)

  // Shared review queue
  const [queue, setQueue] = useState<ImportQueueItem[]>([])
  const [activeQueueId, setActiveQueueId] = useState<string | null>(null)
  const [quickReviewMode, setQuickReviewMode] = useState(false)
  const [quickReviewScope, setQuickReviewScope] = useState<QuickReviewScope>('unsaved')
  const reviewAnchorRef = useRef<HTMLDivElement>(null)
  const [autoSaveClean, setAutoSaveClean] = useState(true)
  const [autoSavedCount, setAutoSavedCount] = useState(0)
  const [quotaPausedReason, setQuotaPausedReason] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [savingScript, setSavingScript] = useState(false)
  const [savedNotice, setSavedNotice] = useState<{ count: number; lastId?: string } | null>(null)

  useEffect(() => {
    let cancelled = false
    void probeVisionProxyAvailable().then((ok) => {
      if (!cancelled) setProxyAvailable(ok)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const hasUnsavedDrafts = useMemo(
    () =>
      queue.some(
        (q) => q.draft && (q.status === 'ready' || (q.status === 'saved' && Boolean(q.dirty))),
      ),
    [queue],
  )

  const quickReviewCandidates = useMemo(
    () =>
      queue.map((q) => ({
        id: q.id,
        status: q.status,
        hasDraft: Boolean(q.draft),
        warningCount: q.draft?.issues.filter((i) => i.severity === 'warning').length ?? 0,
        dirty: q.dirty,
      })),
    [queue],
  )

  const quickReviewCounts = useMemo(
    () => getQuickReviewScopeCounts(quickReviewCandidates),
    [quickReviewCandidates],
  )

  const quickReviewIds = useMemo(
    () => filterQuickReviewIds(quickReviewCandidates, quickReviewScope),
    [quickReviewCandidates, quickReviewScope],
  )

  useEffect(() => {
    if (!runningByok && !hasUnsavedDrafts) return
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [hasUnsavedDrafts, runningByok])

  const effectiveSelectedScript: HomeLaunchScriptChoice = useMemo(
    () =>
      selectedScript.kind === 'custom' &&
      !customScripts.some((s) => s.id === selectedScript.scriptId)
        ? { kind: 'official', editionId: 'tb' }
        : selectedScript,
    [customScripts, selectedScript],
  )

  const activeSavedScript = useMemo(
    () =>
      effectiveSelectedScript.kind === 'custom'
        ? customScripts.find((s) => s.id === effectiveSelectedScript.scriptId)
        : undefined,
    [customScripts, effectiveSelectedScript],
  )

  const activeScriptSnapshot = useMemo(() => {
    if (activeSavedScript) return activeSavedScript.snapshot
    const editionId =
      effectiveSelectedScript.kind === 'official'
        ? effectiveSelectedScript.editionId
        : 'tb'
    return officialRoleLibrary.buildEditionSnapshot(editionId, locale)
  }, [activeSavedScript, effectiveSelectedScript, locale])

  const knownScriptNames = useMemo(() => {
    const official = officialRoleLibrary
      .listEditions(locale)
      .filter((e) => e.category !== 'collection')
      .map((e) => e.name)
    const custom = customScripts.map((s) => s.name)
    return Array.from(new Set([...official, ...custom]))
  }, [customScripts, locale])

  const generatedPrompt = useMemo(
    () =>
      buildReplayImportPrompt(
        scriptMode === 'fixed-script' ? activeScriptSnapshot : null,
        {
          locale,
          multiGame: false,
          sliceCount: extSlices.length,
          mode: scriptMode,
          knownScriptNames,
        },
      ),
    [activeScriptSnapshot, extSlices.length, knownScriptNames, locale, scriptMode],
  )

  const activeItem =
    queue.find((item) => item.id === activeQueueId) ??
    queue.find((item) => item.draft) ??
    queue[0] ??
    null

  function updateVisionConfig(next: VisionImportConfig) {
    setVisionConfig(next)
    saveVisionImportConfig(next)
  }

  async function handleExternalImageSelected(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return
    const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'))
    if (files.length === 0) return
    setExtSlicing(true)
    setExtSliceError(null)
    try {
      const nextSlices: ImageSlice[] = []
      for (const file of files) {
        const parts = await sliceLongImageFile(file)
        nextSlices.push(...parts)
      }
      setExtSlices(nextSlices)
    } catch (err) {
      setExtSliceError(err instanceof Error ? err.message : 'Slice failed')
    } finally {
      setExtSlicing(false)
      if (extFileRef.current) extFileRef.current.value = ''
    }
  }

  async function handleCopyPrompt() {
    try {
      await navigator.clipboard.writeText(generatedPrompt)
      setPromptCopied(true)
      setTimeout(() => setPromptCopied(false), 1800)
    } catch {
      setShowPrompt(true)
    }
  }

  function handleParsePastedJson() {
    setPasteError(null)
    const extracted = extractJsonPayloadFromAiText(pasteText)
    if (!extracted.ok) {
      setPasteError(`${t('paste.parseErrorPrefix')}${extracted.error}`)
      return
    }
    const nowStamp = Date.now()
    const newItems: ImportQueueItem[] = extracted.items.map((raw, idx) => {
      const resolvedScript = resolveScriptForRawReplay({
        raw,
        customScripts,
        locale,
        ...(scriptMode === 'fixed-script'
          ? { forcedScript: { snapshot: activeScriptSnapshot, savedScript: activeSavedScript } }
          : {}),
      })
      const draft = parseRawReplayForScript(raw, resolvedScript.snapshot, {
        idPrefix: `paste-${nowStamp}`,
        draftIndex: idx,
      })
      return {
        id: `q-${nowStamp}-${idx}`,
        label: draft.title || `${resolvedScript.snapshot.name} #${idx + 1}`,
        files: [],
        slices: idx === 0 ? extSlices : [],
        status: 'ready',
        draft,
        resolvedScript,
        selected: true,
      }
    })
    setQueue((prev) => [...prev, ...newItems])
    setActiveQueueId(newItems[0]?.id ?? null)
    setSavedNotice(null)
  }

  function handleByokFilesAdded(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return
    const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'))
    if (files.length === 0) return
    if (byokGroupMode === 'combine') {
      const id = `byok-${Date.now()}`
      const item: ImportQueueItem = {
        id,
        label: files.length === 1 ? files[0]!.name : `${files[0]!.name} (+${files.length - 1})`,
        files,
        slices: [],
        status: 'pending',
        selected: true,
      }
      setQueue((prev) => [...prev, item])
      setActiveQueueId((cur) => cur ?? id)
    } else {
      const items: ImportQueueItem[] = files.map((file, idx) => ({
        id: `byok-${Date.now()}-${idx}`,
        label: file.name,
        files: [file],
        slices: [],
        status: 'pending',
        selected: true,
      }))
      setQueue((prev) => [...prev, ...items])
      setActiveQueueId((cur) => cur ?? items[0]?.id ?? null)
    }
    setSavedNotice(null)
    if (byokFileRef.current) byokFileRef.current.value = ''
  }

  async function runByokQueue(targetIds?: string[]) {
    if (runningByok) return
    if (
      !visionConfig.baseUrl.trim() ||
      !visionConfig.model.trim() ||
      !visionConfig.apiKey.trim()
    ) {
      setPasteError(t('byok.missingConfigHint'))
      return
    }
    const candidates = queue.filter((item) =>
      targetIds
        ? targetIds.includes(item.id)
        : item.status === 'pending' || item.status === 'error',
    )
    if (candidates.length === 0) return

    const controller = new AbortController()
    abortRef.current = controller
    setRunningByok(true)
    setSavedNotice(null)
    setQuotaPausedReason(null)
    setPasteError(null)

    try {
      for (let i = 0; i < candidates.length; i++) {
        const item = candidates[i]!
        if (controller.signal.aborted) break

        // Pacing buffer between consecutive games to prevent burst 429 limits
        if (i > 0 && visionConfig.requestIntervalSec > 0) {
          try {
            await sleepWithCountdown(
              visionConfig.requestIntervalSec,
              controller.signal,
              (remaining) => {
                setQueue((prev) =>
                  prev.map((q) =>
                    q.id === item.id
                      ? { ...q, progressText: t('byok.waitingPacing', { sec: remaining }) }
                      : q,
                  ),
                )
              },
            )
          } catch (waitErr) {
            if (waitErr instanceof VisionClientError && waitErr.code === 'aborted') {
              setQueue((prev) =>
                prev.map((q) => (q.id === item.id ? { ...q, progressText: undefined } : q)),
              )
              break
            }
          }
        }

        setQueue((prev) =>
          prev.map((q) =>
            q.id === item.id
              ? { ...q, status: 'slicing', error: undefined, progressText: t('slicer.slicing') }
              : q,
          ),
        )

        let slices = item.slices
        try {
          if (slices.length === 0) {
            const collected: ImageSlice[] = []
            for (const file of item.files) {
              collected.push(
                ...(await sliceLongImageFile(file, {
                  maxWidthPx: 1080,
                  jpegQuality: 0.82,
                })),
              )
            }
            slices = collected
          }
          setQueue((prev) =>
            prev.map((q) =>
              q.id === item.id
                ? { ...q, slices, status: 'recognizing', progressText: t('byok.recognizing') }
                : q,
            ),
          )
          const { draft, resolvedScript } = await recognizeReplayImages({
            slices,
            script: scriptMode === 'fixed-script' ? activeScriptSnapshot : null,
            savedScript: scriptMode === 'fixed-script' ? activeSavedScript : undefined,
            customScripts,
            knownScriptNames,
            config: visionConfig,
            locale,
            defaultTitle: item.label.replace(/\.[^.]+$/, ''),
            idPrefix: item.id,
            signal: controller.signal,
            onProgress(p) {
              setQueue((prev) =>
                prev.map((q) =>
                  q.id === item.id
                    ? {
                        ...q,
                        progressText: t('byok.progressBatch', {
                          batch: p.batchIndex,
                          batchTotal: p.batchTotal,
                          start: p.sliceStart,
                          end: p.sliceEnd,
                          total: p.sliceTotal,
                        }),
                      }
                    : q,
                ),
              )
            },
            onWait(info) {
              const key =
                info.reason === 'rate-limit'
                  ? 'byok.waitingRateLimit'
                  : info.reason === 'retry'
                    ? 'byok.waitingRetry'
                    : 'byok.waitingPacing'
              setQueue((prev) =>
                prev.map((q) =>
                  q.id === item.id
                    ? {
                        ...q,
                        progressText: t(key, {
                          sec: info.waitSec,
                          attempt: info.attempt ?? 1,
                          max: info.maxAttempts ?? 2,
                        }),
                      }
                    : q,
                ),
              )
            },
          })

          const warnCount = draft.issues.filter((iss) => iss.severity === 'warning').length
          let autoSavedMatchId: string | undefined
          if (autoSaveClean && warnCount === 0) {
            const match = buildMatchFromImportDraft(draft, resolvedScript.snapshot, {
              savedScript: resolvedScript.savedScript,
            })
            await getMatchService().importMatches([match], 'overwrite')
            autoSavedMatchId = match.id
            setAutoSavedCount((c) => c + 1)
          }

          setQueue((prev) =>
            prev.map((q) =>
              q.id === item.id
                ? {
                    ...q,
                    slices,
                    draft,
                    resolvedScript,
                    label: draft.title || q.label,
                    status: autoSavedMatchId ? 'saved' : 'ready',
                    selected: autoSavedMatchId ? false : true,
                    savedMatchId: autoSavedMatchId,
                    progressText: undefined,
                    error: undefined,
                  }
                : q,
            ),
          )
          if (!autoSavedMatchId) setActiveQueueId(item.id)
        } catch (err) {
          if (err instanceof VisionClientError && err.code === 'aborted') {
            setQueue((prev) =>
              prev.map((q) =>
                q.id === item.id ? { ...q, status: 'pending', progressText: undefined } : q,
              ),
            )
            break
          }
          if (err instanceof VisionClientError && err.code === 'quota-exhausted') {
            // Circuit breaker: keep current and all remaining items pending so 100 games don't cascade red
            setQuotaPausedReason(err.message)
            setQueue((prev) =>
              prev.map((q) =>
                q.id === item.id ? { ...q, slices, status: 'pending', progressText: undefined } : q,
              ),
            )
            break
          }
          const msg =
            err instanceof VisionClientError && err.code === 'cors-blocked'
              ? t('byok.corsHint')
              : err instanceof Error
                ? err.message
                : 'Recognition failed'
          setQueue((prev) =>
            prev.map((q) =>
              q.id === item.id
                ? { ...q, slices, status: 'error', error: msg, progressText: undefined }
                : q,
            ),
          )
        }
      }
    } finally {
      abortRef.current = null
      setRunningByok(false)
    }
  }

  async function saveItems(itemsToSave: ImportQueueItem[]) {
    if (saving || itemsToSave.length === 0) return
    setSaving(true)
    try {
      const built = itemsToSave.map((item) => {
        const script = item.resolvedScript?.snapshot ?? activeScriptSnapshot
        const savedScript = item.resolvedScript?.savedScript
        return {
          itemId: item.id,
          match: buildMatchFromImportDraft(item.draft!, script, {
            savedScript,
            ...(item.savedMatchId ? { matchId: item.savedMatchId } : {}),
          }),
        }
      })
      await getMatchService().importMatches(
        built.map((b) => b.match),
        'overwrite',
      )
      const byItemId = new Map(built.map((b) => [b.itemId, b.match.id]))
      setQueue((prev) =>
        prev.map((q) =>
          byItemId.has(q.id)
            ? {
                ...q,
                status: 'saved',
                selected: false,
                dirty: false,
                savedMatchId: byItemId.get(q.id),
              }
            : q,
        ),
      )
      const lastId = built[built.length - 1]?.match.id
      setSavedNotice({ count: built.length, lastId })
    } finally {
      setSaving(false)
    }
  }

  function handleSwitchActiveScript(choice: DraftScriptSwitchChoice) {
    if (!activeItem?.draft) return
    const raw = activeItem.draft.rawReplay
    if (!raw) return

    let forcedScript:
      | { snapshot: typeof activeScriptSnapshot; savedScript?: typeof activeSavedScript }
      | undefined
    if (choice.kind === 'official') {
      forcedScript = {
        snapshot: officialRoleLibrary.buildEditionSnapshot(choice.editionId, locale),
      }
    } else if (choice.kind === 'custom') {
      const found = customScripts.find((s) => s.id === choice.scriptId)
      if (!found) return
      forcedScript = { snapshot: found.snapshot, savedScript: found }
    }

    const nextResolved = resolveScriptForRawReplay({
      raw,
      customScripts,
      locale,
      ...(forcedScript ? { forcedScript } : {}),
    })
    const nextDraft = parseRawReplayForScript(raw, nextResolved.snapshot, {
      defaultTitle: activeItem.draft.title,
      idPrefix: activeItem.id,
    })

    setQueue((prev) =>
      prev.map((q) =>
        q.id === activeItem.id
          ? {
              ...q,
              draft: nextDraft,
              resolvedScript: nextResolved,
              label: nextDraft.title || q.label,
              ...(q.status === 'saved' ? { dirty: true } : {}),
            }
          : q,
      ),
    )
  }

  function handleUpdateAutoScriptName(name: string) {
    if (!activeItem?.resolvedScript) return
    const nextResolved: ResolvedImportScript = {
      ...activeItem.resolvedScript,
      snapshot: { ...activeItem.resolvedScript.snapshot, name },
    }
    setQueue((prev) =>
      prev.map((q) =>
        q.id === activeItem.id
          ? {
              ...q,
              resolvedScript: nextResolved,
              ...(q.status === 'saved' ? { dirty: true } : {}),
            }
          : q,
      ),
    )
  }

  function handleUpdateCustomRoleFaction(roleId: string, faction: FactionId) {
    if (!activeItem?.resolvedScript) return
    const nextRoles = activeItem.resolvedScript.snapshot.roles.map((r) =>
      r.id === roleId ? { ...r, faction } : r,
    )
    const nextResolved: ResolvedImportScript = {
      ...activeItem.resolvedScript,
      snapshot: { ...activeItem.resolvedScript.snapshot, roles: nextRoles },
    }
    setQueue((prev) =>
      prev.map((q) =>
        q.id === activeItem.id
          ? {
              ...q,
              resolvedScript: nextResolved,
              ...(q.status === 'saved' ? { dirty: true } : {}),
            }
          : q,
      ),
    )
  }

  async function handleSaveAssembledScript() {
    if (!activeItem?.resolvedScript || savingScript) return
    setSavingScript(true)
    try {
      const snap = activeItem.resolvedScript.snapshot
      const res = await saveFromSnapshot(snap, snap.name)
      const nextResolved: ResolvedImportScript = {
        ...activeItem.resolvedScript,
        source: 'library-match',
        savedScript: res.script,
      }
      setQueue((prev) =>
        prev.map((q) =>
          q.id === activeItem.id ? { ...q, resolvedScript: nextResolved } : q,
        ),
      )
    } finally {
      setSavingScript(false)
    }
  }

  const pendingByokCount = queue.filter(
    (q) => q.status === 'pending' || q.status === 'error',
  ).length

  const quickReviewCurrentId =
    activeQueueId && quickReviewIds.includes(activeQueueId)
      ? activeQueueId
      : (quickReviewIds[0] ?? null)
  const quickReviewCurrentIndex = quickReviewCurrentId
    ? quickReviewIds.indexOf(quickReviewCurrentId)
    : -1
  const quickReviewCurrentItem = quickReviewCurrentId
    ? (queue.find((q) => q.id === quickReviewCurrentId) ?? null)
    : null
  const displayReviewItem = quickReviewMode ? quickReviewCurrentItem : activeItem
  const displayReviewScript = displayReviewItem?.resolvedScript?.snapshot ?? activeScriptSnapshot

  function scrollReviewTop() {
    reviewAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  function handleEnterQuickReview() {
    const preferredScope: QuickReviewScope =
      quickReviewCounts.unsaved > 0 ? 'unsaved' : 'all'
    const ids = filterQuickReviewIds(quickReviewCandidates, preferredScope)
    setQuickReviewScope(preferredScope)
    setActiveQueueId(ids[0] ?? activeQueueId)
    setQuickReviewMode(true)
    setTimeout(scrollReviewTop, 60)
  }

  function handleQuickReviewChangeScope(nextScope: QuickReviewScope) {
    const ids = filterQuickReviewIds(quickReviewCandidates, nextScope)
    setQuickReviewScope(nextScope)
    if (!activeQueueId || !ids.includes(activeQueueId)) {
      setActiveQueueId(ids[0] ?? null)
    }
  }

  function handleQuickReviewStep(delta: -1 | 1) {
    if (quickReviewCurrentIndex < 0) return
    const nextIdx = quickReviewCurrentIndex + delta
    if (nextIdx < 0 || nextIdx >= quickReviewIds.length) return
    setActiveQueueId(quickReviewIds[nextIdx]!)
    scrollReviewTop()
  }

  async function handleQuickReviewSaveAndNext() {
    if (!quickReviewCurrentItem?.draft || saving) return
    const needsSave =
      quickReviewCurrentItem.status !== 'saved' || Boolean(quickReviewCurrentItem.dirty)
    if (!needsSave) {
      handleQuickReviewStep(1)
      return
    }
    const willLeaveScope = quickReviewScope === 'unsaved'
    const nextId = resolveNextReviewId(
      quickReviewIds,
      quickReviewCurrentItem.id,
      willLeaveScope,
    )
    await saveItems([quickReviewCurrentItem])
    if (nextId) {
      setActiveQueueId(nextId)
      scrollReviewTop()
    }
  }

  function handleQuickReviewRemoveAndNext() {
    if (!quickReviewCurrentItem || saving) return
    const nextId = resolveNextReviewId(
      quickReviewIds,
      quickReviewCurrentItem.id,
      true,
    )
    setQueue((prev) => prev.filter((q) => q.id !== quickReviewCurrentItem.id))
    setActiveQueueId(nextId)
    scrollReviewTop()
  }

  return (
    <div className="flex flex-col gap-4 pb-10">
      <header className="flex flex-wrap items-end justify-between gap-3 pt-0.5">
        <div>
          <Link
            to="/"
            onClick={(e) => pageTransition(e, '/')}
            className="text-xs text-[var(--ink-muted)] transition-colors hover:text-[var(--accent)]"
          >
            {t('backToList')}
          </Link>
          <p className="font-manuscript mt-1 text-xs tracking-[0.08em] text-[var(--brass)]">
            {t('eyebrow')}
          </p>
          <h2 className="heading-page mt-0.5">{t('title')}</h2>
          <p className="mt-1 max-w-3xl text-xs leading-relaxed text-[var(--ink-muted)]">
            {t('subtitle')}
          </p>
        </div>
      </header>

      {/* Step 1: Script Detection Mode */}
      {!quickReviewMode && (
      <section className="grimoire-sheet p-4">
        <TarotCornerBrackets />
        <div className="relative z-10 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-3">
              <h3 className="heading-card flex items-center gap-1.5">
                <span aria-hidden="true" className="size-1.5 rotate-45 bg-[var(--accent)]" />
                {t('steps.s1')}
              </h3>
              <div
                role="radiogroup"
                aria-label={t('scriptStep.modeAria')}
                className="inline-flex rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-0.5 text-xs"
              >
                {(['auto-script', 'fixed-script'] as const).map((mode) => {
                  const active = scriptMode === mode
                  return (
                    <button
                      key={mode}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      data-testid={`import-script-mode-${mode}`}
                      onClick={() => setScriptMode(mode)}
                      className={`min-h-7 rounded-[2px] px-2.5 text-[11px] font-medium transition-colors ${
                        active
                          ? 'border border-[var(--brass)]/70 bg-[var(--bg-elevated)] text-[var(--ink)]'
                          : 'border border-transparent text-[var(--ink-muted)]'
                      }`}
                    >
                      {mode === 'auto-script' ? t('scriptStep.modeAuto') : t('scriptStep.modeFixed')}
                    </button>
                  )
                })}
              </div>
            </div>
            <Link
              to="/settings#script-library"
              onClick={(e) => pageTransition(e, '/settings#script-library')}
              className="text-xs font-medium text-[var(--crystal)] hover:underline"
            >
              {t('scriptStep.goLibrary')}
            </Link>
          </div>
          {scriptMode === 'auto-script' ? (
            <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
              {t('scriptStep.autoDesc', { libraryCount: 5 + customScripts.length })}
            </p>
          ) : (
            <>
              <p className="text-xs text-[var(--ink-muted)]">{t('scriptStep.hint')}</p>
              <div className="max-w-4xl">
                <HomeScriptSelector
                  selectedScript={effectiveSelectedScript}
                  onSelectScript={setSelectedScript}
                  customScripts={customScripts}
                  motionOn={motionOn}
                  pageTransition={pageTransition}
                  scopeId="import-script-source"
                  testIdPrefix="import"
                />
              </div>
              <p className="text-[11px] text-[var(--ink-muted)]">
                {t('scriptStep.selectedSummary', {
                  name: localizeScriptName(activeScriptSnapshot, locale),
                  count: activeScriptSnapshot.roles.length,
                })}
              </p>
            </>
          )}
        </div>
      </section>
      )}

      {/* Step 2: Dual-track input */}
      {!quickReviewMode && (
      <section className="grimoire-sheet overflow-hidden p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h3 className="heading-card flex items-center gap-1.5">
            <span aria-hidden="true" className="size-1.5 rotate-45 bg-[var(--brass)]" />
            {t('steps.s2')}
          </h3>

          <LayoutGroup id="import-track-tabs">
            <div
              role="tablist"
              aria-label={t('tracks.ariaLabel')}
              className="inline-flex rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-0.5 text-xs"
            >
              {(['external-ai', 'byok'] as const).map((tab) => {
                const active = track === tab
                return (
                  <button
                    key={tab}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-testid={`import-track-tab-${tab}`}
                    onClick={() => setTrack(tab)}
                    className={`relative min-h-8 rounded-[2px] px-3 py-1 font-medium transition-colors touch-manipulation ${
                      active ? 'text-[var(--ink)]' : 'text-[var(--ink-muted)]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="import-track-pill"
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/70 bg-[var(--bg-elevated)]"
                        transition={motionSpring(motionOn, MOTION_SPRINGS.snappy)}
                      />
                    )}
                    <span className="relative z-10">
                      {tab === 'external-ai' ? t('tracks.externalAi') : t('tracks.byok')}
                    </span>
                  </button>
                )
              })}
            </div>
          </LayoutGroup>
        </div>

        <AnimatePresence mode="popLayout" initial={false}>
          <motion.div
            key={track}
            initial={motionOn ? { opacity: 0, x: track === 'byok' ? 12 : -12 } : false}
            animate={{ opacity: 1, x: 0 }}
            exit={
              motionOn
                ? {
                    opacity: 0,
                    x: track === 'byok' ? -12 : 12,
                    pointerEvents: 'none',
                    transition: { duration: 0.14, ease: MOTION_EASE_IN },
                  }
                : { opacity: 0, pointerEvents: 'none' }
            }
            transition={motionOn ? { duration: 0.2, ease: MOTION_EASE } : { duration: 0 }}
            className="flex flex-col gap-3"
          >
            {track === 'external-ai' ? (
              <div data-testid="import-panel-external-ai" className="flex flex-col gap-3">
                <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
                  {t('tracks.externalDesc')}
                </p>

                {/* Local smart slicer */}
                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault()
                    void handleExternalImageSelected(e.dataTransfer.files)
                  }}
                  className="rounded-[2px] border border-dashed border-[var(--brass)]/55 bg-[var(--bg-panel)]/70 p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[var(--ink)]">
                        {t('slicer.uploadTitle')}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                        {t('slicer.uploadHint')}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <input
                        ref={extFileRef}
                        type="file"
                        accept="image/*"
                        multiple
                        data-testid="import-external-file-input"
                        onChange={(e) => void handleExternalImageSelected(e.target.files)}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={extSlicing}
                        onClick={() => extFileRef.current?.click()}
                        className="btn-secondary min-h-8 px-3 text-xs"
                      >
                        {extSlicing ? t('slicer.slicing') : t('slicer.uploadBtn')}
                      </button>
                      {extSlices.length > 0 && (
                        <>
                          <button
                            type="button"
                            onClick={() => void downloadSliceImages(extSlices)}
                            className="btn-primary min-h-8 px-3 text-xs"
                          >
                            {t('slicer.downloadAll', { count: extSlices.length })}
                          </button>
                          <button
                            type="button"
                            onClick={() => setExtSlices([])}
                            className="btn-secondary min-h-8 px-2.5 text-xs"
                          >
                            {t('slicer.clearSlices')}
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {extSliceError && (
                    <p className="mt-2 text-xs text-[var(--accent)]">{extSliceError}</p>
                  )}

                  {extSlices.length > 0 && (
                    <div
                      data-testid="import-slice-strip"
                      className="mt-3 flex flex-col gap-2 border-t border-[var(--line)] pt-2.5"
                    >
                      <p
                        data-testid="import-slice-summary"
                        className="text-[11px] font-medium text-[var(--crystal)] tabular-nums"
                      >
                        {t('slicer.sliceSummary', {
                          count: extSlices.length,
                          width: extSlices[0]!.width,
                        })}
                      </p>
                      <div className="flex gap-2 overflow-x-auto pb-1">
                        {extSlices.map((s) => (
                          <div
                            key={s.filename}
                            className="flex w-24 shrink-0 flex-col overflow-hidden rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)]"
                          >
                            <img
                              src={s.dataUrl}
                              alt={s.filename}
                              className="h-28 w-full object-cover object-top"
                            />
                            <span className="px-1 py-0.5 text-center text-[10px] text-[var(--ink-muted)] tabular-nums">
                              {t('slicer.sliceLabel', { index: s.index + 1, total: s.total })}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Copy prompt controls */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="import-copy-prompt-btn"
                    onClick={() => void handleCopyPrompt()}
                    className="btn-primary min-h-9 px-3.5 text-xs"
                  >
                    {promptCopied
                      ? t('slicer.copiedPrompt')
                      : t('slicer.copyPrompt', {
                          label:
                            scriptMode === 'auto-script'
                              ? t('slicer.copyPromptAutoLabel')
                              : t('slicer.copyPromptFixedLabel', {
                                  count: activeScriptSnapshot.roles.length,
                                }),
                        })}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowPrompt((v) => !v)}
                    className="btn-secondary min-h-9 px-3 text-xs"
                  >
                    {showPrompt ? t('slicer.hidePrompt') : t('slicer.previewPrompt')}
                  </button>
                </div>

                {showPrompt && (
                  <textarea
                    readOnly
                    rows={8}
                    value={generatedPrompt}
                    className="w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/60 p-2.5 font-mono text-[11px] leading-relaxed text-[var(--ink)] outline-none"
                  />
                )}

                {/* Paste JSON */}
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-[var(--ink)]">
                    {t('paste.label')}
                  </label>
                  <textarea
                    rows={6}
                    data-testid="import-paste-json-input"
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                    placeholder={t('paste.placeholder')}
                    className="w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] p-2.5 font-mono text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
                  />
                  {pasteError && (
                    <p className="text-xs text-[var(--accent)]">{pasteError}</p>
                  )}
                  <div>
                    <button
                      type="button"
                      disabled={!pasteText.trim()}
                      data-testid="import-parse-json-btn"
                      onClick={handleParsePastedJson}
                      className="btn-primary min-h-9 px-4 text-xs disabled:opacity-50"
                    >
                      {t('paste.parseBtn')}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div data-testid="import-panel-byok" className="flex flex-col gap-3">
                <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
                  {t('tracks.byokDesc')}
                </p>

                <VisionConfigPanel
                  config={visionConfig}
                  proxyAvailable={proxyAvailable}
                  onChange={updateVisionConfig}
                />

                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <span className="text-[11px] text-[var(--ink-muted)]">
                    {t('byok.modeLabel')}
                  </span>
                  {(['per-image', 'combine'] as const).map((m) => (
                    <label key={m} className="flex cursor-pointer items-center gap-1.5">
                      <input
                        type="radio"
                        name="byok-group-mode"
                        checked={byokGroupMode === m}
                        onChange={() => setByokGroupMode(m)}
                        className="accent-[var(--brass)]"
                      />
                      <span>
                        {m === 'per-image' ? t('byok.modePerImage') : t('byok.modeCombine')}
                      </span>
                    </label>
                  ))}
                </div>

                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault()
                    handleByokFilesAdded(e.dataTransfer.files)
                  }}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-dashed border-[var(--brass)]/55 bg-[var(--bg-panel)]/70 p-3"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-[var(--ink)]">
                      {t('byok.dropTitle')}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                      {t('byok.dropHint')}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      ref={byokFileRef}
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={(e) => handleByokFilesAdded(e.target.files)}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => byokFileRef.current?.click()}
                      className="btn-secondary min-h-8 px-3 text-xs"
                    >
                      {t('byok.dropBtn')}
                    </button>
                    {runningByok ? (
                      <button
                        type="button"
                        onClick={() => abortRef.current?.abort()}
                        className="btn-secondary min-h-8 px-3 text-xs text-[var(--accent)]"
                      >
                        {t('byok.cancelBtn')}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={pendingByokCount === 0}
                        onClick={() => void runByokQueue()}
                        className="btn-primary min-h-8 px-3.5 text-xs disabled:opacity-50"
                      >
                        {t('byok.startBtn', { count: pendingByokCount })}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </section>
      )}

      {/* Step 3: Batch Queue + Split Review Workbench */}
      {queue.length > 0 && (
        <section ref={reviewAnchorRef} className="flex flex-col gap-3 scroll-mt-4">
          {quickReviewMode ? (
            <QuickReviewBar
              scope={quickReviewScope}
              counts={quickReviewCounts}
              currentIndex={quickReviewCurrentIndex}
              totalInScope={quickReviewIds.length}
              currentItem={quickReviewCurrentItem}
              saving={saving}
              onChangeScope={handleQuickReviewChangeScope}
              onPrev={() => handleQuickReviewStep(-1)}
              onNext={() => handleQuickReviewStep(1)}
              onSaveAndNext={() => void handleQuickReviewSaveAndNext()}
              onRemoveAndNext={handleQuickReviewRemoveAndNext}
              onExit={() => setQuickReviewMode(false)}
            />
          ) : (
            <ImportQueuePanel
              queue={queue}
              activeItemId={activeItem?.id ?? null}
              runningByok={runningByok}
              saving={saving}
              autoSaveClean={autoSaveClean}
              autoSavedCount={autoSavedCount}
              quotaPausedReason={quotaPausedReason}
              savedNotice={savedNotice}
              onChangeAutoSaveClean={setAutoSaveClean}
              onSelectActive={setActiveQueueId}
              onToggleSelected={(id, selected) =>
                setQueue((prev) => prev.map((q) => (q.id === id ? { ...q, selected } : q)))
              }
              onRemoveItem={(id) => setQueue((prev) => prev.filter((q) => q.id !== id))}
              onRetryItems={(ids) => void runByokQueue(ids)}
              onStartOrResume={() => void runByokQueue()}
              onPause={() => abortRef.current?.abort()}
              onSaveCurrent={() => {
                if (activeItem?.draft && (activeItem.status !== 'saved' || activeItem.dirty)) {
                  void saveItems([activeItem])
                }
              }}
              onSaveSelected={() =>
                void saveItems(
                  queue.filter((item) => item.selected && item.draft && item.status !== 'saved'),
                )
              }
              onSaveAllClean={() =>
                void saveItems(
                  queue.filter(
                    (item) =>
                      item.status === 'ready' &&
                      item.draft &&
                      item.draft.issues.filter((i) => i.severity === 'warning').length === 0,
                  ),
                )
              }
              onClearQueue={() => {
                setQueue([])
                setActiveQueueId(null)
                setQuickReviewMode(false)
                setSavedNotice(null)
                setQuotaPausedReason(null)
                setAutoSavedCount(0)
              }}
              onEnterQuickReview={handleEnterQuickReview}
              onOpenLastMatch={(id) => navigate(`/matches/${id}`)}
              onNavigateHome={(e) => pageTransition(e, '/')}
            />
          )}

          {displayReviewItem?.draft && (
            <ReplayDraftReviewPane
              key={displayReviewItem.id}
              draft={displayReviewItem.draft}
              script={displayReviewScript}
              resolvedScript={displayReviewItem.resolvedScript}
              customScripts={customScripts}
              slices={displayReviewItem.slices}
              savingScript={savingScript}
              onChange={(nextDraft) =>
                setQueue((prev) =>
                  prev.map((q) =>
                    q.id === displayReviewItem.id
                      ? {
                          ...q,
                          draft: nextDraft,
                          label: nextDraft.title || q.label,
                          ...(q.status === 'saved' ? { dirty: true } : {}),
                        }
                      : q,
                  ),
                )
              }
              onSwitchScript={
                displayReviewItem.draft.rawReplay ? handleSwitchActiveScript : undefined
              }
              onUpdateAutoScriptName={handleUpdateAutoScriptName}
              onUpdateCustomRoleFaction={handleUpdateCustomRoleFaction}
              onSaveAssembledScript={handleSaveAssembledScript}
            />
          )}
        </section>
      )}
    </div>
  )
}

export default ReplayImportPage
