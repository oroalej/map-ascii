'use client';

import { cityTime, type LocalTime } from '@atlas/renderer/hud';
import {
  activeSeason,
  eventOccurrence,
  NO_SEASON,
  resolveSeason,
  seasonMoment,
  type RuntimeSeasonConfig,
} from '@atlas/shared';
import { useId, useSyncExternalStore } from 'react';
import { useReducedMotion } from '@/lib/motion';
import { useAtlasInstance, useAtlasStore } from '@/state/store';
import { pickSeason, seasonChoice, useLifeStore } from '@/state/life';
import { usePastShown } from '@/state/timeline';
import { useUiStore } from '@/state/ui';
import { Choices, MenuLine } from './MenuControls';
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
export const monthOf = (day: number) => new Date(day * DAY_MS).getUTCMonth() + 1;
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
  return { year: new Date(day * DAY_MS).getUTCFullYear(), month: monthOf(day), day };
}

export type SeasonProps = {
  seasons?: readonly RuntimeSeasonConfig[] | undefined;
  timezone?: string | undefined;
};

/**
 * The day on the map and its season: today, or the day of the season that is picked, by hand or with
 * its month, or that of the event that plays again, which brings the season that it is part of
 * (`eventSeason`).
 */
export function useShownDay({ seasons, timezone }: SeasonProps) {
  const today = useCityToday(timezone);
  const past = usePastShown();
  const byHand = useLifeStore((s) => !!s.season && s.season !== 'auto');
  const choice = useLifeStore((s) => seasonChoice(s.season, past ? undefined : s.month, seasons));
  // Its day only, as its clock runs on all the time.
  const played = useUiStore((s) =>
    s.procession?.live === false ? s.procession.time?.day : undefined,
  );
  const eventSeason = useUiStore((s) =>
    s.procession?.live === false
      ? s.processions.find((p) => p.id === s.procession!.id)?.season
      : undefined,
  );
  const picked = past ? undefined : seasons?.find((s) => s.id === choice);
  // What goes on just now keeps its own day.
  const live = useUiStore((s) => s.procession?.live === true);
  const moved = played ?? (picked && !live ? seasonMoment(picked, today.day) : undefined);
  const day = moved ?? today.day;
  const shown =
    seasons?.find((s) => s.id === eventSeason) ??
    resolveSeason(seasons, choice, today.year, played ?? today.day);
  return {
    today,
    day,
    month: monthOf(day),
    // Only what was picked by hand, or plays, says what it has set.
    moved: moved !== undefined && (byHand || played !== undefined),
    choice,
    picked,
    shown,
    eventSeason,
  };
}

/**
 * Picking a season shows it on its day, if it has one: the time and the month go along with it. A
 * picked month brings its season by itself, and where it has none, none is the chosen one.
 */
export function SeasonControl({ seasons, timezone }: SeasonProps) {
  const { today, day, moved, choice, picked, shown, eventSeason } = useShownDay({
    seasons,
    timezone,
  });
  if (!seasons?.length) return null;
  const active = activeSeason(seasons, today.year, today.day);
  const date = new Date(day * DAY_MS).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });
  const choose = (id: string) => {
    // The map ends it by itself only for another choice than the last: Today may be that already.
    if (eventSeason && resolveSeason(seasons, id, today.year, today.day)?.id !== eventSeason)
      useAtlasInstance.getState().atlas?.stopProcession();
    const season = seasons.find((s) => s.id === id);
    useLifeStore.setState((prefs) => pickSeason(prefs, season, today.day));
  };
  return (
    <Choices
      label="Season"
      value={(eventSeason ? shown : picked)?.id ?? (choice === NO_SEASON ? '' : 'auto')}
      options={[
        { value: 'auto', label: `Today${active ? ` · ${active.title.en}` : ''}` },
        ...seasons.map((s) => ({
          value: s.id,
          label: s.title.en,
          title: s.moment
            ? 'Shows it at its best: sets the time and the month'
            : 'Preview seasonal decorations',
        })),
      ]}
      note={moved ? `On ${date}. Sets the time and month.` : undefined}
      onChoose={choose}
    />
  );
}

/** The shown season's events in the order they happen, then the events of no season. */
export function SeasonEvents({ seasons, timezone }: SeasonProps) {
  const noteId = useId();
  const { shown } = useShownDay({ seasons, timezone });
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
    <MenuLine label="Events" role="group" aria-label="Events" aria-describedby={note && noteId}>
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
    </MenuLine>
  );
}
