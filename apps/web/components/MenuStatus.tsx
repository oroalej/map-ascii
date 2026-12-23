'use client';

import type { ProcessionRun } from '@atlas/renderer';
import type { ProcessionRoute, RuntimeSeasonConfig } from '@atlas/shared';
import { useRef } from 'react';
import { mapCanvas, useFocusReturn } from '@/lib/focus';
import { useReducedMotion } from '@/lib/motion';
import { useLifeStore, type LifePrefs } from '@/state/life';
import { useAtlasInstance } from '@/state/store';
import { usePastShown } from '@/state/timeline';
import { useUiStore } from '@/state/ui';
import { TIME_LABELS } from './MenuPanel';
import styles from './MapMenu.module.css';

/** The event under way: what it is, whether it is a replay, and whether its record is a draft. */
function EventStatus({ event, run }: { event: ProcessionRoute; run: ProcessionRun }) {
  const atlas = useAtlasInstance((s) => s.atlas);
  const ref = useRef<HTMLDivElement>(null);
  useFocusReturn(ref, mapCanvas);
  return (
    <div className={styles.status} ref={ref}>
      <p role="status">
        {event.title.en} (simulated){run.live ? ' · happening now' : ''}
        {event.status === 'draft'
          ? ` · draft: ${event.kind === 'mass' ? 'gathering' : 'route'} and schedule not yet verified`
          : ''}
      </p>
      {!run.live && (
        <>
          {run.time && <span className={styles.clock}>{run.time.time} · event</span>}
          <button type="button" className={styles.button} onClick={() => atlas?.stopProcession()}>
            Stop
          </button>
        </>
      )}
    </div>
  );
}

/** With the menu closed, what it was left at that isn't the city now, and the way back. */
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

/** What on the map is not simply the city now, whether or not the menu is open. */
export function MenuStatus({
  seasons,
  menuShown,
}: {
  seasons?: readonly RuntimeSeasonConfig[] | undefined;
  menuShown: boolean;
}) {
  const past = usePastShown();
  const run = useUiStore((s) => s.procession);
  const event = useUiStore((s) => s.processions.find((p) => p.id === s.procession?.id));
  return (
    <>
      {!past && run && event && <EventStatus event={event} run={run} />}
      {!menuShown && (!run || run.live) && <ChangedStatus seasons={seasons} />}
    </>
  );
}
