import { useEffect, useMemo, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { LayoutGroup, AnimatePresence, motion } from 'motion/react'
import type { AnnouncementItem } from '@/lib/announcementContent'
import {
  AnnouncementBellButton,
  AnnouncementCenterModal,
} from '../components/announcements/AnnouncementCenter'
import { AnnouncementBanner } from '../components/announcements/AnnouncementBanner'
import {
  DraftingClocktowerCrest,
  WideMarginConstellations,
} from '../components/GrimoireOrnaments'
import { AmbientAtmosphere } from '../components/motion/AmbientAtmosphere'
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
  usePageTransition,
  usePageTransitionSettle,
} from '../hooks/usePageTransition'
import { useOpeningPlayback } from '../hooks/useOpeningPlayback'
import {
  MOTION_DURATION,
  MOTION_SPRINGS,
  motionSpring,
  motionTransition,
} from '../lib/motionPrefs'

const TOP_NAV_ITEMS = [
  { to: '/', labelKey: 'nav.matches' as const, end: true },
  { to: '/stats', labelKey: 'nav.stats' as const, end: false },
  { to: '/settings', labelKey: 'nav.settings' as const, end: false },
] as const

function LocaleSegmentedToggle({
  motionOn,
}: {
  motionOn: boolean
}) {
  const { locale, setLocale, t } = useLocale()
  const items = [
    { id: 'zh-CN' as const, short: t('locale.zh'), full: t('locale.zhFull'), testId: 'locale-toggle-zh' },
    { id: 'en' as const, short: t('locale.en'), full: t('locale.enFull'), testId: 'locale-toggle-en' },
  ]
  return (
    <LayoutGroup id="grimoire-locale-toggle">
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
                  layoutId="grimoire-locale-pill"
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
  const [focusAnnouncementId, setFocusAnnouncementId] = useState<string | null>(
    null,
  )
  const [brandHovered, setBrandHovered] = useState(false)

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
    return () => {
      activeController?.abort()
      window.removeEventListener('botc:announcements-changed', loadAnnouncements)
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
    <div className="relative flex min-h-dvh flex-col overflow-x-clip">
      <WideMarginConstellations />
      <AmbientAtmosphere />

      <div
        className={`grimoire-frieze relative z-10 h-2.5 w-full shrink-0 ${isMatchRoute ? 'hidden lg:block' : ''}`}
        aria-hidden="true"
      />

      <header
        className={`relative z-10 border-b border-[var(--line)] bg-[var(--bg-elevated)]/94 shadow-[inset_0_-1px_0_rgb(207_196_174_/_0.42)] backdrop-blur-xs ${isMatchRoute ? 'hidden lg:block' : ''}`}
      >
        <div className="mx-auto flex w-full max-w-7xl 2xl:max-w-[1440px] items-center justify-between gap-2 px-3 py-2.5 sm:gap-4 sm:px-6 sm:py-3">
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
              {TOP_NAV_ITEMS.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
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
                      {t(item.labelKey)}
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
              <AnnouncementBellButton
                unreadCount={unreadCount}
                onClick={() => openCenter(null)}
              />
            ) : null}
            <LocaleSegmentedToggle motionOn={motionOn} />
            <span
              title={t('app.localSaveTitle')}
              className="hidden items-center gap-1.5 whitespace-nowrap rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/85 px-2.5 py-1 text-[11px] text-[var(--ink-muted)] md:inline-flex"
            >
              <span aria-hidden="true" className="size-1.5 rotate-45 bg-[var(--brass)]" />
              {t('app.localSaveBadge')}
            </span>
          </div>
        </div>
      </header>

      <AnimatePresence initial={false}>
        {activeBanner ? (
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
        className={`relative z-20 mx-auto flex w-full max-w-7xl 2xl:max-w-[1440px] flex-1 flex-col xl:border-x xl:border-[var(--line)]/45 xl:bg-[var(--bg-panel)]/35 ${
          isMatchRoute
            ? 'px-2.5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2.5 sm:px-4 lg:px-6 lg:pb-[max(2rem,env(safe-area-inset-bottom))] lg:pt-5'
            : 'px-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-4 sm:px-6 sm:pb-[max(2rem,env(safe-area-inset-bottom))] sm:pt-5'
        }`}
      >
        {/* Opacity-only fallback fade: a transform here would re-anchor fixed descendants. */}
        <motion.div
          key={location.pathname}
          data-page-fade
          className="flex flex-1 flex-col"
          initial={motionOn ? { opacity: 0 } : false}
          animate={{ opacity: 1 }}
          transition={motionTransition(motionOn, 0.2)}
        >
          <Outlet />
        </motion.div>
      </main>

      <footer
        className={`relative z-[1] border-t border-[var(--line)]/80 bg-[var(--bg-rail)]/70 ${isMatchRoute ? 'hidden lg:block' : ''}`}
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
