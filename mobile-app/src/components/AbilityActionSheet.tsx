import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Check, Search, X } from 'lucide-react-native';
import { buildCustomEffectSnippet } from '@/lib/abilitySuggestions';
import {
  computeRoleTruthHint,
  localizeRoleName,
  officialRoleLibrary,
  parseLogText,
  playerMentionToken,
  resolveSeatRoles,
  type AbilitySuggestion,
  type AbilityTruthHint,
  type EffectivePlayer,
  type FactionId,
  type Match,
  type Phase,
  type PlayerStatusSyncResult,
  type RoleDef,
  type StatusPatch,
} from '../core/sharedEngine';
import { triggerHaptic } from '../motion/haptics';
import { RoleMedallion, WaxSealButton } from './TarotPrimitives';
import {
  COLORS,
  FONTS,
  RADII,
  SPACING,
  TYPOGRAPHY,
  getFactionColor,
  getFactionLabel,
} from '../theme/gothicTarot';

export interface AbilityActionCommitMeta {
  actorPlayerIds?: string[];
  targetPlayerIds?: string[];
  statusApply?: StatusPatch[];
  payload?: Record<string, unknown>;
  roleId?: string;
}

export interface AbilityActionSheetProps {
  visible: boolean;
  match: Match;
  phase: Phase;
  actor: EffectivePlayer | null;
  actorLabel?: string;
  role?: RoleDef | null;
  suggestion: AbilitySuggestion | null;
  allPlayers: readonly EffectivePlayer[];
  liveStatusSync: PlayerStatusSyncResult;
  truthHint?: AbilityTruthHint | null;
  onClose: () => void;
  onCommit: (text: string, meta: AbilityActionCommitMeta) => void;
}

const NUMBER_QUICK_OPTIONS = ['0', '1', '2', '3', '4', '5'] as const;
const NUMBER_SUFFIX_OPTIONS = [
  '',
  '名邪恶玩家',
  '对相邻邪恶玩家',
  '步距离',
  '名在场角色',
] as const;

const FACTION_FILTER_OPTIONS: readonly {
  id: 'all' | FactionId;
  label: string;
}[] = [
  { id: 'all', label: '全部' },
  { id: 'townsfolk', label: '镇民' },
  { id: 'outsider', label: '外来者' },
  { id: 'minion', label: '爪牙' },
  { id: 'demon', label: '恶魔' },
  { id: 'traveler', label: '旅行者' },
];

const WORD_JOINER = '\u2060';
const LEADING_PUNCT_RE = /^[ \t]*([。，；：！？、））」』,.!?;:]+)/;
const INITIAL_ROLE_LIMIT = 36;
const HIT_SLOP_SM = { top: 4, bottom: 4, left: 4, right: 4 } as const;

function PreviewRichText({
  text,
  players,
  roles,
}: {
  text: string;
  players: readonly EffectivePlayer[];
  roles: readonly RoleDef[];
}) {
  const runs = useMemo(() => {
    const segments = parseLogText(text, { players, roles });
    const out: { key: string; text: string; color?: string; bold?: boolean }[] =
      [];
    for (let i = 0; i < segments.length; i += 1) {
      const seg = segments[i]!;
      if (seg.kind === 'text') {
        let value = seg.value;
        const prev = out[out.length - 1];
        if (prev && prev.bold && value.length > 0) {
          const m = LEADING_PUNCT_RE.exec(value);
          if (m && m[1]) {
            out.push({
              key: `p-${i}`,
              text: `${WORD_JOINER}${m[1]}`,
              color: seg.color,
            });
            value = value.slice(m[0].length);
          }
        }
        if (value.length > 0) {
          out.push({ key: `t-${i}`, text: value, color: seg.color });
        }
      } else if (seg.kind === 'role') {
        out.push({
          key: `r-${i}`,
          text: localizeRoleName(seg.role, 'zh-CN'),
          color: getFactionColor(seg.role.faction),
          bold: true,
        });
      } else {
        const trueRole = seg.overrideRole ?? seg.role;
        out.push({
          key: `u-${i}`,
          text: `${seg.player.seatIndex + 1}号·${seg.player.name}`,
          color: trueRole
            ? getFactionColor(trueRole.faction)
            : COLORS.silverBright,
          bold: true,
        });
      }
    }
    return out;
  }, [text, players, roles]);

  return (
    <Text style={styles.previewText}>
      {runs.map((run) => (
        <Text
          key={run.key}
          style={[
            run.color ? { color: run.color } : null,
            run.bold ? styles.previewTokenBold : null,
          ]}
        >
          {run.text}
        </Text>
      ))}
    </Text>
  );
}

function getPlayerSelectionBounds(suggestion: AbilitySuggestion): {
  needsPlayers: boolean;
  min: number;
  max: number;
} {
  const act = suggestion.action;
  switch (act.kind) {
    case 'choose-players': {
      const count = act.expectedCount ?? 1;
      return {
        needsPlayers: true,
        min: count >= 2 ? count : 1,
        max: count >= 1 ? count : 3,
      };
    }
    case 'learn-players': {
      const count = act.expectedCount ?? 1;
      return {
        needsPlayers: true,
        min: 1,
        max: Math.max(count, 3),
      };
    }
    case 'choose-player-and-role':
    case 'learn-player-is-role':
      return { needsPlayers: true, min: 1, max: 1 };
    case 'learn-two-players-role':
      return { needsPlayers: true, min: 2, max: 2 };
    default:
      return { needsPlayers: false, min: 0, max: 0 };
  }
}

function getRoleSelectionConfig(suggestion: AbilitySuggestion): {
  needsRole: boolean;
  maxRoles: number;
  optional: boolean;
} {
  const act = suggestion.action;
  if (act.kind === 'choose-players' && act.followUp) {
    if (act.followUp.kind === 'learn-role-of-chosen') {
      return { needsRole: true, maxRoles: 1, optional: false };
    }
    if (act.followUp.kind === 'learn-roles') {
      return { needsRole: true, maxRoles: 3, optional: false };
    }
  }
  switch (act.kind) {
    case 'choose-role':
    case 'choose-player-and-role':
    case 'learn-two-players-role':
    case 'learn-player-is-role':
    case 'role-change':
    case 'gain-ability':
      return { needsRole: true, maxRoles: 1, optional: false };
    case 'learn-roles':
      return { needsRole: true, maxRoles: 3, optional: false };
    case 'mad':
      return { needsRole: true, maxRoles: 1, optional: true };
    default:
      return { needsRole: false, maxRoles: 0, optional: true };
  }
}

function getFollowUpMode(
  suggestion: AbilitySuggestion,
):
  | 'yes-no'
  | 'number'
  | 'alignment'
  | 'status-toggle'
  | 'fanggu-kill'
  | 'custom-effect'
  | 'none' {
  const act = suggestion.action;
  if (act.kind === 'learn-yes-no') return 'yes-no';
  if (act.kind === 'learn-number') return 'number';
  if (act.kind === 'learn-alignment') return 'alignment';
  if (act.kind === 'choose-players' && act.followUp) {
    const fk = act.followUp.kind;
    if (fk === 'learn-yes-no') return 'yes-no';
    if (fk === 'learn-number') return 'number';
    if (fk === 'learn-alignment') return 'alignment';
    if (
      fk === 'target-poisoned' ||
      fk === 'target-drunk' ||
      fk === 'target-died' ||
      fk === 'target-revived' ||
      fk === 'actor-died'
    ) {
      return 'status-toggle';
    }
    if (fk === 'fanggu-kill') return 'fanggu-kill';
    if (fk === 'custom-effect') return 'custom-effect';
  }
  return 'none';
}

export function AbilityActionSheet(props: AbilityActionSheetProps) {
  const requestCloseRef = useRef<() => void>(props.onClose);
  useEffect(() => {
    if (!props.visible || !props.suggestion) {
      requestCloseRef.current = props.onClose;
    }
  }, [props.onClose, props.suggestion, props.visible]);

  if (!props.visible || !props.suggestion) return null;
  const resetKey = `${props.phase.id}-${props.actor?.id ?? 'st'}-${props.suggestion.id}`;
  return (
    <Modal
      visible={props.visible}
      transparent
      statusBarTranslucent
      animationType="fade"
      onRequestClose={() => requestCloseRef.current()}
    >
      <AbilityActionSheetBody
        key={resetKey}
        {...props}
        suggestion={props.suggestion}
        requestCloseRef={requestCloseRef}
      />
    </Modal>
  );
}

function AbilityActionSheetBody({
  match,
  phase,
  actor,
  actorLabel,
  role,
  suggestion,
  allPlayers,
  liveStatusSync,
  truthHint: externalTruthHint,
  onClose,
  onCommit,
  requestCloseRef,
}: Omit<AbilityActionSheetProps, 'suggestion'> & {
  suggestion: AbilitySuggestion;
  requestCloseRef: React.MutableRefObject<() => void>;
}) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const initialAct = suggestion.action;
  const [selectedPlayerIds, setSelectedPlayerIds] = useState<string[]>(() =>
    initialAct.kind === 'learn-player-is-role' &&
    initialAct.prefillTargetPlayerId
      ? [initialAct.prefillTargetPlayerId]
      : [],
  );
  const [selectedRoleIds, setSelectedRoleIds] = useState<string[]>([]);
  const [yesNo, setYesNo] = useState<'yes' | 'no' | null>(null);
  const [numberVal, setNumberVal] = useState<string>('1');
  const [numberSuffix, setNumberSuffix] = useState<string>(() =>
    initialAct.kind === 'learn-number'
      ? (initialAct.suggestedSuffix ?? '')
      : initialAct.kind === 'choose-players' &&
          initialAct.followUp?.kind === 'learn-number'
        ? (initialAct.followUp.suggestedSuffix ?? '')
        : '',
  );
  const [alignmentVal, setAlignmentVal] = useState<'good' | 'evil' | null>(
    null,
  );
  const [applyEffect, setApplyEffect] = useState<boolean>(true);
  const [fangGuJump, setFangGuJump] = useState<boolean>(false);
  const [customNote, setCustomNote] = useState<string>('');
  const [roleQuery, setRoleQuery] = useState<string>('');
  const [roleFactionFilter, setRoleFactionFilter] = useState<'all' | FactionId>(
    'all',
  );
  const [useAllOfficialRoles, setUseAllOfficialRoles] =
    useState<boolean>(false);
  const [showAllRoles, setShowAllRoles] = useState<boolean>(false);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState<boolean>(false);
  const submittingRef = useRef<boolean>(false);

  const isDirty = customNote.trim().length > 0;

  const handleRequestClose = useCallback(() => {
    if (submittingRef.current) {
      triggerHaptic('warning');
      return;
    }
    if (isDirty) {
      triggerHaptic('selection');
      setShowDiscardConfirm(true);
      return;
    }
    triggerHaptic('selection');
    onClose();
  }, [isDirty, onClose]);

  useEffect(() => {
    requestCloseRef.current = handleRequestClose;
  }, [handleRequestClose, requestCloseRef]);

  const sheetMaxWidth = Math.min(windowWidth, 460);
  const sheetMaxHeight = Math.min(windowHeight * 0.72, 560) + insets.bottom;
  const contentInnerWidth = Math.max(280, sheetMaxWidth - SPACING.lg * 2);
  const seatChipWidth = Math.floor((contentInnerWidth - SPACING.sm * 2) / 3);
  const roleChipWidth = Math.floor((contentInnerWidth - SPACING.sm) / 2);

  const dynamicTruthHint = useMemo(() => {
    if (actor && role) {
      const computed = computeRoleTruthHint({
        match,
        phase,
        actorPlayer: actor,
        actorRole: role,
        allPlayers,
        liveStatusSync,
        selectedTargetIds: selectedPlayerIds,
        locale: 'zh-CN',
      });
      if (computed) return computed;
    }
    return externalTruthHint ?? null;
  }, [
    actor,
    role,
    match,
    phase,
    allPlayers,
    liveStatusSync,
    selectedPlayerIds,
    externalTruthHint,
  ]);

  const rolePool = useMemo(() => {
    const base = useAllOfficialRoles
      ? officialRoleLibrary.listSync('zh-CN')
      : match.script.roles;
    const q = roleQuery.trim().toLowerCase();
    return base.filter((r) => {
      if (roleFactionFilter !== 'all' && r.faction !== roleFactionFilter) {
        return false;
      }
      if (!q) return true;
      const zhName = localizeRoleName(r, 'zh-CN').toLowerCase();
      return (
        zhName.includes(q) ||
        r.name.toLowerCase().includes(q) ||
        r.id.toLowerCase().includes(q)
      );
    });
  }, [useAllOfficialRoles, match.script.roles, roleQuery, roleFactionFilter]);

  const allKnownRoles = useMemo(() => {
    const map = new Map<string, RoleDef>();
    for (const r of officialRoleLibrary.listSync('zh-CN')) map.set(r.id, r);
    for (const r of match.script.roles) map.set(r.id, r);
    return Array.from(map.values());
  }, [match.script.roles]);

  const playerBounds = getPlayerSelectionBounds(suggestion);
  const roleConfig = getRoleSelectionConfig(suggestion);
  const followUpMode = getFollowUpMode(suggestion);
  const act = suggestion.action;

  const actorToken = actor
    ? playerMentionToken(actor.id)
    : actorLabel?.trim() || '说书人';

  const togglePlayer = (playerId: string) => {
    triggerHaptic('selection');
    setSelectedPlayerIds((prev) => {
      if (prev.includes(playerId)) {
        return prev.filter((id) => id !== playerId);
      }
      if (playerBounds.max === 1) {
        return [playerId];
      }
      if (prev.length >= playerBounds.max) {
        return [...prev.slice(1), playerId];
      }
      return [...prev, playerId];
    });
  };

  const toggleRole = (roleId: string) => {
    triggerHaptic('selection');
    setSelectedRoleIds((prev) => {
      if (prev.includes(roleId)) {
        return prev.filter((id) => id !== roleId);
      }
      if (roleConfig.maxRoles === 1) {
        return [roleId];
      }
      if (prev.length >= roleConfig.maxRoles) {
        return [...prev.slice(1), roleId];
      }
      return [...prev, roleId];
    });
  };

  const applyTruthPrefill = () => {
    const prefill = dynamicTruthHint?.prefill;
    if (!prefill) return;
    triggerHaptic('light');
    if (prefill.kind === 'yes-no') {
      setYesNo(prefill.yesNo);
    } else if (prefill.kind === 'number') {
      setNumberVal(prefill.value);
      if (prefill.suffix) setNumberSuffix(prefill.suffix);
    } else if (prefill.kind === 'alignment') {
      setAlignmentVal(prefill.alignment);
      if (prefill.targetPlayerId && playerBounds.needsPlayers) {
        setSelectedPlayerIds([prefill.targetPlayerId]);
      }
    } else if (prefill.kind === 'player-and-role') {
      setSelectedPlayerIds([prefill.playerId]);
      setSelectedRoleIds([prefill.roleId]);
    } else if (prefill.kind === 'roles') {
      setSelectedRoleIds(
        prefill.roleIds.slice(0, Math.max(1, roleConfig.maxRoles)),
      );
    } else if (prefill.kind === 'players') {
      setSelectedPlayerIds(
        prefill.playerIds.slice(0, Math.max(1, playerBounds.max)),
      );
    }
  };

  const buildResult = (): {
    text: string;
    canCommit: boolean;
    statusApply: StatusPatch[];
    missingHint?: string;
  } => {
    const targetTokens = selectedPlayerIds.map((id) => playerMentionToken(id));
    const targetJoined = targetTokens.join(' 与 ');
    const targetList = targetTokens.join('、');
    const roleTokens = selectedRoleIds.map((id) => `@${id}`);
    const roleList = roleTokens.join('、');
    const noteClean = customNote.trim();
    const noteTail = noteClean ? `（${noteClean}）` : '';
    const statusApply: StatusPatch[] = [];

    if (act.kind === 'instant-snippet') {
      const base = act.buildSnippet(actorToken).replace(/[。.]$/, '');
      return {
        text: `${base}${noteTail}。`,
        canCommit: true,
        statusApply,
      };
    }

    if (act.kind === 'custom-quick-action') {
      const rendered = act.template
        .replace(/\{actor\}/g, actorToken)
        .replace(/\{target\}/g, targetList || '目标')
        .replace(/\{role\}/g, roleList || '角色')
        .trim();
      return {
        text: `${rendered || `${actorToken} 执行了「${act.label}」`}${noteTail}。`,
        canCommit: true,
        statusApply,
      };
    }

    if (act.kind === 'choose-players') {
      if (selectedPlayerIds.length < playerBounds.min) {
        return {
          text: `${actorToken} 选择玩家中（已选 ${selectedPlayerIds.length}/${playerBounds.min} 名）...`,
          canCommit: false,
          statusApply,
          missingHint: `请先选择 ${playerBounds.min} 名玩家`,
        };
      }
      const fu = act.followUp;
      if (!fu) {
        const noteText = act.defaultNote ? `，${act.defaultNote}` : '';
        return {
          text: `${actorToken} 选择了 ${targetJoined}${noteText}${noteTail}。`,
          canCommit: true,
          statusApply,
        };
      }
      if (fu.kind === 'learn-yes-no') {
        if (!yesNo) {
          return {
            text: `${actorToken} 查验了 ${targetJoined}，等待点选「是」或「否」...`,
            canCommit: false,
            statusApply,
            missingHint: '请点选「是」或「否」',
          };
        }
        const ynLabel = yesNo === 'yes' ? '是' : '否';
        return {
          text: `${actorToken} 查验了 ${targetJoined}，得知了「${ynLabel}」${noteTail}。`,
          canCommit: true,
          statusApply,
        };
      }
      if (fu.kind === 'learn-number') {
        const cleanNum = numberVal.trim() || '0';
        const suffix = numberSuffix.trim();
        return {
          text: `${actorToken} 选择了 ${targetJoined}，得知数字 ${cleanNum}${suffix ? ` ${suffix}` : ''}${noteTail}。`,
          canCommit: true,
          statusApply,
        };
      }
      if (fu.kind === 'learn-role-of-chosen') {
        if (roleTokens.length === 0) {
          return {
            text: `${actorToken} 查验了 ${targetJoined}，等待选择得知的角色...`,
            canCommit: false,
            statusApply,
            missingHint: '请选择得知的角色',
          };
        }
        return {
          text: `${actorToken} 查验了 ${targetJoined}，得知其为 ${roleTokens[0]}${noteTail}。`,
          canCommit: true,
          statusApply,
        };
      }
      if (fu.kind === 'learn-roles') {
        if (roleTokens.length === 0) {
          return {
            text: `${actorToken} 查验了 ${targetJoined}，等待选择得知的角色...`,
            canCommit: false,
            statusApply,
            missingHint: '请至少选择 1 个角色',
          };
        }
        return {
          text: `${actorToken} 查验了 ${targetJoined}，得知角色为 ${roleList}${noteTail}。`,
          canCommit: true,
          statusApply,
        };
      }
      if (fu.kind === 'learn-alignment') {
        if (!alignmentVal) {
          return {
            text: `${actorToken} 查验了 ${targetJoined}，等待选择阵营结果...`,
            canCommit: false,
            statusApply,
            missingHint: '请选择「善良」或「邪恶」',
          };
        }
        return {
          text: `${actorToken} 查验了 ${targetJoined}，得知其为${alignmentVal === 'good' ? '善良' : '邪恶'}阵营${noteTail}。`,
          canCommit: true,
          statusApply,
        };
      }
      if (fu.kind === 'target-poisoned') {
        if (applyEffect) {
          for (const pid of selectedPlayerIds) {
            statusApply.push({ playerId: pid, statusId: 'poisoned', op: 'add' });
          }
          return {
            text: `${actorToken} 选择了 ${targetList}，${targetList} 中毒了${noteTail}。`,
            canCommit: true,
            statusApply,
          };
        }
        return {
          text: `${actorToken} 选择了 ${targetList}（未生效中毒）${noteTail}。`,
          canCommit: true,
          statusApply,
        };
      }
      if (fu.kind === 'target-drunk') {
        if (applyEffect) {
          for (const pid of selectedPlayerIds) {
            statusApply.push({ playerId: pid, statusId: 'drunk', op: 'add' });
          }
          return {
            text: `${actorToken} 选择了 ${targetList}，${targetList} 醉酒了${noteTail}。`,
            canCommit: true,
            statusApply,
          };
        }
        return {
          text: `${actorToken} 选择了 ${targetList}（未生效醉酒）${noteTail}。`,
          canCommit: true,
          statusApply,
        };
      }
      if (fu.kind === 'target-died') {
        if (applyEffect) {
          for (const pid of selectedPlayerIds) {
            statusApply.push({ playerId: pid, statusId: 'dead', op: 'add' });
          }
          return {
            text: `${actorToken} 选择了 ${targetList}，${targetList} 死亡了${noteTail}。`,
            canCommit: true,
            statusApply,
          };
        }
        return {
          text: `${actorToken} 选择了 ${targetList}（未造成死亡）${noteTail}。`,
          canCommit: true,
          statusApply,
        };
      }
      if (fu.kind === 'target-revived') {
        if (applyEffect) {
          for (const pid of selectedPlayerIds) {
            statusApply.push({ playerId: pid, statusId: 'dead', op: 'remove' });
          }
          return {
            text: `${actorToken} 选择了 ${targetList}，${targetList} 复活了${noteTail}。`,
            canCommit: true,
            statusApply,
          };
        }
        return {
          text: `${actorToken} 选择了 ${targetList}（未能复活）${noteTail}。`,
          canCommit: true,
          statusApply,
        };
      }
      if (fu.kind === 'actor-died') {
        if (applyEffect && actor) {
          statusApply.push({ playerId: actor.id, statusId: 'dead', op: 'add' });
          return {
            text: `${actorToken} 选择了 ${targetList}，${actorToken} 死亡了${noteTail}。`,
            canCommit: true,
            statusApply,
          };
        }
        return {
          text: `${actorToken} 选择了 ${targetList}${noteTail}。`,
          canCommit: true,
          statusApply,
        };
      }
      if (fu.kind === 'fanggu-kill') {
        if (fangGuJump) {
          if (actor) {
            statusApply.push({
              playerId: actor.id,
              statusId: 'dead',
              op: 'add',
            });
          }
          return {
            text: `${actorToken} 袭击了外来者 ${targetList}，${targetList} 变为邪恶的 @fanggu，${actorToken} 死亡了${noteTail}。`,
            canCommit: true,
            statusApply,
          };
        }
        if (applyEffect) {
          for (const pid of selectedPlayerIds) {
            statusApply.push({ playerId: pid, statusId: 'dead', op: 'add' });
          }
          return {
            text: `${actorToken} 选择击杀了 ${targetList}，${targetList} 死亡了${noteTail}。`,
            canCommit: true,
            statusApply,
          };
        }
        return {
          text: `${actorToken} 选择袭击了 ${targetList}（未造成死亡）${noteTail}。`,
          canCommit: true,
          statusApply,
        };
      }
      if (fu.kind === 'custom-effect') {
        if (applyEffect) {
          const effectText = buildCustomEffectSnippet(fu, {
            actorToken,
            targetTokens,
            locale: 'zh-CN',
          });
          return {
            text: `${actorToken} 选择了 ${targetList}${effectText ? `，${effectText}` : ''}${noteTail}。`,
            canCommit: true,
            statusApply,
          };
        }
        return {
          text: `${actorToken} 选择了 ${targetList}${noteTail}。`,
          canCommit: true,
          statusApply,
        };
      }
    }

    if (act.kind === 'learn-yes-no') {
      if (!yesNo) {
        return {
          text: `${actorToken} 发动「${suggestion.label}」，等待点选「是」或「否」...`,
          canCommit: false,
          statusApply,
          missingHint: '请点选「是」或「否」',
        };
      }
      return {
        text: `${actorToken} 得知了「${yesNo === 'yes' ? '是' : '否'}」${noteTail}。`,
        canCommit: true,
        statusApply,
      };
    }

    if (act.kind === 'learn-number') {
      const cleanNum = numberVal.trim() || '0';
      const suffix = numberSuffix.trim();
      return {
        text: `${actorToken} 得知场上有 ${cleanNum}${suffix ? ` ${suffix}` : ''}${noteTail}。`,
        canCommit: true,
        statusApply,
      };
    }

    if (act.kind === 'learn-alignment') {
      if (!alignmentVal) {
        return {
          text: `${actorToken} 等待选择得知的阵营...`,
          canCommit: false,
          statusApply,
          missingHint: '请选择「善良」或「邪恶」',
        };
      }
      return {
        text: `${actorToken} 得知阵营为${alignmentVal === 'good' ? '善良' : '邪恶'}${noteTail}。`,
        canCommit: true,
        statusApply,
      };
    }

    if (act.kind === 'learn-two-players-role') {
      if (selectedPlayerIds.length < 2 || roleTokens.length < 1) {
        return {
          text: `${actorToken} 得知两名玩家之一是某角色（请选择 2 名玩家与 1 个角色）...`,
          canCommit: false,
          statusApply,
          missingHint: '请选择 2 名玩家和 1 个角色',
        };
      }
      return {
        text: `${actorToken} 得知了 ${targetTokens[0]} 或 ${targetTokens[1]} 中有一名 ${roleTokens[0]}${noteTail}。`,
        canCommit: true,
        statusApply,
      };
    }

    if (act.kind === 'learn-player-is-role') {
      if (selectedPlayerIds.length < 1 || roleTokens.length < 1) {
        return {
          text: `${actorToken} 得知某玩家是某角色（请选择 1 名玩家与 1 个角色）...`,
          canCommit: false,
          statusApply,
          missingHint: '请选择 1 名玩家和 1 个角色',
        };
      }
      return {
        text: `${actorToken} 得知了 ${targetTokens[0]} 是 ${roleTokens[0]}${noteTail}。`,
        canCommit: true,
        statusApply,
      };
    }

    if (act.kind === 'learn-players') {
      if (selectedPlayerIds.length < 1) {
        return {
          text: `${actorToken} 得知了玩家（请至少选择 1 名玩家）...`,
          canCommit: false,
          statusApply,
          missingHint: '请至少选择 1 名玩家',
        };
      }
      const tail = act.defaultNote ? `（${act.defaultNote}）` : '';
      return {
        text: `${actorToken} 得知了 ${targetList}${tail}${noteTail}。`,
        canCommit: true,
        statusApply,
      };
    }

    if (act.kind === 'learn-roles') {
      if (roleTokens.length < 1) {
        return {
          text: `${actorToken} 得知了角色（请至少选择 1 个角色）...`,
          canCommit: false,
          statusApply,
          missingHint: '请至少选择 1 个角色',
        };
      }
      return {
        text: `${actorToken} 得知了角色 ${roleList}${noteTail}。`,
        canCommit: true,
        statusApply,
      };
    }

    if (act.kind === 'choose-role') {
      if (roleTokens.length < 1) {
        return {
          text: `${actorToken} 选择角色（请选择 1 个角色）...`,
          canCommit: false,
          statusApply,
          missingHint: '请选择 1 个角色',
        };
      }
      const verb = act.gainAbilityAfter
        ? `选择并获得了 ${roleTokens[0]} 的能力`
        : `选择了 ${roleTokens[0]}`;
      return {
        text: `${actorToken} ${verb}${noteTail}。`,
        canCommit: true,
        statusApply,
      };
    }

    if (act.kind === 'choose-player-and-role') {
      if (selectedPlayerIds.length < 1 || roleTokens.length < 1) {
        return {
          text: `${actorToken} 选择玩家与角色（请选择 1 名玩家与 1 个角色）...`,
          canCommit: false,
          statusApply,
          missingHint: '请选择 1 名玩家和 1 个角色',
        };
      }
      if (act.followUp === 'target-mad-about-role') {
        statusApply.push({
          playerId: selectedPlayerIds[0]!,
          statusId: 'mad',
          op: 'add',
        });
        return {
          text: `${actorToken} 选择了 ${targetTokens[0]}，使其对 ${roleTokens[0]} 疯狂${noteTail}。`,
          canCommit: true,
          statusApply,
        };
      }
      if (act.followUp === 'target-role-change') {
        return {
          text: `${actorToken} 将 ${targetTokens[0]} 变为了 ${roleTokens[0]}${noteTail}。`,
          canCommit: true,
          statusApply,
        };
      }
      return {
        text: `${actorToken} 选择了 ${targetTokens[0]} 并猜测其为 ${roleTokens[0]}${noteTail}。`,
        canCommit: true,
        statusApply,
      };
    }

    if (act.kind === 'mad') {
      if (actor) {
        statusApply.push({ playerId: actor.id, statusId: 'mad', op: 'add' });
      }
      return {
        text:
          roleTokens.length > 0
            ? `${actorToken} 对 ${roleTokens[0]} 陷入疯狂${noteTail}。`
            : `${actorToken} 陷入了疯狂状态${noteTail}。`,
        canCommit: true,
        statusApply,
      };
    }

    if (act.kind === 'role-change') {
      if (roleTokens.length < 1) {
        return {
          text: `${actorToken} 角色变更（请选择新角色）...`,
          canCommit: false,
          statusApply,
          missingHint: '请选择新角色',
        };
      }
      return {
        text: `${actorToken} 变为了 ${roleTokens[0]}${noteTail}。`,
        canCommit: true,
        statusApply,
      };
    }

    if (act.kind === 'gain-ability') {
      if (roleTokens.length < 1) {
        return {
          text: `${actorToken} 获得能力（请选择角色）...`,
          canCommit: false,
          statusApply,
          missingHint: '请选择获得能力的角色',
        };
      }
      return {
        text: `${actorToken} 获得了 ${roleTokens[0]} 的能力${noteTail}。`,
        canCommit: true,
        statusApply,
      };
    }

    return {
      text: `${actorToken} 执行了「${suggestion.label}」${noteTail}。`,
      canCommit: true,
      statusApply,
    };
  };

  const result = buildResult();

  const statusToggleLabel = (() => {
    if (act.kind !== 'choose-players' || !act.followUp) return '';
    switch (act.followUp.kind) {
      case 'target-poisoned':
        return '同步将目标标记为「中毒」';
      case 'target-drunk':
        return '同步将目标标记为「醉酒」';
      case 'target-died':
        return '同步将目标标记为「死亡」';
      case 'target-revived':
        return '同步将目标移除「死亡」状态';
      case 'actor-died':
        return '同步将行动者标记为「死亡」';
      default:
        return '';
    }
  })();

  const handleCommit = () => {
    if (!result.canCommit || submittingRef.current) return;
    submittingRef.current = true;
    let committed = false;
    try {
      onCommit(result.text, {
        actorPlayerIds: actor ? [actor.id] : undefined,
        targetPlayerIds:
          selectedPlayerIds.length > 0 ? selectedPlayerIds : undefined,
        statusApply:
          result.statusApply.length > 0 ? result.statusApply : undefined,
        payload: {
          quickActionId: suggestion.id,
          ...(selectedRoleIds.length > 0 ? { selectedRoleIds } : {}),
          ...(yesNo ? { yesNo } : {}),
        },
        roleId: selectedRoleIds[0],
      });
      committed = true;
      onClose();
    } finally {
      if (!committed) {
        submittingRef.current = false;
      }
    }
  };

  const hasInterference = Boolean(
    dynamicTruthHint && dynamicTruthHint.interferenceWarnings.length > 0,
  );
  const isSearchingRoles = roleQuery.trim().length > 0;
  const visibleRoles =
    isSearchingRoles || showAllRoles
      ? rolePool
      : rolePool.slice(0, INITIAL_ROLE_LIMIT);
  const hiddenRoleCount = rolePool.length - visibleRoles.length;

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={
        Platform.OS === 'android' ? Math.max(insets.top, 24) : 0
      }
      style={styles.keyboardWrap}
    >
      <View testID="ability-action-sheet" style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={handleRequestClose} />
        <View
          style={[
            styles.sheetCard,
            { maxWidth: sheetMaxWidth, maxHeight: sheetMaxHeight },
          ]}
        >
          {/* Compact Sheet Header */}
          <View style={styles.header}>
            <View style={styles.headerTexts}>
              <Text style={styles.headerTitle} numberOfLines={1}>
                {suggestion.label}
              </Text>
              <Text style={styles.headerSub} numberOfLines={1}>
                {actor
                  ? `${actor.seatIndex + 1}号·${actor.name}${role ? ` · ${localizeRoleName(role, 'zh-CN')}` : ''}`
                  : `${actorLabel ?? '说书人'}${role ? ` · ${localizeRoleName(role, 'zh-CN')}` : ''}`}
              </Text>
            </View>
            <Pressable
              testID="ability-sheet-close"
              accessibilityRole="button"
              accessibilityLabel="关闭能力录入"
              onPress={handleRequestClose}
              style={({ pressed }) => [
                styles.closeBtn,
                pressed ? styles.pressed : null,
              ]}
            >
              <X size={18} strokeWidth={1.6} color={COLORS.silver} />
            </Pressable>
          </View>

          {showDiscardConfirm && isDirty ? (
            <View testID="modal-discard-confirm" style={styles.discardBar}>
              <Text style={styles.discardBarText}>
                有未提交的备注内容，确定放弃并关闭？
              </Text>
              <View style={styles.discardActions}>
                <Pressable
                  testID="modal-discard-keep-btn"
                  accessibilityRole="button"
                  onPress={() => setShowDiscardConfirm(false)}
                  style={({ pressed }) => [
                    styles.discardKeepBtn,
                    pressed ? styles.pressed : null,
                  ]}
                >
                  <Text style={styles.discardKeepText}>继续编辑</Text>
                </Pressable>
                <Pressable
                  testID="modal-discard-confirm-btn"
                  accessibilityRole="button"
                  onPress={onClose}
                  style={({ pressed }) => [
                    styles.discardConfirmBtn,
                    pressed ? styles.pressed : null,
                  ]}
                >
                  <Text style={styles.discardConfirmText}>放弃关闭</Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          {/* Compact Truth Hint + Live Log Preview (quiet left hairline blocks) */}
          <View style={styles.topStickySection}>
            {dynamicTruthHint ? (
              <View
                testID="ability-truth-hint"
                style={[
                  styles.truthRailBlock,
                  hasInterference ? styles.truthRailBlockWarn : null,
                ]}
              >
                <View style={styles.truthTopRow}>
                  <Text style={styles.truthLabel}>魔典真值</Text>
                  {dynamicTruthHint.prefill ? (
                    <Pressable
                      testID="ability-prefill-truth-btn"
                      hitSlop={HIT_SLOP_SM}
                      onPress={applyTruthPrefill}
                      style={({ pressed }) => [
                        styles.prefillBtn,
                        pressed ? styles.pressed : null,
                      ]}
                    >
                      <Text style={styles.prefillBtnText}>填入真值</Text>
                    </Pressable>
                  ) : null}
                </View>
                <Text style={styles.truthSummary} numberOfLines={2}>
                  {dynamicTruthHint.summary}
                </Text>
                {dynamicTruthHint.detail ? (
                  <Text style={styles.truthDetail} numberOfLines={1}>
                    {dynamicTruthHint.detail}
                  </Text>
                ) : null}
              </View>
            ) : null}

            <View testID="ability-preview-box" style={styles.previewRailBlock}>
              <PreviewRichText
                text={result.text}
                players={allPlayers}
                roles={allKnownRoles}
              />
            </View>
          </View>

          <ScrollView
            style={styles.bodyScroll}
            contentContainerStyle={styles.bodyScrollContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {/* Step 1: Compact Seat Selection Grid */}
            {playerBounds.needsPlayers ? (
              <View style={styles.sectionBlock}>
                <View style={styles.sectionHeader}>
                  <Text style={[TYPOGRAPHY.overline, styles.tabularText]}>
                    选择目标玩家（{selectedPlayerIds.length}/{playerBounds.max}）
                  </Text>
                  {selectedPlayerIds.length > 0 ? (
                    <Pressable
                      hitSlop={HIT_SLOP_SM}
                      onPress={() => {
                        triggerHaptic('selection');
                        setSelectedPlayerIds([]);
                      }}
                      style={({ pressed }) => [
                        styles.inlineTextBtn,
                        pressed ? styles.pressed : null,
                      ]}
                    >
                      <Text style={styles.clearLink}>清空</Text>
                    </Pressable>
                  ) : null}
                </View>

                <View style={styles.seatGrid}>
                  {allPlayers.map((p) => {
                    const isPicked = selectedPlayerIds.includes(p.id);
                    const resolved = resolveSeatRoles(
                      p,
                      match.script.roles,
                      'zh-CN',
                    );
                    const live = liveStatusSync.byPlayerId.get(p.id);
                    return (
                      <Pressable
                        key={p.id}
                        testID={`ability-seat-${p.id}`}
                        accessibilityRole="button"
                        accessibilityState={{ selected: isPicked }}
                        onPress={() => togglePlayer(p.id)}
                        style={({ pressed }) => [
                          styles.seatChip,
                          { width: seatChipWidth },
                          isPicked ? styles.seatChipActive : null,
                          live?.dead ? styles.seatChipDead : null,
                          pressed ? styles.pressed : null,
                        ]}
                      >
                        <View style={styles.seatChipTop}>
                          <Text
                            style={[
                              styles.seatChipNum,
                              isPicked ? styles.seatChipNumActive : null,
                            ]}
                            numberOfLines={1}
                          >
                            {p.seatIndex + 1}号 {p.name}
                          </Text>
                          {isPicked ? (
                            <Check
                              size={12}
                              strokeWidth={1.6}
                              color={COLORS.klein}
                            />
                          ) : null}
                        </View>
                        <Text
                          style={[
                            styles.seatChipRole,
                            {
                              color: getFactionColor(resolved.trueRole?.faction),
                            },
                          ]}
                          numberOfLines={1}
                        >
                          {resolved.mainRole?.name ?? '未指派'}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}

            {/* Step 2: Yes / No */}
            {followUpMode === 'yes-no' ? (
              <View style={styles.sectionBlock}>
                <Text style={TYPOGRAPHY.overline}>得知结果（是 / 否）</Text>
                <View style={styles.binaryRow}>
                  <Pressable
                    testID="ability-yes-btn"
                    accessibilityRole="button"
                    accessibilityState={{ selected: yesNo === 'yes' }}
                    onPress={() => {
                      triggerHaptic('selection');
                      setYesNo('yes');
                    }}
                    style={({ pressed }) => [
                      styles.binaryBtn,
                      yesNo === 'yes' ? styles.binaryBtnYesActive : null,
                      pressed ? styles.pressed : null,
                    ]}
                  >
                    <Text
                      style={[
                        styles.binaryBtnText,
                        yesNo === 'yes' ? styles.binaryBtnTextYesActive : null,
                      ]}
                    >
                      是
                    </Text>
                  </Pressable>
                  <Pressable
                    testID="ability-no-btn"
                    accessibilityRole="button"
                    accessibilityState={{ selected: yesNo === 'no' }}
                    onPress={() => {
                      triggerHaptic('selection');
                      setYesNo('no');
                    }}
                    style={({ pressed }) => [
                      styles.binaryBtn,
                      yesNo === 'no' ? styles.binaryBtnNoActive : null,
                      pressed ? styles.pressed : null,
                    ]}
                  >
                    <Text
                      style={[
                        styles.binaryBtnText,
                        yesNo === 'no' ? styles.binaryBtnTextNoActive : null,
                      ]}
                    >
                      否
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : null}

            {/* Step 2b: Number */}
            {followUpMode === 'number' ? (
              <View style={styles.sectionBlock}>
                <Text style={TYPOGRAPHY.overline}>得知数字与量词</Text>
                <View style={styles.numQuickRow}>
                  {NUMBER_QUICK_OPTIONS.map((n) => {
                    const active = numberVal === n;
                    return (
                      <Pressable
                        key={n}
                        testID={`ability-num-${n}`}
                        hitSlop={HIT_SLOP_SM}
                        onPress={() => {
                          triggerHaptic('selection');
                          setNumberVal(n);
                        }}
                        style={({ pressed }) => [
                          styles.numPill,
                          active ? styles.numPillActive : null,
                          pressed ? styles.pressed : null,
                        ]}
                      >
                        <Text
                          style={[
                            styles.numPillText,
                            active ? styles.numPillTextActive : null,
                          ]}
                        >
                          {n}
                        </Text>
                      </Pressable>
                    );
                  })}
                  <TextInput
                    testID="ability-num-input"
                    value={numberVal}
                    onChangeText={setNumberVal}
                    keyboardType="numeric"
                    placeholder="自填"
                    placeholderTextColor={COLORS.inkMuted}
                    style={styles.numInput}
                  />
                </View>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={styles.chipRow}
                >
                  {NUMBER_SUFFIX_OPTIONS.map((suf) => {
                    const active = numberSuffix === suf;
                    return (
                      <Pressable
                        key={suf || 'none'}
                        hitSlop={HIT_SLOP_SM}
                        onPress={() => {
                          triggerHaptic('selection');
                          setNumberSuffix(suf);
                        }}
                        style={({ pressed }) => [
                          styles.filterChip,
                          active ? styles.filterChipActive : null,
                          pressed ? styles.pressed : null,
                        ]}
                      >
                        <Text
                          style={[
                            styles.filterChipText,
                            active ? styles.filterChipTextActive : null,
                          ]}
                        >
                          {suf || '仅数字'}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>
            ) : null}

            {/* Step 2c: Alignment */}
            {followUpMode === 'alignment' ? (
              <View style={styles.sectionBlock}>
                <Text style={TYPOGRAPHY.overline}>得知阵营</Text>
                <View style={styles.binaryRow}>
                  <Pressable
                    testID="ability-align-good"
                    onPress={() => {
                      triggerHaptic('selection');
                      setAlignmentVal('good');
                    }}
                    style={({ pressed }) => [
                      styles.binaryBtn,
                      alignmentVal === 'good'
                        ? styles.binaryBtnGoodActive
                        : null,
                      pressed ? styles.pressed : null,
                    ]}
                  >
                    <Text
                      style={[
                        styles.binaryBtnText,
                        alignmentVal === 'good' ? { color: COLORS.good } : null,
                      ]}
                    >
                      善良阵营
                    </Text>
                  </Pressable>
                  <Pressable
                    testID="ability-align-evil"
                    onPress={() => {
                      triggerHaptic('selection');
                      setAlignmentVal('evil');
                    }}
                    style={({ pressed }) => [
                      styles.binaryBtn,
                      alignmentVal === 'evil'
                        ? styles.binaryBtnEvilActive
                        : null,
                      pressed ? styles.pressed : null,
                    ]}
                  >
                    <Text
                      style={[
                        styles.binaryBtnText,
                        alignmentVal === 'evil' ? { color: COLORS.evil } : null,
                      ]}
                    >
                      邪恶阵营
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : null}

            {/* Step 2d: Status / Custom Effect / Fang Gu Toggle */}
            {followUpMode === 'status-toggle' ? (
              <Pressable
                testID="ability-effect-toggle"
                onPress={() => {
                  triggerHaptic('selection');
                  setApplyEffect((prev) => !prev);
                }}
                style={({ pressed }) => [
                  styles.effectToggleRow,
                  pressed ? styles.pressed : null,
                ]}
              >
                <View
                  style={[
                    styles.checkSquare,
                    applyEffect ? styles.checkSquareActive : null,
                  ]}
                >
                  {applyEffect ? (
                    <Check size={12} strokeWidth={1.6} color="#FFFFFF" />
                  ) : null}
                </View>
                <Text style={styles.effectToggleText}>{statusToggleLabel}</Text>
              </Pressable>
            ) : null}

            {followUpMode === 'custom-effect' &&
            act.kind === 'choose-players' &&
            act.followUp?.kind === 'custom-effect' ? (
              <Pressable
                testID="ability-custom-effect-toggle"
                onPress={() => {
                  triggerHaptic('selection');
                  setApplyEffect((prev) => !prev);
                }}
                style={({ pressed }) => [
                  styles.effectToggleRow,
                  pressed ? styles.pressed : null,
                ]}
              >
                <View
                  style={[
                    styles.checkSquare,
                    applyEffect ? styles.checkSquareActive : null,
                  ]}
                >
                  {applyEffect ? (
                    <Check size={12} strokeWidth={1.6} color="#FFFFFF" />
                  ) : null}
                </View>
                <Text style={styles.effectToggleText}>
                  {act.followUp.checkboxLabel}
                </Text>
              </Pressable>
            ) : null}

            {followUpMode === 'fanggu-kill' ? (
              <View style={styles.fangGuBox}>
                <Pressable
                  testID="ability-fanggu-kill-toggle"
                  onPress={() => {
                    triggerHaptic('selection');
                    setApplyEffect((prev) => !prev);
                    setFangGuJump(false);
                  }}
                  style={({ pressed }) => [
                    styles.effectToggleRow,
                    pressed ? styles.pressed : null,
                  ]}
                >
                  <View
                    style={[
                      styles.checkSquare,
                      applyEffect && !fangGuJump
                        ? styles.checkSquareActive
                        : null,
                    ]}
                  >
                    {applyEffect && !fangGuJump ? (
                      <Check size={12} strokeWidth={1.6} color="#FFFFFF" />
                    ) : null}
                  </View>
                  <Text style={styles.effectToggleText}>
                    常规击杀目标（目标死亡）
                  </Text>
                </Pressable>
                <Pressable
                  testID="ability-fanggu-jump-toggle"
                  onPress={() => {
                    triggerHaptic('selection');
                    setFangGuJump((prev) => !prev);
                  }}
                  style={({ pressed }) => [
                    styles.effectToggleRow,
                    pressed ? styles.pressed : null,
                  ]}
                >
                  <View
                    style={[
                      styles.checkSquare,
                      fangGuJump ? styles.checkSquareActive : null,
                    ]}
                  >
                    {fangGuJump ? (
                      <Check size={12} strokeWidth={1.6} color="#FFFFFF" />
                    ) : null}
                  </View>
                  <Text style={styles.effectToggleText}>
                    命中外来者触发方古跳车（自身死亡、目标成为方古）
                  </Text>
                </Pressable>
              </View>
            ) : null}

            {/* Step 3: Role Picker */}
            {roleConfig.needsRole ? (
              <View style={styles.sectionBlock}>
                <View style={styles.sectionHeader}>
                  <Text style={[TYPOGRAPHY.overline, styles.tabularText]}>
                    选择角色（{selectedRoleIds.length}/{roleConfig.maxRoles}
                    {roleConfig.optional ? '，可选' : ''}）
                  </Text>
                  <Pressable
                    hitSlop={HIT_SLOP_SM}
                    onPress={() => {
                      triggerHaptic('selection');
                      setUseAllOfficialRoles((prev) => !prev);
                      setShowAllRoles(false);
                    }}
                    style={({ pressed }) => [
                      styles.inlineTextBtn,
                      pressed ? styles.pressed : null,
                    ]}
                  >
                    <Text style={styles.poolToggleText}>
                      {useAllOfficialRoles ? '切回本局剧本' : '205官方库'}
                    </Text>
                  </Pressable>
                </View>

                <View style={styles.searchBox}>
                  <Search size={14} strokeWidth={1.6} color={COLORS.inkMuted} />
                  <TextInput
                    testID="ability-role-search"
                    value={roleQuery}
                    onChangeText={setRoleQuery}
                    placeholder="搜索全部角色名称..."
                    placeholderTextColor={COLORS.inkMuted}
                    style={styles.searchInput}
                  />
                  {roleQuery ? (
                    <Pressable
                      hitSlop={HIT_SLOP_SM}
                      onPress={() => {
                        triggerHaptic('selection');
                        setRoleQuery('');
                      }}
                      style={styles.clearSearchBtn}
                    >
                      <X size={14} strokeWidth={1.6} color={COLORS.inkMuted} />
                    </Pressable>
                  ) : null}
                </View>

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={styles.chipRow}
                >
                  {FACTION_FILTER_OPTIONS.map((opt) => {
                    const active = roleFactionFilter === opt.id;
                    return (
                      <Pressable
                        key={opt.id}
                        hitSlop={HIT_SLOP_SM}
                        onPress={() => {
                          triggerHaptic('selection');
                          setRoleFactionFilter(opt.id);
                          setShowAllRoles(false);
                        }}
                        style={({ pressed }) => [
                          styles.filterChip,
                          active ? styles.filterChipActive : null,
                          pressed ? styles.pressed : null,
                        ]}
                      >
                        <Text
                          style={[
                            styles.filterChipText,
                            active ? styles.filterChipTextActive : null,
                          ]}
                        >
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                <View style={styles.roleGrid}>
                  {visibleRoles.map((r) => {
                    const isPicked = selectedRoleIds.includes(r.id);
                    const zhName = localizeRoleName(r, 'zh-CN');
                    return (
                      <Pressable
                        key={r.id}
                        testID={`ability-role-${r.id}`}
                        onPress={() => toggleRole(r.id)}
                        style={({ pressed }) => [
                          styles.roleChip,
                          { width: roleChipWidth },
                          isPicked ? styles.roleChipActive : null,
                          pressed ? styles.pressed : null,
                        ]}
                      >
                        <RoleMedallion
                          size={26}
                          roleName={zhName}
                          faction={r.faction}
                          imageUrl={r.imageUrl}
                          selected={isPicked}
                          onDarkDial={false}
                        />
                        <View style={styles.roleChipTexts}>
                          <Text
                            style={[
                              styles.roleChipName,
                              { color: getFactionColor(r.faction) },
                            ]}
                            numberOfLines={1}
                          >
                            {zhName}
                          </Text>
                          <Text style={styles.roleChipFaction}>
                            {getFactionLabel(r.faction)}
                          </Text>
                        </View>
                      </Pressable>
                    );
                  })}
                </View>

                {hiddenRoleCount > 0 ? (
                  <Pressable
                    testID="ability-role-expand-all"
                    onPress={() => {
                      triggerHaptic('selection');
                      setShowAllRoles(true);
                    }}
                    style={({ pressed }) => [
                      styles.expandAllBtn,
                      pressed ? styles.pressed : null,
                    ]}
                  >
                    <Text style={styles.expandAllBtnText}>
                      显示全部 {rolePool.length} 个角色
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}

            {/* Optional Custom Note */}
            <View style={styles.sectionBlock}>
              <Text style={TYPOGRAPHY.overline}>补充备注（可选）</Text>
              <TextInput
                testID="ability-note-input"
                value={customNote}
                onChangeText={(text) => {
                  setShowDiscardConfirm(false);
                  setCustomNote(text);
                }}
                placeholder="例如：因中毒给出假信息 / 红鲱鱼判定..."
                placeholderTextColor={COLORS.inkMuted}
                style={styles.noteInput}
              />
            </View>
          </ScrollView>

          {/* Footer Commit Button */}
          <View
            style={[
              styles.footer,
              { paddingBottom: Math.max(insets.bottom, SPACING.md) },
            ]}
          >
            {result.missingHint ? (
              <Text style={styles.missingHintText}>{result.missingHint}</Text>
            ) : null}
            <WaxSealButton
              testID="ability-step-commit"
              label="确认写入日志"
              variant={
                result.statusApply.some(
                  (patch) => patch.statusId === 'dead' && patch.op === 'add',
                )
                  ? 'danger'
                  : 'klein'
              }
              fullWidth
              disabled={!result.canCommit}
              onPress={handleCommit}
            />
          </View>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  keyboardWrap: {
    flex: 1,
  },
  backdrop: {
    flex: 1,
    backgroundColor: COLORS.scrim,
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  sheetCard: {
    width: '100%',
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: RADII.sm,
    borderTopRightRadius: RADII.sm,
    borderWidth: 1.5,
    borderBottomWidth: 0,
    borderColor: COLORS.ink,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    paddingLeft: SPACING.lg,
    paddingRight: SPACING.sm,
    paddingVertical: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  headerTexts: {
    flex: 1,
    gap: 2,
  },
  headerTitle: {
    fontFamily: FONTS.display,
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.ink,
  },
  headerSub: {
    fontFamily: FONTS.body,
    fontSize: 11,
    color: COLORS.inkSecondary,
    fontVariant: ['tabular-nums'],
  },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: RADII.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topStickySection: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    gap: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
  },
  truthRailBlock: {
    borderLeftWidth: 2,
    borderLeftColor: COLORS.ink,
    paddingLeft: SPACING.md,
    gap: SPACING.xs,
  },
  truthRailBlockWarn: {
    borderLeftColor: COLORS.drunk,
  },
  truthTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  truthLabel: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.ink,
  },
  prefillBtn: {
    paddingHorizontal: SPACING.sm,
    minHeight: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.xs,
    backgroundColor: COLORS.kleinTint,
    borderWidth: 1,
    borderColor: COLORS.klein,
  },
  prefillBtnText: {
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.klein,
  },
  truthSummary: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 18,
    fontWeight: '500',
    color: COLORS.ink,
  },
  truthDetail: {
    fontFamily: FONTS.body,
    fontSize: 11,
    lineHeight: 16,
    color: COLORS.inkSecondary,
  },
  previewRailBlock: {
    borderLeftWidth: 2,
    borderLeftColor: COLORS.klein,
    paddingLeft: SPACING.md,
    paddingVertical: 2,
  },
  previewText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.ink,
  },
  previewTokenBold: {
    fontWeight: '600',
  },
  bodyScroll: {
    flexShrink: 1,
  },
  bodyScrollContent: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    gap: SPACING.md,
  },
  sectionBlock: {
    gap: SPACING.sm,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  tabularText: {
    fontVariant: ['tabular-nums'],
  },
  inlineTextBtn: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: SPACING.xs,
  },
  clearLink: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.klein,
  },
  seatGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  seatChip: {
    minHeight: 44,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    justifyContent: 'center',
    gap: 2,
  },
  seatChipActive: {
    backgroundColor: COLORS.kleinTint,
    borderColor: COLORS.klein,
  },
  seatChipDead: {
    opacity: 0.56,
  },
  seatChipTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  seatChipNum: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 11,
    fontWeight: '500',
    color: COLORS.ink,
    fontVariant: ['tabular-nums'],
  },
  seatChipNumActive: {
    color: COLORS.klein,
    fontWeight: '600',
  },
  seatChipRole: {
    fontFamily: FONTS.body,
    fontSize: 10,
    fontWeight: '500',
  },
  binaryRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  binaryBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  binaryBtnYesActive: {
    backgroundColor: COLORS.kleinTint,
    borderColor: COLORS.klein,
  },
  binaryBtnNoActive: {
    backgroundColor: COLORS.elevated,
    borderColor: COLORS.ink,
  },
  binaryBtnGoodActive: {
    backgroundColor: COLORS.kleinTint,
    borderColor: COLORS.good,
  },
  binaryBtnEvilActive: {
    backgroundColor: COLORS.crimsonTint,
    borderColor: COLORS.evil,
  },
  binaryBtnText: {
    fontFamily: FONTS.display,
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.ink,
  },
  binaryBtnTextYesActive: {
    color: COLORS.klein,
  },
  binaryBtnTextNoActive: {
    color: COLORS.ink,
  },
  numQuickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  numPill: {
    width: 40,
    height: 40,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  numPillActive: {
    backgroundColor: COLORS.kleinTint,
    borderColor: COLORS.klein,
  },
  numPillText: {
    fontFamily: FONTS.mono,
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.ink,
    fontVariant: ['tabular-nums'],
  },
  numPillTextActive: {
    color: COLORS.klein,
  },
  numInput: {
    flex: 1,
    height: 40,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    color: COLORS.ink,
    fontFamily: FONTS.mono,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  chipRow: {
    gap: SPACING.sm,
  },
  filterChip: {
    paddingHorizontal: SPACING.md,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  filterChipActive: {
    backgroundColor: COLORS.kleinTint,
    borderColor: COLORS.klein,
  },
  filterChipText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.inkSecondary,
  },
  filterChipTextActive: {
    color: COLORS.klein,
    fontWeight: '600',
  },
  effectToggleRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    paddingVertical: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
  },
  checkSquare: {
    width: 20,
    height: 20,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.lineStrong,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkSquareActive: {
    backgroundColor: COLORS.klein,
    borderColor: COLORS.klein,
  },
  effectToggleText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.ink,
  },
  fangGuBox: {
    gap: SPACING.xs,
  },
  poolToggleText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.klein,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingLeft: SPACING.md,
    paddingRight: SPACING.xs,
    minHeight: 40,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  searchInput: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 13,
    color: COLORS.ink,
  },
  clearSearchBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roleGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  roleChip: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.sm,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  roleChipActive: {
    backgroundColor: COLORS.kleinTint,
    borderColor: COLORS.klein,
  },
  roleChipTexts: {
    flex: 1,
    gap: 2,
  },
  roleChipName: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
  },
  roleChipFaction: {
    fontFamily: FONTS.body,
    fontSize: 10,
    color: COLORS.inkSecondary,
  },
  expandAllBtn: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.kleinHairline,
  },
  expandAllBtnText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.klein,
    fontVariant: ['tabular-nums'],
  },
  noteInput: {
    height: 40,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    color: COLORS.ink,
    fontFamily: FONTS.body,
    fontSize: 13,
  },
  footer: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.sm,
    paddingBottom: SPACING.md,
    gap: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
  },
  missingHintText: {
    fontFamily: FONTS.body,
    fontSize: 11,
    color: COLORS.inkSecondary,
  },
  discardBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    backgroundColor: COLORS.crimsonTint,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.crimson,
  },
  discardBarText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.ink,
  },
  discardActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  discardKeepBtn: {
    minHeight: 34,
    paddingHorizontal: SPACING.sm,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  discardKeepText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.ink,
  },
  discardConfirmBtn: {
    minHeight: 34,
    paddingHorizontal: SPACING.sm,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.crimson,
    alignItems: 'center',
    justifyContent: 'center',
  },
  discardConfirmText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  pressed: {
    opacity: 0.72,
  },
});
