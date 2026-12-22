import {
  makeCuratedActionSuggestion,
  type CuratedRoleSpec,
} from './shared'

export const EXPERIMENTAL_OUTSIDERS_MINIONS_CURATED_SPECS: readonly CuratedRoleSpec[] = [
  // =========================================================================
  // 实验性角色 · 外来者 (1–11)
  // =========================================================================

  // 1. 落难少女 (Damsel)
  {
    id: 'damsel',
    edition: 'exp',
    mechanics: { timing: ['day', 'first-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (ctx, locale) => {
      const isEn = locale === 'en'
      const isEvil = ctx.actorAlignment === 'evil'
      const wrongBranch = {
        id: 'guess-wrong',
        label: isEn ? 'Guess wrong ("Guess used")' : '猜测错误（放置「已被猜测」标记）',
        template: isEn
          ? 'but the guess was wrong ("Guess used" placed; further guesses have no effect)'
          : '但猜测错误（放置「已被猜测」标记，后续猜测无效）',
      }
      const evilWinsBranch = {
        id: 'guess-right-evil-wins',
        label: isEn ? 'Guess right (Evil wins)' : '猜测正确（邪恶阵营获胜）',
        template: isEn
          ? 'the guess was correct; due to {actor}, Evil team wins'
          : '猜测正确，因{actor}能力，邪恶阵营获胜',
      }
      const goodWinsBranch = {
        id: 'guess-right-good-wins',
        label: isEn ? 'Guess right (Good wins)' : '猜测正确（善良阵营获胜）',
        template: isEn
          ? 'the guess was correct; due to {actor}, Good team wins'
          : '猜测正确，因{actor}能力，善良阵营获胜',
      }
      const resultBranches = isEvil
        ? [wrongBranch, goodWinsBranch, evilWinsBranch]
        : [wrongBranch, evilWinsBranch, goodWinsBranch]
      return [
        makeCuratedActionSuggestion({
          id: 'curated-damsel-guess',
          label: isEn ? 'Minion publicly guesses Damsel' : '爪牙公开猜测落难少女',
          hint: isEn
            ? 'Once per game; pick the guessing Minion and target, then record outcome'
            : '每局限一次；选出猜测的爪牙与被猜玩家，再按当前阵营选择结果',
          badge: isEn ? 'Once · Day' : '限次 · 白天',
          icon: 'choose',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          oncePerGame: true,
          template: isEn
            ? '{target1:Guessing Minion} publicly guessed {target2:Guessed player} is @Damsel'
            : '{target1:猜测的爪牙}公开猜测{target2:被猜玩家}是@落难少女',
          steps: [
            {
              kind: 'template',
              id: 'damsel-guess-targets',
              title: isEn ? 'Guessing Minion & target' : '选择爪牙与目标',
              template: isEn
                ? '{target1:Guessing Minion} publicly guessed {target2:Guessed player} is @Damsel'
                : '{target1:猜测的爪牙}公开猜测{target2:被猜玩家}是@落难少女',
            },
            {
              kind: 'branch',
              id: 'damsel-guess-outcome',
              title: isEn ? 'Guess result' : '猜测结果',
              prompt: isEn ? 'Select the outcome of the guess' : '选择本次猜测结果',
              branches: resultBranches,
            },
          ],
        }),
        makeCuratedActionSuggestion({
          id: 'curated-damsel-n1',
          label: isEn
            ? 'Inform Minions Damsel is in play'
            : '首夜告知所有爪牙落难少女在场',
          hint: isEn
            ? 'One-click Night 1 Minion notification'
            : '首夜一键记录所有爪牙得知落难少女在场',
          badge: isEn ? '1-Click · N1' : '一键 · 首夜',
          icon: 'learn',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          isStatic: true,
          template: isEn
            ? 'Minions learned @Damsel ({actor}) is in play'
            : '爪牙们得知@落难少女（{actor}）在场',
        }),
      ]
    },
  },

  // 2. 魔像 (Golem)
  {
    id: 'golem',
    edition: 'exp',
    mechanics: { timing: ['day'], oncePerGame: true, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-golem-nominate',
          label: isEn
            ? 'Golem nominates (non-Demon dies)'
            : '魔像发起提名（非恶魔则直接死亡）',
          hint: isEn
            ? 'Once per game; places "Can not nominate" and kills non-Demon nominee'
            : '每局限一次；放置「无法提名」标记，目标不是恶魔则同步记死亡',
          badge: isEn ? 'Once · Day' : '限次 · 白天',
          icon: 'death-revive',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          oncePerGame: true,
          template: isEn
            ? '{actor} nominated {target:Nominee} ("Can not nominate" placed)'
            : '{actor}提名了{target:被提名玩家}（放置「无法提名」标记）',
          steps: [
            {
              kind: 'template',
              id: 'golem-nominate-target',
              title: isEn ? 'Nominee' : '选择被提名玩家',
              template: isEn
                ? '{actor} nominated {target:Nominee} ("Can not nominate" placed)'
                : '{actor}提名了{target:被提名玩家}（放置「无法提名」标记）',
            },
            {
              kind: 'branch',
              id: 'golem-nominate-outcome',
              title: isEn ? 'Outcome' : '提名结果',
              prompt: isEn ? 'Did the nominee die to Golem?' : '选择被提名玩家是否死亡',
              branches: [
                {
                  id: 'non-demon-dies',
                  label: isEn
                    ? 'Not the Demon (target dies)'
                    : '非恶魔直接死亡（同步记死亡）',
                  template: isEn
                    ? '{target} is not the Demon; {target} died'
                    : '{target}不是恶魔，{target}死亡了',
                  statusEffect: { target: 'target', kind: 'dead' },
                },
                {
                  id: 'survived',
                  label: isEn
                    ? 'Demon or protected (voting continues)'
                    : '是恶魔或受保护未死亡（投票继续）',
                  template: isEn
                    ? 'but {target} did not die from Golem; voting continues'
                    : '但{target}未因魔像能力死亡，投票继续',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 3. 帽匠 (Hatter)
  {
    id: 'hatter',
    edition: 'exp',
    mechanics: { timing: ['on-death'], oncePerGame: false, worksWhileDead: true },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      const buildChangeBranch = (count: number) => {
        const pairs = Array.from({ length: count }, (_, idx) => {
          const n = idx + 1
          return isEn
            ? `{target${n}:Evil player ${n}} is now {role${n}:New role ${n}}`
            : `{target${n}:邪恶玩家${n}}现在是{role${n}:新角色${n}}`
        }).join(isEn ? ', ' : '，')
        return {
          id: `change-${count}`,
          label: isEn
            ? `${count} evil player${count === 1 ? '' : 's'} change role`
            : `${count} 名邪恶玩家更换角色`,
          template: isEn
            ? `{actor} died triggering "Tea Party Tonight": ${pairs}`
            : `{actor}死亡触发「今晚茶会」，${pairs}`,
        }
      }
      return [
        makeCuratedActionSuggestion({
          id: 'curated-hatter-tea-party',
          label: isEn
            ? 'Tea Party Tonight (evil players swap roles)'
            : '帽匠死亡（今晚茶会：邪恶玩家更换角色）',
          hint: isEn
            ? 'Triggers after death; supports 0–4 evil players changing character and updates timeline'
            : '死后触发；支持 0–4 名邪恶玩家更换角色并自动同步圆桌时间线',
          badge: isEn ? 'On Death' : '死后触发',
          icon: 'role-change',
          timingOverride: ['on-death'],
          worksWhileDeadOverride: true,
          template: isEn
            ? '{actor} died triggering "Tea Party Tonight"; no evil players changed character'
            : '{actor}死亡触发「今晚茶会」，邪恶玩家均选择不更换角色',
          steps: [
            {
              kind: 'branch',
              id: 'hatter-tea-party-count',
              title: isEn ? 'Role changes' : '更换人数',
              prompt: isEn
                ? 'Choose how many evil players change character'
                : '选择本次茶会更换角色的邪恶玩家人数',
              branches: [
                {
                  id: 'change-0',
                  label: isEn ? 'No changes' : '无人更换角色',
                  template: isEn
                    ? '{actor} died triggering "Tea Party Tonight"; no evil players changed character'
                    : '{actor}死亡触发「今晚茶会」，邪恶玩家均选择不更换角色',
                },
                buildChangeBranch(1),
                buildChangeBranch(2),
                buildChangeBranch(3),
                buildChangeBranch(4),
              ],
            },
          ],
        }),
      ]
    },
  },

  // 4. 异端分子 (Heretic)
  {
    id: 'heretic',
    edition: 'exp',
    mechanics: { timing: ['passive'], oncePerGame: false, worksWhileDead: true },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-heretic-swap',
          label: isEn ? 'Invert win/loss outcome' : '终局对调胜负结果',
          hint: isEn
            ? 'Works even if dead and stays primary during the End phase'
            : '死后仍生效且终局阶段保持主推，自动联动胜负统计',
          badge: isEn ? 'Endgame' : '终局判定',
          icon: 'role-change',
          timingOverride: ['passive'],
          worksWhileDeadOverride: true,
          allowInEndPhase: true,
          template: isEn
            ? 'Evil would have won, but {actor} inverted the outcome; Good team wins'
            : '原应邪恶阵营获胜，因{actor}能力对调胜负，最终善良阵营获胜',
          steps: [
            {
              kind: 'branch',
              id: 'heretic-swap-outcome',
              title: isEn ? 'Inverted outcome' : '对调结果',
              prompt: isEn
                ? 'Choose which team originally won'
                : '选择原本获胜的阵营（记录对调后的最终胜方）',
              branches: [
                {
                  id: 'evil-to-good',
                  label: isEn
                    ? 'Evil would win → Good wins'
                    : '原邪恶胜 → 善良阵营获胜',
                  template: isEn
                    ? 'Evil would have won, but {actor} inverted the outcome; Good team wins'
                    : '原应邪恶阵营获胜，因{actor}能力对调胜负，最终善良阵营获胜',
                },
                {
                  id: 'good-to-evil',
                  label: isEn
                    ? 'Good would win → Evil wins'
                    : '原善良胜 → 邪恶阵营获胜',
                  template: isEn
                    ? 'Good would have won, but {actor} inverted the outcome; Evil team wins'
                    : '原应善良阵营获胜，因{actor}能力对调胜负，最终邪恶阵营获胜',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 5. 隐士 (Hermit)
  {
    id: 'hermit',
    edition: 'exp',
    mechanics: { timing: ['passive', 'setup'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'gain-ability',
          label: isEn ? 'Gain Outsider ability' : '获得外来者能力',
          hint: isEn
            ? 'Attach each in-script Outsider ability; their quick actions follow automatically'
            : '点选拥有的外来者能力，系统将自动联动挂载其对应快捷操作',
          icon: 'gain-ability',
          badge: isEn ? 'Direct' : '直达',
          timingOverride: ['passive', 'setup'],
          worksWhileDeadOverride: false,
          action: { kind: 'gain-ability' },
        },
        makeCuratedActionSuggestion({
          id: 'curated-hermit-setup',
          label: isEn
            ? 'Setup: adjust Outsider count (-0 / -1)'
            : '开局调整外来者数量（-0 或 -1）',
          hint: isEn
            ? 'Record whether Hermit removed 1 Outsider during setup'
            : '开局阶段记录隐士是否减少了 1 名外来者',
          badge: isEn ? 'Setup' : '开局设定',
          icon: 'choose',
          timingOverride: ['setup'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} is in play; Outsider count reduced by 1 (-1)'
            : '{actor}在场，本局减少 1 名外来者（-1）',
          steps: [
            {
              kind: 'branch',
              id: 'hermit-outsider-mod',
              title: isEn ? 'Outsider adjustment' : '外来者调整',
              prompt: isEn
                ? 'Choose the setup adjustment'
                : '选择本局外来者数量调整',
              branches: [
                {
                  id: 'minus-1',
                  label: isEn ? '-1 Outsider' : '减少 1 名外来者（-1）',
                  template: isEn
                    ? '{actor} is in play; Outsider count reduced by 1 (-1)'
                    : '{actor}在场，本局减少 1 名外来者（-1）',
                },
                {
                  id: 'minus-0',
                  label: isEn ? '-0 Outsider (no change)' : '未减少外来者（-0）',
                  template: isEn
                    ? '{actor} is in play; Outsider count unchanged (-0)'
                    : '{actor}在场，本局未减少外来者（-0）',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 6. 食人魔 (Ogre)
  {
    id: 'ogre',
    edition: 'exp',
    mechanics: { timing: ['first-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-ogre-choose',
          label: isEn
            ? 'Choose 1 player & copy alignment (unaware)'
            : '首夜选择 1 名玩家并转变为其阵营（不知情）',
          hint: isEn
            ? 'Even works if drunk or poisoned; updates round-table alignment automatically'
            : '即使醉酒或中毒也生效；自动联动圆桌与时间线阵营变化',
          badge: isEn ? 'N1 · 2-Step' : '首夜 · 二步',
          icon: 'role-change',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} chose {target:Target player}'
            : '{actor}选择了{target:目标玩家}',
          steps: [
            {
              kind: 'template',
              id: 'ogre-target',
              title: isEn ? 'Target player' : '选择除自身外玩家',
              template: isEn
                ? '{actor} chose {target:Target player}'
                : '{actor}选择了{target:目标玩家}',
            },
            {
              kind: 'branch',
              id: 'ogre-alignment',
              title: isEn ? 'Target alignment' : '目标阵营',
              prompt: isEn
                ? 'Choose the alignment copied by Ogre'
                : '选择食人魔转变后的阵营（本人不知情）',
              branches: [
                {
                  id: 'copy-good',
                  label: isEn
                    ? 'Target is Good (stay Good)'
                    : '目标为善良（保持/转为善良阵营）',
                  template: isEn
                    ? '{actor} is now Good (unaware)'
                    : '{actor}现在是善良阵营（不知情）',
                },
                {
                  id: 'copy-evil',
                  label: isEn
                    ? 'Target is Evil (turn Evil)'
                    : '目标为邪恶（转为邪恶阵营）',
                  template: isEn
                    ? '{actor} is now Evil (unaware)'
                    : '{actor}现在是邪恶阵营（不知情）',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 7. 瘟疫医生 (Plague Doctor)
  {
    id: 'plaguedoctor',
    edition: 'exp',
    mechanics: { timing: ['on-death'], oncePerGame: false, worksWhileDead: true },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-plaguedoctor-death',
          label: isEn
            ? 'On death: Storyteller gains a Minion ability'
            : '死亡触发（说书人获得 1 个爪牙能力）',
          hint: isEn
            ? 'Supports normal Storyteller gain and jinxed player inheritance'
            : '支持常规说书人获得能力，以及因相克规则由玩家继承能力',
          badge: isEn ? 'On Death' : '死后触发',
          icon: 'gain-ability',
          timingOverride: ['on-death'],
          worksWhileDeadOverride: true,
          template: isEn
            ? '{actor} died; Storyteller gained the {role:Minion role} ability ("Storyteller Ability" placed)'
            : '{actor}死亡，说书人获得了{role:爪牙角色}的能力（放置「说书人能力」标记）',
          steps: [
            {
              kind: 'branch',
              id: 'plaguedoctor-outcome',
              title: isEn ? 'Ability recipient' : '能力归属',
              prompt: isEn
                ? 'Choose who gains the Minion ability'
                : '选择爪牙能力的归属方式',
              branches: [
                {
                  id: 'storyteller-gains',
                  label: isEn
                    ? 'Storyteller gains Minion ability'
                    : '常规：说书人获得爪牙能力',
                  template: isEn
                    ? '{actor} died; Storyteller gained the {role:Minion role} ability ("Storyteller Ability" placed)'
                    : '{actor}死亡，说书人获得了{role:爪牙角色}的能力（放置「说书人能力」标记）',
                },
                {
                  id: 'jinx-player-gains',
                  label: isEn
                    ? 'Jinx: a player gains the Minion ability'
                    : '相克替代：玩家获得爪牙能力',
                  template: isEn
                    ? '{actor} died; due to jinx, {target:Target player} gained the {role:Minion role} ability'
                    : '{actor}死亡，因相克规则，{target:目标玩家}获得了{role:爪牙角色}的能力',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 8. 政客 (Politician)
  {
    id: 'politician',
    edition: 'exp',
    mechanics: { timing: ['passive'], oncePerGame: false, worksWhileDead: true },
    buildSuggestions: (ctx, locale) => {
      const isEn = locale === 'en'
      const isEvil = ctx.actorAlignment === 'evil'
      const turnEvilBranch = {
        id: 'turn-evil-win',
        label: isEn
          ? 'Turn Evil & win with Evil'
          : '原善良转邪恶并随邪恶阵营获胜',
        template: isEn
          ? '{actor} was most responsible for Good losing; {actor} is now Evil and wins with Evil'
          : '{actor}对善良阵营落败负最大责任，{actor}现在是邪恶阵营并随邪恶阵营获胜',
      }
      const turnGoodBranch = {
        id: 'turn-good-win',
        label: isEn
          ? 'Turn Good & win with Good'
          : '原邪恶转善良并随善良阵营获胜',
        template: isEn
          ? '{actor} was most responsible for Evil losing; {actor} is now Good and wins with Good'
          : '{actor}对邪恶阵营落败负最大责任，{actor}现在是善良阵营并随善良阵营获胜',
      }
      const keepBranch = {
        id: 'keep-alignment',
        label: isEn
          ? 'Not most responsible (keep alignment)'
          : '未达最大责任（保持原阵营结算）',
        template: isEn
          ? '{actor} was not most responsible for their team losing and keeps their alignment'
          : '终局判定{actor}未对己方落败负最大责任，保持原阵营结算',
      }
      const branches = isEvil
        ? [turnGoodBranch, turnEvilBranch, keepBranch]
        : [turnEvilBranch, turnGoodBranch, keepBranch]
      return [
        makeCuratedActionSuggestion({
          id: 'curated-politician-endgame',
          label: isEn
            ? 'Endgame check: switch alignment & win'
            : '终局判定（转变阵营并获胜）',
          hint: isEn
            ? 'Works even if dead and stays primary during the End phase'
            : '死后仍生效且终局阶段保持主推，按当前阵营置顶对应转阵营分支',
          badge: isEn ? 'Endgame' : '终局判定',
          icon: 'role-change',
          timingOverride: ['passive'],
          worksWhileDeadOverride: true,
          allowInEndPhase: true,
          template: branches[0]!.template,
          steps: [
            {
              kind: 'branch',
              id: 'politician-endgame-outcome',
              title: isEn ? 'Politician verdict' : '终局判定',
              prompt: isEn
                ? 'Choose the endgame alignment ruling'
                : '选择终局判定结果',
              branches,
            },
          ],
        }),
      ]
    },
  },

  // 9. 解谜大师 (Puzzlemaster)
  {
    id: 'puzzlemaster',
    edition: 'exp',
    mechanics: { timing: ['passive', 'setup'], oncePerGame: false, worksWhileDead: true },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-puzzlemaster-guess',
          label: isEn
            ? 'Guess drunk player & learn "Demon"'
            : '猜测醉酒玩家并得知“恶魔”',
          hint: isEn
            ? 'Once per game while alive; right learns Demon, wrong learns false info'
            : '存活时每局限一次（死后不可猜测）；猜对得知恶魔，猜错得知错误信息',
          badge: isEn ? 'Once · 2-Step' : '限次 · 二步',
          icon: 'choose',
          timingOverride: ['passive'],
          worksWhileDeadOverride: false,
          oncePerGame: true,
          template: isEn
            ? '{actor} guessed {target1:Guessed drunk player} is the Puzzlemaster-drunk player ("Guess used" placed)'
            : '{actor}猜测{target1:猜测醉酒的玩家}是因解谜大师醉酒的玩家（放置「已猜测」标记）',
          steps: [
            {
              kind: 'template',
              id: 'puzzlemaster-guess-target',
              title: isEn ? 'Guessed drunk player' : '猜测醉酒玩家',
              template: isEn
                ? '{actor} guessed {target1:Guessed drunk player} is the Puzzlemaster-drunk player ("Guess used" placed)'
                : '{actor}猜测{target1:猜测醉酒的玩家}是因解谜大师醉酒的玩家（放置「已猜测」标记）',
            },
            {
              kind: 'branch',
              id: 'puzzlemaster-guess-result',
              title: isEn ? 'Result & info shown' : '猜测结果与告知',
              prompt: isEn
                ? 'Choose whether the guess was correct'
                : '选择猜测结果并指定告知的“恶魔”玩家',
              branches: [
                {
                  id: 'guess-right',
                  label: isEn ? 'Correct (learn Demon)' : '猜对：得知真恶魔',
                  template: isEn
                    ? 'the guess was correct; {actor} learned {target2:Demon player} is the Demon'
                    : '猜测正确，{actor}得知恶魔是{target2:恶魔玩家}',
                },
                {
                  id: 'guess-wrong',
                  label: isEn
                    ? 'Wrong (learn false Demon)'
                    : '猜错：得知错误恶魔信息',
                  template: isEn
                    ? 'the guess was wrong; {actor} received false info (told {target2:Non-Demon player} is the Demon)'
                    : '猜测错误，{actor}得知错误信息（被告知{target2:非恶魔玩家}是恶魔）',
                },
              ],
            },
          ],
        }),
        makeCuratedActionSuggestion({
          id: 'curated-puzzlemaster-setup',
          label: isEn
            ? 'Setup: mark drunk player (persists on death)'
            : '开局标记醉酒玩家（死后持续）',
          hint: isEn
            ? 'Pick the player drunk by Puzzlemaster; stays drunk even if Puzzlemaster dies'
            : '开局指定因解谜大师醉酒的玩家，同步记醉酒（死后仍持续）',
          badge: isEn ? 'Setup' : '开局设定',
          icon: 'choose',
          timingOverride: ['setup'],
          worksWhileDeadOverride: true,
          statusEffect: { target: 'target', kind: 'drunk' },
          template: isEn
            ? 'Due to {actor}, {target:Drunk player} became drunk (persists even if Puzzlemaster dies)'
            : '受{actor}能力影响，{target:醉酒玩家}醉酒了（即使解谜大师死亡仍持续）',
        }),
      ]
    },
  },

  // 10. 告密者 (Snitch)
  {
    id: 'snitch',
    edition: 'exp',
    mechanics: { timing: ['first-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-snitch-bluffs',
          label: isEn
            ? 'Minions learn 3 not-in-play bluffs'
            : '首夜爪牙得知三个不在场伪装角色',
          hint: isEn
            ? 'Record bluffs per Minion or log a summary for all Minions'
            : '支持逐名记录爪牙收到的三个伪装，或简记全体爪牙得知伪装',
          badge: isEn ? 'N1 · Branch' : '首夜 · 分支',
          icon: 'learn',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'Due to {actor}, Minions each learned 3 not-in-play characters as bluffs'
            : '受{actor}能力影响，爪牙们各自得知了三个不在场角色作为伪装',
          steps: [
            {
              kind: 'branch',
              id: 'snitch-bluffs-mode',
              title: isEn ? 'Record mode' : '记录方式',
              prompt: isEn
                ? 'Choose detailed or summary recording'
                : '选择逐名记录或全体简记',
              branches: [
                {
                  id: 'per-minion',
                  label: isEn
                    ? 'Record 3 bluffs for 1 Minion'
                    : '逐名记录（指定爪牙与 3 个伪装）',
                  template: isEn
                    ? 'Due to {actor}, {target:Minion player} learned 3 not-in-play characters: {role1:Bluff 1}, {role2:Bluff 2}, {role3:Bluff 3}'
                    : '受{actor}能力影响，{target:爪牙玩家}得知了三个不在场角色：{role1:伪装1}、{role2:伪装2}、{role3:伪装3}',
                },
                {
                  id: 'all-minions-summary',
                  label: isEn
                    ? 'Summary for all Minions'
                    : '简记全体爪牙得知三个伪装',
                  template: isEn
                    ? 'Due to {actor}, Minions each learned 3 not-in-play characters as bluffs'
                    : '受{actor}能力影响，爪牙们各自得知了三个不在场角色作为伪装',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 11. 狂热者 (Zealot)
  {
    id: 'zealot',
    edition: 'exp',
    mechanics: { timing: ['day'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-zealot-vote',
          label: isEn
            ? 'Forced vote (5+ alive)'
            : '强制投票（存活 ≥ 5 人）',
          hint: isEn
            ? 'Record forced vote or missed vote not counted in tally'
            : '记录正常强制投票，或遗漏投票后按规则不计票的处理',
          badge: isEn ? 'Day · Branch' : '白天 · 分支',
          icon: 'choose',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'With 5+ players alive, {actor} had to vote on the nomination of {target:Nominee}'
            : '当前存活人数≥5，{actor}因能力必须在对{target:被提名玩家}的提名中投票',
          steps: [
            {
              kind: 'branch',
              id: 'zealot-vote-case',
              title: isEn ? 'Vote status' : '投票情况',
              prompt: isEn ? 'Select how Zealot voted' : '选择本次提名中的投票情况',
              branches: [
                {
                  id: 'forced-vote',
                  label: isEn ? 'Voted as required' : '正常强制投票',
                  template: isEn
                    ? 'With 5+ players alive, {actor} had to vote on the nomination of {target:Nominee}'
                    : '当前存活人数≥5，{actor}因能力必须在对{target:被提名玩家}的提名中投票',
                },
                {
                  id: 'missed-vote',
                  label: isEn
                    ? 'Forgot to vote (not counted)'
                    : '遗漏投票（按规则不计票）',
                  template: isEn
                    ? '{actor} forgot to vote on a nomination (excluded from tally; Storyteller reminds privately later)'
                    : '{actor}在提名中遗漏投票（按规则未计入总票数，说书人稍后私下提醒）',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // =========================================================================
  // 实验性角色 · 爪牙 (12–26)
  // =========================================================================

  // 12. 科学怪人 (Boffin)
  {
    id: 'boffin',
    edition: 'exp',
    mechanics: { timing: ['first-night', 'setup'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-boffin-ability',
          label: isEn
            ? 'Grant Demon a good ability (both know)'
            : '赋予恶魔不在场善良角色能力（双方知晓）',
          hint: isEn
            ? 'Attaches the granted good role quick actions to the Demon automatically'
            : '自动将该善良角色的快捷操作联动挂载至恶魔面板（即使恶魔醉酒/中毒仍生效）',
          badge: isEn ? 'Setup · N1' : '开局 · 首夜',
          icon: 'gain-ability',
          timingOverride: ['first-night', 'setup'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'Due to {actor}, {target:Demon player} gained the {role:Good character} ability (even if drunk or poisoned); both {actor} and {target} learned this'
            : '受{actor}能力影响，{target:恶魔玩家}获得了{role:善良角色}的能力（即使恶魔醉酒/中毒仍生效），{actor}与{target}均得知此事',
        }),
      ]
    },
  },

  // 13. 炸弹人 (Boomdandy)
  {
    id: 'boomdandy',
    edition: 'exp',
    mechanics: { timing: ['day', 'on-execution'], oncePerGame: false, worksWhileDead: true },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-boomdandy-explode',
          label: isEn
            ? 'Executed: detonate & countdown vote'
            : '被处决引爆（群体死亡 + 倒数十声决胜）',
          hint: isEn
            ? 'Multi-select blast casualties, then record the final pointed player and outcome'
            : '多选爆炸死亡玩家并同步记死亡，再记录倒数十声后被指向最多者的死亡与胜负',
          badge: isEn ? 'Execution' : '处决触发',
          icon: 'death-revive',
          timingOverride: ['day', 'on-execution'],
          worksWhileDeadOverride: true,
          template: isEn
            ? '{actor} was executed and detonated; all players except 3 died: {players:Players killed by blast} died'
            : '{actor}被处决并引爆炸弹，除三名存活玩家外，{players:爆炸死亡的玩家}死亡了',
          steps: [
            {
              kind: 'template',
              id: 'boomdandy-blast-victims',
              title: isEn ? 'Blast casualties' : '爆炸死亡玩家',
              template: isEn
                ? '{actor} was executed and detonated; all players except 3 died: {players:Players killed by blast} died'
                : '{actor}被处决并引爆炸弹，除三名存活玩家外，{players:爆炸死亡的玩家}死亡了',
              statusEffect: { target: 'target', kind: 'dead' },
            },
            {
              kind: 'branch',
              id: 'boomdandy-countdown',
              title: isEn ? 'Countdown result' : '倒数十声结果',
              prompt: isEn
                ? 'Choose the most-pointed player and game result'
                : '选择最终被最多手指指向的玩家及胜负结果',
              branches: [
                {
                  id: 'pointed-dies',
                  label: isEn
                    ? 'Record pointed death only'
                    : '仅记被指向最多者死亡',
                  template: isEn
                    ? 'After the countdown, {target:Most-pointed player} had the most fingers pointing at them and {target} died'
                    : '倒数十声后，{target:被指向最多玩家}被最多手指指着，{target}死亡了',
                  statusEffect: { target: 'target', kind: 'dead' },
                },
                {
                  id: 'good-wins',
                  label: isEn
                    ? 'Pointed dies (Good wins)'
                    : '被指向者死亡（善良阵营获胜）',
                  template: isEn
                    ? 'After the countdown, {target:Most-pointed player} had the most fingers pointing at them and {target} died; Good team wins'
                    : '倒数十声后，{target:被指向最多玩家}被最多手指指着，{target}死亡了，善良阵营获胜',
                  statusEffect: { target: 'target', kind: 'dead' },
                },
                {
                  id: 'evil-wins',
                  label: isEn
                    ? 'Pointed dies (Evil wins)'
                    : '被指向者死亡（邪恶阵营获胜）',
                  template: isEn
                    ? 'After the countdown, {target:Most-pointed player} had the most fingers pointing at them and {target} died; Evil team wins'
                    : '倒数十声后，{target:被指向最多玩家}被最多手指指着，{target}死亡了，邪恶阵营获胜',
                  statusEffect: { target: 'target', kind: 'dead' },
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 14. 恐惧之灵 (Fearmonger)
  {
    id: 'fearmonger',
    edition: 'exp',
    mechanics: { timing: ['every-night', 'day'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-fearmonger-choose',
          label: isEn ? 'Choose Fear target' : '每晚选择恐惧目标',
          hint: isEn
            ? 'Places "Fear" token and records whether a public announcement occurred'
            : '放置「恐惧」标记，并记录是否因首次选择或更换目标公开宣告',
          badge: isEn ? 'Night · 2-Step' : '每晚 · 二步',
          icon: 'choose',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} chose {target:Target player} ("Fear" placed)'
            : '{actor}选择了{target:目标玩家}（放置「恐惧」标记）',
          steps: [
            {
              kind: 'template',
              id: 'fearmonger-target',
              title: isEn ? 'Fear target' : '恐惧目标',
              template: isEn
                ? '{actor} chose {target:Target player} ("Fear" placed)'
                : '{actor}选择了{target:目标玩家}（放置「恐惧」标记）',
            },
            {
              kind: 'branch',
              id: 'fearmonger-announce',
              title: isEn ? 'Announcement' : '是否公开宣告',
              prompt: isEn
                ? 'Was this a new target?'
                : '本次是否首次选择或更换了目标',
              branches: [
                {
                  id: 'new-target-announced',
                  label: isEn
                    ? 'New target (publicly announced)'
                    : '首次选择或更换目标（全体得知）',
                  template: isEn
                    ? 'all players learned the Fearmonger chose a new player'
                    : '全体玩家得知恐惧之灵选择了新的目标',
                },
                {
                  id: 'same-target',
                  label: isEn
                    ? 'Same target (no announcement)'
                    : '维持原目标（未公开宣告）',
                  template: isEn
                    ? 'same target as last night; no public announcement'
                    : '目标与上晚相同，未公开宣告',
                },
              ],
            },
          ],
        }),
        makeCuratedActionSuggestion({
          id: 'curated-fearmonger-execute',
          label: isEn
            ? 'Execute Fear target (team loses)'
            : '提名并处决恐惧目标（对方阵营落败）',
          hint: isEn
            ? 'Marks the executed target dead and records the opposing team winning'
            : '同步记目标死于处决，并按目标阵营记录获胜方',
          badge: isEn ? 'Day · Win' : '白天 · 结局',
          icon: 'death-revive',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} nominated Fear-marked {target:Fear target} and {target} was executed and died'
            : '{actor}提名了标记有「恐惧」的{target:恐惧目标}且{target}死于处决',
          steps: [
            {
              kind: 'template',
              id: 'fearmonger-exec-target',
              title: isEn ? 'Executed Fear target' : '被处决恐惧目标',
              template: isEn
                ? '{actor} nominated Fear-marked {target:Fear target} and {target} was executed and died'
                : '{actor}提名了标记有「恐惧」的{target:恐惧目标}且{target}死于处决',
              statusEffect: { target: 'target', kind: 'dead' },
            },
            {
              kind: 'branch',
              id: 'fearmonger-exec-outcome',
              title: isEn ? 'Winning team' : '胜负结果',
              prompt: isEn
                ? 'Choose the winning team based on target alignment'
                : '根据被处决目标的阵营选择获胜方',
              branches: [
                {
                  id: 'target-good-evil-wins',
                  label: isEn
                    ? 'Target was Good (Evil wins)'
                    : '目标善良（邪恶阵营获胜）',
                  template: isEn
                    ? 'due to {actor}, Evil team wins'
                    : '因{actor}能力，邪恶阵营获胜',
                },
                {
                  id: 'target-evil-good-wins',
                  label: isEn
                    ? 'Target was Evil (Good wins)'
                    : '目标邪恶（善良阵营获胜）',
                  template: isEn
                    ? 'due to {actor}, Good team wins'
                    : '因{actor}能力，善良阵营获胜',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 15. 哥布林 (Goblin)
  {
    id: 'goblin',
    edition: 'exp',
    mechanics: { timing: ['day', 'on-execution'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (ctx, locale) => {
      const isEn = locale === 'en'
      const isGood = ctx.actorAlignment === 'good'
      const evilWinsBranch = {
        id: 'evil-wins',
        label: isEn ? 'Evil team wins' : '邪恶阵营获胜',
        template: isEn
          ? 'Claimed {actor} was executed and died; Evil team wins'
          : '已宣称的{actor}死于处决，邪恶阵营获胜',
        statusEffect: { target: 'actor' as const, kind: 'dead' as const },
      }
      const goodWinsBranch = {
        id: 'good-wins',
        label: isEn
          ? 'Good team wins (good Goblin)'
          : '善良阵营获胜（适配善良哥布林）',
        template: isEn
          ? 'Claimed {actor} was executed and died; Good team wins'
          : '已宣称的{actor}死于处决，善良阵营获胜',
        statusEffect: { target: 'actor' as const, kind: 'dead' as const },
      }
      const winBranches = isGood
        ? [goodWinsBranch, evilWinsBranch]
        : [evilWinsBranch, goodWinsBranch]
      return [
        makeCuratedActionSuggestion({
          id: 'curated-goblin-claim',
          label: isEn
            ? 'Publicly claim Goblin when nominated'
            : '被提名后公开宣称自己是哥布林',
          hint: isEn
            ? 'One-click claim marker ("Claimed")'
            : '一键记录已宣称哥布林并放置「已宣称」标记',
          badge: isEn ? '1-Click · Day' : '一键 · 白天',
          icon: 'choose',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          isStatic: true,
          template: isEn
            ? '{actor} publicly claimed to be @Goblin when nominated ("Claimed" placed)'
            : '{actor}在被提名后公开宣称自己是@哥布林（放置「已宣称」标记）',
        }),
        makeCuratedActionSuggestion({
          id: 'curated-goblin-executed',
          label: isEn
            ? 'Claimed Goblin executed (team wins)'
            : '已宣称哥布林被处决（己方阵营获胜）',
          hint: isEn
            ? 'Marks Goblin dead and orders win branch by current alignment'
            : '同步记自身死亡，并按当前阵营置顶对应获胜方',
          badge: isEn ? 'Execution · Win' : '处决 · 结局',
          icon: 'death-revive',
          timingOverride: ['day', 'on-execution'],
          worksWhileDeadOverride: true,
          template: winBranches[0]!.template,
          steps: [
            {
              kind: 'branch',
              id: 'goblin-win-team',
              title: isEn ? 'Winning team' : '获胜阵营',
              prompt: isEn
                ? 'Choose which team wins'
                : '选择哥布林所属的获胜阵营',
              branches: winBranches,
            },
          ],
        }),
      ]
    },
  },

  // 16. 鹰身女妖 (Harpy)
  {
    id: 'harpy',
    edition: 'exp',
    mechanics: { timing: ['every-night', 'day'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-harpy-choose',
          label: isEn
            ? 'Choose 2 players (1st mad that 2nd is Evil)'
            : '每晚选择 2 名玩家（第 1 人疯狂指认第 2 人邪恶）',
          hint: isEn
            ? '2-step pipeline so only the 1st player receives the Madness status'
            : '二步串联：仅对第 1 名玩家同步记疯狂，避免误标第 2 名玩家',
          badge: isEn ? 'Night · 2-Step' : '每晚 · 二步',
          icon: 'mad',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} chose {target1:Mad player} ({target1} became mad)'
            : '{actor}选择了{target1:疯狂玩家}（{target1}陷入疯狂）',
          steps: [
            {
              kind: 'template',
              id: 'harpy-first-mad',
              title: isEn ? '1st player (mad)' : '第 1 名玩家（疯狂）',
              template: isEn
                ? '{actor} chose {target1:Mad player} ({target1} became mad)'
                : '{actor}选择了{target1:疯狂玩家}（{target1}陷入疯狂）',
              statusEffect: { target: 'target', kind: 'mad' },
            },
            {
              kind: 'template',
              id: 'harpy-second-target',
              title: isEn ? '2nd player (accused)' : '第 2 名玩家（被指认邪恶）',
              template: isEn
                ? 'tomorrow they must be mad that {target2:2nd player} is Evil ("2nd" reminder)'
                : '明天需疯狂证明{target2:第二名玩家}是邪恶阵营（放置「第二名」标记）',
            },
          ],
        }),
        makeCuratedActionSuggestion({
          id: 'curated-harpy-punish',
          label: isEn
            ? 'Madness broken (kill 1 or 2 players)'
            : '违背疯狂要求（处死 1 人或 2 人）',
          hint: isEn
            ? 'Marks 1 or both selected players dead automatically'
            : '选择 1 名或 2 名玩家同步记死亡',
          badge: isEn ? 'Day · Kill' : '白天 · 惩罚',
          icon: 'death-revive',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'For breaking {actor}\'s madness, {target:Killed player} died'
            : '因违背{actor}的疯狂要求，{target:死亡玩家}死亡了',
          steps: [
            {
              kind: 'branch',
              id: 'harpy-punish-count',
              title: isEn ? 'Casualties' : '死亡人数',
              prompt: isEn
                ? 'Choose whether 1 or 2 players die'
                : '选择违背疯狂要求后死亡的人数',
              branches: [
                {
                  id: 'kill-1',
                  label: isEn ? 'Kill 1 player' : '处死 1 名玩家',
                  template: isEn
                    ? 'For breaking {actor}\'s madness, {target:Killed player} died'
                    : '因违背{actor}的疯狂要求，{target:死亡玩家}死亡了',
                  statusEffect: { target: 'target', kind: 'dead' },
                },
                {
                  id: 'kill-2',
                  label: isEn ? 'Kill 2 players' : '处死 2 名玩家',
                  template: isEn
                    ? 'For breaking {actor}\'s madness, {target1:Killed player 1} and {target2:Killed player 2} died'
                    : '因违背{actor}的疯狂要求，{target1:死亡玩家1}、{target2:死亡玩家2}死亡了',
                  statusEffect: { target: 'target', kind: 'dead' },
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 17. 提线木偶 (Marionette)
  {
    id: 'marionette',
    edition: 'exp',
    mechanics: { timing: ['first-night', 'setup'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-marionette-inform-demon',
          label: isEn
            ? 'Inform Demon who the Marionette is'
            : '首夜告知恶魔提线木偶身份',
          hint: isEn
            ? 'Select the neighboring Demon who learns about Marionette'
            : '选出邻座恶魔，记录其得知提线木偶身份',
          badge: isEn ? 'N1' : '首夜',
          icon: 'learn',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{target:Demon player} learned neighboring {actor} is @Marionette'
            : '{target:恶魔玩家}得知了邻座的{actor}是@提线木偶',
        }),
        makeCuratedActionSuggestion({
          id: 'curated-marionette-perceived',
          label: isEn
            ? 'Set Marionette perceived good role'
            : '标记提线木偶的认知角色（以为自己是善良角色）',
          hint: isEn
            ? 'Syncs cognitive override role onto the round table automatically'
            : '自动联动圆桌认知覆盖，记录提线木偶以为自己是什么善良角色',
          badge: isEn ? 'Setup · N1' : '开局 · 首夜',
          icon: 'role-change',
          timingOverride: ['setup', 'first-night'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} is now @Marionette (thinks they are {role:Perceived good role})'
            : '{actor}现在是@提线木偶（以为自己是{role:认知善良角色}）',
        }),
      ]
    },
  },

  // 18. 灵言师 (Mezepheles)
  {
    id: 'mezepheles',
    edition: 'exp',
    mechanics: { timing: ['first-night', 'day', 'other-nights'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-mezepheles-word',
          label: isEn ? 'Night 1: learn secret word' : '首夜得知关键词',
          hint: isEn
            ? 'Record the secret word shown to Mezepheles'
            : '记录首夜向灵言师展示的关键词',
          badge: isEn ? 'N1' : '首夜',
          icon: 'learn',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} learned the secret word: "{text:Secret word}"'
            : '{actor}得知关键词：「{text:关键词}」',
        }),
        makeCuratedActionSuggestion({
          id: 'curated-mezepheles-mark',
          label: isEn
            ? 'Mark 1st good player who said the word'
            : '白天标记首个说出关键词的善良玩家',
          hint: isEn
            ? 'Places the "Turns evil" reminder for tonight'
            : '白天记录首个说出关键词的玩家并放置「转为邪恶」标记',
          badge: isEn ? 'Day' : '白天',
          icon: 'choose',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{target:Good player who said word} said {actor}\'s secret word ("Turns evil" placed)'
            : '{target:说出关键词的善良玩家}说出了{actor}的关键词，被放置「转为邪恶」标记',
        }),
        makeCuratedActionSuggestion({
          id: 'curated-mezepheles-turn',
          label: isEn
            ? 'Turn marked player Evil (lose ability)'
            : '夜晚使目标转为邪恶阵营（灵言师失去能力）',
          hint: isEn
            ? 'Once per game; flips target to Evil and marks Mezepheles as having lost own ability'
            : '限次；自动联动目标转邪恶阵营并标记灵言师失去自身能力',
          badge: isEn ? 'Once · N2+' : '限次 · 次夜起',
          icon: 'role-change',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          oncePerGame: true,
          template: isEn
            ? 'Having said {actor}\'s secret word, {target:Target player} is now Evil, and {actor} lost their own ability'
            : '因说出{actor}的关键词，{target:目标玩家}现在是邪恶阵营，{actor}失去了自身能力',
        }),
      ]
    },
  },

  // 19. 街头风琴手 (Organ Grinder)
  {
    id: 'organgrinder',
    edition: 'exp',
    mechanics: { timing: ['every-night', 'day'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-organgrinder-drunk',
          label: isEn
            ? 'Choose to be drunk tonight'
            : '选择今晚醉酒（至下个黄昏）',
          hint: isEn
            ? 'One-click self-drunk toggle synced with round table'
            : '一键记录今晚选择醉酒并自动同步自身醉酒状态',
          badge: isEn ? '1-Click · Night' : '一键 · 每晚',
          icon: 'choose',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          isStatic: true,
          statusEffect: { target: 'actor', kind: 'drunk' },
          template: isEn
            ? '{actor} chose to be drunk tonight; {actor} became drunk'
            : '{actor}选择了今晚醉酒，{actor}醉酒了',
        }),
        makeCuratedActionSuggestion({
          id: 'curated-organgrinder-sober',
          label: isEn
            ? 'Choose to stay sober tonight'
            : '选择今晚保持清醒（闭眼秘密投票生效）',
          hint: isEn
            ? 'One-click sober choice that clears self-drunk state'
            : '一键记录保持清醒并自动解除自身醉酒状态',
          badge: isEn ? '1-Click · Night' : '一键 · 每晚',
          icon: 'choose',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          isStatic: true,
          template: isEn
            ? '{actor} chose to stay sober tonight; {actor} sobered up'
            : '{actor}选择了今晚保持清醒，{actor}不再醉酒',
        }),
        makeCuratedActionSuggestion({
          id: 'curated-organgrinder-tally',
          label: isEn
            ? 'Day: secret eyes-closed vote tally'
            : '白天闭眼投票秘密计票',
          hint: isEn
            ? 'Record who is marked "About to die" or nobody'
            : '记录秘密计票后被标记「即将被处决」的玩家或无人达标',
          badge: isEn ? 'Day · Branch' : '白天 · 分支',
          icon: 'learn',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'During secret eyes-closed voting, nobody was marked "About to die"'
            : '闭眼秘密投票后，当前无人标记「即将被处决」',
          steps: [
            {
              kind: 'branch',
              id: 'organgrinder-tally-result',
              title: isEn ? 'Secret tally' : '计票结果',
              prompt: isEn
                ? 'Choose the secret vote result'
                : '选择本次秘密计票结果',
              branches: [
                {
                  id: 'about-to-die',
                  label: isEn
                    ? 'Mark "About to die"'
                    : '标记即将被处决',
                  template: isEn
                    ? 'During secret eyes-closed voting, {target:Nominee} received enough votes (marked "About to die")'
                    : '闭眼秘密投票中，{target:被提名玩家}获得足够票数（标记「即将被处决」）',
                },
                {
                  id: 'none-about-to-die',
                  label: isEn
                    ? 'Nobody marked "About to die"'
                    : '当前无人标记「即将被处决」',
                  template: isEn
                    ? 'During secret eyes-closed voting, nobody was marked "About to die"'
                    : '闭眼秘密投票后，当前无人标记「即将被处决」',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 20. 精神病患者 (Psychopath)
  {
    id: 'psychopath',
    edition: 'exp',
    mechanics: { timing: ['day'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-then-death',
          label: isEn
            ? 'Publicly kill 1 player (before nominations)'
            : '提名开始前公开砍杀 1 名玩家（同步记死亡）',
          hint: isEn
            ? 'Once per day before nominations; auto-marks target dead'
            : '每个白天提名开始前可用（非每局限一次），选完自动同步目标死亡',
          icon: 'death-revive',
          badge: isEn ? 'Day · Kill' : '白天 · 击杀',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-players',
            expectedCount: 1,
            followUp: { kind: 'target-died' },
          },
        },
        makeCuratedActionSuggestion({
          id: 'curated-psychopath-roshambo',
          label: isEn
            ? 'Executed: roshambo outcome'
            : '被处决时猜拳决生死',
          hint: isEn
            ? 'Win/tie keeps Psychopath alive without death mark; loss marks executed death'
            : '获胜或平局不会误标死亡；落败时同步记死于处决',
          badge: isEn ? 'Day · Branch' : '白天 · 分支',
          icon: 'death-revive',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} was executed but did not die after winning or tying roshambo; the day ends'
            : '{actor}被处决，但猜拳获胜/平局并未死亡，白天结束',
          steps: [
            {
              kind: 'branch',
              id: 'psychopath-roshambo-result',
              title: isEn ? 'Roshambo result' : '猜拳结果',
              prompt: isEn
                ? 'Choose the roshambo outcome'
                : '选择精神病患者猜拳结果',
              branches: [
                {
                  id: 'win-or-tie',
                  label: isEn
                    ? 'Win or tie (survives, day ends)'
                    : '获胜/平局存活（不标死亡，白天结束）',
                  template: isEn
                    ? '{actor} was executed but did not die after winning or tying roshambo; the day ends'
                    : '{actor}被处决，但猜拳获胜/平局并未死亡，白天结束',
                },
                {
                  id: 'lose-dies',
                  label: isEn
                    ? 'Lose (executed & dies)'
                    : '落败死亡（同步记死于处决）',
                  template: isEn
                    ? '{actor} lost roshambo on execution; {actor} was executed and died'
                    : '{actor}被处决且猜拳落败，{actor}死于处决',
                  statusEffect: { target: 'actor', kind: 'dead' },
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 21. 召唤师 (Summoner)
  {
    id: 'summoner',
    edition: 'exp',
    mechanics: { timing: ['first-night', 'other-nights', 'setup'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'learn-roles',
          label: isEn
            ? 'Learn 3 Demon bluffs (Night 1)'
            : '首夜得知三个恶魔伪装角色',
          hint: isEn
            ? 'Pick the 3 out-of-play roles shown as bluffs'
            : '记录首夜向召唤师展示的三个不在场善良伪装角色',
          icon: 'learn',
          badge: isEn ? 'Direct · N1' : '直达 · 首夜',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'learn-roles',
            defaultNote: isEn ? 'Demon bluffs' : '为恶魔伪装',
          },
        },
        makeCuratedActionSuggestion({
          id: 'curated-summoner-create-demon',
          label: isEn
            ? 'Night 3: summon an evil Demon'
            : '第 3 夜召唤恶魔（同步变为邪恶阵营的指定恶魔）',
          hint: isEn
            ? 'Once per game; updates both role and Evil alignment on the timeline'
            : '限次；同时将目标更新为指定恶魔角色与邪恶阵营',
          badge: isEn ? 'Once · N3' : '限次 · 第3夜',
          icon: 'role-change',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          oncePerGame: true,
          template: isEn
            ? '{actor} summoned on Night 3; {target:Target player} is now Evil {role:Demon role}'
            : '{actor}在第 3 夜发动召唤，{target:目标玩家}现在是邪恶阵营的{role:恶魔角色}',
        }),
        makeCuratedActionSuggestion({
          id: 'curated-summoner-setup',
          label: isEn
            ? 'Setup: no Demon starts in play'
            : '开局标记（本局初始无恶魔在场）',
          hint: isEn
            ? 'One-click setup note for no initial Demon'
            : '开局一键记录本局初始无恶魔在场',
          badge: isEn ? 'Setup' : '开局标记',
          icon: 'choose',
          timingOverride: ['setup'],
          worksWhileDeadOverride: false,
          isStatic: true,
          template: isEn
            ? '{actor} is in play; no Demon starts in play'
            : '{actor}在场，本局初始无恶魔在场',
        }),
      ]
    },
  },

  // 22. 维齐尔 (Vizier)
  {
    id: 'vizier',
    edition: 'exp',
    mechanics: { timing: ['day', 'setup', 'first-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-vizier-execute',
          label: isEn
            ? 'Force immediate execution (good voted)'
            : '强制立即处决被提名者（有善良玩家投票）',
          hint: isEn
            ? 'Marks the nominee executed & dead immediately'
            : '同步记录目标死于处决并关联当天处决目标',
          badge: isEn ? 'Day · Exec' : '白天 · 处决',
          icon: 'death-revive',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          statusEffect: { target: 'target', kind: 'dead' },
          template: isEn
            ? 'With good voting, {actor} forced an immediate execution; {target:Nominee} was executed and died'
            : '有善良玩家参与投票，{actor}宣布强制处决，{target:被提名玩家}死于处决',
        }),
        makeCuratedActionSuggestion({
          id: 'curated-vizier-immune',
          label: isEn
            ? 'Cannot die during the day'
            : '白天免于死亡',
          hint: isEn
            ? 'One-click execution immunity log without adding death status'
            : '一键记录被处决但白天免死，不添加死亡状态',
          badge: isEn ? '1-Click · Day' : '一键 · 白天',
          icon: 'death-revive',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          isStatic: true,
          template: isEn
            ? '{actor} was executed but did not die during the day due to @Vizier'
            : '{actor}被处决，但因@维齐尔能力在白天不会死亡',
        }),
        makeCuratedActionSuggestion({
          id: 'curated-vizier-announce',
          label: isEn
            ? 'Announce Vizier publicly'
            : '公开宣告维齐尔身份（首夜结束/入场）',
          hint: isEn
            ? 'Once per game public identity announcement'
            : '限次一键记录全体玩家得知维齐尔身份',
          badge: isEn ? 'Once · N1' : '限次 · 首夜',
          icon: 'learn',
          timingOverride: ['setup', 'first-night'],
          worksWhileDeadOverride: false,
          oncePerGame: true,
          isStatic: true,
          template: isEn
            ? 'All players learned {actor} is @Vizier'
            : '所有玩家得知{actor}是@维齐尔',
        }),
      ]
    },
  },

  // 23. 寡妇 (Widow) — 吸收用户纠偏：将①查看魔典与②选择中毒目标串联为一步完成
  {
    id: 'widow',
    edition: 'exp',
    mechanics: { timing: ['first-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-widow-grimoire-poison',
          label: isEn
            ? 'View Grimoire & poison 1 player'
            : '查看魔典并使 1 名玩家中毒',
          hint: isEn
            ? 'Combined Night 1 step: logs Grimoire view and auto-marks the chosen player poisoned'
            : '首夜串联步骤：同时记录查看魔典并同步标记目标持续中毒',
          badge: isEn ? 'N1 · Chain' : '首夜 · 串联',
          icon: 'choose',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          statusEffect: { target: 'target', kind: 'poisoned' },
          template: isEn
            ? '{actor} viewed the Grimoire and chose {target:Poisoned player}; {target} became poisoned'
            : '{actor}查看了魔典并选择了{target:中毒玩家}，{target}中毒了',
        }),
        makeCuratedActionSuggestion({
          id: 'curated-widow-inform-good',
          label: isEn
            ? 'Inform 1 good player Widow is in play'
            : '首夜告知 1 名善良玩家寡妇在场',
          hint: isEn
            ? 'Select the good player receiving the "Know" reminder'
            : '选出收到「得知」标记的善良玩家',
          badge: isEn ? 'N1' : '首夜',
          icon: 'learn',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{target:Good player} learned @Widow is in play ("Know" reminder)'
            : '{target:善良玩家}得知了@寡妇在场（放置「得知」标记）',
        }),
      ]
    },
  },

  // 24. 巫师 (Wizard)
  {
    id: 'wizard',
    edition: 'exp',
    mechanics: { timing: ['passive'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-wizard-wish',
          label: isEn ? 'Make a wish to the Storyteller' : '向说书人许愿',
          hint: isEn
            ? 'Once per game; record the wish text, acceptance/rejection, and price/clue'
            : '每局限一次；填写愿望内容，再记录是否实现及代价与线索',
          badge: isEn ? 'Once · 2-Step' : '限次 · 二步',
          icon: 'learn',
          timingOverride: ['passive'],
          worksWhileDeadOverride: false,
          oncePerGame: true,
          template: isEn
            ? '{actor} made a wish to the Storyteller: "{text:Wish}"'
            : '{actor}向说书人许愿：「{text:愿望内容}」',
          steps: [
            {
              kind: 'template',
              id: 'wizard-wish-text',
              title: isEn ? 'Wish text' : '愿望内容',
              template: isEn
                ? '{actor} made a wish to the Storyteller: "{text:Wish}"'
                : '{actor}向说书人许愿：「{text:愿望内容}」',
            },
            {
              kind: 'branch',
              id: 'wizard-wish-outcome',
              title: isEn ? 'Wish result' : '愿望结果',
              prompt: isEn
                ? 'Choose whether the wish was granted'
                : '选择愿望实现情况',
              branches: [
                {
                  id: 'granted-with-clue',
                  label: isEn
                    ? 'Granted (with price/clue)'
                    : '已实现并记录代价/线索',
                  template: isEn
                    ? 'the wish was granted, with price/clue: {text:Price and clue}'
                    : '愿望已实现，伴随代价/线索：{text:代价与线索}',
                },
                {
                  id: 'granted-pending',
                  label: isEn
                    ? 'Granted (price/clue pending)'
                    : '已实现（暂未公布代价/线索）',
                  template: isEn
                    ? 'the wish was granted'
                    : '愿望已实现',
                },
                {
                  id: 'rejected',
                  label: isEn ? 'Rejected' : '被说书人拒绝',
                  template: isEn
                    ? 'but the wish was rejected by the Storyteller'
                    : '但愿望被说书人拒绝',
                },
              ],
            },
          ],
        }),
        makeCuratedActionSuggestion({
          id: 'curated-wizard-clue',
          label: isEn
            ? 'Record later wish price or clue'
            : '记录愿望的后续代价或线索',
          hint: isEn
            ? 'Log any delayed price or public clue linked to the Wizard wish'
            : '记录后续公布或触发的巫师愿望代价与线索',
          badge: isEn ? 'Follow-up' : '后续记录',
          icon: 'choose',
          timingOverride: ['passive'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'Due to {actor}\'s wish, the Storyteller revealed/triggered price & clue: {text:Price or clue}'
            : '因{actor}的愿望，说书人公布/触发代价与线索：{text:代价或线索内容}',
        }),
      ]
    },
  },

  // 25. 亡魂 (Wraith)
  {
    id: 'wraith',
    edition: 'exp',
    mechanics: { timing: ['every-night', 'day'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-wraith-wake',
          label: isEn ? 'Open eyes at night' : '夜晚睁眼观察',
          hint: isEn
            ? 'Every night (not once per game); choose waking with evil or peeking independently'
            : '每晚可用（非每局限一次）；记录随邪恶唤醒或自主睁眼观察',
          badge: isEn ? 'Night · Branch' : '每晚 · 分支',
          icon: 'learn',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} woke along with other evil players to watch at night'
            : '{actor}在夜晚随其他邪恶玩家一同被唤醒并睁眼观察',
          steps: [
            {
              kind: 'branch',
              id: 'wraith-wake-mode',
              title: isEn ? 'Wake mode' : '睁眼方式',
              prompt: isEn
                ? 'Choose how Wraith watched tonight'
                : '选择亡魂今晚的观察方式',
              branches: [
                {
                  id: 'with-evil',
                  label: isEn
                    ? 'Woke with other evil players'
                    : '随其他邪恶玩家一同唤醒',
                  template: isEn
                    ? '{actor} woke along with other evil players to watch at night'
                    : '{actor}在夜晚随其他邪恶玩家一同被唤醒并睁眼观察',
                },
                {
                  id: 'peek-alone',
                  label: isEn
                    ? 'Peeked independently'
                    : '自主睁眼观察场上动向',
                  template: isEn
                    ? '{actor} chose to open eyes independently at night'
                    : '{actor}在夜晚自主睁眼观察场上动向',
                },
              ],
            },
          ],
        }),
        makeCuratedActionSuggestion({
          id: 'curated-wraith-optional-mad-kill',
          label: isEn
            ? 'Optional rule: kill player mad as Wraith'
            : '可选规则：疯狂指认亡魂者死亡（每局限一次）',
          hint: isEn
            ? 'Once per game optional rule; auto-marks target dead'
            : '可选规则（每局限一次）；同步记疯狂指认亡魂的玩家死亡',
          badge: isEn ? 'Once · Day' : '限次 · 白天',
          icon: 'death-revive',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          oncePerGame: true,
          statusEffect: { target: 'target', kind: 'dead' },
          template: isEn
            ? '{target:Mad player} was mad that {actor} is @Wraith (optional rule); {target} died'
            : '{target:疯狂玩家}疯狂地证明{actor}是@亡魂（可选规则触发），{target}死亡了',
        }),
      ]
    },
  },

  // 26. 限 (Xaan)
  {
    id: 'xaan',
    edition: 'exp',
    mechanics: { timing: ['every-night', 'day', 'setup'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-xaan-poison-all',
          label: isEn
            ? 'Xaan night: poison all Townsfolk'
            : '大限将至（当晚所有镇民中毒至黄昏）',
          hint: isEn
            ? 'Once per game; auto-marks all Townsfolk poisoned on the round table'
            : '限次一键触发，自动联动圆桌全体镇民中毒',
          badge: isEn ? 'Once · Night' : '限次 · 每晚',
          icon: 'choose',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          oncePerGame: true,
          isStatic: true,
          template: isEn
            ? 'Due to {actor}, Xaan night triggered; Townsfolk became poisoned until dusk'
            : '因{actor}能力，「大限将至」触发，镇民们中毒了（持续至下个黄昏）',
        }),
        makeCuratedActionSuggestion({
          id: 'curated-xaan-dusk-clear',
          label: isEn
            ? 'Dusk: clear Xaan poison from Townsfolk'
            : '黄昏解除「大限将至」镇民中毒',
          hint: isEn
            ? 'One-click dusk cleanup; auto-clears poisoned from all Townsfolk'
            : '一键解除全体镇民的「大限将至」中毒状态',
          badge: isEn ? '1-Click · Day' : '一键 · 白天',
          icon: 'choose',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          isStatic: true,
          template: isEn
            ? 'At dusk, {actor}\'s Xaan night ended; Townsfolk recovered from poison'
            : '黄昏到来，{actor}的「大限将至」结束，镇民们不再中毒',
        }),
        makeCuratedActionSuggestion({
          id: 'curated-xaan-setup',
          label: isEn
            ? 'Setup: record initial Outsider count (night X)'
            : '开局设定初始外来者数量（决定大限之夜 X）',
          hint: isEn
            ? 'Log initial Outsider count to track which night triggers Xaan'
            : '开局记录初始外来者人数以便追踪大限将至触发夜晚',
          badge: isEn ? 'Setup' : '开局设定',
          icon: 'learn',
          timingOverride: ['setup'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} is in play; initial Outsider count is {number:Initial Outsiders} (Xaan triggers on night X)'
            : '{actor}在场，本局初始外来者数量为 {number:初始外来者数} 名（将于第 X 晚触发「大限将至」）',
        }),
      ]
    },
  },
]
