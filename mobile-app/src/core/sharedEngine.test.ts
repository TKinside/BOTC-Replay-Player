import { describe, expect, it } from 'vitest';
import {
  AWARD_ICON_PATHS,
  DEFAULT_CUSTOM_AWARDS,
  DEFAULT_VISION_IMPORT_CONFIG,
  GROUP_RECORD_SECTIONS,
  REPLAY_SPEED_OPTIONS,
  STORYTELLER_RECORD_SECTIONS,
  TownsquareScriptAdapter,
  VISION_PROVIDER_PRESETS,
  SAMPLE_MATCH_META_KEY,
  buildContinuationSlicePrompt,
  buildInitialPhases,
  buildMatchFromImportDraft,
  buildMatchSummary,
  buildNightOrderPlan,
  buildReplayImportPrompt,
  buildReplayTimeline,
  buildSeatingNarrativeArcs,
  composeGroupSubActionSnippet,
  computeMatchStats,
  computeRoleTruthHint,
  computeScriptMismatchSummary,
  createEmptyMatch,
  createSampleMatch,
  deriveLivePlayerStatuses,
  derivePlayerTimeline,
  extractJsonPayloadFromAiText,
  findCatalogRoleByName,
  getReplayStepDurationMs,
  inferPlayerAbilitySuggestionReport,
  isLikelyOverseasVisionEndpoint,
  localizeRoleName,
  mergeContinuationReplayDraft,
  officialRoleLibrary,
  parseImportedReplaysForScript,
  parseLogText,
  parseRawReplayForScript,
  parseTownsquareScriptText,
  recomputeDraftIssues,
  reduceMatch,
  renamePlayer,
  reorderEvents,
  repairTruncatedJson,
  resolveBubbleAnchorPlayerId,
  resolveChatCompletionsUrl,
  resolveReplayBubbleLayout,
  resolveScriptAuthor,
  resolveScriptForRawReplay,
  resolveScriptLogoUrl,
  resolveSeatRoles,
  stripTextColorMarkup,
  toggleMatchPlayerAward,
  updatePhase,
} from './sharedEngine';
import {
  PREVIEW_ACTIVE_MATCH,
  PREVIEW_ARCHIVE_MATCHES,
  PREVIEW_FORTUNE_TELLER_SEAT_ID,
  PREVIEW_IMP_SEAT_ID,
  PREVIEW_POISONER_SEAT_ID,
  PREVIEW_STATS_SUMMARY,
} from '../data/previewFixtures';

describe('mobile-app sharedEngine bridge', () => {
  it('exposes all 205 official roles from officialRoleLibrary', () => {
    const roles = officialRoleLibrary.listSync('zh-CN');
    expect(roles.length).toBe(205);

    const ft = officialRoleLibrary.getRoleSync('fortuneteller', 'zh-CN');
    expect(ft).toBeDefined();
    expect(localizeRoleName(ft!, 'zh-CN')).toBe('占卜师');
  });

  it('creates and reduces a sample Trouble Brewing match cleanly', () => {
    const sample = createSampleMatch({ locale: 'zh-CN' });
    expect(sample.players.length).toBe(8);
    expect(sample.events.length).toBeGreaterThan(0);

    const view = reduceMatch(sample);
    expect(view.playerCount).toBe(8);
    expect(view.eventCount).toBe(sample.events.length);
    expect(view.winner).toBe('good');

    const drunkSeat = sample.players.find((p) => p.cognitiveOverrideRoleId === 'drunk');
    expect(drunkSeat).toBeDefined();
    const resolved = resolveSeatRoles(drunkSeat!, sample.script.roles, 'zh-CN');
    expect(resolved.mainRole?.id).toBe('fortuneteller');
    expect(resolved.overrideRole?.id).toBe('drunk');
    expect(resolved.trueRole?.id).toBe('drunk');
  });

  it('infers non-empty quick action suggestions for Fortune Teller and Poisoner', () => {
    const ftRole = officialRoleLibrary.getRoleSync('fortuneteller', 'zh-CN');
    const poisonerRole = officialRoleLibrary.getRoleSync('poisoner', 'zh-CN');
    const nightPhase = PREVIEW_ACTIVE_MATCH.phases.find((p) => p.id === 'phase-n2')!;

    const ftReport = inferPlayerAbilitySuggestionReport(ftRole, [], {
      phaseKind: nightPhase.kind,
      phaseIndex: nightPhase.index,
      scriptRoles: PREVIEW_ACTIVE_MATCH.script.roles,
      locale: 'zh-CN',
    });
    expect(ftReport.suggestions.length).toBeGreaterThan(0);

    const poisonerReport = inferPlayerAbilitySuggestionReport(poisonerRole, [], {
      phaseKind: nightPhase.kind,
      phaseIndex: nightPhase.index,
      scriptRoles: PREVIEW_ACTIVE_MATCH.script.roles,
      locale: 'zh-CN',
    });
    expect(poisonerReport.suggestions.length).toBeGreaterThan(0);
  });

  it('computes authentic Grimoire truth hints for Fortune Teller in PREVIEW_ACTIVE_MATCH', () => {
    const timeline = derivePlayerTimeline(PREVIEW_ACTIVE_MATCH);
    const liveStatusSync = deriveLivePlayerStatuses(PREVIEW_ACTIVE_MATCH, timeline);
    const night2 = PREVIEW_ACTIVE_MATCH.phases.find((p) => p.id === 'phase-n2')!;
    const ftPlayer = timeline.latestPlayers.find(
      (p) => p.id === PREVIEW_FORTUNE_TELLER_SEAT_ID,
    )!;
    const ftRole = PREVIEW_ACTIVE_MATCH.script.roles.find(
      (r) => r.id === 'fortuneteller',
    )!;

    const hintWithDemon = computeRoleTruthHint({
      match: PREVIEW_ACTIVE_MATCH,
      phase: night2,
      actorPlayer: ftPlayer,
      actorRole: ftRole,
      allPlayers: timeline.latestPlayers,
      liveStatusSync,
      selectedTargetIds: [PREVIEW_POISONER_SEAT_ID, PREVIEW_IMP_SEAT_ID],
      locale: 'zh-CN',
    });
    expect(hintWithDemon).not.toBeNull();
    expect(hintWithDemon!.summary).toContain('恶魔');
    expect(hintWithDemon!.prefill).toEqual({ kind: 'yes-no', yesNo: 'yes' });
  });

  it('builds night order plans and computes valid match stats across archive matches', () => {
    const nightPlan = buildNightOrderPlan(PREVIEW_ACTIVE_MATCH);
    expect(nightPlan.firstNight.length).toBeGreaterThan(0);
    expect(nightPlan.otherNight.length).toBeGreaterThan(0);

    const sampleStats = computeMatchStats(PREVIEW_ARCHIVE_MATCHES, {
      timeRange: 'all',
      minGames: 1,
      nowMs: Date.parse('2026-03-15T00:00:00.000Z'),
    });
    expect(sampleStats.totalMatches).toBe(0);

    const realMatchCopies = PREVIEW_ARCHIVE_MATCHES.map((m) => {
      const { [SAMPLE_MATCH_META_KEY]: _ignored, ...restMeta } = m.meta ?? {};
      return { ...m, meta: restMeta };
    });
    const stats = computeMatchStats(realMatchCopies, {
      timeRange: 'all',
      minGames: 1,
      nowMs: Date.parse('2026-03-15T00:00:00.000Z'),
    });
    expect(stats.totalMatches).toBe(PREVIEW_ARCHIVE_MATCHES.length);
    expect(stats.goodWins + stats.evilWins).toBe(PREVIEW_ARCHIVE_MATCHES.length);
    expect(stats.scripts.length).toBeGreaterThan(0);
    expect(stats.roles.length).toBeGreaterThan(0);
    expect(PREVIEW_STATS_SUMMARY.myStats.totalMatches).toBe(
      PREVIEW_ARCHIVE_MATCHES.length,
    );
  });

  it('builds replay timelines, step durations, bubble layouts, and narrative arcs', () => {
    const timeline = buildReplayTimeline(PREVIEW_ACTIVE_MATCH, {
      locale: 'zh-CN',
      showPhaseWeb: true,
    });
    expect(timeline.totalSteps).toBe(PREVIEW_ACTIVE_MATCH.events.length);
    expect(timeline.frames).toHaveLength(PREVIEW_ACTIVE_MATCH.events.length + 1);
    expect(timeline.phaseAnchors.length).toBe(PREVIEW_ACTIVE_MATCH.phases.length);
    expect(REPLAY_SPEED_OPTIONS).toEqual([1, 2, 3, 4]);

    const poisonFrame = timeline.frames.find((f) => f.event?.id === 'ev-n1-1')!;
    expect(poisonFrame).toBeDefined();
    expect(getReplayStepDurationMs(poisonFrame, 1)).toBeGreaterThan(
      getReplayStepDurationMs(poisonFrame, 2),
    );

    const anchorId = resolveBubbleAnchorPlayerId(
      poisonFrame.event!,
      poisonFrame.playersAfter,
      PREVIEW_ACTIVE_MATCH.script.roles,
    );
    expect(anchorId).toBe(PREVIEW_POISONER_SEAT_ID);

    const bubbleLayout = resolveReplayBubbleLayout({
      frame: poisonFrame,
      segmentKind: 'step',
      players: poisonFrame.playersAfter,
      roles: PREVIEW_ACTIVE_MATCH.script.roles,
    });
    expect(bubbleLayout.mode).toBe('seat-anchored');
    expect(bubbleLayout.anchorPlayerId).toBe(PREVIEW_POISONER_SEAT_ID);
    expect(bubbleLayout.pointerSide).not.toBeNull();

    const arcs = buildSeatingNarrativeArcs({
      phaseEvents: PREVIEW_ACTIVE_MATCH.events.filter(
        (ev) => ev.phaseId === 'phase-n1',
      ),
      activeEventId: 'ev-n1-1',
      showPhaseWeb: true,
      players: poisonFrame.playersAfter,
      roles: PREVIEW_ACTIVE_MATCH.script.roles,
    });
    expect(arcs).not.toBeNull();
    expect(arcs!.arcs.length).toBeGreaterThan(0);
  });

  it('creates empty matches, mutates seats/phases/awards, and builds lightweight MatchSummary', () => {
    const tb = officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN');
    const created = createEmptyMatch({
      title: '测试建桌 8 人局',
      script: tb,
      initialSeatNames: ['一号', '二号', '三号', '四号', '五号', '六号', '七号', '八号'],
      initialPhaseMode: 'night1-only',
    });
    expect(created.players).toHaveLength(8);
    expect(created.phases).toHaveLength(1);
    expect(created.phases[0]!.kind).toBe('night');
    expect(buildInitialPhases('setup-and-night1')).toHaveLength(2);

    const renamed = renamePlayer(created, created.players[0]!.id, '阿深');
    expect(renamed.players[0]!.name).toBe('阿深');

    const updatedPhase = updatePhase(renamed, created.phases[0]!.id, {
      label: '血月第一夜',
    });
    expect(updatedPhase.phases[0]!.label).toBe('血月第一夜');

    const awarded = toggleMatchPlayerAward(updatedPhase, {
      award: DEFAULT_CUSTOM_AWARDS[0]!,
      playerId: updatedPhase.players[0]!.id,
      note: '首夜锁定恶魔',
    });
    const summary = buildMatchSummary(awarded);
    expect(summary.playerCount).toBe(8);
    expect(summary.scriptId).toBe('tb');
    expect(summary.currentPhaseLabel).toBe('血月第一夜');
    expect(summary.awardEntries).toHaveLength(1);
    expect(summary.awardEntries[0]!.snapshotName).toBe(DEFAULT_CUSTOM_AWARDS[0]!.name);
    expect(AWARD_ICON_PATHS.crown.length).toBeGreaterThan(0);

    // Verify reorderEvents delegates cleanly on a populated match.
    const reordered = reorderEvents(
      PREVIEW_ACTIVE_MATCH,
      'ev-n1-2',
      'phase-n1',
      0,
    );
    const n1Ids = reordered.events
      .filter((e) => e.phaseId === 'phase-n1')
      .map((e) => e.id);
    expect(n1Ids[0]).toBe('ev-n1-2');
  });

  it('exposes storyteller & group record sections and log parsing utilities', () => {
    expect(GROUP_RECORD_SECTIONS.length).toBeGreaterThanOrEqual(6);
    expect(STORYTELLER_RECORD_SECTIONS.length).toBe(4);
    expect(
      STORYTELLER_RECORD_SECTIONS.some((sec) => sec.id === 'ruling' && sec.actions.length > 0),
    ).toBe(true);

    const snippet = composeGroupSubActionSnippet(
      {
        groupId: 'storyteller',
        actionId: 'st-execute-player',
        playerToken: '@#seat-1',
      },
      'zh-CN',
    );
    expect(snippet).toContain('说书人');
    expect(snippet).toContain('@#seat-1');

    const stripped = stripTextColorMarkup('[#DC2626|处决]了 @#seat-1');
    expect(stripped).toBe('处决了 @#seat-1');

    const segments = parseLogText(stripped, {
      players: PREVIEW_ACTIVE_MATCH.players,
      roles: PREVIEW_ACTIVE_MATCH.script.roles,
    });
    expect(segments.some((seg) => seg.kind === 'player')).toBe(true);
  });

  it('parses Townsquare script JSON and resolves author/logo metadata via sharedEngine', () => {
    const rawScriptJson = JSON.stringify([
      {
        id: '_meta',
        name: '暗流涌动测试本',
        author: 'Storyteller Lab',
        logo: 'https://example.com/tb-logo.png',
      },
      'washerwoman',
      'fortuneteller',
      'drunk',
      'poisoner',
      'imp',
    ]);

    const parsed = parseTownsquareScriptText(rawScriptJson);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.snapshot.name).toBe('暗流涌动测试本');
    expect(parsed.snapshot.roles).toHaveLength(5);
    expect(resolveScriptAuthor(parsed.snapshot)).toBe('Storyteller Lab');
    expect(resolveScriptLogoUrl(parsed.snapshot)).toBe('https://example.com/tb-logo.png');
    expect(TownsquareScriptAdapter.parseText(rawScriptJson).ok).toBe(true);
  });

  it('builds AI import prompts, extracts JSON, resolves script, and builds a Match from draft', () => {
    const tb = officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN');

    const prompt = buildReplayImportPrompt(tb, { locale: 'zh-CN', sliceCount: 2 });
    expect(prompt).toContain('botc-replay-import/v1');
    expect(prompt).toContain('占卜师');
    expect(prompt).toContain('2 张');

    const continuationPrompt = buildContinuationSlicePrompt(
      tb,
      {
        playersSummary: '1号阿深(占卜师)',
        lastPhaseLabel: '第 1 夜',
        tailEvents: ['阿深查验了2号与3号。'],
      },
      'zh-CN',
    );
    expect(continuationPrompt).toContain('1号阿深(占卜师)');

    const aiResponse = [
      '以下是识别结果：',
      '```json',
      JSON.stringify({
        schema: 'botc-replay-import/v1',
        scriptName: '暗流涌动',
        title: '周五 5 人局',
        playedAt: '2026-04-12',
        winner: 'good',
        demonBluffs: ['僧侣', '鸦片贩子'],
        players: [
          { seat: 1, name: '阿深', role: '占卜师' },
          { seat: 2, name: '沈雾', role: '洗衣妇' },
          { seat: 3, name: '顾清', role: '共情者', overrideRole: '酒鬼' },
          { seat: 4, name: '白鸦', role: '投毒者' },
          { seat: 5, name: '周礼', role: '小恶魔' },
        ],
        phases: [
          {
            kind: 'night',
            index: 1,
            label: '第 1 夜',
            events: ['白鸦选择了阿深，阿深中毒了。', '阿深查验了白鸦与周礼，得知有恶魔。'],
          },
          {
            kind: 'day',
            index: 1,
            label: '第 1 天',
            events: ['周礼被处决了。'],
          },
        ],
      }),
      '```',
    ].join('\n');

    const extracted = extractJsonPayloadFromAiText(aiResponse);
    expect(extracted.ok).toBe(true);
    if (!extracted.ok) return;
    expect(extracted.items).toHaveLength(1);

    const rawReplay = extracted.items[0]!;
    const resolved = resolveScriptForRawReplay({
      raw: rawReplay,
      customScripts: [],
      locale: 'zh-CN',
    });
    expect(resolved.source).toBe('official-match');
    expect(resolved.snapshot.id).toBe('tb');
    expect(findCatalogRoleByName('占卜师', 'zh-CN')?.id).toBe('fortuneteller');

    const draft = parseRawReplayForScript(rawReplay, resolved.snapshot, {
      idPrefix: 'test-imp',
    });
    expect(draft.players).toHaveLength(5);
    expect(draft.players[2]?.cognitiveOverrideRoleId).toBe('drunk');
    expect(computeScriptMismatchSummary(draft).unmatchedCount).toBe(0);

    const parsedAll = parseImportedReplaysForScript(aiResponse, resolved.snapshot);
    expect(parsedAll.ok).toBe(true);

    const continuationDraft = parseRawReplayForScript(
      {
        phases: [
          {
            kind: 'day',
            index: 1,
            label: '第 1 天',
            events: ['周礼被处决了。', '善良阵营获胜。'],
          },
        ],
      },
      resolved.snapshot,
    );
    const merged = recomputeDraftIssues(
      mergeContinuationReplayDraft(draft, continuationDraft),
      resolved.snapshot,
    );
    expect(merged.phases[1]?.events).toHaveLength(2);

    const match = buildMatchFromImportDraft(merged, resolved.snapshot, {
      matchId: 'match-shared-bridge-test',
      nowIso: '2026-04-12T15:00:00.000Z',
    });
    expect(match.id).toBe('match-shared-bridge-test');
    expect(match.players).toHaveLength(5);
    expect(match.events.length).toBe(4);
    expect(match.outcome?.winner).toBe('good');

    // Verify truncated JSON repair & vision provider config exports
    expect(repairTruncatedJson('{"title":"测试","players":[{"seat":1')).not.toBeNull();
    expect(VISION_PROVIDER_PRESETS.length).toBeGreaterThanOrEqual(5);
    expect(DEFAULT_VISION_IMPORT_CONFIG.apiKey).toBe('');
    expect(resolveChatCompletionsUrl('https://api.example.com/v1/')).toBe(
      'https://api.example.com/v1/chat/completions',
    );
    expect(isLikelyOverseasVisionEndpoint('openai', 'https://api.openai.com/v1')).toBe(true);
    expect(isLikelyOverseasVisionEndpoint('dashscope', DEFAULT_VISION_IMPORT_CONFIG.baseUrl)).toBe(false);
  });
});
