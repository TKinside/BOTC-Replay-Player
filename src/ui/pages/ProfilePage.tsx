import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { AnimatePresence, LayoutGroup, motion, useIsPresent } from 'motion/react'
import { type FactionId, type Match, type RoleDef, type SavedCustomScript } from '@/domain'
import { getCustomScriptService } from '@/application'
import { countScriptCustomQuickActions } from '@/lib/customRoleQuickActions'
import {
  formatSeatNumber,
  type ClaimedMatchItem,
  type ClaimedMatchesResponse,
} from '@/lib/communityContent'
import { exportScriptSnapshotToTownsquareJson } from '@/lib/customScriptLibrary'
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
import { updateSelfProfile } from '../lib/authApi'
import { fetchProfileClaimedMatches } from '../lib/communityApi'
import { FACTION_COLOR, getFactionLabel } from '../lib/factionColor'
import { downloadTextFile } from '../lib/fileDownload'
import { resolveFolioBinding } from '../lib/folioTheme'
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
import { useAuth } from '../hooks/useAuth'
import { useLocale } from '../hooks/useLocale'
import { useMotionEnabled } from '../hooks/useMotionLevel'
import { DraftingEmptyEmblem } from '../components/DraftingEmptyEmblem'
import { TarotCornerBrackets } from '../components/GrimoireOrnaments'
import { GrimoireSkeleton } from '../components/GrimoireSkeleton'
import { RoleIcon } from '../components/RoleIcon'
import { FolioBookStage } from '../components/motion/FolioBookStage'
import {
  GuestShareConversionCard,
  useAccountFeatureGate,
} from '../components/auth/FeatureUnlockGate'
import { GrimoireDialogSurface } from '../components/motion/GrimoireDialog'
import {
  MatchReadOnlyStage,
  type MatchReadOnlyStageAuthor,
} from '../components/social/MatchReadOnlyStage'
import {
  PublicMatchViewerModal,
  type PublicMatchViewerAuthor,
} from '../components/social/PublicMatchViewerModal'
import { ClaimedPlayerStatsCard } from '../components/community/ClaimedPlayerStatsCard'
import { UserAvatar } from '../components/social/UserAvatar'
import { UserGroupBadge } from '../components/social/UserGroupBadge'

type ProfileTab = 'matches' | 'scripts' | 'claimed'
type MatchFocusSection = 'comments' | 'claims' | null

function parseFocusSection(raw: string | null): MatchFocusSection {
  if (raw === 'comments' || raw === 'claims') return raw
  return null
}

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

async function importScriptToLocalLibrary(script: SavedCustomScript): Promise<void> {
  const svc = getCustomScriptService()
  const res = await svc.saveFromSnapshot(script.snapshot, script.name)
  if (script.customRoleActions) {
    await svc.importRoleQuickActionsMap(res.script.id, script.customRoleActions, 'merge')
  }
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

const FACTION_SET: ReadonlySet<string> = new Set<FactionId>(FACTION_ORDER)

function toFactionId(raw: string | null | undefined): FactionId {
  return raw && FACTION_SET.has(raw) ? (raw as FactionId) : 'unknown'
}

function claimedOutcomeSpineColor(won: boolean | null): string {
  if (won === true) return '#35536B'
  if (won === false) return '#8E3B36'
  return '#9C7A3C'
}

function outcomeSpineColor(winner: PublicProfileMatchSummary['winner']): string {
  if (winner === 'good') return '#35536B'
  if (winner === 'evil') return '#8E3B36'
  return '#9C7A3C'
}

/** Public storyteller profile showcase page (`/u/:handle`). */
export function ProfilePage() {
  const { handle = '' } = useParams<{ handle: string }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const { locale, t } = useLocale()
  const motionOn = useMotionEnabled()
  const { user, setUser } = useAuth()
  const gate = useAccountFeatureGate()
  const isLoggedIn = Boolean(user)
  const selectedMatchId = (searchParams.get('m') ?? '').trim() || null
  const focusSection = parseFocusSection(searchParams.get('focus'))
  const useModalForUrlMatch = Boolean(selectedMatchId && focusSection)

  const [loading, setLoading] = useState(true)
  const [data, setData] = useState<PublicProfileResponse | null>(null)
  const [errorState, setErrorState] = useState<'not_found' | 'private' | 'login_required' | 'other' | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const [isBookmarked, setIsBookmarked] = useState(false)
  const [bookmarkBusy, setBookmarkBusy] = useState(false)
  const [batchBusy, setBatchBusy] = useState(false)
  const [copiedLink, setCopiedLink] = useState(false)

  // Inline owner folio title rename state
  const [renamingFolio, setRenamingFolio] = useState(false)
  const [folioDraft, setFolioDraft] = useState('')
  const [folioSaveBusy, setFolioSaveBusy] = useState(false)
  const [folioRenameErr, setFolioRenameErr] = useState<string | null>(null)

  const [activeTab, setActiveTab] = useState<ProfileTab>('matches')
  const [filterQuery, setFilterQuery] = useState('')

  const [claimedState, setClaimedState] = useState<{
    handle: string
    data: ClaimedMatchesResponse | null
    loading: boolean
  }>({ handle: '', data: null, loading: false })

  const [claimedViewerModal, setClaimedViewerModal] = useState<{
    clientId: string
    match: Match
    author: PublicMatchViewerAuthor | null
    initialSection: MatchFocusSection
  } | null>(null)

  const [readerState, setReaderState] = useState<{
    key: string
    match: Match | null
    author: MatchReadOnlyStageAuthor | null
    error: string | null
  }>({ key: '', match: null, author: null, error: null })
  const [pageTurnDir, setPageTurnDir] = useState<1 | -1>(1)

  const [wasReadingMatch, setWasReadingMatch] = useState(Boolean(selectedMatchId))
  if (wasReadingMatch !== Boolean(selectedMatchId)) {
    setWasReadingMatch(Boolean(selectedMatchId))
    if (!selectedMatchId) {
      setReaderState({ key: '', match: null, author: null, error: null })
    }
  }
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
      setRenamingFolio(false)
      setFolioRenameErr(null)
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

  const profileHandle = data?.profile.handle ?? ''

  useEffect(() => {
    if (!profileHandle) return
    const controller = new AbortController()
    queueMicrotask(() => {
      if (controller.signal.aborted) return
      setClaimedState((prev) => ({
        handle: profileHandle,
        data: prev.handle === profileHandle ? prev.data : null,
        loading: true,
      }))
      void fetchProfileClaimedMatches(profileHandle, controller.signal)
        .then((res) => {
          if (!controller.signal.aborted) {
            setClaimedState({ handle: profileHandle, data: res, loading: false })
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setClaimedState({ handle: profileHandle, data: null, loading: false })
          }
        })
    })
    return () => controller.abort()
  }, [profileHandle])

  const claimedData = claimedState.handle === profileHandle ? claimedState.data : null
  const claimedLoading = claimedState.handle === profileHandle && claimedState.loading
  const claimedMatches = useMemo(
    () => claimedData?.items ?? [],
    [claimedData?.items],
  )
  const filteredClaimedMatches = useMemo(() => {
    const q = filterQuery.trim().toLowerCase()
    if (!q) return claimedMatches
    return claimedMatches.filter((item) => {
      const title = (item.matchTitle ?? '').toLowerCase()
      const script = item.scriptName.toLowerCase()
      const version = (item.scriptVersion ?? '').toLowerCase()
      const ownerName = item.ownerDisplayName.toLowerCase()
      const ownerHandle = item.ownerHandle.toLowerCase()
      const role = (item.roleName ?? '').toLowerCase()
      const seat = item.seatName.toLowerCase()
      return (
        title.includes(q) ||
        script.includes(q) ||
        version.includes(q) ||
        ownerName.includes(q) ||
        ownerHandle.includes(q) ||
        role.includes(q) ||
        seat.includes(q)
      )
    })
  }, [claimedMatches, filterQuery])

  const openProfileMatch = useCallback(
    (clientId: string, replace = false) => {
      const next = new URLSearchParams(searchParams)
      next.delete('focus')
      next.delete('comment')
      next.delete('claim')
      next.set('m', clientId)
      setSearchParams(next, replace ? { replace: true } : undefined)
    },
    [searchParams, setSearchParams],
  )

  const closeProfileMatch = useCallback(() => {
    const next = new URLSearchParams(searchParams)
    next.delete('m')
    next.delete('focus')
    next.delete('comment')
    next.delete('claim')
    setSearchParams(next, { replace: true })
  }, [searchParams, setSearchParams])

  const targetMatchKey =
    profileHandle && selectedMatchId ? `${profileHandle}:${selectedMatchId}` : ''
  const readerNavBusy = Boolean(targetMatchKey && readerState.key !== targetMatchKey)

  useEffect(() => {
    if (!profileHandle || !selectedMatchId) return
    const controller = new AbortController()
    const key = `${profileHandle}:${selectedMatchId}`
    void fetchPublicProfileMatch(profileHandle, selectedMatchId, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) {
          setReaderState({
            key,
            match: res.match,
            author: res.author,
            error: null,
          })
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setReaderState({
            key,
            match: null,
            author: null,
            error: err instanceof Error ? err.message : t('common:publicPlaza.loadFailed'),
          })
        }
      })
    return () => controller.abort()
  }, [profileHandle, selectedMatchId, t])

  useEffect(() => {
    if (!selectedMatchId || useModalForUrlMatch || activeScript) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      const activeEl = document.activeElement
      if (
        activeEl instanceof HTMLInputElement ||
        activeEl instanceof HTMLTextAreaElement ||
        activeEl instanceof HTMLSelectElement
      ) {
        return
      }
      e.preventDefault()
      closeProfileMatch()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectedMatchId, useModalForUrlMatch, activeScript, closeProfileMatch])

  const handleToggleBookmark = async () => {
    if (!data || bookmarkBusy) return
    if (!isLoggedIn) {
      gate.openUnlockModal()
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

  const handleOpenMatch = (item: PublicProfileMatchSummary) => {
    setPageTurnDir(1)
    openProfileMatch(item.clientId, false)
  }

  const handleOpenClaimedMatch = async (item: ClaimedMatchItem) => {
    if (openingItemId) return
    setOpeningItemId(`claimed-${item.claimId}`)
    try {
      const res = await fetchPublicProfileMatch(item.ownerHandle, item.matchClientId)
      setClaimedViewerModal({
        clientId: item.matchClientId,
        match: res.match,
        author: res.author,
        initialSection: null,
      })
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : t('common:publicPlaza.loadFailed'))
    } finally {
      setOpeningItemId(null)
    }
  }

  const handleCloseViewerModal = useCallback(() => {
    if (claimedViewerModal) {
      setClaimedViewerModal(null)
      return
    }
    if (useModalForUrlMatch) {
      closeProfileMatch()
    }
  }, [claimedViewerModal, useModalForUrlMatch, closeProfileMatch])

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

  const handleSaveFolioTitle = async (e: FormEvent) => {
    e.preventDefault()
    if (!data || folioSaveBusy) return
    setFolioSaveBusy(true)
    setFolioRenameErr(null)
    try {
      const res = await updateSelfProfile({ folioTitle: folioDraft.trim() })
      const nextTitle = res.user.folioTitle ?? ''
      setUser(res.user)
      setData((prev) =>
        prev
          ? {
              ...prev,
              profile: {
                ...prev.profile,
                folioTitle: nextTitle,
              },
            }
          : prev,
      )
      setRenamingFolio(false)
      showToast(t('common:publicPlaza.folioTitleSaved'))
    } catch (err: unknown) {
      setFolioRenameErr(
        err instanceof Error ? err.message : t('common:publicPlaza.folioTitleSaveFailed'),
      )
    } finally {
      setFolioSaveBusy(false)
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
                onClick={gate.openUnlockModal}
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
  const binding = resolveFolioBinding(profile.handle, profile.groupBadge?.tone ?? null)
  const effectiveFolioTitle = isOwner
    ? (user?.folioTitle ?? profile.folioTitle ?? '')
    : (profile.folioTitle ?? '')
  const displayFolioTitle =
    effectiveFolioTitle.trim() ||
    t('common:publicPlaza.defaultFolioTitle', { name: profile.displayName })
  const visLabel =
    profile.profileVisibility === 'public'
      ? t('common:profile.visibilityPublic')
      : profile.profileVisibility === 'logged_in'
        ? t('common:profile.visibilityLoggedIn')
        : t('common:profile.visibilityPrivate')
  const decidedMatches = stats ? stats.goodWins + stats.evilWins : 0
  const goodPct = stats ? computeWinRatePercent(stats.goodWins, decidedMatches) : 0
  const evilPct = stats ? computeWinRatePercent(stats.evilWins, decidedMatches) : 0

  if (selectedMatchId && !useModalForUrlMatch) {
    const navList = filteredMatches.some((m) => m.clientId === selectedMatchId)
      ? filteredMatches
      : matches
    const currentIndex = navList.findIndex((m) => m.clientId === selectedMatchId)
    const activeSummary = currentIndex >= 0 ? (navList[currentIndex] ?? null) : null
    const hasPrev = currentIndex > 0
    const hasNext = currentIndex >= 0 && currentIndex < navList.length - 1
    const positionLabel =
      currentIndex >= 0
        ? t('common:matchReader.matchPosition', {
            index: currentIndex + 1,
            total: navList.length,
          })
        : undefined
    const readerMatch = readerState.key.startsWith(`${profile.handle}:`)
      ? readerState.match
      : null
    const readerError = readerState.key === targetMatchKey ? readerState.error : null
    const readerAuthor: MatchReadOnlyStageAuthor =
      (readerState.key.startsWith(`${profile.handle}:`) ? readerState.author : null) ?? {
        handle: profile.handle,
        displayName: profile.displayName,
        avatarUrl: profile.avatarUrl,
        groupBadge: profile.groupBadge,
      }
    const coverTitle =
      activeSummary?.title ||
      readerMatch?.title ||
      activeSummary?.scriptName ||
      (readerMatch ? localizeScriptName(readerMatch.script, locale) : displayFolioTitle)
    const coverMeta =
      activeSummary?.scriptName ||
      (readerMatch ? localizeScriptName(readerMatch.script, locale) : undefined)

    return (
      <div className="mx-auto max-w-6xl space-y-3 py-2">
        {toast ? (
          <div
            role="status"
            className="rounded-[2px] border border-[var(--brass)]/50 bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--ink)]"
          >
            {toast}
          </div>
        ) : null}

        <FolioBookStage
          folioKey={`profile-reader:${profile.handle}`}
          binding={binding}
          coverTitle={coverTitle}
          coverSubtitle={profile.displayName}
          coverMeta={coverMeta}
          coverAvatar={
            <UserAvatar
              avatarUrl={profile.avatarUrl}
              displayName={profile.displayName}
              handle={profile.handle}
              size="md"
            />
          }
        >
          <div className="p-4 sm:p-6">
            {readerError ? (
              <div className="space-y-3">
                <button
                  type="button"
                  data-testid="reader-back-btn"
                  onClick={closeProfileMatch}
                  className="btn-secondary min-h-8 px-2.5 text-xs"
                >
                  ← {t('common:matchReader.backToSpread')}
                </button>
                <p
                  role="alert"
                  className="rounded-[2px] border border-[var(--danger)]/40 bg-[#F4E6E3]/80 px-3 py-2 text-xs text-[var(--danger)]"
                >
                  {readerError}
                </p>
              </div>
            ) : readerMatch ? (
              <MatchReadOnlyStage
                match={readerMatch}
                author={readerAuthor}
                backLabel={t('common:matchReader.backToSpread')}
                onBack={closeProfileMatch}
                positionLabel={positionLabel}
                hasPrev={hasPrev}
                hasNext={hasNext}
                navBusy={readerNavBusy}
                pageTurnDirection={pageTurnDir}
                onPrev={
                  hasPrev
                    ? () => {
                        setPageTurnDir(-1)
                        openProfileMatch(navList[currentIndex - 1]!.clientId, true)
                      }
                    : undefined
                }
                onNext={
                  hasNext
                    ? () => {
                        setPageTurnDir(1)
                        openProfileMatch(navList[currentIndex + 1]!.clientId, true)
                      }
                    : undefined
                }
                spineColor={binding.spineBg}
                onNotice={showToast}
              />
            ) : (
              <div className="space-y-3">
                <button
                  type="button"
                  data-testid="reader-back-btn"
                  onClick={closeProfileMatch}
                  className="btn-secondary min-h-8 px-2.5 text-xs"
                >
                  ← {t('common:matchReader.backToSpread')}
                </button>
                <GrimoireSkeleton variant="panel" label={t('common:loading.generic')} />
              </div>
            )}
          </div>
        </FolioBookStage>
      </div>
    )
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4 py-2">
      <div className="folio-open-spread relative overflow-hidden p-5 pl-6 sm:p-6 sm:pl-7">
        {/* Crisp 3px left mineral spine accent bar */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-[3px]"
          style={{ backgroundColor: binding.spineBg }}
        />
        {/* Subtle corner registration ticks */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-2 left-3 h-2 w-2 border-t border-l border-[var(--brass)]/50"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-2 right-2 h-2 w-2 border-t border-r border-[var(--brass)]/50"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-2 left-3 h-2 w-2 border-b border-l border-[var(--brass)]/50"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-2 bottom-2 h-2 w-2 border-r border-b border-[var(--brass)]/50"
        />

        <header className="relative z-10 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <UserAvatar
              avatarUrl={profile.avatarUrl}
              displayName={profile.displayName}
              handle={profile.handle}
              size="lg"
            />
            <div className="min-w-0 flex-1 space-y-1.5">
              {renamingFolio ? (
                <form
                  onSubmit={(e) => void handleSaveFolioTitle(e)}
                  className="flex flex-wrap items-center gap-1.5"
                >
                  <input
                    type="text"
                    maxLength={24}
                    autoFocus
                    data-testid="profile-rename-folio-input"
                    value={folioDraft}
                    onChange={(e) => setFolioDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        e.stopPropagation()
                        setRenamingFolio(false)
                        setFolioRenameErr(null)
                      }
                    }}
                    placeholder={t('common:publicPlaza.folioTitlePlaceholder')}
                    className="min-h-8 min-w-[200px] flex-1 rounded-[2px] border border-[var(--brass)] bg-[var(--bg-panel)] px-2.5 py-1 text-sm text-[var(--ink)] outline-none sm:max-w-xs"
                  />
                  <button
                    type="submit"
                    disabled={folioSaveBusy}
                    data-testid="profile-rename-folio-save"
                    className="btn-primary min-h-8 px-3 text-xs"
                  >
                    {folioSaveBusy ? t('common:auth.submitting') : t('common:actions.save')}
                  </button>
                  <button
                    type="button"
                    disabled={folioSaveBusy}
                    onClick={() => {
                      setRenamingFolio(false)
                      setFolioRenameErr(null)
                    }}
                    className="btn-ghost min-h-8 px-2 text-xs"
                  >
                    {t('common:actions.cancel')}
                  </button>
                </form>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <h2
                    data-testid="profile-folio-title"
                    style={{ textWrap: 'balance' }}
                    className="heading-page text-[var(--ink)]"
                  >
                    {displayFolioTitle}
                  </h2>
                  {isOwner ? (
                    <button
                      type="button"
                      data-testid="profile-rename-folio-btn"
                      onClick={() => {
                        setFolioDraft(effectiveFolioTitle)
                        setFolioRenameErr(null)
                        setRenamingFolio(true)
                      }}
                      className="btn-ghost min-h-7 border border-[var(--line)] px-2 text-[11px] text-[var(--ink-muted)] hover:border-[var(--brass)] hover:text-[var(--ink)]"
                    >
                      {t('common:publicPlaza.folioRenameBtn')}
                    </button>
                  ) : null}
                </div>
              )}

              {folioRenameErr ? (
                <p className="text-xs text-[var(--danger)]">{folioRenameErr}</p>
              ) : null}

              <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-muted)]">
                <span className="font-medium text-[var(--ink)]">{profile.displayName}</span>
                <UserGroupBadge badge={profile.groupBadge} />
                <span className="font-mono">@{profile.handle}</span>
                <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-muted)]">
                  {visLabel}
                </span>
              </div>

              <p className="max-w-2xl text-xs leading-relaxed text-[var(--ink-muted)]">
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
                onClick={gate.openUnlockModal}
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
        </header>

        {stats !== null ? (
          <section
            data-testid="profile-stats-card"
            className="relative z-10 mt-5 border-t border-[var(--line)]/80 pt-4"
          >
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] lg:items-end">
              <div className="space-y-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2 tabular-nums">
                  <div className="flex items-baseline gap-1.5">
                    <span className="font-manuscript text-[28px] leading-none font-normal tracking-tight text-[var(--ink)]">
                      {stats.totalMatches}
                    </span>
                    <span className="text-xs text-[var(--ink-muted)]">
                      {locale === 'en' ? 'matches' : '局'}
                    </span>
                    <span aria-hidden="true" className="text-xs text-[var(--line-ornament)]">
                      ·
                    </span>
                    <span className="text-[11px] text-[var(--ink-muted)]">
                      {t('common:profile.statsTitle')}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-medium text-[#35536B]">
                      {t('common:profile.statsGoodWins', { count: stats.goodWins })} ({goodPct}%)
                    </span>
                    <span className="text-[var(--line-ornament)]">·</span>
                    <span className="font-medium text-[#8E3B36]">
                      {t('common:profile.statsEvilWins', { count: stats.evilWins })} ({evilPct}%)
                    </span>
                  </div>
                </div>

                {/* Crisp 2px architectural Good/Evil hairline */}
                <div className="flex h-[2px] w-full overflow-hidden bg-[var(--bg-deep)]">
                  {decidedMatches > 0 ? (
                    <>
                      <motion.div
                        initial={motionOn ? { scaleX: 0 } : false}
                        animate={{ scaleX: 1 }}
                        transition={motionTransition(motionOn, 0.36)}
                        style={{
                          width: `${goodPct}%`,
                          transformOrigin: 'left center',
                          backgroundColor: '#35536B',
                        }}
                        className="h-full"
                      />
                      <motion.div
                        initial={motionOn ? { scaleX: 0 } : false}
                        animate={{ scaleX: 1 }}
                        transition={motionTransition(motionOn, 0.36)}
                        style={{
                          width: `${evilPct}%`,
                          transformOrigin: 'right center',
                          backgroundColor: '#8E3B36',
                        }}
                        className="h-full"
                      />
                    </>
                  ) : (
                    <span className="w-full bg-[var(--line)]" />
                  )}
                </div>
              </div>

              {stats.topScripts.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5 lg:justify-end">
                  <span className="text-[11px] text-[var(--ink-muted)]">
                    {t('common:profile.statsTopScripts')}:
                  </span>
                  {stats.topScripts.slice(0, 5).map((item) => (
                    <span
                      key={item.scriptName}
                      className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/85 px-2 py-0.5 text-[11px] text-[var(--ink)] tabular-nums"
                    >
                      {item.scriptName} · {item.count}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          </section>
        ) : null}
      </div>

      {toast ? (
        <div
          role="status"
          className="rounded-[2px] border border-[var(--brass)]/50 bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--ink)]"
        >
          {toast}
        </div>
      ) : null}

      {useModalForUrlMatch && readerState.key === targetMatchKey && readerState.error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-[var(--danger)]/40 bg-[#F4E6E3]/80 px-3 py-2 text-xs text-[var(--danger)]"
        >
          <span>{readerState.error}</span>
          <button
            type="button"
            onClick={closeProfileMatch}
            className="btn-ghost min-h-7 px-2 text-xs text-[var(--danger)]"
          >
            {t('common:actions.close')}
          </button>
        </div>
      ) : null}

      {(profile.showStatsOnProfile || isOwner) &&
      ((claimedData?.stats.totalGames ?? 0) > 0 || activeTab === 'claimed') ? (
        <ClaimedPlayerStatsCard
          stats={claimedData?.stats}
          loading={claimedLoading && !claimedData}
        />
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
                {
                  id: 'claimed',
                  testId: 'profile-tab-claimed',
                  label: t('common:profile.tabClaimed'),
                  count: claimedMatches.length,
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

      {isOwner && data.ownerTotals && activeTab !== 'claimed' ? (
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
                      className="folio-dossier-card relative flex flex-col justify-between gap-3 overflow-hidden py-3.5 pr-4 pl-5"
                    >
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-y-0 left-0 w-[3px]"
                        style={{ backgroundColor: outcomeSpineColor(m.winner) }}
                      />
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <h4 className="font-manuscript min-w-0 flex-1 truncate text-base font-semibold text-[var(--ink)]">
                            {m.title || m.scriptName}
                          </h4>
                          <span
                            className={`shrink-0 rounded-[2px] border px-1.5 py-0.5 text-[10px] font-medium ${
                              m.winner === 'good'
                                ? 'border-[#35536B]/35 bg-[#35536B]/8 text-[#35536B]'
                                : m.winner === 'evil'
                                  ? 'border-[#8E3B36]/35 bg-[#8E3B36]/8 text-[#8E3B36]'
                                  : 'border-[#9C7A3C]/35 bg-[#9C7A3C]/8 text-[#8A692F]'
                            }`}
                          >
                            {m.winner === 'good'
                              ? t('common:outcomeBadge.good')
                              : m.winner === 'evil'
                                ? t('common:outcomeBadge.evil')
                                : m.winner === 'other'
                                  ? t('common:publicPlaza.winnerOther')
                                  : t('common:outcomeBadge.ongoing')}
                          </span>
                        </div>
                        <p className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--ink-muted)] tabular-nums">
                          <span>{m.scriptName}</span>
                          {m.scriptVersion ? (
                            <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-1 font-mono text-[10px]">
                              {m.scriptVersion}
                            </span>
                          ) : null}
                          <span>· {m.playerCount}P</span>
                          <span>
                            · {m.eventCount} {locale === 'en' ? 'logs' : '条'}
                          </span>
                        </p>
                      </div>
                      <div className="flex items-center justify-between gap-2 border-t border-[var(--line)]/60 pt-2">
                        <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                          {m.updatedAt.slice(0, 10)}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleOpenMatch(m)}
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
          ) : activeTab === 'scripts' ? (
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
                    const scriptSpine = resolveFolioBinding(s.name).spineBg
                    return (
                      <li
                        key={s.clientId}
                        className="folio-booklet-tile relative flex flex-col justify-between gap-3 overflow-hidden py-3.5 pr-4 pl-5"
                      >
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-y-0 left-0 w-[3px]"
                          style={{ backgroundColor: scriptSpine }}
                        />
                        <button
                          type="button"
                          onClick={() => void handleOpenScript(s)}
                          className="min-w-0 space-y-1 text-left outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brass)]"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="font-manuscript truncate text-base font-semibold text-[var(--ink)]">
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
                        <div className="flex items-center justify-between gap-2 border-t border-[var(--line)]/60 pt-2">
                          <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                            {s.updatedAt.slice(0, 10)}
                          </span>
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
          ) : (
            <motion.div
              key="profile-panel-claimed"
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
              {claimedLoading && !claimedData ? (
                <GrimoireSkeleton variant="panel" label={t('common:loading.generic')} />
              ) : filteredClaimedMatches.length === 0 ? (
                <div className="grimoire-sheet flex flex-col items-center gap-2 px-4 py-12 text-center">
                  <DraftingEmptyEmblem variant="scroll" className="size-9" />
                  <p className="text-xs text-[var(--ink-muted)]">
                    {t('common:profile.noClaimedMatches')}
                  </p>
                </div>
              ) : (
                <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {filteredClaimedMatches.map((item) => {
                    const faction = toFactionId(item.faction)
                    const busy = openingItemId === `claimed-${item.claimId}`
                    return (
                      <li
                        key={item.claimId}
                        data-testid={`profile-claimed-match-${item.matchClientId}`}
                        className="folio-dossier-card relative flex flex-col justify-between gap-3 overflow-hidden py-3.5 pr-4 pl-5"
                      >
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-y-0 left-0 w-[3px]"
                          style={{ backgroundColor: claimedOutcomeSpineColor(item.won) }}
                        />
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <h4 className="font-manuscript min-w-0 flex-1 truncate text-base font-semibold text-[var(--ink)]">
                              {item.matchTitle || item.scriptName}
                            </h4>
                            <span
                              className={`shrink-0 rounded-[2px] border px-1.5 py-0.5 text-[10px] font-medium ${
                                item.won === true
                                  ? 'border-[#35536B]/35 bg-[#35536B]/8 text-[#35536B]'
                                  : item.won === false
                                    ? 'border-[#8E3B36]/35 bg-[#8E3B36]/8 text-[#8E3B36]'
                                    : 'border-[#9C7A3C]/35 bg-[#9C7A3C]/8 text-[#8A692F]'
                              }`}
                            >
                              {item.won === true
                                ? t('common:profile.claimedWin')
                                : item.won === false
                                  ? t('common:profile.claimedLoss')
                                  : t('common:profile.claimedDraw')}
                            </span>
                          </div>
                          <p className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--ink-muted)] tabular-nums">
                            <span>{item.scriptName}</span>
                            {item.scriptVersion ? (
                              <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-1 font-mono text-[10px]">
                                {item.scriptVersion}
                              </span>
                            ) : null}
                            <span>· {item.playerCount}P</span>
                            <span>·</span>
                            <span
                              className="font-medium"
                              style={{ color: FACTION_COLOR[faction] }}
                            >
                              {item.roleName
                                ? t('common:profile.claimedSeatMeta', {
                                    seat: item.seatIndex + 1,
                                    role: item.roleName,
                                  })
                                : `${formatSeatNumber(item.seatIndex, locale)} · ${item.seatName}`}
                            </span>
                          </p>
                        </div>
                        <div className="flex items-center justify-between gap-2 border-t border-[var(--line)]/60 pt-2">
                          <div className="flex min-w-0 items-center gap-1.5 text-[11px] text-[var(--ink-muted)]">
                            <UserAvatar
                              avatarUrl={item.ownerAvatarUrl}
                              displayName={item.ownerDisplayName}
                              handle={item.ownerHandle}
                              size="xs"
                            />
                            <span className="truncate">
                              {t('common:profile.claimedByStoryteller', {
                                name: item.ownerDisplayName,
                              })}
                            </span>
                            <span className="shrink-0 tabular-nums">
                              · {item.playedAt.slice(0, 10)}
                            </span>
                          </div>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleOpenClaimedMatch(item)}
                            className="btn-secondary min-h-8 shrink-0 px-3 text-xs"
                          >
                            {busy ? t('common:loading.generic') : t('common:profile.viewMatch')}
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

      <PublicMatchViewerModal
        match={
          claimedViewerModal
            ? claimedViewerModal.match
            : useModalForUrlMatch && readerState.key === targetMatchKey
              ? readerState.match
              : null
        }
        author={
          claimedViewerModal
            ? claimedViewerModal.author
            : useModalForUrlMatch && readerState.key === targetMatchKey
              ? (readerState.author ?? {
                  handle: profile.handle,
                  displayName: profile.displayName,
                  avatarUrl: profile.avatarUrl,
                  groupBadge: profile.groupBadge,
                })
              : null
        }
        matchClientId={
          claimedViewerModal
            ? claimedViewerModal.clientId
            : useModalForUrlMatch
              ? (selectedMatchId ?? undefined)
              : undefined
        }
        initialSection={
          claimedViewerModal
            ? claimedViewerModal.initialSection
            : useModalForUrlMatch
              ? focusSection
              : null
        }
        onClose={handleCloseViewerModal}
      />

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

      {!data.isOwner ? (
        <GuestShareConversionCard authorName={data.profile.displayName} />
      ) : null}
    </div>
  )
}

export default ProfilePage
