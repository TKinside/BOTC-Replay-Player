import type { GroupBadgeTone, UserGroupBadge as UserGroupBadgeData } from '@/lib/accountContent'

const TONE_CLASS_MAP: Record<GroupBadgeTone, string> = {
  crystal: 'border-[var(--crystal)]/35 bg-[#E8EEF2] text-[var(--crystal)]',
  brass: 'border-[var(--brass)]/45 bg-[#F5EDD8] text-[#7A5C22]',
  crimson: 'border-[var(--accent)]/35 bg-[#F4E6E3] text-[var(--accent)]',
  sage: 'border-[#2F5E4E]/35 bg-[#E7F0EC] text-[#2F5E4E]',
  neutral: 'border-[var(--line-ornament)] bg-[var(--bg-panel)] text-[var(--ink-muted)]',
}

/** Restraint 1px copperplate pill displaying a storyteller's configured user-group badge. */
export function UserGroupBadge({
  badge,
  className = '',
}: {
  badge?: UserGroupBadgeData | null
  className?: string
}) {
  if (!badge || !badge.label.trim()) return null
  const toneCls = TONE_CLASS_MAP[badge.tone] ?? TONE_CLASS_MAP.neutral
  return (
    <span
      data-testid="user-group-badge"
      data-tone={badge.tone}
      className={`inline-flex shrink-0 items-center rounded-[2px] border px-1.5 py-0.5 text-[10px] leading-tight font-medium whitespace-nowrap ${toneCls} ${className}`.trim()}
    >
      {badge.label}
    </span>
  )
}
