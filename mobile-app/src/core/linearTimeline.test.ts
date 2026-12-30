import { describe, expect, it, vi } from 'vitest';

vi.mock('lucide-react-native', () => ({
  Compass: () => null,
  GripVertical: () => null,
  Moon: () => null,
  Plus: () => null,
  Skull: () => null,
  Sun: () => null,
}));

import {
  resolveLinearDropTarget,
  type LinearDropLayouts,
} from '../components/LogDragList';
import {
  advancePhase,
  appendEvent,
  createSampleMatch,
  reorderEvent,
  type GameEvent,
  type Match,
  type Phase,
} from './sharedEngine';

function makeEvent(id: string, phaseId: string, text: string): GameEvent {
  return {
    id,
    typeId: 'custom',
    phaseId,
    at: '2026-12-30T10:00:00.000Z',
    payload: {},
    text,
  };
}

function buildLinearTestFixture(): {
  phases: Phase[];
  eventsByPhase: Record<string, GameEvent[]>;
  layouts: LinearDropLayouts;
} {
  const phases: Phase[] = [
    { id: 'p-setup', kind: 'setup', index: 0, label: '准备阶段' },
    { id: 'p-n1', kind: 'night', index: 1, label: '第 1 夜' },
    { id: 'p-d1', kind: 'day', index: 1, label: '第 1 天' },
    { id: 'p-n2', kind: 'night', index: 2, label: '第 2 夜' },
  ];

  const eventsByPhase: Record<string, GameEvent[]> = {
    'p-setup': [],
    'p-n1': [
      makeEvent('ev-1', 'p-n1', '洗衣妇得知信息。'),
      makeEvent('ev-2', 'p-n1', '共情者得知 1。'),
      makeEvent('ev-3', 'p-n1', '占卜师查验 1 号与 2 号。'),
    ],
    'p-d1': [
      makeEvent('ev-4', 'p-d1', '1 号提名 2 号并处决。'),
      makeEvent('ev-5', 'p-d1', '进入黄昏阶段。'),
    ],
    'p-n2': [],
  };

  // Vertical stack in LogDragList container coordinates:
  // p-setup header: 0..34, empty row: 34..66
  // p-n1 header: 66..100, ev-1: 100..160 (mid 130), ev-2: 160..220 (mid 190), ev-3: 220..280 (mid 250)
  // p-d1 header: 280..314, ev-4: 314..374 (mid 344), ev-5: 374..434 (mid 404)
  // p-n2 header: 434..468, empty row: 468..500
  const layouts: LinearDropLayouts = {
    phaseHeaders: {
      'p-setup': { y: 0, height: 34 },
      'p-n1': { y: 66, height: 34 },
      'p-d1': { y: 280, height: 34 },
      'p-n2': { y: 434, height: 34 },
    },
    phaseEmptyRows: {
      'p-setup': { y: 34, height: 32 },
      'p-n2': { y: 468, height: 32 },
    },
    events: {
      'ev-1': { y: 100, height: 60 },
      'ev-2': { y: 160, height: 60 },
      'ev-3': { y: 220, height: 60 },
      'ev-4': { y: 314, height: 60 },
      'ev-5': { y: 374, height: 60 },
    },
  };

  return { phases, eventsByPhase, layouts };
}

function buildMultiPhaseMatch(): Match {
  let match = createSampleMatch({ id: 'linear-test-match' });
  match = {
    ...match,
    phases: [{ id: 'p-setup', kind: 'setup', index: 0, label: '准备阶段' }],
    events: [],
  };
  match = advancePhase(match); // night 1
  match = advancePhase(match); // day 1
  match = advancePhase(match); // night 2
  const n1 = match.phases[1]!.id;
  const d1 = match.phases[2]!.id;
  match = appendEvent(match, makeEvent('ev-a', n1, '首夜事件 A。'));
  match = appendEvent(match, makeEvent('ev-b', n1, '首夜事件 B。'));
  match = appendEvent(match, makeEvent('ev-c', n1, '首夜事件 C。'));
  match = appendEvent(match, makeEvent('ev-d', d1, '首日事件 D。'));
  return match;
}

describe('resolveLinearDropTarget', () => {
  it('resolves intra-phase drag down past middle and last items', () => {
    const { phases, eventsByPhase, layouts } = buildLinearTestFixture();

    // Drag ev-1 past ev-2 midpoint (190) -> slot 2 (between ev-2 and ev-3)
    const afterSecond = resolveLinearDropTarget(
      layouts,
      205,
      'ev-1',
      phases,
      eventsByPhase,
    );
    expect(afterSecond).toEqual({
      targetPhaseId: 'p-n1',
      targetIndex: 2,
      indicatorY: 220,
    });

    // Drag ev-1 past ev-3 midpoint (250) -> slot 3 (end of p-n1)
    const afterThird = resolveLinearDropTarget(
      layouts,
      268,
      'ev-1',
      phases,
      eventsByPhase,
    );
    expect(afterThird).toEqual({
      targetPhaseId: 'p-n1',
      targetIndex: 3,
      indicatorY: 280,
    });
  });

  it('resolves intra-phase drag up above middle and first items', () => {
    const { phases, eventsByPhase, layouts } = buildLinearTestFixture();

    // Drag ev-3 above ev-2 midpoint (190) -> slot 1 (above ev-2)
    const aboveSecond = resolveLinearDropTarget(
      layouts,
      175,
      'ev-3',
      phases,
      eventsByPhase,
    );
    expect(aboveSecond).toEqual({
      targetPhaseId: 'p-n1',
      targetIndex: 1,
      indicatorY: 160,
    });

    // Drag ev-3 above ev-1 midpoint (130) -> slot 0 (top of p-n1)
    const aboveFirst = resolveLinearDropTarget(
      layouts,
      115,
      'ev-3',
      phases,
      eventsByPhase,
    );
    expect(aboveFirst).toEqual({
      targetPhaseId: 'p-n1',
      targetIndex: 0,
      indicatorY: 100,
    });
  });

  it('resolves cross-phase drop into a non-empty phase (top, middle, bottom)', () => {
    const { phases, eventsByPhase, layouts } = buildLinearTestFixture();

    // Drop onto p-d1 header / above ev-4 midpoint (344) -> p-d1 slot 0
    const topOfDay1 = resolveLinearDropTarget(
      layouts,
      300,
      'ev-1',
      phases,
      eventsByPhase,
    );
    expect(topOfDay1).toEqual({
      targetPhaseId: 'p-d1',
      targetIndex: 0,
      indicatorY: 314,
    });

    // Drop between ev-4 (mid 344) and ev-5 (mid 404) -> p-d1 slot 1
    const midOfDay1 = resolveLinearDropTarget(
      layouts,
      370,
      'ev-1',
      phases,
      eventsByPhase,
    );
    expect(midOfDay1).toEqual({
      targetPhaseId: 'p-d1',
      targetIndex: 1,
      indicatorY: 374,
    });

    // Drop below ev-5 midpoint (404) but above p-n2 header (434) -> p-d1 slot 2
    const endOfDay1 = resolveLinearDropTarget(
      layouts,
      420,
      'ev-1',
      phases,
      eventsByPhase,
    );
    expect(endOfDay1).toEqual({
      targetPhaseId: 'p-d1',
      targetIndex: 2,
      indicatorY: 434,
    });
  });

  it('resolves cross-phase drop into empty earlier and later phases', () => {
    const { phases, eventsByPhase, layouts } = buildLinearTestFixture();

    // Drag upward into empty p-setup (y < 66)
    const intoEmptySetup = resolveLinearDropTarget(
      layouts,
      45,
      'ev-2',
      phases,
      eventsByPhase,
    );
    expect(intoEmptySetup).toEqual({
      targetPhaseId: 'p-setup',
      targetIndex: 0,
      indicatorY: 34,
    });

    // Drag downward into empty p-n2 (y >= 434)
    const intoEmptyNight2 = resolveLinearDropTarget(
      layouts,
      480,
      'ev-4',
      phases,
      eventsByPhase,
    );
    expect(intoEmptyNight2).toEqual({
      targetPhaseId: 'p-n2',
      targetIndex: 0,
      indicatorY: 468,
    });

    // Works even when phaseEmptyRows is omitted
    const withoutEmptyRows = resolveLinearDropTarget(
      { phaseHeaders: layouts.phaseHeaders, events: layouts.events },
      450,
      'ev-4',
      phases,
      eventsByPhase,
    );
    expect(withoutEmptyRows).toEqual({
      targetPhaseId: 'p-n2',
      targetIndex: 0,
      indicatorY: 468,
    });
  });

  it('returns null when phases are empty or dragY is non-finite', () => {
    const { phases, eventsByPhase, layouts } = buildLinearTestFixture();
    expect(resolveLinearDropTarget(layouts, 120, 'ev-1', [], {})).toBeNull();
    expect(
      resolveLinearDropTarget(layouts, Number.NaN, 'ev-1', phases, eventsByPhase),
    ).toBeNull();
  });
});

describe('linear timeline reorderEvent and historical backfill', () => {
  it('supports intra-phase and cross-phase reorderEvent movements cleanly', () => {
    const initial = buildMultiPhaseMatch();
    const setupId = initial.phases[0]!.id;
    const n1Id = initial.phases[1]!.id;
    const d1Id = initial.phases[2]!.id;
    const n2Id = initial.phases[3]!.id;

    // Intra-phase down: move ev-a (idx 0) to slot 2 -> [ev-b, ev-a, ev-c]
    const afterDown = reorderEvent(initial, 'ev-a', n1Id, 2);
    expect(
      afterDown.events.filter((e) => e.phaseId === n1Id).map((e) => e.id),
    ).toEqual(['ev-b', 'ev-a', 'ev-c']);

    // Cross-phase into non-empty phase: move ev-b into d1 at slot 0 -> [ev-b, ev-d]
    const afterCrossNonEmpty = reorderEvent(afterDown, 'ev-b', d1Id, 0);
    expect(
      afterCrossNonEmpty.events.filter((e) => e.phaseId === n1Id).map((e) => e.id),
    ).toEqual(['ev-a', 'ev-c']);
    expect(
      afterCrossNonEmpty.events.filter((e) => e.phaseId === d1Id).map((e) => e.id),
    ).toEqual(['ev-b', 'ev-d']);

    // Cross-phase into empty phases (earlier setup and later night 2)
    const afterEmptySetup = reorderEvent(afterCrossNonEmpty, 'ev-a', setupId, 0);
    expect(
      afterEmptySetup.events.filter((e) => e.phaseId === setupId).map((e) => e.id),
    ).toEqual(['ev-a']);

    const afterEmptyNight2 = reorderEvent(afterEmptySetup, 'ev-d', n2Id, 0);
    expect(
      afterEmptyNight2.events.filter((e) => e.phaseId === n2Id).map((e) => e.id),
    ).toEqual(['ev-d']);
  });

  it('inserts historical-phase backfill events into the targeted earlier phase without mutating later phases', () => {
    const initial = buildMultiPhaseMatch();
    const setupId = initial.phases[0]!.id;
    const n1Id = initial.phases[1]!.id;
    const d1Id = initial.phases[2]!.id;

    // Backfill into setup (earlier empty phase) and night 1 (earlier non-empty phase)
    const withSetupBackfill = appendEvent(
      initial,
      makeEvent('ev-backfill-setup', setupId, '补录：开局发牌确认。'),
    );
    const withNight1Backfill = appendEvent(
      withSetupBackfill,
      makeEvent('ev-backfill-n1', n1Id, '补录：投毒者首夜下毒 1 号。'),
    );

    expect(
      withNight1Backfill.events
        .filter((e) => e.phaseId === setupId)
        .map((e) => e.id),
    ).toEqual(['ev-backfill-setup']);
    expect(
      withNight1Backfill.events
        .filter((e) => e.phaseId === n1Id)
        .map((e) => e.id),
    ).toEqual(['ev-a', 'ev-b', 'ev-c', 'ev-backfill-n1']);
    expect(
      withNight1Backfill.events
        .filter((e) => e.phaseId === d1Id)
        .map((e) => e.id),
    ).toEqual(['ev-d']);
  });
});
