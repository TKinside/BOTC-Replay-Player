import { useSearchParams } from 'react-router-dom'
import { LayoutGroup, motion } from 'motion/react'
import { useAuth } from '../hooks/useAuth'
import { useLocale } from '../hooks/useLocale'
import { useMotionEnabled } from '../hooks/useMotionLevel'
import {
  MOTION_SPRINGS,
  motionSpring,
  motionTransition,
} from '../lib/motionPrefs'
import { DraftingRuleDivider } from '../components/GrimoireOrnaments'
import { GrimoireSkeleton } from '../components/GrimoireSkeleton'
import { MyPublicMatchesTab } from '../components/social/public/MyPublicMatchesTab'
import { PublicMatchesFeedTab } from '../components/social/public/PublicMatchesFeedTab'
import { PublicPlazaAuthGate } from '../components/social/public/PublicPlazaAuthGate'
import { PublicStorytellersTab } from '../components/social/public/PublicStorytellersTab'

type PlazaTab = 'feed' | 'storytellers' | 'mine'

const PLAZA_TABS = [
  { id: 'feed', labelKey: 'common:publicPlaza.tabFeed' },
  { id: 'storytellers', labelKey: 'common:publicPlaza.tabStorytellers' },
  { id: 'mine', labelKey: 'common:publicPlaza.tabMine' },
] as const satisfies ReadonlyArray<{ id: PlazaTab; labelKey: string }>

function parseTab(raw: string | null): PlazaTab {
  if (raw === 'storytellers' || raw === 'mine') return raw
  return 'feed'
}

/** Dedicated `/public` plaza page aggregating public replays, storyteller directory, and owner publishing controls. */
export function PublicMatchesPage() {
  const { loading, authAvailable, user } = useAuth()
  const { t } = useLocale()
  const motionOn = useMotionEnabled()
  const [searchParams, setSearchParams] = useSearchParams()
  const activeTab = parseTab(searchParams.get('tab'))

  const handleSelectTab = (tab: PlazaTab) => {
    const next = new URLSearchParams(searchParams)
    if (tab === 'feed') next.delete('tab')
    else next.set('tab', tab)
    setSearchParams(next, { replace: true })
  }

  return (
    <div className="flex flex-col gap-3.5 sm:gap-5">
      <header className="flex flex-col justify-between gap-2 pt-0.5 sm:flex-row sm:items-end sm:gap-3 sm:pt-1">
        <div className="min-w-0">
          <h2 className="heading-page">{t('common:publicPlaza.title')}</h2>
          <p className="mt-1 text-xs text-[var(--ink-muted)]">
            {t('common:publicPlaza.subtitle')}
          </p>
        </div>
      </header>

      <DraftingRuleDivider />

      {loading ? (
        <GrimoireSkeleton variant="panel" label={t('common:loading.public')} />
      ) : !authAvailable || !user ? (
        <PublicPlazaAuthGate />
      ) : (
        <>
          <LayoutGroup id="public-plaza-tabs">
            <div
              role="tablist"
              aria-label={t('common:publicPlaza.tabsAria')}
              className="inline-flex w-fit flex-wrap rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-0.5"
            >
              {PLAZA_TABS.map((item) => {
                const active = activeTab === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-testid={`public-plaza-tab-${item.id}`}
                    onClick={() => handleSelectTab(item.id)}
                    className={`relative min-h-8 px-3.5 py-1 text-xs font-medium transition-colors ${
                      active
                        ? 'text-[var(--accent)]'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {active ? (
                      <motion.span
                        layoutId="public-plaza-active-tab"
                        aria-hidden="true"
                        transition={motionSpring(motionOn, MOTION_SPRINGS.snappy)}
                        className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/60 bg-[var(--bg-elevated)]"
                      />
                    ) : null}
                    <span className="relative z-10">{t(item.labelKey)}</span>
                  </button>
                )
              })}
            </div>
          </LayoutGroup>

          <motion.div
            key={activeTab}
            role="tabpanel"
            initial={motionOn ? { opacity: 0, y: 6 } : false}
            animate={{ opacity: 1, y: 0 }}
            transition={motionTransition(motionOn, 0.18)}
          >
            {activeTab === 'feed' && <PublicMatchesFeedTab />}
            {activeTab === 'storytellers' && <PublicStorytellersTab />}
            {activeTab === 'mine' && <MyPublicMatchesTab />}
          </motion.div>
        </>
      )}
    </div>
  )
}

export default PublicMatchesPage
