import type { ReactNode } from 'react'
import { TarotCornerBrackets } from '../GrimoireOrnaments'

export function SettingsSectionFrame({
  id,
  testId,
  headingId,
  title,
  description,
  headerAction,
  children,
}: {
  id?: string
  testId?: string
  headingId: string
  title: string
  description?: string
  headerAction?: ReactNode
  children: ReactNode
}) {
  return (
    <section
      id={id}
      data-testid={testId}
      aria-labelledby={headingId}
      className="grimoire-sheet relative p-5 sm:p-6"
    >
      <TarotCornerBrackets />
      <div className="relative z-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 id={headingId} className="heading-section flex items-center gap-2">
              <span
                aria-hidden="true"
                className="size-1.5 rotate-45 bg-[var(--accent)]"
              />
              {title}
            </h3>
            {description ? (
              <p className="mt-1 text-xs text-[var(--ink-muted)]">{description}</p>
            ) : null}
          </div>
          {headerAction}
        </div>
        {children}
      </div>
    </section>
  )
}

export function SettingSwitchRow({
  id,
  title,
  description,
  checked,
  srLabel,
  onToggle,
}: {
  id: string
  title: string
  description?: string
  checked: boolean
  srLabel: string
  onToggle: () => void
}) {
  return (
    <div className="flex flex-col justify-between gap-4 p-4 sm:flex-row sm:items-center">
      <div className="min-w-0">
        <label htmlFor={id} className="block text-sm font-medium text-[var(--ink)]">
          {title}
        </label>
        {description ? (
          <p
            id={`${id}-desc`}
            className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]"
          >
            {description}
          </p>
        ) : null}
      </div>

      <div className="flex shrink-0 items-center gap-2.5 self-end sm:self-center">
        <span className="text-xs font-medium text-[var(--ink-muted)]">
          {checked ? '已开启' : '已关闭'}
        </span>
        <button
          id={id}
          type="button"
          role="switch"
          aria-checked={checked}
          aria-describedby={description ? `${id}-desc` : undefined}
          onClick={onToggle}
          className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
            checked
              ? 'border-[var(--accent)] bg-[var(--accent)]'
              : 'border-[var(--line)] bg-[var(--bg-panel)]'
          }`}
        >
          <span className="sr-only">{srLabel}</span>
          <span
            aria-hidden="true"
            className={`pointer-events-none inline-block size-5 rounded-full bg-[var(--bg-elevated)] shadow-xs transition-transform ${
              checked ? 'translate-x-6' : 'translate-x-1'
            }`}
          />
        </button>
      </div>
    </div>
  )
}
