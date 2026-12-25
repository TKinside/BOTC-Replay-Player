import { useEffect, useState } from 'react'
import { useAuth } from '../../../hooks/useAuth'
import { useLocale } from '../../../hooks/useLocale'
import {
  fetchGlobalStatsTeaser,
  type GlobalStatsTeaserResponse,
} from '../../../lib/globalStatsApi'
import {
  CopperLockIcon,
  FeatureUnlockGate,
  useAccountFeatureGate,
} from '../../auth/FeatureUnlockGate'

/** Parchment sign-in gate with live anonymized aggregate teaser shown when unauthenticated users open `/stats/global`. */
export function GlobalStatsAuthGate() {
  const { locale, t } = useLocale()
  const { authAvailable } = useAuth()
  const gate = useAccountFeatureGate()
  const [teaser, setTeaser] = useState<GlobalStatsTeaserResponse | null>(null)

  useEffect(() => {
    if (!authAvailable) return
    const controller = new AbortController()
    void fetchGlobalStatsTeaser(controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setTeaser(res)
      })
      .catch(() => {
        // Non-blocking preview fetch
      })
    return () => controller.abort()
  }, [authAvailable])

  const previewNode =
    teaser && teaser.totalMatches > 0 ? (
      <div className="space-y-3 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/55 p-3.5 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-medium text-[var(--ink)] tabular-nums">
            {t('stats:global.teaserSummary', {
              matches: teaser.totalMatches,
              storytellers: teaser.storytellerCount,
            })}
          </span>
          {teaser.goodRate !== null && teaser.evilRate !== null ? (
            <span className="text-[11px] font-medium tabular-nums">
              <span className="text-[#35536B]">
                {t('stats:observatory.goodShort')} {teaser.goodRate}%
              </span>
              <span className="mx-1.5 text-[var(--line)]">/</span>
              <span className="text-[#8E3B36]">
                {t('stats:observatory.evilShort')} {teaser.evilRate}%
              </span>
            </span>
          ) : null}
        </div>

        {teaser.goodRate !== null && teaser.evilRate !== null ? (
          <div className="relative h-[2px] w-full overflow-hidden bg-[var(--line)]/65">
            <span
              aria-hidden="true"
              style={{
                width: `${teaser.goodRate}%`,
              }}
              className="absolute inset-y-0 left-0 bg-[#35536B]"
            />
            <span
              aria-hidden="true"
              style={{
                width: `${teaser.evilRate}%`,
              }}
              className="absolute inset-y-0 right-0 bg-[#8E3B36]"
            />
          </div>
        ) : null}

        {teaser.topScripts.length > 0 ? (
          <div className="divide-y divide-[var(--line)]/70 rounded-[2px] border border-[var(--line)]/85 bg-[var(--bg-elevated)]/80">
            {teaser.topScripts.map((sc, idx) => (
              <div
                key={sc.scriptKey}
                className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="font-mono text-[11px] text-[var(--brass)] tabular-nums">
                    {idx + 1}.
                  </span>
                  <span className="min-w-0 truncate font-medium text-[var(--ink)]">
                    {locale === 'en' ? sc.nameEn : sc.nameZh}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-2.5 text-[11px] text-[var(--ink-muted)] tabular-nums">
                  <span>{t('stats:global.teaserMatches', { count: sc.matches })}</span>
                  <span
                    aria-hidden="true"
                    className="blur-[3px] select-none text-[var(--ink)]"
                  >
                    {sc.goodRate ?? 50}% / {sc.evilRate ?? 50}%
                  </span>
                  <CopperLockIcon className="size-3 text-[var(--brass)] opacity-75" />
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    ) : undefined

  return (
    <FeatureUnlockGate
      testId="global-stats-auth-gate"
      loginBtnTestId="global-stats-login-btn"
      title={t('stats:global.gateTitle')}
      description={t('stats:global.gateDesc')}
      primaryLabel={
        gate.canRegister
          ? t('stats:global.gateRegisterBtn')
          : t('stats:global.gateLoginBtn')
      }
      emblemVariant="folio"
      preview={previewNode}
    />
  )
}
