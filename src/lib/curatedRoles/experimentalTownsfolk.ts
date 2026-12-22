import {
  makeCuratedActionSuggestion,
  type CuratedRoleSpec,
} from './shared'

export const EXPERIMENTAL_TOWNSFOLK_CURATED_SPECS: readonly CuratedRoleSpec[] = [
  // 1. 杂技演员 (Acrobat) — 吸收用户 1 号纠偏：选中真实角色为酒鬼也会死亡（双关彩蛋）
  {
    id: 'acrobat',
    edition: 'exp',
    mechanics: { timing: ['other-nights'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-conditional-actor-death',
          label: isEn
            ? 'Choose 1 player (die if drunk / poisoned / Drunk)'
            : '选择 1 名玩家（醉酒 / 中毒 / 真实为酒鬼时死亡）',
          hint: isEn
            ? 'Also triggers if the target’s true character is the Drunk (wordplay easter egg)'
            : '当晚目标醉酒、中毒，或真实角色为【酒鬼】时（双关彩蛋）自身死亡',
          icon: 'death-revive',
          badge: isEn ? 'Conditional' : '条件生效',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-players',
            expectedCount: 1,
            followUp: {
              kind: 'actor-died',
              condition: {
                kind: 'manual',
                label: isEn
                  ? 'drunk, poisoned, or is the Drunk'
                  : '当晚他醉酒、中毒或真实角色为酒鬼',
              },
            },
          },
        },
      ]
    },
  },

  // 2. 炼金术士 (Alchemist)
  {
    id: 'alchemist',
    edition: 'exp',
    mechanics: { timing: ['setup', 'first-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'gain-ability',
          label: isEn ? 'Gain Minion ability' : '获得爪牙能力',
          hint: isEn
            ? 'Pick the Minion ability held; its quick actions attach automatically'
            : '点选拥有的爪牙能力，系统将自动联动挂载该爪牙的全部快捷操作',
          icon: 'gain-ability',
          badge: isEn ? 'Direct' : '直达',
          timingOverride: ['setup', 'first-night'],
          worksWhileDeadOverride: false,
          action: { kind: 'gain-ability' },
        },
      ]
    },
  },

  // 3. 戏法师 (Alsaahir) — 吸收用户 3 号纠偏：仅猜玩家身份，适配多恶魔/无恶魔/无爪牙/无邪恶，非每局限一次
  {
    id: 'alsaahir',
    edition: 'exp',
    mechanics: { timing: ['day'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-alsaahir-guess',
          label: isEn
            ? 'Public guess: Demons & Minions'
            : '公开猜测谁是恶魔与爪牙',
          hint: isEn
            ? 'Daily action (no specific role needed); supports multiple Demons or no Demon in play'
            : '每个白天可用（无需猜具体角色）；兼容多恶魔、无恶魔、无爪牙等特殊局面',
          badge: isEn ? 'Day Guess' : '白天猜测',
          icon: 'choose',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} publicly guessed: {players1:Guessed Demons} as Demon(s), {players2:Guessed Minions} as Minion(s)'
            : '{actor}公开猜测：{players1:猜测的恶魔}是恶魔，{players2:猜测的爪牙}是爪牙',
          steps: [
            {
              kind: 'branch',
              id: 'alsaahir-guess-shape',
              title: isEn ? 'Guess format' : '猜测组合',
              prompt: isEn
                ? 'Choose the evil composition being guessed'
                : '选择本次猜测的邪恶玩家组合',
              branches: [
                {
                  id: 'demon-and-minions',
                  label: isEn
                    ? 'Demons & Minions'
                    : '猜测恶魔与爪牙（常规）',
                  template: isEn
                    ? '{actor} publicly guessed: {players1:Guessed Demons} as Demon(s), {players2:Guessed Minions} as Minion(s)'
                    : '{actor}公开猜测：{players1:猜测的恶魔}是恶魔，{players2:猜测的爪牙}是爪牙',
                },
                {
                  id: 'minions-only',
                  label: isEn
                    ? 'Minions only (no Demon in play)'
                    : '仅猜测爪牙（场上无恶魔，如召唤师）',
                  template: isEn
                    ? '{actor} publicly guessed: no Demon in play, {players2:Guessed Minions} as Minion(s)'
                    : '{actor}公开猜测：场上无恶魔，{players2:猜测的爪牙}是爪牙',
                },
                {
                  id: 'demons-only',
                  label: isEn
                    ? 'Demons only (no Minions in play)'
                    : '仅猜测恶魔（场上无爪牙）',
                  template: isEn
                    ? '{actor} publicly guessed: {players1:Guessed Demons} as Demon(s), no Minions in play'
                    : '{actor}公开猜测：{players1:猜测的恶魔}是恶魔，场上无爪牙',
                },
                {
                  id: 'no-evil',
                  label: isEn
                    ? 'No evil players in play'
                    : '猜测场上无邪恶玩家（如无神论者）',
                  template: isEn
                    ? '{actor} publicly guessed: no Demons and no Minions in play'
                    : '{actor}公开猜测：场上没有恶魔也没有爪牙',
                },
              ],
            },
            {
              kind: 'branch',
              id: 'alsaahir-outcome',
              title: isEn ? 'Result' : '猜测结果',
              prompt: isEn
                ? 'Choose whether the guess was exact'
                : '选择本次公开猜测的结果',
              branches: [
                {
                  id: 'wrong',
                  label: isEn
                    ? 'Wrong (game continues)'
                    : '猜测错误（游戏继续）',
                  template: isEn
                    ? 'guess was not exact; game continues'
                    : '猜测未完全正确，游戏继续',
                },
                {
                  id: 'right',
                  label: isEn
                    ? 'Exact (Good wins)'
                    : '猜测正确（善良获胜）',
                  template: isEn
                    ? 'guess was exact; Good team wins'
                    : '猜测全部正确，善良阵营获胜',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 4. 失忆者 (Amnesiac) — 吸收用户 4 号纠偏：四选项 无关/有关/接近/完美 + 开局编写能力
  {
    id: 'amnesiac',
    edition: 'exp',
    mechanics: { timing: ['day', 'setup'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-amnesiac-guess',
          label: isEn
            ? 'Guess ability & record accuracy'
            : '找说书人猜测能力并得知准确度',
          hint: isEn
            ? 'Record the daily guess and Storyteller feedback (Cold / Warm / Hot / Bingo)'
            : '记录每日猜测内容与说书人反馈（无关 / 有关 / 接近 / 完美）',
          badge: isEn ? 'Day Guess' : '白天猜测',
          icon: 'learn',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} guessed their Amnesiac ability: "{text:Guess}", Storyteller answered: {choice:Accuracy=Cold|Warm|Hot|Bingo}'
            : '{actor}找说书人猜测自身能力：「{text:猜测内容}」，得知结果：{choice:准确度=无关|有关|接近|完美}',
          steps: [
            {
              kind: 'template',
              id: 'amnesiac-guess-step',
              title: isEn ? 'Guess & accuracy' : '猜测与结果',
              template: isEn
                ? '{actor} guessed their Amnesiac ability: "{text:Guess}", Storyteller answered: {choice:Accuracy=Cold|Warm|Hot|Bingo}'
                : '{actor}找说书人猜测自身能力：「{text:猜测内容}」，得知结果：{choice:准确度=无关|有关|接近|完美}',
            },
          ],
        }),
        makeCuratedActionSuggestion({
          id: 'curated-amnesiac-setup',
          label: isEn
            ? 'Setup: write Amnesiac ability'
            : '开局为失忆者编写能力',
          hint: isEn
            ? 'Record the secret custom ability written for this Amnesiac'
            : '开局记录说书人为失忆者编写的实际能力内容',
          badge: isEn ? 'Setup' : '开局设定',
          icon: 'choose',
          timingOverride: ['setup'],
          worksWhileDeadOverride: false,
          template: isEn
            ? "Storyteller wrote {actor}'s Amnesiac ability: {text:Ability text}"
            : '说书人为{actor}编写的失忆者能力为：{text:能力内容}',
          steps: [
            {
              kind: 'template',
              id: 'amnesiac-setup-step',
              title: isEn ? 'Ability text' : '编写能力',
              template: isEn
                ? "Storyteller wrote {actor}'s Amnesiac ability: {text:Ability text}"
                : '说书人为{actor}编写的失忆者能力为：{text:能力内容}',
            },
          ],
        }),
      ]
    },
  },

  // 5. 无神论者 (Atheist)
  {
    id: 'atheist',
    edition: 'exp',
    mechanics: { timing: ['day', 'setup'], oncePerGame: false, worksWhileDead: true },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'curated-atheist-exec-st',
          label: isEn
            ? 'Storyteller executed (Good wins)'
            : '处决说书人（善良阵营获胜）',
          hint: isEn
            ? 'Still works even if the Atheist is dead'
            : '无神论者死亡后仍可触发并自动联动善良获胜',
          icon: 'death-revive',
          badge: isEn ? 'Win Condition' : '阵营结局',
          timingOverride: ['day'],
          worksWhileDeadOverride: true,
          action: {
            kind: 'instant-snippet',
            buildSnippet: (actorToken) =>
              isEn
                ? `The Storyteller was executed; due to ${actorToken}, Good team wins`
                : `说书人死于处决，因${actorToken}能力，善良阵营获胜`,
          },
        },
        {
          id: 'curated-atheist-setup',
          label: isEn
            ? 'Atheist in play (no evil roles)'
            : '开局标记（无邪恶角色）',
          hint: isEn
            ? 'Logs no evil characters in play and Storyteller can break rules'
            : '开局一键记录本局无邪恶角色，说书人可以打破规则',
          icon: 'choose',
          badge: isEn ? 'Setup' : '开局标记',
          timingOverride: ['setup'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'instant-snippet',
            buildSnippet: (actorToken) =>
              isEn
                ? `${actorToken} is in play (no evil characters; Storyteller can break rules)`
                : `${actorToken}在场，本局无邪恶角色，说书人可以打破规则`,
          },
        },
      ]
    },
  },

  // 6. 气球驾驶员 (Balloonist)
  {
    id: 'balloonist',
    edition: 'exp',
    mechanics: { timing: ['every-night', 'setup'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'learn-players',
          label: isEn
            ? 'Learn 1 player (different character type)'
            : '得知 1 名玩家（角色类型不同）',
          hint: isEn
            ? 'Each night learn a player of a different character type than last night'
            : '每晚得知 1 名与上晚角色类型不同的玩家',
          icon: 'learn',
          badge: isEn ? 'Direct' : '直达',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          action: { kind: 'learn-players', expectedCount: 1 },
        },
        makeCuratedActionSuggestion({
          id: 'curated-balloonist-setup',
          label: isEn
            ? 'Outsider count modifier (+0 or +1)'
            : '开局调整外来者数量（+0 或 +1）',
          hint: isEn
            ? 'Logs whether the Balloonist added an Outsider at setup'
            : '开局记录气球驾驶员是否增加 1 名外来者',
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
              id: 'balloonist-outsider-mod',
              title: isEn ? 'Outsider modifier' : '外来者调整',
              prompt: isEn
                ? 'Choose setup Outsider modifier'
                : '选择气球驾驶员的外来者数量调整',
              branches: [
                {
                  id: 'plus-one',
                  label: isEn ? '+1 Outsider' : '增加 1 名外来者',
                  template: isEn
                    ? '{actor} is in play (+1 Outsider)'
                    : '{actor}在场，本局增加 1 名外来者',
                },
                {
                  id: 'plus-zero',
                  label: isEn ? '+0 Outsiders' : '未增加外来者（+0）',
                  template: isEn
                    ? '{actor} is in play (+0 Outsiders)'
                    : '{actor}在场，本局未增加外来者（+0）',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 7. 报丧女妖 (Banshee)
  {
    id: 'banshee',
    edition: 'exp',
    mechanics: { timing: ['on-death'], oncePerGame: false, worksWhileDead: true },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'curated-banshee-awaken',
          label: isEn
            ? 'Killed by Demon — awaken publicly'
            : '恶魔杀死报丧女妖（公开觉醒）',
          hint: isEn
            ? 'Logs public awakening: 2 nominations and 2 votes per day'
            : '死后触发：全场得知报丧女妖觉醒（每天可两次提名且每次投两票）',
          icon: 'learn',
          badge: isEn ? 'On Death' : '死后触发',
          timingOverride: ['on-death'],
          worksWhileDeadOverride: true,
          action: {
            kind: 'instant-snippet',
            buildSnippet: (actorToken) =>
              isEn
                ? `${actorToken} was killed by the Demon and awakened (2 nominations and 2 votes per day)`
                : `${actorToken}被恶魔杀死，全场得知报丧女妖觉醒（每天可发起两次提名且每次投票算两票）`,
          },
        },
      ]
    },
  },

  // 8. 赏金猎人 (Bounty Hunter) — 修正死后无效 + 开局标记转邪恶镇民
  {
    id: 'bountyhunter',
    edition: 'exp',
    mechanics: { timing: ['every-night', 'setup'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'learn-players',
          label: isEn ? 'Learn 1 evil player' : '得知 1 名邪恶玩家',
          hint: isEn
            ? 'First night and whenever the previously learned evil player dies (alive only)'
            : '首夜及所指玩家死亡当晚得知另一名邪恶玩家（自身须存活）',
          icon: 'learn',
          badge: isEn ? 'Direct' : '直达',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          action: { kind: 'learn-players', expectedCount: 1 },
        },
        makeCuratedActionSuggestion({
          id: 'curated-bh-evil-townsfolk',
          label: isEn
            ? 'Setup: mark Evil Townsfolk'
            : '开局标记转邪恶镇民',
          hint: isEn
            ? 'Updates the selected Townsfolk’s alignment to Evil on the live timeline'
            : '选择开局因赏金猎人转为邪恶阵营的镇民（自动更新圆桌阵营）',
          badge: isEn ? 'Setup' : '开局标记',
          icon: 'role-change',
          timingOverride: ['setup'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'Due to {actor}, Townsfolk {target:Turned Townsfolk} is now Evil'
            : '受{actor}能力影响，{target:转邪恶镇民}现在是邪恶阵营',
          steps: [
            {
              kind: 'template',
              id: 'bh-evil-target',
              title: isEn ? 'Turned Townsfolk' : '转邪恶镇民',
              template: isEn
                ? 'Due to {actor}, Townsfolk {target:Turned Townsfolk} is now Evil'
                : '受{actor}能力影响，{target:转邪恶镇民}现在是邪恶阵营',
            },
          ],
        }),
      ]
    },
  },

  // 9. 食人族 (Cannibal) — 修正死后无效 + 处决邪恶中毒
  {
    id: 'cannibal',
    edition: 'exp',
    mechanics: { timing: ['passive'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'gain-ability',
          label: isEn
            ? 'Gain ability of executed player'
            : '获得上个处决玩家的能力',
          hint: isEn
            ? 'Pick the recently executed player’s role to mount their quick actions'
            : '点选上个死于处决的玩家角色，自动联动其快捷操作',
          icon: 'gain-ability',
          badge: isEn ? 'Direct' : '直达',
          timingOverride: ['passive'],
          worksWhileDeadOverride: false,
          action: { kind: 'gain-ability' },
        },
        makeCuratedActionSuggestion({
          id: 'curated-cannibal-poisoned',
          label: isEn
            ? 'Executed player was Evil (poisoned)'
            : '处决邪恶玩家（食人族中毒）',
          hint: isEn
            ? 'Marks the Cannibal poisoned until a Good player dies by execution'
            : '一键记录因处决邪恶玩家而中毒（同步记自身中毒）',
          badge: isEn ? '1-Click' : '同步中毒',
          icon: 'poison-drunk',
          isStatic: true,
          timingOverride: ['passive'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'The recently executed player was Evil; {actor} became poisoned'
            : '上个死于处决的玩家为邪恶阵营，{actor}中毒了',
          statusEffect: { target: 'actor', kind: 'poisoned' },
        }),
      ]
    },
  },

  // 10. 唱诗男孩 (Choirboy) — 修正死后无效 + 仅次夜起
  {
    id: 'choirboy',
    edition: 'exp',
    mechanics: { timing: ['other-nights'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'learn-players',
          label: isEn ? 'Learn 1 Demon player' : '得知 1 名恶魔玩家',
          hint: isEn
            ? 'Triggers if the Demon kills the King while Choirboy is alive'
            : '恶魔杀死国王且唱诗男孩存活时，当晚得知哪名玩家是恶魔',
          icon: 'learn',
          badge: isEn ? 'Direct' : '直达',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          action: { kind: 'learn-players', expectedCount: 1 },
        },
      ]
    },
  },

  // 11. 异教领袖 (Cult Leader)
  {
    id: 'cultleader',
    edition: 'exp',
    mechanics: { timing: ['every-night', 'day'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (ctx, locale) => {
      const isEn = locale === 'en'
      const isEvil = ctx.actorAlignment === 'evil'
      const failedBranch = {
        id: 'failed',
        label: isEn ? 'Not all Good agreed' : '未获全部善良玩家同意',
        template: isEn
          ? '{actor} proposed a cult, but not all Good players agreed'
          : '{actor}提议组建教派，未获全部善良玩家同意',
      }
      const goodWinsBranch = {
        id: 'good-wins',
        label: isEn
          ? 'Cult succeeded (Good wins)'
          : '教派成功（善良阵营获胜）',
        template: isEn
          ? "{actor}'s cult was accepted by all Good players; Good team wins"
          : '{actor}提议组建教派获全部善良玩家同意，善良阵营获胜',
      }
      const evilWinsBranch = {
        id: 'evil-wins',
        label: isEn
          ? 'Cult succeeded (Evil wins)'
          : '教派成功（邪恶阵营获胜）',
        template: isEn
          ? "{actor}'s cult was accepted by all Good players; Evil team wins"
          : '{actor}提议组建教派获全部善良玩家同意，邪恶阵营获胜',
      }
      const cultBranches = isEvil
        ? [failedBranch, evilWinsBranch, goodWinsBranch]
        : [failedBranch, goodWinsBranch, evilWinsBranch]
      return [
        makeCuratedActionSuggestion({
          id: 'curated-cultleader-shift',
          label: isEn
            ? 'Nightly alignment shift (neighbor)'
            : '每晚转变为邻座存活玩家阵营',
          hint: isEn
            ? 'Updates the Cult Leader’s alignment on the live timeline'
            : '选择今晚转变为善良或邪恶阵营（自动更新圆桌阵营）',
          badge: isEn ? 'Alignment' : '阵营转变',
          icon: 'role-change',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          template: isEn ? '{actor} is now Good' : '{actor}现在是善良阵营',
          steps: [
            {
              kind: 'branch',
              id: 'cl-shift',
              title: isEn ? 'New alignment' : '今晚阵营',
              prompt: isEn
                ? 'Select the Cult Leader’s alignment tonight'
                : '选择异教领袖今晚的阵营结果',
              branches: [
                {
                  id: 'to-good',
                  label: isEn ? 'Turn Good' : '转为善良阵营',
                  template: isEn ? '{actor} is now Good' : '{actor}现在是善良阵营',
                },
                {
                  id: 'to-evil',
                  label: isEn ? 'Turn Evil' : '转为邪恶阵营',
                  template: isEn ? '{actor} is now Evil' : '{actor}现在是邪恶阵营',
                },
                {
                  id: 'unchanged',
                  label: isEn ? 'Unchanged' : '阵营未变化',
                  template: isEn
                    ? "{actor}'s alignment did not change"
                    : '{actor}阵营未变化',
                },
              ],
            },
          ],
        }),
        makeCuratedActionSuggestion({
          id: 'curated-cultleader-cult',
          label: isEn
            ? 'Propose cult (team wins if all Good join)'
            : '白天提议组建教派（全善良同意则己方获胜）',
          hint: isEn
            ? 'Prioritizes the matching team victory based on current alignment'
            : '按异教领袖当前阵营自动置顶对应胜方并联动胜负识别',
          badge: isEn ? 'Win Condition' : '阵营结局',
          icon: 'choose',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: failedBranch.template,
          steps: [
            {
              kind: 'branch',
              id: 'cl-cult-outcome',
              title: isEn ? 'Cult proposal' : '教派结果',
              prompt: isEn
                ? 'Choose the result of the cult proposal'
                : '选择本次教派提议结果',
              branches: cultBranches,
            },
          ],
        }),
      ]
    },
  },

  // 12. 工程师 (Engineer) — 分支变更恶魔或 1–3 名爪牙
  {
    id: 'engineer',
    edition: 'exp',
    mechanics: { timing: ['every-night'], oncePerGame: true, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-engineer-transform',
          label: isEn
            ? 'Change Demon or all Minions'
            : '变更恶魔或所有爪牙角色',
          hint: isEn
            ? 'Once per game: updates chosen Demon or 1–3 Minions on the live timeline'
            : '每局限一次：选择变更恶魔或 1–3 名爪牙（自动同步圆桌角色）',
          badge: isEn ? 'Once / Transform' : '限次变角',
          icon: 'role-change',
          oncePerGame: true,
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} used Engineer ability: {target1:Demon player} is now {role1:New Demon role}'
            : '{actor}发动能力，{target1:恶魔玩家}现在是{role1:新恶魔角色}',
          steps: [
            {
              kind: 'branch',
              id: 'engineer-mode',
              title: isEn ? 'Target group' : '变更目标',
              prompt: isEn
                ? 'Choose whether to change the Demon or Minions'
                : '选择要变更的恶魔或爪牙数量',
              branches: [
                {
                  id: 'change-demon',
                  label: isEn ? 'Change Demon' : '变更恶魔',
                  template: isEn
                    ? '{actor} used Engineer ability: {target1:Demon player} is now {role1:New Demon role}'
                    : '{actor}发动能力，{target1:恶魔玩家}现在是{role1:新恶魔角色}',
                },
                {
                  id: 'change-1-minion',
                  label: isEn ? 'Change 1 Minion' : '变更 1 名爪牙',
                  template: isEn
                    ? '{actor} used Engineer ability: {target1:Minion 1} is now {role1:New Minion 1}'
                    : '{actor}发动能力，{target1:爪牙1}现在是{role1:新爪牙角色1}',
                },
                {
                  id: 'change-2-minions',
                  label: isEn ? 'Change 2 Minions' : '变更 2 名爪牙',
                  template: isEn
                    ? '{actor} used Engineer ability: {target1:Minion 1} is now {role1:New Minion 1}, {target2:Minion 2} is now {role2:New Minion 2}'
                    : '{actor}发动能力，{target1:爪牙1}现在是{role1:新爪牙角色1}，{target2:爪牙2}现在是{role2:新爪牙角色2}',
                },
                {
                  id: 'change-3-minions',
                  label: isEn ? 'Change 3 Minions' : '变更 3 名爪牙',
                  template: isEn
                    ? '{actor} used Engineer ability: {target1:Minion 1} is now {role1:New Minion 1}, {target2:Minion 2} is now {role2:New Minion 2}, {target3:Minion 3} is now {role3:New Minion 3}'
                    : '{actor}发动能力，{target1:爪牙1}现在是{role1:新爪牙角色1}，{target2:爪牙2}现在是{role2:新爪牙角色2}，{target3:爪牙3}现在是{role3:新爪牙角色3}',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 13. 农夫 (Farmer) — 死后触发传位
  {
    id: 'farmer',
    edition: 'exp',
    mechanics: { timing: ['on-death'], oncePerGame: false, worksWhileDead: true },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-farmer-pass',
          label: isEn
            ? 'Died at night — pass Farmer'
            : '夜晚死亡（传位给 1 名存活善良玩家）',
          hint: isEn
            ? 'Updates the chosen living Good player to @Farmer on the live timeline'
            : '选择变为农夫的存活善良玩家，自动同步圆桌角色',
          badge: isEn ? 'On Death' : '死后传位',
          icon: 'role-change',
          timingOverride: ['on-death'],
          worksWhileDeadOverride: true,
          template: isEn
            ? '{actor} died at night; {target:New Farmer} is now @Farmer'
            : '{actor}在夜晚死亡，{target:变为农夫的玩家}现在是@农夫',
          steps: [
            {
              kind: 'template',
              id: 'farmer-heir',
              title: isEn ? 'New Farmer' : '变为农夫的玩家',
              template: isEn
                ? '{actor} died at night; {target:New Farmer} is now @Farmer'
                : '{actor}在夜晚死亡，{target:变为农夫的玩家}现在是@农夫',
            },
          ],
        }),
      ]
    },
  },

  // 14. 渔夫 (Fisherman) — 仅保留 1 条记录说书人建议（与博学者口径一致）
  {
    id: 'fisherman',
    edition: 'exp',
    mechanics: { timing: ['day'], oncePerGame: true, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-fisherman-advice',
          label: isEn
            ? 'Visit Storyteller & record advice'
            : '拜访说书人并记录建议',
          hint: isEn
            ? 'Once per game: record the advice received from the Storyteller'
            : '每局限一次：填写说书人给出的获胜建议',
          badge: isEn ? 'Once / Day' : '限次建议',
          icon: 'learn',
          oncePerGame: true,
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} visited the Storyteller and received advice: "{text:Storyteller advice}"'
            : '{actor}拜访说书人并获得建议：「{text:说书人建议}」',
          steps: [
            {
              kind: 'template',
              id: 'fisherman-advice-text',
              title: isEn ? 'Storyteller advice' : '说书人建议',
              template: isEn
                ? '{actor} visited the Storyteller and received advice: "{text:Storyteller advice}"'
                : '{actor}拜访说书人并获得建议：「{text:说书人建议}」',
            },
          ],
        }),
      ]
    },
  },

  // 15. 将军 (General)
  {
    id: 'general',
    edition: 'exp',
    mechanics: { timing: ['every-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'instant-advantage-good',
          label: isEn ? 'Learn: Good is winning' : '得知：善良阵营占优',
          hint: isEn
            ? 'Logs "learned: Good team is winning"'
            : '直接记为「得知了：善良阵营当前占优」',
          icon: 'learn',
          badge: isEn ? '1-Click' : '一键写入',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'instant-snippet',
            buildSnippet: (actorToken) =>
              isEn
                ? `${actorToken} learned: Good team is winning`
                : `${actorToken}得知了：善良阵营当前占优`,
          },
        },
        {
          id: 'instant-advantage-evil',
          label: isEn ? 'Learn: Evil is winning' : '得知：邪恶阵营占优',
          hint: isEn
            ? 'Logs "learned: Evil team is winning"'
            : '直接记为「得知了：邪恶阵营当前占优」',
          icon: 'learn',
          badge: isEn ? '1-Click' : '一键写入',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'instant-snippet',
            buildSnippet: (actorToken) =>
              isEn
                ? `${actorToken} learned: Evil team is winning`
                : `${actorToken}得知了：邪恶阵营当前占优`,
          },
        },
        {
          id: 'instant-advantage-even',
          label: isEn ? 'Learn: Neither is winning' : '得知：双方均势',
          hint: isEn
            ? 'Logs "learned: neither team is winning"'
            : '直接记为「得知了：双方当前均势」',
          icon: 'learn',
          badge: isEn ? '1-Click' : '一键写入',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'instant-snippet',
            buildSnippet: (actorToken) =>
              isEn
                ? `${actorToken} learned: neither team is winning`
                : `${actorToken}得知了：双方当前均势`,
          },
        },
      ]
    },
  },

  // 16. 女祭司 (High Priestess)
  {
    id: 'highpriestess',
    edition: 'exp',
    mechanics: { timing: ['every-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'learn-players',
          label: isEn
            ? 'Learn 1 player to talk to'
            : '得知 1 名推荐交流玩家',
          hint: isEn
            ? 'Record the player the Storyteller thinks you should talk to most'
            : '记录说书人认为最应该与其交流的 1 名玩家',
          icon: 'learn',
          badge: isEn ? 'Direct' : '直达',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          action: { kind: 'learn-players', expectedCount: 1 },
        },
      ]
    },
  },

  // 17. 巡山人 (Huntsman)
  {
    id: 'huntsman',
    edition: 'exp',
    mechanics: { timing: ['every-night'], oncePerGame: true, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-conditional-transform',
          label: isEn
            ? 'Choose 1 player (transform if Damsel)'
            : '选择 1 名玩家（是落难少女时变更角色）',
          hint: isEn
            ? 'Live check: if the chosen player is the Damsel, prompts to transform into a not-in-play Townsfolk'
            : '实时判定目标是否为落难少女，命中时提示变为不在场的镇民角色',
          icon: 'role-change',
          badge: isEn ? 'Conditional' : '条件生效',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-players',
            expectedCount: 1,
            followUp: {
              kind: 'custom-effect',
              condition: {
                kind: 'target-specific-role',
                roleName: '落难少女',
                roleId: 'damsel',
                label: isEn ? 'target is Damsel' : '所选玩家是落难少女',
              },
              checkboxLabel: isEn
                ? 'Trigger effect: target becomes a not-in-play Townsfolk'
                : '触发效果：目标变为不在场的镇民角色（可继续补记具体角色）',
              effectIcon: 'role-change',
              effectTemplate: { kind: 'target-not-in-play-townsfolk' },
              effectLocale: locale,
            },
          },
        },
        makeCuratedActionSuggestion({
          id: 'curated-huntsman-transform-role',
          label: isEn
            ? 'Transform Damsel into specific Townsfolk'
            : '选中落难少女并变更为指定不在场镇民',
          hint: isEn
            ? 'Updates the Damsel’s character to the chosen Townsfolk on the live timeline'
            : '选中落难少女与新镇民角色，自动同步更新目标角色',
          badge: isEn ? 'Once / Transform' : '指定变角',
          icon: 'role-change',
          oncePerGame: true,
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} chose the Damsel {target:Damsel}; {target} is now {role:Not-in-play Townsfolk}'
            : '{actor}选中了落难少女{target:落难少女}，{target}现在是{role:不在场镇民}',
          steps: [
            {
              kind: 'template',
              id: 'huntsman-damsel-role',
              title: isEn ? 'Damsel & new role' : '落难少女与新角色',
              template: isEn
                ? '{actor} chose the Damsel {target:Damsel}; {target} is now {role:Not-in-play Townsfolk}'
                : '{actor}选中了落难少女{target:落难少女}，{target}现在是{role:不在场镇民}',
            },
          ],
        }),
      ]
    },
  },

  // 18. 国王 (King)
  {
    id: 'king',
    edition: 'exp',
    mechanics: { timing: ['first-night', 'every-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'learn-roles',
          label: isEn
            ? 'Learn an alive in-play role'
            : '得知一个在场存活角色',
          hint: isEn
            ? 'Triggers each night when dead players >= living players'
            : '死亡人数大于或等于存活人数时得知 1 个在场存活角色',
          icon: 'learn',
          badge: isEn ? 'Direct' : '直达',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'learn-roles',
            defaultNote: isEn ? 'alive in play' : '在场存活',
          },
        },
        makeCuratedActionSuggestion({
          id: 'curated-king-inform-demon',
          label: isEn
            ? 'First night: inform Demon who King is'
            : '首夜告知恶魔国王身份',
          hint: isEn
            ? 'Pick the Demon who learns this player is the King'
            : '选择首夜得知国王身份的恶魔玩家',
          badge: isEn ? 'First Night' : '首夜告知',
          icon: 'learn',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{target:Demon} learned {actor} is the @King'
            : '{target:恶魔}得知了{actor}是@国王',
          steps: [
            {
              kind: 'template',
              id: 'king-demon',
              title: isEn ? 'Demon' : '恶魔',
              template: isEn
                ? '{target:Demon} learned {actor} is the @King'
                : '{target:恶魔}得知了{actor}是@国王',
            },
          ],
        }),
      ]
    },
  },

  // 19. 骑士 (Knight)
  {
    id: 'knight',
    edition: 'exp',
    mechanics: { timing: ['first-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'learn-players',
          label: isEn ? 'Learn 2 non-Demon players' : '得知 2 名非恶魔玩家',
          hint: isEn
            ? 'On Night 1, record the 2 players who are not the Demon'
            : '首夜记录得知的 2 名非恶魔玩家',
          icon: 'learn',
          badge: isEn ? 'Direct' : '直达',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          action: { kind: 'learn-players', expectedCount: 2 },
        },
      ]
    },
  },

  // 20. 半兽人 (Lycanthrope) — 吸收用户 20 号纠偏：标记名为【失足】
  {
    id: 'lycanthrope',
    edition: 'exp',
    mechanics: { timing: ['other-nights', 'setup'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-then-death',
          label: isEn
            ? 'Choose 1 player (kill if Good)'
            : '选择 1 名玩家（是善良阵营时死亡）',
          hint: isEn
            ? 'If target is Good, kills them and prevents the Demon’s kill tonight'
            : '选中善良玩家时同步记死亡且当晚恶魔不会造成死亡',
          icon: 'death-revive',
          badge: isEn ? 'Conditional' : '条件生效',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-players',
            expectedCount: 1,
            followUp: {
              kind: 'target-died',
              condition: {
                kind: 'target-alignment',
                alignment: 'good',
                label: isEn ? 'target is Good' : '所选玩家是善良阵营',
              },
            },
          },
        },
        makeCuratedActionSuggestion({
          id: 'curated-lycanthrope-faux-paw',
          label: isEn
            ? 'Setup: mark Faux Paw (registers as Evil)'
            : '开局标记失足（被当作邪恶的善良玩家）',
          hint: isEn
            ? 'Pick the Good player permanently registering as Evil to the Lycanthrope'
            : '开局选择始终被当作邪恶阵营判定的善良玩家（失足）',
          badge: isEn ? 'Setup' : '开局标记',
          icon: 'choose',
          timingOverride: ['setup'],
          worksWhileDeadOverride: false,
          template: isEn
            ? "{target:Faux Paw player} is marked as {actor}'s Faux Paw (registers as Evil)"
            : '{target:失足玩家}被标记为{actor}的「失足」（始终被当作邪恶阵营判定）',
          steps: [
            {
              kind: 'template',
              id: 'lyc-faux-paw-target',
              title: isEn ? 'Faux Paw player' : '失足玩家',
              template: isEn
                ? "{target:Faux Paw player} is marked as {actor}'s Faux Paw (registers as Evil)"
                : '{target:失足玩家}被标记为{actor}的「失足」（始终被当作邪恶阵营判定）',
            },
          ],
        }),
      ]
    },
  },

  // 21. 魔术师 (Magician)
  {
    id: 'magician',
    edition: 'exp',
    mechanics: { timing: ['first-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'curated-magician-info',
          label: isEn
            ? 'Magician mixed into evil info'
            : '首夜魔术师混入邪恶互认',
          hint: isEn
            ? 'Demon thinks Magician is a Minion; Minions think Magician is the Demon'
            : '一键记录首夜恶魔将其当作爪牙、爪牙将其当作恶魔',
          icon: 'learn',
          badge: isEn ? '1-Click' : '一键写入',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'instant-snippet',
            buildSnippet: (actorToken) =>
              isEn
                ? `${actorToken} is in play; the Demon thinks they are a Minion and Minions think they are the Demon`
                : `${actorToken}在场，首夜恶魔将其当作爪牙，爪牙将其当作恶魔`,
          },
        },
      ]
    },
  },

  // 22. 守夜人 (Nightwatchman)
  {
    id: 'nightwatchman',
    edition: 'exp',
    mechanics: { timing: ['every-night'], oncePerGame: true, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-nightwatchman-reveal',
          label: isEn
            ? 'Choose 1 player (reveal Nightwatchman)'
            : '选择 1 名玩家使其得知守夜人身份',
          hint: isEn
            ? 'Once per game: pick a target and record whether the reveal succeeded'
            : '每局限一次：选择目标后分支记录生效或因醉酒/中毒未生效',
          badge: isEn ? 'Once / 2-Step' : '限次二步',
          icon: 'learn',
          oncePerGame: true,
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} chose {target:Target player}'
            : '{actor}选择了{target:目标玩家}',
          steps: [
            {
              kind: 'template',
              id: 'nw-target',
              title: isEn ? 'Target player' : '目标玩家',
              template: isEn
                ? '{actor} chose {target:Target player}'
                : '{actor}选择了{target:目标玩家}',
            },
            {
              kind: 'branch',
              id: 'nw-result',
              title: isEn ? 'Reveal result' : '是否生效',
              prompt: isEn
                ? 'Choose whether the target learned the Nightwatchman'
                : '选择目标是否得知守夜人身份',
              branches: [
                {
                  id: 'revealed',
                  label: isEn ? 'Succeeded (learned)' : '生效（得知守夜人）',
                  template: isEn
                    ? '{target} learned {actor} is the @Nightwatchman'
                    : '{target}得知了{actor}是@守夜人',
                },
                {
                  id: 'failed',
                  label: isEn
                    ? 'Failed (drunk / poisoned)'
                    : '未生效（醉酒 / 中毒）',
                  template: isEn
                    ? 'but {target} did not learn the Nightwatchman'
                    : '但{target}未得知守夜人身份',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 23. 贵族 (Noble)
  {
    id: 'noble',
    edition: 'exp',
    mechanics: { timing: ['first-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'learn-players',
          label: isEn
            ? 'Learn 3 players (1 is Evil)'
            : '得知 3 名玩家（含 1 名邪恶）',
          hint: isEn
            ? 'On Night 1, record 3 players of whom exactly 1 is Evil'
            : '首夜记录得知的 3 名玩家（有且只有 1 名邪恶）',
          icon: 'learn',
          badge: isEn ? 'Direct' : '直达',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          action: { kind: 'learn-players', expectedCount: 3 },
        },
      ]
    },
  },

  // 24. 小精灵 (Pixie) — 修正死后无效 + 吸收用户 24 号纠偏：新增开局标记【榜样】
  {
    id: 'pixie',
    edition: 'exp',
    mechanics: { timing: ['first-night', 'passive', 'setup'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'learn-roles',
          label: isEn ? 'Learn an in-play Townsfolk' : '得知在场镇民角色',
          hint: isEn
            ? 'On Night 1, record the in-play Townsfolk role learned'
            : '首夜记录小精灵得知的在场镇民角色',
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
          id: 'gain-ability',
          label: isEn ? 'Gain ability' : '获得能力',
          hint: isEn
            ? 'Gains the Townsfolk’s ability when they die while Pixie was mad (alive only)'
            : '榜样死亡且小精灵保持疯狂时获得其能力（自身须存活）',
          icon: 'gain-ability',
          badge: isEn ? 'Direct' : '直达',
          timingOverride: ['passive'],
          worksWhileDeadOverride: false,
          action: { kind: 'gain-ability' },
        },
        {
          id: 'mad',
          label: isEn ? 'Log madness' : '记录疯狂',
          hint: isEn
            ? 'Log madness status or what the player is mad about'
            : '快速记录疯狂状态或疯狂内容',
          icon: 'mad',
          badge: isEn ? 'Direct' : '直达',
          timingOverride: ['passive'],
          worksWhileDeadOverride: false,
          action: { kind: 'mad' },
        },
        makeCuratedActionSuggestion({
          id: 'curated-pixie-role-model',
          label: isEn
            ? 'Setup: mark Role Model (Townsfolk)'
            : '开局标记榜样（目标镇民玩家）',
          hint: isEn
            ? 'Pick the in-play Townsfolk player serving as the Pixie’s role model'
            : '开局选择对应的在场镇民玩家作为小精灵的「榜样」',
          badge: isEn ? 'Setup' : '开局标记',
          icon: 'choose',
          timingOverride: ['setup'],
          worksWhileDeadOverride: false,
          template: isEn
            ? "{target:Role Model player} is marked as {actor}'s Pixie target (Pixie gains their ability if they die while mad)"
            : '{target:榜样玩家}被标记为{actor}的「榜样」（该镇民死亡时小精灵可继承其能力）',
          steps: [
            {
              kind: 'template',
              id: 'pixie-role-model-target',
              title: isEn ? 'Role Model' : '榜样玩家',
              template: isEn
                ? "{target:Role Model player} is marked as {actor}'s Pixie target (Pixie gains their ability if they die while mad)"
                : '{target:榜样玩家}被标记为{actor}的「榜样」（该镇民死亡时小精灵可继承其能力）',
            },
          ],
        }),
      ]
    },
  },

  // 25. 罂粟种植者 (Poppy Grower)
  {
    id: 'poppygrower',
    edition: 'exp',
    mechanics: { timing: ['first-night', 'on-death'], oncePerGame: false, worksWhileDead: true },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'curated-pg-block',
          label: isEn
            ? 'Evil team does not know each other'
            : '首夜邪恶阵营互相不认识',
          hint: isEn
            ? 'Logs Minions and Demon skipped mutual recognition on Night 1'
            : '首夜一键记录恶魔与爪牙互相不认识',
          icon: 'choose',
          badge: isEn ? '1-Click' : '一键写入',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'instant-snippet',
            buildSnippet: (actorToken) =>
              isEn
                ? `${actorToken} is in play; Minions and the Demon do not know each other`
                : `${actorToken}在场，首夜恶魔与爪牙互相不认识`,
          },
        },
        {
          id: 'curated-pg-death-reveal',
          label: isEn
            ? 'Died — evil learns each other tonight'
            : '死亡触发，当晚邪恶互认',
          hint: isEn
            ? 'Logs Minions and Demon learning each other the night Poppy Grower dies'
            : '死后触发：一键记录当晚恶魔与爪牙互相认识',
          icon: 'learn',
          badge: isEn ? 'On Death' : '死后触发',
          timingOverride: ['on-death'],
          worksWhileDeadOverride: true,
          action: {
            kind: 'instant-snippet',
            buildSnippet: (actorToken) =>
              isEn
                ? `${actorToken} died; tonight Minions and the Demon learn each other`
                : `${actorToken}已死亡，当晚恶魔与爪牙互相认识`,
          },
        },
      ]
    },
  },

  // 26. 传教士 (Preacher)
  {
    id: 'preacher',
    edition: 'exp',
    mechanics: { timing: ['every-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-conditional-preacher',
          label: isEn
            ? 'Choose 1 player (triggers if Minion)'
            : '选择 1 名玩家（是爪牙时触发）',
          hint: isEn
            ? 'If target is a Minion, logs they learned you and lost their ability'
            : '选中爪牙时自动提示触发「得知被选中并失去能力」',
          icon: 'choose',
          badge: isEn ? 'Conditional' : '条件生效',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-players',
            expectedCount: 1,
            followUp: {
              kind: 'custom-effect',
              condition: {
                kind: 'target-faction',
                faction: 'minion',
                label: isEn ? 'target is a Minion' : '所选玩家是爪牙',
              },
              checkboxLabel: isEn
                ? 'Trigger effect: target learns they were chosen and lost their ability'
                : '触发效果：目标得知被选中并失去能力',
              effectIcon: 'learn',
              effectTemplate: { kind: 'preacher-lose-ability' },
              effectLocale: locale,
            },
          },
        },
      ]
    },
  },

  // 27. 公主 (Princess)
  {
    id: 'princess',
    edition: 'exp',
    mechanics: { timing: ['day'], oncePerGame: true, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-princess-exec',
          label: isEn
            ? '1st day nomination executed (no Demon kill)'
            : '首个白天提名并处决玩家（当晚恶魔无法杀人）',
          hint: isEn
            ? 'Once per game: marks the player executed via Princess nomination so Demon cannot kill tonight'
            : '首个白天记录由公主提名并导致处决的玩家（当晚恶魔不会造成死亡）',
          badge: isEn ? 'Once / Day' : '首日保护',
          icon: 'choose',
          oncePerGame: true,
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: isEn
            ? "{actor} nominated and caused {target:Executed player} to be executed on their 1st day; the Demon doesn't kill tonight"
            : '{actor}在首个白天提名并导致{target:被处决玩家}被处决，当晚恶魔不会造成死亡',
          steps: [
            {
              kind: 'template',
              id: 'princess-exec-target',
              title: isEn ? 'Executed player' : '被处决玩家',
              template: isEn
                ? "{actor} nominated and caused {target:Executed player} to be executed on their 1st day; the Demon doesn't kill tonight"
                : '{actor}在首个白天提名并导致{target:被处决玩家}被处决，当晚恶魔不会造成死亡',
            },
          ],
        }),
      ]
    },
  },

  // 28. 修行者 (Shugenja)
  {
    id: 'shugenja',
    edition: 'exp',
    mechanics: { timing: ['first-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'instant-direction-cw',
          label: isEn ? 'Learn: Clockwise' : '得知：顺时针方向',
          hint: isEn
            ? 'Logs nearest evil player is clockwise'
            : '直接记为「得知了：顺时针方向」',
          icon: 'learn',
          badge: isEn ? '1-Click' : '一键写入',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'instant-snippet',
            buildSnippet: (actorToken) =>
              isEn
                ? `${actorToken} learned: Clockwise`
                : `${actorToken}得知了：顺时针方向`,
          },
        },
        {
          id: 'instant-direction-ccw',
          label: isEn ? 'Learn: Counter-clockwise' : '得知：逆时针方向',
          hint: isEn
            ? 'Logs nearest evil player is counter-clockwise'
            : '直接记为「得知了：逆时针方向」',
          icon: 'learn',
          badge: isEn ? '1-Click' : '一键写入',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'instant-snippet',
            buildSnippet: (actorToken) =>
              isEn
                ? `${actorToken} learned: Counter-clockwise`
                : `${actorToken}得知了：逆时针方向`,
          },
        },
      ]
    },
  },

  // 29. 事务官 (Steward)
  {
    id: 'steward',
    edition: 'exp',
    mechanics: { timing: ['first-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'learn-players',
          label: isEn ? 'Learn 1 Good player' : '得知 1 名善良玩家',
          hint: isEn
            ? 'On Night 1, record the Good player learned'
            : '首夜记录得知的 1 名善良玩家',
          icon: 'learn',
          badge: isEn ? 'Direct' : '直达',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          action: { kind: 'learn-players', expectedCount: 1 },
        },
      ]
    },
  },

  // 30. 村夫 (Village Idiot)
  {
    id: 'villageidiot',
    edition: 'exp',
    mechanics: { timing: ['every-night', 'setup'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-then-learn-alignment',
          label: isEn
            ? 'Choose 1 player → learn alignment'
            : '选择 1 名玩家 → 得知其阵营',
          hint: isEn
            ? 'Pick 1 player and record whether they are Good or Evil'
            : '选择 1 名玩家后记录其阵营（善良 / 邪恶）',
          icon: 'learn',
          badge: isEn ? '2-Step Chain' : '二步串联',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-players',
            expectedCount: 1,
            followUp: { kind: 'learn-alignment' },
          },
        },
        makeCuratedActionSuggestion({
          id: 'curated-vi-setup-drunk',
          label: isEn
            ? 'Setup: mark as drunk Village Idiot'
            : '开局标记为醉酒村夫',
          hint: isEn
            ? 'Marks this Village Idiot drunk when multiple are in play'
            : '多名村夫在场时，一键标记本座位为开局醉酒村夫（同步记自身醉酒）',
          badge: isEn ? 'Setup' : '开局醉酒',
          icon: 'poison-drunk',
          isStatic: true,
          timingOverride: ['setup'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'With multiple Village Idiots in play, {actor} starts drunk'
            : '场上存在多名村夫，{actor}为开局醉酒的村夫',
          statusEffect: { target: 'actor', kind: 'drunk' },
        }),
      ]
    },
  },
]
