import { describe, expect, it } from 'vitest'
import type { Match, RoleDef, SavedCustomScript, ScriptSnapshot } from '@/domain'
import {
  ANY_PLAYER_GROUP_QUICK_ACTION_KEY,
  buildCustomQuickActionStatusPatches,
  canQuickActionStepAutoAdvance,
  cloneQuickActionsWithFreshIds,
  collectCustomQuickActionPipelineStatusEffects,
  collectUsedCustomQuickActionIds,
  collectUsedGroupQuickActionIds,
  collectUsedScriptGlobalQuickActionIds,
  countGroupCustomQuickActions,
  countScriptCustomQuickActions,
  CUSTOM_QUICK_ACTION_GROUP_PAYLOAD_KEY,
  CUSTOM_QUICK_ACTION_PAYLOAD_KEY,
  draftTemplateFromLogEvent,
  extractMetaQuickActions,
  findCrossScriptQuickActionSources,
  getCustomQuickActionPresets,
  getNextNumberedToken,
  getStepInteractiveSlots,
  groupQuickActionKey,
  inheritQuickActionsForNewVersion,
  isCustomQuickActionComplete,
  isCustomQuickActionPipelineComplete,
  isRoleAllCustomOncePerGame,
  isSingleAutoCommitCustomAction,
  loadOfficialScriptQuickActions,
  lookupCustomQuickActionsForGroup,
  makeSubBranchPickKey,
  mergeOfficialScriptQuickActions,
  mergeScriptCustomRoleActionsMap,
  META_QUICK_ACTIONS_KEY,
  normalizeQuickActionSteps,
  parseCustomQuickActionTemplate,
  parseQuickActionsSnippet,
  QUICK_ACTIONS_SNIPPET_FORMAT,
  renderCustomQuickActionPipeline,
  renderCustomQuickActionTemplate,
  resolveMatchScriptCustomRoleActions,
  resolveOfficialEditionIdFromScript,
  sanitizeCustomQuickAction,
  STORYTELLER_QUICK_ACTION_KEY,
  sanitizeCustomQuickActionStatusEffect,
  sanitizeScriptCustomRoleActionsMap,
  saveOfficialScriptQuickActions,
  SCRIPT_GLOBAL_QUICK_ACTION_ROLE_ID,
  serializeQuickActionsSnippet,
  setRoleQuickActionsInMap,
  splitChoiceOptions,
} from './customRoleQuickActions'

const ROLES: RoleDef[] = [
  { id: 'customhero', name: '英雄', faction: 'townsfolk', source: 'script-json' },
  { id: 'poisoner', name: '投毒者', faction: 'minion', source: 'official' },
]

describe('customRoleQuickActions', () => {
  it('parses static vs slotted templates and deduplicates repeated slots', () => {
    const stat = parseCustomQuickActionTemplate('{actor}宣告了：「今晚无人能被处决」', 'zh-CN')
    expect(stat).toEqual({
      hasActorToken: true,
      slots: [],
      isStatic: true,
    })

    const deduped = parseCustomQuickActionTemplate(
      '{actor}选择了{target}，{target}中毒了',
      'zh-CN',
    )
    expect(deduped.hasActorToken).toBe(true)
    expect(deduped.isStatic).toBe(false)
    expect(deduped.slots).toEqual([
      { key: 'target', kind: 'target', label: '玩家' },
    ])

    const multi = parseCustomQuickActionTemplate(
      '{actor}对{target1}和{target2:邻座}宣告：{text:台词}，并选择{players}与{role}，数字{number}',
      'zh-CN',
    )
    expect(multi.slots).toEqual([
      { key: 'target:1', kind: 'target', label: '玩家 1' },
      { key: 'target:2', kind: 'target', label: '邻座' },
      { key: 'text', kind: 'text', label: '台词' },
      { key: 'players', kind: 'players', label: '多名玩家' },
      { key: 'role', kind: 'role', label: '角色' },
      { key: 'number', kind: 'number', label: '数字' },
    ])
  })

  it('validates completeness and renders markup for normal, claimMode, and previewMode', () => {
    const tpl = '{actor}选择了{target}，并向{players}展示{role}（{number}）：{text:台词}'
    expect(isCustomQuickActionComplete(tpl, { target: 'p2' })).toBe(false)

    const fullValues = {
      target: 'p2',
      players: ['p2', 'p3'],
      role: 'poisoner',
      number: '2',
      text: '风平浪静',
    }
    expect(isCustomQuickActionComplete(tpl, fullValues)).toBe(true)

    const renderedZh = renderCustomQuickActionTemplate(tpl, {
      actorToken: '@#p1',
      values: fullValues,
      roles: ROLES,
      locale: 'zh-CN',
    })
    expect(renderedZh).toBe(
      '@#p1选择了@#p2，并向@#p2、@#p3展示@投毒者（2）：风平浪静',
    )

    const renderedEnClaim = renderCustomQuickActionTemplate('declared: {text}', {
      actorToken: '@#p1',
      actionPrefix: 'claims',
      claimMode: true,
      values: { text: 'peace' },
      roles: ROLES,
      locale: 'en',
    })
    expect(renderedEnClaim).toBe('@#p1 claims declared: peace')

    const preview = renderCustomQuickActionTemplate('{actor}选择了{target}', {
      actorToken: '@#p1',
      values: {},
      roles: ROLES,
      locale: 'zh-CN',
      previewMode: true,
    })
    expect(preview).toBe('@#p1选择了[选玩家]')
  })

  it('sanitizes, extracts meta actions, merges, and sets per-role maps safely', () => {
    expect(sanitizeCustomQuickAction({ label: ' ', template: '{actor}' }, 'qa-1')).toBeNull()
    const clean = sanitizeCustomQuickAction(
      { id: '  ', label: '宣告规则', template: '{actor}宣告了规则', timing: 'first-night', oncePerGame: true },
      'qa-fallback',
    )
    expect(clean).toEqual({
      id: 'qa-fallback',
      label: '宣告规则',
      template: '{actor}宣告了规则',
      timing: 'first-night',
      oncePerGame: true,
    })

    const map = sanitizeScriptCustomRoleActionsMap({
      CustomHero: [clean, { id: 'qa-fallback', label: 'duplicate', template: 'dup' }],
      emptyRole: [],
    })
    expect(map).toEqual({ customhero: [clean] })
    expect(countScriptCustomQuickActions(map)).toBe(1)

    const metaExtracted = extractMetaQuickActions({
      [META_QUICK_ACTIONS_KEY]: {
        customhero: [{ id: 'a1', label: '台词', template: '{actor}宣告：hello' }],
      },
    })
    expect(metaExtracted?.customhero?.[0]?.id).toBe('a1')

    const merged = mergeScriptCustomRoleActionsMap(map, {
      poisoner: [{ id: 'p1', label: '投毒', template: '{actor}毒了{target}' }],
    })
    expect(countScriptCustomQuickActions(merged)).toBe(2)

    const cleared = setRoleQuickActionsInMap(merged, 'customhero', [])
    expect(cleared?.customhero).toBeUndefined()
    expect(cleared?.poisoner).toHaveLength(1)
  })

  it('isolates custom quick actions strictly between scripts sharing identical role IDs', () => {
    const script1: SavedCustomScript = {
      id: 'script-1',
      name: '自制剧本A',
      pinned: false,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      snapshot: {
        origin: { kind: 'townsquare-json' },
        id: 'snap-1',
        name: '自制剧本A',
        roles: ROLES,
      },
      customRoleActions: {
        customhero: [{ id: 's1-qa', label: '剧本A台词', template: '{actor}宣告A' }],
      },
    }
    const script2: SavedCustomScript = {
      id: 'script-2',
      name: '自制剧本B',
      pinned: false,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      snapshot: {
        origin: { kind: 'townsquare-json' },
        id: 'snap-2',
        name: '自制剧本B',
        roles: ROLES,
      },
    }

    const matchSnap1: ScriptSnapshot = {
      ...script1.snapshot,
      meta: { name: '自制剧本A', savedScriptId: 'script-1' },
    }
    const matchSnap2: ScriptSnapshot = {
      ...script2.snapshot,
      meta: { name: '自制剧本B', savedScriptId: 'script-2' },
    }

    expect(
      resolveMatchScriptCustomRoleActions(matchSnap1, [script1, script2], {})?.customhero?.[0]?.id,
    ).toBe('s1-qa')
    expect(
      resolveMatchScriptCustomRoleActions(matchSnap2, [script1, script2], {}),
    ).toBeUndefined()

    const tbSnap: ScriptSnapshot = {
      origin: { kind: 'official-library', editionId: 'trouble-brewing' },
      id: 'trouble-brewing',
      name: '暗流涌动',
      roles: ROLES,
    }
    expect(resolveOfficialEditionIdFromScript(tbSnap)).toBe('tb')
    expect(
      resolveMatchScriptCustomRoleActions(tbSnap, [script1], {
        tb: { poisoner: [{ id: 'tb-p', label: 'TB专属', template: '{actor}毒{target}' }] },
      })?.poisoner?.[0]?.id,
    ).toBe('tb-p')
  })

  it('merges official quick actions, saves/loads gracefully in Node, and collects used IDs by phase', () => {
    const mergedSkip = mergeOfficialScriptQuickActions(
      { tb: { poisoner: [{ id: 'existing', label: '旧', template: 'old' }] } },
      {
        tb: {
          poisoner: [{ id: 'incoming', label: '新', template: 'new' }],
          imp: [{ id: 'imp-1', label: '杀', template: '{actor}杀{target}' }],
        },
        invalidEdition: { imp: [{ id: 'x', label: 'x', template: 'x' }] },
      },
      'skip',
    )
    expect(mergedSkip.tb?.poisoner?.[0]?.id).toBe('existing')
    expect(mergedSkip.tb?.imp?.[0]?.id).toBe('imp-1')
    expect(mergedSkip.invalidEdition).toBeUndefined()

    expect(saveOfficialScriptQuickActions(mergedSkip).tb?.imp?.[0]?.id).toBe('imp-1')
    expect(loadOfficialScriptQuickActions()).toEqual({})

    const match: Match = {
      schemaVersion: 1,
      id: 'm1',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      script: { origin: { kind: 'townsquare-json' }, id: 's1', name: 'S1', roles: ROLES },
      settings: { showPrepPhase: true, showSeatNumbers: true, allowAliases: false },
      players: [{ id: 'p1', seatIndex: 0, name: '1号', roleId: 'customhero' }],
      phases: [
        { id: 'n1', kind: 'night', index: 1, label: '第 1 夜' },
        { id: 'd1', kind: 'day', index: 1, label: '第 1 天' },
        { id: 'n2', kind: 'night', index: 2, label: '第 2 夜' },
      ],
      events: [
        {
          id: 'ev1',
          typeId: 'ability',
          phaseId: 'n1',
          at: '2026-12-01T00:00:00.000Z',
          text: 'used once',
          actorPlayerIds: ['p1'],
          payload: { [CUSTOM_QUICK_ACTION_PAYLOAD_KEY]: ['qa-n1'] },
        },
        {
          id: 'ev2',
          typeId: 'ability',
          phaseId: 'n2',
          at: '2026-12-01T00:00:01.000Z',
          text: 'future',
          actorPlayerIds: ['p1'],
          payload: { [CUSTOM_QUICK_ACTION_PAYLOAD_KEY]: ['qa-future'] },
        },
      ],
      perspective: 'storyteller-omniscient',
    }

    const usedInD1 = collectUsedCustomQuickActionIds(match, 'd1', 'p1')
    expect(usedInD1.has('qa-n1')).toBe(true)
    expect(usedInD1.has('qa-future')).toBe(false)

    const usedExcludingEv1 = collectUsedCustomQuickActionIds(match, 'n2', 'p1', 'ev1')
    expect(usedExcludingEv1.has('qa-n1')).toBe(false)
    expect(usedExcludingEv1.has('qa-future')).toBe(true)
  })

  it('supports {choice:...} slots, auto-commit detection, presets, and status patches', () => {
    const parsedChoice = parseCustomQuickActionTemplate(
      '{actor}得知了{target}为{choice:阵营=善良|邪恶}',
      'zh-CN',
    )
    expect(parsedChoice.slots).toEqual([
      { key: 'target', kind: 'target', label: '玩家' },
      {
        key: 'choice',
        kind: 'choice',
        label: '阵营',
        options: ['善良', '邪恶'],
      },
    ])
    expect(
      isCustomQuickActionComplete(
        '{actor}得知了{target}为{choice:阵营=善良|邪恶}',
        {
          target: 'p1',
          choice: '善良',
        },
      ),
    ).toBe(true)
    expect(
      renderCustomQuickActionTemplate(
        '{actor}得知了{target}为{choice:阵营=善良|邪恶}',
        {
          actorToken: '@#p1',
          values: { target: 'p2', choice: '邪恶' },
          roles: ROLES,
          locale: 'zh-CN',
        },
      ),
    ).toBe('@#p1得知了@#p2为邪恶')

    expect(isSingleAutoCommitCustomAction('{actor}选择了{target}', 'zh-CN')).toBe(true)
    expect(isSingleAutoCommitCustomAction('{actor}猜测{role}', 'zh-CN')).toBe(true)
    expect(isSingleAutoCommitCustomAction('{choice:是|否}', 'zh-CN')).toBe(true)
    expect(isSingleAutoCommitCustomAction('{actor}宣告了：「{text:台词}」', 'zh-CN')).toBe(false)
    expect(isSingleAutoCommitCustomAction('{actor}选择了{target}和{role}', 'zh-CN')).toBe(false)
    expect(isSingleAutoCommitCustomAction('{actor}跳过夜晚', 'zh-CN')).toBe(false)

    expect(sanitizeCustomQuickActionStatusEffect({ target: 'target', kind: 'custom', customLabel: '禁言' })).toEqual({
      target: 'target',
      kind: 'custom',
      customLabel: '禁言',
    })
    expect(sanitizeCustomQuickActionStatusEffect({ target: 'actor', kind: 'custom', customLabel: '   ' })).toBeUndefined()
    expect(
      buildCustomQuickActionStatusPatches(
        { target: 'target', kind: 'custom', customLabel: '禁言' },
        { actorPlayerIds: ['p1'], targetPlayerIds: ['p2', 'p2'] },
      ),
    ).toEqual([{ playerId: 'p2', statusId: 'custom:禁言', op: 'add' }])
    expect(
      buildCustomQuickActionStatusPatches(
        { target: 'actor', kind: 'revived' },
        { actorPlayerIds: ['p1'], targetPlayerIds: ['p2'] },
      ),
    ).toEqual([{ playerId: 'p1', statusId: 'alive', op: 'add' }])

    expect(getCustomQuickActionPresets('zh-CN', false).length).toBeGreaterThanOrEqual(4)
    expect(getCustomQuickActionPresets('en', true).length).toBeGreaterThanOrEqual(3)
  })

  it('tracks global __script__ usage, all-once roles, reverse drafts, cross-script copy & snippets', () => {
    const map = setRoleQuickActionsInMap(
      {
        customhero: [
          { id: 'once-1', label: 'A', template: '{actor}用1', oncePerGame: true },
          { id: 'once-2', label: 'B', template: '{actor}用2', oncePerGame: true },
        ],
        poisoner: [
          { id: 'p-1', label: 'A', template: '{actor}毒{target}', oncePerGame: true },
          { id: 'p-2', label: 'B', template: '{actor}看{target}', oncePerGame: false },
        ],
      },
      SCRIPT_GLOBAL_QUICK_ACTION_ROLE_ID,
      [{ id: 'g-1', label: '规则', template: '规则生效：{choice:是|否}' }],
    )
    expect(isRoleAllCustomOncePerGame('customhero', map)).toBe(true)
    expect(isRoleAllCustomOncePerGame('poisoner', map)).toBe(false)
    expect(isRoleAllCustomOncePerGame('imp', map)).toBe(false)
    expect(map?.[SCRIPT_GLOBAL_QUICK_ACTION_ROLE_ID]?.[0]?.id).toBe('g-1')

    const draft = draftTemplateFromLogEvent({
      text: '@#p1选择了@#p2、@#p3，并得知@@poisoner。',
      actorPlayerIds: ['p1'],
      targetPlayerIds: ['p2', 'p3'],
      players: [{ id: 'p1', roleId: 'customhero' }],
      roles: ROLES,
      locale: 'zh-CN',
    })
    expect(draft.isScriptGlobal).toBe(false)
    expect(draft.roleId).toBe('customhero')
    expect(draft.template).toBe('{actor}选择了{players}，并得知@@poisoner')

    const s1: SavedCustomScript = {
      id: 's1',
      name: '剧本一',
      pinned: false,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      snapshot: { origin: { kind: 'townsquare-json' }, id: 's1', name: '剧本一', roles: ROLES },
      customRoleActions: map,
    }
    const sources = findCrossScriptQuickActionSources(
      'customhero',
      'official:tb',
      [s1],
      { tb: { poisoner: [{ id: 'tb-p', label: 'TB', template: '{actor}毒' }] } },
      'zh-CN',
    )
    expect(sources).toHaveLength(1)
    expect(sources[0]!.scopeKey).toBe('saved:s1')
    const cloned = cloneQuickActionsWithFreshIds(sources[0]!.actions, new Set(['once-1']))
    expect(cloned[0]!.id).not.toBe('once-1')
    expect(cloned[1]!.id).toBe('once-2')

    const snippet = serializeQuickActionsSnippet(map)
    expect(snippet).toContain(QUICK_ACTIONS_SNIPPET_FORMAT)
    const parsedSnippet = parseQuickActionsSnippet(snippet)
    expect(parsedSnippet.ok).toBe(true)
    if (parsedSnippet.ok) {
      expect(parsedSnippet.value.customhero).toHaveLength(2)
      expect(parsedSnippet.value[SCRIPT_GLOBAL_QUICK_ACTION_ROLE_ID]).toHaveLength(1)
    }
    expect(parseQuickActionsSnippet('{invalid').ok).toBe(false)

    const match: Match = {
      schemaVersion: 1,
      id: 'm2',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      script: s1.snapshot,
      settings: { showPrepPhase: false, showSeatNumbers: true, allowAliases: false },
      players: [{ id: 'p1', seatIndex: 0, name: '1号', roleId: 'customhero' }],
      phases: [
        { id: 'n1', kind: 'night', index: 1, label: '第 1 夜' },
        { id: 'n2', kind: 'night', index: 2, label: '第 2 夜' },
      ],
      events: [
        {
          id: 'eg1',
          typeId: 'custom',
          phaseId: 'n1',
          at: '2026-12-01T00:00:00.000Z',
          text: '规则生效：是。',
          payload: { [CUSTOM_QUICK_ACTION_PAYLOAD_KEY]: ['g-1'] },
        },
      ],
      perspective: 'storyteller-omniscient',
    }
    expect(collectUsedScriptGlobalQuickActionIds(match, 'n2').has('g-1')).toBe(true)
    expect(collectUsedScriptGlobalQuickActionIds(match, 'n2', 'eg1').has('g-1')).toBe(false)
  })

  it('inherits valid role + global quick actions across versions and resolves per-version actions', () => {
    const prevMap = {
      __script__: [{ id: 'g1', label: '开局宣告', template: '宣告规则' }],
      customhero: [{ id: 'c1', label: '英雄发动', template: '{actor}发动' }],
      removedrole: [{ id: 'r1', label: '旧角色', template: '{actor}旧技能' }],
    }
    const inherited = inheritQuickActionsForNewVersion(prevMap, [
      { id: 'customhero', name: '英雄', faction: 'townsfolk', source: 'script-json' },
    ])
    expect(inherited.inheritedCount).toBe(2)
    expect(inherited.actions?.__script__).toHaveLength(1)
    expect(inherited.actions?.customhero).toHaveLength(1)
    expect(inherited.actions?.removedrole).toBeUndefined()
    expect(inherited.actions?.customhero?.[0]?.id).toBe('c1')

    const v1Saved: SavedCustomScript = {
      id: 'sv-1',
      name: '同名剧本',
      version: 'v1',
      pinned: true,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      snapshot: {
        origin: { kind: 'townsquare-json' },
        id: 'sv-1',
        name: '同名剧本',
        version: 'v1',
        roles: [ROLES[0]!],
      },
      customRoleActions: {
        customhero: [{ id: 'v1-a', label: 'V1动作', template: '{actor}V1' }],
      },
    }
    const v2Saved: SavedCustomScript = {
      id: 'sv-2',
      name: '同名剧本',
      version: 'v2',
      pinned: false,
      createdAt: '2026-12-02T00:00:00.000Z',
      updatedAt: '2026-12-02T00:00:00.000Z',
      snapshot: {
        origin: { kind: 'townsquare-json' },
        id: 'sv-2',
        name: '同名剧本',
        version: 'v2',
        roles: ROLES,
      },
      customRoleActions: {
        customhero: [{ id: 'v2-a', label: 'V2动作', template: '{actor}V2' }],
      },
    }

    const matchOnV2: ScriptSnapshot = {
      ...v2Saved.snapshot,
      meta: { savedScriptId: 'sv-2' },
    }
    const resolved = resolveMatchScriptCustomRoleActions(matchOnV2, [v1Saved, v2Saved], {})
    expect(resolved?.customhero?.[0]?.label).toBe('V2动作')

    const sources = findCrossScriptQuickActionSources(
      'customhero',
      'saved:sv-2',
      [v1Saved, v2Saved],
      {},
      'zh-CN',
    )
    expect(sources.map((s) => s.scriptName)).toEqual(['同名剧本 · v1'])
  })

  it('supports {choices:...} multi-select parsing, completion, rendering, and blocks single-auto-commit', () => {
    const tpl = '{actor}标记了{choices:标签=[#DC2626|红]|[#16A34A|绿]|蓝}'
    const parsed = parseCustomQuickActionTemplate(tpl, 'zh-CN')
    expect(parsed.slots).toEqual([
      {
        key: 'choices',
        kind: 'choices',
        label: '标签',
        options: ['[#DC2626|红]', '[#16A34A|绿]', '蓝'],
      },
    ])
    expect(isSingleAutoCommitCustomAction(tpl, 'zh-CN')).toBe(false)
    expect(isCustomQuickActionComplete(tpl, { choices: [] })).toBe(false)
    expect(
      isCustomQuickActionComplete(tpl, { choices: ['[#16A34A|绿]', '[#DC2626|红]'] }),
    ).toBe(true)

    expect(
      renderCustomQuickActionTemplate(tpl, {
        actorToken: '@#p1',
        values: { choices: ['[#16A34A|绿]', '[#DC2626|红]'] },
        roles: ROLES,
        locale: 'zh-CN',
      }),
    ).toBe('@#p1标记了[#16A34A|绿]、[#DC2626|红]')

    expect(
      renderCustomQuickActionTemplate(tpl, {
        actorToken: '@#p1',
        values: { choices: ['[#16A34A|绿]', 'Blue'] },
        roles: ROLES,
        locale: 'en',
      }),
    ).toBe('@#p1标记了[#16A34A|绿], Blue')
  })

  it('splits choice options without breaking inner [#RRGGBB|text] pipes', () => {
    expect(splitChoiceOptions('[#DC2626|红]|[#16A34A|绿]|普通')).toEqual([
      '[#DC2626|红]',
      '[#16A34A|绿]',
      '普通',
    ])
    const parsed = parseCustomQuickActionTemplate(
      '{actor}看到{choice:色=[#DC2626|邪恶]|[#2563EB|善良]}',
      'zh-CN',
    )
    expect(parsed.slots[0]?.options).toEqual(['[#DC2626|邪恶]', '[#2563EB|善良]'])
  })

  it('handles multi-step pipelines, shared {target} reuse, {target2}, and sanitizer bounds', () => {
    const raw = {
      id: 'pipe-1',
      label: '多步复合',
      steps: [
        { kind: 'template', id: 's1', template: '{actor}选择了{target}' },
        {
          kind: 'branch',
          id: 's2',
          branches: [
            {
              id: 'b1',
              label: '生效',
              template: '{target}与{target2}联动',
              subBranches: [
                {
                  id: 'sb1',
                  label: '[#DC2626|致死]',
                  template: '{target}死亡了',
                  statusEffect: { target: 'target', kind: 'dead' },
                  // Depth-3 data should be stripped by sanitizer.
                  subBranches: [{ id: 'deep', label: '非法三级', template: '不应保留' }],
                },
                { id: 'sb2', label: '跳过' },
              ],
            },
            { id: 'b2', label: '无事发生' },
          ],
        },
        { kind: 'template', id: 's3', template: '步3' },
        { kind: 'template', id: 's4', template: '步4' },
        { kind: 'template', id: 's5', template: '步5' },
        { kind: 'template', id: 's6', template: '步6' },
        { kind: 'template', id: 's7', template: '超限应截断' },
      ],
    }
    const clean = sanitizeCustomQuickAction(raw)
    expect(clean).not.toBeNull()
    expect(clean!.steps).toHaveLength(6)
    const cleanSteps = normalizeQuickActionSteps(clean!)
    const b1 =
      cleanSteps[1]?.kind === 'branch' ? cleanSteps[1].branches[0] : undefined
    expect(b1?.subBranches?.[0]).not.toHaveProperty('subBranches')

    const picks = { s2: ['b1'], [makeSubBranchPickKey('s2', 'b1')]: ['sb1'] }
    // {target} was already picked in step 0, so step 1 only asks for {target2}.
    expect(getStepInteractiveSlots(cleanSteps, 1, picks, 'zh-CN').map((s) => s.key)).toEqual([
      'target:2',
    ])

    const rendered = renderCustomQuickActionPipeline(
      { template: clean!.template, steps: cleanSteps.slice(0, 2) },
      {
        actorToken: '@#p1',
        values: { target: 'p2', 'target:2': 'p3' },
        branchPicks: picks,
        roles: ROLES,
        locale: 'zh-CN',
      },
    )
    expect(rendered).toBe('@#p1选择了@#p2，@#p2与@#p3联动，@#p2死亡了')

    // Empty skip branch produces no trailing comma.
    const skippedRendered = renderCustomQuickActionPipeline(
      { template: clean!.template, steps: cleanSteps.slice(0, 2) },
      {
        actorToken: '@#p1',
        values: { target: 'p2' },
        branchPicks: { s2: ['b2'] },
        roles: ROLES,
        locale: 'zh-CN',
      },
    )
    expect(skippedRendered).toBe('@#p1选择了@#p2')

    expect(
      isCustomQuickActionPipelineComplete(
        { template: clean!.template, steps: cleanSteps.slice(0, 2) },
        { target: 'p2', 'target:2': 'p3' },
        picks,
        'zh-CN',
      ),
    ).toBe(true)
  })

  it('evaluates canQuickActionStepAutoAdvance and merges pipeline status patches with fallback targets', () => {
    const steps = normalizeQuickActionSteps({
      template: '',
      steps: [
        { kind: 'template', id: 's1', template: '{actor}选择了{target}' },
        {
          kind: 'branch',
          id: 's2',
          branches: [
            {
              id: 'b-poison',
              label: '中毒',
              template: '{target}中毒',
              statusEffect: { target: 'target', kind: 'poisoned' },
            },
            {
              id: 'b-skip',
              label: '跳过',
            },
          ],
        },
      ],
    })

    // Intermediate single-select step advances automatically.
    expect(
      canQuickActionStepAutoAdvance(
        steps,
        0,
        { target: 'p2' },
        {},
        {
          draftTextEmpty: true,
          isEditing: false,
          hasStatusEffectToConfirm: false,
          triggeredBySingleSelect: true,
        },
        'zh-CN',
      ),
    ).toBe('advance')

    // Final single-select skip branch with empty draft & no status effect commits directly.
    expect(
      canQuickActionStepAutoAdvance(
        steps,
        1,
        { target: 'p2' },
        { s2: ['b-skip'] },
        {
          draftTextEmpty: true,
          isEditing: false,
          hasStatusEffectToConfirm: false,
          triggeredBySingleSelect: true,
        },
        'zh-CN',
      ),
    ).toBe('commit')

    // Final step stays on preview when status effect needs confirmation or draft is non-empty.
    expect(
      canQuickActionStepAutoAdvance(
        steps,
        1,
        { target: 'p2' },
        { s2: ['b-poison'] },
        {
          draftTextEmpty: true,
          isEditing: false,
          hasStatusEffectToConfirm: true,
          triggeredBySingleSelect: true,
        },
        'zh-CN',
      ),
    ).toBe('stay')

    // Fallback target resolution works even when branch fragment itself has no {target} token.
    const statusAction = {
      template: '',
      steps: [
        { kind: 'template' as const, id: 's1', template: '{actor}选择了{target}' },
        {
          kind: 'branch' as const,
          id: 's2',
          multiSelect: true,
          branches: [
            {
              id: 'b1',
              label: '中毒',
              statusEffect: { target: 'target' as const, kind: 'poisoned' as const },
            },
            {
              id: 'b2',
              label: '自死',
              statusEffect: { target: 'actor' as const, kind: 'dead' as const },
            },
          ],
        },
      ],
    }
    const patches = collectCustomQuickActionPipelineStatusEffects(
      statusAction,
      { s2: ['b1', 'b2'] },
      { values: { target: 'p2' }, actorPlayerIds: ['p1'], locale: 'zh-CN' },
    )
    expect(patches).toEqual([
      { playerId: 'p2', statusId: 'poisoned', op: 'add' },
      { playerId: 'p1', statusId: 'dead', op: 'add' },
    ])
  })

  it('preserves [#HEX|text] color markup in draftTemplateFromLogEvent template while stripping label', () => {
    const draft = draftTemplateFromLogEvent({
      text: '@#p1宣告了[#DC2626|危险警告]！',
      actorPlayerIds: ['p1'],
      players: [{ id: 'p1', roleId: 'customhero' }],
      roles: ROLES,
      locale: 'zh-CN',
    })
    expect(draft.template).toBe('{actor}宣告了[#DC2626|危险警告]')
    expect(draft.label).toBe('宣告了危险警告')
    expect(draft.isScriptGlobal).toBe(false)
    expect(draft.roleId).toBe('customhero')
  })

  it('supports {group} placeholders, group:<id> inside {target}/{players}, and batch status expansion', () => {
    const tpl = '{actor}使{group}与{group2}互换，并影响{players}'
    const parsed = parseCustomQuickActionTemplate(tpl, 'zh-CN')
    expect(parsed.slots.map((s) => `${s.kind}:${s.key}`)).toEqual([
      'group:group',
      'group:group:2',
      'players:players',
    ])
    expect(getNextNumberedToken(parsed.slots, 'group')).toBe('{group3}')
    expect(isSingleAutoCommitCustomAction('{actor}告知{group}', 'zh-CN')).toBe(true)

    const rendered = renderCustomQuickActionTemplate(tpl, {
      actorToken: '说书人',
      values: {
        group: 'group:good-players',
        'group:2': 'minions',
        players: ['p1', 'group:demons'],
      },
      roles: ROLES,
      locale: 'zh-CN',
    })
    expect(rendered).toBe('说书人使善良玩家与爪牙们互换，并影响@#p1、恶魔们')

    const groupRoles: RoleDef[] = [
      { id: 'washerwoman', name: '洗衣妇', faction: 'townsfolk', source: 'user' },
      { id: 'drunk', name: '酒鬼', faction: 'outsider', source: 'user' },
      { id: 'poisoner', name: '投毒者', faction: 'minion', source: 'user' },
      { id: 'imp', name: '小恶魔', faction: 'demon', source: 'user' },
    ]
    const groupPlayers = [
      { id: 'p1', name: '甲', seatIndex: 0, roleId: 'washerwoman' },
      { id: 'p2', name: '乙', seatIndex: 1, roleId: 'drunk' },
      { id: 'p3', name: '丙', seatIndex: 2, roleId: 'poisoner' },
      { id: 'p4', name: '丁', seatIndex: 3, roleId: 'imp' },
    ]
    const action = {
      template: '{actor}使{group}中毒了',
      statusEffect: { target: 'target' as const, kind: 'poisoned' as const },
    }
    expect(
      collectCustomQuickActionPipelineStatusEffects(action, {}, {
        values: { group: 'group:good-players' },
        players: groupPlayers,
        roles: groupRoles,
        locale: 'zh-CN',
      }),
    ).toEqual([
      { playerId: 'p1', statusId: 'poisoned', op: 'add' },
      { playerId: 'p2', statusId: 'poisoned', op: 'add' },
    ])

    // Storyteller produces 0 player status patches.
    expect(
      collectCustomQuickActionPipelineStatusEffects(action, {}, {
        values: { group: 'group:storyteller' },
        players: groupPlayers,
        roles: groupRoles,
        locale: 'zh-CN',
      }),
    ).toEqual([])
  })

  it('orders specific group actions before any-player-group, isolates used IDs, and inherits __group__:* across versions', () => {
    const map = {
      [STORYTELLER_QUICK_ACTION_KEY]: [
        { id: 'st-1', label: '宣告', template: '{actor}宣布：{text}' },
      ],
      [groupQuickActionKey('minions')]: [
        { id: 'min-1', label: '爪牙专属', template: '{actor}一起行动' },
      ],
      [ANY_PLAYER_GROUP_QUICK_ACTION_KEY]: [
        { id: 'any-1', label: '通用群体', template: '{actor}投票' },
      ],
    }
    expect(countGroupCustomQuickActions(map)).toBe(3)
    expect(
      lookupCustomQuickActionsForGroup('minions', map).map((x) => [x.action.id, x.scope]),
    ).toEqual([
      ['min-1', 'specific'],
      ['any-1', 'any-player-group'],
    ])
    expect(
      lookupCustomQuickActionsForGroup('storyteller', map).map((x) => [
        x.action.id,
        x.scope,
      ]),
    ).toEqual([['st-1', 'specific']])

    const inherited = inheritQuickActionsForNewVersion(map, ROLES)
    expect(inherited.inheritedCount).toBe(3)
    expect(inherited.actions?.[STORYTELLER_QUICK_ACTION_KEY]?.[0]?.id).toBe('st-1')
    expect(inherited.actions?.[groupQuickActionKey('minions')]?.[0]?.id).toBe('min-1')
    expect(inherited.actions?.[ANY_PLAYER_GROUP_QUICK_ACTION_KEY]?.[0]?.id).toBe('any-1')

    const match: Match = {
      schemaVersion: 1,
      id: 'm-g1',
      title: '测试',
      createdAt: '2026-12-20T00:00:00Z',
      updatedAt: '2026-12-20T00:00:00Z',
      script: { origin: { kind: 'townsquare-json' }, id: 's', name: 'S', roles: ROLES },
      players: [],
      phases: [{ id: 'n1', kind: 'night', index: 1, label: '第 1 夜' }],
      events: [
        {
          id: 'e1',
          phaseId: 'n1',
          typeId: 'announce',
          text: '爪牙们一起行动',
          at: '2026-12-20T00:00:00Z',
          payload: {
            [CUSTOM_QUICK_ACTION_PAYLOAD_KEY]: ['min-1'],
            [CUSTOM_QUICK_ACTION_GROUP_PAYLOAD_KEY]: 'minions',
          },
        },
        {
          id: 'e2',
          phaseId: 'n1',
          typeId: 'announce',
          text: '全局宣告',
          at: '2026-12-20T00:00:01Z',
          payload: {
            [CUSTOM_QUICK_ACTION_PAYLOAD_KEY]: ['global-1'],
          },
        },
      ],
      settings: { showPrepPhase: true, showSeatNumbers: true, allowAliases: false },
      perspective: 'storyteller-omniscient',
    }
    expect([...collectUsedGroupQuickActionIds(match, 'n1', 'minions')]).toEqual(['min-1'])
    expect([...collectUsedGroupQuickActionIds(match, 'n1', 'demons')]).toEqual([])
    expect([...collectUsedScriptGlobalQuickActionIds(match, 'n1')]).toEqual(['global-1'])
  })
})
