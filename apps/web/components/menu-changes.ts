import { useReducedMotion } from '@/lib/motion';
import { useLifeStore, type LifePrefs } from '@/state/life';
import { useMoment, usePastShown } from '@/state/timeline';
import type { MenuPanelProps } from './MenuPanel';
import { MONTHS, useMonthly } from './MonthControl';
import { RAIN_LABELS, timeLabel } from './SkyControls';

export type ChangedProps = Pick<MenuPanelProps, 'seasons' | 'climate' | 'streetWorks'>;

/** What the menu was left at that isn't the city now, and the settings that take it all back. */
export function useChanged({ seasons, climate, streetWorks }: ChangedProps) {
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
  return { labels, live };
}
