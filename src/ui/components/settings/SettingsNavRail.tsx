import { LayoutGroup, motion } from 'motion/react'
import { useLocale } from '../../hooks/useLocale'
import {
  SETTINGS_SECTIONS,
  type SettingsSectionId,
} from '../../lib/settingsNav'
import { MOTION_SPRINGS, motionSpring } from '../../lib/motionPrefs'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { CopperLockIcon } from '../auth/FeatureUnlockGate'

function SettingsNavBadge({
  secId,
  shortcutConflictCount,
  hasCustomSeatingDefaults,
  customScriptCount,
  customAwardCount,
  awardsLocked,
  conflictTitle,
  customDotTitle,
}: {
  secId: SettingsSectionId
  shortcutConflictCount: number
  hasCustomSeatingDefaults: boolean
  customScriptCount: number
  customAwardCount: number
  awardsLocked: boolean
  conflictTitle: string
  customDotTitle: string
}) {
  if (secId === 'shortcuts' && shortcutConflictCount > 0) {
    return (
      <span
        title={conflictTitle}
        className="rounded-[2px] border border-[#B45309]/45 bg-[#FEF3C7] px-1.5 py-0.2 text-[10px] font-medium text-[#92400E] tabular-nums"
      >
        {shortcutConflictCount}
      </span>
    )
  }
  if (secId === 'seating' && hasCustomSeatingDefaults) {
    return (
      <span
        title={customDotTitle}
        aria-hidden="true"
        className="size-1.5 shrink-0 rotate-45 bg-[var(--brass)]"
      />
    )
  }
  if (secId === 'scripts' && customScriptCount > 0) {
    return (
      <span className="text-[10px] font-medium text-[var(--ink-muted)] tabular-nums">
        {customScriptCount}
      </span>
    )
  }
  if (secId === 'awards') {
    if (awardsLocked) {
      return <CopperLockIcon className="size-3 text-[var(--brass)] opacity-75" />
    }
    if (customAwardCount > 0) {
      return (
        <span className="text-[10px] font-medium text-[var(--ink-muted)] tabular-nums">
          {customAwardCount}
        </span>
      )
    }
  }
  return null
}

export function SettingsNavRail({
  activeSection,
  onSelectSection,
  shortcutConflictCount,
  hasCustomSeatingDefaults,
  customScriptCount,
  customAwardCount,
  awardsLocked = false,
  motionOn,
  onResetAll,
}: {
  activeSection: SettingsSectionId
  onSelectSection: (id: SettingsSectionId) => void
  shortcutConflictCount: number
  hasCustomSeatingDefaults: boolean
  customScriptCount: number
  customAwardCount: number
  awardsLocked?: boolean
  motionOn: boolean
  onResetAll: () => void
}) {
  const { t } = useLocale()
  const conflictTitle = t('settings:rail.conflictBadgeTitle')
  const customDotTitle = t('settings:rail.customDotTitle')

  return (
    <>
      {/* Mobile/Tablet (< xl): single-row horizontal scrollable 1px category strip */}
      <nav
        aria-label={t('settings:rail.ariaLabel')}
        className="grimoire-sheet xl:hidden"
      >
        <LayoutGroup id="settings-category-nav-mobile">
          <div
            role="tablist"
            aria-label={t('settings:rail.tablistAria')}
            className="no-scrollbar flex items-center gap-1 overflow-x-auto px-1.5 py-1.5"
          >
            {SETTINGS_SECTIONS.map((sec) => {
              const active = activeSection === sec.id
              return (
                <button
                  key={sec.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`mobile-settings-nav-${sec.id}`}
                  onClick={(e) => {
                    onSelectSection(sec.id)
                    e.currentTarget.scrollIntoView({
                      behavior: motionOn ? 'smooth' : 'auto',
                      block: 'nearest',
                      inline: 'center',
                    })
                  }}
                  className={`relative flex min-h-9 shrink-0 items-center gap-1.5 rounded-[2px] px-3 py-1.5 text-xs whitespace-nowrap transition-colors touch-manipulation ${
                    active
                      ? 'font-semibold text-[var(--accent)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {active ? (
                    <motion.span
                      layoutId="settings-nav-indicator-mobile"
                      data-testid="mobile-settings-nav-indicator"
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/60 bg-[var(--bg-panel)]"
                      transition={motionSpring(motionOn, MOTION_SPRINGS.smooth)}
                    >
                      <span className="absolute inset-x-2.5 bottom-0 h-[1.5px] bg-[var(--brass)]" />
                    </motion.span>
                  ) : null}
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    <span>{t(`settings:sections.${sec.id}.label`)}</span>
                    <SettingsNavBadge
                      secId={sec.id}
                      shortcutConflictCount={shortcutConflictCount}
                      hasCustomSeatingDefaults={hasCustomSeatingDefaults}
                      customScriptCount={customScriptCount}
                      customAwardCount={customAwardCount}
                      awardsLocked={awardsLocked}
                      conflictTitle={conflictTitle}
                      customDotTitle={customDotTitle}
                    />
                  </span>
                </button>
              )
            })}
          </div>
        </LayoutGroup>
      </nav>

      {/* Desktop (>= xl): 230px sticky left rail — layout preserved verbatim */}
      <aside
        aria-label={t('settings:rail.ariaLabel')}
        className="grimoire-sheet relative hidden p-3 xl:sticky xl:top-5 xl:block"
      >
        <TarotCornerBrackets />
        <div className="relative z-10 flex flex-col gap-3">
          <div className="flex items-center justify-between border-b border-[var(--line)]/80 px-2 pb-2">
            <span className="font-manuscript text-xs font-semibold tracking-[0.08em] text-[var(--brass)]">
              {t('settings:rail.heading')}
            </span>
            <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
              {t('settings:rail.count', { count: SETTINGS_SECTIONS.length })}
            </span>
          </div>

          <LayoutGroup id="settings-category-nav">
            <div
              role="tablist"
              aria-label={t('settings:rail.tablistAria')}
              className="grid grid-cols-1 gap-1"
            >
              {SETTINGS_SECTIONS.map((sec) => {
                const active = activeSection === sec.id
                return (
                  <button
                    key={sec.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-testid={`settings-nav-${sec.id}`}
                    onClick={() => onSelectSection(sec.id)}
                    className={`relative flex min-h-11 flex-col items-start justify-center rounded-[2px] px-3 py-2 text-left transition-colors touch-manipulation ${
                      active
                        ? 'text-[var(--ink)]'
                        : 'text-[var(--ink-muted)] hover:bg-[var(--bg-panel)]/70 hover:text-[var(--ink)]'
                    }`}
                  >
                    {active ? (
                      <motion.span
                        layoutId="settings-nav-indicator"
                        data-testid="settings-nav-indicator"
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/55 bg-[var(--bg-panel)]"
                        transition={motionSpring(motionOn, MOTION_SPRINGS.smooth)}
                      >
                        <span className="absolute inset-y-1.5 left-0 w-[2px] bg-[var(--brass)]" />
                        <span className="absolute top-1/2 -left-[2.5px] size-1.5 -translate-y-1/2 rotate-45 bg-[var(--accent)]" />
                      </motion.span>
                    ) : null}

                    <span className="relative z-10 flex w-full items-center justify-between gap-2 text-xs font-semibold">
                      <span className={active ? 'text-[var(--accent)]' : undefined}>
                        {t(`settings:sections.${sec.id}.label`)}
                      </span>
                      <SettingsNavBadge
                        secId={sec.id}
                        shortcutConflictCount={shortcutConflictCount}
                        hasCustomSeatingDefaults={hasCustomSeatingDefaults}
                        customScriptCount={customScriptCount}
                        customAwardCount={customAwardCount}
                        awardsLocked={awardsLocked}
                        conflictTitle={conflictTitle}
                        customDotTitle={customDotTitle}
                      />
                    </span>
                  </button>
                )
              })}
            </div>
          </LayoutGroup>

          <div className="border-t border-[var(--line)]/80 pt-2">
            <button
              type="button"
              onClick={onResetAll}
              className="btn-ghost min-h-8 w-full justify-center border border-[var(--line)]/75 text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink)]"
            >
              {t('settings:rail.resetAll')}
            </button>
          </div>
        </div>
      </aside>
    </>
  )
}
