import React, { useEffect, useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Circle, Line, Polygon } from 'react-native-svg';
import {
  Bell,
  BookOpen,
  Camera,
  ChevronRight,
  Moon,
  Play,
  Plus,
  ScrollText,
  Trash2,
  X,
} from 'lucide-react-native';
import {
  deriveLivePlayerStatuses,
  derivePlayerTimeline,
  localizeScriptName,
  resolveSeatRoles,
  type Match,
  type MatchSummary,
} from '../core/sharedEngine';
import { useMobileMatches } from '../storage/matchStore';
import {
  ClocktowerCrestIcon,
  LunarPhaseStrip,
  SectionHeader,
  WaxSealButton,
} from '../components/TarotPrimitives';
import {
  COLORS,
  FONTS,
  RADII,
  SPACING,
  TYPOGRAPHY,
  getFactionColor,
} from '../theme/gothicTarot';

export interface HomeGrimoireScreenProps {
  activeMatch?: Match | null;
  onContinueMatch: (match: Match) => void;
  onOpenReplay?: (match: Match) => void;
  onSelectArchiveMatch: (match: Match) => void;
  onCreateMatch?: () => void;
  onOpenAiImport?: () => void;
  onOpenScriptLibrary?: () => void;
  customScriptCount?: number;
  syncStatusLabel?: string;
  testID?: string;
}

const NOTICES = [
  {
    id: 'n-1',
    date: '03-14',
    title: '离线手札已接入本地持久存储，记局修改自动落盘',
    unread: true,
  },
  {
    id: 'n-2',
    date: '03-11',
    title: '支持 205 角色多步能力录入、圆桌星轨回放与长图导出',
    unread: true,
  },
] as const;

const MINI_DIAL_SIZE = 108;
const MINI_DIAL_CENTER = MINI_DIAL_SIZE / 2;

const MINI_DIAL_TICKS = Array.from({ length: 36 }, (_, idx) => {
  const rad = ((idx * 10 - 90) * Math.PI) / 180;
  const isMajor = idx % 3 === 0;
  const outerR = 49.5;
  const innerR = isMajor ? 43.5 : 46.5;
  return {
    idx,
    isMajor,
    x1: MINI_DIAL_CENTER + Math.cos(rad) * innerR,
    y1: MINI_DIAL_CENTER + Math.sin(rad) * innerR,
    x2: MINI_DIAL_CENTER + Math.cos(rad) * outerR,
    y2: MINI_DIAL_CENTER + Math.sin(rad) * outerR,
  };
});

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--';
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${m}-${day}`;
}

function getOutcomeDisplay(summary: MatchSummary): {
  label: string;
  textColor: string;
  barColor: string;
} {
  if (summary.outcomeKind === 'evil') {
    return {
      label: '邪恶胜',
      textColor: COLORS.evil,
      barColor: COLORS.evil,
    };
  }
  if (summary.outcomeKind === 'good') {
    return {
      label: '善良胜',
      textColor: COLORS.good,
      barColor: COLORS.good,
    };
  }
  if (summary.outcomeKind === 'draw') {
    return {
      label: '平局',
      textColor: COLORS.inkSecondary,
      barColor: COLORS.silverMuted,
    };
  }
  return {
    label: summary.currentPhaseLabel ?? '进行中',
    textColor: COLORS.klein,
    barColor: COLORS.klein,
  };
}

/** Architectural white-marble miniature dial with 36 ticks, Klein Blue datum line & high-contrast dots. */
function MiniHorologyDial({ match }: { match: Match }) {
  const { seatDots, handAngleDeg } = useMemo(() => {
    const timeline = derivePlayerTimeline(match);
    const live = deriveLivePlayerStatuses(match, timeline);
    const players = timeline.latestPlayers;
    const count = Math.max(players.length, 1);
    const radius = 34.5;

    const dots = players.map((player, index) => {
      const angle = (index / count) * Math.PI * 2 - Math.PI / 2;
      const x = MINI_DIAL_CENTER + Math.cos(angle) * radius;
      const y = MINI_DIAL_CENTER + Math.sin(angle) * radius;
      const status = live.byPlayerId.get(player.id);
      const resolved = resolveSeatRoles(player, match.script.roles, 'zh-CN');
      const faction = resolved.trueRole?.faction;
      const dead = Boolean(status?.dead);
      const impaired = Boolean(
        status &&
          (status.conditions.includes('poisoned') ||
            status.conditions.includes('drunk')),
      );
      const fill = dead ? COLORS.elevated : getFactionColor(faction);

      return {
        id: player.id,
        x,
        y,
        dead,
        impaired,
        fill,
      };
    });

    const phaseStep = Math.max(0, match.phases.length - 1);
    const angleDeg = (phaseStep * 30) % 360;
    return { seatDots: dots, handAngleDeg: angleDeg };
  }, [match]);

  const handRad = ((handAngleDeg - 90) * Math.PI) / 180;
  const handTipX = MINI_DIAL_CENTER + Math.cos(handRad) * 25;
  const handTipY = MINI_DIAL_CENTER + Math.sin(handRad) * 25;
  const handTailX = MINI_DIAL_CENTER - Math.cos(handRad) * 7.5;
  const handTailY = MINI_DIAL_CENTER - Math.sin(handRad) * 7.5;

  return (
    <View style={styles.miniDialWrap}>
      <Svg
        width={MINI_DIAL_SIZE}
        height={MINI_DIAL_SIZE}
        viewBox={`0 0 ${MINI_DIAL_SIZE} ${MINI_DIAL_SIZE}`}
        fill="none"
      >
        {/* Pure white marble outer bezel */}
        <Circle
          cx={MINI_DIAL_CENTER}
          cy={MINI_DIAL_CENTER}
          r={52.5}
          fill={COLORS.surface}
          stroke={COLORS.ink}
          strokeWidth={1.15}
        />
        {/* Concentric architectural orbital rings */}
        <Circle
          cx={MINI_DIAL_CENTER}
          cy={MINI_DIAL_CENTER}
          r={49.5}
          stroke={COLORS.hairline}
          strokeWidth={0.75}
        />
        <Circle
          cx={MINI_DIAL_CENTER}
          cy={MINI_DIAL_CENTER}
          r={34.5}
          stroke={COLORS.hairline}
          strokeWidth={0.85}
        />
        <Circle
          cx={MINI_DIAL_CENTER}
          cy={MINI_DIAL_CENTER}
          r={18.5}
          fill={COLORS.surface}
          stroke={COLORS.ink}
          strokeWidth={0.9}
        />

        {/* Klein Blue horizontal calibration datum line */}
        <Line
          x1={4}
          y1={MINI_DIAL_CENTER}
          x2={MINI_DIAL_SIZE - 4}
          y2={MINI_DIAL_CENTER}
          stroke={COLORS.klein}
          strokeWidth={0.9}
          strokeOpacity={0.75}
        />

        {/* 36 crisp charcoal compass graduations */}
        {MINI_DIAL_TICKS.map((tick) => (
          <Line
            key={tick.idx}
            x1={tick.x1}
            y1={tick.y1}
            x2={tick.x2}
            y2={tick.y2}
            stroke={COLORS.ink}
            strokeWidth={tick.isMajor ? 1.05 : 0.65}
            strokeOpacity={tick.isMajor ? 0.9 : 0.35}
          />
        ))}

        {/* 12 o'clock Klein Blue architectural pointer notch */}
        <Polygon
          points="54,2.2 56.2,6 51.8,6"
          fill={COLORS.klein}
        />

        {/* High-contrast faction seat micro-dots */}
        {seatDots.map((dot) => (
          <React.Fragment key={dot.id}>
            {dot.impaired ? (
              <Circle
                cx={dot.x}
                cy={dot.y}
                r={5.2}
                stroke={COLORS.klein}
                strokeWidth={0.85}
                strokeOpacity={0.7}
              />
            ) : null}
            <Circle
              cx={dot.x}
              cy={dot.y}
              r={3.1}
              fill={dot.fill}
              stroke={dot.dead ? COLORS.crimson : COLORS.surface}
              strokeWidth={1}
            />
          </React.Fragment>
        ))}

        {/* Architectural meridian hand + Klein Blue arbor */}
        <Line
          x1={handTailX}
          y1={handTailY}
          x2={handTipX}
          y2={handTipY}
          stroke={COLORS.ink}
          strokeWidth={1.35}
        />
        <Circle
          cx={MINI_DIAL_CENTER}
          cy={MINI_DIAL_CENTER}
          r={3.2}
          fill={COLORS.surface}
          stroke={COLORS.ink}
          strokeWidth={1.1}
        />
        <Circle
          cx={MINI_DIAL_CENTER}
          cy={MINI_DIAL_CENTER}
          r={1.45}
          fill={COLORS.klein}
        />
      </Svg>
    </View>
  );
}

export function HomeGrimoireScreen({
  activeMatch,
  onContinueMatch,
  onOpenReplay,
  onSelectArchiveMatch,
  onCreateMatch,
  onOpenAiImport,
  onOpenScriptLibrary,
  customScriptCount,
  syncStatusLabel,
  testID = 'home-grimoire-screen',
}: HomeGrimoireScreenProps) {
  const {
    summaries,
    customScripts,
    initialized,
    loading,
    getMatch,
    deleteMatch,
  } = useMobileMatches();
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState<number>(2);
  const [utilityNote, setUtilityNote] = useState<string | null>(null);
  const [featuredMatch, setFeaturedMatch] = useState<Match | null>(null);
  const [pendingDelete, setPendingDelete] = useState<MatchSummary | null>(null);
  const [deleting, setDeleting] = useState<boolean>(false);

  // Prefer the most recently updated ongoing match; otherwise fall back to the latest record.
  const featuredSummary = useMemo(
    () => summaries.find((s) => !s.isFinished) ?? summaries[0] ?? null,
    [summaries],
  );
  const archiveSummaries = useMemo(
    () =>
      featuredSummary
        ? summaries.filter((s) => s.id !== featuredSummary.id)
        : [],
    [summaries, featuredSummary],
  );

  // Sync full featured Match object whenever target summary changes; clear when empty.
  const featuredSummaryId = featuredSummary?.id ?? null;
  const featuredSummaryUpdatedAt = featuredSummary?.updatedAt ?? null;
  useEffect(() => {
    if (!featuredSummaryId) {
      return undefined;
    }
    let cancelled = false;
    void getMatch(featuredSummaryId).then((loaded) => {
      if (!cancelled) {
        setFeaturedMatch(loaded);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [featuredSummaryId, featuredSummaryUpdatedAt, getMatch]);

  const resolvedFeaturedMatch = useMemo(() => {
    if (!featuredSummary) return null;
    if (
      activeMatch &&
      activeMatch.id === featuredSummary.id &&
      activeMatch.updatedAt >= featuredSummary.updatedAt
    ) {
      return activeMatch;
    }
    if (featuredMatch && featuredMatch.id === featuredSummary.id) {
      return featuredMatch;
    }
    return null;
  }, [featuredSummary, activeMatch, featuredMatch]);

  const activeStats = useMemo(() => {
    if (!resolvedFeaturedMatch) return null;
    const timeline = derivePlayerTimeline(resolvedFeaturedMatch);
    const live = deriveLivePlayerStatuses(resolvedFeaturedMatch, timeline);
    const total = timeline.latestPlayers.length;
    let alive = 0;
    for (const p of timeline.latestPlayers) {
      const st = live.byPlayerId.get(p.id);
      if (!st?.dead) alive += 1;
    }
    const latestPhase =
      resolvedFeaturedMatch.phases[resolvedFeaturedMatch.phases.length - 1];
    const phaseLabel = latestPhase?.label ?? '准备阶段';
    const scriptName = localizeScriptName(
      resolvedFeaturedMatch.script,
      'zh-CN',
    );

    return {
      scriptName,
      phaseLabel,
      alive,
      total,
      eventCount: resolvedFeaturedMatch.events.length,
    };
  }, [resolvedFeaturedMatch]);

  const handleToggleNotice = () => {
    setNoticeOpen((prev) => !prev);
    setUnreadCount(0);
  };

  const handleOpenSummaryMatch = async (
    summary: MatchSummary,
    mode: 'editor' | 'replay',
  ) => {
    const loaded = await getMatch(summary.id);
    if (!loaded) {
      setUtilityNote('未能从本地手札加载该对局。');
      return;
    }
    if (mode === 'replay' && onOpenReplay) {
      onOpenReplay(loaded);
    } else {
      onSelectArchiveMatch(loaded);
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    try {
      await deleteMatch(pendingDelete.id);
      setUtilityNote(
        `已删除手札「${pendingDelete.title ?? pendingDelete.scriptNameZh}」`,
      );
      setPendingDelete(null);
    } finally {
      setDeleting(false);
    }
  };

  const totalScriptsCount = 6 + (customScriptCount ?? customScripts.length);
  const trimmedSyncStatusLabel = syncStatusLabel?.trim() || null;

  return (
    <View testID={testID} style={styles.root}>
      {/* Architectural Masthead: Triglyph + Wordmark + LunarPhaseStrip on left, Notice Bell on right */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <ClocktowerCrestIcon size={22} color={COLORS.ink} />
          <View style={styles.headerTitleCluster}>
            <Text style={styles.headerTitle}>说书人手札</Text>
            <View style={styles.headerTriglyphRow}>
              <View style={styles.headerTriglyphGroup} pointerEvents="none">
                <View style={styles.headerTriglyphBar} />
                <View style={styles.headerTriglyphBar} />
                <View style={styles.headerTriglyphBar} />
              </View>
              <LunarPhaseStrip size={8} activeIndex={2} gap={4} />
              {trimmedSyncStatusLabel ? (
                <Text
                  testID="home-sync-status-label"
                  style={styles.headerSyncStatus}
                  numberOfLines={1}
                >
                  · {trimmedSyncStatusLabel}
                </Text>
              ) : null}
            </View>
          </View>
        </View>

        <Pressable
          testID="home-notice-bell"
          accessibilityRole="button"
          accessibilityLabel="站点公告"
          onPress={handleToggleNotice}
          style={({ pressed }) => [
            styles.bellButton,
            pressed ? styles.pressed : null,
          ]}
        >
          <Bell size={18} strokeWidth={1.6} color={COLORS.ink} />
          {unreadCount > 0 ? (
            <View style={styles.bellBadge}>
              <Text style={styles.bellBadgeText}>{unreadCount}</Text>
            </View>
          ) : null}
        </Pressable>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Expandable Notice Strip */}
        {noticeOpen ? (
          <View style={styles.noticePanel}>
            <View style={styles.noticePanelHead}>
              <Text style={TYPOGRAPHY.overline}>站内公告</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="关闭公告"
                onPress={() => setNoticeOpen(false)}
                style={styles.noticeClose}
              >
                <X size={15} color={COLORS.inkSecondary} />
              </Pressable>
            </View>
            {NOTICES.map((item) => (
              <View key={item.id} style={styles.noticeRow}>
                <Text style={styles.noticeDate}>{item.date}</Text>
                <Text style={styles.noticeTitle} numberOfLines={2}>
                  {item.title}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        {/* Single Architectural Hero Facade Block (sharp 0-2px, 1px charcoal frame, 3px Klein Blue datum bar) */}
        {!initialized && loading ? (
          <View testID="home-loading-card" style={styles.heroFacadeCard}>
            <View pointerEvents="none" style={styles.heroDatumBar} />
            <View style={styles.emptyHero}>
              <Text style={styles.emptyHeroSub}>正在读取本地手札…</Text>
            </View>
          </View>
        ) : featuredSummary && resolvedFeaturedMatch && activeStats ? (
          <View testID="home-featured-match" style={styles.heroFacadeCard}>
            <View pointerEvents="none" style={styles.heroDatumBar} />
            <View style={styles.heroCardContent}>
              <View style={styles.heroTopSplit}>
                <View style={styles.heroLeftCol}>
                  <Text style={styles.heroScriptName} numberOfLines={1}>
                    {activeStats.scriptName}
                  </Text>
                  {resolvedFeaturedMatch.title &&
                  resolvedFeaturedMatch.title !== activeStats.scriptName ? (
                    <Text style={styles.heroMatchTitle} numberOfLines={1}>
                      {resolvedFeaturedMatch.title}
                    </Text>
                  ) : null}
                  <Text
                    testID="home-active-status-badge"
                    style={styles.heroMetaLine}
                    numberOfLines={1}
                  >
                    {activeStats.phaseLabel} · 存活 {activeStats.alive}/
                    {activeStats.total} · {activeStats.eventCount} 条
                  </Text>
                </View>

                <MiniHorologyDial match={resolvedFeaturedMatch} />
              </View>

              <View style={styles.heroActions}>
                <WaxSealButton
                  testID="home-continue-match"
                  label={featuredSummary.isFinished ? '查看魔典' : '继续记局'}
                  variant="klein"
                  size="sm"
                  icon={<Moon size={14} strokeWidth={1.7} color="#FFFFFF" />}
                  onPress={() => onContinueMatch(resolvedFeaturedMatch)}
                  style={styles.heroPrimaryBtn}
                />
                <WaxSealButton
                  testID="home-open-replay"
                  label="回放"
                  variant="gold"
                  size="sm"
                  icon={<Play size={13} strokeWidth={1.7} color={COLORS.ink} />}
                  onPress={() =>
                    onOpenReplay
                      ? onOpenReplay(resolvedFeaturedMatch)
                      : onContinueMatch(resolvedFeaturedMatch)
                  }
                  style={styles.heroSecondaryBtn}
                />
                <Pressable
                  testID="delete-featured-match"
                  accessibilityRole="button"
                  accessibilityLabel={`删除 ${featuredSummary.title || activeStats.scriptName}`}
                  onPress={() => setPendingDelete(featuredSummary)}
                  style={({ pressed }) => [
                    styles.heroDeleteBtn,
                    pressed ? styles.pressed : null,
                  ]}
                >
                  <Trash2
                    size={15}
                    strokeWidth={1.6}
                    color={COLORS.inkMuted}
                  />
                </Pressable>
              </View>
            </View>
          </View>
        ) : featuredSummary ? (
          <View testID="home-featured-loading" style={styles.heroFacadeCard}>
            <View pointerEvents="none" style={styles.heroDatumBar} />
            <View style={styles.heroCardContent}>
              <Text style={styles.heroScriptName} numberOfLines={1}>
                {featuredSummary.scriptNameZh || featuredSummary.scriptName}
              </Text>
              {featuredSummary.title ? (
                <Text style={styles.heroMatchTitle} numberOfLines={1}>
                  {featuredSummary.title}
                </Text>
              ) : null}
              <Text style={styles.heroMetaLine} numberOfLines={1}>
                {featuredSummary.playerCount} 人 · {featuredSummary.eventCount} 条 · 正在载入…
              </Text>
            </View>
          </View>
        ) : (
          <View testID="home-empty-card" style={styles.heroFacadeCard}>
            <View pointerEvents="none" style={styles.heroDatumBar} />
            <View style={styles.emptyHero}>
              <Text style={TYPOGRAPHY.h2}>尚无本地手札</Text>
              <Text style={styles.emptyHeroSub}>
                点击下方按钮新建对局，或在「我的」登录账号自动同步网页端记录。
              </Text>
              <WaxSealButton
                testID="home-empty-new-match"
                label="新建第一局魔典"
                variant="klein"
                icon={<Plus size={15} color="#FFFFFF" />}
                onPress={onCreateMatch}
                fullWidth
              />
            </View>
          </View>
        )}

        {/* Open Single-Row Utility Bar (zero boxed frames, 1px silver center hairline) */}
        <View style={styles.utilityOpenBar}>
          <Pressable
            testID="home-util-ai-import"
            accessibilityRole="button"
            accessibilityLabel="相册 AI 搬运"
            onPress={() => {
              if (onOpenAiImport) {
                onOpenAiImport();
              } else {
                setUtilityNote(
                  '相册截图导入正在准备中，现可使用底部中央按钮一键开桌。',
                );
              }
            }}
            style={({ pressed }) => [
              styles.utilityOpenSlot,
              pressed ? styles.pressed : null,
            ]}
          >
            <Camera size={15} strokeWidth={1.6} color={COLORS.silver} />
            <Text style={styles.utilityLabel} numberOfLines={1}>
              相册 AI 搬运
            </Text>
          </Pressable>

          <View style={styles.utilityCenterDivider} />

          <Pressable
            testID="home-util-scripts"
            accessibilityRole="button"
            accessibilityLabel="剧本库"
            onPress={() => {
              if (onOpenScriptLibrary) {
                onOpenScriptLibrary();
              } else {
                setUtilityNote(
                  `已就绪 ${totalScriptsCount} 套剧本（含 5 套官方剧本 + 205 全角色合集）。`,
                );
              }
            }}
            style={({ pressed }) => [
              styles.utilityOpenSlot,
              pressed ? styles.pressed : null,
            ]}
          >
            <BookOpen size={15} strokeWidth={1.6} color={COLORS.silver} />
            <Text style={styles.utilityLabel} numberOfLines={1}>
              剧本库 ·{' '}
              <Text style={styles.utilityNum}>{totalScriptsCount}</Text>
            </Text>
          </Pressable>
        </View>

        {utilityNote ? (
          <View style={styles.utilityFeedback}>
            <ScrollText size={13} strokeWidth={1.6} color={COLORS.silver} />
            <Text style={styles.utilityFeedbackText} numberOfLines={2}>
              {utilityNote}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="关闭提示"
              onPress={() => setUtilityNote(null)}
              style={styles.noticeClose}
            >
              <X size={13} color={COLORS.inkSecondary} />
            </Pressable>
          </View>
        ) : null}

        {/* Archive Folio Open Ledger with Triglyph SectionHeader */}
        <SectionHeader
          title="往期手札"
          meta={`${archiveSummaries.length} 局`}
        />

        {archiveSummaries.length === 0 ? (
          <View style={styles.emptyArchiveWrap}>
            <Text style={styles.emptyArchiveText}>
              暂无更多往期手札，新建对局后会按更新时间排列在此处。
            </Text>
          </View>
        ) : (
          <View style={styles.archiveOpenList}>
            {archiveSummaries.map((summary, idx) => {
              const outcome = getOutcomeDisplay(summary);
              const isLast = idx === archiveSummaries.length - 1;
              const displayScript = summary.scriptNameZh || summary.scriptName;
              const displayTitle =
                summary.title || `${displayScript} ${summary.playerCount}人局`;

              return (
                <View
                  key={summary.id}
                  style={[
                    styles.archiveRowWrap,
                    !isLast ? styles.archiveRowBorder : null,
                  ]}
                >
                  <Pressable
                    testID={`archive-match-${summary.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={displayTitle}
                    onPress={() =>
                      void handleOpenSummaryMatch(summary, 'editor')
                    }
                    style={({ pressed }) => [
                      styles.archiveRow,
                      pressed ? styles.archiveRowPressed : null,
                    ]}
                  >
                    <View
                      style={[
                        styles.archiveAccentBar,
                        { backgroundColor: outcome.barColor },
                      ]}
                    />

                    <View style={styles.archiveMain}>
                      <View style={styles.archiveTitleLine}>
                        <Text style={styles.archiveScript} numberOfLines={1}>
                          {displayScript}
                        </Text>
                        <Text style={styles.archiveTitle} numberOfLines={1}>
                          {displayTitle}
                        </Text>
                      </View>
                      <Text style={styles.archiveMetaNum} numberOfLines={1}>
                        {formatShortDate(summary.updatedAt)} ·{' '}
                        {summary.playerCount}人 · {summary.eventCount}条
                      </Text>
                    </View>

                    <View style={styles.archiveRight}>
                      <Text
                        style={[
                          styles.archiveOutcomeLabel,
                          { color: outcome.textColor },
                        ]}
                        numberOfLines={1}
                      >
                        {outcome.label}
                      </Text>
                      <ChevronRight
                        size={14}
                        strokeWidth={1.6}
                        color={COLORS.inkMuted}
                      />
                    </View>
                  </Pressable>

                  <Pressable
                    testID={`delete-match-${summary.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={`删除 ${displayTitle}`}
                    onPress={() => setPendingDelete(summary)}
                    style={({ pressed }) => [
                      styles.archiveDeleteBtn,
                      pressed ? styles.pressed : null,
                    ]}
                  >
                    <Trash2
                      size={14}
                      strokeWidth={1.6}
                      color={COLORS.inkMuted}
                    />
                  </Pressable>
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>

      {/* Two-Step Delete Confirmation Modal */}
      <Modal
        visible={Boolean(pendingDelete)}
        transparent
        animationType="fade"
        onRequestClose={() => setPendingDelete(null)}
      >
        <View testID="delete-confirm-modal" style={styles.confirmBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setPendingDelete(null)}
          />
          <View style={styles.confirmCard}>
            <Text style={styles.confirmTitle}>确认删除本地手札</Text>
            <Text style={styles.confirmBody}>
              即将删除「
              {pendingDelete?.title ||
                pendingDelete?.scriptNameZh ||
                '未命名对局'}
              」，删除后该局日志与圆桌记录无法恢复。
            </Text>
            <View style={styles.confirmActions}>
              <WaxSealButton
                testID="cancel-delete-match-btn"
                label="取消"
                variant="ghost"
                size="sm"
                onPress={() => setPendingDelete(null)}
                style={styles.confirmBtnFlex}
              />
              <WaxSealButton
                testID="confirm-delete-match-btn"
                label={deleting ? '删除中...' : '确认删除'}
                variant="danger"
                size="sm"
                disabled={deleting}
                onPress={() => void handleConfirmDelete()}
                style={styles.confirmBtnFlex}
              />
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  header: {
    height: 56,
    paddingHorizontal: SPACING.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1.5,
    borderBottomColor: COLORS.ink,
    backgroundColor: COLORS.surface,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerTitleCluster: {
    gap: 2,
  },
  headerTitle: {
    fontFamily: FONTS.display,
    fontSize: 18,
    lineHeight: 22,
    fontWeight: '600',
    letterSpacing: 0.6,
    color: COLORS.ink,
  },
  headerTriglyphRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  headerTriglyphGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  headerTriglyphBar: {
    width: 1.5,
    height: 7,
    backgroundColor: COLORS.klein,
  },
  headerSyncStatus: {
    fontFamily: FONTS.mono,
    fontSize: 10,
    lineHeight: 13,
    color: COLORS.inkSecondary,
  },
  bellButton: {
    width: 36,
    height: 36,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  bellBadge: {
    position: 'absolute',
    top: 2,
    right: 2,
    minWidth: 14,
    height: 14,
    paddingHorizontal: 3,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.klein,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellBadgeText: {
    fontFamily: FONTS.mono,
    fontSize: 9,
    fontWeight: '600',
    color: '#FFFFFF',
    fontVariant: ['tabular-nums'],
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.xxl,
    gap: SPACING.lg,
  },
  noticePanel: {
    borderLeftWidth: 2,
    borderLeftColor: COLORS.klein,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.xs,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    gap: SPACING.sm,
  },
  noticePanelHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  noticeClose: {
    padding: 4,
  },
  noticeRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.sm,
  },
  noticeDate: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
    marginTop: 2,
  },
  noticeTitle: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 19,
    color: COLORS.ink,
  },

  // Architectural Hero Facade Card (0-2px sharp white marble, 1px charcoal frame, 3px Klein Blue datum bar)
  heroFacadeCard: {
    position: 'relative',
    backgroundColor: COLORS.surface,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.ink,
    overflow: 'hidden',
  },
  heroDatumBar: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 3,
    backgroundColor: COLORS.klein,
  },
  heroCardContent: {
    paddingLeft: SPACING.lg + 3,
    paddingRight: SPACING.lg,
    paddingVertical: SPACING.lg,
    gap: SPACING.md,
  },
  heroTopSplit: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
  },
  heroLeftCol: {
    flex: 1,
    gap: 6,
  },
  heroScriptName: {
    fontFamily: FONTS.display,
    fontSize: 22,
    lineHeight: 30,
    fontWeight: '600',
    letterSpacing: 0.4,
    color: COLORS.ink,
  },
  heroMatchTitle: {
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '400',
    color: COLORS.inkSecondary,
  },
  heroMetaLine: {
    fontFamily: FONTS.mono,
    fontSize: 12,
    lineHeight: 18,
    fontWeight: '500',
    color: COLORS.klein,
    fontVariant: ['tabular-nums'],
    marginTop: 2,
  },
  miniDialWrap: {
    width: MINI_DIAL_SIZE,
    height: MINI_DIAL_SIZE,
    borderRadius: MINI_DIAL_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingTop: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
  },
  heroPrimaryBtn: {
    flex: 1.35,
  },
  heroSecondaryBtn: {
    flex: 0.85,
  },
  heroDeleteBtn: {
    width: 40,
    height: 44,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyHero: {
    alignItems: 'center',
    paddingLeft: SPACING.lg + 3,
    paddingRight: SPACING.lg,
    paddingVertical: SPACING.lg,
    gap: SPACING.md,
  },
  emptyHeroSub: {
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 20,
    color: COLORS.inkSecondary,
    textAlign: 'center',
  },

  // Open Single-Row Utility Strip
  utilityOpenBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: COLORS.ink,
    paddingVertical: 2,
  },
  utilityOpenSlot: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: SPACING.sm,
  },
  utilityCenterDivider: {
    width: 1,
    height: 18,
    backgroundColor: COLORS.ink,
  },
  utilityLabel: {
    fontFamily: FONTS.body,
    fontSize: 13,
    fontWeight: '500',
    color: COLORS.ink,
  },
  utilityNum: {
    fontFamily: FONTS.mono,
    color: COLORS.klein,
    fontVariant: ['tabular-nums'],
  },
  utilityFeedback: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingLeft: SPACING.md,
    paddingVertical: SPACING.xs,
    borderLeftWidth: 2,
    borderLeftColor: COLORS.klein,
  },
  utilityFeedbackText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.inkSecondary,
  },

  // Archive Architectural Ledger
  emptyArchiveWrap: {
    paddingVertical: SPACING.lg,
    alignItems: 'center',
  },
  emptyArchiveText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 19,
    color: COLORS.inkSecondary,
    textAlign: 'center',
  },
  archiveOpenList: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.xs,
  },
  archiveRowWrap: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  archiveRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 13,
    paddingLeft: SPACING.md,
    paddingRight: SPACING.xs,
    gap: SPACING.md,
  },
  archiveRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  archiveRowPressed: {
    backgroundColor: COLORS.kleinTint,
  },
  archiveAccentBar: {
    width: 2.5,
    height: 30,
    borderRadius: RADII.xs,
  },
  archiveMain: {
    flex: 1,
    gap: 3,
  },
  archiveTitleLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  archiveScript: {
    fontFamily: FONTS.display,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.ink,
    flexShrink: 0,
  },
  archiveTitle: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 13,
    fontWeight: '400',
    color: COLORS.ink,
  },
  archiveMetaNum: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  archiveRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  archiveOutcomeLabel: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
  },
  archiveDeleteBtn: {
    width: 36,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Delete Confirm Modal (sharp 0-2px architectural block, 1.5px charcoal frame, zero soft shadow)
  confirmBackdrop: {
    flex: 1,
    backgroundColor: COLORS.scrim,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.lg,
  },
  confirmCard: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: COLORS.surface,
    borderRadius: RADII.sm,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  confirmTitle: {
    fontFamily: FONTS.display,
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.ink,
  },
  confirmBody: {
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 20,
    color: COLORS.inkSecondary,
  },
  confirmActions: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginTop: 4,
  },
  confirmBtnFlex: {
    flex: 1,
  },
  pressed: {
    opacity: 0.78,
  },
});
