import { useState } from 'react'
import { useLocale } from '../../hooks/useLocale'
import {
  clearStoredVisionApiKey,
  isLikelyOverseasVisionEndpoint,
  VISION_PROVIDER_PRESETS,
  type VisionImportConfig,
  type VisionProviderPresetId,
} from '../../lib/visionImportConfig'
import { testVisionConnection } from '../../lib/visionImportClient'

export interface VisionConfigPanelProps {
  config: VisionImportConfig
  proxyAvailable: boolean
  onChange: (next: VisionImportConfig) => void
}

/** Collapsible local-only BYOK vision model configuration panel. */
export function VisionConfigPanel({
  config,
  proxyAvailable,
  onChange,
}: VisionConfigPanelProps) {
  const { locale, t } = useLocale('import')
  const [expanded, setExpanded] = useState(() => !config.apiKey.trim())
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null)

  const activePreset = VISION_PROVIDER_PRESETS.find((p) => p.id === config.presetId)
  const showOverseasProxyWarning =
    proxyAvailable &&
    config.useServerProxy &&
    isLikelyOverseasVisionEndpoint(config.presetId, config.baseUrl)

  function handlePresetChange(presetId: VisionProviderPresetId) {
    const preset = VISION_PROVIDER_PRESETS.find((p) => p.id === presetId)
    if (!preset) return
    onChange({
      ...config,
      presetId,
      baseUrl: preset.id === 'custom' ? config.baseUrl : preset.baseUrl,
      model: preset.id === 'custom' ? config.model : preset.defaultModel,
      useServerProxy: preset.overseas ? false : config.useServerProxy,
      requestIntervalSec:
        preset.overseas && config.requestIntervalSec === 0
          ? 4
          : config.requestIntervalSec,
    })
    setTestResult(null)
  }

  async function handleTest() {
    if (testing) return
    setTesting(true)
    setTestResult(null)
    try {
      const reply = await testVisionConnection(config)
      setTestResult({
        ok: true,
        text: t('byok.testOk', { reply: reply.trim().slice(0, 40) }),
      })
    } catch (err) {
      setTestResult({
        ok: false,
        text: err instanceof Error ? err.message : 'Test failed',
      })
    } finally {
      setTesting(false)
    }
  }

  return (
    <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]">
      <button
        type="button"
        data-testid="byok-config-toggle"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
        className="flex min-h-10 w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--bg-deep)]/50"
      >
        <span className="flex min-w-0 items-center gap-2">
          <span aria-hidden="true" className="size-1.5 rotate-45 bg-[var(--brass)]" />
          <span className="truncate">{t('byok.configTitle')}</span>
          {config.model && !expanded && (
            <span className="truncate font-normal text-[var(--ink-muted)]">
              · {config.model}
            </span>
          )}
          {config.apiKey.trim() && !expanded && (
            <span className="shrink-0 rounded-[2px] border border-[var(--good)]/40 bg-[var(--good)]/10 px-1.5 py-0.5 text-[10px] text-[var(--good)]">
              Key ✓
            </span>
          )}
        </span>
        <span className="shrink-0 text-[11px] text-[var(--ink-muted)]">
          {expanded ? t('byok.collapseConfig') : t('byok.expandConfig')}
        </span>
      </button>

      {expanded && (
        <div className="flex flex-col gap-3 border-t border-[var(--line)] bg-[var(--bg-elevated)]/70 p-3 text-xs">
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-[var(--ink-muted)]">
                {t('byok.presetLabel')}
              </span>
              <select
                data-testid="byok-preset-select"
                value={config.presetId}
                onChange={(e) =>
                  handlePresetChange(e.target.value as VisionProviderPresetId)
                }
                className="min-h-9 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
              >
                {VISION_PROVIDER_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {locale === 'en' ? p.labelEn : p.labelZh}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-[var(--ink-muted)]">
                {t('byok.baseUrlLabel')}
              </span>
              <input
                type="url"
                data-testid="byok-base-url-input"
                value={config.baseUrl}
                onChange={(e) => onChange({ ...config, baseUrl: e.target.value })}
                placeholder={t('byok.baseUrlPlaceholder')}
                className="min-h-9 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-[var(--ink-muted)]">
                {t('byok.modelLabel')}
              </span>
              <input
                type="text"
                data-testid="byok-model-input"
                value={config.model}
                onChange={(e) => onChange({ ...config, model: e.target.value })}
                placeholder={t('byok.modelPlaceholder')}
                className="min-h-9 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <label className="flex min-w-56 flex-1 flex-col gap-1">
              <span className="text-[11px] text-[var(--ink-muted)]">
                {t('byok.apiKeyLabel')}
              </span>
              <input
                type="password"
                autoComplete="off"
                data-testid="byok-api-key-input"
                value={config.apiKey}
                onChange={(e) => onChange({ ...config, apiKey: e.target.value })}
                placeholder={t('byok.apiKeyPlaceholder')}
                className="min-h-9 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
              />
            </label>
            <label className="flex w-40 shrink-0 flex-col gap-1">
              <span className="text-[11px] text-[var(--ink-muted)]">
                {t('byok.intervalLabel')}
              </span>
              <select
                data-testid="byok-interval-select"
                value={String(config.requestIntervalSec)}
                onChange={(e) =>
                  onChange({
                    ...config,
                    requestIntervalSec: Number(e.target.value) || 0,
                  })
                }
                className="min-h-9 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
              >
                {([0, 4, 8, 15] as const).map((sec) => (
                  <option key={sec} value={String(sec)}>
                    {t(`byok.intervalOptions.${sec}`)}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={!config.apiKey}
              onClick={() => onChange(clearStoredVisionApiKey())}
              className="btn-secondary min-h-9 px-3 text-xs disabled:opacity-50"
            >
              {t('byok.clearKey')}
            </button>
            <button
              type="button"
              disabled={testing || !config.apiKey.trim() || !config.baseUrl.trim() || !config.model.trim()}
              data-testid="byok-test-btn"
              onClick={() => void handleTest()}
              className="btn-secondary min-h-9 px-3 text-xs disabled:opacity-50"
            >
              {testing ? t('byok.testing') : t('byok.testBtn')}
            </button>
          </div>

          {activePreset && (
            <p className="text-[11px] text-[var(--ink-muted)]">
              {locale === 'en' ? activePreset.noteEn : activePreset.noteZh}
              {' · '}
              {t('byok.privacyNote')}
            </p>
          )}

          {proxyAvailable ? (
            <div className="flex flex-col gap-2">
              <label className="flex cursor-pointer items-start gap-2 rounded-[2px] border border-[var(--line)]/80 bg-[var(--bg-panel)]/70 px-2.5 py-2 select-none">
                <input
                  type="checkbox"
                  data-testid="byok-proxy-toggle"
                  checked={config.useServerProxy}
                  onChange={(e) =>
                    onChange({ ...config, useServerProxy: e.target.checked })
                  }
                  className="mt-0.5 size-3.5 shrink-0 accent-[var(--crystal)]"
                />
                <span className="min-w-0">
                  <span className="block text-xs font-medium text-[var(--ink)]">
                    {t('byok.proxyToggle')}
                  </span>
                  <span className="block text-[11px] text-[var(--ink-muted)]">
                    {t('byok.proxyDesc')}
                  </span>
                </span>
              </label>
              {showOverseasProxyWarning && (
                <p
                  data-testid="byok-overseas-proxy-warning"
                  className="rounded-[2px] border border-[var(--brass)]/50 bg-[var(--brass)]/10 px-2.5 py-1.5 text-[11px] text-[var(--ink)]"
                >
                  {t('byok.overseasProxyWarning')}
                </p>
              )}
            </div>
          ) : (
            <p className="text-[11px] text-[var(--ink-muted)]">
              {t('byok.proxyUnavailable')}
            </p>
          )}

          {testResult && (
            <p
              className={`rounded-[2px] border px-2.5 py-1.5 text-[11px] ${
                testResult.ok
                  ? 'border-[var(--good)]/40 bg-[var(--good)]/10 text-[var(--good)]'
                  : 'border-[var(--accent)]/40 bg-[var(--accent)]/10 text-[var(--accent)]'
              }`}
            >
              {testResult.text}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
