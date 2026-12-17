import { useMemo } from 'react'
import type { SavedCustomScript } from '@/domain'
import type { AppLocale } from '@/i18n'
import { localizeRoleDef } from '@/lib/roleLocalization'
import {
  compareScriptSnapshots,
  normalizeScriptVersion,
  type ScriptRoleDiffField,
} from '@/lib/scriptVersioning'
import { useLocale } from '../hooks/useLocale'
import { FACTION_COLOR } from '../lib/factionColor'
import { RoleIcon } from './RoleIcon'

function formatFieldTag(field: ScriptRoleDiffField, isEn: boolean): string {
  switch (field) {
    case 'name':
      return isEn ? 'Name' : '名称'
    case 'faction':
      return isEn ? 'Team' : '阵营'
    case 'ability':
      return isEn ? 'Ability' : '技能'
    case 'nightOrder':
      return isEn ? 'Night' : '夜序'
  }
}

export interface ScriptVersionDiffPanelProps {
  baseScript: SavedCustomScript
  targetScript: SavedCustomScript
  locale: AppLocale
  testId?: string
}

/**
 * Compact 1px copperplate diff view comparing `targetScript` against `baseScript`
 * (showing added, removed, and field-changed roles while keeping RoleIcon discs untouched).
 */
export function ScriptVersionDiffPanel({
  baseScript,
  targetScript,
  locale,
  testId,
}: ScriptVersionDiffPanelProps) {
  const { t } = useLocale()
  const isEn = locale === 'en'
  const baseVer =
    normalizeScriptVersion(baseScript.version ?? baseScript.snapshot.version) ??
    t('editor:scriptLibrary.baseVersionLabel')

  const diff = useMemo(
    () => compareScriptSnapshots(baseScript.snapshot, targetScript.snapshot),
    [baseScript.snapshot, targetScript.snapshot],
  )

  return (
    <div
      data-testid={testId}
      className="mt-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/85 p-2.5 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)]/65 pb-1.5 text-[11px]">
        <span className="font-medium text-[var(--ink)]">
          {t('editor:scriptLibrary.diffComparedTo', { base: baseVer })}
        </span>
        {diff.hasChanges ? (
          <span className="tabular-nums text-[var(--ink-muted)]">
            <span className="text-[#2F5B35]">+{diff.added.length}</span>
            {' · '}
            <span className="text-[var(--danger)]">-{diff.removed.length}</span>
            {' · '}
            <span className="text-[#7A5B22]">~{diff.modified.length}</span>
          </span>
        ) : (
          <span className="text-[var(--ink-muted)]">
            {t('editor:scriptLibrary.diffNoChanges')}
          </span>
        )}
      </div>

      {diff.hasChanges ? (
        <div className="mt-2 space-y-1.5">
          {diff.added.map((role) => {
            const loc = localizeRoleDef(role, locale)
            return (
              <div
                key={`add-${role.id}`}
                className="flex items-center gap-2 text-[11px]"
              >
                <span className="w-4 shrink-0 text-center font-semibold text-[#2F5B35]">
                  +
                </span>
                <RoleIcon role={loc} size={18} />
                <span
                  className="font-medium"
                  style={{ color: FACTION_COLOR[loc.faction] }}
                >
                  {loc.name}
                </span>
              </div>
            )
          })}
          {diff.removed.map((role) => {
            const loc = localizeRoleDef(role, locale)
            return (
              <div
                key={`rem-${role.id}`}
                className="flex items-center gap-2 text-[11px] opacity-80"
              >
                <span className="w-4 shrink-0 text-center font-semibold text-[var(--danger)]">
                  -
                </span>
                <RoleIcon role={loc} size={18} />
                <span
                  className="line-through"
                  style={{ color: FACTION_COLOR[loc.faction] }}
                >
                  {loc.name}
                </span>
              </div>
            )
          })}
          {diff.modified.map((item) => {
            const loc = localizeRoleDef(item.after, locale)
            const tags = item.changedFields
              .map((f) => formatFieldTag(f, isEn))
              .join(isEn ? ', ' : '、')
            return (
              <div
                key={`mod-${item.after.id}`}
                className="flex flex-wrap items-center gap-2 text-[11px]"
              >
                <span className="w-4 shrink-0 text-center font-semibold text-[#7A5B22]">
                  ~
                </span>
                <RoleIcon role={loc} size={18} />
                <span
                  className="font-medium"
                  style={{ color: FACTION_COLOR[loc.faction] }}
                >
                  {loc.name}
                </span>
                <span className="rounded-[2px] border border-[var(--brass)]/45 bg-[var(--bg-elevated)] px-1.5 py-0.2 text-[10px] text-[#7A5B22]">
                  {tags}
                </span>
              </div>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}
