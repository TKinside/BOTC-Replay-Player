import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AnimatePresence, LayoutGroup, motion, useIsPresent } from 'motion/react'
import {
  formatByteSize,
  formatRecoveryCodesDocument,
  PROFILE_VISIBILITIES,
  type AuthUser,
  type ProfileVisibility,
} from '@/lib/accountContent'
import { computeMediaUsageRatio } from '@/lib/mediaContent'
import { downloadTextFile } from '../../lib/fileDownload'
import {
  changeAccountPassword,
  deleteSelfAccount,
  loginAccount,
  recoverAccountPassword,
  regenerateRecoveryCodes,
  registerAccount,
  updateSelfProfile,
  type AuthModalInitialTab,
} from '../../lib/authApi'
import { removeUserAvatar, uploadAvatarFile } from '../../lib/mediaApi'
import { useAuth } from '../../hooks/useAuth'
import { useCloudSync } from '../../hooks/useCloudSync'
import { useLocale } from '../../hooks/useLocale'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import {
  MOTION_DURATION,
  MOTION_EASE_IN,
  MOTION_EASE,
  MOTION_SPRINGS,
  motionSpring,
} from '../../lib/motionPrefs'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { GrimoireConfirmDialog } from '../motion/GrimoireConfirmDialog'
import { GrimoireDialogSurface } from '../motion/GrimoireDialog'
import { UserAvatar } from '../social/UserAvatar'
import { UserGroupBadge } from '../social/UserGroupBadge'
import { MySharesTab } from './MySharesTab'

type AuthTab = 'login' | 'register' | 'recover'

const INPUT_CLS =
  'w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-3 py-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--brass)]'

/** Compact header button shown only when server-side auth capability is active. */
export function AuthHeaderButton({
  user,
  onClick,
  testId = 'header-auth-btn',
}: {
  user: AuthUser | null
  onClick: () => void
  testId?: string
}) {
  const { t } = useLocale()
  const label = user ? user.displayName : t('common:auth.loginBtn')
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      aria-label={t('common:auth.accountAria')}
      title={user ? `@${user.handle}` : t('common:auth.loginBtn')}
      className="btn-secondary min-h-9 max-w-[140px] gap-1.5 px-2.5 py-1.5 text-xs"
    >
      {user ? (
        <UserAvatar
          avatarUrl={user.avatarUrl}
          displayName={user.displayName}
          handle={user.handle}
          size="xs"
        />
      ) : (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="size-4 shrink-0 text-[var(--ink)]"
          aria-hidden="true"
        >
          <circle cx="12" cy="8" r="4" />
          <path d="M5 20a7 7 0 0 1 14 0" />
        </svg>
      )}
      <span className="hidden truncate sm:inline">{label}</span>
    </button>
  )
}

function RecoveryCodesGate({
  handle,
  codes,
  onDone,
}: {
  handle: string
  codes: readonly string[]
  onDone: () => void
}) {
  const { t } = useLocale()
  const [copied, setCopied] = useState(false)

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(codes.join('\n'))
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Ignore clipboard failures
    }
  }

  function handleDownload() {
    const content = formatRecoveryCodesDocument(handle, codes)
    downloadTextFile(`botc-recovery-codes-${handle}.txt`, content, 'text/plain;charset=utf-8')
  }

  return (
    <div className="space-y-4" data-testid="auth-recovery-codes-gate">
      <div className="rounded-[2px] border border-[var(--brass)]/45 bg-[var(--bg-panel)] px-3 py-2.5">
        <h3 className="heading-card text-[var(--ink)]">
          {t('common:auth.recoveryTitle')}
        </h3>
        <p className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]">
          {t('common:auth.recoveryDesc')}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-2">
        {codes.map((code, idx) => (
          <div
            key={code}
            className="flex items-center justify-between rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-2 font-mono text-xs text-[var(--ink)]"
          >
            <span className="text-[10px] text-[var(--ink-muted)]">{idx + 1}.</span>
            <span className="font-semibold tracking-wider">{code}</span>
          </div>
        ))}
      </div>

      <button
        type="button"
        data-testid="auth-recovery-download-done-btn"
        onClick={() => {
          handleDownload()
          onDone()
        }}
        className="btn-primary w-full px-4 py-2 text-sm"
      >
        {t('common:auth.recoveryDownloadAndStart')}
      </button>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          data-testid="auth-recovery-copy-btn"
          onClick={() => void handleCopy()}
          className="btn-secondary flex-1 px-3 py-2 text-xs"
        >
          {copied ? t('common:auth.recoveryCopied') : t('common:auth.recoveryCopyAll')}
        </button>
        <button
          type="button"
          data-testid="auth-recovery-skip-btn"
          onClick={onDone}
          className="btn-ghost flex-1 border border-[var(--line)]/80 px-3 py-2 text-xs text-[var(--ink-muted)] hover:text-[var(--ink)]"
        >
          {t('common:auth.recoverySkipBtn')}
        </button>
      </div>

      <p className="text-center text-[11px] leading-snug text-[var(--ink-muted)]">
        {t('common:auth.recoveryLaterHint')}
      </p>
    </div>
  )
}

function LoggedInAccountPanel({
  user,
  onUserUpdated,
  onShowNewRecoveryCodes,
  onLogout,
  onClose,
}: {
  user: AuthUser
  onUserUpdated: (next: AuthUser) => void
  onShowNewRecoveryCodes: (codes: string[]) => void
  onLogout: () => Promise<void>
  onClose: () => void
}) {
  const { t } = useLocale()
  const navigate = useNavigate()
  const { capabilities, refresh } = useAuth()
  const motionOn = useMotionEnabled()
  const sync = useCloudSync()
  const [accountTab, setAccountTab] = useState<'profile' | 'shares'>('profile')
  const avatarInputRef = useRef<HTMLInputElement | null>(null)
  const [avatarBusy, setAvatarBusy] = useState(false)
  const [avatarErr, setAvatarErr] = useState<string | null>(null)
  const [profileDraft, setProfileDraft] = useState<{
    displayName: string
    folioTitle: string
    bio: string
    email: string
    visibility: ProfileVisibility
    showStats: boolean
  } | null>(null)
  const displayName = profileDraft?.displayName ?? user.displayName
  const folioTitle = profileDraft?.folioTitle ?? (user.folioTitle ?? '')
  const bio = profileDraft?.bio ?? user.bio
  const email = profileDraft?.email ?? (user.email ?? '')
  const visibility = profileDraft?.visibility ?? user.profileVisibility
  const showStats = profileDraft?.showStats ?? user.showStatsOnProfile
  const [savingProfile, setSavingProfile] = useState(false)
  const [profileMsg, setProfileMsg] = useState<string | null>(null)
  const [profileErr, setProfileErr] = useState<string | null>(null)

  function updateProfileField<
    K extends 'displayName' | 'folioTitle' | 'bio' | 'email' | 'visibility' | 'showStats',
  >(
    key: K,
    value: {
      displayName: string
      folioTitle: string
      bio: string
      email: string
      visibility: ProfileVisibility
      showStats: boolean
    }[K],
  ) {
    setProfileDraft((prev) => ({
      displayName: prev?.displayName ?? user.displayName,
      folioTitle: prev?.folioTitle ?? (user.folioTitle ?? ''),
      bio: prev?.bio ?? user.bio,
      email: prev?.email ?? (user.email ?? ''),
      visibility: prev?.visibility ?? user.profileVisibility,
      showStats: prev?.showStats ?? user.showStatsOnProfile,
      [key]: value,
    }))
  }

  const [securityOpen, setSecurityOpen] = useState(false)
  const [curPwd, setCurPwd] = useState('')
  const [newPwd, setNewPwd] = useState('')
  const [secBusy, setSecBusy] = useState(false)
  const [secMsg, setSecMsg] = useState<string | null>(null)
  const [secErr, setSecErr] = useState<string | null>(null)

  const [deleteOpen, setDeleteOpen] = useState(false)
  const [delPwd, setDelPwd] = useState('')
  const [delHandle, setDelHandle] = useState('')
  const [delErr, setDelErr] = useState<string | null>(null)
  const [delConfirmOpen, setDelConfirmOpen] = useState(false)
  const [delBusy, setDelBusy] = useState(false)

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault()
    setSavingProfile(true)
    setProfileMsg(null)
    setProfileErr(null)
    try {
      const res = await updateSelfProfile({
        displayName,
        folioTitle: folioTitle.trim(),
        bio,
        email: email.trim() || null,
        profileVisibility: visibility,
        showStatsOnProfile: showStats,
      })
      onUserUpdated(res.user)
      setProfileDraft(null)
      setProfileMsg(t('common:auth.profileSaved'))
    } catch (err) {
      setProfileErr(err instanceof Error ? err.message : t('common:auth.errActionFailed'))
    } finally {
      setSavingProfile(false)
    }
  }

  async function handleChangePassword() {
    setSecBusy(true)
    setSecMsg(null)
    setSecErr(null)
    try {
      await changeAccountPassword({ currentPassword: curPwd, newPassword: newPwd })
      setCurPwd('')
      setNewPwd('')
      setSecMsg(t('common:auth.passwordChanged'))
    } catch (err) {
      setSecErr(err instanceof Error ? err.message : t('common:auth.errActionFailed'))
    } finally {
      setSecBusy(false)
    }
  }

  async function handleRegenCodes() {
    setSecBusy(true)
    setSecMsg(null)
    setSecErr(null)
    try {
      const res = await regenerateRecoveryCodes(curPwd)
      setCurPwd('')
      onUserUpdated({ ...user, recoveryCodesRemaining: res.recoveryCodes.length })
      onShowNewRecoveryCodes(res.recoveryCodes)
    } catch (err) {
      setSecErr(err instanceof Error ? err.message : t('common:auth.errActionFailed'))
    } finally {
      setSecBusy(false)
    }
  }

  const mediaUsageRatio = computeMediaUsageRatio(
    user.usedMediaBytes,
    user.quotaMediaBytes,
  )

  async function handleUploadAvatar(file: File | undefined) {
    if (!file) return
    setAvatarBusy(true)
    setAvatarErr(null)
    try {
      const res = await uploadAvatarFile(file)
      onUserUpdated({
        ...user,
        avatarKey: res.asset.cosKey,
        avatarUrl: res.avatarUrl,
        usedMediaBytes: res.usedMediaBytes,
        quotaMediaBytes: res.quotaMediaBytes,
      })
      await refresh()
    } catch (err) {
      setAvatarErr(
        err instanceof Error ? err.message : t('common:auth.errActionFailed'),
      )
    } finally {
      setAvatarBusy(false)
    }
  }

  async function handleRemoveAvatar() {
    setAvatarBusy(true)
    setAvatarErr(null)
    try {
      const res = await removeUserAvatar()
      onUserUpdated({
        ...user,
        avatarKey: null,
        avatarUrl: null,
        usedMediaBytes: res.usedMediaBytes,
        quotaMediaBytes: res.quotaMediaBytes,
      })
      await refresh()
    } catch (err) {
      setAvatarErr(
        err instanceof Error ? err.message : t('common:auth.errActionFailed'),
      )
    } finally {
      setAvatarBusy(false)
    }
  }

  async function handleConfirmDeleteAccount() {
    setDelBusy(true)
    setDelErr(null)
    try {
      await deleteSelfAccount({ currentPassword: delPwd, confirmHandle: delHandle })
      setDelConfirmOpen(false)
      await refresh()
      onClose()
    } catch (err) {
      setDelConfirmOpen(false)
      setDelErr(err instanceof Error ? err.message : t('common:auth.errActionFailed'))
    } finally {
      setDelBusy(false)
    }
  }

  return (
    <div className="space-y-4" data-testid="auth-account-panel">
      <LayoutGroup id="auth-logged-in-tabs">
        <div
          role="tablist"
          className="grid grid-cols-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-0.5"
        >
          {(
            [
              ['profile', t('common:myShares.tabProfile')],
              ['shares', t('common:myShares.tabShares')],
            ] as const
          ).map(([id, label]) => {
            const active = accountTab === id
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`auth-account-tab-${id}`}
                onClick={() => setAccountTab(id)}
                className={`relative min-h-8 px-2 py-1 text-xs transition-colors touch-manipulation ${
                  active
                    ? 'font-semibold text-[var(--accent)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                {active ? (
                  <motion.span
                    layoutId="auth-logged-in-tab-pill"
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/65 bg-[var(--bg-elevated)]"
                    transition={motionSpring(motionOn, MOTION_SPRINGS.snappy)}
                  />
                ) : null}
                <span className="relative z-10">{label}</span>
              </button>
            )
          })}
        </div>
      </LayoutGroup>

      <AnimatePresence mode="popLayout" initial={false}>
        {accountTab === 'shares' ? (
          <motion.div
            key="logged-in-shares"
            initial={motionOn ? { opacity: 0, y: 6 } : false}
            animate={{ opacity: 1, y: 0, transition: { duration: MOTION_DURATION.enter, ease: MOTION_EASE } }}
            exit={
              motionOn
                ? { opacity: 0, y: -4, pointerEvents: 'none', transition: { duration: 0.14, ease: MOTION_EASE_IN } }
                : undefined
            }
          >
            <MySharesTab />
          </motion.div>
        ) : (
          <motion.div
            key="logged-in-profile"
            initial={motionOn ? { opacity: 0, y: 6 } : false}
            animate={{ opacity: 1, y: 0, transition: { duration: MOTION_DURATION.enter, ease: MOTION_EASE } }}
            exit={
              motionOn
                ? { opacity: 0, y: -4, pointerEvents: 'none', transition: { duration: 0.14, ease: MOTION_EASE_IN } }
                : undefined
            }
            className="space-y-4"
          >
      <div className="space-y-2.5 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-3 py-2.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <UserAvatar
              avatarUrl={user.avatarUrl}
              displayName={user.displayName}
              handle={user.handle}
              size="lg"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <p className="truncate font-manuscript text-base font-semibold text-[var(--ink)]">
                  {user.displayName}
                </p>
                <UserGroupBadge badge={user.groupBadge} />
              </div>
              <p className="truncate font-mono text-xs text-[var(--ink-muted)]">
                @{user.handle} · {t('common:auth.recoveryRemaining', { count: user.recoveryCodesRemaining })}
              </p>
            </div>
          </div>
          <button
            type="button"
            data-testid="auth-logout-btn"
            onClick={() => void onLogout()}
            className="btn-secondary shrink-0 px-3 py-1.5 text-xs"
          >
            {t('common:auth.logoutBtn')}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--line)]/65 pt-2">
          <button
            type="button"
            data-testid="auth-view-profile-btn"
            onClick={() => {
              onClose()
              navigate(`/u/${encodeURIComponent(user.handle)}`)
            }}
            className="btn-secondary min-h-8 px-2.5 py-1 text-xs text-[var(--crystal)]"
          >
            {t('common:auth.viewProfileBtn')}
          </button>

          {capabilities.cosMediaConfigured && user.quotaMediaBytes > 0 ? (
            <>
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                data-testid="auth-avatar-file-input"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  void handleUploadAvatar(file)
                }}
              />
              <button
                type="button"
                disabled={avatarBusy}
                data-testid="auth-avatar-upload-btn"
                onClick={() => avatarInputRef.current?.click()}
                className="btn-secondary min-h-8 px-2.5 py-1 text-xs"
              >
                {avatarBusy
                  ? t('common:media.avatarUploading')
                  : t('common:media.avatarUploadBtn')}
              </button>
              {user.avatarUrl || user.avatarKey ? (
                <button
                  type="button"
                  disabled={avatarBusy}
                  data-testid="auth-avatar-remove-btn"
                  onClick={() => void handleRemoveAvatar()}
                  className="btn-ghost min-h-8 px-2 py-1 text-xs text-[var(--danger)]"
                >
                  {t('common:media.avatarRemoveBtn')}
                </button>
              ) : null}
            </>
          ) : (
            <span
              data-testid={
                capabilities.cosMediaConfigured
                  ? 'auth-avatar-group-disabled'
                  : 'auth-avatar-unavailable'
              }
              className="text-[11px] text-[var(--ink-muted)]"
            >
              {capabilities.cosMediaConfigured
                ? t('common:media.quotaDisabledByGroup')
                : t('common:media.avatarUnavailable')}
            </span>
          )}
        </div>
        {capabilities.cosMediaConfigured && user.quotaMediaBytes > 0 ? (
          <p className="text-[11px] text-[var(--ink-muted)]">
            {t('common:media.avatarHint')}
          </p>
        ) : null}
        {avatarErr ? (
          <p className="text-xs text-[var(--danger)]">{avatarErr}</p>
        ) : null}
      </div>

      <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/65 px-3 py-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] font-medium text-[var(--ink-muted)]">
            {t('common:auth.quotaTitle')}
          </p>
          <span
            data-testid="auth-current-group"
            className="text-[11px] text-[var(--ink-muted)]"
          >
            {t('common:auth.currentGroupLabel', { group: user.groupName })}
          </span>
        </div>
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--ink)] tabular-nums">
          <span>
            {sync.syncEnabled && sync.usage
              ? t('common:sync.quotaMatchesUsed', {
                  used: sync.usage.usedMatches,
                  limit: sync.usage.quotaMatches,
                })
              : t('common:auth.quotaMatches', { count: user.quotaMatches })}
          </span>
          <span>
            {sync.syncEnabled && sync.usage
              ? t('common:sync.quotaScriptsUsed', {
                  used: sync.usage.usedScripts,
                  limit: sync.usage.quotaScripts,
                })
              : t('common:auth.quotaScripts', { count: user.quotaScripts })}
          </span>
          <span>
            {t('common:auth.quotaShares', { count: user.quotaShares })}
          </span>
        </div>
        <div className="mt-2 space-y-1">
          <div className="flex items-center justify-between text-[10px] text-[var(--ink-muted)] tabular-nums">
            <span>
              {t('common:media.quotaLabel', {
                used: formatByteSize(user.usedMediaBytes),
                limit: formatByteSize(user.quotaMediaBytes),
              })}
            </span>
            <span>{Math.round(mediaUsageRatio * 100)}%</span>
          </div>
          <div
            data-testid="auth-media-quota-bar"
            className="h-1.5 w-full overflow-hidden rounded-[2px] border border-[var(--line)]/70 bg-[var(--bg-elevated)]"
          >
            <div
              className="h-full w-full origin-left bg-[var(--crystal)] transition-transform duration-200 ease-out"
              style={{ transform: `scaleX(${mediaUsageRatio})` }}
            />
          </div>
        </div>
      </div>

      <form onSubmit={handleSaveProfile} className="space-y-3">
        <p className="text-xs font-semibold text-[var(--ink)]">
          {t('common:auth.profileHeading')}
        </p>
        <div className="grid gap-2.5 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs text-[var(--ink-muted)]">
              {t('common:auth.displayNameLabel')}
            </label>
            <input
              type="text"
              maxLength={32}
              value={displayName}
              onChange={(e) => updateProfileField('displayName', e.target.value)}
              className={INPUT_CLS}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--ink-muted)]">
              {t('common:auth.emailLabel')}
            </label>
            <input
              type="email"
              maxLength={120}
              value={email}
              onChange={(e) => updateProfileField('email', e.target.value)}
              placeholder={t('common:auth.emailPlaceholder')}
              className={INPUT_CLS}
            />
          </div>
        </div>
        <div>
          <label className="mb-1 block text-xs text-[var(--ink-muted)]">
            {t('common:publicPlaza.folioTitleLabel')}
          </label>
          <input
            type="text"
            maxLength={24}
            data-testid="auth-folio-title-input"
            value={folioTitle}
            onChange={(e) => updateProfileField('folioTitle', e.target.value)}
            placeholder={t('common:publicPlaza.folioTitlePlaceholder')}
            className={INPUT_CLS}
          />
        </div>
        <div>
          <label className="mb-1 block text-xs text-[var(--ink-muted)]">
            {t('common:auth.bioLabel')}
          </label>
          <textarea
            rows={2}
            maxLength={200}
            value={bio}
            onChange={(e) => updateProfileField('bio', e.target.value)}
            placeholder={t('common:auth.bioPlaceholder')}
            className={INPUT_CLS}
          />
        </div>
        <div>
          <label className="mb-1 block text-xs text-[var(--ink-muted)]">
            {t('common:auth.visibilityLabel')}
          </label>
          <select
            value={user.allowPublicProfile ? visibility : 'private'}
            onChange={(e) =>
              updateProfileField('visibility', e.target.value as ProfileVisibility)
            }
            className={INPUT_CLS}
          >
            {PROFILE_VISIBILITIES.map((v) => (
              <option
                key={v}
                value={v}
                disabled={v !== 'private' && !user.allowPublicProfile}
              >
                {t(`common:auth.visibility.${v}`)}
              </option>
            ))}
          </select>
          {!user.allowPublicProfile ? (
            <p
              data-testid="auth-public-profile-disabled-hint"
              className="mt-1 text-[11px] text-[var(--ink-muted)]"
            >
              {t('common:auth.publicProfileDisabledByGroup')}
            </p>
          ) : null}
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--ink)]">
          <input
            type="checkbox"
            checked={showStats}
            onChange={(e) => updateProfileField('showStats', e.target.checked)}
          />
          <span>{t('common:auth.showStatsLabel')}</span>
        </label>
        {profileErr ? (
          <p className="rounded-[2px] border border-[var(--danger)]/35 bg-[#F4E6E3] px-3 py-1.5 text-xs text-[var(--danger)]">
            {profileErr}
          </p>
        ) : null}
        {profileMsg ? (
          <p className="text-xs text-[#166534]">{profileMsg}</p>
        ) : null}
        <button
          type="submit"
          disabled={savingProfile}
          className="btn-primary w-full px-4 py-2 text-xs"
        >
          {savingProfile ? t('common:auth.submitting') : t('common:auth.saveProfileBtn')}
        </button>
      </form>

      <div className="border-t border-[var(--line)] pt-3">
        <button
          type="button"
          onClick={() => setSecurityOpen((prev) => !prev)}
          className="text-xs font-medium text-[var(--crystal)] underline decoration-[var(--line)] underline-offset-2 hover:text-[var(--accent)]"
        >
          {t('common:auth.securityHeading')} {securityOpen ? '▴' : '▾'}
        </button>
        {securityOpen ? (
          <div className="mt-2.5 space-y-2.5 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/70 p-3">
            <input
              type="password"
              value={curPwd}
              onChange={(e) => setCurPwd(e.target.value)}
              placeholder={t('common:auth.currentPasswordLabel')}
              className={INPUT_CLS}
            />
            <input
              type="password"
              value={newPwd}
              onChange={(e) => setNewPwd(e.target.value)}
              placeholder={t('common:auth.newPasswordLabel')}
              className={INPUT_CLS}
            />
            <p className="text-[11px] text-[var(--ink-muted)]">
              {t('common:auth.regenCodesHint')}
            </p>
            {secErr ? (
              <p className="text-xs text-[var(--danger)]">{secErr}</p>
            ) : null}
            {secMsg ? <p className="text-xs text-[#166534]">{secMsg}</p> : null}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={secBusy}
                onClick={() => void handleChangePassword()}
                className="btn-secondary flex-1 px-3 py-1.5 text-xs"
              >
                {t('common:auth.changePasswordBtn')}
              </button>
              <button
                type="button"
                disabled={secBusy}
                onClick={() => void handleRegenCodes()}
                className="btn-secondary flex-1 px-3 py-1.5 text-xs"
              >
                {t('common:auth.regenCodesBtn')}
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {/* Self-service account deletion danger zone */}
      <div className="rounded-[2px] border border-[var(--danger)]/35 bg-[#F4E6E3]/35 px-3 py-2.5">
        <button
          type="button"
          data-testid="auth-delete-account-toggle"
          onClick={() => {
            setDeleteOpen((v) => !v)
            setDelErr(null)
          }}
          className="flex w-full items-center justify-between text-xs font-medium text-[var(--danger)]"
        >
          <span>{t('common:deleteAccount.toggle')}</span>
          <span>{deleteOpen ? '▴' : '▾'}</span>
        </button>
        {deleteOpen ? (
          <div className="mt-2.5 space-y-2 border-t border-[var(--danger)]/20 pt-2.5">
            <p className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
              {t('common:deleteAccount.desc')}
            </p>
            <input
              type="password"
              autoComplete="current-password"
              data-testid="auth-delete-password"
              value={delPwd}
              onChange={(e) => setDelPwd(e.target.value)}
              placeholder={t('common:deleteAccount.passwordPlaceholder')}
              className={INPUT_CLS}
            />
            <input
              type="text"
              data-testid="auth-delete-handle"
              value={delHandle}
              onChange={(e) => setDelHandle(e.target.value)}
              placeholder={t('common:deleteAccount.handleLabel', { handle: user.handle })}
              className={`${INPUT_CLS} font-mono`}
            />
            {delErr ? (
              <p data-testid="auth-delete-error" className="text-xs text-[var(--danger)]">
                {delErr}
              </p>
            ) : null}
            <button
              type="button"
              disabled={!delPwd || !delHandle.trim() || delBusy}
              data-testid="auth-delete-submit"
              onClick={() => setDelConfirmOpen(true)}
              className="btn-danger w-full px-3 py-1.5 text-xs"
            >
              {t('common:deleteAccount.submitBtn')}
            </button>
          </div>
        ) : null}
      </div>
          </motion.div>
        )}
      </AnimatePresence>

      <GrimoireConfirmDialog
        open={delConfirmOpen}
        dialogKey="delete-account-confirm"
        title={t('common:deleteAccount.confirmTitle')}
        description={t('common:deleteAccount.confirmDesc', { handle: user.handle })}
        tone="danger"
        busy={delBusy}
        onCancel={() => {
          if (!delBusy) setDelConfirmOpen(false)
        }}
        onConfirm={() => void handleConfirmDeleteAccount()}
      />
    </div>
  )
}

function AuthModalBody({
  initialTab = 'login',
  onClose,
}: {
  initialTab?: AuthModalInitialTab
  onClose: () => void
}) {
  const { t } = useLocale()
  const auth = useAuth()
  const motionOn = useMotionEnabled()
  const isPresent = useIsPresent()

  const regMode = auth.capabilities.registrationMode
  const resolvedInitialTab: AuthTab =
    initialTab === 'register' && regMode === 'closed' ? 'login' : initialTab

  const [tab, setTab] = useState<AuthTab>(resolvedInitialTab)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pendingRecovery, setPendingRecovery] = useState<{
    handle: string
    codes: string[]
  } | null>(null)
  const [showOptionalRegFields, setShowOptionalRegFields] = useState(false)

  const [identifier, setIdentifier] = useState('')
  const [handle, setHandle] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [email, setEmail] = useState('')
  const [inviteCode, setInviteCode] = useState('')
  const [password, setPassword] = useState('')
  const [recoveryCode, setRecoveryCode] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [website, setWebsite] = useState('')
  const [agreeLegal, setAgreeLegal] = useState(false)

  function handleDismiss() {
    if (busy) return
    if (pendingRecovery) setPendingRecovery(null)
    onClose()
  }

  useEffect(() => {
    if (!isPresent) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !busy) {
        e.preventDefault()
        if (pendingRecovery) setPendingRecovery(null)
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isPresent, pendingRecovery, busy, onClose])

  async function handleLogin(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const res = await loginAccount({ identifier, password })
      auth.setUser(res.user)
      setPassword('')
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : t('common:auth.errActionFailed'))
    } finally {
      setBusy(false)
    }
  }

  async function handleRegister(e: FormEvent) {
    e.preventDefault()
    if (!agreeLegal) {
      setError(t('common:legal.agreeRequired'))
      return
    }
    setBusy(true)
    setError(null)
    try {
      const res = await registerAccount({
        handle,
        displayName,
        password,
        email: email.trim() || undefined,
        inviteCode: inviteCode.trim() || undefined,
        website,
      })
      auth.setUser(res.user)
      setPassword('')
      setPendingRecovery({ handle: res.user.handle, codes: res.recoveryCodes })
    } catch (err) {
      setError(err instanceof Error ? err.message : t('common:auth.errActionFailed'))
    } finally {
      setBusy(false)
    }
  }

  async function handleRecover(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const res = await recoverAccountPassword({
        handle,
        recoveryCode,
        newPassword,
      })
      auth.setUser(res.user)
      setRecoveryCode('')
      setNewPassword('')
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : t('common:auth.errActionFailed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <GrimoireDialogSurface
      variant="center"
      zIndexClass="z-50"
      ariaLabel={t('common:auth.modalTitle')}
      onBackdropClick={handleDismiss}
      panelClassName="relative max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-[2px] border border-[var(--brass)]/60 bg-[var(--bg-elevated)] p-4 shadow-lg sm:p-5"
    >
      <TarotCornerBrackets className="z-10" />
      <div className="flex items-start justify-between gap-3 border-b border-[var(--line)] pb-3">
        <div>
          <p className="font-manuscript text-[10px] tracking-[0.16em] text-[var(--brass)]">
            {t('common:auth.modalEyebrow')}
          </p>
          <h2 className="heading-section mt-0.5">{t('common:auth.modalTitle')}</h2>
        </div>
        <button
          type="button"
          data-testid="auth-modal-close-btn"
          onClick={handleDismiss}
          aria-label={t('common:actions.close')}
          className="btn-ghost px-2 py-1 text-xs"
        >
          ✕
        </button>
      </div>

      <div className="mt-4">
        {pendingRecovery ? (
          <RecoveryCodesGate
            handle={pendingRecovery.handle}
            codes={pendingRecovery.codes}
            onDone={() => {
              setPendingRecovery(null)
              onClose()
            }}
          />
        ) : auth.user ? (
          <LoggedInAccountPanel
            user={auth.user}
            onUserUpdated={(next) => auth.setUser(next)}
            onShowNewRecoveryCodes={(codes) =>
              setPendingRecovery({ handle: auth.user!.handle, codes })
            }
            onLogout={async () => {
              await auth.logout()
              onClose()
            }}
            onClose={onClose}
          />
        ) : (
          <div className="space-y-4">
            <LayoutGroup id="auth-modal-tabs">
              <div
                role="tablist"
                aria-label={t('common:auth.modalTitle')}
                className="grid grid-cols-3 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-0.5"
              >
                {(['login', 'register', 'recover'] as const).map((id) => {
                  const active = tab === id
                  return (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      data-testid={`auth-tab-${id}`}
                      onClick={() => {
                        setTab(id)
                        setError(null)
                      }}
                      className={`relative min-h-8 px-2 py-1 text-xs transition-colors touch-manipulation ${
                        active
                          ? 'font-semibold text-[var(--accent)]'
                          : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      {active ? (
                        <motion.span
                          layoutId="auth-modal-tab-pill"
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/65 bg-[var(--bg-elevated)]"
                          transition={motionSpring(motionOn, MOTION_SPRINGS.snappy)}
                        />
                      ) : null}
                      <span className="relative z-10">{t(`common:auth.tabs.${id}`)}</span>
                    </button>
                  )
                })}
              </div>
            </LayoutGroup>

            <AnimatePresence mode="popLayout" initial={false}>
              <motion.div
                key={tab}
                initial={motionOn ? { opacity: 0, y: 6 } : false}
                animate={{
                  opacity: 1,
                  y: 0,
                  transition: { duration: MOTION_DURATION.enter, ease: MOTION_EASE },
                }}
                exit={
                  motionOn
                    ? {
                        opacity: 0,
                        y: -4,
                        pointerEvents: 'none',
                        transition: { duration: 0.14, ease: MOTION_EASE_IN },
                      }
                    : undefined
                }
              >
                {tab === 'login' ? (
                  <form onSubmit={handleLogin} className="space-y-3" data-testid="auth-login-form">
                    <div>
                      <label className="mb-1 block text-xs text-[var(--ink)]">
                        {t('common:auth.identifierLabel')}
                      </label>
                      <input
                        type="text"
                        required
                        autoComplete="username"
                        data-testid="auth-login-identifier"
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        placeholder={t('common:auth.identifierPlaceholder')}
                        className={INPUT_CLS}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-[var(--ink)]">
                        {t('common:auth.passwordLabel')}
                      </label>
                      <input
                        type="password"
                        required
                        autoComplete="current-password"
                        data-testid="auth-login-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={t('common:auth.passwordPlaceholder')}
                        className={INPUT_CLS}
                      />
                    </div>
                    {error ? (
                      <p
                        data-testid="auth-error-msg"
                        className="rounded-[2px] border border-[var(--danger)]/35 bg-[#F4E6E3] px-3 py-2 text-xs text-[var(--danger)]"
                      >
                        {error}
                      </p>
                    ) : null}
                    <button
                      type="submit"
                      disabled={busy}
                      data-testid="auth-login-submit"
                      className="btn-primary w-full px-4 py-2 text-sm"
                    >
                      {busy ? t('common:auth.submitting') : t('common:auth.loginSubmit')}
                    </button>
                    {regMode !== 'closed' ? (
                      <p className="pt-0.5 text-center text-xs text-[var(--ink-muted)]">
                        {t('common:auth.noAccountPrompt')}{' '}
                        <button
                          type="button"
                          data-testid="auth-switch-to-register"
                          onClick={() => {
                            setTab('register')
                            setError(null)
                          }}
                          className="font-medium text-[var(--accent)] underline decoration-[var(--accent)]/40 underline-offset-2 hover:decoration-[var(--accent)]"
                        >
                          {t('common:auth.switchToRegister')}
                        </button>
                      </p>
                    ) : null}
                  </form>
                ) : tab === 'register' ? (
                  regMode === 'closed' ? (
                    <div
                      data-testid="auth-register-closed"
                      className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-4 py-6 text-center text-xs text-[var(--ink-muted)]"
                    >
                      {t('common:auth.closedNotice')}
                    </div>
                  ) : (
                    <form
                      onSubmit={handleRegister}
                      className="space-y-3"
                      data-testid="auth-register-form"
                    >
                      {regMode === 'invite_only' ? (
                        <p className="rounded-[2px] border border-[var(--brass)]/45 bg-[var(--bg-panel)] px-3 py-2 text-xs text-[var(--ink-muted)]">
                          {t('common:auth.inviteOnlyHint')}
                        </p>
                      ) : null}
                      {/* Honeypot */}
                      <input
                        type="text"
                        name="website"
                        tabIndex={-1}
                        autoComplete="off"
                        value={website}
                        onChange={(e) => setWebsite(e.target.value)}
                        className="hidden"
                        aria-hidden="true"
                      />
                      {regMode === 'invite_only' ? (
                        <div>
                          <label className="mb-1 block text-xs text-[var(--ink)]">
                            {t('common:auth.inviteCodeLabel')}
                          </label>
                          <input
                            type="text"
                            data-testid="auth-reg-invite"
                            value={inviteCode}
                            onChange={(e) => setInviteCode(e.target.value)}
                            placeholder={t('common:auth.inviteCodePlaceholder')}
                            className={`${INPUT_CLS} font-mono uppercase`}
                          />
                        </div>
                      ) : null}
                      <div>
                        <label className="mb-1 block text-xs text-[var(--ink)]">
                          {t('common:auth.handleLabel')}
                        </label>
                        <input
                          type="text"
                          required
                          autoComplete="username"
                          data-testid="auth-reg-handle"
                          value={handle}
                          onChange={(e) => setHandle(e.target.value)}
                          placeholder={t('common:auth.handlePlaceholder')}
                          className={INPUT_CLS}
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs text-[var(--ink)]">
                          {t('common:auth.passwordLabel')}
                        </label>
                        <input
                          type="password"
                          required
                          autoComplete="new-password"
                          data-testid="auth-reg-password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder={t('common:auth.passwordPlaceholder')}
                          className={INPUT_CLS}
                        />
                      </div>
                      <div>
                        <button
                          type="button"
                          data-testid="auth-reg-optional-toggle"
                          aria-expanded={showOptionalRegFields}
                          onClick={() => setShowOptionalRegFields((v) => !v)}
                          className="inline-flex items-center gap-1.5 text-xs text-[var(--crystal)] underline decoration-[var(--crystal)]/35 underline-offset-2 hover:decoration-[var(--crystal)]"
                        >
                          <span aria-hidden="true">{showOptionalRegFields ? '▾' : '▸'}</span>
                          <span>{t('common:auth.optionalFieldsToggle')}</span>
                        </button>
                        {showOptionalRegFields ? (
                          <div
                            data-testid="auth-reg-optional-fields"
                            className="mt-2.5 space-y-2.5 rounded-[2px] border border-[var(--line)]/85 bg-[var(--bg-panel)]/55 p-2.5"
                          >
                            <div>
                              <label className="mb-1 block text-xs text-[var(--ink)]">
                                {t('common:auth.displayNameLabel')}
                              </label>
                              <input
                                type="text"
                                maxLength={32}
                                data-testid="auth-reg-display-name"
                                value={displayName}
                                onChange={(e) => setDisplayName(e.target.value)}
                                placeholder={t('common:auth.displayNamePlaceholder')}
                                className={INPUT_CLS}
                              />
                            </div>
                            <div>
                              <label className="mb-1 block text-xs text-[var(--ink)]">
                                {t('common:auth.emailLabel')}
                              </label>
                              <input
                                type="email"
                                maxLength={120}
                                autoComplete="email"
                                data-testid="auth-reg-email"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                placeholder={t('common:auth.emailPlaceholder')}
                                className={INPUT_CLS}
                              />
                            </div>
                          </div>
                        ) : null}
                      </div>
                      <label className="flex cursor-pointer items-start gap-2 text-[11px] leading-snug text-[var(--ink-muted)]">
                        <input
                          type="checkbox"
                          data-testid="auth-register-agree-legal"
                          checked={agreeLegal}
                          onChange={(e) => setAgreeLegal(e.target.checked)}
                          className="mt-0.5 shrink-0"
                        />
                        <span>
                          {t('common:legal.agreeRegisterPre')}
                          <Link
                            to="/legal"
                            onClick={onClose}
                            className="text-[var(--crystal)] underline decoration-[var(--crystal)]/40 underline-offset-2"
                          >
                            {t('common:legal.agreeRegisterLink')}
                          </Link>
                        </span>
                      </label>
                      <p className="rounded-[2px] border border-[var(--line)]/80 bg-[var(--bg-panel)]/70 px-2.5 py-1.5 text-[11px] leading-snug text-[var(--ink-muted)]">
                        {t('common:auth.registerDefaultPublicHint')}
                      </p>
                      {error ? (
                        <p
                          data-testid="auth-error-msg"
                          className="rounded-[2px] border border-[var(--danger)]/35 bg-[#F4E6E3] px-3 py-2 text-xs text-[var(--danger)]"
                        >
                          {error}
                        </p>
                      ) : null}
                      <button
                        type="submit"
                        disabled={busy || !agreeLegal}
                        data-testid="auth-reg-submit"
                        className="btn-primary w-full px-4 py-2 text-sm"
                      >
                        {busy ? t('common:auth.submitting') : t('common:auth.registerSubmit')}
                      </button>
                      <p className="pt-0.5 text-center text-xs text-[var(--ink-muted)]">
                        {t('common:auth.hasAccountPrompt')}{' '}
                        <button
                          type="button"
                          data-testid="auth-switch-to-login"
                          onClick={() => {
                            setTab('login')
                            setError(null)
                          }}
                          className="font-medium text-[var(--crystal)] underline decoration-[var(--crystal)]/40 underline-offset-2 hover:decoration-[var(--crystal)]"
                        >
                          {t('common:auth.switchToLogin')}
                        </button>
                      </p>
                    </form>
                  )
                ) : (
                  <form
                    onSubmit={handleRecover}
                    className="space-y-3"
                    data-testid="auth-recover-form"
                  >
                    <div>
                      <label className="mb-1 block text-xs text-[var(--ink)]">
                        {t('common:auth.handleLabel')}
                      </label>
                      <input
                        type="text"
                        required
                        data-testid="auth-recover-handle"
                        value={handle}
                        onChange={(e) => setHandle(e.target.value)}
                        placeholder={t('common:auth.handlePlaceholder')}
                        className={INPUT_CLS}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-[var(--ink)]">
                        {t('common:auth.recoveryCodeLabel')}
                      </label>
                      <input
                        type="text"
                        required
                        data-testid="auth-recover-code"
                        value={recoveryCode}
                        onChange={(e) => setRecoveryCode(e.target.value)}
                        placeholder={t('common:auth.recoveryCodePlaceholder')}
                        className={`${INPUT_CLS} font-mono uppercase`}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-[var(--ink)]">
                        {t('common:auth.newPasswordLabel')}
                      </label>
                      <input
                        type="password"
                        required
                        autoComplete="new-password"
                        data-testid="auth-recover-password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder={t('common:auth.passwordPlaceholder')}
                        className={INPUT_CLS}
                      />
                    </div>
                    {error ? (
                      <p
                        data-testid="auth-error-msg"
                        className="rounded-[2px] border border-[var(--danger)]/35 bg-[#F4E6E3] px-3 py-2 text-xs text-[var(--danger)]"
                      >
                        {error}
                      </p>
                    ) : null}
                    <button
                      type="submit"
                      disabled={busy}
                      data-testid="auth-recover-submit"
                      className="btn-primary w-full px-4 py-2 text-sm"
                    >
                      {busy ? t('common:auth.submitting') : t('common:auth.recoverSubmit')}
                    </button>
                  </form>
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        )}
      </div>
    </GrimoireDialogSurface>
  )
}

/** Modal dialog for user login, invite-gated registration, recovery codes, and self profile. */
export function AuthModal({
  open,
  initialTab = 'login',
  onClose,
}: {
  open: boolean
  initialTab?: AuthModalInitialTab
  onClose: () => void
}) {
  return (
    <AnimatePresence>
      {open ? (
        <AuthModalBody
          key={`auth-modal-body-${initialTab}`}
          initialTab={initialTab}
          onClose={onClose}
        />
      ) : null}
    </AnimatePresence>
  )
}
