'use client';

import { yearlyThings } from '@atlas/shared';
import { useRef } from 'react';
import { mapCanvas, useFocusReturn } from '@/lib/focus';
import { useReducedMotion } from '@/lib/motion';
import { useLifeStore, type LifePrefs } from '@/state/life';
import { usePastShown } from '@/state/timeline';
import { useUiStore } from '@/state/ui';
import { EventStatus } from './EventStatus';
import { RAIN_LABELS, TIME_LABELS, type MenuPanelProps } from './MenuPanel';
import { MONTHS } from './MonthControl';
import styles from './MapMenu.module.css';

type StatusProps = Pick<MenuPanelProps, 'seasons' | 'climate'>;

/** What the menu was left at that isn't the city now, and the way back. */
function ChangedStatus({ seasons, climate }: StatusProps) {
  const time = useLifeStore((s) => s.time);
  const wind = useLifeStore((s) => s.wind);
  const rain = useLifeStore((s) => s.rain) ?? 'live';
  const month = useLifeStore((s) => s.month);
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
  // No more falls then, and a storm brings its own.
  if (rain !== 'live' && !reduced && wind !== 'storm') {
    labels.push(`rain: ${RAIN_LABELS[rain].toLowerCase()}`);
    live.rain = 'live';
  }
  if (month && yearlyThings(climate).length) {
    labels.push(MONTHS[month - 1]!);
    live.month = undefined;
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
export function MenuStatus(props: StatusProps) {
  // A replay has its own time, and its own way back.
  const replaying = useUiStore((s) => s.procession?.live === false);
  return (
    <>
      <EventStatus />
      {!replaying && <ChangedStatus {...props} />}
    </>
  );
}
