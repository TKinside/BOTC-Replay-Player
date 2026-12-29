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
const ANDROID_PACKAGE_ID = 'top.botcreplayer.app'

const FEATURE_KEYS = [
  'offlineRecording',
  'officialRoles',
  'replayExport',
  'cloudSync',
] as const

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
 * Bilingual single-theme parchment download page for the Android native client at `/download`.
 */
export function MobileDownloadPage() {
  const { locale, t } = useLocale()
  const [releaseState, setReleaseState] = useState<ReleaseFetchState>({
    loading: true,
    available: false,
    latest: null,
  })
  const [copiedSha, setCopiedSha] = useState(false)
  const [copiedPageLink, setCopiedPageLink] = useState(false)
  const shaTimerRef = useRef<number | null>(null)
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
      if (shaTimerRef.current !== null) window.clearTimeout(shaTimerRef.current)
      if (linkTimerRef.current !== null) window.clearTimeout(linkTimerRef.current)
    }
  }, [])

  async function handleCopySha256(sha256: string) {
    if (!sha256) return
    const ok = await copyTextToClipboard(sha256)
    if (!ok) return
    setCopiedSha(true)
    if (shaTimerRef.current !== null) window.clearTimeout(shaTimerRef.current)
    shaTimerRef.current = window.setTimeout(() => setCopiedSha(false), 2000)
  }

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
      className="mx-auto flex w-full max-w-5xl flex-col gap-5 py-2 sm:py-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-manuscript text-[10px] tracking-[0.2em] text-[var(--brass)] uppercase">
            {t('common:mobileDownload.eyebrow')}
          </p>
          <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
            {t('common:mobileDownload.pageLead')}
          </p>
        </div>
        <Link
          to="/"
          className="btn-secondary min-h-9 shrink-0 px-3.5 text-xs"
        >
          {t('common:nav.backToList')}
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
        {/* Left column: Primary Android download card */}
        <section className="grimoire-card relative overflow-hidden p-5 sm:p-7 lg:col-span-7">
          <TarotCornerBrackets ornate />
          <div className="relative z-10 flex flex-col">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-[2px] border border-[var(--brass)]/55 bg-[var(--bg-panel)] px-2 py-0.5 text-[11px] font-medium text-[var(--brass)]">
                <span aria-hidden="true" className="size-1.5 rotate-45 bg-[var(--brass)]" />
                {t('common:mobileDownload.platformBadge')}
              </span>
              <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/75 px-2 py-0.5 font-mono text-[11px] text-[var(--crystal)]">
                {ANDROID_PACKAGE_ID}
              </span>
            </div>

            <h1 className="font-manuscript mt-3 text-2xl font-semibold tracking-tight text-[var(--ink)] sm:text-[26px]">
              {t('common:mobileDownload.title')}
            </h1>
            <p className="mt-2 text-xs leading-relaxed text-[var(--ink-muted)] sm:text-sm">
              {t('common:mobileDownload.subtitle')}
            </p>

            <DraftingRuleDivider className="my-5" />

            <div>
              <h2 className="font-manuscript text-sm font-semibold tracking-[0.06em] text-[var(--ink)]">
                {t('common:mobileDownload.featuresHeading')}
              </h2>
              <ul className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {FEATURE_KEYS.map((key) => (
                  <li
                    key={key}
                    className="flex items-start gap-2 rounded-[2px] border border-[var(--line)]/75 bg-[var(--bg-panel)]/65 px-3 py-2 text-xs leading-relaxed text-[var(--ink)]"
                  >
                    <span
                      aria-hidden="true"
                      className="mt-1.5 size-1.5 shrink-0 rotate-45 bg-[var(--accent)]"
                    />
                    <span>{t(`common:mobileDownload.features.${key}`)}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-6 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/85 p-4 sm:p-5">
              {loading ? (
                <div
                  data-testid="mobile-release-loading"
                  className="flex items-center gap-2.5 py-2 text-xs text-[var(--ink-muted)]"
                >
                  <span
                    aria-hidden="true"
                    className="size-2 rotate-45 border border-[var(--brass)] bg-[var(--brass)]/35"
                  />
                  <span>{t('common:mobileDownload.checkingRelease')}</span>
                </div>
              ) : available && latest ? (
                <div data-testid="mobile-release-card" className="flex flex-col gap-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--line)]/70 pb-3">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span
                        data-testid="mobile-release-version"
                        className="font-manuscript text-xl font-semibold text-[var(--ink)]"
                      >
                        v{latest.versionName}
                      </span>
                      <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--ink-muted)]">
                        {t('common:mobileDownload.buildLabel', {
                          code: latest.versionCode,
                        })}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--ink-muted)] tabular-nums">
                      <span>
                        {t('common:mobileDownload.publishedAtLabel')}
                        <time dateTime={latest.publishedAt ?? undefined}>
                          {formatPublishedDate(latest.publishedAt, locale)}
                        </time>
                      </span>
                      <span>
                        {t('common:mobileDownload.fileSizeLabel')}
                        {formatFileSizeMb(latest.fileSize)}
                      </span>
                    </div>
                  </div>

                  <div>
                    <a
                      data-testid="download-apk-link"
                      href={latest.downloadUrl}
                      download
                      style={{ color: '#fbf8f0' }}
                      className="btn-primary min-h-11 w-full px-5 py-2.5 text-sm sm:w-auto"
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
                  </div>

                  <div>
                    <h3 className="text-xs font-medium text-[var(--ink)]">
                      {t('common:mobileDownload.releaseNotesLabel')}
                    </h3>
                    <p
                      data-testid="mobile-release-notes"
                      className="mt-1.5 whitespace-pre-line text-xs leading-relaxed text-[var(--ink)]/90"
                    >
                      {latest.releaseNotes.trim()
                        ? latest.releaseNotes
                        : t('common:mobileDownload.noReleaseNotes')}
                    </p>
                  </div>

                  {latest.sha256 ? (
                    <div className="border-t border-[var(--line)]/65 pt-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-[var(--ink-muted)]">
                          {t('common:mobileDownload.sha256Label')}
                        </span>
                        <button
                          type="button"
                          data-testid="copy-sha256-btn"
                          onClick={() => void handleCopySha256(latest.sha256)}
                          className="btn-secondary min-h-7 px-2.5 py-1 text-[11px]"
                        >
                          {copiedSha
                            ? t('common:mobileDownload.sha256Copied')
                            : t('common:mobileDownload.copySha256Btn')}
                        </button>
                      </div>
                      <code
                        data-testid="mobile-release-sha256"
                        className="mt-1.5 block break-all rounded-[2px] border border-[var(--line)]/80 bg-[var(--bg-elevated)] px-2.5 py-2 font-mono text-[11px] leading-relaxed text-[var(--ink-muted)] select-all"
                      >
                        {latest.sha256}
                      </code>
                    </div>
                  ) : null}
                </div>
              ) : available ? (
                <div
                  data-testid="mobile-release-empty"
                  className="flex flex-col gap-1.5 py-1"
                >
                  <p className="text-sm font-medium text-[var(--ink)]">
                    {t('common:mobileDownload.emptyTitle')}
                  </p>
                  <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
                    {t('common:mobileDownload.emptyDesc')}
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
                      className="btn-secondary min-h-9 px-3.5 text-xs"
                    >
                      {t('common:mobileDownload.visitSelfHostedBtn')}
                    </a>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Right column: Installation & Deep Links guide card */}
        <aside className="grimoire-card relative overflow-hidden p-5 sm:p-7 lg:col-span-5">
          <TarotCornerBrackets />
          <div className="relative z-10 flex flex-col">
            <p className="font-manuscript text-[10px] tracking-[0.18em] text-[var(--brass)] uppercase">
              {t('common:mobileDownload.guideEyebrow')}
            </p>
            <h2 className="font-manuscript mt-1 text-lg font-semibold tracking-tight text-[var(--ink)]">
              {t('common:mobileDownload.guideTitle')}
            </h2>

            <DraftingRuleDivider className="my-4" />

            <dl className="divide-y divide-[var(--line)]/65">
              <div className="py-3.5 first:pt-0">
                <dt className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[var(--ink)]">
                  <span>{t('common:mobileDownload.guide.packageTitle')}</span>
                  <code className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-1.5 py-0.5 font-mono text-[11px] font-normal text-[var(--crystal)]">
                    {ANDROID_PACKAGE_ID}
                  </code>
                </dt>
                <dd className="mt-1.5 text-xs leading-relaxed text-[var(--ink-muted)]">
                  {t('common:mobileDownload.guide.packageBody')}
                </dd>
              </div>

              <div className="py-3.5">
                <dt className="text-xs font-semibold text-[var(--ink)]">
                  {t('common:mobileDownload.guide.directDownloadTitle')}
                </dt>
                <dd className="mt-1.5 text-xs leading-relaxed text-[var(--ink-muted)]">
                  {t('common:mobileDownload.guide.directDownloadBody')}
                </dd>
              </div>

              <div className="py-3.5">
                <dt className="text-xs font-semibold text-[var(--ink)]">
                  {t('common:mobileDownload.guide.deepLinkTitle')}
                </dt>
                <dd className="mt-1.5 text-xs leading-relaxed text-[var(--ink-muted)]">
                  {t('common:mobileDownload.guide.deepLinkBody')}
                </dd>
              </div>

              <div className="py-3.5 last:pb-0">
                <dt className="text-xs font-semibold text-[var(--ink)]">
                  {t('common:mobileDownload.guide.installHintTitle')}
                </dt>
                <dd className="mt-1.5 text-xs leading-relaxed text-[var(--ink-muted)]">
                  {t('common:mobileDownload.guide.installHintBody')}
                </dd>
              </div>
            </dl>

            <div className="mt-5 border-t border-[var(--line)]/75 pt-4">
              <button
                type="button"
                data-testid="copy-download-page-link-btn"
                onClick={() => void handleCopyPageLink()}
                className="btn-secondary min-h-10 w-full px-4 text-xs font-medium"
              >
                {copiedPageLink
                  ? t('common:mobileDownload.copiedPageLink')
                  : t('common:mobileDownload.copyPageLinkBtn')}
              </button>
              <p className="mt-2 text-center text-[11px] text-[var(--ink-muted)]">
                {t('common:mobileDownload.copyPageLinkHint')}
              </p>
            </div>
          </div>
        </aside>
      </div>
    </div>
  )
}

export default MobileDownloadPage
