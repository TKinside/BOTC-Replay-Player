import { Link } from 'react-router-dom'
import { useAppSettings } from '../hooks/useAppSettings'
import {
  ClocktowerArcWatermark,
  StarDiamondDivider,
  TarotCornerBrackets,
} from '../components/GrimoireOrnaments'

const PLACEHOLDER_SECTIONS = [
  {
    id: 'seating-defaults',
    title: '圆桌与阶段偏好',
    description:
      '后续可配置默认座次人数、阶段命名格式以及快速建局偏好。',
  },
  {
    id: 'export-display',
    title: '日志预览与导出样式',
    description:
      '后续可配置长图导出尺寸、水印显示以及日志文案展示风格。',
  },
  {
    id: 'data-backup',
    title: '本地数据与备份管理',
    description:
      '后续可支持一键导入/导出全量本地对局备份与存储空间清理。',
  },
] as const

/** Top-level application settings page (`/settings`). */
export function SettingsPage() {
  const { settings, updateSettings, resetSettings } = useAppSettings()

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
            <div className="flex flex-col justify-between gap-4 p-4 sm:flex-row sm:items-center">
              <div className="min-w-0">
                <label
                  htmlFor="setting-auto-commit-record"
                  className="block text-sm font-medium text-[var(--ink)]"
                >
                  关闭「添加记录」时自动写入记录
                </label>
                <p
                  id="setting-auto-commit-record-desc"
                  className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]"
                >
                  开启后，在「添加记录」窗口中填写或选好内容后（例如玩家 A 选择玩家 B），即使未点击「写入记录」而直接点击右上角「关闭」或窗口外部，也会自动将当前记录写入日志，防止误触退出导致记录丢失。
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-2.5 self-end sm:self-center">
                <span className="text-xs font-medium text-[var(--ink-muted)]">
                  {settings.autoCommitRecordOnClose ? '已开启' : '已关闭'}
                </span>
                <button
                  id="setting-auto-commit-record"
                  type="button"
                  role="switch"
                  aria-checked={settings.autoCommitRecordOnClose}
                  aria-describedby="setting-auto-commit-record-desc"
                  onClick={() =>
                    updateSettings({
                      autoCommitRecordOnClose: !settings.autoCommitRecordOnClose,
                    })
                  }
                  className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                    settings.autoCommitRecordOnClose
                      ? 'border-[var(--accent)] bg-[var(--accent)]'
                      : 'border-[var(--line)] bg-[var(--bg-panel)]'
                  }`}
                >
                  <span className="sr-only">
                    切换关闭添加记录时自动写入记录
                  </span>
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none inline-block size-5 rounded-full bg-[var(--bg-elevated)] shadow-xs transition-transform ${
                      settings.autoCommitRecordOnClose
                        ? 'translate-x-6'
                        : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="settings-placeholder-heading"
        className="grimoire-card relative p-5 sm:p-6"
      >
        <TarotCornerBrackets />
        <div className="relative z-10">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h3 id="settings-placeholder-heading" className="heading-section">
                更多设置
              </h3>
              <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                以下分组暂作占位，后续可根据实际复盘需要继续扩展
              </p>
            </div>
            <span className="font-manuscript text-[11px] tracking-[0.08em] text-[var(--brass)]">
              预留扩展区
            </span>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            {PLACEHOLDER_SECTIONS.map((item) => (
              <div
                key={item.id}
                className="flex flex-col justify-between rounded-lg border border-dashed border-[var(--line)] bg-[var(--bg-deep)]/35 p-4"
              >
                <div>
                  <h4 className="heading-card text-sm">{item.title}</h4>
                  <p className="mt-1.5 text-xs leading-relaxed text-[var(--ink-muted)]">
                    {item.description}
                  </p>
                </div>
                <p className="mt-3 text-[11px] text-[var(--ink-muted)]/80">
                  敬请期待
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  )
}
