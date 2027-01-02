import {
  makeCuratedActionSuggestion,
  type CuratedRoleSpec,
} from './shared'

export const BAD_MOON_RISING_CURATED_SPECS: readonly CuratedRoleSpec[] = [
  // 1. 侍女 (Chambermaid)
  {
    id: 'chambermaid',
    edition: 'bmr',
    mechanics: { timing: ['every-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      const suggestedSuffix = isEn
        ? 'players woken by their ability'
        : '名玩家因自身能力被唤醒'
      return [
        {
          id: 'choose-then-number',
          label: isEn
            ? 'Choose 2 players → learn number'
            : '选择 2 名玩家 → 得知数字',
          hint: isEn
            ? `Pick 2 living players then record the count (suggested unit: "${suggestedSuffix}")`
            : `选择除自己以外的 2 名存活玩家，随后记录数字（建议单位「${suggestedSuffix}」）`,
          icon: 'learn',
          badge: isEn ? '2-Step Chain' : '二步串联',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-players',
            expectedCount: 2,
            followUp: { kind: 'learn-number', suggestedSuffix },
          },
        },
      ]
    },
  },

  // 2. 侍臣 (Courtier)
  {
    id: 'courtier',
    edition: 'bmr',
    mechanics: { timing: ['every-night'], oncePerGame: true, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-role',
          label: isEn
            ? 'Choose role (drunk if in play)'
            : '选择角色（在场时同步记醉酒）',
          hint: isEn
            ? 'Auto-checks if chosen role is in play; if so, makes its holder drunk for 3 nights and 3 days'
            : '自动判定所选角色是否在场，在场时追加对应玩家醉酒三天三夜',
          icon: 'poison-drunk',
          badge: isEn ? 'Conditional' : '条件生效',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-role',
            gainAbilityAfter: false,
            inPlayFollowUp: 'holder-drunk',
            condition: {
              kind: 'role-in-play',
              label: isEn ? 'Chosen role is in play' : '所选角色在场',
            },
          },
        },
      ]
    },
  },

  // 3. 驱魔人 (Exorcist)
  {
    id: 'exorcist',
    edition: 'bmr',
    mechanics: { timing: ['other-nights'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-conditional-exorcist',
          label: isEn
            ? 'Choose 1 player (triggers if Demon)'
            : '选择 1 名玩家（是恶魔时触发）',
          hint: isEn
            ? 'If the chosen player is the Demon, logs they learned you and will not wake tonight'
            : '选中恶魔时自动提示触发「得知被选中且当晚不会被唤醒」',
          icon: 'choose',
          badge: isEn ? 'Conditional' : '条件生效',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-players',
            expectedCount: 1,
            followUp: {
              kind: 'custom-effect',
              condition: {
                kind: 'target-faction',
                faction: 'demon',
                label: isEn ? 'target is the Demon' : '所选玩家是恶魔',
              },
              checkboxLabel: isEn
                ? 'Trigger effect: target learns they were chosen and will not wake tonight'
                : '触发效果：目标得知被选中，且当晚不会被唤醒',
              effectIcon: 'learn',
              effectTemplate: { kind: 'exorcist-no-wake' },
              effectLocale: locale,
            },
          },
        },
      ]
    },
  },

  // 4. 弄臣 (Fool) — 被动，每局限一次，死后无效
  {
    id: 'fool',
    edition: 'bmr',
    mechanics: { timing: ['passive'], oncePerGame: true, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-fool-survive',
          label: isEn ? 'First death prevented (Fool)' : '首次免死触发',
          hint: isEn
            ? 'Logs surviving first death at night or execution (folds once used)'
            : '记录首次免于夜晚死亡或处决死亡（触发一次后折叠为限次已用）',
          badge: isEn ? 'Once / Passive' : '限次被动',
          icon: 'choose',
          oncePerGame: true,
          timingOverride: ['passive'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} would die for the first time at night and survived via Fool ability'
            : '{actor}首次将要死亡，因弄臣能力在夜晚免于死亡',
          steps: [
            {
              kind: 'branch',
              id: 'fool-survive-mode',
              title: isEn ? 'Prevented death' : '免死场景',
              prompt: isEn
                ? 'Select how the Fool survived their first death'
                : '选择弄臣首次免死的场景',
              branches: [
                {
                  id: 'night',
                  label: isEn ? 'Survived at night' : '夜晚免死',
                  template: isEn
                    ? '{actor} would die for the first time at night and survived via Fool ability'
                    : '{actor}首次将要死亡，因弄臣能力在夜晚免于死亡',
                },
                {
                  id: 'execution',
                  label: isEn ? 'Survived execution' : '白天免于处决死亡',
                  template: isEn
                    ? '{actor} was executed, but survived their first death via Fool ability'
                    : '{actor}被处决，但因弄臣能力首次免于死亡',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 5. 赌徒 (Gambler)
  {
    id: 'gambler',
    edition: 'bmr',
    mechanics: { timing: ['other-nights'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-player-role-gamble',
          label: isEn
            ? 'Choose player & guess role (die if wrong)'
            : '选择玩家和猜测角色（猜错同步记死亡）',
          hint: isEn
            ? 'Auto-checks against the target’s actual role and marks Gambler dead if wrong'
            : '自动核对目标真实角色，猜错时勾选同步记录赌徒死亡',
          icon: 'choose',
          badge: isEn ? 'Conditional' : '条件生效',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-player-and-role',
            followUp: 'actor-died-on-wrong-guess',
            condition: {
              kind: 'guess-wrong',
              label: isEn ? 'guess is wrong' : '猜测错误',
            },
          },
        },
      ]
    },
  },

  // 6. 造谣者 (Gossip) — 白天声明 + 次夜起致死，死后无效
  {
    id: 'gossip',
    edition: 'bmr',
    mechanics: { timing: ['day', 'other-nights'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-gossip-statement',
          label: isEn ? 'Make public statement' : '公开发表声明（造谣）',
          hint: isEn
            ? 'Logs the public daytime statement'
            : '记录造谣者在白天公开发表的声明内容',
          badge: isEn ? 'Day' : '白天声明',
          icon: 'learn',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} publicly declared: "{text:Public statement}"'
            : '{actor}公开声明：「{text:公开声明内容}」',
          steps: [
            {
              kind: 'template',
              id: 'gossip-statement-text',
              title: isEn ? 'Statement' : '声明内容',
              template: isEn
                ? '{actor} publicly declared: "{text:Public statement}"'
                : '{actor}公开声明：「{text:公开声明内容}」',
            },
          ],
        }),
        makeCuratedActionSuggestion({
          id: 'curated-gossip-kill',
          label: isEn
            ? 'True statement kill (auto-death)'
            : '造谣成真（当晚致死）',
          hint: isEn
            ? 'Pick the player who died tonight due to the true statement'
            : '选择因造谣声明为真而在当晚死亡的玩家，同步记死亡',
          badge: isEn ? 'Night Kill' : '当晚致死',
          icon: 'death-revive',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          template: isEn
            ? "{actor}'s daytime statement was true; {target:Killed player} died tonight"
            : '{actor}的白天声明为真，{target:死亡玩家}在当晚死亡',
          steps: [
            {
              kind: 'template',
              id: 'gossip-kill-target',
              title: isEn ? 'Killed player' : '死亡玩家',
              template: isEn
                ? "{actor}'s daytime statement was true; {target:Killed player} died tonight"
                : '{actor}的白天声明为真，{target:死亡玩家}在当晚死亡',
              statusEffect: { target: 'target', kind: 'dead' },
            },
          ],
        }),
      ]
    },
  },

  // 7. 祖母 (Grandmother) — 首夜得知孙子 + 次夜起殉情死亡（自身须存活）
  {
    id: 'grandmother',
    edition: 'bmr',
    mechanics: { timing: ['first-night', 'other-nights'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'learn-player-is-role',
          label: isEn
            ? 'Learn Grandchild player & role'
            : '得知孙子玩家与角色',
          hint: isEn
            ? 'Pick the Good player and their role learned on Night 1'
            : '选择首夜得知的善良玩家及其角色',
          icon: 'learn',
          badge: isEn ? 'Direct' : '直达',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          action: { kind: 'learn-player-is-role' },
        },
        makeCuratedActionSuggestion({
          id: 'curated-gm-grandchild-died',
          label: isEn
            ? 'Grandchild killed by Demon (die too)'
            : '恶魔杀死孙子，祖母殉情死亡',
          hint: isEn
            ? 'Logs Grandmother dying alongside their Demon-killed Grandchild (alive only)'
            : '一键记录祖母因孙子被恶魔杀死而同步死亡（仅自身存活时生效）',
          badge: isEn ? '1-Click' : '一键死亡',
          icon: 'death-revive',
          isStatic: true,
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          template: isEn
            ? "{actor}'s Grandchild was killed by the Demon, and {actor} also died"
            : '{actor}的孙子被恶魔杀死，{actor}随之死亡',
          statusEffect: { target: 'actor', kind: 'dead' },
        }),
      ]
    },
  },

  // 8. 旅店老板 (Innkeeper) — 保护 2 人并指定其中 1 人醉酒
  {
    id: 'innkeeper',
    edition: 'bmr',
    mechanics: { timing: ['other-nights'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-innkeeper-protect-drunk',
          label: isEn
            ? 'Protect 2 players & drunk 1'
            : '保护 2 人并指定其中 1 人醉酒',
          hint: isEn
            ? 'Step 1: pick 2 protected players. Step 2: choose which one becomes drunk until dusk'
            : '先选 2 名保护玩家，再指定其中 1 人醉酒至下个黄昏（兼容未生效）',
          badge: isEn ? '2-Step Chain' : '二步串联',
          icon: 'poison-drunk',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} chose {target1:Protected player 1} and {target2:Protected player 2} to protect from death tonight'
            : '{actor}选择了{target1:保护玩家1}和{target2:保护玩家2}并保护其当晚不会死亡',
          steps: [
            {
              kind: 'template',
              id: 'ik-protect',
              title: isEn ? 'Protected pair' : '保护 2 名玩家',
              template: isEn
                ? '{actor} chose {target1:Protected player 1} and {target2:Protected player 2} to protect from death tonight'
                : '{actor}选择了{target1:保护玩家1}和{target2:保护玩家2}并保护其当晚不会死亡',
            },
            {
              kind: 'branch',
              id: 'ik-drunk',
              title: isEn ? 'Who is drunk' : '指定醉酒玩家',
              prompt: isEn
                ? 'Choose which protected player becomes drunk until dusk'
                : '选择其中哪名玩家醉酒直到下个黄昏',
              branches: [
                {
                  id: 'drunk-1',
                  label: isEn ? 'Player 1 drunk' : '玩家 1 醉酒',
                  template: isEn ? '{target1} became drunk' : '{target1}醉酒了',
                  statusEffect: { target: 'target', kind: 'drunk' },
                },
                {
                  id: 'drunk-2',
                  label: isEn ? 'Player 2 drunk' : '玩家 2 醉酒',
                  template: isEn ? '{target2} became drunk' : '{target2}醉酒了',
                  statusEffect: { target: 'target', kind: 'drunk' },
                },
                {
                  id: 'drunk-none',
                  label: isEn ? 'Neither drunk' : '未造成醉酒',
                  template: isEn ? 'neither became drunk' : '未造成醉酒',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 9. 吟游诗人 (Minstrel) — 白天触发，自身须存活
  {
    id: 'minstrel',
    edition: 'bmr',
    mechanics: { timing: ['day'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'curated-minstrel-drunk-all',
          label: isEn
            ? 'Minion executed — everyone else drunk'
            : '爪牙死于处决，触发全场醉酒',
          hint: isEn
            ? 'Logs all other non-Traveler players drunk until dusk tomorrow (alive only)'
            : '一键记录除吟游诗人与旅行者外所有其他玩家醉酒至明日黄昏（自身须存活）',
          icon: 'poison-drunk',
          badge: isEn ? '1-Click' : '一键写入',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'instant-snippet',
            buildSnippet: (actorToken) =>
              isEn
                ? `A Minion died by execution; due to ${actorToken}, all other non-Traveler players are drunk until dusk tomorrow`
                : `因爪牙死于处决，受${actorToken}能力影响，除其与旅行者外所有其他玩家醉酒直到明日黄昏`,
          },
        },
      ]
    },
  },

  // 10. 和平主义者 (Pacifist) — 白天，死后无效
  {
    id: 'pacifist',
    edition: 'bmr',
    mechanics: { timing: ['day'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-pacifist-save',
          label: isEn
            ? 'Executed Good player survives'
            : '被处决的善良玩家免于死亡',
          hint: isEn
            ? 'Logs survival from execution without applying death status'
            : '选择被处决但免于死亡的善良玩家（不写入死亡状态，也不触发处决死亡联动）',
          badge: isEn ? 'Passive' : '免死记录',
          icon: 'choose',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: isEn
            ? "{target:Executed Good player} was executed, but survived via {actor}'s Pacifist ability"
            : '{target:被处决善良玩家}被处决，但因{actor}能力免于死亡',
          steps: [
            {
              kind: 'template',
              id: 'pacifist-target',
              title: isEn ? 'Saved player' : '免死玩家',
              template: isEn
                ? "{target:Executed Good player} was executed, but survived via {actor}'s Pacifist ability"
                : '{target:被处决善良玩家}被处决，但因{actor}能力免于死亡',
            },
          ],
        }),
      ]
    },
  },

  // 11. 教授 (Professor) — 次夜起，每局限一次
  {
    id: 'professor',
    edition: 'bmr',
    mechanics: { timing: ['other-nights'], oncePerGame: true, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-then-revive',
          label: isEn
            ? 'Choose 1 player (revive if Townsfolk)'
            : '选择 1 名玩家（是镇民时复活）',
          hint: isEn
            ? 'Auto-checks if chosen dead player is a Townsfolk and marks them revived'
            : '自动判定所选死亡玩家是否为镇民，是则勾选同步记录复活',
          icon: 'death-revive',
          badge: isEn ? 'Conditional' : '条件生效',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-players',
            expectedCount: 1,
            followUp: {
              kind: 'target-revived',
              condition: {
                kind: 'target-faction',
                faction: 'townsfolk',
                label: isEn ? 'target is Townsfolk' : '所选玩家是镇民',
              },
            },
          },
        },
      ]
    },
  },

  // 12. 水手 (Sailor) — 选择存活玩家决定谁醉酒 + 被动免死
  {
    id: 'sailor',
    edition: 'bmr',
    mechanics: { timing: ['every-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-sailor-drink',
          label: isEn
            ? 'Choose living player & drunk result'
            : '选择存活玩家并决定醉酒归属',
          hint: isEn
            ? 'Pick a living player, then choose whether you or they become drunk until dusk'
            : '选择 1 名存活玩家后，分支记录自己醉酒或对方醉酒至下个黄昏',
          badge: isEn ? '2-Step Chain' : '二步串联',
          icon: 'poison-drunk',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} chose {target:Living player}'
            : '{actor}选择了{target:存活玩家}',
          steps: [
            {
              kind: 'template',
              id: 'sailor-pick',
              title: isEn ? 'Living player' : '选择存活玩家',
              template: isEn
                ? '{actor} chose {target:Living player}'
                : '{actor}选择了{target:存活玩家}',
            },
            {
              kind: 'branch',
              id: 'sailor-drunk-who',
              title: isEn ? 'Who is drunk' : '醉酒归属',
              prompt: isEn
                ? 'Choose who becomes drunk until dusk'
                : '选择今晚醉酒至下个黄昏的玩家',
              branches: [
                {
                  id: 'actor-drunk',
                  label: isEn ? 'Sailor drunk' : '自己醉酒',
                  template: isEn ? '{actor} became drunk' : '{actor}醉酒了',
                  statusEffect: { target: 'actor', kind: 'drunk' },
                },
                {
                  id: 'target-drunk',
                  label: isEn ? 'Target drunk' : '对方醉酒',
                  template: isEn ? '{target} became drunk' : '{target}醉酒了',
                  statusEffect: { target: 'target', kind: 'drunk' },
                },
              ],
            },
          ],
        }),
        makeCuratedActionSuggestion({
          id: 'curated-sailor-no-death',
          label: isEn ? 'Survived death (Sailor)' : '因水手能力免于死亡',
          hint: isEn
            ? 'Log surviving a night kill or daytime execution'
            : '记录水手因自身能力在夜晚或白天免于死亡',
          badge: isEn ? 'Passive' : '免死记录',
          icon: 'choose',
          timingOverride: ['passive'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} cannot die at night via Sailor ability'
            : '{actor}因水手能力在夜晚免于死亡',
          steps: [
            {
              kind: 'branch',
              id: 'sailor-survive-mode',
              title: isEn ? 'Prevented death' : '免死场景',
              prompt: isEn
                ? 'Select how the Sailor survived'
                : '选择水手免死的场景',
              branches: [
                {
                  id: 'night',
                  label: isEn ? 'Survived at night' : '夜晚免死',
                  template: isEn
                    ? '{actor} cannot die at night via Sailor ability'
                    : '{actor}因水手能力在夜晚免于死亡',
                },
                {
                  id: 'execution',
                  label: isEn ? 'Survived execution' : '白天免于处决死亡',
                  template: isEn
                    ? '{actor} was executed, but survived via Sailor ability'
                    : '{actor}被处决，但因水手能力免于死亡',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 13. 茶艺师 (Tea Lady) — 被动，死后无效
  {
    id: 'tealady',
    edition: 'bmr',
    mechanics: { timing: ['passive'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-tealady-protect',
          label: isEn
            ? 'Good neighbor survives death'
            : '邻座善良玩家免于死亡',
          hint: isEn
            ? 'Logs a protected living neighbor surviving at night or execution'
            : '记录受茶艺师保护的邻座善良玩家在夜晚或处决中免于死亡',
          badge: isEn ? 'Passive' : '免死记录',
          icon: 'choose',
          timingOverride: ['passive'],
          worksWhileDeadOverride: false,
          template: isEn
            ? "{target:Protected neighbor} survived at night via {actor}'s Tea Lady ability"
            : '{target:受保护邻座}因{actor}能力在夜晚免于死亡',
          steps: [
            {
              kind: 'branch',
              id: 'tl-survive-mode',
              title: isEn ? 'Prevented death' : '免死场景',
              prompt: isEn
                ? 'Choose how the neighbor survived'
                : '选择邻座善良玩家免死的场景',
              branches: [
                {
                  id: 'night',
                  label: isEn ? 'Survived at night' : '夜晚免死',
                  template: isEn
                    ? "{target:Protected neighbor} survived at night via {actor}'s Tea Lady ability"
                    : '{target:受保护邻座}因{actor}能力在夜晚免于死亡',
                },
                {
                  id: 'execution',
                  label: isEn ? 'Survived execution' : '白天免于处决死亡',
                  template: isEn
                    ? "{target:Protected neighbor} was executed, but survived via {actor}'s Tea Lady ability"
                    : '{target:受保护邻座}被处决，但因{actor}能力免于死亡',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 14. 莽夫 (Goon) — 首个选择者醉酒 + 阵营转变联动时间线
  {
    id: 'goon',
    edition: 'bmr',
    mechanics: { timing: ['every-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-goon-first-target',
          label: isEn
            ? 'First chooser drunk & alignment shift'
            : '首个选择莽夫的玩家醉酒并转阵营',
          hint: isEn
            ? 'Marks the first player who chose the Goon drunk and optionally updates the Goon’s alignment'
            : '先选首个选择莽夫的玩家并同步记醉酒，再选择莽夫阵营变化（联动时间线）',
          badge: isEn ? '2-Step Chain' : '二步串联',
          icon: 'role-change',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{target:First player choosing Goon} was first to choose {actor} tonight and became drunk'
            : '{target:首个选择莽夫的玩家}当晚首个选择了{actor}，{target}醉酒了',
          steps: [
            {
              kind: 'template',
              id: 'goon-drunk-attacker',
              title: isEn ? 'First chooser' : '首个选择者',
              template: isEn
                ? '{target:First player choosing Goon} was first to choose {actor} tonight and became drunk'
                : '{target:首个选择莽夫的玩家}当晚首个选择了{actor}，{target}醉酒了',
              statusEffect: { target: 'target', kind: 'drunk' },
            },
            {
              kind: 'branch',
              id: 'goon-alignment',
              title: isEn ? 'Alignment result' : '莽夫阵营变化',
              prompt: isEn
                ? 'Select the Goon’s resulting alignment'
                : '选择莽夫转变后的阵营',
              branches: [
                {
                  id: 'to-evil',
                  label: isEn ? 'Turn Evil' : '转为邪恶阵营',
                  template: isEn ? '{actor} is now Evil' : '{actor}现在是邪恶阵营',
                },
                {
                  id: 'to-good',
                  label: isEn ? 'Turn Good' : '转为善良阵营',
                  template: isEn ? '{actor} is now Good' : '{actor}现在是善良阵营',
                },
                {
                  id: 'unchanged',
                  label: isEn ? 'Unchanged' : '阵营不变',
                  template: isEn
                    ? "{actor}'s alignment did not change"
                    : '{actor}阵营未变化',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 15. 疯子 (Lunatic) — 每晚假选人 + 首夜告知真恶魔 + 开局认知覆盖
  {
    id: 'lunatic',
    edition: 'bmr',
    mechanics: {
      timing: ['setup', 'first-night', 'every-night'],
      oncePerGame: false,
      worksWhileDead: false,
    },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-lunatic-night-pick',
          label: isEn
            ? 'Lunatic night picks (Demon informed)'
            : '疯子夜晚选择目标（真恶魔得知）',
          hint: isEn
            ? 'Multi-select fake targets chosen tonight; applies no real status effects'
            : '可多选假恶魔目标（兼容单杀/双杀/三杀），不触发真实状态',
          badge: isEn ? 'Night Pick' : '假选记录',
          icon: 'choose',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} chose {players:Chosen players} tonight (the real Demon learned these choices)'
            : '{actor}在夜晚选择了{players:选择的玩家}（真恶魔得知了这些选择）',
          steps: [
            {
              kind: 'template',
              id: 'lunatic-picks',
              title: isEn ? 'Chosen players' : '疯子选择目标',
              template: isEn
                ? '{actor} chose {players:Chosen players} tonight (the real Demon learned these choices)'
                : '{actor}在夜晚选择了{players:选择的玩家}（真恶魔得知了这些选择）',
            },
          ],
        }),
        makeCuratedActionSuggestion({
          id: 'curated-lunatic-inform-demon',
          label: isEn
            ? 'Inform real Demon who Lunatic is'
            : '首夜告知真恶魔疯子身份',
          hint: isEn
            ? 'Pick the real Demon who learns this player is the Lunatic'
            : '选择得知疯子身份的真恶魔玩家',
          badge: isEn ? 'First Night' : '首夜告知',
          icon: 'learn',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{target:Real Demon} learned {actor} is the @Lunatic'
            : '{target:真恶魔}得知了{actor}是@疯子',
          steps: [
            {
              kind: 'template',
              id: 'lunatic-demon',
              title: isEn ? 'Real Demon' : '真恶魔',
              template: isEn
                ? '{target:Real Demon} learned {actor} is the @Lunatic'
                : '{target:真恶魔}得知了{actor}是@疯子',
            },
          ],
        }),
        makeCuratedActionSuggestion({
          id: 'curated-lunatic-override',
          label: isEn
            ? 'Mark as Lunatic (cognitive override)'
            : '标记为疯子（认知覆盖）',
          hint: isEn
            ? 'Pick the Demon role the Lunatic believes they are'
            : '选择疯子以为自己是的表象恶魔角色',
          badge: isEn ? 'Setup' : '开局标记',
          icon: 'role-change',
          timingOverride: ['setup'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} is actually @Lunatic, thinking they are {role:Perceived Demon}'
            : '{actor}实际为@疯子，以为自己是{role:表象恶魔}',
          steps: [
            {
              kind: 'template',
              id: 'lunatic-perceived-role',
              title: isEn ? 'Perceived Demon' : '表象恶魔',
              template: isEn
                ? '{actor} is actually @Lunatic, thinking they are {role:Perceived Demon}'
                : '{actor}实际为@疯子，以为自己是{role:表象恶魔}',
            },
          ],
        }),
      ]
    },
  },

  // 16. 月之子 (Moonchild) — 死后公开选择 + 次夜起当晚死亡结算
  {
    id: 'moonchild',
    edition: 'bmr',
    mechanics: {
      timing: ['day', 'on-death', 'other-nights'],
      oncePerGame: false,
      worksWhileDead: true,
    },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-players-deferred',
          label: isEn
            ? 'Choose 1 living player (on death)'
            : '死后公开选择 1 名存活玩家',
          hint: isEn
            ? 'Records the public choice on death without immediately killing the target'
            : '死亡时公开选择 1 名存活玩家（不立刻记死亡，待当晚结算）',
          icon: 'choose',
          badge: isEn ? 'Deferred' : '条件延后',
          timingOverride: ['day', 'on-death'],
          worksWhileDeadOverride: true,
          action: {
            kind: 'choose-players',
            expectedCount: 1,
            defaultNote: isEn
              ? 'Moonchild public choice on death'
              : '月之子死后公开选择',
          },
        },
        makeCuratedActionSuggestion({
          id: 'curated-moonchild-night-kill',
          label: isEn
            ? 'Chosen Good player dies tonight'
            : '所选善良玩家当晚死亡',
          hint: isEn
            ? 'Pick the Good player killed tonight by Moonchild’s choice'
            : '记录因月之子选择而在当晚死亡的善良玩家（同步记死亡）',
          badge: isEn ? 'Night Kill' : '当晚结算',
          icon: 'death-revive',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: true,
          template: isEn
            ? "Due to {actor}'s Moonchild ability, {target:Chosen Good player} died tonight"
            : '因{actor}能力，{target:选中的善良玩家}在当晚死亡',
          steps: [
            {
              kind: 'template',
              id: 'moonchild-victim',
              title: isEn ? 'Chosen Good player' : '选中的善良玩家',
              template: isEn
                ? "Due to {actor}'s Moonchild ability, {target:Chosen Good player} died tonight"
                : '因{actor}能力，{target:选中的善良玩家}在当晚死亡',
              statusEffect: { target: 'target', kind: 'dead' },
            },
          ],
        }),
      ]
    },
  },

  // 17. 修补匠 (Tinker) — 被动（白天与夜晚通用），死后无效
  {
    id: 'tinker',
    edition: 'bmr',
    mechanics: { timing: ['passive'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-tinker-die',
          label: isEn ? 'Died via Tinker ability' : '因修补匠能力死亡',
          hint: isEn
            ? 'Logs Tinker dying at any time (day or night)'
            : '一键记录修补匠因自身能力死亡（白天与夜晚通用，同步记死亡）',
          badge: isEn ? '1-Click' : '一键死亡',
          icon: 'death-revive',
          isStatic: true,
          timingOverride: ['passive'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} died due to Tinker ability'
            : '{actor}因修补匠能力死亡了',
          statusEffect: { target: 'actor', kind: 'dead' },
        }),
      ]
    },
  },

  // 18. 刺客 (Assassin) — 次夜起，每局限一次，死后无效
  {
    id: 'assassin',
    edition: 'bmr',
    mechanics: { timing: ['other-nights'], oncePerGame: true, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-then-death',
          label: isEn
            ? 'Choose 1 player (unstoppable kill)'
            : '选择 1 名玩家（同步记死亡）',
          hint: isEn
            ? 'Once per game from Night 2+: kills target even if protected from death'
            : '次夜起每局限一次：选择 1 名玩家同步记死亡（无视免死保护）',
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
      ]
    },
  },

  // 19. 魔鬼代言人 (Devil's Advocate) — 每晚保护 + 白天免于处决死亡
  {
    id: 'devilsadvocate',
    edition: 'bmr',
    mechanics: { timing: ['every-night', 'day'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-protect',
          label: isEn
            ? 'Choose 1 player (protected from execution)'
            : '选择 1 名玩家（保护其免于被处决）',
          hint: isEn
            ? 'Pick a living player (different from last night) protected from execution tomorrow'
            : '选择 1 名与上晚不同的存活玩家，预填「保护其免于被处决」',
          icon: 'choose',
          badge: isEn ? 'Prefill' : '预填说明',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-players',
            expectedCount: 1,
            defaultNote: isEn ? 'protected from execution' : '保护其免于被处决',
          },
        },
        makeCuratedActionSuggestion({
          id: 'curated-da-survive-execution',
          label: isEn
            ? 'Protected player survives execution'
            : '受保护玩家被处决但免于死亡',
          hint: isEn
            ? 'Logs execution survival without applying death status'
            : '记录受保护玩家被处决但免于死亡（不写入死亡状态）',
          badge: isEn ? 'Day' : '白天免死',
          icon: 'choose',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: isEn
            ? "{target:Protected player} was executed, but survived via {actor}'s Devil's Advocate ability"
            : '{target:受保护玩家}被处决，但因{actor}能力免于死亡',
          steps: [
            {
              kind: 'template',
              id: 'da-saved-target',
              title: isEn ? 'Protected player' : '受保护玩家',
              template: isEn
                ? "{target:Protected player} was executed, but survived via {actor}'s Devil's Advocate ability"
                : '{target:受保护玩家}被处决，但因{actor}能力免于死亡',
            },
          ],
        }),
      ]
    },
  },

  // 20. 教父 (Godfather) — 首夜得知外来者 + 次夜起击杀 + 开局 [-1或+1外来者]
  {
    id: 'godfather',
    edition: 'bmr',
    mechanics: {
      timing: ['first-night', 'other-nights', 'setup'],
      oncePerGame: false,
      worksWhileDead: false,
    },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'learn-roles',
          label: isEn
            ? 'Learn Outsiders in play'
            : '得知在场外来者角色',
          hint: isEn
            ? 'Pick the Outsider roles in play learned on Night 1'
            : '首夜记录教父得知的在场外来者角色',
          icon: 'learn',
          badge: isEn ? 'Direct' : '直达',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'learn-roles',
            defaultNote: isEn ? 'in play' : '在场',
          },
        },
        {
          id: 'instant-no-outsiders',
          label: isEn ? 'Learn: No Outsiders in play' : '得知：场上没有外来者',
          hint: isEn
            ? 'Logs "learned: no Outsiders in play" on Night 1'
            : '首夜直接记为「得知了：场上没有外来者」',
          icon: 'learn',
          badge: isEn ? '1-Click' : '一键写入',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'instant-snippet',
            buildSnippet: (actorToken) =>
              isEn
                ? `${actorToken} learned: no Outsiders in play`
                : `${actorToken}得知了：场上没有外来者`,
          },
        },
        {
          id: 'choose-then-death',
          label: isEn
            ? 'Choose 1 player (auto-kill)'
            : '选择 1 名玩家（同步记死亡）',
          hint: isEn
            ? 'Triggered at night when an Outsider died during the day'
            : '白天有外来者死亡时，当晚选择 1 名玩家同步记死亡',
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
          id: 'curated-godfather-setup',
          label: isEn
            ? 'Outsider count modifier (-1 or +1)'
            : '开局调整外来者数量（-1 或 +1）',
          hint: isEn
            ? 'Logs Godfather setup modification (+1 or -1 Outsider)'
            : '开局记录教父增加或减少 1 名外来者',
          badge: isEn ? 'Setup' : '开局标记',
          icon: 'choose',
          timingOverride: ['setup'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} is in play (+1 Outsider)'
            : '{actor}在场，本局增加 1 名外来者',
          steps: [
            {
              kind: 'branch',
              id: 'gf-outsider-mod',
              title: isEn ? 'Outsider modifier' : '外来者调整',
              prompt: isEn
                ? 'Choose setup Outsider modifier'
                : '选择教父的外来者数量调整',
              branches: [
                {
                  id: 'plus-one',
                  label: isEn ? '+1 Outsider' : '增加 1 名外来者',
                  template: isEn
                    ? '{actor} is in play (+1 Outsider)'
                    : '{actor}在场，本局增加 1 名外来者',
                },
                {
                  id: 'minus-one',
                  label: isEn ? '-1 Outsider' : '减少 1 名外来者',
                  template: isEn
                    ? '{actor} is in play (-1 Outsider)'
                    : '{actor}在场，本局减少 1 名外来者',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 21. 主谋 (Mastermind) — 白天，自身须存活；三分支严谨阵营结局
  {
    id: 'mastermind',
    edition: 'bmr',
    mechanics: { timing: ['day'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'curated-mm-extra-day',
          label: isEn
            ? 'Demon executed — extra night & day'
            : '恶魔死于处决，触发主谋额外一天',
          hint: isEn
            ? 'Logs Mastermind extending play by 1 night and 1 day (alive only)'
            : '一键记录恶魔死于处决后额外进行一晚一白天（主谋须存活）',
          icon: 'choose',
          badge: isEn ? '1-Click' : '一键写入',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'instant-snippet',
            buildSnippet: (actorToken) =>
              isEn
                ? `The Demon died by execution; due to ${actorToken}, play continues for 1 more night and 1 more day`
                : `恶魔死于处决，因${actorToken}能力游戏未结束，额外进行一个夜晚和一个白天`,
          },
        },
        makeCuratedActionSuggestion({
          id: 'curated-mm-day-outcome',
          label: isEn
            ? 'Mastermind day execution outcome'
            : '主谋日处决结算（被处决者所在阵营落败）',
          hint: isEn
            ? 'Pick Good executed, Evil executed, or no execution for accurate team outcome'
            : '按被处决者实际阵营选择结局（处决善良 / 处决邪恶 / 无人处决）',
          badge: isEn ? 'Alignment' : '阵营结局',
          icon: 'death-revive',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{target:Executed player} was executed on the Mastermind day; Good team loses'
            : '主谋日{target:被处决玩家}被处决，善良阵营落败',
          steps: [
            {
              kind: 'branch',
              id: 'mm-outcome',
              title: isEn ? 'Mastermind day result' : '主谋日结算',
              prompt: isEn
                ? 'Choose the Mastermind day execution outcome'
                : '选择主谋日处决结果',
              branches: [
                {
                  id: 'good-executed',
                  label: isEn
                    ? 'Good player executed (Good loses)'
                    : '处决善良玩家（善良阵营落败）',
                  template: isEn
                    ? '{target:Executed player} was executed on the Mastermind day; Good team loses'
                    : '主谋日{target:被处决玩家}被处决，善良阵营落败',
                  statusEffect: { target: 'target', kind: 'dead' },
                },
                {
                  id: 'evil-executed',
                  label: isEn
                    ? 'Evil player executed (Evil loses)'
                    : '处决邪恶玩家（邪恶阵营落败）',
                  template: isEn
                    ? '{target:Executed player} was executed on the Mastermind day; Evil team loses'
                    : '主谋日{target:被处决玩家}被处决，邪恶阵营落败',
                  statusEffect: { target: 'target', kind: 'dead' },
                },
                {
                  id: 'no-execution',
                  label: isEn
                    ? 'No execution'
                    : '无人处决',
                  template: isEn
                    ? 'No one was executed on the Mastermind day'
                    : '主谋日无人被处决',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 22. 珀 (Po) — 次夜起：常规 1 杀 / 蓄力 / 蓄力爆发 3 杀
  {
    id: 'po',
    edition: 'bmr',
    mechanics: { timing: ['other-nights'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-then-death',
          label: isEn
            ? 'Choose 1 player (auto-kill)'
            : '常规击杀（选 1 人）',
          hint: isEn
            ? 'Optionally appends death for the selected target'
            : '选择 1 名玩家并同步记死亡（未击杀时可取消勾选）',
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
        {
          id: 'curated-po-charge',
          label: isEn ? 'Charge (choose no one)' : '蓄力（不选人）',
          hint: isEn
            ? 'Logs choosing no one tonight to enable 3 kills next night'
            : '一键记录珀今晚蓄力，没有选择任何玩家',
          icon: 'choose',
          badge: isEn ? '1-Click' : '一键写入',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'instant-snippet',
            buildSnippet: (actorToken) =>
              isEn
                ? `${actorToken} charged tonight and chose no one`
                : `${actorToken}今晚蓄力，没有选择任何玩家`,
          },
        },
        {
          id: 'curated-po-triple-kill',
          label: isEn
            ? 'Charged triple kill (choose 3)'
            : '蓄力爆发三杀（选 3 人）',
          hint: isEn
            ? 'Select 3 players after charging to kill them together'
            : '蓄力后选择 3 名玩家并同步记死亡',
          icon: 'death-revive',
          badge: isEn ? 'Triple Kill' : '蓄力三杀',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-players',
            expectedCount: 3,
            followUp: { kind: 'target-died' },
          },
        },
      ]
    },
  },

  // 23. 普卡 (Pukka) — 次夜起新下毒并结算上晚中毒死亡 + 首夜仅下毒
  {
    id: 'pukka',
    edition: 'bmr',
    mechanics: { timing: ['every-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-pukka-poison-and-kill',
          label: isEn
            ? 'Poison new target & kill last night’s'
            : '新下毒并结算上晚中毒者死亡',
          hint: isEn
            ? 'Step 1: poison tonight’s target. Step 2: kill last night’s poisoned target (becomes healthy)'
            : '第一步选今晚中毒玩家，第二步选昨晚中毒玩家（死亡并恢复健康）',
          badge: isEn ? '2-Step Chain' : '二步串联',
          icon: 'death-revive',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} chose {target1:Poisoned tonight}; {target1} became poisoned'
            : '{actor}选择了{target1:今晚中毒玩家}，{target1}中毒了',
          steps: [
            {
              kind: 'template',
              id: 'pukka-new-poison',
              title: isEn ? 'New poisoned target' : '今晚中毒玩家',
              template: isEn
                ? '{actor} chose {target1:Poisoned tonight}; {target1} became poisoned'
                : '{actor}选择了{target1:今晚中毒玩家}，{target1}中毒了',
              statusEffect: { target: 'target', kind: 'poisoned' },
            },
            {
              kind: 'template',
              id: 'pukka-prev-die',
              title: isEn ? 'Previous poisoned target' : '昨晚中毒玩家',
              template: isEn
                ? '{target2:Previously poisoned player} died and became healthy'
                : '{target2:昨晚中毒玩家}死亡了并恢复健康',
              statusEffect: { target: 'target', kind: 'dead' },
            },
          ],
        }),
        {
          id: 'choose-then-poison',
          label: isEn
            ? 'Choose 1 player (auto-poison)'
            : '选择 1 名玩家（同步记中毒）',
          hint: isEn
            ? 'Used on Night 1 or when no previous poisoned target needs to die'
            : '首夜作为主推荐，次夜起作为无上晚中毒者时的备选',
          icon: 'poison-drunk',
          badge: isEn ? '2-Step Chain' : '二步串联',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-players',
            expectedCount: 1,
            followUp: { kind: 'target-poisoned' },
          },
        },
      ]
    },
  },

  // 24. 沙巴洛斯 (Shabaloth) — 仅次夜起：选 2 杀 + 反刍复活
  {
    id: 'shabaloth',
    edition: 'bmr',
    mechanics: { timing: ['other-nights'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-then-death',
          label: isEn
            ? 'Choose 2 players (auto-kill)'
            : '选择 2 名玩家（同步记死亡）',
          hint: isEn
            ? 'Pick 2 players and optionally mark both dead'
            : '次夜起选择 2 名玩家并同步记死亡',
          icon: 'death-revive',
          badge: isEn ? '2-Step Chain' : '二步串联',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-players',
            expectedCount: 2,
            followUp: { kind: 'target-died' },
          },
        },
        makeCuratedActionSuggestion({
          id: 'curated-shabaloth-regurgitate',
          label: isEn ? 'Regurgitate (revive 1)' : '反刍复活',
          hint: isEn
            ? 'Pick a dead player chosen last night to revive them'
            : '选择 1 名上晚选中且已死亡的玩家并同步记复活',
          badge: isEn ? 'Revive' : '反刍复活',
          icon: 'death-revive',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} regurgitated {target:Regurgitated player}; {target} was revived'
            : '{actor}反刍了{target:反刍复活玩家}，{target}复活了',
          steps: [
            {
              kind: 'template',
              id: 'shab-revive-target',
              title: isEn ? 'Regurgitated player' : '反刍复活玩家',
              template: isEn
                ? '{actor} regurgitated {target:Regurgitated player}; {target} was revived'
                : '{actor}反刍了{target:反刍复活玩家}，{target}复活了',
              statusEffect: { target: 'target', kind: 'revived' },
            },
          ],
        }),
      ]
    },
  },

  // 25. 僵怖 (Zombuul) — 次夜起击杀（假死标记下仍生效、不受限次降级）+ 首次假死（独立限次）
  {
    id: 'zombuul',
    edition: 'bmr',
    mechanics: { timing: ['other-nights'], oncePerGame: false, worksWhileDead: true },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-then-death',
          label: isEn
            ? 'Choose 1 player (auto-kill)'
            : '选择 1 名玩家（同步记死亡）',
          hint: isEn
            ? 'Wakes if nobody died today; stays available while registering as dead'
            : '白天无人死亡时触发；首次假死后在夜晚仍保持主推荐显示',
          icon: 'death-revive',
          badge: isEn ? '2-Step Chain' : '二步串联',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: true,
          exemptFromOnceDemotion: true,
          action: {
            kind: 'choose-players',
            expectedCount: 1,
            followUp: { kind: 'target-died' },
          },
        },
        makeCuratedActionSuggestion({
          id: 'curated-zombuul-first-death',
          label: isEn
            ? 'First fake death (alive in grimoire, dead in square)'
            : '首次假死（真实存活 · 广场显死）',
          hint: isEn
            ? 'Marks Zombuul fake-dead: shown dead in Town Square while staying alive in the grimoire so night kills continue (once per game)'
            : '记为假死（真实魔典存活、城镇广场显死），不中断夜晚唤醒，触发一次后折叠为限次已用',
          badge: isEn ? 'Once / Fake Death' : '首次假死',
          icon: 'death-revive',
          isStatic: true,
          oncePerGame: true,
          timingOverride: ['passive'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} fake died for the first time (alive in grimoire, shown dead in Town Square)'
            : '{actor}首次假死了（真实存活，城镇广场显死）',
        }),
      ]
    },
  },
]
