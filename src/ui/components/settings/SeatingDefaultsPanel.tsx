import {
  describePlayerNameFormat,
  MAX_PLAYER_NAME_AFFIX_LENGTH,
  MAX_QUICK_ADD_BATCH,
  previewPlayerNames,
  type PlayerNameTemplate,
} from '@/lib/quickAddPlayers'
import {
  getPlayerNameFormatConfig,
  SEAT_COUNT_PRESETS,
  type AppSettings,
  type InitialPhaseMode,
} from '../../lib/appSettings'
import { SettingsSectionFrame } from './SettingsPrimitives'

const INITIAL_PHASE_OPTIONS: ReadonlyArray<{
  value: InitialPhaseMode
  label: string
  description: string
}> = [
  {
    value: 'setup-only',
    label: '仅准备阶段（默认）',
    description:
      '与当前习惯一致，进局后先留「准备阶段」，需要时再点下一阶段进入第 1 夜。',
  },
  {
    value: 'setup-and-night1',
    label: '准备阶段 + 第 1 夜',
    description:
      '建局后自动带出第 1 夜并默认定位到第 1 夜录单，空白准备阶段导出长图时自动忽略。',
  },
  {
    value: 'night1-only',
    label: '直接第 1 夜',
    description:
      '跳过准备阶段，建局后直接从「第 1 夜」开始记录（需从首夜前记录时慎用）。',
  },
]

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

function DefaultSeatCountBlock({
  defaultSeatCount,
  onChange,
}: {
  defaultSeatCount: number
  onChange: (count: number) => void
}) {
  return (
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
              value={defaultSeatCount}
              onChange={(e) => {
                const n = Number.parseInt(e.target.value, 10)
                onChange(
                  Number.isFinite(n)
                    ? Math.min(MAX_QUICK_ADD_BATCH, Math.max(0, n))
                    : 0,
                )
              }}
              className="min-h-9 w-16 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-1 text-center text-sm text-[var(--ink)] tabular-nums focus:border-[var(--brass)] focus:outline-none"
            />
          </label>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {SEAT_COUNT_PRESETS.map((preset) => {
          const selected = defaultSeatCount === preset
          return (
            <button
              key={preset}
              type="button"
              data-testid={`setting-seat-preset-${preset}`}
              onClick={() => onChange(preset)}
              className={`min-h-8 rounded-[2px] border px-3 py-1 text-xs font-medium tabular-nums transition-colors ${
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
  )
}

function DefaultPlayerNamingBlock({
  settings,
  onUpdate,
}: {
  settings: AppSettings
  onUpdate: (patch: Partial<AppSettings>) => void
}) {
  const format = getPlayerNameFormatConfig(settings)

  return (
    <div className="p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h4 className="text-sm font-medium text-[var(--ink)]">默认玩家命名格式</h4>
          <p className="mt-0.5 text-xs leading-relaxed text-[var(--ink-muted)]">
            作用于新建对局预填座位与圆桌右侧「一键快添（默认 {describePlayerNameFormat(format)}）」。
          </p>
        </div>
        <span
          data-testid="setting-name-preview"
          className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1 text-xs text-[var(--crystal)]"
        >
          预览：{previewPlayerNames(format, 3).join('、')}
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
                onUpdate({ defaultPlayerNameTemplate: opt.value })
              }
              className={`rounded-[2px] border px-3 py-2 text-left transition-colors ${
                selected
                  ? 'border-[var(--accent)] bg-[var(--bg-elevated)] shadow-xs'
                  : 'border-[var(--line)] bg-[var(--bg-panel)]/70 hover:bg-[var(--bg-elevated)]/60'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-xs font-semibold text-[var(--ink)]">
                  {opt.label}
                </span>
                {selected ? (
                  <span className="size-1.5 rotate-45 bg-[var(--accent)]" />
                ) : null}
              </div>
              <p className="mt-1 text-[11px] text-[var(--ink-muted)]">{opt.sample}</p>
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
                onUpdate({
                  defaultPlayerNamePrefix: e.target.value.slice(
                    0,
                    MAX_PLAYER_NAME_AFFIX_LENGTH,
                  ),
                })
              }
              className="mt-1 min-h-9 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-sm text-[var(--ink)] focus:border-[var(--brass)] focus:outline-none"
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
                onUpdate({
                  defaultPlayerNameSuffix: e.target.value.slice(
                    0,
                    MAX_PLAYER_NAME_AFFIX_LENGTH,
                  ),
                })
              }
              className="mt-1 min-h-9 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-sm text-[var(--ink)] focus:border-[var(--brass)] focus:outline-none"
            />
          </label>
        </div>
      )}
    </div>
  )
}

function InitialPhaseBlock({
  initialPhaseMode,
  onChange,
}: {
  initialPhaseMode: InitialPhaseMode
  onChange: (mode: InitialPhaseMode) => void
}) {
  return (
    <div className="p-4">
      <div>
        <h4 className="text-sm font-medium text-[var(--ink)]">新局起始阶段</h4>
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
          const selected = initialPhaseMode === opt.value
          return (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={selected}
              data-testid={`setting-initial-phase-${opt.value}`}
              onClick={() => onChange(opt.value)}
              className={`rounded-[2px] border px-3.5 py-2.5 text-left transition-colors ${
                selected
                  ? 'border-[var(--accent)] bg-[var(--bg-elevated)] shadow-xs'
                  : 'border-[var(--line)] bg-[var(--bg-panel)]/70 hover:bg-[var(--bg-elevated)]/60'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-[var(--ink)]">
                  {opt.label}
                </span>
                {selected ? (
                  <span className="size-1.5 rotate-45 bg-[var(--accent)]" />
                ) : null}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]">
                {opt.description}
              </p>
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function SeatingDefaultsPanel({
  settings,
  onUpdate,
}: {
  settings: AppSettings
  onUpdate: (patch: Partial<AppSettings>) => void
}) {
  return (
    <SettingsSectionFrame
      id="seating-defaults"
      testId="settings-seating-section"
      headingId="settings-seating-heading"
      title="圆桌与阶段偏好"
      description="设置新建对局时的默认座次人数、玩家命名格式与起始阶段；同时作用于圆桌「一键快添」。"
    >
      <div className="mt-4 divide-y divide-[var(--line)]/70 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/45">
        <DefaultSeatCountBlock
          defaultSeatCount={settings.defaultSeatCount}
          onChange={(defaultSeatCount) => onUpdate({ defaultSeatCount })}
        />
        <DefaultPlayerNamingBlock settings={settings} onUpdate={onUpdate} />
        <InitialPhaseBlock
          initialPhaseMode={settings.initialPhaseMode}
          onChange={(initialPhaseMode) => onUpdate({ initialPhaseMode })}
        />
      </div>
    </SettingsSectionFrame>
  )
}
