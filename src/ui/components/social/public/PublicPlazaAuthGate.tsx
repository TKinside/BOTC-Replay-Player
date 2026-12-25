import { useEffect, useState } from 'react'
import type { PublicPlazaTeaserResponse } from '@/lib/socialContent'
import { useAuth } from '../../../hooks/useAuth'
import { useLocale } from '../../../hooks/useLocale'
import { resolveFolioBinding } from '../../../lib/folioTheme'
import { fetchPublicPlazaTeaser } from '../../../lib/socialApi'
import {
  CopperLockIcon,
  FeatureUnlockGate,
  useAccountFeatureGate,
} from '../../auth/FeatureUnlockGate'

/** Parchment sign-in gate with live anonymized folio previews shown when unauthenticated users open `/public`. */
export function PublicPlazaAuthGate() {
  const { t } = useLocale()
  const { authAvailable } = useAuth()
  const gate = useAccountFeatureGate()
  const [teaser, setTeaser] = useState<PublicPlazaTeaserResponse | null>(null)

  useEffect(() => {
    if (!authAvailable) return
    const controller = new AbortController()
    void fetchPublicPlazaTeaser(controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setTeaser(res)
      })
      .catch(() => {
        // Non-blocking preview fetch
      })
    return () => controller.abort()
  }, [authAvailable])

  const previewNode =
    teaser && (teaser.totalPublicMatches > 0 || teaser.featuredFolios.length > 0) ? (
      <div className="space-y-3 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/55 p-3.5 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
          <span className="font-medium text-[var(--ink)]">
            {t('common:publicPlaza.teaserSummary', {
              storytellers: teaser.totalStorytellers,
              matches: teaser.totalPublicMatches,
            })}
          </span>
          {teaser.topScripts.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {teaser.topScripts.slice(0, 3).map((sc) => (
                <span
                  key={sc.scriptName}
                  className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] text-[var(--ink-muted)]"
                >
                  {sc.scriptName} · {sc.count}
                </span>
              ))}
            </div>
          ) : null}
        </div>

        {teaser.featuredFolios.length > 0 ? (
          <div
            className={`grid grid-cols-1 gap-2.5 ${
              teaser.featuredFolios.length === 1
                ? 'mx-auto max-w-sm'
                : teaser.featuredFolios.length === 2
                  ? 'mx-auto max-w-2xl sm:grid-cols-2'
                  : 'sm:grid-cols-3'
            }`}
          >
            {teaser.featuredFolios.map((item) => {
              const binding = resolveFolioBinding(item.seedKey, item.groupBadgeTone)
              const heading = item.folioTitle.trim() || item.displayName
              return (
                <button
                  key={item.seedKey}
                  type="button"
                  onClick={gate.openUnlockModal}
                  style={{
                    backgroundColor: binding.coverBg,
                    borderColor: binding.coverEdge,
                  }}
                  className="group relative flex flex-col gap-2 overflow-hidden rounded-[2px] border px-3.5 py-3 pl-5 text-left transition-colors hover:border-[var(--brass)] touch-manipulation"
                >
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 left-0 w-[3px]"
                    style={{ backgroundColor: binding.spineBg }}
                  />
                  <div className="flex items-start justify-between gap-2">
                    <span className="min-w-0 truncate text-xs font-semibold text-[var(--ink)]">
                      {heading}
                    </span>
                    <CopperLockIcon className="size-3.5 text-[var(--brass)] opacity-80" />
                  </div>
                  <p className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                    {t('common:publicPlaza.teaserFolioCount', {
                      count: item.publicMatchCount,
                    })}
                  </p>
                  {item.topScripts.length > 0 ? (
                    <div className="flex flex-wrap gap-1 pt-0.5 blur-[2px] select-none opacity-80">
                      {item.topScripts.map((name) => (
                        <span
                          key={name}
                          className="rounded-[2px] border border-[var(--line)]/80 bg-[var(--bg-elevated)]/80 px-1.5 py-0.5 text-[10px] text-[var(--ink-muted)]"
                        >
                          {name}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </button>
              )
            })}
          </div>
        ) : null}
      </div>
    ) : undefined

  return (
    <FeatureUnlockGate
      testId="public-plaza-auth-gate"
      loginBtnTestId="public-plaza-login-btn"
      title={t('common:publicPlaza.gateTitle')}
      description={t('common:publicPlaza.gateDesc')}
      primaryLabel={
        gate.canRegister
          ? t('common:publicPlaza.gateRegisterBtn')
          : t('common:publicPlaza.gateLoginBtn')
      }
      emblemVariant="folio"
      preview={previewNode}
    />
  )
}
