import { useEffect, useState } from 'react'
import { AnimatePresence } from 'motion/react'
import { useLocale } from '../../hooks/useLocale'
import type { LiveBridgeConnectionChannel } from '../../hooks/useLiveBridgeSession'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { GrimoireDialogSurface } from '../motion/GrimoireDialog'
import {
  buildSampleTbOpeningGrimoireJson,
  type SimulatorEventPayload,
} from '../../lib/liveBridgeApi'
import { LiveBridgeGuideModal } from './LiveBridgeGuideModal'

export interface LiveBridgeConnectModalProps {
  open: boolean
  mode: 'auto_create' | 'attached'
  status:
    | 'disconnected'
    | 'creating'
    | 'waiting_pair'
    | 'connected'
    | 'paused'
    | 'closed'
    | 'error'
  roomId: string | null
  connectionChannel: LiveBridgeConnectionChannel
  extensionDetected: boolean
  directGrimoireReady: boolean
  directIsSpectator: boolean
  pairCode: string | null
  pairCodeExpiresAt: string | null
  paired: boolean
  error: string | null
  onCreateRoom: () => Promise<void>
  onConnectDirect: () => void
  onRequestDirectSnapshot?: () => void
  onDisconnect: () => Promise<void>
  onPairSimulator: () => Promise<boolean>
  onPushSimulatedEvents: (
    events: readonly SimulatorEventPayload[],
  ) => Promise<boolean>
  onOpenDrawer?: () => void
  onClose: () => void
}

export function LiveBridgeConnectModal({
  open,
  mode,
  status,
  roomId,
  connectionChannel,
  extensionDetected,
  directGrimoireReady,
  directIsSpectator,
  pairCode,
  pairCodeExpiresAt,
  paired,
  error,
  onCreateRoom,
  onConnectDirect,
  onRequestDirectSnapshot,
  onDisconnect,
  onPairSimulator,
  onPushSimulatedEvents,
  onOpenDrawer,
  onClose,
}: LiveBridgeConnectModalProps) {
  const { t } = useLocale('editor')
  const [copied, setCopied] = useState(false)
  const [simBusy, setSimBusy] = useState(false)
  const [simError, setSimError] = useState<string | null>(null)
  const [guideOpen, setGuideOpen] = useState(false)
  const [prevOpen, setPrevOpen] = useState(open)

  if (open !== prevOpen) {
    setPrevOpen(open)
    if (!open) {
      setGuideOpen(false)
    }
  }

  useEffect(() => {
    if (!open || guideOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, guideOpen, onClose])

  const expiresText = pairCodeExpiresAt
    ? new Date(pairCodeExpiresAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })
    : null

  async function handleCopyPairCode() {
    if (!pairCode || typeof navigator === 'undefined' || !navigator.clipboard) {
      return
    }
    try {
      await navigator.clipboard.writeText(pairCode)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      // Ignore clipboard permission errors
    }
  }

  async function handleSimulateOpening() {
    if (simBusy) return
    setSimBusy(true)
    setSimError(null)
    try {
      const okPair = paired ? true : await onPairSimulator()
      if (!okPair) {
        setSimError(t('liveBridge.waitingForPair'))
        return
      }
      await onPushSimulatedEvents([
        {
          kind: 'snapshot',
          grimoireJson: buildSampleTbOpeningGrimoireJson(),
          isNight: true,
          roomLabel: 'TB-Sim',
        },
      ])
    } catch (err) {
      setSimError(err instanceof Error ? err.message : String(err))
    } finally {
      setSimBusy(false)
    }
  }

  return (
    <>
      <AnimatePresence>
        {open ? (
          <GrimoireDialogSurface
            key="live-bridge-connect-modal"
            variant="center"
            zIndexClass="z-50"
            testId="live-bridge-connect-modal"
            ariaLabelledBy="live-bridge-connect-title"
            onBackdropClick={onClose}
            panelClassName="relative w-full max-w-lg overflow-hidden rounded-[2px] border border-[var(--brass)]/75 bg-[var(--bg-elevated)] p-5"
          >
            <TarotCornerBrackets ornate />
            <div className="relative z-10 flex flex-col gap-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold tracking-[0.14em] text-[var(--brass)] uppercase">
                    {t('liveBridge.modalEyebrow')}
                  </p>
                  <h3
                    id="live-bridge-connect-title"
                    className="font-manuscript mt-0.5 text-lg font-semibold text-[var(--ink)]"
                  >
                    {mode === 'auto_create'
                      ? t('liveBridge.modalTitleAutoCreate')
                      : t('liveBridge.modalTitleAttach')}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]">
                    {mode === 'auto_create'
                      ? t('liveBridge.modalDescAutoCreate')
                      : t('liveBridge.modalDescAttach')}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="live-bridge-open-guide-btn"
                    onClick={() => setGuideOpen(true)}
                    aria-label={t('liveBridge.guide.openBtnAria')}
                    className="btn-secondary min-h-8 shrink-0 border-[var(--brass)]/70 px-2.5 text-xs text-[var(--ink)]"
                  >
                    {t('liveBridge.guide.openBtn')}
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label={t('liveBridge.closeBtn')}
                    className="btn-ghost min-h-8 shrink-0 px-2 text-xs text-[var(--ink-muted)]"
                  >
                    ✕
                  </button>
                </div>
              </div>

            {error ? (
              <div
                role="alert"
                className="rounded-[2px] border border-[var(--danger)]/50 bg-[var(--bg-panel)] px-3 py-2 text-xs text-[var(--danger)]"
              >
                {error}
              </div>
            ) : null}

            {/* Channel A: Same-Machine Browser Extension Direct Connect */}
            <div
              data-testid="live-bridge-direct-section"
              className="rounded-[2px] border border-[var(--crystal)]/55 bg-[var(--bg-panel)] p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink)]">
                  <span
                    aria-hidden="true"
                    className={`size-1.5 rotate-45 ${
                      extensionDetected ? 'bg-[var(--crystal)]' : 'bg-[var(--brass)]'
                    }`}
                  />
                  <span>{t('liveBridge.directSectionTitle')}</span>
                </div>
                {extensionDetected ? (
                  <span className="rounded-[2px] border border-[var(--crystal)]/55 bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--crystal)]">
                    {t('liveBridge.directExtensionFound')}
                  </span>
                ) : null}
              </div>

              {extensionDetected ? (
                <div className="mt-2 flex flex-col gap-2">
                  <p className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
                    {directGrimoireReady && directIsSpectator
                      ? t('liveBridge.directGrimoireSpectator')
                      : directGrimoireReady
                        ? t('liveBridge.directGrimoireReady')
                        : t('liveBridge.directGrimoireWaiting')}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    {connectionChannel === 'direct' && paired ? (
                      <>
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--crystal)]">
                          <span
                            aria-hidden="true"
                            className="size-1.5 rounded-full bg-[var(--crystal)]"
                          />
                          {t('liveBridge.directConnectedBadge')}
                        </span>
                        {onRequestDirectSnapshot ? (
                          <button
                            type="button"
                            disabled={directGrimoireReady && directIsSpectator}
                            data-testid="live-bridge-modal-direct-snapshot-btn"
                            onClick={onRequestDirectSnapshot}
                            className="btn-secondary min-h-7 px-2.5 text-[11px] disabled:opacity-50"
                          >
                            {t('liveBridge.directSyncSnapshotBtn')}
                          </button>
                        ) : null}
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={directGrimoireReady && directIsSpectator}
                        data-testid="live-bridge-direct-connect-btn"
                        onClick={onConnectDirect}
                        className="btn-primary min-h-8 px-3.5 text-xs disabled:opacity-50"
                      >
                        {t('liveBridge.directConnectBtn')}
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="mt-1.5 flex flex-col gap-2">
                  <p className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
                    {t('liveBridge.directExtensionMissing')}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href="/bridge/botc-grimoire-bridge-extension.zip"
                      download="botc-grimoire-bridge-extension.zip"
                      data-testid="live-bridge-extension-zip-link"
                      className="btn-primary inline-flex min-h-8 items-center px-3 text-xs font-medium"
                    >
                      {t('liveBridge.directDownloadExtensionZip')}
                    </a>
                    <a
                      href="/bridge/botc-grimoire-bridge.user.js"
                      target="_blank"
                      rel="noreferrer"
                      data-testid="live-bridge-userscript-link"
                      className="btn-secondary inline-flex min-h-8 items-center border-[var(--brass)]/75 px-2.5 py-1 text-[11px] font-medium text-[var(--ink)]"
                    >
                      {t('liveBridge.directInstallUserscript')}
                    </a>
                  </div>
                  <p
                    data-testid="live-bridge-zip-readme-note"
                    className="rounded-[2px] border border-[var(--line)]/85 bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[11px] leading-relaxed text-[var(--ink-muted)]"
                  >
                    {t('liveBridge.directZipReadmeNote')}
                  </p>
                </div>
              )}
            </div>

            {!roomId ? (
              <div className="flex flex-col items-center gap-2.5 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-4 py-4 text-center">
                <span className="text-[11px] font-medium text-[var(--ink-muted)]">
                  {t('liveBridge.relaySectionTitle')}
                </span>
                <button
                  type="button"
                  disabled={status === 'creating'}
                  data-testid="live-bridge-create-room-btn"
                  onClick={() => void onCreateRoom()}
                  className="btn-primary min-h-9 px-4 text-xs"
                >
                  {status === 'creating'
                    ? t('liveBridge.creatingRoom')
                    : t('liveBridge.createRoomBtn')}
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <div className="rounded-[2px] border border-[var(--brass)]/65 bg-[var(--bg-panel)] p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[var(--ink-muted)]">
                      {t('liveBridge.pairCodeLabel')}
                    </span>
                    {expiresText ? (
                      <span className="text-[10px] text-[var(--ink-muted)] tabular-nums">
                        {t('liveBridge.expiresAtLabel', { time: expiresText })}
                      </span>
                    ) : null}
                  </div>

                  <div className="mt-2 flex items-center justify-between gap-3">
                    <div
                      data-testid="live-bridge-pair-code"
                      className="font-mono text-3xl font-bold tracking-[0.28em] text-[var(--accent)] tabular-nums select-all"
                    >
                      {pairCode ?? '------'}
                    </div>
                    <button
                      type="button"
                      disabled={!pairCode}
                      data-testid="live-bridge-copy-code-btn"
                      onClick={() => void handleCopyPairCode()}
                      className="btn-secondary min-h-8 shrink-0 px-3 text-xs"
                    >
                      {copied
                        ? t('liveBridge.copiedPairCode')
                        : t('liveBridge.copyPairCode')}
                    </button>
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)]/75 pt-2 text-[11px]">
                    <span className="font-mono text-[var(--ink-muted)]">
                      {t('liveBridge.roomIdLabel')}: {roomId.slice(0, 12)}
                    </span>
                    <span
                      data-testid="live-bridge-modal-status"
                      className={`inline-flex items-center gap-1.5 font-medium ${
                        paired ? 'text-[var(--crystal)]' : 'text-[var(--brass)]'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`size-2 rounded-full ${
                          paired ? 'bg-[var(--crystal)]' : 'bg-[var(--brass)]'
                        }`}
                      />
                      {paired
                        ? mode === 'auto_create'
                          ? t('liveBridge.pairedWaitingSnapshot')
                          : t('liveBridge.pairedReady')
                        : t('liveBridge.waitingForPair')}
                    </span>
                  </div>
                </div>

                {/* Built-in real-relay Simulator section (DEV only) */}
                {import.meta.env.DEV ? (
                  <div
                    data-testid="live-bridge-sim-section"
                    className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/75 p-3"
                  >
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink)]">
                      <span
                        aria-hidden="true"
                        className="size-1.5 rotate-45 bg-[var(--crystal)]"
                      />
                      <span>{t('liveBridge.simSectionTitle')}</span>
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                      {t('liveBridge.simSectionHint')}
                    </p>
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={simBusy || !pairCode}
                        data-testid="live-bridge-sim-opening-btn"
                        onClick={() => void handleSimulateOpening()}
                        className="btn-secondary min-h-8 border-[var(--crystal)]/65 px-3 text-xs font-medium text-[var(--crystal)]"
                      >
                        {simBusy
                          ? t('liveBridge.simSending')
                          : t('liveBridge.simPairAndSendBtn')}
                      </button>
                    </div>
                    {simError ? (
                      <p className="mt-1.5 text-[11px] text-[var(--danger)]">
                        {simError}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3">
              <div>
                {roomId || connectionChannel === 'direct' ? (
                  <button
                    type="button"
                    data-testid="live-bridge-modal-disconnect-btn"
                    onClick={() => void onDisconnect()}
                    className="btn-ghost min-h-8 px-2.5 text-xs text-[var(--danger)]"
                  >
                    {t('liveBridge.disconnectBtn')}
                  </button>
                ) : null}
              </div>
              <div className="flex items-center gap-2">
                {(roomId || connectionChannel === 'direct') && onOpenDrawer ? (
                  <button
                    type="button"
                    data-testid="live-bridge-modal-open-drawer-btn"
                    onClick={() => {
                      onOpenDrawer()
                      onClose()
                    }}
                    className="btn-primary min-h-8 px-3.5 text-xs"
                  >
                    {t('liveBridge.openDrawerBtn')}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={onClose}
                  className="btn-secondary min-h-8 px-3.5 text-xs"
                >
                  {t('liveBridge.closeBtn')}
                </button>
              </div>
            </div>
          </div>
        </GrimoireDialogSurface>
      ) : null}
      </AnimatePresence>
      <LiveBridgeGuideModal
        open={open && guideOpen}
        onClose={() => setGuideOpen(false)}
      />
    </>
  )
}
