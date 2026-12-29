import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CUSTOM_AWARDS,
  toggleMatchPlayerAward,
  type Match,
} from '../core/sharedEngine';
import { PREVIEW_ACTIVE_MATCH } from '../data/previewFixtures';
import {
  FORBIDDEN_LINE_START_CHARS,
  MEDALLION_DISC_BG,
  MOBILE_LONG_IMAGE_MAX_HEIGHT,
  MOBILE_LONG_IMAGE_MIN_HEIGHT,
  MOBILE_LONG_IMAGE_WIDTH,
  buildMobileLongImagePlan,
  wrapRichTextRuns,
  type LongImageDrawCommand,
} from './mobileLongImageLayout';

function assertAllCoordinatesValid(commands: readonly LongImageDrawCommand[], height: number) {
  for (const cmd of commands) {
    switch (cmd.kind) {
      case 'rect':
      case 'roundRect':
      case 'image':
        expect(Number.isFinite(cmd.x), `${cmd.kind}.x`).toBe(true);
        expect(Number.isFinite(cmd.y), `${cmd.kind}.y`).toBe(true);
        expect(Number.isFinite(cmd.width), `${cmd.kind}.width`).toBe(true);
        expect(Number.isFinite(cmd.height), `${cmd.kind}.height`).toBe(true);
        expect(cmd.x).toBeGreaterThanOrEqual(0);
        expect(cmd.y).toBeGreaterThanOrEqual(0);
        expect(cmd.width).toBeGreaterThanOrEqual(0);
        expect(cmd.height).toBeGreaterThanOrEqual(0);
        expect(cmd.y + cmd.height).toBeLessThanOrEqual(height + 1);
        break;
      case 'line':
        expect(Number.isFinite(cmd.x1)).toBe(true);
        expect(Number.isFinite(cmd.y1)).toBe(true);
        expect(Number.isFinite(cmd.x2)).toBe(true);
        expect(Number.isFinite(cmd.y2)).toBe(true);
        expect(cmd.x1).toBeGreaterThanOrEqual(0);
        expect(cmd.y1).toBeGreaterThanOrEqual(0);
        expect(cmd.x2).toBeGreaterThanOrEqual(0);
        expect(cmd.y2).toBeGreaterThanOrEqual(0);
        break;
      case 'circle':
      case 'diamond':
        expect(Number.isFinite(cmd.cx)).toBe(true);
        expect(Number.isFinite(cmd.cy)).toBe(true);
        expect(Number.isFinite(cmd.r)).toBe(true);
        expect(cmd.cx).toBeGreaterThanOrEqual(0);
        expect(cmd.cy).toBeGreaterThanOrEqual(0);
        expect(cmd.r).toBeGreaterThan(0);
        break;
      case 'svgPath':
        expect(Number.isFinite(cmd.x)).toBe(true);
        expect(Number.isFinite(cmd.y)).toBe(true);
        expect(Number.isFinite(cmd.size)).toBe(true);
        expect(cmd.x).toBeGreaterThanOrEqual(0);
        expect(cmd.y).toBeGreaterThanOrEqual(0);
        expect(cmd.paths.length).toBeGreaterThan(0);
        break;
      case 'text':
      case 'richTextLine':
        expect(Number.isFinite(cmd.x)).toBe(true);
        expect(Number.isFinite(cmd.y)).toBe(true);
        expect(cmd.x).toBeGreaterThanOrEqual(0);
        expect(cmd.y).toBeGreaterThanOrEqual(0);
        break;
    }
  }
}

function assertNoCssVarColors(commands: readonly LongImageDrawCommand[]) {
  const check = (val?: string) => {
    if (!val) return;
    expect(val.includes('var('), `unexpected CSS var color: ${val}`).toBe(false);
  };
  for (const cmd of commands) {
    if ('fill' in cmd) check(cmd.fill);
    if ('stroke' in cmd) check(cmd.stroke);
    if ('color' in cmd) check(cmd.color);
    if (cmd.kind === 'image') {
      check(cmd.fallbackColor);
      check(cmd.fallbackBg);
    }
    if (cmd.kind === 'richTextLine') {
      for (const run of cmd.runs) check(run.color);
    }
  }
}

const LEGACY_GILT_TOKENS = [
  ['#', 'D6B16B'].join(''),
  ['#', 'EED39A'].join(''),
  ['#', '0B090C'].join(''),
  ['#', '140F15'].join(''),
] as const;

function assertNoLegacyGiltColors(commands: readonly LongImageDrawCommand[]) {
  const check = (val?: string) => {
    if (!val) return;
    const upper = val.toUpperCase();
    for (const token of LEGACY_GILT_TOKENS) {
      expect(upper.includes(token), `unexpected legacy gilt color ${token} in ${val}`).toBe(false);
    }
  };
  for (const cmd of commands) {
    if ('fill' in cmd) check(cmd.fill);
    if ('stroke' in cmd) check(cmd.stroke);
    if ('color' in cmd) check(cmd.color);
    if (cmd.kind === 'image') {
      check(cmd.fallbackColor);
      check(cmd.fallbackBg);
    }
    if (cmd.kind === 'richTextLine') {
      for (const run of cmd.runs) check(run.color);
    }
  }
}

function buildMatchWithAwards(): Match {
  let m = toggleMatchPlayerAward(PREVIEW_ACTIVE_MATCH, {
    award: DEFAULT_CUSTOM_AWARDS[0]!,
    playerId: 'seat-2',
    note: '连续两夜锁准邪恶阵营',
  });
  m = toggleMatchPlayerAward(m, {
    award: DEFAULT_CUSTOM_AWARDS[1]!,
    playerId: 'seat-7',
    note: '死后遗言精准验出投毒者',
  });
  return m;
}

describe('mobileLongImageLayout vector plan engine', () => {
  it('generates valid bounded plans for both gothic-tarot and classic-vellum themes', () => {
    const awardedMatch = buildMatchWithAwards();

    for (const theme of ['gothic-tarot', 'classic-vellum'] as const) {
      const plan = buildMobileLongImagePlan(awardedMatch, {
        theme,
        showBluffs: true,
        showAwards: true,
        maskPlayerNames: false,
      });

      expect(plan.width).toBe(MOBILE_LONG_IMAGE_WIDTH);
      expect(plan.height).toBeGreaterThanOrEqual(MOBILE_LONG_IMAGE_MIN_HEIGHT);
      expect(plan.height).toBeLessThanOrEqual(MOBILE_LONG_IMAGE_MAX_HEIGHT);
      expect(plan.truncated).toBe(false);

      // Every phase and event must be scheduled
      expect(plan.meta.renderedPhaseIds).toEqual(
        awardedMatch.phases.map((p) => p.id),
      );
      expect(plan.meta.renderedEventIds).toEqual(
        awardedMatch.events.map((e) => e.id),
      );
      expect(
        plan.commands.some((cmd) => cmd.kind === 'text' && cmd.text === '第 1 夜'),
      ).toBe(true);
      expect(plan.meta.hasBluffs).toBe(true);
      expect(plan.meta.hasAwards).toBe(true);

      // No NaN / negative coordinates, no CSS var() colors, zero legacy gilt colors
      assertAllCoordinatesValid(plan.commands, plan.height);
      assertNoCssVarColors(plan.commands);
      assertNoLegacyGiltColors(plan.commands);

      // Background matches requested theme
      const bgCmd = plan.commands[0];
      expect(bgCmd?.kind).toBe('rect');
      if (bgCmd?.kind === 'rect') {
        expect(bgCmd.fill).toBe(theme === 'gothic-tarot' ? '#F6F6F3' : '#FAF7F0');
      }

      // Frame uses minimalist 1px L-shaped dial corner ticks (zero corner diamonds)
      const frameDiamonds = plan.commands.filter(
        (cmd) => cmd.kind === 'diamond' && cmd.section === 'frame',
      );
      expect(frameDiamonds.length).toBe(0);
      const frameCornerLines = plan.commands.filter(
        (cmd) => cmd.kind === 'line' && cmd.section === 'frame' && cmd.strokeWidth === 1,
      );
      expect(frameCornerLines.length).toBe(8);

      // Brand signature and theme edition footer present
      const hasBrand = plan.commands.some(
        (cmd) => cmd.kind === 'text' && cmd.text.includes('《说书人手札》'),
      );
      expect(hasBrand).toBe(true);
      const expectedEditionFooter =
        theme === 'gothic-tarot'
          ? '血染钟楼复盘长图 · 建筑结构白版'
          : '血染钟楼复盘长图 · 经典亮色版';
      const hasEditionFooter = plan.commands.some(
        (cmd) => cmd.kind === 'text' && cmd.text.includes(expectedEditionFooter),
      );
      expect(hasEditionFooter).toBe(true);

      if (theme === 'gothic-tarot') {
        // Architectural theme tightens all roundRect radii to <= 2px
        const roundRects = plan.commands.filter((cmd) => cmd.kind === 'roundRect');
        expect(roundRects.length).toBeGreaterThan(0);
        for (const rr of roundRects) {
          if (rr.kind === 'roundRect') {
            expect(rr.radius).toBeLessThanOrEqual(2);
          }
        }
        // Header carries Klein Blue datum bar and charcoal entablature double lines
        const hasKleinDatumBar = plan.commands.some(
          (cmd) =>
            cmd.kind === 'rect' &&
            cmd.section === 'header' &&
            cmd.fill === '#1434EA',
        );
        expect(hasKleinDatumBar).toBe(true);
        const headerCharcoalLines = plan.commands.filter(
          (cmd) =>
            cmd.kind === 'line' &&
            cmd.section === 'header' &&
            cmd.stroke === '#0B0C10',
        );
        expect(headerCharcoalLines.length).toBeGreaterThanOrEqual(4);
      }

      // Awards wall uses vector svgPath commands
      const awardPaths = plan.commands.filter(
        (cmd) => cmd.kind === 'svgPath' && cmd.section === 'awards',
      );
      expect(awardPaths.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('uses carved marble roleDisc="marble" discs on gothic-tarot while preserving warm ivory roleDisc="vellum" discs on classic-vellum', () => {
    const archPlan = buildMobileLongImagePlan(PREVIEW_ACTIVE_MATCH, {
      theme: 'gothic-tarot',
      showBluffs: true,
      showAwards: false,
      maskPlayerNames: false,
    });

    // Zero warm vellum discs in architectural white theme
    const archVellumDiscs = archPlan.commands.filter(
      (cmd) =>
        cmd.kind === 'circle' &&
        (cmd.roleDisc === 'vellum' || cmd.roleDisc === true),
    );
    expect(archVellumDiscs.length).toBe(0);

    const archMarbleDiscs = archPlan.commands.filter(
      (cmd) => cmd.kind === 'circle' && cmd.roleDisc === 'marble',
    );
    expect(archMarbleDiscs.length).toBeGreaterThanOrEqual(
      PREVIEW_ACTIVE_MATCH.players.length,
    );
    for (const disc of archMarbleDiscs) {
      if (disc.kind === 'circle') {
        expect(disc.fill).toBe('#FFFFFF');
        expect(disc.stroke).toBe('#0B0C10');
      }
    }

    // Classic-vellum strictly retains untinted warm ivory #EDE3CE circular role discs
    const classicPlan = buildMobileLongImagePlan(PREVIEW_ACTIVE_MATCH, {
      theme: 'classic-vellum',
      showBluffs: true,
      showAwards: false,
      maskPlayerNames: false,
    });
    const classicMarbleDiscs = classicPlan.commands.filter(
      (cmd) => cmd.kind === 'circle' && cmd.roleDisc === 'marble',
    );
    expect(classicMarbleDiscs.length).toBe(0);

    const classicRoleDiscs = classicPlan.commands.filter(
      (cmd) => cmd.kind === 'circle' && cmd.roleDisc === 'vellum',
    );
    expect(classicRoleDiscs.length).toBeGreaterThanOrEqual(
      PREVIEW_ACTIVE_MATCH.players.length,
    );
    for (const disc of classicRoleDiscs) {
      if (disc.kind === 'circle') {
        expect(disc.fill).toBe(MEDALLION_DISC_BG);
        expect(disc.fill).toBe('#EDE3CE');
      }
    }
  });

  it('enforces Chinese line-start punctuation prohibition across wrapped text and timeline events', () => {
    // Direct unit check with boundary-stressing widths
    const sampleRuns = [
      { text: '沈雾(占卜师)', color: '#72A4D4', fontWeight: 'semibold' as const },
      { text: '查验了', color: '#EEF2F7' },
      { text: '温栀(陌客)', color: '#5CAFA8', fontWeight: 'semibold' as const },
      { text: '与', color: '#EEF2F7' },
      { text: '裴烬(小恶魔)', color: '#DA4C5A', fontWeight: 'semibold' as const },
      { text: '，得知了「是」；随后众人激烈讨论（最终票型过半）。', color: '#EEF2F7' },
    ];

    for (let maxW = 140; maxW <= 420; maxW += 11) {
      const lines = wrapRichTextRuns(sampleRuns, maxW, 22);
      expect(lines.length).toBeGreaterThan(0);
      for (let i = 1; i < lines.length; i += 1) {
        const lineText = lines[i]!.map((r) => r.text).join('');
        const firstChar = lineText[0] ?? '';
        expect(
          FORBIDDEN_LINE_START_CHARS.has(firstChar),
          `Line "${lineText}" at maxW=${maxW} started with forbidden punctuation "${firstChar}"`,
        ).toBe(false);
      }
    }

    // Full plan check over PREVIEW_ACTIVE_MATCH
    const plan = buildMobileLongImagePlan(PREVIEW_ACTIVE_MATCH, {
      theme: 'gothic-tarot',
    });
    const timelineLines = plan.commands.filter(
      (cmd) => cmd.kind === 'richTextLine' && cmd.section === 'timeline',
    );
    expect(timelineLines.length).toBeGreaterThan(0);
    for (const cmd of timelineLines) {
      if (cmd.kind === 'richTextLine') {
        const text = cmd.runs.map((r) => r.text).join('');
        const firstChar = text[0] ?? '';
        expect(
          FORBIDDEN_LINE_START_CHARS.has(firstChar),
          `Timeline line "${text}" started with forbidden punctuation "${firstChar}"`,
        ).toBe(false);
      }
    }
  });

  it('masks real player names to seat numbers when maskPlayerNames is enabled', () => {
    const awardedMatch = buildMatchWithAwards();
    const plan = buildMobileLongImagePlan(awardedMatch, {
      theme: 'classic-vellum',
      showBluffs: true,
      showAwards: true,
      maskPlayerNames: true,
    });

    expect(plan.meta.maskedNames).toBe(true);

    const allRenderedStrings: string[] = [];
    for (const cmd of plan.commands) {
      if (cmd.kind === 'text') allRenderedStrings.push(cmd.text);
      if (cmd.kind === 'richTextLine') {
        allRenderedStrings.push(cmd.runs.map((r) => r.text).join(''));
      }
    }
    const joined = allRenderedStrings.join('\n');

    // Original player names must not appear anywhere in seats, awards, or timeline
    for (const p of awardedMatch.players) {
      expect(joined.includes(p.name), `Found unmasked name: ${p.name}`).toBe(
        false,
      );
    }
    // Anonymous seat labels must appear
    expect(joined).toContain('1号');
    expect(joined).toContain('12号');
  });

  it('respects showBluffs=false and showAwards=false toggles and caps extreme heights at 16000px', () => {
    const awardedMatch = buildMatchWithAwards();
    const hiddenPlan = buildMobileLongImagePlan(awardedMatch, {
      theme: 'gothic-tarot',
      showBluffs: false,
      showAwards: false,
    });
    expect(hiddenPlan.meta.hasBluffs).toBe(false);
    expect(hiddenPlan.meta.hasAwards).toBe(false);
    expect(hiddenPlan.commands.some((c) => c.section === 'bluffs')).toBe(false);
    expect(hiddenPlan.commands.some((c) => c.section === 'awards')).toBe(false);

    // Stress test: 260 verbose events must cap safely at 16000px
    const bloatedEvents = Array.from({ length: 260 }, (_, idx) => ({
      id: `stress-ev-${idx}`,
      typeId: 'custom',
      phaseId: 'phase-n2',
      at: '2026-03-14T13:00:00.000Z',
      payload: {},
      text: `第 ${idx + 1} 条长复盘记录：@#seat-2 查验了 @#seat-9 与 @#seat-12 ，得知「是」，随后全场进行了深入复盘讨论并记录关键逻辑链条。`,
    }));
    const bloatedMatch: Match = {
      ...PREVIEW_ACTIVE_MATCH,
      events: bloatedEvents,
    };
    const capped = buildMobileLongImagePlan(bloatedMatch, {
      theme: 'gothic-tarot',
    });
    expect(capped.height).toBeLessThanOrEqual(MOBILE_LONG_IMAGE_MAX_HEIGHT);
    expect(capped.truncated).toBe(true);
    assertAllCoordinatesValid(capped.commands, capped.height);
  });
});
