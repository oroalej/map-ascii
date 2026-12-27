'use client';

import type { WindChoice } from '@atlas/renderer';
import {
  seasonalWind,
  windArrow,
  windName,
  type ClimateConfig,
  type RainKind,
} from '@atlas/shared';
import { useReducedMotion } from '@/lib/motion';
import {
  minutesOf,
  pickRain,
  RAIN_CHOICES,
  skyRain,
  TIME_CHOICES,
  useLifeStore,
  WIND_CHOICES,
  type SkyRain,
  type TimeChoice,
} from '@/state/life';
import { useMoment } from '@/state/timeline';
import { useUiStore } from '@/state/ui';
import { useRain } from '@/state/weather';
import { capitalize, Choices } from './MenuControls';
import { EVENT_SETS } from './MonthControl';
import { useShownDay, type SeasonProps } from './SeasonControl';
import styles from './MenuPanel.module.css';

const NAMED: Partial<Record<TimeChoice, string>> = {
  live: 'Live',
  sunrise: 'Sunrise',
  sunset: 'Sunset',
};
export function timeLabel(time: TimeChoice) {
  if (time === 'live' || NAMED[time]) return NAMED[time]!;
  const minutes = minutesOf(time);
  return [Math.floor(minutes / 60), minutes % 60].map((n) => String(n).padStart(2, '0')).join(':');
}
const inOrder = (time: TimeChoice) => (time === 'live' ? -1 : minutesOf(time));

const FIXED_TITLE = 'A fixed time of day in the city: its light and its traffic';
const TIME_TITLES: Partial<Record<TimeChoice, string>> = {
  live: 'The time of day in the city now',
  sunrise: 'Watch the sun come up over the city. Pick it again to see it again.',
  sunset: 'Watch the sun go down over the city. Pick it again to see it again.',
};

type Wind = Exclude<WindChoice, 'storm'>;
/** The winds to pick by themselves: a storm is picked as the rain that it is. */
const WINDS = WIND_CHOICES.filter((wind): wind is Wind => wind !== 'storm');
const WIND_TITLES: Record<Wind, string> = {
  live: "The season's wind in the city",
  calm: 'A calm day',
  breeze: 'A breeze',
  gusty: 'Gusty',
};

/** From the lightest to the hardest, and then the one that needs the sun. */
const RAINS: readonly SkyRain[] = RAIN_CHOICES.flatMap((rain) =>
  rain === 'downpour' ? [rain, 'storm' as const] : [rain],
);

export const RAIN_LABELS: Record<SkyRain, string> = {
  live: 'Live',
  none: 'None',
  overcast: 'Overcast',
  drizzle: 'Drizzle',
  steady: 'Steady',
  downpour: 'Downpour',
  storm: 'Storm',
  sunshower: 'In sunshine',
};

const RAIN_TITLES: Record<SkyRain, string> = {
  live: 'Showers and gray days that come and go by themselves, as often as in the city that month',
  none: 'No rain',
  overcast: 'A dry gray day: soft light, and no shadows',
  drizzle: 'Fine drops from a low gray sky',
  steady: 'Rain that goes on evenly',
  downpour: 'A cloudburst: water runs down the streets',
  storm: 'The hardest rain, with strong wind and lightning',
  sunshower: 'Rain while the sun shines',
};

/** What the menu says while one of the live showers falls, or the live day is a gray one. */
const PASSING: Record<RainKind | 'overcast', string> = {
  overcast: 'It is a gray day.',
  drizzle: 'It drizzles now.',
  steady: 'It rains now.',
  downpour: 'It pours now.',
  sunshower: 'It rains in the sunshine now.',
};

/**
 * The time of day in the city, its light and its traffic. The hour that a season has set is one more
 * choice for as long as it is the chosen one. An event being played has its own clock, which stands
 * where it moves none of the others as it runs.
 */
export function TimeControl() {
  const { time, set } = useMoment();
  const replaying = useUiStore((s) => s.procession?.live === false);
  const clock = useUiStore((s) => (s.procession?.live === false ? s.procession.time?.time : null));
  // Not a note: its line would move the events from under the pointer that starts one.
  const why = replaying ? EVENT_SETS : undefined;
  const times: TimeChoice[] = [...TIME_CHOICES];
  if (typeof time === 'number' && !clock)
    times.splice(times.filter((other) => inOrder(other) < time).length, 0, time);
  const options = times.map((choice) => ({
    value: String(choice),
    label: timeLabel(choice),
    title: why ?? TIME_TITLES[choice] ?? FIXED_TITLE,
  }));
  if (clock) options.splice(1, 0, { value: 'event', label: clock, title: EVENT_SETS });
  const pick = (next: string) => set({ time: times.find((choice) => String(choice) === next)! });
  return (
    <Choices
      label="Time"
      layout={styles.times}
      value={clock ? 'event' : String(time)}
      title={why}
      options={options}
      disabled={replaying}
      onChoose={pick}
      onAgain={time === 'sunrise' || time === 'sunset' ? pick : undefined}
    />
  );
}

/**
 * The wind over grass, trees and water, with an arrow the way the season's wind blows and what that
 * is called in the city. In a storm none is the chosen one, as the storm brings its own.
 */
export function WindControl({
  climate,
  seasons,
  timezone,
}: SeasonProps & { climate?: ClimateConfig | undefined }) {
  const wind = useLifeStore((s) => s.wind);
  const reduced = useReducedMotion();
  const shown = useShownDay({ seasons, timezone }).month;
  // A month that is picked brings its own wind.
  const month = useMoment().month ?? shown;
  const name = windName(climate, month);
  return (
    <Choices
      label="Wind"
      mark={`${windArrow(seasonalWind(climate, month).from)}${name ? ` ${name}` : ''}`}
      value={wind}
      options={WINDS.map((value) => ({
        value,
        label: capitalize(value),
        title: WIND_TITLES[value],
      }))}
      disabled={reduced}
      note={
        reduced
          ? 'Still while your system asks for reduced motion.'
          : wind === 'storm'
            ? 'Storm wind'
            : undefined
      }
      // Beside the choices: a line of its own would move the rain from under the pointer.
      layout={wind === 'storm' && !reduced ? styles.beside : undefined}
      title={wind === 'storm' ? 'The storm brings its own wind. Pick one to end it.' : undefined}
      onChoose={(next) => useLifeStore.setState({ wind: next })}
    />
  );
}

/** What falls, up to a storm. The live rain also says what is falling. */
export function RainControl({ showers }: { showers: boolean }) {
  const rain = useLifeStore(skyRain);
  const wind = useLifeStore((s) => s.wind);
  const reduced = useReducedMotion();
  const falls = useRain();
  const note = reduced
    ? 'None while your system asks for reduced motion.'
    : rain === 'sunshower' && falls === 'drizzle'
      ? 'The sun is down, so it only drizzles.'
      : rain !== 'live'
        ? undefined
        : wind !== 'live' && showers
          ? 'Showers come with the live wind.'
          : falls && PASSING[falls];
  return (
    <Choices
      label="Rain"
      value={rain}
      options={RAINS.map((value) => ({
        value,
        label: RAIN_LABELS[value],
        title: RAIN_TITLES[value],
      }))}
      disabled={reduced}
      note={note}
      onChoose={(next) => useLifeStore.setState((prefs) => pickRain(prefs, next))}
    />
  );
}
