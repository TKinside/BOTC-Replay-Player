import {
  createPlayer,
  FABLED_ROLES_META_KEY,
  formatPhaseLabel,
  type GameEvent,
  type Match,
  type Phase,
  type ScriptSnapshot,
} from '@/domain'
import type { AppLocale } from '@/i18n'
import {
  buildFabledAutoImportEvents,
  listScriptFabledRoles,
} from '@/lib/grimoireSetup'
import { newId, nowIso } from './ids'

export type MatchInitialPhaseMode =
  | 'setup-only'
  | 'setup-and-night1'
  | 'night1-only'

export interface CreateEmptyMatchOptions {
  title?: string
  script?: ScriptSnapshot
  initialSeatNames?: readonly string[]
  initialPhaseMode?: MatchInitialPhaseMode
  /** Auto-import script Fabled/Loric roles into `meta.fabledRoleIds` and Setup phase logs (default: `true`). */
  autoImportScriptFabled?: boolean
  locale?: AppLocale
}

const EMPTY_SCRIPT: ScriptSnapshot = {
  origin: { kind: 'official-library' },
  id: 'unset',
  name: '未选择脚本',
  roles: [],
}

function buildInitialPhases(
  mode: MatchInitialPhaseMode = 'setup-only',
  locale?: AppLocale,
): Phase[] {
  const setupPhase: Phase = {
    id: newId('phase'),
    kind: 'setup',
    index: 0,
    label: formatPhaseLabel('setup', 0, locale),
  }
  const night1Phase: Phase = {
    id: newId('phase'),
    kind: 'night',
    index: 1,
    label: formatPhaseLabel('night', 1, locale),
  }
  if (mode === 'setup-and-night1') return [setupPhase, night1Phase]
  if (mode === 'night1-only') return [night1Phase]
  return [setupPhase]
}

/** Application helper: create a blank (or pre-seated) match shell for the editor. */
export function createEmptyMatch(partial?: CreateEmptyMatchOptions): Match {
  const at = nowIso()
  const script = partial?.script ?? EMPTY_SCRIPT
  const cleanedNames = (partial?.initialSeatNames ?? [])
    .map((n) => n.trim())
    .filter((n) => n.length > 0)
  const players = cleanedNames.map((name, seatIndex) =>
    createPlayer(name, seatIndex),
  )
  const phases = buildInitialPhases(partial?.initialPhaseMode, partial?.locale)
  const autoImportFabled = partial?.autoImportScriptFabled ?? true
  const events: GameEvent[] = []
  let meta: Record<string, unknown> | undefined

  if (autoImportFabled) {
    const fabledRoles = listScriptFabledRoles(script.roles, partial?.locale)
    const fabledRoleIds = fabledRoles.map((r) => r.id)
    if (fabledRoleIds.length > 0) {
      meta = { [FABLED_ROLES_META_KEY]: fabledRoleIds }
      const setupPhase = phases.find((p) => p.kind === 'setup')
      if (setupPhase) {
        const drafts = buildFabledAutoImportEvents(
          fabledRoleIds,
          script.roles,
          setupPhase.id,
          partial?.locale,
        )
        for (const draft of drafts) {
          events.push({
            id: newId('evt'),
            at,
            ...draft,
          })
        }
      }
    }
  }

  return {
    schemaVersion: 1,
    id: newId('match'),
    createdAt: at,
    updatedAt: at,
    title: partial?.title,
    script,
    settings: {
      showPrepPhase: false,
      showSeatNumbers: true,
      allowAliases: false,
    },
    players,
    phases,
    events,
    perspective: 'storyteller-omniscient',
    ...(meta ? { meta } : {}),
  }
}
