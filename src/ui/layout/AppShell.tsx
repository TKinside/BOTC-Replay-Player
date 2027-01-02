import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { LayoutGroup, AnimatePresence, motion } from 'motion/react'
import type { AnnouncementItem } from '@/lib/announcementContent'
import {
  AnnouncementBellButton,
  AnnouncementCenterModal,
} from '../components/announcements/AnnouncementCenter'
import { AnnouncementBanner } from '../components/announcements/AnnouncementBanner'
import { NotificationBellButton } from '../components/community/NotificationBellButton'
import {
  MaintenanceBanner,
  type MaintenanceBannerMode,
} from '../components/maintenance/MaintenanceBanner'
import { MaintenanceNoticeDialog } from '../components/maintenance/MaintenanceNoticeDialog'
import { readMaintenanceAck } from '@/lib/siteMaintenance'
import {
  FeedbackHeaderButton,
  FeedbackModal,
} from '../components/feedback/FeedbackModal'
import {
  AuthHeaderButton,
  AuthModal,
} from '../components/auth/AuthModal'
import { CopperLockIcon } from '../components/auth/FeatureUnlockGate'
import { SyncStatusControl } from '../components/sync/SyncStatusControl'
import { CloudMergeWizardModal } from '../components/sync/CloudMergeWizardModal'
import { SyncConflictModal } from '../components/sync/SyncConflictModal'
import { CloudTrashModal } from '../components/sync/CloudTrashModal'
import { AUTH_OPEN_EVENT, type AuthModalInitialTab } from '../lib/authApi'
import { FEEDBACK_OPEN_EVENT } from '../lib/feedbackApi'
import { useAuth } from '../hooks/useAuth'
import { useCloudSync } from '../hooks/useCloudSync'
import {
  DraftingClocktowerCrest,
  WideMarginConstellations,
} from '../components/GrimoireOrnaments'
import { AmbientAtmosphere } from '../components/motion/AmbientAtmosphere'
import { GrimoirePopover } from '../components/motion/GrimoirePopover'
import { OpeningClocktower } from '../components/motion/OpeningClocktower'
import {
  EMPTY_SITE_INFO,
  fetchPublicAnnouncements,
  type SiteInfo,
} from '../lib/announcementApi'
import {
  countUnreadAnnouncements,
  dismissBannerId,
  loadDismissedBannerIds,
  loadReadAnnouncementIds,
  markAnnouncementsRead,
  pickActiveBanner,
} from '../lib/announcementReadState'
import { useLocale } from '../hooks/useLocale'
import { useMotionEnabled } from '../hooks/useMotionLevel'
import {
  isPageViewTransitionActive,
  resolvePageRouteKey,
  usePageTransition,
  usePageTransitionSettle,
} from '../hooks/usePageTransition'
import { useOpeningPlayback } from '../hooks/useOpeningPlayback'
import {
  MOTION_DURATION,
  MOTION_EASE,
  MOTION_SPRINGS,
  motionExitTransition,
  motionSpring,
  motionTransition,
} from '../lib/motionPrefs'
import { preloadRoute } from '../lib/routePreload'

const BASE_TOP_NAV_ITEMS = [
  { to: '/', labelKey: 'nav.matches' as const, end: true },
  { to: '/stats', labelKey: 'nav.stats' as const, end: false },
  { to: '/settings', labelKey: 'nav.settings' as const, end: false },
] as const

const SOCIAL_TOP_NAV_ITEMS = [
  { to: '/', labelKey: 'nav.matches' as const, end: true },
  { to: '/public', labelKey: 'nav.public' as const, end: false },
  { to: '/stats', labelKey: 'nav.stats' as const, end: false },
  { to: '/settings', labelKey: 'nav.settings' as const, end: false },
] as const

function LocaleSegmentedToggle({
  motionOn,
  scopeId = 'grimoire-locale-toggle',
  testIdPrefix = 'locale-toggle',
}: {
  motionOn: boolean
  scopeId?: string
  testIdPrefix?: string
}) {
  const { locale, setLocale, t } = useLocale()
  const items = [
    { id: 'zh-CN' as const, short: t('locale.zh'), full: t('locale.zhFull'), testId: `${testIdPrefix}-zh` },
    { id: 'en' as const, short: t('locale.en'), full: t('locale.enFull'), testId: `${testIdPrefix}-en` },
  ]
  return (
    <LayoutGroup id={scopeId}>
      <div
        role="group"
        aria-label={t('locale.ariaLabel')}
        data-testid="locale-toggle"
        className="inline-flex shrink-0 items-center rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/90 p-0.5 text-[11px]"
      >
        {items.map((opt) => {
          const active = locale === opt.id
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={active}
              aria-label={opt.full}
              data-testid={opt.testId}
              onClick={() => setLocale(opt.id)}
              className={`relative min-h-7 px-2 py-0.5 font-medium transition-colors touch-manipulation ${
                active
                  ? 'text-[var(--accent)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {active ? (
                <motion.span
                  layoutId={`${scopeId}-pill`}
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/60 bg-[var(--bg-elevated)] shadow-2xs"
                  transition={motionSpring(motionOn, MOTION_SPRINGS.snappy)}
                />
              ) : null}
              <span className="relative z-10 whitespace-nowrap">{opt.short}</span>
            </button>
          )
        })}
      </div>
    </LayoutGroup>
  )
}

/**
 * Single-theme Storyteller's Vellum Grimoire shell:
 * Top Tarot frieze + clean parchment masthead + centered 1280px / 2xl 1440px manuscript folio
 * flanked by subtle wide-screen celestial constellation wings.
 */
export function AppShell() {
  const { t } = useLocale()
  const location = useLocation()
  const isMatchRoute = location.pathname.startsWith('/matches/')
  const isMakerStudioRoute = /(?:^|\/)maker\/?$/.test(location.pathname)
  const [makerFocusMode, setMakerFocusMode] = useState(false)
  const hideChromeForMaker = isMakerStudioRoute && makerFocusMode
  const motionOn = useMotionEnabled()
  const pageTransition = usePageTransition()
  usePageTransitionSettle(location.pathname)
  const opening = useOpeningPlayback(location.pathname)
  const [announcementsAvailable, setAnnouncementsAvailable] = useState(false)
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([])
  const [siteInfo, setSiteInfo] = useState<SiteInfo>(EMPTY_SITE_INFO)
  const [readIds, setReadIds] = useState<ReadonlySet<string>>(() =>
    loadReadAnnouncementIds(),
  )
  const [dismissedBannerIds, setDismissedBannerIds] = useState<
    ReadonlySet<string>
  >(() => loadDismissedBannerIds())
  const [centerOpen, setCenterOpen] = useState(false)
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const [authOpen, setAuthOpen] = useState(false)
  const [authInitialTab, setAuthInitialTab] = useState<AuthModalInitialTab>('login')
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false)
  const mobileMoreTriggerRef = useRef<HTMLButtonElement | null>(null)
  const auth = useAuth()
  const sync = useCloudSync()
  // Use sessionStorage layout hint strictly for initial 3/4-item top-nav stability while loading.
  const directoryAvailable =
    auth.capabilities.social ||
    auth.capabilities.auth ||
    (auth.loading &&
      Boolean(auth.capabilitiesHint?.social || auth.capabilitiesHint?.auth))
  const makerAvailable =
    auth.capabilities.available &&
    auth.user?.experimentalFeatures.includes('script_maker') === true
  const baseItems = directoryAvailable ? SOCIAL_TOP_NAV_ITEMS : BASE_TOP_NAV_ITEMS
  const topNavItems = makerAvailable
    ? [
        ...baseItems,
        { to: '/maker', labelKey: 'nav.maker' as const, end: false },
      ]
    : baseItems
  const mobileGridClass =
    topNavItems.length >= 5
      ? 'grid-cols-5'
      : directoryAvailable
        ? 'grid-cols-4'
        : 'grid-cols-3'
  const canRegister = auth.capabilities.registrationMode !== 'closed'
  const showNavLocks = !auth.loading && auth.authAvailable && !auth.user
  const communityNotificationsEnabled =
    Boolean(auth.user) &&
    auth.authAvailable &&
    auth.capabilities.social &&
    !auth.maintenanceBlocking
  const openAuthModal = (tab: AuthModalInitialTab = 'login') => {
    setAuthInitialTab(tab === 'register' && !canRegister ? 'login' : tab)
    setAuthOpen(true)
  }
  const [focusAnnouncementId, setFocusAnnouncementId] = useState<string | null>(
    null,
  )
  const [brandHovered, setBrandHovered] = useState(false)
  const [maintenanceAck, setMaintenanceAck] = useState<string | null>(() =>
    readMaintenanceAck(),
  )
  const [maintenanceRecovered, setMaintenanceRecovered] = useState(false)
  const prevBlockingRef = useRef(auth.maintenanceBlocking)
  const pageRouteKey = resolvePageRouteKey(location.pathname)
  const skipFallbackFade = !motionOn || isPageViewTransitionActive()
  const [routeSweep, setRouteSweep] = useState<{ path: string; id: number }>(() => ({
    path: pageRouteKey,
    id: 0,
  }))
  if (routeSweep.path !== pageRouteKey) {
    setRouteSweep({ path: pageRouteKey, id: routeSweep.id + 1 })
  }

  useEffect(() => {
    const wasBlocking = prevBlockingRef.current
    prevBlockingRef.current = auth.maintenanceBlocking
    if (wasBlocking && !auth.maintenanceBlocking) {
      const showTimer = window.setTimeout(() => setMaintenanceRecovered(true), 0)
      const hideTimer = window.setTimeout(() => setMaintenanceRecovered(false), 4000)
      return () => {
        window.clearTimeout(showTimer)
        window.clearTimeout(hideTimer)
      }
    }
    if (auth.maintenanceBlocking) {
      const resetTimer = window.setTimeout(() => setMaintenanceRecovered(false), 0)
      return () => window.clearTimeout(resetTimer)
    }
  }, [auth.maintenanceBlocking])

  const maintenanceBannerMode: MaintenanceBannerMode | null = auth.maintenanceBlocking
    ? 'blocking'
    : auth.capabilities.maintenance?.bypass
      ? 'bypass'
      : maintenanceRecovered
        ? 'recovered'
        : null

  useEffect(() => {
    let activeController: AbortController | null = null
    const loadAnnouncements = () => {
      activeController?.abort()
      const controller = new AbortController()
      activeController = controller
      void (async () => {
        const res = await fetchPublicAnnouncements(controller.signal)
        if (controller.signal.aborted) return
        setAnnouncementsAvailable(res.available)
        setAnnouncements(res.announcements)
        setSiteInfo(res.siteInfo)
      })()
    }
    loadAnnouncements()
    window.addEventListener('botc:announcements-changed', loadAnnouncements)
    const onOpenFeedback = () => setFeedbackOpen(true)
    const onOpenAuth = (evt: Event) => {
      const detail = (evt as CustomEvent<{ tab?: AuthModalInitialTab }>).detail
      setAuthInitialTab(detail?.tab ?? 'login')
      setAuthOpen(true)
    }
    window.addEventListener(FEEDBACK_OPEN_EVENT, onOpenFeedback)
    window.addEventListener(AUTH_OPEN_EVENT, onOpenAuth)
    return () => {
      activeController?.abort()
      window.removeEventListener('botc:announcements-changed', loadAnnouncements)
      window.removeEventListener(FEEDBACK_OPEN_EVENT, onOpenFeedback)
      window.removeEventListener(AUTH_OPEN_EVENT, onOpenAuth)
    }
  }, [])

  const unreadCount = useMemo(
    () => countUnreadAnnouncements(announcements, readIds),
    [announcements, readIds],
  )

  const activeBanner = useMemo(
    () =>
      announcementsAvailable
        ? pickActiveBanner(announcements, dismissedBannerIds)
        : null,
    [announcementsAvailable, announcements, dismissedBannerIds],
  )

  function openCenter(targetId: string | null = null) {
    setFocusAnnouncementId(targetId)
    setCenterOpen(true)
    if (announcements.length > 0) {
      setReadIds((prev) =>
        markAnnouncementsRead(
          announcements.map((item) => item.id),
          prev,
        ),
      )
    }
  }

  function handleDismissBanner(id: string) {
    setDismissedBannerIds((prev) => dismissBannerId(id, prev))
  }

  return (
    <div
      className={`relative flex flex-col overflow-x-clip ${
        isMakerStudioRoute ? 'h-dvh overflow-hidden' : 'min-h-dvh'
      }`}
    >
      {isMakerStudioRoute ? null : <WideMarginConstellations dimmed={isMatchRoute} />}
      {isMakerStudioRoute ? null : <AmbientAtmosphere />}
      <div
        aria-hidden="true"
        data-testid="grimoire-paper-grain"
        className="grimoire-paper-grain"
      />

      <div
        className={`grimoire-frieze relative z-10 h-2.5 w-full shrink-0 ${
          hideChromeForMaker ? 'hidden' : isMatchRoute ? 'hidden lg:block' : ''
        }`}
        aria-hidden="true"
      />

      <header
        className={`relative z-10 shrink-0 border-b border-[var(--line)] bg-[var(--bg-elevated)]/94 shadow-[inset_0_-1px_0_rgb(207_196_174_/_0.42)] backdrop-blur-xs ${
          hideChromeForMaker ? 'hidden' : isMatchRoute ? 'hidden lg:block' : ''
        }`}
      >
        {/* Mobile (< sm) 2-row drafting masthead: Brand + Tools on Row 1, 3-col Nav Ruler on Row 2 */}
        <div className="flex flex-col sm:hidden">
          <div className="flex items-center justify-between gap-2 px-3 py-2">
            <Link
              to="/"
              onClick={(e) => pageTransition(e, '/')}
              className="flex min-w-0 items-center gap-2 touch-manipulation"
            >
              <DraftingClocktowerCrest
                hovered={false}
                className="size-6 shrink-0 text-[var(--ink)]"
              />
              <h1 className="font-manuscript truncate text-[15px] font-semibold tracking-tight text-[var(--ink)]">
                {t('app.title')}
              </h1>
            </Link>
            <div className="flex shrink-0 items-center gap-1.5">
              {auth.authAvailable ? (
                !auth.user && !auth.loading && canRegister ? (
                  <button
                    type="button"
                    data-testid="mobile-header-auth-btn"
                    onClick={() => openAuthModal('register')}
                    className="btn-primary min-h-9 whitespace-nowrap px-2.5 py-1.5 text-xs touch-manipulation"
                  >
                    {t('common:auth.loginOrRegisterShort')}
                  </button>
                ) : (
                  <AuthHeaderButton
                    user={auth.user}
                    testId="mobile-header-auth-btn"
                    onClick={() => openAuthModal('login')}
                  />
                )
              ) : null}
              <button
                ref={mobileMoreTriggerRef}
                type="button"
                data-testid="mobile-header-more-btn"
                aria-label={t('common:mobileHeader.moreAria')}
                aria-expanded={mobileMoreOpen}
                aria-haspopup="menu"
                onClick={() => setMobileMoreOpen((v) => !v)}
                className="btn-secondary relative min-h-9 min-w-9 px-2 py-1.5 text-xs touch-manipulation"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="square"
                  className="size-4 shrink-0 text-[var(--ink)]"
                  aria-hidden="true"
                >
                  <path d="M4 7h16M4 12h16M4 17h16" />
                </svg>
                {unreadCount > 0 || sync.conflicts.length > 0 ? (
                  <span
                    data-testid="mobile-header-more-dot"
                    aria-hidden="true"
                    className="absolute right-1 top-1 size-1.5 rounded-full bg-[var(--accent)]"
                  />
                ) : null}
              </button>
              <GrimoirePopover
                open={mobileMoreOpen}
                onOpenChange={setMobileMoreOpen}
                triggerRef={mobileMoreTriggerRef}
                align="right"
                ariaLabel={t('common:mobileHeader.moreTitle')}
                testId="mobile-header-more-popover"
                panelClassName="w-60 rounded-[2px] border border-[var(--brass)]/65 bg-[var(--bg-elevated)] p-2 shadow-md"
              >
                <div className="flex flex-col divide-y divide-[var(--line)]/65">
                  <div className="flex flex-col gap-1 pb-2">
                    {announcementsAvailable ? (
                      <button
                        type="button"
                        data-testid="mobile-more-announcements"
                        onClick={() => {
                          setMobileMoreOpen(false)
                          openCenter(null)
                        }}
                        className="flex min-h-9 w-full items-center justify-between rounded-[2px] px-2.5 text-xs text-[var(--ink)] hover:bg-[var(--bg-panel)]"
                      >
                        <span>{t('common:mobileHeader.announcements')}</span>
                        {unreadCount > 0 ? (
                          <span className="rounded-full bg-[var(--accent)] px-1.5 py-0.5 text-[10px] font-semibold leading-none text-[#FBF8F0] tabular-nums">
                            {unreadCount > 9 ? '9+' : unreadCount}
                          </span>
                        ) : null}
                      </button>
                    ) : null}
                    {announcementsAvailable ? (
                      <button
                        type="button"
                        data-testid="mobile-more-feedback"
                        onClick={() => {
                          setMobileMoreOpen(false)
                          setFeedbackOpen(true)
                        }}
                        className="flex min-h-9 w-full items-center justify-between rounded-[2px] px-2.5 text-xs text-[var(--ink)] hover:bg-[var(--bg-panel)]"
                      >
                        <span>{t('common:mobileHeader.feedback')}</span>
                      </button>
                    ) : null}
                    {sync.syncEnabled ? (
                      <div className="flex items-center justify-between px-2.5 py-1.5 text-xs">
                        <span className="text-[var(--ink-muted)]">
                          {t('common:mobileHeader.syncStatus')}
                        </span>
                        <SyncStatusControl compact />
                      </div>
                    ) : null}
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-2">
                    <span className="px-2 text-xs text-[var(--ink-muted)]">
                      {t('common:mobileHeader.language')}
                    </span>
                    <LocaleSegmentedToggle
                      motionOn={motionOn}
                      scopeId="grimoire-locale-toggle-mobile"
                      testIdPrefix="mobile-locale-toggle"
                    />
                  </div>
                </div>
              </GrimoirePopover>
            </div>
          </div>

          <LayoutGroup id="grimoire-top-nav-mobile">
            <nav
              aria-label={t('nav.ariaLabel')}
              className={`grid ${mobileGridClass} items-center border-t border-[var(--line)]/75 px-1.5`}
            >
              {topNavItems.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  data-testid={`mobile-top-nav-${item.to === '/' ? 'matches' : item.to.slice(1)}`}
                  onPointerEnter={() => preloadRoute(item.to)}
                  onFocus={() => preloadRoute(item.to)}
                  onClick={(e) => pageTransition(e, item.to)}
                  className={({ isActive }) =>
                    `font-manuscript relative flex min-h-9 items-center justify-center px-1 py-1 text-xs tracking-[0.06em] whitespace-nowrap transition-colors touch-manipulation ${
                      isActive
                        ? 'font-semibold text-[var(--accent)]'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <span className="inline-flex items-center gap-1">
                        <span>{t(item.labelKey)}</span>
                        {showNavLocks && (item.to === '/public' || item.to === '/stats') ? (
                          <CopperLockIcon className="size-2.5 opacity-70" />
                        ) : null}
                      </span>
                      {isActive ? (
                        <motion.span
                          layoutId="grimoire-top-nav-indicator-mobile"
                          data-testid="mobile-top-nav-indicator"
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-x-3 bottom-0 flex items-center justify-center"
                          transition={motionSpring(motionOn, MOTION_SPRINGS.smooth)}
                        >
                          <span className="h-[1.5px] w-full bg-[var(--brass)]" />
                          <span className="absolute size-1.5 rotate-45 bg-[var(--accent)]" />
                        </motion.span>
                      ) : null}
                    </>
                  )}
                </NavLink>
              ))}
            </nav>
          </LayoutGroup>
        </div>

        {/* Desktop & Tablet (>= sm) single-row masthead — layout preserved verbatim */}
        <div className="mx-auto hidden w-full max-w-7xl 2xl:max-w-[1440px] items-center justify-between gap-4 px-6 py-3 sm:flex">
          <Link
            to="/"
            onClick={(e) => pageTransition(e, '/')}
            onPointerEnter={(e) => {
              if (e.pointerType === 'mouse') setBrandHovered(true)
            }}
            onPointerLeave={() => setBrandHovered(false)}
            className="group flex shrink-0 items-center gap-2.5 touch-manipulation"
          >
            <DraftingClocktowerCrest
              hovered={brandHovered}
              className="size-7 text-[var(--ink)] transition-colors group-hover:text-[var(--accent)] sm:size-8"
            />
            <div className="flex flex-col">
              <span className="font-manuscript hidden text-[10px] tracking-[0.24em] text-[var(--ink-muted)] uppercase sm:inline">
                {t('app.brandEyebrow')}
              </span>
              <h1 className="font-manuscript whitespace-nowrap text-base font-semibold tracking-tight text-[var(--ink)] transition-colors group-hover:text-[var(--accent)] sm:text-xl">
                {t('app.title')}
              </h1>
            </div>
          </Link>

          <LayoutGroup id="grimoire-top-nav">
            <nav aria-label={t('nav.ariaLabel')} className="flex shrink-0 items-center gap-0.5 sm:gap-4">
              {topNavItems.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  onPointerEnter={() => preloadRoute(item.to)}
                  onFocus={() => preloadRoute(item.to)}
                  onClick={(e) => pageTransition(e, item.to)}
                  className={({ isActive }) =>
                    `font-manuscript relative min-h-9 shrink-0 whitespace-nowrap px-2.5 py-1.5 text-xs tracking-[0.08em] transition-colors sm:px-3 sm:text-sm sm:tracking-[0.1em] ${
                      isActive
                        ? 'font-semibold text-[var(--accent)]'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <span className="inline-flex items-center gap-1">
                        <span>{t(item.labelKey)}</span>
                        {showNavLocks && (item.to === '/public' || item.to === '/stats') ? (
                          <CopperLockIcon className="size-3 opacity-65" />
                        ) : null}
                      </span>
                      {isActive ? (
                        <motion.span
                          layoutId="grimoire-top-nav-indicator"
                          data-testid="top-nav-indicator"
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-x-1.5 bottom-0 flex items-center justify-center"
                          transition={motionSpring(motionOn, MOTION_SPRINGS.smooth)}
                        >
                          <span className="h-[1.5px] w-full bg-[var(--brass)]" />
                          <span className="absolute size-1.5 rotate-45 bg-[var(--accent)]" />
                        </motion.span>
                      ) : null}
                    </>
                  )}
                </NavLink>
              ))}
            </nav>
          </LayoutGroup>

          <div className="flex shrink-0 items-center gap-2 text-right text-xs text-[var(--ink-muted)]">
            {announcementsAvailable ? (
              <>
                <FeedbackHeaderButton onClick={() => setFeedbackOpen(true)} />
                <AnnouncementBellButton
                  unreadCount={unreadCount}
                  onClick={() => openCenter(null)}
                />
              </>
            ) : null}
            {communityNotificationsEnabled ? (
              <NotificationBellButton enabled={communityNotificationsEnabled} />
            ) : null}
            {auth.authAvailable ? (
              !auth.user && !auth.loading && canRegister ? (
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="header-auth-btn"
                    onClick={() => openAuthModal('login')}
                    className="btn-secondary min-h-9 whitespace-nowrap px-2.5 py-1.5 text-xs touch-manipulation"
                  >
                    {t('common:auth.tabs.login')}
                  </button>
                  <button
                    type="button"
                    data-testid="header-register-btn"
                    onClick={() => openAuthModal('register')}
                    className="btn-primary min-h-9 whitespace-nowrap px-3 py-1.5 text-xs touch-manipulation"
                  >
                    {t('common:auth.headerRegisterBtn')}
                  </button>
                </div>
              ) : (
                <AuthHeaderButton user={auth.user} onClick={() => openAuthModal('login')} />
              )
            ) : null}
            <LocaleSegmentedToggle motionOn={motionOn} />
            {sync.syncEnabled ? (
              <SyncStatusControl />
            ) : (
              <span
                title={t('app.localSaveTitle')}
                className="hidden items-center gap-1.5 whitespace-nowrap rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/85 px-2.5 py-1 text-[11px] text-[var(--ink-muted)] md:inline-flex"
              >
                <span aria-hidden="true" className="size-1.5 rotate-45 bg-[var(--brass)]" />
                {t('app.localSaveBadge')}
              </span>
            )}
          </div>
        </div>

        {/* Route navigation hairline cursor along bottom edge of header */}
        {routeSweep.id > 0 && motionOn ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] overflow-hidden"
          >
            <motion.span
              key={routeSweep.id}
              data-testid="route-sweep-bar"
              initial={{ scaleX: 0, opacity: 0.95 }}
              animate={{ scaleX: [0, 1, 1], opacity: [0.95, 0.95, 0] }}
              transition={{
                duration: 0.26,
                times: [0, 0.72, 1],
                ease: MOTION_EASE,
              }}
              style={{ transformOrigin: 'left center' }}
              className="pointer-events-none absolute inset-0 bg-[var(--brass)]"
            />
          </div>
        ) : null}
      </header>

      <AnimatePresence initial={false}>
        {maintenanceBannerMode ? (
          <motion.div
            key={`maintenance-banner-${maintenanceBannerMode}`}
            className="relative z-10"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{
              opacity: 0,
              y: -8,
              transition: motionExitTransition(
                motionOn,
                MOTION_DURATION.enter * 0.72,
              ),
            }}
            transition={motionTransition(motionOn, MOTION_DURATION.enter)}
          >
            <MaintenanceBanner
              mode={maintenanceBannerMode}
              maintenance={auth.capabilities.maintenance}
            />
          </motion.div>
        ) : null}
        {activeBanner && !hideChromeForMaker ? (
          <motion.div
            key={activeBanner.id}
            className="relative z-10"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={motionTransition(motionOn, MOTION_DURATION.enter)}
          >
            <AnnouncementBanner
              item={activeBanner}
              onOpenDetail={(id) => openCenter(id)}
              onDismiss={handleDismissBanner}
            />
          </motion.div>
        ) : null}
      </AnimatePresence>

      <main
        data-page-content
        className={
          isMakerStudioRoute
            ? 'relative z-20 flex min-h-0 w-full flex-1 flex-col overflow-hidden'
            : `relative z-20 mx-auto flex w-full max-w-7xl 2xl:max-w-[1440px] flex-1 flex-col xl:border-x xl:border-[var(--line)]/45 xl:bg-[var(--bg-panel)]/35 ${
                isMatchRoute
                  ? 'px-2.5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2.5 sm:px-4 lg:px-6 lg:pb-[max(2rem,env(safe-area-inset-bottom))] lg:pt-5'
                  : 'px-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-3 sm:px-6 sm:pb-[max(2rem,env(safe-area-inset-bottom))] sm:pt-5'
              }`
        }
      >
        {/* Opacity-only fallback fade when ViewTransition is inactive; shared key keeps /stats mounted. */}
        <motion.div
          key={pageRouteKey}
          data-page-fade
          className={`flex flex-1 flex-col ${isMakerStudioRoute ? 'min-h-0 overflow-hidden' : ''}`}
          initial={skipFallbackFade ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={motionTransition(!skipFallbackFade, 0.2)}
        >
          <Outlet
            context={{
              feedbackAvailable: announcementsAvailable,
              makerFocusMode,
              setMakerFocusMode,
            }}
          />
        </motion.div>
      </main>

      <footer
        className={`relative z-[1] border-t border-[var(--line)]/80 bg-[var(--bg-rail)]/70 ${
          isMakerStudioRoute ? 'hidden' : isMatchRoute ? 'hidden lg:block' : ''
        }`}
      >
        <div className="mx-auto flex w-full max-w-7xl 2xl:max-w-[1440px] flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-4 py-3 text-xs text-[var(--ink-muted)] sm:px-6">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-manuscript">{t('app.title')}</span>
            {siteInfo.icpBeian ? (
              <a
                href="https://beian.miit.gov.cn/"
                target="_blank"
                rel="noopener noreferrer"
                data-testid="footer-icp-beian"
                className="underline decoration-[var(--line)] underline-offset-2 transition-colors hover:text-[var(--ink)]"
              >
                {siteInfo.icpBeian}
              </a>
            ) : null}
            {siteInfo.mpsBeian ? (
              siteInfo.mpsBeianCode ? (
                <a
                  href={`https://beian.mps.gov.cn/#/query/webSearch?code=${encodeURIComponent(siteInfo.mpsBeianCode)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="footer-mps-beian"
                  className="underline decoration-[var(--line)] underline-offset-2 transition-colors hover:text-[var(--ink)]"
                >
                  {siteInfo.mpsBeian}
                </a>
              ) : (
                <span data-testid="footer-mps-beian">{siteInfo.mpsBeian}</span>
              )
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <Link
              to="/download"
              data-testid="footer-download-link"
              className="underline decoration-[var(--line)] underline-offset-2 transition-colors hover:text-[var(--ink)] touch-manipulation"
            >
              {t('common:nav.download')}
            </Link>
            <Link
              to="/legal"
              data-testid="footer-legal-link"
              className="underline decoration-[var(--line)] underline-offset-2 transition-colors hover:text-[var(--ink)] touch-manipulation"
            >
              {t('common:legal.footerLink')}
            </Link>
            {announcementsAvailable ? (
              <button
                type="button"
                data-testid="footer-feedback-btn"
                onClick={() => setFeedbackOpen(true)}
                className="underline decoration-[var(--line)] underline-offset-2 transition-colors hover:text-[var(--ink)] touch-manipulation"
              >
                {t('common:feedback.footerLink')}
              </button>
            ) : null}
          </div>
        </div>
      </footer>

      <AnimatePresence>
        {announcementsAvailable && centerOpen ? (
          <AnnouncementCenterModal
            key="announcement-center-shell"
            items={announcements}
            focusAnnouncementId={focusAnnouncementId}
            onClose={() => setCenterOpen(false)}
          />
        ) : null}
      </AnimatePresence>

      <FeedbackModal
        open={announcementsAvailable && feedbackOpen}
        onClose={() => setFeedbackOpen(false)}
      />

      <AuthModal
        open={auth.authAvailable && authOpen}
        initialTab={authInitialTab}
        onClose={() => setAuthOpen(false)}
      />

      <MaintenanceNoticeDialog
        maintenance={auth.capabilities.maintenance}
        ackStartedAt={maintenanceAck}
        onAcknowledge={(startedAt) => setMaintenanceAck(startedAt)}
      />

      <CloudMergeWizardModal suppressed={authOpen} />
      <SyncConflictModal />
      <CloudTrashModal />

      {opening.run !== null ? (
        <OpeningClocktower
          key={opening.run}
          timeScale={opening.timeScale}
          onDone={opening.onDone}
        />
      ) : null}
    </div>
  )
}
