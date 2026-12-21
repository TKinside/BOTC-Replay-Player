import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { AnimatePresence, LayoutGroup, motion, useIsPresent } from 'motion/react'
import { formatPhaseLabel, type FactionId, type Match, type RoleDef, type SavedCustomScript } from '@/domain'
import { getCustomScriptService, getMatchService } from '@/application'
import { countScriptCustomQuickActions } from '@/lib/customRoleQuickActions'
import { exportScriptSnapshotToTownsquareJson } from '@/lib/customScriptLibrary'
import { deriveLivePlayerStatuses } from '@/lib/playerStatusSync'
import { derivePlayerTimeline } from '@/lib/playerTimeline'
import { localizeRoleName, localizeScriptName } from '@/lib/roleLocalization'
import {
  buildProfilePath,
  computeWinRatePercent,
  filterProfileMatches,
  filterProfileScripts,
  type PublicProfileMatchSummary,
  type PublicProfileResponse,
  type PublicProfileScriptSummary,
} from '@/lib/socialContent'
import { getLongImageStyleConfig, getLogDisplayStyleConfig } from '../lib/appSettings'
import { requestAuthModal } from '../lib/authApi'
import { FACTION_COLOR, getFactionLabel } from '../lib/factionColor'
import { downloadTextFile } from '../lib/fileDownload'
import {
  MOTION_DURATION,
  MOTION_SPRINGS,
  motionExitTransition,
  motionSpring,
  motionTransition,
} from '../lib/motionPrefs'
import {
  addBookmark,
  batchUpdateItemVisibility,
  fetchPublicProfile,
  fetchPublicProfileMatch,
  fetchPublicProfileScript,
  removeBookmark,
  SocialApiError,
} from '../lib/socialApi'
import { useAppSettings } from '../hooks/useAppSettings'
import { useAuth } from '../hooks/useAuth'
import { useLocale } from '../hooks/useLocale'
import { useMotionEnabled } from '../hooks/useMotionLevel'
import { DraftingEmptyEmblem } from '../components/DraftingEmptyEmblem'
import { EventLogText } from '../components/EventLogText'
import { TarotCornerBrackets } from '../components/GrimoireOrnaments'
import { GrimoireSkeleton } from '../components/GrimoireSkeleton'
import { ReplayPlaybackPanel } from '../components/ReplayPlaybackPanel'
import { RoleIcon } from '../components/RoleIcon'
import { SeatingCircle } from '../components/SeatingCircle'
import { GrimoireDialogSurface } from '../components/motion/GrimoireDialog'
import { UserAvatar } from '../components/social/UserAvatar'
import { UserGroupBadge } from '../components/social/UserGroupBadge'

type ProfileTab = 'matches' | 'scripts'

const FACTION_ORDER: readonly FactionId[] = [
  'townsfolk',
  'outsider',
  'minion',
  'demon',
  'traveler',
  'fabled',
  'loric',
  'unknown',
]

function makeLocalMatchCopy(source: Match): Match {
  const now = new Date().toISOString()
  const rand = Math.random().toString(36).slice(2, 8)
  return {
    ...source,
    id: `match_${Date.now()}_${rand}`,
    createdAt: now,
    updatedAt: now,
  }
}

async function importScriptToLocalLibrary(script: SavedCustomScript): Promise<void> {
  const svc = getCustomScriptService()
  const res = await svc.saveFromSnapshot(script.snapshot, script.name)
  if (script.customRoleActions) {
    await svc.importRoleQuickActionsMap(res.script.id, script.customRoleActions, 'merge')
  }
}

function ReadOnlyMatchLogView({
  match,
  blindMode,
}: {
  match: Match
  blindMode: boolean
}) {
  const { locale } = useLocale()
  const { settings } = useAppSettings()
  const displayStyle = useMemo(() => getLogDisplayStyleConfig(settings), [settings])
  const timeline = useMemo(() => derivePlayerTimeline(match), [match])
  const statusSync = useMemo(() => deriveLivePlayerStatuses(match, timeline), [match, timeline])

  const displayMatch = useMemo<Match>(() => {
    if (!blindMode) return match
    return {
      ...match,
      players: match.players.map((p) => ({
        ...p,
        roleId: undefined,
        cognitiveOverrideRoleId: undefined,
      })),
    }
  }, [match, blindMode])

  const displayPlayers = useMemo(() => {
    if (!blindMode) return timeline.latestPlayers
    return timeline.latestPlayers.map((p) => ({
      ...p,
      roleId: undefined,
      cognitiveOverrideRoleId: undefined,
      gainedAbilities: undefined,
      claimedRoles: undefined,
    }))
  }, [timeline.latestPlayers, blindMode])

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
      <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-3">
        <SeatingCircle
          match={displayMatch}
          effectivePlayers={displayPlayers}
          statusSync={statusSync}
          onSelectPlayer={() => {}}
          embedded
          compact
        />
      </div>

      <div className="space-y-3">
        {match.phases.map((phase) => {
          const events = match.events.filter((ev) => ev.phaseId === phase.id)
          if (events.length === 0) return null
          return (
            <section
              key={phase.id}
              className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] p-3"
            >
              <h4 className="mb-2 border-b border-[var(--line)]/70 pb-1 text-xs font-semibold text-[var(--ink)]">
                {phase.label || formatPhaseLabel(phase.kind, phase.index, locale)}
              </h4>
              <ol className="space-y-1.5 text-xs leading-relaxed text-[var(--ink)]">
                {events.map((ev) => {
                  const beforePlayers = timeline.playersBeforeEvent.get(ev.id) ?? timeline.initialPlayers
                  const beforeStatuses = statusSync.statusBeforeEvent.get(ev.id) ?? statusSync.byPlayerId
                  return (
                    <li key={ev.id} className="rounded-[2px] bg-[var(--bg-panel)]/70 px-2.5 py-1.5">
                      <EventLogText
                        text={ev.text ?? ''}
                        roles={match.script.roles}
                        players={beforePlayers}
                        playerStatuses={beforeStatuses}
                        customStatusColors={statusSync.customStatusColors}
                        displayStyle={displayStyle}
                        maskPlayerRoles={blindMode}
                      />
                    </li>
                  )
                })}
              </ol>
            </section>
          )
        })}
      </div>
    </div>
  )
}

function MatchViewerModalBody({
  match,
  onClose,
}: {
  match: Match
  onClose: () => void
}) {
  const { locale, t } = useLocale()
  const { settings } = useAppSettings()
  const isPresent = useIsPresent()
  const exportStyle = useMemo(() => getLongImageStyleConfig(settings), [settings])

  const [viewMode, setViewMode] = useState<'replay' | 'log'>('replay')
  const [blindMode, setBlindMode] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!isPresent) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [isPresent, onClose])

  const handleExportPng = async () => {
    if (exporting) return
    setExporting(true)
    setError(null)
    try {
      const blob = await getMatchService().exportLongImage(match, {
        style: exportStyle,
        locale,
      })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `${localizeScriptName(match.script, locale)}-${match.id}.png`
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '导出长图失败')
    } finally {
      setExporting(false)
    }
  }

  const handleImportScript = async () => {
    try {
      await getCustomScriptService().saveFromSnapshot(match.script)
      setNotice(t('common:profile.importedScript', { name: localizeScriptName(match.script, locale) }))
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '导入剧本失败')
    }
  }

  const handleSaveCopy = async () => {
    try {
      await getMatchService().save(makeLocalMatchCopy(match))
      setNotice(t('common:profile.savedMatchCopy'))
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '保存副本失败')
    }
  }

  return (
    <div className="relative p-4 sm:p-5">
      <TarotCornerBrackets />
      <div className="relative z-10 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] pb-3">
          <div className="min-w-0">
            <h3 className="heading-card truncate text-[var(--ink)]">
              {match.title || localizeScriptName(match.script, locale)}
            </h3>
            <p className="text-[11px] text-[var(--ink-muted)]">
              {localizeScriptName(match.script, locale)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setViewMode(viewMode === 'replay' ? 'log' : 'replay')}
              className="btn-secondary min-h-8 px-2.5 text-xs"
            >
              {viewMode === 'replay' ? t('common:share.tabLog') : t('common:share.tabReplay')}
            </button>
            {viewMode === 'log' ? (
              <button
                type="button"
                onClick={() => setBlindMode((v) => !v)}
                className="btn-secondary min-h-8 px-2.5 text-xs"
              >
                {blindMode ? t('common:share.blindToggleOff') : t('common:share.blindToggleOn')}
              </button>
            ) : null}
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExportPng()}
              className="btn-secondary min-h-8 px-2.5 text-xs"
            >
              {exporting ? t('common:share.exportingPngBtn') : t('common:share.exportPngBtn')}
            </button>
            <button
              type="button"
              onClick={() => void handleImportScript()}
              className="btn-secondary min-h-8 px-2.5 text-xs"
            >
              {t('common:profile.importScript')}
            </button>
            <button
              type="button"
              onClick={() => void handleSaveCopy()}
              className="btn-primary min-h-8 px-3 text-xs"
            >
              {t('common:profile.saveMatchCopy')}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('common:actions.close')}
              className="btn-ghost px-2 py-1 text-xs"
            >
              ✕
            </button>
          </div>
        </div>

        {notice ? (
          <div className="rounded-[2px] border border-[var(--brass)]/50 bg-[var(--bg-deep)] px-3 py-1.5 text-xs text-[var(--ink)]">
            {notice}
          </div>
        ) : null}
        {error ? (
          <div
            role="alert"
            className="rounded-[2px] border border-[var(--danger)]/45 bg-[#F4E6E3]/80 px-3 py-1.5 text-xs text-[var(--danger)]"
          >
            {error}
          </div>
        ) : null}

        {viewMode === 'replay' ? (
          <ReplayPlaybackPanel
            match={match}
            exportStyle={exportStyle}
            initialPerspective="omniscient"
            onGoToLog={() => setViewMode('log')}
          />
        ) : (
          <ReadOnlyMatchLogView match={match} blindMode={blindMode} />
        )}
      </div>
    </div>
  )
}

function ScriptViewerModalBody({
  script,
  onClose,
}: {
  script: SavedCustomScript
  onClose: () => void
}) {
  const { locale, t } = useLocale()
  const isPresent = useIsPresent()
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!isPresent) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [isPresent, onClose])

  const groupedRoles = useMemo(() => {
    const map = new Map<FactionId, RoleDef[]>()
    for (const role of script.snapshot.roles) {
      const list = map.get(role.faction) ?? []
      list.push(role)
      map.set(role.faction, list)
    }
    return FACTION_ORDER.filter((f) => (map.get(f)?.length ?? 0) > 0).map((f) => ({
      faction: f,
      roles: map.get(f)!,
    }))
  }, [script.snapshot.roles])

  const quickActionCount = useMemo(
    () => countScriptCustomQuickActions(script.customRoleActions),
    [script.customRoleActions],
  )

  const handleImport = async () => {
    try {
      await importScriptToLocalLibrary(script)
      setNotice(t('common:profile.importedScript', { name: script.name }))
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '导入剧本失败')
    }
  }

  const handleExportJson = () => {
    const jsonText = exportScriptSnapshotToTownsquareJson(
      script.snapshot,
      script.rawJson,
      script.customRoleActions,
    )
    downloadTextFile(`${script.name}.json`, jsonText)
  }

  return (
    <div className="relative p-5">
      <TarotCornerBrackets />
      <div className="relative z-10 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] pb-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="heading-card text-[var(--ink)]">{script.name}</h3>
              {script.version ? (
                <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-muted)]">
                  {script.version}
                </span>
              ) : null}
            </div>
            <p className="mt-0.5 text-[11px] text-[var(--ink-muted)] tabular-nums">
              {t('common:profile.roleCount', { count: script.snapshot.roles.length })}
              {quickActionCount > 0
                ? ` · ${t('common:profile.quickActionCount', { count: quickActionCount })}`
                : ''}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleExportJson}
              className="btn-secondary min-h-8 px-2.5 text-xs"
            >
              {t('common:share.exportJsonBtn')}
            </button>
            <button
              type="button"
              onClick={() => void handleImport()}
              className="btn-primary min-h-8 px-3 text-xs"
            >
              {t('common:profile.importScript')}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('common:actions.close')}
              className="btn-ghost px-2 py-1 text-xs"
            >
              ✕
            </button>
          </div>
        </div>

        {notice ? (
          <div className="rounded-[2px] border border-[var(--brass)]/50 bg-[var(--bg-deep)] px-3 py-1.5 text-xs text-[var(--ink)]">
            {notice}
          </div>
        ) : null}
        {error ? (
          <div
            role="alert"
            className="rounded-[2px] border border-[var(--danger)]/45 bg-[#F4E6E3]/80 px-3 py-1.5 text-xs text-[var(--danger)]"
          >
            {error}
          </div>
        ) : null}

        <div className="space-y-4">
          {groupedRoles.map(({ faction, roles }) => (
            <section key={faction} className="space-y-2">
              <h4
                className="border-b border-[var(--line)]/65 pb-1 text-xs font-semibold"
                style={{ color: FACTION_COLOR[faction] }}
              >
                {getFactionLabel(faction, locale)} ({roles.length})
              </h4>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {roles.map((role) => (
                  <div
                    key={role.id}
                    className="flex items-start gap-2.5 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] p-2.5"
                  >
                    <RoleIcon role={role} size={34} />
                    <div className="min-w-0 flex-1">
                      <div
                        className="truncate text-xs font-semibold"
                        style={{ color: FACTION_COLOR[role.faction] }}
                      >
                        {localizeRoleName(role, locale)}
                      </div>
                      {role.ability ? (
                        <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-[var(--ink-muted)]">
                          {role.ability}
                        </p>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}

/** Public storyteller profile showcase page (`/u/:handle`). */
export function ProfilePage() {
  const { handle = '' } = useParams<{ handle: string }>()
  const { locale, t } = useLocale()
  const motionOn = useMotionEnabled()
  const { user } = useAuth()
  const isLoggedIn = Boolean(user)

  const [loading, setLoading] = useState(true)
  const [data, setData] = useState<PublicProfileResponse | null>(null)
  const [errorState, setErrorState] = useState<'not_found' | 'private' | 'login_required' | 'other' | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const [isBookmarked, setIsBookmarked] = useState(false)
  const [bookmarkBusy, setBookmarkBusy] = useState(false)
  const [batchBusy, setBatchBusy] = useState(false)
  const [copiedLink, setCopiedLink] = useState(false)

  const [activeTab, setActiveTab] = useState<ProfileTab>('matches')
  const [filterQuery, setFilterQuery] = useState('')

  const [activeMatch, setActiveMatch] = useState<Match | null>(null)
  const [activeScript, setActiveScript] = useState<SavedCustomScript | null>(null)
  const [openingItemId, setOpeningItemId] = useState<string | null>(null)
  const [importedScriptIds, setImportedScriptIds] = useState<Set<string>>(() => new Set())
  const [toast, setToast] = useState<string | null>(null)

  const showToast = useCallback((msg: string) => {
    setToast(msg)
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr))
    }, 2400)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    queueMicrotask(() => {
      if (controller.signal.aborted) return
      setLoading(true)
      setErrorState(null)
      setErrorMsg(null)
      setData(null)
      void fetchPublicProfile(handle, controller.signal)
        .then((res) => {
          if (!controller.signal.aborted) {
            setData(res)
            setIsBookmarked(res.isBookmarked)
          }
        })
        .catch((err: unknown) => {
          if (controller.signal.aborted) return
          if (err instanceof SocialApiError) {
            if (err.status === 401 || err.code === 'LOGIN_REQUIRED') {
              setErrorState('login_required')
            } else if (err.status === 403 || err.code === 'PROFILE_PRIVATE') {
              setErrorState('private')
            } else if (err.status === 404 || err.code === 'NOT_FOUND') {
              setErrorState('not_found')
            } else {
              setErrorState('other')
              setErrorMsg(err.message)
            }
          } else {
            setErrorState('other')
            setErrorMsg(err instanceof Error ? err.message : '加载失败')
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false)
        })
    })
    return () => controller.abort()
  }, [handle, user?.id])

  const filteredMatches = useMemo(
    () => (data ? filterProfileMatches(data.matches, filterQuery) : []),
    [data, filterQuery],
  )
  const filteredScripts = useMemo(
    () => (data ? filterProfileScripts(data.scripts, filterQuery) : []),
    [data, filterQuery],
  )

  const handleToggleBookmark = async () => {
    if (!data || bookmarkBusy) return
    if (!isLoggedIn) {
      requestAuthModal()
      return
    }
    setBookmarkBusy(true)
    try {
      if (isBookmarked) {
        await removeBookmark(data.profile.handle)
        setIsBookmarked(false)
      } else {
        await addBookmark(data.profile.handle)
        setIsBookmarked(true)
      }
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : '操作失败')
    } finally {
      setBookmarkBusy(false)
    }
  }

  const handleCopyProfileLink = async () => {
    if (!data) return
    const url = `${window.location.origin}${buildProfilePath(data.profile.handle)}`
    try {
      await navigator.clipboard.writeText(url)
      setCopiedLink(true)
      window.setTimeout(() => setCopiedLink(false), 1800)
    } catch {
      showToast(url)
    }
  }

  const handleOpenMatch = async (item: PublicProfileMatchSummary) => {
    if (!data || openingItemId) return
    setOpeningItemId(item.clientId)
    try {
      const res = await fetchPublicProfileMatch(data.profile.handle, item.clientId)
      setActiveMatch(res.match)
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : '加载对局失败')
    } finally {
      setOpeningItemId(null)
    }
  }

  const handleOpenScript = async (item: PublicProfileScriptSummary) => {
    if (!data || openingItemId) return
    setOpeningItemId(item.clientId)
    try {
      const res = await fetchPublicProfileScript(data.profile.handle, item.clientId)
      setActiveScript(res.script)
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : '加载剧本失败')
    } finally {
      setOpeningItemId(null)
    }
  }

  const handleQuickImportScript = async (item: PublicProfileScriptSummary) => {
    if (!data || openingItemId) return
    setOpeningItemId(`import-${item.clientId}`)
    try {
      const res = await fetchPublicProfileScript(data.profile.handle, item.clientId)
      await importScriptToLocalLibrary(res.script)
      setImportedScriptIds((prev) => new Set(prev).add(item.clientId))
      showToast(t('common:profile.importedScript', { name: item.name }))
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : '导入剧本失败')
    } finally {
      setOpeningItemId(null)
    }
  }

  const handleBatchVisibility = async (visibility: 'public' | 'private') => {
    if (!data || batchBusy) return
    const kind = activeTab === 'scripts' ? 'script' : 'match'
    setBatchBusy(true)
    try {
      const res = await batchUpdateItemVisibility(kind, visibility)
      showToast(t('common:profileOwner.batchDone', { count: res.updatedCount }))
      const refreshed = await fetchPublicProfile(data.profile.handle)
      setData(refreshed)
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : '操作失败')
    } finally {
      setBatchBusy(false)
    }
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl py-4">
        <GrimoireSkeleton
          variant="panel"
          label={locale === 'en' ? 'Loading profile' : '正在加载档案'}
        />
      </div>
    )
  }

  if (errorState || !data) {
    const title =
      errorState === 'private'
        ? t('common:profile.privateTitle')
        : errorState === 'login_required'
          ? t('common:profile.loginRequiredTitle')
          : t('common:profile.notFoundTitle')
    const desc =
      errorState === 'private'
        ? t('common:profile.privateDesc')
        : errorState === 'login_required'
          ? t('common:profile.loginRequiredDesc')
          : errorMsg || t('common:profile.notFoundDesc')

    return (
      <div className="mx-auto max-w-xl py-10">
        <div className="grimoire-sheet relative flex flex-col items-center gap-3 px-6 py-10 text-center">
          <TarotCornerBrackets />
          <DraftingEmptyEmblem variant="folio" className="size-11" />
          <h2 className="heading-card text-[var(--ink)]">{title}</h2>
          <p className="max-w-sm text-xs leading-relaxed text-[var(--ink-muted)]">{desc}</p>
          <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
            {errorState === 'login_required' ? (
              <button
                type="button"
                onClick={() => requestAuthModal()}
                className="btn-primary min-h-9 px-4 text-xs"
              >
                {t('common:profile.loginNowBtn')}
              </button>
            ) : null}
            <Link to="/" className="btn-secondary inline-flex min-h-9 items-center px-4 text-xs">
              {t('common:profile.backHome')}
            </Link>
          </div>
        </div>
      </div>
    )
  }

  const { profile, isOwner, stats, matches, scripts } = data
  const visLabel =
    profile.profileVisibility === 'public'
      ? t('common:profile.visibilityPublic')
      : profile.profileVisibility === 'logged_in'
        ? t('common:profile.visibilityLoggedIn')
        : t('common:profile.visibilityPrivate')
  const decidedMatches = stats ? stats.goodWins + stats.evilWins : 0
  const goodPct = stats ? computeWinRatePercent(stats.goodWins, decidedMatches) : 0
  const evilPct = stats ? computeWinRatePercent(stats.evilWins, decidedMatches) : 0

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4 py-2">
      <header className="grimoire-sheet relative p-5 sm:p-6">
        <TarotCornerBrackets ornate />
        <div className="relative z-10 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <UserAvatar
              avatarUrl={profile.avatarUrl}
              displayName={profile.displayName}
              handle={profile.handle}
              size="lg"
            />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="heading-page truncate text-[var(--ink)]">
                  {profile.displayName}
                </h2>
                <UserGroupBadge badge={profile.groupBadge} />
                <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-muted)]">
                  {visLabel}
                </span>
              </div>
              <p className="font-mono text-xs text-[var(--ink-muted)]">@{profile.handle}</p>
              <p className="max-w-2xl text-xs leading-relaxed text-[var(--ink)]">
                {profile.bio.trim() || t('common:social.noBio')}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopyProfileLink()}
              className="btn-secondary min-h-9 px-3 text-xs"
            >
              {copiedLink ? t('common:profile.copied') : t('common:profile.copyLink')}
            </button>
            {isOwner ? (
              <button
                type="button"
                onClick={() => requestAuthModal()}
                className="btn-primary min-h-9 px-3.5 text-xs"
              >
                {t('common:profile.editProfile')}
              </button>
            ) : (
              <button
                type="button"
                disabled={bookmarkBusy}
                data-testid="profile-bookmark-btn"
                onClick={() => void handleToggleBookmark()}
                className={`min-h-9 rounded-[2px] border px-3.5 text-xs font-medium transition-colors ${
                  isBookmarked
                    ? 'border-[var(--brass)] bg-[var(--bg-deep)] text-[var(--ink)]'
                    : 'btn-primary'
                }`}
              >
                {isBookmarked ? t('common:social.bookmarked') : t('common:social.bookmarkAdd')}
              </button>
            )}
          </div>
        </div>
      </header>

      {toast ? (
        <div
          role="status"
          className="rounded-[2px] border border-[var(--brass)]/50 bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--ink)]"
        >
          {toast}
        </div>
      ) : null}

      {stats !== null ? (
        <section
          data-testid="profile-stats-card"
          className="grimoire-sheet relative p-4 sm:p-5"
        >
          <TarotCornerBrackets />
          <div className="relative z-10 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="heading-card text-[var(--ink)]">
                {t('common:profile.statsTitle')}
              </h3>
              <span className="text-xs font-semibold text-[var(--ink)] tabular-nums">
                {t('common:profile.statsTotalMatches', { count: stats.totalMatches })}
              </span>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs tabular-nums">
                <span className="font-medium text-[var(--good)]">
                  {t('common:profile.statsGoodWins', { count: stats.goodWins })} ({goodPct}%)
                </span>
                <span className="font-medium text-[var(--evil)]">
                  {t('common:profile.statsEvilWins', { count: stats.evilWins })} ({evilPct}%)
                </span>
              </div>
              <div className="flex h-2.5 w-full overflow-hidden rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]">
                <motion.div
                  initial={motionOn ? { scaleX: 0 } : false}
                  animate={{ scaleX: goodPct / 100 }}
                  transition={motionTransition(motionOn, 0.45)}
                  style={{ transformOrigin: 'left center' }}
                  className="h-full w-full bg-[var(--good)]"
                />
                <motion.div
                  initial={motionOn ? { scaleX: 0 } : false}
                  animate={{ scaleX: evilPct / 100 }}
                  transition={motionTransition(motionOn, 0.45)}
                  style={{ transformOrigin: 'right center' }}
                  className="h-full w-full bg-[var(--evil)]"
                />
              </div>
            </div>

            {stats.topScripts.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <span className="text-[11px] text-[var(--ink-muted)]">
                  {t('common:profile.statsTopScripts')}:
                </span>
                {stats.topScripts.slice(0, 5).map((item) => (
                  <span
                    key={item.scriptName}
                    className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-0.5 text-[11px] text-[var(--ink)] tabular-nums"
                  >
                    {item.scriptName} · {item.count}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <LayoutGroup id="profile-showcase-tabs">
          <div
            role="tablist"
            className="inline-flex w-full items-center gap-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-1 sm:w-auto"
          >
            {(
              [
                {
                  id: 'matches',
                  testId: 'profile-tab-matches',
                  label: t('common:profile.tabMatches'),
                  count: matches.length,
                },
                {
                  id: 'scripts',
                  testId: 'profile-tab-scripts',
                  label: t('common:profile.tabScripts'),
                  count: scripts.length,
                },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={tab.testId}
                  onClick={() => setActiveTab(tab.id)}
                  className={`relative flex-1 rounded-[2px] px-4 py-1.5 text-xs transition-colors sm:flex-initial ${
                    active
                      ? 'font-semibold text-[var(--ink)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {active ? (
                    <motion.span
                      layoutId="profile-showcase-tab-pill"
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/60 bg-[var(--bg-elevated)] shadow-xs"
                      transition={motionSpring(motionOn, MOTION_SPRINGS.smooth)}
                    />
                  ) : null}
                  <span className="relative z-10 inline-flex items-center justify-center gap-1.5 whitespace-nowrap">
                    <span>{tab.label}</span>
                    <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                      {tab.count}
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
        </LayoutGroup>

        <input
          type="search"
          value={filterQuery}
          onChange={(e) => setFilterQuery(e.target.value)}
          placeholder={t('common:profile.filterPlaceholder')}
          className="w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-3 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)] sm:w-64"
        />
      </div>

      {isOwner && data.ownerTotals ? (
        <div
          data-testid="profile-owner-batch-bar"
          className="flex flex-col gap-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/75 px-3 py-2 sm:flex-row sm:items-center sm:justify-between"
        >
          <span className="text-xs text-[var(--ink-muted)] tabular-nums">
            {t('common:profileOwner.summary', {
              publicCount:
                activeTab === 'scripts'
                  ? data.ownerTotals.publicScripts
                  : data.ownerTotals.publicMatches,
              totalCount:
                activeTab === 'scripts'
                  ? data.ownerTotals.totalScripts
                  : data.ownerTotals.totalMatches,
            })}
            {!user?.allowPublicProfile ? (
              <span className="ml-2 text-[var(--accent)]">
                ({t('common:profileOwner.groupBlockedHint')})
              </span>
            ) : null}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={batchBusy || user?.allowPublicProfile === false}
              data-testid="profile-batch-publish-btn"
              onClick={() => void handleBatchVisibility('public')}
              className="btn-secondary min-h-8 px-3 text-[11px]"
            >
              {batchBusy
                ? t('common:profileOwner.busy')
                : t('common:profileOwner.publishAllBtn')}
            </button>
            <button
              type="button"
              disabled={batchBusy}
              data-testid="profile-batch-hide-btn"
              onClick={() => void handleBatchVisibility('private')}
              className="btn-ghost min-h-8 border border-[var(--line)] px-3 text-[11px]"
            >
              {t('common:profileOwner.hideAllBtn')}
            </button>
          </div>
        </div>
      ) : null}

      <div className="relative min-h-[180px]">
        <AnimatePresence mode="popLayout" initial={false}>
          {activeTab === 'matches' ? (
            <motion.div
              key="profile-panel-matches"
              role="tabpanel"
              initial={motionOn ? { opacity: 0, y: 4 } : false}
              animate={{ opacity: 1, y: 0 }}
              exit={{
                opacity: 0,
                pointerEvents: 'none',
                transition: motionExitTransition(motionOn, MOTION_DURATION.exit),
              }}
              transition={motionTransition(motionOn, MOTION_DURATION.enter)}
            >
              {filteredMatches.length === 0 ? (
                <div className="grimoire-sheet flex flex-col items-center gap-2 px-4 py-12 text-center">
                  <DraftingEmptyEmblem variant="scroll" className="size-9" />
                  <p className="text-xs text-[var(--ink-muted)]">
                    {t('common:profile.noPublicMatches')}
                  </p>
                </div>
              ) : (
                <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {filteredMatches.map((m) => (
                    <li
                      key={m.clientId}
                      className="grimoire-sheet flex flex-col justify-between gap-3 p-4"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <h4 className="min-w-0 truncate text-sm font-semibold text-[var(--ink)]">
                            {m.title || m.scriptName}
                          </h4>
                          {m.winner === 'good' || m.winner === 'evil' ? (
                            <span
                              className={`rounded-[2px] border px-1.5 py-0.5 text-[10px] font-medium ${
                                m.winner === 'good'
                                  ? 'border-[var(--good)]/40 text-[var(--good)]'
                                  : 'border-[var(--evil)]/40 text-[var(--evil)]'
                              }`}
                            >
                              {m.winner === 'good'
                                ? t('common:outcomeBadge.good')
                                : t('common:outcomeBadge.evil')}
                            </span>
                          ) : null}
                        </div>
                        <p className="text-xs text-[var(--ink-muted)]">
                          {m.scriptName}
                          {m.scriptVersion ? ` (${m.scriptVersion})` : ''}
                        </p>
                        <p className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                          {m.playerCount}P · {m.eventCount} events
                        </p>
                      </div>
                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={openingItemId === m.clientId}
                          onClick={() => void handleOpenMatch(m)}
                          className="btn-secondary min-h-8 px-3 text-xs"
                        >
                          {t('common:profile.viewMatch')}
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </motion.div>
          ) : (
            <motion.div
              key="profile-panel-scripts"
              role="tabpanel"
              initial={motionOn ? { opacity: 0, y: 4 } : false}
              animate={{ opacity: 1, y: 0 }}
              exit={{
                opacity: 0,
                pointerEvents: 'none',
                transition: motionExitTransition(motionOn, MOTION_DURATION.exit),
              }}
              transition={motionTransition(motionOn, MOTION_DURATION.enter)}
            >
              {filteredScripts.length === 0 ? (
                <div className="grimoire-sheet flex flex-col items-center gap-2 px-4 py-12 text-center">
                  <DraftingEmptyEmblem variant="folio" className="size-9" />
                  <p className="text-xs text-[var(--ink-muted)]">
                    {t('common:profile.noPublicScripts')}
                  </p>
                </div>
              ) : (
                <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {filteredScripts.map((s) => {
                    const imported = importedScriptIds.has(s.clientId)
                    return (
                      <li
                        key={s.clientId}
                        className="grimoire-sheet flex flex-col justify-between gap-3 p-4"
                      >
                        <button
                          type="button"
                          onClick={() => void handleOpenScript(s)}
                          className="min-w-0 space-y-1 text-left"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="truncate text-sm font-semibold text-[var(--ink)]">
                              {s.name}
                            </h4>
                            {s.scriptVersion ? (
                              <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-muted)]">
                                {s.scriptVersion}
                              </span>
                            ) : null}
                          </div>
                          <p className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                            {t('common:profile.roleCount', { count: s.roleCount })}
                            {s.quickActionCount > 0
                              ? ` · ${t('common:profile.quickActionCount', { count: s.quickActionCount })}`
                              : ''}
                          </p>
                        </button>
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            disabled={openingItemId === `import-${s.clientId}`}
                            onClick={() => void handleQuickImportScript(s)}
                            className="btn-primary min-h-8 px-3 text-xs"
                          >
                            {imported
                              ? t('common:profile.importedScript', { name: s.name })
                              : t('common:profile.importScript')}
                          </button>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <AnimatePresence>
        {activeMatch ? (
          <GrimoireDialogSurface
            key="profile-match-viewer-surface"
            variant="center"
            zIndexClass="z-40"
            ariaLabel={activeMatch.title || activeMatch.script.name}
            panelClassName="w-full max-w-5xl max-h-[92dvh] overflow-y-auto"
            onBackdropClick={() => setActiveMatch(null)}
          >
            <MatchViewerModalBody
              match={activeMatch}
              onClose={() => setActiveMatch(null)}
            />
          </GrimoireDialogSurface>
        ) : null}
      </AnimatePresence>

      <AnimatePresence>
        {activeScript ? (
          <GrimoireDialogSurface
            key="profile-script-viewer-surface"
            variant="center"
            zIndexClass="z-40"
            ariaLabel={activeScript.name}
            panelClassName="w-full max-w-4xl max-h-[90dvh] overflow-y-auto"
            onBackdropClick={() => setActiveScript(null)}
          >
            <ScriptViewerModalBody
              script={activeScript}
              onClose={() => setActiveScript(null)}
            />
          </GrimoireDialogSurface>
        ) : null}
      </AnimatePresence>
    </div>
  )
}

export default ProfilePage
