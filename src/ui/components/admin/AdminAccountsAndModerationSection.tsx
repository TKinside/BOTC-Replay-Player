import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import {
  EXPERIMENTAL_FEATURES_CATALOG,
  formatByteSize,
  GROUP_BADGE_TONES,
  REGISTRATION_MODES,
  type AdminInviteCodeItem,
  type AdminUserSummary,
  type CreatedInviteCode,
  type CreateUserGroupPayload,
  type ExperimentalFeatureKey,
  type GroupBadgeTone,
  type RegistrationMode,
  type UserAccountStatus,
  type UserGroupSummary,
} from '@/lib/accountContent'
import {
  ADMIN_ACCOUNTS_SUB_TABS,
  resolveAccountsSubTab,
  type AdminAccountsSubTab,
} from '../../lib/adminNav'
import {
  AuthApiError,
  createAdminGroup,
  createAdminInvites,
  deleteAdminGroup,
  fetchAdminGroups,
  fetchAdminInvites,
  fetchAdminRegistrationMode,
  fetchAdminUsers,
  resetAdminUserPassword,
  revokeAdminInvite,
  updateAdminGroup,
  updateAdminRegistrationMode,
  updateAdminUser,
} from '../../lib/authApi'
import { useLocale } from '../../hooks/useLocale'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import {
  MOTION_SPRINGS,
  motionExitTransition,
  motionSpring,
  motionTransition,
} from '../../lib/motionPrefs'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { GrimoireConfirmDialog } from '../motion/GrimoireConfirmDialog'
import { UserGroupBadge } from '../social/UserGroupBadge'
import { AdminShareModerationSection } from './AdminShareModerationSection'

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

interface GroupFormValues {
  name: string
  description: string
  quotaMatches: string
  quotaScripts: string
  quotaMediaMb: string
  quotaShares: string
  allowPublicProfile: boolean
  experimentalFeatures: ExperimentalFeatureKey[]
  showBadge: boolean
  badgeTone: GroupBadgeTone
  isDefault: boolean
}

function makeInitialGroupForm(group?: UserGroupSummary): GroupFormValues {
  if (!group) {
    return {
      name: '',
      description: '',
      quotaMatches: '100',
      quotaScripts: '50',
      quotaMediaMb: '10',
      quotaShares: '20',
      allowPublicProfile: true,
      experimentalFeatures: [],
      showBadge: true,
      badgeTone: 'sage',
      isDefault: false,
    }
  }
  return {
    name: group.name,
    description: group.description,
    quotaMatches: String(group.quotaMatches),
    quotaScripts: String(group.quotaScripts),
    quotaMediaMb: String(Math.round(group.quotaMediaBytes / (1024 * 1024))),
    quotaShares: String(group.quotaShares),
    allowPublicProfile: group.allowPublicProfile,
    experimentalFeatures: [...(group.experimentalFeatures ?? [])],
    showBadge: group.showBadge,
    badgeTone: group.badgeTone,
    isDefault: group.isDefault,
  }
}

function GroupEditorForm({
  initial,
  testIdPrefix,
  lockDefault = false,
  onSubmit,
  onCancel,
}: {
  initial?: UserGroupSummary
  testIdPrefix: string
  lockDefault?: boolean
  onSubmit: (payload: CreateUserGroupPayload) => Promise<void>
  onCancel: () => void
}) {
  const { t } = useLocale()
  const [form, setForm] = useState<GroupFormValues>(() => makeInitialGroupForm(initial))
  const [busy, setBusy] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      await onSubmit({
        name: form.name.trim(),
        description: form.description.trim(),
        quotaMatches: Number.parseInt(form.quotaMatches, 10) || 1,
        quotaScripts: Number.parseInt(form.quotaScripts, 10) || 1,
        quotaMediaMb: Math.max(0, Number.parseInt(form.quotaMediaMb, 10) || 0),
        quotaShares: Math.max(0, Number.parseInt(form.quotaShares, 10) || 0),
        allowPublicProfile: form.allowPublicProfile,
        experimentalFeatures: form.experimentalFeatures,
        showBadge: form.showBadge,
        badgeTone: form.badgeTone,
        isDefault: form.isDefault,
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      data-testid={`${testIdPrefix}-form`}
      className="space-y-3 rounded-[2px] border border-[var(--brass)]/55 bg-[var(--bg-elevated)] p-3"
    >
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-[11px] text-[var(--ink-muted)]">
          {t('admin:accounts.groupNameLabel')}
          <input
            type="text"
            required
            maxLength={24}
            data-testid={`${testIdPrefix}-name`}
            value={form.name}
            onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
            placeholder={t('admin:accounts.groupNamePlaceholder')}
            className="mt-0.5 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
          />
        </label>
        <label className="text-[11px] text-[var(--ink-muted)] sm:col-span-1 lg:col-span-2">
          {t('admin:accounts.groupDescLabel')}
          <input
            type="text"
            maxLength={120}
            value={form.description}
            onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
            placeholder={t('admin:accounts.groupDescPlaceholder')}
            className="mt-0.5 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
          />
        </label>
        <label className="text-[11px] text-[var(--ink-muted)]">
          {t('admin:accounts.groupBadgeToneLabel')}
          <select
            data-testid={`${testIdPrefix}-tone`}
            value={form.badgeTone}
            onChange={(e) =>
              setForm((p) => ({ ...p, badgeTone: e.target.value as GroupBadgeTone }))
            }
            className="mt-0.5 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
          >
            {GROUP_BADGE_TONES.map((tone) => (
              <option key={tone} value={tone}>
                {t(`admin:accounts.groupBadgeTones.${tone}`)}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-[11px] text-[var(--ink-muted)]">
          {t('admin:accounts.groupQuotaMatches')}
          <input
            type="number"
            min={1}
            max={50000}
            data-testid={`${testIdPrefix}-matches`}
            value={form.quotaMatches}
            onChange={(e) => setForm((p) => ({ ...p, quotaMatches: e.target.value }))}
            className="mt-0.5 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--ink)] tabular-nums"
          />
        </label>
        <label className="text-[11px] text-[var(--ink-muted)]">
          {t('admin:accounts.groupQuotaScripts')}
          <input
            type="number"
            min={1}
            max={10000}
            data-testid={`${testIdPrefix}-scripts`}
            value={form.quotaScripts}
            onChange={(e) => setForm((p) => ({ ...p, quotaScripts: e.target.value }))}
            className="mt-0.5 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--ink)] tabular-nums"
          />
        </label>
        <label className="text-[11px] text-[var(--ink-muted)]">
          {t('admin:accounts.groupQuotaMediaMb')}
          <input
            type="number"
            min={0}
            max={5120}
            data-testid={`${testIdPrefix}-media`}
            value={form.quotaMediaMb}
            onChange={(e) => setForm((p) => ({ ...p, quotaMediaMb: e.target.value }))}
            className="mt-0.5 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--ink)] tabular-nums"
          />
        </label>
        <label className="text-[11px] text-[var(--ink-muted)]">
          {t('admin:accounts.groupQuotaShares')}
          <input
            type="number"
            min={0}
            max={5000}
            data-testid={`${testIdPrefix}-shares`}
            value={form.quotaShares}
            onChange={(e) => setForm((p) => ({ ...p, quotaShares: e.target.value }))}
            className="mt-0.5 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--ink)] tabular-nums"
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[var(--ink)]">
        <label className="flex cursor-pointer items-center gap-1.5">
          <input
            type="checkbox"
            data-testid={`${testIdPrefix}-allow-public`}
            checked={form.allowPublicProfile}
            onChange={(e) =>
              setForm((p) => ({ ...p, allowPublicProfile: e.target.checked }))
            }
          />
          <span>{t('admin:accounts.groupAllowPublic')}</span>
        </label>
        <label className="flex cursor-pointer items-center gap-1.5">
          <input
            type="checkbox"
            data-testid={`${testIdPrefix}-show-badge`}
            checked={form.showBadge}
            onChange={(e) => setForm((p) => ({ ...p, showBadge: e.target.checked }))}
          />
          <span>{t('admin:accounts.groupShowBadge')}</span>
        </label>
        <label className="flex cursor-pointer items-center gap-1.5">
          <input
            type="checkbox"
            disabled={lockDefault}
            checked={form.isDefault}
            onChange={(e) => setForm((p) => ({ ...p, isDefault: e.target.checked }))}
          />
          <span>{t('admin:accounts.groupIsDefault')}</span>
        </label>
      </div>

      <fieldset
        data-testid={`${testIdPrefix}-experimental-features`}
        className="space-y-2 rounded-[2px] border border-[var(--crystal)]/35 bg-[var(--bg-panel)]/65 p-2.5"
      >
        <legend className="px-1 text-[11px] font-semibold text-[var(--crystal)]">
          {t('admin:accounts.experimentalSectionTitle')}
        </legend>
        <p className="text-[11px] text-[var(--ink-muted)]">
          {t('admin:accounts.experimentalSectionHint')}
        </p>
        <div className="space-y-1.5">
          {EXPERIMENTAL_FEATURES_CATALOG.map((feat) => {
            const checked = form.experimentalFeatures.includes(feat.key)
            return (
              <label
                key={feat.key}
                className="flex cursor-pointer items-start gap-2 rounded-[2px] border border-[var(--line)]/70 bg-[var(--bg-elevated)] px-2.5 py-2 text-xs text-[var(--ink)]"
              >
                <input
                  type="checkbox"
                  className="mt-0.5"
                  data-testid={`${testIdPrefix}-exp-${feat.key}`}
                  checked={checked}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      experimentalFeatures: e.target.checked
                        ? Array.from(new Set([...p.experimentalFeatures, feat.key]))
                        : p.experimentalFeatures.filter((k) => k !== feat.key),
                    }))
                  }
                />
                <span className="min-w-0 space-y-0.5">
                  <span className="flex flex-wrap items-center gap-1.5 font-medium">
                    <span>{t(`admin:accounts.experimentalFeatures.${feat.key}.label`)}</span>
                    {feat.desktopOnly ? (
                      <span className="rounded-[2px] border border-[var(--brass)]/45 bg-[#F7F0DE] px-1 py-0.5 text-[10px] font-normal text-[#7A5C22]">
                        {t('admin:accounts.experimentalDesktopOnly')}
                      </span>
                    ) : null}
                  </span>
                  <span className="block text-[11px] font-normal text-[var(--ink-muted)]">
                    {t(`admin:accounts.experimentalFeatures.${feat.key}.description`)}
                  </span>
                </span>
              </label>
            )
          })}
        </div>
      </fieldset>

      <div className="flex items-center justify-between gap-2 border-t border-[var(--line)]/60 pt-2">
        <div className="flex items-center gap-2 text-[11px] text-[var(--ink-muted)]">
          {form.showBadge && form.name.trim() ? (
            <UserGroupBadge
              badge={{ label: form.name.trim(), tone: form.badgeTone }}
            />
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="btn-secondary px-3 py-1 text-xs"
          >
            {t('admin:accounts.groupCancelBtn')}
          </button>
          <button
            type="submit"
            disabled={busy || !form.name.trim()}
            data-testid={`${testIdPrefix}-submit`}
            className="btn-primary px-3 py-1 text-xs"
          >
            {t('admin:accounts.groupSaveBtn')}
          </button>
        </div>
      </div>
    </form>
  )
}

function UserRowCard({
  user,
  groups,
  onChangeGroup,
  onToggleStatus,
  onToggleStatsExcluded,
  onResetPwd,
}: {
  user: AdminUserSummary
  groups: readonly UserGroupSummary[]
  onChangeGroup: (userId: string, groupId: string) => Promise<void>
  onToggleStatus: (user: AdminUserSummary) => Promise<void>
  onToggleStatsExcluded: (user: AdminUserSummary) => Promise<void>
  onResetPwd: (user: AdminUserSummary) => Promise<void>
}) {
  const { t } = useLocale()
  const [busy, setBusy] = useState(false)
  const [savedHint, setSavedHint] = useState(false)

  async function handleGroupSelect(nextGroupId: string) {
    if (!nextGroupId || nextGroupId === user.groupId) return
    setBusy(true)
    setSavedHint(false)
    try {
      await onChangeGroup(user.id, nextGroupId)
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
            <UserGroupBadge badge={user.groupBadge} />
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
            {user.statsExcluded ? (
              <span className="rounded-[2px] border border-[var(--accent)]/35 bg-[#F4E6E3] px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)]">
                {t('admin:accounts.usersStatsExcluded')}
              </span>
            ) : user.statsOptIn ? (
              <span className="rounded-[2px] border border-[var(--crystal)]/35 bg-[var(--crystal)]/10 px-1.5 py-0.5 text-[10px] font-medium text-[var(--crystal)]">
                {t('admin:accounts.usersStatsOptIn')}
              </span>
            ) : null}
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
            data-testid={`admin-user-stats-toggle-${user.handle}`}
            onClick={() => void onToggleStatsExcluded(user)}
            className="btn-secondary px-2.5 py-1 text-[11px]"
          >
            {user.statsExcluded
              ? t('admin:accounts.usersRestoreStatsBtn')
              : t('admin:accounts.usersExcludeStatsBtn')}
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

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)]/65 pt-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--ink-muted)]">
            <span>{t('admin:accounts.usersGroupLabel')}</span>
            <select
              disabled={busy}
              data-testid={`admin-user-group-${user.handle}`}
              value={user.groupId}
              onChange={(e) => void handleGroupSelect(e.target.value)}
              className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-1 text-xs text-[var(--ink)]"
            >
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>
          {savedHint ? (
            <span className="text-[11px] text-[#166534]">
              {t('admin:accounts.usersGroupSaved')}
            </span>
          ) : null}
        </div>
        <p className="text-[11px] text-[var(--ink-muted)] tabular-nums">
          {t('admin:accounts.usersPolicyReadonly', {
            matches: user.quotaMatches,
            scripts: user.quotaScripts,
            media: formatByteSize(user.quotaMediaBytes),
            shares: user.quotaShares,
          })}
        </p>
      </div>
    </div>
  )
}

/** `/admin/accounts`: 4 URL-synced sub-tabs (`users`, `groups`, `invites`, `shares`). */
export function AdminAccountsAndModerationSection({
  onUnauthorized,
}: {
  onUnauthorized: () => void
}) {
  const { locale, t } = useLocale()
  const motionOn = useMotionEnabled()
  const [searchParams, setSearchParams] = useSearchParams()
  const activeSubTab: AdminAccountsSubTab = resolveAccountsSubTab(
    searchParams.get('sub'),
  )

  const [error, setError] = useState<string | null>(null)

  const [regMode, setRegMode] = useState<RegistrationMode>('invite_only')
  const [regSaved, setRegSaved] = useState(false)

  const [groups, setGroups] = useState<UserGroupSummary[]>([])
  const [creatingGroup, setCreatingGroup] = useState(false)
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null)
  const [pendingDeleteGroup, setPendingDeleteGroup] = useState<UserGroupSummary | null>(null)
  const [groupSavedHint, setGroupSavedHint] = useState(false)

  const [invites, setInvites] = useState<AdminInviteCodeItem[]>([])
  const [inviteCount, setInviteCount] = useState('1')
  const [inviteMaxUses, setInviteMaxUses] = useState('1')
  const [inviteDays, setInviteDays] = useState('30')
  const [inviteGroupId, setInviteGroupId] = useState('')
  const [inviteNote, setInviteNote] = useState('')
  const [createdInvites, setCreatedInvites] = useState<CreatedInviteCode[]>([])
  const [inviteCopied, setInviteCopied] = useState(false)
  const [pendingRevoke, setPendingRevoke] = useState<AdminInviteCodeItem | null>(null)

  const [users, setUsers] = useState<AdminUserSummary[]>([])
  const [usersTotal, setUsersTotal] = useState(0)
  const [userQuery, setUserQuery] = useState('')
  const [userStatusFilter, setUserStatusFilter] = useState<'' | UserAccountStatus>('')
  const [userGroupFilter, setUserGroupFilter] = useState('')
  const [tempPwdBanner, setTempPwdBanner] = useState<{
    handle: string
    password: string
  } | null>(null)

  const setSubTab = useCallback(
    (next: AdminAccountsSubTab) => {
      const nextParams = new URLSearchParams(searchParams)
      nextParams.set('sub', next)
      setSearchParams(nextParams, { replace: true })
    },
    [searchParams, setSearchParams],
  )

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
      const [mode, grpList, inv, usr] = await Promise.all([
        fetchAdminRegistrationMode(),
        fetchAdminGroups(),
        fetchAdminInvites(),
        fetchAdminUsers({
          q: userQuery,
          status: userStatusFilter || undefined,
          groupId: userGroupFilter || undefined,
        }),
      ])
      setRegMode(mode)
      setGroups(grpList)
      setInvites(inv)
      setUsers(usr.items)
      setUsersTotal(usr.total)
    } catch (err) {
      handleErr(err)
    }
  }, [userQuery, userStatusFilter, userGroupFilter, handleErr])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadAll()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [loadAll])

  async function flashGroupSaved() {
    setGroupSavedHint(true)
    setTimeout(() => setGroupSavedHint(false), 1800)
  }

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

  async function handleCreateGroup(payload: CreateUserGroupPayload) {
    setError(null)
    try {
      await createAdminGroup(payload)
      setCreatingGroup(false)
      await loadAll()
      await flashGroupSaved()
    } catch (err) {
      handleErr(err)
    }
  }

  async function handleUpdateGroup(groupId: string, payload: CreateUserGroupPayload) {
    setError(null)
    try {
      await updateAdminGroup(groupId, payload)
      setEditingGroupId(null)
      await loadAll()
      await flashGroupSaved()
    } catch (err) {
      handleErr(err)
    }
  }

  async function handleSetDefaultGroup(groupId: string) {
    setError(null)
    try {
      await updateAdminGroup(groupId, { isDefault: true })
      await loadAll()
      await flashGroupSaved()
    } catch (err) {
      handleErr(err)
    }
  }

  async function handleConfirmDeleteGroup() {
    if (!pendingDeleteGroup) return
    const targetId = pendingDeleteGroup.id
    try {
      await deleteAdminGroup(targetId)
      setPendingDeleteGroup(null)
      if (userGroupFilter === targetId) setUserGroupFilter('')
      if (inviteGroupId === targetId) setInviteGroupId('')
      await loadAll()
      await flashGroupSaved()
    } catch (err) {
      setPendingDeleteGroup(null)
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
        groupId: inviteGroupId || null,
      })
      setCreatedInvites(created)
      setInviteNote('')
      setInvites(await fetchAdminInvites())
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

  return (
    <div className="space-y-4" data-testid="admin-accounts-panel">
      {/* Sub-navigation bar */}
      <LayoutGroup id="admin-accounts-subtabs">
        <div className="max-w-full overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <div
            role="tablist"
            aria-label={t('admin:accountsTabs.aria')}
            className="inline-flex w-full min-w-fit flex-nowrap items-center rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-0.5 sm:w-fit"
          >
            {ADMIN_ACCOUNTS_SUB_TABS.map((tabId) => {
              const active = activeSubTab === tabId
              return (
                <button
                  key={tabId}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`admin-accounts-subtab-${tabId}`}
                  onClick={() => setSubTab(tabId)}
                  className={`relative min-h-9 flex-1 shrink-0 whitespace-nowrap px-1.5 py-1 text-[11px] transition-colors sm:flex-none sm:px-3.5 sm:text-xs ${
                    active
                      ? 'font-semibold text-[var(--accent)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {active ? (
                    <motion.span
                      layoutId="admin-accounts-subtab-pill"
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/65 bg-[var(--bg-elevated)]"
                      transition={motionSpring(motionOn, MOTION_SPRINGS.snappy)}
                    />
                  ) : null}
                  <span className="relative z-10">{t(`admin:accountsTabs.${tabId}`)}</span>
                </button>
              )
            })}
          </div>
        </div>
      </LayoutGroup>

      {error ? (
        <p className="rounded-[2px] border border-[var(--danger)]/35 bg-[#F4E6E3] px-3 py-2 text-xs text-[var(--danger)]">
          {error}
        </p>
      ) : null}

      <div className="relative overflow-x-clip">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.div
            key={activeSubTab}
            role="tabpanel"
            initial={motionOn ? { opacity: 0, y: 5 } : false}
            animate={{ opacity: 1, y: 0 }}
            exit={
              motionOn
                ? {
                    opacity: 0,
                    y: -3,
                    pointerEvents: 'none',
                    transition: motionExitTransition(motionOn, 0.12),
                  }
                : { opacity: 0, pointerEvents: 'none' }
            }
            transition={motionTransition(motionOn, 0.17)}
            className="space-y-4"
          >
            {activeSubTab === 'users' ? (
              <section className="grimoire-card relative space-y-3 p-4 sm:p-5">
                <TarotCornerBrackets className="z-10" />
                <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="heading-card">
                    {t('admin:accounts.usersTitle', { total: usersTotal })}
                  </h2>
                  <button
                    type="button"
                    onClick={() => void loadAll()}
                    className="btn-secondary min-h-8 px-3 text-xs"
                  >
                    {t('admin:accounts.usersRefresh')}
                  </button>
                </div>

                <div className="relative z-10 flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={userQuery}
                    onChange={(e) => setUserQuery(e.target.value)}
                    placeholder={t('admin:accounts.usersSearchPlaceholder')}
                    className="min-w-0 basis-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-3 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)] sm:min-w-[200px] sm:basis-auto sm:flex-1"
                  />
                  <select
                    data-testid="admin-users-group-filter"
                    value={userGroupFilter}
                    onChange={(e) => setUserGroupFilter(e.target.value)}
                    className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
                  >
                    <option value="">{t('admin:accounts.usersAllGroups')}</option>
                    {groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={userStatusFilter}
                    onChange={(e) =>
                      setUserStatusFilter(e.target.value as '' | UserAccountStatus)
                    }
                    className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
                  >
                    <option value="">{t('admin:accounts.usersAllStatus')}</option>
                    <option value="active">{t('admin:accounts.usersActive')}</option>
                    <option value="suspended">{t('admin:accounts.usersSuspended')}</option>
                  </select>
                </div>

                {tempPwdBanner ? (
                  <div className="relative z-10 rounded-[2px] border border-[var(--brass)] bg-[#F7F0DE] p-3 text-xs">
                    <p className="text-[var(--ink)]">
                      {t('admin:accounts.usersTempPwdTitle', { handle: tempPwdBanner.handle })}
                    </p>
                    <p className="mt-1 font-mono text-sm font-semibold text-[var(--accent)]">
                      {tempPwdBanner.password}
                    </p>
                  </div>
                ) : null}

                {users.length === 0 ? (
                  <p className="relative z-10 py-6 text-center text-xs text-[var(--ink-muted)]">
                    {t('admin:accounts.usersEmpty')}
                  </p>
                ) : (
                  <div className="relative z-10 space-y-2">
                    {users.map((u) => (
                      <UserRowCard
                        key={`${u.id}-${u.updatedAt}-${u.groupId}`}
                        user={u}
                        groups={groups}
                        onChangeGroup={async (userId, groupId) => {
                          try {
                            const updated = await updateAdminUser(userId, { groupId })
                            setUsers((prev) => prev.map((x) => (x.id === userId ? updated : x)))
                            setGroups(await fetchAdminGroups())
                          } catch (err) {
                            handleErr(err)
                          }
                        }}
                        onToggleStatus={async (target) => {
                          try {
                            const nextStatus =
                              target.status === 'active' ? 'suspended' : 'active'
                            const updated = await updateAdminUser(target.id, { status: nextStatus })
                            setUsers((prev) =>
                              prev.map((x) => (x.id === target.id ? updated : x)),
                            )
                          } catch (err) {
                            handleErr(err)
                          }
                        }}
                        onToggleStatsExcluded={async (target) => {
                          try {
                            const updated = await updateAdminUser(target.id, {
                              statsExcluded: !target.statsExcluded,
                            })
                            setUsers((prev) =>
                              prev.map((x) => (x.id === target.id ? updated : x)),
                            )
                          } catch (err) {
                            handleErr(err)
                          }
                        }}
                        onResetPwd={async (target) => {
                          try {
                            const res = await resetAdminUserPassword(target.id)
                            setUsers((prev) =>
                              prev.map((x) => (x.id === target.id ? res.user : x)),
                            )
                            setTempPwdBanner({
                              handle: target.handle,
                              password: res.tempPassword,
                            })
                          } catch (err) {
                            handleErr(err)
                          }
                        }}
                      />
                    ))}
                  </div>
                )}
              </section>
            ) : activeSubTab === 'groups' ? (
              <section
                className="grimoire-card relative space-y-3 p-4 sm:p-5"
                data-testid="admin-groups-section"
              >
                <TarotCornerBrackets className="z-10" />
                <div className="relative z-10 flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="heading-card">{t('admin:accounts.groupsTitle')}</h2>
                    <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                      {t('admin:accounts.groupsHint')}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {groupSavedHint ? (
                      <span className="text-xs text-[#166534]">
                        {t('admin:accounts.groupSavedHint')}
                      </span>
                    ) : null}
                    <button
                      type="button"
                      data-testid="admin-group-create-toggle"
                      onClick={() => {
                        setEditingGroupId(null)
                        setCreatingGroup((prev) => !prev)
                      }}
                      className="btn-secondary px-3 py-1 text-xs"
                    >
                      {creatingGroup
                        ? t('admin:accounts.groupCancelBtn')
                        : t('admin:accounts.groupCreateBtn')}
                    </button>
                  </div>
                </div>

                {creatingGroup ? (
                  <div className="relative z-10">
                    <GroupEditorForm
                      testIdPrefix="admin-group-new"
                      onSubmit={handleCreateGroup}
                      onCancel={() => setCreatingGroup(false)}
                    />
                  </div>
                ) : null}

                <div className="relative z-10 space-y-2">
                  {groups.map((grp) => {
                    const isEditing = editingGroupId === grp.id
                    return (
                      <div
                        key={grp.id}
                        data-testid={`admin-group-row-${grp.id}`}
                        className="space-y-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/70 p-3"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-manuscript text-sm font-semibold text-[var(--ink)]">
                                {grp.name}
                              </span>
                              {grp.showBadge ? (
                                <UserGroupBadge
                                  badge={{ label: grp.name, tone: grp.badgeTone }}
                                />
                              ) : null}
                              {grp.isDefault ? (
                                <span
                                  data-testid={`admin-group-default-tag-${grp.id}`}
                                  className="rounded-[2px] border border-[var(--brass)]/50 bg-[#F7F0DE] px-1.5 py-0.5 text-[10px] font-medium text-[#7A5C22]"
                                >
                                  {t('admin:accounts.groupDefaultTag')}
                                </span>
                              ) : null}
                              {(grp.experimentalFeatures ?? []).map((featKey) => (
                                <span
                                  key={featKey}
                                  data-testid={`group-exp-badge-${featKey}`}
                                  className="rounded-[2px] border border-[var(--crystal)]/45 bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--crystal)]"
                                >
                                  {t(`admin:accounts.experimentalFeatures.${featKey}.badge`)}
                                </span>
                              ))}
                              <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                                {t('admin:accounts.groupMemberCount', { count: grp.memberCount })}
                              </span>
                            </div>
                            {grp.description ? (
                              <p className="text-[11px] text-[var(--ink-muted)]">{grp.description}</p>
                            ) : null}
                            <p className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                              {t('admin:accounts.groupPolicySummary', {
                                matches: grp.quotaMatches,
                                scripts: grp.quotaScripts,
                                media: formatByteSize(grp.quotaMediaBytes),
                                shares: grp.quotaShares,
                                profile: grp.allowPublicProfile
                                  ? t('admin:accounts.groupPublicAllowed')
                                  : t('admin:accounts.groupPublicBlocked'),
                              })}
                            </p>
                          </div>

                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              data-testid={`admin-group-edit-${grp.id}`}
                              onClick={() => {
                                setCreatingGroup(false)
                                setEditingGroupId(isEditing ? null : grp.id)
                              }}
                              className="btn-secondary px-2.5 py-1 text-[11px]"
                            >
                              {isEditing
                                ? t('admin:accounts.groupCancelBtn')
                                : t('admin:accounts.groupEditBtn')}
                            </button>
                            {!grp.isDefault ? (
                              <>
                                <button
                                  type="button"
                                  data-testid={`admin-group-set-default-${grp.id}`}
                                  onClick={() => void handleSetDefaultGroup(grp.id)}
                                  className="btn-secondary px-2.5 py-1 text-[11px]"
                                >
                                  {t('admin:accounts.groupSetDefaultBtn')}
                                </button>
                                <button
                                  type="button"
                                  data-testid={`admin-group-delete-${grp.id}`}
                                  onClick={() => setPendingDeleteGroup(grp)}
                                  className="btn-ghost px-2 py-1 text-[11px] text-[var(--accent)]"
                                >
                                  {t('admin:accounts.groupDeleteBtn')}
                                </button>
                              </>
                            ) : null}
                          </div>
                        </div>

                        {isEditing ? (
                          <GroupEditorForm
                            initial={grp}
                            lockDefault={grp.isDefault}
                            testIdPrefix={`admin-group-edit-${grp.id}`}
                            onSubmit={(payload) => handleUpdateGroup(grp.id, payload)}
                            onCancel={() => setEditingGroupId(null)}
                          />
                        ) : null}
                      </div>
                    )
                  })}
                </div>
              </section>
            ) : activeSubTab === 'invites' ? (
              <div className="space-y-4">
                {/* Registration mode */}
                <section className="grimoire-card relative p-4 sm:p-5">
                  <TarotCornerBrackets className="z-10" />
                  <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="heading-card">{t('admin:accounts.regModeTitle')}</h2>
                      <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                        {t('admin:accounts.regModeHint')}
                      </p>
                    </div>
                    {regSaved ? (
                      <span className="text-xs text-[#166534]">
                        {t('admin:accounts.regModeSaved')}
                      </span>
                    ) : null}
                  </div>
                  <div className="relative z-10 mt-3 flex flex-wrap gap-2">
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
                <section className="grimoire-card relative space-y-3 p-4 sm:p-5">
                  <TarotCornerBrackets className="z-10" />
                  <h2 className="heading-card relative z-10">
                    {t('admin:accounts.invitesTitle')}
                  </h2>
                  <div className="relative z-10 grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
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
                      {t('admin:accounts.inviteGroup')}
                      <select
                        data-testid="admin-invite-group"
                        value={inviteGroupId}
                        onChange={(e) => setInviteGroupId(e.target.value)}
                        className="mt-0.5 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
                      >
                        <option value="">{t('admin:accounts.inviteDefaultGroupOption')}</option>
                        {groups.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name}
                          </option>
                        ))}
                      </select>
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
                      className="relative z-10 rounded-[2px] border border-[var(--brass)] bg-[#F7F0DE] p-3 text-xs"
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
                    <p className="relative z-10 py-4 text-center text-xs text-[var(--ink-muted)]">
                      {t('admin:accounts.inviteEmpty')}
                    </p>
                  ) : (
                    <div className="relative z-10 space-y-1.5">
                      {invites.map((inv) => {
                        const expired = Boolean(
                          inv.expiresAt && inv.expiresAt <= new Date().toISOString(),
                        )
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
                              {inv.groupName ? (
                                <span className="rounded-[2px] border border-[var(--crystal)]/35 bg-[#E8EEF2] px-1.5 py-0.5 text-[10px] font-medium text-[var(--crystal)]">
                                  {inv.groupName}
                                </span>
                              ) : null}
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
              </div>
            ) : (
              <AdminShareModerationSection onUnauthorized={onUnauthorized} />
            )}
          </motion.div>
        </AnimatePresence>
      </div>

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

      <GrimoireConfirmDialog
        dialogKey="delete-group-confirm"
        open={pendingDeleteGroup !== null}
        title={t('admin:accounts.groupDeleteTitle')}
        description={t('admin:accounts.groupDeleteDesc', {
          name: pendingDeleteGroup?.name ?? '',
          count: pendingDeleteGroup?.memberCount ?? 0,
        })}
        confirmLabel={t('admin:accounts.groupDeleteBtn')}
        tone="danger"
        onCancel={() => setPendingDeleteGroup(null)}
        onConfirm={() => void handleConfirmDeleteGroup()}
      />
    </div>
  )
}
