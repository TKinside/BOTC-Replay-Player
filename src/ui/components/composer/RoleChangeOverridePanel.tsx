import type { Dispatch } from 'react'
import type { RoleDef } from '@/domain'
import { localizeRoleName } from '@/lib/roleLocalization'
import { useLocale } from '../../hooks/useLocale'
import {
  getAlignmentChangeOptions,
  type AlignmentChangeOptionId,
} from '../../lib/playerRecordActions'
import type { RecordComposerAction } from '../../lib/recordComposerMachine'
import { RoleIcon } from '../RoleIcon'

export interface RoleChangeOverridePanelProps {
  enabled: boolean
  overrideRole: RoleDef | undefined
  perceivedRole: RoleDef | undefined
  targetCurrentPerceivedRole?: RoleDef | undefined
  cognitiveOverrideRoles: readonly RoleDef[]
  dispatch: Dispatch<RecordComposerAction>
  showAlignmentBar?: boolean
  alignmentId?: AlignmentChangeOptionId | null
  customAlignment?: string
}

function AlignmentSelectorBar({
  alignmentId,
  customAlignment,
  dispatch,
}: {
  alignmentId: AlignmentChangeOptionId | null
  customAlignment: string
  dispatch: Dispatch<RecordComposerAction>
}) {
  const { locale, t } = useLocale('composer')
  const options = getAlignmentChangeOptions(locale)
  return (
    <div className="mt-2.5 border-t border-[var(--line)] pt-2">
      <p className="mb-1.5 text-[11px] text-[var(--ink-muted)]">
        {t('playerSteps.chooseRoleAlignmentLabel')}
      </p>
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          aria-pressed={!alignmentId}
          data-testid="choose-role-align-keep"
          onClick={() =>
            dispatch({ type: 'SET_CHOOSE_ROLE_ALIGNMENT', alignmentId: null })
          }
          className={`min-h-8 rounded-[2px] border px-2 py-1 text-[11px] touch-manipulation transition-colors ${
            !alignmentId
              ? 'border-[var(--brass)] bg-[var(--bg-elevated)] font-medium text-[var(--ink)]'
              : 'border-[var(--line)] bg-[var(--bg-deep)] text-[var(--ink-muted)] hover:border-[var(--brass)]/60'
          }`}
        >
          {t('playerSteps.keepCurrentAlignment')}
        </button>
        {options.map((opt) => {
          const active = alignmentId === opt.id
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={active}
              data-testid={`choose-role-align-${opt.id}`}
              onClick={() =>
                dispatch({
                  type: 'SET_CHOOSE_ROLE_ALIGNMENT',
                  alignmentId: opt.id,
                })
              }
              className={`min-h-8 rounded-[2px] border px-2 py-1 text-[11px] touch-manipulation transition-colors ${
                active
                  ? 'border-[var(--accent)] bg-[var(--bg-elevated)] font-medium text-[var(--ink)]'
                  : 'border-[var(--line)] bg-[var(--bg-deep)] text-[var(--ink-muted)] hover:border-[var(--accent)]/60'
              }`}
            >
              {opt.label}
            </button>
          )
        })}
      </div>
      {alignmentId === 'custom' && (
        <input
          type="text"
          maxLength={24}
          value={customAlignment}
          data-testid="choose-role-align-custom-input"
          onChange={(e) =>
            dispatch({
              type: 'SET_CHOOSE_ROLE_CUSTOM_ALIGNMENT',
              value: e.target.value,
            })
          }
          placeholder={t('playerSteps.customAlignmentPlaceholder')}
          className="mt-2 min-h-9 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
        />
      )}
    </div>
  )
}

/**
 * Shared cognitive-override + optional alignment selector panel used in both
 * player/storyteller `role-change-role` and `choose-player-role-role` steps.
 */
export function RoleChangeOverridePanel({
  enabled,
  overrideRole,
  perceivedRole,
  targetCurrentPerceivedRole,
  cognitiveOverrideRoles,
  dispatch,
  showAlignmentBar = false,
  alignmentId = null,
  customAlignment = '',
}: RoleChangeOverridePanelProps) {
  const { locale, t } = useLocale('composer')
  const canKeepPerceived =
    Boolean(overrideRole) &&
    Boolean(targetCurrentPerceivedRole) &&
    targetCurrentPerceivedRole!.id !== overrideRole!.id

  return (
    <div
      data-testid="role-change-override-panel"
      className="mb-3 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-3 py-2"
    >
      <label className="flex cursor-pointer items-center gap-2 select-none">
        <input
          type="checkbox"
          data-testid="role-change-override-checkbox"
          checked={enabled}
          onChange={(e) =>
            dispatch({
              type: 'TOGGLE_ROLE_CHANGE_OVERRIDE',
              checked: e.target.checked,
            })
          }
          className="size-4 shrink-0 accent-[#6d3b9e]"
        />
        <span className="text-xs font-medium text-[var(--ink)]">
          {t('playerSteps.isOverride')}
        </span>
        <span className="text-[11px] text-[var(--ink-muted)]">
          {t('playerSteps.overrideMatchHint')}
        </span>
      </label>

      {enabled && (
        <div className="mt-2.5 flex flex-col gap-2.5 border-t border-[var(--line)] pt-2.5">
          <div className="flex items-center gap-2.5 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/60 px-2.5 py-1.5">
            <div className="shrink-0 pr-0.5 pb-0.5">
              <RoleIcon
                role={perceivedRole ?? overrideRole}
                badgeRole={perceivedRole ? overrideRole : undefined}
                size={38}
              />
            </div>
            <div className="min-w-0 flex-1 text-[11px] leading-relaxed">
              <div className="truncate text-[var(--ink)]">
                <span className="text-[var(--ink-muted)]">
                  {t('playerSteps.overrideTrueRole')}
                </span>
                <span className="font-semibold">
                  {overrideRole
                    ? localizeRoleName(overrideRole, locale)
                    : t('playerSteps.chooseBelow')}
                </span>
              </div>
              <div className="truncate text-[var(--ink)]">
                <span className="text-[var(--ink-muted)]">
                  {t('playerSteps.perceivedRole')}
                </span>
                <span className="font-medium">
                  {perceivedRole
                    ? localizeRoleName(perceivedRole, locale)
                    : t('playerSteps.chooseFromListBelow')}
                </span>
              </div>
            </div>
          </div>

          {overrideRole && (
            <div className="flex flex-wrap gap-1.5">
              {canKeepPerceived && (
                <button
                  type="button"
                  data-testid="role-change-keep-perceived-btn"
                  onClick={() =>
                    dispatch({ type: 'CONFIRM_ROLE_CHANGE_KEEP_PERCEIVED' })
                  }
                  className="btn-primary min-h-8 px-2.5 py-1 text-[11px]"
                >
                  {t('playerSteps.keepTargetPerceivedBtn', {
                    role: localizeRoleName(targetCurrentPerceivedRole!, locale),
                  })}
                </button>
              )}
              <button
                type="button"
                data-testid="role-change-skip-perceived-btn"
                onClick={() =>
                  dispatch({ type: 'CONFIRM_ROLE_CHANGE_SKIP_PERCEIVED' })
                }
                className="btn-secondary min-h-8 px-2.5 py-1 text-[11px]"
              >
                {t('playerSteps.skipPerceivedBtn')}
              </button>
            </div>
          )}

          <section aria-label={t('playerSteps.overrideSectionAria')}>
            <p className="mb-1 text-[11px] text-[var(--ink-muted)]">
              {t('playerSteps.pickOverrideCount', {
                count: cognitiveOverrideRoles.length,
              })}
            </p>
            {cognitiveOverrideRoles.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {cognitiveOverrideRoles.map((role) => {
                  const active = overrideRole?.id === role.id
                  return (
                    <button
                      key={role.id}
                      type="button"
                      aria-pressed={active}
                      data-testid={`role-change-override-chip-${role.id}`}
                      onClick={() =>
                        dispatch({
                          type: 'PICK_ROLE_CHANGE_OVERRIDE_ROLE',
                          role,
                        })
                      }
                      className={`inline-flex min-h-9 items-center gap-1.5 rounded-[2px] border px-2 py-1 text-xs touch-manipulation transition-colors ${
                        active
                          ? 'border-[#6D3F8C]/70 bg-[#6D3F8C]/10 font-medium text-[var(--ink)]'
                          : 'border-[var(--line)] bg-[var(--bg-deep)] text-[var(--ink)] hover:border-[#6D3F8C]/50'
                      }`}
                    >
                      <RoleIcon
                        role={role}
                        discVariant="override"
                        size={20}
                      />
                      <span>{localizeRoleName(role, locale)}</span>
                    </button>
                  )
                })}
              </div>
            ) : (
              <p className="text-[11px] text-[var(--ink-muted)]">
                {t('playerSteps.noOverrideRoles')}
              </p>
            )}
          </section>
        </div>
      )}

      {showAlignmentBar && (
        <AlignmentSelectorBar
          alignmentId={alignmentId}
          customAlignment={customAlignment}
          dispatch={dispatch}
        />
      )}
    </div>
  )
}
