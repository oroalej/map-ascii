'use client';
import { useCallback, useSyncExternalStore } from 'react';
export const SMALL_SCREEN = '(max-width: 640px)';
/** Room for the open menu beside the map and the legend. */
export const WIDE_SCREEN = '(min-width: 1024px)';
/** No room for the menu above the open timeline. */
export const LOW_SCREEN = '(max-height: 480px)';
/** A mouse or the like, which can point at the map without pressing it. */
export const MOUSE = '(any-hover: hover) and (any-pointer: fine)';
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
export const useMouse = () => useMedia(MOUSE);
