import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import type { Match, RoleDef } from '@/domain';
import {
  parseLogText,
  type LogTextSegment,
  type PlayerAlignment,
  type PlayerWithAlignment,
} from '@/lib/customTextCompose';
import type { EffectivePlayer } from '@/lib/playerTimeline';
import type {
  ReplayFrame,
  ReplayPerspective,
  ReplayTimeline,
  ReplayVideoSegment,
} from '@/lib/replayPlayback';
import { localizeRoleName } from '@/lib/roleLocalization';
import {
  resolveReplayBubbleLayout,
  type ReplayBubbleLayout,
  type ReplayBubblePointerSide,
} from '@/ui/lib/replayBubbleLayout';
import {
  HOROLOGY_EASE_IN,
  HOROLOGY_EASE_OUT,
  HOROLOGY_SPRINGS,
  USE_NATIVE_DRIVER,
  useReducedMotionPref,
} from '../motion/horologyMotion';
import {
  COLORS,
  FONTS,
  RADII,
  SPACING,
  getFactionColor,
} from '../theme/gothicTarot';

const LEADING_GLUE_PUNCT_RE = /^[ \t]*([。，；：！？、））」』,.!?;:]+)/;
const WORD_JOINER = '\u2060';
const KILL_EVENT_TYPES = new Set(['death', 'execution']);
const PROTECT_EVENT_TYPES = new Set(['protect', 'revive']);
const KILL_TEXT_RE = /死亡|被杀|击杀|杀害|处决|killed|died|executed/i;
const PROTECT_TEXT_RE = /保护|守护|复活|安全|protect|reviv|safe/i;

function resolveBubbleTopAccent(frame: ReplayFrame): string {
  const eventType = frame.event?.typeId ?? '';
  const eventText = frame.event?.text ?? '';
  if (
    frame.diff.diedIds.length > 0 ||
    KILL_EVENT_TYPES.has(eventType) ||
    KILL_TEXT_RE.test(eventText)
  ) {
    return COLORS.crimson; // #C81D2B
  }
  if (
    PROTECT_EVENT_TYPES.has(eventType) ||
    PROTECT_TEXT_RE.test(eventText)
  ) {
    return COLORS.outsider; // #0F6A6E
  }
  if (frame.phase?.kind === 'night' || eventType === 'info') {
    return COLORS.klein; // #1434EA
  }
  if (frame.phase?.kind === 'day') {
    return COLORS.outsider; // #0F6A6E
  }
  return COLORS.ink; // #0B0C10
}

type RichRun = {
  key: string;
  text: string;
  color?: string;
  bold?: boolean;
  strikethrough?: boolean;
};

function resolvePlayerRichColor(
  role: RoleDef | undefined,
  overrideRole: RoleDef | undefined,
  alignment: PlayerAlignment | undefined,
  alignmentColor: string | undefined,
): string {
  if (alignment === 'good') return COLORS.good;
  if (alignment === 'evil') return COLORS.evil;
  if (alignment?.startsWith('custom:') && alignmentColor) {
    return alignmentColor;
  }
  const trueRole = overrideRole ?? role;
  return trueRole ? getFactionColor(trueRole.faction) : COLORS.ink;
}

function formatOmniscientPlayerChip(
  seg: Extract<LogTextSegment, { kind: 'player' }>,
): string {
  const seatLabel = `${seg.player.seatIndex + 1}号·${seg.player.name}`;
  const mainName = seg.role ? localizeRoleName(seg.role, 'zh-CN') : undefined;
  const overrideName = seg.overrideRole
    ? localizeRoleName(seg.overrideRole, 'zh-CN')
    : undefined;

  if (mainName && overrideName && seg.role?.id !== seg.overrideRole?.id) {
    return `${seatLabel}(${mainName}/${overrideName})`;
  }
  const singleRole = mainName ?? overrideName;
  if (singleRole) {
    return `${seatLabel}(${singleRole})`;
  }
  return seatLabel;
}

/**
 * Convert `parseLogText` segments into flat inline runs, masking role & disguise
 * details in blind perspective and gluing trailing punctuation onto preceding chips
 * so Chinese punctuation (。 ， ；) never wraps onto an orphan line.
 */
function buildRichLogRuns(params: {
  text: string;
  players: readonly PlayerWithAlignment[];
  roles: readonly RoleDef[];
  perspective: ReplayPerspective;
  deadPlayerIds?: ReadonlySet<string>;
}): RichRun[] {
  const { text, players, roles, perspective, deadPlayerIds } = params;
  const isBlind = perspective === 'blind';
  const segments = parseLogText(text, { players, roles });
  const runs: RichRun[] = [];

  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i]!;

    if (seg.kind === 'text') {
      let value = seg.value;
      // Glue leading punctuation directly onto the previous mention chip without breaking line
      const prevRun = runs[runs.length - 1];
      if (prevRun && prevRun.bold && value.length > 0) {
        const match = LEADING_GLUE_PUNCT_RE.exec(value);
        if (match && match[1]) {
          const punct = match[1];
          runs.push({
            key: `punct-${i}`,
            text: `${WORD_JOINER}${punct}`,
            color: seg.color,
          });
          value = value.slice(match[0].length);
        }
      }
      if (value.length > 0) {
        runs.push({
          key: `txt-${i}`,
          text: value,
          color: seg.color,
        });
      }
      continue;
    }

    if (seg.kind === 'role') {
      if (isBlind) {
        runs.push({
          key: `role-blind-${i}`,
          text: '某角色',
          color: COLORS.inkSecondary,
          bold: true,
        });
      } else {
        runs.push({
          key: `role-${i}-${seg.role.id}`,
          text: localizeRoleName(seg.role, 'zh-CN'),
          color: getFactionColor(seg.role.faction),
          bold: true,
        });
      }
      continue;
    }

    // Player mention
    const isDead = deadPlayerIds?.has(seg.player.id) ?? false;
    if (isBlind) {
      runs.push({
        key: `player-blind-${i}-${seg.player.id}`,
        text: `${seg.player.seatIndex + 1}号·${seg.player.name}`,
        color: COLORS.ink,
        bold: true,
        strikethrough: isDead,
      });
    } else {
      runs.push({
        key: `player-${i}-${seg.player.id}`,
        text: formatOmniscientPlayerChip(seg),
        color: resolvePlayerRichColor(
          seg.role,
          seg.overrideRole,
          seg.player.alignment,
          seg.player.alignmentColor,
        ),
        bold: true,
        strikethrough: isDead,
      });
    }
  }

  return runs;
}

export interface ReplayRichLogTextProps {
  text: string;
  players: readonly PlayerWithAlignment[];
  roles: readonly RoleDef[];
  perspective: ReplayPerspective;
  deadPlayerIds?: ReadonlySet<string>;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
}

/**
 * Inline rich log renderer backed by `parseLogText` with mineral faction colors,
 * blind-perspective redaction, and punctuation gluing.
 */
export function ReplayRichLogText({
  text,
  players,
  roles,
  perspective,
  deadPlayerIds,
  style,
  numberOfLines,
}: ReplayRichLogTextProps) {
  const runs = useMemo(
    () =>
      buildRichLogRuns({
        text,
        players,
        roles,
        perspective,
        deadPlayerIds,
      }),
    [text, players, roles, perspective, deadPlayerIds],
  );

  if (runs.length === 0) {
    return (
      <Text style={[styles.richTextBase, style]} numberOfLines={numberOfLines}>
        —
      </Text>
    );
  }

  return (
    <Text style={[styles.richTextBase, style]} numberOfLines={numberOfLines}>
      {runs.map((run) => (
        <Text
          key={run.key}
          style={[
            run.color ? { color: run.color } : null,
            run.bold ? styles.richTokenBold : null,
            run.strikethrough ? styles.richTokenDead : null,
          ]}
        >
          {run.text}
        </Text>
      ))}
    </Text>
  );
}

function getPointerStyle(
  side: ReplayBubblePointerSide,
  offsetPct: number,
  borderColor: string,
): ViewStyle {
  const clampedPct = Math.max(20, Math.min(80, offsetPct));
  const pctStr = `${clampedPct}%` as `${number}%`;

  if (side === 'top') {
    return {
      top: -5,
      left: pctStr,
      marginLeft: -4,
      borderTopWidth: 1,
      borderLeftWidth: 1,
      borderTopColor: borderColor,
      borderLeftColor: borderColor,
      transform: [{ rotate: '45deg' }],
    };
  }
  if (side === 'bottom') {
    return {
      bottom: -5,
      left: pctStr,
      marginLeft: -4,
      borderBottomWidth: 1,
      borderRightWidth: 1,
      borderBottomColor: borderColor,
      borderRightColor: borderColor,
      transform: [{ rotate: '45deg' }],
    };
  }
  if (side === 'left') {
    return {
      left: -5,
      top: pctStr,
      marginTop: -4,
      borderLeftWidth: 1,
      borderBottomWidth: 1,
      borderLeftColor: borderColor,
      borderBottomColor: borderColor,
      transform: [{ rotate: '45deg' }],
    };
  }
  return {
    right: -5,
    top: pctStr,
    marginTop: -4,
    borderRightWidth: 1,
    borderTopWidth: 1,
    borderRightColor: borderColor,
    borderTopColor: borderColor,
    transform: [{ rotate: '45deg' }],
  };
}

function resolveOutcomeSealMeta(timeline: ReplayTimeline): {
  title: string;
  subtitle: string;
  borderColor: string;
  accentColor: string;
  badgeBg: string;
} {
  const outcome = timeline.outcome;
  if (outcome?.kind === 'good') {
    return {
      title: '善良阵营获胜',
      subtitle: '',
      borderColor: COLORS.klein,
      accentColor: COLORS.klein,
      badgeBg: COLORS.kleinTint,
    };
  }
  if (outcome?.kind === 'evil') {
    return {
      title: '邪恶阵营获胜',
      subtitle: '',
      borderColor: COLORS.crimson,
      accentColor: COLORS.crimson,
      badgeBg: COLORS.crimsonTint,
    };
  }
  if (outcome?.kind === 'draw') {
    return {
      title: '平局',
      subtitle: '',
      borderColor: COLORS.ink,
      accentColor: COLORS.ink,
      badgeBg: COLORS.elevated,
    };
  }
  if (outcome?.kind === 'custom' && outcome.customLabel) {
    return {
      title: `${outcome.customLabel}获胜`,
      subtitle: '第三方阵营',
      borderColor: COLORS.ink,
      accentColor: COLORS.ink,
      badgeBg: COLORS.elevated,
    };
  }
  return {
    title: outcome?.kind === 'ended' ? '对局结束' : '回放结束',
    subtitle: outcome?.kind === 'ended' ? '' : '本局尚未定胜负',
    borderColor: COLORS.ink,
    accentColor: COLORS.ink,
    badgeBg: COLORS.elevated,
  };
}

export interface ReplayTableBubbleProps {
  match: Match;
  timeline: ReplayTimeline;
  frame: ReplayFrame;
  segmentKind: ReplayVideoSegment['kind'];
  perspective: ReplayPerspective;
  displayPlayers: readonly EffectivePlayer[];
  tableCenterX: number;
  tableCenterY: number;
  /** Effective circular stage diameter (px) used to translate layout ratios into safe coordinates. */
  tableDiameter: number;
  playing?: boolean;
  onHoldChange?: (held: boolean) => void;
  testID?: string;
}

/**
 * In-table silver-frost translucent narrative bubble powered by `resolveReplayBubbleLayout`.
 * Uses 180ms pure GPU opacity/transform fade-rise entrance with crisp steel-blue framing.
 */
export function ReplayTableBubble({
  match,
  timeline,
  frame,
  segmentKind,
  perspective,
  displayPlayers,
  tableCenterX,
  tableCenterY,
  tableDiameter,
  playing = false,
  onHoldChange,
  testID = 'replay-table-bubble',
}: ReplayTableBubbleProps) {
  const reducedMotion = useReducedMotionPref();
  const [heldSignature, setHeldSignature] = useState<string | null>(null);

  const layout: ReplayBubbleLayout = useMemo(
    () =>
      resolveReplayBubbleLayout({
        frame,
        segmentKind,
        players: displayPlayers,
        roles: match.script.roles,
        options: {
          innerSafeRatio: 0.285,
          maxWidthRatio: 0.48,
          centeredMaxWidthRatio: 0.56,
          estHalfHeightRatio: 0.135,
        },
      }),
    [frame, segmentKind, displayPlayers, match.script.roles],
  );

  const isVisible = layout.mode !== 'none';
  const contentSignature = `${segmentKind}:${frame.stepIndex}:${frame.event?.id ?? ''}`;
  const isHoldActive = isVisible && heldSignature === contentSignature;

  const overlayBoxSize = Math.max(204, Math.round(tableDiameter * 0.72));
  const maxWidthPx = Math.min(Math.max(overlayBoxSize - 24, 180), 260);
  const maxSafeOffset = Math.max(0, Math.floor((overlayBoxSize - maxWidthPx) / 2));
  const rawDx = Math.round(layout.offsetXRatio * tableDiameter);
  const rawDy = Math.round(layout.offsetYRatio * tableDiameter);
  const targetDx = Math.max(-maxSafeOffset, Math.min(maxSafeOffset, rawDx));
  const targetDy = Math.max(-maxSafeOffset, Math.min(maxSafeOffset, rawDy));

  const [animX] = useState(() => new Animated.Value(targetDx));
  const [animY] = useState(() => new Animated.Value(targetDy));
  const [animOpacity] = useState(() => new Animated.Value(isVisible ? 1 : 0));
  const [animRiseY] = useState(() => new Animated.Value(0));
  const combinedTranslateY = useMemo(
    () => Animated.add(animY, animRiseY),
    [animRiseY, animY],
  );
  const wasVisibleRef = useRef(isVisible);
  const animRef = useRef<Animated.CompositeAnimation | null>(null);

  useEffect(() => {
    animRef.current?.stop();

    if (reducedMotion) {
      animX.setValue(targetDx);
      animY.setValue(targetDy);
      animOpacity.setValue(isVisible ? 1 : 0);
      animRiseY.setValue(0);
      wasVisibleRef.current = isVisible;
      return undefined;
    }

    if (isVisible) {
      if (!wasVisibleRef.current) {
        animX.setValue(targetDx);
        animY.setValue(targetDy);
      }
      animOpacity.setValue(0);
      animRiseY.setValue(6);
      wasVisibleRef.current = true;

      const anim = Animated.parallel([
        Animated.spring(animX, {
          toValue: targetDx,
          ...HOROLOGY_SPRINGS.smooth,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.spring(animY, {
          toValue: targetDy,
          ...HOROLOGY_SPRINGS.smooth,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(animOpacity, {
          toValue: 1,
          duration: 180,
          easing: HOROLOGY_EASE_OUT,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(animRiseY, {
          toValue: 0,
          duration: 180,
          easing: HOROLOGY_EASE_OUT,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]);
      animRef.current = anim;
      anim.start();
      return () => {
        anim.stop();
      };
    }

    wasVisibleRef.current = false;
    const exitAnim = Animated.timing(animOpacity, {
      toValue: 0,
      duration: 130,
      easing: HOROLOGY_EASE_IN,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    animRef.current = exitAnim;
    exitAnim.start();
    return () => {
      exitAnim.stop();
    };
  }, [
    animOpacity,
    animRiseY,
    animX,
    animY,
    contentSignature,
    isVisible,
    reducedMotion,
    targetDx,
    targetDy,
  ]);

  useEffect(() => {
    if (!isVisible) {
      onHoldChange?.(false);
    }
  }, [isVisible, onHoldChange]);

  useEffect(() => {
    return () => {
      onHoldChange?.(false);
    };
  }, [onHoldChange]);

  const deadPlayerIds = useMemo(() => {
    const set = new Set<string>();
    for (const [pid, st] of frame.statusesBefore.entries()) {
      if (st.dead) set.add(pid);
    }
    return set;
  }, [frame.statusesBefore]);

  const phaseAccent = resolveBubbleTopAccent(frame);

  const outcomeMeta = useMemo(
    () => resolveOutcomeSealMeta(timeline),
    [timeline],
  );

  if (!isVisible) {
    return null;
  }

  const isCentered = layout.mode === 'centered';
  const isEnding = segmentKind === 'ending';
  const topAccentColor = isEnding ? outcomeMeta.accentColor : phaseAccent;
  const eventText = frame.event?.text ?? '';
  const isLongEventText = eventText.length > 64;

  const handleHoldStart = () => {
    setHeldSignature(contentSignature);
    onHoldChange?.(true);
  };

  const handleHoldEnd = () => {
    setHeldSignature(null);
    onHoldChange?.(false);
  };

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.overlayAnchor,
        {
          width: overlayBoxSize,
          height: overlayBoxSize,
          left: tableCenterX - overlayBoxSize / 2,
          top: tableCenterY - overlayBoxSize / 2,
        },
      ]}
    >
      <Animated.View
        style={[
          styles.animatedWrap,
          {
            maxWidth: maxWidthPx,
            opacity: animOpacity,
            transform: [
              { translateX: animX },
              { translateY: combinedTranslateY },
            ],
          },
        ]}
      >
        <Pressable
          testID={testID}
          accessibilityRole="text"
          accessibilityLabel={
            isEnding
              ? `${outcomeMeta.title}，共 ${timeline.totalSteps} 步`
              : `${frame.phaseLabel} 第 ${frame.stepIndex} 步`
          }
          onPressIn={handleHoldStart}
          onPressOut={handleHoldEnd}
          onHoverIn={Platform.OS === 'web' ? handleHoldStart : undefined}
          onHoverOut={Platform.OS === 'web' ? handleHoldEnd : undefined}
          style={[
            styles.cardBase,
            isCentered ? styles.cardCentered : styles.cardAnchored,
            { borderTopColor: topAccentColor },
          ]}
        >
          {/* Crisp white architectural diamond pointer for seat-anchored bubbles */}
          {!isCentered && layout.pointerSide ? (
            <View
              pointerEvents="none"
              testID="replay-bubble-pointer"
              style={[
                styles.pointerDiamond,
                getPointerStyle(
                  layout.pointerSide,
                  layout.pointerOffsetPct,
                  layout.pointerSide === 'top' ? topAccentColor : COLORS.ink,
                ),
              ]}
            />
          ) : null}

          {isEnding ? (
            <View style={styles.endingBody} testID="replay-ending-seal">
              <View
                style={[
                  styles.outcomeEmblem,
                  {
                    backgroundColor: outcomeMeta.badgeBg,
                    borderColor: outcomeMeta.borderColor,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.outcomeTitle,
                    { color: outcomeMeta.accentColor },
                  ]}
                >
                  {outcomeMeta.title}
                </Text>
              </View>
              {outcomeMeta.subtitle ? (
                <Text style={styles.endingSubtitle}>
                  {outcomeMeta.subtitle}
                </Text>
              ) : null}
              <Text style={styles.endingMeta}>
                {match.players.length} 人局 · 共 {timeline.totalSteps} 步
              </Text>
            </View>
          ) : (
            <View style={styles.eventBody}>
              <View style={styles.metaRow}>
                <View
                  style={[
                    styles.phaseCodeBadge,
                    { borderColor: topAccentColor },
                  ]}
                >
                  <Text
                    style={[
                      styles.phaseCodeText,
                      { color: topAccentColor },
                    ]}
                  >
                    {frame.phaseCode}
                  </Text>
                </View>
                <Text style={styles.phaseLabelText} numberOfLines={1}>
                  {frame.phaseLabel}
                </Text>
                {isHoldActive && playing ? (
                  <View style={styles.holdBadge} testID="replay-bubble-hold">
                    <Text style={styles.holdBadgeText}>已暂缓</Text>
                  </View>
                ) : null}
                <Text style={styles.stepNumText}>#{frame.stepIndex}</Text>
              </View>

              {isLongEventText ? (
                <ScrollView
                  style={styles.bubbleTextScroll}
                  nestedScrollEnabled
                  showsVerticalScrollIndicator={false}
                >
                  <ReplayRichLogText
                    text={eventText}
                    players={frame.playersBefore}
                    roles={match.script.roles}
                    perspective={perspective}
                    deadPlayerIds={deadPlayerIds}
                    style={styles.bubbleText}
                  />
                </ScrollView>
              ) : (
                <ReplayRichLogText
                  text={eventText}
                  players={frame.playersBefore}
                  roles={match.script.roles}
                  perspective={perspective}
                  deadPlayerIds={deadPlayerIds}
                  numberOfLines={4}
                  style={styles.bubbleText}
                />
              )}
            </View>
          )}
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlayAnchor: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 20,
  },
  animatedWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardBase: {
    position: 'relative',
    backgroundColor: COLORS.surface,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.ink,
    borderTopWidth: 2,
  },
  cardAnchored: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  cardCentered: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
  },
  pointerDiamond: {
    position: 'absolute',
    width: 8,
    height: 8,
    backgroundColor: COLORS.surface,
  },
  eventBody: {
    gap: SPACING.xs,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  phaseCodeBadge: {
    paddingHorizontal: SPACING.xs,
    paddingVertical: 2,
    borderRadius: RADII.xs,
    borderWidth: 1,
    backgroundColor: COLORS.surface,
  },
  phaseCodeText: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    color: COLORS.ink,
  },
  phaseLabelText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 10,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  holdBadge: {
    paddingHorizontal: SPACING.xs,
    paddingVertical: 2,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.kleinHairline,
    backgroundColor: COLORS.kleinTint,
  },
  holdBadgeText: {
    fontFamily: FONTS.body,
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.klein,
  },
  stepNumText: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
    color: COLORS.inkMuted,
  },
  richTextBase: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 19,
    fontWeight: '400',
    color: COLORS.ink,
  },
  richTokenBold: {
    fontWeight: '600',
  },
  richTokenDead: {
    textDecorationLine: 'line-through',
    opacity: 0.72,
  },
  bubbleTextScroll: {
    maxHeight: 108,
  },
  bubbleText: {
    fontSize: 12,
    lineHeight: 19,
    color: COLORS.ink,
  },
  endingBody: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
  },
  outcomeEmblem: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  outcomeTitle: {
    fontFamily: FONTS.display,
    fontSize: 16,
    fontWeight: '600',
    letterSpacing: 0.4,
  },
  endingSubtitle: {
    fontFamily: FONTS.body,
    fontSize: 11,
    color: COLORS.inkSecondary,
  },
  endingMeta: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontVariant: ['tabular-nums'],
    color: COLORS.inkMuted,
  },
});
