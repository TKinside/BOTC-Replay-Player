import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react'
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import {
  ANDROID_APP_PACKAGE_NAME,
  APP_PLATFORMS,
  APP_RELEASE_STATUSES,
  AdminMobileAppApiError,
  buildReleaseDownloadPath,
  computeFileSha256Hex,
  createAdminAppRelease,
  createAdminOtaBundle,
  deleteAdminAppRelease,
  deleteAdminOtaBundle,
  fetchAdminAppReleases,
  fetchAdminOtaBundles,
  fetchPublicAssetLinks,
  presignAdminReleaseAsset,
  updateAdminAppRelease,
  updateAdminOtaBundle,
  uploadFileToPresignedUrl,
  type AndroidAssetLinkStatement,
  type AppOtaBundleRecord,
  type AppPlatform,
  type AppReleaseRecord,
  type AppReleaseStatus,
} from '../../lib/adminMobileAppApi'
import { useLocale } from '../../hooks/useLocale'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import {
  MOTION_SPRINGS,
  motionExitTransition,
  motionSpring,
  motionTransition,
} from '../../lib/motionPrefs'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { GrimoireConfirmDialog } from '../motion/GrimoireConfirmDialog'

type MobileAppTab = 'releases' | 'ota' | 'applinks'

const MOBILE_APP_TABS: readonly MobileAppTab[] = ['releases', 'ota', 'applinks']
const SHA256_HEX_RE = /^[a-f0-9]{64}$/i

interface ReleaseFormState {
  platform: AppPlatform
  channel: string
  versionName: string
  versionCode: string
  minSupportedCode: string
  status: AppReleaseStatus
  forceUpdate: boolean
  cosKey: string
  sha256: string
  fileSize: string
  releaseNotes: string
}

interface OtaFormState {
  platform: AppPlatform
  channel: string
  runtimeVersion: string
  bundleVersion: string
  cosPrefix: string
  sha256: string
  manifestJson: string
  releaseNotes: string
  status: AppReleaseStatus
}

function makeInitialReleaseForm(): ReleaseFormState {
  return {
    platform: 'android',
    channel: 'stable',
    versionName: '',
    versionCode: '1',
    minSupportedCode: '1',
    status: 'draft',
    forceUpdate: false,
    cosKey: '',
    sha256: '',
    fileSize: '0',
    releaseNotes: '',
  }
}

function makeInitialOtaForm(): OtaFormState {
  return {
    platform: 'android',
    channel: 'stable',
    runtimeVersion: '',
    bundleVersion: '',
    cosPrefix: '',
    sha256: '',
    manifestJson: '',
    releaseNotes: '',
    status: 'draft',
  }
}

function formatTimeShort(iso: string | null, locale: string): string {
  if (!iso) return '—'
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return iso
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms))
}

function formatMegabytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0.00 MB'
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function sanitizeFilenameForCosKey(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
  if (!cleaned) return 'release.apk'
  return cleaned.toLowerCase().endsWith('.apk') ? cleaned : `${cleaned}.apk`
}

function suggestReleaseCosKey(
  platform: AppPlatform,
  channel: string,
  versionName: string,
  fileName: string,
): string {
  const safeChannel = channel.trim().replace(/[^a-z0-9_-]/gi, '') || 'stable'
  const safeVersion = versionName.trim().replace(/[^a-zA-Z0-9._-]/g, '')
  const safeFile = sanitizeFilenameForCosKey(fileName)
  const prefix = safeVersion ? `${safeVersion}-${safeFile}` : safeFile
  return `app-releases/${platform}/${safeChannel}/${prefix}`
}

function statusBadgeClass(status: AppReleaseStatus): string {
  if (status === 'published') {
    return 'border-[#166534]/30 bg-[#EAF4ED] text-[#166534]'
  }
  if (status === 'archived') {
    return 'border-[var(--line)] bg-[var(--bg-desk)]/70 text-[var(--ink-muted)]'
  }
  return 'border-[var(--brass)]/45 bg-[#F2EBDC] text-[var(--ink)]'
}

export interface AdminMobileAppSectionProps {
  onUnauthorized: () => void
}

/** `/admin/mobile-app`: APK release management, JS OTA bundles, and Android App Links status. */
export function AdminMobileAppSection({
  onUnauthorized,
}: AdminMobileAppSectionProps) {
  const { locale, t } = useLocale()
  const motionOn = useMotionEnabled()

  const [activeTab, setActiveTab] = useState<MobileAppTab>('releases')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  // Releases state
  const [releases, setReleases] = useState<AppReleaseRecord[]>([])
  const [cosConfigured, setCosConfigured] = useState(false)
  const [releasesLoading, setReleasesLoading] = useState(true)
  const [releaseBusyId, setReleaseBusyId] = useState<string | null>(null)
  const [copiedReleaseId, setCopiedReleaseId] = useState<string | null>(null)
  const [pendingDeleteRelease, setPendingDeleteRelease] =
    useState<AppReleaseRecord | null>(null)
  const [releaseForm, setReleaseForm] = useState<ReleaseFormState>(
    makeInitialReleaseForm,
  )
  const [selectedApkFile, setSelectedApkFile] = useState<File | null>(null)
  const [uploadedFileKey, setUploadedFileKey] = useState<string | null>(null)
  const [hashingApk, setHashingApk] = useState(false)
  const [uploadingApk, setUploadingApk] = useState(false)
  const [submittingRelease, setSubmittingRelease] = useState(false)
  const apkInputRef = useRef<HTMLInputElement | null>(null)

  // OTA state
  const [otaBundles, setOtaBundles] = useState<AppOtaBundleRecord[]>([])
  const [otaLoading, setOtaLoading] = useState(true)
  const [otaBusyId, setOtaBusyId] = useState<string | null>(null)
  const [pendingDeleteOta, setPendingDeleteOta] =
    useState<AppOtaBundleRecord | null>(null)
  const [otaForm, setOtaForm] = useState<OtaFormState>(makeInitialOtaForm)
  const [submittingOta, setSubmittingOta] = useState(false)
  const manifestInputRef = useRef<HTMLInputElement | null>(null)

  // App Links state
  const [assetLinks, setAssetLinks] = useState<AndroidAssetLinkStatement[]>([])
  const [assetLinksLoading, setAssetLinksLoading] = useState(false)
  const [assetLinksError, setAssetLinksError] = useState<string | null>(null)

  const handleApiError = useCallback(
    (err: unknown, fallbackMessage: string) => {
      if (err instanceof AdminMobileAppApiError && err.status === 401) {
        onUnauthorized()
        return
      }
      setError(err instanceof Error ? err.message : fallbackMessage)
    },
    [onUnauthorized],
  )

  const loadReleases = useCallback(async () => {
    setReleasesLoading(true)
    setError(null)
    try {
      const res = await fetchAdminAppReleases()
      setReleases(res.items)
      setCosConfigured(res.cosReleasesConfigured)
    } catch (err) {
      handleApiError(err, t('admin:mobileApp.errLoadReleases'))
    } finally {
      setReleasesLoading(false)
    }
  }, [handleApiError, t])

  const loadOtaBundles = useCallback(async () => {
    setOtaLoading(true)
    setError(null)
    try {
      const res = await fetchAdminOtaBundles()
      setOtaBundles(res.items)
      setCosConfigured(res.cosReleasesConfigured)
    } catch (err) {
      handleApiError(err, t('admin:mobileApp.errLoadOta'))
    } finally {
      setOtaLoading(false)
    }
  }, [handleApiError, t])

  const loadAssetLinks = useCallback(async () => {
    setAssetLinksLoading(true)
    setAssetLinksError(null)
    try {
      const data = await fetchPublicAssetLinks()
      setAssetLinks(data)
    } catch (err) {
      setAssetLinks([])
      setAssetLinksError(
        err instanceof Error ? err.message : t('admin:mobileApp.errLoadAppLinks'),
      )
    } finally {
      setAssetLinksLoading(false)
    }
  }, [t])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void Promise.all([loadReleases(), loadOtaBundles(), loadAssetLinks()])
    }, 0)
    return () => window.clearTimeout(timer)
  }, [loadReleases, loadOtaBundles, loadAssetLinks])

  const targetFingerprints = useMemo(() => {
    const fingerprints: string[] = []
    for (const stmt of assetLinks) {
      if (
        stmt.target?.namespace === 'android_app' &&
        stmt.target.package_name === ANDROID_APP_PACKAGE_NAME &&
        Array.isArray(stmt.target.sha256_cert_fingerprints)
      ) {
        for (const fp of stmt.target.sha256_cert_fingerprints) {
          if (typeof fp === 'string' && fp.trim()) {
            fingerprints.push(fp.trim())
          }
        }
      }
    }
    return fingerprints
  }, [assetLinks])

  async function handleApkFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null
    setSelectedApkFile(file)
    setUploadedFileKey(null)
    setError(null)
    setNotice(null)
    if (!file) return

    setHashingApk(true)
    try {
      const hex = await computeFileSha256Hex(file)
      setReleaseForm((prev) => ({
        ...prev,
        sha256: hex,
        fileSize: String(file.size),
        cosKey:
          prev.cosKey.trim() ||
          suggestReleaseCosKey(
            prev.platform,
            prev.channel,
            prev.versionName,
            file.name,
          ),
      }))
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t('admin:mobileApp.errHashFile'),
      )
    } finally {
      setHashingApk(false)
    }
  }

  async function uploadSelectedApkToCos(cosKey: string): Promise<string> {
    if (!selectedApkFile) return cosKey
    const contentType =
      selectedApkFile.type && selectedApkFile.type.trim()
        ? selectedApkFile.type.trim()
        : 'application/vnd.android.package-archive'
    setUploadingApk(true)
    try {
      const presigned = await presignAdminReleaseAsset({
        cosKey,
        contentType,
      })
      await uploadFileToPresignedUrl(
        presigned.putUrl,
        selectedApkFile,
        presigned.contentType,
      )
      setUploadedFileKey(presigned.cosKey)
      return presigned.cosKey
    } finally {
      setUploadingApk(false)
    }
  }

  async function handleUploadApkNow() {
    if (!selectedApkFile || !cosConfigured) return
    const targetKey = releaseForm.cosKey.trim()
    if (!targetKey) {
      setError(t('admin:mobileApp.errMissingCosKey'))
      return
    }
    setError(null)
    setNotice(null)
    try {
      const finalKey = await uploadSelectedApkToCos(targetKey)
      setReleaseForm((prev) => ({ ...prev, cosKey: finalKey }))
      setNotice(t('admin:mobileApp.uploadSuccess', { cosKey: finalKey }))
    } catch (err) {
      handleApiError(err, t('admin:mobileApp.errUploadCos'))
    }
  }

  async function handleCreateRelease(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setNotice(null)

    const versionName = releaseForm.versionName.trim()
    const channel = releaseForm.channel.trim() || 'stable'
    const versionCode = Number.parseInt(releaseForm.versionCode, 10)
    const minSupportedCode = Number.parseInt(releaseForm.minSupportedCode, 10)
    const fileSize = Number.parseInt(releaseForm.fileSize, 10)
    let cosKey = releaseForm.cosKey.trim()
    const sha256 = releaseForm.sha256.trim().toLowerCase()

    if (!versionName) {
      setError(t('admin:mobileApp.errMissingVersion'))
      return
    }
    if (!Number.isInteger(versionCode) || versionCode < 1) {
      setError(t('admin:mobileApp.errInvalidVersionCode'))
      return
    }
    if (!Number.isInteger(minSupportedCode) || minSupportedCode < 1) {
      setError(t('admin:mobileApp.errInvalidMinCode'))
      return
    }
    if (!cosKey) {
      setError(t('admin:mobileApp.errMissingCosKey'))
      return
    }
    if (!SHA256_HEX_RE.test(sha256)) {
      setError(t('admin:mobileApp.errInvalidSha256'))
      return
    }
    if (!Number.isInteger(fileSize) || fileSize < 0) {
      setError(t('admin:mobileApp.errInvalidFileSize'))
      return
    }

    setSubmittingRelease(true)
    try {
      if (selectedApkFile && cosConfigured && uploadedFileKey !== cosKey) {
        cosKey = await uploadSelectedApkToCos(cosKey)
      }
      const created = await createAdminAppRelease({
        platform: releaseForm.platform,
        channel,
        versionName,
        versionCode,
        minSupportedCode,
        forceUpdate: releaseForm.forceUpdate,
        releaseNotes: releaseForm.releaseNotes.trim(),
        cosKey,
        sha256,
        fileSize,
        status: releaseForm.status,
      })
      setReleases((prev) => [created, ...prev])
      setReleaseForm(makeInitialReleaseForm())
      setSelectedApkFile(null)
      setUploadedFileKey(null)
      if (apkInputRef.current) apkInputRef.current.value = ''
      setNotice(
        t('admin:mobileApp.releaseCreated', {
          version: created.versionName,
          code: created.versionCode,
        }),
      )
    } catch (err) {
      handleApiError(err, t('admin:mobileApp.errSaveRelease'))
    } finally {
      setSubmittingRelease(false)
    }
  }

  async function handleReleaseStatusChange(
    item: AppReleaseRecord,
    nextStatus: AppReleaseStatus,
  ) {
    setReleaseBusyId(item.id)
    setError(null)
    setNotice(null)
    try {
      const updated = await updateAdminAppRelease(item.id, { status: nextStatus })
      setReleases((prev) =>
        prev.map((row) => (row.id === updated.id ? updated : row)),
      )
    } catch (err) {
      handleApiError(err, t('admin:mobileApp.errSaveRelease'))
    } finally {
      setReleaseBusyId(null)
    }
  }

  async function handleCopyReleaseLink(item: AppReleaseRecord) {
    const path = buildReleaseDownloadPath(item.id)
    const fullUrl =
      typeof window !== 'undefined' && window.location?.origin
        ? `${window.location.origin}${path}`
        : path
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(fullUrl)
      }
      setCopiedReleaseId(item.id)
      window.setTimeout(() => {
        setCopiedReleaseId((cur) => (cur === item.id ? null : cur))
      }, 1800)
    } catch {
      setError(t('admin:mobileApp.errCopyLink'))
    }
  }

  async function handleConfirmDeleteRelease() {
    if (!pendingDeleteRelease) return
    const target = pendingDeleteRelease
    setReleaseBusyId(target.id)
    setError(null)
    try {
      await deleteAdminAppRelease(target.id)
      setReleases((prev) => prev.filter((row) => row.id !== target.id))
      setPendingDeleteRelease(null)
    } catch (err) {
      setPendingDeleteRelease(null)
      handleApiError(err, t('admin:mobileApp.errDeleteRelease'))
    } finally {
      setReleaseBusyId(null)
    }
  }

  async function handleManifestFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setError(null)
    try {
      const text = await file.text()
      let nextSha = ''
      if (!otaForm.sha256.trim()) {
        nextSha = await computeFileSha256Hex(file)
      }
      setOtaForm((prev) => ({
        ...prev,
        manifestJson: text,
        sha256: prev.sha256.trim() || nextSha,
      }))
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t('admin:mobileApp.errReadManifestFile'),
      )
    } finally {
      if (manifestInputRef.current) manifestInputRef.current.value = ''
    }
  }

  async function handleCreateOta(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setNotice(null)

    const channel = otaForm.channel.trim() || 'stable'
    const runtimeVersion = otaForm.runtimeVersion.trim()
    const bundleVersion = otaForm.bundleVersion.trim()
    const cosPrefix = otaForm.cosPrefix.trim()
    const sha256 = otaForm.sha256.trim().toLowerCase()
    const manifestJson = otaForm.manifestJson.trim()

    if (!runtimeVersion || !bundleVersion) {
      setError(t('admin:mobileApp.errMissingOtaVersion'))
      return
    }
    if (!cosPrefix) {
      setError(t('admin:mobileApp.errMissingCosPrefix'))
      return
    }
    if (!SHA256_HEX_RE.test(sha256)) {
      setError(t('admin:mobileApp.errInvalidSha256'))
      return
    }
    try {
      const parsed: unknown = JSON.parse(manifestJson)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        setError(t('admin:mobileApp.errInvalidManifestJson'))
        return
      }
    } catch {
      setError(t('admin:mobileApp.errInvalidManifestJson'))
      return
    }

    setSubmittingOta(true)
    try {
      const created = await createAdminOtaBundle({
        platform: otaForm.platform,
        channel,
        runtimeVersion,
        bundleVersion,
        cosPrefix,
        sha256,
        manifestJson,
        releaseNotes: otaForm.releaseNotes.trim(),
        status: otaForm.status,
      })
      setOtaBundles((prev) => [created, ...prev])
      setOtaForm(makeInitialOtaForm())
      setNotice(
        t('admin:mobileApp.otaCreated', {
          bundleVersion: created.bundleVersion,
          runtimeVersion: created.runtimeVersion,
        }),
      )
    } catch (err) {
      handleApiError(err, t('admin:mobileApp.errSaveOta'))
    } finally {
      setSubmittingOta(false)
    }
  }

  async function handleOtaStatusChange(
    item: AppOtaBundleRecord,
    nextStatus: AppReleaseStatus,
  ) {
    setOtaBusyId(item.id)
    setError(null)
    setNotice(null)
    try {
      const updated = await updateAdminOtaBundle(item.id, { status: nextStatus })
      setOtaBundles((prev) =>
        prev.map((row) => (row.id === updated.id ? updated : row)),
      )
    } catch (err) {
      handleApiError(err, t('admin:mobileApp.errSaveOta'))
    } finally {
      setOtaBusyId(null)
    }
  }

  async function handleConfirmDeleteOta() {
    if (!pendingDeleteOta) return
    const target = pendingDeleteOta
    setOtaBusyId(target.id)
    setError(null)
    try {
      await deleteAdminOtaBundle(target.id)
      setOtaBundles((prev) => prev.filter((row) => row.id !== target.id))
      setPendingDeleteOta(null)
    } catch (err) {
      setPendingDeleteOta(null)
      handleApiError(err, t('admin:mobileApp.errDeleteOta'))
    } finally {
      setOtaBusyId(null)
    }
  }

  return (
    <div className="space-y-4" data-testid="admin-mobile-app-section">
      {/* Sub-navigation bar */}
      <LayoutGroup id="admin-mobile-app-tabs">
        <div className="max-w-full overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <div
            role="tablist"
            aria-label={t('admin:mobileApp.tabsAria')}
            className="inline-flex w-full min-w-fit flex-nowrap items-center rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-0.5 sm:w-fit"
          >
            {MOBILE_APP_TABS.map((tabId) => {
              const active = activeTab === tabId
              return (
                <button
                  key={tabId}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`admin-mobile-tab-${tabId}`}
                  onClick={() => {
                    setActiveTab(tabId)
                    setError(null)
                    setNotice(null)
                  }}
                  className={`relative min-h-9 flex-1 shrink-0 whitespace-nowrap px-2.5 py-1 text-xs transition-colors sm:flex-none sm:px-4 ${
                    active
                      ? 'font-semibold text-[var(--accent)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {active ? (
                    <motion.span
                      layoutId="admin-mobile-app-tab-pill"
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/65 bg-[var(--bg-elevated)]"
                      transition={motionSpring(motionOn, MOTION_SPRINGS.snappy)}
                    />
                  ) : null}
                  <span className="relative z-10">
                    {t(`admin:mobileApp.tabs.${tabId}`)}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      </LayoutGroup>

      {error ? (
        <p className="rounded-[2px] border border-[var(--danger)]/35 bg-[#F4E6E3] px-3 py-2 text-xs text-[var(--danger)]">
          {error}
        </p>
      ) : null}

      {notice ? (
        <p className="rounded-[2px] border border-[#166534]/30 bg-[#EAF4ED] px-3 py-2 text-xs text-[#166534]">
          {notice}
        </p>
      ) : null}

      <div className="relative overflow-x-clip">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.div
            key={activeTab}
            role="tabpanel"
            initial={motionOn ? { opacity: 0, y: 5 } : false}
            animate={{ opacity: 1, y: 0 }}
            exit={
              motionOn
                ? {
                    opacity: 0,
                    y: -3,
                    pointerEvents: 'none',
                    transition: motionExitTransition(motionOn, 0.12),
                  }
                : { opacity: 0, pointerEvents: 'none' }
            }
            transition={motionTransition(motionOn, 0.17)}
            className="space-y-5"
          >
            {activeTab === 'releases' ? (
              <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
                {/* Releases list */}
                <section className="grimoire-card relative space-y-4 p-4 sm:p-5">
                  <TarotCornerBrackets className="z-10" />
                  <div className="relative z-10 flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <h2 className="heading-card">
                        {t('admin:mobileApp.releases.listTitle')}
                      </h2>
                      <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
                        {cosConfigured
                          ? t('admin:mobileApp.cosConfigured')
                          : t('admin:mobileApp.cosUnconfigured')}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={releasesLoading}
                      onClick={() => void loadReleases()}
                      className="btn-secondary min-h-8 shrink-0 px-3 text-xs"
                    >
                      {t('admin:mobileApp.refreshBtn')}
                    </button>
                  </div>

                  <div className="relative z-10 border-t border-[var(--line)]/65 pt-3">
                    {releasesLoading ? (
                      <p className="py-6 text-center text-xs text-[var(--ink-muted)]">
                        {t('admin:mobileApp.loading')}
                      </p>
                    ) : releases.length === 0 ? (
                      <p className="py-6 text-center text-xs text-[var(--ink-muted)]">
                        {t('admin:mobileApp.releases.empty')}
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {releases.map((item) => {
                          const busy = releaseBusyId === item.id
                          return (
                            <div
                              key={item.id}
                              data-testid={`admin-release-row-${item.id}`}
                              className="space-y-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/70 p-3 text-xs"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-semibold text-[var(--ink)]">
                                    v{item.versionName}
                                  </span>
                                  <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                                    #{item.versionCode}
                                  </span>
                                  <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[11px] uppercase text-[var(--ink-muted)]">
                                    {item.platform}
                                  </span>
                                  <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[11px] text-[var(--ink)]">
                                    {item.channel}
                                  </span>
                                  <span
                                    className={`rounded-[2px] border px-1.5 py-0.5 text-[11px] font-medium ${statusBadgeClass(item.status)}`}
                                  >
                                    {t(`admin:mobileApp.status.${item.status}`)}
                                  </span>
                                  {item.forceUpdate ? (
                                    <span className="rounded-[2px] border border-[var(--accent)]/40 bg-[#F4E6E3] px-1.5 py-0.5 text-[11px] font-medium text-[var(--accent)]">
                                      {t('admin:mobileApp.releases.forceBadge')}
                                    </span>
                                  ) : null}
                                </div>
                                <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                                  {formatTimeShort(
                                    item.publishedAt ?? item.createdAt,
                                    locale,
                                  )}
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--ink-muted)]">
                                <span className="tabular-nums">
                                  {formatMegabytes(item.fileSize)}
                                </span>
                                <span className="tabular-nums">
                                  {t('admin:mobileApp.releases.minCodeMeta', {
                                    code: item.minSupportedCode,
                                  })}
                                </span>
                                <span
                                  title={item.sha256}
                                  className="font-mono text-[var(--ink)]"
                                >
                                  SHA-256: {item.sha256.slice(0, 12)}…
                                </span>
                                <span className="break-all font-mono">
                                  {item.cosKey}
                                </span>
                              </div>

                              {item.releaseNotes ? (
                                <p className="whitespace-pre-wrap rounded-[2px] border border-[var(--line)]/60 bg-[var(--bg-elevated)]/70 px-2.5 py-1.5 text-[11px] leading-relaxed text-[var(--ink)]">
                                  {item.releaseNotes}
                                </p>
                              ) : null}

                              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                {item.status !== 'published' ? (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      void handleReleaseStatusChange(
                                        item,
                                        'published',
                                      )
                                    }
                                    className="btn-primary min-h-7 px-2.5 text-[11px]"
                                  >
                                    {t('admin:mobileApp.actions.publish')}
                                  </button>
                                ) : null}
                                {item.status !== 'archived' ? (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      void handleReleaseStatusChange(
                                        item,
                                        'archived',
                                      )
                                    }
                                    className="btn-secondary min-h-7 px-2.5 text-[11px]"
                                  >
                                    {t('admin:mobileApp.actions.archive')}
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleCopyReleaseLink(item)}
                                  className="btn-secondary min-h-7 px-2.5 text-[11px]"
                                >
                                  {copiedReleaseId === item.id
                                    ? t('admin:mobileApp.actions.copied')
                                    : t('admin:mobileApp.actions.copyDownload')}
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => setPendingDeleteRelease(item)}
                                  className="btn-danger min-h-7 px-2.5 text-[11px]"
                                >
                                  {t('admin:mobileApp.actions.delete')}
                                </button>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>
                </section>

                {/* New release form */}
                <section className="grimoire-card relative space-y-4 p-4 sm:p-5">
                  <TarotCornerBrackets className="z-10" />
                  <div className="relative z-10 space-y-1">
                    <h2 className="heading-card">
                      {t('admin:mobileApp.releases.formTitle')}
                    </h2>
                    <p className="text-xs text-[var(--ink-muted)]">
                      {t('admin:mobileApp.releases.formHint')}
                    </p>
                  </div>

                  <form
                    data-testid="admin-release-form"
                    onSubmit={(e) => void handleCreateRelease(e)}
                    className="relative z-10 space-y-3"
                  >
                    {/* Local APK picker */}
                    <div className="space-y-2 rounded-[2px] border border-dashed border-[var(--brass)]/65 bg-[var(--bg-panel)]/65 p-3">
                      <label className="block text-[11px] font-medium text-[var(--ink)]">
                        {t('admin:mobileApp.releases.apkFileLabel')}
                        <input
                          ref={apkInputRef}
                          type="file"
                          accept=".apk,application/vnd.android.package-archive"
                          onChange={(e) => void handleApkFileChange(e)}
                          className="mt-1 block w-full text-xs text-[var(--ink-muted)] file:mr-2.5 file:rounded-[2px] file:border file:border-[var(--line)] file:bg-[var(--bg-elevated)] file:px-2.5 file:py-1 file:text-xs file:text-[var(--ink)] hover:file:border-[var(--brass)]"
                        />
                      </label>

                      {selectedApkFile ? (
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--ink-muted)]">
                          <span className="truncate">
                            {selectedApkFile.name} (
                            {formatMegabytes(selectedApkFile.size)})
                            {hashingApk
                              ? ` · ${t('admin:mobileApp.releases.hashing')}`
                              : uploadedFileKey &&
                                  uploadedFileKey === releaseForm.cosKey.trim()
                                ? ` · ${t('admin:mobileApp.releases.uploadedTag')}`
                                : ''}
                          </span>
                          {cosConfigured ? (
                            <button
                              type="button"
                              disabled={hashingApk || uploadingApk}
                              onClick={() => void handleUploadApkNow()}
                              className="btn-secondary min-h-7 px-2.5 text-[11px]"
                            >
                              {uploadingApk
                                ? t('admin:mobileApp.releases.uploading')
                                : t('admin:mobileApp.releases.uploadCosBtn')}
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <label className="text-[11px] text-[var(--ink-muted)]">
                        {t('admin:mobileApp.fields.platform')}
                        <select
                          name="platform"
                          value={releaseForm.platform}
                          onChange={(e) =>
                            setReleaseForm((prev) => ({
                              ...prev,
                              platform: e.target.value as AppPlatform,
                            }))
                          }
                          className="mt-0.5 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
                        >
                          {APP_PLATFORMS.map((p) => (
                            <option key={p} value={p}>
                              {p}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="text-[11px] text-[var(--ink-muted)]">
                        {t('admin:mobileApp.fields.channel')}
                        <input
                          type="text"
                          name="channel"
                          required
                          value={releaseForm.channel}
                          onChange={(e) =>
                            setReleaseForm((prev) => ({
                              ...prev,
                              channel: e.target.value,
                            }))
                          }
                          placeholder="stable"
                          className="mt-0.5 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
                        />
                      </label>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      <label className="text-[11px] text-[var(--ink-muted)]">
                        {t('admin:mobileApp.fields.versionName')}
                        <input
                          type="text"
                          name="versionName"
                          required
                          value={releaseForm.versionName}
                          onChange={(e) =>
                            setReleaseForm((prev) => ({
                              ...prev,
                              versionName: e.target.value,
                            }))
                          }
                          placeholder="1.0.0"
                          className="mt-0.5 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
                        />
                      </label>

                      <label className="text-[11px] text-[var(--ink-muted)]">
                        {t('admin:mobileApp.fields.versionCode')}
                        <input
                          type="number"
                          name="versionCode"
                          required
                          min={1}
                          step={1}
                          value={releaseForm.versionCode}
                          onChange={(e) =>
                            setReleaseForm((prev) => ({
                              ...prev,
                              versionCode: e.target.value,
                            }))
                          }
                          className="mt-0.5 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--ink)] tabular-nums outline-none focus:border-[var(--brass)]"
                        />
                      </label>

                      <label className="text-[11px] text-[var(--ink-muted)]">
                        {t('admin:mobileApp.fields.minSupportedCode')}
                        <input
                          type="number"
                          name="minSupportedCode"
                          required
                          min={1}
                          step={1}
                          value={releaseForm.minSupportedCode}
                          onChange={(e) =>
                            setReleaseForm((prev) => ({
                              ...prev,
                              minSupportedCode: e.target.value,
                            }))
                          }
                          className="mt-0.5 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--ink)] tabular-nums outline-none focus:border-[var(--brass)]"
                        />
                      </label>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <label className="text-[11px] text-[var(--ink-muted)]">
                        {t('admin:mobileApp.fields.status')}
                        <select
                          name="status"
                          value={releaseForm.status}
                          onChange={(e) =>
                            setReleaseForm((prev) => ({
                              ...prev,
                              status: e.target.value as AppReleaseStatus,
                            }))
                          }
                          className="mt-0.5 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
                        >
                          {APP_RELEASE_STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {t(`admin:mobileApp.status.${s}`)}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="text-[11px] text-[var(--ink-muted)]">
                        {t('admin:mobileApp.fields.fileSize')}
                        <input
                          type="number"
                          name="fileSize"
                          min={0}
                          step={1}
                          value={releaseForm.fileSize}
                          onChange={(e) =>
                            setReleaseForm((prev) => ({
                              ...prev,
                              fileSize: e.target.value,
                            }))
                          }
                          className="mt-0.5 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--ink)] tabular-nums outline-none focus:border-[var(--brass)]"
                        />
                      </label>
                    </div>

                    <label className="block text-[11px] text-[var(--ink-muted)]">
                      {t('admin:mobileApp.fields.cosKey')}
                      <input
                        type="text"
                        name="cosKey"
                        required
                        value={releaseForm.cosKey}
                        onChange={(e) =>
                          setReleaseForm((prev) => ({
                            ...prev,
                            cosKey: e.target.value,
                          }))
                        }
                        placeholder="app-releases/android/stable/1.0.0.apk"
                        className="mt-0.5 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 font-mono text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
                      />
                    </label>

                    <label className="block text-[11px] text-[var(--ink-muted)]">
                      {t('admin:mobileApp.fields.sha256')}
                      <input
                        type="text"
                        name="sha256"
                        required
                        value={releaseForm.sha256}
                        onChange={(e) =>
                          setReleaseForm((prev) => ({
                            ...prev,
                            sha256: e.target.value,
                          }))
                        }
                        placeholder="64-character lowercase SHA-256 hex"
                        className="mt-0.5 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 font-mono text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
                      />
                    </label>

                    <label className="flex items-center gap-2 text-xs text-[var(--ink)]">
                      <input
                        type="checkbox"
                        name="forceUpdate"
                        checked={releaseForm.forceUpdate}
                        onChange={(e) =>
                          setReleaseForm((prev) => ({
                            ...prev,
                            forceUpdate: e.target.checked,
                          }))
                        }
                        className="size-3.5 accent-[var(--accent)]"
                      />
                      <span>{t('admin:mobileApp.fields.forceUpdate')}</span>
                    </label>

                    <label className="block text-[11px] text-[var(--ink-muted)]">
                      {t('admin:mobileApp.fields.releaseNotes')}
                      <textarea
                        name="releaseNotes"
                        rows={3}
                        value={releaseForm.releaseNotes}
                        onChange={(e) =>
                          setReleaseForm((prev) => ({
                            ...prev,
                            releaseNotes: e.target.value,
                          }))
                        }
                        placeholder={t('admin:mobileApp.fields.releaseNotesPlaceholder')}
                        className="mt-0.5 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
                      />
                    </label>

                    <button
                      type="submit"
                      data-testid="admin-release-submit-btn"
                      disabled={submittingRelease || hashingApk || uploadingApk}
                      className="btn-primary min-h-9 w-full px-4 text-xs"
                    >
                      {submittingRelease || uploadingApk
                        ? t('admin:mobileApp.submitting')
                        : t('admin:mobileApp.releases.submitBtn')}
                    </button>
                  </form>
                </section>
              </div>
            ) : activeTab === 'ota' ? (
              <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
                {/* OTA bundles list */}
                <section className="grimoire-card relative space-y-4 p-4 sm:p-5">
                  <TarotCornerBrackets className="z-10" />
                  <div className="relative z-10 flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <h2 className="heading-card">
                        {t('admin:mobileApp.ota.listTitle')}
                      </h2>
                      <p className="text-xs text-[var(--ink-muted)]">
                        {t('admin:mobileApp.ota.listHint')}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={otaLoading}
                      onClick={() => void loadOtaBundles()}
                      className="btn-secondary min-h-8 shrink-0 px-3 text-xs"
                    >
                      {t('admin:mobileApp.refreshBtn')}
                    </button>
                  </div>

                  <div className="relative z-10 border-t border-[var(--line)]/65 pt-3">
                    {otaLoading ? (
                      <p className="py-6 text-center text-xs text-[var(--ink-muted)]">
                        {t('admin:mobileApp.loading')}
                      </p>
                    ) : otaBundles.length === 0 ? (
                      <p className="py-6 text-center text-xs text-[var(--ink-muted)]">
                        {t('admin:mobileApp.ota.empty')}
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {otaBundles.map((item) => {
                          const busy = otaBusyId === item.id
                          return (
                            <div
                              key={item.id}
                              data-testid={`admin-ota-row-${item.id}`}
                              className="space-y-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/70 p-3 text-xs"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-semibold text-[var(--ink)]">
                                    {item.bundleVersion}
                                  </span>
                                  <span className="rounded-[2px] border border-[var(--crystal)]/35 bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--crystal)]">
                                    runtime {item.runtimeVersion}
                                  </span>
                                  <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[11px] uppercase text-[var(--ink-muted)]">
                                    {item.platform}
                                  </span>
                                  <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[11px] text-[var(--ink)]">
                                    {item.channel}
                                  </span>
                                  <span
                                    className={`rounded-[2px] border px-1.5 py-0.5 text-[11px] font-medium ${statusBadgeClass(item.status)}`}
                                  >
                                    {t(`admin:mobileApp.status.${item.status}`)}
                                  </span>
                                </div>
                                <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                                  {formatTimeShort(
                                    item.publishedAt ?? item.createdAt,
                                    locale,
                                  )}
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--ink-muted)]">
                                <span
                                  title={item.sha256}
                                  className="font-mono text-[var(--ink)]"
                                >
                                  SHA-256: {item.sha256.slice(0, 12)}…
                                </span>
                                <span className="break-all font-mono">
                                  {item.cosPrefix}
                                </span>
                              </div>

                              {item.releaseNotes ? (
                                <p className="whitespace-pre-wrap rounded-[2px] border border-[var(--line)]/60 bg-[var(--bg-elevated)]/70 px-2.5 py-1.5 text-[11px] leading-relaxed text-[var(--ink)]">
                                  {item.releaseNotes}
                                </p>
                              ) : null}

                              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                {item.status !== 'published' ? (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      void handleOtaStatusChange(item, 'published')
                                    }
                                    className="btn-primary min-h-7 px-2.5 text-[11px]"
                                  >
                                    {t('admin:mobileApp.actions.publish')}
                                  </button>
                                ) : null}
                                {item.status !== 'archived' ? (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      void handleOtaStatusChange(item, 'archived')
                                    }
                                    className="btn-secondary min-h-7 px-2.5 text-[11px]"
                                  >
                                    {t('admin:mobileApp.actions.archive')}
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => setPendingDeleteOta(item)}
                                  className="btn-danger min-h-7 px-2.5 text-[11px]"
                                >
                                  {t('admin:mobileApp.actions.delete')}
                                </button>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>
                </section>

                {/* New OTA bundle form */}
                <section className="grimoire-card relative space-y-4 p-4 sm:p-5">
                  <TarotCornerBrackets className="z-10" />
                  <div className="relative z-10 space-y-1">
                    <h2 className="heading-card">
                      {t('admin:mobileApp.ota.formTitle')}
                    </h2>
                    <p className="text-xs text-[var(--ink-muted)]">
                      {t('admin:mobileApp.ota.formHint')}
                    </p>
                  </div>

                  <form
                    data-testid="admin-ota-form"
                    onSubmit={(e) => void handleCreateOta(e)}
                    className="relative z-10 space-y-3"
                  >
                    <div className="grid grid-cols-2 gap-2.5">
                      <label className="text-[11px] text-[var(--ink-muted)]">
                        {t('admin:mobileApp.fields.platform')}
                        <select
                          name="platform"
                          value={otaForm.platform}
                          onChange={(e) =>
                            setOtaForm((prev) => ({
                              ...prev,
                              platform: e.target.value as AppPlatform,
                            }))
                          }
                          className="mt-0.5 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
                        >
                          {APP_PLATFORMS.map((p) => (
                            <option key={p} value={p}>
                              {p}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="text-[11px] text-[var(--ink-muted)]">
                        {t('admin:mobileApp.fields.channel')}
                        <input
                          type="text"
                          name="channel"
                          required
                          value={otaForm.channel}
                          onChange={(e) =>
                            setOtaForm((prev) => ({
                              ...prev,
                              channel: e.target.value,
                            }))
                          }
                          placeholder="stable"
                          className="mt-0.5 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
                        />
                      </label>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <label className="text-[11px] text-[var(--ink-muted)]">
                        {t('admin:mobileApp.fields.runtimeVersion')}
                        <input
                          type="text"
                          name="runtimeVersion"
                          required
                          value={otaForm.runtimeVersion}
                          onChange={(e) =>
                            setOtaForm((prev) => ({
                              ...prev,
                              runtimeVersion: e.target.value,
                            }))
                          }
                          placeholder="1.0.0"
                          className="mt-0.5 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
                        />
                      </label>

                      <label className="text-[11px] text-[var(--ink-muted)]">
                        {t('admin:mobileApp.fields.bundleVersion')}
                        <input
                          type="text"
                          name="bundleVersion"
                          required
                          value={otaForm.bundleVersion}
                          onChange={(e) =>
                            setOtaForm((prev) => ({
                              ...prev,
                              bundleVersion: e.target.value,
                            }))
                          }
                          placeholder="1.0.0-ota.1"
                          className="mt-0.5 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
                        />
                      </label>
                    </div>

                    <label className="block text-[11px] text-[var(--ink-muted)]">
                      {t('admin:mobileApp.fields.cosPrefix')}
                      <input
                        type="text"
                        name="cosPrefix"
                        required
                        value={otaForm.cosPrefix}
                        onChange={(e) =>
                          setOtaForm((prev) => ({
                            ...prev,
                            cosPrefix: e.target.value,
                          }))
                        }
                        placeholder="app-ota/android/stable/1.0.0-ota.1"
                        className="mt-0.5 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 font-mono text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
                      />
                    </label>

                    <label className="block text-[11px] text-[var(--ink-muted)]">
                      {t('admin:mobileApp.fields.sha256')}
                      <input
                        type="text"
                        name="sha256"
                        required
                        value={otaForm.sha256}
                        onChange={(e) =>
                          setOtaForm((prev) => ({
                            ...prev,
                            sha256: e.target.value,
                          }))
                        }
                        placeholder="64-character lowercase SHA-256 hex"
                        className="mt-0.5 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 font-mono text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
                      />
                    </label>

                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] text-[var(--ink-muted)]">
                          {t('admin:mobileApp.fields.manifestJson')}
                        </span>
                        <label className="btn-secondary inline-flex min-h-7 cursor-pointer items-center px-2.5 text-[11px]">
                          {t('admin:mobileApp.ota.loadManifestFile')}
                          <input
                            ref={manifestInputRef}
                            type="file"
                            accept=".json,application/json"
                            onChange={(e) => void handleManifestFileChange(e)}
                            className="sr-only"
                          />
                        </label>
                      </div>
                      <textarea
                        name="manifestJson"
                        required
                        rows={6}
                        value={otaForm.manifestJson}
                        onChange={(e) =>
                          setOtaForm((prev) => ({
                            ...prev,
                            manifestJson: e.target.value,
                          }))
                        }
                        placeholder='{"launchAsset":{"key":"bundle","fileExtension":".hbc","url":"bundles/android.hbc"},"assets":[]}'
                        className="w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--ink)] outline-none focus:border-[var(--brass)]"
                      />
                    </div>

                    <label className="block text-[11px] text-[var(--ink-muted)]">
                      {t('admin:mobileApp.fields.status')}
                      <select
                        name="status"
                        value={otaForm.status}
                        onChange={(e) =>
                          setOtaForm((prev) => ({
                            ...prev,
                            status: e.target.value as AppReleaseStatus,
                          }))
                        }
                        className="mt-0.5 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
                      >
                        {APP_RELEASE_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {t(`admin:mobileApp.status.${s}`)}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="block text-[11px] text-[var(--ink-muted)]">
                      {t('admin:mobileApp.fields.releaseNotes')}
                      <textarea
                        name="releaseNotes"
                        rows={2}
                        value={otaForm.releaseNotes}
                        onChange={(e) =>
                          setOtaForm((prev) => ({
                            ...prev,
                            releaseNotes: e.target.value,
                          }))
                        }
                        placeholder={t('admin:mobileApp.fields.releaseNotesPlaceholder')}
                        className="mt-0.5 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
                      />
                    </label>

                    <button
                      type="submit"
                      data-testid="admin-ota-submit-btn"
                      disabled={submittingOta}
                      className="btn-primary min-h-9 w-full px-4 text-xs"
                    >
                      {submittingOta
                        ? t('admin:mobileApp.submitting')
                        : t('admin:mobileApp.ota.submitBtn')}
                    </button>
                  </form>
                </section>
              </div>
            ) : (
              <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
                {/* Live assetlinks.json inspection */}
                <section className="grimoire-card relative space-y-4 p-4 sm:p-5">
                  <TarotCornerBrackets className="z-10" />
                  <div className="relative z-10 flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <h2 className="heading-card">
                        {t('admin:mobileApp.applinks.title')}
                      </h2>
                      <p className="text-xs text-[var(--ink-muted)]">
                        {t('admin:mobileApp.applinks.endpointLabel')}{' '}
                        <code className="rounded-[2px] bg-[var(--bg-panel)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--ink)]">
                          /.well-known/assetlinks.json
                        </code>
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={assetLinksLoading}
                      onClick={() => void loadAssetLinks()}
                      className="btn-secondary min-h-8 shrink-0 px-3 text-xs"
                    >
                      {t('admin:mobileApp.refreshBtn')}
                    </button>
                  </div>

                  <div className="relative z-10 space-y-3 border-t border-[var(--line)]/65 pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/70 px-3 py-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[var(--ink-muted)]">
                          {t('admin:mobileApp.applinks.packageLabel')}
                        </span>
                        <code className="font-mono font-semibold text-[var(--ink)]">
                          {ANDROID_APP_PACKAGE_NAME}
                        </code>
                      </div>
                      <span
                        className={`rounded-[2px] border px-2 py-0.5 text-[11px] font-medium ${
                          targetFingerprints.length > 0
                            ? 'border-[#166534]/30 bg-[#EAF4ED] text-[#166534]'
                            : 'border-[var(--brass)]/50 bg-[#F2EBDC] text-[var(--ink)]'
                        }`}
                      >
                        {targetFingerprints.length > 0
                          ? t('admin:mobileApp.applinks.statusConfigured', {
                              count: targetFingerprints.length,
                            })
                          : t('admin:mobileApp.applinks.statusEmpty')}
                      </span>
                    </div>

                    {targetFingerprints.length > 0 ? (
                      <div className="space-y-1.5">
                        <p className="text-[11px] font-medium text-[var(--ink-muted)]">
                          {t('admin:mobileApp.applinks.fingerprintsTitle')}
                        </p>
                        <ul className="space-y-1">
                          {targetFingerprints.map((fp) => (
                            <li
                              key={fp}
                              className="break-all rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--ink)]"
                            >
                              {fp}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    {assetLinksError ? (
                      <p className="rounded-[2px] border border-[var(--danger)]/35 bg-[#F4E6E3] px-3 py-2 text-xs text-[var(--danger)]">
                        {assetLinksError}
                      </p>
                    ) : null}

                    <div className="space-y-1.5">
                      <p className="text-[11px] font-medium text-[var(--ink-muted)]">
                        {t('admin:mobileApp.applinks.rawJsonTitle')}
                      </p>
                      <pre
                        data-testid="admin-applinks-json"
                        className="max-h-80 overflow-auto rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-3 font-mono text-[11px] leading-relaxed text-[var(--ink)]"
                      >
                        {assetLinksLoading
                          ? t('admin:mobileApp.loading')
                          : JSON.stringify(assetLinks, null, 2)}
                      </pre>
                    </div>
                  </div>
                </section>

                {/* Env configuration guide */}
                <section className="grimoire-card relative space-y-3 p-4 sm:p-5">
                  <TarotCornerBrackets className="z-10" />
                  <h2 className="heading-card relative z-10">
                    {t('admin:mobileApp.applinks.guideTitle')}
                  </h2>
                  <p className="relative z-10 text-xs leading-relaxed text-[var(--ink-muted)]">
                    {t('admin:mobileApp.applinks.guideDesc')}
                  </p>
                  <div className="relative z-10 space-y-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-3 text-[11px]">
                    <p className="font-mono font-semibold text-[var(--ink)]">
                      ANDROID_APP_SHA256_FINGERPRINTS
                    </p>
                    <p className="leading-relaxed text-[var(--ink-muted)]">
                      {t('admin:mobileApp.applinks.envFormatHint')}
                    </p>
                    <pre className="overflow-x-auto rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] p-2 font-mono text-[11px] text-[var(--ink)]">
                      ANDROID_APP_SHA256_FINGERPRINTS=AA:BB:CC:...
                    </pre>
                  </div>
                  <p className="relative z-10 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                    {t('admin:mobileApp.applinks.restartHint')}
                  </p>
                </section>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      <GrimoireConfirmDialog
        open={Boolean(pendingDeleteRelease)}
        dialogKey={
          pendingDeleteRelease ? `del-release-${pendingDeleteRelease.id}` : 'del-release'
        }
        title={t('admin:mobileApp.releases.deleteTitle')}
        description={t('admin:mobileApp.releases.deleteDesc', {
          version: pendingDeleteRelease?.versionName ?? '',
          code: pendingDeleteRelease?.versionCode ?? 0,
        })}
        tone="danger"
        busy={Boolean(
          pendingDeleteRelease && releaseBusyId === pendingDeleteRelease.id,
        )}
        onConfirm={() => void handleConfirmDeleteRelease()}
        onCancel={() => setPendingDeleteRelease(null)}
      />

      <GrimoireConfirmDialog
        open={Boolean(pendingDeleteOta)}
        dialogKey={pendingDeleteOta ? `del-ota-${pendingDeleteOta.id}` : 'del-ota'}
        title={t('admin:mobileApp.ota.deleteTitle')}
        description={t('admin:mobileApp.ota.deleteDesc', {
          bundleVersion: pendingDeleteOta?.bundleVersion ?? '',
          runtimeVersion: pendingDeleteOta?.runtimeVersion ?? '',
        })}
        tone="danger"
        busy={Boolean(pendingDeleteOta && otaBusyId === pendingDeleteOta.id)}
        onConfirm={() => void handleConfirmDeleteOta()}
        onCancel={() => setPendingDeleteOta(null)}
      />
    </div>
  )
}
