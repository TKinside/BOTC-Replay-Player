import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { type FactionId, type Match, type RoleDef, type SavedCustomScript } from '@/domain'
import { getCustomScriptService } from '@/application'
import type { CommunityMatchSource } from '@/lib/communityContent'
import { countScriptCustomQuickActions } from '@/lib/customRoleQuickActions'
import { exportScriptSnapshotToTownsquareJson } from '@/lib/customScriptLibrary'
import { localizeRoleName, localizeScriptName } from '@/lib/roleLocalization'
import {
  buildProfilePath,
  formatShareExpiry,
  type PublicShareMeta,
} from '@/lib/socialContent'
import { requestAuthModal } from '../lib/authApi'
import { FACTION_COLOR, getFactionLabel } from '../lib/factionColor'
import { downloadTextFile } from '../lib/fileDownload'
import { resolveFolioBinding, type FolioBindingPalette } from '../lib/folioTheme'
import {
  fetchPublicShare,
  SocialApiError,
  verifyPublicSharePasscode,
} from '../lib/socialApi'
import { useAuth } from '../hooks/useAuth'
import { useLocale } from '../hooks/useLocale'
import { DraftingEmptyEmblem } from '../components/DraftingEmptyEmblem'
import { TarotCornerBrackets } from '../components/GrimoireOrnaments'
import { GrimoireSkeleton } from '../components/GrimoireSkeleton'
import { RoleIcon } from '../components/RoleIcon'
import { MatchClaimsPanel } from '../components/community/MatchClaimsPanel'
import { MatchCommentsSection } from '../components/community/MatchCommentsSection'
import { FolioBookStage } from '../components/motion/FolioBookStage'
import { MatchReadOnlyStage } from '../components/social/MatchReadOnlyStage'
import { UserAvatar } from '../components/social/UserAvatar'
import { UserGroupBadge } from '../components/social/UserGroupBadge'
import { GuestShareConversionCard } from '../components/auth/FeatureUnlockGate'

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

function KeyholeCompassEmblem({ stroke }: { stroke: string }) {
  return (
    <svg
      aria-hidden="true"
      width="52"
      height="52"
      viewBox="0 0 52 52"
      fill="none"
      className="pointer-events-none shrink-0"
    >
      <circle cx="26" cy="26" r="22" stroke={stroke} strokeWidth="0.9" strokeOpacity="0.48" />
      <circle
        cx="26"
        cy="26"
        r="15.5"
        stroke={stroke}
        strokeWidth="0.75"
        strokeDasharray="2.5 3"
        strokeOpacity="0.45"
      />
      <path
        d="M26 1.5v5.5M26 45v5.5M1.5 26h5.5M45 26h5.5"
        stroke={stroke}
        strokeWidth="0.85"
        strokeOpacity="0.55"
      />
      {/* Minimalist keyhole glyph at compass center */}
      <circle cx="26" cy="23" r="3.4" stroke={stroke} strokeWidth="1.1" strokeOpacity="0.85" />
      <path
        d="M24.2 26.1L23.2 32.5h5.6l-1-6.4"
        stroke={stroke}
        strokeWidth="1.05"
        strokeLinejoin="round"
        strokeOpacity="0.85"
      />
    </svg>
  )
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

function SharedScriptView({
  share,
  script,
  binding,
  onImported,
}: {
  share: PublicShareMeta
  script: SavedCustomScript
  binding: FolioBindingPalette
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
    <FolioBookStage
      folioKey={share.slug}
      binding={binding}
      coverTitle={share.title || script.name || share.scriptName}
      coverSubtitle={share.author?.displayName}
      coverMeta={t('common:profile.roleCount', { count: script.snapshot.roles.length })}
      coverAvatar={
        share.author ? (
          <UserAvatar
            avatarUrl={share.author.avatarUrl}
            displayName={share.author.displayName}
            handle={share.author.handle}
            size="md"
          />
        ) : undefined
      }
    >
      <div className="space-y-4 p-4 sm:p-6">
        <header className="flex flex-col gap-3 border-b border-[var(--line)] pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                style={{ textWrap: 'balance' }}
                className="heading-page text-[var(--ink)]"
              >
                {script.name}
              </h2>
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
        </header>

        {error ? (
          <div
            role="alert"
            className="rounded-[2px] border border-[var(--danger)]/45 bg-[#F4E6E3]/80 px-3 py-2 text-xs text-[var(--danger)]"
          >
            {error}
          </div>
        ) : null}

        <div className="space-y-3.5">
          {groupedRoles.map(({ faction, roles }) => (
            <section
              key={faction}
              className="relative overflow-hidden rounded-[2px] border border-[var(--line)]/85 bg-[var(--bg-panel)]/55 py-3.5 pr-4 pl-5"
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 w-[3px]"
                style={{ backgroundColor: FACTION_COLOR[faction] }}
              />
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
    </FolioBookStage>
  )
}

/** Public share link viewer page (`/s/:slug`) supporting passcode gate, blind replay, log view, and 1-click import. */
export function SharePage() {
  const { slug = '' } = useParams<{ slug: string }>()
  const { locale, t } = useLocale()
  const auth = useAuth()

  const [loading, setLoading] = useState(true)
  const [invalidError, setInvalidError] = useState(false)
  const [locked, setLocked] = useState(false)
  const [share, setShare] = useState<PublicShareMeta | null>(null)
  const [match, setMatch] = useState<Match | null>(null)
  const [script, setScript] = useState<SavedCustomScript | null>(null)
  const [blindMode, setBlindMode] = useState(false)

  const [passcodeInput, setPasscodeInput] = useState('')
  const [verifiedPasscode, setVerifiedPasscode] = useState<string | undefined>(undefined)
  const [unlocking, setUnlocking] = useState(false)
  const [unlockError, setUnlockError] = useState<string | null>(null)

  const [toast, setToast] = useState<string | null>(null)

  const handleRequestAuth = useCallback(() => {
    requestAuthModal({ tab: 'login' })
  }, [])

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
      setBlindMode(false)
      setUnlockError(null)
      setPasscodeInput('')
      setVerifiedPasscode(undefined)

      void fetchPublicShare(slug, controller.signal)
        .then((res) => {
          if (controller.signal.aborted) return
          setShare(res.share)
          if (res.locked) {
            setLocked(true)
          } else {
            setLocked(false)
            setMatch(res.match ?? null)
            setScript(res.script ?? null)
            setBlindMode(Boolean(res.share.defaultBlind))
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
    const trimmedPasscode = passcodeInput.trim()
    if (unlocking || !trimmedPasscode) return
    setUnlocking(true)
    setUnlockError(null)
    try {
      const res = await verifyPublicSharePasscode(slug, trimmedPasscode)
      setShare(res.share)
      if (!res.locked) {
        setLocked(false)
        setVerifiedPasscode(trimmedPasscode)
        setMatch(res.match ?? null)
        setScript(res.script ?? null)
        setBlindMode(Boolean(res.share.defaultBlind))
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

  const shareCommunitySource = useMemo<CommunityMatchSource | null>(() => {
    if (!share || share.kind !== 'match' || !match) return null
    return {
      kind: 'share',
      slug: share.slug,
      passcode: verifiedPasscode,
      matchClientId: match.id,
    }
  }, [share, match, verifiedPasscode])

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

  const binding = resolveFolioBinding(
    share.author?.handle || share.slug,
    share.author?.groupBadge?.tone ?? null,
  )

  if (locked) {
    return (
      <div className="mx-auto max-w-[400px] py-10">
        <form
          onSubmit={(e) => void handleUnlock(e)}
          data-testid="share-passcode-gate"
          style={{
            backgroundColor: binding.coverBg,
            borderColor: binding.coverEdge,
          }}
          className="folio-dossier-card folio-cloth-texture relative flex flex-col gap-3.5 overflow-hidden px-7 py-7 pl-8"
        >
          {/* Crisp 3px left mineral spine bar */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 w-[3px]"
            style={{ backgroundColor: binding.spineBg }}
          />
          {/* Quiet 1px inset brass drafting hairline frame */}
          <span
            aria-hidden="true"
            style={{ borderColor: binding.foilBorder }}
            className="pointer-events-none absolute top-3 right-3 bottom-3 left-5 rounded-[1px] border"
          />
          {/* Subtle corner registration ticks */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-2 left-3.5 h-2 w-2 border-t border-l border-[var(--brass)]/50"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-2 right-2 h-2 w-2 border-t border-r border-[var(--brass)]/50"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-2 left-3.5 h-2 w-2 border-b border-l border-[var(--brass)]/50"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-2 bottom-2 h-2 w-2 border-r border-b border-[var(--brass)]/50"
          />

          <div className="relative z-10 flex flex-col items-center gap-2 text-center">
            <KeyholeCompassEmblem stroke={binding.foilInk} />
            <h2
              style={{ textWrap: 'balance' }}
              className="font-manuscript mt-1 text-lg font-semibold text-[var(--ink)]"
            >
              {share.title || share.scriptName}
            </h2>
            <div className="pt-0.5">
              <AuthorChip share={share} />
            </div>
          </div>

          <div className="relative z-10 h-px w-full bg-[var(--line)]/75" />

          {unlockError ? (
            <div
              role="alert"
              className="relative z-10 rounded-[2px] border border-[var(--danger)]/45 bg-[#F4E6E3]/80 px-3 py-2 text-center text-xs text-[var(--danger)]"
            >
              {unlockError}
            </div>
          ) : null}

          <div className="relative z-10 flex flex-col gap-2.5">
            <input
              type="password"
              autoFocus
              value={passcodeInput}
              onChange={(e) => setPasscodeInput(e.target.value)}
              data-testid="share-unlock-input"
              placeholder={t('common:share.passcodeInputPlaceholder')}
              className="w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--brass)]"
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
          binding={binding}
          onImported={() => showToast(t('common:share.importedToast'))}
        />
        <GuestShareConversionCard authorName={share.author?.displayName} />
      </div>
    )
  }

  if (!match) {
    return null
  }

  const expiryLabel = formatShareExpiry(share.expiresAt, locale)
  const shareMatchTitle =
    share.title || match.title || localizeScriptName(match.script, locale)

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
        folioKey={share.slug}
        binding={binding}
        coverTitle={shareMatchTitle}
        coverSubtitle={share.author?.displayName}
        coverMeta={localizeScriptName(match.script, locale)}
        coverAvatar={
          share.author ? (
            <UserAvatar
              avatarUrl={share.author.avatarUrl}
              displayName={share.author.displayName}
              handle={share.author.handle}
              size="md"
            />
          ) : undefined
        }
      >
        <div className="p-4 sm:p-6">
          <MatchReadOnlyStage
            match={match}
            titleOverride={shareMatchTitle}
            author={share.author}
            communityMode="none"
            defaultBlind={share.defaultBlind}
            blindMode={blindMode}
            onBlindModeChange={setBlindMode}
            allowImport={share.allowImport}
            viewCount={share.viewCount}
            expiryLabel={expiryLabel}
            spineColor={binding.spineBg}
            onNotice={showToast}
          />
        </div>
      </FolioBookStage>

      {shareCommunitySource ? (
        <div
          data-testid="share-community-section"
          className="space-y-4 pt-1"
        >
          <MatchClaimsPanel
            source={shareCommunitySource}
            blindMode={blindMode}
            isLoggedIn={Boolean(auth.user)}
            onRequestAuth={handleRequestAuth}
          />
          <MatchCommentsSection
            source={shareCommunitySource}
            blindMode={blindMode}
            isLoggedIn={Boolean(auth.user)}
            onRequestAuth={handleRequestAuth}
          />
        </div>
      ) : null}

      <GuestShareConversionCard authorName={share.author?.displayName} />
    </div>
  )
}

export default SharePage
