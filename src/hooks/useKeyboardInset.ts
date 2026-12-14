import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  Keyboard,
  LayoutAnimation,
  Platform,
  useWindowDimensions,
  type KeyboardEvent,
  type LayoutChangeEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { computeKeyboardBottomInset } from '@/engines/chatLayout';

export interface UseKeyboardInsetOptions {
  /** True when an ancestor SafeAreaView already applies bottom padding (default true). */
  bottomInsetApplied?: boolean;
  /** Fixed bottom chrome below this container, e.g. bottom tab bar height (default 0). */
  bottomChromeHeight?: number;
  /** Disable keyboard inset calculation (default false). */
  disabled?: boolean;
}

interface KeyboardMetricsState {
  height: number;
  screenY?: number;
}

export function useKeyboardInset(options: UseKeyboardInsetOptions = {}) {
  const {
    bottomInsetApplied = true,
    bottomChromeHeight = 0,
    disabled = false,
  } = options;

  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();

  const [metrics, setMetrics] = useState<KeyboardMetricsState | null>(() => {
    if (disabled) return null;
    try {
      if (typeof Keyboard.isVisible === 'function' && Keyboard.isVisible()) {
        const current = typeof Keyboard.metrics === 'function' ? Keyboard.metrics() : undefined;
        if (current && current.height > 0) {
          return { height: current.height, screenY: current.screenY };
        }
      }
    } catch {
      // Ignore if Keyboard.metrics is unavailable in test/SSR environments
    }
    return null;
  });

  const idleHeightRef = useRef<number>(0);
  const lastWindowHeightRef = useRef<number>(windowHeight);
  const [shrunkByPx, setShrunkByPx] = useState<number>(0);

  if (lastWindowHeightRef.current !== windowHeight) {
    lastWindowHeightRef.current = windowHeight;
    idleHeightRef.current = 0;
  }

  useEffect(() => {
    if (disabled) {
      setMetrics(null);
      setShrunkByPx(0);
      return;
    }

    const animateIfIos = (e?: KeyboardEvent) => {
      if (Platform.OS !== 'ios' || !e || !e.duration || e.duration <= 0) return;
      const duration = Math.max(10, e.duration);
      const animType = e.easing ? LayoutAnimation.Types[e.easing] || 'keyboard' : 'keyboard';
      LayoutAnimation.configureNext({
        duration,
        update: { duration, type: animType },
      });
    };

    const onShow = (e: KeyboardEvent) => {
      const h = e?.endCoordinates?.height ?? 0;
      if (h <= 0) {
        animateIfIos(e);
        setMetrics(null);
        setShrunkByPx(0);
        return;
      }
      animateIfIos(e);
      setMetrics({
        height: h,
        screenY: e?.endCoordinates?.screenY,
      });
    };

    const onHide = (e?: KeyboardEvent) => {
      animateIfIos(e);
      setMetrics(null);
      setShrunkByPx(0);
    };

    const subs =
      Platform.OS === 'ios'
        ? [
            Keyboard.addListener('keyboardWillShow', onShow),
            Keyboard.addListener('keyboardWillHide', onHide),
            Keyboard.addListener('keyboardDidHide', onHide),
          ]
        : [
            Keyboard.addListener('keyboardDidShow', onShow),
            Keyboard.addListener('keyboardDidHide', onHide),
            Keyboard.addListener('keyboardDidChangeFrame', onShow),
          ];

    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        try {
          if (typeof Keyboard.isVisible === 'function' && !Keyboard.isVisible()) {
            setMetrics(null);
            setShrunkByPx(0);
          }
        } catch {
          // Ignore
        }
      }
    });

    return () => {
      subs.forEach((s) => s.remove());
      appSub.remove();
    };
  }, [disabled]);

  const onContainerLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const h = e?.nativeEvent?.layout?.height ?? 0;
      if (h <= 0) return;
      if (!metrics || metrics.height <= 0) {
        idleHeightRef.current = h;
        if (shrunkByPx !== 0) setShrunkByPx(0);
        return;
      }
      if (idleHeightRef.current > 0) {
        const diff = Math.max(0, idleHeightRef.current - h);
        // Only treat significant vertical shrink (> 24dp) as OS adjustResize shrinking the window.
        const nextShrunk = diff > 24 ? diff : 0;
        setShrunkByPx((prev) => (Math.abs(prev - nextShrunk) >= 2 ? nextShrunk : prev));
      }
    },
    [metrics, shrunkByPx],
  );

  const keyboardInset = useMemo(() => {
    if (disabled || !metrics || metrics.height <= 0) return 0;
    return computeKeyboardBottomInset({
      platformOS: Platform.OS,
      keyboardHeight: metrics.height,
      keyboardScreenY: metrics.screenY,
      windowHeight,
      bottomSafeAreaInset: insets.bottom,
      bottomInsetApplied,
      containerShrunkByPx: shrunkByPx,
      bottomChromeHeight,
    });
  }, [
    disabled,
    metrics,
    windowHeight,
    insets.bottom,
    bottomInsetApplied,
    shrunkByPx,
    bottomChromeHeight,
  ]);

  return {
    keyboardInset,
    keyboardVisible: Boolean(!disabled && metrics && metrics.height > 0),
    onContainerLayout,
  };
}
