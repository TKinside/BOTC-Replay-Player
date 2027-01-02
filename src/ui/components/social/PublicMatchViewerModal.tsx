import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AnimatePresence, useIsPresent } from 'motion/react'
import { formatPhaseLabel, type Match } from '@/domain'
import type { UserGroupBadge } from '@/lib/accountContent'
import type { CommunityMatchSource } from '@/lib/communityContent'
import { getCustomScriptService, getMatchService } from '@/application'
import { deriveLivePlayerStatuses } from '@/lib/playerStatusSync'
import { derivePlayerTimeline } from '@/lib/playerTimeline'
import { localizeScriptName } from '@/lib/roleLocalization'
import { buildProfilePath } from '@/lib/socialContent'
import { getLongImageStyleConfig, getLogDisplayStyleConfig } from '../../lib/appSettings'
import { requestAuthModal } from '../../lib/authApi'
import { useAppSettings } from '../../hooks/useAppSettings'
import { useAuth } from '../../hooks/useAuth'
import { useLocale } from '../../hooks/useLocale'
import { EventLogText } from '../EventLogText'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { ReplayPlaybackPanel } from '../ReplayPlaybackPanel'
import { SeatingCircle } from '../SeatingCircle'
import { MatchClaimsPanel } from '../community/MatchClaimsPanel'
import { MatchCommentsSection } from '../community/MatchCommentsSection'
import { GrimoireDialogSurface } from '../motion/GrimoireDialog'
import { UserAvatar } from './UserAvatar'
import { UserGroupBadge as GroupBadgeChip } from './UserGroupBadge'

export type PublicMatchViewerSection = 'comments' | 'claims'
type ViewerTab = 'replay' | 'log' | PublicMatchViewerSection

export interface PublicMatchViewerAuthor {
  handle: string
  displayName: string
  avatarUrl?: string | null
  groupBadge?: UserGroupBadge | null
}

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
                  const beforePlayers =
                    timeline.playersBeforeEvent.get(ev.id) ?? timeline.initialPlayers
                  const beforeStatuses =
                    statusSync.statusBeforeEvent.get(ev.id) ?? statusSync.byPlayerId
                  return (
                    <li
                      key={ev.id}
                      className="rounded-[2px] bg-[var(--bg-panel)]/70 px-2.5 py-1.5"
                    >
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

function PublicMatchViewerBody({
  match,
  author,
  matchClientId,
  initialSection = null,
  onClose,
}: {
  match: Match
  author?: PublicMatchViewerAuthor | null
  matchClientId?: string
  initialSection?: PublicMatchViewerSection | null
  onClose: () => void
}) {
  const { locale, t } = useLocale()
  const auth = useAuth()
  const { settings } = useAppSettings()
  const isPresent = useIsPresent()
  const exportStyle = useMemo(() => getLongImageStyleConfig(settings), [settings])

  const effectiveClientId = (matchClientId?.trim() || match.id).trim()
  const communitySource = useMemo<CommunityMatchSource | null>(() => {
    const handle = author?.handle?.trim()
    if (!handle || !effectiveClientId) return null
    return {
      kind: 'match',
      handle,
      clientId: effectiveClientId,
    }
  }, [author?.handle, effectiveClientId])

  const resolvedInitialTab: ViewerTab =
    communitySource && (initialSection === 'comments' || initialSection === 'claims')
      ? initialSection
      : 'replay'
  const sectionSyncKey = `${effectiveClientId}:${author?.handle?.trim() ?? ''}:${initialSection ?? ''}`
  const [tabState, setTabState] = useState<{ key: string; tab: ViewerTab }>(() => ({
    key: sectionSyncKey,
    tab: resolvedInitialTab,
  }))
  if (tabState.key !== sectionSyncKey) {
    setTabState({ key: sectionSyncKey, tab: resolvedInitialTab })
  }
  const viewMode: ViewerTab =
    !communitySource && (tabState.tab === 'claims' || tabState.tab === 'comments')
      ? 'replay'
      : tabState.tab
  const setViewMode = (next: ViewerTab) => {
    setTabState({ key: sectionSyncKey, tab: next })
  }

  const [blindMode, setBlindMode] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const handleRequestAuth = useCallback(() => {
    requestAuthModal({ tab: 'login' })
  }, [])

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
      setNotice(
        t('common:profile.importedScript', {
          name: localizeScriptName(match.script, locale),
        }),
      )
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
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[var(--ink-muted)]">
              <span>{localizeScriptName(match.script, locale)}</span>
              {author ? (
                <Link
                  to={buildProfilePath(author.handle)}
                  onClick={onClose}
                  className="inline-flex items-center gap-1.5 text-[var(--crystal)] hover:underline"
                >
                  <span>·</span>
                  <UserAvatar
                    avatarUrl={author.avatarUrl}
                    displayName={author.displayName}
                    handle={author.handle}
                    size="xs"
                  />
                  <span>{author.displayName}</span>
                  <GroupBadgeChip badge={author.groupBadge ?? null} />
                </Link>
              ) : null}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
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

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="tablist"
            className="inline-flex flex-wrap items-center gap-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-1"
          >
            {(
              [
                {
                  id: 'replay' as const,
                  testId: 'public-viewer-tab-replay',
                  label: t('common:share.tabReplay'),
                },
                {
                  id: 'log' as const,
                  testId: 'public-viewer-tab-log',
                  label: t('common:share.tabLog'),
                },
                ...(communitySource
                  ? [
                      {
                        id: 'claims' as const,
                        testId: 'public-viewer-tab-claims',
                        label: t('common:matchReader.tabClaims'),
                      },
                      {
                        id: 'comments' as const,
                        testId: 'public-viewer-tab-comments',
                        label: t('common:matchReader.tabComments'),
                      },
                    ]
                  : []),
              ] as const
            ).map((tab) => {
              const active = viewMode === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={tab.testId}
                  onClick={() => setViewMode(tab.id)}
                  className={`rounded-[2px] px-3 py-1 text-xs whitespace-nowrap transition-colors ${
                    active
                      ? 'border border-[var(--brass)]/65 bg-[var(--bg-elevated)] font-semibold text-[var(--ink)] shadow-2xs'
                      : 'border border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {tab.label}
                </button>
              )
            })}
          </div>

          {viewMode !== 'replay' ? (
            <button
              type="button"
              data-testid="public-viewer-blind-toggle"
              aria-pressed={blindMode}
              onClick={() => setBlindMode((v) => !v)}
              className="btn-secondary min-h-8 px-2.5 text-xs whitespace-nowrap"
            >
              {blindMode ? t('common:share.blindToggleOff') : t('common:share.blindToggleOn')}
            </button>
          ) : null}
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
            initialPerspective={blindMode ? 'blind' : 'omniscient'}
            onGoToLog={() => setViewMode('log')}
          />
        ) : viewMode === 'log' ? (
          <ReadOnlyMatchLogView match={match} blindMode={blindMode} />
        ) : viewMode === 'claims' && communitySource ? (
          <MatchClaimsPanel
            source={communitySource}
            blindMode={blindMode}
            isLoggedIn={Boolean(auth.user)}
            onRequestAuth={handleRequestAuth}
          />
        ) : viewMode === 'comments' && communitySource ? (
          <MatchCommentsSection
            source={communitySource}
            blindMode={blindMode}
            isLoggedIn={Boolean(auth.user)}
            onRequestAuth={handleRequestAuth}
          />
        ) : null}
      </div>
    </div>
  )
}

/** Shared read-only replay/log modal used by both `/u/:handle` and `/public`. */
export function PublicMatchViewerModal({
  match,
  author,
  matchClientId,
  initialSection = null,
  onClose,
}: {
  match: Match | null
  author?: PublicMatchViewerAuthor | null
  matchClientId?: string
  initialSection?: PublicMatchViewerSection | null
  onClose: () => void
}) {
  return (
    <AnimatePresence>
      {match ? (
        <GrimoireDialogSurface
          key="public-match-viewer-surface"
          variant="center"
          zIndexClass="z-40"
          ariaLabel={match.title || match.script.name}
          panelClassName="w-full max-w-5xl max-h-[92dvh] overflow-y-auto"
          onBackdropClick={onClose}
        >
          <PublicMatchViewerBody
            match={match}
            author={author}
            matchClientId={matchClientId}
            initialSection={initialSection}
            onClose={onClose}
          />
        </GrimoireDialogSurface>
      ) : null}
    </AnimatePresence>
  )
}
