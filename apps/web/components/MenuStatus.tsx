'use client';

import type { RuntimeSeasonConfig } from '@atlas/shared';
import { useRef } from 'react';
import { mapCanvas, useFocusReturn } from '@/lib/focus';
import { useReducedMotion } from '@/lib/motion';
import { useLifeStore, type LifePrefs } from '@/state/life';
import { usePastShown } from '@/state/timeline';
import { useUiStore } from '@/state/ui';
import { EventStatus } from './EventStatus';
import { TIME_LABELS } from './MenuPanel';
import styles from './MapMenu.module.css';

/** What the menu was left at that isn't the city now, and the way back. */
function ChangedStatus({ seasons }: { seasons: readonly RuntimeSeasonConfig[] | undefined }) {
  const time = useLifeStore((s) => s.time);
  const wind = useLifeStore((s) => s.wind);
  const season = useLifeStore((s) => s.season);
  const past = usePastShown();
  const reduced = useReducedMotion();
  const preview = past ? undefined : seasons?.find((s) => s.id === season);
  const labels: string[] = [];
  const live: Partial<LifePrefs> = {};
  if (time !== 'live') {
    labels.push(TIME_LABELS[time]);
    live.time = 'live';
  }
  // The wind stands still with reduced motion.
  if (wind !== 'live' && !reduced) {
    labels.push(`wind: ${wind}`);
    live.wind = 'live';
  }
  if (preview) {
    labels.push(preview.title.en);
    live.season = 'auto';
  }
  return labels.length ? (
    <BackToLive labels={labels} onLive={() => useLifeStore.setState(live)} />
  ) : null;
}

function BackToLive({ labels, onLive }: { labels: readonly string[]; onLive: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusReturn(ref, mapCanvas);
  return (
    <div className={styles.status} ref={ref}>
      <p>Showing {labels.join(' · ')}</p>
      <button type="button" className={styles.button} onClick={onLive}>
        Back to live
      </button>
    </div>
  );
}

/** While the menu doesn't show it: what on the map is not simply the city now. */
export function MenuStatus({ seasons }: { seasons?: readonly RuntimeSeasonConfig[] | undefined }) {
  // A replay has its own time, and its own way back.
  const replaying = useUiStore((s) => s.procession?.live === false);
  return (
    <>
      <EventStatus />
      {!replaying && <ChangedStatus seasons={seasons} />}
    </>
  );
}
