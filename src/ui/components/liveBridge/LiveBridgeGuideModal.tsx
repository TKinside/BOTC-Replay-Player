import { useEffect, useState } from 'react'
import {
  AnimatePresence,
  LayoutGroup,
  motion,
  useIsPresent,
} from 'motion/react'
import { useLocale } from '../../hooks/useLocale'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import {
  MOTION_SPRINGS,
  motionExitTransition,
  motionSpring,
  motionTransition,
} from '../../lib/motionPrefs'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { GrimoireDialogSurface } from '../motion/GrimoireDialog'

export type LiveBridgeGuideSectionId =
  | 'prep'
  | 'install'
  | 'connect'
  | 'play'
  | 'script'
  | 'troubleshoot'

export interface LiveBridgeGuideModalProps {
  open: boolean
  onClose: () => void
  initialSection?: LiveBridgeGuideSectionId
}

const GUIDE_SECTIONS = [
  {
    id: 'prep',
    numeral: '01',
    accent: 'crystal',
    tabKey: 'liveBridge.guide.sections.prep.tab',
    titleKey: 'liveBridge.guide.sections.prep.title',
    summaryKey: 'liveBridge.guide.sections.prep.summary',
    tipKey: 'liveBridge.guide.sections.prep.tip',
    items: [
      {
        id: 'browser',
        titleKey: 'liveBridge.guide.sections.prep.items.browser.title',
        bodyKey: 'liveBridge.guide.sections.prep.items.browser.body',
      },
      {
        id: 'account',
        titleKey: 'liveBridge.guide.sections.prep.items.account.title',
        bodyKey: 'liveBridge.guide.sections.prep.items.account.body',
      },
      {
        id: 'storyteller',
        titleKey: 'liveBridge.guide.sections.prep.items.storyteller.title',
        bodyKey: 'liveBridge.guide.sections.prep.items.storyteller.body',
      },
    ],
  },
  {
    id: 'install',
    numeral: '02',
    accent: 'brass',
    tabKey: 'liveBridge.guide.sections.install.tab',
    titleKey: 'liveBridge.guide.sections.install.title',
    summaryKey: 'liveBridge.guide.sections.install.summary',
    tipKey: 'liveBridge.guide.sections.install.tip',
    items: [
      {
        id: 'download',
        titleKey: 'liveBridge.guide.sections.install.items.download.title',
        bodyKey: 'liveBridge.guide.sections.install.items.download.body',
      },
      {
        id: 'load',
        titleKey: 'liveBridge.guide.sections.install.items.load.title',
        bodyKey: 'liveBridge.guide.sections.install.items.load.body',
      },
      {
        id: 'refresh',
        titleKey: 'liveBridge.guide.sections.install.items.refresh.title',
        bodyKey: 'liveBridge.guide.sections.install.items.refresh.body',
      },
      {
        id: 'userscript',
        titleKey: 'liveBridge.guide.sections.install.items.userscript.title',
        bodyKey: 'liveBridge.guide.sections.install.items.userscript.body',
      },
    ],
  },
  {
    id: 'connect',
    numeral: '03',
    accent: 'crystal',
    tabKey: 'liveBridge.guide.sections.connect.tab',
    titleKey: 'liveBridge.guide.sections.connect.title',
    summaryKey: 'liveBridge.guide.sections.connect.summary',
    tipKey: 'liveBridge.guide.sections.connect.tip',
    items: [
      {
        id: 'direct',
        titleKey: 'liveBridge.guide.sections.connect.items.direct.title',
        bodyKey: 'liveBridge.guide.sections.connect.items.direct.body',
      },
      {
        id: 'pairCode',
        titleKey: 'liveBridge.guide.sections.connect.items.pairCode.title',
        bodyKey: 'liveBridge.guide.sections.connect.items.pairCode.body',
      },
      {
        id: 'entry',
        titleKey: 'liveBridge.guide.sections.connect.items.entry.title',
        bodyKey: 'liveBridge.guide.sections.connect.items.entry.body',
      },
    ],
  },
  {
    id: 'play',
    numeral: '04',
    accent: 'accent',
    tabKey: 'liveBridge.guide.sections.play.tab',
    titleKey: 'liveBridge.guide.sections.play.title',
    summaryKey: 'liveBridge.guide.sections.play.summary',
    tipKey: 'liveBridge.guide.sections.play.tip',
    items: [
      {
        id: 'guided',
        titleKey: 'liveBridge.guide.sections.play.items.guided.title',
        bodyKey: 'liveBridge.guide.sections.play.items.guided.body',
      },
      {
        id: 'modes',
        titleKey: 'liveBridge.guide.sections.play.items.modes.title',
        bodyKey: 'liveBridge.guide.sections.play.items.modes.body',
      },
      {
        id: 'debounce',
        titleKey: 'liveBridge.guide.sections.play.items.debounce.title',
        bodyKey: 'liveBridge.guide.sections.play.items.debounce.body',
      },
    ],
  },
  {
    id: 'script',
    numeral: '05',
    accent: 'brass',
    tabKey: 'liveBridge.guide.sections.script.tab',
    titleKey: 'liveBridge.guide.sections.script.title',
    summaryKey: 'liveBridge.guide.sections.script.summary',
    tipKey: 'liveBridge.guide.sections.script.tip',
    items: [
      {
        id: 'autoRead',
        titleKey: 'liveBridge.guide.sections.script.items.autoRead.title',
        bodyKey: 'liveBridge.guide.sections.script.items.autoRead.body',
      },
      {
        id: 'quickActions',
        titleKey: 'liveBridge.guide.sections.script.items.quickActions.title',
        bodyKey: 'liveBridge.guide.sections.script.items.quickActions.body',
      },
    ],
  },
  {
    id: 'troubleshoot',
    numeral: '06',
    accent: 'accent',
    tabKey: 'liveBridge.guide.sections.troubleshoot.tab',
    titleKey: 'liveBridge.guide.sections.troubleshoot.title',
    summaryKey: 'liveBridge.guide.sections.troubleshoot.summary',
    tipKey: 'liveBridge.guide.sections.troubleshoot.tip',
    items: [
      {
        id: 'noExt',
        titleKey: 'liveBridge.guide.sections.troubleshoot.items.noExt.title',
        bodyKey: 'liveBridge.guide.sections.troubleshoot.items.noExt.body',
      },
      {
        id: 'spectator',
        titleKey: 'liveBridge.guide.sections.troubleshoot.items.spectator.title',
        bodyKey: 'liveBridge.guide.sections.troubleshoot.items.spectator.body',
      },
      {
        id: 'conflict',
        titleKey: 'liveBridge.guide.sections.troubleshoot.items.conflict.title',
        bodyKey: 'liveBridge.guide.sections.troubleshoot.items.conflict.body',
      },
      {
        id: 'reconnect',
        titleKey: 'liveBridge.guide.sections.troubleshoot.items.reconnect.title',
        bodyKey: 'liveBridge.guide.sections.troubleshoot.items.reconnect.body',
      },
    ],
  },
] as const

type GuideAccent = (typeof GUIDE_SECTIONS)[number]['accent']

const ACCENT_DOT_CLASS: Record<GuideAccent, string> = {
  crystal: 'bg-[var(--crystal)]',
  brass: 'bg-[var(--brass)]',
  accent: 'bg-[var(--accent)]',
}

function LiveBridgeGuideContent({
  initialSection = 'prep',
  onClose,
}: {
  initialSection?: LiveBridgeGuideSectionId
  onClose: () => void
}) {
  const { t } = useLocale('editor')
  const motionOn = useMotionEnabled()
  const isPresent = useIsPresent()
  const [activeSection, setActiveSection] =
    useState<LiveBridgeGuideSectionId>(initialSection)

  useEffect(() => {
    if (!isPresent) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [isPresent, onClose])

  const activeIndex = Math.max(
    0,
    GUIDE_SECTIONS.findIndex((sec) => sec.id === activeSection),
  )
  const currentSpec = GUIDE_SECTIONS[activeIndex] ?? GUIDE_SECTIONS[0]
  const hasPrev = activeIndex > 0
  const hasNext = activeIndex < GUIDE_SECTIONS.length - 1

  function handleSelectSection(id: LiveBridgeGuideSectionId) {
    if (!isPresent) return
    setActiveSection(id)
  }

  function handleClose() {
    if (!isPresent) return
    onClose()
  }

  return (
    <div className="relative z-10 flex min-h-0 flex-1 flex-col">
      {/* Header */}
      <div className="shrink-0 border-b border-[var(--line)] bg-[var(--bg-panel)] px-5 py-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold tracking-[0.14em] text-[var(--brass)] uppercase">
              {t('liveBridge.guide.eyebrow')}
            </p>
            <h3
              id="live-bridge-guide-title"
              className="font-manuscript mt-0.5 text-lg font-semibold text-[var(--ink)]"
            >
              {t('liveBridge.guide.title')}
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]">
              {t('liveBridge.guide.subtitle')}
            </p>
          </div>
          <button
            type="button"
            data-testid="live-bridge-guide-close-btn"
            onClick={handleClose}
            aria-label={t('liveBridge.guide.closeAria')}
            className="btn-ghost min-h-8 shrink-0 px-2 text-xs text-[var(--ink-muted)]"
          >
            ✕
          </button>
        </div>

        {/* Quick-Jump Section Tabs (isolated LayoutGroup) */}
        <LayoutGroup id="live-bridge-guide-tabs">
          <div
            role="tablist"
            aria-label={t('liveBridge.guide.tabsAria')}
            className="mt-3 grid grid-cols-2 gap-1.5 border-t border-[var(--line)]/75 pt-2.5 sm:grid-cols-3 lg:grid-cols-6"
          >
            {GUIDE_SECTIONS.map((sec) => {
              const active = sec.id === activeSection
              return (
                <button
                  key={sec.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`live-bridge-guide-tab-${sec.id}`}
                  onClick={() => handleSelectSection(sec.id)}
                  className={`relative flex min-h-8 items-center justify-center gap-1 rounded-[2px] border px-1.5 py-1 text-[11px] whitespace-nowrap transition-colors ${
                    active
                      ? 'border-[var(--brass)]/75 bg-[var(--bg-elevated)] font-semibold text-[var(--ink)]'
                      : 'border-[var(--line)]/70 bg-transparent text-[var(--ink-muted)] hover:border-[var(--brass)]/45 hover:text-[var(--ink)]'
                  }`}
                >
                  <motion.span
                    layout="position"
                    className="shrink-0 font-mono text-[10px] text-[var(--brass)] tabular-nums"
                  >
                    {sec.numeral}
                  </motion.span>
                  <motion.span layout="position" className="whitespace-nowrap">
                    {t(sec.tabKey)}
                  </motion.span>
                  {active ? (
                    <motion.span
                      layoutId="live-bridge-guide-tab-indicator"
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-1.5 bottom-0 h-[2px] bg-[var(--accent)]"
                      transition={motionSpring(motionOn, MOTION_SPRINGS.smooth)}
                    />
                  ) : null}
                </button>
              )
            })}
          </div>
        </LayoutGroup>
      </div>

      {/* Scrollable Section Body */}
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.section
            key={currentSpec.id}
            data-testid={`live-bridge-guide-panel-${currentSpec.id}`}
            role="tabpanel"
            initial={motionOn ? { opacity: 0, y: 5 } : false}
            animate={{ opacity: 1, y: 0 }}
            exit={
              motionOn
                ? {
                    opacity: 0,
                    y: -4,
                    pointerEvents: 'none',
                    transition: motionExitTransition(true, 0.13),
                  }
                : { opacity: 0, pointerEvents: 'none' }
            }
            transition={motionTransition(motionOn, 0.18)}
            className="flex flex-col gap-3"
          >
            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 shrink-0 rounded-[2px] border border-[var(--brass)]/75 bg-[var(--bg-panel)] px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-[var(--brass)] tabular-nums">
                {currentSpec.numeral}
              </span>
              <div className="min-w-0">
                <h4 className="text-sm font-semibold text-[var(--ink)]">
                  {t(currentSpec.titleKey)}
                </h4>
                <p className="mt-0.5 text-xs leading-relaxed text-[var(--ink-muted)]">
                  {t(currentSpec.summaryKey)}
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              {currentSpec.items.map((item) => (
                <article
                  key={item.id}
                  className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-3.5 py-2.5"
                >
                  <div className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className={`size-1.5 shrink-0 rotate-45 ${ACCENT_DOT_CLASS[currentSpec.accent]}`}
                    />
                    <h5 className="text-xs font-semibold text-[var(--ink)]">
                      {t(item.titleKey)}
                    </h5>
                  </div>
                  <p className="mt-1 pl-3.5 text-xs leading-relaxed text-[var(--ink-muted)]">
                    {t(item.bodyKey)}
                  </p>
                </article>
              ))}
            </div>

            <div className="rounded-[2px] border border-[var(--brass)]/65 bg-[var(--bg-panel)]/70 px-3.5 py-2.5 text-xs leading-relaxed text-[var(--ink)]">
              {t(currentSpec.tipKey)}
            </div>
          </motion.section>
        </AnimatePresence>
      </div>

      {/* Footer Navigation */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] bg-[var(--bg-panel)] px-5 py-3">
        <div className="flex items-center gap-2">
          <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
            {currentSpec.numeral} / 0{GUIDE_SECTIONS.length}
          </span>
          <button
            type="button"
            disabled={!hasPrev}
            data-testid="live-bridge-guide-prev-btn"
            onClick={() => {
              if (hasPrev) {
                handleSelectSection(GUIDE_SECTIONS[activeIndex - 1].id)
              }
            }}
            className="btn-secondary min-h-8 px-2.5 text-xs disabled:opacity-45"
          >
            {t('liveBridge.guide.prevBtn')}
          </button>
          <button
            type="button"
            disabled={!hasNext}
            data-testid="live-bridge-guide-next-btn"
            onClick={() => {
              if (hasNext) {
                handleSelectSection(GUIDE_SECTIONS[activeIndex + 1].id)
              }
            }}
            className="btn-secondary min-h-8 px-2.5 text-xs disabled:opacity-45"
          >
            {t('liveBridge.guide.nextBtn')}
          </button>
        </div>
        <button
          type="button"
          data-testid="live-bridge-guide-done-btn"
          onClick={handleClose}
          className="btn-primary min-h-8 px-4 text-xs"
        >
          {t('liveBridge.guide.doneBtn')}
        </button>
      </div>
    </div>
  )
}

export function LiveBridgeGuideModal({
  open,
  onClose,
  initialSection = 'prep',
}: LiveBridgeGuideModalProps) {
  return (
    <AnimatePresence>
      {open ? (
        <GrimoireDialogSurface
          key="live-bridge-guide-modal"
          variant="center"
          zIndexClass="z-[60]"
          testId="live-bridge-guide-modal"
          backdropTestId="live-bridge-guide-backdrop"
          ariaLabelledBy="live-bridge-guide-title"
          onBackdropClick={onClose}
          panelClassName="relative flex max-h-[min(86vh,46rem)] w-full max-w-3xl flex-col overflow-hidden rounded-[2px] border border-[var(--brass)]/75 bg-[var(--bg-elevated)]"
        >
          <TarotCornerBrackets ornate />
          <LiveBridgeGuideContent
            initialSection={initialSection}
            onClose={onClose}
          />
        </GrimoireDialogSurface>
      ) : null}
    </AnimatePresence>
  )
}
