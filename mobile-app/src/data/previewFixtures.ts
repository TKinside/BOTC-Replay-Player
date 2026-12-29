import {
  DEMON_BLUFFS_META_KEY,
  SAMPLE_MATCH_META_KEY,
  computeMatchStats,
  officialRoleLibrary,
  syncMatchOutcome,
  type FactionId,
  type GameEvent,
  type Match,
  type MatchOutcomeKind,
  type MatchStatsSummary,
  type OfficialEditionId,
  type Phase,
  type Player,
} from '../core/sharedEngine';

export const PREVIEW_FORTUNE_TELLER_SEAT_ID = 'seat-2';
export const PREVIEW_FORTUNE_TELLER_NAME = '沈雾';
export const PREVIEW_POISONER_SEAT_ID = 'seat-10';
export const PREVIEW_IMP_SEAT_ID = 'seat-12';

function makeActivePlayers(): Player[] {
  return [
    { id: 'seat-1', seatIndex: 0, name: '林深', roleId: 'washerwoman' },
    { id: 'seat-2', seatIndex: 1, name: '沈雾', roleId: 'fortuneteller' },
    { id: 'seat-3', seatIndex: 2, name: '顾清', roleId: 'chef' },
    {
      id: 'seat-4',
      seatIndex: 3,
      name: '白鸦',
      roleId: 'empath',
      cognitiveOverrideRoleId: 'drunk',
    },
    { id: 'seat-5', seatIndex: 4, name: '周礼', roleId: 'undertaker' },
    { id: 'seat-6', seatIndex: 5, name: '陈默', roleId: 'monk' },
    { id: 'seat-7', seatIndex: 6, name: '苏棠', roleId: 'ravenkeeper' },
    { id: 'seat-8', seatIndex: 7, name: '陆离', roleId: 'slayer' },
    { id: 'seat-9', seatIndex: 8, name: '温栀', roleId: 'recluse' },
    { id: 'seat-10', seatIndex: 9, name: '祁寒', roleId: 'poisoner' },
    { id: 'seat-11', seatIndex: 10, name: '谢宁', roleId: 'scarletwoman' },
    { id: 'seat-12', seatIndex: 11, name: '裴烬', roleId: 'imp' },
  ];
}

function makeActivePhases(): Phase[] {
  return [
    { id: 'phase-setup', kind: 'setup', index: 0, label: '准备阶段' },
    { id: 'phase-n1', kind: 'night', index: 1, label: '第 1 夜' },
    { id: 'phase-d1', kind: 'day', index: 1, label: '第 1 天' },
    { id: 'phase-n2', kind: 'night', index: 2, label: '第 2 夜' },
  ];
}

function makeActiveEvents(): GameEvent[] {
  const baseMs = Date.parse('2026-03-14T12:30:00.000Z');
  const at = (min: number) => new Date(baseMs + min * 60_000).toISOString();

  return [
    {
      id: 'ev-setup-1',
      typeId: 'custom',
      phaseId: 'phase-setup',
      at: at(0),
      payload: { demonBluffRoleIds: ['librarian', 'investigator', 'soldier'] },
      text: '恶魔的伪装为 @librarian、@investigator、@soldier。',
    },
    {
      id: 'ev-setup-2',
      typeId: 'custom',
      phaseId: 'phase-setup',
      at: at(2),
      actorPlayerIds: ['seat-4'],
      payload: {},
      statusApply: [
        { playerId: 'seat-4', statusId: 'drunk', op: 'add', sourceEventId: 'ev-setup-2' },
      ],
      text: '@#seat-4 以为自己是 @empath，实际为 @drunk，处于醉酒状态。',
    },
    {
      id: 'ev-n1-1',
      typeId: 'custom',
      phaseId: 'phase-n1',
      at: at(6),
      actorPlayerIds: ['seat-10'],
      targetPlayerIds: ['seat-1'],
      payload: {},
      statusApply: [
        { playerId: 'seat-1', statusId: 'poisoned', op: 'add', sourceEventId: 'ev-n1-1' },
      ],
      text: '@#seat-10 选择了 @#seat-1 ，@#seat-1 中毒了。',
    },
    {
      id: 'ev-n1-2',
      typeId: 'custom',
      phaseId: 'phase-n1',
      at: at(8),
      actorPlayerIds: ['seat-1'],
      targetPlayerIds: ['seat-3', 'seat-11'],
      payload: {},
      text: '@#seat-1 得知了 @#seat-3 或 @#seat-11 中有一名 @monk（因中毒给出错误信息）。',
    },
    {
      id: 'ev-n1-3',
      typeId: 'custom',
      phaseId: 'phase-n1',
      at: at(10),
      actorPlayerIds: ['seat-3'],
      payload: {},
      text: '@#seat-3 得知场上有 2 对相邻的邪恶玩家。',
    },
    {
      id: 'ev-n1-4',
      typeId: 'custom',
      phaseId: 'phase-n1',
      at: at(12),
      actorPlayerIds: ['seat-4'],
      targetPlayerIds: ['seat-3', 'seat-5'],
      payload: {},
      text: '@#seat-4 得知邻座 @#seat-3 与 @#seat-5 中有 1 名邪恶玩家（因酒鬼醉酒给出假数）。',
    },
    {
      id: 'ev-n1-5',
      typeId: 'custom',
      phaseId: 'phase-n1',
      at: at(14),
      actorPlayerIds: ['seat-2'],
      targetPlayerIds: ['seat-9', 'seat-12'],
      payload: {},
      text: '@#seat-2 查验了 @#seat-9 与 @#seat-12 ，得知「是」。',
    },
    {
      id: 'ev-d1-1',
      typeId: 'custom',
      phaseId: 'phase-d1',
      at: at(22),
      actorPlayerIds: ['seat-2', 'seat-3'],
      payload: {},
      text: '@#seat-2 与 @#seat-3 私聊对跳信息，怀疑后置位连坐邪恶。',
    },
    {
      id: 'ev-d1-2',
      typeId: 'nominate-execute',
      phaseId: 'phase-d1',
      at: at(34),
      actorPlayerIds: ['seat-11'],
      targetPlayerIds: ['seat-1'],
      payload: {},
      statusApply: [
        { playerId: 'seat-1', statusId: 'dead', op: 'add', sourceEventId: 'ev-d1-2' },
      ],
      text: '@#seat-11 提名了 @#seat-1 ，7 票过半，@#seat-1 被处决死亡。',
    },
    {
      id: 'ev-n2-1',
      typeId: 'custom',
      phaseId: 'phase-n2',
      at: at(42),
      actorPlayerIds: ['seat-10'],
      targetPlayerIds: ['seat-6'],
      payload: {},
      statusApply: [
        { playerId: 'seat-1', statusId: 'poisoned', op: 'remove', sourceEventId: 'ev-n2-1' },
        { playerId: 'seat-6', statusId: 'poisoned', op: 'add', sourceEventId: 'ev-n2-1' },
      ],
      text: '@#seat-10 选择了 @#seat-6 ，@#seat-6 中毒了。',
    },
    {
      id: 'ev-n2-2',
      typeId: 'custom',
      phaseId: 'phase-n2',
      at: at(44),
      actorPlayerIds: ['seat-6'],
      targetPlayerIds: ['seat-2'],
      payload: {},
      text: '@#seat-6 选择保护 @#seat-2（因中毒保护未生效）。',
    },
    {
      id: 'ev-n2-3',
      typeId: 'custom',
      phaseId: 'phase-n2',
      at: at(46),
      actorPlayerIds: ['seat-12'],
      targetPlayerIds: ['seat-7'],
      payload: {},
      statusApply: [
        { playerId: 'seat-7', statusId: 'dead', op: 'add', sourceEventId: 'ev-n2-3' },
      ],
      text: '@#seat-12 选择击杀了 @#seat-7 ，@#seat-7 死亡了。',
    },
    {
      id: 'ev-n2-4',
      typeId: 'custom',
      phaseId: 'phase-n2',
      at: at(48),
      actorPlayerIds: ['seat-7'],
      targetPlayerIds: ['seat-10'],
      payload: {},
      text: '@#seat-7 触发遗言查验了 @#seat-10 ，得知其为 @poisoner 。',
    },
    {
      id: 'ev-n2-5',
      typeId: 'custom',
      phaseId: 'phase-n2',
      at: at(50),
      actorPlayerIds: ['seat-5'],
      targetPlayerIds: ['seat-1'],
      payload: {},
      text: '@#seat-5 得知今日被处决的 @#seat-1 是 @washerwoman 。',
    },
  ];
}

function buildActivePreviewMatch(): Match {
  const script = officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN');
  const match: Match = {
    schemaVersion: 1,
    id: 'match-active-tb-12p',
    createdAt: '2026-03-14T12:30:00.000Z',
    updatedAt: '2026-03-14T13:22:00.000Z',
    title: '周五夜场 · 暗流涌动 12 人标准局',
    script,
    settings: {
      showPrepPhase: true,
      showSeatNumbers: true,
      allowAliases: false,
    },
    players: makeActivePlayers(),
    phases: makeActivePhases(),
    events: makeActiveEvents(),
    perspective: 'storyteller-omniscient',
    meta: {
      [SAMPLE_MATCH_META_KEY]: true,
      [DEMON_BLUFFS_META_KEY]: ['librarian', 'investigator', 'soldier'],
    },
  };
  return syncMatchOutcome(match);
}

/** Active 12-player Trouble Brewing match currently in Night 2 (ongoing). */
export const PREVIEW_ACTIVE_MATCH: Match = buildActivePreviewMatch();

function buildArchiveMatch(spec: {
  id: string;
  title: string;
  editionId: OfficialEditionId;
  playedAt: string;
  outcome: 'good' | 'evil';
  outcomeText: string;
  seats: readonly { name: string; roleId: string; override?: string }[];
  highlightText: string;
  deadSeatIndices: readonly number[];
}): Match {
  const script = officialRoleLibrary.buildEditionSnapshot(spec.editionId, 'zh-CN');
  const players: Player[] = spec.seats.map((s, idx) => ({
    id: `${spec.id}-p${idx + 1}`,
    seatIndex: idx,
    name: s.name,
    roleId: s.roleId,
    ...(s.override ? { cognitiveOverrideRoleId: s.override } : {}),
  }));
  const baseMs = Date.parse(spec.playedAt);
  const phases: Phase[] = [
    { id: `${spec.id}-n1`, kind: 'night', index: 1, label: '第 1 夜' },
    { id: `${spec.id}-d1`, kind: 'day', index: 1, label: '第 1 天' },
    { id: `${spec.id}-n2`, kind: 'night', index: 2, label: '第 2 夜' },
    { id: `${spec.id}-d2`, kind: 'day', index: 2, label: '第 2 天' },
  ];
  const deadPatches = spec.deadSeatIndices.map((idx) => ({
    playerId: players[idx]!.id,
    statusId: 'dead',
    op: 'add' as const,
    sourceEventId: `${spec.id}-ev-1`,
  }));
  const events: GameEvent[] = [
    {
      id: `${spec.id}-ev-1`,
      typeId: 'custom',
      phaseId: phases[1]!.id,
      at: new Date(baseMs + 15 * 60_000).toISOString(),
      payload: {},
      text: spec.highlightText,
      ...(deadPatches.length > 0 ? { statusApply: deadPatches } : {}),
    },
    {
      id: `${spec.id}-ev-2`,
      typeId: 'custom',
      phaseId: phases[3]!.id,
      at: new Date(baseMs + 65 * 60_000).toISOString(),
      payload: {},
      text: spec.outcomeText,
    },
  ];

  const match: Match = {
    schemaVersion: 1,
    id: spec.id,
    createdAt: spec.playedAt,
    updatedAt: new Date(baseMs + 70 * 60_000).toISOString(),
    title: spec.title,
    script,
    settings: {
      showPrepPhase: true,
      showSeatNumbers: true,
      allowAliases: false,
    },
    players,
    phases,
    events,
    perspective: 'storyteller-omniscient',
    outcome: { winner: spec.outcome },
    meta: {
      [SAMPLE_MATCH_META_KEY]: true,
    },
  };
  return syncMatchOutcome(match);
}

/** 5 completed matches across official scripts for archive browsing & stats computation. */
export const PREVIEW_ARCHIVE_MATCHES: Match[] = [
  buildArchiveMatch({
    id: 'archive-tb-01',
    title: '雾港茶馆 · 暗流涌动 10 人局',
    editionId: 'tb',
    playedAt: '2026-03-11T13:00:00.000Z',
    outcome: 'good',
    outcomeText: '说书人宣布：猎手日间精准击杀小恶魔，善良阵营获得胜利。',
    highlightText: '第 2 天猎手果断公开开枪命中伪装成厨师的小恶魔。',
    deadSeatIndices: [0, 5, 9],
    seats: [
      { name: '林深', roleId: 'washerwoman' },
      { name: '沈雾', roleId: 'fortuneteller' },
      { name: '顾清', roleId: 'empath' },
      { name: '周礼', roleId: 'undertaker' },
      { name: '陈默', roleId: 'monk' },
      { name: '苏棠', roleId: 'ravenkeeper' },
      { name: '陆离', roleId: 'slayer' },
      { name: '温栀', roleId: 'saint' },
      { name: '祁寒', roleId: 'poisoner' },
      { name: '裴烬', roleId: 'imp' },
    ],
  }),
  buildArchiveMatch({
    id: 'archive-snv-02',
    title: '长夜书斋 · 梦殒春宵 12 人局',
    editionId: 'snv',
    playedAt: '2026-03-08T11:30:00.000Z',
    outcome: 'evil',
    outcomeText: '说书人宣布：涡流局首日无人处决，邪恶阵营获得胜利。',
    highlightText: '首日全场对信息真假争执不下，未产生处决触发涡流胜利条件。',
    deadSeatIndices: [2, 6],
    seats: [
      { name: '林深', roleId: 'clockmaker' },
      { name: '沈雾', roleId: 'dreamer' },
      { name: '顾清', roleId: 'snakecharmer' },
      { name: '白鸦', roleId: 'mathematician' },
      { name: '周礼', roleId: 'flowergirl' },
      { name: '陈默', roleId: 'towncrier' },
      { name: '苏棠', roleId: 'oracle' },
      { name: '陆离', roleId: 'mutant' },
      { name: '温栀', roleId: 'sweetheart' },
      { name: '祁寒', roleId: 'eviltwin' },
      { name: '谢宁', roleId: 'witch' },
      { name: '裴烬', roleId: 'vortox' },
    ],
  }),
  buildArchiveMatch({
    id: 'archive-bmr-03',
    title: '煤气灯社 · 黯月初升 10 人局',
    editionId: 'bmr',
    playedAt: '2026-03-04T14:00:00.000Z',
    outcome: 'good',
    outcomeText: '说书人宣布：茶艺师护住关键好人并处决沙巴洛斯，善良阵营获得胜利。',
    highlightText: '祖母与驱魔人联手锁定恶魔位，决赛圈成功处决沙巴洛斯。',
    deadSeatIndices: [0, 3, 4, 8, 9],
    seats: [
      { name: '林深', roleId: 'grandmother' },
      { name: '沈雾', roleId: 'sailor' },
      { name: '顾清', roleId: 'chambermaid' },
      { name: '白鸦', roleId: 'exorcist' },
      { name: '周礼', roleId: 'innkeeper' },
      { name: '陈默', roleId: 'gambler' },
      { name: '苏棠', roleId: 'tealady' },
      { name: '温栀', roleId: 'goon' },
      { name: '祁寒', roleId: 'godfather' },
      { name: '裴烬', roleId: 'shabaloth' },
    ],
  }),
  buildArchiveMatch({
    id: 'archive-tb-04',
    title: '钟楼夜话 · 暗流涌动 9 人双爪局',
    editionId: 'tb',
    playedAt: '2026-02-27T12:15:00.000Z',
    outcome: 'evil',
    outcomeText: '说书人宣布：小恶魔传位红唇女郎进入终局，邪恶阵营获得胜利。',
    highlightText: '第 3 夜小恶魔自刀传位，混淆占卜师查验链完成翻盘。',
    deadSeatIndices: [1, 3, 5, 7, 8],
    seats: [
      { name: '林深', roleId: 'librarian' },
      { name: '沈雾', roleId: 'fortuneteller' },
      { name: '顾清', roleId: 'chef' },
      { name: '白鸦', roleId: 'empath', override: 'drunk' },
      { name: '周礼', roleId: 'virgin' },
      { name: '陈默', roleId: 'soldier' },
      { name: '温栀', roleId: 'butler' },
      { name: '谢宁', roleId: 'scarletwoman' },
      { name: '裴烬', roleId: 'imp' },
    ],
  }),
  buildArchiveMatch({
    id: 'archive-snv-05',
    title: '冬末加赛 · 梦殒春宵 8 人精简局',
    editionId: 'snv',
    playedAt: '2026-02-20T13:45:00.000Z',
    outcome: 'good',
    outcomeText: '说书人宣布：筑梦师与博学者核对信息锁定方古，善良阵营获得胜利。',
    highlightText: '筑梦师连续两夜精准报出方古与洗脑师身份。',
    deadSeatIndices: [2, 6, 7],
    seats: [
      { name: '林深', roleId: 'clockmaker' },
      { name: '沈雾', roleId: 'dreamer' },
      { name: '周礼', roleId: 'savant' },
      { name: '陈默', roleId: 'seamstress' },
      { name: '苏棠', roleId: 'philosopher' },
      { name: '温栀', roleId: 'klutz' },
      { name: '祁寒', roleId: 'cerenovus' },
      { name: '裴烬', roleId: 'fanggu' },
    ],
  }),
];

/**
 * Baseline `updatedAt` timestamps for untouched built-in preview seed matches.
 * Used by automatic cloud sync to remove untouched demo fixtures once real cloud
 * matches exist, while preserving any fixture the user edited locally.
 */
export const PREVIEW_SEED_MATCH_UPDATED_AT: ReadonlyMap<string, string> = new Map(
  [PREVIEW_ACTIVE_MATCH, ...PREVIEW_ARCHIVE_MATCHES].map((match) => [
    match.id,
    match.updatedAt,
  ]),
);

export interface PreviewStoryteller {
  id: string;
  handle: string;
  displayName: string;
  guildName: string;
  bio: string;
  badge: string;
  publicMatchCount: number;
  followerCount: number;
  favoriteScripts: string[];
  latestMatchTitle: string;
  latestUpdatedLabel: string;
  goodWinRatePct: number;
}

/** Curated Chinese storytellers for Plaza "按说书人看" bookshelf mode. */
export const PREVIEW_STORYTELLERS: PreviewStoryteller[] = [
  {
    id: 'st-laolin',
    handle: '@laolin_tower',
    displayName: '钟楼守夜人·老林',
    guildName: '雾港茶馆桌游社',
    bio: '专注基础三大剧本与教学局复盘，记录每一晚的毒醉因果。',
    badge: '百局说书人',
    publicMatchCount: 128,
    followerCount: 642,
    favoriteScripts: ['暗流涌动', '梦殒春宵'],
    latestMatchTitle: '暗流涌动 12 人 · 酒鬼共情与双爪传位实录',
    latestUpdatedLabel: '2 小时前',
    goodWinRatePct: 54,
  },
  {
    id: 'st-qingdeng',
    handle: '@qingdeng_folio',
    displayName: '青灯记事',
    guildName: '长夜书斋',
    bio: '偏爱梦殒春宵与实验性机制板子，整理完整夜序与真值笔记。',
    badge: '精选撰稿',
    publicMatchCount: 86,
    followerCount: 419,
    favoriteScripts: ['梦殒春宵', '黯月初升'],
    latestMatchTitle: '梦殒春宵 13 人 · 涡流首日悬崖博弈',
    latestUpdatedLabel: '昨天 23:10',
    goodWinRatePct: 48,
  },
  {
    id: 'st-ahuai',
    handle: '@ahuai_clock',
    displayName: '阿槐',
    guildName: '煤气灯推理社',
    bio: '周末面杀高配局常驻说书人，主打华灯初上与国风自制板。',
    badge: '板子作者',
    publicMatchCount: 64,
    followerCount: 305,
    favoriteScripts: ['华灯初上', '山雨欲来'],
    latestMatchTitle: '华灯初上 12 人 · 鸩毒与歌伶的终局反转',
    latestUpdatedLabel: '3 天前',
    goodWinRatePct: 51,
  },
  {
    id: 'st-hechuan',
    handle: '@hechuan_night',
    displayName: '鹤川',
    guildName: '南城钟楼公馆',
    bio: '记录新手村到进阶局的成长手札，欢迎交流魔典配置思路。',
    badge: '常驻说书人',
    publicMatchCount: 43,
    followerCount: 188,
    favoriteScripts: ['暗流涌动', '黯月初升'],
    latestMatchTitle: '黯月初升 10 人 · 茶艺师连保三夜奇迹局',
    latestUpdatedLabel: '5 天前',
    goodWinRatePct: 58,
  },
];

export interface PreviewTimelineEntry {
  id: string;
  shareSlug: string;
  title: string;
  scriptName: string;
  editionType: 'official' | 'custom';
  playerCount: number;
  nightCount: number;
  outcome: MatchOutcomeKind | 'ongoing';
  outcomeLabel: string;
  storytellerId: string;
  storytellerName: string;
  storytellerHandle: string;
  publishedAtLabel: string;
  highlightQuote: string;
  likeCount: number;
  viewCount: number;
}

/** Chronological public replays for Plaza "按时间看" timeline mode. */
export const PREVIEW_TIMELINE_ENTRIES: PreviewTimelineEntry[] = [
  {
    id: 'tl-1',
    shareSlug: 'tb-12p-fog-harbor-0314',
    title: '暗流涌动 12 人 · 酒鬼共情与守鸦人绝杀夜',
    scriptName: '暗流涌动',
    editionType: 'official',
    playerCount: 12,
    nightCount: 3,
    outcome: 'good',
    outcomeLabel: '善良胜',
    storytellerId: 'st-laolin',
    storytellerName: '钟楼守夜人·老林',
    storytellerHandle: '@laolin_tower',
    publishedAtLabel: '2 小时前',
    highlightQuote: '第 2 夜投毒者转毒僧侣，却让守鸦人死后精准查出投毒位。',
    likeCount: 38,
    viewCount: 246,
  },
  {
    id: 'tl-2',
    shareSlug: 'snv-13p-vortox-brink-0313',
    title: '梦殒春宵 13 人 · 涡流首日险些零处决',
    scriptName: '梦殒春宵',
    editionType: 'official',
    playerCount: 13,
    nightCount: 4,
    outcome: 'evil',
    outcomeLabel: '邪恶胜',
    storytellerId: 'st-qingdeng',
    storytellerName: '青灯记事',
    storytellerHandle: '@qingdeng_folio',
    publishedAtLabel: '昨天 23:10',
    highlightQuote: '双生子与洗脑师联手搅局，筑梦师两夜信息全反推错恶魔。',
    likeCount: 52,
    viewCount: 391,
  },
  {
    id: 'tl-3',
    shareSlug: 'huadeng-12p-lantern-0311',
    title: '华灯初上 12 人 · 歌伶点破假醉局',
    scriptName: '华灯初上',
    editionType: 'custom',
    playerCount: 12,
    nightCount: 3,
    outcome: 'good',
    outcomeLabel: '善良胜',
    storytellerId: 'st-ahuai',
    storytellerName: '阿槐',
    storytellerHandle: '@ahuai_clock',
    publishedAtLabel: '3 天前',
    highlightQuote: '终局三选一票型咬死，善良阵营靠首夜遗留线索极限翻盘。',
    likeCount: 44,
    viewCount: 312,
  },
  {
    id: 'tl-4',
    shareSlug: 'bmr-10p-tealady-miracle-0309',
    title: '黯月初升 10 人 · 茶艺师护体连挡两刀',
    scriptName: '黯月初升',
    editionType: 'official',
    playerCount: 10,
    nightCount: 5,
    outcome: 'good',
    outcomeLabel: '善良胜',
    storytellerId: 'st-hechuan',
    storytellerName: '鹤川',
    storytellerHandle: '@hechuan_night',
    publishedAtLabel: '5 天前',
    highlightQuote: '沙巴洛斯吞噬受阻，驱魔人第 4 夜精准压制恶魔起身。',
    likeCount: 29,
    viewCount: 184,
  },
  {
    id: 'tl-5',
    shareSlug: 'tb-9p-scarlet-pass-0306',
    title: '暗流涌动 9 人 · 小恶魔星传红唇绝地翻盘',
    scriptName: '暗流涌动',
    editionType: 'official',
    playerCount: 9,
    nightCount: 4,
    outcome: 'evil',
    outcomeLabel: '邪恶胜',
    storytellerId: 'st-laolin',
    storytellerName: '钟楼守夜人·老林',
    storytellerHandle: '@laolin_tower',
    publishedAtLabel: '1 周前',
    highlightQuote: '小恶魔借占卜师查验压力主动自刀，红唇女郎接刀骗过终局投票。',
    likeCount: 61,
    viewCount: 478,
  },
  {
    id: 'tl-6',
    shareSlug: 'shanyu-14p-storm-0302',
    title: '山雨欲来 14 人 · 双阵营迷雾大混战',
    scriptName: '山雨欲来',
    editionType: 'custom',
    playerCount: 14,
    nightCount: 5,
    outcome: 'evil',
    outcomeLabel: '邪恶胜',
    storytellerId: 'st-ahuai',
    storytellerName: '阿槐',
    storytellerHandle: '@ahuai_clock',
    publishedAtLabel: '12 天前',
    highlightQuote: '说书人复盘附完整毒醉切换时间线，适合进阶说书人参考。',
    likeCount: 33,
    viewCount: 229,
  },
];

export interface GlobalScriptRankItem {
  rank: number;
  scriptId: string;
  scriptName: string;
  editionType: 'official' | 'custom';
  matches: number;
  goodWinRatePct: number;
  evilWinRatePct: number;
  avgPlayers: number;
}

export interface GlobalRoleRankItem {
  rank: number;
  roleId: string;
  roleName: string;
  faction: FactionId;
  appearances: number;
  winRatePct: number;
  survivalRatePct: number;
}

export interface GlobalContributorRankItem {
  rank: number;
  storytellerId: string;
  displayName: string;
  handle: string;
  publicMatches: number;
  totalLikes: number;
  favoriteScript: string;
  titleBadge: string;
}

export interface PreviewStatsBundle {
  myStats: {
    computed: MatchStatsSummary;
    storytellerTitle: string;
    totalMatches: number;
    goodWins: number;
    evilWins: number;
    goodWinRatePct: number;
    favoriteScript: string;
    recentStreakLabel: string;
  };
  globalLeaderboard: {
    totalPublicMatches: number;
    activeStorytellers: number;
    scripts: GlobalScriptRankItem[];
    roles: GlobalRoleRankItem[];
    contributors: GlobalContributorRankItem[];
  };
}

function buildPreviewStatsSummary(): PreviewStatsBundle {
  const statsSeedMatches = PREVIEW_ARCHIVE_MATCHES.map((m) => {
    const { [SAMPLE_MATCH_META_KEY]: _ignored, ...restMeta } = m.meta ?? {};
    return { ...m, meta: restMeta };
  });
  const computed = computeMatchStats(statsSeedMatches, {
    timeRange: 'all',
    minGames: 1,
    nowMs: Date.parse('2026-03-15T00:00:00.000Z'),
  });
  const goodWins = computed.goodWins;
  const evilWins = computed.evilWins;
  const decided = goodWins + evilWins;
  const goodWinRatePct = decided > 0 ? Math.round((goodWins / decided) * 100) : 50;

  return {
    myStats: {
      computed,
      storytellerTitle: '夜巡掌灯人',
      totalMatches: computed.totalMatches,
      goodWins,
      evilWins,
      goodWinRatePct,
      favoriteScript: computed.scripts[0]?.scriptName ?? '暗流涌动',
      recentStreakLabel: '近 5 局善良 3 胜 2 负',
    },
    globalLeaderboard: {
      totalPublicMatches: 4826,
      activeStorytellers: 318,
      scripts: [
        {
          rank: 1,
          scriptId: 'tb',
          scriptName: '暗流涌动',
          editionType: 'official',
          matches: 1642,
          goodWinRatePct: 52,
          evilWinRatePct: 48,
          avgPlayers: 10.6,
        },
        {
          rank: 2,
          scriptId: 'snv',
          scriptName: '梦殒春宵',
          editionType: 'official',
          matches: 1184,
          goodWinRatePct: 47,
          evilWinRatePct: 53,
          avgPlayers: 11.4,
        },
        {
          rank: 3,
          scriptId: 'bmr',
          scriptName: '黯月初升',
          editionType: 'official',
          matches: 816,
          goodWinRatePct: 49,
          evilWinRatePct: 51,
          avgPlayers: 10.9,
        },
        {
          rank: 4,
          scriptId: 'huadeng',
          scriptName: '华灯初上',
          editionType: 'custom',
          matches: 639,
          goodWinRatePct: 51,
          evilWinRatePct: 49,
          avgPlayers: 11.8,
        },
        {
          rank: 5,
          scriptId: 'shanyu',
          scriptName: '山雨欲来',
          editionType: 'custom',
          matches: 545,
          goodWinRatePct: 46,
          evilWinRatePct: 54,
          avgPlayers: 12.1,
        },
      ],
      roles: [
        {
          rank: 1,
          roleId: 'fortuneteller',
          roleName: '占卜师',
          faction: 'townsfolk',
          appearances: 1420,
          winRatePct: 55,
          survivalRatePct: 41,
        },
        {
          rank: 2,
          roleId: 'imp',
          roleName: '小恶魔',
          faction: 'demon',
          appearances: 1385,
          winRatePct: 48,
          survivalRatePct: 46,
        },
        {
          rank: 3,
          roleId: 'poisoner',
          roleName: '投毒者',
          faction: 'minion',
          appearances: 1192,
          winRatePct: 51,
          survivalRatePct: 54,
        },
        {
          rank: 4,
          roleId: 'drunk',
          roleName: '酒鬼',
          faction: 'outsider',
          appearances: 1084,
          winRatePct: 46,
          survivalRatePct: 62,
        },
        {
          rank: 5,
          roleId: 'undertaker',
          roleName: '送葬者',
          faction: 'townsfolk',
          appearances: 976,
          winRatePct: 57,
          survivalRatePct: 39,
        },
        {
          rank: 6,
          roleId: 'vortox',
          roleName: '涡流',
          faction: 'demon',
          appearances: 618,
          winRatePct: 56,
          survivalRatePct: 52,
        },
      ],
      contributors: [
        {
          rank: 1,
          storytellerId: 'st-laolin',
          displayName: '钟楼守夜人·老林',
          handle: '@laolin_tower',
          publicMatches: 128,
          totalLikes: 1940,
          favoriteScript: '暗流涌动',
          titleBadge: '百局说书人',
        },
        {
          rank: 2,
          storytellerId: 'st-qingdeng',
          displayName: '青灯记事',
          handle: '@qingdeng_folio',
          publicMatches: 86,
          totalLikes: 1320,
          favoriteScript: '梦殒春宵',
          titleBadge: '精选撰稿',
        },
        {
          rank: 3,
          storytellerId: 'st-ahuai',
          displayName: '阿槐',
          handle: '@ahuai_clock',
          publicMatches: 64,
          totalLikes: 985,
          favoriteScript: '华灯初上',
          titleBadge: '板子作者',
        },
        {
          rank: 4,
          storytellerId: 'st-hechuan',
          displayName: '鹤川',
          handle: '@hechuan_night',
          publicMatches: 43,
          totalLikes: 612,
          favoriteScript: '黯月初升',
          titleBadge: '常驻说书人',
        },
      ],
    },
  };
}

/** Combined personal stats + global leaderboard summary for Stats & Leaderboard screens. */
export const PREVIEW_STATS_SUMMARY: PreviewStatsBundle = buildPreviewStatsSummary();
