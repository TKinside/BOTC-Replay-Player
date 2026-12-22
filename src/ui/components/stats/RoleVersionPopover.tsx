import { useRef, useState } from 'react'
import type { RoleStatRow, RoleVersionStatRow } from '@/lib/matchStats'
import { useLocale } from '../../hooks/useLocale'
import { formatPct } from '../../lib/echartsSetup'
import { GrimoirePopover } from '../motion/GrimoirePopover'
import { RoleIcon } from '../RoleIcon'

interface RoleVersionPopoverProps {
  row: RoleStatRow
  activeVersion: RoleVersionStatRow | undefined
  onSelectVersion: (versionKey: string | undefined) => void
}

function RoleVersionOptionRow({
  ver,
  active,
  sourceSep,
  onSelect,
}: {
  ver: RoleVersionStatRow
  active: boolean
  sourceSep: string
  onSelect: () => void
}) {
  const { t } = useLocale()
  const abilityText = ver.role.ability?.trim() || t('stats:roles.noAbility')

  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={active}
      data-testid={`role-version-opt-${ver.versionKey}`}
      onClick={onSelect}
      className={`flex w-full items-start gap-2 rounded-[2px] border px-2 py-1.5 text-left transition-colors touch-manipulation ${
        active
          ? 'border-[var(--brass)]/65 bg-[var(--bg-panel)]'
          : 'border-transparent hover:bg-[var(--bg-deep)]/65'
      }`}
    >
      <div className="mt-0.5 shrink-0">
        <RoleIcon role={ver.role} size={24} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-[var(--ink)]">
            <span className="truncate">{ver.label}</span>
            {active ? (
              <span
                aria-hidden="true"
                className="size-1.5 shrink-0 rotate-45 bg-[var(--accent)]"
              />
            ) : null}
          </span>
          <span className="shrink-0 text-[10px] text-[var(--ink-muted)] tabular-nums">
            {t('stats:roles.appearances', { count: ver.games })} ·{' '}
            {formatPct(ver.winRate)}
          </span>
        </div>
        {ver.sourceScripts.length > 1 ? (
          <p className="mt-0.5 truncate text-[10px] text-[var(--ink-muted)]">
            {t('stats:roles.sourcePrefix')}
            {ver.sourceScripts.join(sourceSep)}
          </p>
        ) : null}
        <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-[var(--ink-muted)]">
          {abilityText}
        </p>
      </div>
    </button>
  )
}

/** Per-card version switcher popover allowing in-place toggling between combined and individual role definitions. */
export function RoleVersionPopover({
  row,
  activeVersion,
  onSelectVersion,
}: RoleVersionPopoverProps) {
  const { locale, t } = useLocale()
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const sourceSep = locale === 'en' ? ', ' : '、'
  const isFiltered = activeVersion !== undefined
  const triggerLabel = activeVersion
    ? activeVersion.label
    : t('stats:roles.allVersions', { count: row.versions.length })

  function handleSelect(nextKey: string | undefined) {
    onSelectVersion(nextKey)
    setOpen(false)
  }

  return (
    <div className="flex min-w-0 items-center gap-1">
      <button
        ref={triggerRef}
        type="button"
        data-testid={`role-version-trigger-${row.groupKey}`}
        aria-label={t('stats:roles.versionPickerAria', { name: row.role.name })}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((cur) => !cur)}
        className={`inline-flex h-6 max-w-full min-w-0 items-center gap-1 rounded-[2px] border px-1.5 text-[10px] font-medium transition-colors touch-manipulation ${
          isFiltered || open
            ? 'border-[var(--brass)] bg-[var(--accent)]/8 text-[var(--accent)]'
            : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink-muted)] hover:border-[var(--brass)]/75 hover:text-[var(--ink)]'
        }`}
      >
        <span className="truncate">{triggerLabel}</span>
        <svg
          width="10"
          height="10"
          viewBox="0 0 12 12"
          fill="none"
          aria-hidden="true"
          className={`shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        >
          <path
            d="M3 4.5L6 7.5L9 4.5"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="square"
          />
        </svg>
      </button>

      {isFiltered ? (
        <button
          type="button"
          data-testid={`role-version-reset-${row.groupKey}`}
          aria-label={t('stats:roles.resetVersionAria', { name: row.role.name })}
          onClick={() => handleSelect(undefined)}
          className="inline-flex h-6 shrink-0 items-center rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-1.5 text-[10px] text-[var(--ink-muted)] transition-colors hover:border-[var(--brass)]/75 hover:text-[var(--ink)] touch-manipulation"
        >
          {t('stats:roles.resetVersion')}
        </button>
      ) : null}

      <GrimoirePopover
        open={open}
        onOpenChange={setOpen}
        triggerRef={triggerRef}
        align="left"
        widthClassName="w-72 sm:w-80 max-w-[calc(100vw-24px)]"
        role="menu"
        ariaLabel={t('stats:roles.versionMenuAria', { name: row.role.name })}
        testId={`role-version-menu-${row.groupKey}`}
      >
        <div className="flex flex-col gap-1">
          <button
            type="button"
            role="menuitemradio"
            aria-checked={!isFiltered}
            data-testid="role-version-opt-all"
            onClick={() => handleSelect(undefined)}
            className={`flex w-full flex-col gap-0.5 rounded-[2px] border px-2 py-1.5 text-left transition-colors touch-manipulation ${
              !isFiltered
                ? 'border-[var(--brass)]/65 bg-[var(--bg-panel)] text-[var(--ink)]'
                : 'border-transparent text-[var(--ink-muted)] hover:bg-[var(--bg-deep)]/65 hover:text-[var(--ink)]'
            }`}
          >
            <span className="flex items-center justify-between gap-2 text-xs font-semibold">
              <span className="truncate">{t('stats:roles.allVersionsMenu')}</span>
              {!isFiltered ? (
                <span
                  aria-hidden="true"
                  className="size-1.5 shrink-0 rotate-45 bg-[var(--accent)]"
                />
              ) : null}
            </span>
            <span className="text-[10px] font-normal text-[var(--ink-muted)] tabular-nums">
              {t('stats:roles.appearances', { count: row.games })} ·{' '}
              {t('stats:roles.winRate')} {formatPct(row.winRate)} ·{' '}
              {t('stats:roles.survival', { pct: formatPct(row.survivalRate) })}
            </span>
          </button>

          <div className="my-0.5 h-px bg-[var(--line)]/70" aria-hidden="true" />

          <div className="flex max-h-72 flex-col gap-0.5 overflow-y-auto">
            {row.versions.map((ver) => (
              <RoleVersionOptionRow
                key={ver.versionKey}
                ver={ver}
                active={activeVersion?.versionKey === ver.versionKey}
                sourceSep={sourceSep}
                onSelect={() => handleSelect(ver.versionKey)}
              />
            ))}
          </div>
        </div>
      </GrimoirePopover>
    </div>
  )
}
