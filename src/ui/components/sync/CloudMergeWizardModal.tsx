import { useEffect, useState } from 'react'
import { AnimatePresence, useIsPresent } from 'motion/react'
import { getCustomScriptService, getMatchService } from '@/application'
import {
  buildBackupPayload,
  formatBackupFilename,
  serializeBackupPayload,
} from '@/lib/matchBackup'
import type { InitialMergeStrategy } from '@/lib/syncContent'
import { useCloudSync } from '../../hooks/useCloudSync'
import { useLocale } from '../../hooks/useLocale'
import { loadAppSettings } from '../../lib/appSettings'
import { loadCustomAwards } from '../../lib/customAwardsStorage'
import { downloadTextFile } from '../../lib/fileDownload'
import { loadPlayerAliases } from '../../lib/playerAliasStorage'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { GrimoireDialogSurface } from '../motion/GrimoireDialog'

function MergeWizardBody() {
  const { t } = useLocale()
  const sync = useCloudSync()
  const isPresent = useIsPresent()
  const wizard = sync.mergeWizard
  const [strategy, setStrategy] = useState<InitialMergeStrategy>('smart-merge')
  const [exported, setExported] = useState(false)

  useEffect(() => {
    if (!isPresent || !wizard) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !wizard.busy) {
        e.preventDefault()
        sync.deferMergeWizard()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isPresent, sync, wizard])

  if (!wizard) return null

  const uploadOnly = wizard.mode === 'prompt-upload-local'

  async function handleExportBackupFirst() {
    const [matches, scripts] = await Promise.all([
      getMatchService().list(),
      getCustomScriptService().list(),
    ])
    const payload = buildBackupPayload({
      matches,
      playerAliases: loadPlayerAliases(),
      appSettings: loadAppSettings(),
      customScripts: scripts,
      officialScriptRoleActions: getCustomScriptService().getOfficialRoleQuickActions(),
      customAwards: loadCustomAwards(),
    })
    downloadTextFile(formatBackupFilename(), serializeBackupPayload(payload))
    setExported(true)
  }

  const options: Array<{
    id: InitialMergeStrategy
    title: string
    desc: string
  }> = uploadOnly
    ? [
        {
          id: 'smart-merge',
          title: t('common:sync.merge.uploadAllTitle'),
          desc: t('common:sync.merge.uploadAllDesc'),
        },
      ]
    : [
        {
          id: 'smart-merge',
          title: t('common:sync.merge.smartTitle'),
          desc: t('common:sync.merge.smartDesc'),
        },
        {
          id: 'cloud-wins',
          title: t('common:sync.merge.cloudWinsTitle'),
          desc: t('common:sync.merge.cloudWinsDesc'),
        },
        {
          id: 'local-wins',
          title: t('common:sync.merge.localWinsTitle'),
          desc: t('common:sync.merge.localWinsDesc'),
        },
      ]

  return (
    <GrimoireDialogSurface
      variant="center"
      zIndexClass="z-50"
      ariaLabel={t('common:sync.merge.title')}
      testId="cloud-merge-wizard-modal"
      onBackdropClick={() => {
        if (!wizard.busy) sync.deferMergeWizard()
      }}
      panelClassName="relative max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-[2px] border border-[var(--brass)]/65 bg-[var(--bg-elevated)] p-5 shadow-lg"
    >
      <TarotCornerBrackets className="z-10" />
      <div className="border-b border-[var(--line)] pb-3">
        <p className="font-manuscript text-[10px] tracking-[0.16em] text-[var(--brass)]">
          {t('common:sync.merge.eyebrow')}
        </p>
        <h2 className="heading-section mt-0.5">{t('common:sync.merge.title')}</h2>
      </div>

      <div className="mt-4 space-y-4">
        <div className="grid grid-cols-2 gap-2.5 text-xs">
          <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-3">
            <p className="text-[11px] text-[var(--ink-muted)]">
              {t('common:sync.merge.localSide')}
            </p>
            <p className="mt-1 font-semibold text-[var(--ink)] tabular-nums">
              {t('common:sync.merge.counts', {
                matches: wizard.localMatchCount,
                scripts: wizard.localScriptCount,
              })}
            </p>
          </div>
          <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-3">
            <p className="text-[11px] text-[var(--ink-muted)]">
              {t('common:sync.merge.cloudSide')}
            </p>
            <p className="mt-1 font-semibold text-[var(--ink)] tabular-nums">
              {t('common:sync.merge.counts', {
                matches: wizard.cloudMatchCount,
                scripts: wizard.cloudScriptCount,
              })}
            </p>
          </div>
        </div>

        {!uploadOnly && (wizard.overlapMatchCount > 0 || wizard.overlapScriptCount > 0) ? (
          <p className="text-xs text-[var(--ink-muted)] tabular-nums">
            {t('common:sync.merge.overlapHint', {
              matches: wizard.overlapMatchCount,
              scripts: wizard.overlapScriptCount,
            })}
          </p>
        ) : null}

        <div className="space-y-2">
          {options.map((opt) => {
            const active = strategy === opt.id
            return (
              <label
                key={opt.id}
                data-testid={`merge-strategy-${opt.id}`}
                className={`flex cursor-pointer items-start gap-2.5 rounded-[2px] border px-3 py-2.5 transition-colors ${
                  active
                    ? 'border-[var(--brass)] bg-[var(--bg-panel)]'
                    : 'border-[var(--line)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-panel)]/55'
                }`}
              >
                <input
                  type="radio"
                  name="merge-strategy"
                  checked={active}
                  disabled={wizard.busy}
                  onChange={() => setStrategy(opt.id)}
                  className="mt-0.5"
                />
                <span className="min-w-0">
                  <span className="block text-xs font-semibold text-[var(--ink)]">
                    {opt.title}
                  </span>
                  <span className="mt-0.5 block text-[11px] leading-relaxed text-[var(--ink-muted)]">
                    {opt.desc}
                  </span>
                </span>
              </label>
            )
          })}
        </div>

        <button
          type="button"
          data-testid="merge-export-backup-btn"
          disabled={wizard.busy}
          onClick={() => void handleExportBackupFirst()}
          className="btn-secondary w-full px-3 py-2 text-xs"
        >
          {exported
            ? t('common:sync.merge.exportedBackupBtn')
            : t('common:sync.merge.exportBackupBtn')}
        </button>

        {wizard.error ? (
          <p className="rounded-[2px] border border-[var(--danger)]/35 bg-[#F4E6E3] px-3 py-2 text-xs text-[var(--danger)]">
            {wizard.error}
          </p>
        ) : null}

        <div className="flex gap-2.5 pt-1">
          <button
            type="button"
            disabled={wizard.busy}
            data-testid="merge-defer-btn"
            onClick={sync.deferMergeWizard}
            className="btn-secondary flex-1 px-4 py-2 text-xs"
          >
            {t('common:sync.merge.laterBtn')}
          </button>
          <button
            type="button"
            disabled={wizard.busy}
            data-testid="merge-confirm-btn"
            onClick={() => void sync.executeInitialMerge(uploadOnly ? 'smart-merge' : strategy)}
            className="btn-primary flex-1 px-4 py-2 text-xs disabled:opacity-50"
          >
            {wizard.busy
              ? t('common:sync.status.syncing')
              : uploadOnly
                ? t('common:sync.merge.uploadConfirmBtn')
                : t('common:sync.merge.confirmBtn')}
          </button>
        </div>
      </div>
    </GrimoireDialogSurface>
  )
}

export function CloudMergeWizardModal({
  suppressed = false,
}: {
  suppressed?: boolean
}) {
  const sync = useCloudSync()
  return (
    <AnimatePresence>
      {!suppressed && sync.syncEnabled && sync.mergeWizard?.open ? (
        <MergeWizardBody key="cloud-merge-wizard" />
      ) : null}
    </AnimatePresence>
  )
}
