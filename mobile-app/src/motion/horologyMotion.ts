import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Platform,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

export const HOROLOGY_EASE_OUT = Easing.bezier(0.22, 1, 0.36, 1);
export const HOROLOGY_EASE_IN = Easing.bezier(0.4, 0, 1, 1);

export const HOROLOGY_DURATION = {
  press: 120,
  exit: 150,
  enter: 220,
  page: 150,
  introFull: 1000,
  introQuick: 150,
} as const;

export const HOROLOGY_SPRINGS = {
  snappy: { stiffness: 450, damping: 32, mass: 0.8 },
  smooth: { stiffness: 320, damping: 30, mass: 1 },
  gentle: { stiffness: 240, damping: 28, mass: 1 },
  mechanical: { stiffness: 380, damping: 24, mass: 0.9 },
} as const;

export const USE_NATIVE_DRIVER = Platform.OS !== 'web';

export const HOROLOGY_INTRO_SESSION_KEY = 'botc_mobile_intro_v1';

export type HorologyIntroMode = 'full' | 'quick' | 'instant';

export interface ResolveIntroModeOptions {
  forceFull?: boolean;
  skip?: boolean;
  reducedMotion?: boolean;
}

let nativeIntroPlayed = false;

function readInitialWebReducedMotion(): boolean {
  if (
    Platform.OS !== 'web' ||
    typeof window === 'undefined' ||
    typeof window.matchMedia !== 'function'
  ) {
    return false;
  }
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/**
 * Subscribes to system reduced-motion preference on both Native and Web.
 * Never performs synchronous setState inside useEffect.
 */
export function useReducedMotionPref(): boolean {
  const [reduced, setReduced] = useState<boolean>(readInitialWebReducedMotion);

  useEffect(() => {
    let active = true;

    if (
      Platform.OS === 'web' &&
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function'
    ) {
      let mediaQuery: MediaQueryList | null = null;
      try {
        mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      } catch {
        mediaQuery = null;
      }
      if (!mediaQuery) return undefined;

      const handleChange = (event: MediaQueryListEvent) => {
        if (active) setReduced(event.matches);
      };

      if (typeof mediaQuery.addEventListener === 'function') {
        mediaQuery.addEventListener('change', handleChange);
        return () => {
          active = false;
          mediaQuery?.removeEventListener('change', handleChange);
        };
      }
      mediaQuery.addListener(handleChange);
      return () => {
        active = false;
        mediaQuery?.removeListener(handleChange);
      };
    }

    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (active) setReduced(Boolean(enabled));
      })
      .catch(() => {});

    const subscription = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      (enabled) => {
        if (active) setReduced(Boolean(enabled));
      },
    );

    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  return reduced;
}

/**
 * Resolves the horological intro lifecycle mode:
 * - 'instant' when skipped or reduced-motion is enabled
 * - 'full' on first visit in a session (or when forceFull is requested)
 * - 'quick' on same-session revisits
 */
export function resolveIntroMode(
  opts?: ResolveIntroModeOptions,
): HorologyIntroMode {
  if (opts?.skip || opts?.reducedMotion) {
    return 'instant';
  }
  if (opts?.forceFull) {
    return 'full';
  }

  if (typeof window !== 'undefined' && typeof window.sessionStorage !== 'undefined') {
    try {
      if (window.sessionStorage.getItem(HOROLOGY_INTRO_SESSION_KEY)) {
        return 'quick';
      }
      window.sessionStorage.setItem(HOROLOGY_INTRO_SESSION_KEY, '1');
      return 'full';
    } catch {
      return 'full';
    }
  }

  if (nativeIntroPlayed) {
    return 'quick';
  }
  nativeIntroPlayed = true;
  return 'full';
}

export interface HorologyRevealProps {
  children: React.ReactNode;
  delay?: number;
  distance?: number;
  style?: StyleProp<ViewStyle>;
  keyTrigger?: string | number;
}

/**
 * 150ms pure GPU opacity + translateY entrance reveal respecting reduced-motion.
 */
export function HorologyReveal({
  children,
  delay = 0,
  distance = 8,
  style,
  keyTrigger,
}: HorologyRevealProps) {
  const reducedMotion = useReducedMotionPref();
  const [opacity] = useState(() => new Animated.Value(1));
  const [translateY] = useState(() => new Animated.Value(0));
  const animRef = useRef<Animated.CompositeAnimation | null>(null);
  const hasMountedRef = useRef(false);

  useEffect(() => {
    animRef.current?.stop();

    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      opacity.setValue(1);
      translateY.setValue(0);
      return undefined;
    }

    if (reducedMotion) {
      opacity.setValue(1);
      translateY.setValue(0);
      return undefined;
    }

    opacity.setValue(0);
    translateY.setValue(distance);

    const failsafeTimer = setTimeout(
      () => {
        opacity.setValue(1);
        translateY.setValue(0);
      },
      HOROLOGY_DURATION.page + delay + 250,
    );

    const anim = Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: HOROLOGY_DURATION.page,
        delay,
        easing: HOROLOGY_EASE_OUT,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(translateY, {
        toValue: 0,
        duration: HOROLOGY_DURATION.page,
        delay,
        easing: HOROLOGY_EASE_OUT,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]);

    animRef.current = anim;
    anim.start(({ finished }) => {
      clearTimeout(failsafeTimer);
      if (!finished) return;
      opacity.setValue(1);
      translateY.setValue(0);
    });

    return () => {
      clearTimeout(failsafeTimer);
      anim.stop();
    };
  }, [delay, distance, keyTrigger, opacity, reducedMotion, translateY]);

  return React.createElement(
    Animated.View,
    {
      style: [
        style,
        {
          opacity,
          transform: [{ translateY }],
        },
      ],
    },
    children,
  );
}

export interface HorologySheetMotionProps {
  visible: boolean;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  onExited?: () => void;
}

const SHEET_ENTER_OFFSET = 24;
const SHEET_EXIT_OFFSET = 18;

/**
 * Interruptible pure-GPU sheet motion: 220ms rise-in / 150ms accelerated exit.
 */
export function HorologySheetMotion({
  visible,
  children,
  style,
  onExited,
}: HorologySheetMotionProps) {
  const reducedMotion = useReducedMotionPref();
  const [rendered, setRendered] = useState<boolean>(visible);
  const [opacity] = useState(() => new Animated.Value(visible ? 1 : 0));
  const [translateY] = useState(
    () => new Animated.Value(visible ? 0 : SHEET_ENTER_OFFSET),
  );
  const animRef = useRef<Animated.CompositeAnimation | null>(null);
  const onExitedRef = useRef(onExited);
  const wasVisibleRef = useRef(visible);

  useEffect(() => {
    onExitedRef.current = onExited;
  }, [onExited]);

  if (visible && !rendered) {
    setRendered(true);
  }

  useEffect(() => {
    animRef.current?.stop();

    if (visible) {
      wasVisibleRef.current = true;

      if (reducedMotion) {
        opacity.setValue(1);
        translateY.setValue(0);
        return undefined;
      }

      const anim = Animated.parallel([
        Animated.timing(opacity, {
          toValue: 1,
          duration: HOROLOGY_DURATION.enter,
          easing: HOROLOGY_EASE_OUT,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(translateY, {
          toValue: 0,
          duration: HOROLOGY_DURATION.enter,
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

    if (!rendered) {
      return undefined;
    }

    if (reducedMotion) {
      opacity.setValue(0);
      translateY.setValue(0);
      let cancelled = false;
      const shouldNotify = wasVisibleRef.current;
      wasVisibleRef.current = false;
      Promise.resolve().then(() => {
        if (cancelled) return;
        setRendered(false);
        if (shouldNotify) {
          onExitedRef.current?.();
        }
      });
      return () => {
        cancelled = true;
      };
    }

    const anim = Animated.parallel([
      Animated.timing(opacity, {
        toValue: 0,
        duration: HOROLOGY_DURATION.exit,
        easing: HOROLOGY_EASE_IN,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(translateY, {
        toValue: SHEET_EXIT_OFFSET,
        duration: HOROLOGY_DURATION.exit,
        easing: HOROLOGY_EASE_IN,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]);

    animRef.current = anim;
    anim.start(({ finished }) => {
      if (!finished) return;
      wasVisibleRef.current = false;
      setRendered(false);
      onExitedRef.current?.();
    });

    return () => {
      anim.stop();
    };
  }, [opacity, reducedMotion, rendered, translateY, visible]);

  if (!rendered && !visible) {
    return null;
  }

  return React.createElement(
    Animated.View,
    {
      pointerEvents: visible ? 'auto' : 'none',
      style: [
        style,
        {
          opacity,
          transform: [{ translateY }],
        },
      ],
    },
    children,
  );
}
