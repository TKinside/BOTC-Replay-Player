import { useState } from 'react'
import { extractAvatarMonogram } from '@/lib/socialContent'

export type UserAvatarSize = 'xs' | 'sm' | 'md' | 'lg'

const SIZE_CLASSES: Record<UserAvatarSize, string> = {
  xs: 'size-6 text-[10px]',
  sm: 'size-8 text-xs',
  md: 'size-10 text-sm',
  lg: 'size-14 text-lg',
}

export interface UserAvatarProps {
  avatarUrl?: string | null
  displayName?: string | null
  handle?: string | null
  size?: UserAvatarSize
  className?: string
}

/**
 * Storyteller portrait avatar styled with sharp 2px copperplate corners.
 * Falls back gracefully to a parchment monogram crest when no image is set or loading fails.
 */
export function UserAvatar({
  avatarUrl,
  displayName,
  handle,
  size = 'md',
  className = '',
}: UserAvatarProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const cleanUrl = avatarUrl?.trim() || null
  const showImage = Boolean(cleanUrl && failedUrl !== cleanUrl)
  const monogram = extractAvatarMonogram(displayName, handle)
  const sizeCls = SIZE_CLASSES[size]
  const label = (displayName ?? '').trim() || (handle ? `@${handle}` : '?')

  return (
    <span
      data-testid="user-avatar"
      aria-label={label}
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[2px] border border-[var(--line-ornament)] bg-[var(--bg-deep)] select-none ${sizeCls} ${className}`.trim()}
    >
      {showImage ? (
        <img
          src={cleanUrl!}
          alt={label}
          referrerPolicy="strict-origin-when-cross-origin"
          onError={() => setFailedUrl(cleanUrl)}
          className="size-full object-cover"
        />
      ) : (
        <span
          aria-hidden="true"
          className="font-semibold tracking-wider text-[var(--ink)]"
          style={{ fontFamily: 'var(--font-serif)' }}
        >
          {monogram}
        </span>
      )}
    </span>
  )
}
