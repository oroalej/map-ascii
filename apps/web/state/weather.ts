import type { MountainRain, RainKind, TideNow } from '@atlas/shared';
import { useSyncExternalStore } from 'react';
import { useAtlasInstance } from './store';

/** The kind of rain that falls on the map now, or a dry gray sky; a storm's isn't one. */
export function useRain(): RainKind | 'overcast' | undefined {
  const atlas = useAtlasInstance((s) => s.atlas);
  return useSyncExternalStore(
    (change) => atlas?.on('showerchange', change) ?? (() => {}),
    () => atlas?.getRain(),
    () => undefined,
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

/** What the tide does in the city's rivers, in a city that it gets to. */
export function useTide(): TideNow | null {
  const atlas = useAtlasInstance((s) => s.atlas);
  return useSyncExternalStore(
    (change) => atlas?.on('tidechange', change) ?? (() => {}),
    () => atlas?.getTide() ?? null,
    () => null,
  );
}
