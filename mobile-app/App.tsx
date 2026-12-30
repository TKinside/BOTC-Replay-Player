import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  Dimensions,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  SafeAreaProvider,
  SafeAreaView,
  initialWindowMetrics,
  useSafeAreaInsets,
  type Metrics,
} from 'react-native-safe-area-context';
import { Check, KeyRound, ShieldAlert, X } from 'lucide-react-native';
import { AppErrorBoundary } from './src/components/AppErrorBoundary';
import {
  fetchSharedLink,
  verifySharedLinkPasscode,
} from './src/api/mobileApiClient';
import {
  parseMobileDeepLink,
  type MobileDeepLinkTarget,
} from './src/core/deepLinks';
import {
  buildNonSampleIdsUpdatedAt,
  cancelLocalPrewarm,
  clearAllStatsCaches,
  prewarmStatsInBackground,
} from './src/core/statsPreloadCache';
import {
  SAMPLE_MATCH_META_KEY,
  localizeScriptName,
  type Match,
  type SavedCustomScript,
  type ScriptSnapshot,
} from './src/core/sharedEngine';
import {
  CelestialBackdrop,
  GhostActionButton,
  GothicBottomBar,
  WaxSealButton,
  type GothicTabKey,
} from './src/components/TarotPrimitives';
import { HorologicalIntroCurtain } from './src/components/HorologicalIntroCurtain';
import { NewMatchModal } from './src/components/NewMatchModal';
import { LongImageExportModal } from './src/components/LongImageExportModal';
import { ScriptLibraryModal } from './src/components/ScriptLibraryModal';
import { AiImportModal } from './src/components/AiImportModal';
import {
  PREVIEW_ACTIVE_MATCH,
  PREVIEW_FORTUNE_TELLER_SEAT_ID,
} from './src/data/previewFixtures';
import {
  HorologyReveal,
  resolveIntroMode,
  useReducedMotionPref,
  type HorologyIntroMode,
} from './src/motion/horologyMotion';
import { HomeGrimoireScreen } from './src/screens/HomeGrimoireScreen';
import {
  MatchGrimoireScreen,
  type DrawerSnap,
} from './src/screens/MatchGrimoireScreen';
import { ReplayGrimoireScreen } from './src/screens/ReplayGrimoireScreen';
import { PublicPlazaScreen } from './src/screens/PublicPlazaScreen';
import { StatsLeaderboardScreen } from './src/screens/StatsLeaderboardScreen';
import { ProfileSettingsScreen } from './src/screens/ProfileSettingsScreen';
import { authSyncStore, useAuthSync } from './src/storage/authSyncStore';
import { mobileMatchStore, useMobileMatches } from './src/storage/matchStore';
import {
  mobileSettingsStore,
  useMobileSettings,
} from './src/storage/mobileSettingsStore';
import { COLORS, FONTS, RADII, SPACING } from './src/theme/gothicTarot';

type AppRoute =
  | 'home'
  | 'editor'
  | 'editor-card'
  | 'replay'
  | 'plaza'
  | 'stats'
  | 'profile';

type ScriptLibraryInitialTab = 'custom' | 'official' | 'import';

interface PendingNewMatchScript {
  id?: string;
  snapshot: ScriptSnapshot;
  customScript?: SavedCustomScript;
}

interface InitialLocationState {
  route: AppRoute;
  openExportModal: boolean;
  openNewMatchModal: boolean;
  openScriptLibraryModal: boolean;
  openAiImportModal: boolean;
  forceIntroFull: boolean;
  forcedIntroProgress: number | null;
  skipIntro: boolean;
  initialDeepLink: MobileDeepLinkTarget | null;
}

interface DeepLinkBannerState {
  kind: 'loading' | 'success' | 'error';
  message: string;
}

function cloneMatchForLocalFolio(source: Match): Match {
  const now = new Date().toISOString();
  const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const cloned = JSON.parse(JSON.stringify(source)) as Match;
  const baseTitle =
    cloned.title?.trim() || localizeScriptName(cloned.script, 'zh-CN');
  const nextTitle = baseTitle.endsWith('（副本）')
    ? baseTitle
    : `${baseTitle}（副本）`;
  const nextMeta = cloned.meta ? { ...cloned.meta } : undefined;
  if (nextMeta && SAMPLE_MATCH_META_KEY in nextMeta) {
    delete nextMeta[SAMPLE_MATCH_META_KEY];
  }
  return {
    ...cloned,
    id: `match-copy-${suffix}`,
    title: nextTitle,
    createdAt: now,
    updatedAt: now,
    ...(nextMeta ? { meta: nextMeta } : {}),
  };
}

interface SharePasscodeModalState {
  slug: string;
  title: string;
  scriptName: string;
  authorName: string;
  passcode: string;
  submitting: boolean;
  error: string | null;
}

function readInitialStateFromLocation(): InitialLocationState {
  if (Platform.OS !== 'web' || typeof window === 'undefined') {
    return {
      route: 'home',
      openExportModal: false,
      openNewMatchModal: false,
      openScriptLibraryModal: false,
      openAiImportModal: false,
      forceIntroFull: false,
      forcedIntroProgress: null,
      skipIntro: false,
      initialDeepLink: null,
    };
  }
  const params = new URLSearchParams(window.location.search);
  const screen = params.get('screen')?.trim().toLowerCase() ?? '';
  const introFlag = params.get('intro')?.trim().toLowerCase();
  const forceIntroFull = introFlag === '1' || introFlag === 'true';
  const initialDeepLink =
    parseMobileDeepLink(window.location.href) ??
    parseMobileDeepLink(window.location.search);

  const rawProgress = params.get('introProgress');
  let forcedIntroProgress: number | null = null;
  if (rawProgress !== null && rawProgress.trim().length > 0) {
    const parsed = Number(rawProgress);
    if (Number.isFinite(parsed)) {
      forcedIntroProgress = Math.max(0, Math.min(1, parsed));
    }
  }

  let route: AppRoute = 'home';
  let openExportModal = false;
  let openNewMatchModal = false;
  let openScriptLibraryModal = false;
  let openAiImportModal = false;
  let isNonHomeDirectScreen = false;

  switch (screen) {
    case 'home':
      route = 'home';
      break;
    case 'editor':
      route = 'editor';
      isNonHomeDirectScreen = true;
      break;
    case 'editor-card':
      route = 'editor-card';
      isNonHomeDirectScreen = true;
      break;
    case 'replay':
      route = 'replay';
      isNonHomeDirectScreen = true;
      break;
    case 'export':
      route = 'editor';
      openExportModal = true;
      isNonHomeDirectScreen = true;
      break;
    case 'new-match':
      route = 'home';
      openNewMatchModal = true;
      isNonHomeDirectScreen = true;
      break;
    case 'scripts':
      route = 'home';
      openScriptLibraryModal = true;
      isNonHomeDirectScreen = true;
      break;
    case 'ai-import':
      route = 'home';
      openAiImportModal = true;
      isNonHomeDirectScreen = true;
      break;
    case 'plaza':
      route = 'plaza';
      isNonHomeDirectScreen = true;
      break;
    case 'stats':
      route = 'stats';
      isNonHomeDirectScreen = true;
      break;
    case 'profile':
      route = 'profile';
      isNonHomeDirectScreen = true;
      break;
    default:
      route = 'home';
      break;
  }

  if (initialDeepLink) {
    isNonHomeDirectScreen = true;
    if (initialDeepLink.kind === 'profile') {
      route = 'plaza';
    }
  }

  const skipIntro =
    isNonHomeDirectScreen && !forceIntroFull && forcedIntroProgress === null;

  return {
    route,
    openExportModal,
    openNewMatchModal,
    openScriptLibraryModal,
    openAiImportModal,
    forceIntroFull,
    forcedIntroProgress,
    skipIntro,
    initialDeepLink,
  };
}

function deriveHomeSyncStatusLabel(authSync: ReturnType<typeof useAuthSync>): string {
  if (authSync.authenticated && authSync.user) {
    if (authSync.syncState === 'syncing') return '同步中';
    if (authSync.pendingChangesCount > 0) {
      return authSync.syncState === 'offline' ? '离线待同步' : '待同步';
    }
    if (authSync.syncState === 'synced') return '云端已同步';
    if (authSync.syncState === 'offline') return '离线';
    return '云端已登录';
  }
  return authSync.syncState === 'offline' ? '离线手札' : '本地手札';
}

function getSafeInitialMetrics(): Metrics {
  if (initialWindowMetrics) {
    return initialWindowMetrics;
  }
  const win = Dimensions.get('window');
  return {
    frame: {
      x: 0,
      y: 0,
      width: win.width > 0 ? win.width : 390,
      height: win.height > 0 ? win.height : 844,
    },
    insets: {
      top: Platform.OS === 'android' ? (StatusBar.currentHeight ?? 24) : 0,
      left: 0,
      right: 0,
      bottom: 0,
    },
  };
}

function MobileAppShell({
  forceSkipIntro = false,
}: {
  forceSkipIntro?: boolean;
}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const initialLocation = useMemo(() => readInitialStateFromLocation(), []);
  const reducedMotion = useReducedMotionPref();
  const {
    summaries,
    customScripts,
    activeMatchId,
    initialized: matchesInitialized,
    getMatch,
    readMatchTransient,
  } = useMobileMatches(mobileMatchStore);
  const authSync = useAuthSync(authSyncStore);
  const settings = useMobileSettings(mobileSettingsStore);
  const authInitPromiseRef = useRef<Promise<unknown> | null>(null);
  const deepLinkSeqRef = useRef<number>(0);
  const openMatchSeqRef = useRef<number>(0);
  const openingMatchIdRef = useRef<string | null>(null);
  const routeStackRef = useRef<AppRoute[]>([]);

  const ensureAuthReady = useCallback(async () => {
    if (authSyncStore.getSnapshot().initialized) {
      return;
    }
    if (!authInitPromiseRef.current) {
      authInitPromiseRef.current = authSyncStore.initialize().catch((err) => {
        authInitPromiseRef.current = null;
        throw err;
      });
    }
    await authInitPromiseRef.current;
  }, []);

  useEffect(() => {
    void mobileSettingsStore.initialize().catch(() => {
      // Fallback to default settings if preference read fails transiently.
    });
  }, []);

  useEffect(() => {
    authSyncStore.setAutoSyncEnabled(settings.autoSyncEnabled);
  }, [settings.autoSyncEnabled]);

  useEffect(() => {
    void ensureAuthReady().catch(() => {
      // Transient auth init failure remains retryable on next action.
    });
  }, [ensureAuthReady]);

  useEffect(() => {
    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void authSyncStore.syncOnForeground();
      }
    });

    const hasWebLifecycle =
      Platform.OS === 'web' &&
      typeof document !== 'undefined' &&
      typeof window !== 'undefined';

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void authSyncStore.syncOnForeground();
      }
    };
    const handleOnline = () => {
      void authSyncStore.syncOnReconnect();
    };

    if (hasWebLifecycle) {
      document.addEventListener('visibilitychange', handleVisibilityChange);
      window.addEventListener('online', handleOnline);
    }

    return () => {
      appStateSub.remove();
      if (hasWebLifecycle) {
        document.removeEventListener(
          'visibilitychange',
          handleVisibilityChange,
        );
        window.removeEventListener('online', handleOnline);
      }
    };
  }, []);

  const [introMode] = useState<HorologyIntroMode>(() => {
    if (forceSkipIntro) {
      return 'instant';
    }
    if (initialLocation.forcedIntroProgress !== null) {
      return 'full';
    }
    return resolveIntroMode({
      forceFull: initialLocation.forceIntroFull,
      skip: initialLocation.skipIntro,
      reducedMotion,
    });
  });
  const effectiveIntroMode: HorologyIntroMode =
    initialLocation.forcedIntroProgress !== null
      ? 'full'
      : forceSkipIntro || reducedMotion || initialLocation.skipIntro
        ? 'instant'
        : initialLocation.forceIntroFull
          ? 'full'
          : settings.introAnimationMode === 'off'
            ? 'instant'
            : settings.introAnimationMode === 'quick'
              ? 'quick'
              : introMode;
  const [introVisible, setIntroVisible] = useState<boolean>(
    () =>
      !forceSkipIntro &&
      (initialLocation.forcedIntroProgress !== null || introMode !== 'instant'),
  );

  const isSignedInForStats = Boolean(authSync.user && authSync.sessionToken);
  const statsAuthScopeKey =
    isSignedInForStats && authSync.user
      ? `${authSync.serverBaseUrl}::${authSync.user.id}`
      : 'guest';
  const prevStatsAuthScopeRef = useRef<string | null>(null);

  const nonSampleSummaries = useMemo(
    () => summaries.filter((s) => !s.isSample),
    [summaries],
  );
  const nonSampleIdsUpdatedAt = useMemo(
    () => buildNonSampleIdsUpdatedAt(nonSampleSummaries),
    [nonSampleSummaries],
  );
  const nonSampleSummaryIds = useMemo(
    () => nonSampleSummaries.map((s) => s.id),
    [nonSampleSummaries],
  );

  useEffect(() => {
    if (!authSync.initialized) {
      return;
    }
    if (
      prevStatsAuthScopeRef.current !== null &&
      prevStatsAuthScopeRef.current !== statsAuthScopeKey
    ) {
      clearAllStatsCaches();
      cancelLocalPrewarm();
    }
    prevStatsAuthScopeRef.current = statsAuthScopeKey;
  }, [authSync.initialized, statsAuthScopeKey]);

  useEffect(() => {
    if (settings.initialized && !settings.preloadStatsInBackground) {
      cancelLocalPrewarm();
    }
  }, [settings.initialized, settings.preloadStatsInBackground]);

  useEffect(() => {
    if (
      introVisible ||
      !authSync.initialized ||
      !settings.initialized ||
      !settings.preloadStatsInBackground
    ) {
      return undefined;
    }

    const timer = setTimeout(() => {
      void prewarmStatsInBackground({
        serverBaseUrl: authSync.serverBaseUrl,
        userId: authSync.user?.id ?? null,
        token: authSync.sessionToken ?? null,
        timeRange: 'all',
        local: matchesInitialized
          ? {
              authScopeKey: statsAuthScopeKey,
              localReloadNonce: 0,
              nonSampleIdsUpdatedAt,
              summaryIds: nonSampleSummaryIds,
              loadMatch: readMatchTransient,
            }
          : null,
      });
    }, 180);

    return () => {
      clearTimeout(timer);
    };
  }, [
    authSync.initialized,
    authSync.serverBaseUrl,
    authSync.sessionToken,
    authSync.user?.id,
    introVisible,
    matchesInitialized,
    nonSampleIdsUpdatedAt,
    nonSampleSummaryIds,
    readMatchTransient,
    settings.initialized,
    settings.preloadStatsInBackground,
    statsAuthScopeKey,
  ]);

  const isDirectWebPreviewMatchRoute =
    Platform.OS === 'web' &&
    (initialLocation.route === 'editor' ||
      initialLocation.route === 'editor-card' ||
      initialLocation.route === 'replay' ||
      initialLocation.openExportModal);
  const initialPreviewFallback = isDirectWebPreviewMatchRoute
    ? PREVIEW_ACTIVE_MATCH
    : null;

  const [route, setRoute] = useState<AppRoute>(initialLocation.route);
  const [activeMatch, setActiveMatch] = useState<Match | null>(
    initialPreviewFallback,
  );
  const [editorMatch, setEditorMatch] = useState<Match | null>(
    initialPreviewFallback,
  );
  const [replayMatch, setReplayMatch] = useState<Match | null>(
    initialPreviewFallback,
  );
  const [exportMatch, setExportMatch] = useState<Match | null>(
    initialPreviewFallback,
  );
  const routeRef = useRef<AppRoute>(route);
  const editorMatchRef = useRef<Match | null>(editorMatch);
  const replayMatchRef = useRef<Match | null>(replayMatch);
  const exportMatchRef = useRef<Match | null>(exportMatch);

  useEffect(() => {
    routeRef.current = route;
    editorMatchRef.current = editorMatch;
    replayMatchRef.current = replayMatch;
    exportMatchRef.current = exportMatch;
  }, [editorMatch, exportMatch, replayMatch, route]);

  useEffect(() => {
    return mobileMatchStore.onMutation((event) => {
      if (event.kind === 'match-saved' || event.kind === 'match-deleted') {
        cancelLocalPrewarm();
      }
      if (event.kind !== 'match-deleted') return;
      const deletedId = event.id;
      setActiveMatch((prev) => (prev?.id === deletedId ? null : prev));
      if (editorMatchRef.current?.id === deletedId) {
        editorMatchRef.current = null;
        setEditorMatch(null);
        if (
          routeRef.current === 'editor' ||
          routeRef.current === 'editor-card'
        ) {
          routeStackRef.current = [];
          setRoute('home');
        }
      }
      if (replayMatchRef.current?.id === deletedId) {
        replayMatchRef.current = null;
        setReplayMatch(null);
        if (routeRef.current === 'replay') {
          routeStackRef.current = [];
          setRoute('home');
        }
      }
      if (exportMatchRef.current?.id === deletedId) {
        exportMatchRef.current = null;
        setExportMatch(null);
        setExportModalOpen(false);
      }
    });
  }, []);
  const [editorInstanceKey, setEditorInstanceKey] = useState<number>(1);
  const [editorInitialSnap, setEditorInitialSnap] =
    useState<DrawerSnap>('half');
  const [editorInitialSeatId, setEditorInitialSeatId] = useState<string | null>(
    initialLocation.route === 'editor-card'
      ? PREVIEW_FORTUNE_TELLER_SEAT_ID
      : null,
  );
  const [newMatchModalOpen, setNewMatchModalOpen] = useState<boolean>(
    initialLocation.openNewMatchModal,
  );
  const [pendingNewMatchScript, setPendingNewMatchScript] =
    useState<PendingNewMatchScript | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState<boolean>(
    initialLocation.openExportModal,
  );
  const [scriptLibraryOpen, setScriptLibraryOpen] = useState<boolean>(
    initialLocation.openScriptLibraryModal,
  );
  const [scriptLibraryInitialTab, setScriptLibraryInitialTab] =
    useState<ScriptLibraryInitialTab>('custom');
  const [aiImportOpen, setAiImportOpen] = useState<boolean>(
    initialLocation.openAiImportModal,
  );
  const [plazaInitialQuery, setPlazaInitialQuery] = useState<string>(
    initialLocation.initialDeepLink?.kind === 'profile'
      ? initialLocation.initialDeepLink.handle
      : '',
  );
  const [deepLinkBanner, setDeepLinkBanner] =
    useState<DeepLinkBannerState | null>(null);
  const [passcodeModal, setPasscodeModal] =
    useState<SharePasscodeModalState | null>(null);

  // Hydrate persisted active match from local storage; explicitly clear when empty.
  const targetMatchId = activeMatchId ?? summaries[0]?.id ?? null;
  const targetMatchUpdatedAt = useMemo(
    () =>
      targetMatchId
        ? (summaries.find((s) => s.id === targetMatchId)?.updatedAt ?? null)
        : null,
    [summaries, targetMatchId],
  );

  useEffect(() => {
    let cancelled = false;
    if (!targetMatchId) {
      if (!isDirectWebPreviewMatchRoute) {
        void Promise.resolve().then(() => {
          if (cancelled) return;
          setActiveMatch(null);
          if (!exportModalOpen) {
            setExportMatch(null);
          }
        });
      }
      return () => {
        cancelled = true;
      };
    }
    void getMatch(targetMatchId).then((loaded) => {
      if (cancelled || !loaded) return;
      setActiveMatch(loaded);
      setEditorMatch((prev) =>
        prev && prev.id === loaded.id && prev.updatedAt < loaded.updatedAt
          ? loaded
          : prev,
      );
      setReplayMatch((prev) =>
        prev && prev.id === loaded.id && prev.updatedAt < loaded.updatedAt
          ? loaded
          : prev,
      );
      setExportMatch((prev) =>
        prev && prev.id === loaded.id && prev.updatedAt < loaded.updatedAt
          ? loaded
          : prev,
      );
    });
    return () => {
      cancelled = true;
    };
  }, [
    targetMatchId,
    targetMatchUpdatedAt,
    getMatch,
    exportModalOpen,
    isDirectWebPreviewMatchRoute,
  ]);

  const isDesktopPreview = Platform.OS === 'web' && width > 480;
  const isEditorRoute = route === 'editor' || route === 'editor-card';
  const isFullScreenRoute = isEditorRoute || route === 'replay';

  const activeTab: GothicTabKey = newMatchModalOpen
    ? 'new'
    : route === 'plaza'
      ? 'plaza'
      : route === 'stats'
        ? 'leaderboard'
        : route === 'profile'
          ? 'profile'
          : 'folio';

  const homeSyncStatusLabel = deriveHomeSyncStatusLabel(authSync);

  const invalidateInFlightOpens = useCallback(() => {
    deepLinkSeqRef.current += 1;
    openMatchSeqRef.current += 1;
    openingMatchIdRef.current = null;
    setDeepLinkBanner(null);
  }, []);

  const handleNavigateBack = useCallback(() => {
    const stack = routeStackRef.current;
    while (stack.length > 0) {
      const prev = stack.pop()!;
      if (
        (prev === 'editor' || prev === 'editor-card') &&
        !editorMatchRef.current
      ) {
        continue;
      }
      setRoute(prev);
      return;
    }
    setRoute('home');
  }, []);

  const openMatchInEditor = useCallback(
    (
      match: Match,
      options?: {
        from?: 'home' | 'plaza';
        snap?: DrawerSnap;
        seatId?: string | null;
      },
    ) => {
      openMatchSeqRef.current += 1;
      openingMatchIdRef.current = null;
      routeStackRef.current = [options?.from ?? 'home'];
      setActiveMatch(match);
      setEditorMatch(match);
      setExportMatch(match);
      setEditorInitialSnap(options?.snap ?? 'half');
      setEditorInitialSeatId(options?.seatId ?? null);
      setEditorInstanceKey((k) => k + 1);
      setRoute(options?.seatId ? 'editor-card' : 'editor');
      void mobileMatchStore.setActiveMatchId(match.id);
    },
    [],
  );

  const openMatchInReplay = useCallback(
    (match: Match, from: 'home' | 'plaza' | 'editor' = 'home') => {
      openMatchSeqRef.current += 1;
      openingMatchIdRef.current = null;
      if (from === 'editor') {
        routeStackRef.current = [...routeStackRef.current, 'editor'];
      } else {
        routeStackRef.current = [from];
      }
      setReplayMatch(match);
      setExportMatch(match);
      setRoute('replay');
    },
    [],
  );

  const handleDeepLinkTarget = useCallback(
    async (target: MobileDeepLinkTarget) => {
      if (target.kind === 'profile') {
        deepLinkSeqRef.current += 1;
        setDeepLinkBanner(null);
        setPasscodeModal(null);
        setPlazaInitialQuery(target.handle);
        setRoute('plaza');
        if (initialLocation.forcedIntroProgress === null) {
          setIntroVisible(false);
        }
        return;
      }

      const seq = deepLinkSeqRef.current + 1;
      deepLinkSeqRef.current = seq;
      setPasscodeModal(null);
      setDeepLinkBanner({
        kind: 'loading',
        message: '正在读取分享复盘…',
      });

      try {
        await ensureAuthReady();
        if (deepLinkSeqRef.current !== seq) return;
        const { serverBaseUrl, sessionToken } = authSyncStore.getSnapshot();
        const res = await fetchSharedLink(
          serverBaseUrl,
          target.slug,
          sessionToken,
        );
        if (deepLinkSeqRef.current !== seq) return;

        if (res.locked) {
          setDeepLinkBanner(null);
          if (initialLocation.forcedIntroProgress === null) {
            setIntroVisible(false);
          }
          setPasscodeModal({
            slug: res.share.slug || target.slug,
            title:
              res.share.title?.trim() || res.share.scriptName || '加密复盘手札',
            scriptName: res.share.scriptName,
            authorName:
              res.share.author.displayName?.trim() ||
              `@${res.share.author.handle}`,
            passcode: '',
            submitting: false,
            error: null,
          });
          return;
        }

        if (res.match) {
          setDeepLinkBanner(null);
          setPasscodeModal(null);
          if (initialLocation.forcedIntroProgress === null) {
            setIntroVisible(false);
          }
          openMatchInReplay(res.match, 'home');
          return;
        }

        if (res.script) {
          setDeepLinkBanner({
            kind: 'error',
            message: `该分享链接为剧本档案（${res.share.scriptName}），当前仅支持直接打开复盘对局。`,
          });
          return;
        }

        setDeepLinkBanner({
          kind: 'error',
          message: '分享内容缺少可打开的复盘数据。',
        });
      } catch (err) {
        if (deepLinkSeqRef.current !== seq) return;
        setDeepLinkBanner({
          kind: 'error',
          message:
            err instanceof Error
              ? err.message
              : '读取分享链接失败，请检查网络或链接有效性。',
        });
      }
    },
    [
      ensureAuthReady,
      initialLocation.forcedIntroProgress,
      openMatchInReplay,
    ],
  );

  useEffect(() => {
    let cancelled = false;

    if (initialLocation.initialDeepLink) {
      if (initialLocation.initialDeepLink.kind === 'share') {
        void handleDeepLinkTarget(initialLocation.initialDeepLink);
      }
    } else {
      void Linking.getInitialURL()
        .then((initialUrl) => {
          if (cancelled || !initialUrl) return;
          const target = parseMobileDeepLink(initialUrl);
          if (target) {
            void handleDeepLinkTarget(target);
          }
        })
        .catch(() => {
          // Ignore environments where Linking.getInitialURL is unavailable.
        });
    }

    const subscription = Linking.addEventListener('url', ({ url }) => {
      const target = parseMobileDeepLink(url);
      if (target) {
        void handleDeepLinkTarget(target);
      }
    });

    return () => {
      cancelled = true;
      subscription.remove();
    };
  }, [handleDeepLinkTarget, initialLocation.initialDeepLink]);

  const handleVerifySharePasscode = async () => {
    if (!passcodeModal || passcodeModal.submitting) return;
    const trimmedPasscode = passcodeModal.passcode.trim();
    if (!trimmedPasscode) {
      setPasscodeModal((prev) =>
        prev ? { ...prev, error: '请输入访问口令' } : null,
      );
      return;
    }

    const seq = deepLinkSeqRef.current;
    const targetSlug = passcodeModal.slug;
    setPasscodeModal((prev) =>
      prev ? { ...prev, submitting: true, error: null } : null,
    );

    try {
      await ensureAuthReady();
      if (deepLinkSeqRef.current !== seq) return;
      const { serverBaseUrl } = authSyncStore.getSnapshot();
      const res = await verifySharedLinkPasscode(
        serverBaseUrl,
        targetSlug,
        trimmedPasscode,
      );
      if (deepLinkSeqRef.current !== seq) return;

      if (!res.locked && res.match) {
        setPasscodeModal(null);
        setDeepLinkBanner(null);
        if (initialLocation.forcedIntroProgress === null) {
          setIntroVisible(false);
        }
        openMatchInReplay(res.match, 'home');
        return;
      }

      if (res.locked) {
        setPasscodeModal((prev) =>
          prev
            ? {
                ...prev,
                submitting: false,
                error: '口令校验未通过，请重新输入。',
              }
            : null,
        );
        return;
      }

      setPasscodeModal((prev) =>
        prev
          ? {
              ...prev,
              submitting: false,
              error: '该分享链接不包含可打开的复盘对局。',
            }
          : null,
      );
    } catch (err) {
      if (deepLinkSeqRef.current !== seq) return;
      setPasscodeModal((prev) =>
        prev
          ? {
              ...prev,
              submitting: false,
              error:
                err instanceof Error
                  ? err.message
                  : '口令验证失败，请核对后重试。',
            }
          : null,
      );
    }
  };

  const openExportForMatch = (match: Match) => {
    setExportMatch(match);
    setExportModalOpen(true);
  };

  const openScriptLibrary = (tab: ScriptLibraryInitialTab = 'custom') => {
    setScriptLibraryInitialTab(tab);
    setScriptLibraryOpen(true);
  };

  const handleSaveMatchCopy = useCallback(async (sourceMatch: Match) => {
    try {
      const cloned = cloneMatchForLocalFolio(sourceMatch);
      await mobileMatchStore.saveMatch(cloned);
      setDeepLinkBanner({
        kind: 'success',
        message: `已存为本地副本：${cloned.title ?? cloned.script.name}`,
      });
    } catch (err) {
      setDeepLinkBanner({
        kind: 'error',
        message:
          err instanceof Error ? err.message : '存为本地副本失败，请稍后重试。',
      });
    }
  }, []);

  const handleHomeMatchUpdated = useCallback((updated: Match) => {
    setActiveMatch((prev) => (prev && prev.id === updated.id ? updated : prev));
    setEditorMatch((prev) => (prev && prev.id === updated.id ? updated : prev));
    setReplayMatch((prev) => (prev && prev.id === updated.id ? updated : prev));
    setExportMatch((prev) => (prev && prev.id === updated.id ? updated : prev));
  }, []);

  const handleEditorMatchChange = (next: Match) => {
    setEditorMatch(next);
    setExportMatch(next);
    if (activeMatch && next.id === activeMatch.id) {
      setActiveMatch(next);
    }
    if (replayMatch && next.id === replayMatch.id) {
      setReplayMatch(next);
    }
    void mobileMatchStore.saveMatch(next);
  };

  const handleSelectTab = (tab: GothicTabKey) => {
    invalidateInFlightOpens();
    switch (tab) {
      case 'folio':
        routeStackRef.current = [];
        setRoute('home');
        break;
      case 'plaza':
        routeStackRef.current = [];
        setRoute('plaza');
        break;
      case 'leaderboard':
        routeStackRef.current = [];
        setRoute('stats');
        break;
      case 'profile':
        routeStackRef.current = [];
        setRoute('profile');
        break;
      case 'new':
        setPendingNewMatchScript(null);
        setNewMatchModalOpen(true);
        break;
    }
  };

  // Android hardware back navigation hierarchy:
  // (1) introCurtain -> (2) passcodeModal -> (3) open modals -> (4) full-screen match routes -> (5) non-home tabs -> (6) exit on home
  useEffect(() => {
    if (Platform.OS !== 'android') {
      return undefined;
    }
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (introVisible && initialLocation.forcedIntroProgress === null) {
        setIntroVisible(false);
        return true;
      }
      if (passcodeModal !== null) {
        if (!passcodeModal.submitting) {
          setPasscodeModal(null);
        }
        return true;
      }
      if (exportModalOpen) {
        setExportModalOpen(false);
        return true;
      }
      if (aiImportOpen) {
        setAiImportOpen(false);
        return true;
      }
      if (scriptLibraryOpen) {
        setScriptLibraryOpen(false);
        return true;
      }
      if (newMatchModalOpen) {
        setNewMatchModalOpen(false);
        setPendingNewMatchScript(null);
        return true;
      }
      if (route === 'replay' || route === 'editor' || route === 'editor-card') {
        handleNavigateBack();
        return true;
      }
      if (route === 'plaza' || route === 'stats' || route === 'profile') {
        routeStackRef.current = [];
        setRoute('home');
        return true;
      }
      return false;
    });
    return () => {
      sub.remove();
    };
  }, [
    aiImportOpen,
    exportModalOpen,
    handleNavigateBack,
    initialLocation.forcedIntroProgress,
    introVisible,
    newMatchModalOpen,
    passcodeModal,
    route,
    scriptLibraryOpen,
  ]);

  const handleOpenPlazaMatch = async (matchId: string) => {
    if (openingMatchIdRef.current === matchId) {
      return;
    }
    const seq = openMatchSeqRef.current + 1;
    openMatchSeqRef.current = seq;
    openingMatchIdRef.current = matchId;
    try {
      const stored = await mobileMatchStore.getMatch(matchId);
      if (openMatchSeqRef.current !== seq) return;
      if (stored) {
        openMatchInReplay(stored, 'plaza');
      } else {
        setDeepLinkBanner({
          kind: 'error',
          message: '未能读取该对局记录，可能已被删除或尚未同步到本地。',
        });
      }
    } catch (err) {
      if (openMatchSeqRef.current !== seq) return;
      setDeepLinkBanner({
        kind: 'error',
        message:
          err instanceof Error ? err.message : '读取该对局记录失败，请稍后重试。',
      });
    } finally {
      if (openMatchSeqRef.current === seq) {
        openingMatchIdRef.current = null;
      }
    }
  };

  const handleSelectArchiveMatch = async (matchOrId: Match | string) => {
    if (typeof matchOrId !== 'string') {
      openMatchInEditor(matchOrId, {
        from: 'home',
        snap: 'half',
        seatId: null,
      });
      return;
    }
    if (openingMatchIdRef.current === matchOrId) {
      return;
    }
    const seq = openMatchSeqRef.current + 1;
    openMatchSeqRef.current = seq;
    openingMatchIdRef.current = matchOrId;
    try {
      const stored = await mobileMatchStore.getMatch(matchOrId);
      if (openMatchSeqRef.current !== seq) return;
      if (!stored) {
        setDeepLinkBanner({
          kind: 'error',
          message: '未能从本地手札读取该对局，请稍后重试。',
        });
        return;
      }
      openMatchInEditor(stored, {
        from: 'home',
        snap: 'half',
        seatId: null,
      });
    } catch (err) {
      if (openMatchSeqRef.current !== seq) return;
      setDeepLinkBanner({
        kind: 'error',
        message:
          err instanceof Error ? err.message : '打开本地手札失败，请稍后重试。',
      });
    } finally {
      if (openMatchSeqRef.current === seq) {
        openingMatchIdRef.current = null;
      }
    }
  };

  const screenContent = (
    <View style={styles.phoneCanvas}>
      <StatusBar
        translucent
        backgroundColor="transparent"
        barStyle="dark-content"
      />
      <CelestialBackdrop tone="light" />

      <View style={styles.screenViewport}>
        <HorologyReveal keyTrigger={route} distance={8} style={styles.screenFlex}>
          {route === 'plaza' ? (
            <View style={styles.screenFlex}>
              <PublicPlazaScreen
                initialSearchQuery={plazaInitialQuery}
                onOpenMatch={(id) => void handleOpenPlazaMatch(id)}
                onOpenLiveMatch={(liveMatch) =>
                  openMatchInReplay(liveMatch, 'plaza')
                }
                onRequireLogin={() => setRoute('profile')}
                testID="public-plaza-screen"
              />
            </View>
          ) : route === 'stats' ? (
            <View style={styles.screenFlex}>
              <StatsLeaderboardScreen
                onRequireLogin={() => setRoute('profile')}
                testID="stats-leaderboard-screen"
              />
            </View>
          ) : route === 'replay' && replayMatch ? (
            <SafeAreaView
              style={[styles.screenFlex, styles.dialSafeArea]}
              edges={['top']}
            >
              <ReplayGrimoireScreen
                match={replayMatch}
                onBack={handleNavigateBack}
                onOpenExport={() => openExportForMatch(replayMatch)}
                onSaveCopy={(m) => void handleSaveMatchCopy(m)}
                testID="replay-grimoire-screen"
              />
            </SafeAreaView>
          ) : (
            <SafeAreaView
              style={[
                styles.screenFlex,
                isEditorRoute && editorMatch ? styles.dialSafeArea : null,
              ]}
              edges={['top']}
            >
              {isEditorRoute && editorMatch ? (
                <MatchGrimoireScreen
                  key={editorInstanceKey}
                  match={editorMatch}
                  onChangeMatch={handleEditorMatchChange}
                  onBack={handleNavigateBack}
                  onOpenReplay={() => openMatchInReplay(editorMatch, 'editor')}
                  onOpenExport={() => openExportForMatch(editorMatch)}
                  initialDrawerSnap={editorInitialSnap}
                  initialSelectedSeatId={editorInitialSeatId}
                />
              ) : route === 'profile' ? (
                <ProfileSettingsScreen
                  totalStoredMatches={summaries.length}
                  customScriptCount={customScripts.length}
                  hasActiveMatch={activeMatch !== null}
                  onOpenEditor={() => {
                    if (activeMatch) {
                      openMatchInEditor(activeMatch, {
                        from: 'home',
                        snap: 'half',
                        seatId: null,
                      });
                    } else {
                      setPendingNewMatchScript(null);
                      setNewMatchModalOpen(true);
                    }
                  }}
                  onOpenScriptLibrary={() => openScriptLibrary('custom')}
                  onOpenAiImport={() => setAiImportOpen(true)}
                  onBackupRestored={() => {
                    void mobileMatchStore.refresh();
                  }}
                />
              ) : (
                <HomeGrimoireScreen
                  activeMatch={activeMatch}
                  customScriptCount={customScripts.length}
                  syncStatusLabel={homeSyncStatusLabel}
                  onContinueMatch={(m) =>
                    openMatchInEditor(m, {
                      from: 'home',
                      snap: 'half',
                      seatId: null,
                    })
                  }
                  onOpenReplay={(m) => openMatchInReplay(m, 'home')}
                  onSelectArchiveMatch={(m) => void handleSelectArchiveMatch(m)}
                  onCreateMatch={() => {
                    setPendingNewMatchScript(null);
                    setNewMatchModalOpen(true);
                  }}
                  onOpenAiImport={() => setAiImportOpen(true)}
                  onOpenScriptLibrary={() => openScriptLibrary('custom')}
                  onRequireLogin={() => setRoute('profile')}
                  onMatchUpdated={handleHomeMatchUpdated}
                />
              )}
            </SafeAreaView>
          )}
        </HorologyReveal>
      </View>

      {!isFullScreenRoute ? (
        <GothicBottomBar
          activeTab={activeTab}
          onSelectTab={handleSelectTab}
          onPressNewMatch={() => handleSelectTab('new')}
        />
      ) : null}

      {/* New Match Modal */}
      <NewMatchModal
        visible={newMatchModalOpen}
        customScripts={customScripts}
        store={mobileMatchStore}
        initialSelectedScript={pendingNewMatchScript}
        onOpenScriptLibrary={() => {
          setNewMatchModalOpen(false);
          openScriptLibrary('custom');
        }}
        onClose={() => {
          setNewMatchModalOpen(false);
          setPendingNewMatchScript(null);
        }}
        onCreated={(created) => {
          setNewMatchModalOpen(false);
          setPendingNewMatchScript(null);
          openMatchInEditor(created, {
            from: 'home',
            snap: 'half',
            seatId: null,
          });
        }}
      />

      {/* Script Library Modal */}
      <ScriptLibraryModal
        visible={scriptLibraryOpen}
        customScripts={customScripts}
        store={mobileMatchStore}
        initialTab={scriptLibraryInitialTab}
        onClose={() => setScriptLibraryOpen(false)}
        onUseScript={(script, saved) => {
          setPendingNewMatchScript({
            id: saved?.id ?? script.id,
            snapshot: script,
            customScript: saved,
          });
          setScriptLibraryOpen(false);
          setNewMatchModalOpen(true);
        }}
        onScriptsChanged={() => {
          void mobileMatchStore.listCustomScripts();
        }}
      />

      {/* Album AI Import & JSON Paste Modal */}
      <AiImportModal
        visible={aiImportOpen}
        customScripts={customScripts}
        store={mobileMatchStore}
        serverBaseUrl={authSync.serverBaseUrl}
        authToken={authSync.sessionToken}
        onClose={() => setAiImportOpen(false)}
        onImported={(imported) => {
          setAiImportOpen(false);
          openMatchInEditor(imported, {
            from: 'home',
            snap: 'half',
            seatId: null,
          });
        }}
      />

      {/* Dual-Theme Long Image Export Modal */}
      {exportMatch ? (
        <LongImageExportModal
          visible={exportModalOpen}
          match={exportMatch}
          onClose={() => setExportModalOpen(false)}
        />
      ) : null}

      {/* Deep Link Loading / Error Banner */}
      {deepLinkBanner ? (
        <View
          testID="deeplink-status-banner"
          style={[
            styles.deepLinkBanner,
            { top: Math.max(insets.top, 8) + SPACING.xs },
            deepLinkBanner.kind === 'error'
              ? styles.deepLinkBannerError
              : styles.deepLinkBannerLoading,
          ]}
        >
          {deepLinkBanner.kind === 'loading' ? (
            <ActivityIndicator size="small" color={COLORS.klein} />
          ) : deepLinkBanner.kind === 'success' ? (
            <Check size={16} strokeWidth={1.8} color={COLORS.klein} />
          ) : (
            <ShieldAlert size={16} strokeWidth={1.6} color={COLORS.crimson} />
          )}
          <Text
            style={[
              styles.deepLinkBannerText,
              deepLinkBanner.kind === 'error'
                ? styles.deepLinkBannerTextError
                : null,
            ]}
            numberOfLines={2}
          >
            {deepLinkBanner.message}
          </Text>
          {deepLinkBanner.kind !== 'loading' ? (
            <Pressable
              testID="deeplink-banner-dismiss-btn"
              accessibilityRole="button"
              accessibilityLabel="关闭提示"
              onPress={() => setDeepLinkBanner(null)}
              hitSlop={8}
              style={styles.bannerDismissBtn}
            >
              <X size={16} strokeWidth={1.6} color={COLORS.inkSecondary} />
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {/* Deep Link Passcode Unlock Modal */}
      <Modal
        visible={passcodeModal !== null}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => {
          if (!passcodeModal?.submitting) {
            setPasscodeModal(null);
          }
        }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.passcodeBackdrop}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="关闭口令弹窗"
            style={StyleSheet.absoluteFill}
            onPress={() => {
              if (!passcodeModal?.submitting) {
                setPasscodeModal(null);
              }
            }}
          />
          <View
            testID="deeplink-passcode-modal"
            style={styles.passcodeCard}
          >
            <View pointerEvents="none" style={styles.passcodeDatumBar} />
            <View style={styles.passcodeInner}>
              <View style={styles.passcodeHeader}>
                <View style={styles.passcodeTitleRow}>
                  <KeyRound size={16} strokeWidth={1.6} color={COLORS.klein} />
                  <Text style={styles.passcodeTitle}>口令解锁复盘</Text>
                </View>
                <Pressable
                  testID="deeplink-passcode-close-btn"
                  accessibilityRole="button"
                  accessibilityLabel="关闭口令弹窗"
                  disabled={passcodeModal?.submitting}
                  onPress={() => setPasscodeModal(null)}
                  style={styles.passcodeCloseBtn}
                >
                  <X size={18} strokeWidth={1.6} color={COLORS.inkSecondary} />
                </Pressable>
              </View>

              {passcodeModal ? (
                <View style={styles.passcodeMetaBox}>
                  <Text style={styles.passcodeMetaTitle} numberOfLines={1}>
                    {passcodeModal.title}
                  </Text>
                  <Text style={styles.passcodeMetaSub} numberOfLines={1}>
                    {passcodeModal.scriptName} · {passcodeModal.authorName}
                  </Text>
                </View>
              ) : null}

              <View style={styles.passcodeFieldGroup}>
                <Text style={styles.passcodeFieldLabel}>访问口令</Text>
                <TextInput
                  testID="deeplink-passcode-input"
                  value={passcodeModal?.passcode ?? ''}
                  onChangeText={(text) =>
                    setPasscodeModal((prev) =>
                      prev ? { ...prev, passcode: text, error: null } : null,
                    )
                  }
                  placeholder="请输入 4–32 位分享口令"
                  placeholderTextColor={COLORS.inkMuted}
                  secureTextEntry
                  autoCapitalize="none"
                  autoCorrect={false}
                  editable={!passcodeModal?.submitting}
                  onSubmitEditing={() => void handleVerifySharePasscode()}
                  style={styles.passcodeInput}
                />
              </View>

              {passcodeModal?.error ? (
                <View
                  testID="deeplink-passcode-error"
                  style={styles.passcodeErrorBox}
                >
                  <ShieldAlert
                    size={16}
                    strokeWidth={1.6}
                    color={COLORS.crimson}
                  />
                  <Text style={styles.passcodeErrorText}>
                    {passcodeModal.error}
                  </Text>
                </View>
              ) : null}

              <View style={styles.passcodeActions}>
                <GhostActionButton
                  label="取消"
                  tone="ink"
                  size="sm"
                  disabled={passcodeModal?.submitting}
                  onPress={() => setPasscodeModal(null)}
                />
                <WaxSealButton
                  testID="deeplink-passcode-submit-btn"
                  label={passcodeModal?.submitting ? '验证中…' : '解锁查看'}
                  variant="klein"
                  size="sm"
                  disabled={passcodeModal?.submitting}
                  onPress={() => void handleVerifySharePasscode()}
                  style={styles.passcodeSubmitBtn}
                />
              </View>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Horological Calibration Intro Curtain */}
      <HorologicalIntroCurtain
        visible={introVisible}
        mode={effectiveIntroMode}
        forcedProgress={initialLocation.forcedIntroProgress}
        onDone={() => {
          if (initialLocation.forcedIntroProgress === null) {
            setIntroVisible(false);
          }
        }}
      />
    </View>
  );

  if (isDesktopPreview) {
    const frameHeight = Math.min(844, Math.max(680, height - 28));
    return (
      <View style={styles.desktopStage}>
        <View
          style={[
            styles.desktopPhoneFrame,
            {
              width: 390,
              height: frameHeight,
            },
          ]}
        >
          {screenContent}
        </View>
      </View>
    );
  }

  return <View style={styles.mobileFullBleed}>{screenContent}</View>;
}

export default function App() {
  const [retryNonce, setRetryNonce] = useState(0);
  const [forceSkipIntro, setForceSkipIntro] = useState(false);
  const initialMetrics = useMemo(() => getSafeInitialMetrics(), []);

  return (
    <AppErrorBoundary
      onRetry={() => setRetryNonce((n) => n + 1)}
      onRetrySkipIntro={() => {
        setForceSkipIntro(true);
        setRetryNonce((n) => n + 1);
      }}
    >
      <SafeAreaProvider
        key={retryNonce}
        initialMetrics={initialMetrics}
        style={styles.safeAreaRoot}
      >
        <MobileAppShell forceSkipIntro={forceSkipIntro} />
      </SafeAreaProvider>
    </AppErrorBoundary>
  );
}

const styles = StyleSheet.create({
  safeAreaRoot: {
    flex: 1,
    backgroundColor: COLORS.canvas,
  },
  desktopStage: {
    flex: 1,
    backgroundColor: COLORS.elevated,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
  },
  desktopPhoneFrame: {
    backgroundColor: COLORS.canvas,
    borderRadius: RADII.md,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    overflow: 'hidden',
  },
  mobileFullBleed: {
    flex: 1,
    width: '100%',
    height: '100%',
    backgroundColor: COLORS.canvas,
  },
  phoneCanvas: {
    flex: 1,
    backgroundColor: COLORS.canvas,
    overflow: 'hidden',
    position: 'relative',
  },
  screenViewport: {
    flex: 1,
    overflow: 'hidden',
  },
  screenFlex: {
    flex: 1,
  },
  dialSafeArea: {
    backgroundColor: COLORS.canvas,
  },
  deepLinkBanner: {
    position: 'absolute',
    top: SPACING.md,
    left: SPACING.md,
    right: SPACING.md,
    zIndex: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.ink,
    borderLeftWidth: 3,
    borderRadius: RADII.sm,
  },
  deepLinkBannerLoading: {
    borderLeftColor: COLORS.klein,
  },
  deepLinkBannerError: {
    borderLeftColor: COLORS.crimson,
    borderColor: COLORS.crimson,
  },
  deepLinkBannerText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 18,
    fontWeight: '500',
    color: COLORS.ink,
  },
  deepLinkBannerTextError: {
    color: COLORS.crimson,
  },
  bannerDismissBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  passcodeBackdrop: {
    flex: 1,
    backgroundColor: COLORS.scrim,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.lg,
  },
  passcodeCard: {
    position: 'relative',
    width: '100%',
    maxWidth: 344,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.ink,
    borderRadius: RADII.sm,
    overflow: 'hidden',
  },
  passcodeDatumBar: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 3,
    backgroundColor: COLORS.klein,
  },
  passcodeInner: {
    paddingLeft: SPACING.lg + 4,
    paddingRight: SPACING.lg,
    paddingVertical: SPACING.lg,
    gap: SPACING.md,
  },
  passcodeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  passcodeTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  passcodeCloseBtn: {
    width: 44,
    height: 44,
    marginRight: -SPACING.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  passcodeTitle: {
    fontFamily: FONTS.display,
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.ink,
  },
  passcodeMetaBox: {
    borderLeftWidth: 2,
    borderLeftColor: COLORS.klein,
    backgroundColor: COLORS.elevated,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    gap: SPACING.xs,
  },
  passcodeMetaTitle: {
    fontFamily: FONTS.display,
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.ink,
  },
  passcodeMetaSub: {
    fontFamily: FONTS.body,
    fontSize: 11,
    color: COLORS.inkSecondary,
  },
  passcodeFieldGroup: {
    gap: SPACING.xs,
  },
  passcodeFieldLabel: {
    fontFamily: FONTS.body,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  passcodeInput: {
    minHeight: 44,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.canvas,
    paddingHorizontal: SPACING.md,
    fontFamily: FONTS.body,
    fontSize: 14,
    color: COLORS.ink,
  },
  passcodeErrorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.sm,
    borderLeftWidth: 3,
    borderLeftColor: COLORS.crimson,
    backgroundColor: COLORS.crimsonTint,
    borderRadius: RADII.xs,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.sm,
  },
  passcodeErrorText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.crimson,
  },
  passcodeActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  passcodeSubmitBtn: {
    flex: 1,
  },
});
