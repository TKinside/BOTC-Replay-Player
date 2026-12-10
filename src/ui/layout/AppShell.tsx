import { useEffect, useMemo, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { LayoutGroup, AnimatePresence, motion } from 'motion/react'
import type { AnnouncementItem } from '@/lib/announcementContent'
import {
  AnnouncementBellButton,
  AnnouncementCenterModal,
} from '../components/announcements/AnnouncementCenter'
import { AnnouncementBanner } from '../components/announcements/AnnouncementBanner'
import { WideMarginConstellations } from '../components/GrimoireOrnaments'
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
import { useMotionEnabled } from '../hooks/useMotionLevel'
import {
  usePageTransition,
  usePageTransitionSettle,
} from '../hooks/usePageTransition'
import { useOpeningPlayback } from '../hooks/useOpeningPlayback'
import { MOTION_DURATION, motionTransition } from '../lib/motionPrefs'

const TOP_NAV_ITEMS = [
  { to: '/', label: '对局列表', end: true },
  { to: '/stats', label: '对局统计', end: false },
  { to: '/settings', label: '设置', end: false },
] as const

/**
 * Single-theme Storyteller's Vellum Grimoire shell:
 * Top Tarot frieze + clean parchment masthead + centered 1280px / 2xl 1440px manuscript folio
 * flanked by subtle wide-screen celestial constellation wings.
 */
export function AppShell() {
  const location = useLocation()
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

      <div className="grimoire-frieze relative z-10 h-3.5 w-full shrink-0" aria-hidden="true" />

      <header className="relative z-10 border-b border-[var(--line)] bg-[var(--bg-elevated)]/92 backdrop-blur-xs">
        <div className="mx-auto flex w-full max-w-7xl 2xl:max-w-[1440px] items-center justify-between gap-2 px-3 py-3 sm:gap-4 sm:px-6 sm:py-3.5">
          <Link
            to="/"
            onClick={(e) => pageTransition(e, '/')}
            className="group flex shrink-0 flex-col touch-manipulation"
          >
            <span className="font-manuscript hidden text-[11px] tracking-[0.22em] text-[var(--ink-muted)] uppercase sm:inline">
              BOTC Replay Player
            </span>
            <h1 className="font-manuscript whitespace-nowrap text-base font-semibold tracking-tight text-[var(--ink)] transition-colors group-hover:text-[var(--accent)] sm:text-2xl">
              《血染钟楼复盘器》
            </h1>
          </Link>

          <LayoutGroup id="grimoire-top-nav">
            <nav aria-label="主导航" className="flex shrink-0 items-center gap-0.5 sm:gap-3">
              {TOP_NAV_ITEMS.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  onClick={(e) => pageTransition(e, item.to)}
                  className={({ isActive }) =>
                    `font-manuscript relative min-h-9 shrink-0 whitespace-nowrap px-2 py-1.5 text-xs tracking-[0.06em] transition-colors sm:px-2.5 sm:text-sm sm:tracking-[0.1em] ${
                      isActive
                        ? 'font-semibold text-[var(--accent)]'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      {item.label}
                      {isActive ? (
                        <motion.span
                          layoutId="grimoire-top-nav-indicator"
                          data-testid="top-nav-indicator"
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-x-1.5 bottom-0 h-0.5 rounded-full bg-[var(--brass)]"
                          transition={motionTransition(
                            motionOn,
                            MOTION_DURATION.enter,
                          )}
                        />
                      ) : null}
                    </>
                  )}
                </NavLink>
              ))}
            </nav>
          </LayoutGroup>

          <div
            className={
              announcementsAvailable
                ? 'flex shrink-0 items-center gap-2.5 text-right text-xs text-[var(--ink-muted)]'
                : 'hidden shrink-0 text-right text-xs text-[var(--ink-muted)] md:block'
            }
          >
            {announcementsAvailable ? (
              <AnnouncementBellButton
                unreadCount={unreadCount}
                onClick={() => openCenter(null)}
              />
            ) : null}
            <span className="hidden whitespace-nowrap md:inline">
              本地存储 · IndexedDB 离线保存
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
        className="relative z-20 mx-auto flex w-full max-w-7xl 2xl:max-w-[1440px] flex-1 flex-col px-4 pb-[max(2rem,env(safe-area-inset-bottom))] pt-5 sm:px-6 xl:border-x xl:border-[var(--line)]/45 xl:bg-[var(--bg-panel)]/35"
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

      <footer className="relative z-[1] border-t border-[var(--line)]/80 bg-[var(--bg-rail)]/70">
        <div className="mx-auto flex w-full max-w-7xl 2xl:max-w-[1440px] flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-4 py-3 text-xs text-[var(--ink-muted)] sm:px-6">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-manuscript">《血染钟楼复盘器》 · 说书人复盘工具</span>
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
          <span className="hidden sm:inline">本地存储 · IndexedDB 离线保存</span>
        </div>
      </footer>

      {announcementsAvailable && centerOpen ? (
        <AnnouncementCenterModal
          items={announcements}
          focusAnnouncementId={focusAnnouncementId}
          onClose={() => setCenterOpen(false)}
        />
      ) : null}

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
