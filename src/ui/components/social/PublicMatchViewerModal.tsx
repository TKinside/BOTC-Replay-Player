import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AnimatePresence, useIsPresent } from 'motion/react'
import { formatPhaseLabel, type Match } from '@/domain'
import type { UserGroupBadge } from '@/lib/accountContent'
import { getCustomScriptService, getMatchService } from '@/application'
import { deriveLivePlayerStatuses } from '@/lib/playerStatusSync'
import { derivePlayerTimeline } from '@/lib/playerTimeline'
import { localizeScriptName } from '@/lib/roleLocalization'
import { buildProfilePath } from '@/lib/socialContent'
import { getLongImageStyleConfig, getLogDisplayStyleConfig } from '../../lib/appSettings'
import { useAppSettings } from '../../hooks/useAppSettings'
import { useLocale } from '../../hooks/useLocale'
import { EventLogText } from '../EventLogText'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { ReplayPlaybackPanel } from '../ReplayPlaybackPanel'
import { SeatingCircle } from '../SeatingCircle'
import { GrimoireDialogSurface } from '../motion/GrimoireDialog'
import { UserAvatar } from './UserAvatar'
import { UserGroupBadge as GroupBadgeChip } from './UserGroupBadge'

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
  onClose,
}: {
  match: Match
  author?: PublicMatchViewerAuthor | null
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

/** Shared read-only replay/log modal used by both `/u/:handle` and `/public`. */
export function PublicMatchViewerModal({
  match,
  author,
  onClose,
}: {
  match: Match | null
  author?: PublicMatchViewerAuthor | null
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
          <PublicMatchViewerBody match={match} author={author} onClose={onClose} />
        </GrimoireDialogSurface>
      ) : null}
    </AnimatePresence>
  )
}
