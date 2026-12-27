import { useReducedMotion } from '@/lib/motion';
import { skyRain, useLifeStore, type LifePrefs } from '@/state/life';
import { useMoment, usePastShown } from '@/state/timeline';
import type { MenuPanelProps } from './MenuPanel';
import { MONTHS, useMonthly } from './MonthControl';
import { RAIN_LABELS, timeLabel } from './SkyControls';

export type ChangedProps = Pick<MenuPanelProps, 'seasons' | 'climate' | 'streetWorks'>;

/** What the menu was left at that isn't the city now, and the settings that take it all back. */
export function useChanged({ seasons, climate, streetWorks }: ChangedProps) {
  const { time, month } = useMoment();
  const wind = useLifeStore((s) => s.wind);
  const rain = useLifeStore(skyRain);
  const season = useLifeStore((s) => s.season);
  const monthly = useMonthly(climate, streetWorks);
  const past = usePastShown();
  const reduced = useReducedMotion();
  const preview = past ? undefined : seasons?.find((s) => s.id === season);
  const jump = useLifeStore((s) => s.jump);
  const labels: string[] = [];
  const live: Partial<LifePrefs> = jump && !past ? { jump: undefined } : {};
  if (time !== 'live') {
    labels.push(timeLabel(time));
    live.time = 'live';
  }
  // The wind stands still with reduced motion.
  if (wind !== 'live' && wind !== 'storm' && !reduced) {
    labels.push(`wind: ${wind}`);
    live.wind = 'live';
  }
  // No more falls then. A storm is wind and rain in one.
  if (rain !== 'live' && !reduced) {
    labels.push(rain === 'storm' ? rain : `rain: ${RAIN_LABELS[rain].toLowerCase()}`);
    if (rain === 'storm') live.wind = 'live';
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
  return { labels, live };
}
