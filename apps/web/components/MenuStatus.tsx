'use client';

import { useRef } from 'react';
import { mapCanvas, useFocusReturn } from '@/lib/focus';
import { useReducedMotion } from '@/lib/motion';
import { useLifeStore, type LifePrefs } from '@/state/life';
import { useMoment, usePastShown } from '@/state/timeline';
import { useUiStore } from '@/state/ui';
import { useMountainRain } from '@/state/weather';
import { EventStatus } from './EventStatus';
import { RAIN_LABELS, timeLabel, type MenuPanelProps } from './MenuPanel';
import { MONTHS, useMonthly } from './MonthControl';
import { goToWater, RAINS, useAtRiver, type River } from './MountainRow';
import styles from './MapMenu.module.css';

type StatusProps = Pick<MenuPanelProps, 'seasons' | 'climate' | 'streetWorks'>;

/** What the menu was left at that isn't the city now, and the way back. */
function ChangedStatus({ seasons, climate, streetWorks }: StatusProps) {
  const { time, month } = useMoment();
  const wind = useLifeStore((s) => s.wind);
  const rain = useLifeStore((s) => s.rain) ?? 'live';
  const season = useLifeStore((s) => s.season);
  const monthly = useMonthly(climate, streetWorks);
  const past = usePastShown();
  const reduced = useReducedMotion();
  const preview = past ? undefined : seasons?.find((s) => s.id === season);
  const labels: string[] = [];
  const live: Partial<LifePrefs> = {};
  if (time !== 'live') {
    labels.push(timeLabel(time));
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
  if (month && monthly.any) {
    labels.push(MONTHS[month - 1]!);
    live.month = undefined;
  }
  if (preview) {
    labels.push(preview.title.en);
    // The month it has set too, also where the menu has no months.
    Object.assign(live, {
      season: 'auto',
      month: undefined,
      fromSeason: undefined,
      linked: undefined,
    });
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
export function MenuStatus(props: StatusProps) {
  // A replay has its own time, and its own way back.
  const replaying = useUiStore((s) => s.procession?.live === false);
  const past = usePastShown();
  const river = props.climate?.mountain?.rain?.river;
  return (
    <>
      <EventStatus />
      {!replaying && <ChangedStatus {...props} />}
      {/* Last, as it comes and goes by itself: the buttons above it stay in place. */}
      {!past && river && <RiverStatus river={river} />}
    </>
  );
}
