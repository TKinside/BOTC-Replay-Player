import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { getMatchService } from '@/application'
import {
  DEFAULT_WATERMARK_TEXT,
  EXPORT_SCALE_OPTIONS,
  EXPORT_WIDTH_OPTIONS,
  getExportPalette,
  MAX_STORYTELLER_NAME_LENGTH,
  MAX_WATERMARK_TEXT_LENGTH,
  type DeathMarkerStyle,
  type ExportTheme,
  type LogDensity,
  type WatermarkMode,
} from '@/lib/exportStyle'
import {
  ensureSignatureFontsLoaded,
  SIGNATURE_FONT_STACK,
} from '@/adapters/export/signatureFont'
import {
  buildBackupPayload,
  formatBackupFilename,
  parseBackupPayload,
  serializeBackupPayload,
  type MatchImportConflictMode,
} from '@/lib/matchBackup'
import { ShroudBadge } from '../components/ShroudBadge'
import {
  describePlayerNameFormat,
  MAX_PLAYER_NAME_AFFIX_LENGTH,
  MAX_QUICK_ADD_BATCH,
  previewPlayerNames,
  type PlayerNameTemplate,
} from '@/lib/quickAddPlayers'
import { useAppSettings } from '../hooks/useAppSettings'
import {
  getPlayerNameFormatConfig,
  SEAT_COUNT_PRESETS,
  type InitialPhaseMode,
} from '../lib/appSettings'
import { useMotionLevel, usePrefersReducedMotion } from '../hooks/useMotionLevel'
import { usePageTransition } from '../hooks/usePageTransition'
import { requestOpeningPlayback } from '../lib/openingIntro'
import { MOTION_LEVEL_LABEL, MOTION_LEVELS } from '../lib/motionPrefs'
import {
  DEFAULT_LOG_SHORTCUTS,
  detectShortcutConflicts,
  eventToShortcutCombo,
  formatShortcutLabel,
  LOG_SHORTCUT_META,
  normalizeLogShortcuts,
  type LogShortcutActionId,
} from '../lib/logShortcuts'
import {
  loadPlayerAliases,
  savePlayerAliases,
  sanitizeAliasMap,
} from '../lib/playerAliasStorage'
import {
  ClocktowerArcWatermark,
  StarDiamondDivider,
  TarotCornerBrackets,
} from '../components/GrimoireOrnaments'

const INITIAL_PHASE_OPTIONS: ReadonlyArray<{
  value: InitialPhaseMode
  label: string
  description: string
}> = [
  {
    value: 'setup-only',
    label: '仅准备阶段（默认）',
    description: '与当前习惯一致，进局后先留「准备阶段」，需要时再点下一阶段进入第 1 夜。',
  },
  {
    value: 'setup-and-night1',
    label: '准备阶段 + 第 1 夜',
    description: '建局后自动带出第 1 夜并默认定位到第 1 夜录单，空白准备阶段导出长图时自动忽略。',
  },
  {
    value: 'night1-only',
    label: '直接第 1 夜',
    description: '跳过准备阶段，建局后直接从「第 1 夜」开始记录（需从首夜前记录时慎用）。',
  },
]

const EXPORT_THEME_OPTIONS: ReadonlyArray<{
  value: ExportTheme
  label: string
  description: string
}> = [
  {
    value: 'classic',
    label: '经典白灰（默认）',
    description: '深灰圆桌配纯白昼 / 浅灰夜阶段条，对比利落，还原经典复盘图版式。',
  },
  {
    value: 'parchment',
    label: '古卷羊皮纸',
    description: '暖褐暗桌配浅羊皮纸昼 / 麦秸夜底色，视觉与站内古卷手稿统一。',
  },
]

const WATERMARK_MODE_OPTIONS: ReadonlyArray<{
  value: WatermarkMode
  label: string
  description: string
}> = [
  { value: 'none', label: '关闭（默认）', description: '保持纯净长图，不附加落款与水印' },
  { value: 'footer', label: '仅底部落款条', description: '长图最底端居中显示克制署名栏' },
  { value: 'tiled', label: '仅斜向平铺水印', description: '日志阶段区铺设低透明防伪斜纹' },
  { value: 'both', label: '底部落款 + 斜向水印', description: '同时保留底部署名栏与阶段区防伪斜纹' },
]

const LOG_DENSITY_OPTIONS: ReadonlyArray<{
  value: LogDensity
  label: string
  description: string
}> = [
  { value: 'compact', label: '紧凑', description: '缩小字号与行距，适合长局密集浏览' },
  { value: 'standard', label: '标准（默认）', description: '与现版一致的均衡阅读节奏' },
  { value: 'relaxed', label: '宽松', description: '放大字号与行距，适合大屏/投屏查看' },
]

const STORYTELLER_SAMPLE_NAME = '甘竹豆豉鲮鱼 · tKinside'

const DEATH_MARKER_STYLE_OPTIONS: ReadonlyArray<{
  value: DeathMarkerStyle
  label: string
  description: string
}> = [
  {
    value: 'shroud-and-strike',
    label: '帷幕 + 删除线（默认）',
    description: '死亡玩家前加挂死亡帷幕并用删除线划去昵称',
  },
  {
    value: 'strike-only',
    label: '仅删除线',
    description: '不占行内高度，仅通过删除线标识死亡状态',
  },
  {
    value: 'none',
    label: '隐藏死亡标记',
    description: '仅保留纯文字阵营着色（防误判，请按需开启）',
  },
]

/** Top-level application settings page (`/settings`). */
const PLAYER_NAME_TEMPLATE_OPTIONS: ReadonlyArray<{
  value: PlayerNameTemplate
  label: string
  sample: string
}> = [
  { value: 'x-hao-player', label: 'X号玩家', sample: '1号玩家、2号玩家…' },
  { value: 'x-hao', label: 'X号', sample: '1号、2号…' },
  { value: 'player-x', label: '玩家X', sample: '玩家1、玩家2…' },
  { value: 'custom', label: '自定义前缀/后缀', sample: '如 座位1、P1…' },
]

export function SettingsPage() {
  const { settings, updateSettings, resetSettings } = useAppSettings()
  const effectiveMotionLevel = useMotionLevel()
  const pageTransition = usePageTransition()
  const location = useLocation()
  const prefersReducedMotion = usePrefersReducedMotion()
  const importInputRef = useRef<HTMLInputElement | null>(null)
  const [matchCount, setMatchCount] = useState<number | null>(null)
  const [aliasCount, setAliasCount] = useState<number>(() =>
    Object.keys(loadPlayerAliases()).length,
  )
  const [importMode, setImportMode] = useState<MatchImportConflictMode>('skip')
  const [mergePrefs, setMergePrefs] = useState(true)
  const [backupBusy, setBackupBusy] = useState(false)
  const [backupStatus, setBackupStatus] = useState<string | null>(null)
  const [backupError, setBackupError] = useState<string | null>(null)
  const [capturingActionId, setCapturingActionId] =
    useState<LogShortcutActionId | null>(null)
  const [, setFontReadyTick] = useState(0)

  const isMac = useMemo(
    () =>
      typeof navigator !== 'undefined' &&
      /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent),
    [],
  )

  const shortcutConflicts = useMemo(
    () => detectShortcutConflicts(settings.shortcuts),
    [settings.shortcuts],
  )
  const conflictedActionIds = useMemo(() => {
    const set = new Set<LogShortcutActionId>()
    for (const conflict of shortcutConflicts) {
      for (const id of conflict.actionIds) set.add(id)
    }
    return set
  }, [shortcutConflicts])

  useEffect(() => {
    if (!capturingActionId) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        setCapturingActionId(null)
        return
      }
      const combo = eventToShortcutCombo(e)
      if (!combo) return
      e.preventDefault()
      e.stopPropagation()
      updateSettings({
        shortcuts: {
          ...settings.shortcuts,
          [capturingActionId]: combo,
        },
      })
      setCapturingActionId(null)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [capturingActionId, settings.shortcuts, updateSettings])

  const refreshCounts = useCallback(async () => {
    try {
      const list = await getMatchService().list()
      setMatchCount(list.length)
      setAliasCount(Object.keys(loadPlayerAliases()).length)
    } catch {
      // Keep nullable fallback on read error
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const list = await getMatchService().list()
        if (!cancelled) {
          setMatchCount(list.length)
          setAliasCount(Object.keys(loadPlayerAliases()).length)
        }
      } catch {
        // Keep nullable fallback on read error
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const target = settings.storytellerName.trim() || STORYTELLER_SAMPLE_NAME
    let cancelled = false
    void ensureSignatureFontsLoaded(target).then((loaded) => {
      if (!cancelled && loaded) {
        setFontReadyTick((n) => n + 1)
      }
    })
    return () => {
      cancelled = true
    }
  }, [settings.storytellerName])

  useEffect(() => {
    const hashId = location.hash.replace(/^#/, '')
    if (!hashId || typeof document === 'undefined') return
    const target = document.getElementById(hashId)
    if (target && typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }, [location.hash])

  async function handleExportBackup() {
    setBackupBusy(true)
    setBackupError(null)
    setBackupStatus(null)
    try {
      const matches = await getMatchService().list()
      const playerAliases = loadPlayerAliases()
      const payload = buildBackupPayload({
        matches,
        playerAliases,
        appSettings: settings,
      })
      const jsonText = serializeBackupPayload(payload)
      const blob = new Blob([jsonText], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      try {
        const a = document.createElement('a')
        a.href = url
        a.download = formatBackupFilename()
        document.body.appendChild(a)
        a.click()
        document.body.removeChild(a)
      } finally {
        URL.revokeObjectURL(url)
      }
      setMatchCount(matches.length)
      setAliasCount(Object.keys(playerAliases).length)
      setBackupStatus(`已导出 ${matches.length} 场对局与 ${Object.keys(playerAliases).length} 条别名规则。`)
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : '导出备份失败')
    } finally {
      setBackupBusy(false)
    }
  }

  async function handleImportFile(file: File) {
    setBackupBusy(true)
    setBackupError(null)
    setBackupStatus(null)
    try {
      const rawText = await file.text()
      const parsed = parseBackupPayload(rawText)
      if (!parsed.ok) {
        setBackupError(parsed.error)
        return
      }
      const result = await getMatchService().importMatches(
        parsed.value.matches,
        importMode,
      )
      let aliasAdded = 0
      if (mergePrefs) {
        if (parsed.value.playerAliases) {
          const currentAliases = loadPlayerAliases()
          const merged = sanitizeAliasMap({
            ...currentAliases,
            ...parsed.value.playerAliases,
          })
          savePlayerAliases(merged)
          aliasAdded = Object.keys(parsed.value.playerAliases).length
        }
        if (parsed.value.appSettings) {
          const imported = parsed.value.appSettings
          const patch: Partial<typeof settings> = {}
          if (typeof imported.autoCommitRecordOnClose === 'boolean') {
            patch.autoCommitRecordOnClose = imported.autoCommitRecordOnClose
          }
          if (typeof imported.nightGuidedAutoAdvance === 'boolean') {
            patch.nightGuidedAutoAdvance = imported.nightGuidedAutoAdvance
          }
          if (
            imported.lastNominateVoterMode === 'none' ||
            imported.lastNominateVoterMode === 'show' ||
            imported.lastNominateVoterMode === 'stats-only'
          ) {
            patch.lastNominateVoterMode = imported.lastNominateVoterMode
          }
          if (typeof imported.enableQuickPickDigits === 'boolean') {
            patch.enableQuickPickDigits = imported.enableQuickPickDigits
          }
          if (imported.motionLevel) {
            patch.motionLevel = imported.motionLevel
          }
          if (typeof imported.openingAnimationEnabled === 'boolean') {
            patch.openingAnimationEnabled = imported.openingAnimationEnabled
          }
          if (imported.shortcuts) {
            patch.shortcuts = normalizeLogShortcuts(imported.shortcuts)
          }
          if (typeof imported.defaultSeatCount === 'number') {
            patch.defaultSeatCount = imported.defaultSeatCount
          }
          if (imported.defaultPlayerNameTemplate) {
            patch.defaultPlayerNameTemplate = imported.defaultPlayerNameTemplate
          }
          if (typeof imported.defaultPlayerNamePrefix === 'string') {
            patch.defaultPlayerNamePrefix = imported.defaultPlayerNamePrefix
          }
          if (typeof imported.defaultPlayerNameSuffix === 'string') {
            patch.defaultPlayerNameSuffix = imported.defaultPlayerNameSuffix
          }
          if (imported.initialPhaseMode) {
            patch.initialPhaseMode = imported.initialPhaseMode
          }
          if (imported.exportWidth) {
            patch.exportWidth = imported.exportWidth
          }
          if (imported.exportScale) {
            patch.exportScale = imported.exportScale
          }
          if (imported.exportTheme) {
            patch.exportTheme = imported.exportTheme
          }
          if (imported.watermarkMode) {
            patch.watermarkMode = imported.watermarkMode
          }
          if (typeof imported.watermarkText === 'string') {
            patch.watermarkText = imported.watermarkText
          }
          if (typeof imported.storytellerName === 'string') {
            patch.storytellerName = imported.storytellerName
          }
          if (imported.logDensity) {
            patch.logDensity = imported.logDensity
          }
          if (typeof imported.showPhaseEnLabel === 'boolean') {
            patch.showPhaseEnLabel = imported.showPhaseEnLabel
          }
          if (typeof imported.showInlineRoleIcons === 'boolean') {
            patch.showInlineRoleIcons = imported.showInlineRoleIcons
          }
          if (typeof imported.showPlayerStatusTags === 'boolean') {
            patch.showPlayerStatusTags = imported.showPlayerStatusTags
          }
          if (imported.deathMarkerStyle) {
            patch.deathMarkerStyle = imported.deathMarkerStyle
          }
          if (Object.keys(patch).length > 0) {
            updateSettings(patch)
          }
        }
      }
      await refreshCounts()
      const parts = [
        `新增 ${result.addedCount} 局`,
        `覆盖 ${result.overwrittenCount} 局`,
        `跳过 ${result.skippedCount} 局`,
      ]
      if (mergePrefs && aliasAdded > 0) {
        parts.push(`合并 ${aliasAdded} 条别名`)
      }
      setBackupStatus(`导入完成：${parts.join('，')}。`)
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : '导入备份失败')
    } finally {
      setBackupBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <section className="relative flex flex-col justify-between gap-4 overflow-hidden pt-1 sm:flex-row sm:items-end">
        <ClocktowerArcWatermark className="pointer-events-none absolute -top-3 right-6 hidden size-36 sm:block" />
        <div className="relative z-10 min-w-0">
          <p className="font-manuscript text-xs tracking-[0.08em] text-[var(--brass)]">
            个人偏好 · 本地持久化保存
          </p>
          <h2 className="heading-page mt-1">设置</h2>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            自定义复盘录入交互与通用偏好，所有设置自动保存在本地浏览器中，刷新网页不会丢失。
          </p>
        </div>

        <Link
          to="/"
          onClick={(e) => pageTransition(e, '/')}
          className="btn-secondary relative z-10 min-h-10 shrink-0 px-4 py-2 text-xs"
        >
          ← 返回对局列表
        </Link>
      </section>

      <StarDiamondDivider />

      <section
        aria-labelledby="settings-recording-heading"
        className="grimoire-card relative p-5 sm:p-6"
      >
        <TarotCornerBrackets />
        <div className="relative z-10">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 id="settings-recording-heading" className="heading-section">
                记录录入体验
              </h3>
              <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                控制添加行动记录时的窗口交互与自动保存行为
              </p>
            </div>
            <button
              type="button"
              onClick={() => resetSettings()}
              className="btn-ghost min-h-9 px-3 py-1.5 text-xs text-[var(--ink-muted)] hover:text-[var(--ink)]"
            >
              恢复默认设置
            </button>
          </div>

          <div className="mt-4 divide-y divide-[var(--line)]/70 rounded-lg border border-[var(--line)] bg-[var(--bg-deep)]/50">
            <SettingSwitchRow
              id="setting-auto-commit-record"
              title="关闭「添加记录」时自动写入记录"
              description="开启后，在「添加记录」窗口中填写或选好内容后（例如玩家 A 选择玩家 B），即使未点击「写入记录」而直接点击右上角「关闭」或窗口外部，也会自动将当前记录写入日志，防止误触退出导致记录丢失。"
              checked={settings.autoCommitRecordOnClose}
              srLabel="切换关闭添加记录时自动写入记录"
              onToggle={() =>
                updateSettings({
                  autoCommitRecordOnClose: !settings.autoCommitRecordOnClose,
                })
              }
            />
            <SettingSwitchRow
              id="setting-night-guided-advance"
              title="夜序顺位写完自动跳下一位"
              description="从夜晚顺位条或「下一位待唤醒」进入夜序连录后，每次点击「写入记录」自动无缝切换至下一位未记录且存活的玩家，像清单一样一路录完整个夜晚。"
              checked={settings.nightGuidedAutoAdvance}
              srLabel="切换夜序顺位写完自动跳下一位"
              onToggle={() =>
                updateSettings({
                  nightGuidedAutoAdvance: !settings.nightGuidedAutoAdvance,
                })
              }
            />
            <SettingSwitchRow
              id="setting-quick-pick-digits"
              title="桌面弹窗数字键 1–9 速选"
              description="开启后，在电脑端打开「添加记录」弹窗时（未聚焦输入框），可直接按数字键 1–9 快速点选对应的动作、选项或座位网格项。"
              checked={settings.enableQuickPickDigits}
              srLabel="切换桌面弹窗数字键 1–9 速选"
              onToggle={() =>
                updateSettings({
                  enableQuickPickDigits: !settings.enableQuickPickDigits,
                })
              }
            />
          </div>
        </div>
      </section>

      <section
        aria-labelledby="settings-motion-heading"
        data-testid="settings-motion-section"
        className="grimoire-card relative p-5 sm:p-6"
      >
        <TarotCornerBrackets />
        <div className="relative z-10">
          <h3 id="settings-motion-heading" className="heading-section">
            界面动效
          </h3>
          <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
            沉浸：环境氛围 + 剧情动画 + 交互过渡；仅叙事：关闭环境氛围；关闭：所有动画直接呈现终态。动画均不阻塞录入与快捷键。
          </p>
          <div
            role="radiogroup"
            aria-label="界面动效强度"
            className="mt-4 inline-flex rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/50 p-1"
          >
            {MOTION_LEVELS.map((level) => {
              const active = settings.motionLevel === level
              return (
                <button
                  key={level}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  data-testid={`setting-motion-${level}`}
                  onClick={() => updateSettings({ motionLevel: level })}
                  className={`min-h-9 rounded px-4 py-1.5 text-sm transition-colors touch-manipulation ${
                    active
                      ? 'border border-[var(--brass)] bg-[var(--bg-elevated)] font-medium text-[var(--accent)] shadow-sm'
                      : 'border border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {MOTION_LEVEL_LABEL[level]}
                </button>
              )
            })}
          </div>
          {prefersReducedMotion && (
            <p
              data-testid="setting-motion-os-reduced"
              className="mt-2 text-xs text-[var(--accent-soft)]"
            >
              检测到系统已开启「减少动态效果」，当前所有动画均已强制关闭。
            </p>
          )}
          <div className="mt-4 divide-y divide-[var(--line)]/70 rounded-lg border border-[var(--line)] bg-[var(--bg-deep)]/50">
            <SettingSwitchRow
              id="setting-opening-animation"
              title="播放开场动画"
              description="每次打开网站（同一标签页只播一次）时播放约 2.1 秒的羊皮纸大本钟制图开场动画；展开期间不可跳过，定格后点击任意位置进入。动效强度为「关闭」时不播放。"
              checked={settings.openingAnimationEnabled}
              srLabel="切换播放开场动画"
              onToggle={() =>
                updateSettings({
                  openingAnimationEnabled: !settings.openingAnimationEnabled,
                })
              }
            />
            <div className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center">
              <div className="min-w-0">
                <p className="text-sm font-medium text-[var(--ink)]">预览开场动画</p>
                <p className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]">
                  立即在当前页面播放一次开场动画，用于查看效果。
                </p>
              </div>
              <button
                type="button"
                data-testid="setting-opening-preview"
                disabled={effectiveMotionLevel === 'off'}
                onClick={() => requestOpeningPlayback()}
                className="btn-secondary min-h-9 shrink-0 self-end px-4 py-1.5 text-xs disabled:cursor-not-allowed disabled:opacity-50 sm:self-center"
              >
                立即预览
              </button>
            </div>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="settings-shortcuts-heading"
        data-testid="settings-shortcuts-section"
        className="grimoire-card relative p-5 sm:p-6"
      >
        <TarotCornerBrackets />
        <div className="relative z-10">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 id="settings-shortcuts-heading" className="heading-section">
                桌面端日志快捷键
              </h3>
              <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                点击任意键位按钮后直接按下想要绑定的组合键（Esc 取消，点「清除」可停用）；焦点在输入框或中文输入法组字期间自动避让。
              </p>
            </div>
            <button
              type="button"
              data-testid="shortcuts-reset-btn"
              onClick={() => {
                setCapturingActionId(null)
                updateSettings({ shortcuts: { ...DEFAULT_LOG_SHORTCUTS } })
              }}
              className="btn-ghost min-h-9 px-3 py-1.5 text-xs text-[var(--ink-muted)] hover:text-[var(--ink)]"
            >
              恢复默认快捷键
            </button>
          </div>

          {shortcutConflicts.length > 0 && (
            <div
              data-testid="shortcuts-conflict-alert"
              className="mt-3 rounded-md border border-[#B45309]/45 bg-[#FEF3C7]/70 px-3 py-2 text-xs text-[#92400E]"
            >
              检测到同作用域键位冲突（
              {shortcutConflicts
                .map((c) => formatShortcutLabel(c.combo, isMac))
                .join('、')}
              ），建议修改或清除其中一项，避免按键触发不明确。
            </div>
          )}

          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            {(
              [
                ['page', '日志页全局快捷键'],
                ['composer', '录单弹窗内快捷键'],
              ] as const
            ).map(([scope, groupTitle]) => (
              <div
                key={scope}
                className="overflow-hidden rounded-lg border border-[var(--line)] bg-[var(--bg-deep)]/50"
              >
                <div className="border-b border-[var(--line)]/70 bg-[var(--bg-elevated)]/60 px-3.5 py-2 text-xs font-semibold text-[var(--ink)]">
                  {groupTitle}
                </div>
                <ul className="divide-y divide-[var(--line)]/60">
                  {LOG_SHORTCUT_META.filter((item) => item.scope === scope).map(
                    (item) => {
                      const isCapturing = capturingActionId === item.id
                      const hasConflict = conflictedActionIds.has(item.id)
                      const currentCombo = settings.shortcuts[item.id]
                      return (
                        <li
                          key={item.id}
                          className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-medium text-[var(--ink)]">
                              {item.label}
                            </p>
                            <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                              {item.description}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              data-testid={`shortcut-capture-${item.id}`}
                              onClick={() =>
                                setCapturingActionId(
                                  isCapturing ? null : item.id,
                                )
                              }
                              className={`min-h-8 min-w-[5.25rem] rounded border px-2.5 py-1 text-xs font-mono transition ${
                                isCapturing
                                  ? 'border-[var(--accent)] bg-[var(--accent)]/10 font-semibold text-[var(--accent)]'
                                  : hasConflict
                                    ? 'border-[#B45309] bg-[#FEF3C7]/70 text-[#92400E]'
                                    : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink)] hover:border-[var(--brass)]'
                              }`}
                            >
                              {isCapturing
                                ? '请按键…'
                                : formatShortcutLabel(currentCombo, isMac)}
                            </button>
                            {currentCombo && (
                              <button
                                type="button"
                                data-testid={`shortcut-clear-${item.id}`}
                                aria-label={`清除「${item.label}」快捷键`}
                                onClick={() => {
                                  setCapturingActionId(null)
                                  updateSettings({
                                    shortcuts: {
                                      ...settings.shortcuts,
                                      [item.id]: '',
                                    },
                                  })
                                }}
                                className="rounded border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-1 text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                              >
                                清除
                              </button>
                            )}
                          </div>
                        </li>
                      )
                    },
                  )}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section
        aria-labelledby="settings-backup-heading"
        className="grimoire-card relative p-5 sm:p-6"
      >
        <TarotCornerBrackets />
        <div className="relative z-10">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 id="settings-backup-heading" className="heading-section">
                本地数据与备份管理
              </h3>
              <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                对局记录存放在当前域名的浏览器 IndexedDB 中。更换访问域名（如从 vercel.app 迁移至新域名）或切换设备时，可导出 JSON 备份并在新地址一键恢复。
              </p>
              <p
                data-testid="backup-summary-count"
                className="mt-1.5 text-xs font-medium text-[var(--ink)]"
              >
                当前本地保存 {matchCount ?? '…'} 场对局 · {aliasCount} 条玩家别名规则
              </p>
            </div>

            <button
              type="button"
              disabled={backupBusy}
              data-testid="backup-export-btn"
              onClick={() => void handleExportBackup()}
              className="btn-primary min-h-10 shrink-0 px-4 py-2 text-xs"
            >
              {backupBusy ? '处理中…' : '导出全部本地备份 (.json)'}
            </button>
          </div>

          <div className="mt-4 rounded-lg border border-[var(--line)] bg-[var(--bg-deep)]/50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-1.5 text-xs text-[var(--ink)]">
                  <span>冲突策略：</span>
                  <select
                    data-testid="backup-import-mode"
                    value={importMode}
                    onChange={(e) =>
                      setImportMode(e.target.value as MatchImportConflictMode)
                    }
                    className="rounded border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
                  >
                    <option value="skip">跳过同 ID 已存在对局（推荐）</option>
                    <option value="overwrite">覆盖同 ID 对局</option>
                  </select>
                </label>

                <label className="flex cursor-pointer items-center gap-1.5 text-xs text-[var(--ink)]">
                  <input
                    type="checkbox"
                    data-testid="backup-merge-prefs"
                    checked={mergePrefs}
                    onChange={(e) => setMergePrefs(e.target.checked)}
                  />
                  同时合并玩家别名与偏好设置
                </label>
              </div>

              <div>
                <button
                  type="button"
                  disabled={backupBusy}
                  data-testid="backup-import-btn"
                  onClick={() => importInputRef.current?.click()}
                  className="btn-secondary min-h-9 px-3.5 py-1.5 text-xs"
                >
                  选择备份文件导入…
                </button>
                <input
                  ref={importInputRef}
                  type="file"
                  accept="application/json,.json"
                  data-testid="backup-import-input"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    e.target.value = ''
                    if (file) {
                      void handleImportFile(file)
                    }
                  }}
                />
              </div>
            </div>

            {backupStatus ? (
              <p
                data-testid="backup-status-msg"
                className="mt-3 rounded border border-[#166534]/30 bg-[#EAF4ED] px-3 py-2 text-xs text-[#166534]"
              >
                {backupStatus}
              </p>
            ) : null}

            {backupError ? (
              <p
                data-testid="backup-error-msg"
                className="mt-3 rounded border border-[var(--danger)]/35 bg-[#F4E6E3] px-3 py-2 text-xs text-[var(--danger)]"
              >
                {backupError}
              </p>
            ) : null}
          </div>
        </div>
      </section>

      <section
        id="seating-defaults"
        aria-labelledby="settings-seating-heading"
        data-testid="settings-seating-section"
        className="grimoire-card relative p-5 sm:p-6"
      >
        <TarotCornerBrackets />
        <div className="relative z-10">
          <div>
            <h3 id="settings-seating-heading" className="heading-section">
              圆桌与阶段偏好
            </h3>
            <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
              设置新建对局时的默认座次人数、玩家命名格式与起始阶段；同时作用于圆桌「一键快添」。
            </p>
          </div>

          <div className="mt-4 divide-y divide-[var(--line)]/70 rounded-lg border border-[var(--line)] bg-[var(--bg-deep)]/50">
            <div className="p-4">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div className="min-w-0">
                  <h4 className="text-sm font-medium text-[var(--ink)]">
                    新建对局默认座次人数
                  </h4>
                  <p className="mt-0.5 text-xs leading-relaxed text-[var(--ink-muted)]">
                    设为 0 时新建对局为空桌（手动添加）；设为非 0 时建局直接预生成对应座位数，并同步为圆桌「自定义人数」默认值。
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <label className="flex items-center gap-1.5 text-xs text-[var(--ink-muted)]">
                    <span>人数</span>
                    <input
                      type="number"
                      min={0}
                      max={MAX_QUICK_ADD_BATCH}
                      inputMode="numeric"
                      aria-label="新建对局默认座次人数"
                      data-testid="setting-default-seat-count-input"
                      value={settings.defaultSeatCount}
                      onChange={(e) => {
                        const n = Number.parseInt(e.target.value, 10)
                        updateSettings({
                          defaultSeatCount: Number.isFinite(n)
                            ? Math.min(MAX_QUICK_ADD_BATCH, Math.max(0, n))
                            : 0,
                        })
                      }}
                      className="min-h-9 w-16 rounded border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-1 text-center text-sm text-[var(--ink)] tabular-nums focus:border-[var(--brass)] focus:outline-none"
                    />
                  </label>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {SEAT_COUNT_PRESETS.map((preset) => {
                  const selected = settings.defaultSeatCount === preset
                  return (
                    <button
                      key={preset}
                      type="button"
                      data-testid={`setting-seat-preset-${preset}`}
                      onClick={() => updateSettings({ defaultSeatCount: preset })}
                      className={`min-h-8 rounded-md border px-3 py-1 text-xs font-medium tabular-nums transition-colors ${
                        selected
                          ? 'border-[var(--accent)] bg-[var(--bg-elevated)] text-[var(--accent)] shadow-xs'
                          : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      {preset === 0 ? '不预填 (0)' : `${preset} 人`}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h4 className="text-sm font-medium text-[var(--ink)]">
                    默认玩家命名格式
                  </h4>
                  <p className="mt-0.5 text-xs leading-relaxed text-[var(--ink-muted)]">
                    作用于新建对局预填座位与圆桌右侧「一键快添（默认 {describePlayerNameFormat(getPlayerNameFormatConfig(settings))}）」。
                  </p>
                </div>
                <span
                  data-testid="setting-name-preview"
                  className="rounded border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1 text-xs text-[var(--crystal)]"
                >
                  预览：{previewPlayerNames(getPlayerNameFormatConfig(settings), 3).join('、')}
                </span>
              </div>

              <div
                role="radiogroup"
                aria-label="默认玩家命名格式"
                className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4"
              >
                {PLAYER_NAME_TEMPLATE_OPTIONS.map((opt) => {
                  const selected = settings.defaultPlayerNameTemplate === opt.value
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      data-testid={`setting-name-template-${opt.value}`}
                      onClick={() =>
                        updateSettings({ defaultPlayerNameTemplate: opt.value })
                      }
                      className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                        selected
                          ? 'border-[var(--accent)] bg-[var(--bg-elevated)] shadow-xs'
                          : 'border-[var(--line)] bg-[var(--bg-panel)]/70 hover:bg-[var(--bg-elevated)]/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-semibold text-[var(--ink)]">
                          {opt.label}
                        </span>
                        {selected && (
                          <span className="size-2 rounded-full bg-[var(--accent)]" />
                        )}
                      </div>
                      <p className="mt-1 text-[11px] text-[var(--ink-muted)]">
                        {opt.sample}
                      </p>
                    </button>
                  )
                })}
              </div>

              {settings.defaultPlayerNameTemplate === 'custom' && (
                <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                  <label className="block text-xs text-[var(--ink-muted)]">
                    自定义前缀（如「座位」「P」）
                    <input
                      type="text"
                      maxLength={MAX_PLAYER_NAME_AFFIX_LENGTH}
                      data-testid="setting-name-prefix"
                      placeholder="留空则无前缀"
                      value={settings.defaultPlayerNamePrefix}
                      onChange={(e) =>
                        updateSettings({
                          defaultPlayerNamePrefix: e.target.value.slice(
                            0,
                            MAX_PLAYER_NAME_AFFIX_LENGTH,
                          ),
                        })
                      }
                      className="mt-1 min-h-9 w-full rounded border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-sm text-[var(--ink)] focus:border-[var(--brass)] focus:outline-none"
                    />
                  </label>
                  <label className="block text-xs text-[var(--ink-muted)]">
                    自定义后缀（如「号位」「席」）
                    <input
                      type="text"
                      maxLength={MAX_PLAYER_NAME_AFFIX_LENGTH}
                      data-testid="setting-name-suffix"
                      placeholder="前后缀均留空时回退 X号玩家"
                      value={settings.defaultPlayerNameSuffix}
                      onChange={(e) =>
                        updateSettings({
                          defaultPlayerNameSuffix: e.target.value.slice(
                            0,
                            MAX_PLAYER_NAME_AFFIX_LENGTH,
                          ),
                        })
                      }
                      className="mt-1 min-h-9 w-full rounded border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-sm text-[var(--ink)] focus:border-[var(--brass)] focus:outline-none"
                    />
                  </label>
                </div>
              )}
            </div>

            <div className="p-4">
              <div>
                <h4 className="text-sm font-medium text-[var(--ink)]">
                  新局起始阶段
                </h4>
                <p className="mt-0.5 text-xs leading-relaxed text-[var(--ink-muted)]">
                  决定点击「+ 新建对局」时默认创建的阶段序列（进入日志后默认定位至最后一个阶段）。
                </p>
              </div>
              <div
                role="radiogroup"
                aria-label="新局起始阶段"
                className="mt-3 grid gap-2.5 sm:grid-cols-3"
              >
                {INITIAL_PHASE_OPTIONS.map((opt) => {
                  const selected = settings.initialPhaseMode === opt.value
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      data-testid={`setting-initial-phase-${opt.value}`}
                      onClick={() => updateSettings({ initialPhaseMode: opt.value })}
                      className={`rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
                        selected
                          ? 'border-[var(--accent)] bg-[var(--bg-elevated)] shadow-xs'
                          : 'border-[var(--line)] bg-[var(--bg-panel)]/70 hover:bg-[var(--bg-elevated)]/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[var(--ink)]">
                          {opt.label}
                        </span>
                        {selected && (
                          <span className="size-2 rounded-full bg-[var(--accent)]" />
                        )}
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]">
                        {opt.description}
                      </p>
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section
        id="export-style"
        data-testid="settings-export-style-section"
        aria-labelledby="settings-export-style-heading"
        className="grimoire-card relative p-5 sm:p-6"
      >
        <TarotCornerBrackets />
        <div className="relative z-10">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h3 id="settings-export-style-heading" className="heading-section">
                日志预览与导出样式
              </h3>
              <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                配置长图尺寸清晰度、主题配色、圆桌右下角说书人签名、水印及双端日志排版细节
              </p>
            </div>
            <span className="font-manuscript text-[11px] tracking-[0.08em] text-[var(--brass)]">
              双端同步 · 即时生效
            </span>
          </div>

          <div className="mt-4 divide-y divide-[var(--line)] rounded-lg border border-[var(--line)] bg-[var(--bg-deep)]/40">
            <div className="p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h4 className="text-sm font-medium text-[var(--ink)]">
                    长图导出尺寸与清晰度
                  </h4>
                  <p className="mt-0.5 text-xs leading-relaxed text-[var(--ink-muted)]">
                    版面宽度控制换行宽度与圆桌比例；清晰度决定 PNG 物理分辨率（受 16000px / 2200万像素防卡死封顶）。
                  </p>
                </div>
                <span className="rounded border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1 text-xs text-[var(--crystal)] tabular-nums">
                  输出宽约 {settings.exportWidth * settings.exportScale}px
                </span>
              </div>

              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div>
                  <span className="block text-xs text-[var(--ink-muted)]">版面宽度</span>
                  <div
                    role="radiogroup"
                    aria-label="长图版面宽度"
                    className="mt-1.5 flex flex-wrap gap-2"
                  >
                    {EXPORT_WIDTH_OPTIONS.map((w) => {
                      const active = settings.exportWidth === w
                      const label =
                        w === 640
                          ? '640px 紧凑'
                          : w === 960
                            ? '960px 宽版'
                            : '720px 标准'
                      return (
                        <button
                          key={w}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          data-testid={`setting-export-width-${w}`}
                          onClick={() => updateSettings({ exportWidth: w })}
                          className={`min-h-9 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                            active
                              ? 'border-[var(--accent)] bg-[var(--bg-elevated)] text-[var(--accent)] shadow-xs'
                              : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                          }`}
                        >
                          {label}
                        </button>
                      )
                    })}
                  </div>
                </div>

                <div>
                  <span className="block text-xs text-[var(--ink-muted)]">清晰度倍率</span>
                  <div
                    role="radiogroup"
                    aria-label="长图清晰度倍率"
                    className="mt-1.5 flex flex-wrap gap-2"
                  >
                    {EXPORT_SCALE_OPTIONS.map((s) => {
                      const active = settings.exportScale === s
                      const label =
                        s === 1 ? '1x 标准' : s === 3 ? '3x 超清' : '2x 高清'
                      return (
                        <button
                          key={s}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          data-testid={`setting-export-scale-${s}`}
                          onClick={() => updateSettings({ exportScale: s })}
                          className={`min-h-9 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                            active
                              ? 'border-[var(--accent)] bg-[var(--bg-elevated)] text-[var(--accent)] shadow-xs'
                              : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                          }`}
                        >
                          {label}
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>
            </div>

            <div className="p-4">
              <h4 className="text-sm font-medium text-[var(--ink)]">
                长图配色主题
              </h4>
              <p className="mt-0.5 text-xs leading-relaxed text-[var(--ink-muted)]">
                仅作用于长图预览与导出 PNG；可在导出页按单局临时切换。
              </p>
              <div
                role="radiogroup"
                aria-label="长图配色主题"
                className="mt-3 grid gap-2.5 sm:grid-cols-2"
              >
                {EXPORT_THEME_OPTIONS.map((opt) => {
                  const selected = settings.exportTheme === opt.value
                  const pal = getExportPalette(opt.value)
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      data-testid={`setting-export-theme-${opt.value}`}
                      onClick={() => updateSettings({ exportTheme: opt.value })}
                      className={`rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
                        selected
                          ? 'border-[var(--accent)] bg-[var(--bg-elevated)] shadow-xs'
                          : 'border-[var(--line)] bg-[var(--bg-panel)]/70 hover:bg-[var(--bg-elevated)]/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[var(--ink)]">
                          {opt.label}
                        </span>
                        <span className="flex items-center gap-1" aria-hidden="true">
                          <span
                            className="size-3.5 rounded-full border border-black/15"
                            style={{ backgroundColor: pal.tableBgInner }}
                          />
                          <span
                            className="size-3.5 rounded-full border border-black/15"
                            style={{ backgroundColor: pal.phaseWhite }}
                          />
                          <span
                            className="size-3.5 rounded-full border border-black/15"
                            style={{ backgroundColor: pal.phaseNightGray }}
                          />
                        </span>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]">
                        {opt.description}
                      </p>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 flex-1">
                  <label
                    htmlFor="setting-storyteller-name"
                    className="block text-sm font-medium text-[var(--ink)]"
                  >
                    默认说书人名字（圆桌右下角签名）
                  </label>
                  <p className="mt-0.5 text-xs leading-relaxed text-[var(--ink-muted)]">
                    留空则隐藏；支持中文、英文及混排，采用内置开源中英双语艺术签名体渲染于顶部圆桌头图右下角（长图导出页支持单局临时覆盖）。
                  </p>
                  <input
                    id="setting-storyteller-name"
                    type="text"
                    data-testid="setting-storyteller-name"
                    maxLength={MAX_STORYTELLER_NAME_LENGTH}
                    placeholder={`如：${STORYTELLER_SAMPLE_NAME}（留空隐藏）`}
                    value={settings.storytellerName}
                    onChange={(e) =>
                      updateSettings({
                        storytellerName: e.target.value.slice(
                          0,
                          MAX_STORYTELLER_NAME_LENGTH,
                        ),
                      })
                    }
                    className="mt-2.5 min-h-9 w-full max-w-sm rounded border border-[var(--line)] bg-[var(--bg-panel)] px-3 py-1.5 text-sm text-[var(--ink)] focus:border-[var(--brass)] focus:outline-none"
                  />
                </div>

                <div
                  data-testid="setting-storyteller-preview"
                  className="flex min-w-[260px] shrink-0 flex-col items-end justify-end rounded-lg border border-[var(--line)] px-4 py-3 text-right select-none"
                  style={{
                    background: `radial-gradient(circle at 30% 25%, ${getExportPalette(settings.exportTheme).tableBgInner}, ${getExportPalette(settings.exportTheme).tableBgOuter})`,
                  }}
                >
                  <span
                    className="text-[10px] font-medium tracking-[0.06em]"
                    style={{
                      color: getExportPalette(settings.exportTheme).signatureLabel,
                    }}
                  >
                    Storyteller · 说书人
                  </span>
                  <span
                    aria-hidden="true"
                    className="my-1 block h-px w-full min-w-[7rem]"
                    style={{
                      backgroundColor: getExportPalette(settings.exportTheme)
                        .signatureRule,
                    }}
                  />
                  <span
                    className="max-w-[320px] truncate leading-tight"
                    style={{
                      fontFamily: SIGNATURE_FONT_STACK,
                      fontSize:
                        (settings.storytellerName.trim() || STORYTELLER_SAMPLE_NAME)
                          .length > 10
                          ? '1.55rem'
                          : '1.75rem',
                      color: settings.storytellerName.trim()
                        ? getExportPalette(settings.exportTheme).signatureInk
                        : getExportPalette(settings.exportTheme).signatureLabel,
                    }}
                  >
                    {settings.storytellerName.trim() || STORYTELLER_SAMPLE_NAME}
                  </span>
                </div>
              </div>
            </div>

            <div className="p-4">
              <h4 className="text-sm font-medium text-[var(--ink)]">
                水印与底部落款
              </h4>
              <p className="mt-0.5 text-xs leading-relaxed text-[var(--ink-muted)]">
                开启后在长图底部或日志阶段区叠加署名（自定义文案留空则显示「{DEFAULT_WATERMARK_TEXT}」）。
              </p>

              <div
                role="radiogroup"
                aria-label="水印显示模式"
                className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4"
              >
                {WATERMARK_MODE_OPTIONS.map((opt) => {
                  const selected = settings.watermarkMode === opt.value
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      data-testid={`setting-watermark-mode-${opt.value}`}
                      onClick={() => updateSettings({ watermarkMode: opt.value })}
                      className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                        selected
                          ? 'border-[var(--accent)] bg-[var(--bg-elevated)] shadow-xs'
                          : 'border-[var(--line)] bg-[var(--bg-panel)]/70 hover:bg-[var(--bg-elevated)]/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-semibold text-[var(--ink)]">
                          {opt.label}
                        </span>
                        {selected && (
                          <span className="size-2 rounded-full bg-[var(--accent)]" />
                        )}
                      </div>
                      <p className="mt-1 text-[11px] text-[var(--ink-muted)]">
                        {opt.description}
                      </p>
                    </button>
                  )
                })}
              </div>

              {settings.watermarkMode !== 'none' && (
                <label className="mt-3 block text-xs text-[var(--ink-muted)]">
                  自定义水印 / 落款文案
                  <input
                    type="text"
                    data-testid="setting-watermark-text"
                    maxLength={MAX_WATERMARK_TEXT_LENGTH}
                    placeholder={DEFAULT_WATERMARK_TEXT}
                    value={settings.watermarkText}
                    onChange={(e) =>
                      updateSettings({
                        watermarkText: e.target.value.slice(
                          0,
                          MAX_WATERMARK_TEXT_LENGTH,
                        ),
                      })
                    }
                    className="mt-1 min-h-9 w-full max-w-md rounded border border-[var(--line)] bg-[var(--bg-panel)] px-3 py-1.5 text-sm text-[var(--ink)] focus:border-[var(--brass)] focus:outline-none"
                  />
                </label>
              )}
            </div>

            <div className="p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h4 className="text-sm font-medium text-[var(--ink)]">
                    日志文案展示风格
                  </h4>
                  <p className="mt-0.5 text-xs leading-relaxed text-[var(--ink-muted)]">
                    同时作用于「编写日志」时间线与「长图预览 / 导出」，保持录入与导出所见即所得。
                  </p>
                </div>
              </div>

              <div className="mt-3 grid gap-4 lg:grid-cols-2">
                <div>
                  <span className="block text-xs text-[var(--ink-muted)]">排版密度</span>
                  <div
                    role="radiogroup"
                    aria-label="日志排版密度"
                    className="mt-1.5 grid gap-2 sm:grid-cols-3"
                  >
                    {LOG_DENSITY_OPTIONS.map((opt) => {
                      const active = settings.logDensity === opt.value
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          data-testid={`setting-log-density-${opt.value}`}
                          onClick={() => updateSettings({ logDensity: opt.value })}
                          className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                            active
                              ? 'border-[var(--accent)] bg-[var(--bg-elevated)] shadow-xs'
                              : 'border-[var(--line)] bg-[var(--bg-panel)]/70 hover:bg-[var(--bg-elevated)]/60'
                          }`}
                        >
                          <div className="text-xs font-semibold text-[var(--ink)]">
                            {opt.label}
                          </div>
                          <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                            {opt.description}
                          </p>
                        </button>
                      )
                    })}
                  </div>
                </div>

                <div>
                  <span className="block text-xs text-[var(--ink-muted)]">
                    死亡标记风格
                  </span>
                  <div
                    role="radiogroup"
                    aria-label="死亡标记风格"
                    className="mt-1.5 grid gap-2 sm:grid-cols-3"
                  >
                    {DEATH_MARKER_STYLE_OPTIONS.map((opt) => {
                      const active = settings.deathMarkerStyle === opt.value
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          data-testid={`setting-death-marker-${opt.value}`}
                          onClick={() =>
                            updateSettings({ deathMarkerStyle: opt.value })
                          }
                          className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                            active
                              ? 'border-[var(--accent)] bg-[var(--bg-elevated)] shadow-xs'
                              : 'border-[var(--line)] bg-[var(--bg-panel)]/70 hover:bg-[var(--bg-elevated)]/60'
                          }`}
                        >
                          <div className="text-xs font-semibold text-[var(--ink)]">
                            {opt.label}
                          </div>
                          <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                            {opt.description}
                          </p>
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>

              <div className="mt-4 divide-y divide-[var(--line)]/70 rounded-lg border border-[var(--line)] bg-[var(--bg-panel)]/50">
                <SettingSwitchRow
                  id="setting-show-phase-en"
                  title="显示阶段英文副标题"
                  description="在阶段标题旁附带淡色 Night 1 / Day 1 英文标签。"
                  checked={settings.showPhaseEnLabel}
                  srLabel="显示阶段英文副标题"
                  onToggle={() =>
                    updateSettings({
                      showPhaseEnLabel: !settings.showPhaseEnLabel,
                    })
                  }
                />
                <SettingSwitchRow
                  id="setting-show-inline-icons"
                  title="显示行内角色小图标"
                  description="在日志中玩家与角色提及旁绘制小号圆盘图标；关闭后仅保留阵营墨色文字。"
                  checked={settings.showInlineRoleIcons}
                  srLabel="显示行内角色小图标"
                  onToggle={() =>
                    updateSettings({
                      showInlineRoleIcons: !settings.showInlineRoleIcons,
                    })
                  }
                />
                <SettingSwitchRow
                  id="setting-show-status-tags"
                  title="显示状态与获能标签"
                  description="在玩家名称后展示实时 [中毒]/[醉酒] 状态括号与【获得能力】标签。"
                  checked={settings.showPlayerStatusTags}
                  srLabel="显示状态与获能标签"
                  onToggle={() =>
                    updateSettings({
                      showPlayerStatusTags: !settings.showPlayerStatusTags,
                    })
                  }
                />
              </div>

              <div
                data-testid="setting-log-style-preview"
                className="mt-3 rounded-lg border border-[var(--line)] px-4 py-3"
                style={{
                  backgroundColor: getExportPalette(settings.exportTheme)
                    .phaseNightGray,
                }}
              >
                <div className="flex items-baseline gap-2">
                  <span
                    className="font-manuscript text-base font-semibold"
                    style={{
                      color: getExportPalette(settings.exportTheme).phaseTitle,
                    }}
                  >
                    第 1 夜
                  </span>
                  {settings.showPhaseEnLabel && (
                    <span
                      className="text-xs"
                      style={{
                        color: getExportPalette(settings.exportTheme)
                          .phaseSubtitle,
                      }}
                    >
                      Night 1
                    </span>
                  )}
                  <span className="ml-auto text-[11px] text-[var(--ink-muted)]">
                    样式样例预览
                  </span>
                </div>
                <p
                  className={`mt-2 flex flex-wrap items-center gap-1 ${
                    settings.logDensity === 'compact'
                      ? 'text-[13px] leading-snug'
                      : settings.logDensity === 'relaxed'
                        ? 'text-[15px] leading-relaxed'
                        : 'text-sm leading-normal'
                  }`}
                  style={{
                    color: getExportPalette(settings.exportTheme).bodyText,
                  }}
                >
                  <span className="inline-flex items-center gap-0.5 font-medium text-[var(--evil)]">
                    {settings.showInlineRoleIcons && (
                      <span
                        aria-hidden="true"
                        className="inline-flex size-4 items-center justify-center rounded-full border border-[var(--line-ornament)] bg-[#efe4cc] text-[10px] text-[#3a2f28]"
                      >
                        恶
                      </span>
                    )}
                    <span>小果(小恶魔)</span>
                  </span>
                  <span>攻击了</span>
                  <span className="inline-flex items-center gap-0.5 font-medium text-[var(--good)]">
                    {settings.deathMarkerStyle === 'shroud-and-strike' && (
                      <ShroudBadge size="inline" className="shrink-0" />
                    )}
                    {settings.showInlineRoleIcons && (
                      <span
                        aria-hidden="true"
                        className="inline-flex size-4 items-center justify-center rounded-full border border-[var(--line-ornament)] bg-[#efe4cc] text-[10px] text-[#3a2f28]"
                      >
                        洗
                      </span>
                    )}
                    <span
                      className={
                        settings.deathMarkerStyle !== 'none'
                          ? 'line-through decoration-[1.5px]'
                          : undefined
                      }
                    >
                      阿徒(洗衣妇)
                    </span>
                    {settings.showPlayerStatusTags && (
                      <span className="text-[0.88em] text-[#525866]">
                        [
                        <span className="text-[#15803d]">中毒</span>
                        ]
                      </span>
                    )}
                  </span>
                  <span>。</span>
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}

function SettingSwitchRow({
  id,
  title,
  description,
  checked,
  srLabel,
  onToggle,
}: {
  id: string
  title: string
  description: string
  checked: boolean
  srLabel: string
  onToggle: () => void
}) {
  return (
    <div className="flex flex-col justify-between gap-4 p-4 sm:flex-row sm:items-center">
      <div className="min-w-0">
        <label htmlFor={id} className="block text-sm font-medium text-[var(--ink)]">
          {title}
        </label>
        <p
          id={`${id}-desc`}
          className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]"
        >
          {description}
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-2.5 self-end sm:self-center">
        <span className="text-xs font-medium text-[var(--ink-muted)]">
          {checked ? '已开启' : '已关闭'}
        </span>
        <button
          id={id}
          type="button"
          role="switch"
          aria-checked={checked}
          aria-describedby={`${id}-desc`}
          onClick={onToggle}
          className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
            checked
              ? 'border-[var(--accent)] bg-[var(--accent)]'
              : 'border-[var(--line)] bg-[var(--bg-panel)]'
          }`}
        >
          <span className="sr-only">{srLabel}</span>
          <span
            aria-hidden="true"
            className={`pointer-events-none inline-block size-5 rounded-full bg-[var(--bg-elevated)] shadow-xs transition-transform ${
              checked ? 'translate-x-6' : 'translate-x-1'
            }`}
          />
        </button>
      </div>
    </div>
  )
}
