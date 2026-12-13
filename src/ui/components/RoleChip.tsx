import type { RoleDef } from '@/domain'
import { localizeRoleDef } from '@/lib/roleLocalization'
import { useLocale } from '../hooks/useLocale'
import { FACTION_COLOR } from '../lib/factionColor'
import { RoleIcon } from './RoleIcon'

/**
 * Role picker chip: deep mineral faction color on the **label text only**.
 * Icon disc stays warm parchment (via RoleIcon) — no faction wash behind the image.
 */
export function RoleChip({ role }: { role: RoleDef }) {
  const { locale } = useLocale()
  const localizedRole = localizeRoleDef(role, locale)
  const color = FACTION_COLOR[localizedRole.faction]
  return (
    <span className="inline-flex items-center gap-1.5 rounded border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-1 text-xs transition-colors hover:border-[var(--brass)]">
      <RoleIcon role={localizedRole} size={18} />
      <span className="font-medium" style={{ color }}>
        {localizedRole.name}
      </span>
    </span>
  )
}
