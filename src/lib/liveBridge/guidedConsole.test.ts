import { describe, expect, it } from 'vitest'
import { officialRoleLibrary } from '@/adapters/script'
import type { Match, Phase, Player, RoleDef } from '@/domain'
import { computeRoleTruthHint } from '@/lib/abilityTruthHelper'
import { playerMentionToken } from '@/lib/customTextCompose'
import { derivePlayerTimeline } from '@/lib/playerTimeline'
import {
  appendRecordSnippet,
  composeChooseSnippet,
  composeDeathReviveSnippet,
  composeLearnSnippet,
  composeRoleChangeSnippet,
  composeStatusAnomalySnippet,
  formatRecordFinalText,
} from '@/ui/lib/playerRecordActions'
import {
  DEFAULT_GUIDED_DEDUPE_WINDOW_MS,
  aggregateChatTurnsToPendingCards,
  applyTruthPrefillToDraft,
  buildGuidedHudSyncState,
  buildGuidedItemForAnyPlayer,
  buildGuidedItemForPlayer,
  buildGuidedPhaseQueue,
  buildGuidedPromptMessage,
  buildNight1SetupActions,
  buildSyncReviewItemsFromSeatDiff,
  classifySuggestionSlotMeta,
  composeGuidedActionOutput,
  composeNight1SetupLogInput,
  createInitialGuidedDraft,
  detectMissingNightInfoCards,
  findNextPriorityUnsettledPlayerId,
  formatReadableHudLogPreview,
  parseGuidedPlayerReply,
  resolveGuidedPromptRecipientIds,
  resolveHudQuickMentions,
  shouldSuppressDuplicateSeatDiff,
  translateBridgeSeatDiff,
  type GuidedStatusCommitRecord,
} from './index'

function makeTbMatch(overrides?: Partial<Match>): Match {
  const script = officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN')
  const players: Player[] = [
    { id: 'p1', seatIndex: 0, name: 'Alice', roleId: 'washerwoman' },
    { id: 'p2', seatIndex: 1, name: 'Bob', roleId: 'empath' },
    { id: 'p3', seatIndex: 2, name: 'Carol', roleId: 'fortuneteller' },
    { id: 'p4', seatIndex: 3, name: 'Dave', roleId: 'poisoner' },
    { id: 'p5', seatIndex: 4, name: 'Eve', roleId: 'imp' },
    { id: 'p6', seatIndex: 5, name: 'Frank', roleId: 'undertaker' },
    {
      id: 'p7',
      seatIndex: 6,
      name: 'Grace',
      roleId: 'fortuneteller',
      cognitiveOverrideRoleId: 'drunk',
    },
    { id: 'p8', seatIndex: 7, name: 'Heidi', roleId: 'chef' },
  ]
  const phases: Phase[] = [
    { id: 'ph-setup', kind: 'setup', index: 0, label: '准备阶段' },
    { id: 'ph-n1', kind: 'night', index: 1, label: '第 1 夜' },
    { id: 'ph-d1', kind: 'day', index: 1, label: '第 1 天' },
    { id: 'ph-n2', kind: 'night', index: 2, label: '第 2 夜' },
  ]
  return {
    schemaVersion: 1,
    id: 'match-guided-tb',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    title: 'TB Guided Console Test',
    script,
    settings: {
      showPrepPhase: true,
      showSeatNumbers: true,
      allowAliases: false,
    },
    players,
    phases,
    events: [],
    perspective: 'storyteller-omniscient',
    ...overrides,
  }
}

function makeBmrMatch(): Match {
  const script = officialRoleLibrary.buildEditionSnapshot('bmr', 'zh-CN')
  const players: Player[] = [
    { id: 'p1', seatIndex: 0, name: 'GambleP', roleId: 'gambler' },
    { id: 'p2', seatIndex: 1, name: 'GossipP', roleId: 'gossip' },
    { id: 'p3', seatIndex: 2, name: 'ZombuulP', roleId: 'zombuul' },
  ]
  const phases: Phase[] = [
    { id: 'ph-n1', kind: 'night', index: 1, label: '第 1 夜' },
    { id: 'ph-d1', kind: 'day', index: 1, label: '第 1 天' },
    { id: 'ph-n2', kind: 'night', index: 2, label: '第 2 夜' },
  ]
  return {
    schemaVersion: 1,
    id: 'match-guided-bmr',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    script,
    settings: {
      showPrepPhase: true,
      showSeatNumbers: true,
      allowAliases: false,
    },
    players,
    phases,
    events: [],
    perspective: 'storyteller-omniscient',
  }
}

function makeSnvMatch(): Match {
  const script = officialRoleLibrary.buildEditionSnapshot('snv', 'zh-CN')
  const players: Player[] = [
    { id: 'p1', seatIndex: 0, name: 'PitHagP', roleId: 'pithag' },
    { id: 'p2', seatIndex: 1, name: 'SavantP', roleId: 'savant' },
    { id: 'p3', seatIndex: 2, name: 'PhiloP', roleId: 'philosopher' },
    { id: 'p4', seatIndex: 3, name: 'ClockP', roleId: 'clockmaker' },
    { id: 'p5', seatIndex: 4, name: 'FangGuP', roleId: 'fanggu' },
  ]
  const phases: Phase[] = [
    { id: 'ph-n1', kind: 'night', index: 1, label: '第 1 夜' },
    { id: 'ph-d1', kind: 'day', index: 1, label: '第 1 天' },
    { id: 'ph-n2', kind: 'night', index: 2, label: '第 2 夜' },
  ]
  return {
    schemaVersion: 1,
    id: 'match-guided-snv',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    script,
    settings: {
      showPrepPhase: true,
      showSeatNumbers: true,
      allowAliases: false,
    },
    players,
    phases,
    events: [],
    perspective: 'storyteller-omniscient',
  }
}

describe('guidedConsole Fortune Teller full bidirectional cycle & byte-for-byte parity', () => {
  it('runs send_prompt -> chatter -> 3 5 -> mind-change 3 6 -> truth recompute -> exact commit parity', () => {
    const match = makeTbMatch()
    const n1 = match.phases[1]!
    const players = derivePlayerTimeline(match).latestPlayers
    const queue = buildGuidedPhaseQueue(match, n1, { locale: 'zh-CN' })

    const ftItem = queue.find((q) => q.playerId === 'p3')!
    expect(ftItem).toBeDefined()
    expect(ftItem.archetype).toBe('bidirectional_qa')

    let draft = createInitialGuidedDraft(ftItem, 'zh-CN')
    const suggestion = ftItem.suggestions.find((s) => s.id === draft.actionId)!
    const prompt = buildGuidedPromptMessage(ftItem, suggestion, 'zh-CN')
    expect(prompt).toBe('请选择两名玩家')
    expect(prompt.length).toBeLessThanOrEqual(220)

    const slotMeta = ftItem.slotMetaByActionId[draft.actionId]!

    // Step 1: Chatter does not corrupt slots
    const chatterRes = parseGuidedPlayerReply('等下我看看', {
      players,
      roles: match.script.roles,
      slotMeta,
      locale: 'zh-CN',
    })
    expect(chatterRes.kind).toBe('chatter')
    expect(draft.selectedTargetIds).toEqual([])

    // Step 2: Player sends "3 5" -> Carol (p3) & Eve (p5, Imp)
    const firstPick = parseGuidedPlayerReply('3 5', {
      players,
      roles: match.script.roles,
      slotMeta,
      locale: 'zh-CN',
    })
    expect(firstPick.kind).toBe('slots')
    if (firstPick.kind === 'slots') {
      expect(firstPick.targetPlayerIds).toEqual(['p3', 'p5'])
      draft = { ...draft, selectedTargetIds: firstPick.targetPlayerIds ?? [] }
    }

    // Truth hint with [p3, p5] detects Demon (Eve) -> Yes
    const truthWithImp = computeRoleTruthHint(
      {
        match,
        phase: n1,
        actorPlayer: ftItem.player,
        actorRole: ftItem.role,
        allPlayers: players,
        selectedTargetIds: draft.selectedTargetIds,
        locale: 'zh-CN',
      },
      'zh-CN',
    )
    expect(truthWithImp?.prefill).toEqual({ kind: 'yes-no', yesNo: 'yes' })

    // Step 3: Player changes mind: "算了换 3 6" -> overwrite with [p3, p6]
    const overwritePick = parseGuidedPlayerReply('算了换 3 6', {
      players,
      roles: match.script.roles,
      slotMeta,
      locale: 'zh-CN',
    })
    expect(overwritePick.kind).toBe('slots')
    if (overwritePick.kind === 'slots') {
      expect(overwritePick.overwrite).toBe(true)
      expect(overwritePick.targetPlayerIds).toEqual(['p3', 'p6'])
      draft = { ...draft, selectedTargetIds: overwritePick.targetPlayerIds ?? [] }
    }

    // Truth hint recomputes for [p3, p6] (no Demon) -> No
    const truthNoImp = computeRoleTruthHint(
      {
        match,
        phase: n1,
        actorPlayer: ftItem.player,
        actorRole: ftItem.role,
        allPlayers: players,
        selectedTargetIds: draft.selectedTargetIds,
        locale: 'zh-CN',
      },
      'zh-CN',
    )
    expect(truthNoImp?.prefill).toEqual({ kind: 'yes-no', yesNo: 'no' })

    // Step 4: ST commits Yes (e.g. Red Herring on seat 6) -> assert EXACT byte-for-byte parity
    draft = { ...draft, yesNo: 'yes' }
    const output = composeGuidedActionOutput({
      match,
      phase: n1,
      item: ftItem,
      draft,
      locale: 'zh-CN',
    })

    const expectedOfficial = formatRecordFinalText(
      appendRecordSnippet(
        composeChooseSnippet(
          {
            actorName: playerMentionToken('p3'),
            optionId: 'choose-players',
            targetNames: [playerMentionToken('p3'), playerMentionToken('p6')],
          },
          'zh-CN',
        ),
        composeLearnSnippet(
          {
            actorName: '',
            optionId: 'learn-yes-no',
            yesNo: 'yes',
          },
          'zh-CN',
        ),
        'zh-CN',
      ),
      true,
      'zh-CN',
    )

    expect(output.canCommit).toBe(true)
    expect(output.logText).toBe(expectedOfficial)
    expect(output.logText).toBe('@#p3选择了@#p3、@#p6，得知了：「是」。')
    expect(output.eventInput.payload.logIcons).toEqual(['choose', 'learn'])
    expect(output.eventInput.actorPlayerIds).toEqual(['p3'])
    expect(output.eventInput.targetPlayerIds).toEqual(['p3', 'p6'])
    expect(output.playerReplyText.length).toBeLessThanOrEqual(220)
    expect(output.playerReplyText).toContain('是')
  })
})

describe('guidedConsole role archetypes, format parity & dedupe window', () => {
  it('formats Washerwoman, Empath, and Undertaker with exact playerRecordActions parity', () => {
    const match = makeTbMatch({
      events: [
        {
          id: 'ev-exec-dave',
          typeId: 'execution',
          phaseId: 'ph-d1',
          at: '2026-01-01T00:05:00.000Z',
          targetPlayerIds: ['p4'],
          payload: {},
          statusApply: [{ playerId: 'p4', statusId: 'dead', op: 'add' }],
          text: '@#p4被处决了。',
        },
      ],
    })
    const n1 = match.phases[1]!
    const n2 = match.phases[3]!
    const players = derivePlayerTimeline(match).latestPlayers

    // Washerwoman (learn-two-players-role)
    const wwItem = buildGuidedItemForPlayer(match, n1, players[0]!, { locale: 'zh-CN' })
    const wwDraft = {
      ...createInitialGuidedDraft(wwItem, 'zh-CN'),
      selectedTargetIds: ['p2', 'p3'],
      selectedRoleId: 'empath',
    }
    const wwOut = composeGuidedActionOutput({
      match,
      phase: n1,
      item: wwItem,
      draft: wwDraft,
      locale: 'zh-CN',
    })
    const wwExpected = formatRecordFinalText(
      composeLearnSnippet(
        {
          actorName: playerMentionToken('p1'),
          optionId: 'learn-two-players-role',
          targetNames: [playerMentionToken('p2'), playerMentionToken('p3')],
          roleNames: ['@共情者'],
        },
        'zh-CN',
      ),
      true,
      'zh-CN',
    )
    expect(wwOut.logText).toBe(wwExpected)
    expect(wwOut.logText).toBe('@#p1得知了：@#p2和@#p3之一是@共情者。')
    expect(wwOut.eventInput.payload.logIcons).toEqual(['learn'])

    // Empath (learn-number with suffix & without suffix)
    const empItem = buildGuidedItemForPlayer(match, n1, players[1]!, { locale: 'zh-CN' })
    const empBaseDraft = createInitialGuidedDraft(empItem, 'zh-CN')
    const empWithSuffix = composeGuidedActionOutput({
      match,
      phase: n1,
      item: empItem,
      draft: { ...empBaseDraft, numberValue: '1', numberSuffix: '名邪恶玩家' },
      locale: 'zh-CN',
    })
    expect(empWithSuffix.logText).toBe(
      formatRecordFinalText(
        composeLearnSnippet(
          {
            actorName: playerMentionToken('p2'),
            optionId: 'learn-number',
            numberValue: '1',
            numberSuffix: '名邪恶玩家',
          },
          'zh-CN',
        ),
        true,
        'zh-CN',
      ),
    )

    const empNoSuffix = composeGuidedActionOutput({
      match,
      phase: n1,
      item: empItem,
      draft: { ...empBaseDraft, numberValue: '1', numberSuffix: '' },
      locale: 'zh-CN',
    })
    expect(empNoSuffix.logText).toBe('@#p2得知了一个数字：1。')

    // Undertaker (learn-player-is-role)
    const utItem = buildGuidedItemForPlayer(match, n2, players[5]!, { locale: 'zh-CN' })
    const utDraft = applyTruthPrefillToDraft(
      createInitialGuidedDraft(utItem, 'zh-CN'),
      utItem.truthHint,
    )
    const utOut = composeGuidedActionOutput({
      match,
      phase: n2,
      item: utItem,
      draft: utDraft,
      locale: 'zh-CN',
    })
    const utExpected = formatRecordFinalText(
      composeLearnSnippet(
        {
          actorName: playerMentionToken('p6'),
          optionId: 'learn-player-is-role',
          targetNames: [playerMentionToken('p4')],
          roleNames: ['@投毒者'],
        },
        'zh-CN',
      ),
      true,
      'zh-CN',
    )
    expect(utOut.logText).toBe(utExpected)
    expect(utOut.logText).toBe('@#p6得知了：@#p4是@投毒者。')
  })

  it('formats Poisoner & Imp with statusApply and suppresses duplicate passive seat diffs within 20s', () => {
    const match = makeTbMatch()
    const n1 = match.phases[1]!
    const n2 = match.phases[3]!
    const players = derivePlayerTimeline(match).latestPlayers

    // Poisoner
    const poisItem = buildGuidedItemForPlayer(match, n1, players[3]!, { locale: 'zh-CN' })
    const poisDraft = {
      ...createInitialGuidedDraft(poisItem, 'zh-CN'),
      selectedTargetIds: ['p2'],
    }
    const poisOut = composeGuidedActionOutput({
      match,
      phase: n1,
      item: poisItem,
      draft: poisDraft,
      locale: 'zh-CN',
    })
    const poisExpected = formatRecordFinalText(
      appendRecordSnippet(
        composeChooseSnippet(
          {
            actorName: playerMentionToken('p4'),
            optionId: 'choose-players',
            targetNames: [playerMentionToken('p2')],
          },
          'zh-CN',
        ),
        composeStatusAnomalySnippet(
          { actorName: playerMentionToken('p2'), optionId: 'poisoned' },
          'zh-CN',
        ),
        'zh-CN',
      ),
      true,
      'zh-CN',
    )
    expect(poisOut.logText).toBe(poisExpected)
    expect(poisOut.logText).toBe('@#p4选择了@#p2，@#p2中毒了。')
    expect(poisOut.eventInput.payload.logIcons).toEqual([
      'choose',
      'poison-drunk',
    ])
    expect(poisOut.statusApply).toEqual([
      { playerId: 'p2', statusId: 'poisoned', op: 'add' },
    ])

    // Duplicate passive seat diff suppression within 20s window
    const commits: GuidedStatusCommitRecord[] = [
      { committedAtMs: 10_000, patches: poisOut.statusApply },
    ]
    const passiveInputs = translateBridgeSeatDiff(
      {
        kind: 'seat_state_diff',
        seq: 50,
        sessionNonce: 's1',
        occurredAt: '2026-01-01T00:00:15.000Z',
        seatIndex: 1,
        playerName: 'Bob',
        addedReminders: [{ role: 'poisoner', name: '中毒' }],
      },
      { match, locale: 'zh-CN' },
    )
    expect(DEFAULT_GUIDED_DEDUPE_WINDOW_MS).toBe(20_000)
    expect(
      shouldSuppressDuplicateSeatDiff(passiveInputs[0]!, commits, 25_000),
    ).toBe(true)
    expect(
      shouldSuppressDuplicateSeatDiff(passiveInputs[0]!, commits, 30_001),
    ).toBe(false)

    // Imp kill
    const impItem = buildGuidedItemForPlayer(match, n2, players[4]!, { locale: 'zh-CN' })
    const impDraft = {
      ...createInitialGuidedDraft(impItem, 'zh-CN'),
      selectedTargetIds: ['p2'],
    }
    const impOut = composeGuidedActionOutput({
      match,
      phase: n2,
      item: impItem,
      draft: impDraft,
      locale: 'zh-CN',
    })
    const impExpected = formatRecordFinalText(
      appendRecordSnippet(
        composeChooseSnippet(
          {
            actorName: playerMentionToken('p5'),
            optionId: 'choose-players',
            targetNames: [playerMentionToken('p2')],
          },
          'zh-CN',
        ),
        composeDeathReviveSnippet(
          { actorName: playerMentionToken('p2'), optionId: 'died' },
          'zh-CN',
        ),
        'zh-CN',
      ),
      true,
      'zh-CN',
    )
    expect(impOut.logText).toBe(impExpected)
    expect(impOut.logText).toBe('@#p5选择了@#p2，@#p2死亡了。')
    expect(impOut.statusApply).toEqual([
      { playerId: 'p2', statusId: 'dead', op: 'add' },
    ])
  })

  it('handles Gambler, Pit-Hag, and Philosopher decline ("不选") cleanly', () => {
    // Gambler (BMR)
    const bmr = makeBmrMatch()
    const bmrN2 = bmr.phases[2]!
    const bmrPlayers = derivePlayerTimeline(bmr).latestPlayers
    const gamblerItem = buildGuidedItemForPlayer(bmr, bmrN2, bmrPlayers[0]!, {
      locale: 'zh-CN',
    })
    const gamblerBase = createInitialGuidedDraft(gamblerItem, 'zh-CN')

    // Wrong guess: guesses p2 (Gossip) is Zombuul -> Gambler dies
    const gamblerWrong = composeGuidedActionOutput({
      match: bmr,
      phase: bmrN2,
      item: gamblerItem,
      draft: {
        ...gamblerBase,
        selectedTargetIds: ['p2'],
        selectedRoleId: 'zombuul',
      },
      locale: 'zh-CN',
    })
    expect(gamblerWrong.logText).toBe('@#p1选择了@#p2和@僵怖，@#p1死亡了。')
    expect(gamblerWrong.statusApply).toEqual([
      { playerId: 'p1', statusId: 'dead', op: 'add' },
    ])

    // Right guess: guesses p2 is Gossip -> no death
    const gamblerRight = composeGuidedActionOutput({
      match: bmr,
      phase: bmrN2,
      item: gamblerItem,
      draft: {
        ...gamblerBase,
        selectedTargetIds: ['p2'],
        selectedRoleId: 'gossip',
      },
      locale: 'zh-CN',
    })
    expect(gamblerRight.logText).toBe('@#p1选择了@#p2和@造谣者。')
    expect(gamblerRight.statusApply).toEqual([])

    // Pit-Hag (SnV): not-in-play role changes target; in-play role does not change target
    const snv = makeSnvMatch()
    const snvN2 = snv.phases[2]!
    const snvPlayers = derivePlayerTimeline(snv).latestPlayers
    const pitHagItem = buildGuidedItemForPlayer(snv, snvN2, snvPlayers[0]!, {
      locale: 'zh-CN',
    })
    const pitHagOut = composeGuidedActionOutput({
      match: snv,
      phase: snvN2,
      item: pitHagItem,
      draft: {
        ...createInitialGuidedDraft(pitHagItem, 'zh-CN'),
        selectedTargetIds: ['p2'],
        selectedRoleId: 'dreamer',
      },
      locale: 'zh-CN',
    })
    const pitHagExpected = formatRecordFinalText(
      appendRecordSnippet(
        composeChooseSnippet(
          {
            actorName: playerMentionToken('p1'),
            optionId: 'choose-player-and-role',
            targetNames: [playerMentionToken('p2')],
            roleName: '@筑梦师',
          },
          'zh-CN',
        ),
        composeRoleChangeSnippet(
          {
            actorName: playerMentionToken('p2'),
            optionId: 'role-only',
            roleName: '@筑梦师',
          },
          'zh-CN',
        ),
        'zh-CN',
      ),
      true,
      'zh-CN',
    )
    expect(pitHagOut.logText).toBe(pitHagExpected)
    expect(pitHagOut.logText).toBe('@#p1选择了@#p2和@筑梦师，@#p2现在是@筑梦师。')
    expect(pitHagOut.playerReplyText).toBe('你现在是：筑梦师')
    expect(pitHagOut.replyRecipientPlayerIds).toEqual(['p2'])
    expect(pitHagOut.effectiveAlsoSendReply).toBe(true)

    const pitHagInPlay = composeGuidedActionOutput({
      match: snv,
      phase: snvN2,
      item: pitHagItem,
      draft: {
        ...createInitialGuidedDraft(pitHagItem, 'zh-CN'),
        selectedTargetIds: ['p2'],
        selectedRoleId: 'clockmaker',
      },
      locale: 'zh-CN',
    })
    expect(pitHagInPlay.logText).toBe('@#p1选择了@#p2和@钟表匠。')
    expect(pitHagInPlay.playerReplyText).toBe('收到')
    expect(pitHagInPlay.replyRecipientPlayerIds).toBeUndefined()
    expect(pitHagInPlay.effectiveAlsoSendReply).toBe(false)

    // Philosopher decline ("不选")
    const philoItem = buildGuidedItemForPlayer(snv, snvN2, snvPlayers[2]!, {
      locale: 'zh-CN',
    })
    const philoDraft = createInitialGuidedDraft(philoItem, 'zh-CN')
    const declineParsed = parseGuidedPlayerReply('不选', {
      players: snvPlayers,
      roles: snv.script.roles,
      slotMeta: philoItem.slotMetaByActionId[philoDraft.actionId]!,
      locale: 'zh-CN',
    })
    expect(declineParsed.kind).toBe('decline')

    const philoDeclineOut = composeGuidedActionOutput({
      match: snv,
      phase: snvN2,
      item: philoItem,
      draft: { ...philoDraft, declined: true },
      locale: 'zh-CN',
    })
    expect(philoDeclineOut.logText).toBe('@#p3没有选择任何玩家。')
    expect(philoDeclineOut.eventInput.payload.logIcons).toEqual(['choose'])
    expect(philoDeclineOut.canCommit).toBe(true)
  })

  it('parses Chinese seat numerals, respects Drunk cognitive override, and builds HUD sync state', () => {
    const match = makeTbMatch()
    const n1 = match.phases[1]!
    const players = derivePlayerTimeline(match).latestPlayers
    const queue = buildGuidedPhaseQueue(match, n1, { locale: 'zh-CN' })

    // Drunk (Grace, p7) wakes on perceived Fortune Teller role with interference warning
    const drunkItem = queue.find((q) => q.playerId === 'p7')!
    expect(drunkItem).toBeDefined()
    expect(drunkItem.roleId).toBe('fortuneteller')
    expect(drunkItem.trueRoleName).toBe('酒鬼')
    expect(drunkItem.isImpaired).toBe(true)
    expect(
      drunkItem.truthHint?.interferenceWarnings.some((w) => w.includes('酒鬼')),
    ).toBe(true)

    const draft = createInitialGuidedDraft(drunkItem, 'zh-CN')
    // Prompt MUST NOT leak cognitive override trueRole ("酒鬼")
    expect(draft.promptText).not.toContain('酒鬼')
    expect(draft.promptText).toBe('请选择两名玩家')

    // Chinese numeral parsing: "三号和五号"
    const zhParsed = parseGuidedPlayerReply('三号和五号', {
      players,
      roles: match.script.roles,
      slotMeta: drunkItem.slotMetaByActionId[draft.actionId]!,
      locale: 'zh-CN',
    })
    expect(zhParsed.kind).toBe('slots')
    if (zhParsed.kind === 'slots') {
      expect(zhParsed.targetPlayerIds).toEqual(['p3', 'p5'])
    }

    // Rule question mentioning a seat stays chatter
    const ruleQ = parseGuidedPlayerReply('请问三号算不算恶魔？', {
      players,
      roles: match.script.roles,
      slotMeta: drunkItem.slotMetaByActionId[draft.actionId]!,
      locale: 'zh-CN',
    })
    expect(ruleQ).toMatchObject({
      kind: 'chatter',
      reason: 'question_or_rule_veto',
    })

    // HUD sync state
    const hudState = buildGuidedHudSyncState({
      match,
      phase: n1,
      queue,
      activeItem: drunkItem,
      activeDraft: { ...draft, selectedTargetIds: ['p3', 'p5'], yesNo: 'no' },
      connected: true,
      directConnected: true,
      passivePendingCount: 2,
      locale: 'zh-CN',
    })
    expect(hudState.version).toBe(1)
    expect(hudState.active?.trueRoleName).toBe('酒鬼')
    expect(hudState.active?.truthInterference?.some((w) => w.includes('酒鬼'))).toBe(true)
    expect(hudState.active?.logPreviewText).not.toMatch(/@#/)
    expect(hudState.active?.logPreviewText).toBe(
      'Grace(占卜师)选择了Carol(占卜师)、Eve(小恶魔)，得知了：「否」。',
    )
    expect(hudState.active?.canCommit).toBe(true)
    expect(hudState.seats).toHaveLength(8)
    expect(hudState.passivePendingCount).toBe(2)

    // Verify UUID-style player IDs and color wrappers are rendered cleanly in HUD preview
    // while committed composeGuidedActionOutput().logText keeps raw `@#player-...` tokens
    const uuidMatch = makeTbMatch({
      players: [
        {
          id: 'player-8a108904-3185-4474-bfc2-d0a62676976c',
          seatIndex: 0,
          name: 'Alice',
          roleId: 'fortuneteller',
        },
        {
          id: 'player-db488ee9-1111-4222-8333-444455556666',
          seatIndex: 1,
          name: 'Bob',
          roleId: 'empath',
        },
        {
          id: 'player-99887766-aaaa-4bbb-8ccc-ddddeeeeffff',
          seatIndex: 2,
          name: 'UnassignedSeat',
        },
      ],
    })
    const uuidN1 = uuidMatch.phases[1]!
    const uuidQueue = buildGuidedPhaseQueue(uuidMatch, uuidN1, { locale: 'zh-CN' })
    const uuidFt = uuidQueue.find(
      (q) => q.playerId === 'player-8a108904-3185-4474-bfc2-d0a62676976c',
    )!
    const uuidDraft = {
      ...createInitialGuidedDraft(uuidFt, 'zh-CN'),
      selectedTargetIds: [
        'player-db488ee9-1111-4222-8333-444455556666',
        'player-99887766-aaaa-4bbb-8ccc-ddddeeeeffff',
      ],
      yesNo: 'yes' as const,
    }
    const uuidOut = composeGuidedActionOutput({
      match: uuidMatch,
      phase: uuidN1,
      item: uuidFt,
      draft: uuidDraft,
      locale: 'zh-CN',
    })
    expect(uuidOut.logText).toContain('@#player-8a108904-3185-4474-bfc2-d0a62676976c')
    expect(uuidOut.eventInput.text).toBe(uuidOut.logText)

    const uuidHud = buildGuidedHudSyncState({
      match: uuidMatch,
      phase: uuidN1,
      queue: uuidQueue,
      activeItem: uuidFt,
      activeDraft: uuidDraft,
      connected: true,
      directConnected: true,
      passivePendingCount: 0,
      locale: 'zh-CN',
    })
    expect(uuidHud.active?.logPreviewText).not.toContain('@#player-')
    expect(uuidHud.active?.logPreviewText).toBe(
      'Alice(占卜师)选择了Bob(共情者)、UnassignedSeat，得知了：「是」。',
    )
    expect(
      formatReadableHudLogPreview(
        '[#DC2626|死亡]：@#player-db488ee9-1111-4222-8333-444455556666死亡了。',
        derivePlayerTimeline(uuidMatch).latestPlayers,
        uuidMatch.script.roles,
        'zh-CN',
      ),
    ).toBe('死亡：Bob(共情者)死亡了。')

    // Day queue includes Savant in SnV
    const snv = makeSnvMatch()
    const dayQueue = buildGuidedPhaseQueue(snv, snv.phases[1]!, { locale: 'zh-CN' })
    expect(dayQueue.map((q) => q.playerId)).toContain('p2')
  })

  it('leaves playerReplyText empty when choose-players without followUp has 0 targets', () => {
    const match = makeTbMatch({
      players: [
        { id: 'p1', seatIndex: 0, name: 'Alice', roleId: 'poisoner' },
        { id: 'p2', seatIndex: 1, name: 'Bob', roleId: 'empath' },
      ],
    })
    const n1 = match.phases[1]!
    const queue = buildGuidedPhaseQueue(match, n1, { locale: 'zh-CN' })
    const baseItem = queue.find((q) => q.playerId === 'p1')!
    const chooseOnlySuggestion = {
      id: 'test-choose-only',
      label: '选择 2 名玩家',
      hint: '',
      icon: 'choose' as const,
      action: {
        kind: 'choose-players' as const,
        expectedCount: 2,
      },
    }
    const item = {
      ...baseItem,
      suggestions: [chooseOnlySuggestion],
    }
    const draft = {
      ...createInitialGuidedDraft(item, 'zh-CN', chooseOnlySuggestion.id),
      selectedTargetIds: [],
    }
    const out = composeGuidedActionOutput({
      match,
      phase: n1,
      item,
      draft,
      locale: 'zh-CN',
    })
    expect(out.canCommit).toBe(false)
    expect(out.playerReplyText).toBe('')
    expect(out.playerReplyText).not.toContain('已收到你的选择：。')
  })

  it('populates Sync v2 HUD fields (syncMode, isSeated, syncReviewItems, passiveChatCards, passivePendingCount)', () => {
    const match = makeTbMatch()
    const n1 = match.phases[1]!
    const queue = buildGuidedPhaseQueue(match, n1, { locale: 'zh-CN' })
    const drunkItem = queue.find((q) => q.playerId === 'p7')!
    const draft = createInitialGuidedDraft(drunkItem, 'zh-CN')

    const reviewRes = buildSyncReviewItemsFromSeatDiff(
      {
        kind: 'seat_state_diff',
        seq: 80,
        sessionNonce: 's1',
        occurredAt: '2026-01-01T00:05:00.000Z',
        seatIndex: 1,
        playerName: 'Bob',
        isDead: true,
        prevIsDead: false,
      },
      match,
      n1.id,
      [],
      50_000,
      'zh-CN',
    )
    const passiveChatRes = aggregateChatTurnsToPendingCards(
      [
        {
          kind: 'st_chat_message',
          seq: 81,
          sessionNonce: 's1',
          occurredAt: '2026-01-01T00:05:10.000Z',
          playerId: 'p2',
          seatIndex: 1,
          playerName: 'Bob',
          direction: 'st_to_player',
          senderName: 'ST',
          text: '1',
        },
      ],
      { match, phase: n1, locale: 'zh-CN' },
    )
    const v2Hud = buildGuidedHudSyncState({
      match,
      phase: n1,
      queue,
      activeItem: drunkItem,
      activeDraft: draft,
      connected: true,
      directConnected: true,
      syncMode: 'setup_calibration',
      seatOccupancyByPlayerId: {
        p1: { grimoirePlayerId: 'g1', isSeated: true },
        p7: { grimoirePlayerId: '', isSeated: false },
      },
      syncReviewItems: reviewRes.items,
      passiveChatCards: passiveChatRes.pendingCards,
      locale: 'zh-CN',
    })
    expect(v2Hud.version).toBe(1)
    expect(v2Hud.syncMode).toBe('setup_calibration')
    expect(v2Hud.seats.find((s) => s.id === 'p1')?.isSeated).toBe(true)
    expect(v2Hud.seats.find((s) => s.id === 'p7')?.isSeated).toBe(false)
    expect(v2Hud.queue.find((q) => q.playerId === 'p7')?.isSeated).toBe(false)
    expect(v2Hud.syncReviewItems).toHaveLength(1)
    expect(v2Hud.passiveChatCards).toHaveLength(1)
    expect(v2Hud.passiveChatCards?.[0]?.suggestedText).not.toContain('@#')
    expect(v2Hud.passivePendingCount).toBe(2)
  })

  it('builds readable logPhases (suppressing empty setup), totalLogCount, and outcomeValue/outcomeLabel', () => {
    const matchWithLogs = makeTbMatch({
      events: [
        {
          id: 'ev-ft',
          typeId: 'ability',
          phaseId: 'ph-n1',
          at: '2026-01-01T00:01:00.000Z',
          actorPlayerIds: ['p3'],
          targetPlayerIds: ['p2', 'p5'],
          payload: {},
          text: '@#p3选择了@#p2、@#p5，得知了：「是」。',
        },
        {
          id: 'ev-exec',
          typeId: 'execution',
          phaseId: 'ph-d1',
          at: '2026-01-01T00:05:00.000Z',
          targetPlayerIds: ['p5'],
          payload: {},
          text: '@#p5被处决了，善良阵营获胜。',
        },
      ],
    })
    const n1 = matchWithLogs.phases[1]!
    const queue = buildGuidedPhaseQueue(matchWithLogs, n1, { locale: 'zh-CN' })

    const hudZh = buildGuidedHudSyncState({
      match: matchWithLogs,
      phase: n1,
      queue,
      activeItem: null,
      activeDraft: null,
      connected: true,
      directConnected: true,
      locale: 'zh-CN',
    })

    // Empty setup phase is suppressed when other phases exist
    expect(hudZh.logPhases?.map((g) => g.kind)).toEqual(['night', 'day', 'night'])
    expect(hudZh.totalLogCount).toBe(2)
    expect(hudZh.logPhases?.[0]?.entries[0]?.text).not.toMatch(/@#/)
    expect(hudZh.logPhases?.[0]?.entries[0]?.text).toBe(
      'Carol(占卜师)选择了Bob(共情者)、Eve(小恶魔)，得知了：「是」。',
    )
    expect(hudZh.logPhases?.[1]?.entries[0]?.text).toBe(
      'Eve(小恶魔)被处决了，善良阵营获胜。',
    )
    expect(hudZh.outcomeValue).toBe('good')
    expect(hudZh.outcomeLabel).toBe('善良胜')

    // English labels + manual draw / in-progress outcome states
    const hudEn = buildGuidedHudSyncState({
      match: matchWithLogs,
      phase: n1,
      queue,
      activeItem: null,
      activeDraft: null,
      connected: true,
      directConnected: true,
      locale: 'en',
    })
    expect(hudEn.outcomeValue).toBe('good')
    expect(hudEn.outcomeLabel).toBe('Good wins')

    const manualDrawMatch = makeTbMatch({
      outcome: { winner: 'other', note: '平局' },
      meta: { outcomeSource: 'manual' },
      events: [
        {
          id: 'ev-setup-note',
          typeId: 'custom',
          phaseId: 'ph-setup',
          at: '2026-01-01T00:00:00.000Z',
          payload: {},
          text: '开局标记干扰项：@#p2。',
        },
      ],
    })
    const drawHud = buildGuidedHudSyncState({
      match: manualDrawMatch,
      phase: manualDrawMatch.phases[1]!,
      queue: [],
      activeItem: null,
      activeDraft: null,
      connected: true,
      directConnected: true,
      locale: 'zh-CN',
    })
    // Setup phase IS included when it has events
    expect(drawHud.logPhases?.[0]?.kind).toBe('setup')
    expect(drawHud.logPhases?.[0]?.entries[0]?.text).toBe(
      '开局标记干扰项：Bob(共情者)。',
    )
    expect(drawHud.outcomeValue).toBe('draw')
    expect(drawHud.outcomeLabel).toBe('平局')

    // Unsettled auto match -> outcomeValue = 'auto', outcomeLabel = '进行中' / 'In progress'
    const freshMatch = makeTbMatch()
    const freshHudZh = buildGuidedHudSyncState({
      match: freshMatch,
      phase: freshMatch.phases[1]!,
      queue: [],
      activeItem: null,
      activeDraft: null,
      connected: true,
      directConnected: true,
      locale: 'zh-CN',
    })
    expect(freshHudZh.outcomeValue).toBe('auto')
    expect(freshHudZh.outcomeLabel).toBe('进行中')
    expect(freshHudZh.totalLogCount).toBe(0)

    const freshHudEn = buildGuidedHudSyncState({
      match: freshMatch,
      phase: freshMatch.phases[1]!,
      queue: [],
      activeItem: null,
      activeDraft: null,
      connected: true,
      directConnected: true,
      locale: 'en',
    })
    expect(freshHudEn.outcomeValue).toBe('auto')
    expect(freshHudEn.outcomeLabel).toBe('In progress')
  })

  it('resolves HUD quick mentions (@1号阿明 / @1号) without touching canonical @#player- tokens', () => {
    const players: Player[] = [
      { id: 'player-aaa', seatIndex: 0, name: '阿明' },
      { id: 'player-bbb', seatIndex: 1, name: '晓梅' },
      { id: 'player-ccc', seatIndex: 2, name: 'Alice' },
    ]
    expect(
      resolveHudQuickMentions('@1号阿明 提名了 @2号晓梅', players),
    ).toBe('@#player-aaa 提名了 @#player-bbb')
    expect(
      resolveHudQuickMentions('@1号阿明提名了@2号晓梅', players),
    ).toBe('@#player-aaa提名了@#player-bbb')
    expect(resolveHudQuickMentions('@1号 投票给了 @3号alice', players)).toBe(
      '@#player-aaa 投票给了 @#player-ccc',
    )
    expect(
      resolveHudQuickMentions('@#player-aaa选择了@2号晓梅，@9号路人不变', players),
    ).toBe('@#player-aaa选择了@#player-bbb，@9号路人不变')
  })

  it('populates v0.4.0 workbench fields (missingNightInfoItems, unsavedScriptName, latestEventId, phaseCount, scriptName)', () => {
    const match = makeTbMatch({
      events: [
        {
          id: 'ev-latest-1',
          typeId: 'ability',
          phaseId: 'ph-n1',
          at: '2026-01-01T00:01:00.000Z',
          actorPlayerIds: ['p1'],
          payload: {},
          text: '@#p1得知了：@#p2和@#p3之一是@共情者。',
        },
      ],
    })
    const n1 = match.phases[1]!
    const missingCards = detectMissingNightInfoCards({
      match,
      phase: n1,
      locale: 'zh-CN',
    })
    expect(missingCards.length).toBeGreaterThan(0)

    const hud = buildGuidedHudSyncState({
      match,
      phase: n1,
      queue: buildGuidedPhaseQueue(match, n1, { locale: 'zh-CN' }),
      activeItem: null,
      activeDraft: null,
      connected: true,
      directConnected: true,
      syncReviewItems: [],
      passiveChatCards: [],
      missingNightInfoCards: missingCards,
      unsavedScriptName: '  暗潮自定义本  ',
      locale: 'zh-CN',
    })

    expect(hud.unsavedScriptName).toBe('暗潮自定义本')
    expect(hud.latestEventId).toBe('ev-latest-1')
    expect(hud.phaseCount).toBe(4)
    expect(hud.scriptName).toBe('暗流涌动')
    expect(hud.passivePendingCount).toBe(0)
    expect(hud.missingNightInfoItems?.length).toBe(missingCards.length)
    for (const item of hud.missingNightInfoItems ?? []) {
      expect(item.suggestedText).not.toMatch(/@#/)
    }
    const bobMissing = hud.missingNightInfoItems?.find((i) => i.playerId === 'p2')
    expect(bobMissing?.truthSummary).toContain('魔典真值')
    expect(bobMissing?.suggestedText).toBe('Bob(共情者)得知了：0名邪恶玩家。')
  })

  it('builds Night 1 setup actions (bluffs, minion_info, demon_info), warnings, and Lil Monsta skip', () => {
    const match = makeTbMatch({
      meta: { demonBluffRoleIds: ['slayer', 'monk', 'mayor'] },
    })
    const n1 = match.phases[1]!
    const n2 = match.phases[3]!
    const occ = {
      p4: { grimoirePlayerId: 'g4', isSeated: true },
      p5: { grimoirePlayerId: '', isSeated: false },
    }

    // Night 2 emits no Night 1 setup actions
    expect(buildNight1SetupActions(match, n2, occ, 'zh-CN')).toEqual([])

    const actions = buildNight1SetupActions(match, n1, occ, 'zh-CN')
    expect(actions.map((a) => a.kind)).toEqual(['bluffs', 'minion_info', 'demon_info'])

    const bluffs = actions.find((a) => a.kind === 'bluffs')!
    expect(bluffs.alreadyLogged).toBe(false)
    expect(bluffs.logPreviewText).toBe('恶魔伪装：猎手、僧侣、镇长。')
    expect(bluffs.logPreviewText).not.toContain('@@')
    expect(bluffs.recipients).toEqual([])
    expect(bluffs.chatText).toBe('')

    const bluffsInput = composeNight1SetupLogInput(match, 'bluffs', 'zh-CN')
    expect(bluffsInput?.text).toBe('恶魔伪装：@@slayer、@@monk、@@mayor。')

    const minionInfo = actions.find((a) => a.kind === 'minion_info')!
    expect(minionInfo.recipients[0]).toMatchObject({ playerId: 'p4', isSeated: true })
    expect(minionInfo.chatText).toBe('恶魔是5号玩家')
    expect(minionInfo.logPreviewText).not.toMatch(/@#/)

    const demonInfo = actions.find((a) => a.kind === 'demon_info')!
    expect(demonInfo.chatText).toBe('你的爪牙是4号玩家')
    expect(demonInfo.chatText).not.toContain('猎手')
    expect(demonInfo.logPreviewText).not.toMatch(/@#|@@/)

    // Poppy Grower / Magician warning + Lil Monsta skip
    const allScript = officialRoleLibrary.buildEditionSnapshot('all-roles', 'zh-CN')
    const pgMatch = makeTbMatch({
      script: allScript,
      players: [
        { id: 'p1', seatIndex: 0, name: 'A', roleId: 'poppygrower' },
        { id: 'p2', seatIndex: 1, name: 'B', roleId: 'magician' },
        { id: 'p3', seatIndex: 2, name: 'C', roleId: 'chef' },
        { id: 'p4', seatIndex: 3, name: 'D', roleId: 'empath' },
        { id: 'p5', seatIndex: 4, name: 'E', roleId: 'monk' },
        { id: 'p6', seatIndex: 5, name: 'F', roleId: 'poisoner' },
        { id: 'p7', seatIndex: 6, name: 'G', roleId: 'imp' },
      ],
    })
    const pgActions = buildNight1SetupActions(pgMatch, n1, undefined, 'zh-CN')
    const pgMinion = pgActions.find((a) => a.kind === 'minion_info')!
    expect(pgMinion.warning).toContain('罂粟种植者')
    expect(pgMinion.warning).toContain('魔术师')

    const lilMonstaMatch = {
      ...pgMatch,
      players: pgMatch.players.map((p) =>
        p.id === 'p7' ? { ...p, roleId: 'lilmonsta' } : p,
      ),
    }
    const lmActions = buildNight1SetupActions(lilMonstaMatch, n1, undefined, 'zh-CN')
    expect(lmActions.some((a) => a.kind === 'minion_info')).toBe(false)
    expect(lmActions.some((a) => a.kind === 'demon_info')).toBe(false)
  })

  it('supports buildGuidedItemForAnyPlayer, findNextPriorityUnsettledPlayerId, statuses micro-flags, active.isSeated, and allPhases', () => {
    const match = makeTbMatch({
      meta: { demonBluffRoleIds: ['slayer', 'monk', 'mayor'] },
      events: [
        {
          id: 'ev-p2-poison',
          typeId: 'poison',
          phaseId: 'ph-n1',
          at: '2026-01-01T00:01:00.000Z',
          targetPlayerIds: ['p2'],
          payload: {},
          statusApply: [{ playerId: 'p2', statusId: 'poisoned', op: 'add' }],
          text: '@#p2中毒了。',
        },
        {
          id: 'ev-p3-dead',
          typeId: 'death',
          phaseId: 'ph-n1',
          at: '2026-01-01T00:01:30.000Z',
          targetPlayerIds: ['p3'],
          payload: {},
          statusApply: [{ playerId: 'p3', statusId: 'dead', op: 'add' }],
          text: '@#p3死亡了。',
        },
      ],
    })
    const n1 = match.phases[1]!

    // Any player outside Night 1 queue (Imp does not wake on Night 1) can still be opened ad hoc
    const impAny = buildGuidedItemForAnyPlayer(match, n1, match.players[4]!, {
      locale: 'zh-CN',
    })
    expect(impAny.playerId).toBe('p5')
    expect(impAny.suggestions.length).toBeGreaterThanOrEqual(2)

    // Priority next unsettled prefers seated over empty seats, falling back to empty only when none seated
    const testQueue = [
      { playerId: 'p1', settled: false },
      { playerId: 'p2', settled: false },
      { playerId: 'p3', settled: false },
    ]
    expect(
      findNextPriorityUnsettledPlayerId(testQueue, 'p1', {
        p1: { grimoirePlayerId: 'g1', isSeated: true },
        p2: { grimoirePlayerId: '', isSeated: false },
        p3: { grimoirePlayerId: 'g3', isSeated: true },
      }),
    ).toBe('p3')
    expect(
      findNextPriorityUnsettledPlayerId(
        [
          { playerId: 'p1', settled: true },
          { playerId: 'p2', settled: false },
          { playerId: 'p3', settled: true },
        ],
        'p1',
        {
          p1: { grimoirePlayerId: 'g1', isSeated: true },
          p2: { grimoirePlayerId: '', isSeated: false },
          p3: { grimoirePlayerId: 'g3', isSeated: true },
        },
      ),
    ).toBe('p2')

    const queue = buildGuidedPhaseQueue(match, n1, { locale: 'zh-CN' })
    const activeItem = queue.find((q) => q.playerId === 'p2')!
    const hud = buildGuidedHudSyncState({
      match,
      phase: n1,
      queue,
      activeItem,
      activeDraft: createInitialGuidedDraft(activeItem, 'zh-CN'),
      connected: true,
      directConnected: true,
      seatOccupancyByPlayerId: {
        p2: { grimoirePlayerId: '', isSeated: false },
      },
      locale: 'zh-CN',
    })
    expect(hud.seats.find((s) => s.id === 'p2')?.statuses).toEqual(['poisoned'])
    expect(hud.seats.find((s) => s.id === 'p3')?.statuses).toEqual(['dead'])
    expect(hud.queue.find((q) => q.playerId === 'p2')?.statuses).toEqual(['poisoned'])
    expect(hud.active?.isSeated).toBe(false)
    expect(hud.bluffRoleNames).toEqual(['猎手', '僧侣', '镇长'])
    expect(hud.night1Setup?.map((a) => a.kind)).toEqual([
      'bluffs',
      'minion_info',
      'demon_info',
    ])
    expect(hud.allPhases?.map((p) => p.id)).toEqual([
      'ph-setup',
      'ph-n1',
      'ph-d1',
      'ph-n2',
    ])
  })

  it('includes Vortox setup false-info action in setup phase without default player DM', () => {
    const baseSnv = makeSnvMatch()
    const setupPhase = {
      id: 'ph-setup',
      kind: 'setup' as const,
      index: 0,
      label: '准备阶段',
    }
    const vortoxMatch: Match = {
      ...baseSnv,
      phases: [setupPhase, ...baseSnv.phases],
      players: [
        ...baseSnv.players,
        {
          id: 'p-vortox',
          name: 'VPlayer',
          seatIndex: baseSnv.players.length,
          roleId: 'vortox',
        },
      ],
    }

    const setupQueue = buildGuidedPhaseQueue(vortoxMatch, setupPhase, { locale: 'zh-CN' })
    const vortoxItem = setupQueue.find((q) => q.playerId === 'p-vortox')
    expect(vortoxItem).toBeDefined()
    expect(vortoxItem!.defaultActionId).toBe('curated-vortox-false-info')

    const draft = createInitialGuidedDraft(vortoxItem!, 'zh-CN')
    expect(draft.alsoSendReply).toBe(false)

    const output = composeGuidedActionOutput({
      match: vortoxMatch,
      phase: setupPhase,
      item: vortoxItem!,
      draft,
      locale: 'zh-CN',
    })
    expect(output.canCommit).toBe(true)
    expect(output.logText).toBe(
      '@#p-vortox在场，所有镇民玩家的能力都会产生错误信息。',
    )
  })

  it('applies Batch 1 (Trouble Brewing) minimalist DM templates, cross-seat starpass, and EN zero-CJK', () => {
    const baseTb = makeTbMatch({
      players: [
        { id: 'p1', seatIndex: 0, name: 'Washer', roleId: 'washerwoman' },
        { id: 'p2', seatIndex: 1, name: 'Lib', roleId: 'librarian' },
        { id: 'p3', seatIndex: 2, name: 'Inv', roleId: 'investigator' },
        { id: 'p4', seatIndex: 3, name: 'Chef', roleId: 'chef' },
        { id: 'p5', seatIndex: 4, name: 'Empath', roleId: 'empath' },
        { id: 'p6', seatIndex: 5, name: 'FT', roleId: 'fortuneteller' },
        { id: 'p7', seatIndex: 6, name: 'UT', roleId: 'undertaker' },
        { id: 'p8', seatIndex: 7, name: 'Monk', roleId: 'monk' },
        { id: 'p9', seatIndex: 8, name: 'RK', roleId: 'ravenkeeper' },
        { id: 'p10', seatIndex: 9, name: 'Butler', roleId: 'butler' },
        { id: 'p11', seatIndex: 10, name: 'Poisoner', roleId: 'poisoner' },
        { id: 'p12', seatIndex: 11, name: 'Spy', roleId: 'spy' },
        { id: 'p13', seatIndex: 12, name: 'SW', roleId: 'scarletwoman' },
        { id: 'p14', seatIndex: 13, name: 'Imp', roleId: 'imp' },
      ],
    })
    const n1 = baseTb.phases[1]!
    const n2 = baseTb.phases[3]!
    const players = derivePlayerTimeline(baseTb).latestPlayers

    // Washerwoman
    const ww = buildGuidedItemForPlayer(baseTb, n1, players[0]!, { locale: 'zh-CN' })
    const wwOut = composeGuidedActionOutput({
      match: baseTb,
      phase: n1,
      item: ww,
      draft: { ...createInitialGuidedDraft(ww, 'zh-CN'), selectedTargetIds: ['p2', 'p3'], selectedRoleId: 'empath' },
      locale: 'zh-CN',
    })
    expect(wwOut.playerReplyText).toBe('你得知：2号玩家和3号玩家之一是共情者')

    // Librarian (no outsiders) -> defaultAlsoSendReply: true
    const lib = buildGuidedItemForPlayer(baseTb, n1, players[1]!, { locale: 'zh-CN' })
    const libNoDraft = createInitialGuidedDraft(lib, 'zh-CN', 'instant-no-outsiders')
    expect(libNoDraft.alsoSendReply).toBe(true)
    const libNoOut = composeGuidedActionOutput({ match: baseTb, phase: n1, item: lib, draft: libNoDraft, locale: 'zh-CN' })
    expect(libNoOut.playerReplyText).toBe('你得知：场上没有外来者')

    // Investigator (no minions) -> defaultAlsoSendReply: true
    const inv = buildGuidedItemForPlayer(baseTb, n1, players[2]!, { locale: 'zh-CN' })
    const invNoDraft = createInitialGuidedDraft(inv, 'zh-CN', 'instant-no-minions')
    expect(invNoDraft.alsoSendReply).toBe(true)
    const invNoOut = composeGuidedActionOutput({ match: baseTb, phase: n1, item: inv, draft: invNoDraft, locale: 'zh-CN' })
    expect(invNoOut.playerReplyText).toBe('你得知：场上没有爪牙')

    // Chef & Empath -> pure number only
    const chef = buildGuidedItemForPlayer(baseTb, n1, players[3]!, { locale: 'zh-CN' })
    const chefOut = composeGuidedActionOutput({
      match: baseTb,
      phase: n1,
      item: chef,
      draft: { ...createInitialGuidedDraft(chef, 'zh-CN'), numberValue: '1' },
      locale: 'zh-CN',
    })
    expect(chefOut.playerReplyText).toBe('你得知：1')

    // Fortune Teller -> minimal prompt & reply
    const ft = buildGuidedItemForPlayer(baseTb, n1, players[5]!, { locale: 'zh-CN' })
    const ftDraft = createInitialGuidedDraft(ft, 'zh-CN')
    expect(ftDraft.promptText).toBe('请选择两名玩家')
    expect(ftDraft.alsoSendReply).toBe(true)
    const ftOut = composeGuidedActionOutput({
      match: baseTb,
      phase: n1,
      item: ft,
      draft: { ...ftDraft, selectedTargetIds: ['p1', 'p14'], yesNo: 'yes' },
      locale: 'zh-CN',
    })
    expect(ftOut.playerReplyText).toBe('你得知：是')

    // Undertaker -> role name only
    const ut = buildGuidedItemForPlayer(baseTb, n2, players[6]!, { locale: 'zh-CN' })
    const utOut = composeGuidedActionOutput({
      match: baseTb,
      phase: n2,
      item: ut,
      draft: { ...createInitialGuidedDraft(ut, 'zh-CN'), selectedTargetIds: ['p1'], selectedRoleId: 'washerwoman' },
      locale: 'zh-CN',
    })
    expect(utOut.playerReplyText).toBe('你得知：洗衣妇')

    // Monk & Butler -> other player prompt, defaultAlsoSendReply false, ack "收到"
    for (const idx of [7, 9]) {
      const it = buildGuidedItemForPlayer(baseTb, idx === 7 ? n2 : n1, players[idx]!, { locale: 'zh-CN' })
      const dr = createInitialGuidedDraft(it, 'zh-CN')
      expect(dr.promptText).toBe('请选择一名其他玩家')
      expect(dr.alsoSendReply).toBe(false)
      const out = composeGuidedActionOutput({ match: baseTb, phase: idx === 7 ? n2 : n1, item: it, draft: { ...dr, selectedTargetIds: ['p1'] }, locale: 'zh-CN' })
      expect(out.playerReplyText).toBe('收到')
    }

    // Ravenkeeper -> minimal prompt & seat + role
    const rk = buildGuidedItemForPlayer(baseTb, n2, players[8]!, { locale: 'zh-CN' })
    const rkDraft = createInitialGuidedDraft(rk, 'zh-CN')
    expect(rkDraft.promptText).toBe('请选择一名玩家')
    expect(rkDraft.alsoSendReply).toBe(true)
    const rkOut = composeGuidedActionOutput({
      match: baseTb,
      phase: n2,
      item: rk,
      draft: { ...rkDraft, selectedTargetIds: ['p11'], selectedRoleId: 'poisoner' },
      locale: 'zh-CN',
    })
    expect(rkOut.playerReplyText).toBe('你得知：11号玩家是投毒者')

    // Poisoner -> defaultAlsoSendReply false, ack "收到"
    const pois = buildGuidedItemForPlayer(baseTb, n1, players[10]!, { locale: 'zh-CN' })
    const poisDraft = createInitialGuidedDraft(pois, 'zh-CN')
    expect(poisDraft.promptText).toBe('请选择一名玩家')
    expect(poisDraft.alsoSendReply).toBe(false)
    const poisOut = composeGuidedActionOutput({ match: baseTb, phase: n1, item: pois, draft: { ...poisDraft, selectedTargetIds: ['p1'] }, locale: 'zh-CN' })
    expect(poisOut.playerReplyText).toBe('收到')

    // Spy -> no DM
    const spy = buildGuidedItemForPlayer(baseTb, n1, players[11]!, { locale: 'zh-CN' })
    const spyDraft = createInitialGuidedDraft(spy, 'zh-CN', 'instant-view-grimoire')
    expect(spyDraft.alsoSendReply).toBe(false)
    const spyOut = composeGuidedActionOutput({ match: baseTb, phase: n1, item: spy, draft: spyDraft, locale: 'zh-CN' })
    expect(spyOut.playerReplyText).toBe('')

    // Scarlet Woman -> role change DM
    const sw = buildGuidedItemForPlayer(baseTb, n2, players[12]!, { locale: 'zh-CN' })
    const swDraft = createInitialGuidedDraft(sw, 'zh-CN', 'curated-sw-become-demon')
    expect(swDraft.alsoSendReply).toBe(true)
    const swOut = composeGuidedActionOutput({ match: baseTb, phase: n2, item: sw, draft: { ...swDraft, selectedRoleId: 'imp' }, locale: 'zh-CN' })
    expect(swOut.playerReplyText).toBe('你现在是：小恶魔')

    // Imp regular kill & cross-seat starpass
    const imp = buildGuidedItemForPlayer(baseTb, n2, players[13]!, { locale: 'zh-CN' })
    const impKillDraft = createInitialGuidedDraft(imp, 'zh-CN', 'choose-then-death')
    expect(impKillDraft.promptText).toBe('请选择一名玩家')
    expect(impKillDraft.alsoSendReply).toBe(false)
    const impKillOut = composeGuidedActionOutput({ match: baseTb, phase: n2, item: imp, draft: { ...impKillDraft, selectedTargetIds: ['p1'] }, locale: 'zh-CN' })
    expect(impKillOut.playerReplyText).toBe('收到')

    const impSpDraft = createInitialGuidedDraft(imp, 'zh-CN', 'curated-imp-starpass')
    expect(impSpDraft.alsoSendReply).toBe(true)
    const impSpDraftFilled = { ...impSpDraft, selectedTargetIds: ['p11'] }
    const impSpOut = composeGuidedActionOutput({ match: baseTb, phase: n2, item: imp, draft: impSpDraftFilled, locale: 'zh-CN' })
    expect(impSpOut.playerReplyText).toBe('你现在是：小恶魔')
    expect(impSpOut.replyRecipientPlayerIds).toEqual(['p11'])

    const hud = buildGuidedHudSyncState({
      match: baseTb,
      phase: n2,
      queue: [imp],
      activeItem: imp,
      activeDraft: impSpDraftFilled,
      connected: true,
      directConnected: true,
      seatOccupancyByPlayerId: {
        p14: { grimoirePlayerId: '', isSeated: false },
        p11: { grimoirePlayerId: 'g11', isSeated: true },
      },
      locale: 'zh-CN',
    })
    expect(hud.active?.replyRecipientLabel).toBe('11号Poisoner')
    expect(hud.active?.replyRecipientSeated).toBe(true)

    // EN zero-CJK sanity checks
    const enCheckStrings = [
      buildGuidedPromptMessage(
        buildGuidedItemForPlayer(baseTb, n2, players[7]!, { locale: 'en' }),
        buildGuidedItemForPlayer(baseTb, n2, players[7]!, { locale: 'en' }).suggestions[0]!,
        'en',
      ),
      composeGuidedActionOutput({
        match: baseTb,
        phase: n2,
        item: buildGuidedItemForPlayer(baseTb, n2, players[13]!, { locale: 'en' }),
        draft: { ...createInitialGuidedDraft(buildGuidedItemForPlayer(baseTb, n2, players[13]!, { locale: 'en' }), 'en', 'curated-imp-starpass'), selectedTargetIds: ['p11'] },
        locale: 'en',
      }).playerReplyText,
      composeGuidedActionOutput({
        match: baseTb,
        phase: n2,
        item: buildGuidedItemForPlayer(baseTb, n2, players[6]!, { locale: 'en' }),
        draft: { ...createInitialGuidedDraft(buildGuidedItemForPlayer(baseTb, n2, players[6]!, { locale: 'en' }), 'en'), selectedTargetIds: ['p1'], selectedRoleId: 'washerwoman' },
        locale: 'en',
      }).playerReplyText,
    ]
    for (const s of enCheckStrings) {
      expect(/[\u4e00-\u9fff]/.test(s)).toBe(false)
    }
  })

  it('applies Batch 2 (Bad Moon Rising) optional prompts, multi-role Godfather, Goon branch, and Exorcist/Lunatic cross-seat DMs', () => {
    const bmrScript = officialRoleLibrary.buildEditionSnapshot('bmr', 'zh-CN')
    const bmrPlayers: Player[] = [
      { id: 'p1', seatIndex: 0, name: 'CM', roleId: 'chambermaid' },
      { id: 'p2', seatIndex: 1, name: 'Court', roleId: 'courtier' },
      { id: 'p3', seatIndex: 2, name: 'Exo', roleId: 'exorcist' },
      { id: 'p4', seatIndex: 3, name: 'Gambler', roleId: 'gambler' },
      { id: 'p5', seatIndex: 4, name: 'GM', roleId: 'grandmother' },
      { id: 'p6', seatIndex: 5, name: 'IK', roleId: 'innkeeper' },
      { id: 'p7', seatIndex: 6, name: 'Prof', roleId: 'professor' },
      { id: 'p8', seatIndex: 7, name: 'Sailor', roleId: 'sailor' },
      { id: 'p9', seatIndex: 8, name: 'Goon', roleId: 'goon' },
      { id: 'p10', seatIndex: 9, name: 'Lunatic', roleId: 'lunatic' },
      { id: 'p11', seatIndex: 10, name: 'Assassin', roleId: 'assassin' },
      { id: 'p12', seatIndex: 11, name: 'DA', roleId: 'devilsadvocate' },
      { id: 'p13', seatIndex: 12, name: 'GF', roleId: 'godfather' },
      { id: 'p14', seatIndex: 13, name: 'Po', roleId: 'po' },
    ]
    const bmr: Match = {
      ...makeSnvMatch(),
      id: 'match-guided-bmr',
      script: bmrScript,
      players: bmrPlayers,
    }
    const n1 = bmr.phases[0]!
    const n2 = bmr.phases[2]!
    const players = derivePlayerTimeline(bmr).latestPlayers

    // Chambermaid
    const cm = buildGuidedItemForPlayer(bmr, n1, players[0]!, { locale: 'zh-CN' })
    const cmDraft = createInitialGuidedDraft(cm, 'zh-CN')
    expect(cmDraft.promptText).toBe('请选择两名其他存活玩家')
    expect(cmDraft.alsoSendReply).toBe(true)
    expect(
      composeGuidedActionOutput({
        match: bmr,
        phase: n1,
        item: cm,
        draft: { ...cmDraft, selectedTargetIds: ['p2', 'p3'], numberValue: '1' },
        locale: 'zh-CN',
      }).playerReplyText,
    ).toBe('你得知：1')

    // Optional prompts: Courtier, Professor, Assassin, Po
    const court = buildGuidedItemForPlayer(bmr, n1, players[1]!, { locale: 'zh-CN' })
    expect(createInitialGuidedDraft(court, 'zh-CN').promptText).toBe('可以选择一个角色')
    const prof = buildGuidedItemForPlayer(bmr, n2, players[6]!, { locale: 'zh-CN' })
    expect(createInitialGuidedDraft(prof, 'zh-CN').promptText).toBe('可以选择一名死亡玩家')
    const assassin = buildGuidedItemForPlayer(bmr, n2, players[10]!, { locale: 'zh-CN' })
    expect(createInitialGuidedDraft(assassin, 'zh-CN').promptText).toBe('可以选择一名玩家')
    const po = buildGuidedItemForPlayer(bmr, n2, players[13]!, { locale: 'zh-CN' })
    expect(createInitialGuidedDraft(po, 'zh-CN', 'choose-then-death').promptText).toBe('可以选择一名玩家')
    expect(createInitialGuidedDraft(po, 'zh-CN', 'curated-po-triple-kill').promptText).toBe('请选择三名玩家')

    // Grandmother & Sailor & DA
    const gm = buildGuidedItemForPlayer(bmr, n1, players[4]!, { locale: 'zh-CN' })
    expect(
      composeGuidedActionOutput({
        match: bmr,
        phase: n1,
        item: gm,
        draft: { ...createInitialGuidedDraft(gm, 'zh-CN'), selectedTargetIds: ['p1'], selectedRoleId: 'chambermaid' },
        locale: 'zh-CN',
      }).playerReplyText,
    ).toBe('你得知：1号玩家是侍女')

    const sailor = buildGuidedItemForPlayer(bmr, n1, players[7]!, { locale: 'zh-CN' })
    const sailorDraft = createInitialGuidedDraft(sailor, 'zh-CN', 'curated-sailor-drink')
    expect(sailorDraft.promptText).toBe('请选择一名存活玩家')
    expect(sailorDraft.alsoSendReply).toBe(false)

    const da = buildGuidedItemForPlayer(bmr, n1, players[11]!, { locale: 'zh-CN' })
    expect(createInitialGuidedDraft(da, 'zh-CN', 'choose-protect').promptText).toBe('请选择一名存活玩家')

    // Exorcist: non-demon -> ack (no auto send); demon -> cross-seat DM to demon (auto send)
    const exo = buildGuidedItemForPlayer(bmr, n2, players[2]!, { locale: 'zh-CN' })
    const exoDraft = createInitialGuidedDraft(exo, 'zh-CN')
    const exoMiss = composeGuidedActionOutput({
      match: bmr,
      phase: n2,
      item: exo,
      draft: { ...exoDraft, selectedTargetIds: ['p1'] },
      locale: 'zh-CN',
    })
    expect(exoMiss.playerReplyText).toBe('收到')
    expect(exoMiss.effectiveAlsoSendReply).toBe(false)
    expect(exoMiss.replyRecipientPlayerIds).toBeUndefined()

    const exoHit = composeGuidedActionOutput({
      match: bmr,
      phase: n2,
      item: exo,
      draft: { ...exoDraft, selectedTargetIds: ['p14'] },
      locale: 'zh-CN',
    })
    expect(exoHit.playerReplyText).toBe('你得知：3号玩家是驱魔人')
    expect(exoHit.replyRecipientPlayerIds).toEqual(['p14'])
    expect(exoHit.effectiveAlsoSendReply).toBe(true)

    // Goon branch alignment shift DM
    const goon = buildGuidedItemForPlayer(bmr, n1, players[8]!, { locale: 'zh-CN' })
    const goonDraft = createInitialGuidedDraft(goon, 'zh-CN', 'curated-goon-first-target')
    const goonEvil = composeGuidedActionOutput({
      match: bmr,
      phase: n1,
      item: goon,
      draft: { ...goonDraft, selectedTargetIds: ['p1'], choiceValue: '转为邪恶阵营' },
      locale: 'zh-CN',
    })
    expect(goonEvil.playerReplyText).toBe('你现在是邪恶阵营')
    expect(goonEvil.effectiveAlsoSendReply).toBe(true)

    const goonGood = composeGuidedActionOutput({
      match: bmr,
      phase: n1,
      item: goon,
      draft: { ...goonDraft, selectedTargetIds: ['p1'], choiceValue: '转为善良阵营' },
      locale: 'zh-CN',
    })
    expect(goonGood.playerReplyText).toBe('你现在是善良阵营')
    expect(goonGood.effectiveAlsoSendReply).toBe(true)

    const goonSame = composeGuidedActionOutput({
      match: bmr,
      phase: n1,
      item: goon,
      draft: { ...goonDraft, selectedTargetIds: ['p1'], choiceValue: '阵营不变' },
      locale: 'zh-CN',
    })
    expect(goonSame.playerReplyText).toBe('')
    expect(goonSame.effectiveAlsoSendReply).toBe(false)

    // Lunatic cross-seat to real Demon (Po at p14)
    const lun = buildGuidedItemForPlayer(bmr, n1, players[9]!, { locale: 'zh-CN' })
    const lunInfoOut = composeGuidedActionOutput({
      match: bmr,
      phase: n1,
      item: lun,
      draft: { ...createInitialGuidedDraft(lun, 'zh-CN', 'curated-lunatic-inform-demon'), selectedTargetIds: ['p14'] },
      locale: 'zh-CN',
    })
    expect(lunInfoOut.playerReplyText).toBe('你得知：10号玩家是疯子')
    expect(lunInfoOut.replyRecipientPlayerIds).toEqual(['p14'])
    expect(lunInfoOut.effectiveAlsoSendReply).toBe(true)

    const lunPickOut = composeGuidedActionOutput({
      match: bmr,
      phase: n1,
      item: lun,
      draft: { ...createInitialGuidedDraft(lun, 'zh-CN', 'curated-lunatic-night-pick'), selectedTargetIds: ['p1', 'p2'] },
      locale: 'zh-CN',
    })
    expect(lunPickOut.playerReplyText).toBe('疯子今晚选择了：1号玩家、2号玩家')
    expect(lunPickOut.replyRecipientPlayerIds).toEqual(['p14'])
    expect(lunPickOut.effectiveAlsoSendReply).toBe(true)

    // Godfather multi-role outsiders & no-outsiders
    const gf = buildGuidedItemForPlayer(bmr, n1, players[12]!, { locale: 'zh-CN' })
    const gfMultiMeta = gf.slotMetaByActionId['learn-roles']!
    expect(gfMultiMeta.allowMultiRoles).toBe(true)
    const gfMultiOut = composeGuidedActionOutput({
      match: bmr,
      phase: n1,
      item: gf,
      draft: { ...createInitialGuidedDraft(gf, 'zh-CN', 'learn-roles'), selectedRoleId: 'lunatic', selectedRoleIds: ['lunatic', 'moonchild'] },
      locale: 'zh-CN',
    })
    expect(gfMultiOut.playerReplyText).toBe('你得知：疯子、月之子')
    expect(gfMultiOut.logText).toContain('@疯子、@月之子')
    expect(gfMultiOut.canCommit).toBe(true)

    const gfNoneDraft = createInitialGuidedDraft(gf, 'zh-CN', 'instant-no-outsiders')
    expect(gfNoneDraft.alsoSendReply).toBe(true)
    expect(
      composeGuidedActionOutput({ match: bmr, phase: n1, item: gf, draft: gfNoneDraft, locale: 'zh-CN' }).playerReplyText,
    ).toBe('你得知：场上没有外来者')

    // EN zero-CJK sanity check for Batch 2
    const enBmrScript = officialRoleLibrary.buildEditionSnapshot('bmr', 'en')
    const enBmr: Match = { ...bmr, script: enBmrScript }
    const enPlayers = derivePlayerTimeline(enBmr).latestPlayers
    const enExo = buildGuidedItemForPlayer(enBmr, n2, enPlayers[2]!, { locale: 'en' })
    const enLun = buildGuidedItemForPlayer(enBmr, n1, enPlayers[9]!, { locale: 'en' })
    const enStrings = [
      createInitialGuidedDraft(buildGuidedItemForPlayer(enBmr, n2, enPlayers[10]!, { locale: 'en' }), 'en').promptText,
      createInitialGuidedDraft(buildGuidedItemForPlayer(enBmr, n1, enPlayers[1]!, { locale: 'en' }), 'en').promptText,
      composeGuidedActionOutput({ match: enBmr, phase: n2, item: enExo, draft: { ...createInitialGuidedDraft(enExo, 'en'), selectedTargetIds: ['p14'] }, locale: 'en' }).playerReplyText,
      composeGuidedActionOutput({ match: enBmr, phase: n1, item: enLun, draft: { ...createInitialGuidedDraft(enLun, 'en', 'curated-lunatic-night-pick'), selectedTargetIds: ['p1', 'p2'] }, locale: 'en' }).playerReplyText,
    ]
    for (const s of enStrings) {
      expect(/[\u4e00-\u9fff]/.test(s)).toBe(false)
    }
  })

  it('applies Batch 3 (Sects & Violets) dual-recipient DMs, Barber Demon prompt, Dreamer or, Cerenovus madness, Pit-Hag/Fang Gu conditions, and EN zero-CJK', () => {
    const snvScript = officialRoleLibrary.buildEditionSnapshot('snv', 'zh-CN')
    const snvPlayers: Player[] = [
      { id: 'p1', seatIndex: 0, name: 'Clock', roleId: 'clockmaker' },
      { id: 'p2', seatIndex: 1, name: 'Dream', roleId: 'dreamer' },
      { id: 'p3', seatIndex: 2, name: 'SC', roleId: 'snakecharmer' },
      { id: 'p4', seatIndex: 3, name: 'Math', roleId: 'mathematician' },
      { id: 'p5', seatIndex: 4, name: 'FG', roleId: 'flowergirl' },
      { id: 'p6', seatIndex: 5, name: 'TC', roleId: 'towncrier' },
      { id: 'p7', seatIndex: 6, name: 'Ora', roleId: 'oracle' },
      { id: 'p8', seatIndex: 7, name: 'Seam', roleId: 'seamstress' },
      { id: 'p9', seatIndex: 8, name: 'Philo', roleId: 'philosopher' },
      { id: 'p10', seatIndex: 9, name: 'Jug', roleId: 'juggler' },
      { id: 'p11', seatIndex: 10, name: 'Sage', roleId: 'sage' },
      { id: 'p12', seatIndex: 11, name: 'Barber', roleId: 'barber' },
      { id: 'p13', seatIndex: 12, name: 'ET', roleId: 'eviltwin' },
      { id: 'p14', seatIndex: 13, name: 'Witch', roleId: 'witch' },
      { id: 'p15', seatIndex: 14, name: 'Cere', roleId: 'cerenovus' },
      { id: 'p16', seatIndex: 15, name: 'PH', roleId: 'pithag' },
      { id: 'p17', seatIndex: 16, name: 'FangGu', roleId: 'fanggu' },
      { id: 'p18', seatIndex: 17, name: 'Outsider', roleId: 'sweetheart' },
      { id: 'p19', seatIndex: 18, name: 'Outsider2', roleId: 'klutz' },
      { id: 'p20', seatIndex: 19, name: 'NoDashii', roleId: 'nodashii' },
      { id: 'p21', seatIndex: 20, name: 'Vortox', roleId: 'vortox' },
      { id: 'p22', seatIndex: 21, name: 'Vigor', roleId: 'vigormortis' },
    ]
    const snv: Match = {
      ...makeSnvMatch(),
      id: 'match-guided-snv-b3',
      script: snvScript,
      players: snvPlayers,
    }
    const n1 = snv.phases[0]!
    const n2 = snv.phases[2]!
    const players = derivePlayerTimeline(snv).latestPlayers

    // Clockmaker / Math / Oracle / Juggler / Flowergirl / Town Crier / Sage
    for (const [idx, phase] of [
      [0, n1],
      [3, n1],
      [6, n2],
      [9, n2],
      [4, n2],
      [5, n2],
      [10, n2],
    ] as const) {
      const it = buildGuidedItemForPlayer(snv, phase, players[idx]!, { locale: 'zh-CN' })
      const actionId =
        it.roleId === 'juggler' ? 'learn-number' : it.defaultActionId
      const dr = createInitialGuidedDraft(it, 'zh-CN', actionId)
      expect(dr.promptText).toBe('')
      expect(dr.alsoSendReply).toBe(true)
    }

    // Dreamer: prompt + multi-role join with "或"
    const dream = buildGuidedItemForPlayer(snv, n1, players[1]!, { locale: 'zh-CN' })
    const dreamDraft = createInitialGuidedDraft(dream, 'zh-CN')
    expect(dreamDraft.promptText).toBe('请选择一名其他玩家')
    expect(dream.slotMetaByActionId[dreamDraft.actionId]?.allowMultiRoles).toBe(true)
    const dreamOut = composeGuidedActionOutput({
      match: snv,
      phase: n1,
      item: dream,
      draft: {
        ...dreamDraft,
        selectedTargetIds: ['p1'],
        selectedRoleId: 'clockmaker',
        selectedRoleIds: ['clockmaker', 'vortox'],
      },
      locale: 'zh-CN',
    })
    expect(dreamOut.playerReplyText).toBe('你得知：钟表匠或涡流')
    expect(dreamOut.effectiveAlsoSendReply).toBe(true)

    // Snake Charmer: miss -> ack (no auto send), hit Demon -> dual distinct replyMessages
    const sc = buildGuidedItemForPlayer(snv, n1, players[2]!, { locale: 'zh-CN' })
    const scDraft = createInitialGuidedDraft(sc, 'zh-CN')
    expect(scDraft.promptText).toBe('请选择一名其他存活玩家')
    expect(scDraft.alsoSendReply).toBe(false)
    const scMiss = composeGuidedActionOutput({
      match: snv,
      phase: n1,
      item: sc,
      draft: { ...scDraft, selectedTargetIds: ['p1'] },
      locale: 'zh-CN',
    })
    expect(scMiss.playerReplyText).toBe('收到')
    expect(scMiss.effectiveAlsoSendReply).toBe(false)
    expect(scMiss.replyMessages).toBeUndefined()

    const scHit = composeGuidedActionOutput({
      match: snv,
      phase: n1,
      item: sc,
      draft: { ...scDraft, selectedTargetIds: ['p21'] },
      locale: 'zh-CN',
    })
    expect(scHit.effectiveAlsoSendReply).toBe(true)
    expect(scHit.replyMessages).toEqual([
      { playerId: 'p3', text: '你现在是邪恶的：涡流' },
      { playerId: 'p21', text: '你现在是善良的：舞蛇人' },
    ])
    expect(scHit.replyRecipientPlayerIds).toEqual(['p3', 'p21'])
    expect(scHit.playerReplyText).toContain('你现在是邪恶的：涡流')
    expect(scHit.playerReplyText).toContain('你现在是善良的：舞蛇人')

    // Seamstress: optional prompt + Yes/No reply
    const seam = buildGuidedItemForPlayer(snv, n1, players[7]!, { locale: 'zh-CN' })
    const seamDraft = createInitialGuidedDraft(seam, 'zh-CN')
    expect(seamDraft.promptText).toBe('可以选择两名其他玩家')
    expect(seamDraft.alsoSendReply).toBe(true)
    expect(
      composeGuidedActionOutput({
        match: snv,
        phase: n1,
        item: seam,
        draft: { ...seamDraft, selectedTargetIds: ['p1', 'p4'], yesNo: 'yes' },
        locale: 'zh-CN',
      }).playerReplyText,
    ).toBe('你得知：是')
    expect(
      composeGuidedActionOutput({
        match: snv,
        phase: n1,
        item: seam,
        draft: { ...seamDraft, selectedTargetIds: ['p1', 'p14'], yesNo: 'no' },
        locale: 'zh-CN',
      }).playerReplyText,
    ).toBe('你得知：否')

    // Philosopher: optional role prompt
    const philo = buildGuidedItemForPlayer(snv, n1, players[8]!, { locale: 'zh-CN' })
    const philoDraft = createInitialGuidedDraft(philo, 'zh-CN')
    expect(philoDraft.promptText).toBe('可以选择一个角色')
    expect(philoDraft.alsoSendReply).toBe(false)

    // Barber: prompt targets Demon, swap branch auto-fills swapped true roles & dual replyMessages
    const barber = buildGuidedItemForPlayer(snv, n2, players[11]!, { locale: 'zh-CN' })
    const barberDraft = createInitialGuidedDraft(barber, 'zh-CN', 'curated-barber-swap')
    const barberSug = barber.suggestions.find((s) => s.id === 'curated-barber-swap')!
    expect(barberDraft.promptText).toBe('可以选择两名玩家')
    expect(barber.slotMetaByActionId['curated-barber-swap']?.expectPlayerCount).toBe(2)
    expect(barber.slotMetaByActionId['curated-barber-swap']?.allowMultiRoles).toBe(true)
    expect(barber.slotMetaByActionId['curated-barber-swap']?.needsText).toBeUndefined()
    const barberPromptRecs = resolveGuidedPromptRecipientIds(
      barber,
      barberSug,
      players,
      snv.script.roles,
      'zh-CN',
    )
    expect(barberPromptRecs).toEqual(['p17', 'p20', 'p21', 'p22'])

    const barberSwapDraft = {
      ...barberDraft,
      choiceValue: '恶魔交换 2 名玩家角色',
      selectedTargetIds: ['p1', 'p4'],
    }
    const barberSwapOut = composeGuidedActionOutput({
      match: snv,
      phase: n2,
      item: barber,
      draft: barberSwapDraft,
      locale: 'zh-CN',
    })
    expect(barberSwapOut.canCommit).toBe(true)
    expect(barberSwapOut.effectiveAlsoSendReply).toBe(true)
    expect(barberSwapOut.replyMessages).toEqual([
      { playerId: 'p1', text: '你现在是：数学家' },
      { playerId: 'p4', text: '你现在是：钟表匠' },
    ])
    expect(barberSwapOut.logText).toContain('@#p1现在是@数学家')
    expect(barberSwapOut.logText).toContain('@#p4现在是@钟表匠')

    const barberNoSwap = composeGuidedActionOutput({
      match: snv,
      phase: n2,
      item: barber,
      draft: { ...barberDraft, choiceValue: '恶魔选择不交换' },
      locale: 'zh-CN',
    })
    expect(barberNoSwap.canCommit).toBe(true)
    expect(barberNoSwap.effectiveAlsoSendReply).toBe(false)
    expect(barberNoSwap.replyMessages).toBeUndefined()

    const barberHud = buildGuidedHudSyncState({
      match: snv,
      phase: n2,
      queue: [barber],
      activeItem: barber,
      activeDraft: barberSwapDraft,
      connected: true,
      directConnected: true,
      locale: 'zh-CN',
    })
    expect(barberHud.active?.promptRecipientLabel).toContain('FangGu')
    expect(barberHud.active?.needsText).toBeUndefined()

    // Evil Twin: no prompt, dual distinct mutual-learn messages
    const et = buildGuidedItemForPlayer(snv, n1, players[12]!, { locale: 'zh-CN' })
    const etDraft = createInitialGuidedDraft(et, 'zh-CN', 'curated-eviltwin-mutual-learn')
    expect(etDraft.promptText).toBe('')
    expect(etDraft.alsoSendReply).toBe(true)
    const etOut = composeGuidedActionOutput({
      match: snv,
      phase: n1,
      item: et,
      draft: { ...etDraft, selectedTargetIds: ['p1'], selectedRoleId: 'clockmaker' },
      locale: 'zh-CN',
    })
    expect(etOut.replyMessages).toEqual([
      { playerId: 'p13', text: '你得知：1号玩家是钟表匠' },
      { playerId: 'p1', text: '你得知：13号玩家是镜像双子' },
    ])
    expect(etOut.effectiveAlsoSendReply).toBe(true)

    // Witch
    const witch = buildGuidedItemForPlayer(snv, n1, players[13]!, { locale: 'zh-CN' })
    const witchDraft = createInitialGuidedDraft(witch, 'zh-CN', 'choose-curse')
    expect(witchDraft.promptText).toBe('请选择一名玩家')
    expect(witchDraft.alsoSendReply).toBe(false)

    // Cerenovus: Good role prompt + cross-seat madness notification
    const cere = buildGuidedItemForPlayer(snv, n1, players[14]!, { locale: 'zh-CN' })
    const cereDraft = createInitialGuidedDraft(cere, 'zh-CN', 'choose-player-role-mad')
    expect(cereDraft.promptText).toBe('请选择一名玩家和一个善良角色')
    expect(cereDraft.alsoSendReply).toBe(true)
    const cereOut = composeGuidedActionOutput({
      match: snv,
      phase: n1,
      item: cere,
      draft: { ...cereDraft, selectedTargetIds: ['p1'], selectedRoleId: 'dreamer' },
      locale: 'zh-CN',
    })
    expect(cereOut.playerReplyText).toBe('你明天白天和夜晚需要疯狂自己是：筑梦师')
    expect(cereOut.replyRecipientPlayerIds).toEqual(['p1'])
    expect(cereOut.effectiveAlsoSendReply).toBe(true)

    // Pit-Hag: not-in-play vs in-play
    const ph = buildGuidedItemForPlayer(snv, n2, players[15]!, { locale: 'zh-CN' })
    const phDraft = createInitialGuidedDraft(ph, 'zh-CN', 'choose-player-role-change')
    expect(phDraft.promptText).toBe('请选择一名玩家和一个角色')
    expect(phDraft.alsoSendReply).toBe(false)
    const phNew = composeGuidedActionOutput({
      match: snv,
      phase: n2,
      item: ph,
      draft: { ...phDraft, selectedTargetIds: ['p1'], selectedRoleId: 'artist' },
      locale: 'zh-CN',
    })
    expect(phNew.playerReplyText).toBe('你现在是：艺术家')
    expect(phNew.replyRecipientPlayerIds).toEqual(['p1'])
    expect(phNew.effectiveAlsoSendReply).toBe(true)
    expect(phNew.logText).toContain('@#p1现在是@艺术家')

    const phExisting = composeGuidedActionOutput({
      match: snv,
      phase: n2,
      item: ph,
      draft: { ...phDraft, selectedTargetIds: ['p1'], selectedRoleId: 'oracle' },
      locale: 'zh-CN',
    })
    expect(phExisting.playerReplyText).toBe('收到')
    expect(phExisting.replyRecipientPlayerIds).toBeUndefined()
    expect(phExisting.effectiveAlsoSendReply).toBe(false)
    expect(phExisting.logText).not.toContain('现在是')

    // Fang Gu: 1st Outsider jump vs 2nd Outsider normal kill vs Townsfolk kill
    const fg = buildGuidedItemForPlayer(snv, n2, players[16]!, { locale: 'zh-CN' })
    const fgDraft = createInitialGuidedDraft(fg, 'zh-CN', 'choose-fanggu-kill')
    expect(fgDraft.promptText).toBe('请选择一名玩家')
    expect(fgDraft.alsoSendReply).toBe(false)
    const fgJump = composeGuidedActionOutput({
      match: snv,
      phase: n2,
      item: fg,
      draft: { ...fgDraft, selectedTargetIds: ['p18'] },
      locale: 'zh-CN',
    })
    expect(fgJump.playerReplyText).toBe('你现在是邪恶的：方古')
    expect(fgJump.replyRecipientPlayerIds).toEqual(['p18'])
    expect(fgJump.effectiveAlsoSendReply).toBe(true)
    expect(fgJump.eventInput.payload.fangGuJump).toBe(true)
    expect(fgJump.statusApply).toEqual([{ playerId: 'p17', statusId: 'dead', op: 'add' }])
    expect(fgJump.logText).toContain('现在是邪恶阵营的@方古')
    expect(fgJump.logText).toContain('代替@#p18死亡了')

    const snvAfterJump: Match = {
      ...snv,
      events: [
        {
          id: 'ev-fg-jump',
          typeId: 'ability',
          phaseId: n2.id,
          at: '2026-01-01T00:10:00.000Z',
          actorPlayerIds: ['p17'],
          targetPlayerIds: ['p18'],
          payload: { fangGuJump: true },
          text: fgJump.logText,
        },
      ],
    }
    const fgSecondOutsider = composeGuidedActionOutput({
      match: snvAfterJump,
      phase: n2,
      item: fg,
      draft: { ...fgDraft, selectedTargetIds: ['p19'] },
      locale: 'zh-CN',
    })
    expect(fgSecondOutsider.playerReplyText).toBe('收到')
    expect(fgSecondOutsider.effectiveAlsoSendReply).toBe(false)
    expect(fgSecondOutsider.eventInput.payload.fangGuJump).toBeUndefined()
    expect(fgSecondOutsider.statusApply).toEqual([{ playerId: 'p19', statusId: 'dead', op: 'add' }])

    // No Dashii / Vortox / Vigormortis
    for (const idx of [19, 20, 21]) {
      const demon = buildGuidedItemForPlayer(snv, n2, players[idx]!, { locale: 'zh-CN' })
      const dd = createInitialGuidedDraft(demon, 'zh-CN', 'choose-then-death')
      expect(dd.promptText).toBe('请选择一名玩家')
      expect(dd.alsoSendReply).toBe(false)
    }

    // EN zero-CJK sanity check for Batch 3
    const enSnvScript = officialRoleLibrary.buildEditionSnapshot('snv', 'en')
    const enSnv: Match = { ...snv, script: enSnvScript }
    const enPlayers = derivePlayerTimeline(enSnv).latestPlayers
    const enCere = buildGuidedItemForPlayer(enSnv, n1, enPlayers[14]!, { locale: 'en' })
    const enDream = buildGuidedItemForPlayer(enSnv, n1, enPlayers[1]!, { locale: 'en' })
    const enSc = buildGuidedItemForPlayer(enSnv, n1, enPlayers[2]!, { locale: 'en' })
    const enEt = buildGuidedItemForPlayer(enSnv, n1, enPlayers[12]!, { locale: 'en' })
    const enFg = buildGuidedItemForPlayer(enSnv, n2, enPlayers[16]!, { locale: 'en' })
    const enSeam = buildGuidedItemForPlayer(enSnv, n1, enPlayers[7]!, { locale: 'en' })
    const enStrings = [
      createInitialGuidedDraft(enCere, 'en', 'choose-player-role-mad').promptText,
      createInitialGuidedDraft(enSeam, 'en').promptText,
      composeGuidedActionOutput({
        match: enSnv,
        phase: n1,
        item: enCere,
        draft: { ...createInitialGuidedDraft(enCere, 'en', 'choose-player-role-mad'), selectedTargetIds: ['p1'], selectedRoleId: 'dreamer' },
        locale: 'en',
      }).playerReplyText,
      composeGuidedActionOutput({
        match: enSnv,
        phase: n1,
        item: enDream,
        draft: { ...createInitialGuidedDraft(enDream, 'en'), selectedTargetIds: ['p1'], selectedRoleId: 'clockmaker', selectedRoleIds: ['clockmaker', 'vortox'] },
        locale: 'en',
      }).playerReplyText,
      ...(composeGuidedActionOutput({
        match: enSnv,
        phase: n1,
        item: enSc,
        draft: { ...createInitialGuidedDraft(enSc, 'en'), selectedTargetIds: ['p21'] },
        locale: 'en',
      }).replyMessages?.map((m) => m.text) ?? []),
      ...(composeGuidedActionOutput({
        match: enSnv,
        phase: n1,
        item: enEt,
        draft: { ...createInitialGuidedDraft(enEt, 'en', 'curated-eviltwin-mutual-learn'), selectedTargetIds: ['p1'], selectedRoleId: 'clockmaker' },
        locale: 'en',
      }).replyMessages?.map((m) => m.text) ?? []),
      composeGuidedActionOutput({
        match: enSnv,
        phase: n2,
        item: enFg,
        draft: { ...createInitialGuidedDraft(enFg, 'en', 'choose-fanggu-kill'), selectedTargetIds: ['p18'] },
        locale: 'en',
      }).playerReplyText,
    ]
    for (const s of enStrings) {
      expect(/[\u4e00-\u9fff]/.test(s)).toBe(false)
    }
  })

  it('applies Batch 4 (Experimental Townsfolk) alignment-only shifts, Alchemist/Engineer/General/Shugenja/Preacher/Lycanthrope DMs, and EN zero-CJK', () => {
    const allScript = officialRoleLibrary.buildEditionSnapshot('all-roles', 'zh-CN')
    const playersSpec: Player[] = [
      { id: 'p1', seatIndex: 0, name: 'Acro', roleId: 'acrobat' },
      { id: 'p2', seatIndex: 1, name: 'Alch', roleId: 'alchemist' },
      { id: 'p3', seatIndex: 2, name: 'Bal', roleId: 'balloonist' },
      { id: 'p4', seatIndex: 3, name: 'BH', roleId: 'bountyhunter' },
      { id: 'p5', seatIndex: 4, name: 'Choir', roleId: 'choirboy' },
      { id: 'p6', seatIndex: 5, name: 'CL', roleId: 'cultleader' },
      { id: 'p7', seatIndex: 6, name: 'Eng', roleId: 'engineer' },
      { id: 'p8', seatIndex: 7, name: 'Farm', roleId: 'farmer' },
      { id: 'p9', seatIndex: 8, name: 'Gen', roleId: 'general' },
      { id: 'p10', seatIndex: 9, name: 'HP', roleId: 'highpriestess' },
      { id: 'p11', seatIndex: 10, name: 'Hunt', roleId: 'huntsman' },
      { id: 'p12', seatIndex: 11, name: 'King', roleId: 'king' },
      { id: 'p13', seatIndex: 12, name: 'Kni', roleId: 'knight' },
      { id: 'p14', seatIndex: 13, name: 'Lyc', roleId: 'lycanthrope' },
      { id: 'p15', seatIndex: 14, name: 'NW', roleId: 'nightwatchman' },
      { id: 'p16', seatIndex: 15, name: 'Nob', roleId: 'noble' },
      { id: 'p17', seatIndex: 16, name: 'Pix', roleId: 'pixie' },
      { id: 'p18', seatIndex: 17, name: 'Prea', roleId: 'preacher' },
      { id: 'p19', seatIndex: 18, name: 'Shu', roleId: 'shugenja' },
      { id: 'p20', seatIndex: 19, name: 'Stew', roleId: 'steward' },
      { id: 'p21', seatIndex: 20, name: 'VI', roleId: 'villageidiot' },
      { id: 'p22', seatIndex: 21, name: 'Minion', roleId: 'poisoner' },
      { id: 'p23', seatIndex: 22, name: 'Minion2', roleId: 'witch' },
      { id: 'p24', seatIndex: 23, name: 'Demon', roleId: 'imp' },
    ]
    const setupPhase: Phase = { id: 'ph-setup', kind: 'setup', index: 0, label: '准备阶段' }
    const n1: Phase = { id: 'ph-n1', kind: 'night', index: 1, label: '第 1 夜' }
    const d1: Phase = { id: 'ph-d1', kind: 'day', index: 1, label: '第 1 天' }
    const n2: Phase = { id: 'ph-n2', kind: 'night', index: 2, label: '第 2 夜' }
    const match: Match = {
      ...makeSnvMatch(),
      id: 'match-guided-b4',
      script: allScript,
      players: playersSpec,
      phases: [setupPhase, n1, d1, n2],
    }
    const players = derivePlayerTimeline(match).latestPlayers

    // Acrobat
    const acro = buildGuidedItemForPlayer(match, n2, players[0]!, { locale: 'zh-CN' })
    const acroDraft = createInitialGuidedDraft(acro, 'zh-CN')
    expect(acroDraft.promptText).toBe('请选择一名玩家')
    expect(acroDraft.alsoSendReply).toBe(false)

    // Alchemist
    const alch = buildGuidedItemForPlayer(match, n1, players[1]!, { locale: 'zh-CN' })
    const alchDraft = createInitialGuidedDraft(alch, 'zh-CN', 'gain-ability')
    expect(alchDraft.promptText).toBe('')
    expect(alchDraft.alsoSendReply).toBe(true)
    const alchOut = composeGuidedActionOutput({
      match,
      phase: n1,
      item: alch,
      draft: { ...alchDraft, selectedRoleId: 'poisoner' },
      locale: 'zh-CN',
    })
    expect(alchOut.playerReplyText).toBe('你获得了投毒者的能力')
    expect(alchOut.effectiveAlsoSendReply).toBe(true)

    // Bounty Hunter: learn evil + setup evil Townsfolk alignment-only shift
    const bh = buildGuidedItemForPlayer(match, n1, players[3]!, { locale: 'zh-CN' })
    const bhLearnDraft = createInitialGuidedDraft(bh, 'zh-CN', 'learn-players')
    expect(bhLearnDraft.promptText).toBe('')
    expect(bhLearnDraft.alsoSendReply).toBe(true)
    expect(
      composeGuidedActionOutput({
        match,
        phase: n1,
        item: bh,
        draft: { ...bhLearnDraft, selectedTargetIds: ['p22'] },
        locale: 'zh-CN',
      }).playerReplyText,
    ).toBe('你得知：22号玩家')

    const bhSetupOut = composeGuidedActionOutput({
      match,
      phase: setupPhase,
      item: bh,
      draft: { ...createInitialGuidedDraft(bh, 'zh-CN', 'curated-bh-evil-townsfolk'), selectedTargetIds: ['p1'] },
      locale: 'zh-CN',
    })
    expect(bhSetupOut.playerReplyText).toBe('你现在是邪恶阵营')
    expect(bhSetupOut.replyRecipientPlayerIds).toEqual(['p1'])
    expect(bhSetupOut.effectiveAlsoSendReply).toBe(true)

    // Cult Leader: alignment-only shifts
    const cl = buildGuidedItemForPlayer(match, n1, players[5]!, { locale: 'zh-CN' })
    const clDraft = createInitialGuidedDraft(cl, 'zh-CN', 'curated-cultleader-shift')
    expect(
      composeGuidedActionOutput({
        match,
        phase: n1,
        item: cl,
        draft: { ...clDraft, choiceValue: '转为善良阵营' },
        locale: 'zh-CN',
      }).playerReplyText,
    ).toBe('你现在是善良阵营')
    expect(
      composeGuidedActionOutput({
        match,
        phase: n1,
        item: cl,
        draft: { ...clDraft, choiceValue: '转为邪恶阵营' },
        locale: 'zh-CN',
      }).playerReplyText,
    ).toBe('你现在是邪恶阵营')
    const clSame = composeGuidedActionOutput({
      match,
      phase: n1,
      item: cl,
      draft: { ...clDraft, choiceValue: '阵营未变化' },
      locale: 'zh-CN',
    })
    expect(clSame.playerReplyText).toBe('')
    expect(clSame.effectiveAlsoSendReply).toBe(false)

    // Engineer: custom prompt, 1-target cross-seat without [Seat] prefix, 2-target dual messages
    const eng = buildGuidedItemForPlayer(match, n1, players[6]!, { locale: 'zh-CN' })
    const engDraft = createInitialGuidedDraft(eng, 'zh-CN', 'curated-engineer-transform')
    expect(engDraft.promptText).toBe('可以选择变更恶魔或所有爪牙的角色')
    expect(engDraft.alsoSendReply).toBe(false)
    const engDemon = composeGuidedActionOutput({
      match,
      phase: n1,
      item: eng,
      draft: {
        ...engDraft,
        choiceValue: '变更恶魔',
        selectedTargetIds: ['p24'],
        selectedRoleId: 'vortox',
        selectedRoleIds: ['vortox'],
      },
      locale: 'zh-CN',
    })
    expect(engDemon.playerReplyText).toBe('你现在是：涡流')
    expect(engDemon.playerReplyText).not.toContain('[')
    expect(engDemon.replyMessages).toEqual([{ playerId: 'p24', text: '你现在是：涡流' }])
    expect(engDemon.effectiveAlsoSendReply).toBe(true)

    const engTwoMinions = composeGuidedActionOutput({
      match,
      phase: n1,
      item: eng,
      draft: {
        ...engDraft,
        choiceValue: '变更 2 名爪牙',
        selectedTargetIds: ['p22', 'p23'],
        selectedRoleId: 'spy',
        selectedRoleIds: ['spy', 'baron'],
      },
      locale: 'zh-CN',
    })
    expect(engTwoMinions.replyMessages).toEqual([
      { playerId: 'p22', text: '你现在是：间谍' },
      { playerId: 'p23', text: '你现在是：男爵' },
    ])
    expect(engTwoMinions.effectiveAlsoSendReply).toBe(true)

    // Farmer
    const farmer = buildGuidedItemForPlayer(match, n2, players[7]!, { locale: 'zh-CN' })
    const farmerOut = composeGuidedActionOutput({
      match,
      phase: n2,
      item: farmer,
      draft: { ...createInitialGuidedDraft(farmer, 'zh-CN', 'curated-farmer-pass'), selectedTargetIds: ['p3'] },
      locale: 'zh-CN',
    })
    expect(farmerOut.playerReplyText).toBe('你现在是：农夫')
    expect(farmerOut.replyRecipientPlayerIds).toEqual(['p3'])
    expect(farmerOut.effectiveAlsoSendReply).toBe(true)

    // General: Good / Evil / Neither
    const gen = buildGuidedItemForPlayer(match, n1, players[8]!, { locale: 'zh-CN' })
    expect(
      composeGuidedActionOutput({
        match,
        phase: n1,
        item: gen,
        draft: createInitialGuidedDraft(gen, 'zh-CN', 'instant-advantage-good'),
        locale: 'zh-CN',
      }).playerReplyText,
    ).toBe('你得知：善良')
    expect(
      composeGuidedActionOutput({
        match,
        phase: n1,
        item: gen,
        draft: createInitialGuidedDraft(gen, 'zh-CN', 'instant-advantage-evil'),
        locale: 'zh-CN',
      }).playerReplyText,
    ).toBe('你得知：邪恶')
    expect(
      composeGuidedActionOutput({
        match,
        phase: n1,
        item: gen,
        draft: createInitialGuidedDraft(gen, 'zh-CN', 'instant-advantage-even'),
        locale: 'zh-CN',
      }).playerReplyText,
    ).toBe('你得知：均势')

    // Huntsman
    const hunt = buildGuidedItemForPlayer(match, n1, players[10]!, { locale: 'zh-CN' })
    const huntDraft = createInitialGuidedDraft(hunt, 'zh-CN', 'choose-conditional-transform')
    expect(huntDraft.promptText).toBe('可以选择一名玩家')
    expect(huntDraft.alsoSendReply).toBe(false)
    const huntTransform = composeGuidedActionOutput({
      match,
      phase: n1,
      item: hunt,
      draft: {
        ...createInitialGuidedDraft(hunt, 'zh-CN', 'curated-huntsman-transform-role'),
        selectedTargetIds: ['p1'],
        selectedRoleId: 'washerwoman',
      },
      locale: 'zh-CN',
    })
    expect(huntTransform.playerReplyText).toBe('你现在是：洗衣妇')
    expect(huntTransform.replyRecipientPlayerIds).toEqual(['p1'])
    expect(huntTransform.effectiveAlsoSendReply).toBe(true)

    // King
    const king = buildGuidedItemForPlayer(match, n1, players[11]!, { locale: 'zh-CN' })
    const kingN1 = composeGuidedActionOutput({
      match,
      phase: n1,
      item: king,
      draft: { ...createInitialGuidedDraft(king, 'zh-CN', 'curated-king-inform-demon'), selectedTargetIds: ['p24'] },
      locale: 'zh-CN',
    })
    expect(kingN1.playerReplyText).toBe('你得知：12号玩家是国王')
    expect(kingN1.replyRecipientPlayerIds).toEqual(['p24'])
    expect(kingN1.effectiveAlsoSendReply).toBe(true)

    const kingRole = composeGuidedActionOutput({
      match,
      phase: n2,
      item: king,
      draft: { ...createInitialGuidedDraft(king, 'zh-CN', 'learn-roles'), selectedRoleId: 'washerwoman', selectedRoleIds: ['washerwoman'] },
      locale: 'zh-CN',
    })
    expect(kingRole.playerReplyText).toBe('你得知：洗衣妇')
    expect(kingRole.effectiveAlsoSendReply).toBe(true)

    // Lycanthrope: living player prompt
    const lyc = buildGuidedItemForPlayer(match, n2, players[13]!, { locale: 'zh-CN' })
    const lycDraft = createInitialGuidedDraft(lyc, 'zh-CN', 'choose-then-death')
    expect(lycDraft.promptText).toBe('请选择一名存活玩家')
    expect(lycDraft.alsoSendReply).toBe(false)

    // Nightwatchman: revealed vs failed
    const nw = buildGuidedItemForPlayer(match, n1, players[14]!, { locale: 'zh-CN' })
    const nwDraft = createInitialGuidedDraft(nw, 'zh-CN', 'curated-nightwatchman-reveal')
    expect(nwDraft.promptText).toBe('可以选择一名玩家')
    expect(nwDraft.alsoSendReply).toBe(false)
    const nwRevealed = composeGuidedActionOutput({
      match,
      phase: n1,
      item: nw,
      draft: { ...nwDraft, selectedTargetIds: ['p1'], choiceValue: '生效（得知守夜人）' },
      locale: 'zh-CN',
    })
    expect(nwRevealed.playerReplyText).toBe('你得知：15号玩家是守夜人')
    expect(nwRevealed.replyRecipientPlayerIds).toEqual(['p1'])
    expect(nwRevealed.effectiveAlsoSendReply).toBe(true)

    const nwFailed = composeGuidedActionOutput({
      match,
      phase: n1,
      item: nw,
      draft: { ...nwDraft, selectedTargetIds: ['p1'], choiceValue: '未生效（醉酒 / 中毒）' },
      locale: 'zh-CN',
    })
    expect(nwFailed.playerReplyText).toBe('收到')
    expect(nwFailed.effectiveAlsoSendReply).toBe(false)

    // Preacher: miss vs hit Minion (never reveals Preacher seat)
    const prea = buildGuidedItemForPlayer(match, n1, players[17]!, { locale: 'zh-CN' })
    const preaDraft = createInitialGuidedDraft(prea, 'zh-CN', 'choose-conditional-preacher')
    expect(preaDraft.promptText).toBe('请选择一名玩家')
    expect(preaDraft.alsoSendReply).toBe(false)
    const preaMiss = composeGuidedActionOutput({
      match,
      phase: n1,
      item: prea,
      draft: { ...preaDraft, selectedTargetIds: ['p1'] },
      locale: 'zh-CN',
    })
    expect(preaMiss.playerReplyText).toBe('收到')
    expect(preaMiss.effectiveAlsoSendReply).toBe(false)

    const preaHit = composeGuidedActionOutput({
      match,
      phase: n1,
      item: prea,
      draft: { ...preaDraft, selectedTargetIds: ['p22'] },
      locale: 'zh-CN',
    })
    expect(preaHit.playerReplyText).toBe('你被传教士选中，你失去能力')
    expect(preaHit.playerReplyText).not.toContain('18号')
    expect(preaHit.replyRecipientPlayerIds).toEqual(['p22'])
    expect(preaHit.effectiveAlsoSendReply).toBe(true)

    // Shugenja: Clockwise / Counter-clockwise
    const shu = buildGuidedItemForPlayer(match, n1, players[18]!, { locale: 'zh-CN' })
    expect(
      composeGuidedActionOutput({
        match,
        phase: n1,
        item: shu,
        draft: createInitialGuidedDraft(shu, 'zh-CN', 'instant-direction-cw'),
        locale: 'zh-CN',
      }).playerReplyText,
    ).toBe('你得知：顺时针')
    expect(
      composeGuidedActionOutput({
        match,
        phase: n1,
        item: shu,
        draft: createInitialGuidedDraft(shu, 'zh-CN', 'instant-direction-ccw'),
        locale: 'zh-CN',
      }).playerReplyText,
    ).toBe('你得知：逆时针')

    // Simple one-way / Q&A roles
    for (const [idx, phase] of [
      [2, n1],
      [4, n2],
      [9, n1],
      [12, n1],
      [15, n1],
      [16, n1],
      [19, n1],
      [20, n1],
    ] as const) {
      const it = buildGuidedItemForPlayer(match, phase, players[idx]!, { locale: 'zh-CN' })
      const actionId =
        it.roleId === 'balloonist'
          ? 'learn-players'
          : it.roleId === 'pixie'
            ? 'learn-roles'
            : it.roleId === 'villageidiot'
              ? 'choose-then-learn-alignment'
              : it.defaultActionId
      const dr = createInitialGuidedDraft(it, 'zh-CN', actionId)
      expect(dr.alsoSendReply).toBe(true)
      if (it.roleId === 'villageidiot') {
        expect(dr.promptText).toBe('请选择一名玩家')
      } else {
        expect(dr.promptText).toBe('')
      }
    }

    // EN zero-CJK sanity checks for Batch 4
    const enAllScript = officialRoleLibrary.buildEditionSnapshot('all-roles', 'en')
    const enMatch: Match = { ...match, script: enAllScript }
    const enPlayers = derivePlayerTimeline(enMatch).latestPlayers
    const enAlch = buildGuidedItemForPlayer(enMatch, n1, enPlayers[1]!, { locale: 'en' })
    const enCl = buildGuidedItemForPlayer(enMatch, n1, enPlayers[5]!, { locale: 'en' })
    const enEng = buildGuidedItemForPlayer(enMatch, n1, enPlayers[6]!, { locale: 'en' })
    const enGen = buildGuidedItemForPlayer(enMatch, n1, enPlayers[8]!, { locale: 'en' })
    const enLyc = buildGuidedItemForPlayer(enMatch, n2, enPlayers[13]!, { locale: 'en' })
    const enPrea = buildGuidedItemForPlayer(enMatch, n1, enPlayers[17]!, { locale: 'en' })
    const enShu = buildGuidedItemForPlayer(enMatch, n1, enPlayers[18]!, { locale: 'en' })
    const enStrings = [
      composeGuidedActionOutput({
        match: enMatch,
        phase: n1,
        item: enAlch,
        draft: { ...createInitialGuidedDraft(enAlch, 'en', 'gain-ability'), selectedRoleId: 'poisoner' },
        locale: 'en',
      }).playerReplyText,
      composeGuidedActionOutput({
        match: enMatch,
        phase: n1,
        item: enCl,
        draft: { ...createInitialGuidedDraft(enCl, 'en', 'curated-cultleader-shift'), choiceValue: 'Turn Evil' },
        locale: 'en',
      }).playerReplyText,
      createInitialGuidedDraft(enEng, 'en', 'curated-engineer-transform').promptText,
      composeGuidedActionOutput({
        match: enMatch,
        phase: n1,
        item: enGen,
        draft: createInitialGuidedDraft(enGen, 'en', 'instant-advantage-even'),
        locale: 'en',
      }).playerReplyText,
      createInitialGuidedDraft(enLyc, 'en', 'choose-then-death').promptText,
      composeGuidedActionOutput({
        match: enMatch,
        phase: n1,
        item: enPrea,
        draft: { ...createInitialGuidedDraft(enPrea, 'en', 'choose-conditional-preacher'), selectedTargetIds: ['p22'] },
        locale: 'en',
      }).playerReplyText,
      composeGuidedActionOutput({
        match: enMatch,
        phase: n1,
        item: enShu,
        draft: createInitialGuidedDraft(enShu, 'en', 'instant-direction-ccw'),
        locale: 'en',
      }).playerReplyText,
    ]
    for (const s of enStrings) {
      expect(/[\u4e00-\u9fff]/.test(s)).toBe(false)
    }
  })

  it('applies Batch 5 (Experimental Outsiders & Minions) in-play exposure, bluffs, Boffin, Harpy 2-step targets, Hatter/Mezepheles/Organ Grinder, and EN zero-CJK', () => {
    const allScript = officialRoleLibrary.buildEditionSnapshot('all-roles', 'zh-CN')
    const match: Match = {
      ...makeSnvMatch(),
      id: 'm-batch5',
      title: 'Batch 5',
      script: allScript,
      players: [
        { id: 'p1', seatIndex: 0, name: 'P1', roleId: 'damsel' },
        { id: 'p2', seatIndex: 1, name: 'P2', roleId: 'hatter' },
        { id: 'p3', seatIndex: 2, name: 'P3', roleId: 'ogre' },
        { id: 'p4', seatIndex: 3, name: 'P4', roleId: 'plaguedoctor' },
        { id: 'p5', seatIndex: 4, name: 'P5', roleId: 'snitch' },
        { id: 'p6', seatIndex: 5, name: 'P6', roleId: 'boffin' },
        { id: 'p7', seatIndex: 6, name: 'P7', roleId: 'fearmonger' },
        { id: 'p8', seatIndex: 7, name: 'P8', roleId: 'harpy' },
        { id: 'p9', seatIndex: 8, name: 'P9', roleId: 'marionette' },
        { id: 'p10', seatIndex: 9, name: 'P10', roleId: 'mezepheles' },
        { id: 'p11', seatIndex: 10, name: 'P11', roleId: 'organgrinder' },
        { id: 'p12', seatIndex: 11, name: 'P12', roleId: 'summoner' },
        { id: 'p13', seatIndex: 12, name: 'P13', roleId: 'widow' },
        { id: 'p14', seatIndex: 13, name: 'P14', roleId: 'imp' },
        { id: 'p15', seatIndex: 14, name: 'P15', roleId: 'washerwoman' },
        { id: 'p16', seatIndex: 15, name: 'P16', roleId: 'poisoner' },
        { id: 'p17', seatIndex: 16, name: 'P17', roleId: 'baron' },
      ],
      phases: [
        { id: 'ph-setup', kind: 'setup', index: 0, label: '准备阶段' },
        { id: 'ph-n1', kind: 'night', index: 1, label: '第 1 夜' },
        { id: 'ph-d1', kind: 'day', index: 1, label: '第 1 天' },
        { id: 'ph-n2', kind: 'night', index: 2, label: '第 2 夜' },
        { id: 'ph-n3', kind: 'night', index: 3, label: '第 3 夜' },
      ],
      events: [],
    }
    const n1 = match.phases[1]!
    const n2 = match.phases[3]!
    const n3 = match.phases[4]!
    const players = derivePlayerTimeline(match).latestPlayers

    // Damsel: cross-seat to all Minions (excluding Marionette p9)
    const damsel = buildGuidedItemForPlayer(match, n1, players[0]!, { locale: 'zh-CN' })
    const damselOut = composeGuidedActionOutput({
      match,
      phase: n1,
      item: damsel,
      draft: createInitialGuidedDraft(damsel, 'zh-CN', 'curated-damsel-n1'),
      locale: 'zh-CN',
    })
    expect(damselOut.playerReplyText).toBe('得知落难少女在场')
    expect(damselOut.effectiveAlsoSendReply).toBe(true)
    expect(damselOut.replyRecipientPlayerIds).toContain('p16')
    expect(damselOut.replyRecipientPlayerIds).toContain('p17')
    expect(damselOut.replyRecipientPlayerIds).not.toContain('p9')

    // Hatter: prompt to evil players (excluding Marionette) + multi-recipient role changes
    const hatter = buildGuidedItemForPlayer(match, n2, players[1]!, { locale: 'zh-CN' })
    const hatterDraft = createInitialGuidedDraft(hatter, 'zh-CN', 'curated-hatter-tea-party')
    expect(hatterDraft.promptText).toBe('可以选择更换一个新的同类角色')
    const hatterRecipients = resolveGuidedPromptRecipientIds(
      hatter,
      hatter.suggestions.find((s) => s.id === 'curated-hatter-tea-party')!,
      players,
      match.script.roles,
      'zh-CN',
    )
    expect(hatterRecipients).toContain('p14')
    expect(hatterRecipients).toContain('p16')
    expect(hatterRecipients).not.toContain('p9')
    const hatterOut = composeGuidedActionOutput({
      match,
      phase: n2,
      item: hatter,
      draft: {
        ...hatterDraft,
        choiceValue: '2 名邪恶玩家更换角色',
        selectedTargetIds: ['p16', 'p17'],
        selectedRoleIds: ['spy', 'witch'],
      },
      locale: 'zh-CN',
    })
    expect(hatterOut.replyMessages).toEqual([
      { playerId: 'p16', text: '你现在是：间谍' },
      { playerId: 'p17', text: '你现在是：女巫' },
    ])
    expect(hatterOut.effectiveAlsoSendReply).toBe(true)

    // Ogre: prompt other player, default false, ack 收到
    const ogre = buildGuidedItemForPlayer(match, n1, players[2]!, { locale: 'zh-CN' })
    const ogreDraft = createInitialGuidedDraft(ogre, 'zh-CN', 'curated-ogre-choose')
    expect(ogreDraft.promptText).toBe('请选择一名其他玩家')
    expect(ogreDraft.alsoSendReply).toBe(false)
    expect(
      composeGuidedActionOutput({
        match,
        phase: n1,
        item: ogre,
        draft: { ...ogreDraft, selectedTargetIds: ['p15'] },
        locale: 'zh-CN',
      }).playerReplyText,
    ).toBe('收到')

    // Plague Doctor: jinx branch cross-seat gain ability
    const pd = buildGuidedItemForPlayer(match, n2, players[3]!, { locale: 'zh-CN' })
    const pdDraft = createInitialGuidedDraft(pd, 'zh-CN', 'curated-plaguedoctor-death')
    const pdOut = composeGuidedActionOutput({
      match,
      phase: n2,
      item: pd,
      draft: {
        ...pdDraft,
        choiceValue: '相克替代：玩家获得爪牙能力',
        selectedTargetIds: ['p14'],
        selectedRoleId: 'poisoner',
      },
      locale: 'zh-CN',
    })
    expect(pdOut.playerReplyText).toBe('你获得了投毒者的能力')
    expect(pdOut.replyRecipientPlayerIds).toEqual(['p14'])
    expect(pdOut.effectiveAlsoSendReply).toBe(true)

    // Snitch: per-minion 3 bluffs
    const snitch = buildGuidedItemForPlayer(match, n1, players[4]!, { locale: 'zh-CN' })
    const snitchDraft = createInitialGuidedDraft(snitch, 'zh-CN', 'curated-snitch-bluffs')
    const snitchOut = composeGuidedActionOutput({
      match,
      phase: n1,
      item: snitch,
      draft: {
        ...snitchDraft,
        choiceValue: '逐名记录（指定爪牙与 3 个伪装）',
        selectedTargetIds: ['p16'],
        selectedRoleIds: ['washerwoman', 'chef', 'monk'],
      },
      locale: 'zh-CN',
    })
    expect(snitchOut.playerReplyText).toBe('你得知三个伪装：洗衣妇、厨师、僧侣')
    expect(snitchOut.replyRecipientPlayerIds).toEqual(['p16'])
    expect(snitchOut.effectiveAlsoSendReply).toBe(true)

    // Boffin: dual recipients both receive 恶魔获得了{善良角色}的能力
    const boffin = buildGuidedItemForPlayer(match, n1, players[5]!, { locale: 'zh-CN' })
    const boffinDraft = createInitialGuidedDraft(boffin, 'zh-CN', 'curated-boffin-ability')
    const boffinOut = composeGuidedActionOutput({
      match,
      phase: n1,
      item: boffin,
      draft: {
        ...boffinDraft,
        selectedTargetIds: ['p14'],
        selectedRoleId: 'monk',
      },
      locale: 'zh-CN',
    })
    expect(boffinOut.playerReplyText).toBe('恶魔获得了僧侣的能力')
    expect(boffinOut.replyRecipientPlayerIds).toEqual(['p6', 'p14'])
    expect(boffinOut.effectiveAlsoSendReply).toBe(true)

    // Fearmonger: pure pick, default false, ack 收到
    const fm = buildGuidedItemForPlayer(match, n1, players[6]!, { locale: 'zh-CN' })
    const fmDraft = createInitialGuidedDraft(fm, 'zh-CN', 'curated-fearmonger-choose')
    expect(fmDraft.promptText).toBe('请选择一名玩家')
    expect(fmDraft.alsoSendReply).toBe(false)
    expect(
      composeGuidedActionOutput({
        match,
        phase: n1,
        item: fm,
        draft: { ...fmDraft, selectedTargetIds: ['p15'] },
        locale: 'zh-CN',
      }).playerReplyText,
    ).toBe('收到')

    // Harpy: 2-step sequential target count === 2, cross-seat madness to t1 citing t2
    const harpy = buildGuidedItemForPlayer(match, n1, players[7]!, { locale: 'zh-CN' })
    expect(harpy.slotMetaByActionId['curated-harpy-choose']?.expectPlayerCount).toBe(2)
    const harpyDraft = createInitialGuidedDraft(harpy, 'zh-CN', 'curated-harpy-choose')
    expect(harpyDraft.promptText).toBe('请选择两名玩家')
    const harpyOut = composeGuidedActionOutput({
      match,
      phase: n1,
      item: harpy,
      draft: { ...harpyDraft, selectedTargetIds: ['p15', 'p16'] },
      locale: 'zh-CN',
    })
    expect(harpyOut.playerReplyText).toBe('你明天白天和夜晚需要疯狂：16号玩家是邪恶阵营')
    expect(harpyOut.replyRecipientPlayerIds).toEqual(['p15'])
    expect(harpyOut.effectiveAlsoSendReply).toBe(true)

    // Marionette: inform demon
    const mar = buildGuidedItemForPlayer(match, n1, players[8]!, { locale: 'zh-CN' })
    const marOut = composeGuidedActionOutput({
      match,
      phase: n1,
      item: mar,
      draft: {
        ...createInitialGuidedDraft(mar, 'zh-CN', 'curated-marionette-inform-demon'),
        selectedTargetIds: ['p14'],
      },
      locale: 'zh-CN',
    })
    expect(marOut.playerReplyText).toBe('你得知：9号玩家是提线木偶')
    expect(marOut.replyRecipientPlayerIds).toEqual(['p14'])

    // Mezepheles: N1 keyword + turn evil
    const mezN1 = buildGuidedItemForPlayer(match, n1, players[9]!, { locale: 'zh-CN' })
    const mezWordOut = composeGuidedActionOutput({
      match,
      phase: n1,
      item: mezN1,
      draft: {
        ...createInitialGuidedDraft(mezN1, 'zh-CN', 'curated-mezepheles-word'),
        freeText: '月光',
      },
      locale: 'zh-CN',
    })
    expect(mezWordOut.playerReplyText).toBe('你得知：月光')
    const mezN2 = buildGuidedItemForPlayer(match, n2, players[9]!, { locale: 'zh-CN' })
    const mezTurnOut = composeGuidedActionOutput({
      match,
      phase: n2,
      item: mezN2,
      draft: {
        ...createInitialGuidedDraft(mezN2, 'zh-CN', 'curated-mezepheles-turn'),
        selectedTargetIds: ['p15'],
      },
      locale: 'zh-CN',
    })
    expect(mezTurnOut.playerReplyText).toBe('你现在是邪恶阵营')
    expect(mezTurnOut.replyRecipientPlayerIds).toEqual(['p15'])

    // Organ Grinder: prompt 今晚是否选择醉酒, default false, ack 收到
    const og = buildGuidedItemForPlayer(match, n1, players[10]!, { locale: 'zh-CN' })
    const ogDraft = createInitialGuidedDraft(og, 'zh-CN', 'curated-organgrinder-drunk')
    expect(ogDraft.promptText).toBe('今晚是否选择醉酒')
    expect(ogDraft.alsoSendReply).toBe(false)
    expect(
      composeGuidedActionOutput({
        match,
        phase: n1,
        item: og,
        draft: ogDraft,
        locale: 'zh-CN',
      }).playerReplyText,
    ).toBe('收到')

    // Summoner: N1 3 bluffs + N3 create evil demon
    const sumN1 = buildGuidedItemForPlayer(match, n1, players[11]!, { locale: 'zh-CN' })
    expect(
      composeGuidedActionOutput({
        match,
        phase: n1,
        item: sumN1,
        draft: {
          ...createInitialGuidedDraft(sumN1, 'zh-CN', 'learn-roles'),
          selectedRoleIds: ['washerwoman', 'chef', 'monk'],
        },
        locale: 'zh-CN',
      }).playerReplyText,
    ).toBe('你得知三个伪装：洗衣妇、厨师、僧侣')
    const sumN3 = buildGuidedItemForPlayer(match, n3, players[11]!, { locale: 'zh-CN' })
    const sumCreateDraft = createInitialGuidedDraft(sumN3, 'zh-CN', 'curated-summoner-create-demon')
    expect(sumCreateDraft.promptText).toBe('请选择一名玩家和一个恶魔角色')
    const sumCreateOut = composeGuidedActionOutput({
      match,
      phase: n3,
      item: sumN3,
      draft: {
        ...sumCreateDraft,
        selectedTargetIds: ['p15'],
        selectedRoleId: 'imp',
      },
      locale: 'zh-CN',
    })
    expect(sumCreateOut.playerReplyText).toBe('你现在是邪恶的：小恶魔')
    expect(sumCreateOut.replyRecipientPlayerIds).toEqual(['p15'])

    // Widow: poison pick default false + inform good 得知寡妇在场
    const widow = buildGuidedItemForPlayer(match, n1, players[12]!, { locale: 'zh-CN' })
    const widowPoisonDraft = createInitialGuidedDraft(widow, 'zh-CN', 'curated-widow-grimoire-poison')
    expect(widowPoisonDraft.promptText).toBe('请选择一名玩家')
    expect(widowPoisonDraft.alsoSendReply).toBe(false)
    const widowInformOut = composeGuidedActionOutput({
      match,
      phase: n1,
      item: widow,
      draft: {
        ...createInitialGuidedDraft(widow, 'zh-CN', 'curated-widow-inform-good'),
        selectedTargetIds: ['p15'],
      },
      locale: 'zh-CN',
    })
    expect(widowInformOut.playerReplyText).toBe('得知寡妇在场')
    expect(widowInformOut.replyRecipientPlayerIds).toEqual(['p15'])

    // EN zero-CJK checks for Batch 5
    const enAllScript = officialRoleLibrary.buildEditionSnapshot('all-roles', 'en')
    const enMatch: Match = { ...match, script: enAllScript }
    const enPlayers = derivePlayerTimeline(enMatch).latestPlayers
    const enDamsel = buildGuidedItemForPlayer(enMatch, n1, enPlayers[0]!, { locale: 'en' })
    const enHatter = buildGuidedItemForPlayer(enMatch, n2, enPlayers[1]!, { locale: 'en' })
    const enSnitch = buildGuidedItemForPlayer(enMatch, n1, enPlayers[4]!, { locale: 'en' })
    const enBoffin = buildGuidedItemForPlayer(enMatch, n1, enPlayers[5]!, { locale: 'en' })
    const enHarpy = buildGuidedItemForPlayer(enMatch, n1, enPlayers[7]!, { locale: 'en' })
    const enMez = buildGuidedItemForPlayer(enMatch, n1, enPlayers[9]!, { locale: 'en' })
    const enOg = buildGuidedItemForPlayer(enMatch, n1, enPlayers[10]!, { locale: 'en' })
    const enSumN3 = buildGuidedItemForPlayer(enMatch, n3, enPlayers[11]!, { locale: 'en' })
    const enWidow = buildGuidedItemForPlayer(enMatch, n1, enPlayers[12]!, { locale: 'en' })
    const enStrings = [
      composeGuidedActionOutput({
        match: enMatch,
        phase: n1,
        item: enDamsel,
        draft: createInitialGuidedDraft(enDamsel, 'en', 'curated-damsel-n1'),
        locale: 'en',
      }).playerReplyText,
      createInitialGuidedDraft(enHatter, 'en', 'curated-hatter-tea-party').promptText,
      composeGuidedActionOutput({
        match: enMatch,
        phase: n1,
        item: enSnitch,
        draft: {
          ...createInitialGuidedDraft(enSnitch, 'en', 'curated-snitch-bluffs'),
          choiceValue: 'Record 3 bluffs for 1 Minion',
          selectedTargetIds: ['p16'],
          selectedRoleIds: ['washerwoman', 'chef', 'monk'],
        },
        locale: 'en',
      }).playerReplyText,
      composeGuidedActionOutput({
        match: enMatch,
        phase: n1,
        item: enBoffin,
        draft: {
          ...createInitialGuidedDraft(enBoffin, 'en', 'curated-boffin-ability'),
          selectedTargetIds: ['p14'],
          selectedRoleId: 'monk',
        },
        locale: 'en',
      }).playerReplyText,
      composeGuidedActionOutput({
        match: enMatch,
        phase: n1,
        item: enHarpy,
        draft: {
          ...createInitialGuidedDraft(enHarpy, 'en', 'curated-harpy-choose'),
          selectedTargetIds: ['p15', 'p16'],
        },
        locale: 'en',
      }).playerReplyText,
      composeGuidedActionOutput({
        match: enMatch,
        phase: n1,
        item: enMez,
        draft: {
          ...createInitialGuidedDraft(enMez, 'en', 'curated-mezepheles-word'),
          freeText: 'Moonlight',
        },
        locale: 'en',
      }).playerReplyText,
      createInitialGuidedDraft(enOg, 'en', 'curated-organgrinder-drunk').promptText,
      createInitialGuidedDraft(enSumN3, 'en', 'curated-summoner-create-demon').promptText,
      composeGuidedActionOutput({
        match: enMatch,
        phase: n1,
        item: enWidow,
        draft: {
          ...createInitialGuidedDraft(enWidow, 'en', 'curated-widow-inform-good'),
          selectedTargetIds: ['p15'],
        },
        locale: 'en',
      }).playerReplyText,
    ]
    for (const s of enStrings) {
      expect(s.length).toBeGreaterThan(0)
      expect(/[\u4e00-\u9fff]/.test(s)).toBe(false)
    }
  })

  it('applies Batch 6 (Experimental Demons, Travelers & Qutler) Al-Hadikhia, Kazali, Lil Monsta, Lleech, Typhon, Ojo, Riot, Yaggababble, Barista, Bone Collector, Cacklejack, Harlot, Qutler, Legion silent, and EN zero-CJK', () => {
    const allScript = officialRoleLibrary.buildEditionSnapshot('all-roles', 'zh-CN')
    const match: Match = {
      ...makeSnvMatch(),
      id: 'm-batch6',
      title: 'Batch 6',
      script: allScript,
      players: [
        { id: 'p1', seatIndex: 0, name: 'P1', roleId: 'alhadikhia' },
        { id: 'p2', seatIndex: 1, name: 'P2', roleId: 'kazali' },
        { id: 'p3', seatIndex: 2, name: 'P3', roleId: 'lilmonsta' },
        { id: 'p4', seatIndex: 3, name: 'P4', roleId: 'lleech' },
        { id: 'p5', seatIndex: 4, name: 'P5', roleId: 'lordoftyphon' },
        { id: 'p6', seatIndex: 5, name: 'P6', roleId: 'ojo' },
        { id: 'p7', seatIndex: 6, name: 'P7', roleId: 'riot' },
        { id: 'p8', seatIndex: 7, name: 'P8', roleId: 'yaggababble' },
        { id: 'p9', seatIndex: 8, name: 'P9', roleId: 'legion' },
        { id: 'p10', seatIndex: 9, name: 'P10', roleId: 'apprentice' },
        { id: 'p11', seatIndex: 10, name: 'P11', roleId: 'barista' },
        { id: 'p12', seatIndex: 11, name: 'P12', roleId: 'bonecollector' },
        { id: 'p13', seatIndex: 12, name: 'P13', roleId: 'bureaucrat' },
        { id: 'p14', seatIndex: 13, name: 'P14', roleId: 'cacklejack' },
        { id: 'p15', seatIndex: 14, name: 'P15', roleId: 'harlot' },
        { id: 'p16', seatIndex: 15, name: 'P16', roleId: 'thief' },
        { id: 'p17', seatIndex: 16, name: 'P17', roleId: 'qutler' },
        { id: 'p18', seatIndex: 17, name: 'P18', roleId: 'poisoner' },
        { id: 'p19', seatIndex: 18, name: 'P19', roleId: 'baron' },
        { id: 'p20', seatIndex: 19, name: 'P20', roleId: 'marionette' },
        { id: 'p21', seatIndex: 20, name: 'P21', roleId: 'washerwoman' },
        { id: 'p22', seatIndex: 21, name: 'P22', roleId: 'empath' },
        { id: 'p23', seatIndex: 22, name: 'P23', roleId: 'monk' },
      ],
      phases: [
        { id: 'ph-setup', kind: 'setup', index: 0, label: '准备阶段' },
        { id: 'ph-n1', kind: 'night', index: 1, label: '第 1 夜' },
        { id: 'ph-d1', kind: 'day', index: 1, label: '第 1 天' },
        { id: 'ph-n2', kind: 'night', index: 2, label: '第 2 夜' },
      ],
      events: [],
    }
    const n1 = match.phases[1]!
    const n2 = match.phases[3]!
    const players = derivePlayerTimeline(match).latestPlayers

    // Al-Hadikhia: optional 3-player prompt + cross-seat live/die prompt to 3 targets
    const alh = buildGuidedItemForPlayer(match, n2, players[0]!, { locale: 'zh-CN' })
    const alhDraft = createInitialGuidedDraft(alh, 'zh-CN', 'curated-alhadikhia-choose')
    expect(alhDraft.promptText).toBe('可以选择三名玩家')
    expect(alhDraft.alsoSendReply).toBe(false)
    const alhOut = composeGuidedActionOutput({
      match,
      phase: n2,
      item: alh,
      draft: { ...alhDraft, selectedTargetIds: ['p21', 'p22', 'p23'] },
      locale: 'zh-CN',
    })
    expect(alhOut.playerReplyText).toBe('请选择生或死')
    expect(alhOut.replyRecipientPlayerIds).toEqual(['p21', 'p22', 'p23'])
    expect(alhOut.effectiveAlsoSendReply).toBe(true)
    expect(createInitialGuidedDraft(alh, 'zh-CN', 'choose-players').promptText).toBe('可以选择三名玩家')

    // Kazali: N1 prompt + multi-recipient evil minion role changes
    const kaz = buildGuidedItemForPlayer(match, n1, players[1]!, { locale: 'zh-CN' })
    const kazDraft = createInitialGuidedDraft(kaz, 'zh-CN', 'curated-kazali-minions')
    expect(kazDraft.promptText).toBe('请选择要变为邪恶爪牙的玩家与角色')
    expect(kazDraft.alsoSendReply).toBe(false)
    const kazOut = composeGuidedActionOutput({
      match,
      phase: n1,
      item: kaz,
      draft: {
        ...kazDraft,
        choiceValue: '指派 2 名邪恶爪牙',
        selectedTargetIds: ['p21', 'p22'],
        selectedRoleIds: ['poisoner', 'spy'],
      },
      locale: 'zh-CN',
    })
    expect(kazOut.replyMessages).toEqual([
      { playerId: 'p21', text: '你现在是邪恶的：投毒者' },
      { playerId: 'p22', text: '你现在是邪恶的：间谍' },
    ])
    expect(kazOut.effectiveAlsoSendReply).toBe(true)
    const kazN2 = buildGuidedItemForPlayer(match, n2, players[1]!, { locale: 'zh-CN' })
    expect(createInitialGuidedDraft(kazN2, 'zh-CN', 'choose-then-death').promptText).toBe('请选择一名玩家')

    // Lil' Monsta: cross-seat prompt to Minions excluding Marionette
    const lm = buildGuidedItemForPlayer(match, n1, players[2]!, { locale: 'zh-CN' })
    const lmDraft = createInitialGuidedDraft(lm, 'zh-CN', 'curated-lilmonsta-babysit')
    expect(lmDraft.promptText).toBe('请选择今晚照看小怪宝的玩家')
    expect(lmDraft.alsoSendReply).toBe(false)
    const lmRecipients = resolveGuidedPromptRecipientIds(
      lm,
      lm.suggestions.find((s) => s.id === 'curated-lilmonsta-babysit')!,
      players,
      match.script.roles,
      'zh-CN',
    )
    expect(lmRecipients).toContain('p18')
    expect(lmRecipients).toContain('p19')
    expect(lmRecipients).not.toContain('p20')
    expect(
      composeGuidedActionOutput({
        match,
        phase: n1,
        item: lm,
        draft: { ...lmDraft, selectedTargetIds: ['p18'] },
        locale: 'zh-CN',
      }).playerReplyText,
    ).toBe('收到')

    // Lleech: N1 living player, N2+ any player
    const llN1 = buildGuidedItemForPlayer(match, n1, players[3]!, { locale: 'zh-CN' })
    expect(createInitialGuidedDraft(llN1, 'zh-CN', 'choose-then-poison').promptText).toBe('请选择一名存活玩家')
    const llN2 = buildGuidedItemForPlayer(match, n2, players[3]!, { locale: 'zh-CN' })
    expect(createInitialGuidedDraft(llN2, 'zh-CN', 'choose-then-death').promptText).toBe('请选择一名玩家')

    // Lord of Typhon: N1 neighbor evil minion role changes
    const typhon = buildGuidedItemForPlayer(match, n1, players[4]!, { locale: 'zh-CN' })
    const typhonDraft = createInitialGuidedDraft(typhon, 'zh-CN', 'curated-typhon-minions')
    expect(typhonDraft.promptText).toBe('')
    const typhonOut = composeGuidedActionOutput({
      match,
      phase: n1,
      item: typhon,
      draft: {
        ...typhonDraft,
        choiceValue: '转化 2 名邻座为邪恶爪牙',
        selectedTargetIds: ['p21', 'p22'],
        selectedRoleIds: ['witch', 'cerenovus'],
      },
      locale: 'zh-CN',
    })
    expect(typhonOut.replyMessages).toEqual([
      { playerId: 'p21', text: '你现在是邪恶的：女巫' },
      { playerId: 'p22', text: '你现在是邪恶的：洗脑师' },
    ])
    expect(typhonOut.effectiveAlsoSendReply).toBe(true)

    // Ojo: choose 1 role
    const ojo = buildGuidedItemForPlayer(match, n2, players[5]!, { locale: 'zh-CN' })
    const ojoDraft = createInitialGuidedDraft(ojo, 'zh-CN', 'choose-role')
    expect(ojoDraft.promptText).toBe('请选择一个角色')
    expect(ojoDraft.alsoSendReply).toBe(false)

    // Riot: all-minions (includes Marionette) & pick-minions
    const riot = buildGuidedItemForPlayer(match, n2, players[6]!, { locale: 'zh-CN' })
    const riotDraft = createInitialGuidedDraft(riot, 'zh-CN', 'curated-riot-turn-minions')
    const riotAllOut = composeGuidedActionOutput({
      match,
      phase: n2,
      item: riot,
      draft: { ...riotDraft, choiceValue: '群体一键：爪牙们变为暴乱' },
      locale: 'zh-CN',
    })
    expect(riotAllOut.playerReplyText).toBe('你现在是：暴乱')
    expect(riotAllOut.replyRecipientPlayerIds).toEqual(['p18', 'p19', 'p20'])
    expect(riotAllOut.effectiveAlsoSendReply).toBe(true)
    const riotPickOut = composeGuidedActionOutput({
      match,
      phase: n2,
      item: riot,
      draft: {
        ...riotDraft,
        choiceValue: '指定多名玩家变为暴乱',
        selectedTargetIds: ['p18', 'p19'],
      },
      locale: 'zh-CN',
    })
    expect(riotPickOut.playerReplyText).toBe('你现在是：暴乱')
    expect(riotPickOut.replyRecipientPlayerIds).toEqual(['p18', 'p19'])

    // Yaggababble: N1 phrase DM
    const yag = buildGuidedItemForPlayer(match, n1, players[7]!, { locale: 'zh-CN' })
    const yagOut = composeGuidedActionOutput({
      match,
      phase: n1,
      item: yag,
      draft: {
        ...createInitialGuidedDraft(yag, 'zh-CN', 'curated-yaggababble-phrase'),
        freeText: '今晚月亮很圆',
      },
      locale: 'zh-CN',
    })
    expect(yagOut.playerReplyText).toBe('你得知：今晚月亮很圆')
    expect(yagOut.effectiveAlsoSendReply).toBe(true)

    // Legion: silent no DM
    const leg = buildGuidedItemForPlayer(match, n1, players[8]!, { locale: 'zh-CN' })
    const legOut = composeGuidedActionOutput({
      match,
      phase: n1,
      item: leg,
      draft: createInitialGuidedDraft(leg, 'zh-CN', 'curated-legion-n1'),
      locale: 'zh-CN',
    })
    expect(legOut.playerReplyText).toBe('')
    expect(legOut.effectiveAlsoSendReply).toBe(false)

    // Apprentice: gain-ability
    const app = buildGuidedItemForPlayer(match, n1, players[9]!, { locale: 'zh-CN' })
    expect(
      composeGuidedActionOutput({
        match,
        phase: n1,
        item: app,
        draft: { ...createInitialGuidedDraft(app, 'zh-CN', 'gain-ability'), selectedRoleId: 'monk' },
        locale: 'zh-CN',
      }).playerReplyText,
    ).toBe('你获得了僧侣的能力')

    // Barista: no prefix!
    const bar = buildGuidedItemForPlayer(match, n1, players[10]!, { locale: 'zh-CN' })
    const barDraft = createInitialGuidedDraft(bar, 'zh-CN', 'curated-barista-effect')
    const barSober = composeGuidedActionOutput({
      match,
      phase: n1,
      item: bar,
      draft: {
        ...barDraft,
        choiceValue: '清醒且健康（同步清除醉酒与中毒）',
        selectedTargetIds: ['p21'],
      },
      locale: 'zh-CN',
    })
    expect(barSober.playerReplyText).toBe('你今晚清醒且健康')
    expect(barSober.replyRecipientPlayerIds).toEqual(['p21'])
    expect(barSober.effectiveAlsoSendReply).toBe(true)
    const barTwice = composeGuidedActionOutput({
      match,
      phase: n1,
      item: bar,
      draft: {
        ...barDraft,
        choiceValue: '行动两次',
        selectedTargetIds: ['p21'],
      },
      locale: 'zh-CN',
    })
    expect(barTwice.playerReplyText).toBe('你今晚行动两次')
    expect(barTwice.replyRecipientPlayerIds).toEqual(['p21'])

    // Bone Collector: prompt dead player + regain ability DM
    const bc = buildGuidedItemForPlayer(match, n2, players[11]!, { locale: 'zh-CN' })
    const bcDraft = createInitialGuidedDraft(bc, 'zh-CN', 'curated-bonecollector-regain')
    expect(bcDraft.promptText).toBe('请选择一名死亡玩家')
    const bcOut = composeGuidedActionOutput({
      match,
      phase: n2,
      item: bc,
      draft: { ...bcDraft, selectedTargetIds: ['p21'] },
      locale: 'zh-CN',
    })
    expect(bcOut.playerReplyText).toBe('你恢复了自身能力（至下个黄昏）')
    expect(bcOut.replyRecipientPlayerIds).toEqual(['p21'])
    expect(bcOut.effectiveAlsoSendReply).toBe(true)

    // Bureaucrat & Thief: pure pick 1 player
    const bur = buildGuidedItemForPlayer(match, n1, players[12]!, { locale: 'zh-CN' })
    expect(createInitialGuidedDraft(bur, 'zh-CN', 'choose-players').promptText).toBe('请选择一名玩家')
    expect(createInitialGuidedDraft(bur, 'zh-CN', 'choose-players').alsoSendReply).toBe(false)
    const thief = buildGuidedItemForPlayer(match, n1, players[15]!, { locale: 'zh-CN' })
    expect(createInitialGuidedDraft(thief, 'zh-CN', 'choose-players').promptText).toBe('请选择一名玩家')
    expect(createInitialGuidedDraft(thief, 'zh-CN', 'choose-players').alsoSendReply).toBe(false)

    // Cacklejack: night cross-seat role change
    const cj = buildGuidedItemForPlayer(match, n2, players[13]!, { locale: 'zh-CN' })
    const cjOut = composeGuidedActionOutput({
      match,
      phase: n2,
      item: cj,
      draft: {
        ...createInitialGuidedDraft(cj, 'zh-CN', 'curated-cacklejack-night'),
        selectedTargetIds: ['p21'],
        selectedRoleId: 'empath',
      },
      locale: 'zh-CN',
    })
    expect(cjOut.playerReplyText).toBe('你现在是：共情者')
    expect(cjOut.replyRecipientPlayerIds).toEqual(['p21'])

    // Harlot: prompt living player + learn role
    const har = buildGuidedItemForPlayer(match, n2, players[14]!, { locale: 'zh-CN' })
    const harDraft = createInitialGuidedDraft(har, 'zh-CN', 'choose-then-learn-role')
    expect(harDraft.promptText).toBe('请选择一名存活玩家')
    expect(harDraft.alsoSendReply).toBe(true)
    expect(
      composeGuidedActionOutput({
        match,
        phase: n2,
        item: har,
        draft: { ...harDraft, selectedTargetIds: ['p21'], selectedRoleId: 'washerwoman' },
        locale: 'zh-CN',
      }).playerReplyText,
    ).toBe('你得知：21号玩家是洗衣妇')

    // Qutler: prompt other player, default false, ack 收到
    const qut = buildGuidedItemForPlayer(match, n1, players[16]!, { locale: 'zh-CN' })
    const qutDraft = createInitialGuidedDraft(qut, 'zh-CN', 'choose-master')
    expect(qutDraft.promptText).toBe('请选择一名其他玩家')
    expect(qutDraft.alsoSendReply).toBe(false)
    expect(
      composeGuidedActionOutput({
        match,
        phase: n1,
        item: qut,
        draft: { ...qutDraft, selectedTargetIds: ['p21'] },
        locale: 'zh-CN',
      }).playerReplyText,
    ).toBe('收到')

    // EN zero-CJK checks for Batch 6
    const enAllScript = officialRoleLibrary.buildEditionSnapshot('all-roles', 'en')
    const enMatch: Match = { ...match, script: enAllScript }
    const enPlayers = derivePlayerTimeline(enMatch).latestPlayers
    const enAlh = buildGuidedItemForPlayer(enMatch, n2, enPlayers[0]!, { locale: 'en' })
    const enKaz = buildGuidedItemForPlayer(enMatch, n1, enPlayers[1]!, { locale: 'en' })
    const enLm = buildGuidedItemForPlayer(enMatch, n1, enPlayers[2]!, { locale: 'en' })
    const enLl = buildGuidedItemForPlayer(enMatch, n1, enPlayers[3]!, { locale: 'en' })
    const enRiot = buildGuidedItemForPlayer(enMatch, n2, enPlayers[6]!, { locale: 'en' })
    const enBar = buildGuidedItemForPlayer(enMatch, n1, enPlayers[10]!, { locale: 'en' })
    const enBc = buildGuidedItemForPlayer(enMatch, n2, enPlayers[11]!, { locale: 'en' })
    const enHar = buildGuidedItemForPlayer(enMatch, n2, enPlayers[14]!, { locale: 'en' })
    const enQut = buildGuidedItemForPlayer(enMatch, n1, enPlayers[16]!, { locale: 'en' })
    const enStrings = [
      createInitialGuidedDraft(enAlh, 'en', 'curated-alhadikhia-choose').promptText,
      composeGuidedActionOutput({
        match: enMatch,
        phase: n2,
        item: enAlh,
        draft: {
          ...createInitialGuidedDraft(enAlh, 'en', 'curated-alhadikhia-choose'),
          selectedTargetIds: ['p21', 'p22', 'p23'],
        },
        locale: 'en',
      }).playerReplyText,
      createInitialGuidedDraft(enKaz, 'en', 'curated-kazali-minions').promptText,
      createInitialGuidedDraft(enLm, 'en', 'curated-lilmonsta-babysit').promptText,
      createInitialGuidedDraft(enLl, 'en', 'choose-then-poison').promptText,
      composeGuidedActionOutput({
        match: enMatch,
        phase: n2,
        item: enRiot,
        draft: {
          ...createInitialGuidedDraft(enRiot, 'en', 'curated-riot-turn-minions'),
          choiceValue: 'All Minions become Riot',
        },
        locale: 'en',
      }).playerReplyText,
      composeGuidedActionOutput({
        match: enMatch,
        phase: n1,
        item: enBar,
        draft: {
          ...createInitialGuidedDraft(enBar, 'en', 'curated-barista-effect'),
          choiceValue: 'Sober & Healthy (clears drunk & poison)',
          selectedTargetIds: ['p21'],
        },
        locale: 'en',
      }).playerReplyText,
      composeGuidedActionOutput({
        match: enMatch,
        phase: n2,
        item: enBc,
        draft: {
          ...createInitialGuidedDraft(enBc, 'en', 'curated-bonecollector-regain'),
          selectedTargetIds: ['p21'],
        },
        locale: 'en',
      }).playerReplyText,
      createInitialGuidedDraft(enHar, 'en', 'choose-then-learn-role').promptText,
      createInitialGuidedDraft(enQut, 'en', 'choose-master').promptText,
    ]
    for (const s of enStrings) {
      expect(s.length).toBeGreaterThan(0)
      expect(/[\u4e00-\u9fff]/.test(s)).toBe(false)
    }
  })

  it('applies Batch 7 (Huadeng Chushang + revised variants) Bianlianshi silent, Dagengren, Heshang, Langzhong, Qintianjian, Wudaozhe, Xionghaizi, Nichen, Shusheng, Humeiniang, Jinweijun (Revised), Taotie multi-target, and EN zero-CJK', () => {
    const baseScript = officialRoleLibrary.buildEditionSnapshot('all-roles', 'zh-CN')
    const allScript = {
      ...baseScript,
      roles: [
        ...baseScript.roles,
        {
          id: 'jinweijungai',
          name: '禁卫军（改）',
          faction: 'minion' as const,
          source: 'user' as const,
        },
      ],
    }
    const match: Match = {
      ...makeSnvMatch(),
      id: 'm-batch7',
      title: 'Batch 7',
      script: allScript,
      players: [
        { id: 'p1', seatIndex: 0, name: 'P1', roleId: 'bianlianshi' },
        { id: 'p2', seatIndex: 1, name: 'P2', roleId: 'dagengren' },
        { id: 'p3', seatIndex: 2, name: 'P3', roleId: 'heshang' },
        { id: 'p4', seatIndex: 3, name: 'P4', roleId: 'jinyiwei' },
        { id: 'p5', seatIndex: 4, name: 'P5', roleId: 'langzhong' },
        { id: 'p6', seatIndex: 5, name: 'P6', roleId: 'qintianjian' },
        { id: 'p7', seatIndex: 6, name: 'P7', roleId: 'wudaozhe' },
        { id: 'p8', seatIndex: 7, name: 'P8', roleId: 'xionghaizi' },
        { id: 'p9', seatIndex: 8, name: 'P9', roleId: 'nichen' },
        { id: 'p10', seatIndex: 9, name: 'P10', roleId: 'shusheng' },
        { id: 'p11', seatIndex: 10, name: 'P11', roleId: 'humeiniang' },
        { id: 'p12', seatIndex: 11, name: 'P12', roleId: 'jinweijungai' },
        { id: 'p13', seatIndex: 12, name: 'P13', roleId: 'taotie' },
        { id: 'p14', seatIndex: 13, name: 'P14', roleId: 'xizi' },
        { id: 'p15', seatIndex: 14, name: 'P15', roleId: 'imp' },
        { id: 'p16', seatIndex: 15, name: 'P16', roleId: 'washerwoman' },
      ],
      phases: [
        { id: 'ph-setup', kind: 'setup', index: 0, label: '准备阶段' },
        { id: 'ph-n1', kind: 'night', index: 1, label: '第 1 夜' },
        { id: 'ph-d1', kind: 'day', index: 1, label: '第 1 天' },
        { id: 'ph-n2', kind: 'night', index: 2, label: '第 2 夜' },
      ],
      events: [],
    }
    const n1 = match.phases[1]!
    const n2 = match.phases[3]!
    const players = derivePlayerTimeline(match).latestPlayers

    // Bianlianshi: silent on gain-ability (never told they gained a new ability)
    const bls = buildGuidedItemForPlayer(match, n2, players[0]!, { locale: 'zh-CN' })
    const blsOut = composeGuidedActionOutput({
      match,
      phase: n2,
      item: bls,
      draft: {
        ...createInitialGuidedDraft(bls, 'zh-CN', 'gain-ability'),
        selectedRoleId: 'washerwoman',
      },
      locale: 'zh-CN',
    })
    expect(blsOut.playerReplyText).toBe('')
    expect(blsOut.effectiveAlsoSendReply).toBe(false)

    // Dagengren: distance guess prompt + ack
    const dgr = buildGuidedItemForPlayer(match, n2, players[1]!, { locale: 'zh-CN' })
    const dgrDraft = createInitialGuidedDraft(dgr, 'zh-CN', 'curated-dagengren-guess')
    expect(dgrDraft.promptText).toBe('请猜测今晚首个死亡玩家与你的距离')
    expect(dgrDraft.alsoSendReply).toBe(false)
    expect(
      composeGuidedActionOutput({
        match,
        phase: n2,
        item: dgr,
        draft: { ...dgrDraft, numberValue: '2' },
        locale: 'zh-CN',
      }).playerReplyText,
    ).toBe('收到')

    // Heshang: triggered notification
    const hs = buildGuidedItemForPlayer(match, n1, players[2]!, { locale: 'zh-CN' })
    const hsOut = composeGuidedActionOutput({
      match,
      phase: n1,
      item: hs,
      draft: createInitialGuidedDraft(hs, 'zh-CN', 'curated-heshang-trigger'),
      locale: 'zh-CN',
    })
    expect(hsOut.playerReplyText).toBe('你得知：你的能力被触发')
    expect(hsOut.effectiveAlsoSendReply).toBe(true)

    // Jinyiwei: choose 1 player
    const jyw = buildGuidedItemForPlayer(match, n2, players[3]!, { locale: 'zh-CN' })
    expect(createInitialGuidedDraft(jyw, 'zh-CN', 'choose-guard').promptText).toBe('请选择一名玩家')

    // Langzhong: choose 1 other player + learned word
    const lz = buildGuidedItemForPlayer(match, n1, players[4]!, { locale: 'zh-CN' })
    const lzDraft = createInitialGuidedDraft(lz, 'zh-CN', 'curated-langzhong-word')
    expect(lzDraft.promptText).toBe('请选择一名其他玩家')
    expect(
      composeGuidedActionOutput({
        match,
        phase: n1,
        item: lz,
        draft: { ...lzDraft, selectedTargetIds: ['p16'], freeText: '信息' },
        locale: 'zh-CN',
      }).playerReplyText,
    ).toBe('你得知：信息')

    // Qintianjian: normal & adjacent-evil (never leaks false info)
    const qtj = buildGuidedItemForPlayer(match, n1, players[5]!, { locale: 'zh-CN' })
    expect(
      composeGuidedActionOutput({
        match,
        phase: n1,
        item: qtj,
        draft: createInitialGuidedDraft(qtj, 'zh-CN', 'instant-side-left'),
        locale: 'zh-CN',
      }).playerReplyText,
    ).toBe('你得知：左侧')
    const qtjFalse = composeGuidedActionOutput({
      match,
      phase: n1,
      item: qtj,
      draft: {
        ...createInitialGuidedDraft(qtj, 'zh-CN', 'curated-qintianjian-adjacent-evil'),
        choiceValue: '得知错误信息：右侧',
      },
      locale: 'zh-CN',
    })
    expect(qtjFalse.playerReplyText).toBe('你得知：右侧')
    expect(qtjFalse.playerReplyText).not.toContain('错误')

    // Wudaozhe: transform role DM
    const wdz = buildGuidedItemForPlayer(match, n1, players[6]!, { locale: 'zh-CN' })
    expect(
      composeGuidedActionOutput({
        match,
        phase: n1,
        item: wdz,
        draft: {
          ...createInitialGuidedDraft(wdz, 'zh-CN', 'curated-wudaozhe-transform'),
          selectedTargetIds: ['p15'],
          selectedRoleId: 'washerwoman',
        },
        locale: 'zh-CN',
      }).playerReplyText,
    ).toBe('你现在是：洗衣妇')

    // Xionghaizi: choose 1 Townsfolk character
    const xhz = buildGuidedItemForPlayer(match, n1, players[7]!, { locale: 'zh-CN' })
    const xhzDraft = createInitialGuidedDraft(xhz, 'zh-CN', 'curated-xionghaizi-prank')
    expect(xhzDraft.promptText).toBe('请选择一个镇民角色')
    expect(xhzDraft.alsoSendReply).toBe(false)

    // Nichen: actor & target turn evil
    const nc = buildGuidedItemForPlayer(match, n2, players[8]!, { locale: 'zh-CN' })
    const ncDraft = createInitialGuidedDraft(nc, 'zh-CN', 'curated-nichen-turn-evil')
    expect(
      composeGuidedActionOutput({
        match,
        phase: n2,
        item: nc,
        draft: {
          ...ncDraft,
          choiceValue: '标记目标先死于处决 → 逆臣转邪恶',
          selectedTargetIds: ['p16'],
        },
        locale: 'zh-CN',
      }).playerReplyText,
    ).toBe('你现在是邪恶阵营')
    const ncCross = composeGuidedActionOutput({
      match,
      phase: n2,
      item: nc,
      draft: {
        ...ncDraft,
        choiceValue: '逆臣先死于处决 → 目标转邪恶',
        selectedTargetIds: ['p16'],
      },
      locale: 'zh-CN',
    })
    expect(ncCross.playerReplyText).toBe('你现在是邪恶阵营')
    expect(ncCross.replyRecipientPlayerIds).toEqual(['p16'])

    // Shusheng: cross-seat to Demons
    const ss = buildGuidedItemForPlayer(match, n1, players[9]!, { locale: 'zh-CN' })
    const ssOut = composeGuidedActionOutput({
      match,
      phase: n1,
      item: ss,
      draft: createInitialGuidedDraft(ss, 'zh-CN', 'curated-shusheng-n1'),
      locale: 'zh-CN',
    })
    expect(ssOut.playerReplyText).toBe('得知书生在场')
    expect(ssOut.replyRecipientPlayerIds).toEqual(['p13', 'p15'])

    // Humeiniang: charm & turn evil cross-seat
    const hmn = buildGuidedItemForPlayer(match, n1, players[10]!, { locale: 'zh-CN' })
    const hmnCharm = composeGuidedActionOutput({
      match,
      phase: n1,
      item: hmn,
      draft: {
        ...createInitialGuidedDraft(hmn, 'zh-CN', 'curated-humeiniang-charm'),
        selectedTargetIds: ['p16'],
      },
      locale: 'zh-CN',
    })
    expect(hmnCharm.playerReplyText).toBe('得知狐媚娘在场')
    expect(hmnCharm.replyRecipientPlayerIds).toEqual(['p16'])
    const hmnEvil = composeGuidedActionOutput({
      match,
      phase: n2,
      item: buildGuidedItemForPlayer(match, n2, players[10]!, { locale: 'zh-CN' }),
      draft: {
        ...createInitialGuidedDraft(
          buildGuidedItemForPlayer(match, n2, players[10]!, { locale: 'zh-CN' }),
          'zh-CN',
          'curated-humeiniang-turn-evil',
        ),
        selectedTargetIds: ['p16'],
      },
      locale: 'zh-CN',
    })
    expect(hmnEvil.playerReplyText).toBe('你现在是邪恶阵营')
    expect(hmnEvil.replyRecipientPlayerIds).toEqual(['p16'])

    // Jinweijun (Revised): N1 alive or dead prompt
    const jwjg = buildGuidedItemForPlayer(match, n1, players[11]!, { locale: 'zh-CN' })
    expect(createInitialGuidedDraft(jwjg, 'zh-CN', 'curated-jinweijungai-n1').promptText).toBe('请选择存活或死亡')

    // Taotie: allowMultiTargets unlocked + prompt
    const tt = buildGuidedItemForPlayer(match, n2, players[12]!, { locale: 'zh-CN' })
    expect(tt.slotMetaByActionId['choose-then-death']?.allowMultiTargets).toBe(true)
    expect(createInitialGuidedDraft(tt, 'zh-CN', 'choose-then-death').promptText).toBe('请选择任意名玩家')

    // Xizi: silent mutual meet
    const xz = buildGuidedItemForPlayer(match, n1, players[13]!, { locale: 'zh-CN' })
    const xzOut = composeGuidedActionOutput({
      match,
      phase: n1,
      item: xz,
      draft: createInitialGuidedDraft(xz, 'zh-CN', 'curated-xizi-n1'),
      locale: 'zh-CN',
    })
    expect(xzOut.playerReplyText).toBe('')
    expect(xzOut.effectiveAlsoSendReply).toBe(false)

    // EN zero-CJK checks for Batch 7
    const enBaseScript = officialRoleLibrary.buildEditionSnapshot('all-roles', 'en')
    const enAllScript = {
      ...enBaseScript,
      roles: [
        ...enBaseScript.roles,
        {
          id: 'jinweijungai',
          name: 'Jinweijun (Revised)',
          faction: 'minion' as const,
          source: 'user' as const,
        },
      ],
    }
    const enMatch: Match = { ...match, script: enAllScript }
    const enPlayers = derivePlayerTimeline(enMatch).latestPlayers
    const enDgr = buildGuidedItemForPlayer(enMatch, n2, enPlayers[1]!, { locale: 'en' })
    const enHs = buildGuidedItemForPlayer(enMatch, n1, enPlayers[2]!, { locale: 'en' })
    const enXhz = buildGuidedItemForPlayer(enMatch, n1, enPlayers[7]!, { locale: 'en' })
    const enSs = buildGuidedItemForPlayer(enMatch, n1, enPlayers[9]!, { locale: 'en' })
    const enHmn = buildGuidedItemForPlayer(enMatch, n1, enPlayers[10]!, { locale: 'en' })
    const enJwjg = buildGuidedItemForPlayer(enMatch, n1, enPlayers[11]!, { locale: 'en' })
    const enTt = buildGuidedItemForPlayer(enMatch, n2, enPlayers[12]!, { locale: 'en' })
    const enStrings = [
      createInitialGuidedDraft(enDgr, 'en', 'curated-dagengren-guess').promptText,
      composeGuidedActionOutput({
        match: enMatch,
        phase: n1,
        item: enHs,
        draft: createInitialGuidedDraft(enHs, 'en', 'curated-heshang-trigger'),
        locale: 'en',
      }).playerReplyText,
      createInitialGuidedDraft(enXhz, 'en', 'curated-xionghaizi-prank').promptText,
      composeGuidedActionOutput({
        match: enMatch,
        phase: n1,
        item: enSs,
        draft: createInitialGuidedDraft(enSs, 'en', 'curated-shusheng-n1'),
        locale: 'en',
      }).playerReplyText,
      composeGuidedActionOutput({
        match: enMatch,
        phase: n1,
        item: enHmn,
        draft: {
          ...createInitialGuidedDraft(enHmn, 'en', 'curated-humeiniang-charm'),
          selectedTargetIds: ['p16'],
        },
        locale: 'en',
      }).playerReplyText,
      createInitialGuidedDraft(enJwjg, 'en', 'curated-jinweijungai-n1').promptText,
      createInitialGuidedDraft(enTt, 'en', 'choose-then-death').promptText,
    ]
    for (const s of enStrings) {
      expect(s.length).toBeGreaterThan(0)
      expect(/[\u4e00-\u9fff]/.test(s)).toBe(false)
    }
  })

  it('applies Batch 8 (Shanyu Yulai) Tixingguan/Gudiao role-only, Mengpo optional+cross-seat, Guhuoniao silent gain, Chongfei/Niangjiushi/Fangshi/Xuncha/Yinluren/Dianyuzhang/Baojun, Limao swap, and EN zero-CJK', () => {
    const allScript = officialRoleLibrary.buildEditionSnapshot('all-roles', 'zh-CN')
    const match: Match = {
      ...makeSnvMatch(),
      id: 'm-batch8',
      title: 'Batch 8',
      script: allScript,
      players: [
        { id: 'p1', seatIndex: 0, name: 'P1', roleId: 'bingbi' },
        { id: 'p2', seatIndex: 1, name: 'P2', roleId: 'chongfei' },
        { id: 'p3', seatIndex: 2, name: 'P3', roleId: 'daoshi' },
        { id: 'p4', seatIndex: 3, name: 'P4', roleId: 'fangshi' },
        { id: 'p5', seatIndex: 4, name: 'P5', roleId: 'limao' },
        { id: 'p6', seatIndex: 5, name: 'P6', roleId: 'qianke' },
        { id: 'p7', seatIndex: 6, name: 'P7', roleId: 'tixingguan' },
        { id: 'p8', seatIndex: 7, name: 'P8', roleId: 'xuncha' },
        { id: 'p9', seatIndex: 8, name: 'P9', roleId: 'yinluren' },
        { id: 'p10', seatIndex: 9, name: 'P10', roleId: 'yishi' },
        { id: 'p11', seatIndex: 10, name: 'P11', roleId: 'zhen' },
        { id: 'p12', seatIndex: 11, name: 'P12', roleId: 'zhifu' },
        { id: 'p13', seatIndex: 12, name: 'P13', roleId: 'rulianshi' },
        { id: 'p14', seatIndex: 13, name: 'P14', roleId: 'gudiao' },
        { id: 'p15', seatIndex: 14, name: 'P15', roleId: 'huapi' },
        { id: 'p16', seatIndex: 15, name: 'P16', roleId: 'mengpo' },
        { id: 'p17', seatIndex: 16, name: 'P17', roleId: 'niangjiushi' },
        { id: 'p18', seatIndex: 17, name: 'P18', roleId: 'baojunnew' },
        { id: 'p19', seatIndex: 18, name: 'P19', roleId: 'dianyuzhang' },
        { id: 'p20', seatIndex: 19, name: 'P20', roleId: 'guhuoniao' },
        { id: 'p21', seatIndex: 20, name: 'P21', roleId: 'jianning' },
        { id: 'p22', seatIndex: 21, name: 'P22', roleId: 'jiubao' },
        { id: 'p23', seatIndex: 22, name: 'P23', roleId: 'washerwoman' },
      ],
      phases: [
        { id: 'ph-setup', kind: 'setup', index: 0, label: '准备阶段' },
        { id: 'ph-n1', kind: 'night', index: 1, label: '第 1 夜' },
        { id: 'ph-d1', kind: 'day', index: 1, label: '第 1 天' },
        { id: 'ph-n2', kind: 'night', index: 2, label: '第 2 夜' },
      ],
      events: [],
    }
    const n1 = match.phases[1]!
    const n2 = match.phases[3]!
    const players = derivePlayerTimeline(match).latestPlayers

    // Bingbi: seat-only learn
    const bb = buildGuidedItemForPlayer(match, n2, players[0]!, { locale: 'zh-CN' })
    expect(
      composeGuidedActionOutput({
        match,
        phase: n2,
        item: bb,
        draft: {
          ...createInitialGuidedDraft(bb, 'zh-CN', 'curated-bingbi-learn'),
          selectedTargetIds: ['p23'],
        },
        locale: 'zh-CN',
      }).playerReplyText,
    ).toBe('你得知：23号玩家')

    // Chongfei: custom broke-rule message
    const cf = buildGuidedItemForPlayer(match, n2, players[1]!, { locale: 'zh-CN' })
    expect(
      composeGuidedActionOutput({
        match,
        phase: n2,
        item: cf,
        draft: {
          ...createInitialGuidedDraft(cf, 'zh-CN', 'curated-chongfei-break-rule'),
          freeText: '今晚多杀一名邪恶玩家',
        },
        locale: 'zh-CN',
      }).playerReplyText,
    ).toBe('说书人为你打破规则：今晚多杀一名邪恶玩家')

    // Fangshi: N1 choose a number
    const fs = buildGuidedItemForPlayer(match, n1, players[3]!, { locale: 'zh-CN' })
    expect(createInitialGuidedDraft(fs, 'zh-CN', 'curated-fangshi-number').promptText).toBe('请选择一个数字')

    // Limao: dual swap messages
    const lm = buildGuidedItemForPlayer(match, n2, players[4]!, { locale: 'zh-CN' })
    const lmSwapOut = composeGuidedActionOutput({
      match,
      phase: n2,
      item: lm,
      draft: {
        ...createInitialGuidedDraft(lm, 'zh-CN', 'curated-limao-swap'),
        selectedTargetIds: ['p23'],
        selectedRoleId: 'washerwoman',
      },
      locale: 'zh-CN',
    })
    expect(lmSwapOut.replyMessages).toEqual([
      { playerId: 'p5', text: '你现在是：洗衣妇' },
      { playerId: 'p23', text: '你现在是：狸猫' },
    ])

    // Tixingguan: role-only (like Undertaker)
    const txg = buildGuidedItemForPlayer(match, n2, players[6]!, { locale: 'zh-CN' })
    expect(
      composeGuidedActionOutput({
        match,
        phase: n2,
        item: txg,
        draft: {
          ...createInitialGuidedDraft(txg, 'zh-CN', 'learn-player-is-role'),
          selectedTargetIds: ['p23'],
          selectedRoleId: 'washerwoman',
        },
        locale: 'zh-CN',
      }).playerReplyText,
    ).toBe('你得知：洗衣妇')

    // Xuncha: 2 Good characters
    const xc = buildGuidedItemForPlayer(match, n2, players[7]!, { locale: 'zh-CN' })
    expect(createInitialGuidedDraft(xc, 'zh-CN', 'curated-xuncha-patrol').promptText).toBe('请选择两个善良角色')

    // Yinluren: up to 3 players
    const ylr = buildGuidedItemForPlayer(match, n1, players[8]!, { locale: 'zh-CN' })
    expect(createInitialGuidedDraft(ylr, 'zh-CN', 'choose-then-yes-no').promptText).toBe('请选择至多三名玩家')

    // Yishi & Zhifu: Yes/No
    const ys = buildGuidedItemForPlayer(match, n2, players[9]!, { locale: 'zh-CN' })
    expect(
      composeGuidedActionOutput({
        match,
        phase: n2,
        item: ys,
        draft: {
          ...createInitialGuidedDraft(ys, 'zh-CN', 'curated-yishi-result'),
          choiceValue: '得知「否」（放置「得知过否」）',
        },
        locale: 'zh-CN',
      }).playerReplyText,
    ).toBe('你得知：否')
    const zf = buildGuidedItemForPlayer(match, n2, players[11]!, { locale: 'zh-CN' })
    expect(createInitialGuidedDraft(zf, 'zh-CN', 'learn-yes-no').alsoSendReply).toBe(true)

    // Zhen: optional Townsfolk character
    const zh = buildGuidedItemForPlayer(match, n2, players[10]!, { locale: 'zh-CN' })
    expect(createInitialGuidedDraft(zh, 'zh-CN', 'choose-role').promptText).toBe('可以选择一个镇民角色')

    // Rulianshi: evil Demon role change
    const rls = buildGuidedItemForPlayer(match, n2, players[12]!, { locale: 'zh-CN' })
    expect(
      composeGuidedActionOutput({
        match,
        phase: n2,
        item: rls,
        draft: {
          ...createInitialGuidedDraft(rls, 'zh-CN', 'curated-rulianshi-become-demon'),
          selectedTargetIds: ['p23'],
          selectedRoleId: 'imp',
        },
        locale: 'zh-CN',
      }).playerReplyText,
    ).toBe('你现在是邪恶的：小恶魔')

    // Gudiao: role-only learn + reverse direction prompt
    const gd = buildGuidedItemForPlayer(match, n1, players[13]!, { locale: 'zh-CN' })
    expect(
      composeGuidedActionOutput({
        match,
        phase: n1,
        item: gd,
        draft: {
          ...createInitialGuidedDraft(gd, 'zh-CN', 'curated-gudiao-poison'),
          selectedTargetIds: ['p23'],
          selectedRoleId: 'washerwoman',
        },
        locale: 'zh-CN',
      }).playerReplyText,
    ).toBe('你得知：洗衣妇')
    const gdRev = createInitialGuidedDraft(gd, 'zh-CN', 'curated-gudiao-reverse')
    expect(gdRev.promptText).toBe('是否改变飞行方向为逆时针')
    expect(gdRev.alsoSendReply).toBe(false)

    // Mengpo: optional living player + cross-seat 2-choice prompt
    const mp = buildGuidedItemForPlayer(match, n2, players[15]!, { locale: 'zh-CN' })
    const mpDraft = createInitialGuidedDraft(mp, 'zh-CN', 'curated-mengpo-choice')
    expect(mpDraft.promptText).toBe('可以选择一名存活玩家')
    expect(mpDraft.alsoSendReply).toBe(false)
    const mpOut = composeGuidedActionOutput({
      match,
      phase: n2,
      item: mp,
      draft: { ...mpDraft, selectedTargetIds: ['p23'] },
      locale: 'zh-CN',
    })
    expect(mpOut.playerReplyText).toBe('请选择：1. 失去能力 / 2. 死亡但保留能力至黄昏')
    expect(mpOut.replyRecipientPlayerIds).toEqual(['p23'])
    expect(mpOut.effectiveAlsoSendReply).toBe(true)

    // Niangjiushi: Townsfolk + info prompt
    const njs = buildGuidedItemForPlayer(match, n1, players[16]!, { locale: 'zh-CN' })
    expect(createInitialGuidedDraft(njs, 'zh-CN', 'curated-niangjiushi-brew').promptText).toBe(
      '请选择一个镇民角色并提供一条信息',
    )

    // Baojun tyranny (up to 2) & Dianyuzhang (up to 3)
    const bj = buildGuidedItemForPlayer(match, n2, players[17]!, { locale: 'zh-CN' })
    expect(createInitialGuidedDraft(bj, 'zh-CN', 'curated-baojun-tyranny').promptText).toBe('请选择至多两名玩家')
    const dyz = buildGuidedItemForPlayer(match, n1, players[18]!, { locale: 'zh-CN' })
    expect(createInitialGuidedDraft(dyz, 'zh-CN', 'choose-players-deferred').promptText).toBe('请选择至多三名玩家')

    // Guhuoniao: silent gain-ability (never informed of gaining Minion ability)
    const ghn = buildGuidedItemForPlayer(match, n2, players[19]!, { locale: 'zh-CN' })
    expect(createInitialGuidedDraft(ghn, 'zh-CN', 'choose-then-death').promptText).toBe('请选择一名玩家')
    const ghnGainOut = composeGuidedActionOutput({
      match,
      phase: n2,
      item: ghn,
      draft: {
        ...createInitialGuidedDraft(ghn, 'zh-CN', 'curated-guhuoniao-gain'),
        selectedTargetIds: ['p14'],
        selectedRoleId: 'poisoner',
      },
      locale: 'zh-CN',
    })
    expect(ghnGainOut.playerReplyText).toBe('')
    expect(ghnGainOut.effectiveAlsoSendReply).toBe(false)

    // Jianning & Jiubao
    const jn = buildGuidedItemForPlayer(match, n2, players[20]!, { locale: 'zh-CN' })
    expect(createInitialGuidedDraft(jn, 'zh-CN', 'curated-jianning-minion-kill').promptText).toBe('请选择一名玩家')
    const jb = buildGuidedItemForPlayer(match, n1, players[21]!, { locale: 'zh-CN' })
    expect(
      composeGuidedActionOutput({
        match,
        phase: n1,
        item: jb,
        draft: createInitialGuidedDraft(jb, 'zh-CN', 'curated-jiubao-drunk'),
        locale: 'zh-CN',
      }).playerReplyText,
    ).toBe('')

    // EN zero-CJK checks for Batch 8
    const enAllScript = officialRoleLibrary.buildEditionSnapshot('all-roles', 'en')
    const enMatch: Match = { ...match, script: enAllScript }
    const enPlayers = derivePlayerTimeline(enMatch).latestPlayers
    const enCf = buildGuidedItemForPlayer(enMatch, n2, enPlayers[1]!, { locale: 'en' })
    const enFs = buildGuidedItemForPlayer(enMatch, n1, enPlayers[3]!, { locale: 'en' })
    const enXc = buildGuidedItemForPlayer(enMatch, n2, enPlayers[7]!, { locale: 'en' })
    const enYlr = buildGuidedItemForPlayer(enMatch, n1, enPlayers[8]!, { locale: 'en' })
    const enZh = buildGuidedItemForPlayer(enMatch, n2, enPlayers[10]!, { locale: 'en' })
    const enGd = buildGuidedItemForPlayer(enMatch, n1, enPlayers[13]!, { locale: 'en' })
    const enMp = buildGuidedItemForPlayer(enMatch, n2, enPlayers[15]!, { locale: 'en' })
    const enNjs = buildGuidedItemForPlayer(enMatch, n1, enPlayers[16]!, { locale: 'en' })
    const enBj = buildGuidedItemForPlayer(enMatch, n2, enPlayers[17]!, { locale: 'en' })
    const enStrings = [
      composeGuidedActionOutput({
        match: enMatch,
        phase: n2,
        item: enCf,
        draft: { ...createInitialGuidedDraft(enCf, 'en', 'curated-chongfei-break-rule'), freeText: 'Extra kill' },
        locale: 'en',
      }).playerReplyText,
      createInitialGuidedDraft(enFs, 'en', 'curated-fangshi-number').promptText,
      createInitialGuidedDraft(enXc, 'en', 'curated-xuncha-patrol').promptText,
      createInitialGuidedDraft(enYlr, 'en', 'choose-then-yes-no').promptText,
      createInitialGuidedDraft(enZh, 'en', 'choose-role').promptText,
      createInitialGuidedDraft(enGd, 'en', 'curated-gudiao-reverse').promptText,
      createInitialGuidedDraft(enMp, 'en', 'curated-mengpo-choice').promptText,
      composeGuidedActionOutput({
        match: enMatch,
        phase: n2,
        item: enMp,
        draft: { ...createInitialGuidedDraft(enMp, 'en', 'curated-mengpo-choice'), selectedTargetIds: ['p23'] },
        locale: 'en',
      }).playerReplyText,
      createInitialGuidedDraft(enNjs, 'en', 'curated-niangjiushi-brew').promptText,
      createInitialGuidedDraft(enBj, 'en', 'curated-baojun-tyranny').promptText,
    ]
    for (const s of enStrings) {
      expect(s.length).toBeGreaterThan(0)
      expect(/[\u4e00-\u9fff]/.test(s)).toBe(false)
    }
  })

  it('distills Batches 1–8 into generic/homebrew DM inference (optional, qualifiers, role categories, up-to, multi-target, clean mad/instant/custom fallbacks, EN zero-CJK)', () => {
    const baseScript = officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN')
    const hbRoles: RoleDef[] = [
      {
        id: 'hb-opt-living',
        name: '幽灵守卫',
        faction: 'townsfolk',
        source: 'user',
        ability: '每局限一次，你可以选择一名存活玩家，今晚他不会死亡。',
      },
      {
        id: 'hb-upto3',
        name: '灯塔守夜',
        faction: 'townsfolk',
        source: 'user',
        ability: '每个夜晚，你要选择至多三名玩家，你得知他们中是否有邪恶玩家。',
      },
      {
        id: 'hb-townsfolk-role',
        name: '占星学者',
        faction: 'outsider',
        source: 'user',
        ability: '每个夜晚，你要选择一个镇民角色。',
      },
      {
        id: 'hb-setup',
        name: '古老契约',
        faction: 'minion',
        source: 'user',
        ability: '开局时额外增加一名外来者。',
      },
    ]
    const match: Match = {
      ...makeSnvMatch(),
      id: 'm-homebrew',
      title: 'Homebrew',
      script: {
        ...baseScript,
        roles: [...baseScript.roles, ...hbRoles],
      },
      players: [
        { id: 'p1', seatIndex: 0, name: 'H1', roleId: 'hb-opt-living' },
        { id: 'p2', seatIndex: 1, name: 'H2', roleId: 'hb-upto3' },
        { id: 'p3', seatIndex: 2, name: 'H3', roleId: 'hb-townsfolk-role' },
        { id: 'p4', seatIndex: 3, name: 'H4', roleId: 'hb-setup' },
        { id: 'p5', seatIndex: 4, name: 'H5', roleId: 'washerwoman' },
      ],
      phases: [
        { id: 'ph-setup', kind: 'setup', index: 0, label: '准备阶段' },
        { id: 'ph-n1', kind: 'night', index: 1, label: '第 1 夜' },
      ],
      events: [],
    }
    const n1 = match.phases[1]!
    const players = derivePlayerTimeline(match).latestPlayers

    const h1 = buildGuidedItemForPlayer(match, n1, players[0]!, { locale: 'zh-CN' })
    const h2 = buildGuidedItemForPlayer(match, n1, players[1]!, { locale: 'zh-CN' })
    const h3 = buildGuidedItemForPlayer(match, n1, players[2]!, { locale: 'zh-CN' })
    const h4 = buildGuidedItemForPlayer(match, n1, players[3]!, { locale: 'zh-CN' })

    // Optional living player inference
    expect(
      buildGuidedPromptMessage(
        h1,
        {
          id: 'hb-pick-1',
          label: '选择',
          hint: '',
          icon: 'choose',
          action: { kind: 'choose-players', expectedCount: 1 },
        },
        'zh-CN',
      ),
    ).toBe('可以选择一名存活玩家')

    // Up to 3 players inference
    expect(
      buildGuidedPromptMessage(
        h2,
        {
          id: 'hb-pick-3',
          label: '选择',
          hint: '',
          icon: 'choose',
          action: { kind: 'choose-players', expectedCount: 3 },
        },
        'zh-CN',
      ),
    ).toBe('请选择至多三名玩家')

    // Townsfolk role category inference
    expect(
      buildGuidedPromptMessage(
        h3,
        {
          id: 'hb-pick-role',
          label: '选择角色',
          hint: '',
          icon: 'choose',
          action: { kind: 'choose-role' },
        },
        'zh-CN',
      ),
    ).toBe('请选择一个镇民角色')

    // Setup static prompt is empty
    expect(
      buildGuidedPromptMessage(
        h4,
        {
          id: 'hb-setup-note',
          label: '开局标记',
          hint: '',
          icon: 'choose',
          timingOverride: ['setup'],
          action: {
            kind: 'custom-quick-action',
            actionId: 'hb-setup-note',
            label: '开局标记',
            template: '{actor}开局生效',
            isStatic: true,
          },
        },
        'zh-CN',
      ),
    ).toBe('')

    // Clean instant-snippet (no 【角色名】 prefix), clean mad, clean custom-quick-action fallback (no @# leak)
    const instantSugg = {
      id: 'hb-instant-learn',
      label: '得知',
      hint: '',
      icon: 'learn' as const,
      action: {
        kind: 'instant-snippet' as const,
        buildSnippet: (a: string) => `${a}得知了：左侧`,
      },
    }
    const instantItem = {
      ...h1,
      suggestions: [instantSugg],
      slotMetaByActionId: { [instantSugg.id]: classifySuggestionSlotMeta(instantSugg, 'zh-CN') },
    }
    expect(
      composeGuidedActionOutput({
        match,
        phase: n1,
        item: instantItem,
        draft: createInitialGuidedDraft(instantItem, 'zh-CN', instantSugg.id),
        locale: 'zh-CN',
      }).playerReplyText,
    ).toBe('你得知：左侧')

    const madSugg = {
      id: 'hb-mad',
      label: '疯狂',
      hint: '',
      icon: 'mad' as const,
      action: { kind: 'mad' as const },
    }
    const madItem = {
      ...h1,
      suggestions: [madSugg],
      slotMetaByActionId: { [madSugg.id]: classifySuggestionSlotMeta(madSugg, 'zh-CN') },
    }
    expect(
      composeGuidedActionOutput({
        match,
        phase: n1,
        item: madItem,
        draft: { ...createInitialGuidedDraft(madItem, 'zh-CN', madSugg.id), selectedRoleId: 'washerwoman' },
        locale: 'zh-CN',
      }).playerReplyText,
    ).toBe('你明天白天和夜晚需要疯狂自己是：洗衣妇')

    const customSugg = {
      id: 'hb-custom-raw',
      label: '标记',
      hint: '',
      icon: 'custom' as const,
      action: {
        kind: 'custom-quick-action' as const,
        actionId: 'hb-custom-raw',
        label: '标记',
        template: '{actor}标记了{target:目标}',
        isStatic: false,
      },
    }
    const customItem = {
      ...h1,
      suggestions: [customSugg],
      slotMetaByActionId: { [customSugg.id]: classifySuggestionSlotMeta(customSugg, 'zh-CN') },
    }
    const customOut = composeGuidedActionOutput({
      match,
      phase: n1,
      item: customItem,
      draft: { ...createInitialGuidedDraft(customItem, 'zh-CN', customSugg.id), selectedTargetIds: ['p5'] },
      locale: 'zh-CN',
    })
    expect(customOut.playerReplyText).not.toContain('@#')
    expect(customOut.playerReplyText).not.toContain('@@')

    // EN zero-CJK homebrew prompts
    const enRole: RoleDef = {
      id: 'hb-en',
      name: 'Lantern Keeper',
      faction: 'townsfolk',
      source: 'user',
      ability: 'Once per game, you may choose up to 3 players.',
    }
    const enItem = {
      ...h2,
      role: enRole,
      roleName: enRole.name,
    }
    const enPrompts = [
      buildGuidedPromptMessage(
        enItem,
        {
          id: 'hb-en-upto',
          label: 'Pick',
          hint: '',
          icon: 'choose',
          action: { kind: 'choose-players', expectedCount: 3 },
        },
        'en',
      ),
      buildGuidedPromptMessage(
        { ...enItem, role: { ...enRole, ability: 'Each night, choose a Townsfolk character.' } },
        {
          id: 'hb-en-role',
          label: 'Role',
          hint: '',
          icon: 'choose',
          action: { kind: 'choose-role' },
        },
        'en',
      ),
      buildGuidedPromptMessage(
        { ...enItem, role: { ...enRole, ability: 'Choose any number of players.' } },
        {
          id: 'hb-en-any',
          label: 'Any',
          hint: '',
          icon: 'choose',
          action: { kind: 'choose-players' },
        },
        'en',
      ),
    ]
    for (const p of enPrompts) {
      expect(p.length).toBeGreaterThan(0)
      expect(/[\u4e00-\u9fff]/.test(p)).toBe(false)
    }
  })
})
