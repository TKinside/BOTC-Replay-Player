import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { LayoutGroup, motion } from 'motion/react'
import type { SavedCustomScript } from '@/domain'
import type { AppLocale } from '@/i18n'
import {
  getOfficialEditionDisplayName,
  getOfficialEditionMeta,
  listOfficialEditionMeta,
  type OfficialEditionId,
} from '@/adapters/script/officialEditionMeta'
import type { HomeCareerSummary } from '@/lib/matchSummary'
import { describePlayerNameFormat } from '@/lib/quickAddPlayers'
import {
  groupSavedCustomScripts,
  normalizeScriptVersion,
  type SavedCustomScriptGroup,
} from '@/lib/scriptVersioning'
import { useLocale } from '../../hooks/useLocale'
import {
  getPlayerNameFormatConfig,
  hasCustomNewMatchDefaults,
  type AppSettings,
} from '../../lib/appSettings'
import {
  MOTION_SPRINGS,
  motionSpring,
} from '../../lib/motionPrefs'
import { resolveFolioBinding } from '../../lib/folioTheme'
import { requestOpeningPlayback } from '../../lib/openingIntro'
import { PinStarIcon } from '../DraftingIcons'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { CopperLockIcon } from '../auth/FeatureUnlockGate'
import { GrimoirePopover } from '../motion/GrimoirePopover'
import { CountUp } from '../stats/CountUp'

export type HomeLaunchScriptChoice =
  | { kind: 'official'; editionId: OfficialEditionId }
  | { kind: 'custom'; scriptId: string }

type PageTransitionHandler = (
  e: React.MouseEvent<HTMLAnchorElement>,
  to: string,
) => void

function buildCustomDefaultsSummary(
  settings: AppSettings,
  locale: AppLocale,
  t: ReturnType<typeof useLocale>['t'],
): string {
  if (!hasCustomNewMatchDefaults(settings)) return ''
  const parts: string[] = []
  if (settings.defaultSeatCount > 0) {
    parts.push(t('home:rail.seatCount', { count: settings.defaultSeatCount }))
  }
  const nameFormat = getPlayerNameFormatConfig(settings)
  if (settings.defaultPlayerNameTemplate !== 'x-hao-player') {
    parts.push(describePlayerNameFormat(nameFormat, locale))
  }
  if (settings.initialPhaseMode !== 'setup-only') {
    parts.push(
      t(`home:rail.initialPhaseLabels.${settings.initialPhaseMode}`),
    )
  }
  return parts.join(' · ')
}

export function resolveSelectedScriptLabel(
  selectedScript: HomeLaunchScriptChoice,
  customScripts: readonly SavedCustomScript[],
  locale: AppLocale,
): string {
  if (selectedScript.kind === 'custom') {
    const chosen = customScripts.find((s) => s.id === selectedScript.scriptId)
    if (chosen) {
      const ver = normalizeScriptVersion(chosen.version ?? chosen.snapshot.version)
      return ver ? `${chosen.name} · ${ver}` : chosen.name
    }
  } else {
    const edition = getOfficialEditionMeta(selectedScript.editionId)
    if (edition) {
      return getOfficialEditionDisplayName(edition.id, locale)
    }
  }
  return getOfficialEditionDisplayName('tb', locale)
}

function resolveOfficialSpineColor(editionId: OfficialEditionId): string {
  switch (editionId) {
    case 'tb':
      return '#8E3B36'
    case 'bmr':
      return '#9C7A3C'
    case 'snv':
      return '#35536B'
    case 'ngj':
    case 'luf':
      return '#2F5A52'
    case 'all-roles':
      return '#4B4339'
  }
}

function HomeCustomScriptGroupRow({
  group,
  selectedScriptId,
  testIdPrefix,
  onSelectScript,
}: {
  group: SavedCustomScriptGroup
  selectedScriptId: string | undefined
  testIdPrefix: string
  onSelectScript: (scriptId: string) => void
}) {
  const { t } = useLocale()
  const [verOpen, setVerOpen] = useState(false)
  const verTriggerRef = useRef<HTMLButtonElement | null>(null)
  const selectedInGroup = group.versions.find((v) => v.id === selectedScriptId)
  const displayVersion = selectedInGroup ?? group.primary
  const active = Boolean(selectedInGroup)
  const spineColor = resolveFolioBinding(group.nameKey).spineBg
  const verLabel =
    normalizeScriptVersion(displayVersion.version ?? displayVersion.snapshot.version) ??
    t('home:rail.defaultVersion')

  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        aria-pressed={active}
        data-testid={`${testIdPrefix}-custom-script-${displayVersion.id}`}
        onClick={() => onSelectScript(displayVersion.id)}
        className={`folio-booklet-tile flex min-h-8 min-w-0 flex-1 items-center justify-between gap-2 overflow-hidden py-1 pr-2.5 pl-3.5 text-left text-xs touch-manipulation ${
          active
            ? 'border-[var(--brass)] bg-[var(--bg-panel)] font-semibold text-[var(--accent)]'
            : 'text-[var(--ink)]'
        }`}
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-[2.5px]"
          style={{ backgroundColor: spineColor }}
        />
        <span className="flex min-w-0 items-center gap-1.5">
          {group.primary.pinned ? (
            <PinStarIcon filled className="size-3 shrink-0 text-[var(--brass)]" />
          ) : null}
          <span className="truncate">{group.name}</span>
          {group.versionCount === 1 &&
          normalizeScriptVersion(
            displayVersion.version ?? displayVersion.snapshot.version,
          ) ? (
            <span className="shrink-0 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-1 py-0.2 text-[10px] font-normal text-[var(--ink-muted)]">
              {normalizeScriptVersion(
                displayVersion.version ?? displayVersion.snapshot.version,
              )}
            </span>
          ) : null}
        </span>
        <span className="shrink-0 text-[10px] text-[var(--ink-muted)] tabular-nums">
          {t('home:rail.rolesCount', { count: displayVersion.snapshot.roles.length })}
        </span>
      </button>

      {group.versionCount > 1 ? (
        <>
          <button
            ref={verTriggerRef}
            type="button"
            data-testid={`${testIdPrefix}-script-version-trigger-${group.nameKey}`}
            aria-label={t('home:rail.versionPickerAria', { name: group.name })}
            aria-haspopup="menu"
            aria-expanded={verOpen}
            onClick={() => setVerOpen((v) => !v)}
            className={`inline-flex min-h-8 shrink-0 items-center gap-1 rounded-[2px] border px-2 py-1 text-[11px] font-medium transition-colors touch-manipulation ${
              verOpen || active
                ? 'border-[var(--brass)]/75 bg-[var(--bg-panel)] text-[var(--ink)]'
                : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            <span className="max-w-[4.25rem] truncate">{verLabel}</span>
            <span aria-hidden="true" className="text-[9px] opacity-75">
              ▾
            </span>
          </button>

          <GrimoirePopover
            open={verOpen}
            onOpenChange={setVerOpen}
            triggerRef={verTriggerRef}
            align="right"
            widthClassName="w-52 max-w-[calc(100vw-24px)]"
            role="menu"
            ariaLabel={t('home:rail.versionMenuAria', { name: group.name })}
            testId={`${testIdPrefix}-script-version-menu-${group.nameKey}`}
          >
            <div className="flex max-h-56 flex-col gap-0.5 overflow-y-auto">
              {group.versions.map((verItem) => {
                const isVerSelected = verItem.id === displayVersion.id
                const vText =
                  normalizeScriptVersion(
                    verItem.version ?? verItem.snapshot.version,
                  ) ?? t('home:rail.defaultVersion')
                return (
                  <button
                    key={verItem.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={isVerSelected}
                    data-testid={`${testIdPrefix}-script-version-opt-${verItem.id}`}
                    onClick={() => {
                      onSelectScript(verItem.id)
                      setVerOpen(false)
                    }}
                    className={`flex min-h-8 w-full items-center justify-between gap-2 rounded-[2px] border px-2 py-1 text-left text-xs transition-colors touch-manipulation ${
                      isVerSelected
                        ? 'border-[var(--brass)]/55 bg-[var(--bg-panel)] font-medium text-[var(--ink)]'
                        : 'border-transparent text-[var(--ink-muted)] hover:bg-[var(--bg-deep)]/65 hover:text-[var(--ink)]'
                    }`}
                  >
                    <span className="min-w-0 truncate">{vText}</span>
                    <span className="shrink-0 text-[10px] text-[var(--ink-muted)] tabular-nums">
                      {t('home:rail.rolesCount', {
                        count: verItem.snapshot.roles.length,
                      })}
                    </span>
                  </button>
                )
              })}
            </div>
          </GrimoirePopover>
        </>
      ) : null}
    </div>
  )
}

export function HomeScriptSelector({
  selectedScript,
  onSelectScript,
  customScripts,
  motionOn,
  pageTransition,
  scopeId = 'home-script-source',
  testIdPrefix = 'home',
}: {
  selectedScript: HomeLaunchScriptChoice
  onSelectScript: (next: HomeLaunchScriptChoice) => void
  customScripts: readonly SavedCustomScript[]
  motionOn: boolean
  pageTransition: PageTransitionHandler
  scopeId?: string
  testIdPrefix?: string
}) {
  const { locale, t } = useLocale()
  const [sourceTab, setSourceTab] = useState<'official' | 'custom'>(() =>
    selectedScript.kind === 'custom' && customScripts.length > 0
      ? 'custom'
      : 'official',
  )
  const editions = listOfficialEditionMeta().map((ed) => ({
    ...ed,
    displayName: locale === 'en' ? ed.nameEn : ed.name,
  }))
  const standardEditions = editions.filter((e) => e.category === 'standard')
  const teensyEditions = editions.filter((e) => e.category === 'teensyville')
  const collectionEditions = editions.filter((e) => e.category === 'collection')

  const activeCustom =
    selectedScript.kind === 'custom'
      ? customScripts.find((s) => s.id === selectedScript.scriptId)
      : undefined
  const activeEditionMeta =
    selectedScript.kind === 'official'
      ? getOfficialEditionMeta(selectedScript.editionId)
      : undefined
  const activeEditionName = activeEditionMeta
    ? getOfficialEditionDisplayName(activeEditionMeta.id, locale)
    : undefined
  const activeCustomVer = activeCustom
    ? normalizeScriptVersion(activeCustom.version ?? activeCustom.snapshot.version)
    : undefined
  const summaryLabel = activeCustom
    ? `${activeCustom.name}${activeCustomVer ? ` · ${activeCustomVer}` : ''} · ${t('home:rail.rolesCount', { count: activeCustom.snapshot.roles.length })}`
    : activeEditionMeta && activeEditionName
      ? activeEditionMeta.category === 'collection'
        ? t('home:rail.editionCollection', {
            name: activeEditionName,
            core: activeEditionMeta.coreRoleCount,
            traveler: activeEditionMeta.travelerCount,
          })
        : activeEditionMeta.travelerCount > 0
          ? t('home:rail.editionWithTravelers', {
              name: activeEditionName,
              core: activeEditionMeta.coreRoleCount,
              traveler: activeEditionMeta.travelerCount,
            })
          : t('home:rail.editionTeensy', {
              name: activeEditionName,
              core: activeEditionMeta.coreRoleCount,
            })
      : getOfficialEditionDisplayName('tb', locale)

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-[var(--ink-muted)]">
          {t('home:rail.launchScript')}
        </span>
        <LayoutGroup id={scopeId}>
          <div
            role="tablist"
            aria-label={t('home:rail.launchScriptSourceAria')}
            className="inline-flex rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-0.5 text-[11px]"
          >
            {(
              [
                ['official', t('home:rail.tabOfficial', { count: editions.length })],
                ['custom', t('home:rail.tabCustom', { count: customScripts.length })],
              ] as const
            ).map(([tabId, label]) => {
              const active = sourceTab === tabId
              return (
                <button
                  key={tabId}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`${testIdPrefix}-script-tab-${tabId}`}
                  onClick={() => setSourceTab(tabId)}
                  className={`relative px-2 py-0.5 transition-colors touch-manipulation ${
                    active
                      ? 'font-semibold text-[var(--ink)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {active ? (
                    <motion.span
                      layoutId={`${scopeId}-pill`}
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/55 bg-[var(--bg-elevated)]"
                      transition={motionSpring(motionOn, MOTION_SPRINGS.smooth)}
                    />
                  ) : null}
                  <span className="relative z-10 tabular-nums">{label}</span>
                </button>
              )
            })}
          </div>
        </LayoutGroup>
      </div>

      {sourceTab === 'official' ? (
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-3 gap-2">
            {standardEditions.map((ed) => {
              const active =
                selectedScript.kind === 'official' &&
                selectedScript.editionId === ed.id
              return (
                <button
                  key={ed.id}
                  type="button"
                  aria-pressed={active}
                  title={ed.displayName}
                  data-testid={`${testIdPrefix}-official-script-${ed.id}`}
                  onClick={() =>
                    onSelectScript({ kind: 'official', editionId: ed.id })
                  }
                  className={`folio-booklet-tile min-h-8 truncate overflow-hidden py-1 pr-2 pl-3 text-center text-xs touch-manipulation ${
                    active
                      ? 'border-[var(--brass)] bg-[var(--bg-panel)] font-semibold text-[var(--accent)]'
                      : 'text-[var(--ink)]'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 left-0 w-[2.5px]"
                    style={{ backgroundColor: resolveOfficialSpineColor(ed.id) }}
                  />
                  {ed.displayName}
                </button>
              )
            })}
          </div>
          <div className="grid grid-cols-2 gap-2">
            {teensyEditions.map((ed) => {
              const active =
                selectedScript.kind === 'official' &&
                selectedScript.editionId === ed.id
              return (
                <button
                  key={ed.id}
                  type="button"
                  aria-pressed={active}
                  title={ed.displayName}
                  data-testid={`${testIdPrefix}-official-script-${ed.id}`}
                  onClick={() =>
                    onSelectScript({ kind: 'official', editionId: ed.id })
                  }
                  className={`folio-booklet-tile min-h-8 truncate overflow-hidden py-1 pr-2 pl-3 text-center text-xs touch-manipulation ${
                    active
                      ? 'border-[var(--brass)] bg-[var(--bg-panel)] font-semibold text-[var(--accent)]'
                      : 'text-[var(--ink)]'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 left-0 w-[2.5px]"
                    style={{ backgroundColor: resolveOfficialSpineColor(ed.id) }}
                  />
                  {ed.displayName}
                </button>
              )
            })}
          </div>
          {collectionEditions.length > 0 ? (
            <div className="grid grid-cols-1 gap-2">
              {collectionEditions.map((ed) => {
                const active =
                  selectedScript.kind === 'official' &&
                  selectedScript.editionId === ed.id
                return (
                  <button
                    key={ed.id}
                    type="button"
                    aria-pressed={active}
                    title={ed.displayName}
                    data-testid={`${testIdPrefix}-official-script-${ed.id}`}
                    onClick={() =>
                      onSelectScript({ kind: 'official', editionId: ed.id })
                    }
                    className={`folio-booklet-tile flex min-h-8 items-center justify-between gap-2 overflow-hidden py-1 pr-2.5 pl-3.5 text-xs touch-manipulation ${
                      active
                        ? 'border-[var(--brass)] bg-[var(--bg-panel)] font-semibold text-[var(--accent)]'
                        : 'text-[var(--ink)]'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 left-0 w-[2.5px]"
                      style={{
                        backgroundColor: resolveOfficialSpineColor(ed.id),
                      }}
                    />
                    <span className="truncate">{ed.displayName}</span>
                    <span className="shrink-0 text-[10px] font-normal text-[var(--ink-muted)] tabular-nums">
                      {t('home:rail.collectionCountBadge', {
                        count: ed.roleCount,
                      })}
                    </span>
                  </button>
                )
              })}
            </div>
          ) : null}
        </div>
      ) : customScripts.length === 0 ? (
        <div className="flex flex-col items-center gap-1.5 rounded-[2px] border border-dashed border-[var(--line)] bg-[var(--bg-panel)]/70 px-3 py-3 text-center">
          <p className="text-[11px] text-[var(--ink-muted)]">
            {t('home:rail.noCustomScripts')}
          </p>
          <Link
            to="/settings#script-library"
            onClick={(e) => pageTransition(e, '/settings#script-library')}
            className="text-[11px] font-medium text-[var(--accent)] underline-offset-2 hover:underline"
          >
            {t('home:rail.goImport')}
          </Link>
        </div>
      ) : (
        <div className="flex max-h-36 flex-col gap-1.5 overflow-y-auto pr-1">
          {groupSavedCustomScripts(customScripts).map((group) => (
            <HomeCustomScriptGroupRow
              key={group.nameKey}
              group={group}
              selectedScriptId={
                selectedScript.kind === 'custom'
                  ? selectedScript.scriptId
                  : undefined
              }
              testIdPrefix={testIdPrefix}
              onSelectScript={(scriptId) =>
                onSelectScript({ kind: 'custom', scriptId })
              }
            />
          ))}
        </div>
      )}

      <p className="truncate text-[11px] text-[var(--ink-muted)] tabular-nums">
        {t('home:rail.selectedSummary', { summary: summaryLabel })}
      </p>
    </div>
  )
}

function NewMatchDeskCard({
  settings,
  creating,
  selectedScript,
  onSelectScript,
  customScripts,
  motionOn,
  onCreateMatch,
  pageTransition,
}: {
  settings: AppSettings
  creating: boolean
  selectedScript: HomeLaunchScriptChoice
  onSelectScript: (next: HomeLaunchScriptChoice) => void
  customScripts: readonly SavedCustomScript[]
  motionOn: boolean
  onCreateMatch: () => void
  pageTransition: PageTransitionHandler
}) {
  const { locale, t } = useLocale()
  const customDefaultsActive = hasCustomNewMatchDefaults(settings)
  const customSummary = buildCustomDefaultsSummary(settings, locale, t)
  const seatDesc =
    settings.defaultSeatCount > 0
      ? t('home:rail.seatCount', { count: settings.defaultSeatCount })
      : t('home:rail.seatEmpty')
  const namingDesc = describePlayerNameFormat(
    getPlayerNameFormatConfig(settings),
    locale,
  )
  const phaseDesc = t(
    `home:rail.initialPhaseLabels.${settings.initialPhaseMode}` as const,
  )

  return (
    <section className="grimoire-sheet hidden p-4 xl:block">
      <TarotCornerBrackets />
      <div className="relative z-10 flex flex-col gap-3.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="heading-card flex items-center gap-1.5">
            <span aria-hidden="true" className="size-1.5 rotate-45 bg-[var(--accent)]" />
            {t('home:rail.newMatchTitle')}
          </h3>
          <Link
            to="/settings#seating-defaults"
            onClick={(e) => pageTransition(e, '/settings#seating-defaults')}
            className="text-[11px] font-medium text-[var(--accent)] underline-offset-2 hover:underline"
          >
            {t('home:rail.defaultSettings')}
          </Link>
        </div>

        <HomeScriptSelector
          selectedScript={selectedScript}
          onSelectScript={onSelectScript}
          customScripts={customScripts}
          motionOn={motionOn}
          pageTransition={pageTransition}
        />

        <button
          type="button"
          disabled={creating}
          onClick={onCreateMatch}
          data-testid="home-create-match-btn"
          className="btn-primary min-h-11 w-full px-4 py-2.5 text-sm shadow-xs"
        >
          {creating ? t('home:actions.creating') : t('home:actions.newMatch')}
        </button>

        <dl className="divide-y divide-[var(--line)]/75 border-t border-[var(--line)]/80 pt-1 text-xs">
          <div className="flex items-center justify-between gap-2 py-1.5">
            <dt className="text-[var(--ink-muted)]">{t('home:rail.defaultSeats')}</dt>
            <dd className="font-medium text-[var(--ink)] tabular-nums">{seatDesc}</dd>
          </div>
          <div className="flex items-center justify-between gap-2 py-1.5">
            <dt className="text-[var(--ink-muted)]">{t('home:rail.nameFormat')}</dt>
            <dd className="truncate font-medium text-[var(--ink)]">{namingDesc}</dd>
          </div>
          <div className="flex items-center justify-between gap-2 py-1.5">
            <dt className="text-[var(--ink-muted)]">{t('home:rail.initialPhase')}</dt>
            <dd className="font-medium text-[var(--ink)]">{phaseDesc}</dd>
          </div>
        </dl>

        {customDefaultsActive && customSummary ? (
          <p
            data-testid="new-match-defaults-summary"
            className="flex flex-wrap items-center justify-between gap-1.5 rounded-[2px] border border-[var(--brass)]/35 bg-[var(--bg-panel)] px-2.5 py-1.5 text-[11px] text-[var(--ink-muted)]"
          >
            <span>{t('home:rail.customDefaults', { summary: customSummary })}</span>
            <Link
              to="/settings#seating-defaults"
              onClick={(e) => pageTransition(e, '/settings#seating-defaults')}
              className="font-medium text-[var(--accent)] underline-offset-2 hover:underline"
            >
              {t('home:rail.adjust')}
            </Link>
          </p>
        ) : null}
      </div>
    </section>
  )
}

function CareerRulerCard({
  summaryStats,
  motionOn,
  pageTransition,
  statsLocked = false,
  canRegister = true,
  onOpenUnlock,
}: {
  summaryStats: HomeCareerSummary
  motionOn: boolean
  pageTransition: PageTransitionHandler
  statsLocked?: boolean
  canRegister?: boolean
  onOpenUnlock?: () => void
}) {
  const { t } = useLocale()
  if (statsLocked) {
    return (
      <section
        aria-label={t('home:rail.statsSummaryAria')}
        data-testid="home-rail-stats-locked"
        className="grimoire-sheet p-4"
      >
        <TarotCornerBrackets />
        <div className="relative z-10 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="heading-card flex items-center gap-1.5">
              <CopperLockIcon className="size-3.5 text-[var(--brass)]" />
              {t('home:rail.winRateTitle')}
            </h3>
            <Link
              to="/stats"
              onClick={(e) => pageTransition(e, '/stats')}
              className="text-[11px] font-medium text-[var(--crystal)] underline-offset-2 hover:underline"
            >
              {t('home:rail.lockedPreview')}
            </Link>
          </div>
          <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
            {summaryStats.totalMatches > 0
              ? t('home:rail.lockedWithCount', { count: summaryStats.totalMatches })
              : t('home:rail.lockedEmpty')}
          </p>
          <div
            aria-hidden="true"
            className="h-[2px] w-full overflow-hidden bg-[var(--line)]/65 opacity-60"
          >
            <div className="h-full w-1/2 bg-[#35536B]/55" />
          </div>
          {onOpenUnlock ? (
            <button
              type="button"
              data-testid="home-rail-stats-unlock-btn"
              onClick={onOpenUnlock}
              className="btn-secondary min-h-8 w-full px-3 py-1.5 text-xs"
            >
              {canRegister
                ? t('home:rail.lockedRegisterBtn')
                : t('home:rail.lockedLoginBtn')}
            </button>
          ) : null}
        </div>
      </section>
    )
  }

  const goodPct =
    summaryStats.goodWinRate !== null
      ? Math.round(summaryStats.goodWinRate * 100)
      : null
  const evilPct =
    summaryStats.evilWinRate !== null ? 100 - (goodPct ?? 0) : null

  return (
    <section aria-label={t('home:rail.statsSummaryAria')} className="grimoire-sheet p-4">
      <TarotCornerBrackets />
      <div className="relative z-10 flex flex-col gap-3.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="heading-card flex items-center gap-1.5">
            <span aria-hidden="true" className="size-1.5 rotate-45 bg-[var(--brass)]" />
            {t('home:rail.winRateTitle')}
          </h3>
          <Link
            to="/stats"
            onClick={(e) => pageTransition(e, '/stats')}
            className="text-[11px] font-medium text-[var(--crystal)] underline-offset-2 hover:underline"
          >
            {t('home:rail.details')}
          </Link>
        </div>

        <div className="grid grid-cols-2 gap-px border border-[var(--line)] bg-[var(--line)]">
          <div className="bg-[var(--bg-panel)]/75 px-3 py-2">
            <p className="text-[11px] text-[var(--ink-muted)]">{t('home:rail.totalMatches')}</p>
            <p className="font-manuscript text-base font-semibold text-[var(--ink)] tabular-nums">
              <CountUp value={summaryStats.totalMatches} />
            </p>
          </div>
          <div className="bg-[var(--bg-panel)]/75 px-3 py-2">
            <p className="text-[11px] text-[var(--ink-muted)]">{t('home:rail.finishedMatches')}</p>
            <p className="font-manuscript text-base font-semibold text-[var(--ink)] tabular-nums">
              <CountUp value={summaryStats.finishedMatches} />
            </p>
          </div>
          <div className="bg-[var(--bg-panel)]/75 px-3 py-2">
            <p className="text-[11px] text-[var(--ink-muted)]">{t('home:rail.players')}</p>
            <p className="font-manuscript text-base font-semibold text-[var(--ink)] tabular-nums">
              <CountUp value={summaryStats.uniquePlayerCount} />
            </p>
          </div>
          <div className="bg-[var(--bg-panel)]/75 px-3 py-2">
            <p className="text-[11px] text-[var(--ink-muted)]">{t('home:rail.scripts')}</p>
            <p className="font-manuscript text-base font-semibold text-[var(--ink)] tabular-nums">
              <CountUp value={summaryStats.uniqueScriptCount} />
            </p>
          </div>
        </div>

        {goodPct !== null && evilPct !== null ? (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between text-[11px] font-medium tabular-nums">
              <span className="text-[#35536B]">
                {t('home:rail.goodLine', { wins: summaryStats.goodWins, pct: goodPct })}
              </span>
              <span className="text-[#8E3B36]">
                {t('home:rail.evilLine', { wins: summaryStats.evilWins, pct: evilPct })}
              </span>
            </div>
            <div className="relative h-[2px] w-full overflow-hidden bg-[var(--line)]/65">
              <motion.div
                initial={false}
                animate={{ scaleX: goodPct / 100 }}
                transition={motionSpring(motionOn, MOTION_SPRINGS.gentle)}
                style={{ transformOrigin: 'left center' }}
                className="absolute inset-y-0 left-0 w-full bg-[#35536B]"
              />
              <motion.div
                initial={false}
                animate={{ scaleX: evilPct / 100 }}
                transition={motionSpring(motionOn, MOTION_SPRINGS.gentle)}
                style={{ transformOrigin: 'right center' }}
                className="absolute inset-y-0 right-0 w-full bg-[#8E3B36]"
              />
            </div>
          </div>
        ) : (
          <p className="text-xs text-[var(--ink-muted)]">
            {t('home:rail.noFinished')}
          </p>
        )}
      </div>
    </section>
  )
}

function QuickUtilitiesCard({
  motionOn,
  creating,
  customScriptCount,
  feedbackAvailable,
  featuresLocked = false,
  pageTransition,
  onTrySampleMatch,
  onOpenFeedback,
}: {
  motionOn: boolean
  creating: boolean
  customScriptCount: number
  feedbackAvailable?: boolean
  featuresLocked?: boolean
  pageTransition: PageTransitionHandler
  onTrySampleMatch: () => void
  onOpenFeedback?: () => void
}) {
  const { t } = useLocale()
  return (
    <section className="grimoire-sheet hidden p-4 xl:block">
      <TarotCornerBrackets />
      <div className="relative z-10 flex flex-col gap-2.5">
        <h3 className="heading-card flex items-center gap-1.5">
          <span aria-hidden="true" className="size-1.5 rotate-45 bg-[var(--crystal)]" />
          {t('home:rail.quickLinks')}
        </h3>
        <div className="flex flex-col divide-y divide-[var(--line)]/75 text-xs">
          <button
            type="button"
            disabled={creating}
            data-testid="home-quick-guide-btn"
            onClick={onTrySampleMatch}
            className="flex min-h-9 items-center justify-between py-1.5 text-left text-[var(--ink)] transition-colors hover:text-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50 touch-manipulation"
          >
            <span>{t('home:rail.onboardingGuide')}</span>
            <span className="text-[11px] font-medium text-[var(--accent-soft)]">
              {t('home:rail.onboardingAction')}
            </span>
          </button>
          <Link
            to="/import"
            data-testid="home-quick-import-btn"
            onClick={(e) => pageTransition(e, '/import')}
            className="flex min-h-9 items-center justify-between py-1.5 text-[var(--ink)] transition-colors hover:text-[var(--accent)] touch-manipulation"
          >
            <span className="inline-flex items-center gap-1.5">
              <span>{t('home:rail.importReplays')}</span>
              {featuresLocked ? (
                <CopperLockIcon className="size-3 text-[var(--brass)] opacity-75" />
              ) : null}
            </span>
            <span className="text-[11px] font-medium text-[var(--crystal)]">
              {t('home:rail.importReplaysAction')}
            </span>
          </Link>
          <Link
            to="/settings#script-library"
            onClick={(e) => pageTransition(e, '/settings#script-library')}
            className="flex min-h-9 items-center justify-between py-1.5 text-[var(--ink)] transition-colors hover:text-[var(--accent)] touch-manipulation"
          >
            <span>{t('home:rail.myScripts')}</span>
            <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
              {customScriptCount > 0
                ? t('home:rail.myScriptsCount', { count: customScriptCount })
                : t('home:rail.manageScripts')}
            </span>
          </Link>
          <Link
            to="/settings#settings-backup-heading"
            onClick={(e) => pageTransition(e, '/settings#settings-backup-heading')}
            className="flex min-h-9 items-center justify-between py-1.5 text-[var(--ink)] transition-colors hover:text-[var(--accent)] touch-manipulation"
          >
            <span>{t('home:rail.backupRestore')}</span>
            <span className="text-[var(--ink-muted)]">→</span>
          </Link>
          <Link
            to="/settings#export-style"
            onClick={(e) => pageTransition(e, '/settings#export-style')}
            className="flex min-h-9 items-center justify-between py-1.5 text-[var(--ink)] transition-colors hover:text-[var(--accent)] touch-manipulation"
          >
            <span>{t('home:rail.exportStyle')}</span>
            <span className="text-[var(--ink-muted)]">→</span>
          </Link>
          <button
            type="button"
            disabled={!motionOn}
            data-testid="home-replay-opening-btn"
            onClick={() => requestOpeningPlayback()}
            className="flex min-h-9 items-center justify-between py-1.5 text-left text-[var(--ink)] transition-colors hover:text-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50 touch-manipulation"
          >
            <span>{t('home:rail.openingAnim')}</span>
            <span className="text-[11px] text-[var(--ink-muted)]">
              {motionOn ? t('common:actions.preview') : t('home:rail.motionOff')}
            </span>
          </button>
          {feedbackAvailable && onOpenFeedback ? (
            <button
              type="button"
              data-testid="home-quick-feedback-btn"
              onClick={onOpenFeedback}
              className="flex min-h-9 items-center justify-between py-1.5 text-left text-[var(--ink)] transition-colors hover:text-[var(--accent)] touch-manipulation"
            >
              <span>{t('home:rail.feedback')}</span>
              <span className="text-[11px] font-medium text-[var(--crystal)]">
                {t('home:rail.feedbackAction')}
              </span>
            </button>
          ) : null}
        </div>
      </div>
    </section>
  )
}

export function StorytellerHomeRail({
  settings,
  creating,
  selectedScript,
  onSelectScript,
  customScripts,
  summaryStats,
  motionOn,
  feedbackAvailable,
  statsLocked = false,
  canRegister = true,
  onOpenUnlock,
  onCreateMatch,
  onTrySampleMatch,
  onOpenFeedback,
  pageTransition,
}: {
  settings: AppSettings
  creating: boolean
  selectedScript: HomeLaunchScriptChoice
  onSelectScript: (next: HomeLaunchScriptChoice) => void
  customScripts: readonly SavedCustomScript[]
  summaryStats: HomeCareerSummary
  motionOn: boolean
  feedbackAvailable?: boolean
  statsLocked?: boolean
  canRegister?: boolean
  onOpenUnlock?: () => void
  onCreateMatch: () => void
  onTrySampleMatch: () => void
  onOpenFeedback?: () => void
  pageTransition: PageTransitionHandler
}) {
  const { t } = useLocale()
  return (
    <aside
      aria-label={t('home:rail.ariaLabel')}
      className="flex flex-col gap-4 xl:sticky xl:top-5"
    >
      <NewMatchDeskCard
        settings={settings}
        creating={creating}
        selectedScript={selectedScript}
        onSelectScript={onSelectScript}
        customScripts={customScripts}
        motionOn={motionOn}
        onCreateMatch={onCreateMatch}
        pageTransition={pageTransition}
      />
      <CareerRulerCard
        summaryStats={summaryStats}
        motionOn={motionOn}
        pageTransition={pageTransition}
        statsLocked={statsLocked}
        canRegister={canRegister}
        onOpenUnlock={onOpenUnlock}
      />
      <QuickUtilitiesCard
        motionOn={motionOn}
        creating={creating}
        customScriptCount={customScripts.length}
        feedbackAvailable={feedbackAvailable}
        featuresLocked={statsLocked}
        pageTransition={pageTransition}
        onTrySampleMatch={onTrySampleMatch}
        onOpenFeedback={onOpenFeedback}
      />
    </aside>
  )
}
