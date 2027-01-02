import {
  makeCuratedActionSuggestion,
  type CuratedRoleSpec,
} from './shared'

export const EXPERIMENTAL_DEMONS_TRAVELERS_CURATED_SPECS: readonly CuratedRoleSpec[] = [
  // =========================================================================
  // 一、实验性角色 · 恶魔 (1–10)
  // =========================================================================

  // 1. 哈迪寂亚 (Al-Hadikhia)
  {
    id: 'alhadikhia',
    edition: 'exp',
    mechanics: { timing: ['other-nights'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      const makeChoiceStep = (idx: 1 | 2 | 3) => ({
        kind: 'branch' as const,
        id: `alh-p${idx}`,
        title: isEn ? `Player ${idx} choice` : `第 ${idx} 名玩家选择`,
        prompt: isEn
          ? `Did player ${idx} choose to live or die?`
          : `选择第 ${idx} 名玩家的生死决定`,
        branches: [
          {
            id: 'live',
            label: isEn ? 'Live (survive / revive)' : '生（存活/复活）',
            template: isEn
              ? `{target${idx}} chose to live (alive/revived)`
              : `{target${idx}}选择了生（存活/复活）`,
            statusEffect: { target: 'target' as const, kind: 'revived' as const },
          },
          {
            id: 'die',
            label: isEn ? 'Die' : '死（同步记死亡）',
            template: isEn
              ? `{target${idx}} chose to die; {target${idx}} died`
              : `{target${idx}}选择了死，{target${idx}}死亡了`,
            statusEffect: { target: 'target' as const, kind: 'dead' as const },
          },
        ],
      })
      return [
        makeCuratedActionSuggestion({
          id: 'curated-alhadikhia-choose',
          label: isEn
            ? 'Choose 3 players & resolve live/die choices'
            : '选择 3 名玩家并依次结算生死（含复活与全活全死）',
          hint: isEn
            ? '5-step pipeline: ordered picks, each live/die choice, then all-live-all-die check'
            : '五步管道：按顺序选 3 人 → 逐人记生/死（可复活）→ 结算三人均存活则全员死亡',
          badge: isEn ? 'N2+ · 5-Step' : '次夜起 · 五步',
          icon: 'death-revive',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} chose {target1:Player 1}, {target2:Player 2}, and {target3:Player 3} (announced in order)'
            : '{actor}选择了{target1:玩家1}、{target2:玩家2}、{target3:玩家3}（全体玩家得知目标顺序）',
          steps: [
            {
              kind: 'template',
              id: 'alh-targets',
              title: isEn ? 'Choose 3 players (ordered)' : '按顺序选择 3 名玩家',
              template: isEn
                ? '{actor} chose {target1:Player 1}, {target2:Player 2}, and {target3:Player 3} (announced in order)'
                : '{actor}选择了{target1:玩家1}、{target2:玩家2}、{target3:玩家3}（全体玩家得知目标顺序）',
            },
            makeChoiceStep(1),
            makeChoiceStep(2),
            makeChoiceStep(3),
            {
              kind: 'branch',
              id: 'alh-all-live',
              title: isEn ? 'All-live check' : '全员存活结算',
              prompt: isEn
                ? 'Are all 3 players alive after resolving?'
                : '三人选择结算后是否全部处于存活状态',
              branches: [
                {
                  id: 'normal',
                  label: isEn ? 'Not all 3 alive' : '非三人均存活',
                  template: isEn
                    ? 'resolution complete (not all 3 alive)'
                    : '结算完成（非三人均存活）',
                },
                {
                  id: 'all-live-die',
                  label: isEn
                    ? 'All 3 alive (all 3 die)'
                    : '三人均存活（全员同步死亡）',
                  template: isEn
                    ? 'as all 3 lived, {target1}, {target2}, and {target3} died'
                    : '因三人均存活，{target1}、{target2}、{target3}死亡了',
                  statusEffect: { target: 'target', kind: 'dead' },
                },
              ],
            },
          ],
        }),
        {
          id: 'choose-players',
          label: isEn
            ? 'Choose 3 players (quick note)'
            : '仅选择 3 名玩家（醉酒/中毒或简记）',
          hint: isEn
            ? 'Quick target log without life/death status updates'
            : '醉酒/中毒或快速记录时仅记录选中的 3 名玩家',
          icon: 'choose',
          badge: isEn ? 'Direct' : '直达',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          action: { kind: 'choose-players', expectedCount: 3 },
        },
      ]
    },
  },

  // 2. 卡扎力 (Kazali)
  {
    id: 'kazali',
    edition: 'exp',
    mechanics: { timing: ['first-night', 'other-nights', 'setup'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      const buildMinionBranch = (count: number) => {
        const rows = Array.from({ length: count }, (_, idx) => {
          const n = idx + 1
          return isEn
            ? `{target${n}:Player ${n}} is now Evil {role${n}:Minion ${n}}`
            : `{target${n}:玩家${n}}现在是邪恶阵营的{role${n}:爪牙${n}}`
        })
        const template =
          count === 1
            ? isEn
              ? `{actor} assigned Minions on Night 1: ${rows[0]}`
              : `{actor}首夜指派爪牙，${rows[0]}`
            : isEn
              ? `{actor} assigned Minions on Night 1:\n${rows.join('\n')}`
              : `{actor}首夜指派爪牙：\n${rows.join('\n')}`
        return {
          id: `minions-${count}`,
          label: isEn
            ? `Assign ${count} Minion${count === 1 ? '' : 's'}`
            : `指派 ${count} 名邪恶爪牙`,
          template,
        }
      }
      return [
        {
          id: 'choose-then-death',
          label: isEn ? 'Kill 1 player (Night 2+)' : '每晚*选择 1 名玩家（同步记死亡）',
          hint: isEn
            ? 'Choose 1 target to kill and mark dead automatically'
            : '除首夜外每晚选择 1 名玩家并同步标记死亡',
          icon: 'death-revive',
          badge: isEn ? 'N2+ · Kill' : '次夜起 · 击杀',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-players',
            expectedCount: 1,
            followUp: { kind: 'target-died' },
          },
        },
        makeCuratedActionSuggestion({
          id: 'curated-kazali-minions',
          label: isEn
            ? 'Night 1: choose players to become evil Minions'
            : '首夜指定玩家变为邪恶爪牙',
          hint: isEn
            ? 'Supports 1–3 Minions and updates role + Evil alignment automatically'
            : '支持 1–3 名玩家并同步更新其角色与邪恶阵营',
          badge: isEn ? 'N1 · Branch' : '首夜 · 分支',
          icon: 'role-change',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          template: buildMinionBranch(1).template,
          steps: [
            {
              kind: 'branch',
              id: 'kazali-minion-count',
              title: isEn ? 'Minion count' : '爪牙人数',
              prompt: isEn
                ? 'Choose how many Minions Kazali assigns'
                : '选择卡扎力首夜指派的爪牙人数',
              branches: [
                buildMinionBranch(1),
                buildMinionBranch(2),
                buildMinionBranch(3),
              ],
            },
          ],
        }),
        makeCuratedActionSuggestion({
          id: 'curated-kazali-setup',
          label: isEn
            ? 'Setup: adjust Outsider count (-? to +?)'
            : '开局调整外来者数量（-? 至 +?）',
          hint: isEn
            ? 'Record any custom Outsider count adjustment during setup'
            : '记录开局阶段对外来者数量的任意增减调整',
          badge: isEn ? 'Setup' : '开局设定',
          icon: 'choose',
          timingOverride: ['setup'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} is in play; Outsider adjustment: {text:Adjustment note}'
            : '{actor}在场，开局调整外来者数量：{text:调整说明}',
        }),
      ]
    },
  },

  // 3. 军团 (Legion)
  {
    id: 'legion',
    edition: 'exp',
    mechanics: { timing: ['other-nights', 'day', 'first-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-legion-kill',
          label: isEn
            ? 'Night 2+: Storyteller decides death'
            : '每晚*说书人决定死亡',
          hint: isEn
            ? 'Choose 1 killed player or record a quiet night'
            : '选择 1 名死亡玩家（同步记死亡）或记录平安夜',
          badge: isEn ? 'N2+ · Branch' : '次夜起 · 分支',
          icon: 'death-revive',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'Due to {actor}, Storyteller killed {target:Killed player}; {target} died'
            : '因{actor}能力，说书人令{target:死亡玩家}死亡了',
          steps: [
            {
              kind: 'branch',
              id: 'legion-night-result',
              title: isEn ? 'Night result' : '夜晚结果',
              prompt: isEn
                ? 'Choose whether a player dies tonight'
                : '选择今晚是否造成死亡',
              branches: [
                {
                  id: 'kill-one',
                  label: isEn ? '1 player dies' : '指定 1 人死亡',
                  template: isEn
                    ? 'Due to {actor}, Storyteller killed {target:Killed player}; {target} died'
                    : '因{actor}能力，说书人令{target:死亡玩家}死亡了',
                  statusEffect: { target: 'target', kind: 'dead' },
                },
                {
                  id: 'no-death',
                  label: isEn ? 'Quiet night (no deaths)' : '平安夜（无人死亡）',
                  template: isEn
                    ? 'No deaths from @Legion tonight'
                    : '今晚@军团未造成死亡',
                },
              ],
            },
          ],
        }),
        makeCuratedActionSuggestion({
          id: 'curated-legion-invalid-vote',
          label: isEn
            ? 'Vote failed (only evil voted)'
            : '白天仅邪恶投票，判定投票无效',
          hint: isEn
            ? 'Logs the vote tally as 0 when only evil players voted'
            : '记录因仅邪恶玩家投票导致本次提名计为 0 票',
          badge: isEn ? 'Day' : '白天',
          icon: 'choose',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'Only evil players voted on {target:Nominee}; due to @Legion, the vote failed (0 votes)'
            : '对{target:被提名玩家}的提名仅有邪恶玩家投票，因@军团能力本次投票无效（记为 0 票）',
        }),
        makeCuratedActionSuggestion({
          id: 'curated-legion-n1',
          label: isEn ? 'Night 1: Legion players meet' : '首夜军团互认',
          hint: isEn
            ? 'One-click Night 1 mutual recognition note'
            : '首夜一键记录所有军团玩家唤醒互认',
          badge: isEn ? '1-Click · N1' : '一键 · 首夜',
          icon: 'learn',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          isStatic: true,
          template: isEn
            ? 'On Night 1, all @Legion players woke to recognize each other'
            : '首夜所有@军团玩家唤醒互认',
        }),
      ]
    },
  },

  // 4. 利维坦 (Leviathan) — 吸收修订：首次善良被处决分支去掉「游戏继续」
  {
    id: 'leviathan',
    edition: 'exp',
    mechanics: { timing: ['day'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-leviathan-announce',
          label: isEn
            ? 'Announce Leviathan day (Day 1–5)'
            : '公开播报利维坦在场（第 1–5 天）',
          hint: isEn
            ? 'Pick the current day number announced publicly'
            : '选择当前公开播报的利维坦天数（第一天至第五天）',
          badge: isEn ? 'Day' : '白天',
          icon: 'learn',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'Storyteller announced @Leviathan is in play: {choice:Day=Day 1|Day 2|Day 3|Day 4|Day 5}'
            : '说书人向全体玩家宣布：@利维坦在场，今天是{choice:天数=第一天|第二天|第三天|第四天|第五天}',
        }),
        makeCuratedActionSuggestion({
          id: 'curated-leviathan-good-executed',
          label: isEn
            ? 'Good player executed (mark or Evil wins)'
            : '善良玩家被处决（标记或邪恶获胜）',
          hint: isEn
            ? 'First good execution places reminder; second triggers Evil team wins'
            : '同步记善良玩家死于处决；第 1 次放标记，多于 1 名触发邪恶阵营获胜',
          badge: isEn ? 'Day · 2-Step' : '白天 · 二步',
          icon: 'death-revive',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{target:Executed good player} was executed and died'
            : '{target:被处决善良玩家}死于处决',
          steps: [
            {
              kind: 'template',
              id: 'leviathan-exec-target',
              title: isEn ? 'Executed good player' : '被处决善良玩家',
              template: isEn
                ? '{target:Executed good player} was executed and died'
                : '{target:被处决善良玩家}死于处决',
              statusEffect: { target: 'target', kind: 'dead' },
            },
            {
              kind: 'branch',
              id: 'leviathan-exec-count',
              title: isEn ? 'Count check' : '次数判定',
              prompt: isEn
                ? 'Select whether this is the 1st or 2nd+ good execution'
                : '选择本次善良被处决的累计次数',
              branches: [
                {
                  id: 'first-good',
                  label: isEn
                    ? '1st good execution ("Good player executed")'
                    : '首次善良被处决（放置标记）',
                  template: isEn
                    ? '"Good player executed" placed'
                    : '放置「善良被处决」标记',
                },
                {
                  id: 'second-good-wins',
                  label: isEn
                    ? 'More than 1 good executed (Evil wins)'
                    : '多于一名善良被处决（邪恶阵营获胜）',
                  template: isEn
                    ? 'more than 1 good player was executed; due to {actor}, Evil team wins'
                    : '多于一名善良玩家被处决，因{actor}能力，邪恶阵营获胜',
                },
              ],
            },
          ],
        }),
        makeCuratedActionSuggestion({
          id: 'curated-leviathan-day5-win',
          label: isEn
            ? 'Day 5 ended (Evil team wins)'
            : '第五个白天结束（邪恶阵营获胜）',
          hint: isEn
            ? 'One-click Day 5 win condition from Leviathan ability text'
            : '一键记录第五个白天结束触发邪恶阵营获胜',
          badge: isEn ? '1-Click · Win' : '一键 · 结局',
          icon: 'death-revive',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          isStatic: true,
          template: isEn
            ? 'Day 5 ended; due to {actor}, Evil team wins'
            : '第五个白天结束，因{actor}能力，邪恶阵营获胜',
        }),
      ]
    },
  },

  // 5. 小怪宝 (Lil' Monsta) — 首夜跳过爪牙信息与恶魔信息环节，并保留开局 +1 爪牙记录
  {
    id: 'lilmonsta',
    edition: 'exp',
    mechanics: { timing: ['every-night', 'setup'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-lilmonsta-babysit',
          label: isEn
            ? 'Minions pick who babysits Lil\' Monsta'
            : '每晚爪牙选择照看小怪宝的玩家（标记「是恶魔」）',
          hint: isEn
            ? 'Select the player holding Lil\' Monsta tonight'
            : '选出今晚照看小怪宝并被当作恶魔的玩家',
          badge: isEn ? 'Every Night' : '每晚',
          icon: 'choose',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'Minions chose {target:Babysitter} to babysit @Lil\' Monsta ("Is the Demon" placed)'
            : '爪牙们决定由{target:照看玩家}照看@小怪宝（放置「是恶魔」标记）',
        }),
        makeCuratedActionSuggestion({
          id: 'curated-lilmonsta-skip-info',
          label: isEn
            ? 'Night 1: skip Minion & Demon info'
            : '首夜跳过爪牙信息与恶魔信息',
          hint: isEn
            ? 'One-click log skipping Minion info and Demon info on Night 1'
            : '首夜一键记录因小怪宝在场跳过爪牙信息与恶魔信息环节',
          badge: isEn ? '1-Click · N1' : '一键 · 首夜',
          icon: 'learn',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          isStatic: true,
          template: isEn
            ? 'On Night 1, due to @Lil\' Monsta, Minion info and Demon info are skipped'
            : '首夜因@小怪宝在场，跳过爪牙信息与恶魔信息环节',
        }),
        makeCuratedActionSuggestion({
          id: 'curated-lilmonsta-kill',
          label: isEn
            ? 'Night 2+: Storyteller decides death'
            : '每晚*说书人决定死亡',
          hint: isEn
            ? 'Choose 1 killed player or record a quiet night'
            : '选择 1 名死亡玩家（同步记死亡）或记录平安夜',
          badge: isEn ? 'N2+ · Branch' : '次夜起 · 分支',
          icon: 'death-revive',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'Due to @Lil\' Monsta, Storyteller killed {target:Killed player}; {target} died'
            : '因@小怪宝能力，说书人令{target:死亡玩家}死亡了',
          steps: [
            {
              kind: 'branch',
              id: 'lilmonsta-night-result',
              title: isEn ? 'Night result' : '夜晚结果',
              prompt: isEn
                ? 'Choose whether a player dies tonight'
                : '选择今晚是否造成死亡',
              branches: [
                {
                  id: 'kill-one',
                  label: isEn ? '1 player dies' : '指定 1 人死亡',
                  template: isEn
                    ? 'Due to @Lil\' Monsta, Storyteller killed {target:Killed player}; {target} died'
                    : '因@小怪宝能力，说书人令{target:死亡玩家}死亡了',
                  statusEffect: { target: 'target', kind: 'dead' },
                },
                {
                  id: 'no-death',
                  label: isEn ? 'Quiet night (no deaths)' : '平安夜（无人死亡）',
                  template: isEn
                    ? 'No deaths from @Lil\' Monsta tonight'
                    : '今晚@小怪宝未造成死亡',
                },
              ],
            },
          ],
        }),
        makeCuratedActionSuggestion({
          id: 'curated-lilmonsta-setup',
          label: isEn
            ? 'Setup: +1 Minion (skip N1 evil info)'
            : '开局标记（+1 爪牙，首夜跳过爪牙与恶魔信息）',
          hint: isEn
            ? 'One-click setup marker for +1 Minion and skipping Night 1 Minion & Demon info'
            : '开局一键记录小怪宝增加 1 名爪牙，并跳过首夜爪牙信息与恶魔信息环节',
          badge: isEn ? 'Setup' : '开局标记',
          icon: 'choose',
          timingOverride: ['setup'],
          worksWhileDeadOverride: false,
          isStatic: true,
          template: isEn
            ? '@Lil\' Monsta is in play (+1 Minion; skip Minion & Demon info on Night 1)'
            : '@小怪宝在场（+1 爪牙，首夜跳过爪牙信息与恶魔信息环节）',
        }),
      ]
    },
  },

  // 6. 痢蛭 (Lleech) — 吸收用户 6 号纠偏：宿主死亡分支不写死善良阵营获胜
  {
    id: 'lleech',
    edition: 'exp',
    mechanics: { timing: ['first-night', 'other-nights', 'day'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-then-poison',
          label: isEn
            ? 'Choose host (Night 1, poisoned)'
            : '选择 1 名玩家（同步记中毒）',
          hint: isEn
            ? 'First night only; marks the chosen host poisoned'
            : '首个夜晚选择一名存活宿主并同步标记中毒',
          icon: 'choose',
          badge: isEn ? 'N1 · Poison' : '首夜 · 宿主',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-players',
            expectedCount: 1,
            followUp: { kind: 'target-poisoned' },
          },
        },
        {
          id: 'choose-then-death',
          label: isEn
            ? 'Kill 1 player (Night 2+)'
            : '选择 1 名玩家（同步记死亡）',
          hint: isEn
            ? 'Other nights kill; marks target dead automatically'
            : '除首夜外每晚选择 1 名玩家并同步标记死亡',
          icon: 'death-revive',
          badge: isEn ? 'N2+ · Kill' : '次夜起 · 击杀',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-players',
            expectedCount: 1,
            followUp: { kind: 'target-died' },
          },
        },
        makeCuratedActionSuggestion({
          id: 'curated-lleech-host-rule',
          label: isEn
            ? 'Host alive (survive) / Host died (Lleech dies)'
            : '宿主存活免死 / 宿主死亡连带死亡',
          hint: isEn
            ? 'Surviving execution does not mark Lleech dead; host death kills Lleech without forcing game over'
            : '宿主存活免死不标死亡；宿主死亡连带痢蛭死亡（不写死胜负，兼容红唇女郎等接任）',
          badge: isEn ? 'Day · Branch' : '白天 · 分支',
          icon: 'death-revive',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} was executed but did not die while their host lives'
            : '{actor}被处决，但因宿主仍存活并未死亡',
          steps: [
            {
              kind: 'branch',
              id: 'lleech-host-outcome',
              title: isEn ? 'Host status' : '宿主状态',
              prompt: isEn
                ? 'Choose the host survival outcome'
                : '选择宿主存活或死亡引发的结果',
              branches: [
                {
                  id: 'host-alive-survive',
                  label: isEn
                    ? 'Host alive (Lleech survives execution)'
                    : '宿主存活（被处决免死）',
                  template: isEn
                    ? '{actor} was executed but did not die while their host lives'
                    : '{actor}被处决，但因宿主仍存活并未死亡',
                },
                {
                  id: 'host-died-lleech-dies',
                  label: isEn
                    ? 'Host died (Lleech dies immediately)'
                    : '宿主死亡（痢蛭随之立即死亡）',
                  template: isEn
                    ? 'Lleech host {target:Host player} died; {actor} died immediately'
                    : '痢蛭宿主{target:宿主玩家}死亡，{actor}随之立即死亡',
                  statusEffect: { target: 'actor', kind: 'dead' },
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 7. 堤丰之首 (Lord of Typhon)
  {
    id: 'lordoftyphon',
    edition: 'exp',
    mechanics: { timing: ['first-night', 'other-nights', 'setup'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      const buildNeighborBranch = (count: number) => {
        const rows = Array.from({ length: count }, (_, idx) => {
          const n = idx + 1
          return isEn
            ? `{target${n}:Neighbor ${n}} is now Evil {role${n}:Minion ${n}}`
            : `邻座{target${n}:邻座玩家${n}}现在是邪恶阵营的{role${n}:爪牙${n}}`
        })
        const template =
          count === 1
            ? isEn
              ? `Due to {actor}, ${rows[0]}`
              : `受{actor}能力影响，${rows[0]}`
            : isEn
              ? `Due to {actor}:\n${rows.join('\n')}`
              : `受{actor}能力影响：\n${rows.join('\n')}`
        return {
          id: `neighbors-${count}`,
          label: isEn
            ? `Turn ${count} neighbor${count === 1 ? '' : 's'} into Minions`
            : `转化 ${count} 名邻座为邪恶爪牙`,
          template,
        }
      }
      return [
        {
          id: 'choose-then-death',
          label: isEn ? 'Kill 1 player (Night 2+)' : '每晚*选择 1 名玩家（同步记死亡）',
          hint: isEn
            ? 'Choose 1 target to kill and mark dead automatically'
            : '除首夜外每晚选择 1 名玩家并同步标记死亡',
          icon: 'death-revive',
          badge: isEn ? 'N2+ · Kill' : '次夜起 · 击杀',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-players',
            expectedCount: 1,
            followUp: { kind: 'target-died' },
          },
        },
        makeCuratedActionSuggestion({
          id: 'curated-typhon-minions',
          label: isEn
            ? 'Night 1: turn neighbors into evil Minions'
            : '首夜将邻座玩家转化为邪恶爪牙',
          hint: isEn
            ? 'Supports 1–4 neighbors (+1 Minion) and updates role + Evil alignment'
            : '支持 1–4 名邻座玩家并同步更新其角色与邪恶阵营',
          badge: isEn ? 'N1 · Branch' : '首夜 · 分支',
          icon: 'role-change',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          template: buildNeighborBranch(1).template,
          steps: [
            {
              kind: 'branch',
              id: 'typhon-minion-count',
              title: isEn ? 'Neighbor count' : '转化人数',
              prompt: isEn
                ? 'Choose how many neighbors turn into Minions'
                : '选择首夜转化为邪恶爪牙的邻座人数',
              branches: [
                buildNeighborBranch(1),
                buildNeighborBranch(2),
                buildNeighborBranch(3),
                buildNeighborBranch(4),
              ],
            },
          ],
        }),
        makeCuratedActionSuggestion({
          id: 'curated-typhon-setup',
          label: isEn
            ? 'Setup: evil line, +1 Minion & Outsiders'
            : '开局标记（邪恶邻座成排、+1 爪牙与外来者调整）',
          hint: isEn
            ? 'Record setup line arrangement and Outsider count adjustment'
            : '记录邪恶成排、增加 1 名爪牙及外来者数量调整',
          badge: isEn ? 'Setup' : '开局设定',
          icon: 'choose',
          timingOverride: ['setup'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} is in play (evil in a line, +1 Minion, Outsider adjustment: {text:Adjustment note})'
            : '{actor}在场（邪恶角色全部邻座、+1 爪牙，外来者调整：{text:调整说明}）',
        }),
      ]
    },
  },

  // 8. 奥赫 (Ojo)
  {
    id: 'ojo',
    edition: 'exp',
    mechanics: { timing: ['other-nights'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-role',
          label: isEn
            ? 'Choose role (kill holder if in play)'
            : '选择角色（在场时同步记死亡）',
          hint: isEn
            ? 'Auto-checks whether the chosen role is in play and marks holder dead'
            : '自动校验所选角色是否在场，在场时同步标记持有者死亡',
          icon: 'death-revive',
          badge: isEn ? 'Conditional' : '条件生效',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-role',
            gainAbilityAfter: false,
            inPlayFollowUp: 'holder-death',
            condition: {
              kind: 'role-in-play',
              label: isEn ? 'chosen character is in play' : '所选角色在场',
            },
          },
        },
        makeCuratedActionSuggestion({
          id: 'curated-ojo-miss-kill',
          label: isEn
            ? 'Role not in play: Storyteller chooses deaths'
            : '所选角色不在场（说书人指定死亡）',
          hint: isEn
            ? 'Multi-select arbitrary deaths or log a quiet night when chosen role is out of play'
            : '所选角色不在场时，多选说书人指定的死亡玩家或记录平安夜',
          badge: isEn ? 'N2+ · Branch' : '次夜起 · 分支',
          icon: 'death-revive',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} chose not-in-play {role:Chosen role}; Storyteller killed {players:Killed players}; {players} died'
            : '{actor}选择了不在场的{role:所选角色}，说书人决定{players:死亡玩家}死亡了',
          steps: [
            {
              kind: 'branch',
              id: 'ojo-miss-outcome',
              title: isEn ? 'Storyteller ruling' : '说书人裁决',
              prompt: isEn
                ? 'Choose killed players or a quiet night'
                : '选择不在场时的说书人击杀结果',
              branches: [
                {
                  id: 'pick-deaths',
                  label: isEn
                    ? 'Kill selected players'
                    : '指定玩家死亡（可多选）',
                  template: isEn
                    ? '{actor} chose not-in-play {role:Chosen role}; Storyteller killed {players:Killed players}; {players} died'
                    : '{actor}选择了不在场的{role:所选角色}，说书人决定{players:死亡玩家}死亡了',
                  statusEffect: { target: 'target', kind: 'dead' },
                },
                {
                  id: 'quiet-night',
                  label: isEn ? 'Quiet night (no deaths)' : '平安夜（今晚无人死亡）',
                  template: isEn
                    ? '{actor} chose not-in-play {role:Chosen role}; Storyteller decided no one dies tonight'
                    : '{actor}选择了不在场的{role:所选角色}，说书人决定今晚无人死亡',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 9. 暴乱 (Riot) — 吸收用户 9 号纠偏：去掉原③，且①不写死胜负
  {
    id: 'riot',
    edition: 'exp',
    mechanics: { timing: ['day', 'other-nights'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-riot-nominate-kill',
          label: isEn
            ? 'Riot day: nominee dies immediately'
            : '暴乱日提名即死',
          hint: isEn
            ? 'Select the nominated player and mark dead automatically'
            : '选出暴乱日被提名的玩家并同步标记死亡',
          badge: isEn ? 'Day · Kill' : '白天 · 处死',
          icon: 'death-revive',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          statusEffect: { target: 'target', kind: 'dead' },
          template: isEn
            ? '{target:Nominee} was nominated on Riot day; {target} died'
            : '{target:被提名玩家}在暴乱日被提名，{target}死亡了',
        }),
        makeCuratedActionSuggestion({
          id: 'curated-riot-turn-minions',
          label: isEn
            ? 'Day 3: all Minions become Riot'
            : '第三天所有爪牙变为暴乱',
          hint: isEn
            ? 'One-click group transform for all Minions or pick specific players'
            : '支持群体一键将所有爪牙变为暴乱，或指定多名玩家转换',
          badge: isEn ? 'Once · Day 3' : '限次 · 第3天',
          icon: 'role-change',
          timingOverride: ['day', 'other-nights'],
          worksWhileDeadOverride: false,
          oncePerGame: true,
          template: isEn
            ? 'On day 3, Minions became @Riot'
            : '第三个白天到来，爪牙们现在是@暴乱',
          steps: [
            {
              kind: 'branch',
              id: 'riot-turn-mode',
              title: isEn ? 'Transform mode' : '转换方式',
              prompt: isEn
                ? 'Choose group or manual player selection'
                : '选择群体转换或手动多选玩家',
              branches: [
                {
                  id: 'all-minions',
                  label: isEn ? 'All Minions become Riot' : '群体一键：爪牙们变为暴乱',
                  template: isEn
                    ? 'On day 3, Minions became @Riot'
                    : '第三个白天到来，爪牙们现在是@暴乱',
                },
                {
                  id: 'pick-minions',
                  label: isEn ? 'Select specific players' : '指定多名玩家变为暴乱',
                  template: isEn
                    ? '{players:Minion players} became @Riot'
                    : '{players:爪牙玩家}现在是@暴乱',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 10. 牙噶巴卜 (Yaggababble)
  {
    id: 'yaggababble',
    edition: 'exp',
    mechanics: { timing: ['first-night', 'day', 'other-nights'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-yaggababble-phrase',
          label: isEn ? 'Night 1: learn secret phrase' : '首夜得知秘密短语',
          hint: isEn
            ? 'Record the secret phrase shown to Yaggababble'
            : '记录首夜向牙噶巴卜展示的秘密短语',
          badge: isEn ? 'N1' : '首夜',
          icon: 'learn',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} learned the secret phrase: "{text:Secret phrase}"'
            : '{actor}得知秘密短语：「{text:秘密短语}」',
        }),
        makeCuratedActionSuggestion({
          id: 'curated-yaggababble-said',
          label: isEn
            ? 'Day: secret phrase spoken count'
            : '白天公开说出秘密短语',
          hint: isEn
            ? 'Record how many times the secret phrase was spoken today'
            : '记录白天公开说出秘密短语的累计次数',
          badge: isEn ? 'Day' : '白天',
          icon: 'choose',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} publicly said the secret phrase today (count: {number:Times spoken})'
            : '{actor}在白天公开说出了秘密短语（累计 {number:说出次数} 次）',
        }),
        makeCuratedActionSuggestion({
          id: 'curated-yaggababble-kill',
          label: isEn
            ? 'Kill players from secret phrase'
            : '因说出秘密短语造成玩家死亡',
          hint: isEn
            ? 'Multi-select killed players and mark dead automatically'
            : '多选因秘密短语死亡的玩家并同步标记死亡',
          badge: isEn ? 'Kill' : '击杀',
          icon: 'death-revive',
          timingOverride: ['day', 'other-nights'],
          worksWhileDeadOverride: false,
          statusEffect: { target: 'target', kind: 'dead' },
          template: isEn
            ? 'Due to {actor}\'s secret phrase, {players:Killed players} died'
            : '因{actor}说出秘密短语，{players:死亡玩家}死亡了',
        }),
      ]
    },
  },

  // =========================================================================
  // 二、旅行者 (11–28) 与彩蛋外来者 (29)
  // =========================================================================

  // 11. 学徒 (Apprentice)
  {
    id: 'apprentice',
    edition: 'traveler',
    mechanics: { timing: ['first-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'gain-ability',
          label: isEn
            ? 'Gain Townsfolk / Minion ability'
            : '获得镇民 / 爪牙能力',
          hint: isEn
            ? 'Pick the gained role; its quick actions attach automatically'
            : '点选首夜获得的能力（善良镇民 / 邪恶爪牙），快捷操作自动挂载',
          icon: 'gain-ability',
          badge: isEn ? 'Direct · N1' : '直达 · 首夜',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          action: { kind: 'gain-ability' },
        },
      ]
    },
  },

  // 12. 咖啡师 (Barista)
  {
    id: 'barista',
    edition: 'traveler',
    mechanics: { timing: ['every-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-barista-effect',
          label: isEn
            ? 'Apply Barista effect (sober & healthy / twice)'
            : '每晚二选一施加咖啡师效果（目标得知）',
          hint: isEn
            ? 'Effect 1 clears both drunk and poisoned on the target until dusk'
            : '效果 1 同步解除目标醉酒与中毒；效果 2 记录行动两次直至下个黄昏',
          badge: isEn ? 'Night · Branch' : '每晚 · 分支',
          icon: 'choose',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'Due to {actor}, {target:Target player} sobered up and {target} recovered from poison ("Sober & Healthy" until dusk)'
            : '受{actor}能力影响，{target:目标玩家}恢复清醒，{target}恢复健康（放置「清醒且健康」标记，得知正确信息直至下个黄昏）',
          steps: [
            {
              kind: 'branch',
              id: 'barista-choice',
              title: isEn ? 'Effect chosen' : '选择效果',
              prompt: isEn
                ? 'Choose Sober & Healthy or Ability twice'
                : '选择今晚施加给目标玩家的咖啡师效果',
              branches: [
                {
                  id: 'sober-healthy',
                  label: isEn
                    ? 'Sober & Healthy (clears drunk & poison)'
                    : '清醒且健康（同步清除醉酒与中毒）',
                  template: isEn
                    ? 'Due to {actor}, {target:Target player} sobered up and {target} recovered from poison ("Sober & Healthy" until dusk)'
                    : '受{actor}能力影响，{target:目标玩家}恢复清醒，{target}恢复健康（放置「清醒且健康」标记，得知正确信息直至下个黄昏）',
                },
                {
                  id: 'act-twice',
                  label: isEn ? 'Ability works twice' : '行动两次',
                  template: isEn
                    ? 'Due to {actor}, {target:Target player} gained "Ability twice" until dusk'
                    : '受{actor}能力影响，{target:目标玩家}获得「行动两次」效果（能力可生效两次直至下个黄昏）',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 13. 乞丐 (Beggar)
  {
    id: 'beggar',
    edition: 'traveler',
    mechanics: { timing: ['day'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-beggar-token',
          label: isEn
            ? 'Dead player gives vote token (learn alignment)'
            : '死亡玩家交出投票标记并得知其阵营',
          hint: isEn
            ? 'Select the dead player donating their vote token, then record alignment learned'
            : '先选交出投票标记的死亡玩家，再记录得知善良或邪恶阵营',
          badge: isEn ? 'Day · 2-Step' : '白天 · 二步',
          icon: 'learn',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{target:Dead player} gave their vote token to {actor}'
            : '{target:交票死亡玩家}将投票标记交给了{actor}',
          steps: [
            {
              kind: 'template',
              id: 'beggar-giver',
              title: isEn ? 'Vote token giver' : '交票死亡玩家',
              template: isEn
                ? '{target:Dead player} gave their vote token to {actor}'
                : '{target:交票死亡玩家}将投票标记交给了{actor}',
            },
            {
              kind: 'branch',
              id: 'beggar-alignment',
              title: isEn ? 'Alignment learned' : '得知阵营',
              prompt: isEn
                ? 'Choose the alignment shown to Beggar'
                : '选择乞丐得知的阵营',
              branches: [
                {
                  id: 'good',
                  label: isEn ? 'Good alignment' : '得知善良阵营',
                  template: isEn
                    ? '{actor} learned {target} is Good'
                    : '{actor}得知{target}是善良阵营',
                },
                {
                  id: 'evil',
                  label: isEn ? 'Evil alignment' : '得知邪恶阵营',
                  template: isEn
                    ? '{actor} learned {target} is Evil'
                    : '{actor}得知{target}是邪恶阵营',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 14. 主教 (Bishop)
  {
    id: 'bishop',
    edition: 'traveler',
    mechanics: { timing: ['day'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-bishop-nominate',
          label: isEn
            ? 'Storyteller nominates a player'
            : '说书人发起提名（取代玩家提名）',
          hint: isEn
            ? 'Log a nomination made by the Storyteller due to Bishop'
            : '记录主教在场时由说书人发起的提名',
          badge: isEn ? 'Day' : '白天',
          icon: 'choose',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'Due to {actor}, the Storyteller nominated {target:Nominee}'
            : '因{actor}能力，说书人提名了{target:被提名玩家}',
        }),
      ]
    },
  },

  // 15. 集骨者 (Bone Collector)
  {
    id: 'bonecollector',
    edition: 'traveler',
    mechanics: { timing: ['other-nights'], oncePerGame: true, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-bonecollector-regain',
          label: isEn
            ? 'Dead player regains ability until dusk'
            : '选择 1 名死亡玩家重获能力至黄昏（自身失去能力）',
          hint: isEn
            ? 'Once per game; restores target ability and marks Bone Collector as no ability'
            : '限次；自动联动目标恢复自身能力并标记集骨者失去自身能力',
          badge: isEn ? 'Once · N2+' : '限次 · 次夜起',
          icon: 'gain-ability',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          oncePerGame: true,
          template: isEn
            ? '{actor} chose dead {target:Dead player}; {target} regained their own ability until dusk, and {actor} lost their own ability'
            : '{actor}选择了已死亡的{target:死亡玩家}，{target}恢复了自身能力（放置「重获能力」标记至下个黄昏），{actor}失去了自身能力',
        }),
      ]
    },
  },

  // 16. 官员 (Bureaucrat)
  {
    id: 'bureaucrat',
    edition: 'traveler',
    mechanics: { timing: ['every-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-players',
          label: isEn
            ? 'Choose 1 player (vote counts as 3)'
            : '选择 1 名玩家（投票算作三票）',
          hint: isEn
            ? 'Their vote counts as 3 votes tomorrow ("3 votes" reminder)'
            : '明天白天该玩家的投票算作三票（放置「3票」标记）',
          icon: 'choose',
          badge: isEn ? 'Direct' : '直达',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-players',
            expectedCount: 1,
            defaultNote: isEn ? 'vote counts as 3' : '投票算作三票',
          },
        },
      ]
    },
  },

  // 17. 屠夫 (Butcher)
  {
    id: 'butcher',
    edition: 'traveler',
    mechanics: { timing: ['day'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-butcher-nominate',
          label: isEn
            ? 'Nominate again after 1st execution'
            : '首次处决后再次发起提名',
          hint: isEn
            ? 'Record Butcher nominating after the first execution of the day'
            : '记录当天首次处决后屠夫发动能力再次提名',
          badge: isEn ? 'Day' : '白天',
          icon: 'choose',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'After the 1st execution, {actor} nominated {target:Nominee} again'
            : '首次处决后，{actor}发动能力再次提名了{target:被提名玩家}',
        }),
      ]
    },
  },

  // 18. 笑匠 (Cacklejack)
  {
    id: 'cacklejack',
    edition: 'traveler',
    mechanics: { timing: ['day', 'other-nights'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-cacklejack-day',
          label: isEn
            ? 'Day: choose 1 player ("Not me")'
            : '白天选择 1 名玩家（放置「不是我」标记）',
          hint: isEn
            ? 'Protects chosen player from being the one who changes role tonight'
            : '标记今晚不会被改变角色的玩家',
          badge: isEn ? 'Day' : '白天',
          icon: 'choose',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} chose {target:Protected player} ("Not me" placed; another player changes role tonight)'
            : '{actor}选择了{target:目标玩家}（放置「不是我」标记，今晚不会改变其角色）',
        }),
        makeCuratedActionSuggestion({
          id: 'curated-cacklejack-night',
          label: isEn
            ? 'Night 2+: change another player\'s role'
            : '夜晚使一名其他玩家改变角色',
          hint: isEn
            ? 'Updates the changed player\'s role on the round-table timeline'
            : '自动联动圆桌与时间线更新目标玩家的新角色',
          badge: isEn ? 'N2+ · Role' : '次夜起 · 变角',
          icon: 'role-change',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'Due to {actor}, {target:Changed player} is now {role:New role}'
            : '因{actor}能力，{target:变角玩家}现在是{role:新角色}',
        }),
      ]
    },
  },

  // 19. 怪咖 (Deviant)
  {
    id: 'deviant',
    edition: 'traveler',
    mechanics: { timing: ['day'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-deviant-funny',
          label: isEn
            ? 'Funny today (cannot die by exile)'
            : '表现有趣，免于流放',
          hint: isEn
            ? 'One-click exile immunity log without marking death'
            : '一键记录因表现有趣免于流放，不标记死亡',
          badge: isEn ? '1-Click · Day' : '一键 · 白天',
          icon: 'death-revive',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          isStatic: true,
          template: isEn
            ? '{actor} was funny today and cannot die by exile (remains alive)'
            : '{actor}今日表现得很有趣，免于被流放，依然存活',
        }),
      ]
    },
  },

  // 20. 黑帮 (Gangster) — 修正限次：每个白天限一次（非每局限一次）
  {
    id: 'gangster',
    edition: 'traveler',
    mechanics: { timing: ['day'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-gangster-kill',
          label: isEn
            ? 'Kill an alive neighbor (if other agrees)'
            : '提议杀死一名邻近存活玩家（需另一侧邻座同意）',
          hint: isEn
            ? 'Once per day (not once per game); auto-marks target dead if agreed'
            : '每个白天可用（非每局限一次）；另一侧邻座同意则同步记死亡',
          badge: isEn ? 'Day · Branch' : '白天 · 分支',
          icon: 'death-revive',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'With the other alive neighbor agreeing, {actor} killed {target:Neighbor}; {target} died'
            : '另一侧存活邻座同意，{actor}杀死了邻座{target:邻近玩家}，{target}死亡了',
          steps: [
            {
              kind: 'branch',
              id: 'gangster-outcome',
              title: isEn ? 'Neighbor agreement' : '邻座同意情况',
              prompt: isEn
                ? 'Did the other alive neighbor agree?'
                : '选择另一侧存活邻座是否同意',
              branches: [
                {
                  id: 'agreed-kill',
                  label: isEn
                    ? 'Agreed (kill chosen neighbor)'
                    : '同意：杀死目标邻座',
                  template: isEn
                    ? 'With the other alive neighbor agreeing, {actor} killed {target:Neighbor}; {target} died'
                    : '另一侧存活邻座同意，{actor}杀死了邻座{target:邻近玩家}，{target}死亡了',
                  statusEffect: { target: 'target', kind: 'dead' },
                },
                {
                  id: 'both-refused',
                  label: isEn
                    ? 'Both neighbors refused'
                    : '两侧邻座均不同意',
                  template: isEn
                    ? 'Both alive neighbors refused; {actor} could not kill today'
                    : '两侧存活邻座均不同意，{actor}今日未能发动能力',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 21. 侏儒 (Gnome)
  {
    id: 'gnome',
    edition: 'traveler',
    mechanics: { timing: ['day', 'setup'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-gnome-kill',
          label: isEn
            ? 'Kill player who nominated Amigo'
            : '同伴被提名时杀死提名者',
          hint: isEn
            ? 'Select the nominator and mark dead automatically'
            : '选出提名了「同伴」的玩家并同步标记死亡',
          badge: isEn ? 'Day · Kill' : '白天 · 击杀',
          icon: 'death-revive',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          statusEffect: { target: 'target', kind: 'dead' },
          template: isEn
            ? 'For nominating {actor}\'s "Amigo", {actor} killed {target:Nominator}; {target} died'
            : '因提名了{actor}的「同伴」，{actor}杀死了提名者{target:提名者}，{target}死亡了',
        }),
        makeCuratedActionSuggestion({
          id: 'curated-gnome-amigo',
          label: isEn
            ? 'Announce Amigo (same alignment)'
            : '入场公开标记同阵营「同伴」',
          hint: isEn
            ? 'Once per game when Gnome enters play'
            : '限次记录侏儒加入游戏时公开得知的同阵营「同伴」',
          badge: isEn ? 'Once · Setup' : '限次 · 入场',
          icon: 'learn',
          timingOverride: ['setup', 'day'],
          worksWhileDeadOverride: false,
          oncePerGame: true,
          template: isEn
            ? '{actor} joined play; all players learned "Amigo" {target:Amigo player} shares {actor}\'s alignment'
            : '{actor}加入游戏，所有玩家得知与{actor}同阵营的「同伴」是{target:同伴玩家}',
        }),
      ]
    },
  },

  // 22. 枪手 (Gunslinger)
  {
    id: 'gunslinger',
    edition: 'traveler',
    mechanics: { timing: ['day'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-then-death',
          label: isEn
            ? 'Kill 1 voter (after 1st vote tally)'
            : '选择 1 名玩家（同步记死亡）',
          hint: isEn
            ? 'Each day after the 1st vote tally, choose a voter to die'
            : '每个白天首次投票统计后，选择 1 名投过票的玩家并同步记死亡',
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
      ]
    },
  },

  // 23. 流莺 (Harlot)
  {
    id: 'harlot',
    edition: 'traveler',
    mechanics: { timing: ['other-nights'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-then-learn-role',
          label: isEn
            ? 'Choose 1 living player (learn role if agreed)'
            : '选择 1 名玩家（他同意时得知角色）',
          hint: isEn
            ? 'Manually confirm if the target nodded yes before recording their role'
            : '需手动确认对方点头同意后记录其真实角色',
          icon: 'learn',
          badge: isEn ? 'Conditional' : '条件生效',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-players',
            expectedCount: 1,
            followUp: {
              kind: 'learn-role-of-chosen',
              condition: {
                kind: 'manual',
                label: isEn ? 'target agrees' : '他同意',
              },
            },
          },
        },
        makeCuratedActionSuggestion({
          id: 'curated-harlot-both-die',
          label: isEn
            ? 'Both Harlot and target die'
            : '说书人决定流莺与目标同时死亡',
          hint: isEn
            ? 'Marks both Harlot and the chosen player dead automatically'
            : '同步将流莺与同意的目标玩家一并标记为死亡',
          badge: isEn ? 'N2+ · Kill' : '次夜起 · 同死',
          icon: 'death-revive',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'Due to {actor}, {actor} and {target:Agreeing player} died'
            : '因{actor}能力，{actor}、{target:同意的玩家}死亡了',
        }),
      ]
    },
  },

  // 24. 法官 (Judge) — 修正时机为白天限次，并按二.2 补齐「被处决但免死」分支
  {
    id: 'judge',
    edition: 'traveler',
    mechanics: { timing: ['day'], oncePerGame: true, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-judge-ruling',
          label: isEn
            ? 'Rule on nomination (pass / survive / fail)'
            : '裁决本次提名（强制处决 或 判投票无效）',
          hint: isEn
            ? 'Once per game; supports executed & died, executed but survived, or vote failed (loses ability)'
            : '限次；支持死于处决、被处决但免于死亡与判投票无效三种结果，均同步标记自身失能',
          badge: isEn ? 'Once · Day' : '限次 · 白天',
          icon: 'death-revive',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          oncePerGame: true,
          template: isEn
            ? '{actor} forced the execution; {target:Nominee} was executed and died, and {actor} lost their own ability'
            : '{actor}发动裁决强制执行处决，{target:被提名玩家}死于处决，{actor}失去了自身能力',
          steps: [
            {
              kind: 'branch',
              id: 'judge-ruling-outcome',
              title: isEn ? 'Judge ruling' : '法官裁决结果',
              prompt: isEn
                ? 'Choose the ruling outcome'
                : '选择本次裁决的结果',
              branches: [
                {
                  id: 'force-exec-dies',
                  label: isEn
                    ? 'Force execution (executed & dies)'
                    : '强制执行处决（死于处决）',
                  template: isEn
                    ? '{actor} forced the execution; {target:Nominee} was executed and died, and {actor} lost their own ability'
                    : '{actor}发动裁决强制执行处决，{target:被提名玩家}死于处决，{actor}失去了自身能力',
                  statusEffect: { target: 'target', kind: 'dead' },
                },
                {
                  id: 'force-exec-survived',
                  label: isEn
                    ? 'Force execution (survived)'
                    : '强制执行处决（被处决但免于死亡）',
                  template: isEn
                    ? '{actor} forced the execution; {target:Nominee} was executed but did not die, and {actor} lost their own ability'
                    : '{actor}发动裁决强制执行处决，{target:被提名玩家}被处决，但免于死亡，{actor}失去了自身能力',
                },
                {
                  id: 'fail-vote',
                  label: isEn
                    ? 'Rule vote failed (0 votes)'
                    : '判投票无效（记为 0 票）',
                  template: isEn
                    ? '{actor} ruled the vote on {target:Nominee} failed (0 votes), and {actor} lost their own ability'
                    : '{actor}发动裁决令对{target:被提名玩家}的投票无效（记为 0 票），{actor}失去了自身能力',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 25. 女舍监 (Matron)
  {
    id: 'matron',
    edition: 'traveler',
    mechanics: { timing: ['day'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      const buildSwapBranch = (pairCount: number) => {
        const pairs = Array.from({ length: pairCount }, (_, idx) => {
          const a = idx * 2 + 1
          const b = idx * 2 + 2
          return isEn
            ? `{target${a}:Player ${a}} and {target${b}:Player ${b}}`
            : `{target${a}:玩家${a}}与{target${b}:玩家${b}}`
        }).join(isEn ? ', ' : '、')
        return {
          id: `swap-${pairCount}`,
          label: isEn
            ? `Swap ${pairCount} pair${pairCount === 1 ? '' : 's'}`
            : `交换 ${pairCount} 对座位`,
          template: isEn
            ? `{actor} swapped seats of ${pairs}`
            : `{actor}令${pairs}交换了座位`,
        }
      }
      return [
        makeCuratedActionSuggestion({
          id: 'curated-matron-swap',
          label: isEn
            ? 'Swap 1–3 pairs of seats'
            : '选择 1–3 对玩家交换座位',
          hint: isEn
            ? 'Record up to 3 seat swaps per day'
            : '记录每个白天至多三对玩家的座位交换',
          badge: isEn ? 'Day · Branch' : '白天 · 分支',
          icon: 'choose',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: buildSwapBranch(1).template,
          steps: [
            {
              kind: 'branch',
              id: 'matron-swap-count',
              title: isEn ? 'Pair count' : '交换对数',
              prompt: isEn
                ? 'Choose how many pairs swap seats'
                : '选择今日交换座位的对数',
              branches: [
                buildSwapBranch(1),
                buildSwapBranch(2),
                buildSwapBranch(3),
              ],
            },
          ],
        }),
      ]
    },
  },

  // 26. 替罪羊 (Scapegoat)
  {
    id: 'scapegoat',
    edition: 'traveler',
    mechanics: { timing: ['day'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-scapegoat-replace',
          label: isEn
            ? 'Executed instead of same-alignment player'
            : '代替同阵营玩家被处决（同步记自身死亡）',
          hint: isEn
            ? 'Marks only Scapegoat dead, never the saved player'
            : '精准只标记替罪羊死亡，不会误标被代替的原处决玩家',
          badge: isEn ? 'Day · Exec' : '白天 · 替死',
          icon: 'death-revive',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          statusEffect: { target: 'actor', kind: 'dead' },
          template: isEn
            ? '{actor} died instead of {target:Original nominee} (executed instead)'
            : '{actor}代替{target:原被处决玩家}死亡了（代替其承受处决）',
        }),
      ]
    },
  },

  // 27. 窃贼 (Thief)
  {
    id: 'thief',
    edition: 'traveler',
    mechanics: { timing: ['every-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-players',
          label: isEn
            ? 'Choose 1 player (negative vote)'
            : '选择 1 名玩家（投票算作负数）',
          hint: isEn
            ? 'Their vote counts negatively tomorrow ("Negative vote" reminder)'
            : '明天白天该玩家的投票算作负数（放置「负票」标记）',
          icon: 'choose',
          badge: isEn ? 'Direct' : '直达',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-players',
            expectedCount: 1,
            defaultNote: isEn ? 'vote counts negatively' : '投票算作负数',
          },
        },
      ]
    },
  },

  // 28. 巫毒师 (Voudon)
  {
    id: 'voudon',
    edition: 'traveler',
    mechanics: { timing: ['day'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-voudon-vote',
          label: isEn
            ? 'Voudon vote tally (dead & Voudon only)'
            : '巫毒师计票生效（仅巫毒师与死亡玩家投票）',
          hint: isEn
            ? 'No 50% majority needed; dead players need no vote tokens'
            : '记录巫毒师与死亡玩家投票后的有效票数（无需过半）',
          badge: isEn ? 'Day' : '白天',
          icon: 'learn',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'Due to {actor} (only Voudon & dead vote, no 50% needed), nomination of {target:Nominee} got {number:Valid votes} vote(s)'
            : '因{actor}能力（仅巫毒师与死亡玩家可投票且无需过半），对{target:被提名玩家}的提名获得 {number:有效票数} 票',
        }),
      ]
    },
  },

  // 29. Q宝 (Qutler — 按牛涌动彩蛋外来者)
  {
    id: 'qutler',
    edition: 'other',
    mechanics: { timing: ['every-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-master',
          label: isEn
            ? 'Choose 1 player (as Master)'
            : '选择 1 名玩家（作为主人）',
          hint: isEn
            ? 'Tomorrow you may only vote if your Master votes ("Master" reminder)'
            : '明天白天仅当该主人投票时你才能投票（放置「主人」标记）',
          icon: 'choose',
          badge: isEn ? 'Direct' : '直达',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-players',
            expectedCount: 1,
            defaultNote: isEn ? 'as Master' : '作为主人',
          },
        },
      ]
    },
  },
]
