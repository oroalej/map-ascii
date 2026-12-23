'use client';
import { useCallback, useSyncExternalStore } from 'react';
export const SMALL_SCREEN = '(max-width: 640px)';
/** Room for the open menu beside the map and the legend. */
export const WIDE_SCREEN = '(min-width: 1024px)';
/** No room for the menu above the open timeline. */
export const LOW_SCREEN = '(max-height: 512px)';
/** The open timeline, with whoever plays above it, would reach the middle, where they are. */
export const SHORT_SCREEN = '(max-height: 800px)';
/** Fingers first, rather than a mouse and keys. */
export const TOUCH_SCREEN = '(pointer: coarse)';
function useMedia(query: string) {
  const subscribe = useCallback(
    (changed: () => void) => {
      const media = window.matchMedia(query);
      media.addEventListener('change', changed);
      return () => media.removeEventListener('change', changed);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}
export const useSmallScreen = () => useMedia(SMALL_SCREEN);
export const useWideScreen = () => useMedia(WIDE_SCREEN);
export const useLowScreen = () => useMedia(LOW_SCREEN);
export const useShortScreen = () => useMedia(SHORT_SCREEN);
export const useTouchScreen = () => useMedia(TOUCH_SCREEN);
