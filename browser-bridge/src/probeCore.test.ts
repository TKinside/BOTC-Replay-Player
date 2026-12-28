import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  COLLECTOR_STORAGE_KEY,
  buildRosterSeats,
  createPendingEventBuffer,
  createTownsquareObserver,
  diffSeatSnapshots,
  extractBluffIds,
  extractPairIndices,
  extractSeatSnapshots,
  isSystemGroupNoticeLine,
  isWraithMirrorLine,
  parseTownsquareChatLine,
  sendTownsquareStorytellerChat,
  serializeTownsquareSnapshot,
  type GrimoireBridgeEvent,
  type GrimoireBridgeRosterSyncEvent,
  type StorageLike,
  type TownsquareMutation,
  type TownsquareState,
  type TownsquareStore,
} from './probeCore.ts'

function createMemoryStorage(): StorageLike & { dump(): Record<string, string> } {
  const map = new Map<string, string>()
  return {
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null
    },
    setItem(key: string, value: string) {
      map.set(key, value)
    },
    dump() {
      return Object.fromEntries(map.entries())
    },
  }
}

interface RecordedCommit {
  type: string
  payload: unknown
}

function createMockStore(
  initialState: TownsquareState,
  getters: Record<string, unknown> = {},
): TownsquareStore & {
  commits: RecordedCommit[]
  commit(type: string, payload?: unknown, mutator?: (state: TownsquareState) => void): void
} {
  const subscribers = new Set<
    (mutation: TownsquareMutation, state: TownsquareState) => void
  >()
  const commits: RecordedCommit[] = []
  const store: TownsquareStore & {
    commits: RecordedCommit[]
    commit(type: string, payload?: unknown, mutator?: (state: TownsquareState) => void): void
  } = {
    state: initialState,
    getters,
    commits,
    subscribe(fn) {
      subscribers.add(fn)
      return () => {
        subscribers.delete(fn)
      }
    },
    commit(type, payload, mutator) {
      commits.push({ type, payload })
      if (mutator) mutator(store.state)
      for (const fn of subscribers) {
        fn({ type, payload }, store.state)
      }
    },
  }
  return store
}

function makeBaseState(isSpectator = false): TownsquareState {
  return {
    grimoire: { isNight: true },
    edition: { id: 'tb', name: '暗流涌动', isOfficial: true },
    players: {
      bluffs: [{ id: 'chef' }, { id: 'empath' }, {}],
      fabled: [
        { id: 'angel', isCustom: false },
        { id: 'custom_fabled', name: '自定义传奇', isCustom: true },
      ],
      players: [
        {
          id: 'p1',
          name: 'Alice',
          role: { id: 'washerwoman', name: '洗衣妇' },
          isDead: false,
          reminders: [{ role: 'washerwoman', name: '镇民' }],
          stReminders: [],
          chatGroup: 'g-red',
        },
        {
          id: 'p2',
          name: 'Bob',
          role: { id: 'imp', name: '小恶魔' },
          isDead: false,
          reminders: [],
          stReminders: [{ role: 'poisoner', name: '中毒' }],
          chatGroup: 'g-red',
        },
        {
          id: 'p3',
          name: 'Charlie',
          role: {},
          isDead: false,
          reminders: [],
          stReminders: [],
        },
      ],
    },
    session: {
      isSpectator,
      sessionId: 'room-42',
      playerId: 'st-001',
      playerName: '说书人A',
      markedPlayer: -1,
      voteHistory: [],
      chatHistory: [],
    },
  }
}

describe('serializeTownsquareSnapshot', () => {
  it('serializes official edition matching GameStateModal.vue', () => {
    const state = makeBaseState(false)
    const snap = serializeTownsquareSnapshot(state, { customRolesStripped: [{ id: 'x' }] })

    assert.deepEqual(snap.bluffs, ['chef', 'empath'])
    assert.deepEqual(snap.edition, { id: 'tb' })
    assert.equal(snap.roles, '')
    assert.deepEqual(snap.fabled, [
      { id: 'angel' },
      { id: 'custom_fabled', name: '自定义传奇', isCustom: true },
    ])
    assert.equal(snap.players.length, 3)
    assert.equal(snap.players[0]!.role, 'washerwoman')
    assert.equal(snap.players[1]!.role, 'imp')
    assert.deepEqual(snap.players[2]!.role, {})
  })

  it('serializes custom edition with full edition object and customRolesStripped', () => {
    const state = makeBaseState(false)
    state.edition = { id: 'custom-1', name: '自定义剧本', isOfficial: false }
    const customRoles = [{ id: 'myrole', name: '自制角色' }]
    const snap = serializeTownsquareSnapshot(state, { customRolesStripped: customRoles })

    assert.deepEqual(snap.edition, { id: 'custom-1', name: '自定义剧本', isOfficial: false })
    assert.deepEqual(snap.roles, customRoles)
  })

  it('falls back to state.roles Map when customRolesStripped is empty or missing', () => {
    const state = makeBaseState(false)
    state.edition = { id: 'custom-map', name: '自制剧本Map', isOfficial: false }
    state.roles = new Map<string, unknown>([
      ['_meta', { id: '_meta', name: 'ignored' }],
      ['washerwoman', 'washerwoman'],
      [
        'astrologer',
        {
          name: '占星家',
          team: 'townsfolk',
          ability: '每个夜晚，得知两名玩家是否同阵营。',
          isCustom: true,
        },
      ],
    ])

    const snap = serializeTownsquareSnapshot(state, { customRolesStripped: [] })
    assert.ok(Array.isArray(snap.roles))
    assert.equal(snap.roles.length, 2)
    assert.equal(snap.roles[0], 'washerwoman')
    assert.deepEqual(snap.roles[1], {
      id: 'astrologer',
      name: '占星家',
      team: 'townsfolk',
      ability: '每个夜晚，得知两名玩家是否同阵营。',
      isCustom: true,
    })
  })

  it('falls back to state.roles Array and preserves seat custom roles missing from roles', () => {
    const state = makeBaseState(false)
    state.edition = { id: 'custom-arr', name: '自制剧本Array', isOfficial: false }
    state.roles = [
      'chef',
      'homebrew_upgraded',
      { id: 'oracle_hb', name: '神谕者', team: 'outsider', ability: '能力文本', isCustom: true },
    ]
    state.players!.players![0]!.role = {
      id: 'homebrew_upgraded',
      name: '升级自制角色',
      team: 'townsfolk',
      ability: '每晚查验一人。',
      isCustom: true,
    }
    state.players!.players![1]!.role = {
      id: 'shadow_demon',
      name: '暗影恶魔',
      team: 'demon',
      ability: '每晚选择一名玩家死亡。',
      edition: 'custom',
    }

    const snap = serializeTownsquareSnapshot(state, { customRolesStripped: '' })
    assert.ok(Array.isArray(snap.roles))
    const rolesArr = snap.roles as unknown[]
    assert.equal(rolesArr.length, 4)
    assert.equal(rolesArr[0], 'chef')
    assert.deepEqual(rolesArr[1], {
      id: 'homebrew_upgraded',
      name: '升级自制角色',
      team: 'townsfolk',
      ability: '每晚查验一人。',
      isCustom: true,
    })
    assert.deepEqual(rolesArr[2], {
      id: 'oracle_hb',
      name: '神谕者',
      team: 'outsider',
      ability: '能力文本',
      isCustom: true,
    })
    assert.deepEqual(rolesArr[3], {
      id: 'shadow_demon',
      name: '暗影恶魔',
      team: 'demon',
      ability: '每晚选择一名玩家死亡。',
      edition: 'custom',
    })
    assert.equal(snap.players[0]!.role, 'homebrew_upgraded')
    assert.equal(snap.players[1]!.role, 'shadow_demon')
  })

  it('preserves full custom role object on players[].role when official edition has a custom seat role', () => {
    const state = makeBaseState(false)
    state.players!.players![2]!.role = {
      id: 'custom_traveler',
      name: '自制旅行者',
      team: 'traveler',
      ability: '白天可以触发特殊事件。',
      isCustom: true,
    }

    const snap = serializeTownsquareSnapshot(state, {})
    assert.equal(snap.roles, '')
    assert.equal(snap.players[0]!.role, 'washerwoman')
    assert.deepEqual(snap.players[2]!.role, {
      id: 'custom_traveler',
      name: '自制旅行者',
      team: 'traveler',
      ability: '白天可以触发特殊事件。',
      isCustom: true,
    })
  })
})

describe('chat parsing, Wraith mirror & system group notice filtering', () => {
  it('detects Wraith mirror lines accurately', () => {
    assert.equal(isWraithMirrorLine('[亡魂][Alice] 你好'), true)
    assert.equal(isWraithMirrorLine('   [亡魂][说书人] 你看到 2'), true)
    assert.equal(isWraithMirrorLine('Alice: 我怀疑有亡魂'), false)
    assert.equal(isWraithMirrorLine(''), false)
  })

  it('detects system group-chat notices accurately', () => {
    assert.equal(isSystemGroupNoticeLine('[你已加入群聊]'), true)
    assert.equal(isSystemGroupNoticeLine('  [群聊中有 Alice、Bob]'), true)
    assert.equal(isSystemGroupNoticeLine('[Bob加入群聊]'), true)
    assert.equal(isSystemGroupNoticeLine('[Alice离开群聊]'), true)
    assert.equal(isSystemGroupNoticeLine('Alice: 我们去群聊吗'), false)
  })

  it('splits sender and text cleanly while preserving inner colons', () => {
    assert.deepEqual(parseTownsquareChatLine('Alice: 1号和2号之间有1个邪恶'), {
      senderName: 'Alice',
      text: '1号和2号之间有1个邪恶',
    })
    assert.deepEqual(parseTownsquareChatLine('说书人：时间 12:30 开投'), {
      senderName: '说书人',
      text: '时间 12:30 开投',
    })
    assert.deepEqual(parseTownsquareChatLine('无前缀纯文本'), {
      senderName: '',
      text: '无前缀纯文本',
    })
  })
})

describe('diffSeatSnapshots', () => {
  it('computes roleId, isDead, and merged reminders + stReminders diffs', () => {
    const prev = extractSeatSnapshots(makeBaseState(false).players!.players)
    const nextState = makeBaseState(false)
    nextState.players!.players![0]!.isDead = true
    nextState.players!.players![0]!.stReminders = [{ role: 'imp', name: '死亡' }]
    nextState.players!.players![1]!.role = { id: 'scarletwoman' }
    nextState.players!.players![1]!.stReminders = []
    const next = extractSeatSnapshots(nextState.players!.players)

    const diffs = diffSeatSnapshots(prev, next)
    assert.equal(diffs.length, 2)

    assert.deepEqual(diffs[0], {
      kind: 'seat_state_diff',
      seatIndex: 0,
      playerName: 'Alice',
      isDead: true,
      prevIsDead: false,
      addedReminders: [{ role: 'imp', name: '死亡' }],
    })

    assert.deepEqual(diffs[1], {
      kind: 'seat_state_diff',
      seatIndex: 1,
      playerName: 'Bob',
      roleId: 'scarletwoman',
      prevRoleId: 'imp',
      removedReminders: [{ role: 'poisoner', name: '中毒' }],
    })
  })

  it('handles duplicate reminder tokens as a multiset', () => {
    const prev = extractSeatSnapshots([
      {
        id: 'p1',
        name: 'Alice',
        role: { id: 'chef' },
        isDead: false,
        reminders: [
          { role: 'poisoner', name: '中毒' },
          { role: 'poisoner', name: '中毒' },
        ],
      },
    ])
    const next = extractSeatSnapshots([
      {
        id: 'p1',
        name: 'Alice',
        role: { id: 'chef' },
        isDead: false,
        reminders: [{ role: 'poisoner', name: '中毒' }],
      },
    ])
    const diffs = diffSeatSnapshots(prev, next)
    assert.equal(diffs.length, 1)
    assert.deepEqual(diffs[0]!.removedReminders, [{ role: 'poisoner', name: '中毒' }])
    assert.equal(diffs[0]!.addedReminders, undefined)
  })
})

describe('createTownsquareObserver', () => {
  it('stays completely dormant when isSpectator === true', () => {
    const store = createMockStore(makeBaseState(true))
    const storage = createMemoryStorage()
    const events: GrimoireBridgeEvent[] = []
    const observer = createTownsquareObserver({
      store,
      storage,
      onEvent: (ev) => events.push(ev),
    })

    assert.equal(observer.emitSnapshot(), null)
    store.commit('toggleNight', undefined, (st) => {
      st.grimoire!.isNight = false
    })
    store.commit('session/setMarkedPlayer', { val: 1 })
    store.commit('session/addVotes', {
      nominator: 'Alice',
      nominee: 'Bob',
      type: '处决',
      mode: '睁眼',
      votes: 3,
      majority: 2,
      votedPlayers: ['Alice', 'Bob', 'Charlie'],
    })
    store.commit('players/update', {}, (st) => {
      st.players!.players![0]!.isDead = true
    })
    store.commit('session/updateChatReceived', {
      playerId: 'p1',
      message: 'Alice: 查杀2号',
    })

    assert.equal(events.length, 0)
    observer.stop()
  })

  it('emits snapshot, phase_toggle, vote_recorded, execution_marked, seat_state_diff, and st_chat_message in Storyteller mode', () => {
    let clock = 1_700_000_000_000
    const store = createMockStore(makeBaseState(false))
    const storage = createMemoryStorage()
    const events: GrimoireBridgeEvent[] = []

    const observer = createTownsquareObserver({
      store,
      storage,
      now: () => clock,
      createNonce: () => 'nonce-fixed-1',
      onEvent: (ev) => events.push(ev),
    })

    // 1. Opening snapshot
    const snap = observer.emitSnapshot()
    assert.ok(snap)
    assert.equal(snap.kind, 'snapshot')
    assert.equal(snap.seq, 1)
    assert.equal(snap.sessionNonce, 'nonce-fixed-1')
    assert.equal(snap.isNight, true)
    assert.equal(snap.roomLabel, 'room-42')
    const parsedSnap = JSON.parse(snap.grimoireJson) as { players: unknown[]; edition: { id: string } }
    assert.equal(parsedSnap.edition.id, 'tb')
    assert.equal(parsedSnap.players.length, 3)

    // 2. toggleNight -> phase_toggle
    clock += 1000
    store.commit('toggleNight', undefined, (st) => {
      st.grimoire!.isNight = false
    })
    assert.equal(events[1]!.kind, 'phase_toggle')
    assert.equal((events[1] as Extract<GrimoireBridgeEvent, { kind: 'phase_toggle' }>).isNight, false)

    // 3. session/addVotes -> ignores partial ticks, emits completed vote
    store.commit('session/addVotes', [0, 1])
    assert.equal(events.length, 2)

    store.commit('session/addVotes', {
      timestamp: '20:15:00',
      nominator: 'Alice',
      nominee: 'Bob',
      type: '处决',
      mode: '睁眼',
      votes: 2,
      majority: 2,
      votedPlayers: ['Alice', 'Charlie'],
    })
    assert.equal(events.length, 3)
    const voteEv = events[2] as Extract<GrimoireBridgeEvent, { kind: 'vote_recorded' }>
    assert.equal(voteEv.kind, 'vote_recorded')
    assert.equal(voteEv.nominator, 'Alice')
    assert.equal(voteEv.nominee, 'Bob')
    assert.equal(voteEv.type, '处决')
    assert.equal(voteEv.mode, '睁眼')
    assert.equal(voteEv.votes, 2)
    assert.equal(voteEv.majority, 2)
    assert.deepEqual(voteEv.votedPlayers, ['Alice', 'Charlie'])

    // 4. session/setMarkedPlayer -> execution_marked
    store.commit('session/setMarkedPlayer', { val: 1 })
    const markEv = events[3] as Extract<GrimoireBridgeEvent, { kind: 'execution_marked' }>
    assert.equal(markEv.kind, 'execution_marked')
    assert.equal(markEv.seatIndex, 1)
    assert.equal(markEv.playerName, 'Bob')

    // 5. players/update -> seat_state_diff
    store.commit('players/update', {}, (st) => {
      st.players!.players![2]!.role = { id: 'empath' }
      st.players!.players![2]!.reminders = [{ role: 'drunk', name: '是酒鬼' }]
    })
    const seatEv = events[4] as Extract<GrimoireBridgeEvent, { kind: 'seat_state_diff' }>
    assert.equal(seatEv.kind, 'seat_state_diff')
    assert.equal(seatEv.seatIndex, 2)
    assert.equal(seatEv.playerName, 'Charlie')
    assert.equal(seatEv.roleId, 'empath')
    assert.equal(seatEv.prevRoleId, '')
    assert.deepEqual(seatEv.addedReminders, [{ role: 'drunk', name: '是酒鬼' }])

    // 6. Chat: Wraith mirror dropped
    store.commit('session/updateChatReceived', {
      playerId: 'p1',
      message: '[亡魂][Alice] 这条应该被丢弃',
    })
    assert.equal(events.length, 5)

    // 7. Chat: ST sent -> matched via recentStSent within 15s TTL
    store.commit('session/updateChatSent', {
      receivingPlayerId: 'p1',
      message: '你看到 1 号和 3 号之间是洗衣妇',
    })
    clock += 2000
    store.commit('session/updateChatReceived', {
      playerId: 'p1',
      message: '说书人A: 你看到 1 号和 3 号之间是洗衣妇',
    })
    const stChatEv = events[5] as Extract<GrimoireBridgeEvent, { kind: 'st_chat_message' }>
    assert.equal(stChatEv.kind, 'st_chat_message')
    assert.equal(stChatEv.direction, 'st_to_player')
    assert.equal(stChatEv.origin, 'native')
    assert.equal(stChatEv.seatIndex, 0)
    assert.equal(stChatEv.playerName, 'Alice')
    assert.equal(stChatEv.text, '你看到 1 号和 3 号之间是洗衣妇')

    // 8. Chat: Player to ST
    clock += 20_000
    store.commit('session/updateChatReceived', {
      playerId: 'p2',
      message: 'Bob: 今晚我刀1号',
    })
    const playerChatEv = events[6] as Extract<GrimoireBridgeEvent, { kind: 'st_chat_message' }>
    assert.equal(playerChatEv.direction, 'player_to_st')
    assert.equal(playerChatEv.seatIndex, 1)
    assert.equal(playerChatEv.playerName, 'Bob')
    assert.equal(playerChatEv.senderName, 'Bob')
    assert.equal(playerChatEv.text, '今晚我刀1号')

    // 9. Chat: Fallback via state.session.playerName when recentStSent expired
    store.commit('session/updateChatReceived', {
      playerId: 'p2',
      message: '说书人A: 收到，已记录',
    })
    const fallbackStEv = events[7] as Extract<GrimoireBridgeEvent, { kind: 'st_chat_message' }>
    assert.equal(fallbackStEv.direction, 'st_to_player')
    assert.equal(fallbackStEv.senderName, '说书人A')

    // 10. Verify persisted seq & nonce survive observer reload
    assert.ok(storage.getItem(COLLECTOR_STORAGE_KEY))
    observer.stop()

    const events2: GrimoireBridgeEvent[] = []
    const observer2 = createTownsquareObserver({
      store,
      storage,
      now: () => clock + 1000,
      createNonce: () => 'should-not-override',
      onEvent: (ev) => events2.push(ev),
    })
    assert.equal(observer2.getSessionNonce(), 'nonce-fixed-1')
    assert.equal(observer2.getLastSeq(), 8)
    const snap2 = observer2.emitSnapshot()
    assert.equal(snap2?.seq, 9)
    assert.equal(snap2?.sessionNonce, 'nonce-fixed-1')
    observer2.stop()
  })

  it('suppresses group-chat forwards, cross-member echoes, and system group notices', () => {
    let clock = 1_700_000_100_000
    const store = createMockStore(makeBaseState(false))
    const storage = createMemoryStorage()
    const events: GrimoireBridgeEvent[] = []

    const observer = createTownsquareObserver({
      store,
      storage,
      now: () => clock,
      onEvent: (ev) => events.push(ev),
    })

    // 1. Group-chat forward in updateChatSent (Alice's line forwarded to Bob) must NOT enter recentStSent
    store.commit('session/updateChatSent', {
      receivingPlayerId: 'p2',
      message: 'Alice: 咱们聊聊身份',
    })
    // 2. Cross-member echo received on Bob's channel (senderName is Alice != Bob) must be dropped
    clock += 500
    store.commit('session/updateChatReceived', {
      playerId: 'p2',
      message: 'Alice: 咱们聊聊身份',
    })
    // 3. System group notices in both directions must be dropped
    store.commit('session/updateChatSent', {
      receivingPlayerId: 'p1',
      message: '[你已加入群聊]',
    })
    store.commit('session/updateChatReceived', {
      playerId: 'p1',
      message: '[群聊中有 Alice、Bob]',
    })
    store.commit('session/updateChatReceived', {
      playerId: 'p1',
      message: '[Bob离开群聊]',
    })

    assert.equal(events.length, 0)

    // 4. Legitimate message from Bob on Bob's own channel still passes as player_to_st
    store.commit('session/updateChatReceived', {
      playerId: 'p2',
      message: 'Bob: 我是铁匠',
    })
    assert.equal(events.length, 1)
    const ev = events[0] as Extract<GrimoireBridgeEvent, { kind: 'st_chat_message' }>
    assert.equal(ev.direction, 'player_to_st')
    assert.equal(ev.playerId, 'p2')
    assert.equal(ev.text, '我是铁匠')

    observer.stop()
  })
})

describe('sendTownsquareStorytellerChat & observer.sendChat', () => {
  it('commits createChatHistory, updateChatSent, and Wraith fairness mirrors with same-group exclusion', () => {
    const state = makeBaseState(false)
    state.players!.players!.push(
      {
        id: 'p4',
        name: 'WraithSameGroup',
        isWraith: true,
        isUsingWraith: true,
        isAllowRole: true,
        chatGroup: 'g-red',
      },
      {
        id: 'p5',
        name: 'WraithOutside',
        isWraith: true,
        isUsingWraith: true,
        isAllowRole: true,
        chatGroup: 'g-blue',
      },
      {
        id: 'p6',
        name: 'WraithInactive',
        isWraith: true,
        isUsingWraith: false,
        isAllowRole: true,
      },
    )
    const store = createMockStore(state)
    const guidedRecords: Array<{ receivingPlayerId: string; message: string; requestId?: string }> = []

    const res = sendTownsquareStorytellerChat(
      store,
      {
        requestId: 'req-101',
        seatIndex: 0,
        text: '今晚请回复 2 名玩家座位号',
      },
      (rec) => guidedRecords.push(rec),
    )

    assert.equal(res.ok, true)
    if (!res.ok) return
    assert.equal(res.playerId, 'p1')
    assert.equal(res.seatIndex, 0)
    assert.equal(res.playerName, 'Alice')
    assert.equal(res.formattedMessage, '说书人A: 今晚请回复 2 名玩家座位号')
    assert.equal(res.wraithNotifiedCount, 1)

    // Verify commit sequence: createChatHistory -> updateChatSent(p1) -> updateChatSent(p5 WraithOutside only)
    assert.equal(store.commits.length, 3)
    assert.deepEqual(store.commits[0], {
      type: 'session/createChatHistory',
      payload: 'p1',
    })
    assert.deepEqual(store.commits[1], {
      type: 'session/updateChatSent',
      payload: {
        message: '说书人A: 今晚请回复 2 名玩家座位号',
        sendingPlayerId: 'st-001',
        receivingPlayerId: 'p1',
      },
    })
    assert.deepEqual(store.commits[2], {
      type: 'session/updateChatSent',
      payload: {
        message: '[亡魂][（说书人）说书人A: 今晚请回复 2 名玩家座位号]',
        sendingPlayerId: 'st-001',
        receivingPlayerId: 'p5',
      },
    })
    assert.deepEqual(guidedRecords, [
      {
        receivingPlayerId: 'p1',
        message: '说书人A: 今晚请回复 2 名玩家座位号',
        requestId: 'req-101',
      },
    ])
  })

  it('blocks sends in Spectator mode and on empty/unseated seats', () => {
    const spectatorStore = createMockStore(makeBaseState(true))
    const specRes = sendTownsquareStorytellerChat(spectatorStore, {
      playerId: 'p1',
      text: '你好',
    })
    assert.equal(specRes.ok, false)
    assert.equal(spectatorStore.commits.length, 0)

    const emptySeatState = makeBaseState(false)
    emptySeatState.players!.players![2] = { id: '', name: '空位三号', role: {} }
    const stStore = createMockStore(emptySeatState)
    const emptyRes = sendTownsquareStorytellerChat(stStore, {
      seatIndex: 2,
      text: '请回复座位号',
    })
    assert.equal(emptyRes.ok, false)
    if (!emptyRes.ok) {
      assert.match(emptyRes.error, /尚未入座（空座位）/)
      assert.match(emptyRes.error, /仅写入日志/)
    }
    assert.equal(stStore.commits.length, 0)
  })

  it('rejects empty seat 4 even when playerName matches seated seat 1 without leaking', () => {
    const state = makeBaseState(false)
    state.players!.players = [
      {
        id: 'p1',
        name: '占位灵猪',
        role: { id: 'washerwoman', name: '洗衣妇' },
        isDead: false,
        reminders: [],
        stReminders: [],
      },
      { id: 'p2', name: '玩家2', role: {}, isDead: false, reminders: [], stReminders: [] },
      { id: 'p3', name: '玩家3', role: {}, isDead: false, reminders: [], stReminders: [] },
      { id: '', name: '', role: { id: 'imp', name: '小恶魔' }, isDead: false, reminders: [], stReminders: [] },
    ]
    const stStore = createMockStore(state)
    const res = sendTownsquareStorytellerChat(stStore, {
      seatIndex: 3,
      playerId: 'folio-uuid-4',
      playerName: '占位灵猪',
      text: '【小恶魔】今晚请杀一名玩家',
    })
    assert.equal(res.ok, false)
    if (!res.ok) {
      assert.match(res.error, /4号 占位灵猪/)
      assert.match(res.error, /尚未入座/)
    }
    assert.equal(stStore.commits.length, 0)
  })

  it('tags guided echo with origin="guided_console" and requestId via observer.sendChat', () => {
    let clock = 1_700_000_500_000
    const store = createMockStore(makeBaseState(false))
    const storage = createMemoryStorage()
    const events: GrimoireBridgeEvent[] = []
    const observer = createTownsquareObserver({
      store,
      storage,
      now: () => clock,
      onEvent: (ev) => events.push(ev),
    })

    const sendRes = observer.sendChat({
      requestId: 'req-guided-77',
      playerId: 'p1',
      text: '【占卜师】今晚请回复 2 名玩家座位号',
    })
    assert.equal(sendRes.ok, true)
    if (!sendRes.ok) return

    // Townsquare echoes back via session/updateChatReceived
    clock += 300
    store.commit('session/updateChatReceived', {
      playerId: 'p1',
      message: sendRes.formattedMessage,
    })

    assert.equal(events.length, 1)
    const chatEv = events[0] as Extract<GrimoireBridgeEvent, { kind: 'st_chat_message' }>
    assert.equal(chatEv.kind, 'st_chat_message')
    assert.equal(chatEv.direction, 'st_to_player')
    assert.equal(chatEv.origin, 'guided_console')
    assert.equal(chatEv.requestId, 'req-guided-77')
    assert.equal(chatEv.playerId, 'p1')
    assert.equal(chatEv.seatIndex, 0)

    observer.stop()
  })
})

describe('createPendingEventBuffer', () => {
  it('buffers, peeks, acknowledges, and enforces max capacity', () => {
    const buf = createPendingEventBuffer(10)
    for (let i = 1; i <= 12; i++) {
      buf.enqueue({
        kind: 'phase_toggle',
        seq: i,
        sessionNonce: 'n1',
        occurredAt: '2026-01-01T00:00:00.000Z',
        isNight: i % 2 === 1,
      })
    }
    assert.equal(buf.size(), 10)
    assert.equal(buf.peek(2).map((e) => e.seq).join(','), '3,4')
    buf.ackUpTo(8, 'n1')
    assert.equal(buf.size(), 4)
    assert.equal(buf.peek(10).map((e) => e.seq).join(','), '9,10,11,12')
  })
})

describe('Sync v2 roster_sync helpers & observer mutations', () => {
  it('buildRosterSeats, extractPairIndices, and extractBluffIds normalize Townsquare data', () => {
    const seats = buildRosterSeats([
      { id: ' p1 ', name: ' Alice ', role: { id: 'chef' }, isDead: false },
      { id: '', name: '空位2', role: {}, isDead: true },
    ])
    assert.deepEqual(seats, [
      {
        seatIndex: 0,
        grimoirePlayerId: 'p1',
        playerName: 'Alice',
        roleId: 'chef',
        isDead: false,
        isSeated: true,
      },
      {
        seatIndex: 1,
        grimoirePlayerId: '',
        playerName: '空位2',
        roleId: '',
        isDead: true,
        isSeated: false,
      },
    ])

    assert.deepEqual(extractPairIndices([1, 4]), [1, 4])
    assert.deepEqual(extractPairIndices({ from: 3, to: 0 }), [3, 0])
    assert.deepEqual(extractPairIndices({ indexA: 2, indexB: 5 }), [2, 5])
    assert.equal(extractPairIndices({ from: -1, to: 2 }), null)
    assert.equal(extractPairIndices('invalid'), null)

    const st = makeBaseState(false)
    assert.deepEqual(extractBluffIds(st), ['chef', 'empath'])
  })

  it('emits roster_sync on players/swap and players/move with zero fake seat_state_diff', () => {
    const store = createMockStore(makeBaseState(false))
    const storage = createMemoryStorage()
    const events: GrimoireBridgeEvent[] = []
    const observer = createTownsquareObserver({
      store,
      storage,
      onEvent: (ev) => events.push(ev),
    })

    // Swap seat 0 (Alice/washerwoman) and seat 1 (Bob/imp)
    store.commit('players/swap', [0, 1], (st) => {
      const arr = st.players!.players!
      const tmp = arr[0]!
      arr[0] = arr[1]!
      arr[1] = tmp
    })

    assert.equal(events.length, 1)
    const swapEv = events[0] as GrimoireBridgeRosterSyncEvent
    assert.equal(swapEv.kind, 'roster_sync')
    assert.equal(swapEv.reason, 'seat_swap')
    assert.deepEqual(swapEv.swapIndices, [0, 1])
    assert.equal(swapEv.seats[0]!.playerName, 'Bob')
    assert.equal(swapEv.seats[1]!.playerName, 'Alice')

    // Move seat 2 (Charlie) to seat 0
    store.commit('players/move', { from: 2, to: 0 }, (st) => {
      const arr = st.players!.players!
      const [moved] = arr.splice(2, 1)
      arr.splice(0, 0, moved!)
    })

    assert.equal(events.length, 2)
    const moveEv = events[1] as GrimoireBridgeRosterSyncEvent
    assert.equal(moveEv.kind, 'roster_sync')
    assert.equal(moveEv.reason, 'seat_move')
    assert.equal(moveEv.moveFrom, 2)
    assert.equal(moveEv.moveTo, 0)
    assert.equal(moveEv.seats[0]!.playerName, 'Charlie')
    assert.equal(events.filter((e) => e.kind === 'seat_state_diff').length, 0)

    observer.stop()
  })

  it('emits roster_sync on players/add, players/remove, players/clear, players/setBluff, and bulk players/set', () => {
    const store = createMockStore(makeBaseState(false))
    const storage = createMemoryStorage()
    const events: GrimoireBridgeEvent[] = []
    const observer = createTownsquareObserver({
      store,
      storage,
      onEvent: (ev) => events.push(ev),
    })

    store.commit('players/add', {}, (st) => {
      st.players!.players!.push({ id: '', name: '4号空位', role: {}, isDead: false })
    })
    assert.equal((events[0] as GrimoireBridgeRosterSyncEvent).reason, 'seat_added')
    assert.equal((events[0] as GrimoireBridgeRosterSyncEvent).seats.length, 4)

    store.commit('players/remove', 3, (st) => {
      st.players!.players!.splice(3, 1)
    })
    assert.equal((events[1] as GrimoireBridgeRosterSyncEvent).reason, 'seat_removed')
    assert.equal((events[1] as GrimoireBridgeRosterSyncEvent).seats.length, 3)

    store.commit('players/setBluff', {}, (st) => {
      st.players!.bluffs = [{ id: 'librarian' }, { id: 'monk' }, { id: 'slayer' }]
    })
    const bluffEv = events[2] as GrimoireBridgeRosterSyncEvent
    assert.equal(bluffEv.kind, 'roster_sync')
    assert.equal(bluffEv.reason, 'bluffs_changed')
    assert.deepEqual(bluffEv.bluffs, ['librarian', 'monk', 'slayer'])

    // Bulk players/set changing seat count emits bulk_set with zero seat_state_diff
    store.commit('players/set', {}, (st) => {
      st.players!.players = [
        { id: 'p1', name: 'Alice', role: { id: 'chef' }, isDead: false },
        { id: 'p2', name: 'Bob', role: { id: 'imp' }, isDead: false },
      ]
    })
    const bulkEv = events[3] as GrimoireBridgeRosterSyncEvent
    assert.equal(bulkEv.kind, 'roster_sync')
    assert.equal(bulkEv.reason, 'bulk_set')
    assert.equal(bulkEv.seats.length, 2)

    store.commit('players/clear', undefined, (st) => {
      st.players!.players = []
    })
    const clearEv = events[4] as GrimoireBridgeRosterSyncEvent
    assert.equal(clearEv.kind, 'roster_sync')
    assert.equal(clearEv.reason, 'seat_cleared')
    assert.equal(clearEv.seats.length, 0)
    assert.equal(events.filter((e) => e.kind === 'seat_state_diff').length, 0)

    observer.stop()
  })

  it('tracks join/leave/rename and Seat 4 -> Seat 1 relocation within 15s TTL', () => {
    let clock = 1_700_001_000_000
    const state = makeBaseState(false)
    state.players!.players = [
      { id: '', name: '玩家1', role: { id: 'washerwoman' }, isDead: false },
      { id: 'p2', name: 'Bob', role: { id: 'imp' }, isDead: false },
      { id: 'p3', name: 'Charlie', role: { id: 'empath' }, isDead: false },
      { id: 'p4', name: 'Diana', role: { id: 'chef' }, isDead: false },
    ]
    const store = createMockStore(state)
    const storage = createMemoryStorage()
    const events: GrimoireBridgeEvent[] = []
    const observer = createTownsquareObserver({
      store,
      storage,
      now: () => clock,
      onEvent: (ev) => events.push(ev),
    })

    // 1. Rename seated player Bob -> Bobby
    store.commit('players/update', {}, (st) => {
      st.players!.players![1]!.name = 'Bobby'
    })
    const renameEv = events[0] as GrimoireBridgeRosterSyncEvent
    assert.equal(renameEv.kind, 'roster_sync')
    assert.equal(renameEv.reason, 'occupancy_or_name')
    assert.equal(renameEv.relocatedPlayer, undefined)
    assert.equal(renameEv.seats[1]!.playerName, 'Bobby')

    // 2. Diana leaves Seat 4 (index 3)
    clock += 1000
    store.commit('players/update', {}, (st) => {
      st.players!.players![3]!.id = ''
      st.players!.players![3]!.name = '玩家4'
    })
    const leaveEv = events[1] as GrimoireBridgeRosterSyncEvent
    assert.equal(leaveEv.kind, 'roster_sync')
    assert.equal(leaveEv.reason, 'occupancy_or_name')
    assert.equal(leaveEv.seats[3]!.isSeated, false)
    assert.equal(leaveEv.relocatedPlayer, undefined)

    // 3. Diana joins Seat 1 (index 0) within 15s -> relocatedPlayer emitted!
    clock += 4000
    store.commit('players/update', {}, (st) => {
      st.players!.players![0]!.id = 'p4'
      st.players!.players![0]!.name = 'Diana'
    })
    const joinRelocEv = events[2] as GrimoireBridgeRosterSyncEvent
    assert.equal(joinRelocEv.kind, 'roster_sync')
    assert.equal(joinRelocEv.reason, 'occupancy_or_name')
    assert.deepEqual(joinRelocEv.relocatedPlayer, {
      grimoirePlayerId: 'p4',
      playerName: 'Diana',
      fromSeatIndex: 3,
      toSeatIndex: 0,
    })

    // 4. Charlie leaves Seat 3 (index 2), waits > 15s, joins Seat 4 (index 3) -> NOT flagged as relocation
    clock += 1000
    store.commit('players/update', {}, (st) => {
      st.players!.players![2]!.id = ''
      st.players!.players![2]!.name = '玩家3'
    })
    clock += 16_000
    store.commit('players/update', {}, (st) => {
      st.players!.players![3]!.id = 'p3'
      st.players!.players![3]!.name = 'Charlie'
    })
    const expiredJoinEv = events[4] as GrimoireBridgeRosterSyncEvent
    assert.equal(expiredJoinEv.kind, 'roster_sync')
    assert.equal(expiredJoinEv.reason, 'occupancy_or_name')
    assert.equal(expiredJoinEv.relocatedPlayer, undefined)

    observer.stop()
  })
})
