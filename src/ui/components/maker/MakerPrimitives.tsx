import { useEffect, useRef, useState, type ReactNode } from 'react'
import { IconChevronRight } from './MakerIcons'

export interface MakerSwitchProps {
  checked: boolean
  onChange: (next: boolean) => void
  label: string
  description?: string
  testId?: string
}

/** Calm sliding switch matching the parchment grimoire chrome (replaces raw browser checkboxes). */
export function MakerSwitch({
  checked,
  onChange,
  label,
  description,
  testId,
}: MakerSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      data-testid={testId}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-3 rounded-lg border border-transparent px-2 py-2 text-left transition-colors hover:bg-[var(--bg-elevated)]/80"
    >
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-medium leading-tight text-[var(--ink)]">
          {label}
        </div>
        {description ? (
          <div className="mt-0.5 text-[11px] leading-snug text-[var(--ink-muted)]">
            {description}
          </div>
        ) : null}
      </div>
      <span
        className={`relative inline-flex h-[18px] w-8 shrink-0 items-center rounded-full transition-colors duration-150 ${
          checked ? 'bg-[var(--accent)]' : 'bg-[#C8BEAB]'
        }`}
      >
        <span
          className={`size-3.5 rounded-full bg-[#FBF8F0] shadow-xs transition-transform duration-150 ${
            checked ? 'translate-x-[16px]' : 'translate-x-[2px]'
          }`}
        />
      </span>
    </button>
  )
}

export interface MakerAccordionProps {
  title: string
  defaultOpen?: boolean
  children: ReactNode
  badge?: string
}

/** Quiet progressive-disclosure accordion for secondary maker controls. */
export function MakerAccordion({
  title,
  defaultOpen = false,
  children,
  badge,
}: MakerAccordionProps) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className="border-t border-[var(--line)] pt-1">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-2 rounded-md px-1 py-2 text-left transition-colors hover:bg-[var(--bg-elevated)]/70"
      >
        <span className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--ink)]">
          <IconChevronRight
            size={14}
            className={`text-[var(--ink-muted)] transition-transform duration-150 ${
              open ? 'rotate-90' : ''
            }`}
          />
          {title}
        </span>
        {badge ? (
          <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">{badge}</span>
        ) : null}
      </button>
      {open ? <div className="space-y-3 px-1 pb-3 pt-1">{children}</div> : null}
    </div>
  )
}

export interface MakerDropdownProps {
  trigger: (props: { open: boolean; toggle: () => void }) => ReactNode
  children: (props: { close: () => void }) => ReactNode
  align?: 'left' | 'right'
  panelClassName?: string
}

/** Lightweight click-outside & Escape dismissible anchored popover menu. */
export function MakerDropdown({
  trigger,
  children,
  align = 'left',
  panelClassName = 'w-56',
}: MakerDropdownProps) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  return (
    <div ref={rootRef} className="relative">
      {trigger({ open, toggle: () => setOpen((v) => !v) })}
      {open ? (
        <div
          className={`absolute top-full z-40 mt-1.5 rounded-lg border border-[var(--line)] bg-[var(--bg-elevated)] p-1.5 shadow-[0_8px_24px_rgba(40,30,18,0.12)] ${
            align === 'right' ? 'right-0 origin-top-right' : 'left-0 origin-top-left'
          } ${panelClassName}`}
        >
          {children({ close: () => setOpen(false) })}
        </div>
      ) : null}
    </div>
  )
}
