import {
  BUILTIN_CONDITION_LABELS,
  type BuiltinConditionId,
  customStatusKey,
  type PlayerLiveStatus,
} from '@/lib/playerStatusSync'

export interface StatusPillItem {
  key: string
  label: string
  pillClassName: string
  activeButtonClassName: string
}

const CONDITION_CLASS_MAP: Record<
  BuiltinConditionId,
  { pill: string; activeBtn: string }
> = {
  poisoned: {
    pill: 'border-[#166534]/35 bg-[#166534]/12 text-[#165b33]',
    activeBtn: 'border-[#166534]/55 bg-[#166534]/15 text-[#14532d] font-medium',
  },
  drunk: {
    pill: 'border-[#b45309]/35 bg-[#d97706]/14 text-[#92400e]',
    activeBtn: 'border-[#b45309]/55 bg-[#d97706]/18 text-[#78350f] font-medium',
  },
  mad: {
    pill: 'border-[#6d28d9]/35 bg-[#7c3aed]/12 text-[#5b21b6]',
    activeBtn: 'border-[#6d28d9]/55 bg-[#7c3aed]/16 text-[#4c1d95] font-medium',
  },
}

const CUSTOM_PILL_CLASS =
  'border-[var(--crystal)]/35 bg-[var(--crystal)]/12 text-[var(--crystal-soft)]'

export const BUILTIN_CONDITION_TOGGLES: ReadonlyArray<{
  id: BuiltinConditionId
  label: string
  activeClassName: string
}> = [
  {
    id: 'poisoned',
    label: BUILTIN_CONDITION_LABELS.poisoned,
    activeClassName: CONDITION_CLASS_MAP.poisoned.activeBtn,
  },
  {
    id: 'drunk',
    label: BUILTIN_CONDITION_LABELS.drunk,
    activeClassName: CONDITION_CLASS_MAP.drunk.activeBtn,
  },
  {
    id: 'mad',
    label: BUILTIN_CONDITION_LABELS.mad,
    activeClassName: CONDITION_CLASS_MAP.mad.activeBtn,
  },
]

/** Flatten a player's live conditions and custom statuses into consistently styled pill items. */
export function buildStatusPillItems(status?: PlayerLiveStatus): StatusPillItem[] {
  if (!status) return []
  const items: StatusPillItem[] = []
  for (const cond of status.conditions) {
    items.push({
      key: cond,
      label: BUILTIN_CONDITION_LABELS[cond],
      pillClassName: CONDITION_CLASS_MAP[cond].pill,
      activeButtonClassName: CONDITION_CLASS_MAP[cond].activeBtn,
    })
  }
  for (const label of status.customStatuses) {
    items.push({
      key: customStatusKey(label),
      label,
      pillClassName: CUSTOM_PILL_CLASS,
      activeButtonClassName: CUSTOM_PILL_CLASS,
    })
  }
  return items
}
