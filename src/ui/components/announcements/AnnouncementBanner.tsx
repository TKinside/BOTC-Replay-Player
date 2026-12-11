import {
  extractPlainSummary,
  type AnnouncementItem,
} from '@/lib/announcementContent'
import { useLocale } from '../../hooks/useLocale'

interface AnnouncementBannerProps {
  item: AnnouncementItem
  onOpenDetail: (id: string) => void
  onDismiss: (id: string) => void
}

/** Slim top announcement banner rendered beneath the masthead for urgent notices/maintenance. */
export function AnnouncementBanner({
  item,
  onOpenDetail,
  onDismiss,
}: AnnouncementBannerProps) {
  const { t } = useLocale()
  const isMaintenance = item.kind === 'maintenance'
  const summary = extractPlainSummary(item.body, 78)

  return (
    <div
      role="region"
      aria-label={t('common:announcement.bannerAria')}
      data-testid="announcement-banner"
      className={`relative z-10 border-b text-xs ${
        isMaintenance
          ? 'border-[var(--accent)]/35 bg-[#F4E6E3] text-[var(--accent-soft)]'
          : 'border-[var(--crystal)]/30 bg-[#E6EDF2] text-[var(--crystal-soft)]'
      }`}
    >
      <div className="mx-auto flex w-full max-w-7xl 2xl:max-w-[1440px] flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-4 py-2 sm:flex-nowrap sm:px-6">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span
            className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium tracking-wide ${
              isMaintenance
                ? 'bg-[var(--accent)] text-[#FBF8F0]'
                : 'bg-[var(--crystal)] text-[#FBF8F0]'
            }`}
          >
            {t(`common:announcement.kind.${item.kind}`)}
          </span>
          {item.version ? (
            <span className="shrink-0 rounded border border-current/25 px-1.5 py-0.5 font-mono text-[11px]">
              {item.version}
            </span>
          ) : null}
          <span className="truncate font-semibold text-[var(--ink)]">
            {item.title}
          </span>
          {summary ? (
            <span className="hidden truncate text-[var(--ink-muted)] md:inline">
              — {summary}
            </span>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenDetail(item.id)}
            className={`rounded px-2 py-1 text-[11px] font-medium underline underline-offset-2 transition hover:bg-black/5 ${
              isMaintenance ? 'text-[var(--accent)]' : 'text-[var(--crystal)]'
            }`}
          >
            {t('common:announcement.viewDetail')}
          </button>
          <button
            type="button"
            onClick={() => onDismiss(item.id)}
            data-testid="announcement-banner-dismiss"
            aria-label={t('common:announcement.dismissBanner')}
            className="rounded px-2 py-1 text-[11px] text-[var(--ink-muted)] transition hover:bg-black/5 hover:text-[var(--ink)]"
          >
            {t('common:actions.close')}
          </button>
        </div>
      </div>
    </div>
  )
}
