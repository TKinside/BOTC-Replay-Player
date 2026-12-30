import { describe, expect, it } from 'vitest';
import {
  FIELD_STATS_REPORT_OPTIONS,
  NO_ABILITY_STATUS_LABEL,
  addPlayerCustomStatusOverride,
  appendEvent,
  appendRecordSnippet,
  applyPlayerRoleChangeToMatch,
  buildCustomEffectSnippet,
  buildFieldStatsReport,
  composeAbilityChangeLogText,
  composeAnnounceWinnerSnippet,
  composeFieldStatsReportOption,
  composeGroupSubActionSnippet,
  composeMultiPlayerSharedActionText,
  composeRoleChangeLogText,
  createSampleMatch,
  customStatusKey,
  deriveLivePlayerStatuses,
  derivePlayerTimeline,
  formatRecordFinalText,
  getGlobalRecordActions,
  getGroupEntityOptions,
  getGroupSubActions,
  officialRoleLibrary,
  playerMentionToken,
  readMatchScriptGlobalQuickActions,
  removeMatchScriptGlobalQuickAction,
  removePlayerStatusOverride,
  renderCustomQuickActionTemplate,
  resolveGainedAbilityTags,
  resolveSeatRoles,
  toggleOnceAbilityOverride,
  upsertMatchScriptGlobalQuickAction,
} from './sharedEngine';

describe('beta.9 Web Screenshot 4 & 5 composer parity helpers', () => {
  it('builds all 5 field stats report options accurately from match state', () => {
    expect(FIELD_STATS_REPORT_OPTIONS.map((o) => o.id)).toEqual([
      'last-night-death-revive',
      'alive-count',
      'alive-players',
      'today-votes',
      'faction-summary',
    ]);

    const base = createSampleMatch({ locale: 'zh-CN', editionId: 'tb' });
    const latestPhase = base.phases[base.phases.length - 1]!;
    const p1 = base.players[0]!;
    const p2 = base.players[1]!;

    // Add a vote record in the latest phase so `today-votes` picks it up
    const withVote = appendEvent(base, {
      id: 'ev-vote-test',
      typeId: 'custom',
      phaseId: latestPhase.id,
      at: '2026-12-30T10:00:00.000Z',
      payload: {
        voteRecords: [{ voterIds: [p1.id, p2.id], nomineeId: p2.id, votes: 2 }],
      },
      text: `${playerMentionToken(p1.id)} 提名了 ${playerMentionToken(p2.id)}（2票，投票：${playerMentionToken(p1.id)}、${playerMentionToken(p2.id)}）。`,
    });

    const timeline = derivePlayerTimeline(withVote);
    const factionSummary = buildFieldStatsReport(
      withVote,
      timeline.latestPlayers,
      'zh-CN',
    );
    expect(factionSummary).toContain(`场上 ${withVote.players.length} 人`);

    const lastNight = composeFieldStatsReportOption(
      'last-night-death-revive',
      withVote,
      latestPhase.id,
      timeline.latestPlayers,
      'zh-CN',
    );
    expect(lastNight.length).toBeGreaterThan(0);

    const aliveCount = composeFieldStatsReportOption(
      'alive-count',
      withVote,
      latestPhase.id,
      timeline.latestPlayers,
      'zh-CN',
    );
    expect(aliveCount).toContain('存活');

    const alivePlayers = composeFieldStatsReportOption(
      'alive-players',
      withVote,
      latestPhase.id,
      timeline.latestPlayers,
      'zh-CN',
    );
    expect(alivePlayers).toContain('存活玩家');

    const todayVotes = composeFieldStatsReportOption(
      'today-votes',
      withVote,
      latestPhase.id,
      timeline.latestPlayers,
      'zh-CN',
    );
    expect(todayVotes).toContain(playerMentionToken(p1.id));
    expect(todayVotes).toContain(playerMentionToken(p2.id));

    const factionViaOption = composeFieldStatsReportOption(
      'faction-summary',
      withVote,
      latestPhase.id,
      timeline.latestPlayers,
      'zh-CN',
    );
    expect(factionViaOption).toBe(factionSummary);
  });

  it('exposes all 8 group/storyteller entities, global actions, and composes group/global snippets', () => {
    const entities = getGroupEntityOptions('zh-CN');
    expect(entities.map((e) => e.id)).toEqual([
      'all-players',
      'townsfolk',
      'minions',
      'outsiders',
      'demons',
      'good-players',
      'evil-players',
      'storyteller',
    ]);
    const minionsEntity = entities.find((e) => e.id === 'minions');
    expect(minionsEntity?.hint).toBe('小怪宝等行为');

    const minionActions = getGroupSubActions('minions', 'zh-CN');
    expect(minionActions.some((a) => a.id === 'minions-babysit')).toBe(true);

    const babysitSnippet = composeGroupSubActionSnippet(
      {
        groupId: 'minions',
        actionId: 'minions-babysit',
        actorMemberTokens: ['@#p7'],
        playerToken: '@#p8',
      },
      'zh-CN',
    );
    expect(babysitSnippet).toContain('爪牙们（@#p7）');
    expect(babysitSnippet).toContain('@#p8');
    expect(babysitSnippet).toContain('小怪宝');

    const globalActions = getGlobalRecordActions('zh-CN');
    expect(globalActions.map((a) => a.id)).toEqual([
      'announce-winner',
      'field-stats-report',
      'global-announcement',
    ]);

    expect(
      composeAnnounceWinnerSnippet(
        { optionId: 'custom-wins', customAlignment: '情侣' },
        'zh-CN',
      ),
    ).toBe('游戏结束，情侣阵营获胜');
    expect(
      composeAnnounceWinnerSnippet({ optionId: 'draw' }, 'zh-CN'),
    ).toBe('游戏结束，本局平局');

    const multiChoose = composeMultiPlayerSharedActionText({
      actorTokens: ['@#p1', '@#p2'],
      actionKind: 'choose',
      targetTokens: ['@#p3'],
      detail: '交换线索',
    });
    expect(multiChoose).toBe('@#p1、@#p2共同选择了@#p3（交换线索）');

    const multiDeath = composeMultiPlayerSharedActionText({
      actorTokens: ['@#p1', '@#p2'],
      actionKind: 'death',
      deathKind: 'died',
    });
    expect(multiDeath).toBe('@#p1、@#p2死亡了');
  });

  it('persists and renders script-global custom quick actions on match.script.meta', () => {
    const base = createSampleMatch({ locale: 'zh-CN', editionId: 'tb' });
    const added = upsertMatchScriptGlobalQuickAction(base, {
      id: 'qa-global-rule-1',
      label: '传奇触发',
      template: '说书人针对{target}触发了{text:规则效果}',
    });
    const list = readMatchScriptGlobalQuickActions(added);
    expect(list).toHaveLength(1);
    expect(list[0]?.label).toBe('传奇触发');

    const rendered = renderCustomQuickActionTemplate(list[0]!.template, {
      actorToken: '说书人',
      values: { target: 'p1', text: '延迟处决' },
      roles: added.script.roles,
      locale: 'zh-CN',
    });
    expect(rendered).toBe('说书人针对@#p1触发了延迟处决');

    const removed = removeMatchScriptGlobalQuickAction(added, 'qa-global-rule-1');
    expect(readMatchScriptGlobalQuickActions(removed)).toHaveLength(0);
  });

  it('composes role-change with cognitive override ("以为自己是…") and syncs both timeline and seat', () => {
    const base = createSampleMatch({ locale: 'zh-CN', editionId: 'tb' });
    const target = base.players[0]!;
    const drunkRole = officialRoleLibrary.getRoleSync('drunk', 'zh-CN')!;
    const empathRole = officialRoleLibrary.getRoleSync('empath', 'zh-CN')!;

    const snippet = composeRoleChangeLogText({
      actorToken: playerMentionToken(target.id),
      mode: 'role-and-alignment',
      roleMention: `@${empathRole.id}`,
      overrideRoleMention: `@${drunkRole.id}`,
      alignment: 'evil',
    });
    expect(snippet).toBe(
      `${playerMentionToken(target.id)}现在是邪恶阵营的@drunk（以为自己是@empath）`,
    );

    const syncedSeatMatch = applyPlayerRoleChangeToMatch(base, target.id, {
      roleId: empathRole.id,
      cognitiveOverrideRoleId: drunkRole.id,
      ensureRoles: [drunkRole, empathRole],
    });
    const updatedPlayer = syncedSeatMatch.players.find((p) => p.id === target.id)!;
    const resolved = resolveSeatRoles(
      updatedPlayer,
      syncedSeatMatch.script.roles,
      'zh-CN',
    );
    expect(resolved.mainRole?.id).toBe('empath');
    expect(resolved.overrideRole?.id).toBe('drunk');
    expect(resolved.trueRole?.id).toBe('drunk');

    // Also verify derivePlayerTimeline parses the emitted text cleanly
    const withEvent = appendEvent(base, {
      id: 'ev-role-change-override',
      typeId: 'custom',
      phaseId: base.phases[base.phases.length - 1]!.id,
      at: '2026-12-30T10:05:00.000Z',
      actorPlayerIds: [target.id],
      payload: {},
      text: formatRecordFinalText(snippet, true, 'zh-CN'),
    });
    const timeline = derivePlayerTimeline(withEvent);
    const latestSeat = timeline.latestPlayers.find((p) => p.id === target.id)!;
    expect(latestSeat.roleId).toBe('empath');
    expect(latestSeat.cognitiveOverrideRoleId).toBe('drunk');
    expect(latestSeat.alignment).toBe('evil');
  });

  it('composes ability gain & loss logs that update timeline ability tags and status sync', () => {
    const base = createSampleMatch({ locale: 'zh-CN', editionId: 'tb' });
    const target = base.players[0]!;
    const latestPhaseId = base.phases[base.phases.length - 1]!.id;

    const gainText = composeAbilityChangeLogText({
      actorToken: playerMentionToken(target.id),
      mode: 'gain-role',
      roleMention: '@poisoner',
    });
    expect(gainText).toBe(`${playerMentionToken(target.id)}获得了@poisoner的能力`);

    const withGain = appendEvent(base, {
      id: 'ev-gain-poisoner',
      typeId: 'custom',
      phaseId: latestPhaseId,
      at: '2026-12-30T10:10:00.000Z',
      actorPlayerIds: [target.id],
      payload: {},
      text: formatRecordFinalText(gainText, true, 'zh-CN'),
    });

    const gainTimeline = derivePlayerTimeline(withGain);
    const playerAfterGain = gainTimeline.latestPlayers.find(
      (p) => p.id === target.id,
    )!;
    const gainTags = resolveGainedAbilityTags(
      playerAfterGain.gainedAbilities,
      withGain.script.roles,
      'zh-CN',
    );
    expect(gainTags.some((t) => t.role?.id === 'poisoner')).toBe(true);

    const loseOwnText = composeAbilityChangeLogText({
      actorToken: playerMentionToken(target.id),
      mode: 'lose-own',
    });
    const loseAllText = composeAbilityChangeLogText({
      actorToken: playerMentionToken(target.id),
      mode: 'lose-all',
    });
    const withLosses = appendEvent(
      appendEvent(withGain, {
        id: 'ev-lose-own',
        typeId: 'custom',
        phaseId: latestPhaseId,
        at: '2026-12-30T10:11:00.000Z',
        actorPlayerIds: [target.id],
        payload: {},
        text: formatRecordFinalText(loseOwnText, true, 'zh-CN'),
      }),
      {
        id: 'ev-lose-all',
        typeId: 'custom',
        phaseId: latestPhaseId,
        at: '2026-12-30T10:12:00.000Z',
        actorPlayerIds: [target.id],
        payload: {},
        text: formatRecordFinalText(loseAllText, true, 'zh-CN'),
      },
    );

    const lossTimeline = derivePlayerTimeline(withLosses);
    const playerAfterLoss = lossTimeline.latestPlayers.find(
      (p) => p.id === target.id,
    )!;
    expect(
      resolveGainedAbilityTags(
        playerAfterLoss.gainedAbilities,
        withLosses.script.roles,
        'zh-CN',
      ),
    ).toHaveLength(0);

    const statusSync = deriveLivePlayerStatuses(withLosses, lossTimeline);
    expect(
      statusSync.byPlayerId.get(target.id)?.customStatuses.includes(
        NO_ABILITY_STATUS_LABEL,
      ),
    ).toBe(true);
  });

  it('formats period-ending toggle cleanly and exposes pure status/effect helpers', () => {
    expect(formatRecordFinalText('说书人宣布天亮了', true, 'zh-CN')).toBe(
      '说书人宣布天亮了。',
    );
    expect(formatRecordFinalText('说书人宣布天亮了', false, 'zh-CN')).toBe(
      '说书人宣布天亮了',
    );
    expect(formatRecordFinalText('说书人宣布天亮了。', true, 'zh-CN')).toBe(
      '说书人宣布天亮了。',
    );
    expect(formatRecordFinalText('发生了什么？', true, 'zh-CN')).toBe(
      '发生了什么？',
    );
    expect(appendRecordSnippet('1号选择了2号', '2号中毒了', 'zh-CN')).toBe(
      '1号选择了2号，2号中毒了',
    );

    const base = createSampleMatch({ locale: 'zh-CN', editionId: 'tb' });
    const p1 = base.players[0]!;
    const sync = deriveLivePlayerStatuses(base);
    const added = addPlayerCustomStatusOverride(base, sync, p1.id, '受保护');
    expect(added[p1.id]?.[customStatusKey('受保护')]?.active).toBe(true);

    const removed = removePlayerStatusOverride(
      { ...base, meta: { ...(base.meta ?? {}), playerStatusOverrides: added } },
      sync,
      p1.id,
      customStatusKey('受保护'),
    );
    expect(removed[p1.id]?.[customStatusKey('受保护')]).toBeUndefined();

    const onceToggled = toggleOnceAbilityOverride(base, p1.id, 'main', false, false);
    expect(onceToggled[p1.id]?.['once-used:main']?.active).toBe(true);

    const customEffect = buildCustomEffectSnippet(
      {
        kind: 'custom-effect',
        checkboxLabel: '交换角色',
        effectIcon: 'role-change',
        effectTemplate: { kind: 'swap-roles', withPoison: true },
      },
      { actorToken: '@#p1', targetTokens: ['@#p2'], locale: 'zh-CN' },
    );
    expect(customEffect).toContain('@#p1与@#p2交换了角色和阵营');
  });
});
