'use client';

import type { ProcessionRun } from '@atlas/renderer';
import type { ProcessionRoute } from '@atlas/shared';
import { useRef } from 'react';
import { mapCanvas, useFocusReturn } from '@/lib/focus';
import { useAtlasInstance } from '@/state/store';
import { usePastShown } from '@/state/timeline';
import { useUiStore } from '@/state/ui';
import styles from './MapMenu.module.css';

function Status({ event, run }: { event: ProcessionRoute; run: ProcessionRun }) {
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

/** The event under way: what it is, whether it is a replay, and whether its record is a draft. */
export function EventStatus() {
  const past = usePastShown();
  const run = useUiStore((s) => s.procession);
  const event = useUiStore((s) => s.processions.find((p) => p.id === s.procession?.id));
  return !past && run && event ? <Status event={event} run={run} /> : null;
}
