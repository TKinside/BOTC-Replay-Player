import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  DraftingRuleDivider,
  TarotCornerBrackets,
} from '../components/GrimoireOrnaments'
import { useLocale } from '../hooks/useLocale'
import {
  fetchLatestPublicAppRelease,
  type PublicAppReleaseSummary,
} from '../lib/publicMobileAppApi'

const SELF_HOSTED_DOWNLOAD_URL = 'https://botc-replayer.top/download'

interface ReleaseFetchState {
  loading: boolean
  available: boolean
  latest: PublicAppReleaseSummary | null
}

function formatFileSizeMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—'
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function formatPublishedDate(raw: string | null, locale: 'zh-CN' | 'en'): string {
  if (!raw) return '—'
  const parsed = new Date(raw)
  if (Number.isNaN(parsed.getTime())) return raw.slice(0, 10)
  return new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'zh-CN', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(parsed)
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Fall through to execCommand fallback below.
    }
  }
  if (typeof document === 'undefined') return false
  try {
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.setAttribute('readonly', '')
    textarea.style.position = 'fixed'
    textarea.style.top = '-9999px'
    document.body.appendChild(textarea)
    textarea.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(textarea)
    return ok
  } catch {
    return false
  }
}

/**
 * Minimal parchment download page for the Android app at `/download`.
 */
export function MobileDownloadPage() {
  const { locale, t } = useLocale()
  const [releaseState, setReleaseState] = useState<ReleaseFetchState>({
    loading: true,
    available: false,
    latest: null,
  })
  const [copiedPageLink, setCopiedPageLink] = useState(false)
  const linkTimerRef = useRef<number | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    void (async () => {
      const res = await fetchLatestPublicAppRelease('android', 'stable', controller.signal)
      if (controller.signal.aborted) return
      setReleaseState({
        loading: false,
        available: res.available,
        latest: res.latest,
      })
    })()
    return () => {
      controller.abort()
      if (linkTimerRef.current !== null) window.clearTimeout(linkTimerRef.current)
    }
  }, [])

  async function handleCopyPageLink() {
    const url =
      typeof window !== 'undefined' ? window.location.href : SELF_HOSTED_DOWNLOAD_URL
    const ok = await copyTextToClipboard(url)
    if (!ok) return
    setCopiedPageLink(true)
    if (linkTimerRef.current !== null) window.clearTimeout(linkTimerRef.current)
    linkTimerRef.current = window.setTimeout(() => setCopiedPageLink(false), 2000)
  }

  const { loading, available, latest } = releaseState

  return (
    <div
      data-testid="mobile-download-page"
      className="mx-auto flex w-full max-w-2xl flex-col gap-4 py-3 sm:py-6"
    >
      <div className="flex justify-end">
        <Link to="/" className="btn-secondary min-h-9 shrink-0 px-3.5 text-xs">
          {t('common:nav.backToList')}
        </Link>
      </div>

      <section className="grimoire-card relative overflow-hidden p-6 sm:p-8">
        <TarotCornerBrackets ornate />
        <div className="relative z-10 flex flex-col">
          <h1 className="font-manuscript text-2xl font-semibold tracking-tight text-[var(--ink)] sm:text-[28px]">
            {t('common:mobileDownload.title')}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
            {t('common:mobileDownload.subtitle')}
          </p>

          <DraftingRuleDivider className="my-6" />

          {loading ? (
            <div
              data-testid="mobile-release-loading"
              className="flex items-center gap-2.5 py-2 text-sm text-[var(--ink-muted)]"
            >
              <span
                aria-hidden="true"
                className="size-2 rotate-45 border border-[var(--brass)] bg-[var(--brass)]/35"
              />
              <span>{t('common:mobileDownload.checkingRelease')}</span>
            </div>
          ) : available && latest ? (
            <div data-testid="mobile-release-card" className="flex flex-col gap-5">
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <span
                  data-testid="mobile-release-version"
                  className="font-manuscript text-xl font-semibold text-[var(--ink)]"
                >
                  v{latest.versionName}
                </span>
                <span className="text-xs text-[var(--ink-muted)] tabular-nums">
                  {formatFileSizeMb(latest.fileSize)}
                </span>
                <time
                  dateTime={latest.publishedAt ?? undefined}
                  className="text-xs text-[var(--ink-muted)] tabular-nums"
                >
                  {formatPublishedDate(latest.publishedAt, locale)}
                </time>
              </div>

              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                <a
                  data-testid="download-apk-link"
                  href={latest.downloadUrl}
                  download
                  style={{ color: '#fbf8f0' }}
                  className="btn-primary min-h-11 px-6 py-2.5 text-sm sm:w-auto"
                >
                  <svg
                    viewBox="0 0 20 20"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.65"
                    strokeLinecap="square"
                    className="size-4 shrink-0"
                    aria-hidden="true"
                  >
                    <path d="M10 3v9.5M6.5 9.5 10 13l3.5-3.5M4 16h12" />
                  </svg>
                  <span>
                    {t('common:mobileDownload.downloadApkBtn', {
                      version: latest.versionName,
                    })}
                  </span>
                </a>
                <button
                  type="button"
                  data-testid="copy-download-page-link-btn"
                  onClick={() => void handleCopyPageLink()}
                  className="btn-secondary min-h-11 px-5 py-2.5 text-sm sm:w-auto"
                >
                  {copiedPageLink
                    ? t('common:mobileDownload.copiedPageLink')
                    : t('common:mobileDownload.copyPageLinkBtn')}
                </button>
              </div>

              {latest.releaseNotes.trim() ? (
                <div className="border-t border-[var(--line)]/70 pt-4">
                  <h2 className="text-xs font-medium text-[var(--ink)]">
                    {t('common:mobileDownload.releaseNotesLabel')}
                  </h2>
                  <p
                    data-testid="mobile-release-notes"
                    className="mt-2 whitespace-pre-line text-sm leading-relaxed text-[var(--ink)]/90"
                  >
                    {latest.releaseNotes.trim()}
                  </p>
                </div>
              ) : null}

              <p className="border-t border-[var(--line)]/60 pt-4 text-xs leading-relaxed text-[var(--ink-muted)]">
                {t('common:mobileDownload.installHint')}
              </p>
            </div>
          ) : available ? (
            <div data-testid="mobile-release-empty" className="py-2">
              <p className="text-sm text-[var(--ink-muted)]">
                {t('common:mobileDownload.emptyTitle')}
              </p>
            </div>
          ) : (
            <div
              data-testid="mobile-release-unavailable"
              className="flex flex-col gap-3 py-1"
            >
              <div>
                <p className="text-sm font-medium text-[var(--ink)]">
                  {t('common:mobileDownload.unavailableTitle')}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]">
                  {t('common:mobileDownload.unavailableDesc')}
                </p>
              </div>
              <div>
                <a
                  href={SELF_HOSTED_DOWNLOAD_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-secondary min-h-9 px-4 text-xs"
                >
                  {t('common:mobileDownload.visitSelfHostedBtn')}
                </a>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  )
}

export default MobileDownloadPage
