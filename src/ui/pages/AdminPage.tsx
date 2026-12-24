import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import {
  EMPTY_TIPTAP_DOC,
  resolveAnnouncementLifecycle,
  type AnnouncementInputPayload,
  type AnnouncementItem,
  type AnnouncementKind,
  type AnnouncementLifecycle,
  type AnnouncementStatus,
  type TiptapDoc,
} from '@/lib/announcementContent'
import { useLocale } from '../hooks/useLocale'
import { AnnouncementEditor } from '../components/announcements/AnnouncementEditor'
import { TiptapJsonView } from '../components/announcements/TiptapJsonView'
import { TarotCornerBrackets } from '../components/GrimoireOrnaments'
import { GrimoireSkeleton } from '../components/GrimoireSkeleton'
import { GrimoireConfirmDialog } from '../components/motion/GrimoireConfirmDialog'
import { AdminFeedbackPanel } from '../components/feedback/AdminFeedbackPanel'
import { AdminOverviewAndModerationPanel } from '../components/admin/AdminOverviewAndModerationPanel'
import { AdminMaintenancePanel } from '../components/admin/AdminMaintenancePanel'
import { AdminUsersAndBackupPanel } from '../components/admin/AdminUsersAndBackupPanel'
import { useMotionEnabled } from '../hooks/useMotionLevel'
import {
  MOTION_DURATION,
  MOTION_SPRINGS,
  motionExitTransition,
  motionSpring,
  motionTransition,
} from '../lib/motionPrefs'
import { fetchAdminFeedback } from '../lib/feedbackApi'
import {
  adminLogin,
  adminLogout,
  AnnouncementApiError,
  createAdminAnnouncement,
  deleteAdminAnnouncement,
  fetchAdminAnnouncements,
  fetchAdminSession,
  updateAdminAnnouncement,
  type AdminSessionResponse,
} from '../lib/announcementApi'

function isoToLocalDatetimeInput(iso: string | null): string {
  if (!iso) return ''
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return ''
  const d = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function localDatetimeInputToIso(value: string): string | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  const ms = Date.parse(trimmed)
  if (!Number.isFinite(ms)) return null
  return new Date(ms).toISOString()
}

function formatShortTime(
  iso: string | null,
  locale: string,
  unlimitedLabel: string,
  invalidLabel: string,
): string {
  if (!iso) return unlimitedLabel
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return invalidLabel
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms))
}

function getLifecycleClass(lifecycle: AnnouncementLifecycle): string {
  if (lifecycle === 'active') {
    return 'border-[#166534]/30 bg-[#EAF4ED] text-[#166534]'
  }
  if (lifecycle === 'scheduled') {
    return 'border-[var(--crystal)]/35 bg-[#E6EDF2] text-[var(--crystal)]'
  }
  if (lifecycle === 'expired') {
    return 'border-[var(--accent)]/30 bg-[#F4E6E3] text-[var(--accent)]'
  }
  return 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink-muted)]'
}

interface EditorDraft {
  id: string | null
  title: string
  kind: AnnouncementKind
  version: string
  status: AnnouncementStatus
  showBanner: boolean
  pinned: boolean
  startsAtInput: string
  endsAtInput: string
  body: TiptapDoc
  instanceKey: string
}

function createEmptyDraft(): EditorDraft {
  return {
    id: null,
    title: '',
    kind: 'changelog',
    version: '',
    status: 'published',
    showBanner: false,
    pinned: false,
    startsAtInput: '',
    endsAtInput: '',
    body: EMPTY_TIPTAP_DOC,
    instanceKey: `new-${Date.now()}`,
  }
}

function draftFromAnnouncement(item: AnnouncementItem): EditorDraft {
  return {
    id: item.id,
    title: item.title,
    kind: item.kind,
    version: item.version ?? '',
    status: item.status,
    showBanner: item.showBanner,
    pinned: item.pinned,
    startsAtInput: isoToLocalDatetimeInput(item.startsAt),
    endsAtInput: isoToLocalDatetimeInput(item.endsAt),
    body: item.body,
    instanceKey: `${item.id}-${item.updatedAt}`,
  }
}

type AdminFilter = 'all' | AnnouncementLifecycle

/** Lazy-loaded announcement management console at `/admin`. */
export function AdminPage() {
  const { locale, t } = useLocale()
  const motionOn = useMotionEnabled()
  const [session, setSession] = useState<AdminSessionResponse | null>(null)
  const [sessionLoading, setSessionLoading] = useState(true)
  const [activeTab, setActiveTab] = useState<'overview' | 'announcements' | 'feedback' | 'accounts'>(
    'overview',
  )
  const [pendingFeedbackCount, setPendingFeedbackCount] = useState(0)

  const [password, setPassword] = useState('')
  const [loginBusy, setLoginBusy] = useState(false)
  const [loginError, setLoginError] = useState<string | null>(null)

  const [items, setItems] = useState<AnnouncementItem[]>([])
  const [listLoading, setListLoading] = useState(false)
  const [listError, setListError] = useState<string | null>(null)
  const [filter, setFilter] = useState<AdminFilter>('all')

  const [draft, setDraft] = useState<EditorDraft | null>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [pendingDeleteItem, setPendingDeleteItem] =
    useState<AnnouncementItem | null>(null)
  const [deletingItem, setDeletingItem] = useState(false)

  const loadAdminData = useCallback(async () => {
    setListLoading(true)
    setListError(null)
    try {
      const [list, fbRes] = await Promise.all([
        fetchAdminAnnouncements(),
        fetchAdminFeedback().catch(() => null),
      ])
      setItems(list)
      if (fbRes) setPendingFeedbackCount(fbRes.counts.new)
    } catch (err) {
      if (err instanceof AnnouncementApiError && err.status === 401) {
        setSession((prev) => (prev ? { ...prev, authenticated: false } : prev))
        return
      }
      setListError(err instanceof Error ? err.message : t('admin:errLoad'))
    } finally {
      setListLoading(false)
    }
  }, [t])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const s = await fetchAdminSession()
      if (cancelled) return
      setSession(s)
      setSessionLoading(false)
      if (s.available && s.authenticated) {
        void loadAdminData()
      }
    })()
    return () => {
      cancelled = true
    }
  }, [loadAdminData])

  const filteredItems = useMemo(() => {
    if (filter === 'all') return items
    return items.filter(
      (item) => resolveAnnouncementLifecycle(item) === filter,
    )
  }, [items, filter])

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault()
    if (!password) {
      setLoginError(t('admin:loginMissingPwd'))
      return
    }
    setLoginBusy(true)
    setLoginError(null)
    try {
      await adminLogin(password)
      setPassword('')
      setSession({ available: true, configured: true, authenticated: true })
      await loadAdminData()
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : t('admin:loginFailed'))
    } finally {
      setLoginBusy(false)
    }
  }

  async function handleLogout() {
    try {
      await adminLogout()
    } catch {
      // Clear local UI state regardless
    }
    setDraft(null)
    setItems([])
    setPendingFeedbackCount(0)
    setSession((prev) => (prev ? { ...prev, authenticated: false } : prev))
  }

  async function handleSaveDraft(e: React.FormEvent) {
    e.preventDefault()
    if (!draft) return
    const cleanTitle = draft.title.trim()
    if (!cleanTitle) {
      setFormError(t('admin:errMissingTitle'))
      return
    }
    const startsAt = localDatetimeInputToIso(draft.startsAtInput)
    const endsAt = localDatetimeInputToIso(draft.endsAtInput)
    if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) {
      setFormError(t('admin:errEndBeforeStart'))
      return
    }

    const payload: AnnouncementInputPayload = {
      title: cleanTitle,
      body: draft.body,
      kind: draft.kind,
      version: draft.version.trim() || null,
      showBanner: draft.showBanner,
      pinned: draft.pinned,
      status: draft.status,
      startsAt,
      endsAt,
    }

    setSaving(true)
    setFormError(null)
    try {
      if (draft.id) {
        await updateAdminAnnouncement(draft.id, payload)
      } else {
        await createAdminAnnouncement(payload)
      }
      setDraft(null)
      await loadAdminData()
      window.dispatchEvent(new Event('botc:announcements-changed'))
    } catch (err) {
      if (err instanceof AnnouncementApiError && err.status === 401) {
        setSession((prev) => (prev ? { ...prev, authenticated: false } : prev))
        setDraft(null)
        return
      }
      setFormError(err instanceof Error ? err.message : t('admin:errSave'))
    } finally {
      setSaving(false)
    }
  }

  async function confirmDeleteItem() {
    if (!pendingDeleteItem || deletingItem) return
    const target = pendingDeleteItem
    setDeletingItem(true)
    try {
      await deleteAdminAnnouncement(target.id)
      setPendingDeleteItem(null)
      await loadAdminData()
      window.dispatchEvent(new Event('botc:announcements-changed'))
    } catch (err) {
      setPendingDeleteItem(null)
      if (err instanceof AnnouncementApiError && err.status === 401) {
        setSession((prev) => (prev ? { ...prev, authenticated: false } : prev))
        return
      }
      setListError(err instanceof Error ? err.message : t('admin:errDelete'))
    } finally {
      setDeletingItem(false)
    }
  }

  const handleUnauthorized = useCallback(() => {
    setSession((prev) => (prev ? { ...prev, authenticated: false } : prev))
    setDraft(null)
  }, [])

  const handleFeedbackCountsChange = useCallback((counts: { new: number }) => {
    setPendingFeedbackCount(counts.new)
  }, [])

  if (sessionLoading) {
    return (
      <GrimoireSkeleton variant="panel" label={t('admin:checkingSession')} />
    )
  }

  if (!session?.available) {
    return (
      <div className="mx-auto my-8 w-full max-w-lg">
        <div
          data-testid="admin-unavailable"
          className="grimoire-card relative p-6 text-center"
        >
          <TarotCornerBrackets className="z-10" />
          <h2 className="heading-section">{t('admin:unavailableTitle')}</h2>
          <p className="mt-2 text-sm text-[var(--ink-muted)]">
            {t('admin:unavailableDesc')}
          </p>
          <div className="mt-5">
            <Link to="/" className="btn-secondary px-4 py-2 text-xs">
              {t('common:nav.backToList')}
            </Link>
          </div>
        </div>
      </div>
    )
  }

  if (!session.configured) {
    return (
      <div className="mx-auto my-8 w-full max-w-lg">
        <div className="grimoire-card relative p-6">
          <TarotCornerBrackets className="z-10" />
          <h2 className="heading-section">{t('admin:notConfiguredTitle')}</h2>
          <p className="mt-2 text-sm text-[var(--ink-muted)]">
            {t('admin:notConfiguredDescPre')}{' '}
            <code className="rounded bg-[var(--bg-panel)] px-1.5 py-0.5 text-xs">
              ADMIN_PASSWORD_HASH
            </code>{' '}
            {t('admin:notConfiguredDescPost')}
          </p>
          <pre className="mt-3 overflow-x-auto rounded border border-[var(--line)] bg-[var(--bg-panel)] p-3 text-xs text-[var(--ink)]">
            node scripts/hashAdminPassword.mjs
          </pre>
        </div>
      </div>
    )
  }

  if (!session.authenticated) {
    return (
      <div className="mx-auto my-10 w-full max-w-md">
        <div className="grimoire-card relative overflow-hidden py-6 pr-6 pl-7">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 w-[3px] bg-[var(--accent)]"
          />
          <TarotCornerBrackets className="z-10" />
          <p className="font-manuscript text-xs tracking-[0.08em] text-[var(--brass)]">
            {t('admin:loginEyebrow')}
          </p>
          <h2 className="heading-section mt-1">{t('admin:loginTitle')}</h2>
          <p className="mt-1 text-xs text-[var(--ink-muted)]">
            {t('admin:loginHint')}
          </p>

          <form onSubmit={handleLogin} className="mt-4 space-y-3">
            <div>
              <label
                htmlFor="admin-password"
                className="mb-1 block text-xs font-medium text-[var(--ink)]"
              >
                {t('admin:passwordLabel')}
              </label>
              <input
                id="admin-password"
                type="password"
                autoComplete="current-password"
                data-testid="admin-password-input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-3 py-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--brass)]"
                placeholder={t('admin:passwordPlaceholder')}
              />
            </div>

            {loginError ? (
              <p
                data-testid="admin-login-error"
                className="rounded border border-[var(--danger)]/35 bg-[#F4E6E3] px-3 py-2 text-xs text-[var(--danger)]"
              >
                {loginError}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={loginBusy}
              data-testid="admin-login-submit"
              className="btn-primary w-full px-4 py-2 text-sm"
            >
              {loginBusy ? t('admin:loginBusy') : t('admin:loginSubmit')}
            </button>
          </form>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-manuscript text-xs tracking-[0.08em] text-[var(--brass)]">
            {t('admin:eyebrow')}
          </p>
          <h2 className="heading-page mt-0.5">{t('admin:title')}</h2>
        </div>

        <div className="flex items-center gap-2">
          {activeTab === 'announcements' && !draft ? (
            <button
              type="button"
              data-testid="admin-create-btn"
              onClick={() => {
                setFormError(null)
                setDraft(createEmptyDraft())
              }}
              className="btn-primary px-3.5 py-2 text-xs"
            >
              {t('admin:createBtn')}
            </button>
          ) : null}
          <button
            type="button"
            data-testid="admin-logout-btn"
            onClick={handleLogout}
            className="btn-secondary px-3 py-2 text-xs"
          >
            {t('admin:logoutBtn')}
          </button>
        </div>
      </div>

      <LayoutGroup id="admin-section-tabs">
        <div
          role="tablist"
          aria-label={t('admin:title')}
          className="grid w-full grid-cols-4 items-center rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/90 p-0.5 sm:inline-flex sm:w-fit"
        >
          {(
            [
              ['overview', t('admin:tabs.overview'), 0],
              ['announcements', t('admin:tabs.announcements'), 0],
              ['feedback', t('admin:tabs.feedback'), pendingFeedbackCount],
              ['accounts', t('admin:tabs.accounts'), 0],
            ] as const
          ).map(([tabId, label, badgeCount]) => {
            const active = activeTab === tabId
            return (
              <button
                key={tabId}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`admin-tab-${tabId}`}
                onClick={() => setActiveTab(tabId)}
                className={`relative flex min-h-8 items-center justify-center gap-1 whitespace-nowrap px-1.5 py-1 text-[11px] transition-colors sm:px-3.5 sm:text-xs ${
                  active
                    ? 'font-semibold text-[var(--accent)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                {active ? (
                  <motion.span
                    layoutId="admin-section-tab-pill"
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/65 bg-[var(--bg-elevated)] shadow-2xs"
                    transition={motionSpring(motionOn, MOTION_SPRINGS.snappy)}
                  />
                ) : null}
                <span className="relative z-10">{label}</span>
                {badgeCount > 0 ? (
                  <span
                    data-testid="admin-feedback-pending-badge"
                    className="relative z-10 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[10px] font-semibold leading-none text-[#FBF8F0] tabular-nums"
                  >
                    {badgeCount > 99 ? '99+' : badgeCount}
                  </span>
                ) : null}
              </button>
            )
          })}
        </div>
      </LayoutGroup>

      <div className="relative overflow-x-clip">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.div
            key={activeTab}
            role="tabpanel"
            aria-labelledby={`admin-tab-${activeTab}`}
            initial={motionOn ? { opacity: 0, y: 6 } : false}
            animate={{ opacity: 1, y: 0 }}
            exit={
              motionOn
                ? {
                    opacity: 0,
                    y: -4,
                    pointerEvents: 'none',
                    transition: motionExitTransition(motionOn, 0.13),
                  }
                : { opacity: 0, pointerEvents: 'none' }
            }
            transition={motionTransition(motionOn, MOTION_DURATION.enter)}
            className="flex flex-col gap-5"
          >
            {activeTab === 'overview' ? (
        <>
          <AdminMaintenancePanel onUnauthorized={handleUnauthorized} />
          <AdminOverviewAndModerationPanel onUnauthorized={handleUnauthorized} />
        </>
      ) : activeTab === 'feedback' ? (
        <AdminFeedbackPanel
          onUnauthorized={handleUnauthorized}
          onCountsChange={handleFeedbackCountsChange}
        />
      ) : activeTab === 'accounts' ? (
        <AdminUsersAndBackupPanel onUnauthorized={handleUnauthorized} />
      ) : draft ? (
        <form
          onSubmit={handleSaveDraft}
          className="grimoire-card relative space-y-4 p-5"
        >
          <TarotCornerBrackets className="z-10" />
          <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] pb-3">
            <h3 className="heading-card">
              {draft.id ? t('admin:editHeading') : t('admin:createHeading')}
            </h3>
            <button
              type="button"
              onClick={() => setDraft(null)}
              className="btn-ghost px-2.5 py-1 text-xs"
            >
              {t('admin:backToList')}
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-[var(--ink)]">
                {t('admin:fieldTitle')}
              </label>
              <input
                type="text"
                maxLength={120}
                data-testid="admin-title-input"
                value={draft.title}
                onChange={(e) =>
                  setDraft({ ...draft, title: e.target.value })
                }
                placeholder={t('admin:fieldTitlePlaceholder')}
                className="w-full rounded border border-[var(--line)] bg-[var(--bg-panel)] px-3 py-1.5 text-sm text-[var(--ink)] outline-none focus:border-[var(--brass)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ink)]">
                {t('admin:fieldKind')}
              </label>
              <select
                data-testid="admin-kind-select"
                value={draft.kind}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    kind: e.target.value as AnnouncementKind,
                  })
                }
                className="w-full rounded border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-sm text-[var(--ink)] outline-none focus:border-[var(--brass)]"
              >
                <option value="changelog">{t('common:announcement.kind.changelog')}</option>
                <option value="maintenance">{t('common:announcement.kind.maintenance')}</option>
                <option value="notice">{t('common:announcement.kind.notice')}</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ink)]">
                {t('admin:fieldVersion')}
              </label>
              <input
                type="text"
                maxLength={32}
                data-testid="admin-version-input"
                value={draft.version}
                onChange={(e) =>
                  setDraft({ ...draft, version: e.target.value })
                }
                placeholder={t('admin:fieldVersionPlaceholder')}
                className="w-full rounded border border-[var(--line)] bg-[var(--bg-panel)] px-3 py-1.5 text-sm text-[var(--ink)] outline-none focus:border-[var(--brass)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ink)]">
                {t('admin:fieldStatus')}
              </label>
              <select
                data-testid="admin-status-select"
                value={draft.status}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    status: e.target.value as AnnouncementStatus,
                  })
                }
                className="w-full rounded border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-sm text-[var(--ink)] outline-none focus:border-[var(--brass)]"
              >
                <option value="published">{t('admin:statusPublished')}</option>
                <option value="draft">{t('admin:statusDraft')}</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ink)]">
                {t('admin:fieldStarts')}
              </label>
              <input
                type="datetime-local"
                data-testid="admin-starts-input"
                value={draft.startsAtInput}
                onChange={(e) =>
                  setDraft({ ...draft, startsAtInput: e.target.value })
                }
                className="w-full rounded border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ink)]">
                {t('admin:fieldEnds')}
              </label>
              <input
                type="datetime-local"
                data-testid="admin-ends-input"
                value={draft.endsAtInput}
                onChange={(e) =>
                  setDraft({ ...draft, endsAtInput: e.target.value })
                }
                className="w-full rounded border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
              />
            </div>

            <div className="flex flex-col justify-end gap-1.5 pb-1">
              <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--ink)]">
                <input
                  type="checkbox"
                  data-testid="admin-banner-checkbox"
                  checked={draft.showBanner}
                  onChange={(e) =>
                    setDraft({ ...draft, showBanner: e.target.checked })
                  }
                />
                {t('admin:showBanner')}
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--ink)]">
                <input
                  type="checkbox"
                  data-testid="admin-pinned-checkbox"
                  checked={draft.pinned}
                  onChange={(e) =>
                    setDraft({ ...draft, pinned: e.target.checked })
                  }
                />
                {t('admin:pinned')}
              </label>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--ink)]">
              {t('admin:fieldBody')}
            </label>
            <AnnouncementEditor
              key={draft.instanceKey}
              value={draft.body}
              onChange={(nextDoc) =>
                setDraft((prev) => (prev ? { ...prev, body: nextDoc } : prev))
              }
            />
          </div>

          {formError ? (
            <p className="rounded border border-[var(--danger)]/35 bg-[#F4E6E3] px-3 py-2 text-xs text-[var(--danger)]">
              {formError}
            </p>
          ) : null}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setDraft(null)}
              className="btn-secondary px-4 py-2 text-xs"
            >
              {t('common:actions.cancel')}
            </button>
            <button
              type="submit"
              disabled={saving}
              data-testid="admin-save-btn"
              className="btn-primary px-5 py-2 text-xs"
            >
              {saving ? t('admin:saving') : t('admin:saveBtn')}
            </button>
          </div>
        </form>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['all', t('admin:filterAll')],
                ['active', t('admin:lifecycle.active')],
                ['draft', t('admin:lifecycle.draft')],
                ['scheduled', t('admin:lifecycle.scheduled')],
                ['expired', t('admin:lifecycle.expired')],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`rounded-[2px] px-3 py-1.5 text-xs font-medium transition-colors ${
                  filter === key
                    ? 'border border-[var(--brass)] bg-[var(--bg-elevated)] text-[var(--accent)] shadow-2xs'
                    : 'border border-[var(--line)]/60 bg-[var(--bg-panel)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {listError ? (
            <p className="rounded border border-[var(--danger)]/35 bg-[#F4E6E3] px-3 py-2 text-xs text-[var(--danger)]">
              {listError}
            </p>
          ) : null}

          {listLoading ? (
            <GrimoireSkeleton variant="panel" label={t('admin:listLoading')} />
          ) : filteredItems.length === 0 ? (
            <div className="grimoire-card px-6 py-10 text-center text-sm text-[var(--ink-muted)]">
              {t('admin:listEmpty')}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredItems.map((item) => {
                const lifecycle = resolveAnnouncementLifecycle(item)
                return (
                  <article
                    key={item.id}
                    data-testid={`admin-item-${item.id}`}
                    className="grimoire-card p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[11px] font-medium ${getLifecycleClass(lifecycle)}`}
                          >
                            {t(`admin:lifecycle.${lifecycle}`)}
                          </span>
                          <span className="rounded border border-[var(--line)] bg-[var(--bg-panel)] px-1.5 py-0.5 text-[11px] text-[var(--ink)]">
                            {t(`common:announcement.kind.${item.kind}`)}
                          </span>
                          {item.version ? (
                            <span className="rounded border border-[var(--line)] bg-[var(--bg-panel)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--ink)]">
                              {item.version}
                            </span>
                          ) : null}
                          {item.showBanner ? (
                            <span className="rounded border border-[var(--crystal)]/35 bg-[#E6EDF2] px-1.5 py-0.5 text-[11px] text-[var(--crystal)]">
                              {t('admin:badgeBanner')}
                            </span>
                          ) : null}
                          {item.pinned ? (
                            <span className="rounded border border-[var(--brass)]/40 bg-[#F4ECE0] px-1.5 py-0.5 text-[11px] text-[var(--brass)]">
                              {t('admin:badgePinned')}
                            </span>
                          ) : null}
                        </div>

                        <h3 className="font-manuscript mt-2 text-base font-semibold text-[var(--ink)]">
                          {item.title}
                        </h3>
                        <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                          {t('admin:windowInfo', {
                            starts: formatShortTime(
                              item.startsAt,
                              locale,
                              t('admin:unlimited'),
                              t('admin:invalidTime'),
                            ),
                            ends: formatShortTime(
                              item.endsAt,
                              locale,
                              t('admin:unlimited'),
                              t('admin:invalidTime'),
                            ),
                            updated: formatShortTime(
                              item.updatedAt,
                              locale,
                              t('admin:unlimited'),
                              t('admin:invalidTime'),
                            ),
                          })}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setFormError(null)
                            setDraft(draftFromAnnouncement(item))
                          }}
                          className="btn-secondary px-2.5 py-1 text-xs"
                        >
                          {t('common:actions.edit')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDeleteItem(item)}
                          className="btn-ghost-danger px-2.5 py-1 text-xs"
                        >
                          {t('common:actions.delete')}
                        </button>
                      </div>
                    </div>

                    <div className="mt-3 border-t border-[var(--line)]/60 pt-3">
                      <TiptapJsonView doc={item.body} />
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </>
      )}
          </motion.div>
        </AnimatePresence>
      </div>

      <GrimoireConfirmDialog
        open={pendingDeleteItem !== null}
        dialogKey="delete-announcement-confirm"
        title={t('admin:deleteTitle')}
        description={
          pendingDeleteItem
            ? t('admin:deleteDesc', { title: pendingDeleteItem.title })
            : ''
        }
        confirmLabel={deletingItem ? t('admin:deleting') : t('admin:deleteTitle')}
        cancelLabel={t('common:actions.cancel')}
        busy={deletingItem}
        testId="delete-announcement-confirm-dialog"
        onCancel={() => setPendingDeleteItem(null)}
        onConfirm={() => void confirmDeleteItem()}
      />
    </div>
  )
}

export default AdminPage
