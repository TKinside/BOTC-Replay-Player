import {
  makeCuratedActionSuggestion,
  type CuratedRoleSpec,
} from './shared'

export const SECTS_AND_VIOLETS_CURATED_SPECS: readonly CuratedRoleSpec[] = [
  // 1. 钟表匠 (Clockmaker)
  {
    id: 'clockmaker',
    edition: 'snv',
    mechanics: { timing: ['first-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      const suggestedSuffix = isEn
        ? 'steps (Demon to Minion)'
        : '步（恶魔与爪牙距离）'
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
          worksWhileDeadOverride: false,
          action: { kind: 'learn-number', suggestedSuffix },
        },
      ]
    },
  },

  // 2. 筑梦师 (Dreamer)
  {
    id: 'dreamer',
    edition: 'snv',
    mechanics: { timing: ['every-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-then-learn-roles',
          label: isEn
            ? 'Choose 1 player → learn roles'
            : '选择 1 名玩家 → 得知角色',
          hint: isEn
            ? 'Pick 1 player, then pick 1 Good and 1 Evil role'
            : '选择除自己及旅行者外的 1 名玩家，随后选择 1 个善良角色和 1 个邪恶角色',
          icon: 'learn',
          badge: isEn ? '2-Step Chain' : '二步串联',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-players',
            expectedCount: 1,
            followUp: { kind: 'learn-roles' },
          },
        },
      ]
    },
  },

  // 3. 舞蛇人 (Snake Charmer)
  {
    id: 'snakecharmer',
    edition: 'snv',
    mechanics: { timing: ['every-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-conditional-swap',
          label: isEn
            ? 'Choose 1 player (swap if Demon)'
            : '选择 1 名玩家（是恶魔时交换）',
          hint: isEn
            ? 'If the chosen living player is the Demon, swap characters & alignments and poison them'
            : '选中恶魔时自动提示触发「双方交换角色和阵营，且目标中毒」',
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
                kind: 'target-faction',
                faction: 'demon',
                label: isEn ? 'target is the Demon' : '所选玩家是恶魔',
              },
              checkboxLabel: isEn
                ? 'Trigger effect: swap characters & alignments, target becomes poisoned'
                : '触发效果：双方交换角色和阵营，且目标中毒',
              effectIcon: 'role-change',
              extraIcons: ['poison-drunk'],
              effectTemplate: { kind: 'swap-roles', withPoison: true },
              effectLocale: locale,
            },
          },
        },
      ]
    },
  },

  // 4. 数学家 (Mathematician)
  {
    id: 'mathematician',
    edition: 'snv',
    mechanics: { timing: ['every-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      const suggestedSuffix = isEn
        ? 'malfunctioning players'
        : '名玩家能力运作异常'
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
          worksWhileDeadOverride: false,
          action: { kind: 'learn-number', suggestedSuffix },
        },
      ]
    },
  },

  // 5. 卖花女孩 (Flowergirl) — 仅次夜起
  {
    id: 'flowergirl',
    edition: 'snv',
    mechanics: { timing: ['other-nights'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'learn-yes-no',
          label: isEn ? 'Learn "Yes" or "No"' : '得知「是」或「否」',
          hint: isEn
            ? 'Record whether a Demon voted today (suggested note: "a Demon voted today")'
            : '记录今天白天是否有恶魔投过票（快捷说明「今天有恶魔投票」）',
          icon: 'learn',
          badge: isEn ? 'Direct' : '直达',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          action: { kind: 'learn-yes-no' },
        },
      ]
    },
  },

  // 6. 城镇公告员 (Town Crier) — 仅次夜起
  {
    id: 'towncrier',
    edition: 'snv',
    mechanics: { timing: ['other-nights'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'learn-yes-no',
          label: isEn ? 'Learn "Yes" or "No"' : '得知「是」或「否」',
          hint: isEn
            ? 'Record whether a Minion nominated today (suggested note: "a Minion nominated today")'
            : '记录今天白天是否有爪牙发起过提名（快捷说明「今天有爪牙提名」）',
          icon: 'learn',
          badge: isEn ? 'Direct' : '直达',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          action: { kind: 'learn-yes-no' },
        },
      ]
    },
  },

  // 7. 神谕者 (Oracle)
  {
    id: 'oracle',
    edition: 'snv',
    mechanics: { timing: ['other-nights'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      const suggestedSuffix = isEn ? 'dead evil players' : '名死亡邪恶玩家'
      return [
        {
          id: 'learn-number',
          label: isEn ? 'Learn number (0 / 1 / 2…)' : '得知数字（0 / 1 / 2…）',
          hint: isEn
            ? `Pick a number; defaults to "learned a number: X" (or tap "${suggestedSuffix}")`
            : `直接选数字，默认记为「得知了一个数字：X」（也可点选「${suggestedSuffix}」）`,
          icon: 'learn',
          badge: isEn ? 'Direct' : '直达',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          action: { kind: 'learn-number', suggestedSuffix },
        },
      ]
    },
  },

  // 8. 博学者 (Savant) — 非限次，仅保留拜访并记录两条信息（用户 8 号纠偏）
  {
    id: 'savant',
    edition: 'snv',
    mechanics: { timing: ['day'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-savant-visit-info',
          label: isEn
            ? 'Visit Storyteller & log 2 statements'
            : '拜访说书人并记录两条信息（一真一假）',
          hint: isEn
            ? 'Daily action (not once per game): record both true and false statements'
            : '每个白天均可使用（非限次），填写告知的一真一假两条信息',
          badge: isEn ? 'Day' : '白天得知',
          icon: 'learn',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} visited the Storyteller and learned two statements: (1) {text1:Statement 1}; (2) {text2:Statement 2}'
            : '{actor}拜访了说书人，得知两条信息：①{text1:信息1（真/假）}；②{text2:信息2（真/假）}',
          steps: [
            {
              kind: 'template',
              id: 'savant-two-statements',
              title: isEn ? 'Two statements' : '两条信息',
              template: isEn
                ? '{actor} visited the Storyteller and learned two statements: (1) {text1:Statement 1}; (2) {text2:Statement 2}'
                : '{actor}拜访了说书人，得知两条信息：①{text1:信息1（真/假）}；②{text2:信息2（真/假）}',
            },
          ],
        }),
      ]
    },
  },

  // 9. 女裁缝 (Seamstress)
  {
    id: 'seamstress',
    edition: 'snv',
    mechanics: { timing: ['every-night'], oncePerGame: true, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-then-yes-no',
          label: isEn
            ? 'Choose 2 players → learn "Yes/No"'
            : '选择 2 名玩家 → 得知「是/否」',
          hint: isEn
            ? 'Once per game: pick 2 other players and record whether they share alignment'
            : '每局限一次：选择除自己外的 2 名玩家并记录是否同阵营（快捷说明「阵营相同」）',
          icon: 'learn',
          badge: isEn ? '2-Step Chain' : '二步串联',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-players',
            expectedCount: 2,
            followUp: { kind: 'learn-yes-no' },
          },
        },
      ]
    },
  },

  // 10. 哲学家 (Philosopher)
  {
    id: 'philosopher',
    edition: 'snv',
    mechanics: { timing: ['every-night'], oncePerGame: true, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-role-gain-ability',
          label: isEn
            ? 'Choose role (gain ability, drunk if in play)'
            : '选择角色（获得能力，在场则醉酒）',
          hint: isEn
            ? 'Logs gaining the role’s ability; if in play, auto-appends Drunk to the holder'
            : '点选角色后自动记获得能力；若该角色当前在场，将自动追加对应玩家醉酒',
          icon: 'gain-ability',
          badge: isEn ? 'Conditional' : '条件生效',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-role',
            gainAbilityAfter: true,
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

  // 11. 艺术家 (Artist)
  {
    id: 'artist',
    edition: 'snv',
    mechanics: { timing: ['day'], oncePerGame: true, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-artist-ask',
          label: isEn
            ? 'Ask Yes/No question & record answer'
            : '私下询问是非问题并记录答案',
          hint: isEn
            ? 'Once per game: record the question and the Storyteller’s answer'
            : '每局限一次：记录提问内容与说书人回答',
          badge: isEn ? 'Once / Day' : '限次提问',
          icon: 'learn',
          oncePerGame: true,
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} privately asked the Storyteller: "{text:Yes/No question}", learned: {choice:Answer=Yes|No|I don\'t know}'
            : '{actor}私下询问说书人：「{text:是非问题}」，得知答案：{choice:答案=是|否|无法回答}',
          steps: [
            {
              kind: 'template',
              id: 'artist-qa',
              title: isEn ? 'Question & answer' : '提问与答案',
              template: isEn
                ? '{actor} privately asked the Storyteller: "{text:Yes/No question}", learned: {choice:Answer=Yes|No|I don\'t know}'
                : '{actor}私下询问说书人：「{text:是非问题}」，得知答案：{choice:答案=是|否|无法回答}',
            },
          ],
        }),
        {
          id: 'learn-yes-no',
          label: isEn ? 'Learn "Yes" or "No"' : '得知「是」或「否」',
          hint: isEn
            ? 'Quickly record only Yes or No'
            : '快速仅记录「是」或「否」结果',
          icon: 'learn',
          badge: isEn ? 'Direct' : '直达',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          action: { kind: 'learn-yes-no' },
        },
      ]
    },
  },

  // 12. 杂耍艺人 (Juggler) — 最多 5 组「玩家 + 对应角色」（用户 12 号纠偏）+ 次夜查数
  {
    id: 'juggler',
    edition: 'snv',
    mechanics: { timing: ['day', 'other-nights'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      const suggestedSuffix = isEn ? 'correct guesses' : '个猜测正确的角色'
      const buildGuessTemplate = (count: number): string => {
        const pairs: string[] = []
        for (let i = 1; i <= count; i += 1) {
          pairs.push(
            isEn
              ? `{target${i}:Player ${i}} as {role${i}:Role ${i}}`
              : `{target${i}:玩家${i}}是{role${i}:角色${i}}`,
          )
        }
        if (count === 1) {
          return isEn
            ? `{actor} publicly juggled: ${pairs[0]}`
            : `{actor}公开杂耍猜测：${pairs[0]}`
        }
        return isEn
          ? `{actor} publicly juggled:\n${pairs.join('\n')}`
          : `{actor}公开杂耍猜测：\n${pairs.join('\n')}`
      }
      return [
        makeCuratedActionSuggestion({
          id: 'curated-juggler-guesses',
          label: isEn
            ? 'First day public guesses (up to 5)'
            : '首个白天公开猜测角色（最多 5 次）',
          hint: isEn
            ? 'Pick 1–5 player-role guess pairs (once per game; does not demote night count)'
            : '选择 1–5 组「玩家 + 对应角色」（独立限次，不影响当晚查数）',
          badge: isEn ? 'Once / Multi-Pair' : '限次猜测',
          icon: 'choose',
          oncePerGame: true,
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: buildGuessTemplate(1),
          steps: [
            {
              kind: 'branch',
              id: 'juggler-guess-count',
              title: isEn ? 'Guess count' : '猜测组数',
              prompt: isEn
                ? 'Choose how many player-role guesses to make (up to 5)'
                : '选择要猜测的玩家与角色组数（最多 5 组）',
              branches: [1, 2, 3, 4, 5].map((n) => ({
                id: `count-${n}`,
                label: isEn
                  ? n === 1
                    ? '1 guess'
                    : `${n} guesses`
                  : `猜 ${n} 组`,
                template: buildGuessTemplate(n),
              })),
            },
          ],
        }),
        {
          id: 'learn-number',
          label: isEn ? 'Learn number (0 / 1 / 2…)' : '得知数字（0 / 1 / 2…）',
          hint: isEn
            ? `Pick the number of correct guesses (suggested unit: "${suggestedSuffix}")`
            : `直接选数字，默认记为「得知了一个数字：X」（也可点选「${suggestedSuffix}」）`,
          icon: 'learn',
          badge: isEn ? 'Direct' : '直达',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          action: { kind: 'learn-number', suggestedSuffix },
        },
      ]
    },
  },

  // 13. 贤者 (Sage)
  {
    id: 'sage',
    edition: 'snv',
    mechanics: { timing: ['on-death'], oncePerGame: false, worksWhileDead: true },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'learn-players',
          label: isEn
            ? 'Learn 2 players (1 is the Demon)'
            : '得知 2 名玩家（其中之一是恶魔）',
          hint: isEn
            ? 'Triggered when killed by the Demon at night'
            : '被恶魔杀死当晚得知 2 名玩家（其中之一是杀死你的恶魔）',
          icon: 'learn',
          badge: isEn ? 'Direct' : '直达',
          timingOverride: ['on-death'],
          worksWhileDeadOverride: true,
          action: { kind: 'learn-players', expectedCount: 2 },
        },
      ]
    },
  },

  // 14. 畸形秀演员 (Mutant)
  {
    id: 'mutant',
    edition: 'snv',
    mechanics: { timing: ['day', 'passive'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-mutant-executed',
          label: isEn
            ? 'Executed for Outsider madness'
            : '因疯狂证明自己是外来者被处决',
          hint: isEn
            ? 'Marks the Mutant executed & dead (links to Undertaker / Cannibal)'
            : '一键记录死于处决并同步记死亡（兼容送葬者/食人族联动）',
          badge: isEn ? '1-Click' : '疯狂处决',
          icon: 'death-revive',
          isStatic: true,
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} was executed and died (mad about being an Outsider)'
            : '{actor}死于处决（因疯狂证明自己是外来者）',
          statusEffect: { target: 'actor', kind: 'dead' },
        }),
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
      ]
    },
  },

  // 15. 心上人 (Sweetheart)
  {
    id: 'sweetheart',
    edition: 'snv',
    mechanics: { timing: ['on-death'], oncePerGame: false, worksWhileDead: true },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-sweetheart-drunk',
          label: isEn
            ? 'On death: 1 player becomes drunk'
            : '死亡触发（令 1 名玩家永久醉酒）',
          hint: isEn
            ? 'Pick the player who becomes drunk when the Sweetheart dies'
            : '选择心上人死亡后陷入醉酒的玩家，同步记醉酒',
          badge: isEn ? 'On Death' : '死后触发',
          icon: 'poison-drunk',
          timingOverride: ['on-death'],
          worksWhileDeadOverride: true,
          template: isEn
            ? '{actor} died; due to Sweetheart ability, {target:Drunk player} became drunk'
            : '{actor}死亡，因心上人能力，{target:醉酒玩家}醉酒了',
          steps: [
            {
              kind: 'template',
              id: 'sweetheart-target',
              title: isEn ? 'Drunk player' : '醉酒玩家',
              template: isEn
                ? '{actor} died; due to Sweetheart ability, {target:Drunk player} became drunk'
                : '{actor}死亡，因心上人能力，{target:醉酒玩家}醉酒了',
              statusEffect: { target: 'target', kind: 'drunk' },
            },
          ],
        }),
      ]
    },
  },

  // 16. 理发师 (Barber) — 仅 on-death，存活时折叠，死后进入主推荐并联动换角时间线
  {
    id: 'barber',
    edition: 'snv',
    mechanics: { timing: ['on-death'], oncePerGame: false, worksWhileDead: true },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-barber-swap',
          label: isEn
            ? 'On death: Demon character swap'
            : '理发师死亡，当晚恶魔换角结算',
          hint: isEn
            ? 'Swap 2 non-Demon players’ roles on the live timeline, or record no swap'
            : '选择交换的 2 名玩家与新角色（自动更新圆桌时间线），或记录不交换',
          badge: isEn ? 'On Death' : '死后触发',
          icon: 'role-change',
          timingOverride: ['on-death'],
          worksWhileDeadOverride: true,
          template: isEn
            ? '{actor} died; tonight the Demon swapped {target1:Swapped player 1} and {target2:Swapped player 2}: {target1} is now {role1:Player 1 new role}, {target2} is now {role2:Player 2 new role}'
            : '{actor}死亡，当晚恶魔交换了{target1:交换玩家1}和{target2:交换玩家2}的角色：{target1}现在是{role1:玩家1新角色}，{target2}现在是{role2:玩家2新角色}',
          steps: [
            {
              kind: 'branch',
              id: 'barber-outcome',
              title: isEn ? 'Swap decision' : '恶魔换角结果',
              prompt: isEn
                ? 'Choose whether the Demon swapped 2 players'
                : '选择恶魔当晚是否交换 2 名玩家的角色',
              branches: [
                {
                  id: 'swap',
                  label: isEn ? 'Demon swaps 2 players' : '恶魔交换 2 名玩家角色',
                  template: isEn
                    ? '{actor} died; tonight the Demon swapped {target1:Swapped player 1} and {target2:Swapped player 2}: {target1} is now {role1:Player 1 new role}, {target2} is now {role2:Player 2 new role}'
                    : '{actor}死亡，当晚恶魔交换了{target1:交换玩家1}和{target2:交换玩家2}的角色：{target1}现在是{role1:玩家1新角色}，{target2}现在是{role2:玩家2新角色}',
                },
                {
                  id: 'no-swap',
                  label: isEn ? 'Demon chooses not to swap' : '恶魔选择不交换',
                  template: isEn
                    ? '{actor} died; tonight the Demon chose not to swap any characters'
                    : '{actor}死亡，当晚恶魔选择不交换任何玩家的角色',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 17. 呆瓜 (Klutz) — 按当前阵营排序三分支，兼容胜负解析
  {
    id: 'klutz',
    edition: 'snv',
    mechanics: { timing: ['day', 'on-death'], oncePerGame: false, worksWhileDead: true },
    buildSuggestions: (ctx, locale) => {
      const isEn = locale === 'en'
      const isEvil = ctx.actorAlignment === 'evil'
      const safeBranch = {
        id: 'safe',
        label: isEn ? 'Target is Good (safe)' : '目标是善良阵营（安全过关）',
        template: isEn
          ? 'target is Good; game continues'
          : '目标为善良阵营，未触发落败',
      }
      const goodLosesBranch = {
        id: 'good-loses',
        label: isEn
          ? 'Target is Evil — Good team loses'
          : '目标是邪恶阵营，善良阵营落败',
        template: isEn
          ? 'target is Evil; Good team loses'
          : '目标为邪恶阵营，善良阵营落败',
      }
      const evilLosesBranch = {
        id: 'evil-loses',
        label: isEn
          ? 'Target is Evil — Evil team loses'
          : '目标是邪恶阵营，邪恶阵营落败',
        template: isEn
          ? 'target is Evil; Evil team loses'
          : '目标为邪恶阵营，邪恶阵营落败',
      }
      const branches = isEvil
        ? [safeBranch, evilLosesBranch, goodLosesBranch]
        : [safeBranch, goodLosesBranch, evilLosesBranch]
      return [
        makeCuratedActionSuggestion({
          id: 'curated-klutz-pick',
          label: isEn
            ? 'Public choice on death (team loses if Evil)'
            : '死后公开选择 1 名存活玩家（结算阵营落败）',
          hint: isEn
            ? 'Follows the Klutz’s current alignment so evil Klutz outcomes stay accurate'
            : '按呆瓜当前阵营自动置顶对应落败方，并联动胜负识别',
          badge: isEn ? 'Alignment' : '阵营结局',
          icon: 'choose',
          timingOverride: ['day', 'on-death'],
          worksWhileDeadOverride: true,
          template: isEn
            ? '{actor} publicly chose {target:Chosen player} on death'
            : '{actor}死后公开选择了{target:公开选择的玩家}',
          steps: [
            {
              kind: 'template',
              id: 'klutz-target',
              title: isEn ? 'Public choice' : '公开选择玩家',
              template: isEn
                ? '{actor} publicly chose {target:Chosen player} on death'
                : '{actor}死后公开选择了{target:公开选择的玩家}',
            },
            {
              kind: 'branch',
              id: 'klutz-outcome',
              title: isEn ? 'Outcome' : '阵营结算',
              prompt: isEn
                ? 'Choose the target’s alignment and losing team'
                : '选择目标阵营及落败方',
              branches,
            },
          ],
        }),
      ]
    },
  },

  // 18. 镜像双子 (Evil Twin) — 补全双向互知身份（用户 18 号纠偏）+ 善良双子被处决
  {
    id: 'eviltwin',
    edition: 'snv',
    mechanics: { timing: ['first-night', 'day'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-eviltwin-mutual-learn',
          label: isEn
            ? 'Mutual learn with Good Twin'
            : '与善良双子互知身份',
          hint: isEn
            ? 'Records both the Evil Twin learning the Good Twin’s role and the Good Twin learning the Evil Twin'
            : '同时记录镜像双子得知善良双子及其角色，以及善良双子得知镜像双子是镜像双子',
          badge: isEn ? 'First Night' : '首夜互知',
          icon: 'learn',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} and {target:Good Twin} learned each other: {actor} learned {target} is {role:Good Twin role}, and {target} learned {actor} is @Evil Twin'
            : '{actor}与{target:善良双子}互知身份：{actor}得知了{target}是{role:善良双子角色}，{target}得知了{actor}是@镜像双子',
          steps: [
            {
              kind: 'template',
              id: 'eviltwin-pair',
              title: isEn ? 'Good Twin & role' : '善良双子与角色',
              template: isEn
                ? '{actor} and {target:Good Twin} learned each other: {actor} learned {target} is {role:Good Twin role}, and {target} learned {actor} is @Evil Twin'
                : '{actor}与{target:善良双子}互知身份：{actor}得知了{target}是{role:善良双子角色}，{target}得知了{actor}是@镜像双子',
            },
          ],
        }),
        makeCuratedActionSuggestion({
          id: 'curated-eviltwin-good-executed',
          label: isEn
            ? 'Good Twin executed (Evil wins)'
            : '善良双子被处决（邪恶阵营获胜）',
          hint: isEn
            ? 'Marks the Good Twin executed and links Evil team victory (uncheck death if protected)'
            : '联动邪恶阵营获胜；若善良双子受保护免死可取消勾选死亡',
          badge: isEn ? 'Win Condition' : '阵营结局',
          icon: 'death-revive',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'Good Twin {target:Good Twin} was executed; due to {actor}, Evil team wins'
            : '善良双子{target:善良双子}被处决，因{actor}能力，邪恶阵营获胜',
          steps: [
            {
              kind: 'template',
              id: 'eviltwin-exec-target',
              title: isEn ? 'Good Twin' : '善良双子',
              template: isEn
                ? 'Good Twin {target:Good Twin} was executed; due to {actor}, Evil team wins'
                : '善良双子{target:善良双子}被处决，因{actor}能力，邪恶阵营获胜',
              statusEffect: { target: 'target', kind: 'dead' },
            },
          ],
        }),
      ]
    },
  },

  // 19. 女巫 (Witch) — 每晚施加诅咒 + 白天提名致死
  {
    id: 'witch',
    edition: 'snv',
    mechanics: { timing: ['every-night', 'day'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-curse',
          label: isEn
            ? 'Choose 1 player (curse)'
            : '选择 1 名玩家（施加诅咒）',
          hint: isEn
            ? 'If they nominate tomorrow, they die (disabled at 3 living players)'
            : '记录女巫夜晚施加诅咒的目标（明天白天发起提名时死亡）',
          icon: 'choose',
          badge: isEn ? 'Deferred' : '条件延后',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-players',
            expectedCount: 1,
            defaultNote: isEn ? 'cursed' : '施加诅咒',
          },
        },
        makeCuratedActionSuggestion({
          id: 'curated-witch-curse-kill',
          label: isEn
            ? 'Cursed player nominated (dies)'
            : '被诅咒玩家发起提名（触发死亡）',
          hint: isEn
            ? 'Marks the nominating cursed player dead immediately'
            : '选择因女巫诅咒在发起提名时立刻死亡的玩家',
          badge: isEn ? 'Day Kill' : '白天致死',
          icon: 'death-revive',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: isEn
            ? "{target:Cursed nominator} made a nomination and died immediately from {actor}'s curse"
            : '{target:被诅咒的提名者}发起提名，因{actor}的诅咒立刻死亡',
          steps: [
            {
              kind: 'template',
              id: 'witch-victim',
              title: isEn ? 'Cursed nominator' : '被诅咒的提名者',
              template: isEn
                ? "{target:Cursed nominator} made a nomination and died immediately from {actor}'s curse"
                : '{target:被诅咒的提名者}发起提名，因{actor}的诅咒立刻死亡',
              statusEffect: { target: 'target', kind: 'dead' },
            },
          ],
        }),
      ]
    },
  },

  // 20. 洗脑师 (Cerenovus) — 仅每晚洗脑 + 白天打破疯狂处决
  {
    id: 'cerenovus',
    edition: 'snv',
    mechanics: { timing: ['every-night', 'day'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-player-role-mad',
          label: isEn
            ? 'Choose player & role (sync madness)'
            : '选择玩家和角色（同步记疯狂）',
          hint: isEn
            ? 'Pick a player and the Good role they must be mad about tomorrow'
            : '选择目标玩家及其明天需要疯狂证明的善良角色',
          icon: 'mad',
          badge: isEn ? '2-Step Chain' : '二步串联',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-player-and-role',
            followUp: 'target-mad-about-role',
          },
        },
        makeCuratedActionSuggestion({
          id: 'curated-cerenovus-mad-execute',
          label: isEn
            ? 'Target executed for breaking madness'
            : '目标打破疯狂被处决',
          hint: isEn
            ? 'Marks the target executed & dead (links to Undertaker / Cannibal)'
            : '记录打破疯狂被处决的玩家并同步记死亡（联动处决查询）',
          badge: isEn ? 'Day Exec' : '疯狂处决',
          icon: 'death-revive',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: isEn
            ? "{target:Madness-breaking player} was executed and died (broke {actor}'s madness)"
            : '{target:打破疯狂的玩家}死于处决（因违反{actor}的疯狂要求）',
          steps: [
            {
              kind: 'template',
              id: 'cere-exec-target',
              title: isEn ? 'Executed player' : '打破疯狂的玩家',
              template: isEn
                ? "{target:Madness-breaking player} was executed and died (broke {actor}'s madness)"
                : '{target:打破疯狂的玩家}死于处决（因违反{actor}的疯狂要求）',
              statusEffect: { target: 'target', kind: 'dead' },
            },
          ],
        }),
      ]
    },
  },

  // 21. 麻脸巫婆 (Pit-Hag) — 变角 + 创造新恶魔后任意死亡
  {
    id: 'pithag',
    edition: 'snv',
    mechanics: { timing: ['other-nights'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-player-role-change',
          label: isEn
            ? 'Choose player & role (change if not in play)'
            : '选择玩家和角色（不在场时变更角色）',
          hint: isEn
            ? 'Auto-checks if chosen role is not in play and updates the target’s live role'
            : '自动判定所选角色是否不在场，不在场时同步更新目标角色',
          icon: 'role-change',
          badge: isEn ? 'Conditional' : '条件生效',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-player-and-role',
            followUp: 'target-role-change',
            condition: {
              kind: 'role-not-in-play',
              label: isEn ? 'not in play' : '所选角色不在场',
            },
          },
        },
        makeCuratedActionSuggestion({
          id: 'curated-pithag-arbitrary-deaths',
          label: isEn
            ? 'New Demon created — arbitrary deaths'
            : '创造新恶魔触发任意死亡（说书人决定）',
          hint: isEn
            ? 'Log either a quiet night or Storyteller-chosen deaths after creating a Demon'
            : '选择今晚平安夜，或多选由说书人决定当晚死亡的玩家',
          badge: isEn ? 'ST Deaths' : '任意死亡',
          icon: 'death-revive',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'Because {actor} created a new Demon, the Storyteller chose no deaths tonight'
            : '因{actor}创造新恶魔，说书人决定今晚为平安夜',
          steps: [
            {
              kind: 'branch',
              id: 'pithag-deaths',
              title: isEn ? 'Arbitrary deaths' : '任意死亡结算',
              prompt: isEn
                ? 'Choose Storyteller death decision tonight'
                : '选择说书人决定的当晚死亡结果',
              branches: [
                {
                  id: 'quiet-night',
                  label: isEn ? 'No deaths tonight' : '平安夜（无人死亡）',
                  template: isEn
                    ? 'Because {actor} created a new Demon, the Storyteller chose no deaths tonight'
                    : '因{actor}创造新恶魔，说书人决定今晚为平安夜',
                },
                {
                  id: 'custom-deaths',
                  label: isEn ? 'Choose killed players' : '指定当晚死亡玩家',
                  template: isEn
                    ? 'Because {actor} created a new Demon, the Storyteller chose {players:Killed players} to die tonight'
                    : '因{actor}创造新恶魔，说书人决定{players:死亡玩家}在当晚死亡',
                  statusEffect: { target: 'target', kind: 'dead' },
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 22. 方古 (Fang Gu) — 智能联动击杀/转化 + 开局 [+1外来者]
  {
    id: 'fanggu',
    edition: 'snv',
    mechanics: { timing: ['other-nights', 'setup'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-fanggu-kill',
          label: isEn
            ? 'Choose 1 player (Kill / Outsider Jump)'
            : '选择 1 名玩家（击杀 / 转化外来者）',
          hint: ctx.fangGuJumpUsed
            ? isEn
              ? 'Global Fang Gu jump already used — defaults to normal kill (overrideable)'
              : '本局全局方古转化已使用：后续选择外来者按正常击杀处理（可手动切换）'
            : isEn
              ? 'Auto-converts the 1st Outsider into an evil Fang Gu (original dies instead); normal kill for others'
              : '选外来者自动切换为转化邪恶方古且原方古死亡（全局限一次），其余玩家正常击杀',
          icon: 'death-revive',
          badge: isEn ? 'Smart 3-Mode' : '智能联动',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          exemptFromOnceDemotion: true,
          action: {
            kind: 'choose-players',
            expectedCount: 1,
            followUp: { kind: 'fanggu-kill' },
          },
        },
        {
          id: 'curated-fanggu-setup',
          label: isEn
            ? 'Fang Gu in play (+1 Outsider)'
            : '开局调整外来者数量（+1）',
          hint: isEn
            ? 'Logs setup modification (+1 Outsider)'
            : '开局一键记录方古增加 1 名外来者',
          icon: 'choose',
          badge: isEn ? 'Setup' : '开局标记',
          timingOverride: ['setup'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'instant-snippet',
            buildSnippet: (actorToken) =>
              isEn
                ? `${actorToken} is in play (+1 Outsider)`
                : `${actorToken}在场，本局增加 1 名外来者`,
          },
        },
      ]
    },
  },

  // 23. 诺-达鲺 (No Dashii) — 次夜起击杀 + 开局标记邻近 2 名镇民中毒
  {
    id: 'nodashii',
    edition: 'snv',
    mechanics: { timing: ['other-nights', 'setup'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-then-death',
          label: isEn
            ? 'Choose 1 player (auto-kill)'
            : '选择 1 名玩家（同步记死亡）',
          hint: isEn
            ? 'Optionally appends death for the selected target'
            : '次夜起选择 1 名玩家并同步记死亡',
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
          id: 'curated-nodashii-poison-neighbors',
          label: isEn
            ? 'Setup: poison 2 nearest Townsfolk'
            : '开局标记邻近 2 名镇民中毒',
          hint: isEn
            ? 'Pick the 2 nearest Townsfolk neighbors to poison at setup'
            : '开局选择与诺-达鲺邻近的 2 名镇民并同步记中毒',
          badge: isEn ? 'Setup' : '开局标记',
          icon: 'poison-drunk',
          timingOverride: ['setup'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'Due to {actor}, the 2 nearest Townsfolk neighbors {target1:Left Townsfolk} and {target2:Right Townsfolk} start poisoned'
            : '受{actor}能力影响，邻近的两名镇民{target1:左侧邻近镇民}和{target2:右侧邻近镇民}开局中毒',
          steps: [
            {
              kind: 'template',
              id: 'nodashii-neighbors',
              title: isEn ? 'Poisoned Townsfolk' : '邻近中毒镇民',
              template: isEn
                ? 'Due to {actor}, the 2 nearest Townsfolk neighbors {target1:Left Townsfolk} and {target2:Right Townsfolk} start poisoned'
                : '受{actor}能力影响，邻近的两名镇民{target1:左侧邻近镇民}和{target2:右侧邻近镇民}开局中毒',
              statusEffect: { target: 'target', kind: 'poisoned' },
            },
          ],
        }),
      ]
    },
  },

  // 24. 涡流 (Vortox) — 开局镇民错误情报 + 次夜起击杀 + 白天无人被处决邪恶获胜
  {
    id: 'vortox',
    edition: 'snv',
    mechanics: { timing: ['other-nights', 'day', 'setup'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'curated-vortox-false-info',
          label: isEn
            ? 'Setup: all Townsfolk abilities yield false info'
            : '所有镇民玩家的能力都会产生错误信息',
          hint: isEn
            ? 'Logs Vortox setup rule that all Townsfolk abilities yield false information'
            : '开局一键记录涡流在场，所有镇民玩家的能力都会产生错误信息',
          icon: 'poison-drunk',
          badge: isEn ? 'Setup' : '开局标记',
          timingOverride: ['setup'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'instant-snippet',
            buildSnippet: (actorToken) =>
              isEn
                ? `${actorToken} is in play: all Townsfolk abilities yield false information`
                : `${actorToken}在场，所有镇民玩家的能力都会产生错误信息`,
          },
        },
        {
          id: 'choose-then-death',
          label: isEn
            ? 'Choose 1 player (auto-kill)'
            : '选择 1 名玩家（同步记死亡）',
          hint: isEn
            ? 'Optionally appends death for the selected target'
            : '次夜起选择 1 名玩家并同步记死亡',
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
          id: 'curated-vortox-no-execution',
          label: isEn
            ? 'No execution today (Evil wins)'
            : '白天无人被处决（邪恶阵营获胜）',
          hint: isEn
            ? 'Logs Evil team victory when no one is executed during the day'
            : '一键记录因白天无人处决而触发邪恶阵营获胜',
          icon: 'choose',
          badge: isEn ? 'Win Condition' : '阵营结局',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'instant-snippet',
            buildSnippet: (actorToken) =>
              isEn
                ? `No one was executed today; due to ${actorToken}, Evil team wins`
                : `今天白天无人被处决，因${actorToken}能力，邪恶阵营获胜`,
          },
        },
      ]
    },
  },

  // 25. 亡骨魔 (Vigormortis) — 死后无效 + 杀爪牙保留能力并毒邻近镇民 + 开局 [-1外来者]
  {
    id: 'vigormortis',
    edition: 'snv',
    mechanics: { timing: ['other-nights', 'setup'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-then-death',
          label: isEn
            ? 'Choose 1 player (auto-kill)'
            : '选择 1 名玩家（同步记死亡）',
          hint: isEn
            ? 'Standard night kill (alive only)'
            : '常规击杀 1 名玩家并同步记死亡',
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
          id: 'curated-vigor-kill-minion',
          label: isEn
            ? 'Kill Minion (keeps ability + poison neighbor)'
            : '击杀爪牙（保留能力并令 1 名邻近镇民中毒）',
          hint: isEn
            ? 'Step 1: kill the Minion. Step 2: poison 1 neighboring Townsfolk (if any)'
            : '第一步记爪牙死亡但保留能力，第二步选 1 名邻近镇民记中毒',
          badge: isEn ? '2-Step Chain' : '二步串联',
          icon: 'poison-drunk',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} killed Minion {target1:Killed Minion}; {target1} died but keeps their ability'
            : '{actor}杀死了爪牙{target1:被杀爪牙}，{target1}死亡但保留自身能力',
          steps: [
            {
              kind: 'template',
              id: 'vigor-minion',
              title: isEn ? 'Killed Minion' : '被杀爪牙',
              template: isEn
                ? '{actor} killed Minion {target1:Killed Minion}; {target1} died but keeps their ability'
                : '{actor}杀死了爪牙{target1:被杀爪牙}，{target1}死亡但保留自身能力',
              statusEffect: { target: 'target', kind: 'dead' },
            },
            {
              kind: 'branch',
              id: 'vigor-poison-neighbor',
              title: isEn ? 'Neighboring Townsfolk' : '邻近镇民中毒',
              prompt: isEn
                ? 'Choose a neighboring Townsfolk to poison'
                : '选择 1 名与该爪牙邻近的镇民中毒',
              branches: [
                {
                  id: 'poison-neighbor',
                  label: isEn ? 'Poison 1 neighbor' : '令 1 名邻近镇民中毒',
                  template: isEn
                    ? 'neighboring Townsfolk {target2:Neighboring Townsfolk} became poisoned'
                    : '其邻近的镇民{target2:邻近镇民}中毒了',
                  statusEffect: { target: 'target', kind: 'poisoned' },
                },
                {
                  id: 'no-neighbor',
                  label: isEn ? 'No neighboring Townsfolk' : '无邻近镇民因此中毒',
                  template: isEn
                    ? 'no neighboring Townsfolk became poisoned'
                    : '无邻近镇民因此中毒',
                },
              ],
            },
          ],
        }),
        {
          id: 'curated-vigor-setup',
          label: isEn
            ? 'Vigormortis in play (-1 Outsider)'
            : '开局调整外来者数量（-1）',
          hint: isEn
            ? 'Logs setup modification (-1 Outsider)'
            : '开局一键记录亡骨魔减少 1 名外来者',
          icon: 'choose',
          badge: isEn ? 'Setup' : '开局标记',
          timingOverride: ['setup'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'instant-snippet',
            buildSnippet: (actorToken) =>
              isEn
                ? `${actorToken} is in play (-1 Outsider)`
                : `${actorToken}在场，本局减少 1 名外来者`,
          },
        },
      ]
    },
  },
]
