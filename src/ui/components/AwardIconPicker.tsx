import type { AwardIconId, AwardToneId } from '@/domain'
import { AWARD_ICON_IDS, AWARD_TONE_PALETTE, normalizeAwardIcon } from '@/lib/customAwards'
import { useLocale } from '../hooks/useLocale'
import { AwardBadgeIcon } from './AwardBadgeIcon'

export interface AwardIconPickerProps {
  value: AwardIconId | undefined
  tone: AwardToneId
  onChange: (next: AwardIconId) => void
  testIdPrefix: string
}

/** Compact 10-icon copperplate picker shared by Settings and MatchAwardsModal. */
export function AwardIconPicker({
  value,
  tone,
  onChange,
  testIdPrefix,
}: AwardIconPickerProps) {
  const { t } = useLocale()
  const activeId = normalizeAwardIcon(value)
  const toneStyle = AWARD_TONE_PALETTE[tone]

  return (
    <div
      className="flex flex-wrap items-center gap-1"
      role="radiogroup"
      aria-label={t('settings:awards.iconLabel')}
    >
      {AWARD_ICON_IDS.map((iconId) => {
        const active = activeId === iconId
        const label = t(`settings:awards.icons.${iconId}`)
        return (
          <button
            key={iconId}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={label}
            title={label}
            data-testid={`${testIdPrefix}-icon-${iconId}`}
            onClick={() => onChange(iconId)}
            className={`inline-flex size-7 items-center justify-center rounded-[2px] border transition-colors touch-manipulation ${
              active
                ? 'text-[var(--ink)]'
                : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink-muted)] hover:border-[var(--brass)]/65 hover:text-[var(--ink)]'
            }`}
            style={
              active
                ? {
                    borderColor: toneStyle.bar,
                    backgroundColor: toneStyle.bg,
                    color: toneStyle.ink,
                  }
                : undefined
            }
          >
            <AwardBadgeIcon icon={iconId} size={14} />
          </button>
        )
      })}
    </div>
  )
}
