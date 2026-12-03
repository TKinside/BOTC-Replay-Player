import type { RoleDef } from '@/domain'
import { FACTION_COLOR } from '../lib/factionColor'
import { RoleIcon } from './RoleIcon'

/**
 * Role picker chip: deep mineral faction color on the **label text only**.
 * Icon disc stays warm parchment (via RoleIcon) — no faction wash behind the image.
 */
export function RoleChip({ role }: { role: RoleDef }) {
  const color = FACTION_COLOR[role.faction]
  return (
    <span className="inline-flex items-center gap-1.5 rounded border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-1 text-xs transition-colors hover:border-[var(--brass)]">
      <RoleIcon role={role} size={18} />
      <span className="font-medium" style={{ color }}>
        {role.name}
      </span>
    </span>
  )
}
