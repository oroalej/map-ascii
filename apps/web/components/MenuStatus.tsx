'use client';

import { useRef } from 'react';
import { mapCanvas, useFocusReturn } from '@/lib/focus';
import { useLifeStore } from '@/state/life';
import { usePastShown } from '@/state/timeline';
import { useUiStore } from '@/state/ui';
import { useMountainRain } from '@/state/weather';
import { EventStatus } from './EventStatus';
import { useChanged, type ChangedProps } from './menu-changes';
import { ToolStatus } from './ToolStatus';
import { goToWater, RAINS, useAtRiver, type River } from './MountainRow';
import styles from './MapMenu.module.css';

/** What the menu was left at that isn't the city now, and the way back. */
function ChangedStatus(props: ChangedProps) {
  const { labels, live } = useChanged(props);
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

/** The river that rises in the city, a minute after it rained on the mountain, until it is in sight. */
function RiverStatus({ river }: { river: River }) {
  const rises = useMountainRain() === 'rising';
  return useAtRiver(river) || !rises ? null : <RisingRiver river={river} />;
}

function RisingRiver({ river }: { river: River }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusReturn(ref, mapCanvas);
  return (
    <div className={styles.status} ref={ref}>
      <p role="status">{RAINS.rising(river.name.en!)}</p>
      <button type="button" className={styles.button} onClick={() => goToWater(river)}>
        See the river
      </button>
    </div>
  );
}

/** While the menu doesn't show it: what on the map is not simply the city now. */
export function MenuStatus(props: ChangedProps) {
  // A replay has its own time, and its own way back.
  const replaying = useUiStore((s) => s.procession?.live === false);
  const past = usePastShown();
  const river = props.climate?.mountain?.rain?.river;
  return (
    <>
      <EventStatus />
      <ToolStatus />
      {!replaying && <ChangedStatus {...props} />}
      {/* Last, as it comes and goes by itself: the buttons above it stay in place. */}
      {!past && river && <RiverStatus river={river} />}
    </>
  );
}
