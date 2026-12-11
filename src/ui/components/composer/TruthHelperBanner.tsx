import type { AbilityTruthHint } from '@/lib/abilityTruthHelper'
import { useLocale } from '../../hooks/useLocale'
import { AlertTriangleIcon } from '../DraftingIcons'

export interface TruthHelperBannerProps {
  hint: AbilityTruthHint | null | undefined
  prefillLabel?: string
  onApplyPrefill?: () => void
  compact?: boolean
}

/**
 * Compact grimoire ground-truth hint banner displayed in composer steps
 * with optional one-click prefill and live interference source warnings.
 */
export function TruthHelperBanner({
  hint,
  prefillLabel,
  onApplyPrefill,
  compact = false,
}: TruthHelperBannerProps) {
  const { t } = useLocale()
  if (!hint) return null

  return (
    <div
      data-testid="ability-truth-helper"
      className="rounded border border-[rgba(53,83,107,0.28)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--ink)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span className="inline-flex items-center rounded border border-[rgba(53,83,107,0.3)] bg-[rgba(53,83,107,0.08)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--crystal)]">
            {t('composer:truthBanner.title')}
          </span>
          {!compact && hint.roleName ? (
            <span className="text-[11px] font-medium text-[var(--ink-muted)]">
              {hint.roleName}
            </span>
          ) : null}
        </div>
        {onApplyPrefill && prefillLabel ? (
          <button
            type="button"
            data-testid="truth-prefill-btn"
            onClick={onApplyPrefill}
            className="rounded border border-[var(--crystal)] bg-[rgba(53,83,107,0.08)] px-2.5 py-1 text-[11px] font-medium text-[var(--crystal)] transition-colors hover:bg-[rgba(53,83,107,0.16)]"
          >
            {prefillLabel}
          </button>
        ) : null}
      </div>

      <p className="mt-1.5 text-xs font-medium leading-relaxed text-[var(--ink)]">
        {hint.summary}
      </p>

      {hint.detail ? (
        <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--ink-muted)]">
          {hint.detail}
        </p>
      ) : null}

      {hint.interferenceWarnings.length > 0 ? (
        <div
          data-testid="truth-interference-warnings"
          className="mt-1.5 flex flex-col gap-1 rounded border border-[#D9A441]/50 bg-[#FEF6E6] px-2.5 py-1.5 text-[11px] text-[#7A4A0B]"
        >
          {hint.interferenceWarnings.map((warning) => (
            <div key={warning} className="flex items-start gap-1.5 leading-snug">
              <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0" />
              <span>{warning}</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}
