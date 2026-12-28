import { useRef, useState } from 'react'
import { GrimoirePopover } from '../motion/GrimoirePopover'

export interface StatsFilterOption<T extends string | number> {
  value: T
  label: string
}

function StatsFilterPopoverMenu<T extends string | number>({
  open,
  onOpenChange,
  triggerRef,
  ariaLabel,
  menuTestId,
  value,
  options,
  showSearch,
  query,
  onQueryChange,
  searchPlaceholder,
  searchEmptyText,
  onSelect,
}: {
  open: boolean
  onOpenChange: (next: boolean) => void
  triggerRef: React.RefObject<HTMLButtonElement | null>
  ariaLabel: string
  menuTestId: string
  value: T
  options: readonly StatsFilterOption<T>[]
  showSearch: boolean
  query: string
  onQueryChange: (next: string) => void
  searchPlaceholder?: string
  searchEmptyText?: string
  onSelect: (next: T) => void
}) {
  return (
    <GrimoirePopover
      open={open}
      onOpenChange={onOpenChange}
      triggerRef={triggerRef}
      align="left"
      widthClassName="w-56 max-w-[calc(100vw-24px)]"
      role="menu"
      ariaLabel={ariaLabel}
      testId={menuTestId}
    >
      <div className="flex flex-col gap-1">
        {showSearch ? (
          <input
            type="search"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className="min-h-8 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-1 text-xs text-[var(--ink)] placeholder:text-[var(--ink-muted)]/75 focus:border-[var(--brass)] focus:outline-none"
          />
        ) : null}
        <div className="flex max-h-60 flex-col gap-0.5 overflow-y-auto">
          {options.length === 0 ? (
            <p className="px-2 py-2 text-center text-[11px] text-[var(--ink-muted)]">
              {searchEmptyText}
            </p>
          ) : (
            options.map((opt) => {
              const active = opt.value === value
              const optSuffix = String(opt.value) || 'all'
              return (
                <button
                  key={optSuffix}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  data-testid={`${menuTestId}-opt-${optSuffix}`}
                  onClick={() => onSelect(opt.value)}
                  className={`flex min-h-8 w-full items-center justify-between gap-2 rounded-[2px] border px-2 py-1 text-left text-xs transition-colors touch-manipulation ${
                    active
                      ? 'border-[var(--brass)]/55 bg-[var(--bg-panel)] font-medium text-[var(--ink)]'
                      : 'border-transparent text-[var(--ink-muted)] hover:bg-[var(--bg-deep)]/65 hover:text-[var(--ink)]'
                  }`}
                >
                  <span className="min-w-0 truncate">{opt.label}</span>
                  {active ? (
                    <span
                      aria-hidden="true"
                      className="size-1.5 shrink-0 rotate-45 bg-[var(--accent)]"
                    />
                  ) : null}
                </button>
              )
            })
          )}
        </div>
      </div>
    </GrimoirePopover>
  )
}

/** Shared copperplate popover selector used by personal and global stats filter bars. */
export function StatsFilterSelectPopover<T extends string | number>({
  label,
  ariaLabel,
  value,
  options,
  isActiveFilter,
  triggerTestId,
  menuTestId,
  searchable = false,
  searchPlaceholder,
  searchEmptyText,
  onChange,
}: {
  label: string
  ariaLabel: string
  value: T
  options: readonly StatsFilterOption<T>[]
  isActiveFilter: boolean
  triggerTestId: string
  menuTestId: string
  searchable?: boolean
  searchPlaceholder?: string
  searchEmptyText?: string
  onChange: (next: T) => void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const activeOption = options.find((opt) => opt.value === value) ?? options[0]
  const showSearch = searchable && options.length > 6
  const normalizedQuery = query.trim().toLowerCase()
  const filteredOptions =
    showSearch && normalizedQuery
      ? options.filter((opt) => opt.label.toLowerCase().includes(normalizedQuery))
      : options

  function handleOpenChange(nextOpen: boolean) {
    setOpen(nextOpen)
    if (!nextOpen) setQuery('')
  }

  return (
    <div className="flex min-w-0 items-center gap-1.5 text-xs text-[var(--ink-muted)]">
      <span className="shrink-0">{label}</span>
      <button
        ref={triggerRef}
        type="button"
        data-testid={triggerTestId}
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => handleOpenChange(!open)}
        className={`inline-flex min-h-8 min-w-0 flex-1 items-center justify-between gap-1.5 rounded-[2px] border px-2 py-1 text-left text-xs font-medium text-[var(--ink)] transition-colors sm:min-h-9 sm:flex-initial sm:px-2.5 touch-manipulation ${
          isActiveFilter || open
            ? 'border-[var(--brass)]/80 bg-[var(--bg-elevated)]'
            : 'border-[var(--line)] bg-[var(--bg-deep)] hover:border-[var(--brass)]/70'
        }`}
      >
        <span className="min-w-0 truncate">{activeOption?.label ?? ''}</span>
        <svg
          width="12"
          height="12"
          viewBox="0 0 12 12"
          fill="none"
          aria-hidden="true"
          className={`shrink-0 text-[var(--ink-muted)] transition-transform duration-150 ${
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

      <StatsFilterPopoverMenu
        open={open}
        onOpenChange={handleOpenChange}
        triggerRef={triggerRef}
        ariaLabel={ariaLabel}
        menuTestId={menuTestId}
        value={value}
        options={filteredOptions}
        showSearch={showSearch}
        query={query}
        onQueryChange={setQuery}
        searchPlaceholder={searchPlaceholder}
        searchEmptyText={searchEmptyText}
        onSelect={(next) => {
          onChange(next)
          handleOpenChange(false)
        }}
      />
    </div>
  )
}
