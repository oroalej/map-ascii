'use client';

import type { RuntimeCityLife } from '@atlas/shared';
import { useEffect } from 'react';
import { loadSoundPref, useSoundStore } from '@/state/sound';
import { useAtlasInstance } from '@/state/store';

/**
 * Plays the ambient sound (SPEC.md §4 "Sound") while it is on. Apart from its switch, which goes
 * away with the menu.
 */
export function Soundscape({
  city,
  life,
}: {
  city: string;
  life?:
    | Pick<RuntimeCityLife, 'sounds' | 'schedules' | 'peddlers' | 'rhythm' | 'rhythm_days'>
    | undefined;
}) {
  const enabled = useSoundStore((s) => s.enabled);
  const atlas = useAtlasInstance((s) => s.atlas);
  useEffect(() => {
    useSoundStore.setState({ enabled: loadSoundPref() });
  }, []);
  useEffect(() => {
    if (!enabled || !atlas || typeof AudioContext === 'undefined') return;
    // Made here, not once the import arrives: Safari starts audio only during the click itself.
    const context = new AudioContext({ latencyHint: 'playback' });
    if (navigator.userActivation?.hasBeenActive ?? true) context.resume().catch(() => {});
    const close = () => void context.close().catch(() => {});
    let stop: (() => void) | undefined;
    let left = false;
    // The sounds load only for those who want them.
    import('@/lib/sound/soundscape')
      .then(({ startSoundscape }) => {
        if (!left) stop = startSoundscape(atlas, city, life, context);
      })
      .catch(close);
    return () => {
      left = true;
      if (stop) stop();
      else if (context.state !== 'closed') close();
    };
  }, [enabled, atlas, city, life]);
  return null;
}
