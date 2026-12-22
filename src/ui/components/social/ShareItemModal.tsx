import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { AnimatePresence, useIsPresent } from 'motion/react'
import type { Match, SavedCustomScript } from '@/domain'
import {
  buildSharePath,
  formatShareExpiry,
  isShareActive,
  isValidSharePasscode,
  normalizeSharePasscode,
  SHARE_PASSCODE_MAX_LEN,
  SHARE_PASSCODE_MIN_LEN,
  type ShareRecordSummary,
  type SocialItemKind,
  type SocialItemVisibility,
} from '@/lib/socialContent'
import {
  createShareLink,
  fetchItemShares,
  SocialApiError,
  updateItemVisibility,
  updateShareLink,
} from '../../lib/socialApi'
import {
  fetchMyGlobalStatsStatus,
  updateMatchGlobalStatsOptIn,
} from '../../lib/globalStatsApi'
import { useAuth } from '../../hooks/useAuth'
import { useLocale } from '../../hooks/useLocale'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { GrimoireConfirmDialog } from '../motion/GrimoireConfirmDialog'
import { GrimoireDialogSurface } from '../motion/GrimoireDialog'

export interface ShareItemModalProps {
  open: boolean
  onClose: () => void
  kind: SocialItemKind
  clientId: string
  itemTitle: string
  match?: Match
  script?: SavedCustomScript
  initialVisibility?: SocialItemVisibility
  onVisibilityChanged?: (next: SocialItemVisibility) => void
}

const INPUT_CLS =
  'w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]'

type ExpiryChoice = 'never' | '7' | '30'

function expiryChoiceToDays(choice: ExpiryChoice): number | null {
  if (choice === '7') return 7
  if (choice === '30') return 30
  return null
}

function ShareItemModalBody({
  onClose,
  kind,
  clientId,
  itemTitle,
  match,
  script,
  initialVisibility = 'private',
  onVisibilityChanged,
}: Omit<ShareItemModalProps, 'open'>) {
  const { locale, t } = useLocale()
  const { user } = useAuth()
  const isPresent = useIsPresent()

  const profileVisibility = user?.profileVisibility ?? 'private'
  const allowPublicProfile = user?.allowPublicProfile !== false
  const canCreateShares = (user?.quotaShares ?? 0) > 0

  const [visibility, setVisibility] = useState<SocialItemVisibility>(initialVisibility)
  const [savingVis, setSavingVis] = useState(false)
  const [globalStatsIncluded, setGlobalStatsIncluded] = useState<boolean | null>(null)
  const [savingGlobalStats, setSavingGlobalStats] = useState(false)

  const [links, setLinks] = useState<ShareRecordSummary[]>([])
  const [loadingLinks, setLoadingLinks] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [passcode, setPasscode] = useState('')
  const [defaultBlind, setDefaultBlind] = useState(false)
  const [allowImport, setAllowImport] = useState(true)
  const [expiryChoice, setExpiryChoice] = useState<ExpiryChoice>('never')
  const [creating, setCreating] = useState(false)

  const [copiedSlug, setCopiedSlug] = useState<string | null>(null)
  const [revokeTarget, setRevokeTarget] = useState<ShareRecordSummary | null>(null)
  const [revoking, setRevoking] = useState(false)

  useEffect(() => {
    if (!isPresent || revokeTarget) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [isPresent, revokeTarget, onClose])

  useEffect(() => {
    const controller = new AbortController()
    void fetchItemShares(kind, clientId, controller.signal)
      .then((items) => {
        if (!controller.signal.aborted) {
          setLinks(items.filter((item) => isShareActive(item)))
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : '加载分享链接失败')
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingLinks(false)
        }
      })
    return () => controller.abort()
  }, [kind, clientId])

  useEffect(() => {
    if (kind !== 'match' || !user) return
    const controller = new AbortController()
    void fetchMyGlobalStatsStatus(controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return
        const found = res.matches.find((m) => m.clientId === clientId)
        setGlobalStatsIncluded(found ? found.includeInGlobalStats : false)
      })
      .catch(() => {
        // Non-blocking
      })
    return () => controller.abort()
  }, [kind, clientId, user])

  const handleToggleGlobalStats = useCallback(
    async (next: boolean) => {
      if (savingGlobalStats || globalStatsIncluded === null) return
      setSavingGlobalStats(true)
      setError(null)
      const prev = globalStatsIncluded
      setGlobalStatsIncluded(next)
      try {
        await updateMatchGlobalStatsOptIn(clientId, next)
      } catch (err: unknown) {
        setGlobalStatsIncluded(prev)
        setError(err instanceof Error ? err.message : '更新全站统计状态失败')
      } finally {
        setSavingGlobalStats(false)
      }
    },
    [savingGlobalStats, globalStatsIncluded, clientId],
  )

  const handleVisibilityChange = useCallback(
    async (next: SocialItemVisibility) => {
      if (next === visibility || savingVis) return
      setSavingVis(true)
      setError(null)
      setNotice(null)
      const prev = visibility
      setVisibility(next)
      try {
        await updateItemVisibility(kind, clientId, next)
        onVisibilityChanged?.(next)
      } catch (err: unknown) {
        setVisibility(prev)
        setError(err instanceof Error ? err.message : '更新可见性失败')
      } finally {
        setSavingVis(false)
      }
    },
    [visibility, savingVis, kind, clientId, onVisibilityChanged],
  )

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault()
    if (creating) return
    const cleanPasscode = normalizeSharePasscode(passcode)
    if (!isValidSharePasscode(cleanPasscode)) {
      setError(
        locale === 'en'
          ? `Passcode must be ${SHARE_PASSCODE_MIN_LEN}-${SHARE_PASSCODE_MAX_LEN} characters.`
          : `访问密码长度须在 ${SHARE_PASSCODE_MIN_LEN}–${SHARE_PASSCODE_MAX_LEN} 位之间。`,
      )
      return
    }
    setCreating(true)
    setError(null)
    setNotice(null)
    try {
      const { share } = await createShareLink({
        kind,
        clientId,
        title: itemTitle,
        ...(cleanPasscode ? { passcode: cleanPasscode } : {}),
        defaultBlind: kind === 'match' ? defaultBlind : false,
        allowImport,
        expiresInDays: expiryChoiceToDays(expiryChoice),
        match,
        script,
      })
      setLinks((prev) => [share, ...prev.filter((item) => item.slug !== share.slug)])
      setPasscode('')
      setNotice(null)
    } catch (err: unknown) {
      const msg =
        err instanceof SocialApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : '创建分享链接失败'
      setError(msg)
    } finally {
      setCreating(false)
    }
  }

  const handleCopyLink = async (slug: string) => {
    const fullUrl = `${window.location.origin}${buildSharePath(slug)}`
    try {
      await navigator.clipboard.writeText(fullUrl)
      setCopiedSlug(slug)
      window.setTimeout(() => {
        setCopiedSlug((curr) => (curr === slug ? null : curr))
      }, 1800)
    } catch {
      setError(fullUrl)
    }
  }

  const handleConfirmRevoke = async () => {
    if (!revokeTarget || revoking) return
    setRevoking(true)
    setError(null)
    try {
      await updateShareLink(revokeTarget.slug, { revoked: true })
      setLinks((prev) => prev.filter((item) => item.slug !== revokeTarget.slug))
      setRevokeTarget(null)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '撤销分享链接失败')
    } finally {
      setRevoking(false)
    }
  }

  const modalTitle =
    kind === 'match' ? t('common:share.modalTitleMatch') : t('common:share.modalTitleScript')

  return (
    <>
      <div className="relative p-4 sm:p-6">
        <TarotCornerBrackets />
        <div className="relative z-10 flex flex-col gap-4">
          <div className="flex items-start justify-between gap-3 border-b border-[var(--line)] pb-3">
            <div className="min-w-0">
              <h3 className="heading-card flex items-center gap-2 text-[var(--ink)]">
                <span aria-hidden="true" className="size-1.5 rotate-45 bg-[var(--accent)]" />
                <span>{modalTitle}</span>
              </h3>
              <p className="mt-1 truncate text-xs text-[var(--ink-muted)]">{itemTitle}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('common:actions.close')}
              className="btn-ghost shrink-0 px-2 py-1 text-xs"
            >
              ✕
            </button>
          </div>

          {error ? (
            <div
              role="alert"
              className="rounded-[2px] border border-[var(--danger)]/45 bg-[#F4E6E3]/80 px-3 py-2 text-xs text-[var(--danger)]"
            >
              {error}
            </div>
          ) : null}
          {notice ? (
            <div className="rounded-[2px] border border-[var(--brass)]/50 bg-[var(--bg-deep)] px-3 py-2 text-xs text-[var(--ink)]">
              {notice}
            </div>
          ) : null}

          <section className="space-y-2">
            <div className="text-xs font-semibold text-[var(--ink)]">
              {t('common:share.visibilityLabel')}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label
                className={`flex cursor-pointer items-start gap-2 rounded-[2px] border px-3 py-2.5 text-xs transition-colors ${
                  visibility === 'private'
                    ? 'border-[var(--brass)] bg-[var(--bg-elevated)]'
                    : 'border-[var(--line)] bg-[var(--bg-panel)] hover:border-[var(--line-ornament)]'
                }`}
              >
                <input
                  type="radio"
                  name="share-item-visibility"
                  checked={visibility === 'private'}
                  disabled={savingVis}
                  data-testid="share-visibility-private"
                  onChange={() => void handleVisibilityChange('private')}
                  className="mt-0.5"
                />
                <span className="min-w-0">
                  <span className="block font-medium text-[var(--ink)]">
                    {t('common:share.visibilityPrivate')}
                  </span>
                  <span className="mt-0.5 block text-[11px] leading-snug text-[var(--ink-muted)]">
                    {t('common:share.visibilityPrivateDesc')}
                  </span>
                </span>
              </label>

              <label
                className={`flex items-start gap-2 rounded-[2px] border px-3 py-2.5 text-xs transition-colors ${
                  !allowPublicProfile
                    ? 'cursor-not-allowed border-[var(--line)] bg-[var(--bg-panel)]/50 opacity-60'
                    : visibility === 'public'
                      ? 'cursor-pointer border-[var(--brass)] bg-[var(--bg-elevated)]'
                      : 'cursor-pointer border-[var(--line)] bg-[var(--bg-panel)] hover:border-[var(--line-ornament)]'
                }`}
              >
                <input
                  type="radio"
                  name="share-item-visibility"
                  checked={visibility === 'public'}
                  disabled={savingVis || !allowPublicProfile}
                  data-testid="share-visibility-public"
                  onChange={() => void handleVisibilityChange('public')}
                  className="mt-0.5"
                />
                <span className="min-w-0">
                  <span className="block font-medium text-[var(--ink)]">
                    {t('common:share.visibilityPublic')}
                  </span>
                  <span className="mt-0.5 block text-[11px] leading-snug text-[var(--ink-muted)]">
                    {allowPublicProfile
                      ? t('common:share.visibilityPublicDesc')
                      : t('common:auth.publicProfileDisabledByGroup')}
                  </span>
                </span>
              </label>
            </div>
            {visibility === 'public' && profileVisibility === 'private' ? (
              <p className="rounded-[2px] border border-[var(--brass)]/45 bg-[var(--bg-deep)]/70 px-3 py-1.5 text-[11px] text-[var(--ink-muted)]">
                {t('common:share.profilePrivateHint')}
              </p>
            ) : null}
          </section>

          {kind === 'match' && user && globalStatsIncluded !== null ? (
            <section className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-3 py-2.5 text-xs">
              <label className="flex cursor-pointer items-start gap-2">
                <input
                  type="checkbox"
                  disabled={savingGlobalStats}
                  checked={globalStatsIncluded}
                  data-testid="share-global-stats-toggle"
                  onChange={(e) => void handleToggleGlobalStats(e.target.checked)}
                  className="mt-0.5"
                />
                <span className="min-w-0">
                  <span className="block font-medium text-[var(--ink)]">
                    {t('common:share.globalStatsLabel')}
                  </span>
                  <span className="mt-0.5 block text-[11px] leading-snug text-[var(--ink-muted)]">
                    {t('common:share.globalStatsDesc')}
                  </span>
                  {!user.statsOptIn ? (
                    <span className="mt-1 block text-[11px] text-[#7A5C22]">
                      {t('common:share.globalStatsAccountOffHint')}
                    </span>
                  ) : null}
                </span>
              </label>
            </section>
          ) : null}

          <form
            onSubmit={(e) => void handleCreate(e)}
            className="space-y-3 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-3.5"
          >
            <div className="text-xs font-semibold text-[var(--ink)]">
              {t('common:share.createLinkTitle')}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-[11px] text-[var(--ink-muted)]">
                  {t('common:share.passcodeLabel')}
                </span>
                <input
                  type="text"
                  autoComplete="off"
                  maxLength={SHARE_PASSCODE_MAX_LEN}
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  data-testid="share-passcode-input"
                  placeholder={t('common:share.passcodePlaceholder')}
                  className={INPUT_CLS}
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] text-[var(--ink-muted)]">
                  {t('common:share.expiresLabel')}
                </span>
                <select
                  value={expiryChoice}
                  onChange={(e) => setExpiryChoice(e.target.value as ExpiryChoice)}
                  className={INPUT_CLS}
                >
                  <option value="never">{t('common:share.expiresNever')}</option>
                  <option value="7">{t('common:share.expires7d')}</option>
                  <option value="30">{t('common:share.expires30d')}</option>
                </select>
              </label>
            </div>

            <div className="flex flex-col gap-2">
              {kind === 'match' ? (
                <label className="flex cursor-pointer items-start gap-2 text-xs text-[var(--ink)]">
                  <input
                    type="checkbox"
                    checked={defaultBlind}
                    onChange={(e) => setDefaultBlind(e.target.checked)}
                    data-testid="share-blind-toggle"
                    className="mt-0.5"
                  />
                  <span>
                    <span className="block font-medium">
                      {t('common:share.defaultBlindLabel')}
                    </span>
                    <span className="block text-[11px] text-[var(--ink-muted)]">
                      {t('common:share.defaultBlindDesc')}
                    </span>
                  </span>
                </label>
              ) : null}

              <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--ink)]">
                <input
                  type="checkbox"
                  checked={allowImport}
                  onChange={(e) => setAllowImport(e.target.checked)}
                />
                <span>{t('common:share.allowImportLabel')}</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              {!canCreateShares ? (
                <p
                  data-testid="share-disabled-by-group"
                  className="text-[11px] text-[var(--danger)]"
                >
                  {t('common:share.disabledByGroup')}
                </p>
              ) : (
                <span />
              )}
              <button
                type="submit"
                disabled={creating || !canCreateShares}
                data-testid="share-create-btn"
                className="btn-primary min-h-9 px-4 text-xs"
              >
                {creating ? t('common:share.creatingBtn') : t('common:share.createBtn')}
              </button>
            </div>
          </form>

          <section className="space-y-2">
            <div className="text-xs font-semibold text-[var(--ink)]">
              {t('common:share.existingLinksTitle')}
            </div>

            {loadingLinks ? (
              <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-3 py-4 text-center text-xs text-[var(--ink-muted)]">
                …
              </div>
            ) : links.length === 0 ? (
              <div className="rounded-[2px] border border-dashed border-[var(--line)] bg-[var(--bg-panel)]/70 px-3 py-4 text-center text-xs text-[var(--ink-muted)]">
                {t('common:share.noLinksYet')}
              </div>
            ) : (
              <ul className="max-h-56 space-y-2 overflow-y-auto pr-0.5">
                {links.map((share) => {
                  const sharePath = buildSharePath(share.slug)
                  const copied = copiedSlug === share.slug
                  const expiryLabel = formatShareExpiry(share.expiresAt, locale)
                  return (
                    <li
                      key={share.slug}
                      className="flex flex-col gap-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <code className="truncate font-mono text-xs font-medium text-[var(--crystal)]">
                            {sharePath}
                          </code>
                          {share.hasPasscode ? (
                            <span className="rounded-[2px] border border-[var(--accent)]/40 bg-[#F4E6E3]/80 px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)]">
                              {t('common:share.passcodeBadge')}
                            </span>
                          ) : null}
                          {share.defaultBlind ? (
                            <span className="rounded-[2px] border border-[var(--crystal)]/35 bg-[var(--bg-deep)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--crystal)]">
                              {t('common:share.blindBadge')}
                            </span>
                          ) : null}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--ink-muted)] tabular-nums">
                          <span>{t('common:share.viewsCount', { count: share.viewCount })}</span>
                          {expiryLabel ? <span>· {expiryLabel}</span> : null}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          data-testid="share-copy-link-btn"
                          onClick={() => void handleCopyLink(share.slug)}
                          className="btn-secondary min-h-8 px-2.5 text-[11px]"
                        >
                          {copied ? t('common:share.copied') : t('common:share.copyLink')}
                        </button>
                        <a
                          href={sharePath}
                          target="_blank"
                          rel="noreferrer"
                          className="btn-secondary inline-flex min-h-8 items-center px-2.5 text-[11px]"
                        >
                          {t('common:share.openLink')}
                        </a>
                        <button
                          type="button"
                          data-testid="share-revoke-btn"
                          onClick={() => setRevokeTarget(share)}
                          className="btn-ghost-danger min-h-8 px-2 text-[11px]"
                        >
                          {t('common:share.revokeBtn')}
                        </button>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        </div>
      </div>

      <GrimoireConfirmDialog
        open={Boolean(revokeTarget)}
        dialogKey="revoke-share-confirm"
        title={t('common:share.revokeConfirmTitle')}
        description={t('common:share.revokeConfirmDesc')}
        confirmLabel={t('common:share.revokeBtn')}
        tone="danger"
        busy={revoking}
        onConfirm={() => void handleConfirmRevoke()}
        onCancel={() => {
          if (!revoking) setRevokeTarget(null)
        }}
      />
    </>
  )
}

/** Modal for managing item showcase visibility and creating/revoking share links. */
export function ShareItemModal({ open, onClose, ...rest }: ShareItemModalProps) {
  return (
    <AnimatePresence>
      {open ? (
        <GrimoireDialogSurface
          key="share-item-modal-surface"
          variant="center"
          zIndexClass="z-40"
          testId="share-item-modal"
          ariaLabel={rest.itemTitle}
          panelClassName="w-full max-w-lg max-h-[90dvh] overflow-y-auto"
          onBackdropClick={onClose}
        >
          <ShareItemModalBody onClose={onClose} {...rest} />
        </GrimoireDialogSurface>
      ) : null}
    </AnimatePresence>
  )
}
