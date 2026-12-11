import type { CSSProperties } from 'react'
import { type AppLocale } from '@/i18n'
import {
  BUILTIN_CONDITION_LABELS,
  getBuiltinConditionLabel,
  type BuiltinConditionId,
  formatPlayerStatusTags,
  type PlayerLiveStatus,
} from '@/lib/playerStatusSync'
import {
  BUILTIN_STATUS_COLORS,
  type StatusColorSpec,
} from '@/lib/statusColors'

export interface StatusPillItem {
  key: string
  label: string
  color: StatusColorSpec
  pillStyle: CSSProperties
  activeButtonStyle: CSSProperties
}

export function statusColorToPillStyle(color: StatusColorSpec): CSSProperties {
  return {
    color: color.text,
    backgroundColor: color.bg,
    borderColor: color.border,
  }
}

export function statusColorToActiveButtonStyle(
  color: StatusColorSpec,
): CSSProperties {
  return {
    color: color.activeText,
    backgroundColor: color.activeBg,
    borderColor: color.activeBorder,
    fontWeight: 500,
  }
}

export function getBuiltinConditionToggles(
  locale?: AppLocale,
): ReadonlyArray<{
  id: BuiltinConditionId
  label: string
  color: StatusColorSpec
  activeStyle: CSSProperties
}> {
  return [
    {
      id: 'poisoned',
      label: getBuiltinConditionLabel('poisoned', locale),
      color: BUILTIN_STATUS_COLORS.poisoned,
      activeStyle: statusColorToActiveButtonStyle(
        BUILTIN_STATUS_COLORS.poisoned,
      ),
    },
    {
      id: 'drunk',
      label: getBuiltinConditionLabel('drunk', locale),
      color: BUILTIN_STATUS_COLORS.drunk,
      activeStyle: statusColorToActiveButtonStyle(BUILTIN_STATUS_COLORS.drunk),
    },
    {
      id: 'mad',
      label: getBuiltinConditionLabel('mad', locale),
      color: BUILTIN_STATUS_COLORS.mad,
      activeStyle: statusColorToActiveButtonStyle(BUILTIN_STATUS_COLORS.mad),
    },
  ]
}

export const BUILTIN_CONDITION_TOGGLES: ReadonlyArray<{
  id: BuiltinConditionId
  label: string
  color: StatusColorSpec
  activeStyle: CSSProperties
}> = [
  {
    id: 'poisoned',
    label: BUILTIN_CONDITION_LABELS.poisoned,
    color: BUILTIN_STATUS_COLORS.poisoned,
    activeStyle: statusColorToActiveButtonStyle(BUILTIN_STATUS_COLORS.poisoned),
  },
  {
    id: 'drunk',
    label: BUILTIN_CONDITION_LABELS.drunk,
    color: BUILTIN_STATUS_COLORS.drunk,
    activeStyle: statusColorToActiveButtonStyle(BUILTIN_STATUS_COLORS.drunk),
  },
  {
    id: 'mad',
    label: BUILTIN_CONDITION_LABELS.mad,
    color: BUILTIN_STATUS_COLORS.mad,
    activeStyle: statusColorToActiveButtonStyle(BUILTIN_STATUS_COLORS.mad),
  },
]

/** Flatten a player's live conditions and custom statuses into consistently colored pill items. */
export function buildStatusPillItems(
  status?: PlayerLiveStatus,
  customStatusColors?: ReadonlyMap<string, StatusColorSpec>,
  locale?: AppLocale,
): StatusPillItem[] {
  return formatPlayerStatusTags(status, customStatusColors, locale).map(
    (tag) => ({
      key: tag.key,
      label: tag.label,
      color: tag.color,
      pillStyle: statusColorToPillStyle(tag.color),
      activeButtonStyle: statusColorToActiveButtonStyle(tag.color),
    }),
  )
}
