import { useId, useMemo, useState } from 'react'
import { LayoutGroup, motion } from 'motion/react'
import { parsePlayerNames } from '@/domain'
import {
  describePlayerNameFormat,
  generateNumberedPlayerNames,
  MAX_QUICK_ADD_BATCH,
  nextNumberedPlayerName,
  type PlayerNameFormatConfig,
} from '@/lib/quickAddPlayers'
import type { FrequentPlayerRoster } from '@/lib/grimoireSetup'
import { useLocale } from '../hooks/useLocale'
import { useMotionEnabled } from '../hooks/useMotionLevel'
import { MOTION_SPRINGS, motionSpring, motionTransition } from '../lib/motionPrefs'

type Props = {
  busy: boolean
  existingNames?: readonly string[]
  nameFormat?: PlayerNameFormatConfig
  defaultBatchCount?: number
  rosterSuggestions?: FrequentPlayerRoster
  onAddOne: (name: string) => void
  onAddBatch: (names: string[]) => void
}

type AddPlayerTab = 'quick' | 'batch' | 'roster'

const QUICK_BATCH_PRESETS = [5, 7, 10, 12] as const

/** Compact tabbed seating-area controls: always-ready single add + Quick/Paste/Roster tabs. */
export function AddPlayersPanel({
  busy,
  existingNames = [],
  nameFormat,
  defaultBatchCount,
  rosterSuggestions,
  onAddOne,
  onAddBatch,
}: Props) {
  const { locale, isEn, t } = useLocale()
  const motionOn = useMotionEnabled()
  const tabUid = useId()
  const [tab, setTab] = useState<AddPlayerTab>('quick')
  const [singleName, setSingleName] = useState('')
  const [batchText, setBatchText] = useState('')
  const [quickBatchCountOverride, setQuickBatchCountOverride] = useState<
    string | null
  >(null)
  const quickBatchCount =
    quickBatchCountOverride ??
    String(defaultBatchCount && defaultBatchCount > 0 ? defaultBatchCount : 8)

  const hasRoster = Boolean(
    rosterSuggestions &&
      (rosterSuggestions.lastMatchRemainingNames.length > 0 ||
        rosterSuggestions.frequentPlayers.length > 0),
  )
  const rosterCount = rosterSuggestions
    ? Math.max(
        rosterSuggestions.frequentPlayers.length,
        rosterSuggestions.lastMatchRemainingNames.length,
      )
    : 0
  const effectiveTab: AddPlayerTab =
    tab === 'roster' && !hasRoster ? 'quick' : tab

  const previewNames = useMemo(
    () => parsePlayerNames(batchText),
    [batchText],
  )
  const nextDefaultName = useMemo(
    () => nextNumberedPlayerName(existingNames, nameFormat, locale),
    [existingNames, locale, nameFormat],
  )
  const parsedQuickCount = useMemo(() => {
    const n = Number.parseInt(quickBatchCount, 10)
    if (!Number.isFinite(n) || n <= 0) return 0
    return Math.min(MAX_QUICK_ADD_BATCH, n)
  }, [quickBatchCount])
  const quickBatchPreview = useMemo(
    () =>
      generateNumberedPlayerNames(
        existingNames,
        parsedQuickCount,
        nameFormat,
        locale,
      ),
    [existingNames, locale, nameFormat, parsedQuickCount],
  )

  const tabOptions: ReadonlyArray<{ id: AddPlayerTab; label: string }> = hasRoster
    ? [
        { id: 'quick', label: t('editor:addPlayers.tabQuick') },
        { id: 'batch', label: t('editor:addPlayers.tabBatch') },
        {
          id: 'roster',
          label: t('editor:addPlayers.tabRoster', { count: rosterCount }),
        },
      ]
    : [
        { id: 'quick', label: t('editor:addPlayers.tabQuick') },
        { id: 'batch', label: t('editor:addPlayers.tabBatch') },
      ]

  return (
    <div className="flex flex-col gap-2.5">
      {/* Persistent compact single-player add bar */}
      <div className="flex gap-1.5">
        <input
          value={singleName}
          onChange={(e) => setSingleName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            e.preventDefault()
            const name = singleName.trim()
            if (!name || busy) return
            onAddOne(name)
            setSingleName('')
          }}
          className="min-h-8 min-w-0 flex-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/65 px-2.5 py-1 text-xs text-[var(--ink)] placeholder:text-[var(--ink-muted)]/75 focus:border-[var(--brass)] focus:outline-none"
          placeholder={t('editor:addPlayers.singlePlaceholder')}
          autoComplete="off"
          enterKeyHint="done"
          disabled={busy}
          aria-label={t('editor:addPlayers.singleAria')}
        />
        <button
          type="button"
          disabled={busy || !singleName.trim()}
          onClick={() => {
            const name = singleName.trim()
            if (!name) return
            onAddOne(name)
            setSingleName('')
          }}
          className="btn-primary min-h-8 shrink-0 px-3 py-1 text-xs shadow-xs"
        >
          {t('editor:addPlayers.addOneBtn')}
        </button>
      </div>

      {/* 1px segmented tabs */}
      <LayoutGroup id={`add-players-tabs-${tabUid}`}>
        <div
          role="tablist"
          aria-label={t('editor:addPlayers.modeAria')}
          className="inline-flex w-full items-center gap-0.5 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/65 p-0.5 text-[11px]"
        >
          {tabOptions.map((item) => {
            const active = effectiveTab === item.id
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`add-players-tab-${item.id}`}
                onClick={() => setTab(item.id)}
                className={`relative min-h-7 flex-1 whitespace-nowrap rounded-[2px] px-2 py-0.5 transition-colors touch-manipulation ${
                  active
                    ? 'font-semibold text-[var(--ink)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId={`add-players-tab-pill-${tabUid}`}
                    aria-hidden="true"
                    transition={motionSpring(motionOn, MOTION_SPRINGS.snappy)}
                    className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/60 bg-[var(--bg-elevated)]"
                  />
                )}
                <span className="relative z-10">{item.label}</span>
              </button>
            )
          })}
        </div>
      </LayoutGroup>

      {/* Active tab pane */}
      <motion.div
        key={effectiveTab}
        initial={motionOn ? { opacity: 0, y: 2 } : false}
        animate={{ opacity: 1, y: 0 }}
        transition={motionTransition(motionOn, 0.14)}
        className="rounded-[2px] border border-[var(--line)]/85 bg-[var(--bg-deep)]/40 p-2.5"
      >
        {effectiveTab === 'quick' && (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="text-[11px] font-medium text-[var(--ink-muted)]">
                {t('editor:addPlayers.quickAddLabel', {
                  format: describePlayerNameFormat(nameFormat, locale),
                })}
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => onAddOne(nextDefaultName)}
                className="btn-primary min-h-7 shrink-0 px-2.5 py-0.5 text-xs shadow-xs"
              >
                + {nextDefaultName}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {QUICK_BATCH_PRESETS.map((n) => (
                <button
                  key={n}
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    const names = generateNumberedPlayerNames(
                      existingNames,
                      n,
                      nameFormat,
                      locale,
                    )
                    if (names.length > 0) onAddBatch(names)
                  }}
                  className="btn-secondary min-h-7 px-2 py-0.5 text-xs font-medium tabular-nums"
                >
                  +{n}{isEn ? '' : '人'}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <label className="flex min-w-0 flex-1 items-center gap-1.5 text-[11px] text-[var(--ink-muted)]">
                <span className="shrink-0">{t('editor:addPlayers.customCount')}</span>
                <input
                  type="number"
                  min={1}
                  max={MAX_QUICK_ADD_BATCH}
                  inputMode="numeric"
                  aria-label={t('editor:addPlayers.customCountAria')}
                  disabled={busy}
                  value={quickBatchCount}
                  onChange={(e) => setQuickBatchCountOverride(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter') return
                    e.preventDefault()
                    if (busy || quickBatchPreview.length === 0) return
                    onAddBatch(quickBatchPreview)
                  }}
                  className="min-h-7 w-14 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-0.5 text-xs text-[var(--ink)] tabular-nums focus:border-[var(--brass)] focus:outline-none"
                />
              </label>
              <button
                type="button"
                disabled={busy || quickBatchPreview.length === 0}
                onClick={() => {
                  if (quickBatchPreview.length === 0) return
                  onAddBatch(quickBatchPreview)
                }}
                className="btn-secondary min-h-7 shrink-0 px-2.5 py-0.5 text-xs font-medium"
              >
                {t('editor:addPlayers.batchAddBtn')}
              </button>
            </div>
            {quickBatchPreview.length > 0 && (
              <p className="truncate text-[11px] text-[var(--ink-muted)]">
                {t('editor:addPlayers.willGenerate')}
                {quickBatchPreview.length === 1
                  ? quickBatchPreview[0]
                  : `${quickBatchPreview[0]} – ${quickBatchPreview[quickBatchPreview.length - 1]}`}
              </p>
            )}
          </div>
        )}

        {effectiveTab === 'batch' && (
          <div className="flex flex-col gap-2">
            <label
              className="text-[11px] text-[var(--ink-muted)]"
              htmlFor="batch-names"
            >
              {t('editor:addPlayers.batchLabel')}
            </label>
            <textarea
              id="batch-names"
              value={batchText}
              onChange={(e) => setBatchText(e.target.value)}
              rows={3}
              disabled={busy}
              placeholder={t('editor:addPlayers.batchPlaceholder')}
              className="min-h-[4.5rem] w-full resize-none rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs leading-relaxed text-[var(--ink)] placeholder:text-[var(--ink-muted)]/75 focus:border-[var(--brass)] focus:outline-none"
            />
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] text-[var(--ink-muted)]" aria-live="polite">
                {previewNames.length > 0
                  ? t('editor:addPlayers.batchPreviewCount', {
                      count: previewNames.length,
                    })
                  : t('editor:addPlayers.batchPreviewEmpty')}
              </p>
              <button
                type="button"
                disabled={busy || previewNames.length === 0}
                onClick={() => {
                  if (previewNames.length === 0) return
                  onAddBatch(previewNames)
                  setBatchText('')
                }}
                className="btn-secondary min-h-7 px-3 py-0.5 text-xs font-medium"
              >
                {t('editor:addPlayers.batchJoinBtn')}
              </button>
            </div>
          </div>
        )}

        {effectiveTab === 'roster' && rosterSuggestions && (
          <div data-testid="frequent-roster-section" className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-[var(--ink-muted)]">
                {t('editor:addPlayers.frequentRosterTitle')}
              </span>
              {rosterSuggestions.lastMatchRemainingNames.length > 0 ? (
                <button
                  type="button"
                  disabled={busy}
                  data-testid="reuse-last-match-roster-btn"
                  onClick={() =>
                    onAddBatch(rosterSuggestions.lastMatchRemainingNames)
                  }
                  className="btn-secondary min-h-7 px-2 text-[11px] font-medium"
                >
                  {t('editor:addPlayers.reuseLastMatchBtn', {
                    count: rosterSuggestions.lastMatchRemainingNames.length,
                  })}
                </button>
              ) : null}
            </div>
            {rosterSuggestions.frequentPlayers.length > 0 ? (
              <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto overscroll-contain pr-0.5">
                {rosterSuggestions.frequentPlayers.slice(0, 14).map((item) => (
                  <button
                    key={item.name}
                    type="button"
                    disabled={busy || item.alreadySeated}
                    data-testid={`frequent-player-chip-${item.name}`}
                    onClick={() => onAddOne(item.name)}
                    className={`inline-flex items-center gap-1 rounded-[2px] border px-2 py-0.5 text-[11px] transition-colors ${
                      item.alreadySeated
                        ? 'border-[var(--brass)]/50 bg-[var(--bg-panel)] text-[var(--ink-muted)] opacity-75'
                        : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink)] hover:border-[var(--brass)]'
                    }`}
                  >
                    <span>{item.name}</span>
                    <span className="text-[10px] text-[var(--ink-muted)] tabular-nums">
                      {item.alreadySeated ? '✓' : `${item.count}`}
                    </span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        )}
      </motion.div>
    </div>
  )
}
