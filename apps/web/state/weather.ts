import type { MountainRain } from '@atlas/shared';
import { useSyncExternalStore } from 'react';
import { useAtlasInstance } from './store';

/** Whether a shower that came by itself is raining on the map. */
export function useShowering(): boolean {
  const atlas = useAtlasInstance((s) => s.atlas);
  return useSyncExternalStore(
    (change) => atlas?.on('showerchange', change) ?? (() => {}),
    () => atlas?.isShowering() ?? false,
    () => false,
  );
}

/** Whether it can rain on the pack's mountain when the visitor asks: its clouds have come, and move. */
export function useCanRain(): boolean {
  const atlas = useAtlasInstance((s) => s.atlas);
  return useSyncExternalStore(
    (change) => atlas?.on('mountainrainchange', change) ?? (() => {}),
    () => atlas?.canRainOnMountain() ?? false,
    () => false,
  );
}

/** What rain on the pack's mountain has come to, if there is any. */
export function useMountainRain(): MountainRain | null {
  const atlas = useAtlasInstance((s) => s.atlas);
  return useSyncExternalStore(
    (change) => atlas?.on('mountainrainchange', change) ?? (() => {}),
    () => atlas?.getMountainRain() ?? null,
    () => null,
  );
}
