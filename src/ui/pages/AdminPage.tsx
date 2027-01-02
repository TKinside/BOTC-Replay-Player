import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import type { MaintenanceMode } from '@/lib/accountContent'
import { useLocale } from '../hooks/useLocale'
import { resolveAdminSectionFromPath } from '../lib/adminNav'
import {
  adminLogin,
  adminLogout,
  fetchAdminSession,
  type AdminSessionResponse,
} from '../lib/announcementApi'
import { fetchAdminMaintenance, fetchAdminOverview } from '../lib/authApi'
import { fetchAdminFeedback } from '../lib/feedbackApi'
import { TarotCornerBrackets } from '../components/GrimoireOrnaments'
import { GrimoireSkeleton } from '../components/GrimoireSkeleton'
import {
  AdminConsoleShell,
  AdminStandaloneGate,
} from '../components/admin/AdminShell'
import { AdminOverviewSection } from '../components/admin/AdminOverviewSection'
import { AdminMaintenancePanel } from '../components/admin/AdminMaintenancePanel'
import { AdminBackupsSection } from '../components/admin/AdminBackupsSection'
import { AdminMobileAppSection } from '../components/admin/AdminMobileAppSection'
import { AdminAnnouncementsSection } from '../components/admin/AdminAnnouncementsSection'
import { AdminFeedbackPanel } from '../components/feedback/AdminFeedbackPanel'
import { AdminAccountsAndModerationSection } from '../components/admin/AdminAccountsAndModerationSection'
import { AdminCommentsModerationSection } from '../components/admin/AdminCommentsModerationSection'
import { AdminMakerSection } from '../components/admin/AdminMakerSection'

/** Standalone `司书控制台` admin console mounted at `/admin/*`. */
export function AdminPage() {
  const { t } = useLocale()
  const location = useLocation()
  const activeSection = resolveAdminSectionFromPath(location.pathname)

  const [session, setSession] = useState<AdminSessionResponse | null>(null)
  const [sessionLoading, setSessionLoading] = useState(true)

  const [password, setPassword] = useState('')
  const [loginBusy, setLoginBusy] = useState(false)
  const [loginError, setLoginError] = useState<string | null>(null)

  const [pendingFeedbackCount, setPendingFeedbackCount] = useState(0)
  const [alertCount, setAlertCount] = useState(0)
  const [maintenanceEnabled, setMaintenanceEnabled] = useState(false)
  const [maintenanceMode, setMaintenanceMode] = useState<MaintenanceMode>('off')

  const createNoticeHandlerRef = useRef<(() => void) | null>(null)
  const [noticeDraftOpen, setNoticeDraftOpen] = useState(false)

  const handleRegisterCreateNotice = useCallback((openCreate: () => void) => {
    createNoticeHandlerRef.current = openCreate
  }, [])

  const loadTelemetry = useCallback(async () => {
    const [fbRes, ovRes, maintRes] = await Promise.all([
      fetchAdminFeedback().catch(() => null),
      fetchAdminOverview().catch(() => null),
      fetchAdminMaintenance().catch(() => null),
    ])
    if (fbRes) setPendingFeedbackCount(fbRes.counts.new)
    if (ovRes) {
      setAlertCount(ovRes.alerts.length)
      if (ovRes.runtime) {
        setMaintenanceEnabled(ovRes.runtime.maintenanceEnabled)
        setMaintenanceMode(
          ovRes.runtime.maintenanceMode ??
            (ovRes.runtime.maintenanceEnabled ? 'cloud' : 'off'),
        )
      }
    }
    if (maintRes) {
      const m = maintRes.maintenance
      const mode: MaintenanceMode =
        m.mode === 'full' || m.mode === 'cloud' || m.mode === 'off'
          ? m.mode
          : m.enabled
            ? 'cloud'
            : 'off'
      setMaintenanceEnabled(mode !== 'off')
      setMaintenanceMode(mode)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const s = await fetchAdminSession()
      if (cancelled) return
      setSession(s)
      setSessionLoading(false)
      if (s.available && s.authenticated) {
        void loadTelemetry()
      }
    })()
    return () => {
      cancelled = true
    }
  }, [loadTelemetry])

  const handleUnauthorized = useCallback(() => {
    setSession((prev) => (prev ? { ...prev, authenticated: false } : prev))
    setNoticeDraftOpen(false)
  }, [])

  const handleTelemetryUpdate = useCallback(
    (telemetry: {
      alertCount: number
      maintenanceEnabled?: boolean
      maintenanceMode?: MaintenanceMode
    }) => {
      setAlertCount(telemetry.alertCount)
      if (typeof telemetry.maintenanceEnabled === 'boolean') {
        setMaintenanceEnabled(telemetry.maintenanceEnabled)
        if (telemetry.maintenanceMode) {
          setMaintenanceMode(telemetry.maintenanceMode)
        } else {
          setMaintenanceMode(telemetry.maintenanceEnabled ? 'cloud' : 'off')
        }
      }
    },
    [],
  )

  const handleFeedbackCountsChange = useCallback((counts: { new: number }) => {
    setPendingFeedbackCount(counts.new)
  }, [])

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
      await loadTelemetry()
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
    setPendingFeedbackCount(0)
    setAlertCount(0)
    setNoticeDraftOpen(false)
    setSession((prev) => (prev ? { ...prev, authenticated: false } : prev))
  }

  if (sessionLoading) {
    return (
      <AdminStandaloneGate>
        <GrimoireSkeleton variant="panel" label={t('admin:checkingSession')} />
      </AdminStandaloneGate>
    )
  }

  if (!session?.available) {
    return (
      <AdminStandaloneGate>
        <div
          data-testid="admin-unavailable"
          className="grimoire-card relative p-6 text-center"
        >
          <TarotCornerBrackets className="z-10" />
          <h2 className="heading-section relative z-10">{t('admin:unavailableTitle')}</h2>
          <p className="relative z-10 mt-2 text-sm text-[var(--ink-muted)]">
            {t('admin:unavailableDesc')}
          </p>
          <div className="relative z-10 mt-5">
            <Link to="/" className="btn-secondary px-4 py-2 text-xs">
              {t('common:nav.backToList')}
            </Link>
          </div>
        </div>
      </AdminStandaloneGate>
    )
  }

  if (!session.configured) {
    return (
      <AdminStandaloneGate>
        <div className="grimoire-card relative p-6">
          <TarotCornerBrackets className="z-10" />
          <h2 className="heading-section relative z-10">{t('admin:notConfiguredTitle')}</h2>
          <p className="relative z-10 mt-2 text-sm text-[var(--ink-muted)]">
            {t('admin:notConfiguredDescPre')}{' '}
            <code className="rounded-[2px] bg-[var(--bg-panel)] px-1.5 py-0.5 text-xs">
              ADMIN_PASSWORD_HASH
            </code>{' '}
            {t('admin:notConfiguredDescPost')}
          </p>
          <pre className="relative z-10 mt-3 overflow-x-auto rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-3 text-xs text-[var(--ink)]">
            node scripts/hashAdminPassword.mjs
          </pre>
        </div>
      </AdminStandaloneGate>
    )
  }

  if (!session.authenticated) {
    return (
      <AdminStandaloneGate>
        <div className="mx-auto w-full max-w-md">
          <div className="grimoire-card relative overflow-hidden py-6 pr-6 pl-7">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-0 w-[3px] bg-[var(--accent)]"
            />
            <TarotCornerBrackets className="z-10" />
            <p className="font-manuscript relative z-10 text-xs tracking-[0.08em] text-[var(--brass)]">
              {t('admin:loginEyebrow')}
            </p>
            <h2 className="heading-section relative z-10 mt-1">{t('admin:loginTitle')}</h2>
            <p className="relative z-10 mt-1 text-xs text-[var(--ink-muted)]">
              {t('admin:loginHint')}
            </p>

            <form onSubmit={handleLogin} className="relative z-10 mt-4 space-y-3">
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
                  className="rounded-[2px] border border-[var(--danger)]/35 bg-[#F4E6E3] px-3 py-2 text-xs text-[var(--danger)]"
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
      </AdminStandaloneGate>
    )
  }

  if (!activeSection) {
    return <Navigate to="/admin/overview" replace />
  }

  const headerAction =
    activeSection === 'announcements' && !noticeDraftOpen ? (
      <button
        type="button"
        data-testid="admin-create-btn"
        onClick={() => createNoticeHandlerRef.current?.()}
        className="btn-primary min-h-8 px-3 text-xs"
      >
        {t('admin:createBtn')}
      </button>
    ) : null

  return (
    <AdminConsoleShell
      activeSection={activeSection}
      alertCount={alertCount}
      pendingFeedbackCount={pendingFeedbackCount}
      maintenanceEnabled={maintenanceEnabled}
      maintenanceMode={maintenanceMode}
      headerAction={headerAction}
      onLogout={() => void handleLogout()}
    >
      {activeSection === 'overview' ? (
        <AdminOverviewSection
          onUnauthorized={handleUnauthorized}
          onTelemetryUpdate={handleTelemetryUpdate}
        />
      ) : activeSection === 'maintenance' ? (
        <AdminMaintenancePanel
          onUnauthorized={handleUnauthorized}
          onStatusChange={(enabled, mode) => {
            setMaintenanceEnabled(enabled)
            setMaintenanceMode(mode)
          }}
        />
      ) : activeSection === 'backups' ? (
        <AdminBackupsSection
          onUnauthorized={handleUnauthorized}
          onTelemetryUpdate={handleTelemetryUpdate}
        />
      ) : activeSection === 'mobile-app' ? (
        <AdminMobileAppSection onUnauthorized={handleUnauthorized} />
      ) : activeSection === 'announcements' ? (
        <AdminAnnouncementsSection
          onUnauthorized={handleUnauthorized}
          onRegisterCreate={handleRegisterCreateNotice}
          onDraftOpenChange={setNoticeDraftOpen}
        />
      ) : activeSection === 'feedback' ? (
        <AdminFeedbackPanel
          onUnauthorized={handleUnauthorized}
          onCountsChange={handleFeedbackCountsChange}
        />
      ) : activeSection === 'comments' ? (
        <AdminCommentsModerationSection onUnauthorized={handleUnauthorized} />
      ) : activeSection === 'maker' ? (
        <AdminMakerSection onUnauthorized={handleUnauthorized} />
      ) : (
        <AdminAccountsAndModerationSection onUnauthorized={handleUnauthorized} />
      )}
    </AdminConsoleShell>
  )
}

export default AdminPage
