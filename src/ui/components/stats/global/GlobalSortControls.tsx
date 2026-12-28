import type { SortState } from '../../../lib/globalStatsSort'

/** Accessible clickable table header for ascending/descending sorting. */
export function SortableColumnHeader({
  label,
  active,
  dir,
  align = 'right',
  testId,
  title,
  className = '',
  onClick,
}: {
  label: string
  active: boolean
  dir: 'asc' | 'desc'
  align?: 'left' | 'right'
  testId?: string
  title?: string
  className?: string
  onClick: () => void
}) {
  return (
    <th
      aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={`font-medium ${align === 'right' ? 'text-right' : 'text-left'} ${className}`}
    >
      <button
        type="button"
        data-testid={testId}
        title={title}
        onClick={onClick}
        className={`group inline-flex items-center gap-1 whitespace-nowrap transition-colors touch-manipulation hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--brass)] ${
          align === 'right' ? 'ml-auto justify-end' : 'justify-start'
        } ${active ? 'font-semibold text-[var(--ink)]' : 'text-[var(--ink-muted)]'}`}
      >
        <span>{label}</span>
        <span
          aria-hidden="true"
          className={`inline-block w-2.5 text-center font-mono text-[10px] leading-none transition-opacity ${
            active
              ? 'text-[var(--accent)] opacity-100'
              : 'text-[var(--ink-muted)] opacity-35 group-hover:opacity-80'
          }`}
        >
          {active ? (dir === 'asc' ? '↑' : '↓') : '↕'}
        </span>
      </button>
    </th>
  )
}

export interface SortPillOption<K extends string> {
  key: K
  label: string
  title?: string
}

/** Compact toolbar row of quick-sort pills mirroring table column direction. */
export function GlobalSortPillBar<K extends string>({
  ariaLabel,
  sort,
  options,
  testIdPrefix,
  onSelect,
}: {
  ariaLabel: string
  sort: SortState<K>
  options: readonly SortPillOption<K>[]
  testIdPrefix: string
  onSelect: (key: K) => void
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="flex flex-wrap items-center gap-1 text-[11px] text-[var(--ink-muted)]"
    >
      {options.map((opt) => {
        const active = sort.key === opt.key
        return (
          <button
            key={opt.key}
            type="button"
            data-testid={`${testIdPrefix}-${opt.key}`}
            aria-pressed={active}
            title={opt.title}
            onClick={() => onSelect(opt.key)}
            className={`min-h-7 rounded-[2px] border px-2 py-0.5 text-[11px] transition-colors touch-manipulation ${
              active
                ? 'border-[var(--brass)] bg-[var(--bg-elevated)] font-medium text-[var(--accent)]'
                : 'border-[var(--line)]/70 bg-[var(--bg-panel)] text-[var(--ink-muted)] hover:border-[var(--brass)]/60 hover:text-[var(--ink)]'
            }`}
          >
            {opt.label}
            {active ? (
              <span aria-hidden="true" className="ml-0.5 font-mono text-[10px]">
                {sort.dir === 'asc' ? '↑' : '↓'}
              </span>
            ) : null}
          </button>
        )
      })}
    </div>
  )
}
