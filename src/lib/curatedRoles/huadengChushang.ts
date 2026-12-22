import {
  makeCuratedActionSuggestion,
  type CuratedRoleSpec,
} from './shared'

export const HUADENG_CHUSHANG_CURATED_SPECS: readonly CuratedRoleSpec[] = [
  // =========================================================================
  // 一、华灯初上 · 镇民 (1–13 + 戏子（改）)
  // =========================================================================

  // 1. 半仙 (banxian)
  {
    id: 'banxian',
    edition: 'huadeng',
    mechanics: { timing: ['every-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-banxian-redirect',
          label: isEn
            ? 'Redirect night choice to an evil player'
            : '夜晚转移能力目标至另一名邪恶玩家',
          hint: isEn
            ? 'Pick the acting player and the evil player who receives the redirected ability'
            : '记录发动能力的玩家与承受转移效果的替代邪恶玩家',
          badge: isEn ? 'Night' : '每晚转移',
          icon: 'choose',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{target1:Acting player} chose {actor} at night; redirected by {actor} to evil player {target2:Evil substitute}'
            : '{target1:发动能力玩家}在夜晚选择了{actor}，因{actor}能力改为选中了邪恶玩家{target2:替代邪恶玩家}',
        }),
      ]
    },
  },

  // 2. 变脸师 (bianlianshi)
  {
    id: 'bianlianshi',
    edition: 'huadeng',
    mechanics: { timing: ['day', 'other-nights'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'gain-ability',
          label: isEn
            ? 'Gain madly-claimed Good ability (until dusk)'
            : '获得疯狂证明的善良角色能力（放置「是变脸师」标记）',
          hint: isEn
            ? 'Attaches the chosen Good role ability and its quick actions until dusk'
            : '点选当晚获得的善良角色能力，自动联动挂载其对应快捷操作至下个黄昏',
          icon: 'gain-ability',
          badge: isEn ? 'N2+ · Gain' : '次夜起 · 获得',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          action: { kind: 'gain-ability' },
        },
        makeCuratedActionSuggestion({
          id: 'curated-bianlianshi-mad',
          label: isEn
            ? 'Day: mad about being a Good character'
            : '白天疯狂证明自己为善良角色',
          hint: isEn
            ? 'Record the Good character claimed during the day'
            : '记录白天疯狂证明的善良角色，便于当晚判定是否给予能力',
          badge: isEn ? 'Day · Mad' : '白天 · 疯狂',
          icon: 'mad',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} was mad during the day about being {role:Good character}'
            : '{actor}在白天“疯狂”地证明自己是{role:善良角色}',
        }),
        makeCuratedActionSuggestion({
          id: 'curated-bianlianshi-dusk-lose',
          label: isEn
            ? 'Dusk: lose all gained abilities'
            : '黄昏到期：失去此前获得的额外能力',
          hint: isEn
            ? 'Clears previously gained extra abilities and removes "Is Bianlianshi"'
            : '一键清理临时获得的额外能力并移除「是变脸师」标记',
          badge: isEn ? '1-Click · Day' : '一键 · 白天',
          icon: 'role-change',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          isStatic: true,
          template: isEn
            ? 'At dusk, {actor} lost all gained abilities ("Is Bianlianshi" removed)'
            : '黄昏到来，{actor}失去了所有额外能力（移除「是变脸师」标记）',
        }),
      ]
    },
  },

  // 3. 打更人 (dagengren)
  {
    id: 'dagengren',
    edition: 'huadeng',
    mechanics: { timing: ['other-nights'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-dagengren-guess',
          label: isEn
            ? 'Guess distance to first death ("Alert")'
            : '猜测今晚首个死亡玩家与自己的距离（放置「警惕」标记）',
          hint: isEn
            ? 'Record the numeric distance guessed on Night 2+'
            : '记录打更人比划的距离数字并放置「警惕」标记',
          badge: isEn ? 'N2+ · Guess' : '次夜起 · 猜测',
          icon: 'choose',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          template: isEn
            ? "{actor} guessed the distance to tonight's first death is {number:Distance} (\"Alert\" placed)"
            : '{actor}猜测今晚首个死亡玩家与自己的距离为 {number:猜测距离}（放置「警惕」标记）',
        }),
        makeCuratedActionSuggestion({
          id: 'curated-dagengren-hit',
          label: isEn
            ? 'Guess hit: no other players can die tonight'
            : '猜测命中：今晚除打更人外所有玩家不会死亡',
          hint: isEn
            ? 'Choose whether Dagengren survives or dies after blocking other deaths'
            : '选择打更人自身在阻止今晚其他死亡后存活或死亡',
          badge: isEn ? 'N2+ · Branch' : '次夜起 · 分支',
          icon: 'death-revive',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} guessed the distance correctly; no other players can die tonight ({actor} did not die)'
            : '{actor}猜测距离命中，今晚除{actor}以外所有玩家不会死亡（{actor}未死亡）',
          steps: [
            {
              kind: 'branch',
              id: 'dagengren-hit-outcome',
              title: isEn ? 'Dagengren outcome' : '打更人自身状态',
              prompt: isEn
                ? 'Did Dagengren die after triggering?'
                : '选择触发后打更人是否死亡',
              branches: [
                {
                  id: 'survive',
                  label: isEn ? 'Dagengren survives' : '打更人存活',
                  template: isEn
                    ? '{actor} guessed the distance correctly; no other players can die tonight ({actor} did not die)'
                    : '{actor}猜测距离命中，今晚除{actor}以外所有玩家不会死亡（{actor}未死亡）',
                },
                {
                  id: 'actor-dies',
                  label: isEn ? 'Dagengren dies' : '打更人死亡（同步记自身死亡）',
                  template: isEn
                    ? '{actor} guessed the distance correctly; no other players can die tonight, and {actor} died'
                    : '{actor}猜测距离命中，今晚除{actor}以外所有玩家不会死亡，{actor}死亡了',
                  statusEffect: { target: 'actor', kind: 'dead' },
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 4. 店小二 (dianxiaoer) — 吸收用户修订：入场即标记熟客与醉酒，兼容涡流等令邪恶玩家醉酒
  {
    id: 'dianxiaoer',
    edition: 'huadeng',
    mechanics: { timing: ['first-night', 'setup'], oncePerGame: false, worksWhileDead: true },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'learn-players',
          label: isEn
            ? 'Night 1: learn 2 players (1 drunk)'
            : '首夜得知 2 名玩家（其中 1 人醉酒）',
          hint: isEn
            ? 'Point to the "Regular" and "Drunk" players (may include Evil under Vortox/etc.)'
            : '向店小二指出「熟客」与「醉酒」两名玩家（受涡流等影响时可包含邪恶玩家）',
          icon: 'learn',
          badge: isEn ? 'N1 · Learn' : '首夜 · 得知',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'learn-players',
            expectedCount: 2,
            defaultNote: isEn ? '1 of them is drunk' : '其中有1人醉酒',
          },
        },
        makeCuratedActionSuggestion({
          id: 'curated-dianxiaoer-setup',
          label: isEn
            ? 'Setup: assign Regular & Drunk player (persists on death)'
            : '开局标记「熟客」与「醉酒」玩家（入场生效，死后持续）',
          hint: isEn
            ? 'Marks 1 of the 2 learned players drunk at setup (persists if dead; may pick Evil under Vortox)'
            : '入场即令所选 2 名将得知玩家中的 1 人醉酒（受涡流等影响时可选择邪恶玩家）',
          badge: isEn ? 'Setup · 2-Step' : '开局 · 二步',
          icon: 'poison-drunk',
          timingOverride: ['setup'],
          worksWhileDeadOverride: true,
          template: isEn
            ? 'At setup, {actor} placed "Regular" on {target1:Regular (sober player)} and "Drunk" on {target2:Drunk player}'
            : '开局准备，{actor}将「熟客」标记放于{target1:熟客（清醒玩家，可为任意阵营）}，将「醉酒」标记放于{target2:醉酒玩家（可为任意阵营）}',
          steps: [
            {
              kind: 'template',
              id: 'dianxiaoer-setup-targets',
              title: isEn ? 'Regular & Drunk players' : '选择熟客与醉酒玩家',
              template: isEn
                ? 'At setup, {actor} placed "Regular" on {target1:Regular (sober player)} and "Drunk" on {target2:Drunk player}'
                : '开局准备，{actor}将「熟客」标记放于{target1:熟客（清醒玩家，可为任意阵营）}，将「醉酒」标记放于{target2:醉酒玩家（可为任意阵营）}',
            },
            {
              kind: 'branch',
              id: 'dianxiaoer-setup-drunk-apply',
              title: isEn ? 'Apply drunk status' : '醉酒状态生效',
              prompt: isEn
                ? 'Apply drunk to the second selected player?'
                : '确认是否立即对醉酒目标施加醉酒状态',
              branches: [
                {
                  id: 'apply-drunk',
                  label: isEn
                    ? 'Mark Drunk target drunk (persists on death)'
                    : '令醉酒目标进入醉酒状态（死后持续）',
                  template: isEn
                    ? '{target2} became drunk (persists even if {actor} dies)'
                    : '{target2}醉酒了（即使{actor}死亡仍持续）',
                  statusEffect: { target: 'target', kind: 'drunk' },
                },
                {
                  id: 'actor-impaired',
                  label: isEn
                    ? 'Dianxiaoer impaired (not applied yet)'
                    : '店小二自身醉酒/中毒暂未致醉',
                  template: isEn
                    ? '(no player became drunk yet while {actor} is impaired)'
                    : '（因{actor}自身醉酒/中毒，暂未造成目标醉酒）',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 5. 歌伶 (geling)
  {
    id: 'geling',
    edition: 'huadeng',
    mechanics: { timing: ['day', 'other-nights'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-geling-audience',
          label: isEn
            ? 'Day: publicly choose performance audience (once)'
            : '白天公开选择演出观众（限一次）',
          hint: isEn
            ? 'Once per game; pick audience members and record if the Demon attended'
            : '每局限一次；多选观众玩家并记录恶魔是否成为观众',
          badge: isEn ? 'Once · Day' : '限次 · 白天',
          icon: 'choose',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          oncePerGame: true,
          template: isEn
            ? '{actor} proposed a performance and chose audience: {players:Audience} ("No ability" placed)'
            : '{actor}提议观看演出并选择了观众：{players:观众玩家}（放置「失去能力」标记）',
          steps: [
            {
              kind: 'template',
              id: 'geling-audience-pick',
              title: isEn ? 'Choose audience' : '选择观众玩家',
              template: isEn
                ? '{actor} proposed a performance and chose audience: {players:Audience} ("No ability" placed)'
                : '{actor}提议观看演出并选择了观众：{players:观众玩家}（放置「失去能力」标记）',
            },
            {
              kind: 'branch',
              id: 'geling-demon-check',
              title: isEn ? 'Demon check' : '恶魔是否在观众中',
              prompt: isEn
                ? 'Did the Demon attend the performance?'
                : '选择恶魔是否成为了观众',
              branches: [
                {
                  id: 'demon-attended',
                  label: isEn
                    ? 'Demon attended (dies tonight)'
                    : '恶魔成为观众（放置「死亡」标记，当晚死亡）',
                  template: isEn
                    ? 'the Demon attended ("Dead" placed; {actor} will die tonight)'
                    : '恶魔成为了观众（放置「死亡」标记，{actor}将在当晚死亡）',
                },
                {
                  id: 'no-demon',
                  label: isEn ? 'Demon did not attend' : '恶魔未成为观众',
                  template: isEn
                    ? 'the Demon did not attend'
                    : '恶魔未成为观众',
                },
                {
                  id: 'pending',
                  label: isEn ? 'Pending tonight' : '待当晚结算',
                  template: isEn
                    ? "(pending tonight's resolution)"
                    : '（待当晚结算）',
                },
              ],
            },
          ],
        }),
        makeCuratedActionSuggestion({
          id: 'curated-geling-night-death',
          label: isEn
            ? 'Tonight: die because Demon attended'
            : '当晚因恶魔成为观众而死亡',
          hint: isEn
            ? 'Marks Geling dead at night (not folded by daytime once-per-game use)'
            : '同步记自身死亡（不受白天限次能力已用影响）',
          badge: isEn ? '1-Click · N2+' : '一键 · 次夜起',
          icon: 'death-revive',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          exemptFromOnceDemotion: true,
          isStatic: true,
          statusEffect: { target: 'actor', kind: 'dead' },
          template: isEn
            ? 'Because the Demon attended the daytime performance, {actor} died'
            : '因恶魔成为了白天演出的观众，{actor}死亡了',
        }),
      ]
    },
  },

  // 6. 和尚 (heshang)
  {
    id: 'heshang',
    edition: 'huadeng',
    mechanics: { timing: ['every-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-heshang-trigger',
          label: isEn
            ? 'Nullify evil ability affecting alive neighbor'
            : '挡下邪恶能力并唤醒得知触发（放置「已生效」标记）',
          hint: isEn
            ? 'Blocks the first evil ability affecting an alive neighbor until dawn'
            : '记录被挡下的邪恶玩家与受保护的存活邻座（持续至下个黎明）',
          badge: isEn ? 'Night' : '每晚阻断',
          icon: 'choose',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          template: isEn
            ? "{target1:Evil player}'s ability targeted/affected {actor}'s alive neighbor {target2:Alive neighbor}; nullified until dawn (\"Triggered\" placed) and {actor} was notified"
            : '{target1:邪恶玩家}的能力选择/影响了{actor}的存活邻座{target2:邻近存活玩家}，因{actor}能力改为不生效直至下个黎明（放置「已生效」标记），{actor}得知自身能力被触发',
        }),
      ]
    },
  },

  // 7. 锦衣卫 (jinyiwei) — 修正原误标 worksWhileDead: true
  {
    id: 'jinyiwei',
    edition: 'huadeng',
    mechanics: { timing: ['other-nights', 'day'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      const defaultNote = isEn
        ? 'protected ("Protected" until dusk)'
        : '放置「保护」标记至下个黄昏'
      return [
        {
          id: 'choose-guard',
          label: isEn
            ? 'Choose 1 player to protect (until dusk)'
            : '每晚*选择 1 名玩家（放置「保护」标记至下个黄昏）',
          hint: isEn
            ? `Auto-fills note "${defaultNote}"`
            : `自动预填说明「${defaultNote}」`,
          icon: 'choose',
          badge: isEn ? 'N2+ · Protect' : '次夜起 · 保护',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-players',
            expectedCount: 1,
            defaultNote,
          },
        },
        makeCuratedActionSuggestion({
          id: 'curated-jinyiwei-substitute',
          label: isEn
            ? 'Die instead of protected player'
            : '代替被保护玩家死亡（同步记自身死亡）',
          hint: isEn
            ? 'Marks only Jinyiwei dead; the protected player stays alive'
            : '精准只标记锦衣卫死亡，不误标被保护玩家',
          badge: isEn ? 'Substitute' : '替死结算',
          icon: 'death-revive',
          timingOverride: ['other-nights', 'day'],
          worksWhileDeadOverride: false,
          statusEffect: { target: 'actor', kind: 'dead' },
          template: isEn
            ? '{actor} died instead of {target:Protected player} (prevented their death and removed "Protected")'
            : '{actor}代替{target:被保护玩家}死亡了（阻止其死亡并移除「保护」标记）',
        }),
      ]
    },
  },

  // 8. 郎中 (langzhong)
  {
    id: 'langzhong',
    edition: 'huadeng',
    mechanics: { timing: ['every-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-langzhong-word',
          label: isEn
            ? 'Choose 1 player & record learned word'
            : '选择 1 名其他玩家并记录得知的能力相关词语',
          hint: isEn
            ? 'Pick another player and enter the keyword given by the Storyteller'
            : '选目标玩家并填写告知郎中的能力相关词语',
          badge: isEn ? 'Night · Word' : '每晚 · 词语',
          icon: 'learn',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} chose {target:Target player} and learned the word: "{text:Ability-related word}"'
            : '{actor}选择了{target:目标玩家}，得知词语：「{text:能力相关词语}」',
        }),
      ]
    },
  },

  // 9. 钦天监 (qintianjian) — 吸收用户修订：新增邻近有邪恶得知错误信息选项
  {
    id: 'qintianjian',
    edition: 'huadeng',
    mechanics: { timing: ['first-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      const sidePairs = isEn
        ? ([
            ['left', 'Left side'],
            ['right', 'Right side'],
            ['tie', 'Both sides equal'],
          ] as const)
        : ([
            ['left', '左侧'],
            ['right', '右侧'],
            ['tie', '两侧相同'],
          ] as const)
      return [
        ...sidePairs.map(([key, label]) => ({
          id: `instant-side-${key}`,
          label: isEn ? `Learn: ${label}` : `得知：${label}`,
          hint: isEn
            ? `Logs "learned: ${label}" (gives false info if a neighbor is Evil)`
            : `直接记为「得知了：${label}」（若邻座有邪恶玩家则告知错误信息）`,
          icon: 'learn' as const,
          badge: isEn ? '1-Click' : '一键写入',
          timingOverride: ['first-night' as const],
          worksWhileDeadOverride: false,
          action: {
            kind: 'instant-snippet' as const,
            buildSnippet: (actorToken: string) =>
              isEn
                ? `${actorToken} learned: ${label}`
                : `${actorToken}得知了：${label}`,
          },
        })),
        makeCuratedActionSuggestion({
          id: 'curated-qintianjian-adjacent-evil',
          label: isEn
            ? 'Evil neighbor: learn false info'
            : '邻近有邪恶玩家：得知错误信息',
          hint: isEn
            ? 'Pick the false direction told when a neighboring player is Evil'
            : '当邻近玩家中有邪恶阵营时，记录实际告知的错误方向',
          badge: isEn ? 'N1 · False' : '首夜 · 误导',
          icon: 'learn',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'Because a neighbor is Evil, {actor} learned false info: Left side'
            : '由于邻近的玩家中有邪恶阵营，{actor}得知错误信息：左侧',
          steps: [
            {
              kind: 'branch',
              id: 'qintianjian-false-direction',
              title: isEn ? 'False direction shown' : '错误信息方向',
              prompt: isEn
                ? 'Choose the false direction shown to Qintianjian'
                : '选择因邻座邪恶而告知的错误方向',
              branches: [
                {
                  id: 'false-left',
                  label: isEn ? 'False info: Left side' : '得知错误信息：左侧',
                  template: isEn
                    ? 'Because a neighbor is Evil, {actor} learned false info: Left side'
                    : '由于邻近的玩家中有邪恶阵营，{actor}得知错误信息：左侧',
                },
                {
                  id: 'false-right',
                  label: isEn ? 'False info: Right side' : '得知错误信息：右侧',
                  template: isEn
                    ? 'Because a neighbor is Evil, {actor} learned false info: Right side'
                    : '由于邻近的玩家中有邪恶阵营，{actor}得知错误信息：右侧',
                },
                {
                  id: 'false-tie',
                  label: isEn
                    ? 'False info: Both sides equal'
                    : '得知错误信息：两侧相同',
                  template: isEn
                    ? 'Because a neighbor is Evil, {actor} learned false info: Both sides equal'
                    : '由于邻近的玩家中有邪恶阵营，{actor}得知错误信息：两侧相同',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 10. 悟道者 (wudaozhe)
  {
    id: 'wudaozhe',
    edition: 'huadeng',
    mechanics: { timing: ['passive', 'setup'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-wudaozhe-transform',
          label: isEn
            ? 'Affected by evil: become not-in-play Townsfolk'
            : '被邪恶能力选择/影响，立即变为不在场镇民',
          hint: isEn
            ? 'Updates the live round-table role and clears cognitive override'
            : '自动更新圆桌角色为新镇民并解除认知覆盖',
          badge: isEn ? 'Role Change' : '变身镇民',
          icon: 'role-change',
          timingOverride: ['passive'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'Targeted/affected by evil player {target:Evil player}; {actor} is now {role:Not-in-play Townsfolk} ("Is Wudaozhe" removed)'
            : '因邪恶玩家{target:触发的邪恶玩家}的能力选择/影响，{actor}现在是{role:不在场镇民角色}（移除「是悟道者」标记）',
        }),
        makeCuratedActionSuggestion({
          id: 'curated-wudaozhe-setup',
          label: isEn
            ? 'Setup: thinks they are an Outsider'
            : '开局认知覆盖（以为自己是某外来者）',
          hint: isEn
            ? 'Sets perceived Outsider role and true Wudaozhe identity'
            : '自动联动圆桌表里角色并放置「是悟道者」标记',
          badge: isEn ? 'Setup' : '开局认知',
          icon: 'role-change',
          timingOverride: ['setup'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} is now @Wudaozhe (thinks they are {role:Perceived Outsider}) ("Is Wudaozhe" placed)'
            : '{actor}现在是@悟道者（以为自己是{role:以为的外来者角色}）（放置「是悟道者」标记）',
        }),
      ]
    },
  },

  // 11. 熊孩子 (xionghaizi)
  {
    id: 'xionghaizi',
    edition: 'huadeng',
    mechanics: { timing: ['every-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-xionghaizi-prank',
          label: isEn
            ? 'Choose 1 Townsfolk role ("Prank" until dusk)'
            : '选择 1 个镇民角色（放置「捣蛋」标记至下个黄昏）',
          hint: isEn
            ? 'If in play, that Townsfolk gets false info until dusk'
            : '所选镇民角色在场时放置「捣蛋」标记，使其产生错误信息直至下个黄昏',
          badge: isEn ? 'Night' : '每晚捣蛋',
          icon: 'choose',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} chose {role:Townsfolk character} (if in play, "Prank" placed; their ability yields false info until dusk)'
            : '{actor}选择了{role:镇民角色}（若在场则放置「捣蛋」标记，其能力产生错误信息直至下个黄昏）',
        }),
      ]
    },
  },

  // 12. 戏子 (xizi) — 原版
  {
    id: 'xizi',
    edition: 'huadeng',
    mechanics: { timing: ['passive', 'first-night', 'setup'], oncePerGame: false, worksWhileDead: true },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-xizi-swap',
          label: isEn ? 'Invert win/loss outcome' : '终局对调胜负结果',
          hint: isEn
            ? 'Works even if dead and stays primary during the End phase'
            : '死后仍生效且终局阶段保持主推',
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
              id: 'xizi-swap-outcome',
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
        makeCuratedActionSuggestion({
          id: 'curated-xizi-n1',
          label: isEn
            ? 'Night 1: all Xizi recognize each other'
            : '首夜所有戏子唤醒互认',
          hint: isEn
            ? 'One-click Night 1 mutual recognition log'
            : '首夜一键记录所有戏子玩家唤醒互认',
          badge: isEn ? '1-Click · N1' : '一键 · 首夜',
          icon: 'learn',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          isStatic: true,
          template: isEn
            ? 'On Night 1, all Xizi players woke to recognize each other'
            : '首夜所有@戏子玩家唤醒互认',
        }),
        makeCuratedActionSuggestion({
          id: 'curated-xizi-setup',
          label: isEn
            ? 'Setup: all Good players are Xizi'
            : '开局标记（所有善良玩家都是戏子）',
          hint: isEn
            ? 'One-click setup note'
            : '开局一键记录戏子替代所有善良玩家角色标记',
          badge: isEn ? 'Setup' : '开局标记',
          icon: 'choose',
          timingOverride: ['setup'],
          worksWhileDeadOverride: false,
          isStatic: true,
          template: isEn
            ? 'Xizi is in play (all Good players are Xizi)'
            : '@戏子在场（所有善良玩家均为@戏子）',
        }),
      ]
    },
  },

  // 12b. 戏子（改） (xizigai) — 吸收用户修订：官方百科改版适配
  {
    id: 'xizigai',
    edition: 'huadeng',
    fallbackAbility: {
      zh: '其他善良玩家醉酒（旅行者除外），你们互相认识且无法转变阵营，对调胜负结果，即使你失去能力。',
      en: 'Other Good players are drunk (except Travelers). You know each other and cannot change alignment. Win/loss results are inverted, even if you lose your ability.',
    },
    mechanics: { timing: ['passive', 'first-night', 'setup'], oncePerGame: false, worksWhileDead: true },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-xizigai-swap',
          label: isEn
            ? 'Invert win/loss outcome (even without ability)'
            : '终局对调胜负结果（即使失去能力）',
          hint: isEn
            ? 'Works even if dead or without ability; stays primary in the End phase'
            : '即使死亡或失去能力仍生效，终局阶段保持主推',
          badge: isEn ? 'Endgame' : '终局判定',
          icon: 'role-change',
          timingOverride: ['passive'],
          worksWhileDeadOverride: true,
          allowInEndPhase: true,
          template: isEn
            ? 'Evil would have won, but {actor} inverted the outcome (even if dead or without ability); Good team wins'
            : '原应邪恶阵营获胜，因{actor}能力对调胜负（即使死亡或失去能力仍生效），最终善良阵营获胜',
          steps: [
            {
              kind: 'branch',
              id: 'xizigai-swap-outcome',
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
                    ? 'Evil would have won, but {actor} inverted the outcome (even if dead or without ability); Good team wins'
                    : '原应邪恶阵营获胜，因{actor}能力对调胜负（即使死亡或失去能力仍生效），最终善良阵营获胜',
                },
                {
                  id: 'good-to-evil',
                  label: isEn
                    ? 'Good would win → Evil wins'
                    : '原善良胜 → 邪恶阵营获胜',
                  template: isEn
                    ? 'Good would have won, but {actor} inverted the outcome (even if dead or without ability); Evil team wins'
                    : '原应善良阵营获胜，因{actor}能力对调胜负（即使死亡或失去能力仍生效），最终邪恶阵营获胜',
                },
              ],
            },
          ],
        }),
        makeCuratedActionSuggestion({
          id: 'curated-xizigai-n1',
          label: isEn
            ? 'Night 1: all Good players recognize each other'
            : '首夜所有善良玩家唤醒互认',
          hint: isEn
            ? 'One-click Night 1 mutual recognition (cannot change alignment)'
            : '首夜一键记录所有善良玩家互认且无法转变阵营',
          badge: isEn ? '1-Click · N1' : '一键 · 首夜',
          icon: 'learn',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          isStatic: true,
          template: isEn
            ? 'On Night 1, due to {actor}, all Good players woke to recognize each other (and cannot change alignment)'
            : '首夜因{actor}能力，所有善良玩家唤醒互相认识（且无法转变阵营）',
        }),
        makeCuratedActionSuggestion({
          id: 'curated-xizigai-setup-drunk',
          label: isEn
            ? 'Setup: other non-Traveler Good players drunk'
            : '开局标记其他非旅行者善良玩家醉酒',
          hint: isEn
            ? 'Multi-select other Good players (excludes actor, Travelers, and jinxed roles) or log a quick note'
            : '推荐多选其他非旅行者善良玩家（排除戏子本人、旅行者与相克角色）或一键简记',
          badge: isEn ? 'Setup · Branch' : '开局 · 醉酒',
          icon: 'poison-drunk',
          timingOverride: ['setup'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'At setup, due to {actor}, other Good players {players:Other non-Traveler Good players} became drunk (excluding Travelers and actor)'
            : '开局因{actor}能力，其他善良玩家{players:其他非旅行者善良玩家}醉酒了（旅行者与戏子本人除外）',
          steps: [
            {
              kind: 'branch',
              id: 'xizigai-drunk-mode',
              title: isEn ? 'Drunk marking mode' : '醉酒标记方式',
              prompt: isEn
                ? 'Choose multi-select marking or a quick note'
                : '选择精准多选标记或仅作简记',
              branches: [
                {
                  id: 'select-good',
                  label: isEn
                    ? 'Pick other non-Traveler Good players to mark drunk (excludes actor/Travelers)'
                    : '多选其他非旅行者善良玩家标记醉酒（推荐，排除戏子本人与旅行者/相克角色）',
                  template: isEn
                    ? 'At setup, due to {actor}, other Good players {players:Other non-Traveler Good players} became drunk (excluding Travelers and actor)'
                    : '开局因{actor}能力，其他善良玩家{players:其他非旅行者善良玩家}醉酒了（旅行者与戏子本人除外）',
                  statusEffect: { target: 'target', kind: 'drunk' },
                },
                {
                  id: 'note-only',
                  label: isEn
                    ? 'Quick note only (without batch-marking round table)'
                    : '一键简记其他善良玩家醉酒（不批量修改圆桌状态）',
                  template: isEn
                    ? 'At setup, due to {actor}, all other non-Traveler Good players are drunk and cannot change alignment'
                    : '开局因{actor}能力，除{actor}与旅行者外的其他善良玩家进入醉酒状态（且无法转变阵营）',
                },
              ],
            },
          ],
        }),
        makeCuratedActionSuggestion({
          id: 'curated-xizigai-block-align',
          label: isEn
            ? 'Blocked alignment change (stays Good)'
            : '阻止阵营转变（仍保持善良阵营）',
          hint: isEn
            ? 'Log when a Good player cannot change alignment due to Xizi (Revised)'
            : '记录因戏子（改）能力导致善良玩家无法转变阵营',
          badge: isEn ? 'Passive' : '阵营锁定',
          icon: 'choose',
          timingOverride: ['passive'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{target:Good player} could not change alignment due to {actor} and remains Good'
            : '{target:善良玩家}因{actor}能力无法转变阵营，仍保持善良阵营',
        }),
      ]
    },
  },

  // 13. 阴阳师 (yinyangshi)
  {
    id: 'yinyangshi',
    edition: 'huadeng',
    mechanics: { timing: ['first-night'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'learn-roles',
          label: isEn
            ? 'Learn 2 Good & 2 Evil roles'
            : '得知两个善良与两个邪恶角色',
          hint: isEn
            ? 'Pick 4 script roles (marked "In play" / "Not in play")'
            : '直接进入剧本角色多选（对应「在场 / 不在场」标记）',
          icon: 'learn',
          badge: isEn ? 'Direct' : '直达',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'learn-roles',
            defaultNote: isEn ? '2 of them in play' : '其中有2个在场',
          },
        },
      ]
    },
  },

  // =========================================================================
  // 二、华灯初上 · 外来者 (14–17)
  // =========================================================================

  // 14. 逆臣 (nichen)
  {
    id: 'nichen',
    edition: 'huadeng',
    mechanics: { timing: ['first-night', 'other-nights'], oncePerGame: false, worksWhileDead: true },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-nichen-choose',
          label: isEn
            ? 'Night 1: choose 1 player ("Sworn Enemy")'
            : '首夜选择 1 名其他玩家（放置「不共戴天」标记）',
          hint: isEn
            ? 'Pick the other player tied to Nichen’s execution rule'
            : '选择与逆臣绑定的目标玩家并放置「不共戴天」标记',
          badge: isEn ? 'N1 · Mark' : '首夜 · 标记',
          icon: 'choose',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} chose {target:Rival target} ("Sworn Enemy" placed)'
            : '{actor}选择了{target:不共戴天目标}（放置「不共戴天」标记）',
        }),
        makeCuratedActionSuggestion({
          id: 'curated-nichen-turn-evil',
          label: isEn
            ? 'First executed triggers Evil alignment change'
            : '先死于处决：当晚转变为邪恶阵营',
          hint: isEn
            ? 'Once per game; updates the survivor’s alignment to Evil on the round table'
            : '每局限一次；自动联动圆桌邪恶阵营变化',
          badge: isEn ? 'Once · Night' : '限次 · 夜间',
          icon: 'role-change',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: true,
          oncePerGame: true,
          template: isEn
            ? '{target:Rival target} died by execution first; {actor} turned Evil ("Sworn Enemy" removed)'
            : '{target:不共戴天目标}先死于处决，{actor}现在是邪恶阵营（移除「不共戴天」标记）',
          steps: [
            {
              kind: 'branch',
              id: 'nichen-who-first',
              title: isEn ? 'Who died by execution first' : '先死于处决方',
              prompt: isEn
                ? 'Choose who died by execution first'
                : '选择先死于处决的一方',
              branches: [
                {
                  id: 'target-first',
                  label: isEn
                    ? 'Marked target executed first → Nichen turns Evil'
                    : '标记目标先死于处决 → 逆臣转邪恶',
                  template: isEn
                    ? '{target:Rival target} died by execution first; {actor} turned Evil ("Sworn Enemy" removed)'
                    : '{target:不共戴天目标}先死于处决，{actor}现在是邪恶阵营（移除「不共戴天」标记）',
                },
                {
                  id: 'actor-first',
                  label: isEn
                    ? 'Nichen executed first → target turns Evil'
                    : '逆臣先死于处决 → 目标转邪恶',
                  template: isEn
                    ? '{actor} died by execution first; {target:Rival target} turned Evil ("Sworn Enemy" removed)'
                    : '{actor}先死于处决，{target:不共戴天目标}现在是邪恶阵营（移除「不共戴天」标记）',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 15. 煞星 (shaxing)
  {
    id: 'shaxing',
    edition: 'huadeng',
    mechanics: { timing: ['on-death'], oncePerGame: false, worksWhileDead: true },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-shaxing-death',
          label: isEn
            ? 'On death: an alive neighbor may die tonight'
            : '死亡触发：当晚令 1 名邻近存活玩家死亡',
          hint: isEn
            ? 'Once per game; pick an alive neighbor to kill or choose no extra death'
            : '每局限一次；同步记邻近存活玩家死亡或决定不造成额外死亡',
          badge: isEn ? 'Once · Death' : '限次 · 死亡',
          icon: 'death-revive',
          timingOverride: ['on-death'],
          worksWhileDeadOverride: true,
          oncePerGame: true,
          template: isEn
            ? "Triggered by {actor}'s death; alive neighbor {target:Alive neighbor} died"
            : '因{actor}死亡触发能力，邻近存活玩家{target:邻近存活玩家}死亡了',
          steps: [
            {
              kind: 'branch',
              id: 'shaxing-death-outcome',
              title: isEn ? 'Outcome' : '触发结果',
              prompt: isEn
                ? 'Choose whether an alive neighbor dies tonight'
                : '选择是否令邻近存活玩家死亡',
              branches: [
                {
                  id: 'kill-neighbor',
                  label: isEn
                    ? 'Kill 1 alive neighbor'
                    : '令 1 名邻近存活玩家死亡（同步记死亡）',
                  template: isEn
                    ? "Triggered by {actor}'s death; alive neighbor {target:Alive neighbor} died"
                    : '因{actor}死亡触发能力，邻近存活玩家{target:邻近存活玩家}死亡了',
                  statusEffect: { target: 'target', kind: 'dead' },
                },
                {
                  id: 'no-death',
                  label: isEn ? 'No extra death' : '说书人决定不造成额外死亡',
                  template: isEn
                    ? '{actor} died; Storyteller chose no extra death tonight'
                    : '{actor}死亡，说书人决定当晚不因@煞星能力造成额外死亡',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 16. 使节 (shijie) — 修正原误标 oncePerGame: true
  {
    id: 'shijie',
    edition: 'huadeng',
    mechanics: { timing: ['every-night'], oncePerGame: false, worksWhileDead: true },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-shijie-redirect',
          label: isEn
            ? 'Redirect choice targeting Evil to Shijie'
            : '夜晚将指向邪恶玩家的能力改为选中使节（放置「已触发」标记）',
          hint: isEn
            ? 'Once per night (even if dead); not once per game'
            : '每个夜晚限一次（非每局限一次，死后仍生效）',
          badge: isEn ? 'Night · Dead OK' : '每晚 · 死后有效',
          icon: 'choose',
          timingOverride: ['every-night'],
          worksWhileDeadOverride: true,
          template: isEn
            ? '{target1:Acting player} chose evil player {target2:Original evil target} at night; redirected to {actor} ("Triggered" placed until dawn)'
            : '{target1:发动能力玩家}在夜晚选择了邪恶玩家{target2:原邪恶目标}，因{actor}能力改为选中了{actor}（放置「已触发」标记直至下个黎明）',
        }),
      ]
    },
  },

  // 17. 书生 (shusheng)
  {
    id: 'shusheng',
    edition: 'huadeng',
    mechanics: { timing: ['day', 'other-nights', 'first-night'], oncePerGame: false, worksWhileDead: true },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-shusheng-guess',
          label: isEn
            ? 'Demon guesses Shusheng (once per game)'
            : '恶魔拜访说书人猜测书生（每局限一次）',
          hint: isEn
            ? 'Once per game even if dead; if right, that Demon kills 1 extra tonight'
            : '每局限一次（死后仍可被猜测）；猜对当晚可额外杀死 1 人',
          badge: isEn ? 'Once · Day' : '限次 · 白天',
          icon: 'choose',
          timingOverride: ['day'],
          worksWhileDeadOverride: true,
          oncePerGame: true,
          template: isEn
            ? '{target1:Guessing Demon} privately visited the Storyteller and guessed {target2:Guessed player} is Shusheng'
            : '{target1:猜测的恶魔}私下拜访说书人，猜测{target2:被猜玩家}是@书生',
          steps: [
            {
              kind: 'template',
              id: 'shusheng-guess-targets',
              title: isEn ? 'Guessing Demon & target' : '选择恶魔与被猜玩家',
              template: isEn
                ? '{target1:Guessing Demon} privately visited the Storyteller and guessed {target2:Guessed player} is Shusheng'
                : '{target1:猜测的恶魔}私下拜访说书人，猜测{target2:被猜玩家}是@书生',
            },
            {
              kind: 'branch',
              id: 'shusheng-guess-outcome',
              title: isEn ? 'Guess result' : '猜测结果',
              prompt: isEn ? 'Was the Demon guess correct?' : '选择恶魔本次猜测结果',
              branches: [
                {
                  id: 'guess-right',
                  label: isEn
                    ? 'Correct ("Guessed" on Demon, extra kill tonight)'
                    : '猜测正确（放置「已猜测」标记，当晚可额外击杀）',
                  template: isEn
                    ? 'the guess was correct ("Guessed" placed on {target1}; may kill 1 extra player tonight)'
                    : '猜测正确（在{target1}旁放置「已猜测」标记，当晚可额外选择一名玩家死亡）',
                },
                {
                  id: 'guess-wrong',
                  label: isEn
                    ? 'Wrong ("Guessed" placed, no further guesses)'
                    : '猜测错误（放置「已猜测」标记，后续猜测无效）',
                  template: isEn
                    ? 'but the guess was wrong ("Guessed" placed; further guesses have no effect)'
                    : '但猜测错误（放置「已猜测」标记，后续猜测无效）',
                },
              ],
            },
          ],
        }),
        makeCuratedActionSuggestion({
          id: 'curated-shusheng-extra-kill',
          label: isEn
            ? 'Extra night kill after correct guess'
            : '当晚恶魔因猜中书生额外杀死 1 名玩家',
          hint: isEn
            ? 'Marks the extra victim dead (not folded by daytime guess use)'
            : '同步记额外死亡玩家死亡（不受白天猜测限次折叠）',
          badge: isEn ? 'N2+ · Kill' : '次夜起 · 击杀',
          icon: 'death-revive',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: true,
          exemptFromOnceDemotion: true,
          statusEffect: { target: 'target', kind: 'dead' },
          template: isEn
            ? 'Because the Demon guessed Shusheng ({actor}), an extra target {target:Extra victim} was chosen and died'
            : '因恶魔猜中@书生（{actor}），当晚额外选择了{target:额外死亡玩家}，{target}死亡了',
        }),
        makeCuratedActionSuggestion({
          id: 'curated-shusheng-n1',
          label: isEn
            ? 'Night 1: inform Demons Shusheng is in play'
            : '首夜告知恶魔书生在场',
          hint: isEn
            ? 'One-click Night 1 Demon notification'
            : '首夜一键记录恶魔们得知书生在场',
          badge: isEn ? '1-Click · N1' : '一键 · 首夜',
          icon: 'learn',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          exemptFromOnceDemotion: true,
          isStatic: true,
          template: isEn
            ? 'Demons learned Shusheng ({actor}) is in play'
            : '恶魔们得知@书生（{actor}）在场',
        }),
      ]
    },
  },

  // =========================================================================
  // 三、华灯初上 · 爪牙 (18–21 + 禁卫军（改）)
  // =========================================================================

  // 18. 赶尸人 (ganshiren) — 修正原误标 on-death / worksWhileDead: true
  {
    id: 'ganshiren',
    edition: 'huadeng',
    mechanics: { timing: ['passive', 'setup'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-ganshiren-corpse',
          label: isEn
            ? 'Neighboring Townsfolk death (living-corpse / second death)'
            : '邻近镇民死亡结算（首次入「活尸」/ 再次公开死亡）',
          hint: isEn
            ? 'First death enters living-corpse (dead in Grimoire, registers alive); second death announces publicly'
            : '首次死亡同步记魔典死亡（公众当作存活），再次死亡公开宣告',
          badge: isEn ? 'Passive' : '活尸结算',
          icon: 'death-revive',
          timingOverride: ['passive'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'Due to {actor}, neighboring Townsfolk {target:Neighboring Townsfolk} died for the first time; {target} died (living-corpse state, shrouded in Grimoire but registers as alive)'
            : '因{actor}能力，邻近镇民{target:邻近镇民}首次死亡，{target}死亡了（进入「活尸」状态，魔典加帷幕但公众仍当作存活）',
          steps: [
            {
              kind: 'branch',
              id: 'ganshiren-death-stage',
              title: isEn ? 'Death stage' : '死亡阶段',
              prompt: isEn
                ? 'Select first death or second death'
                : '选择首次死亡进入「活尸」或再次公开死亡',
              branches: [
                {
                  id: 'first-zombie',
                  label: isEn
                    ? 'First death (living-corpse state)'
                    : '首次死亡进入「活尸」（魔典记死亡）',
                  template: isEn
                    ? 'Due to {actor}, neighboring Townsfolk {target:Neighboring Townsfolk} died for the first time; {target} died (living-corpse state, shrouded in Grimoire but registers as alive)'
                    : '因{actor}能力，邻近镇民{target:邻近镇民}首次死亡，{target}死亡了（进入「活尸」状态，魔典加帷幕但公众仍当作存活）',
                  statusEffect: { target: 'target', kind: 'dead' },
                },
                {
                  id: 'second-death',
                  label: isEn
                    ? 'Second death (announced publicly)'
                    : '「活尸」再次死亡（公开宣告死亡）',
                  template: isEn
                    ? 'Living-corpse {target:Neighboring Townsfolk} died again and was publicly announced dead'
                    : '「活尸」状态下的{target:邻近镇民}再次死亡了，公开宣告其死亡',
                  statusEffect: { target: 'target', kind: 'dead' },
                },
              ],
            },
          ],
        }),
        makeCuratedActionSuggestion({
          id: 'curated-ganshiren-setup',
          label: isEn
            ? 'Setup: -1 Outsider'
            : '开局标记（-1 外来者）',
          hint: isEn
            ? 'One-click setup note (-1 Outsider)'
            : '开局一键记录赶尸人减少 1 名外来者',
          badge: isEn ? 'Setup' : '开局标记',
          icon: 'choose',
          timingOverride: ['setup'],
          worksWhileDeadOverride: false,
          isStatic: true,
          template: isEn
            ? '{actor} is in play (-1 Outsider)'
            : '{actor}在场（-1 外来者）',
        }),
      ]
    },
  },

  // 19. 狐媚娘 (humeiniang)
  {
    id: 'humeiniang',
    edition: 'huadeng',
    mechanics: {
      timing: ['first-night', 'other-nights', 'on-execution'],
      oncePerGame: false,
      worksWhileDead: true,
    },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-humeiniang-charm',
          label: isEn
            ? 'Night 1: choose 1 player ("Charmed")'
            : '首夜选择 1 名玩家（放置「被魅惑」标记，其得知狐媚娘在场）',
          hint: isEn
            ? 'The chosen player learns Humeiniang is in play'
            : '目标玩家将得知狐媚娘在场',
          badge: isEn ? 'N1 · Charm' : '首夜 · 魅惑',
          icon: 'choose',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} chose {target:Charmed player} ("Charmed" placed); {target} learned Humeiniang is in play'
            : '{actor}选择了{target:被魅惑玩家}（放置「被魅惑」标记），{target}得知@狐媚娘在场',
        }),
        makeCuratedActionSuggestion({
          id: 'curated-humeiniang-turn-evil',
          label: isEn
            ? 'Executed: charmed player turns Evil tonight'
            : '死于处决：当晚令「被魅惑」玩家转变为邪恶阵营',
          hint: isEn
            ? 'Once per game; updates the charmed player’s alignment to Evil'
            : '每局限一次；自动联动圆桌邪恶阵营变化',
          badge: isEn ? 'Once · Night' : '限次 · 夜间',
          icon: 'role-change',
          timingOverride: ['other-nights', 'on-execution'],
          worksWhileDeadOverride: true,
          oncePerGame: true,
          template: isEn
            ? 'Because {actor} died by execution, charmed {target:Charmed player} turned Evil tonight'
            : '因{actor}死于处决，当晚「被魅惑」的{target:被魅惑玩家}现在是邪恶阵营',
        }),
      ]
    },
  },

  // 20. 禁卫军 (jinweijun) — 原版（全阶段 + 强制处决双分支）
  {
    id: 'jinweijun',
    edition: 'huadeng',
    mechanics: { timing: ['passive'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-jinweijun-execute',
          label: isEn
            ? 'Execute player mad about wanting to die'
            : '因“疯狂”求死立即处决该玩家',
          hint: isEn
            ? 'Valid in any phase; supports both execution death and survived execution'
            : '全阶段有效；支持「死于处决」与「被处决但免于死亡」双分支',
          badge: isEn ? 'Any Phase' : '强制处决',
          icon: 'mad',
          timingOverride: ['passive'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{target:Mad player} was mad about wanting to die, triggering {actor}'
            : '{target:疯狂求死的玩家}“疯狂”地想要死亡，触发{actor}能力',
          steps: [
            {
              kind: 'template',
              id: 'jinweijun-mad-target',
              title: isEn ? 'Mad player' : '选择疯狂求死的玩家',
              template: isEn
                ? '{target:Mad player} was mad about wanting to die, triggering {actor}'
                : '{target:疯狂求死的玩家}“疯狂”地想要死亡，触发{actor}能力',
            },
            {
              kind: 'branch',
              id: 'jinweijun-exec-outcome',
              title: isEn ? 'Execution outcome' : '处决结果',
              prompt: isEn
                ? 'Choose whether the executed player died'
                : '选择被处决玩家是否死亡',
              branches: [
                {
                  id: 'exec-die',
                  label: isEn ? 'Executed and died' : '立即处决并死亡',
                  template: isEn
                    ? '{target} was executed and died'
                    : '{target}死于处决',
                  statusEffect: { target: 'target', kind: 'dead' },
                },
                {
                  id: 'exec-survive',
                  label: isEn
                    ? 'Executed, but did not die'
                    : '被处决，但免于死亡',
                  template: isEn
                    ? '{target} was executed, but did not die'
                    : '{target}被处决，但免于死亡',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 20b. 禁卫军（改） (jinweijungai) — 吸收用户修订：首夜选存活/死亡 + 强制处决双分支
  {
    id: 'jinweijungai',
    edition: 'huadeng',
    fallbackAbility: {
      zh: '在你的首个夜晚，你要选择存活或死亡。“疯狂”地想要这样做的玩家可能会立即被处决。',
      en: 'On your 1st night, choose alive or dead. Players who are mad about wanting that may be executed immediately.',
    },
    mechanics: { timing: ['first-night', 'passive'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-jinweijungai-n1',
          label: isEn
            ? 'Night 1: choose Alive or Dead'
            : '首夜选择「存活」或「死亡」',
          hint: isEn
            ? 'Sets which madness triggers immediate execution'
            : '记录首夜选定的条件（后续疯狂求生/求死者可能立即被处决）',
          badge: isEn ? 'N1 · Choice' : '首夜 · 选择',
          icon: 'choose',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} chose "Alive" on Night 1 (players mad about wanting to live may be executed immediately)'
            : '{actor}首夜选择了「存活」（此后“疯狂”地想要存活的玩家可能会立即被处决）',
          steps: [
            {
              kind: 'branch',
              id: 'jinweijungai-n1-choice',
              title: isEn ? 'Night 1 choice' : '首夜选择',
              prompt: isEn
                ? 'Choose Alive or Dead'
                : '选择存活或死亡',
              branches: [
                {
                  id: 'choose-alive',
                  label: isEn ? 'Choose Alive' : '选择「存活」',
                  template: isEn
                    ? '{actor} chose "Alive" on Night 1 (players mad about wanting to live may be executed immediately)'
                    : '{actor}首夜选择了「存活」（此后“疯狂”地想要存活的玩家可能会立即被处决）',
                },
                {
                  id: 'choose-dead',
                  label: isEn ? 'Choose Dead' : '选择「死亡」',
                  template: isEn
                    ? '{actor} chose "Dead" on Night 1 (players mad about wanting to die may be executed immediately)'
                    : '{actor}首夜选择了「死亡」（此后“疯狂”地想要死亡的玩家可能会立即被处决）',
                },
              ],
            },
          ],
        }),
        makeCuratedActionSuggestion({
          id: 'curated-jinweijungai-execute',
          label: isEn
            ? 'Execute mad player (live/die)'
            : '因“疯狂”求生/求死立即处决该玩家',
          hint: isEn
            ? 'Valid in any phase; supports both execution death and survived execution'
            : '全阶段有效；支持「死于处决」与「被处决但免于死亡」双分支',
          badge: isEn ? 'Any Phase' : '强制处决',
          icon: 'mad',
          timingOverride: ['passive'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{target:Mad player} was mad about wanting to {choice:Madness=live|die}, triggering {actor}'
            : '{target:疯狂玩家}“疯狂”地想要{choice:疯狂内容=存活|死亡}，触发{actor}能力',
          steps: [
            {
              kind: 'template',
              id: 'jinweijungai-mad-target',
              title: isEn ? 'Mad player & choice' : '选择疯狂玩家与内容',
              template: isEn
                ? '{target:Mad player} was mad about wanting to {choice:Madness=live|die}, triggering {actor}'
                : '{target:疯狂玩家}“疯狂”地想要{choice:疯狂内容=存活|死亡}，触发{actor}能力',
            },
            {
              kind: 'branch',
              id: 'jinweijungai-exec-outcome',
              title: isEn ? 'Execution outcome' : '处决结果',
              prompt: isEn
                ? 'Choose whether the executed player died'
                : '选择被处决玩家是否死亡',
              branches: [
                {
                  id: 'exec-die',
                  label: isEn ? 'Executed and died' : '立即处决并死亡',
                  template: isEn
                    ? '{target} was executed and died'
                    : '{target}死于处决',
                  statusEffect: { target: 'target', kind: 'dead' },
                },
                {
                  id: 'exec-survive',
                  label: isEn
                    ? 'Executed, but did not die'
                    : '被处决，但免于死亡',
                  template: isEn
                    ? '{target} was executed, but did not die'
                    : '{target}被处决，但免于死亡',
                },
              ],
            },
          ],
        }),
      ]
    },
  },

  // 21. 养蛊人 (yangguren)
  {
    id: 'yangguren',
    edition: 'huadeng',
    mechanics: { timing: ['day', 'other-nights'], oncePerGame: false, worksWhileDead: true },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-yangguren-mark',
          label: isEn
            ? 'Day: mark nominator with "Gu"'
            : '白天被提名：标记提名者「蛊」（仅存活时触发）',
          hint: isEn
            ? 'Logs "Gu" marker without killing early (alive only)'
            : '仅在养蛊人存活时标记提名者（不提前标死）',
          badge: isEn ? 'Day · Mark' : '白天 · 标记',
          icon: 'choose',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{target:Nominator} nominated alive {actor} during the day ("Gu" placed; will die tonight)'
            : '{target:提名者}在白天提名了存活的{actor}（放置「蛊」标记，将在当晚死亡）',
        }),
        makeCuratedActionSuggestion({
          id: 'curated-yangguren-kill',
          label: isEn
            ? 'Night: marked nominators die ("Gu")'
            : '当晚结算「蛊」：被标记的提名者死亡（即使已死）',
          hint: isEn
            ? 'Multi-select supported for Butcher/extra nominations; works even if dead'
            : '支持多选（兼容屠夫同日多次提名），养蛊人死后仍生效',
          badge: isEn ? 'N2+ · Dead OK' : '次夜起 · 结算',
          icon: 'death-revive',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: true,
          statusEffect: { target: 'target', kind: 'dead' },
          template: isEn
            ? 'Due to nominating {actor} today, "Gu" triggered and {players:Marked nominators} died ("Gu" removed)'
            : '因白天提名了{actor}，「蛊」标记生效，{players:中「蛊」的提名者}死亡了（移除「蛊」标记）',
        }),
      ]
    },
  },

  // =========================================================================
  // 四、华灯初上 · 恶魔 (22–25)
  // =========================================================================

  // 22. 混沌 (hundun) — 修正原误标 on-death / worksWhileDead: true
  {
    id: 'hundun',
    edition: 'huadeng',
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
          id: 'curated-hundun-poison',
          label: isEn
            ? 'Killed neighboring Townsfolk: poison Good players'
            : '杀死邻近镇民：触发除旅行者外善良玩家中毒',
          hint: isEn
            ? 'One-click for all Good players or multi-select when Good Travelers are in play'
            : '支持一键全体善良中毒或有善良旅行者时多选指定玩家',
          badge: isEn ? 'N2+ · Poison' : '次夜起 · 中毒',
          icon: 'poison-drunk',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'Because {actor} killed a neighboring Townsfolk, Good players became poisoned until dusk (excluding Travelers)'
            : '因{actor}杀死了邻近镇民，善良玩家中毒了（除旅行者外，放置「善良中毒」标记至下个黄昏）',
          steps: [
            {
              kind: 'branch',
              id: 'hundun-poison-scope',
              title: isEn ? 'Poison scope' : '中毒范围',
              prompt: isEn
                ? 'Choose all Good players or select non-Travelers'
                : '选择全体善良玩家或手动排除旅行者',
              branches: [
                {
                  id: 'all-good',
                  label: isEn
                    ? 'All Good players (no Good Travelers)'
                    : '一键全体善良玩家中毒（无善良旅行者）',
                  template: isEn
                    ? 'Because {actor} killed a neighboring Townsfolk, Good players became poisoned until dusk (excluding Travelers)'
                    : '因{actor}杀死了邻近镇民，善良玩家中毒了（除旅行者外，放置「善良中毒」标记至下个黄昏）',
                },
                {
                  id: 'select-good',
                  label: isEn
                    ? 'Pick non-Traveler Good players'
                    : '多选指定非旅行者善良玩家中毒',
                  template: isEn
                    ? 'Because {actor} killed a neighboring Townsfolk, {players:Poisoned non-Traveler Good players} became poisoned until dusk'
                    : '因{actor}杀死了邻近镇民，{players:中毒的非旅行者善良玩家}中毒了（放置「善良中毒」标记至下个黄昏）',
                  statusEffect: { target: 'target', kind: 'poisoned' },
                },
              ],
            },
          ],
        }),
        makeCuratedActionSuggestion({
          id: 'curated-hundun-dusk-clear',
          label: isEn
            ? 'Dusk: clear "Good Poisoned"'
            : '黄昏解除「善良中毒」标记',
          hint: isEn
            ? 'One-click dusk cleanup; auto-clears poisoned from Good players'
            : '一键解除全体善良玩家的「善良中毒」状态',
          badge: isEn ? '1-Click · Day' : '一键 · 白天',
          icon: 'poison-drunk',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          isStatic: true,
          template: isEn
            ? "At dusk, {actor}'s poison ended; Good players recovered from poison"
            : '黄昏到来，{actor}的「善良中毒」结束，善良玩家不再中毒',
        }),
      ]
    },
  },

  // 23. 穷奇 (qiongqi)
  {
    id: 'qiongqi',
    edition: 'huadeng',
    mechanics: { timing: ['other-nights', 'day', 'setup'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-then-death',
          label: isEn
            ? 'Normal night*: kill 1 player'
            : '常规夜晚*：选择 1 名玩家（同步记死亡）',
          hint: isEn
            ? 'Normal kill when no Outsider died during the day'
            : '今日白天无外来者死亡时的常规击杀',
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
          id: 'curated-qiongqi-special-night',
          label: isEn
            ? 'Special night* (Outsider died): living-corpse + extra kill'
            : '特殊夜晚*（今日有外来者死亡）：活尸 + 额外死亡',
          hint: isEn
            ? 'Two-step resolution: target enters living-corpse (or dies again), then another player dies'
            : '二步结算：目标进「活尸」（或再次死亡），随后另一名玩家死亡',
          badge: isEn ? 'N2+ · 2-Step' : '次夜起 · 特殊',
          icon: 'death-revive',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'As an Outsider died today, {actor} chose {target1:Target}; {target1} died (living-corpse state, registers as alive)'
            : '因今日有外来者死亡，{actor}选择了{target1:变活尸的玩家}，{target1}死亡了（进入「活尸」状态，被当作仍然存活）',
          steps: [
            {
              kind: 'branch',
              id: 'qiongqi-primary-target',
              title: isEn ? 'Primary target' : '穷奇首要目标',
              prompt: isEn
                ? 'Choose the outcome for Qiongqi’s chosen target'
                : '选择穷奇今晚首个目标的结算方式',
              branches: [
                {
                  id: 'corpse-alive',
                  label: isEn
                    ? 'Alive target enters living-corpse'
                    : '存活目标进入「活尸」（魔典记死亡）',
                  template: isEn
                    ? 'As an Outsider died today, {actor} chose {target1:Target}; {target1} died (living-corpse state, registers as alive)'
                    : '因今日有外来者死亡，{actor}选择了{target1:变活尸的玩家}，{target1}死亡了（进入「活尸」状态，被当作仍然存活）',
                  statusEffect: { target: 'target', kind: 'dead' },
                },
                {
                  id: 'corpse-again',
                  label: isEn
                    ? 'Living-corpse target dies publicly'
                    : '目标本为「活尸」直接公开死亡',
                  template: isEn
                    ? 'As an Outsider died today, {actor} chose living-corpse {target1:Living-corpse target}; {target1} died again'
                    : '因今日有外来者死亡，{actor}选择了「活尸」{target1:原活尸玩家}，{target1}再次死亡了',
                  statusEffect: { target: 'target', kind: 'dead' },
                },
                {
                  id: 'no-action',
                  label: isEn
                    ? 'Qiongqi did not act tonight'
                    : '穷奇今晚未行动（如被驱魔人选中）',
                  template: isEn
                    ? 'An Outsider died today, but {actor} did not act tonight'
                    : '今日有外来者死亡，但{actor}今晚未行动',
                },
              ],
            },
            {
              kind: 'branch',
              id: 'qiongqi-extra-target',
              title: isEn ? 'Extra death' : '额外死亡结算',
              prompt: isEn
                ? 'Did another player die afterward?'
                : '选择是否随后有另一名玩家死亡',
              branches: [
                {
                  id: 'extra-death',
                  label: isEn
                    ? 'Another player dies'
                    : '另一名玩家死亡（同步记死亡）',
                  template: isEn
                    ? 'and another player {target2:Extra victim} died'
                    : '随后另一名玩家{target2:额外死亡玩家}死亡了',
                  statusEffect: { target: 'target', kind: 'dead' },
                },
                {
                  id: 'no-extra',
                  label: isEn ? 'No extra death' : '未造成额外玩家死亡',
                  template: isEn
                    ? 'and no extra player died'
                    : '随后未造成额外玩家死亡',
                },
              ],
            },
          ],
        }),
        makeCuratedActionSuggestion({
          id: 'curated-qiongqi-outsider-died',
          label: isEn
            ? 'Day: mark dead Outsider ("Died Today")'
            : '白天记录外来者死亡（放置「死于今日」标记）',
          hint: isEn
            ? 'Places "Died Today" without re-triggering death status'
            : '标记今日白天已死亡的外来者（不重复触发死亡状态）',
          badge: isEn ? 'Day · Mark' : '白天 · 标记',
          icon: 'choose',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: isEn
            ? 'Today\'s dead Outsider is {target:Dead Outsider}; placed {actor}\'s "Died Today" reminder (special night tonight)'
            : '今日白天外来者{target:已死亡的外来者}已死亡，放置{actor}的「死于今日」标记（今晚触发特殊行动）',
        }),
        makeCuratedActionSuggestion({
          id: 'curated-qiongqi-setup',
          label: isEn ? 'Setup: +1 Outsider' : '开局标记（+1 外来者）',
          hint: isEn
            ? 'One-click setup note (+1 Outsider)'
            : '开局一键记录穷奇增加 1 名外来者',
          badge: isEn ? 'Setup' : '开局标记',
          icon: 'choose',
          timingOverride: ['setup'],
          worksWhileDeadOverride: false,
          isStatic: true,
          template: isEn
            ? '{actor} is in play (+1 Outsider)'
            : '{actor}在场（+1 外来者）',
        }),
      ]
    },
  },

  // 24. 饕餮 (taotie) — 保留实时阵营去重判定
  {
    id: 'taotie',
    edition: 'huadeng',
    mechanics: { timing: ['other-nights', 'setup'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        {
          id: 'choose-then-death',
          label: isEn
            ? 'Choose players (die if distinct types)'
            : '选择玩家（角色类型均不同时死亡）',
          hint: isEn
            ? 'Pick any number of non-Travelers or 1 Traveler; kills when all types differ'
            : '每晚*选择任意数量非旅行者或 1 名旅行者，类型均不同时同步记死亡',
          icon: 'death-revive',
          badge: isEn ? 'Conditional' : '条件生效',
          timingOverride: ['other-nights'],
          worksWhileDeadOverride: false,
          action: {
            kind: 'choose-players',
            followUp: {
              kind: 'target-died',
              condition: {
                kind: 'targets-distinct-factions',
                label: isEn ? 'distinct character types' : '所选玩家角色类型均不同',
              },
            },
          },
        },
        makeCuratedActionSuggestion({
          id: 'curated-taotie-setup',
          label: isEn ? 'Setup: +1 Outsider' : '开局标记（+1 外来者）',
          hint: isEn
            ? 'One-click setup note (+1 Outsider)'
            : '开局一键记录饕餮增加 1 名外来者',
          badge: isEn ? 'Setup' : '开局标记',
          icon: 'choose',
          timingOverride: ['setup'],
          worksWhileDeadOverride: false,
          isStatic: true,
          template: isEn
            ? '{actor} is in play (+1 Outsider)'
            : '{actor}在场（+1 外来者）',
        }),
      ]
    },
  },

  // 25. 梼杌 (taowu)
  {
    id: 'taowu',
    edition: 'huadeng',
    mechanics: { timing: ['other-nights', 'passive', 'first-night'], oncePerGame: false, worksWhileDead: false },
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
          id: 'curated-taowu-survive',
          label: isEn
            ? 'Survive death: an alive Minion loses ability'
            : '将要死亡时免死：改为存活爪牙失去能力',
          hint: isEn
            ? 'Taowu does not die and marks the chosen Minion with "No Ability"'
            : '梼杌免死且不进处决死亡联动，自动给所选爪牙挂「失能」',
          badge: isEn ? 'Passive' : '替免失能',
          icon: 'role-change',
          timingOverride: ['passive'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} was executed, but did not die; instead Minion {target:Alive Minion} lost their own ability ("No ability" placed)'
            : '{actor}被处决，但因能力免于死亡，改为爪牙{target:失去能力的存活爪牙}失去了自身能力（放置「失去能力」标记）',
          steps: [
            {
              kind: 'branch',
              id: 'taowu-survive-cause',
              title: isEn ? 'Prevented death cause' : '免死场景',
              prompt: isEn
                ? 'Choose whether execution or another death was prevented'
                : '选择本次被阻止的死亡方式',
              branches: [
                {
                  id: 'survive-exec',
                  label: isEn
                    ? 'Executed, but survived'
                    : '被处决时免死（不进处决死亡联动）',
                  template: isEn
                    ? '{actor} was executed, but did not die; instead Minion {target:Alive Minion} lost their own ability ("No ability" placed)'
                    : '{actor}被处决，但因能力免于死亡，改为爪牙{target:失去能力的存活爪牙}失去了自身能力（放置「失去能力」标记）',
                },
                {
                  id: 'survive-other',
                  label: isEn
                    ? 'Other death prevented'
                    : '其他将要死亡时免死',
                  template: isEn
                    ? '{actor} was about to die, but did not die; instead Minion {target:Alive Minion} lost their own ability ("No ability" placed)'
                    : '{actor}将要死亡，但因能力免于死亡，改为爪牙{target:失去能力的存活爪牙}失去了自身能力（放置「失去能力」标记）',
                },
              ],
            },
          ],
        }),
        makeCuratedActionSuggestion({
          id: 'curated-taowu-n1',
          label: isEn
            ? 'Night 1: does not learn Demon info'
            : '首夜不得知恶魔信息',
          hint: isEn
            ? 'One-click reminder that Taowu skips Demon info on Night 1'
            : '首夜一键记录梼杌按能力不得知恶魔信息',
          badge: isEn ? '1-Click · N1' : '一键 · 首夜',
          icon: 'learn',
          timingOverride: ['first-night'],
          worksWhileDeadOverride: false,
          isStatic: true,
          template: isEn
            ? "On Night 1, due to {actor}'s ability, {actor} does not learn Demon info"
            : '首夜因{actor}能力，{actor}不得知恶魔信息',
        }),
      ]
    },
  },

  // =========================================================================
  // 五、华灯初上 · 旅行者 (26)
  // =========================================================================

  // 26. 叫花子 (jiaohuazi) — 修正原误标 oncePerGame: true
  {
    id: 'jiaohuazi',
    edition: 'traveler',
    mechanics: { timing: ['day', 'other-nights'], oncePerGame: false, worksWhileDead: false },
    buildSuggestions: (_ctx, locale) => {
      const isEn = locale === 'en'
      return [
        makeCuratedActionSuggestion({
          id: 'curated-jiaohuazi-beg',
          label: isEn
            ? 'Day: beg for a non-Demon ability (once per day)'
            : '白天乞讨：选 1 名玩家并由其选定非恶魔角色',
          hint: isEn
            ? 'Once per day (not once per game); grants chosen role ability until dawn if allowed'
            : '每个白天限一次（非每局限一次）；允许时自动挂载该角色能力至下个黎明',
          badge: isEn ? 'Day · 2-Step' : '白天 · 二步',
          icon: 'gain-ability',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          oncePerGame: false,
          template: isEn
            ? '{actor} publicly chose {target:Target player}, who chose {role:Non-Demon character}'
            : '{actor}公开选择了{target:目标玩家}，{target}选择了{role:非恶魔角色}',
          steps: [
            {
              kind: 'template',
              id: 'jiaohuazi-beg-pick',
              title: isEn ? 'Target player & chosen role' : '选择玩家与非恶魔角色',
              template: isEn
                ? '{actor} publicly chose {target:Target player}, who chose {role:Non-Demon character}'
                : '{actor}公开选择了{target:目标玩家}，{target}选择了{role:非恶魔角色}',
            },
            {
              kind: 'branch',
              id: 'jiaohuazi-beg-grant',
              title: isEn ? 'Storyteller decision' : '说书人裁定',
              prompt: isEn
                ? 'Did the Storyteller grant this ability until dawn?'
                : '选择是否令叫花子获得该角色能力至下个黎明',
              branches: [
                {
                  id: 'grant-ability',
                  label: isEn
                    ? 'Allow (gain ability until dawn)'
                    : '允许获得能力（至下个黎明）',
                  template: isEn
                    ? 'Storyteller allowed it; {actor} gained the {role} ability ("Begging"/"Is Jiaohuazi" until dawn)'
                    : '说书人决定生效，{actor}获得了{role}的能力（放置「乞讨」/「是叫花子」标记直至下个黎明）',
                },
                {
                  id: 'deny-ability',
                  label: isEn ? 'Decline' : '拒绝（未获得能力）',
                  template: isEn
                    ? 'Storyteller declined; {actor} did not gain the ability'
                    : '说书人决定不生效，{actor}未获得该角色能力',
                },
              ],
            },
          ],
        }),
        makeCuratedActionSuggestion({
          id: 'curated-jiaohuazi-dawn-lose',
          label: isEn
            ? 'Dawn: lose begged abilities'
            : '黎明到期：失去乞讨获得的额外能力',
          hint: isEn
            ? 'Clears previously gained extra abilities and removes "Begging"/"Is Jiaohuazi"'
            : '一键清理临时获得的额外能力并移除「乞讨」/「是叫花子」标记',
          badge: isEn ? '1-Click · Dawn' : '一键 · 黎明',
          icon: 'role-change',
          timingOverride: ['day', 'other-nights'],
          worksWhileDeadOverride: false,
          isStatic: true,
          template: isEn
            ? 'At dawn, {actor} lost all gained abilities ("Begging"/"Is Jiaohuazi" removed)'
            : '黎明到来，{actor}失去了所有额外能力（移除「乞讨」/「是叫花子」标记）',
        }),
      ]
    },
  },
]
