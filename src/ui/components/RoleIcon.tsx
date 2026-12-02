import { useMemo, useState, type CSSProperties } from 'react'
import type { FactionId, RoleDef } from '@/domain'
import { compositeIconResolver } from '@/adapters/icons'

/** Parchment circular disc behind every standard role token (public/icons/). */
const ROLE_DISC_BG = `${import.meta.env.BASE_URL}icons/role-disc-bg.webp?v=edged`

/** Midnight twilight-plum circular medallion disc for cognitive-override corner badges. */
const OVERRIDE_DISC_BG = `${import.meta.env.BASE_URL}icons/override-disc-bg.webp?v=v1`

export type RoleDiscVariant = 'parchment' | 'override'

interface RoleIconProps {
  role?: Pick<RoleDef, 'id' | 'name' | 'faction' | 'imageUrl'> | null
  roleId?: string
  faction?: FactionId
  /** Optional cognitive-override actual role rendered as a bottom-right corner badge on a twilight-plum medallion. */
  badgeRole?: Pick<RoleDef, 'id' | 'name' | 'faction' | 'imageUrl'> | null
  /** Disc background style: standard parchment or dark twilight-plum cognitive-override medallion. */
  discVariant?: RoleDiscVariant
  size?: number
  className?: string
  /** Seat number overlay when no art loaded. */
  seatLabel?: string | number
}

/**
 * Role art on the gothic circular disc:
 * Script JSON `image` / local pack → placeholder label on the same disc.
 * When `badgeRole` is provided, renders a distinct dark twilight-plum corner medallion
 * in the bottom-right corner (e.g. Drunk/Lunatic/Marionette actual role).
 * Selection borders belong on the parent (seat/chip), never recolor this disc.
 */
export function RoleIcon(props: RoleIconProps) {
  const { badgeRole, size = 36, className = '' } = props
  const id = props.role?.id ?? props.roleId ?? ''
  const team = props.role?.faction ?? props.faction ?? 'unknown'
  const candidates = useMemo(
    () => compositeIconResolver.candidates(id, props.role?.imageUrl),
    [id, props.role?.imageUrl],
  )

  const mainDisc = (
    <RoleDiscInner
      key={`${props.discVariant ?? 'parchment'}|${candidates.join('|') || `ph-${id}-${team}`}`}
      role={props.role}
      size={size}
      className={badgeRole ? '' : className}
      seatLabel={props.seatLabel}
      candidates={candidates}
      id={id}
      discVariant={props.discVariant ?? 'parchment'}
    />
  )

  if (!badgeRole) return mainDisc

  const badgeSize = Math.max(18, Math.round(size * 0.55))
  const offsetRight = -Math.round(size * 0.11)
  const offsetBottom = -Math.round(size * 0.09)

  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center ${className}`}
      style={{ width: size, height: size }}
      data-cognitive-override={badgeRole.id}
    >
      {mainDisc}
      <CognitiveOverrideBadge
        role={badgeRole}
        size={badgeSize}
        style={{ right: offsetRight, bottom: offsetBottom }}
      />
    </span>
  )
}

function CognitiveOverrideBadge({
  role,
  size,
  style,
}: {
  role: Pick<RoleDef, 'id' | 'name' | 'faction' | 'imageUrl'>
  size: number
  style: CSSProperties
}) {
  const candidates = useMemo(
    () => compositeIconResolver.candidates(role.id, role.imageUrl),
    [role.id, role.imageUrl],
  )

  return (
    <span
      aria-label={`认知覆盖：${role.name}`}
      title={`认知覆盖：${role.name}`}
      className="pointer-events-none absolute z-10 inline-flex items-center justify-center rounded-full ring-1 ring-[#160b24]/90 shadow-[0_2px_6px_rgba(0,0,0,0.65)]"
      style={{ ...style, width: size, height: size }}
    >
      <RoleDiscInner
        key={`override|${candidates.join('|') || `ph-${role.id}`}`}
        role={role}
        size={size}
        candidates={candidates}
        id={role.id}
        discVariant="override"
      />
    </span>
  )
}

function discStyle(size: number, variant: RoleDiscVariant): CSSProperties {
  return {
    width: size,
    height: size,
    backgroundImage: `url(${variant === 'override' ? OVERRIDE_DISC_BG : ROLE_DISC_BG})`,
    backgroundSize: '100% 100%',
    backgroundPosition: 'center',
    backgroundRepeat: 'no-repeat',
  }
}

function RoleDiscInner({
  role,
  size = 36,
  className = '',
  seatLabel,
  candidates,
  id,
  discVariant,
}: {
  role?: Pick<RoleDef, 'id' | 'name' | 'faction' | 'imageUrl'> | null
  size?: number
  className?: string
  seatLabel?: string | number
  candidates: string[]
  id: string
  discVariant: RoleDiscVariant
}) {
  const [srcIndex, setSrcIndex] = useState(0)
  const failed = candidates.length === 0 || srcIndex >= candidates.length
  const src = failed ? undefined : candidates[srcIndex]
  const isOverride = discVariant === 'override'

  if (src) {
    return (
      <span
        className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full ${className}`}
        style={discStyle(size, discVariant)}
      >
        <span
          className={`flex items-center justify-center overflow-hidden rounded-full ${
            isOverride ? 'size-[88%]' : 'size-[92%]'
          }`}
        >
          <img
            src={src}
            alt={role?.name ?? id}
            width={size}
            height={size}
            className={`size-full object-contain ${
              isOverride ? 'scale-[1.12] drop-shadow-[0_1px_2px_rgba(0,0,0,0.55)]' : 'scale-[1.18]'
            }`}
            referrerPolicy="no-referrer"
            onError={() => setSrcIndex((i) => i + 1)}
          />
        </span>
      </span>
    )
  }

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold ${
        isOverride ? 'text-[9px] text-[#efe4fb]' : 'text-[10px] text-[#3a2f28]'
      } ${className}`}
      style={discStyle(size, discVariant)}
      aria-label={role?.name ?? (id || '未指派')}
    >
      {seatLabel ?? role?.name?.slice(0, 1) ?? '?'}
    </span>
  )
}
