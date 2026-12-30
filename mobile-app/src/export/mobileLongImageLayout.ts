import {
  AWARD_ICON_PATHS,
  DEFAULT_CUSTOM_AWARDS,
  deriveLivePlayerStatuses,
  derivePlayerTimeline,
  formatPhaseLabel,
  formatPlayerStatusLabels,
  groupMatchAwards,
  localizeRoleName,
  localizeScriptName,
  localizeScriptRoles,
  parseLogText,
  readMatchDemonBluffs,
  resolveMatchOutcome,
  resolveSeatRoles,
  type AwardIconId,
  type AwardToneId,
  type EffectivePlayer,
  type FactionId,
  type GameEvent,
  type Match,
  type Phase,
  type RoleDef,
} from '../core/sharedEngine';

export type MobileLongImageTheme = 'gothic-tarot' | 'classic-vellum';
export type MobileLongImageWatermarkMode = 'default' | 'custom' | 'none';

export interface MobileLongImageOptions {
  theme: MobileLongImageTheme;
  showBluffs?: boolean;
  showAwards?: boolean;
  maskPlayerNames?: boolean;
  storytellerName?: string;
  watermarkMode?: MobileLongImageWatermarkMode;
  watermarkText?: string;
}

export const MOBILE_LONG_IMAGE_WIDTH = 1080;
export const MOBILE_LONG_IMAGE_MIN_HEIGHT = 1200;
export const MOBILE_LONG_IMAGE_MAX_HEIGHT = 16000;

/** Untinted warm ivory medallion disc base (classic-vellum invariant). */
export const MEDALLION_DISC_BG = '#EDE3CE';

export interface RichTextRun {
  text: string;
  color: string;
  fontWeight?: 'normal' | 'semibold' | 'bold';
}

export type LongImageDrawCommand =
  | {
      kind: 'rect';
      x: number;
      y: number;
      width: number;
      height: number;
      fill?: string;
      stroke?: string;
      strokeWidth?: number;
      section?: string;
    }
  | {
      kind: 'roundRect';
      x: number;
      y: number;
      width: number;
      height: number;
      radius: number;
      fill?: string;
      stroke?: string;
      strokeWidth?: number;
      section?: string;
    }
  | {
      kind: 'line';
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      stroke: string;
      strokeWidth: number;
      dash?: readonly number[];
      section?: string;
    }
  | {
      kind: 'circle';
      cx: number;
      cy: number;
      r: number;
      fill?: string;
      stroke?: string;
      strokeWidth?: number;
      roleDisc?: boolean | 'marble' | 'vellum';
      seatIndex?: number;
      section?: string;
    }
  | {
      kind: 'diamond';
      cx: number;
      cy: number;
      r: number;
      fill?: string;
      stroke?: string;
      strokeWidth?: number;
      section?: string;
    }
  | {
      kind: 'svgPath';
      paths: readonly string[];
      x: number;
      y: number;
      size: number;
      viewBoxSize?: number;
      stroke?: string;
      fill?: string;
      strokeWidth?: number;
      section?: string;
    }
  | {
      kind: 'image';
      uri: string;
      x: number;
      y: number;
      width: number;
      height: number;
      circular?: boolean;
      opacity?: number;
      fallbackText: string;
      fallbackColor: string;
      fallbackBg?: string;
      section?: string;
    }
  | {
      kind: 'text';
      text: string;
      x: number;
      y: number;
      fontSize: number;
      fontWeight?: 'normal' | 'semibold' | 'bold';
      fontFamily?: 'serif' | 'sans' | 'mono';
      tabularNums?: boolean;
      color: string;
      align?: 'left' | 'center' | 'right';
      maxWidth?: number;
      section?: string;
    }
  | {
      kind: 'richTextLine';
      x: number;
      y: number;
      fontSize: number;
      fontFamily?: 'serif' | 'sans';
      runs: readonly RichTextRun[];
      phaseId?: string;
      eventId?: string;
      section?: string;
    };

export interface MobileLongImagePlan {
  width: number;
  height: number;
  theme: MobileLongImageTheme;
  truncated: boolean;
  commands: LongImageDrawCommand[];
  meta: {
    title: string;
    scriptName: string;
    playerCount: number;
    phaseCount: number;
    eventCount: number;
    renderedPhaseIds: string[];
    renderedEventIds: string[];
    hasBluffs: boolean;
    hasAwards: boolean;
    maskedNames: boolean;
  };
}

export interface LongImageThemePalette {
  bg: string;
  surface: string;
  surfaceAlt: string;
  accent: string;
  accentSoft: string;
  gold: string;
  goldBright: string;
  border: string;
  borderStrong: string;
  hairline: string;
  ink: string;
  inkSecondary: string;
  inkMuted: string;
  medallionBase: string;
  medallionInk: string;
  medallionRing: string;
  seatBadgeBg: string;
  seatBadgeText: string;
  factions: Record<FactionId, string>;
  status: {
    deadBg: string;
    deadText: string;
    poisonedBg: string;
    poisonedText: string;
    drunkBg: string;
    drunkText: string;
    madBg: string;
    madText: string;
    customBg: string;
    customText: string;
  };
  outcome: {
    goodBg: string;
    goodBorder: string;
    goodText: string;
    evilBg: string;
    evilBorder: string;
    evilText: string;
    drawBg: string;
    drawBorder: string;
    drawText: string;
    ongoingBg: string;
    ongoingBorder: string;
    ongoingText: string;
  };
  awardTones: Record<
    AwardToneId,
    { bg: string; border: string; ink: string; iconBg: string }
  >;
}

/** Concrete hex/rgba palettes for both export themes (zero CSS custom properties). */
export const MOBILE_LONG_IMAGE_PALETTES: Readonly<
  Record<MobileLongImageTheme, LongImageThemePalette>
> = {
  'gothic-tarot': {
    bg: '#F6F6F3',
    surface: '#FFFFFF',
    surfaceAlt: '#ECECE8',
    accent: '#1434EA',
    accentSoft: 'rgba(20, 52, 234, 0.08)',
    gold: '#0B0C10',
    goldBright: '#1434EA',
    border: 'rgba(11, 12, 16, 0.22)',
    borderStrong: '#0B0C10',
    hairline: 'rgba(11, 12, 16, 0.12)',
    ink: '#0B0C10',
    inkSecondary: '#444852',
    inkMuted: '#7B808C',
    medallionBase: '#FFFFFF',
    medallionInk: '#0B0C10',
    medallionRing: '#0B0C10',
    seatBadgeBg: '#0B0C10',
    seatBadgeText: '#FFFFFF',
    factions: {
      townsfolk: '#1434EA',
      outsider: '#0F6A6E',
      minion: '#B83B28',
      demon: '#C81D2B',
      traveler: '#6D541E',
      fabled: '#3F4858',
      loric: '#5B38A6',
      unknown: '#525866',
    },
    status: {
      deadBg: 'rgba(200, 29, 43, 0.09)',
      deadText: '#A81622',
      poisonedBg: 'rgba(30, 122, 70, 0.10)',
      poisonedText: '#166137',
      drunkBg: 'rgba(138, 99, 29, 0.12)',
      drunkText: '#6D4B12',
      madBg: 'rgba(91, 56, 166, 0.10)',
      madText: '#4B2B8E',
      customBg: 'rgba(20, 52, 234, 0.08)',
      customText: '#0D25B8',
    },
    outcome: {
      goodBg: '#EAF0FF',
      goodBorder: '#1434EA',
      goodText: '#1434EA',
      evilBg: '#FCECEF',
      evilBorder: '#C81D2B',
      evilText: '#A81622',
      drawBg: '#ECECE8',
      drawBorder: '#0B0C10',
      drawText: '#0B0C10',
      ongoingBg: '#FFFFFF',
      ongoingBorder: '#0B0C10',
      ongoingText: '#0B0C10',
    },
    awardTones: {
      brass: {
        bg: '#FFFFFF',
        border: '#0B0C10',
        ink: '#0B0C10',
        iconBg: '#ECECE8',
      },
      crimson: {
        bg: 'rgba(200, 29, 43, 0.06)',
        border: 'rgba(200, 29, 43, 0.48)',
        ink: '#A81622',
        iconBg: 'rgba(200, 29, 43, 0.11)',
      },
      crystal: {
        bg: 'rgba(20, 52, 234, 0.06)',
        border: 'rgba(20, 52, 234, 0.44)',
        ink: '#1434EA',
        iconBg: 'rgba(20, 52, 234, 0.11)',
      },
      sage: {
        bg: 'rgba(30, 122, 70, 0.07)',
        border: 'rgba(30, 122, 70, 0.42)',
        ink: '#166137',
        iconBg: 'rgba(30, 122, 70, 0.12)',
      },
      plum: {
        bg: 'rgba(91, 56, 166, 0.07)',
        border: 'rgba(91, 56, 166, 0.42)',
        ink: '#4B2B8E',
        iconBg: 'rgba(91, 56, 166, 0.12)',
      },
    },
  },
  'classic-vellum': {
    bg: '#FAF7F0',
    surface: '#F2ECE0',
    surfaceAlt: '#EAE2D2',
    accent: '#8E3B36',
    accentSoft: 'rgba(142, 59, 54, 0.10)',
    gold: '#9C7A3C',
    goldBright: '#7A5D24',
    border: 'rgba(156, 122, 60, 0.30)',
    borderStrong: '#9C7A3C',
    hairline: 'rgba(156, 122, 60, 0.16)',
    ink: '#2B2520',
    inkSecondary: '#5D5246',
    inkMuted: '#837668',
    medallionBase: MEDALLION_DISC_BG,
    medallionInk: '#241B15',
    medallionRing: 'rgba(156, 122, 60, 0.56)',
    seatBadgeBg: '#2B2520',
    seatBadgeText: '#FAF7F0',
    factions: {
      townsfolk: '#2B5B84',
      outsider: '#2D6E67',
      minion: '#9B4133',
      demon: '#8E242E',
      traveler: '#7A5D24',
      fabled: '#7A5E22',
      loric: '#5E4266',
      unknown: '#6B5E51',
    },
    status: {
      deadBg: 'rgba(93, 82, 70, 0.14)',
      deadText: '#4F453D',
      poisonedBg: 'rgba(58, 107, 80, 0.14)',
      poisonedText: '#2E5941',
      drunkBg: 'rgba(156, 102, 34, 0.15)',
      drunkText: '#7D5119',
      madBg: 'rgba(94, 66, 102, 0.14)',
      madText: '#53385B',
      customBg: 'rgba(156, 122, 60, 0.14)',
      customText: '#6F5421',
    },
    outcome: {
      goodBg: '#35536B',
      goodBorder: '#273E50',
      goodText: '#FAF7F0',
      evilBg: '#8E3B36',
      evilBorder: '#6E2B27',
      evilText: '#FAF7F0',
      drawBg: '#7A5D24',
      drawBorder: '#5C451A',
      drawText: '#FAF7F0',
      ongoingBg: '#EAE2D2',
      ongoingBorder: '#9C7A3C',
      ongoingText: '#6E5322',
    },
    awardTones: {
      brass: {
        bg: 'rgba(156, 122, 60, 0.10)',
        border: 'rgba(156, 122, 60, 0.42)',
        ink: '#7A5D24',
        iconBg: 'rgba(156, 122, 60, 0.16)',
      },
      crimson: {
        bg: 'rgba(142, 59, 54, 0.09)',
        border: 'rgba(142, 59, 54, 0.40)',
        ink: '#8E3B36',
        iconBg: 'rgba(142, 59, 54, 0.15)',
      },
      crystal: {
        bg: 'rgba(53, 83, 107, 0.09)',
        border: 'rgba(53, 83, 107, 0.40)',
        ink: '#2F4A60',
        iconBg: 'rgba(53, 83, 107, 0.15)',
      },
      sage: {
        bg: 'rgba(49, 92, 68, 0.09)',
        border: 'rgba(49, 92, 68, 0.40)',
        ink: '#315C44',
        iconBg: 'rgba(49, 92, 68, 0.15)',
      },
      plum: {
        bg: 'rgba(94, 66, 102, 0.09)',
        border: 'rgba(94, 66, 102, 0.40)',
        ink: '#5E4266',
        iconBg: 'rgba(94, 66, 102, 0.15)',
      },
    },
  },
};

/** Chinese & Latin punctuation characters strictly forbidden from starting a wrapped line. */
export const FORBIDDEN_LINE_START_CHARS: ReadonlySet<string> = new Set([
  '。',
  '，',
  '、',
  '；',
  '：',
  '！',
  '？',
  '）',
  '」',
  '』',
  '》',
  '】',
  '〕',
  '”',
  '’',
  '·',
  '…',
  '—',
  '.',
  ',',
  ';',
  ':',
  '!',
  '?',
  ')',
  ']',
  '}',
]);

const FORBIDDEN_LINE_END_CHARS: ReadonlySet<string> = new Set([
  '（',
  '「',
  '『',
  '《',
  '【',
  '〔',
  '“',
  '‘',
  '(',
  '[',
]);

const CUSTOM_ALIGN_FALLBACK_HEX_LIGHT = [
  '#6E3FA3',
  '#1F7A8C',
  '#9A6700',
  '#2E7D32',
  '#AD343E',
  '#9E5A1E',
] as const;

interface StyledChar {
  char: string;
  color: string;
  fontWeight?: 'normal' | 'semibold' | 'bold';
  width: number;
}

export function estimateCharWidth(char: string, fontSize: number): number {
  const code = char.codePointAt(0) ?? 32;
  if (char === ' ' || char === '\t') return fontSize * 0.34;
  if (
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0x3000 && code <= 0x303f) ||
    (code >= 0xff00 && code <= 0xffef)
  ) {
    return fontSize * 1.02;
  }
  if (/[.,;:!'|`ilI1]/.test(char)) return fontSize * 0.36;
  if (/[0-9a-z\-_/()]/.test(char)) return fontSize * 0.56;
  if (/[A-Z]/.test(char)) return fontSize * 0.68;
  return fontSize * 0.78;
}

export function estimateTextWidth(text: string, fontSize: number): number {
  let total = 0;
  for (const ch of text) {
    total += estimateCharWidth(ch, fontSize);
  }
  return total;
}

function compactStyledChars(chars: readonly StyledChar[]): RichTextRun[] {
  const runs: RichTextRun[] = [];
  for (const item of chars) {
    const prev = runs[runs.length - 1];
    if (
      prev &&
      prev.color === item.color &&
      (prev.fontWeight ?? 'normal') === (item.fontWeight ?? 'normal')
    ) {
      prev.text += item.char;
    } else {
      runs.push({
        text: item.char,
        color: item.color,
        ...(item.fontWeight ? { fontWeight: item.fontWeight } : {}),
      });
    }
  }
  return runs;
}

/**
 * Wrap styled text runs to `maxWidthPx` with strict Chinese kinsoku line-start
 * prohibition so punctuation such as `。` `，` `；` `：` `）` `」` never lands
 * at index 0 of any wrapped line.
 */
export function wrapRichTextRuns(
  runs: readonly RichTextRun[],
  maxWidthPx: number,
  fontSize: number,
): RichTextRun[][] {
  const safeMaxW = Math.max(fontSize * 3, maxWidthPx);
  const paragraphs: StyledChar[][] = [[]];

  for (const run of runs) {
    if (!run.text) continue;
    for (const ch of run.text) {
      if (ch === '\r') continue;
      if (ch === '\n') {
        paragraphs.push([]);
        continue;
      }
      paragraphs[paragraphs.length - 1]!.push({
        char: ch,
        color: run.color,
        fontWeight: run.fontWeight,
        width: estimateCharWidth(ch, fontSize),
      });
    }
  }

  const allLines: StyledChar[][] = [];

  for (const para of paragraphs) {
    if (para.length === 0) {
      allLines.push([]);
      continue;
    }

    const lines: StyledChar[][] = [];
    let current: StyledChar[] = [];
    let currentW = 0;

    for (let i = 0; i < para.length; i += 1) {
      const sc = para[i]!;
      const isForbiddenStart = FORBIDDEN_LINE_START_CHARS.has(sc.char);

      if (current.length === 0) {
        current.push(sc);
        currentW = sc.width;
        continue;
      }

      if (currentW + sc.width <= safeMaxW) {
        current.push(sc);
        currentW += sc.width;
        continue;
      }

      // Overflow detected: enforce Chinese kinsoku rules.
      if (isForbiddenStart) {
        // Allow slight hanging punctuation up to 1.25em on the current line.
        if (currentW + sc.width <= safeMaxW + fontSize * 1.25) {
          current.push(sc);
          currentW += sc.width;
          continue;
        }
        // Otherwise pull the previous non-forbidden char down together with punctuation.
        if (current.length >= 2) {
          const prev = current[current.length - 1]!;
          if (!FORBIDDEN_LINE_START_CHARS.has(prev.char)) {
            current.pop();
            lines.push(current);
            current = [prev, sc];
            currentW = prev.width + sc.width;
            continue;
          }
        }
        // Fallback: keep punctuation attached to end of previous line.
        current.push(sc);
        currentW += sc.width;
        continue;
      }

      // Avoid leaving an opening bracket/quote dangling at the end of a line.
      const lastInLine = current[current.length - 1];
      if (
        lastInLine &&
        current.length >= 2 &&
        FORBIDDEN_LINE_END_CHARS.has(lastInLine.char)
      ) {
        current.pop();
        lines.push(current);
        current = [lastInLine, sc];
        currentW = lastInLine.width + sc.width;
        continue;
      }

      lines.push(current);
      // Trim leading ASCII spaces on wrapped continuation lines.
      if (sc.char === ' ') {
        current = [];
        currentW = 0;
      } else {
        current = [sc];
        currentW = sc.width;
      }
    }

    if (current.length > 0) {
      lines.push(current);
    }

    // Final invariant pass: guarantee no wrapped line starts with forbidden punctuation.
    for (let li = 1; li < lines.length; li += 1) {
      const line = lines[li]!;
      const prevLine = lines[li - 1]!;
      while (
        line.length > 0 &&
        prevLine.length > 0 &&
        FORBIDDEN_LINE_START_CHARS.has(line[0]!.char)
      ) {
        prevLine.push(line.shift()!);
      }
    }

    for (const line of lines) {
      if (line.length > 0) {
        allLines.push(line);
      }
    }
  }

  const nonEmpty = allLines.map(compactStyledChars).filter((r) => r.length > 0);
  return nonEmpty.length > 0 ? nonEmpty : [];
}

export function wrapPlainText(
  text: string,
  maxWidthPx: number,
  fontSize: number,
): string[] {
  const lines = wrapRichTextRuns(
    [{ text, color: '#000000' }],
    maxWidthPx,
    fontSize,
  );
  return lines.map((line) => line.map((r) => r.text).join(''));
}

function getThemeFactionColor(
  palette: LongImageThemePalette,
  faction?: FactionId,
): string {
  if (!faction) return palette.factions.unknown;
  return palette.factions[faction] ?? palette.factions.unknown;
}

function resolveConcreteColor(
  rawColor: string | undefined,
  palette: LongImageThemePalette,
): string {
  if (!rawColor) return palette.ink;
  const trimmed = rawColor.trim();
  if (!trimmed || trimmed.startsWith('var(')) {
    if (trimmed.includes('--good')) return palette.factions.townsfolk;
    if (trimmed.includes('--evil')) return palette.factions.demon;
    return palette.gold;
  }
  return trimmed;
}

function resolvePlayerColor(
  player: EffectivePlayer,
  role: RoleDef | undefined,
  palette: LongImageThemePalette,
): string {
  if (player.alignment === 'good') return palette.factions.townsfolk;
  if (player.alignment === 'evil') return palette.factions.demon;
  if (player.alignment?.startsWith('custom:')) {
    const hash = Array.from(player.alignment).reduce(
      (acc, ch) => acc + ch.charCodeAt(0),
      0,
    );
    return CUSTOM_ALIGN_FALLBACK_HEX_LIGHT[
      hash % CUSTOM_ALIGN_FALLBACK_HEX_LIGHT.length
    ]!;
  }
  return getThemeFactionColor(palette, role?.faction);
}

function formatDateLabel(iso: string): string {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return iso.slice(0, 10) || '未知日期';
  const d = new Date(parsed);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function formatOutcomeSeal(
  match: Match,
  palette: LongImageThemePalette,
): { label: string; bg: string; border: string; text: string } {
  const outcome = resolveMatchOutcome(match);
  if (!outcome) {
    return {
      label: '对局进行中',
      bg: palette.outcome.ongoingBg,
      border: palette.outcome.ongoingBorder,
      text: palette.outcome.ongoingText,
    };
  }
  if (outcome.kind === 'good') {
    return {
      label: '善良阵营胜',
      bg: palette.outcome.goodBg,
      border: palette.outcome.goodBorder,
      text: palette.outcome.goodText,
    };
  }
  if (outcome.kind === 'evil') {
    return {
      label: '邪恶阵营胜',
      bg: palette.outcome.evilBg,
      border: palette.outcome.evilBorder,
      text: palette.outcome.evilText,
    };
  }
  if (outcome.kind === 'draw') {
    return {
      label: '双方平局',
      bg: palette.outcome.drawBg,
      border: palette.outcome.drawBorder,
      text: palette.outcome.drawText,
    };
  }
  if (outcome.kind === 'custom') {
    return {
      label: outcome.customLabel ? `${outcome.customLabel}胜` : '特殊阵营胜',
      bg: palette.outcome.drawBg,
      border: palette.outcome.drawBorder,
      text: palette.outcome.drawText,
    };
  }
  return {
    label: '对局已结束',
    bg: palette.outcome.ongoingBg,
    border: palette.outcome.ongoingBorder,
    text: palette.outcome.ongoingText,
  };
}

function maskSeatDisplayName(seatIndex: number, name: string, mask: boolean): string {
  const seatNum = seatIndex + 1;
  if (mask) return `${seatNum}号`;
  const trimmed = name.trim();
  return trimmed || `${seatNum}号`;
}

function truncateToWidth(text: string, maxWidthPx: number, fontSize: number): string {
  if (estimateTextWidth(text, fontSize) <= maxWidthPx) return text;
  const ellipsis = '…';
  const ellipsisW = estimateTextWidth(ellipsis, fontSize);
  let out = '';
  let w = 0;
  for (const ch of text) {
    const cw = estimateCharWidth(ch, fontSize);
    if (w + cw + ellipsisW > maxWidthPx) break;
    out += ch;
    w += cw;
  }
  return `${out}${ellipsis}`;
}

function buildEventRichRuns(
  event: GameEvent,
  playersForEvent: readonly EffectivePlayer[],
  localizedRoles: readonly RoleDef[],
  palette: LongImageThemePalette,
  maskPlayerNames: boolean,
): RichTextRun[] {
  const rawText = (event.text ?? '').trim();
  if (!rawText) {
    if (Array.isArray(event.images) && event.images.length > 0) {
      return [{ text: '（附图记录）', color: palette.inkSecondary }];
    }
    return [{ text: '（无记录正文）', color: palette.inkMuted }];
  }

  const playersForParse: EffectivePlayer[] = maskPlayerNames
    ? playersForEvent.map((p) => ({
        ...p,
        name: `${p.seatIndex + 1}号`,
      }))
    : playersForEvent.slice();

  const segments = parseLogText(rawText, {
    roles: localizedRoles,
    players: playersForParse,
  });

  const runs: RichTextRun[] = [];
  for (const seg of segments) {
    if (seg.kind === 'text') {
      if (!seg.value) continue;
      runs.push({
        text: seg.value,
        color: resolveConcreteColor(seg.color, palette),
        ...(seg.color ? { fontWeight: 'semibold' } : {}),
      });
    } else if (seg.kind === 'role') {
      runs.push({
        text: localizeRoleName(seg.role, 'zh-CN'),
        color: getThemeFactionColor(palette, seg.role.faction),
        fontWeight: 'semibold',
      });
    } else {
      const seatNum = seg.player.seatIndex + 1;
      const roleName = seg.role ? localizeRoleName(seg.role, 'zh-CN') : '';
      const overrideName =
        seg.overrideRole && seg.overrideRole.id !== seg.role?.id
          ? localizeRoleName(seg.overrideRole, 'zh-CN')
          : '';
      const roleSuffix =
        roleName && overrideName
          ? `(${roleName}/${overrideName})`
          : roleName
            ? `(${roleName})`
            : overrideName
              ? `(${overrideName})`
              : '';
      const label = maskPlayerNames
        ? `${seatNum}号${roleSuffix}`
        : `${seatNum}号${seg.player.name}${roleSuffix}`;
      runs.push({
        text: label,
        color: resolvePlayerColor(
          seg.player as EffectivePlayer,
          seg.overrideRole ?? seg.role,
          palette,
        ),
        fontWeight: 'semibold',
      });
    }
  }

  return runs.length > 0
    ? runs
    : [{ text: rawText, color: palette.ink }];
}

function buildFrameCommands(
  width: number,
  height: number,
  theme: MobileLongImageTheme,
  palette: LongImageThemePalette,
): LongImageDrawCommand[] {
  const cmds: LongImageDrawCommand[] = [];
  // Full canvas background
  cmds.push({
    kind: 'rect',
    x: 0,
    y: 0,
    width,
    height,
    fill: palette.bg,
    section: 'frame',
  });

  // Single restrained hairline perimeter frame (no nested box-in-box clutter)
  const frameInset = 32;
  cmds.push({
    kind: 'roundRect',
    x: frameInset,
    y: frameInset,
    width: width - frameInset * 2,
    height: height - frameInset * 2,
    radius: theme === 'gothic-tarot' ? 0 : 6,
    stroke: theme === 'gothic-tarot' ? palette.border : palette.hairline,
    strokeWidth: 1,
    section: 'frame',
  });

  // Minimalist 1px L-shaped horological dial corner ticks
  const tickInset = 24;
  const tickLen = 20;
  const tickStroke =
    theme === 'gothic-tarot' ? palette.gold : palette.borderStrong;

  const cornerTicks: readonly {
    x: number;
    y: number;
    dx: number;
    dy: number;
  }[] = [
    { x: tickInset, y: tickInset, dx: tickLen, dy: tickLen },
    { x: width - tickInset, y: tickInset, dx: -tickLen, dy: tickLen },
    { x: tickInset, y: height - tickInset, dx: tickLen, dy: -tickLen },
    {
      x: width - tickInset,
      y: height - tickInset,
      dx: -tickLen,
      dy: -tickLen,
    },
  ];

  for (const t of cornerTicks) {
    cmds.push({
      kind: 'line',
      x1: t.x,
      y1: t.y,
      x2: t.x + t.dx,
      y2: t.y,
      stroke: tickStroke,
      strokeWidth: 1,
      section: 'frame',
    });
    cmds.push({
      kind: 'line',
      x1: t.x,
      y1: t.y,
      x2: t.x,
      y2: t.y + t.dy,
      stroke: tickStroke,
      strokeWidth: 1,
      section: 'frame',
    });
  }

  return cmds;
}

function pushSectionHeading(
  commands: LongImageDrawCommand[],
  x: number,
  y: number,
  contentW: number,
  title: string,
  subtitle: string | undefined,
  palette: LongImageThemePalette,
  section: string,
  theme: MobileLongImageTheme,
): number {
  const isArchitectural = theme === 'gothic-tarot';
  const titleFontSize = 24;
  const titleW = estimateTextWidth(title, titleFontSize);
  const centerY = y + 16;

  if (isArchitectural) {
    // Doric triglyph 3-bar accent in Klein Blue + charcoal serif title
    for (let bar = 0; bar < 3; bar += 1) {
      commands.push({
        kind: 'roundRect',
        x: x + bar * 5,
        y: y + 6,
        width: 2.5,
        height: 20,
        radius: 0,
        fill: palette.accent,
        section,
      });
    }
    commands.push({
      kind: 'text',
      text: title,
      x: x + 22,
      y: y + 2,
      fontSize: titleFontSize,
      fontWeight: 'bold',
      fontFamily: 'serif',
      color: palette.ink,
      align: 'left',
      section,
    });
  } else {
    // Minimal horological vertical index bar + title
    commands.push({
      kind: 'roundRect',
      x: x + 2,
      y: y + 6,
      width: 3,
      height: 20,
      radius: 1.5,
      fill: palette.gold,
      section,
    });
    commands.push({
      kind: 'text',
      text: title,
      x: x + 16,
      y: y + 2,
      fontSize: titleFontSize,
      fontWeight: 'bold',
      fontFamily: 'serif',
      color: palette.goldBright,
      align: 'left',
      section,
    });
  }

  const rightLabelW = subtitle ? estimateTextWidth(subtitle, 18) + 16 : 0;
  const ruleStartX = x + (isArchitectural ? 36 : 30) + titleW;
  const ruleEndX = x + contentW - rightLabelW;
  if (ruleEndX > ruleStartX + 20) {
    commands.push({
      kind: 'line',
      x1: ruleStartX,
      y1: centerY,
      x2: ruleEndX,
      y2: centerY,
      stroke: isArchitectural ? palette.borderStrong : palette.border,
      strokeWidth: 1,
      section,
    });
  }

  if (subtitle) {
    commands.push({
      kind: 'text',
      text: subtitle,
      x: x + contentW,
      y: y + 6,
      fontSize: 18,
      fontWeight: 'normal',
      fontFamily: 'sans',
      tabularNums: true,
      color: palette.inkSecondary,
      align: 'right',
      section,
    });
  }

  return y + 48;
}

/**
 * Pure TypeScript declarative vector layout engine for mobile long-image export.
 * Produces deterministic drawing commands at fixed 1080px width with dynamic height
 * capped safely at 16000px.
 */
export function buildMobileLongImagePlan(
  match: Match,
  options: MobileLongImageOptions,
): MobileLongImagePlan {
  const theme = options.theme;
  const isArchitectural = theme === 'gothic-tarot';
  const showBluffs = options.showBluffs !== false;
  const showAwards = options.showAwards !== false;
  const maskPlayerNames = options.maskPlayerNames === true;
  const storytellerName = (options.storytellerName ?? '').trim();
  const watermarkMode: MobileLongImageWatermarkMode =
    options.watermarkMode ?? 'default';
  const watermarkText = (options.watermarkText ?? '').trim();
  const palette = MOBILE_LONG_IMAGE_PALETTES[theme];

  const width = MOBILE_LONG_IMAGE_WIDTH;
  const contentX = 64;
  const contentW = width - contentX * 2; // 952px
  const bodyCommands: LongImageDrawCommand[] = [];

  const localizedRoles = localizeScriptRoles(match.script.roles, 'zh-CN');
  const roleById = new Map(localizedRoles.map((r) => [r.id, r]));
  const scriptName = localizeScriptName(match.script, 'zh-CN') || match.script.name || '未命名剧本';
  const matchTitle = (match.title ?? '').trim() || scriptName;

  const timeline = derivePlayerTimeline(match);
  const liveStatuses = deriveLivePlayerStatuses(match, timeline);
  const sortedPlayers = timeline.latestPlayers
    .slice()
    .sort((a, b) => a.seatIndex - b.seatIndex);

  let cursorY = 66;

  /* ------------------------------------------------------------------------ */
  /* Section 2: Header (Script Name, Title, Meta, Outcome Wax Seal)           */
  /* ------------------------------------------------------------------------ */
  if (isArchitectural) {
    // Klein Blue architectural datum bar + charcoal entablature double lines
    bodyCommands.push({
      kind: 'rect',
      x: contentX,
      y: cursorY,
      width: contentW,
      height: 4,
      fill: '#1434EA',
      section: 'header',
    });
    bodyCommands.push({
      kind: 'line',
      x1: contentX,
      y1: cursorY + 11,
      x2: contentX + contentW,
      y2: cursorY + 11,
      stroke: '#0B0C10',
      strokeWidth: 1.5,
      section: 'header',
    });
    bodyCommands.push({
      kind: 'line',
      x1: contentX,
      y1: cursorY + 16,
      x2: contentX + contentW,
      y2: cursorY + 16,
      stroke: '#0B0C10',
      strokeWidth: 0.75,
      section: 'header',
    });
    cursorY += 30;
  }

  const overlineText = 'BLOOD ON THE CLOCKTOWER · 复盘手札';
  bodyCommands.push({
    kind: 'line',
    x1: contentX + 40,
    y1: cursorY + 10,
    x2: width / 2 - 220,
    y2: cursorY + 10,
    stroke: palette.border,
    strokeWidth: 1,
    section: 'header',
  });
  bodyCommands.push({
    kind: 'line',
    x1: width / 2 + 220,
    y1: cursorY + 10,
    x2: contentX + contentW - 40,
    y2: cursorY + 10,
    stroke: palette.border,
    strokeWidth: 1,
    section: 'header',
  });
  bodyCommands.push({
    kind: 'text',
    text: overlineText,
    x: width / 2,
    y: cursorY,
    fontSize: 16,
    fontWeight: 'semibold',
    fontFamily: 'serif',
    color: isArchitectural ? palette.accent : palette.gold,
    align: 'center',
    section: 'header',
  });
  cursorY += 36;

  // Script name (large display serif)
  const scriptLines = wrapPlainText(scriptName, contentW - 60, 44);
  for (const line of scriptLines) {
    bodyCommands.push({
      kind: 'text',
      text: line,
      x: width / 2,
      y: cursorY,
      fontSize: 44,
      fontWeight: 'bold',
      fontFamily: 'serif',
      color: palette.ink,
      align: 'center',
      section: 'header',
    });
    cursorY += 56;
  }

  // Match title (if distinct from script name)
  if (matchTitle && matchTitle !== scriptName) {
    const titleLines = wrapPlainText(matchTitle, contentW - 80, 24);
    for (const line of titleLines) {
      bodyCommands.push({
        kind: 'text',
        text: line,
        x: width / 2,
        y: cursorY,
        fontSize: 24,
        fontWeight: 'semibold',
        fontFamily: 'sans',
        color: palette.inkSecondary,
        align: 'center',
        section: 'header',
      });
      cursorY += 34;
    }
  }

  cursorY += 8;

  // Metadata summary row
  const dateLabel = formatDateLabel(match.updatedAt || match.createdAt);
  const storytellerPart = storytellerName ? `  ·  说书人：${storytellerName}` : '';
  const metaLine = `${sortedPlayers.length} 人局  ·  ${dateLabel}${storytellerPart}  ·  ${match.phases.length} 个阶段  ·  ${match.events.length} 条日志`;
  bodyCommands.push({
    kind: 'text',
    text: metaLine,
    x: width / 2,
    y: cursorY,
    fontSize: 19,
    fontWeight: 'normal',
    fontFamily: 'sans',
    tabularNums: true,
    color: palette.inkMuted,
    align: 'center',
    section: 'header',
  });
  cursorY += 38;

  // Outcome seal badge
  const seal = formatOutcomeSeal(match, palette);
  const sealTextW = estimateTextWidth(seal.label, 22);
  const sealW = Math.max(196, Math.ceil(sealTextW + 64));
  const sealH = 46;
  const sealX = Math.round((width - sealW) / 2);
  bodyCommands.push({
    kind: 'roundRect',
    x: sealX,
    y: cursorY,
    width: sealW,
    height: sealH,
    radius: isArchitectural ? 2 : 23,
    fill: seal.bg,
    stroke: seal.border,
    strokeWidth: isArchitectural ? 1.5 : 1.2,
    section: 'header',
  });
  bodyCommands.push({
    kind: 'text',
    text: seal.label,
    x: width / 2,
    y: cursorY + 11,
    fontSize: 22,
    fontWeight: 'bold',
    fontFamily: 'serif',
    color: seal.text,
    align: 'center',
    section: 'header',
  });
  cursorY += sealH + 34;

  if (isArchitectural) {
    // Charcoal entablature double divider with centered Klein Blue datum highlight
    bodyCommands.push({
      kind: 'line',
      x1: contentX,
      y1: cursorY,
      x2: contentX + contentW,
      y2: cursorY,
      stroke: '#0B0C10',
      strokeWidth: 1.5,
      section: 'header',
    });
    bodyCommands.push({
      kind: 'line',
      x1: contentX,
      y1: cursorY + 5,
      x2: contentX + contentW,
      y2: cursorY + 5,
      stroke: '#0B0C10',
      strokeWidth: 0.75,
      section: 'header',
    });
    bodyCommands.push({
      kind: 'line',
      x1: width / 2 - 44,
      y1: cursorY,
      x2: width / 2 + 44,
      y2: cursorY,
      stroke: '#1434EA',
      strokeWidth: 2.5,
      section: 'header',
    });
    cursorY += 36;
  } else {
    // Restrained horological hairline divider below header
    bodyCommands.push({
      kind: 'line',
      x1: contentX,
      y1: cursorY,
      x2: contentX + contentW,
      y2: cursorY,
      stroke: palette.hairline,
      strokeWidth: 1,
      section: 'header',
    });
    bodyCommands.push({
      kind: 'line',
      x1: width / 2 - 28,
      y1: cursorY,
      x2: width / 2 + 28,
      y2: cursorY,
      stroke: palette.gold,
      strokeWidth: 1.5,
      section: 'header',
    });
    cursorY += 32;
  }

  /* ------------------------------------------------------------------------ */
  /* Section 3: Demon Bluffs Bar (optional)                                   */
  /* ------------------------------------------------------------------------ */
  const bluffIds = showBluffs ? readMatchDemonBluffs(match) : [];
  const bluffRoles = bluffIds
    .map((id) => roleById.get(id))
    .filter((r): r is RoleDef => Boolean(r));
  const hasBluffs = bluffRoles.length > 0;

  if (hasBluffs) {
    const bluffBoxH = 88;
    bodyCommands.push({
      kind: 'roundRect',
      x: contentX,
      y: cursorY,
      width: contentW,
      height: bluffBoxH,
      radius: isArchitectural ? 2 : 12,
      fill: palette.surface,
      stroke: isArchitectural ? palette.borderStrong : palette.border,
      strokeWidth: isArchitectural ? 1.5 : 1,
      section: 'bluffs',
    });

    // Left tag strip
    bodyCommands.push({
      kind: 'roundRect',
      x: contentX + 18,
      y: cursorY + 23,
      width: 112,
      height: 42,
      radius: isArchitectural ? 2 : 8,
      fill: palette.accentSoft,
      stroke: palette.accent,
      strokeWidth: 1,
      section: 'bluffs',
    });
    bodyCommands.push({
      kind: 'text',
      text: '恶魔伪装',
      x: contentX + 74,
      y: cursorY + 34,
      fontSize: 20,
      fontWeight: 'bold',
      fontFamily: 'serif',
      color: palette.accent,
      align: 'center',
      section: 'bluffs',
    });

    const maxShow = Math.min(bluffRoles.length, 4);
    const slotAreaX = contentX + 150;
    const slotAreaW = contentW - 168;
    const slotGap = 14;
    const slotW = Math.floor((slotAreaW - slotGap * (maxShow - 1)) / maxShow);

    for (let i = 0; i < maxShow; i += 1) {
      const role = bluffRoles[i]!;
      const roleName = localizeRoleName(role, 'zh-CN');
      const sx = slotAreaX + i * (slotW + slotGap);
      const sy = cursorY + 14;
      const sh = 60;

      bodyCommands.push({
        kind: 'roundRect',
        x: sx,
        y: sy,
        width: slotW,
        height: sh,
        radius: isArchitectural ? 2 : 10,
        fill: palette.surfaceAlt,
        stroke: isArchitectural ? palette.border : palette.hairline,
        strokeWidth: 1,
        section: 'bluffs',
      });

      const discCx = sx + 30;
      const discCy = sy + sh / 2;
      const bluffDiscR = 22;
      bodyCommands.push({
        kind: 'circle',
        cx: discCx,
        cy: discCy,
        r: bluffDiscR,
        fill: isArchitectural ? palette.medallionBase : MEDALLION_DISC_BG,
        stroke: palette.medallionRing,
        strokeWidth: 1.5,
        roleDisc: isArchitectural ? 'marble' : 'vellum',
        section: 'bluffs',
      });

      const factionInk = getThemeFactionColor(palette, role.faction);
      if (role.imageUrl) {
        bodyCommands.push({
          kind: 'image',
          uri: role.imageUrl,
          x: discCx - 17,
          y: discCy - 17,
          width: 34,
          height: 34,
          circular: true,
          fallbackText: roleName.slice(0, 1),
          fallbackColor: factionInk,
          fallbackBg: palette.medallionBase,
          section: 'bluffs',
        });
      } else {
        bodyCommands.push({
          kind: 'text',
          text: roleName.slice(0, 1),
          x: discCx,
          y: discCy - 10,
          fontSize: 19,
          fontWeight: 'bold',
          fontFamily: 'serif',
          color: factionInk,
          align: 'center',
          section: 'bluffs',
        });
      }

      bodyCommands.push({
        kind: 'text',
        text: truncateToWidth(roleName, slotW - 64, 21),
        x: sx + 60,
        y: sy + 19,
        fontSize: 21,
        fontWeight: 'semibold',
        fontFamily: 'sans',
        color: factionInk,
        align: 'left',
        maxWidth: slotW - 64,
        section: 'bluffs',
      });
    }

    cursorY += bluffBoxH + 34;
  }

  /* ------------------------------------------------------------------------ */
  /* Section 4: Full Seat Roster Grid                                         */
  /* ------------------------------------------------------------------------ */
  cursorY = pushSectionHeading(
    bodyCommands,
    contentX,
    cursorY,
    contentW,
    '全员座位表',
    maskPlayerNames ? `共 ${sortedPlayers.length} 席 · 匿名` : `共 ${sortedPlayers.length} 席`,
    palette,
    'seats',
    theme,
  );

  const cols = sortedPlayers.length <= 4 ? 2 : 3;
  const seatGap = 16;
  const seatCardW = Math.floor((contentW - seatGap * (cols - 1)) / cols);
  const seatCardH = 114;

  for (let idx = 0; idx < sortedPlayers.length; idx += 1) {
    const player = sortedPlayers[idx]!;
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const sx = contentX + col * (seatCardW + seatGap);
    const sy = cursorY + row * (seatCardH + seatGap);
    const seatNum = player.seatIndex + 1;

    const resolved = resolveSeatRoles(player, localizedRoles, 'zh-CN');
    const mainRole = resolved.mainRole;
    const overrideRole = resolved.overrideRole;
    const status = liveStatuses.byPlayerId.get(player.id);
    const isDead = Boolean(status?.dead);
    const anomalyLabels = formatPlayerStatusLabels(status, 'zh-CN');

    // Card background
    bodyCommands.push({
      kind: 'roundRect',
      x: sx,
      y: sy,
      width: seatCardW,
      height: seatCardH,
      radius: isArchitectural ? 2 : 12,
      fill: palette.surface,
      stroke: isArchitectural
        ? isDead
          ? palette.border
          : palette.borderStrong
        : isDead
          ? palette.hairline
          : palette.border,
      strokeWidth: isArchitectural && !isDead ? 1.4 : 1,
      section: 'seats',
    });

    // Left medallion: carved cold-white marble disc OR warm ivory classic disc
    const discCx = sx + 44;
    const discCy = sy + seatCardH / 2;
    const discR = 29;
    if (isArchitectural) {
      bodyCommands.push({
        kind: 'circle',
        cx: discCx,
        cy: discCy,
        r: discR,
        fill: palette.medallionBase,
        stroke: '#0B0C10',
        strokeWidth: 1.5,
        roleDisc: 'marble',
        seatIndex: player.seatIndex,
        section: 'seats',
      });
    } else {
      bodyCommands.push({
        kind: 'circle',
        cx: discCx,
        cy: discCy,
        r: discR + 3,
        stroke: palette.medallionRing,
        strokeWidth: 1.2,
        section: 'seats',
      });
      bodyCommands.push({
        kind: 'circle',
        cx: discCx,
        cy: discCy,
        r: discR,
        fill: MEDALLION_DISC_BG,
        stroke: 'rgba(36, 27, 21, 0.22)',
        strokeWidth: 1,
        roleDisc: 'vellum',
        seatIndex: player.seatIndex,
        section: 'seats',
      });
    }

    const mainRoleName = mainRole ? localizeRoleName(mainRole, 'zh-CN') : '未分配';
    const factionColor = getThemeFactionColor(palette, mainRole?.faction);

    if (mainRole?.imageUrl) {
      bodyCommands.push({
        kind: 'image',
        uri: mainRole.imageUrl,
        x: discCx - 22,
        y: discCy - 22,
        width: 44,
        height: 44,
        circular: true,
        opacity: isDead ? 0.45 : 1,
        fallbackText: mainRoleName.slice(0, 1),
        fallbackColor: factionColor,
        fallbackBg: isArchitectural ? palette.medallionBase : MEDALLION_DISC_BG,
        section: 'seats',
      });
    } else {
      bodyCommands.push({
        kind: 'text',
        text: mainRoleName.slice(0, 2),
        x: discCx,
        y: discCy - 10,
        fontSize: 19,
        fontWeight: 'bold',
        fontFamily: 'serif',
        color: factionColor,
        align: 'center',
        section: 'seats',
      });
    }

    // Engraved death shroud diagonal slash across medallion (translucent so monogram stays legible)
    if (isDead) {
      bodyCommands.push({
        kind: 'line',
        x1: discCx - 17,
        y1: discCy + 17,
        x2: discCx + 17,
        y2: discCy - 17,
        stroke: isArchitectural
          ? 'rgba(200, 29, 43, 0.72)'
          : 'rgba(142, 59, 54, 0.38)',
        strokeWidth: 2,
        section: 'seats',
      });
    }

    // Seat number seal (top-left of medallion)
    if (isArchitectural) {
      bodyCommands.push({
        kind: 'roundRect',
        x: discCx - 35,
        y: discCy - 35,
        width: 24,
        height: 24,
        radius: 2,
        fill: palette.seatBadgeBg,
        stroke: palette.borderStrong,
        strokeWidth: 1,
        section: 'seats',
      });
    } else {
      bodyCommands.push({
        kind: 'circle',
        cx: discCx - 23,
        cy: discCy - 23,
        r: 12,
        fill: palette.seatBadgeBg,
        stroke: palette.borderStrong,
        strokeWidth: 1,
        section: 'seats',
      });
    }
    bodyCommands.push({
      kind: 'text',
      text: String(seatNum),
      x: discCx - 23,
      y: discCy - 30,
      fontSize: 14,
      fontWeight: 'bold',
      fontFamily: 'mono',
      tabularNums: true,
      color: palette.seatBadgeText,
      align: 'center',
      section: 'seats',
    });

    // Right column text
    const textX = sx + 88;
    const textMaxW = seatCardW - 100;
    const displayName = maskSeatDisplayName(
      player.seatIndex,
      player.name,
      maskPlayerNames,
    );

    bodyCommands.push({
      kind: 'text',
      text: truncateToWidth(displayName, textMaxW, 21),
      x: textX,
      y: sy + 16,
      fontSize: 21,
      fontWeight: 'bold',
      fontFamily: 'sans',
      color: isDead ? palette.inkSecondary : palette.ink,
      align: 'left',
      maxWidth: textMaxW,
      section: 'seats',
    });

    // Role name + optional cognitive override annotation (e.g. `共情者 · 酒鬼`)
    const overrideName =
      overrideRole && overrideRole.id !== mainRole?.id
        ? localizeRoleName(overrideRole, 'zh-CN')
        : '';
    const roleRuns: RichTextRun[] = [
      {
        text: overrideName
          ? truncateToWidth(mainRoleName, textMaxW * 0.56, 18)
          : truncateToWidth(mainRoleName, textMaxW, 18),
        color: factionColor,
        fontWeight: 'semibold',
      },
    ];
    if (overrideName) {
      roleRuns.push({
        text: ` · ${truncateToWidth(overrideName, textMaxW * 0.42, 18)}`,
        color: palette.factions.demon,
        fontWeight: 'semibold',
      });
    }
    bodyCommands.push({
      kind: 'richTextLine',
      x: textX,
      y: sy + 46,
      fontSize: 18,
      fontFamily: 'sans',
      runs: roleRuns,
      section: 'seats',
    });

    // Status pills (dead / poisoned / drunk / mad / custom)
    const statusChips: { label: string; bg: string; text: string }[] = [];
    if (isDead) {
      statusChips.push({
        label: '死亡',
        bg: palette.status.deadBg,
        text: palette.status.deadText,
      });
    }
    for (const label of anomalyLabels) {
      if (label === '中毒') {
        statusChips.push({
          label,
          bg: palette.status.poisonedBg,
          text: palette.status.poisonedText,
        });
      } else if (label === '醉酒') {
        statusChips.push({
          label,
          bg: palette.status.drunkBg,
          text: palette.status.drunkText,
        });
      } else if (label === '疯狂') {
        statusChips.push({
          label,
          bg: palette.status.madBg,
          text: palette.status.madText,
        });
      } else {
        statusChips.push({
          label,
          bg: palette.status.customBg,
          text: palette.status.customText,
        });
      }
    }

    let chipX = textX;
    const chipY = sy + 76;
    for (const chip of statusChips.slice(0, 3)) {
      const cw = Math.ceil(estimateTextWidth(chip.label, 14) + 16);
      if (chipX + cw > sx + seatCardW - 10) break;
      bodyCommands.push({
        kind: 'roundRect',
        x: chipX,
        y: chipY,
        width: cw,
        height: 24,
        radius: isArchitectural ? 2 : 6,
        fill: chip.bg,
        section: 'seats',
      });
      bodyCommands.push({
        kind: 'text',
        text: chip.label,
        x: chipX + cw / 2,
        y: chipY + 5,
        fontSize: 14,
        fontWeight: 'semibold',
        fontFamily: 'sans',
        color: chip.text,
        align: 'center',
        section: 'seats',
      });
      chipX += cw + 6;
    }
  }

  const totalSeatRows = Math.max(1, Math.ceil(sortedPlayers.length / cols));
  cursorY += totalSeatRows * seatCardH + Math.max(0, totalSeatRows - 1) * seatGap + 36;

  /* ------------------------------------------------------------------------ */
  /* Section 5: Awards Wall (optional, with AWARD_ICON_PATHS vector icons)    */
  /* ------------------------------------------------------------------------ */
  const groupedAwards = showAwards
    ? groupMatchAwards(match, DEFAULT_CUSTOM_AWARDS, 'zh-CN')
    : [];
  const hasAwards = groupedAwards.length > 0;

  if (hasAwards) {
    cursorY = pushSectionHeading(
      bodyCommands,
      contentX,
      cursorY,
      contentW,
      '本局荣誉墙',
      `共 ${groupedAwards.length} 项荣誉`,
      palette,
      'awards',
      theme,
    );

    const awardCols = groupedAwards.length === 1 ? 1 : 2;
    const awardGap = 16;
    const awardCardW = Math.floor(
      (contentW - awardGap * (awardCols - 1)) / awardCols,
    );

    for (let rowStart = 0; rowStart < groupedAwards.length; rowStart += awardCols) {
      const rowItems = groupedAwards.slice(rowStart, rowStart + awardCols);

      // Pre-compute wrapped recipient lines to equalize card heights in each row
      const prepared = rowItems.map((group) => {
        const toneStyle = palette.awardTones[group.tone] ?? palette.awardTones.brass;
        const textMaxW = awardCardW - 92;
        const descLines = group.description
          ? wrapPlainText(group.description, textMaxW, 16)
          : [];
        const recipientLines: RichTextRun[][] = [];
        for (const rec of group.recipients) {
          const recName = maskPlayerNames
            ? `${rec.seatNumber}号`
            : `${rec.seatNumber}号 ${rec.playerName}`;
          const rolePart = rec.role
            ? `（${localizeRoleName(rec.role, 'zh-CN')}）`
            : '';
          const runs: RichTextRun[] = [
            { text: recName, color: palette.ink, fontWeight: 'semibold' },
          ];
          if (rolePart) {
            runs.push({
              text: rolePart,
              color: getThemeFactionColor(palette, rec.role?.faction),
              fontWeight: 'semibold',
            });
          }
          if (rec.note) {
            runs.push({
              text: ` — ${rec.note}`,
              color: palette.inkSecondary,
            });
          }
          recipientLines.push(...wrapRichTextRuns(runs, textMaxW, 18));
        }

        const heightNeeded =
          22 +
          30 +
          (descLines.length > 0 ? descLines.length * 22 + 6 : 0) +
          recipientLines.length * 26 +
          18;
        return {
          group,
          toneStyle,
          descLines,
          recipientLines,
          heightNeeded: Math.max(106, heightNeeded),
        };
      });

      const rowHeight = Math.max(...prepared.map((p) => p.heightNeeded));

      for (let ci = 0; ci < prepared.length; ci += 1) {
        const item = prepared[ci]!;
        const ax = contentX + ci * (awardCardW + awardGap);
        const ay = cursorY;

        bodyCommands.push({
          kind: 'roundRect',
          x: ax,
          y: ay,
          width: awardCardW,
          height: rowHeight,
          radius: isArchitectural ? 2 : 12,
          fill: item.toneStyle.bg,
          stroke: item.toneStyle.border,
          strokeWidth: 1.4,
          section: 'awards',
        });

        // Vector award icon badge (uses AWARD_ICON_PATHS 0 0 16 16)
        const iconBoxX = ax + 18;
        const iconBoxY = ay + 20;
        const iconBoxSize = 48;
        bodyCommands.push({
          kind: 'roundRect',
          x: iconBoxX,
          y: iconBoxY,
          width: iconBoxSize,
          height: iconBoxSize,
          radius: isArchitectural ? 2 : 12,
          fill: item.toneStyle.iconBg,
          stroke: item.toneStyle.border,
          strokeWidth: 1.2,
          section: 'awards',
        });

        const iconPaths =
          AWARD_ICON_PATHS[item.group.icon as AwardIconId] ??
          AWARD_ICON_PATHS.medal;
        bodyCommands.push({
          kind: 'svgPath',
          paths: iconPaths,
          x: iconBoxX + 10,
          y: iconBoxY + 10,
          size: 28,
          viewBoxSize: 16,
          stroke: item.toneStyle.ink,
          strokeWidth: 1.5,
          section: 'awards',
        });

        const textX = ax + 80;
        let ty = ay + 18;
        bodyCommands.push({
          kind: 'text',
          text: item.group.name,
          x: textX,
          y: ty,
          fontSize: 22,
          fontWeight: 'bold',
          fontFamily: 'serif',
          color: item.toneStyle.ink,
          align: 'left',
          section: 'awards',
        });
        ty += 30;

        for (const dLine of item.descLines) {
          bodyCommands.push({
            kind: 'text',
            text: dLine,
            x: textX,
            y: ty,
            fontSize: 16,
            fontWeight: 'normal',
            fontFamily: 'sans',
            color: palette.inkMuted,
            align: 'left',
            section: 'awards',
          });
          ty += 22;
        }
        if (item.descLines.length > 0) ty += 4;

        for (const rLine of item.recipientLines) {
          bodyCommands.push({
            kind: 'richTextLine',
            x: textX,
            y: ty,
            fontSize: 18,
            fontFamily: 'sans',
            runs: rLine,
            section: 'awards',
          });
          ty += 26;
        }
      }

      cursorY += rowHeight + awardGap;
    }

    cursorY += 20;
  }

  /* ------------------------------------------------------------------------ */
  /* Section 6: Phased Event Timeline                                         */
  /* ------------------------------------------------------------------------ */
  cursorY = pushSectionHeading(
    bodyCommands,
    contentX,
    cursorY,
    contentW,
    '分阶段复盘时间线',
    `共 ${match.phases.length} 阶段 · ${match.events.length} 条记录`,
    palette,
    'timeline',
    theme,
  );

  // Group events by phaseId preserving order, plus orphan fallback if any
  const eventsByPhase = new Map<string, GameEvent[]>();
  const knownPhaseIds = new Set(match.phases.map((p) => p.id));
  const orphanEvents: GameEvent[] = [];

  for (const ev of match.events) {
    if (knownPhaseIds.has(ev.phaseId)) {
      const list = eventsByPhase.get(ev.phaseId) ?? [];
      list.push(ev);
      eventsByPhase.set(ev.phaseId, list);
    } else {
      orphanEvents.push(ev);
    }
  }

  const orderedPhaseGroups: { phase: Phase; events: GameEvent[] }[] =
    match.phases.map((phase) => ({
      phase,
      events: eventsByPhase.get(phase.id) ?? [],
    }));
  if (orphanEvents.length > 0) {
    orderedPhaseGroups.push({
      phase: { id: '__other__', kind: 'end', index: 0, label: '其他记录' },
      events: orphanEvents,
    });
  }

  const footerReservedH = 148;
  const maxContentBottomY = MOBILE_LONG_IMAGE_MAX_HEIGHT - footerReservedH;
  const renderedPhaseIds: string[] = [];
  const renderedEventIds: string[] = [];
  let truncated = false;
  let globalEventCounter = 0;

  const eventFontSize = 22;
  const eventLineH = 34;
  const eventTextX = contentX + 76;
  const eventTextMaxW = contentW - 102;

  for (const group of orderedPhaseGroups) {
    const phaseBannerH = 48;
    if (cursorY + phaseBannerH + 56 > maxContentBottomY) {
      truncated = true;
      break;
    }

    const phaseLabel =
      group.phase.label?.trim() ||
      formatPhaseLabel(group.phase.kind, group.phase.index, 'zh-CN');
    const phaseAccent =
      group.phase.kind === 'night'
        ? palette.accent
        : group.phase.kind === 'day'
          ? palette.gold
          : palette.factions.townsfolk;

    // Phase banner
    bodyCommands.push({
      kind: 'roundRect',
      x: contentX,
      y: cursorY,
      width: contentW,
      height: phaseBannerH,
      radius: isArchitectural ? 2 : 10,
      fill: palette.surfaceAlt,
      stroke: isArchitectural ? palette.borderStrong : palette.border,
      strokeWidth: isArchitectural ? 1.4 : 1.2,
      section: 'timeline',
    });
    bodyCommands.push({
      kind: 'roundRect',
      x: contentX + 12,
      y: cursorY + 10,
      width: 6,
      height: phaseBannerH - 20,
      radius: isArchitectural ? 0 : 3,
      fill: phaseAccent,
      section: 'timeline',
    });
    bodyCommands.push({
      kind: 'text',
      text: phaseLabel,
      x: contentX + 32,
      y: cursorY + 12,
      fontSize: 22,
      fontWeight: 'bold',
      fontFamily: 'serif',
      color: palette.ink,
      align: 'left',
      section: 'timeline',
    });
    bodyCommands.push({
      kind: 'text',
      text: `${group.events.length} 条记录`,
      x: contentX + contentW - 20,
      y: cursorY + 15,
      fontSize: 17,
      fontWeight: 'normal',
      fontFamily: 'sans',
      tabularNums: true,
      color: palette.inkMuted,
      align: 'right',
      section: 'timeline',
    });

    renderedPhaseIds.push(group.phase.id);
    cursorY += phaseBannerH + 12;

    if (group.events.length === 0) {
      bodyCommands.push({
        kind: 'text',
        text: '本阶段暂无记录。',
        x: contentX + 32,
        y: cursorY + 6,
        fontSize: 19,
        fontWeight: 'normal',
        fontFamily: 'sans',
        color: palette.inkMuted,
        align: 'left',
        section: 'timeline',
      });
      cursorY += 42;
      continue;
    }

    for (let ei = 0; ei < group.events.length; ei += 1) {
      const ev = group.events[ei]!;
      const playersForEv =
        timeline.playersBeforeEvent.get(ev.id) ?? timeline.latestPlayers;
      const runs = buildEventRichRuns(
        ev,
        playersForEv,
        localizedRoles,
        palette,
        maskPlayerNames,
      );
      const wrappedLines = wrapRichTextRuns(runs, eventTextMaxW, eventFontSize);
      const safeLines =
        wrappedLines.length > 0
          ? wrappedLines
          : [[{ text: '（空记录）', color: palette.inkMuted }]];

      const validImages = Array.isArray(ev.images)
        ? ev.images
            .filter(
              (img) =>
                Boolean(img) &&
                typeof img.dataUrl === 'string' &&
                img.dataUrl.trim().length > 0,
            )
            .slice(0, 3)
        : [];
      const hasImageCaption = validImages.some(
        (img) => typeof img.caption === 'string' && img.caption.trim().length > 0,
      );
      const thumbGap = 12;
      const thumbTopGap = 10;
      const thumbCount = validImages.length;
      const thumbW =
        thumbCount > 0
          ? Math.min(
              240,
              Math.floor(
                (eventTextMaxW - thumbGap * Math.max(0, thumbCount - 1)) /
                  thumbCount,
              ),
            )
          : 0;
      const thumbH = thumbCount === 1 ? 156 : thumbCount > 1 ? 144 : 0;
      const imageStripH =
        thumbCount > 0 ? thumbTopGap + thumbH + (hasImageCaption ? 24 : 0) : 0;

      const rowPadY = 14;
      const rowH = Math.max(
        54,
        safeLines.length * eventLineH + imageStripH + rowPadY * 2,
      );

      if (cursorY + rowH > maxContentBottomY) {
        truncated = true;
        break;
      }

      globalEventCounter += 1;
      const stepCode = `#${String(globalEventCounter).padStart(2, '0')}`;

      // Subtle card background for each event
      bodyCommands.push({
        kind: 'roundRect',
        x: contentX,
        y: cursorY,
        width: contentW,
        height: rowH,
        radius: isArchitectural ? 2 : 10,
        fill: palette.surface,
        stroke: isArchitectural ? palette.border : palette.hairline,
        strokeWidth: 1,
        section: 'timeline',
      });

      // Step number badge
      bodyCommands.push({
        kind: 'text',
        text: stepCode,
        x: contentX + 20,
        y: cursorY + rowPadY + 3,
        fontSize: 17,
        fontWeight: 'bold',
        fontFamily: 'mono',
        tabularNums: true,
        color: palette.gold,
        align: 'left',
        section: 'timeline',
      });

      // Vertical separator hairline
      bodyCommands.push({
        kind: 'line',
        x1: contentX + 64,
        y1: cursorY + 14,
        x2: contentX + 64,
        y2: cursorY + rowH - 14,
        stroke: palette.hairline,
        strokeWidth: 1,
        section: 'timeline',
      });

      for (let li = 0; li < safeLines.length; li += 1) {
        bodyCommands.push({
          kind: 'richTextLine',
          x: eventTextX,
          y: cursorY + rowPadY + li * eventLineH,
          fontSize: eventFontSize,
          fontFamily: 'sans',
          runs: safeLines[li]!,
          phaseId: group.phase.id,
          eventId: ev.id,
          section: 'timeline',
        });
      }

      if (thumbCount > 0) {
        const thumbStartY =
          cursorY + rowPadY + safeLines.length * eventLineH + thumbTopGap;
        for (let ti = 0; ti < validImages.length; ti += 1) {
          const att = validImages[ti]!;
          const tx = eventTextX + ti * (thumbW + thumbGap);
          bodyCommands.push({
            kind: 'roundRect',
            x: tx,
            y: thumbStartY,
            width: thumbW,
            height: thumbH,
            radius: isArchitectural ? 2 : 8,
            fill: palette.surfaceAlt,
            stroke: palette.border,
            strokeWidth: 1,
            section: 'timeline',
          });
          bodyCommands.push({
            kind: 'image',
            uri: att.dataUrl.trim(),
            x: tx + 2,
            y: thumbStartY + 2,
            width: Math.max(16, thumbW - 4),
            height: Math.max(16, thumbH - 4),
            circular: false,
            fallbackText: '附图',
            fallbackColor: palette.inkMuted,
            fallbackBg: palette.surfaceAlt,
            section: 'timeline',
          });
          const caption = (att.caption ?? '').trim();
          if (caption) {
            bodyCommands.push({
              kind: 'text',
              text: truncateToWidth(caption, thumbW, 14),
              x: tx,
              y: thumbStartY + thumbH + 5,
              fontSize: 14,
              fontWeight: 'normal',
              fontFamily: 'sans',
              color: palette.inkMuted,
              align: 'left',
              maxWidth: thumbW,
              section: 'timeline',
            });
          }
        }
      }

      renderedEventIds.push(ev.id);
      cursorY += rowH + 10;
    }

    if (truncated) break;
    cursorY += 16;
  }

  if (truncated) {
    const noticeY = Math.min(cursorY + 6, maxContentBottomY - 40);
    bodyCommands.push({
      kind: 'roundRect',
      x: contentX,
      y: noticeY,
      width: contentW,
      height: 44,
      radius: isArchitectural ? 2 : 8,
      fill: palette.accentSoft,
      stroke: palette.accent,
      strokeWidth: 1,
      section: 'timeline',
    });
    bodyCommands.push({
      kind: 'text',
      text: '已达长图安全高度上限（16000px），后续记录已自动省略。',
      x: width / 2,
      y: noticeY + 12,
      fontSize: 18,
      fontWeight: 'semibold',
      fontFamily: 'sans',
      color: palette.accent,
      align: 'center',
      section: 'timeline',
    });
    cursorY = noticeY + 56;
  }

  /* ------------------------------------------------------------------------ */
  /* Section 7: Footer Brand Signature                                        */
  /* ------------------------------------------------------------------------ */
  const rawFinalHeight = Math.ceil(cursorY + footerReservedH);
  const finalHeight = Math.max(
    MOBILE_LONG_IMAGE_MIN_HEIGHT,
    Math.min(MOBILE_LONG_IMAGE_MAX_HEIGHT, rawFinalHeight),
  );
  const footerTopY = finalHeight - footerReservedH + 22;

  bodyCommands.push({
    kind: 'line',
    x1: contentX + 20,
    y1: footerTopY,
    x2: contentX + contentW - 20,
    y2: footerTopY,
    stroke: isArchitectural ? palette.borderStrong : palette.hairline,
    strokeWidth: isArchitectural ? 1.2 : 1,
    section: 'footer',
  });
  bodyCommands.push({
    kind: 'line',
    x1: width / 2 - 24,
    y1: footerTopY,
    x2: width / 2 + 24,
    y2: footerTopY,
    stroke: isArchitectural ? palette.accent : palette.gold,
    strokeWidth: isArchitectural ? 2 : 1.5,
    section: 'footer',
  });

  const themeTag = isArchitectural ? '建筑结构白版' : '暖羊皮纸版';
  if (watermarkMode !== 'none') {
    const brandTitle =
      watermarkMode === 'custom' && watermarkText
        ? watermarkText
        : '《说书人手札》';
    bodyCommands.push({
      kind: 'text',
      text: brandTitle,
      x: width / 2,
      y: footerTopY + 22,
      fontSize: 26,
      fontWeight: 'bold',
      fontFamily: 'serif',
      color: palette.goldBright,
      align: 'center',
      section: 'footer',
    });

    bodyCommands.push({
      kind: 'text',
      text: `血染钟楼复盘长图 · ${themeTag} · ${dateLabel}`,
      x: width / 2,
      y: footerTopY + 58,
      fontSize: 16,
      fontWeight: 'normal',
      fontFamily: 'sans',
      tabularNums: true,
      color: palette.inkMuted,
      align: 'center',
      section: 'footer',
    });
  }

  const frameCommands = buildFrameCommands(width, finalHeight, theme, palette);
  const commands = [...frameCommands, ...bodyCommands];

  return {
    width,
    height: finalHeight,
    theme,
    truncated,
    commands,
    meta: {
      title: matchTitle,
      scriptName,
      playerCount: sortedPlayers.length,
      phaseCount: match.phases.length,
      eventCount: match.events.length,
      renderedPhaseIds,
      renderedEventIds,
      hasBluffs,
      hasAwards,
      maskedNames: maskPlayerNames,
    },
  };
}
