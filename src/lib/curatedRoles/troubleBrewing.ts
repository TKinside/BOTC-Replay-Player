import type { CustomQuickActionStep } from '@/domain'
import type { AppLocale } from '@/i18n'
import type {
  AbilitySuggestion,
  AbilitySuggestionContext,
} from '../abilitySuggestions'
import type { WikiRoleMechanics } from '../wikiRoleIndex'

export interface CuratedRoleSpec {
  id: string
  edition: 'tb' | 'bmr' | 'snv' | 'exp' | 'traveler' | 'huadeng' | 'shanyu' | 'other'
  mechanics: Pick<WikiRoleMechanics, 'timing' | 'oncePerGame' | 'worksWhileDead'>
  buildSuggestions: (
    ctx: AbilitySuggestionContext,
    locale: AppLocale,
  ) => AbilitySuggestion[]
}

function makeCuratedActionSuggestion(params: {
  id: string
  label: string
  hint: string
  badge: string
  icon: AbilitySuggestion['icon']
  template: string
  steps: CustomQuickActionStep[]
  oncePerGame?: boolean
  timingOverride?: AbilitySuggestion['timingOverride']
  worksWhileDeadOverride?: boolean
  statusEffect?: {
    target: 'actor' | 'target'
    kind: 'dead' | 'revived' | 'poisoned' | 'drunk' | 'mad'
  }
}): AbilitySuggestion {
  return {
    id: params.id,
    label: params.label,
    hint: params.hint,
    icon: params.icon,
    badge: params.badge,
    ...(params.timingOverride ? { timingOverride: params.timingOverride } : {}),
    ...(params.worksWhileDeadOverride !== undefined
      ? { worksWhileDeadOverride: params.worksWhileDeadOverride }
      : {}),
    action: {
      kind: 'custom-quick-action',
      actionId: params.id,
      label: params.label,
      template: params.template,
      isStatic: false,
      ...(params.oncePerGame ? { oncePerGame: true } : {}),
      ...(params.statusEffect ? { statusEffect: params.statusEffect } : {}),
      steps: params.steps,
    },
  }
}

export const TROUBLE_BREWING_CURATED_SPECS: readonly CuratedRoleSpec[] = [
  // 1. 洗衣妇 (Washerwoman)
  {
    id: 'washerwoman',
    edition: 'tb',
    mechanics: { timing: ['first-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'learn-two-players-role',
          label: isEn ? 'Learn 2 players, 1 is a Townsfolk' : '得知两名玩家之一是某镇民',
          hint: isEn
            ? 'Pick 2 players then pick the role; logs "learned: A and B — 1 is @Role"'
            : '连续点选 2 名玩家后直接选角色，自动生成「得知了：A和B之一是@角色」',
          icon: 'learn',
          badge: isEn ? 'Direct' : '直达',
          timingOverride: ['first-night'],
          action: { kind: 'learn-two-players-role' },
        },
      ]
    },
  },

  // 2. 图书管理员 (Librarian)
  {
    id: 'librarian',
    edition: 'tb',
    mechanics: { timing: ['first-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'learn-two-players-role',
          label: isEn ? 'Learn 2 players, 1 is an Outsider' : '得知两名玩家之一是某外来者',
          hint: isEn
            ? 'Pick 2 players then pick the role; logs "learned: A and B — 1 is @Role"'
            : '连续点选 2 名玩家后直接选角色，自动生成「得知了：A和B之一是@角色」',
          icon: 'learn',
          badge: isEn ? 'Direct' : '直达',
          timingOverride: ['first-night'],
          action: { kind: 'learn-two-players-role' },
        },
        {
          id: 'instant-no-outsiders',
          label: isEn ? 'Learn: No Outsiders in play' : '得知：场上没有外来者',
          hint: isEn
            ? 'Logs "learned: no Outsiders in play"'
            : '直接记为「得知了：场上没有外来者」',
          icon: 'learn',
          badge: isEn ? '1-Click' : '一键写入',
          timingOverride: ['first-night'],
          action: {
            kind: 'instant-snippet',
            buildSnippet: (actorToken) =>
              isEn
                ? `${actorToken} learned: no Outsiders in play`
                : `${actorToken}得知了：场上没有外来者`,
          },
        },
      ]
    },
  },

  // 3. 调查员 (Investigator)
  {
    id: 'investigator',
    edition: 'tb',
    mechanics: { timing: ['first-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'learn-two-players-role',
          label: isEn ? 'Learn 2 players, 1 is a Minion' : '得知两名玩家之一是某爪牙',
          hint: isEn
            ? 'Pick 2 players then pick the role; logs "learned: A and B — 1 is @Role"'
            : '连续点选 2 名玩家后直接选角色，自动生成「得知了：A和B之一是@角色」',
          icon: 'learn',
          badge: isEn ? 'Direct' : '直达',
          timingOverride: ['first-night'],
          action: { kind: 'learn-two-players-role' },
        },
        {
          id: 'instant-no-minions',
          label: isEn ? 'Learn: No Minions in play' : '得知：场上没有爪牙',
          hint: isEn
            ? 'Logs "learned: no Minions in play"'
            : '直接记为「得知了：场上没有爪牙」',
          icon: 'learn',
          badge: isEn ? '1-Click' : '一键写入',
          timingOverride: ['first-night'],
          action: {
            kind: 'instant-snippet',
            buildSnippet: (actorToken) =>
              isEn
                ? `${actorToken} learned: no Minions in play`
                : `${actorToken}得知了：场上没有爪牙`,
          },
        },
      ]
    },
  },

  // 4. 厨师 (Chef)
  {
    id: 'chef',
    edition: 'tb',
    mechanics: { timing: ['first-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      const suggestedSuffix = isEn ? 'pairs of evil neighbors' : '对相邻邪恶玩家'
      return [
        {
          id: 'learn-number',
          label: isEn ? 'Learn number (0 / 1 / 2…)' : '得知数字（0 / 1 / 2…）',
          hint: isEn
            ? `Pick a number; defaults to "learned a number: X" (or tap "${suggestedSuffix}")`
            : `直接选数字，默认记为「得知了一个数字：X」（也可点选「${suggestedSuffix}」）`,
          icon: 'learn',
          badge: isEn ? 'Direct' : '直达',
          timingOverride: ['first-night'],
          action: { kind: 'learn-number', suggestedSuffix },
        },
      ]
    },
  },

  // 5. 共情者 (Empath)
  {
    id: 'empath',
    edition: 'tb',
    mechanics: { timing: ['every-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      const suggestedSuffix = isEn ? 'evil players' : '名邪恶玩家'
      return [
        {
          id: 'learn-number',
          label: isEn ? 'Learn number (0 / 1 / 2…)' : '得知数字（0 / 1 / 2…）',
          hint: isEn
            ? `Pick a number; defaults to "learned a number: X" (or tap "${suggestedSuffix}")`
            : `直接选数字，默认记为「得知了一个数字：X」（也可点选「${suggestedSuffix}」）`,
          icon: 'learn',
          badge: isEn ? 'Direct' : '直达',
          timingOverride: ['every-night'],
          action: { kind: 'learn-number', suggestedSuffix },
        },
      ]
    },
  },

  // 6. 占卜师 (Fortune Teller) — 「干扰项」
  {
    id: 'fortuneteller',
    edition: 'tb',
    mechanics: { timing: ['every-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-then-yes-no',
          label: isEn
            ? 'Choose 2 players → Learn Yes/No'
            : '选择 2 名玩家 → 得知「是/否」',
          hint: isEn
            ? 'Chains into "Learned Yes or No" after picking targets'
            : '选完目标后自动进入「得知是/否」，合并为一条完整记录',
          icon: 'choose',
          badge: isEn ? '2-Step Chain' : '二步串联',
          timingOverride: ['every-night'],
          action: {
            kind: 'choose-players',
            expectedCount: 2,
            followUp: { kind: 'learn-yes-no' },
          },
        },
        {
          id: 'curated-ft-red-herring',
          label: isEn ? 'Mark Red Herring' : '标记干扰项',
          hint: isEn
            ? 'Assign the good player who registers as a Demon to Fortune Teller'
            : '开局标记一名会被占卜师当作恶魔的善良玩家，自动预填「作为占卜师的干扰项」',
          icon: 'choose',
          badge: isEn ? 'Setup' : '开局标记',
          timingOverride: ['setup'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-players',
            expectedCount: 1,
            defaultNote: isEn
              ? 'as Fortune Teller Red Herring'
              : '作为占卜师的干扰项',
          },
        },
      ]
    },
  },

  // 7. 送葬者 (Undertaker) — 仅次夜起，死后无效
  {
    id: 'undertaker',
    edition: 'tb',
    mechanics: { timing: ['other-nights'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (ctx, locale) => {
      const isEn = locale === 'en'
      const hasRecent = Boolean(ctx.recentExecutedPlayerId)
      return [
        {
          id: 'learn-executed-role',
          label: isEn
            ? hasRecent
              ? 'Learn executed player’s role'
              : 'Learn today’s executed player’s role'
            : '得知今日被处决玩家的角色',
          hint: isEn
            ? hasRecent
              ? `Pre-linked "${ctx.recentExecutedPlayerName ?? 'executed player'}"; pick their role`
              : 'Pick the executed player and their role'
            : hasRecent
              ? `已自动关联「${ctx.recentExecutedPlayerName ?? '被处决玩家'}」，直接点选角色即可`
              : '点选被处决的玩家与对应角色',
          icon: 'learn',
          badge: isEn
            ? hasRecent
              ? 'Auto-linked'
              : 'Direct'
            : hasRecent
              ? '自动关联'
              : '直达',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'learn-player-is-role',
            prefillTargetPlayerId: ctx.recentExecutedPlayerId,
          },
        },
      ]
    },
  },

  // 8. 僧侣 (Monk)
  {
    id: 'monk',
    edition: 'tb',
    mechanics: { timing: ['other-nights'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      const defaultNote = isEn ? 'protected' : '施加保护'
      return [
        {
          id: 'choose-protect',
          label: isEn
            ? `Choose 1 player (${defaultNote})`
            : `选择 1 名玩家（${defaultNote}）`,
          hint: isEn
            ? `Auto-fills note "${defaultNote}"`
            : `自动预填说明「${defaultNote}」`,
          icon: 'choose',
          badge: isEn ? 'Pre-filled' : '预填说明',
          timingOverride: ['other-nights'],
          action: {
            kind: 'choose-players',
            expectedCount: 1,
            defaultNote,
          },
        },
      ]
    },
  },

  // 9. 守鸦人 (Ravenkeeper) — 仅夜晚死亡触发
  {
    id: 'ravenkeeper',
    edition: 'tb',
    mechanics: { timing: ['on-death'], oncePerGame: false, worksWhileDead: true },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-then-learn-role',
          label: isEn
            ? 'Choose 1 player → Learn Role'
            : '选择 1 名玩家 → 得知其角色',
          hint: isEn
            ? 'Only wakes if killed at night (not daytime execution)'
            : '仅在夜晚死亡时唤醒；点选目标玩家后直接选角色',
          icon: 'choose',
          badge: isEn ? 'Night Death' : '夜死触发',
          timingOverride: ['on-death'],
          worksWhileDeadOverride: true,
          action: {
            kind: 'choose-players',
            expectedCount: 1,
            followUp: { kind: 'learn-role-of-chosen' },
          },
        },
      ]
    },
  },

  // 10. 贞洁者 (Virgin) — 白天限一次，两步分支
  {
    id: 'virgin',
    edition: 'tb',
    mechanics: { timing: ['day'], oncePerGame: true, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      const template = isEn
        ? '{actor} was first nominated by {target}'
        : '{actor}首次被{target}提名'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-virgin-nomination',
          label: isEn
            ? 'First nomination trigger'
            : '首次被提名触发',
          hint: isEn
            ? 'Pick the nominator, then choose Townsfolk (executed) or non-Townsfolk; loses Virgin ability'
            : '选提名玩家后选择是否镇民（镇民则立刻被处决并同步记死亡），并记录失去能力',
          badge: isEn ? '2-Step Branch' : '二步分支',
          icon: 'death-revive',
          oncePerGame: true,
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template,
          steps: [
            {
              kind: 'template',
              id: 'virgin-nominator',
              title: isEn ? 'Nominator' : '选择提名者',
              template: isEn
                ? '{actor} was first nominated by {target:Nominator}'
                : '{actor}首次被{target:提名者}提名',
            },
            {
              kind: 'branch',
              id: 'virgin-outcome',
              title: isEn ? 'Outcome' : '判定结果',
              prompt: isEn
                ? 'Was the nominator a Townsfolk?'
                : '提名者是否为镇民？',
              branches: [
                {
                  id: 'townsfolk',
                  label: isEn
                    ? 'Townsfolk (executed & loses ability)'
                    : '是镇民（立刻处决并失能）',
                  template: isEn
                    ? '{target} was executed and died, {actor} lost their own ability'
                    : '{target}死于处决，{actor}失去了自身能力',
                  statusEffect: { target: 'target', kind: 'dead' },
                },
                {
                  id: 'non-townsfolk',
                  label: isEn
                    ? 'Non-Townsfolk (no execution & loses ability)'
                    : '非镇民（未处决并失能）',
                  template: isEn
                    ? 'no execution triggered, {actor} lost their own ability'
                    : '未触发处决，{actor}失去了自身能力',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 11. 猎手 (Slayer)
  {
    id: 'slayer',
    edition: 'tb',
    mechanics: { timing: ['day'], oncePerGame: true, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-then-death',
          label: isEn
            ? 'Choose 1 player (die if target is the Demon)'
            : '选择 1 名玩家（是恶魔时死亡）',
          hint: isEn
            ? 'Auto-checked when target is the Demon: target died (check manually if impaired)'
            : '按圆桌自动判定：所选玩家是恶魔时自动勾选「所选玩家死亡了」（陌客干扰可手勾）',
          icon: 'death-revive',
          badge: isEn ? 'Conditional' : '条件生效',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-players',
            expectedCount: 1,
            followUp: {
              kind: 'target-died',
              condition: {
                kind: 'target-faction',
                faction: 'demon',
                label: isEn ? 'target is the Demon' : '所选玩家是恶魔',
              },
            },
          },
        },
      ]
    },
  },

  // 12. 士兵 (Soldier) — 被动挡刀
  {
    id: 'soldier',
    edition: 'tb',
    mechanics: { timing: ['other-nights'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'curated-soldier-immune',
          label: isEn
            ? 'Safe from Demon ability'
            : '免疫恶魔负面能力（挡刀）',
          hint: isEn
            ? 'Logs that the Soldier blocked the Demon attack'
            : '一键记录「因士兵能力免疫了恶魔的负面能力」',
          icon: 'choose',
          badge: isEn ? '1-Click' : '一键写入',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'instant-snippet',
            buildSnippet: (actorToken) =>
              isEn
                ? `${actorToken} was safe from the Demon's ability`
                : `${actorToken}因士兵能力免疫了恶魔的负面能力`,
          },
        },
      ]
    },
  },

  // 13. 镇长 (Mayor) — 夜死转嫁 + 3人平安日所在阵营获胜（双分支按阵营置顶）
  {
    id: 'mayor',
    edition: 'tb',
    mechanics: { timing: ['other-nights', 'day'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (ctx, locale) => {
      const isEn = locale === 'en'
      const isEvil = ctx.actorAlignment === 'evil'
      const goodWinBranch = {
        id: 'good-wins',
        label: isEn ? 'Good team wins' : '善良阵营获胜',
        template: isEn
          ? 'Only 3 players alive and no execution today; {actor} ability triggered, Good team wins'
          : '仅剩3名存活玩家且今日无人被处决，{actor}能力触发，善良阵营获胜',
      }
      const evilWinBranch = {
        id: 'evil-wins',
        label: isEn ? 'Evil team wins (evil Mayor)' : '邪恶阵营获胜（邪恶镇长）',
        template: isEn
          ? 'Only 3 players alive and no execution today; {actor} ability triggered, Evil team wins'
          : '仅剩3名存活玩家且今日无人被处决，{actor}能力触发，邪恶阵营获胜',
      }
      const winBranches = isEvil
        ? [evilWinBranch, goodWinBranch]
        : [goodWinBranch, evilWinBranch]
      return [
        makeCuratedActionSuggestion({
          id: 'curated-mayor-bounce',
          label: isEn
            ? 'Night attack bounces to another player'
            : '夜死转嫁给其他玩家',
          hint: isEn
            ? 'Pick the player who dies instead of the Mayor'
            : '选择代替镇长死亡的玩家，并同步记其死亡',
          badge: isEn ? 'Bounce' : '夜死转嫁',
          icon: 'death-revive',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} was attacked at night; {target} died instead'
            : '{actor}在夜晚受袭，改为{target}代替其死亡',
          statusEffect: { target: 'target', kind: 'dead' },
          steps: [
            {
              kind: 'template',
              id: 'mayor-bounce-target',
              title: isEn ? 'Replacement death' : '替代死亡玩家',
              template: isEn
                ? '{actor} was attacked at night; {target:Replacement} died instead'
                : '{actor}在夜晚受袭，改为{target:替代死亡玩家}代替其死亡',
              statusEffect: { target: 'target', kind: 'dead' },
            },
          ],
        }),
        makeCuratedActionSuggestion({
          id: 'curated-mayor-win',
          label: isEn
            ? '3 alive & no execution (team wins)'
            : '3人存活且平安日（所在阵营获胜）',
          hint: isEn
            ? 'Pick the Mayor’s current alignment so evil Mayor outcomes stay accurate'
            : '按镇长当前阵营选择获胜方（邪恶镇长自动置顶邪恶获胜）',
          badge: isEn ? 'Alignment' : '阵营结局',
          icon: 'choose',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: winBranches[0]!.template,
          steps: [
            {
              kind: 'branch',
              id: 'mayor-win-team',
              title: isEn ? 'Winning team' : '获胜阵营',
              prompt: isEn
                ? 'Choose the Mayor’s current alignment'
                : '请选择镇长当前所在阵营',
              branches: winBranches,
            },
          ],
        }),
      ]
    },
  },

  // 14. 管家 (Butler)
  {
    id: 'butler',
    edition: 'tb',
    mechanics: { timing: ['every-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      const masterNote = isEn ? 'as Master' : '作为主人'
      return [
        {
          id: 'choose-master',
          label: isEn ? 'Choose 1 player (Master)' : '选择 1 名玩家（作为主人）',
          hint: isEn
            ? `Auto-fills note "${masterNote}"`
            : `自动预填说明「${masterNote}」`,
          icon: 'choose',
          badge: isEn ? 'Pre-filled' : '预填说明',
          timingOverride: ['every-night'],
          action: {
            kind: 'choose-players',
            expectedCount: 1,
            defaultNote: masterNote,
          },
        },
      ]
    },
  },

  // 15. 酒鬼 (Drunk) — 开局认知覆盖说明
  {
    id: 'drunk',
    edition: 'tb',
    mechanics: { timing: ['setup'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-drunk-setup',
          label: isEn ? 'Mark as Drunk (perceived role)' : '标记为酒鬼（认知覆盖）',
          hint: isEn
            ? 'Record which Townsfolk role the Drunk thinks they are during setup'
            : '开局记录酒鬼以为自己是什么镇民角色，开局外自动折叠',
          badge: isEn ? 'Setup' : '开局标记',
          icon: 'poison-drunk',
          timingOverride: ['setup'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} is actually the @Drunk, believing they are {role}'
            : '{actor}实际为@酒鬼，以为自己是{role}',
          steps: [
            {
              kind: 'template',
              id: 'drunk-perceived-role',
              title: isEn ? 'Perceived role' : '表象镇民角色',
              template: isEn
                ? '{actor} is actually the @Drunk, believing they are {role:Perceived Townsfolk}'
                : '{actor}实际为@酒鬼，以为自己是{role:表象镇民角色}',
            },
          ],
        }),
      ]
    },
  },

  // 16. 陌客 (Recluse) — 死后仍生效
  {
    id: 'recluse',
    edition: 'tb',
    mechanics: { timing: ['passive'], oncePerGame: false, worksWhileDead: true },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-recluse-register',
          label: isEn
            ? 'Registered as Evil / Minion / Demon'
            : '被当作邪恶 / 爪牙 / 恶魔判定',
          hint: isEn
            ? 'Log misregistration during checks (still works while dead)'
            : '查验误判记录（死后仍生效）',
          badge: isEn ? 'Misregister' : '判定记录',
          icon: 'learn',
          timingOverride: ['passive'],
          worksWhileDeadOverride: true,
          template: isEn
            ? '{actor} registered as Evil'
            : '{actor}被当作邪恶阵营判定',
          steps: [
            {
              kind: 'branch',
              id: 'recluse-register-kind',
              title: isEn ? 'Registered as' : '误判结果',
              prompt: isEn
                ? 'Select how the Recluse registered'
                : '选择陌客被当作的阵营或角色',
              branches: [
                {
                  id: 'evil',
                  label: isEn ? 'Evil alignment' : '被当作邪恶阵营',
                  template: isEn
                    ? '{actor} registered as Evil'
                    : '{actor}被当作邪恶阵营判定',
                },
                {
                  id: 'role',
                  label: isEn ? 'Specific Minion / Demon role' : '被当作某邪恶角色',
                  template: isEn
                    ? '{actor} registered as {role:Registered Role}'
                    : '{actor}被当作{role:判定角色}判定',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 17. 圣徒 (Saint) — 所在阵营落败（按当前阵营自动置顶，兼容邪恶圣徒）
  {
    id: 'saint',
    edition: 'tb',
    mechanics: { timing: ['day', 'on-execution'], oncePerGame: false, worksWhileDead: true },
    buildSuggestions: (ctx, locale) => {
      const isEn = locale === 'en'
      const isEvil = ctx.actorAlignment === 'evil'
      const goodLosesBranch = {
        id: 'good-loses',
        label: isEn
          ? 'Good team loses (Evil wins)'
          : '善良阵营落败（邪恶获胜）',
        template: isEn
          ? '{actor} was executed and died; Good team loses, Evil team wins'
          : '{actor}死于处决，善良阵营落败，邪恶阵营获胜',
        statusEffect: { target: 'actor' as const, kind: 'dead' as const },
      }
      const evilLosesBranch = {
        id: 'evil-loses',
        label: isEn
          ? 'Evil team loses (Good wins)'
          : '邪恶阵营落败（善良获胜）',
        template: isEn
          ? '{actor} was executed and died; Evil team loses, Good team wins'
          : '{actor}死于处决，邪恶阵营落败，善良阵营获胜',
        statusEffect: { target: 'actor' as const, kind: 'dead' as const },
      }
      const branches = isEvil
        ? [evilLosesBranch, goodLosesBranch]
        : [goodLosesBranch, evilLosesBranch]
      return [
        makeCuratedActionSuggestion({
          id: 'curated-saint-executed',
          label: isEn
            ? 'Executed (team loses)'
            : '死于处决（所在阵营落败）',
          hint: isEn
            ? 'Follows the Saint’s current alignment so evil Saint outcomes stay accurate'
            : '按圣徒当前阵营判定落败方（邪恶圣徒自动置顶邪恶落败）',
          badge: isEn ? 'Alignment' : '阵营结局',
          icon: 'death-revive',
          timingOverride: ['day', 'on-execution'],
          worksWhileDeadOverride: true,
          template: branches[0]!.template,
          statusEffect: { target: 'actor', kind: 'dead' },
          steps: [
            {
              kind: 'branch',
              id: 'saint-lose-team',
              title: isEn ? 'Losing team' : '落败阵营',
              prompt: isEn
                ? 'Choose the Saint’s current alignment'
                : '请选择圣徒当前所在阵营',
              branches,
            },
          ],
        }),
      ]
    },
  },

  // 18. 投毒者 (Poisoner)
  {
    id: 'poisoner',
    edition: 'tb',
    mechanics: { timing: ['every-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-then-poison',
          label: isEn
            ? 'Choose 1 player (auto-poison)'
            : '选择 1 名玩家（同步记中毒）',
          hint: isEn
            ? 'Appends poisoned status for selected targets'
            : '勾选同步追加「所选玩家中毒了」，一键完成记录',
          icon: 'poison-drunk',
          badge: isEn ? '2-Step Chain' : '二步串联',
          timingOverride: ['every-night'],
          action: {
            kind: 'choose-players',
            expectedCount: 1,
            followUp: { kind: 'target-poisoned' },
          },
        },
      ]
    },
  },

  // 19. 间谍 (Spy) — 拆分死后粒度：看魔典仅存活，误判死后仍生效
  {
    id: 'spy',
    edition: 'tb',
    mechanics: { timing: ['every-night'], oncePerGame: false, worksWhileDead: true },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'instant-view-grimoire',
          label: isEn ? 'Viewed the Grimoire' : '查看了魔典',
          hint: isEn
            ? 'Log "viewed the Grimoire" directly (alive only)'
            : '直接记为「查看了魔典」（仅存活时有效）',
          icon: 'learn',
          badge: isEn ? 'Quick Log' : '一键写入',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'instant-snippet',
            buildSnippet: (actorToken) =>
              isEn
                ? `${actorToken} viewed the Grimoire`
                : `${actorToken}查看了魔典`,
          },
        },
        makeCuratedActionSuggestion({
          id: 'curated-spy-register',
          label: isEn
            ? 'Registered as Good / Townsfolk / Outsider'
            : '被当作善良 / 镇民 / 外来者判定',
          hint: isEn
            ? 'Log misregistration during checks (still works while dead)'
            : '查验误判记录（死后仍生效）',
          badge: isEn ? 'Misregister' : '判定记录',
          icon: 'learn',
          timingOverride: ['passive'],
          worksWhileDeadOverride: true,
          template: isEn
            ? '{actor} registered as Good'
            : '{actor}被当作善良阵营判定',
          steps: [
            {
              kind: 'branch',
              id: 'spy-register-kind',
              title: isEn ? 'Registered as' : '误判结果',
              prompt: isEn
                ? 'Select how the Spy registered'
                : '选择间谍被当作的阵营或角色',
              branches: [
                {
                  id: 'good',
                  label: isEn ? 'Good alignment' : '被当作善良阵营',
                  template: isEn
                    ? '{actor} registered as Good'
                    : '{actor}被当作善良阵营判定',
                },
                {
                  id: 'role',
                  label: isEn ? 'Specific Good role' : '被当作某善良角色',
                  template: isEn
                    ? '{actor} registered as {role:Registered Role}'
                    : '{actor}被当作{role:判定角色}判定',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 20. 红唇女郎 (Scarlet Woman) — 被动，死后无效
  {
    id: 'scarletwoman',
    edition: 'tb',
    mechanics: { timing: ['passive'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-sw-become-demon',
          label: isEn ? 'Become the Demon' : '接任成为恶魔',
          hint: isEn
            ? 'Triggers when the Demon dies with 5+ living players (excluding Travelers)'
            : '存活玩家≥5（不含旅行者）且恶魔死亡时接任，自动更新实时圆桌角色',
          badge: isEn ? 'Role Change' : '接任恶魔',
          icon: 'role-change',
          timingOverride: ['passive'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} took over as Demon and is now @Imp'
            : '{actor}接任恶魔，{actor}现在是@小恶魔',
          steps: [
            {
              kind: 'branch',
              id: 'sw-demon-choice',
              title: isEn ? 'Demon role' : '接任恶魔角色',
              prompt: isEn
                ? 'Choose which Demon role to become'
                : '选择要接任的恶魔角色',
              branches: [
                {
                  id: 'imp',
                  label: isEn ? 'Become Imp' : '变为小恶魔',
                  template: isEn
                    ? '{actor} took over as Demon and is now @Imp'
                    : '{actor}接任恶魔，{actor}现在是@小恶魔',
                },
                {
                  id: 'other-demon',
                  label: isEn ? 'Become another Demon' : '变为其他恶魔角色',
                  template: isEn
                    ? '{actor} took over as Demon and is now {role:Demon Role}'
                    : '{actor}接任恶魔，{actor}现在是{role:恶魔角色}',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 21. 男爵 (Baron) — 开局标记
  {
    id: 'baron',
    edition: 'tb',
    mechanics: { timing: ['setup'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'curated-baron-setup',
          label: isEn ? 'Baron in play (+2 Outsiders)' : '男爵在场，增加 2 名外来者',
          hint: isEn
            ? 'Logs setup modification (+2 Outsiders)'
            : '开局一键记录男爵调整外来者数量',
          icon: 'choose',
          badge: isEn ? 'Setup' : '开局标记',
          timingOverride: ['setup'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'instant-snippet',
            buildSnippet: (actorToken) =>
              isEn
                ? `${actorToken} is in play (+2 Outsiders)`
                : `${actorToken}在场，本局增加 2 名外来者`,
          },
        },
      ]
    },
  },

  // 22. 小恶魔 (Imp) — 仅次夜起，死后无效；含自杀传位
  {
    id: 'imp',
    edition: 'tb',
    mechanics: { timing: ['other-nights'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-then-death',
          label: isEn
            ? 'Choose 1 player (auto-kill)'
            : '选择 1 名玩家（同步记死亡）',
          hint: isEn
            ? 'Optionally appends death for selected targets'
            : '可选同步追加「所选玩家死亡了」（未击杀时取消勾选即可）',
          icon: 'death-revive',
          badge: isEn ? '2-Step Chain' : '二步串联',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-players',
            expectedCount: 1,
            followUp: { kind: 'target-died' },
          },
        },
        makeCuratedActionSuggestion({
          id: 'curated-imp-starpass',
          label: isEn
            ? 'Starpass to a Minion'
            : '自杀传位给爪牙',
          hint: isEn
            ? 'Kills the Imp and turns the chosen Minion into @Imp on the live timeline'
            : '记录小恶魔自杀并同步将选中的爪牙变更为@小恶魔',
          badge: isEn ? 'Starpass' : '自杀传位',
          icon: 'role-change',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} chose themselves and died; {target} is now @Imp'
            : '{actor}选择了自己，{actor}死亡了，{target}现在是@小恶魔',
          statusEffect: { target: 'actor', kind: 'dead' },
          steps: [
            {
              kind: 'template',
              id: 'imp-starpass-minion',
              title: isEn ? 'New Imp Minion' : '接任爪牙',
              template: isEn
                ? '{actor} chose themselves and died; {target:Minion} is now @Imp'
                : '{actor}选择了自己，{actor}死亡了，{target:接任爪牙}现在是@小恶魔',
              statusEffect: { target: 'actor', kind: 'dead' },
            },
          ],
        }),
      ]
    },
  },
]
