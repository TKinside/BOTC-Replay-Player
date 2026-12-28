import type { SiteMaintenanceState } from '@/lib/accountContent'
import {
  formatMaintenanceEta,
  isMaintenanceOverdue,
} from '@/lib/siteMaintenance'
import { useLocale } from '../../hooks/useLocale'

export type MaintenanceBannerMode = 'blocking' | 'bypass' | 'recovered'

export interface MaintenanceBannerProps {
  mode: MaintenanceBannerMode
  maintenance: SiteMaintenanceState | null
}

function GearGlyph({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <circle cx="8" cy="8" r="2.4" />
      <path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M12.6 3.4l-1.1 1.1M4.5 11.5l-1.1 1.1" />
    </svg>
  )
}

/** Persistent slim maintenance banner aligned with `AnnouncementBanner`. */
export function MaintenanceBanner({
  mode,
  maintenance,
}: MaintenanceBannerProps) {
  const { locale, t } = useLocale()
  const eta = maintenance
    ? formatMaintenanceEta(maintenance.expectedEndAt, locale)
    : null
  const overdue = isMaintenanceOverdue(maintenance)

  if (mode === 'recovered') {
    return (
      <div
        role="status"
        data-testid="maintenance-banner-recovered"
        className="relative z-10 border-b border-[var(--good)]/35 bg-[#E7F0E9] text-xs text-[var(--good)]"
      >
        <div className="mx-auto flex w-full max-w-7xl 2xl:max-w-[1440px] items-center justify-between gap-3 px-4 py-2 sm:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <span
              aria-hidden="true"
              className="size-1.5 shrink-0 rounded-full bg-[var(--good)]"
            />
            <span className="truncate font-medium">
              {t('common:maintenance.bannerRecovered')}
            </span>
          </div>
        </div>
      </div>
    )
  }

  if (mode === 'bypass') {
    const isFull = maintenance?.mode === 'full'
    return (
      <div
        role="status"
        data-testid="maintenance-banner-bypass"
        className={`relative z-10 border-b text-xs ${
          isFull
            ? 'border-[var(--accent)]/45 bg-[#F4E6E3] text-[var(--accent)]'
            : 'border-[var(--brass)]/45 bg-[#F2EBDC] text-[var(--ink)]'
        }`}
      >
        <div className="mx-auto flex w-full max-w-7xl 2xl:max-w-[1440px] items-center justify-between gap-3 px-4 py-2 sm:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <GearGlyph
              className={`shrink-0 ${
                isFull ? 'text-[var(--accent)]' : 'text-[var(--brass)]'
              }`}
            />
            <span className="truncate font-medium">
              {isFull
                ? t('common:maintenance.bannerBypassFull')
                : t('common:maintenance.bannerBypass')}
            </span>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div
      role="status"
      data-testid="maintenance-banner-blocking"
      className="relative z-10 border-b border-[var(--brass)]/50 bg-[#F4E6E3] text-xs text-[var(--ink)]"
    >
      <div className="mx-auto flex w-full max-w-7xl 2xl:max-w-[1440px] flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2 sm:flex-nowrap sm:px-6">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <GearGlyph className="shrink-0 text-[var(--accent)]" />
          <span className="shrink-0 font-semibold text-[var(--accent)]">
            {t('common:maintenance.bannerTitle')}
          </span>
          <span className="truncate text-[var(--ink)] tabular-nums">
            {overdue
              ? t('common:maintenance.overdueLabel')
              : eta
                ? t('common:maintenance.bannerEta', { time: eta })
                : t('common:maintenance.bannerNoEta')}
          </span>
          {maintenance?.message ? (
            <span className="hidden truncate text-[var(--ink-muted)] lg:inline">
              · {maintenance.message}
            </span>
          ) : null}
        </div>
        <span className="shrink-0 text-[11px] text-[var(--ink-muted)]">
          {t('common:maintenance.localSafeShort')}
        </span>
      </div>
    </div>
  )
}
