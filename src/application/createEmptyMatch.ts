import {
  createPlayer,
  formatPhaseLabel,
  type Match,
  type Phase,
  type ScriptSnapshot,
} from '@/domain'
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
}

const EMPTY_SCRIPT: ScriptSnapshot = {
  origin: { kind: 'official-library' },
  id: 'unset',
  name: '未选择脚本',
  roles: [],
}

function buildInitialPhases(mode: MatchInitialPhaseMode = 'setup-only'): Phase[] {
  const setupPhase: Phase = {
    id: newId('phase'),
    kind: 'setup',
    index: 0,
    label: formatPhaseLabel('setup', 0),
  }
  const night1Phase: Phase = {
    id: newId('phase'),
    kind: 'night',
    index: 1,
    label: formatPhaseLabel('night', 1),
  }
  if (mode === 'setup-and-night1') return [setupPhase, night1Phase]
  if (mode === 'night1-only') return [night1Phase]
  return [setupPhase]
}

/** Application helper: create a blank (or pre-seated) match shell for the editor. */
export function createEmptyMatch(partial?: CreateEmptyMatchOptions): Match {
  const at = nowIso()
  const cleanedNames = (partial?.initialSeatNames ?? [])
    .map((n) => n.trim())
    .filter((n) => n.length > 0)
  const players = cleanedNames.map((name, seatIndex) =>
    createPlayer(name, seatIndex),
  )

  return {
    schemaVersion: 1,
    id: newId('match'),
    createdAt: at,
    updatedAt: at,
    title: partial?.title,
    script: partial?.script ?? EMPTY_SCRIPT,
    settings: {
      showPrepPhase: false,
      showSeatNumbers: true,
      allowAliases: false,
    },
    players,
    phases: buildInitialPhases(partial?.initialPhaseMode),
    events: [],
    perspective: 'storyteller-omniscient',
  }
}
