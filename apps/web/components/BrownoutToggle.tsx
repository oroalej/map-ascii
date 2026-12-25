'use client';

import { useSyncExternalStore } from 'react';
import { useSmallScreen } from '@/lib/screen';
import { menuControls } from '@/state/menu';
import { useAtlasInstance } from '@/state/store';
import { tourControls } from '@/state/tour';
import { Toggle } from './MenuControls';
import { useLifeShown } from './useProcessionPlayback';

/** Whether a block has no power on the map, whatever cut it. */
function useBrownout() {
  const atlas = useAtlasInstance((s) => s.atlas);
  return useSyncExternalStore(
    (change) => atlas?.on('outagechange', change) ?? (() => {}),
    () => atlas?.isBrownout() ?? false,
    () => false,
  );
}

/**
 * A brownout that takes a traffic light with it (SPEC.md §4), for whoever wants to see its junction
 * jam without looking for one. The renderer goes there. It passes by itself, so it is neither
 * remembered nor in the URL.
 */
export function BrownoutToggle({ describedBy }: { describedBy?: string | undefined }) {
  const atlas = useAtlasInstance((s) => s.atlas);
  const out = useBrownout();
  const life = useLifeShown();
  const small = useSmallScreen();
  return (
    <Toggle
      label="Brownout"
      on={out}
      disabled={!life}
      title="The power fails round the nearest traffic light, and comes back by itself"
      describedBy={describedBy}
      onToggle={() => {
        if (out) {
          atlas?.endBrownout();
          return;
        }
        tourControls.grab();
        atlas?.startBrownout();
        // On a phone the open menu lies over the junction.
        if (small) menuControls.hide();
      }}
    />
  );
}
