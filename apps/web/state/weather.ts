import type { MountainRain, RainKind } from '@atlas/shared';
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

/** What rain on the pack's mountain has come to, if there is any. */
export function useMountainRain(): MountainRain | null {
  const atlas = useAtlasInstance((s) => s.atlas);
  return useSyncExternalStore(
    (change) => atlas?.on('mountainrainchange', change) ?? (() => {}),
    () => atlas?.getMountainRain() ?? null,
    () => null,
  );
}
