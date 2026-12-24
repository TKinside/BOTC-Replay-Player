export interface QuickPresetChipsProps {
  presets: readonly string[]
  value: string
  suggested?: string | null
  onSelect: (preset: string) => void
  testId?: string
}

/**
 * Compact clickable preset pills rendered below numeric-suffix or note inputs.
 * Highlights the currently active preset and subtly emphasizes role-suggested defaults.
 */
export function QuickPresetChips({
  presets,
  value,
  suggested,
  onSelect,
  testId,
}: QuickPresetChipsProps) {
  if (presets.length === 0) return null

  return (
    <div data-testid={testId} className="mt-2 flex flex-wrap gap-1.5">
      {presets.map((preset) => {
        const isActive = value === preset
        const isSuggested = Boolean(suggested && preset === suggested)
        return (
          <button
            key={preset}
            type="button"
            onClick={() => onSelect(preset)}
            className={`min-h-8 rounded-[2px] border px-2 text-xs touch-manipulation ${
              isActive
                ? 'border-[var(--accent-soft)] bg-[var(--bg-elevated)] font-medium text-[var(--accent-soft)]'
                : isSuggested
                  ? 'border-[var(--accent-soft)]/50 bg-[var(--bg-elevated)]/60 text-[var(--ink)]'
                  : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink-muted)]'
            }`}
          >
            {preset}
          </button>
        )
      })}
    </div>
  )
}
