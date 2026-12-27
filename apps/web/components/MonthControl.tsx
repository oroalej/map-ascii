'use client';

import {
  listed,
  monthHint,
  monthlyWorks,
  yearlyThings,
  type ClimateConfig,
  type RuntimeSeasonConfig,
  type RuntimeStreetWorks,
} from '@atlas/shared';
import { useReducedMotion } from '@/lib/motion';
import { useLifeStore } from '@/state/life';
import { useMoment, usePastShown, useTodayShown } from '@/state/timeline';
import { useUiStore } from '@/state/ui';
import { capitalize, Choices } from './MenuControls';
import { monthOf, useShownDay } from './SeasonControl';
import styles from './MenuPanel.module.css';

export const MONTHS =
  'January February March April May June July August September October November December'.split(
    ' ',
  );

export const EVENT_SETS = 'The event sets the time and the month while it plays.';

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
 * that have any. It brings its season, if it has one (`SeasonControl`). The clock keeps to the
 * chosen time.
 */
export function MonthControl({
  climate,
  streetWorks,
  timezone,
  seasons,
}: {
  climate: ClimateConfig | undefined;
  streetWorks: RuntimeStreetWorks | undefined;
  timezone: string | undefined;
  seasons?: readonly RuntimeSeasonConfig[] | undefined;
}) {
  const { month: chosen, set } = useMoment();
  const { today: now, day, month: shown } = useShownDay({ seasons, timezone });
  const today = now.month;
  // The years before today’s map have no seasons to bring.
  const bringsSeason = !usePastShown() && !!seasons?.length;
  const { things, works, any } = useMonthly(climate, streetWorks);
  // An event that is played again has the month of its own day, and the street works are of that too.
  const replaying = useUiStore((s) => s.procession?.live === false);
  const month = useUiStore((s) =>
    replaying && s.procession?.time ? monthOf(s.procession.time.day) : chosen,
  );
  if (!any) return null;
  const invites = [
    things.length && `its ${listed(things)}`,
    works.length && `how far ${listed(works)} are by then`,
  ].filter(Boolean);
  const hints = month && [
    monthHint(climate, month),
    month !== today &&
      // They are as they are today on a season's day that has just gone by.
      !(!replaying && day < now.day && month === shown) &&
      works.length &&
      `${capitalize(listed(works))} as far as they are by ${MONTHS[month - 1]}.`,
  ];
  return (
    <Choices
      label="Month"
      layout={styles.months}
      value={String(month ?? '')}
      title={
        replaying
          ? EVENT_SETS
          : `Pick a month to see ${invites.join(', and ')}.${
              bringsSeason
                ? ' A season of that month comes with it.'
                : works.length
                  ? ''
                  : ' Nothing else changes.'
            }`
      }
      disabled={replaying}
      options={[
        { value: '', label: 'Today', title: replaying ? EVENT_SETS : monthHint(climate, today) },
        ...MONTHS.map((name, i) => ({
          value: String(i + 1),
          label: name.slice(0, 3),
          name,
          title: replaying ? EVENT_SETS : monthHint(climate, i + 1),
        })),
      ]}
      note={hints ? hints.filter(Boolean).join(' ') || undefined : undefined}
      onChoose={(next) => set({ month: Number(next) || undefined })}
    />
  );
}
