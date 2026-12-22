import {
  makeCuratedActionSuggestion,
  type CuratedRoleSpec,
} from './shared'

export const SHANYU_YULAI_CURATED_SPECS: readonly CuratedRoleSpec[] = [
  // =========================================================================
  // 一、山雨欲来 · 镇民 (1–12)
  // =========================================================================

  // 1. 秉笔 (bingbi)
  {
    id: 'bingbi',
    edition: 'shanyu',
    mechanics: { timing: ['on-death'], oncePerGame: false, worksWhileDead: true },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-bingbi-learn',
          label: isEn
            ? 'Learn 1 player (day death Good / night death Evil)'
            : '得知 1 名玩家（日死善良 / 夜死邪恶）',
          hint: isEn
            ? 'Choose day death (learn Good) or night death (learn Evil)'
            : '按死亡时机选择：白天死亡得知善良玩家，夜晚死亡得知邪恶玩家',
          badge: isEn ? 'On Death' : '死亡触发',
          icon: 'learn',
          timingOverride: ['on-death'],
          worksWhileDeadOverride: true,
          template: isEn
            ? 'Having died during the day, {actor} learned Good player {target:Good player} tonight ("Died Today" removed)'
            : '因白天死亡，{actor}在当晚得知了善良玩家{target:善良玩家}（移除「死于今日」标记）',
          steps: [
            {
              kind: 'branch',
              id: 'bingbi-death-time',
              title: isEn ? 'Death timing' : '死亡时机',
              prompt: isEn
                ? 'Choose whether Bingbi died during the day or at night'
                : '选择秉笔在白天还是夜晚死亡',
              branches: [
                {
                  id: 'day-death',
                  label: isEn
                    ? 'Died in day → learn 1 Good player'
                    : '白天死亡 → 当晚得知 1 名善良玩家',
                  template: isEn
                    ? 'Having died during the day, {actor} learned Good player {target:Good player} tonight ("Died Today" removed)'
                    : '因白天死亡，{actor}在当晚得知了善良玩家{target:善良玩家}（移除「死于今日」标记）',
                },
                {
                  id: 'night-death',
                  label: isEn
                    ? 'Died at night → learn 1 Evil player'
                    : '夜晚死亡 → 当晚得知 1 名邪恶玩家',
                  template: isEn
                    ? 'Having died at night, {actor} learned Evil player {target:Evil player} tonight'
                    : '因夜晚死亡，{actor}在当晚得知了邪恶玩家{target:邪恶玩家}',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 2. 宠妃 (chongfei)
  {
    id: 'chongfei',
    edition: 'shanyu',
    mechanics: { timing: ['passive'], oncePerGame: true, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-chongfei-break-rule',
          label: isEn
            ? 'Break a rule for Chongfei (once per game)'
            : '为宠妃打破规则并秘密告知内容（每局限一次）',
          hint: isEn
            ? 'Record what rule was broken and secretly tell Chongfei'
            : '记录打破规则的具体内容并秘密告知宠妃（放置「失去能力」/「恃宠而骄」标记）',
          badge: isEn ? 'Once · Rule' : '限次 · 破规',
          icon: 'choose',
          timingOverride: ['passive'],
          worksWhileDeadOverride: false,
          oncePerGame: true,
          template: isEn
            ? 'The Storyteller broke a rule for {actor}: {text:Rule broken}, and secretly informed {actor} ("No ability"/"Favored" placed)'
            : '说书人为{actor}打破规则：{text:打破规则的内容}，并秘密告知了{actor}（放置「失去能力」/「恃宠而骄」标记）',
        }),
      ]
    },
  },

  // 3. 道士 (daoshi) — 修正原误标 on-death / worksWhileDead: true
  {
    id: 'daoshi',
    edition: 'shanyu',
    mechanics: { timing: ['other-nights'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-conditional-self-die-target-drunk',
          label: isEn
            ? 'Choose 1 player (if Demon: self die & target drunk)'
            : '选择 1 名玩家（是恶魔时触发）',
          hint: isEn
            ? 'Auto-checked when target is the Demon (also compatible with Lil Monsta holder)'
            : '按圆桌自动判定：所选玩家是恶魔时自动追加「自身死亡且目标醉酒」（兼容小怪宝照看者手动勾选）',
          icon: 'death-revive',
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
                ? 'Effect: Actor dies and target becomes drunk'
                : '触发效果：自身死亡，且所选玩家醉酒',
              effectIcon: 'death-revive',
              extraIcons: ['poison-drunk'],
              effectTemplate: { kind: 'actor-died-target-drunk' },
              effectLocale: locale,
            },
          },
        },
      ]
    },
  },

  // 4. 方士 (fangshi)
  {
    id: 'fangshi',
    edition: 'shanyu',
    mechanics: { timing: ['first-night', 'every-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-fangshi-number',
          label: isEn
            ? 'Night 1: choose a number'
            : '首夜选择一个数字（放置对应数量「得知」标记）',
          hint: isEn
            ? 'On that night number, Fangshi learns that many in-play characters'
            : '记录首夜所选数字，将在对应夜晚得知等量在场角色',
          badge: isEn ? 'N1 · Number' : '首夜 · 数字',
          icon: 'choose',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} chose number {number:Number} on Night 1 (will learn that many in-play characters on that night; "Learn" placed)'
            : '{actor}在首个夜晚选择了数字 {number:选择的数字}（将在对应夜晚得知等量在场角色，放置「得知」标记）',
        }),
        {
          id: 'learn-roles',
          label: isEn ? 'Learn in-play roles' : '得知在场角色',
          hint: isEn
            ? 'Pick the in-play roles learned on the chosen night'
            : '在对应夜晚多选得知的在场角色',
          icon: 'learn',
          badge: isEn ? 'Direct' : '直达',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'learn-roles',
            defaultNote: isEn ? 'in play' : '在场',
          },
        },
      ]
    },
  },

  // 5. 狸猫 (limao) — 修正原误标 on-death / worksWhileDead: true
  {
    id: 'limao',
    edition: 'shanyu',
    mechanics: { timing: ['other-nights'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-players-deferred',
          label: isEn
            ? 'Choose 1 player ("Prince" if Good)'
            : '每晚*选择 1 名玩家（放置「太子」标记）',
          hint: isEn
            ? 'If Good, marks the target "Prince" until dawn'
            : '若目标为善良角色则放置「太子」标记至下个黎明',
          icon: 'choose',
          badge: isEn ? 'N2+ · Mark' : '次夜起 · 标记',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-players',
            expectedCount: 1,
            defaultNote: isEn
              ? 'marked "Prince" until dawn if Good'
              : '若为善良角色则放置「太子」标记至下个黎明',
          },
        },
        makeCuratedActionSuggestion({
          id: 'curated-limao-swap',
          label: isEn
            ? 'Prince killed by evil: swap characters'
            : '「太子」被邪恶杀死：与狸猫交换角色',
          hint: isEn
            ? 'Swaps both players’ roles on the live round table'
            : '自动双向同步更新狸猫与「太子」的圆桌角色',
          badge: isEn ? 'Role Swap' : '双向换角',
          icon: 'role-change',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'Prince {target:Former Prince} was killed by an evil character tonight; {actor} is now {role:Former Prince role}, and {target} is now @Limao (swapped characters and learned new roles)'
            : '「太子」{target:原太子玩家}当晚被邪恶角色杀死，{actor}现在是{role:原太子角色}，{target}现在是@狸猫（交换角色并各自得知新角色）',
        }),
      ]
    },
  },

  // 6. 掮客 (qianke)
  {
    id: 'qianke',
    edition: 'shanyu',
    mechanics: { timing: ['every-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-conditional-redirect',
          label: isEn
            ? 'Choose 2 players (active if same alignment)'
            : '选择 2 名玩家（阵营相同时生效）',
          hint: isEn
            ? 'Auto-checked when both alive targets share alignment ("Regular" placed)'
            : '按圆桌自动判定：所选玩家阵营相同时放置 2 枚「熟客」标记互相转移目标',
          icon: 'choose',
          badge: isEn ? 'Conditional' : '条件生效',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-players',
            expectedCount: 2,
            followUp: {
              kind: 'custom-effect',
              condition: {
                kind: 'targets-same-alignment',
                label: isEn ? 'same alignment' : '所选玩家阵营相同',
              },
              checkboxLabel: isEn
                ? 'Effect: Targets redirect ability choices tonight'
                : '触发效果：今晚互相转移能力目标',
              effectIcon: 'choose',
              effectTemplate: { kind: 'redirect-targets' },
              effectLocale: locale,
            },
          },
        },
        makeCuratedActionSuggestion({
          id: 'curated-qianke-redirect',
          label: isEn
            ? 'Log "Regular" target redirect'
            : '夜晚触发「熟客」互相转移目标',
          hint: isEn
            ? 'Record acting player, original target, and substituted target'
            : '记录发动能力玩家、原「熟客」目标与替代「熟客」目标',
          badge: isEn ? 'Redirect' : '目标转移',
          icon: 'choose',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{target1:Acting player} chose "Regular" {target2:Original target} at night; redirected by {actor} to the other "Regular" {target3:Substitute target}'
            : '{target1:发动能力玩家}在夜晚选择了「熟客」{target2:原目标玩家}，因{actor}能力改为选中了另一名「熟客」{target3:替代目标玩家}',
        }),
      ]
    },
  },

  // 7. 提刑官 (tixingguan)
  {
    id: 'tixingguan',
    edition: 'shanyu',
    mechanics: { timing: ['other-nights', 'day'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'learn-player-is-role',
          label: isEn
            ? 'Learn first nominee’s character (Demon shows Good)'
            : '当晚得知首次提名玩家的角色',
          hint: isEn
            ? 'Removes "Nominated" and places "No ability"; Demon registers as Good'
            : '移除「已提名」并放「失去能力」标记；恶魔被当作善良角色（免受白天标记折叠）',
          icon: 'learn',
          badge: isEn ? 'N2+ · Learn' : '次夜起 · 得知',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          exemptFromOnceDemotion: true,
          action: { kind: 'learn-player-is-role' },
        },
        makeCuratedActionSuggestion({
          id: 'curated-tixingguan-nominate',
          label: isEn
            ? 'Day: first nomination ("Nominated")'
            : '白天首次提名玩家（放置「已提名」标记）',
          hint: isEn
            ? 'Once per game; will learn that nominee’s character tonight'
            : '每局限一次；标记被提名玩家以便当晚得知其角色',
          badge: isEn ? 'Once · Day' : '限次 · 白天',
          icon: 'choose',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          oncePerGame: true,
          template: isEn
            ? '{actor} made their first nomination on {target:Nominee} ("Nominated" placed; will learn their character tonight)'
            : '{actor}首次提名了{target:被提名玩家}（放置「已提名」标记，将于当晚得知其角色）',
        }),
      ]
    },
  },

  // 8. 巡察 (xuncha)
  {
    id: 'xuncha',
    edition: 'shanyu',
    mechanics: { timing: ['other-nights'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-xuncha-patrol',
          label: isEn
            ? 'Choose 2 Good roles (safe if both alive)'
            : '选择 2 个善良角色（均存活则当晚免死）',
          hint: isEn
            ? 'Must differ from last night; places "Patrol Guard" if both alive'
            : '需与上晚均不同；均在场存活时放置「巡防戍卫」标记直至黎明',
          badge: isEn ? 'N2+ · 2-Step' : '次夜起 · 守护',
          icon: 'choose',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} chose two Good characters (different from last night): {role1:Good character 1} and {role2:Good character 2}'
            : '{actor}选择了两个善良角色（与上晚均不同）：{role1:善良角色1}、{role2:善良角色2}',
          steps: [
            {
              kind: 'template',
              id: 'xuncha-pick-roles',
              title: isEn ? 'Choose 2 Good roles' : '选择 2 个善良角色',
              template: isEn
                ? '{actor} chose two Good characters (different from last night): {role1:Good character 1} and {role2:Good character 2}'
                : '{actor}选择了两个善良角色（与上晚均不同）：{role1:善良角色1}、{role2:善良角色2}',
            },
            {
              kind: 'branch',
              id: 'xuncha-alive-check',
              title: isEn ? 'Alive check' : '存活判定',
              prompt: isEn
                ? 'Are both chosen Good characters alive?'
                : '两个善良角色是否均在场且存活',
              branches: [
                {
                  id: 'both-alive',
                  label: isEn
                    ? 'Both alive ("Patrol Guard", safe until dawn)'
                    : '均在场且存活（放「巡防戍卫」，今晚免死）',
                  template: isEn
                    ? 'both are alive; "Patrol Guard" placed and they cannot die tonight until dawn'
                    : '两角色均在场存活，放置「巡防戍卫」标记，其今晚不会死亡直至黎明',
                },
                {
                  id: 'not-both-alive',
                  label: isEn
                    ? 'Not both alive (no protection)'
                    : '非两者均存活（不放置标记）',
                  template: isEn
                    ? 'but not both are alive; no protection applied'
                    : '但并非两者均在场存活，未放置「巡防戍卫」标记',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 9. 引路人 (yinluren)
  {
    id: 'yinluren',
    edition: 'shanyu',
    mechanics: { timing: ['every-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-then-yes-no',
          label: isEn
            ? 'Choose up to 3 players → Learn Yes/No'
            : '选择至多 3 名玩家 → 得知「是/否」',
          hint: isEn
            ? 'Learn if any evil ability chose or affected them tonight'
            : '得知今晚是否有邪恶玩家能力选择或影响了所选玩家',
          icon: 'choose',
          badge: isEn ? '2-Step Chain' : '二步串联',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-players',
            expectedCount: 3,
            followUp: { kind: 'learn-yes-no' },
          },
        },
      ]
    },
  },

  // 10. 驿使 (yishi)
  {
    id: 'yishi',
    edition: 'shanyu',
    mechanics: { timing: ['day', 'other-nights'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-yishi-declare',
          label: isEn
            ? 'Day: publicly declare 1 role is in play'
            : '白天公开声明 1 个角色在场',
          hint: isEn
            ? 'Places "Yes" or "No" reminder to be revealed tonight'
            : '放置「是」或「否」标记，待当晚告知结果',
          badge: isEn ? 'Day · Declare' : '白天 · 声明',
          icon: 'choose',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} publicly declared {role:Declared character} is in play ("Yes"/"No" placed; result learned tonight)'
            : '{actor}在白天公开声明{role:声明的角色}在场（放置「是」或「否」标记，待当晚得知结果）',
        }),
        makeCuratedActionSuggestion({
          id: 'curated-yishi-result',
          label: isEn
            ? 'Night: learn result (lose ability after both Yes & No)'
            : '当晚得知声明结果（集齐是与否自动失能）',
          hint: isEn
            ? 'Auto-marks lostOwnAbility once Yishi has learned both Yes and No'
            : '当同时得知过「是」与「否」时，自动标记驿使失去自身能力',
          badge: isEn ? 'N2+ · Branch' : '次夜起 · 结算',
          icon: 'learn',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} learned "Yes" for today\'s declaration ("Learned Yes" placed)'
            : '{actor}得知白天声明结果为「是」（放置「得知过是」标记）',
          steps: [
            {
              kind: 'branch',
              id: 'yishi-result-branch',
              title: isEn ? 'Declaration result' : '声明结果',
              prompt: isEn
                ? 'Choose result and whether both Yes & No have now been learned'
                : '选择得知结果及是否已同时得知过「是」与「否」',
              branches: [
                {
                  id: 'yes-keep',
                  label: isEn
                    ? 'Yes (still has ability)'
                    : '得知「是」（放置「得知过是」）',
                  template: isEn
                    ? '{actor} learned "Yes" for today\'s declaration ("Learned Yes" placed)'
                    : '{actor}得知白天声明结果为「是」（放置「得知过是」标记）',
                },
                {
                  id: 'no-keep',
                  label: isEn
                    ? 'No (still has ability)'
                    : '得知「否」（放置「得知过否」）',
                  template: isEn
                    ? '{actor} learned "No" for today\'s declaration ("Learned No" placed)'
                    : '{actor}得知白天声明结果为「否」（放置「得知过否」标记）',
                },
                {
                  id: 'yes-lose',
                  label: isEn
                    ? 'Yes (learned both → lose ability)'
                    : '得知「是」（集齐是与否 → 失去能力）',
                  template: isEn
                    ? '{actor} learned "Yes" (has now learned both Yes and No); {actor} lost their own ability'
                    : '{actor}得知白天声明结果为「是」（已同时得知过「是」与「否」），{actor}失去了自身能力',
                },
                {
                  id: 'no-lose',
                  label: isEn
                    ? 'No (learned both → lose ability)'
                    : '得知「否」（集齐是与否 → 失去能力）',
                  template: isEn
                    ? '{actor} learned "No" (has now learned both Yes and No); {actor} lost their own ability'
                    : '{actor}得知白天声明结果为「否」（已同时得知过「是」与「否」），{actor}失去了自身能力',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 11. 鸩 (zhen)
  {
    id: 'zhen',
    edition: 'shanyu',
    mechanics: { timing: ['other-nights'], oncePerGame: true, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-role',
          label: isEn
            ? 'Choose Townsfolk role (poison & kill if in play)'
            : '选择角色（在场时中毒并死亡）',
          hint: isEn
            ? 'Once per game; poisons and kills the holder if in play'
            : '每局限一次；若所选镇民角色在场则同步记中毒并死亡',
          icon: 'choose',
          badge: isEn ? 'Conditional' : '条件生效',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-role',
            gainAbilityAfter: false,
            inPlayFollowUp: 'holder-poison-and-death',
            condition: {
              kind: 'role-in-play',
              label: isEn ? 'chosen character is in play' : '所选角色在场',
            },
          },
        },
        makeCuratedActionSuggestion({
          id: 'curated-zhen-self',
          label: isEn
            ? 'Choose self (poisoned only, survives)'
            : '选择自身（仅中毒、不死亡）',
          hint: isEn
            ? 'Poisons Zhen first so self-kill does not occur normally'
            : '同步记自身中毒，不标记死亡',
          badge: isEn ? '1-Click · Self' : '一键 · 自选',
          icon: 'poison-drunk',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          isStatic: true,
          statusEffect: { target: 'actor', kind: 'poisoned' },
          template: isEn
            ? '{actor} chose Zhen; {actor} became poisoned and did not die'
            : '{actor}选择了@鸩，{actor}中毒了但未死亡',
        }),
      ]
    },
  },

  // 12. 知府 (zhifu)
  {
    id: 'zhifu',
    edition: 'shanyu',
    mechanics: { timing: ['other-nights'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'learn-yes-no',
          label: isEn
            ? 'Learn if a non-Townsfolk non-Traveler died today'
            : '得知今日是否有非镇民且非旅行者死亡（是/否）',
          hint: isEn
            ? 'Checks character type at the moment of death ("Died Away" marker)'
            : '对应「客死他乡」标记，按死亡瞬间的角色类型判定',
          icon: 'learn',
          badge: isEn ? 'Direct' : '直达',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          action: { kind: 'learn-yes-no' },
        },
      ]
    },
  },

  // =========================================================================
  // 二、山雨欲来 · 外来者 (13–14)
  // =========================================================================

  // 13. 酒保 (jiubao) — 修正原误标 on-death / on-execution
  {
    id: 'jiubao',
    edition: 'shanyu',
    mechanics: { timing: ['setup', 'passive'], oncePerGame: false, worksWhileDead: true },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-jiubao-drunk',
          label: isEn
            ? 'Setup / shift: mark 1 neighboring Good player drunk'
            : '开局/移位：标记 1 名邻近非旅行者善良玩家醉酒',
          hint: isEn
            ? 'Persists if Jiubao dies by execution; clears on non-execution death'
            : '同步记醉酒；若酒保死于处决仍持续，非处决死亡则恢复清醒',
          badge: isEn ? 'Setup · Drunk' : '开局 · 醉酒',
          icon: 'poison-drunk',
          timingOverride: ['setup', 'passive'],
          worksWhileDeadOverride: false,
          statusEffect: { target: 'target', kind: 'drunk' },
          template: isEn
            ? 'Due to {actor}, neighboring Good player {target:Neighboring Good player} became drunk ("Drunk" placed; persists if {actor} dies by execution)'
            : '受{actor}能力影响，邻近善良玩家{target:邻近善良玩家}醉酒了（放置「醉酒」标记；若{actor}死于处决仍持续）',
        }),
        makeCuratedActionSuggestion({
          id: 'curated-jiubao-update',
          label: isEn
            ? 'Death or neighbor shift update'
            : '酒保死亡或邻座变动结算',
          hint: isEn
            ? 'Non-execution death sobers target; neighbor shift moves drunk; execution keeps drunk'
            : '按非处决死亡恢复清醒、邻座变动转移醉酒或死于处决保留醉酒记录',
          badge: isEn ? 'Passive · Branch' : '变动结算',
          icon: 'poison-drunk',
          timingOverride: ['passive'],
          worksWhileDeadOverride: true,
          template: isEn
            ? '{actor} died other than by execution; {target:Former drunk player} sobered up ("Drunk" removed)'
            : '{actor}因非处决原因死亡，原邻座{target:原醉酒玩家}恢复清醒（移除「醉酒」标记）',
          steps: [
            {
              kind: 'branch',
              id: 'jiubao-update-mode',
              title: isEn ? 'Update reason' : '变动情况',
              prompt: isEn
                ? 'Choose what happened to Jiubao or its neighbors'
                : '选择酒保死亡方式或邻座变动情况',
              branches: [
                {
                  id: 'non-exec-death',
                  label: isEn
                    ? 'Non-execution death → former target sobers up'
                    : '非处决死亡 → 原目标恢复清醒',
                  template: isEn
                    ? '{actor} died other than by execution; {target:Former drunk player} sobered up ("Drunk" removed)'
                    : '{actor}因非处决原因死亡，原邻座{target:原醉酒玩家}恢复清醒（移除「醉酒」标记）',
                },
                {
                  id: 'neighbor-shift',
                  label: isEn
                    ? 'Neighbor/role shift → move drunk to new Good neighbor'
                    : '邻座/角色变动 → 转移醉酒至新邻座',
                  template: isEn
                    ? 'Due to neighbor/character shift, {target1:Former drunk player} sobered up and new Good neighbor {target2:New drunk Good player} became drunk'
                    : '因邻座/角色变动，原目标{target1:原醉酒玩家}恢复清醒，受{actor}能力影响新邻座{target2:新醉酒善良玩家}醉酒了',
                },
                {
                  id: 'exec-persist',
                  label: isEn
                    ? 'Died by execution → drunk persists'
                    : '死于处决 → 醉酒持续保留',
                  template: isEn
                    ? '{actor} died by execution; "Drunk" remains on {target:Drunk Good player}'
                    : '{actor}死于处决，原邻座{target:醉酒善良玩家}的「醉酒」标记继续保留',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 14. 入殓师 (rulianshi) — 修正原误标 on-death / worksWhileDead: true
  {
    id: 'rulianshi',
    edition: 'shanyu',
    mechanics: { timing: ['day', 'other-nights', 'passive'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-rulianshi-become-demon',
          label: isEn
            ? 'Nominated executed Demon: become that Evil Demon'
            : '提名恶魔并使其死于处决：变为邪恶的该恶魔',
          hint: isEn
            ? 'Updates role and Evil alignment on the live round table'
            : '自动同步更新角色为该恶魔并转为邪恶阵营（放置「是恶魔」标记）',
          badge: isEn ? 'Role + Evil' : '变身恶魔',
          icon: 'role-change',
          timingOverride: ['day', 'other-nights'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'Because {actor} nominated Demon {target:Executed Demon} who died by execution, {actor} is now Evil {role:Demon character} ("Is the Demon" placed)'
            : '因{actor}提名恶魔{target:死于处决的恶魔}且其死于本次处决，{actor}现在是邪恶阵营的{role:恶魔角色}（放置「是恶魔」标记）',
        }),
        makeCuratedActionSuggestion({
          id: 'curated-rulianshi-lose-ability',
          label: isEn
            ? '4 or fewer non-Travelers alive: lose own ability'
            : '剩余存活非旅行者 ≤ 4 人：失去自身能力',
          hint: isEn
            ? 'One-click passive loss of ability'
            : '一键自动标记入殓师失去自身能力',
          badge: isEn ? '1-Click · Passive' : '一键 · 失能',
          icon: 'role-change',
          timingOverride: ['passive'],
          worksWhileDeadOverride: false,
          isStatic: true,
          template: isEn
            ? 'With 4 or fewer non-Traveler players alive, {actor} lost their own ability'
            : '场上剩余存活非旅行者玩家小于等于 4 人，{actor}失去了自身能力',
        }),
      ]
    },
  },

  // =========================================================================
  // 三、山雨欲来 · 爪牙 (15–18)
  // =========================================================================

  // 15. 蛊雕 (gudiao) — 修正原整卡误标 oncePerGame: true
  {
    id: 'gudiao',
    edition: 'shanyu',
    mechanics: { timing: ['every-night', 'passive'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-gudiao-poison',
          label: isEn
            ? 'Learn next alive Townsfolk role & poison ("Gu Poison")'
            : '每晚放置「蛊毒」：得知下一名存活镇民角色并同步记中毒',
          hint: isEn
            ? 'Stays primary even after reversing direction once per game'
            : '同步记中毒直至下个黄昏（改变方向后仍保持主推不折叠）',
          badge: isEn ? 'Night · Poison' : '每晚 · 蛊毒',
          icon: 'poison-drunk',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          exemptFromOnceDemotion: true,
          statusEffect: { target: 'target', kind: 'poisoned' },
          template: isEn
            ? '{actor} placed "Gu Poison" on the next alive Townsfolk {target:Poisoned Townsfolk}, learned their role is {role:Townsfolk character}, and {target} became poisoned until dusk (may register as Evil Gudiao)'
            : '{actor}放置「蛊毒」标记于下一名存活镇民{target:中毒的存活镇民}，得知其角色为{role:镇民角色}，{target}中毒了（直至下个黄昏，可能被当作邪恶的@蛊雕）',
        }),
        makeCuratedActionSuggestion({
          id: 'curated-gudiao-reverse',
          label: isEn
            ? 'Reverse direction to counter-clockwise (once)'
            : '改变方向为逆时针（每局限一次）',
          hint: isEn
            ? 'Once per game; places "Reversed" marker without folding nightly poison'
            : '每局限一次；放置「改变方向」标记，不影响每晚放置「蛊毒」',
          badge: isEn ? 'Once · Night' : '限次 · 改向',
          icon: 'choose',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          oncePerGame: true,
          isStatic: true,
          template: isEn
            ? '{actor} reversed direction to counter-clockwise ("Reversed" placed)'
            : '{actor}决定改变方向为逆时针（放置「改变方向」标记）',
        }),
        makeCuratedActionSuggestion({
          id: 'curated-gudiao-register',
          label: isEn
            ? 'Gu-poisoned target registers as Evil Gudiao'
            : '「蛊毒」目标被当作邪恶的蛊雕判定',
          hint: isEn
            ? 'Log misregistration when the poisoned player is checked'
            : '记录带有「蛊毒」标记的玩家被当作邪恶的蛊雕判定',
          badge: isEn ? 'Passive' : '误判记录',
          icon: 'role-change',
          timingOverride: ['passive'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'Gu-poisoned {target:Poisoned player} registered as an Evil Gudiao'
            : '带有「蛊毒」标记的{target:中蛊毒玩家}被当作邪恶的@蛊雕判定',
        }),
      ]
    },
  },

  // 16. 画皮 (huapi)
  {
    id: 'huapi',
    edition: 'shanyu',
    mechanics: { timing: ['first-night', 'other-nights', 'passive'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-huapi-corpse',
          label: isEn
            ? 'Choose alive player (living-corpse, "Thinks Alive")'
            : '选择 1 名存活玩家进入「活尸」（放置「以为存活」标记）',
          hint: isEn
            ? 'Marks dead in Grimoire while registering as alive publicly'
            : '同步记魔典死亡并放置「以为存活」标记（公众仍当作存活）',
          badge: isEn ? 'Living Corpse' : '活尸标记',
          icon: 'death-revive',
          timingOverride: ['first-night', 'other-nights'],
          worksWhileDeadOverride: false,
          statusEffect: { target: 'target', kind: 'dead' },
          template: isEn
            ? '{actor} chose alive player {target:Target player}; {target} died ("Thinks Alive" placed; living-corpse state, registers as alive)'
            : '{actor}选择了存活玩家{target:目标玩家}，{target}死亡了（放置「以为存活」标记进入「活尸」状态，公众仍当作存活）',
        }),
        makeCuratedActionSuggestion({
          id: 'curated-huapi-rebirth',
          label: isEn
            ? 'Living-corpse would die again: revive & regain ability'
            : '「以为存活」目标即将再死：目标重生且画皮重获能力',
          hint: isEn
            ? 'Revives the target and logs "Regained Ability" for Huapi tonight'
            : '同步记目标复活，移除「以为存活」标记并记录画皮「重获能力」',
          badge: isEn ? 'Revive' : '重生重获',
          icon: 'death-revive',
          timingOverride: ['passive'],
          worksWhileDeadOverride: false,
          statusEffect: { target: 'target', kind: 'revived' },
          template: isEn
            ? 'Living-corpse {target:Living-corpse player} was about to die again; {target} was revived ("Thinks Alive" removed) and {actor} gained "Regained Ability" to act again tonight'
            : '带有「以为存活」标记的{target:活尸玩家}即将再次死亡，触发{actor}能力，{target}复活了（移除「以为存活」标记），{actor}获得「重获能力」标记（当晚重新行动）',
        }),
      ]
    },
  },

  // 17. 孟婆 (mengpo) — 修正原误标 worksWhileDead: true
  {
    id: 'mengpo',
    edition: 'shanyu',
    mechanics: { timing: ['other-nights'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-mengpo-choice',
          label: isEn
            ? 'Night*: choose alive player (no ability / die keeping ability)'
            : '每晚*选择 1 名存活玩家并结算二选一',
          hint: isEn
            ? 'Option 1 sets "You have no ability"; option 2 dies while keeping ability until dusk'
            : '选项 1 自动挂「失能」；选项 2 同步记死亡并保留能力至黄昏（支持受保护免死）',
          badge: isEn ? 'N2+ · 2-Step' : '次夜起 · 二选一',
          icon: 'choose',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} chose alive player {target:Target player}'
            : '{actor}选择了存活玩家{target:目标玩家}',
          steps: [
            {
              kind: 'template',
              id: 'mengpo-target',
              title: isEn ? 'Alive target' : '选择存活玩家',
              template: isEn
                ? '{actor} chose alive player {target:Target player}'
                : '{actor}选择了存活玩家{target:目标玩家}',
            },
            {
              kind: 'branch',
              id: 'mengpo-decision',
              title: isEn ? 'Target choice' : '目标选择结果',
              prompt: isEn
                ? 'Choose the target’s option'
                : '选择目标玩家做出的决定',
              branches: [
                {
                  id: 'opt-lose-ability',
                  label: isEn
                    ? 'Option 1: "You have no ability" (persists)'
                    : '选项 1：失去自身能力（放「没有能力」，永久持续）',
                  template: isEn
                    ? '{target} chose option 1; {target} lost their own ability ("No Ability" placed; persists even if Mengpo leaves play)'
                    : '{target}选择了选项 1，{target}失去了自身能力（能力描述修改为“你没有能力”，放置「没有能力」标记，即使孟婆离场仍持续）',
                },
                {
                  id: 'opt-die-keep',
                  label: isEn
                    ? 'Option 2: die & keep ability until dusk'
                    : '选项 2：死亡并保留能力至下个黄昏',
                  template: isEn
                    ? '{target} chose option 2; {target} died while keeping their ability until dusk ("Keeps Ability" placed)'
                    : '{target}选择了选项 2，{target}死亡了但保留能力直至下个黄昏（放置「保留能力」标记）',
                  statusEffect: { target: 'target', kind: 'dead' },
                },
                {
                  id: 'opt-die-protected',
                  label: isEn
                    ? 'Option 2: protected (did not die)'
                    : '选项 2：受保护免于死亡（保留能力）',
                  template: isEn
                    ? '{target} chose option 2, but {target} did not die (keeps ability)'
                    : '{target}选择了选项 2，但{target}未死亡（保留能力）',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 18. 酿酒师 (niangjiushi)
  {
    id: 'niangjiushi',
    edition: 'shanyu',
    mechanics: { timing: ['every-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-niangjiushi-brew',
          label: isEn
            ? 'Choose Townsfolk role & supplied info ("Tipsy")'
            : '选择 1 个镇民角色并记录给出的信息（放置「微醺」标记）',
          hint: isEn
            ? 'Overrides the next info that Townsfolk receives'
            : '待其下一次通过自身能力获取信息时，改为得知所记录的信息',
          badge: isEn ? 'Night · Info' : '每晚 · 微醺',
          icon: 'poison-drunk',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} chose Townsfolk {role:Townsfolk character} and supplied info: "{text:Supplied info}" ("Tipsy" placed for their next info)'
            : '{actor}选择了镇民角色{role:镇民角色}并给出信息：「{text:给出的信息内容}」（放置「微醺」标记，待其下次获取信息时生效）',
        }),
      ]
    },
  },

  // =========================================================================
  // 四、山雨欲来 · 恶魔 (19–22)
  // =========================================================================

  // 19. 暴君 (baojunnew)
  {
    id: 'baojunnew',
    edition: 'shanyu',
    mechanics: { timing: ['other-nights'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-then-death',
          label: isEn
            ? 'Kill 1 player (Night 2+)'
            : '每晚*选择 1 名玩家（同步记死亡）',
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
          id: 'curated-baojun-tyranny',
          label: isEn
            ? 'Tyranny (place marker / double kill 2 players)'
            : '暴虐结算（放置「暴虐」标记 / 暴虐夜双杀 2 人）',
          hint: isEn
            ? 'Place "Tyranny" after killing a Minion neighbor, or kill up to 2 players in order next night'
            : '杀死爪牙邻座放「暴虐」标记；暴虐夜依次选择 2 名玩家同步记死亡',
          badge: isEn ? 'N2+ · Branch' : '次夜起 · 暴虐',
          icon: 'death-revive',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'Because {actor} killed a player neighboring a Minion, "Tyranny" was placed (may kill up to 2 players next night)'
            : '因{actor}杀死了与爪牙邻近的玩家，放置「暴虐」标记（下晚可选择至多 2 名玩家死亡）',
          steps: [
            {
              kind: 'branch',
              id: 'baojun-tyranny-mode',
              title: isEn ? 'Tyranny action' : '暴虐操作',
              prompt: isEn
                ? 'Choose whether to place "Tyranny" or resolve a 2-player kill'
                : '选择放置「暴虐」标记或结算暴虐夜双杀',
              branches: [
                {
                  id: 'mark-tyranny',
                  label: isEn
                    ? 'Killed Minion neighbor (place "Tyranny")'
                    : '杀死爪牙邻座（放置「暴虐」标记）',
                  template: isEn
                    ? 'Because {actor} killed a player neighboring a Minion, "Tyranny" was placed (may kill up to 2 players next night)'
                    : '因{actor}杀死了与爪牙邻近的玩家，放置「暴虐」标记（下晚可选择至多 2 名玩家死亡）',
                },
                {
                  id: 'double-kill',
                  label: isEn
                    ? 'Tyranny night: kill 2 players in order'
                    : '暴虐夜依次选择 2 名玩家死亡（同步记死亡）',
                  template: isEn
                    ? 'Under "Tyranny", {actor} chose {target1:First player} and {target2:Second player} in order; {target1} and {target2} died'
                    : '{actor}在「暴虐」状态下依次选择了{target1:第1名玩家}、{target2:第2名玩家}，{target1}、{target2}死亡了',
                  statusEffect: { target: 'target', kind: 'dead' },
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 20. 典狱长 (dianyuzhang)
  {
    id: 'dianyuzhang',
    edition: 'shanyu',
    mechanics: { timing: ['every-night', 'other-nights', 'day'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-players-deferred',
          label: isEn ? 'Choose up to 3 players ("Sentenced")' : '选择 3 名玩家',
          hint: isEn
            ? 'Places "Sentenced" marker for tomorrow’s execution and next night'
            : '每晚选择至多 3 名玩家，放置「判罚」标记',
          icon: 'choose',
          badge: isEn ? 'Night · Mark' : '每晚 · 判罚',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-players',
            expectedCount: 3,
            defaultNote: isEn ? '"Sentenced" placed' : '放置「判罚」标记',
          },
        },
        makeCuratedActionSuggestion({
          id: 'curated-dianyuzhang-resolve',
          label: isEn
            ? 'Night*: resolve last night’s "Sentenced" deaths'
            : '次夜起结算上晚「判罚」死亡',
          hint: isEn
            ? 'If one was executed today, remaining die; otherwise Storyteller kills one'
            : '今日有「判罚」处决则其余全部死亡，否则说书人指定其中 1 人死亡',
          badge: isEn ? 'N2+ · Kill' : '次夜起 · 结算',
          icon: 'death-revive',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'No "Sentenced" player died by execution today; the Storyteller killed "Sentenced" player {target:Sentenced victim}'
            : '今日无「判罚」玩家死于处决，说书人令「判罚」玩家{target:死亡的判罚玩家}死亡了',
          steps: [
            {
              kind: 'branch',
              id: 'dianyuzhang-resolve-mode',
              title: isEn ? 'Execution check' : '判罚结算分支',
              prompt: isEn
                ? 'Did a "Sentenced" player die by execution today?'
                : '今日白天是否有「判罚」玩家死于处决',
              branches: [
                {
                  id: 'executed-kill-rest',
                  label: isEn
                    ? 'Executed today → remaining "Sentenced" die'
                    : '有「判罚」被处决 → 其余「判罚」玩家死亡',
                  template: isEn
                    ? 'As a "Sentenced" player died by execution today ("Died Today" removed), the remaining "Sentenced" players {players:Remaining sentenced players} died'
                    : '因今日有「判罚」玩家死于处决（移除「死于今日」标记），其余「判罚」玩家{players:其余判罚玩家}死亡了',
                  statusEffect: { target: 'target', kind: 'dead' },
                },
                {
                  id: 'no-exec-kill-one',
                  label: isEn
                    ? 'None executed → Storyteller kills 1 "Sentenced"'
                    : '无「判罚」被处决 → 说书人指定 1 人死亡',
                  template: isEn
                    ? 'No "Sentenced" player died by execution today; the Storyteller killed "Sentenced" player {target:Sentenced victim}'
                    : '今日无「判罚」玩家死于处决，说书人令「判罚」玩家{target:死亡的判罚玩家}死亡了',
                  statusEffect: { target: 'target', kind: 'dead' },
                },
              ],
            },
          ],
        }),
        makeCuratedActionSuggestion({
          id: 'curated-dianyuzhang-day-mark',
          label: isEn
            ? 'Day: mark executed "Sentenced" ("Died Today")'
            : '白天记录「判罚」玩家死于处决（放置「死于今日」标记）',
          hint: isEn
            ? 'Does not re-trigger death status'
            : '标记今日已被处决的「判罚」玩家（不重复触发死亡）',
          badge: isEn ? 'Day · Mark' : '白天 · 标记',
          icon: 'choose',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'Today\'s executed "Sentenced" player is {target:Executed sentenced player}; placed {actor}\'s "Died Today" reminder'
            : '今日白天带有「判罚」标记的{target:已死于处决的判罚玩家}已死于处决，放置{actor}的「死于今日」标记',
        }),
      ]
    },
  },

  // 21. 姑获鸟 (guhuoniao) — 修正原整卡误标 oncePerGame: true / worksWhileDead: true
  {
    id: 'guhuoniao',
    edition: 'shanyu',
    mechanics: { timing: ['other-nights', 'day'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-then-death',
          label: isEn
            ? 'Kill 1 player (Night 2+)'
            : '每晚*选择 1 名玩家（同步记死亡）',
          hint: isEn
            ? 'Stays primary even after gaining a Minion ability once per game'
            : '除首夜外每晚选择 1 名玩家并同步记死亡（获得爪牙能力后不折叠）',
          icon: 'death-revive',
          badge: isEn ? 'N2+ · Kill' : '次夜起 · 击杀',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          exemptFromOnceDemotion: true,
          action: {
            kind: 'choose-players',
            expectedCount: 1,
            followUp: { kind: 'target-died' },
          },
        },
        makeCuratedActionSuggestion({
          id: 'curated-guhuoniao-gain',
          label: isEn
            ? 'Executed Minion: gain their ability (once)'
            : '爪牙死于处决：获得该爪牙能力（每局限一次）',
          hint: isEn
            ? 'Once per game; attaches the Minion’s ability and quick actions automatically'
            : '每局限一次；自动挂载该爪牙快捷能力且不折叠每晚击杀',
          badge: isEn ? 'Once · Gain' : '限次 · 获得',
          icon: 'gain-ability',
          timingOverride: ['day', 'other-nights'],
          worksWhileDeadOverride: false,
          oncePerGame: true,
          template: isEn
            ? 'Minion {target:Executed Minion} died by execution; {actor} gained the {role:Minion character} ability ("Gained Ability" placed)'
            : '爪牙{target:死于处决的爪牙}死于处决，{actor}获得了{role:该爪牙角色}的能力（放置「获得能力」标记）',
        }),
      ]
    },
  },

  // 22. 奸佞 (jianning) — 吸收用户修订：逗号区分「当晚，死亡的爪牙」；修正原误标 on-death / worksWhileDead: true
  {
    id: 'jianning',
    edition: 'shanyu',
    mechanics: { timing: ['other-nights'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-then-death',
          label: isEn
            ? 'Kill 1 player (Night 2+)'
            : '每晚*选择 1 名玩家（同步记死亡）',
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
          id: 'curated-jianning-minion-kill',
          label: isEn
            ? 'Dead Minion night kill (dies if Good)'
            : '爪牙死亡当晚发动奸佞能力（选 1 人，善良则死亡）',
          hint: isEn
            ? 'Triggered tonight for Minions who died in day or night; Monk/Soldier do not block'
            : '白天或夜晚死亡的爪牙均在当晚触发；目标善良则同步记死亡（僧侣/士兵无法免疫）',
          badge: isEn ? 'N2+ · 2-Step' : '次夜起 · 爪牙刀',
          icon: 'death-revive',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'Due to {actor}, tonight, dead Minion {target1:Dead Minion} ("Minion Died" placed) chose {target2:Target player}'
            : '因{actor}能力，当晚，死亡的爪牙{target1:死亡的爪牙}（放置「爪牙死亡」标记）选择了{target2:目标玩家}',
          steps: [
            {
              kind: 'template',
              id: 'jianning-minion-pick',
              title: isEn ? 'Dead Minion & target' : '选择死亡爪牙与目标',
              template: isEn
                ? 'Due to {actor}, tonight, dead Minion {target1:Dead Minion} ("Minion Died" placed) chose {target2:Target player}'
                : '因{actor}能力，当晚，死亡的爪牙{target1:死亡的爪牙}（放置「爪牙死亡」标记）选择了{target2:目标玩家}',
            },
            {
              kind: 'branch',
              id: 'jianning-target-align',
              title: isEn ? 'Target alignment' : '目标阵营结算',
              prompt: isEn
                ? 'Is the chosen target Good?'
                : '选择被选目标是否为善良玩家',
              branches: [
                {
                  id: 'target-good',
                  label: isEn
                    ? 'Good player (dies)'
                    : '目标是善良玩家（同步记死亡）',
                  template: isEn
                    ? '{target2} is Good; {target2} died'
                    : '{target2}是善良玩家，{target2}死亡了',
                  statusEffect: { target: 'target', kind: 'dead' },
                },
                {
                  id: 'target-evil',
                  label: isEn
                    ? 'Not Good (did not die)'
                    : '目标是邪恶玩家（未死亡）',
                  template: isEn
                    ? '{target2} is not Good and did not die'
                    : '{target2}不是善良玩家，未死亡',
                },
              ],
            },
          ],
        }),
      ]
    },
  },
]
