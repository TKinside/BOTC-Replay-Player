import { useCallback, useEffect, useState } from 'react'
import {
  formatByteSize,
  REGISTRATION_MODES,
  type AdminInviteCodeItem,
  type AdminUserSummary,
  type BackupRunSummary,
  type BackupStatusSummary,
  type CreatedInviteCode,
  type RegistrationMode,
  type UserAccountStatus,
} from '@/lib/accountContent'
import {
  AuthApiError,
  createAdminInvites,
  fetchAdminBackups,
  fetchAdminInvites,
  fetchAdminRegistrationMode,
  fetchAdminUsers,
  resetAdminUserPassword,
  revokeAdminInvite,
  runAdminBackupNow,
  updateAdminRegistrationMode,
  updateAdminUser,
} from '../../lib/authApi'
import { useLocale } from '../../hooks/useLocale'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { GrimoireConfirmDialog } from '../motion/GrimoireConfirmDialog'

function formatTimeShort(iso: string | null, locale: string): string {
  if (!iso) return '—'
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return iso
  return new Intl.DateTimeFormat(locale, {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms))
}

function UserRowCard({
  user,
  onSaveQuota,
  onToggleStatus,
  onResetPwd,
}: {
  user: AdminUserSummary
  onSaveQuota: (
    userId: string,
    patch: { quotaMatches: number; quotaScripts: number; quotaMediaMb: number },
  ) => Promise<void>
  onToggleStatus: (user: AdminUserSummary) => Promise<void>
  onResetPwd: (user: AdminUserSummary) => Promise<void>
}) {
  const { t } = useLocale()
  const [matches, setMatches] = useState(String(user.quotaMatches))
  const [scripts, setScripts] = useState(String(user.quotaScripts))
  const [mediaMb, setMediaMb] = useState(
    String(Math.round(user.quotaMediaBytes / (1024 * 1024))),
  )
  const [busy, setBusy] = useState(false)
  const [savedHint, setSavedHint] = useState(false)

  async function handleSave() {
    setBusy(true)
    setSavedHint(false)
    try {
      await onSaveQuota(user.id, {
        quotaMatches: Number.parseInt(matches, 10) || user.quotaMatches,
        quotaScripts: Number.parseInt(scripts, 10) || user.quotaScripts,
        quotaMediaMb: Number.parseInt(mediaMb, 10) || 0,
      })
      setSavedHint(true)
      setTimeout(() => setSavedHint(false), 1800)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      data-testid={`admin-user-row-${user.handle}`}
      className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/70 p-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-manuscript text-sm font-semibold text-[var(--ink)]">
              {user.displayName}
            </span>
            <span className="font-mono text-xs text-[var(--ink-muted)]">@{user.handle}</span>
            <span
              className={`rounded-[2px] border px-1.5 py-0.5 text-[10px] font-medium ${
                user.status === 'active'
                  ? 'border-[#166534]/30 bg-[#EAF4ED] text-[#166534]'
                  : 'border-[var(--accent)]/35 bg-[#F4E6E3] text-[var(--accent)]'
              }`}
            >
              {user.status === 'active'
                ? t('admin:accounts.usersActive')
                : t('admin:accounts.usersSuspended')}
            </span>
          </div>
          {user.email ? (
            <p className="mt-0.5 font-mono text-[11px] text-[var(--ink-muted)]">{user.email}</p>
          ) : null}
          <p className="mt-1 text-[11px] text-[var(--ink-muted)] tabular-nums">
            {t('admin:accounts.usersMeta', {
              codes: user.recoveryCodesRemaining,
              used: formatByteSize(user.usedMediaBytes),
              limit: formatByteSize(user.quotaMediaBytes),
              visibility: t(`common:auth.visibility.${user.profileVisibility}`),
            })}
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            disabled={busy}
            data-testid={`admin-user-toggle-${user.handle}`}
            onClick={() => void onToggleStatus(user)}
            className="btn-secondary px-2.5 py-1 text-[11px]"
          >
            {user.status === 'active'
              ? t('admin:accounts.usersSuspendBtn')
              : t('admin:accounts.usersActivateBtn')}
          </button>
          <button
            type="button"
            disabled={busy}
            data-testid={`admin-user-reset-${user.handle}`}
            onClick={() => void onResetPwd(user)}
            className="btn-secondary px-2.5 py-1 text-[11px]"
          >
            {t('admin:accounts.usersResetPwdBtn')}
          </button>
        </div>
      </div>

      <div className="mt-2.5 flex flex-wrap items-end gap-2 border-t border-[var(--line)]/65 pt-2.5">
        <label className="text-[11px] text-[var(--ink-muted)]">
          {t('admin:accounts.usersQuotaMatches')}
          <input
            type="number"
            min={1}
            max={50000}
            value={matches}
            onChange={(e) => setMatches(e.target.value)}
            className="mt-0.5 block w-20 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-1 text-xs text-[var(--ink)] tabular-nums"
          />
        </label>
        <label className="text-[11px] text-[var(--ink-muted)]">
          {t('admin:accounts.usersQuotaScripts')}
          <input
            type="number"
            min={1}
            max={10000}
            value={scripts}
            onChange={(e) => setScripts(e.target.value)}
            className="mt-0.5 block w-20 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-1 text-xs text-[var(--ink)] tabular-nums"
          />
        </label>
        <label className="text-[11px] text-[var(--ink-muted)]">
          {t('admin:accounts.usersQuotaMediaMb')}
          <input
            type="number"
            min={0}
            max={5120}
            value={mediaMb}
            onChange={(e) => setMediaMb(e.target.value)}
            className="mt-0.5 block w-20 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-1 text-xs text-[var(--ink)] tabular-nums"
          />
        </label>
        <button
          type="button"
          disabled={busy}
          data-testid={`admin-user-save-quota-${user.handle}`}
          onClick={() => void handleSave()}
          className="btn-secondary px-3 py-1 text-xs"
        >
          {savedHint ? t('admin:accounts.usersQuotaSaved') : t('admin:accounts.usersSaveQuota')}
        </button>
      </div>
    </div>
  )
}

/** Admin tab panel managing registration mode, invite codes, user quotas, and COS backups. */
export function AdminUsersAndBackupPanel({
  onUnauthorized,
}: {
  onUnauthorized: () => void
}) {
  const { locale, t } = useLocale()
  const [error, setError] = useState<string | null>(null)

  const [regMode, setRegMode] = useState<RegistrationMode>('invite_only')
  const [regSaved, setRegSaved] = useState(false)

  const [invites, setInvites] = useState<AdminInviteCodeItem[]>([])
  const [inviteCount, setInviteCount] = useState('1')
  const [inviteMaxUses, setInviteMaxUses] = useState('1')
  const [inviteDays, setInviteDays] = useState('30')
  const [inviteNote, setInviteNote] = useState('')
  const [createdInvites, setCreatedInvites] = useState<CreatedInviteCode[]>([])
  const [inviteCopied, setInviteCopied] = useState(false)
  const [pendingRevoke, setPendingRevoke] = useState<AdminInviteCodeItem | null>(null)

  const [users, setUsers] = useState<AdminUserSummary[]>([])
  const [usersTotal, setUsersTotal] = useState(0)
  const [userQuery, setUserQuery] = useState('')
  const [userStatusFilter, setUserStatusFilter] = useState<'' | UserAccountStatus>('')
  const [tempPwdBanner, setTempPwdBanner] = useState<{
    handle: string
    password: string
  } | null>(null)

  const [backupStatus, setBackupStatus] = useState<BackupStatusSummary | null>(null)
  const [backupRuns, setBackupRuns] = useState<BackupRunSummary[]>([])
  const [backupBusy, setBackupBusy] = useState(false)

  const handleErr = useCallback(
    (err: unknown) => {
      if (err instanceof AuthApiError && err.status === 401) {
        onUnauthorized()
        return
      }
      setError(err instanceof Error ? err.message : t('admin:accounts.errAction'))
    },
    [onUnauthorized, t],
  )

  const loadAll = useCallback(async () => {
    setError(null)
    try {
      const [mode, inv, usr, bkp] = await Promise.all([
        fetchAdminRegistrationMode(),
        fetchAdminInvites(),
        fetchAdminUsers({
          q: userQuery,
          status: userStatusFilter || undefined,
        }),
        fetchAdminBackups(),
      ])
      setRegMode(mode)
      setInvites(inv)
      setUsers(usr.items)
      setUsersTotal(usr.total)
      setBackupStatus(bkp.status)
      setBackupRuns(bkp.runs)
    } catch (err) {
      handleErr(err)
    }
  }, [userQuery, userStatusFilter, handleErr])

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadAll()
    }, 0)
    return () => clearTimeout(timer)
  }, [loadAll])

  async function handleChangeRegMode(next: RegistrationMode) {
    setError(null)
    try {
      const saved = await updateAdminRegistrationMode(next)
      setRegMode(saved)
      setRegSaved(true)
      setTimeout(() => setRegSaved(false), 1800)
    } catch (err) {
      handleErr(err)
    }
  }

  async function handleCreateInvites() {
    setError(null)
    try {
      const parsedDays = inviteDays.trim() ? Number.parseInt(inviteDays, 10) : null
      const created = await createAdminInvites({
        count: Number.parseInt(inviteCount, 10) || 1,
        maxUses: Number.parseInt(inviteMaxUses, 10) || 1,
        expiresInDays: parsedDays && Number.isFinite(parsedDays) ? parsedDays : null,
        note: inviteNote.trim() || undefined,
      })
      setCreatedInvites(created)
      setInviteNote('')
      const list = await fetchAdminInvites()
      setInvites(list)
    } catch (err) {
      handleErr(err)
    }
  }

  async function handleConfirmRevoke() {
    if (!pendingRevoke) return
    try {
      await revokeAdminInvite(pendingRevoke.id)
      setPendingRevoke(null)
      setInvites(await fetchAdminInvites())
    } catch (err) {
      setPendingRevoke(null)
      handleErr(err)
    }
  }

  async function handleRunBackup() {
    setBackupBusy(true)
    setError(null)
    try {
      const res = await runAdminBackupNow()
      setBackupStatus(res.status)
      setBackupRuns(res.runs)
      if (!res.ok && res.error) setError(res.error)
    } catch (err) {
      handleErr(err)
    } finally {
      setBackupBusy(false)
    }
  }

  return (
    <div className="space-y-5" data-testid="admin-accounts-panel">
      {error ? (
        <p className="rounded-[2px] border border-[var(--danger)]/35 bg-[#F4E6E3] px-3 py-2 text-xs text-[var(--danger)]">
          {error}
        </p>
      ) : null}

      {/* Registration mode */}
      <section className="grimoire-card relative p-4">
        <TarotCornerBrackets className="z-10" />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="heading-card">{t('admin:accounts.regModeTitle')}</h3>
            <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
              {t('admin:accounts.regModeHint')}
            </p>
          </div>
          {regSaved ? (
            <span className="text-xs text-[#166534]">{t('admin:accounts.regModeSaved')}</span>
          ) : null}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {REGISTRATION_MODES.map((mode) => {
            const active = regMode === mode
            return (
              <button
                key={mode}
                type="button"
                aria-pressed={active}
                data-testid={`admin-reg-mode-${mode}`}
                onClick={() => void handleChangeRegMode(mode)}
                className={`min-h-8 rounded-[2px] border px-3 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? 'border-[var(--accent)] bg-[var(--bg-elevated)] text-[var(--accent)]'
                    : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink-muted)] hover:border-[var(--brass)] hover:text-[var(--ink)]'
                }`}
              >
                {t(`admin:accounts.regMode.${mode}`)}
              </button>
            )
          })}
        </div>
      </section>

      {/* Invite codes */}
      <section className="grimoire-card relative p-4 space-y-3">
        <TarotCornerBrackets className="z-10" />
        <h3 className="heading-card">{t('admin:accounts.invitesTitle')}</h3>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          <label className="text-[11px] text-[var(--ink-muted)]">
            {t('admin:accounts.inviteCount')}
            <input
              type="number"
              min={1}
              max={20}
              data-testid="admin-invite-count"
              value={inviteCount}
              onChange={(e) => setInviteCount(e.target.value)}
              className="mt-0.5 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
            />
          </label>
          <label className="text-[11px] text-[var(--ink-muted)]">
            {t('admin:accounts.inviteMaxUses')}
            <input
              type="number"
              min={1}
              max={500}
              data-testid="admin-invite-max-uses"
              value={inviteMaxUses}
              onChange={(e) => setInviteMaxUses(e.target.value)}
              className="mt-0.5 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
            />
          </label>
          <label className="text-[11px] text-[var(--ink-muted)]">
            {t('admin:accounts.inviteDays')}
            <input
              type="number"
              min={1}
              max={365}
              value={inviteDays}
              onChange={(e) => setInviteDays(e.target.value)}
              className="mt-0.5 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
            />
          </label>
          <label className="text-[11px] text-[var(--ink-muted)]">
            {t('admin:accounts.inviteNote')}
            <input
              type="text"
              maxLength={64}
              value={inviteNote}
              onChange={(e) => setInviteNote(e.target.value)}
              placeholder={t('admin:accounts.inviteNotePlaceholder')}
              className="mt-0.5 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
            />
          </label>
          <div className="flex items-end">
            <button
              type="button"
              data-testid="admin-invite-create-btn"
              onClick={() => void handleCreateInvites()}
              className="btn-primary w-full px-3 py-1.5 text-xs"
            >
              {t('admin:accounts.inviteCreateBtn')}
            </button>
          </div>
        </div>

        {createdInvites.length > 0 ? (
          <div
            data-testid="admin-created-invites-banner"
            className="rounded-[2px] border border-[var(--brass)] bg-[#F7F0DE] p-3 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-[var(--ink)]">
                {t('admin:accounts.inviteCreatedTitle')}
              </span>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard
                    .writeText(createdInvites.map((c) => c.code).join('\n'))
                    .catch(() => {})
                  setInviteCopied(true)
                  setTimeout(() => setInviteCopied(false), 1800)
                }}
                className="btn-secondary px-2.5 py-1 text-[11px]"
              >
                {inviteCopied
                  ? t('admin:accounts.inviteCopied')
                  : t('admin:accounts.inviteCopyAll')}
              </button>
            </div>
            <div className="mt-2 flex flex-wrap gap-2 font-mono text-xs font-semibold text-[var(--accent)]">
              {createdInvites.map((c) => (
                <span
                  key={c.item.id}
                  data-testid="admin-new-invite-code"
                  className="rounded-[2px] border border-[var(--brass)]/60 bg-[var(--bg-elevated)] px-2 py-1"
                >
                  {c.code}
                </span>
              ))}
            </div>
          </div>
        ) : null}

        {invites.length === 0 ? (
          <p className="text-xs text-[var(--ink-muted)]">{t('admin:accounts.inviteEmpty')}</p>
        ) : (
          <div className="space-y-1.5">
            {invites.map((inv) => {
              const expired = Boolean(inv.expiresAt && inv.expiresAt <= new Date().toISOString())
              return (
                <div
                  key={inv.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/60 px-3 py-2 text-xs"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-[var(--ink)]">
                      {inv.codePrefix}…
                    </span>
                    <span className="text-[var(--ink-muted)] tabular-nums">
                      {t('admin:accounts.inviteUses', {
                        used: inv.usedCount,
                        max: inv.maxUses,
                      })}
                    </span>
                    <span className="text-[var(--ink-muted)]">
                      {inv.expiresAt
                        ? t('admin:accounts.inviteExpiresAt', {
                            time: formatTimeShort(inv.expiresAt, locale),
                          })
                        : t('admin:accounts.invitePermanent')}
                    </span>
                    {inv.note ? (
                      <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[11px] text-[var(--ink)]">
                        {inv.note}
                      </span>
                    ) : null}
                    {inv.revokedAt ? (
                      <span className="text-[11px] text-[var(--accent)]">
                        {t('admin:accounts.inviteRevoked')}
                      </span>
                    ) : expired ? (
                      <span className="text-[11px] text-[var(--ink-muted)]">
                        {t('admin:accounts.inviteExpired')}
                      </span>
                    ) : null}
                  </div>
                  {!inv.revokedAt ? (
                    <button
                      type="button"
                      onClick={() => setPendingRevoke(inv)}
                      className="btn-ghost px-2 py-0.5 text-[11px] text-[var(--accent)]"
                    >
                      {t('admin:accounts.inviteRevokeBtn')}
                    </button>
                  ) : null}
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* Users directory */}
      <section className="grimoire-card relative p-4 space-y-3">
        <TarotCornerBrackets className="z-10" />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="heading-card">
            {t('admin:accounts.usersTitle', { total: usersTotal })}
          </h3>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="btn-secondary px-2.5 py-1 text-xs"
          >
            {t('admin:accounts.usersRefresh')}
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={userQuery}
            onChange={(e) => setUserQuery(e.target.value)}
            placeholder={t('admin:accounts.usersSearchPlaceholder')}
            className="min-w-[200px] flex-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-3 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
          />
          <select
            value={userStatusFilter}
            onChange={(e) => setUserStatusFilter(e.target.value as '' | UserAccountStatus)}
            className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
          >
            <option value="">{t('admin:accounts.usersAllStatus')}</option>
            <option value="active">{t('admin:accounts.usersActive')}</option>
            <option value="suspended">{t('admin:accounts.usersSuspended')}</option>
          </select>
        </div>

        {tempPwdBanner ? (
          <div className="rounded-[2px] border border-[var(--brass)] bg-[#F7F0DE] p-3 text-xs">
            <p className="text-[var(--ink)]">
              {t('admin:accounts.usersTempPwdTitle', { handle: tempPwdBanner.handle })}
            </p>
            <p className="mt-1 font-mono text-sm font-semibold text-[var(--accent)]">
              {tempPwdBanner.password}
            </p>
          </div>
        ) : null}

        {users.length === 0 ? (
          <p className="text-xs text-[var(--ink-muted)]">{t('admin:accounts.usersEmpty')}</p>
        ) : (
          <div className="space-y-2">
            {users.map((u) => (
              <UserRowCard
                key={`${u.id}-${u.updatedAt}`}
                user={u}
                onSaveQuota={async (userId, patch) => {
                  try {
                    const updated = await updateAdminUser(userId, patch)
                    setUsers((prev) => prev.map((x) => (x.id === userId ? updated : x)))
                  } catch (err) {
                    handleErr(err)
                  }
                }}
                onToggleStatus={async (target) => {
                  try {
                    const nextStatus = target.status === 'active' ? 'suspended' : 'active'
                    const updated = await updateAdminUser(target.id, { status: nextStatus })
                    setUsers((prev) => prev.map((x) => (x.id === target.id ? updated : x)))
                  } catch (err) {
                    handleErr(err)
                  }
                }}
                onResetPwd={async (target) => {
                  try {
                    const res = await resetAdminUserPassword(target.id)
                    setUsers((prev) => prev.map((x) => (x.id === target.id ? res.user : x)))
                    setTempPwdBanner({ handle: target.handle, password: res.tempPassword })
                  } catch (err) {
                    handleErr(err)
                  }
                }}
              />
            ))}
          </div>
        )}
      </section>

      {/* COS Backup */}
      <section className="grimoire-card relative p-4 space-y-3" data-testid="admin-backup-section">
        <TarotCornerBrackets className="z-10" />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="heading-card">{t('admin:accounts.backupTitle')}</h3>
            <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
              {backupStatus?.configured
                ? t('admin:accounts.backupConfigured', {
                    bucket: backupStatus.bucket ?? '',
                    region: backupStatus.region,
                    hour: backupStatus.targetHourUtc8,
                  })
                : t('admin:accounts.backupUnconfigured')}
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
              {backupStatus?.lastSuccessAt
                ? t('admin:accounts.backupLastSuccess', {
                    time: formatTimeShort(backupStatus.lastSuccessAt, locale),
                  })
                : t('admin:accounts.backupNever')}
            </p>
          </div>
          <button
            type="button"
            disabled={backupBusy}
            data-testid="admin-run-backup-btn"
            onClick={() => void handleRunBackup()}
            className="btn-primary px-3 py-1.5 text-xs"
          >
            {backupBusy ? t('admin:accounts.backupRunning') : t('admin:accounts.backupRunBtn')}
          </button>
        </div>

        {backupRuns.length === 0 ? (
          <p className="text-xs text-[var(--ink-muted)]">{t('admin:accounts.backupEmpty')}</p>
        ) : (
          <div className="space-y-1.5">
            {backupRuns.map((run) => (
              <div
                key={run.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/60 px-3 py-1.5 text-[11px]"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-[2px] border px-1.5 py-0.5 font-medium ${
                      run.status === 'success'
                        ? 'border-[#166534]/30 bg-[#EAF4ED] text-[#166534]'
                        : run.status === 'failed'
                          ? 'border-[var(--accent)]/35 bg-[#F4E6E3] text-[var(--accent)]'
                          : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink-muted)]'
                    }`}
                  >
                    {t(`admin:accounts.backupStatus.${run.status}`)}
                  </span>
                  <span className="text-[var(--ink-muted)]">
                    {t(`admin:accounts.backupTrigger.${run.trigger}`)}
                  </span>
                  {run.cosKey ? (
                    <span className="font-mono text-[var(--ink)]">{run.cosKey}</span>
                  ) : null}
                  {run.byteSize !== null ? (
                    <span className="text-[var(--ink-muted)] tabular-nums">
                      {formatByteSize(run.byteSize)}
                    </span>
                  ) : null}
                  {run.errorMessage ? (
                    <span className="text-[var(--danger)]">{run.errorMessage}</span>
                  ) : null}
                </div>
                <span className="text-[var(--ink-muted)] tabular-nums">
                  {formatTimeShort(run.createdAt, locale)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      <GrimoireConfirmDialog
        dialogKey="revoke-invite-confirm"
        open={pendingRevoke !== null}
        title={t('admin:accounts.inviteRevokeTitle')}
        description={t('admin:accounts.inviteRevokeDesc', {
          prefix: pendingRevoke?.codePrefix ?? '',
        })}
        confirmLabel={t('admin:accounts.inviteRevokeBtn')}
        tone="danger"
        onCancel={() => setPendingRevoke(null)}
        onConfirm={() => void handleConfirmRevoke()}
      />
    </div>
  )
}
