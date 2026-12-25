'use client';

import {
  listed,
  monthHint,
  monthlyWorks,
  yearlyThings,
  type ClimateConfig,
  type RuntimeStreetWorks,
} from '@atlas/shared';
import { useReducedMotion } from '@/lib/motion';
import { useLifeStore } from '@/state/life';
import { useTodayShown } from '@/state/timeline';
import { useUiStore } from '@/state/ui';
import { capitalize, Choices } from './MenuControls';
import { useCityToday } from './SeasonControl';
import styles from './MenuPanel.module.css';

export const MONTHS =
  'January February March April May June July August September October November December'.split(
    ' ',
  );

/**
 * What a month changes on the map: what grows, and in today's city how far its street works are, as
 * long as there is any life on its streets.
 */
export function useMonthly(
  climate: ClimateConfig | undefined,
  streetWorks: RuntimeStreetWorks | undefined,
) {
  const today = useTodayShown(),
    life = useLifeStore((s) => s.enabled),
    reduced = useReducedMotion();
  const things = yearlyThings(climate),
    works = today && life && !reduced ? monthlyWorks(streetWorks) : [];
  return { things, works, any: things.length + works.length > 0 };
}

/**
 * The month whose trees, grass, rivers, fields, wind and showers the map shows, for packs that say
 * what these do through the year, and by when it shows the building sites and road repairs of those
 * that have any. The clock and the festivals keep to today.
 */
export function MonthControl({
  climate,
  streetWorks,
  timezone,
}: {
  climate: ClimateConfig | undefined;
  streetWorks: RuntimeStreetWorks | undefined;
  timezone: string | undefined;
}) {
  const month = useLifeStore((s) => s.month);
  const today = useCityToday(timezone).month;
  const { things, works, any } = useMonthly(climate, streetWorks);
  // An event that is played again has the street works of its own day.
  const replaying = useUiStore((s) => s.procession?.live === false);
  if (!any) return null;
  const invites = [
    things.length && `its ${listed(things)}`,
    works.length && `how far ${listed(works)} are by then`,
  ].filter(Boolean);
  const hints = month && [
    monthHint(climate, month),
    month !== today &&
      !replaying &&
      works.length &&
      `${capitalize(listed(works))} as far as they are by ${MONTHS[month - 1]}.`,
  ];
  return (
    <Choices
      label="Month"
      layout={styles.months}
      value={String(month ?? '')}
      options={[
        { value: '', label: 'Today', title: monthHint(climate, today) },
        ...MONTHS.map((name, i) => ({
          value: String(i + 1),
          label: name.slice(0, 3),
          name,
          title: monthHint(climate, i + 1),
        })),
      ]}
      note={
        hints
          ? hints.filter(Boolean).join(' ') || undefined
          : `Pick a month to see ${invites.join(', and ')}.${works.length ? '' : ' Nothing else changes.'}`
      }
      onChoose={(next) => useLifeStore.setState({ month: Number(next) || undefined })}
    />
  );
}
