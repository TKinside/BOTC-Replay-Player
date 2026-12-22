import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import { formatPhaseLabel, type FactionId, type Match, type RoleDef, type SavedCustomScript } from '@/domain'
import { getCustomScriptService, getMatchService } from '@/application'
import { countScriptCustomQuickActions } from '@/lib/customRoleQuickActions'
import { exportScriptSnapshotToTownsquareJson } from '@/lib/customScriptLibrary'
import { deriveLivePlayerStatuses } from '@/lib/playerStatusSync'
import { derivePlayerTimeline } from '@/lib/playerTimeline'
import { localizeRoleName, localizeScriptName } from '@/lib/roleLocalization'
import {
  buildProfilePath,
  formatShareExpiry,
  type PublicShareMeta,
} from '@/lib/socialContent'
import { getLogDisplayStyleConfig, getLongImageStyleConfig } from '../lib/appSettings'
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
  fetchPublicShare,
  SocialApiError,
  verifyPublicSharePasscode,
} from '../lib/socialApi'
import { useAppSettings } from '../hooks/useAppSettings'
import { useLocale } from '../hooks/useLocale'
import { useMotionEnabled } from '../hooks/useMotionLevel'
import { DraftingEmptyEmblem } from '../components/DraftingEmptyEmblem'
import { EventLogText } from '../components/EventLogText'
import { MatchAwardsHonorRoll } from '../components/MatchAwardsHonorRoll'
import { TarotCornerBrackets } from '../components/GrimoireOrnaments'
import { GrimoireSkeleton } from '../components/GrimoireSkeleton'
import { ReplayPlaybackPanel } from '../components/ReplayPlaybackPanel'
import { RoleIcon } from '../components/RoleIcon'
import { SeatingCircle } from '../components/SeatingCircle'
import { UserAvatar } from '../components/social/UserAvatar'
import { UserGroupBadge } from '../components/social/UserGroupBadge'

type ShareMatchTab = 'replay' | 'log'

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

function AuthorChip({ share }: { share: PublicShareMeta }) {
  const { t } = useLocale()
  const author = share.author
  if (!author) return null
  return (
    <Link
      to={buildProfilePath(author.handle)}
      data-testid="share-author-link"
      className="inline-flex items-center gap-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-1 text-xs transition-colors hover:border-[var(--brass)]"
    >
      <UserAvatar
        avatarUrl={author.avatarUrl}
        displayName={author.displayName}
        handle={author.handle}
        size="xs"
      />
      <span className="text-[var(--ink-muted)]">{t('common:share.authorPrefix')}</span>
      <span className="font-medium text-[var(--ink)]">{author.displayName}</span>
      <UserGroupBadge badge={author.groupBadge} />
      <span className="hidden font-mono text-[10px] text-[var(--ink-muted)] sm:inline">
        @{author.handle}
      </span>
    </Link>
  )
}

function ShareLogView({
  match,
  blindMode,
  onToggleBlind,
}: {
  match: Match
  blindMode: boolean
  onToggleBlind: () => void
}) {
  const { locale, t } = useLocale()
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
    <div className="space-y-3">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={onToggleBlind}
          className="btn-secondary min-h-8 px-3 text-xs"
        >
          {blindMode ? t('common:share.blindToggleOff') : t('common:share.blindToggleOn')}
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        <div className="grimoire-sheet p-3">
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
                className="grimoire-sheet p-3.5"
              >
                <h4 className="mb-2 border-b border-[var(--line)]/70 pb-1 text-xs font-semibold text-[var(--ink)]">
                  {phase.label || formatPhaseLabel(phase.kind, phase.index, locale)}
                </h4>
                <ol className="space-y-1.5 text-xs leading-relaxed text-[var(--ink)]">
                  {events.map((ev) => {
                    const beforePlayers = timeline.playersBeforeEvent.get(ev.id) ?? timeline.initialPlayers
                    const beforeStatuses = statusSync.statusBeforeEvent.get(ev.id) ?? statusSync.byPlayerId
                    return (
                      <li key={ev.id} className="rounded-[2px] bg-[var(--bg-elevated)] px-2.5 py-1.5">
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

        <MatchAwardsHonorRoll match={displayMatch} testId="share-awards-honor-roll" />
      </div>
    </div>
  )
}

function SharedScriptView({
  share,
  script,
  onImported,
}: {
  share: PublicShareMeta
  script: SavedCustomScript
  onImported: () => void
}) {
  const { locale, t } = useLocale()
  const [error, setError] = useState<string | null>(null)
  const [importing, setImporting] = useState(false)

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
    if (importing) return
    setImporting(true)
    setError(null)
    try {
      const svc = getCustomScriptService()
      const res = await svc.saveFromSnapshot(script.snapshot, script.name)
      if (script.customRoleActions) {
        await svc.importRoleQuickActionsMap(res.script.id, script.customRoleActions, 'merge')
      }
      onImported()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '导入剧本失败')
    } finally {
      setImporting(false)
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
    <div className="space-y-4">
      <div className="grimoire-sheet relative p-5">
        <TarotCornerBrackets ornate />
        <div className="relative z-10 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="heading-page truncate text-[var(--ink)]">{script.name}</h2>
              {script.version ? (
                <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-muted)]">
                  {script.version}
                </span>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--ink-muted)] tabular-nums">
              <AuthorChip share={share} />
              <span>{t('common:profile.roleCount', { count: script.snapshot.roles.length })}</span>
              {quickActionCount > 0 ? (
                <span>{t('common:profile.quickActionCount', { count: quickActionCount })}</span>
              ) : null}
              <span>{t('common:share.viewsCount', { count: share.viewCount })}</span>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportJson}
              className="btn-secondary min-h-9 px-3 text-xs"
            >
              {t('common:share.exportJsonBtn')}
            </button>
            {share.allowImport ? (
              <button
                type="button"
                disabled={importing}
                data-testid="share-import-script-btn"
                onClick={() => void handleImport()}
                className="btn-primary min-h-9 px-3.5 text-xs"
              >
                {t('common:share.importScriptBtn')}
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="rounded-[2px] border border-[var(--danger)]/45 bg-[#F4E6E3]/80 px-3 py-2 text-xs text-[var(--danger)]"
        >
          {error}
        </div>
      ) : null}

      <div className="space-y-4">
        {groupedRoles.map(({ faction, roles }) => (
          <section key={faction} className="grimoire-sheet p-4">
            <h3
              className="mb-3 border-b border-[var(--line)]/70 pb-1.5 text-xs font-semibold"
              style={{ color: FACTION_COLOR[faction] }}
            >
              {getFactionLabel(faction, locale)} ({roles.length})
            </h3>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {roles.map((role) => (
                <div
                  key={role.id}
                  className="flex items-start gap-2.5 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] p-2.5"
                >
                  <RoleIcon role={role} size={36} />
                  <div className="min-w-0 flex-1">
                    <div
                      className="truncate text-xs font-semibold"
                      style={{ color: FACTION_COLOR[role.faction] }}
                    >
                      {localizeRoleName(role, locale)}
                    </div>
                    {role.ability ? (
                      <p className="mt-0.5 line-clamp-3 text-[11px] leading-snug text-[var(--ink-muted)]">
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
  )
}

/** Public share link viewer page (`/s/:slug`) supporting passcode gate, blind replay, log view, and 1-click import. */
export function SharePage() {
  const { slug = '' } = useParams<{ slug: string }>()
  const { locale, t } = useLocale()
  const motionOn = useMotionEnabled()
  const { settings } = useAppSettings()
  const exportStyle = useMemo(() => getLongImageStyleConfig(settings), [settings])

  const [loading, setLoading] = useState(true)
  const [invalidError, setInvalidError] = useState(false)
  const [locked, setLocked] = useState(false)
  const [share, setShare] = useState<PublicShareMeta | null>(null)
  const [match, setMatch] = useState<Match | null>(null)
  const [script, setScript] = useState<SavedCustomScript | null>(null)

  const [passcodeInput, setPasscodeInput] = useState('')
  const [unlocking, setUnlocking] = useState(false)
  const [unlockError, setUnlockError] = useState<string | null>(null)

  const [activeTab, setActiveTab] = useState<ShareMatchTab>('replay')
  const [blindLogMode, setBlindLogMode] = useState(false)
  const [exportingPng, setExportingPng] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const showToast = useCallback((msg: string) => {
    setToast(msg)
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr))
    }, 2600)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    queueMicrotask(() => {
      if (controller.signal.aborted) return
      setLoading(true)
      setInvalidError(false)
      setLocked(false)
      setShare(null)
      setMatch(null)
      setScript(null)
      setUnlockError(null)
      setPasscodeInput('')

      void fetchPublicShare(slug, controller.signal)
        .then((res) => {
          if (controller.signal.aborted) return
          setShare(res.share)
          setBlindLogMode(res.share.defaultBlind)
          if (res.locked) {
            setLocked(true)
          } else {
            setLocked(false)
            setMatch(res.match ?? null)
            setScript(res.script ?? null)
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setInvalidError(true)
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setLoading(false)
          }
        })
    })

    return () => controller.abort()
  }, [slug])

  const handleUnlock = async (e: FormEvent) => {
    e.preventDefault()
    if (unlocking || !passcodeInput.trim()) return
    setUnlocking(true)
    setUnlockError(null)
    try {
      const res = await verifyPublicSharePasscode(slug, passcodeInput.trim())
      setShare(res.share)
      setBlindLogMode(res.share.defaultBlind)
      if (!res.locked) {
        setLocked(false)
        setMatch(res.match ?? null)
        setScript(res.script ?? null)
      }
    } catch (err: unknown) {
      setUnlockError(
        err instanceof SocialApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : '验证失败',
      )
    } finally {
      setUnlocking(false)
    }
  }

  const handleExportPng = async () => {
    if (!match || exportingPng) return
    setExportingPng(true)
    setActionError(null)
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
      setActionError(err instanceof Error ? err.message : '导出长图失败')
    } finally {
      setExportingPng(false)
    }
  }

  const handleImportMatchScript = async () => {
    if (!match) return
    setActionError(null)
    try {
      await getCustomScriptService().saveFromSnapshot(match.script)
      showToast(t('common:share.importedToast'))
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : '导入剧本失败')
    }
  }

  const handleSaveMatchCopy = async () => {
    if (!match) return
    setActionError(null)
    try {
      await getMatchService().save(makeLocalMatchCopy(match))
      showToast(t('common:share.savedCopyToast'))
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : '保存副本失败')
    }
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl py-4">
        <GrimoireSkeleton
          variant="panel"
          label={locale === 'en' ? 'Loading share' : '正在加载分享'}
        />
      </div>
    )
  }

  if (invalidError || !share) {
    return (
      <div className="mx-auto max-w-xl py-10">
        <div className="grimoire-sheet relative flex flex-col items-center gap-3 px-6 py-10 text-center">
          <TarotCornerBrackets />
          <DraftingEmptyEmblem variant="scroll" className="size-11" />
          <h2 className="heading-card text-[var(--ink)]">
            {t('common:share.invalidOrExpiredTitle')}
          </h2>
          <p className="max-w-sm text-xs leading-relaxed text-[var(--ink-muted)]">
            {t('common:share.invalidOrExpiredDesc')}
          </p>
          <Link to="/" className="btn-secondary mt-2 inline-flex min-h-9 items-center px-4 text-xs">
            {t('common:profile.backHome')}
          </Link>
        </div>
      </div>
    )
  }

  if (locked) {
    return (
      <div className="mx-auto max-w-md py-10">
        <form
          onSubmit={(e) => void handleUnlock(e)}
          data-testid="share-passcode-gate"
          className="grimoire-sheet relative flex flex-col gap-4 p-6"
        >
          <TarotCornerBrackets ornate />
          <div className="relative z-10 flex flex-col items-center gap-2 text-center">
            <DraftingEmptyEmblem variant="scroll" className="size-10" />
            <h2 className="heading-card text-[var(--ink)]">
              {t('common:share.lockedTitle')}
            </h2>
            <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
              {t('common:share.lockedDesc')}
            </p>
            <p className="mt-1 text-xs font-medium text-[var(--ink)]">
              {share.title || share.scriptName}
            </p>
            <AuthorChip share={share} />
          </div>

          {unlockError ? (
            <div
              role="alert"
              className="relative z-10 rounded-[2px] border border-[var(--danger)]/45 bg-[#F4E6E3]/80 px-3 py-2 text-center text-xs text-[var(--danger)]"
            >
              {unlockError}
            </div>
          ) : null}

          <div className="relative z-10 flex flex-col gap-2">
            <input
              type="password"
              autoFocus
              value={passcodeInput}
              onChange={(e) => setPasscodeInput(e.target.value)}
              data-testid="share-unlock-input"
              placeholder={t('common:share.passcodeInputPlaceholder')}
              className="w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-3 py-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--brass)]"
            />
            <button
              type="submit"
              disabled={unlocking || !passcodeInput.trim()}
              data-testid="share-unlock-btn"
              className="btn-primary min-h-9 w-full text-xs"
            >
              {unlocking ? t('common:share.unlockingBtn') : t('common:share.unlockBtn')}
            </button>
          </div>
        </form>
      </div>
    )
  }

  if (script) {
    return (
      <div className="mx-auto max-w-5xl space-y-3 py-2">
        {toast ? (
          <div
            role="status"
            className="rounded-[2px] border border-[var(--brass)]/50 bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--ink)]"
          >
            {toast}
          </div>
        ) : null}
        <SharedScriptView
          share={share}
          script={script}
          onImported={() => showToast(t('common:share.importedToast'))}
        />
      </div>
    )
  }

  if (!match) {
    return null
  }

  const expiryLabel = formatShareExpiry(share.expiresAt, locale)

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4 py-2">
      <header className="grimoire-sheet relative p-4 sm:p-5">
        <TarotCornerBrackets ornate />
        <div className="relative z-10 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="heading-page truncate text-[var(--ink)]">
                {share.title || match.title || localizeScriptName(match.script, locale)}
              </h2>
              {share.defaultBlind ? (
                <span className="rounded-[2px] border border-[var(--crystal)]/35 bg-[var(--bg-deep)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--crystal)]">
                  {t('common:share.blindBadge')}
                </span>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-2.5 text-xs text-[var(--ink-muted)] tabular-nums">
              <AuthorChip share={share} />
              <span>{localizeScriptName(match.script, locale)}</span>
              <span>· {t('common:share.viewsCount', { count: share.viewCount })}</span>
              {expiryLabel ? <span>· {expiryLabel}</span> : null}
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={exportingPng}
              data-testid="share-export-png-btn"
              onClick={() => void handleExportPng()}
              className="btn-secondary min-h-9 px-3 text-xs"
            >
              {exportingPng ? t('common:share.exportingPngBtn') : t('common:share.exportPngBtn')}
            </button>
            {share.allowImport ? (
              <>
                <button
                  type="button"
                  data-testid="share-import-script-btn"
                  onClick={() => void handleImportMatchScript()}
                  className="btn-secondary min-h-9 px-3 text-xs"
                >
                  {t('common:share.importScriptBtn')}
                </button>
                <button
                  type="button"
                  data-testid="share-save-match-btn"
                  onClick={() => void handleSaveMatchCopy()}
                  className="btn-primary min-h-9 px-3.5 text-xs"
                >
                  {t('common:share.saveCopyBtn')}
                </button>
              </>
            ) : null}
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
      {actionError ? (
        <div
          role="alert"
          className="rounded-[2px] border border-[var(--danger)]/45 bg-[#F4E6E3]/80 px-3 py-2 text-xs text-[var(--danger)]"
        >
          {actionError}
        </div>
      ) : null}

      <LayoutGroup id="share-match-tabs">
        <div
          role="tablist"
          className="inline-flex w-full items-center gap-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-1 sm:w-auto sm:self-start"
        >
          {(
            [
              { id: 'replay', testId: 'share-tab-replay', label: t('common:share.tabReplay') },
              { id: 'log', testId: 'share-tab-log', label: t('common:share.tabLog') },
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
                    layoutId="share-match-tab-pill"
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/60 bg-[var(--bg-elevated)] shadow-xs"
                    transition={motionSpring(motionOn, MOTION_SPRINGS.smooth)}
                  />
                ) : null}
                <span className="relative z-10 whitespace-nowrap">{tab.label}</span>
              </button>
            )
          })}
        </div>
      </LayoutGroup>

      <div className="relative min-h-[280px]">
        <AnimatePresence mode="popLayout" initial={false}>
          {activeTab === 'replay' ? (
            <motion.div
              key="share-panel-replay"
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
              <ReplayPlaybackPanel
                match={match}
                exportStyle={exportStyle}
                initialPerspective={share.defaultBlind ? 'blind' : 'omniscient'}
                onGoToLog={() => setActiveTab('log')}
              />
            </motion.div>
          ) : (
            <motion.div
              key="share-panel-log"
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
              <ShareLogView
                match={match}
                blindMode={blindLogMode}
                onToggleBlind={() => setBlindLogMode((v) => !v)}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  )
}

export default SharePage
