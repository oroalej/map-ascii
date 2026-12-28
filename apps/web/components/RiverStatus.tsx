'use client';

import type { MountainConfig } from '@atlas/shared';
import { useRef } from 'react';
import { mapCanvas, useFocusReturn } from '@/lib/focus';
import { selectPlace } from '@/state/selection';
import { useAtlasInstance, useAtlasStore } from '@/state/store';
import { timelineControls } from '@/state/timeline';
import { tourControls } from '@/state/tour';
import { useMountainRain } from '@/state/weather';
import styles from './MapMenu.module.css';

/** The river in the city that rain on the mountain raises. */
type River = NonNullable<MountainConfig['rain']>['river'];

/** Whether the map is close up on that river, where there is nothing left to tell or show of it. */
function useAtRiver({ view }: River): boolean {
  return useAtlasStore(({ camera }) => {
    if (!camera || camera.zoom < view.zoom - 2) return false;
    const degrees = Math.hypot(camera.lat - view.lat, camera.lng - view.lng);
    // CSS px from the middle of the map.
    return (degrees / 360) * 512 * 2 ** camera.zoom < 400;
  });
}

function goToRiver({ view }: River) {
  // A tour waits, as it does for a place that was searched for.
  tourControls.grab();
  timelineControls.toPresent();
  selectPlace(null);
  useAtlasInstance.getState().atlas?.flyTo(view);
}

/** The river that rises in the city, a minute after it rained on the mountain, until it is in sight. */
export function RiverStatus({ river }: { river: River }) {
  const rises = useMountainRain() === 'rising';
  return useAtRiver(river) || !rises ? null : <RisingRiver river={river} />;
}

function RisingRiver({ river }: { river: River }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusReturn(ref, mapCanvas);
  return (
    <div className={styles.status} ref={ref}>
      <p role="status">The {river.name.en} is rising in the city.</p>
      <button type="button" className={styles.button} onClick={() => goToRiver(river)}>
        See the river
      </button>
    </div>
  );
}
