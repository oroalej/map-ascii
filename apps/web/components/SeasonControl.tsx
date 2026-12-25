'use client';

import { cityTime, type LocalTime } from '@atlas/renderer/hud';
import {
  activeSeason,
  eventOccurrence,
  resolveSeason,
  type RuntimeSeasonConfig,
} from '@atlas/shared';
import { useId, useSyncExternalStore } from 'react';
import { useReducedMotion } from '@/lib/motion';
import { useAtlasInstance, useAtlasStore } from '@/state/store';
import { useLifeStore } from '@/state/life';
import { useUiStore } from '@/state/ui';
import { Choices } from './MenuControls';
import { ProcessionPlayButton } from './ProcessionPlayButton';
import styles from './MenuPanel.module.css';

export function useSeasonState() {
  const atlas = useAtlasInstance((s) => s.atlas);
  return useSyncExternalStore(
    (change) => atlas?.on('seasonchange', change) ?? (() => {}),
    () => atlas?.getSeason() ?? null,
    () => null,
  );
}

const DAY_MS = 86_400_000;
const everyMinute = (changed: () => void) => {
  const timer = window.setInterval(changed, 60_000);
  return () => window.clearInterval(timer);
};

/** What the clock in the city says, by its time zone (else by the sun at the view's center). */
function useCityClock(timezone: string | undefined, read: (now: LocalTime) => number) {
  // Without a zone, to the degree: 4 minutes.
  const lng = useAtlasStore((s) => (timezone ? 0 : Math.round(s.camera?.lng ?? 0)));
  return useSyncExternalStore(everyMinute, () => read(cityTime(new Date(), { timezone, lng })));
}

/** The time in the city, in whole minutes past midnight. */
export const useCityMinutes = (timezone: string | undefined) =>
  useCityClock(timezone, ({ minutes }) => Math.floor(minutes));

/** The date in the city. */
export function useCityToday(timezone: string | undefined) {
  // The menu can stay open past midnight.
  const day = useCityClock(timezone, (now) => now.day);
  const date = new Date(day * DAY_MS);
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day };
}

type SeasonProps = {
  seasons?: readonly RuntimeSeasonConfig[] | undefined;
  timezone?: string | undefined;
};

/** Preview changes the decorative calendar only; time, timeline and URL remain independent. */
export function SeasonControl({ seasons, timezone }: SeasonProps) {
  const choice = useLifeStore((s) => s.season);
  const { year, day } = useCityToday(timezone);
  if (!seasons?.length) return null;
  const today = activeSeason(seasons, year, day);
  return (
    <Choices
      label="Season"
      value={seasons.find((s) => s.id === choice)?.id ?? 'auto'}
      options={[
        { value: 'auto', label: `Today${today ? ` · ${today.title.en}` : ''}` },
        ...seasons.map((s) => ({
          value: s.id,
          label: s.title.en,
          title: 'Preview seasonal decorations',
        })),
      ]}
      onChoose={(season) => useLifeStore.setState({ season })}
    />
  );
}

/** The shown season's events in the order they happen, then the events of no season. */
export function SeasonEvents({ seasons, timezone }: SeasonProps) {
  const noteId = useId();
  const choice = useLifeStore((s) => s.season);
  const { year, day } = useCityToday(timezone);
  const shown = resolveSeason(seasons, choice, year, day);
  const processions = useUiStore((s) => s.processions);
  const life = useLifeStore((s) => s.enabled);
  const reduced = useReducedMotion();
  const now = new Date();
  const events = [
    ...processions
      .filter((p) => shown && p.season === shown.id)
      .map((p) => ({ p, start: eventOccurrence(p.schedule, now).startMs }))
      .sort((a, b) => a.start - b.start || a.p.id.localeCompare(b.p.id))
      .map(({ p }) => ({ id: p.id, label: p.label!.en })),
    ...processions.filter((p) => !p.season).map((p) => ({ id: p.id, label: p.title.en })),
  ];
  if (!events.length) return null;
  const note = reduced
    ? 'Off while your system asks for reduced motion.'
    : life
      ? undefined
      : 'Turn Life on to play one.';
  return (
    <div
      role="group"
      className={styles.setting}
      aria-label="Events"
      aria-describedby={note && noteId}
    >
      <span className={styles.label} aria-hidden="true">
        Events
      </span>
      <div className={styles.options}>
        {events.map((event) => (
          <ProcessionPlayButton key={event.id} {...event} />
        ))}
        {note && (
          <p id={noteId} className={styles.note}>
            {note}
          </p>
        )}
      </div>
    </div>
  );
}
