import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import type { MaintenanceMode } from '@/lib/accountContent'
import {
  ADMIN_MOBILE_PRIMARY_SECTIONS,
  ADMIN_NAV_GROUPS,
  ADMIN_NAV_ITEMS,
  isMobileMoreSection,
  type AdminSectionId,
} from '../../lib/adminNav'
import { useLocale } from '../../hooks/useLocale'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import {
  MOTION_SPRINGS,
  motionExitTransition,
  motionSpring,
  motionTransition,
} from '../../lib/motionPrefs'

function ConsoleSealMark({ className = 'size-5' }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      className={className}
    >
      <rect x="3" y="3" width="18" height="18" rx="1.5" />
      <path d="M12 6.2 17.8 12 12 17.8 6.2 12Z" />
      <circle cx="12" cy="12" r="2.1" />
    </svg>
  )
}

function NavIcon({
  section,
  className = 'size-4 shrink-0',
}: {
  section: AdminSectionId
  className?: string
}) {
  switch (section) {
    case 'overview':
      return (
        <svg aria-hidden="true" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth={1.45} className={className}>
          <rect x="2.2" y="2.2" width="5.8" height="5.8" rx="0.8" />
          <rect x="10" y="2.2" width="5.8" height="4" rx="0.8" />
          <rect x="2.2" y="10" width="5.8" height="5.8" rx="0.8" />
          <rect x="10" y="8.2" width="5.8" height="7.6" rx="0.8" />
        </svg>
      )
    case 'maintenance':
      return (
        <svg aria-hidden="true" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth={1.45} className={className}>
          <path d="M9 2.2 14.8 4.6v4.1c0 3.3-2.4 5.9-5.8 7.1-3.4-1.2-5.8-3.8-5.8-7.1V4.6Z" />
          <path d="M9 6.3v3.3M9 12.1h.01" strokeLinecap="round" />
        </svg>
      )
    case 'backups':
      return (
        <svg aria-hidden="true" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth={1.45} className={className}>
          <ellipse cx="9" cy="4.4" rx="5.8" ry="2.2" />
          <path d="M3.2 4.4v4.6c0 1.2 2.6 2.2 5.8 2.2s5.8-1 5.8-2.2V4.4" />
          <path d="M3.2 9v4.6c0 1.2 2.6 2.2 5.8 2.2s5.8-1 5.8-2.2V9" />
        </svg>
      )
    case 'mobile-app':
      return (
        <svg aria-hidden="true" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth={1.45} className={className}>
          <rect x="4.5" y="2.2" width="9" height="13.6" rx="1.4" />
          <path d="M7.6 4.5h2.8M8.3 13.4h1.4" strokeLinecap="round" />
        </svg>
      )
    case 'announcements':
      return (
        <svg aria-hidden="true" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth={1.45} className={className}>
          <path d="M3.5 3h8l3 3v9H3.5Z" />
          <path d="M11.5 3v3h3M6.2 9h5.6M6.2 12h4.2" strokeLinecap="round" />
        </svg>
      )
    case 'feedback':
      return (
        <svg aria-hidden="true" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth={1.45} className={className}>
          <path d="M2.6 3.6h12.8v8.6H7.2l-3.4 2.7v-2.7H2.6Z" strokeLinejoin="round" />
          <path d="M5.8 6.8h6.4M5.8 9.2h4" strokeLinecap="round" />
        </svg>
      )
    case 'accounts':
      return (
        <svg aria-hidden="true" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth={1.45} className={className}>
          <circle cx="7.2" cy="6.2" r="2.6" />
          <path d="M2.6 14.8c0-2.5 2-4.3 4.6-4.3s4.6 1.8 4.6 4.3" strokeLinecap="round" />
          <circle cx="12.9" cy="6.8" r="1.8" />
          <path d="M12.3 10.7c1.9.3 3.2 1.8 3.2 4.1" strokeLinecap="round" />
        </svg>
      )
    case 'comments':
      return (
        <svg aria-hidden="true" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth={1.45} className={className}>
          <path d="M2.8 3.5h12.4v8.2H8.4l-3.4 2.8v-2.8H2.8Z" strokeLinejoin="round" />
          <path d="M5.6 6.4h6.8M5.6 8.9h4.6" strokeLinecap="round" />
        </svg>
      )
    case 'maker':
      return (
        <svg aria-hidden="true" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth={1.45} className={className}>
          <rect x="2.5" y="2.2" width="13" height="13.6" rx="1.2" />
          <path d="M5.5 6h7M5.5 9h7M5.5 12h4.2" strokeLinecap="round" />
          <circle cx="12.4" cy="12" r="1.2" />
        </svg>
      )
  }
}

function getAdminNavLabel(
  section: AdminSectionId,
  t: ReturnType<typeof useLocale>['t'],
): string {
  if (section === 'comments') return t('admin:accountsTabs.comments')
  return t(`admin:shell.nav.${section}`)
}

function getAdminSectionTitle(
  section: AdminSectionId,
  t: ReturnType<typeof useLocale>['t'],
): string {
  if (section === 'comments') return t('admin:comments.title')
  return t(`admin:sections.${section}.title`)
}

function getAdminSectionSubtitle(
  section: AdminSectionId,
  t: ReturnType<typeof useLocale>['t'],
): string {
  if (section === 'comments') return t('admin:comments.hint')
  return t(`admin:sections.${section}.subtitle`)
}

export interface AdminStandaloneGateProps {
  children: ReactNode
}

/** Full-viewport parchment gate shell used for session check, unavailable, unconfigured, and login states. */
export function AdminStandaloneGate({ children }: AdminStandaloneGateProps) {
  const { t, toggleLocale } = useLocale()

  return (
    <div
      data-testid="admin-standalone-gate"
      className="flex min-h-screen flex-col bg-[var(--bg-desk)] text-[var(--ink)]"
    >
      <header className="flex min-h-14 items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--bg-elevated)] px-4 pt-[env(safe-area-inset-top)] sm:px-8">
        <div className="flex min-w-0 items-center gap-2.5">
          <ConsoleSealMark className="size-5 shrink-0 text-[var(--accent)]" />
          <div className="min-w-0 leading-tight">
            <p className="font-manuscript truncate text-sm font-semibold tracking-[0.04em] text-[var(--ink)]">
              {t('admin:shell.brandTitle')}
            </p>
            <p className="truncate text-[10px] tracking-[0.04em] text-[var(--ink-muted)]">
              {t('admin:shell.brandSubtitle')}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={toggleLocale}
            className="btn-secondary min-h-8 whitespace-nowrap px-2.5 text-xs"
          >
            {t('admin:shell.langSwitch')}
          </button>
          <Link to="/" className="btn-secondary min-h-8 whitespace-nowrap px-3 text-xs">
            {t('admin:shell.backToSiteFull')}
          </Link>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:p-8">
        <div className="w-full max-w-lg">{children}</div>
      </main>
    </div>
  )
}

export interface AdminConsoleShellProps {
  activeSection: AdminSectionId
  alertCount: number
  pendingFeedbackCount: number
  maintenanceEnabled: boolean
  maintenanceMode?: MaintenanceMode
  headerAction?: ReactNode
  onLogout: () => void
  children: ReactNode
}

function SidebarContent({
  activeSection,
  alertCount,
  pendingFeedbackCount,
  maintenanceEnabled,
  maintenanceMode,
  onNavigate,
  layoutGroupId,
}: {
  activeSection: AdminSectionId
  alertCount: number
  pendingFeedbackCount: number
  maintenanceEnabled: boolean
  maintenanceMode?: MaintenanceMode
  onNavigate?: () => void
  layoutGroupId: string
}) {
  const { t } = useLocale()
  const motionOn = useMotionEnabled()

  return (
    <div className="flex h-full flex-col bg-[var(--bg-panel)]">
      <div className="flex h-14 shrink-0 items-center gap-2.5 border-b border-[var(--line)] px-4">
        <ConsoleSealMark className="size-5 shrink-0 text-[var(--accent)]" />
        <div className="min-w-0 leading-tight">
          <p className="font-manuscript truncate text-sm font-semibold tracking-[0.04em] text-[var(--ink)]">
            {t('admin:shell.brandTitle')}
          </p>
          <p className="truncate text-[10px] text-[var(--ink-muted)]">
            {t('admin:shell.brandSubtitle')}
          </p>
        </div>
      </div>

      <nav
        aria-label={t('admin:shell.navAria')}
        className="flex-1 overflow-y-auto px-2.5 py-4"
      >
        <LayoutGroup id={layoutGroupId}>
          <div className="space-y-5">
            {ADMIN_NAV_GROUPS.map((groupId) => {
              const items = ADMIN_NAV_ITEMS.filter((item) => item.group === groupId)
              return (
                <div key={groupId} className="space-y-1">
                  <p className="px-2.5 pb-1 text-[10px] font-medium tracking-[0.1em] text-[var(--ink-muted)]">
                    {t(`admin:shell.groups.${groupId}`)}
                  </p>
                  {items.map((item) => {
                    const active = item.id === activeSection
                    return (
                      <Link
                        key={item.id}
                        to={item.path}
                        onClick={onNavigate}
                        aria-current={active ? 'page' : undefined}
                        data-testid={`admin-nav-${item.id}`}
                        className={`relative flex min-h-9 items-center justify-between gap-2 rounded-[2px] px-2.5 py-1.5 text-[13px] transition-colors ${
                          active
                            ? 'font-semibold text-[var(--accent)]'
                            : 'text-[var(--ink)]/85 hover:bg-[var(--bg-elevated)]/70 hover:text-[var(--ink)]'
                        }`}
                      >
                        {active ? (
                          <motion.span
                            layoutId={`${layoutGroupId}-indicator`}
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/55 bg-[var(--bg-elevated)]"
                            transition={motionSpring(motionOn, MOTION_SPRINGS.snappy)}
                          >
                            <span className="absolute inset-y-1 left-0 w-[2px] bg-[var(--accent)]" />
                          </motion.span>
                        ) : null}

                        <span className="relative z-10 flex min-w-0 items-center gap-2.5">
                          <NavIcon section={item.id} />
                          <span className="truncate">
                            {getAdminNavLabel(item.id, t)}
                          </span>
                        </span>

                        <span className="relative z-10 flex shrink-0 items-center gap-1">
                          {item.id === 'overview' && alertCount > 0 ? (
                            <span
                              data-testid="admin-nav-alerts-badge"
                              className="inline-flex h-4 min-w-4 items-center justify-center rounded-[2px] bg-[var(--accent)] px-1 text-[10px] font-semibold leading-none text-[#FBF8F0] tabular-nums"
                            >
                              {alertCount > 99 ? '99+' : alertCount}
                            </span>
                          ) : null}
                          {item.id === 'maintenance' ? (
                            <span
                              data-testid="admin-nav-maintenance-dot"
                              title={
                                maintenanceMode === 'full'
                                  ? t('admin:shell.statusFullShutdown')
                                  : maintenanceEnabled
                                    ? t('admin:shell.statusMaintenance')
                                    : t('admin:shell.statusHealthy')
                              }
                              className={`size-2 rounded-full ${
                                maintenanceMode === 'full'
                                  ? 'bg-[var(--accent)]'
                                  : maintenanceEnabled
                                    ? 'bg-[var(--brass)]'
                                    : 'bg-[var(--good)]'
                              }`}
                            />
                          ) : null}
                          {item.id === 'feedback' && pendingFeedbackCount > 0 ? (
                            <span
                              data-testid="admin-feedback-pending-badge"
                              className="inline-flex h-4 min-w-4 items-center justify-center rounded-[2px] bg-[var(--accent)] px-1 text-[10px] font-semibold leading-none text-[#FBF8F0] tabular-nums"
                            >
                              {pendingFeedbackCount > 99
                                ? '99+'
                                : pendingFeedbackCount}
                            </span>
                          ) : null}
                        </span>
                      </Link>
                    )
                  })}
                </div>
              )
            })}
          </div>
        </LayoutGroup>
      </nav>

      <div className="shrink-0 border-t border-[var(--line)] p-3">
        <Link
          to="/"
          data-testid="admin-back-to-site"
          className="flex min-h-8 items-center justify-center gap-1.5 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-3 text-xs text-[var(--ink-muted)] transition-colors hover:border-[var(--brass)] hover:text-[var(--ink)]"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.45}
            className="size-3.5"
          >
            <path d="M10 3.5 5.5 8 10 12.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span>{t('admin:shell.backToSiteFull')}</span>
        </Link>
      </div>
    </div>
  )
}

/** Standalone light-parchment administration shell decoupled from player `AppShell`. */
export function AdminConsoleShell({
  activeSection,
  alertCount,
  pendingFeedbackCount,
  maintenanceEnabled,
  maintenanceMode,
  headerAction,
  onLogout,
  children,
}: AdminConsoleShellProps) {
  const { t, toggleLocale } = useLocale()
  const motionOn = useMotionEnabled()
  const [drawerOpen, setDrawerOpen] = useState(false)

  useEffect(() => {
    if (!drawerOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [drawerOpen])

  return (
    <div
      data-testid="admin-console-shell"
      className="flex min-h-screen bg-[var(--bg-desk)] text-[var(--ink)]"
    >
      {/* Desktop fixed left sidebar */}
      <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-[228px] lg:shrink-0 lg:flex-col lg:border-r lg:border-[var(--line)]">
        <SidebarContent
          activeSection={activeSection}
          alertCount={alertCount}
          pendingFeedbackCount={pendingFeedbackCount}
          maintenanceEnabled={maintenanceEnabled}
          maintenanceMode={maintenanceMode}
          layoutGroupId="admin-sidebar-desktop"
        />
      </aside>

      {/* Mobile / tablet drawer */}
      <AnimatePresence>
        {drawerOpen ? (
          <div className="fixed inset-0 z-50 lg:hidden">
            <motion.button
              type="button"
              aria-label={t('admin:shell.closeMenu')}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: motionExitTransition(motionOn, 0.13) }}
              transition={motionTransition(motionOn, 0.18)}
              onClick={() => setDrawerOpen(false)}
              className="absolute inset-0 bg-[#2C241B]/40"
            />
            <motion.aside
              initial={motionOn ? { x: -240 } : false}
              animate={{ x: 0 }}
              exit={
                motionOn
                  ? { x: -240, transition: motionExitTransition(motionOn, 0.14) }
                  : { opacity: 0 }
              }
              transition={motionTransition(motionOn, 0.22)}
              className="relative z-10 h-full w-[240px] border-r border-[var(--line)] shadow-lg"
            >
              <SidebarContent
                activeSection={activeSection}
                alertCount={alertCount}
                pendingFeedbackCount={pendingFeedbackCount}
                maintenanceEnabled={maintenanceEnabled}
                maintenanceMode={maintenanceMode}
                onNavigate={() => setDrawerOpen(false)}
                layoutGroupId="admin-sidebar-mobile"
              />
            </motion.aside>
          </div>
        ) : null}
      </AnimatePresence>

      {/* Main workspace column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex min-h-14 items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--bg-elevated)]/95 px-3 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] sm:gap-3 sm:px-6 lg:px-8 lg:pt-2">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <button
              type="button"
              aria-label={t('admin:shell.openMenu')}
              onClick={() => setDrawerOpen(true)}
              className="btn-secondary flex size-8 shrink-0 items-center justify-center p-0 lg:hidden"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 18 18"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.5}
                className="size-4"
              >
                <path d="M3 4.5h12M3 9h12M3 13.5h12" strokeLinecap="round" />
              </svg>
            </button>

            <div className="min-w-0">
              <h1 className="font-manuscript truncate text-[15px] font-semibold tracking-[0.02em] text-[var(--ink)] sm:text-lg">
                {getAdminSectionTitle(activeSection, t)}
              </h1>
              <p className="hidden truncate text-[11px] text-[var(--ink-muted)] sm:block">
                {getAdminSectionSubtitle(activeSection, t)}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {headerAction}

            <Link
              to="/admin/maintenance"
              data-testid="admin-topbar-maintenance-pill"
              className={`hidden min-h-7 items-center gap-1.5 whitespace-nowrap rounded-[2px] border px-2.5 text-[11px] font-medium transition-colors sm:inline-flex ${
                maintenanceMode === 'full'
                  ? 'border-[var(--accent)]/50 bg-[#F4E6E3] text-[var(--accent)]'
                  : maintenanceEnabled
                    ? 'border-[var(--brass)]/50 bg-[#F2EBDC] text-[var(--ink)]'
                    : 'border-[var(--good)]/35 bg-[#E7F0E9] text-[var(--good)]'
              }`}
            >
              <span
                aria-hidden="true"
                className={`size-1.5 rounded-full ${
                  maintenanceMode === 'full'
                    ? 'bg-[var(--accent)]'
                    : maintenanceEnabled
                      ? 'bg-[var(--brass)]'
                      : 'bg-[var(--good)]'
                }`}
              />
              <span>
                {maintenanceMode === 'full'
                  ? t('admin:shell.statusFullShutdown')
                  : maintenanceEnabled
                    ? t('admin:shell.statusMaintenance')
                    : t('admin:shell.statusHealthy')}
              </span>
            </Link>

            <button
              type="button"
              onClick={toggleLocale}
              className="btn-secondary min-h-8 whitespace-nowrap px-2 text-xs sm:px-2.5"
            >
              {t('admin:shell.langSwitch')}
            </button>

            <button
              type="button"
              data-testid="admin-logout-btn"
              onClick={onLogout}
              className="btn-secondary min-h-8 whitespace-nowrap px-2.5 text-xs sm:px-3"
            >
              {t('admin:shell.logoutBtn')}
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1600px] flex-1 p-3 pb-[calc(4.75rem+env(safe-area-inset-bottom))] sm:p-6 lg:px-8 lg:py-6 lg:pb-6">
          <div className="relative overflow-x-clip">
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.div
                key={activeSection}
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
                transition={motionTransition(motionOn, 0.18)}
                className="flex flex-col gap-5"
              >
                {children}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>
      </div>

      {/* Mobile bottom primary navigation */}
      <nav
        aria-label={t('admin:shell.mobileNavAria')}
        data-testid="admin-mobile-bottom-nav"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--line)] bg-[var(--bg-elevated)] pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        <LayoutGroup id="admin-mobile-bottom-nav">
          <div className="grid grid-cols-4">
            {ADMIN_MOBILE_PRIMARY_SECTIONS.map((sectionId) => {
              const active = sectionId === activeSection
              return (
                <Link
                  key={sectionId}
                  to={`/admin/${sectionId}`}
                  aria-current={active ? 'page' : undefined}
                  data-testid={`admin-mobile-nav-${sectionId}`}
                  className={`relative flex min-h-[54px] flex-col items-center justify-center gap-0.5 px-1 text-[10px] transition-colors ${
                    active
                      ? 'font-semibold text-[var(--accent)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {active ? (
                    <motion.span
                      layoutId="admin-mobile-bottom-indicator"
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-3 top-0 h-[2px] bg-[var(--accent)]"
                      transition={motionSpring(motionOn, MOTION_SPRINGS.snappy)}
                    />
                  ) : null}
                  <span className="relative inline-flex items-center justify-center">
                    <NavIcon section={sectionId} className="size-[18px]" />
                    {sectionId === 'overview' && alertCount > 0 ? (
                      <span
                        data-testid="admin-mobile-alerts-badge"
                        className="absolute -right-2 -top-1.5 inline-flex h-3.5 min-w-3.5 items-center justify-center rounded-[2px] bg-[var(--accent)] px-0.5 text-[9px] font-semibold leading-none text-[#FBF8F0] tabular-nums"
                      >
                        {alertCount > 99 ? '99+' : alertCount}
                      </span>
                    ) : null}
                    {sectionId === 'feedback' && pendingFeedbackCount > 0 ? (
                      <span
                        data-testid="admin-mobile-feedback-badge"
                        className="absolute -right-2 -top-1.5 inline-flex h-3.5 min-w-3.5 items-center justify-center rounded-[2px] bg-[var(--accent)] px-0.5 text-[9px] font-semibold leading-none text-[#FBF8F0] tabular-nums"
                      >
                        {pendingFeedbackCount > 99 ? '99+' : pendingFeedbackCount}
                      </span>
                    ) : null}
                    {sectionId === 'maintenance' ? (
                      <span
                        data-testid="admin-mobile-maintenance-dot"
                        className={`absolute -right-1.5 -top-0.5 size-2 rounded-full border border-[var(--bg-elevated)] ${
                          maintenanceMode === 'full'
                            ? 'bg-[var(--accent)]'
                            : maintenanceEnabled
                              ? 'bg-[var(--brass)]'
                              : 'bg-[var(--good)]'
                        }`}
                      />
                    ) : null}
                  </span>
                  <span className="max-w-full truncate">
                    {getAdminNavLabel(sectionId, t)}
                  </span>
                </Link>
              )
            })}

            <button
              type="button"
              data-testid="admin-mobile-more-btn"
              aria-expanded={drawerOpen}
              onClick={() => setDrawerOpen(true)}
              className={`relative flex min-h-[54px] flex-col items-center justify-center gap-0.5 px-1 text-[10px] transition-colors ${
                isMobileMoreSection(activeSection)
                  ? 'font-semibold text-[var(--accent)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {isMobileMoreSection(activeSection) ? (
                <motion.span
                  layoutId="admin-mobile-bottom-indicator"
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-3 top-0 h-[2px] bg-[var(--accent)]"
                  transition={motionSpring(motionOn, MOTION_SPRINGS.snappy)}
                />
              ) : null}
              <svg
                aria-hidden="true"
                viewBox="0 0 18 18"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.5}
                className="size-[18px]"
              >
                <circle cx="4.5" cy="9" r="1.2" fill="currentColor" stroke="none" />
                <circle cx="9" cy="9" r="1.2" fill="currentColor" stroke="none" />
                <circle cx="13.5" cy="9" r="1.2" fill="currentColor" stroke="none" />
              </svg>
              <span className="max-w-full truncate">{t('admin:shell.more')}</span>
            </button>
          </div>
        </LayoutGroup>
      </nav>
    </div>
  )
}
