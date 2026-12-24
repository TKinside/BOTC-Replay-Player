import type { Dispatch } from 'react'
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import type { Match, RoleDef } from '@/domain'
import { resolveGainedAbilityTags, type EffectivePlayer } from '@/lib/playerTimeline'
import { useLocale } from '../../hooks/useLocale'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import { getFactionLabel } from '../../lib/factionColor'
import {
  MOTION_EASE,
  MOTION_EASE_IN,
  MOTION_SPRINGS,
  motionSpring,
} from '../../lib/motionPrefs'
import {
  playerOptionLabel,
  type RecordComposerAction,
} from '../../lib/recordComposerMachine'
import type { RecordStepPendingState } from '../../lib/recordFlowHistory'
import { RoleChip } from '../RoleChip'
import { CausePlayerBanner } from './CausePlayerBanner'

export interface AbilityChangeStepProps {
  match: Match
  pending: RecordStepPendingState
  sortedPlayers: readonly EffectivePlayer[]
  groupedScriptRoles: [string, RoleDef[]][]
  showCauseBanner: boolean
  isSinglePlayer: boolean
  dispatch: Dispatch<RecordComposerAction>
}

function AbilityTargetSelector({
  match,
  sortedPlayers,
  selfPlayerId,
  targetPlayerId,
  dispatch,
}: {
  match: Match
  sortedPlayers: readonly EffectivePlayer[]
  selfPlayerId: string | null
  targetPlayerId: string | null
  dispatch: Dispatch<RecordComposerAction>
}) {
  const { locale, t } = useLocale('composer')
  const isOther = Boolean(targetPlayerId && targetPlayerId !== selfPlayerId)
  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs">
      <span className="shrink-0 text-[11px] text-[var(--ink-muted)]">
        {t('playerSteps.targetLabel')}
      </span>
      <button
        type="button"
        aria-pressed={!isOther}
        data-testid="ability-target-self-btn"
        onClick={() =>
          dispatch({ type: 'SET_ABILITY_TARGET_PLAYER', playerId: null })
        }
        className={`min-h-7 rounded-[2px] border px-2 text-[11px] touch-manipulation transition-colors ${
          !isOther
            ? 'border-[var(--brass)] bg-[var(--bg-elevated)] font-medium text-[var(--ink)]'
            : 'border-[var(--line)] bg-[var(--bg-deep)] text-[var(--ink-muted)]'
        }`}
      >
        {t('playerSteps.targetSelf')}
      </button>
      <select
        aria-label={t('playerSteps.targetOther')}
        data-testid="ability-target-other-select"
        value={isOther ? (targetPlayerId ?? '') : ''}
        onChange={(e) =>
          dispatch({
            type: 'SET_ABILITY_TARGET_PLAYER',
            playerId: e.target.value || null,
          })
        }
        className="min-h-7 min-w-28 flex-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 text-[11px] text-[var(--ink)] outline-none focus:border-[var(--brass)]"
      >
        <option value="">{t('playerSteps.targetOtherPlaceholder')}</option>
        {sortedPlayers
          .filter((p) => p.id !== selfPlayerId)
          .map((p) => (
            <option key={p.id} value={p.id}>
              {playerOptionLabel(match, p, locale)}
            </option>
          ))}
      </select>
    </div>
  )
}

function LoseQuickActionsSection({
  targetPlayer,
  roles,
  dispatch,
}: {
  targetPlayer: EffectivePlayer | undefined
  roles: readonly RoleDef[]
  dispatch: Dispatch<RecordComposerAction>
}) {
  const { locale, t } = useLocale('composer')
  const tags = resolveGainedAbilityTags(targetPlayer?.gainedAbilities, roles, locale)
  const hasLostOwn = Boolean(targetPlayer?.lostOwnAbility)

  return (
    <div
      data-testid="ability-lose-quick-section"
      className="mb-3 space-y-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-2.5"
    >
      <div className="space-y-1.5">
        <p className="text-[11px] font-medium text-[var(--ink-muted)]">
          {t('playerSteps.heldGainedAbilitiesTitle', { count: tags.length })}
        </p>
        {tags.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {tags.map((tag) => (
              <button
                key={tag.key}
                type="button"
                data-testid={`lose-held-ability-${tag.key}`}
                onClick={() =>
                  tag.role
                    ? dispatch({ type: 'PICK_LOSE_ABILITY_ROLE', role: tag.role })
                    : dispatch({ type: 'OPEN_GAIN_ABILITY_CUSTOM' })
                }
                className="inline-flex min-h-8 items-center gap-1 rounded-[2px] border border-[var(--accent)]/55 bg-[var(--bg-elevated)] px-2 py-1 text-xs text-[var(--accent)] touch-manipulation transition-colors hover:border-[var(--accent)]"
              >
                <span>− {tag.label}</span>
              </button>
            ))}
            {tags.length >= 2 && (
              <button
                type="button"
                data-testid="lose-all-gained-btn"
                onClick={() =>
                  dispatch({
                    type: 'PICK_LOSE_ABILITY_SPECIAL',
                    kind: 'all-gained',
                  })
                }
                className="min-h-8 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-2 py-1 text-xs text-[var(--ink)] touch-manipulation transition-colors hover:border-[var(--accent)]"
              >
                {t('playerSteps.loseAllGainedBtn')}
              </button>
            )}
          </div>
        ) : (
          <p className="text-[11px] text-[var(--ink-muted)]">
            {t('playerSteps.noHeldGainedAbilities')}
          </p>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5 border-t border-[var(--line)]/70 pt-2">
        <button
          type="button"
          data-testid="lose-own-ability-btn"
          onClick={() =>
            dispatch({ type: 'PICK_LOSE_ABILITY_SPECIAL', kind: 'own' })
          }
          className={`min-h-8 rounded-[2px] border px-2.5 py-1 text-xs touch-manipulation transition-colors ${
            !hasLostOwn
              ? 'border-[var(--accent)]/60 bg-[var(--bg-elevated)] font-medium text-[var(--accent)] hover:border-[var(--accent)]'
              : 'border-[var(--line)] bg-[var(--bg-deep)] text-[var(--ink-muted)]'
          }`}
        >
          {t('playerSteps.loseOwnAbilityBtn')}
        </button>
        <button
          type="button"
          data-testid="restore-own-ability-btn"
          onClick={() =>
            dispatch({ type: 'PICK_LOSE_ABILITY_SPECIAL', kind: 'restore-own' })
          }
          className={`min-h-8 rounded-[2px] border px-2.5 py-1 text-xs touch-manipulation transition-colors ${
            hasLostOwn
              ? 'border-[var(--crystal)] bg-[var(--bg-elevated)] font-medium text-[var(--crystal)]'
              : 'border-[var(--line)] bg-[var(--bg-deep)] text-[var(--ink-muted)]'
          }`}
        >
          {t('playerSteps.restoreOwnAbilityBtn')}
        </button>
      </div>
    </div>
  )
}

/** Dual-tab Gain / Lose Ability step with target switching and GPU tab transition. */
export function AbilityChangeStep({
  match,
  pending,
  sortedPlayers,
  groupedScriptRoles,
  showCauseBanner,
  isSinglePlayer,
  dispatch,
}: AbilityChangeStepProps) {
  const { locale, t } = useLocale('composer')
  const motionOn = useMotionEnabled()
  const mode = pending.pendingAbilityMode
  const activeTargetId =
    pending.pendingAbilityTargetPlayerId ?? pending.pendingPlayerId
  const targetPlayer = activeTargetId
    ? sortedPlayers.find((p) => p.id === activeTargetId)
    : undefined
  const heldCount = resolveGainedAbilityTags(
    targetPlayer?.gainedAbilities,
    match.script.roles,
    locale,
  ).length

  return (
    <div className="flex flex-col gap-2">
      {isSinglePlayer && (
        <AbilityTargetSelector
          match={match}
          sortedPlayers={sortedPlayers}
          selfPlayerId={pending.pendingPlayerId}
          targetPlayerId={pending.pendingAbilityTargetPlayerId}
          dispatch={dispatch}
        />
      )}
      {showCauseBanner && (
        <CausePlayerBanner
          match={match}
          sortedPlayers={sortedPlayers}
          causePlayerId={pending.pendingCausePlayerId}
          dispatch={dispatch}
        />
      )}
      <div className="overflow-hidden rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/40">
        <LayoutGroup id="ability-mode-tabs">
          <div
            role="tablist"
            className="grid grid-cols-2 border-b border-[var(--line)] bg-[var(--bg-panel)] p-1"
          >
            {(['gain', 'lose'] as const).map((tab) => {
              const active = mode === tab
              return (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`ability-mode-tab-${tab}`}
                  onClick={() => dispatch({ type: 'SET_ABILITY_MODE', mode: tab })}
                  className={`relative min-h-9 rounded-[2px] px-2 text-xs font-medium touch-manipulation transition-colors ${
                    active ? 'text-[var(--ink)]' : 'text-[var(--ink-muted)]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="ability-mode-pill"
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/70 bg-[var(--bg-elevated)]"
                      transition={motionSpring(motionOn, MOTION_SPRINGS.snappy)}
                    />
                  )}
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    <span>
                      {tab === 'gain'
                        ? t('playerSteps.abilityModeGain')
                        : t('playerSteps.abilityModeLose')}
                    </span>
                    {tab === 'lose' && heldCount > 0 && (
                      <span className="rounded-[2px] border border-[var(--accent)]/40 px-1 text-[10px] leading-tight text-[var(--accent)] tabular-nums">
                        {heldCount}
                      </span>
                    )}
                  </span>
                </button>
              )
            })}
          </div>
        </LayoutGroup>

        <div className="p-3">
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.div
              key={mode}
              initial={motionOn ? { opacity: 0, x: mode === 'lose' ? 10 : -10 } : false}
              animate={{ opacity: 1, x: 0 }}
              exit={
                motionOn
                  ? {
                      opacity: 0,
                      x: mode === 'lose' ? -10 : 10,
                      pointerEvents: 'none',
                      transition: { duration: 0.14, ease: MOTION_EASE_IN },
                    }
                  : { opacity: 0, pointerEvents: 'none' }
              }
              transition={motionOn ? { duration: 0.2, ease: MOTION_EASE } : { duration: 0 }}
            >
              {mode === 'lose' && (
                <LoseQuickActionsSection
                  targetPlayer={targetPlayer}
                  roles={match.script.roles}
                  dispatch={dispatch}
                />
              )}

              {match.script.roles.length > 0 ? (
                <>
                  <label className="mb-2.5 block text-xs">
                    <span className="sr-only">{t('playerSteps.searchRolesSr')}</span>
                    <input
                      type="search"
                      enterKeyHint="search"
                      autoComplete="off"
                      autoCorrect="off"
                      spellCheck={false}
                      placeholder={t('playerSteps.searchRolesPlaceholder')}
                      value={pending.roleChangeQuery}
                      onChange={(e) =>
                        dispatch({
                          type: 'SET_ROLE_CHANGE_QUERY',
                          query: e.target.value,
                        })
                      }
                      className="min-h-10 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-base text-[var(--ink)] sm:text-sm"
                    />
                  </label>
                  <div className="flex max-h-56 flex-col gap-2.5 overflow-y-auto pr-0.5">
                    {groupedScriptRoles.map(([faction, list]) => (
                      <div key={faction}>
                        <p className="mb-1 text-xs text-[var(--ink-muted)]">
                          {getFactionLabel(faction as RoleDef['faction'], locale)}
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {list.map((role) => (
                            <button
                              key={role.id}
                              type="button"
                              data-testid={`ability-${mode}-role-${role.id}`}
                              onClick={() =>
                                dispatch({
                                  type:
                                    mode === 'lose'
                                      ? 'PICK_LOSE_ABILITY_ROLE'
                                      : 'PICK_GAIN_ABILITY_ROLE',
                                  role,
                                })
                              }
                              className="min-h-9 rounded-[2px] touch-manipulation"
                            >
                              <RoleChip role={role} />
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                    {groupedScriptRoles.length === 0 && (
                      <p className="text-xs text-[var(--ink-muted)]">
                        {t('playerSteps.noMatchRole', {
                          query: pending.roleChangeQuery.trim(),
                        })}
                      </p>
                    )}
                  </div>
                </>
              ) : (
                <p className="text-xs text-[var(--ink-muted)]">
                  {t('playerSteps.emptyScriptGainHint')}
                </p>
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        <button
          type="button"
          data-testid="ability-custom-btn"
          onClick={() => dispatch({ type: 'OPEN_GAIN_ABILITY_CUSTOM' })}
          className="flex min-h-11 w-full items-center border-t border-[var(--line)] bg-[var(--bg-deep)]/40 px-3 py-2 text-left text-sm text-[var(--ink)] touch-manipulation"
        >
          {mode === 'lose'
            ? t('playerSteps.customLoseAbilityBtn')
            : t('playerSteps.customAbilityBtn')}
        </button>
        <button
          type="button"
          data-composer-back="true"
          onClick={() =>
            dispatch({
              type: 'NAVIGATE_BACK',
              target: 'player-from-gain-ability',
            })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          {t('playerSteps.backToActions')}
        </button>
      </div>
    </div>
  )
}
