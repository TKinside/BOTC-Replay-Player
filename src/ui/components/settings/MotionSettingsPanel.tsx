import { LayoutGroup, motion } from 'motion/react'
import type { AppSettings } from '../../lib/appSettings'
import {
  MOTION_LEVEL_LABEL,
  MOTION_LEVELS,
  MOTION_SPRINGS,
  motionSpring,
  type MotionLevel,
} from '../../lib/motionPrefs'
import { requestOpeningPlayback } from '../../lib/openingIntro'
import {
  SettingSwitchRow,
  SettingsSectionFrame,
} from './SettingsPrimitives'

export function MotionSettingsPanel({
  settings,
  effectiveMotionLevel,
  prefersReducedMotion,
  onUpdate,
}: {
  settings: AppSettings
  effectiveMotionLevel: MotionLevel
  prefersReducedMotion: boolean
  onUpdate: (patch: Partial<AppSettings>) => void
}) {
  const motionOn = effectiveMotionLevel !== 'off'

  return (
    <SettingsSectionFrame
      testId="settings-motion-section"
      headingId="settings-motion-heading"
      title="界面动效"
      description="仅叙事关闭背景氛围"
    >
      <LayoutGroup id="settings-motion-level">
        <div
          role="radiogroup"
          aria-label="界面动效强度"
          className="mt-4 inline-flex rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/50 p-0.5"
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
                onClick={() => onUpdate({ motionLevel: level })}
                className={`relative min-h-9 rounded-[2px] px-4 py-1.5 text-sm transition-colors touch-manipulation ${
                  active
                    ? 'font-medium text-[var(--accent)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                {active ? (
                  <motion.span
                    layoutId="settings-motion-level-pill"
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)] bg-[var(--bg-elevated)] shadow-xs"
                    transition={motionSpring(motionOn, MOTION_SPRINGS.smooth)}
                  />
                ) : null}
                <span className="relative z-10">{MOTION_LEVEL_LABEL[level]}</span>
              </button>
            )
          })}
        </div>
      </LayoutGroup>

      {prefersReducedMotion && (
        <p
          data-testid="setting-motion-os-reduced"
          className="mt-2 text-xs text-[var(--accent-soft)]"
        >
          检测到系统已开启「减少动态效果」，当前所有动画均已强制关闭。
        </p>
      )}

      <div className="mt-4 divide-y divide-[var(--line)]/70 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/45">
        <SettingSwitchRow
          id="setting-opening-animation"
          title="播放开场动画"
          description="每次打开页面播放一次"
          checked={settings.openingAnimationEnabled}
          srLabel="切换播放开场动画"
          onToggle={() =>
            onUpdate({
              openingAnimationEnabled: !settings.openingAnimationEnabled,
            })
          }
        />
        <div className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center">
          <p className="min-w-0 text-sm font-medium text-[var(--ink)]">
            预览开场动画
          </p>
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
    </SettingsSectionFrame>
  )
}
