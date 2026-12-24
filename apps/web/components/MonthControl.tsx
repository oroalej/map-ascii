'use client';

import { listed, monthHint, yearlyThings, type ClimateConfig } from '@atlas/shared';
import { useLifeStore } from '@/state/life';
import { Choices } from './MenuControls';
import { useCityToday } from './SeasonControl';
import styles from './MenuPanel.module.css';

export const MONTHS =
  'January February March April May June July August September October November December'.split(
    ' ',
  );

/**
 * The month whose trees, grass, rivers, fields, wind and showers the map shows, for packs that say
 * what these do through the year. The clock and the festivals keep to today.
 */
export function MonthControl({
  climate,
  timezone,
}: {
  climate: ClimateConfig | undefined;
  timezone: string | undefined;
}) {
  const month = useLifeStore((s) => s.month);
  const today = useCityToday(timezone).month;
  const things = yearlyThings(climate);
  if (!things.length) return null;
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
        month
          ? monthHint(climate, month)
          : `Pick a month to see its ${listed(things)}. Nothing else changes.`
      }
      onChoose={(next) => useLifeStore.setState({ month: Number(next) || undefined })}
    />
  );
}
