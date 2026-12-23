'use client';

import type { RuntimeCityLife } from '@atlas/shared';
import { useEffect } from 'react';
import { loadSoundPref, setSound, useSoundStore } from '@/state/sound';
import { useAtlasInstance } from '@/state/store';
import styles from './Hud.module.css';

/** Turns the ambient sound on and off (SPEC.md §4 "Sound"), and plays it while it is on. */
export function SoundControl({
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
  return (
    <button
      type="button"
      className={`${styles.button} ${styles.toggle}`}
      aria-pressed={enabled}
      title="Simulated sounds of what is in view and of what you click, by weather and time of day"
      onClick={() => setSound(!enabled)}
    >
      Sound
    </button>
  );
}
