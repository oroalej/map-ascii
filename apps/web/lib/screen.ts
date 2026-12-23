'use client';
import { useCallback, useSyncExternalStore } from 'react';
export const SMALL_SCREEN = '(max-width: 640px)';
/** Room for the open menu beside the map and the legend. */
export const WIDE_SCREEN = '(min-width: 1024px)';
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
