'use client';

import {
  cloudMood,
  cloudPours,
  seasonalWind,
  type ClimateConfig,
  type CloudMood,
  type MountainConfig,
  type MountainRain,
  type RuntimeSeasonConfig,
  type WindStrength,
} from '@atlas/shared';
import { useId, type MouseEvent } from 'react';
import { useReducedMotion } from '@/lib/motion';
import { useSmallScreen } from '@/lib/screen';
import { mountainEntry } from '@/lib/search';
import { minutesOf, useLifeStore } from '@/state/life';
import { menuControls } from '@/state/menu';
import { selectPlace } from '@/state/selection';
import { useAtlasInstance, useAtlasStore } from '@/state/store';
import { timelineControls } from '@/state/timeline';
import { tourControls } from '@/state/tour';
import { useUiStore } from '@/state/ui';
import { useCanRain, useMountainRain, useRain } from '@/state/weather';
import { MenuRow } from './MenuControls';
import { goToEntry } from './SearchBox';
import { useCityMinutes, useShownDay } from './SeasonControl';
import styles from './MenuPanel.module.css';

/** The river in the city that rain on the mountain raises. */
export type River = NonNullable<MountainConfig['rain']>['river'];

/** What the row says while it is closed, and the line in it. */
type State = { short: string; note: string };
const MOODS: Record<CloudMood, State> = {
  gathering: { short: 'Clouds gather', note: 'Clouds are gathering on its slopes.' },
  covered: { short: 'In the clouds', note: 'In the clouds.' },
  thinning: { short: 'Clouds thin out', note: 'The clouds are thinning out.' },
  few: { short: 'A few clouds', note: 'Only a few clouds around the top.' },
};
/** From this share on they are said to spill over its ridge. */
const POURS = 0.4;
/** What the rain has come to. */
export const RAINS: Record<MountainRain, (river: string) => string> = {
  darkening: () => 'The clouds are getting dark.',
  raining: () => 'It rains on the slopes. The river in the city rises in a minute.',
  rising: (river) => `The ${river} is rising in the city.`,
  high: (river) => `The ${river} stands high, brown with mud.`,
  sinking: (river) => `The ${river} is going down again.`,
};

const RAINS_SHORT: Record<MountainRain, string> = {
  darkening: 'Clouds get dark',
  raining: 'Rain on the slopes',
  rising: 'The river rises',
  high: 'The river is high',
  sinking: 'The river goes down',
};

/** What the clouds on the mountain do at the time that the map shows, in the month it is. */
function useCloudNote(
  mountain: MountainConfig,
  month: number,
  timezone: string | undefined,
  wind: WindStrength,
): State {
  const time = useLifeStore((s) => s.time);
  const now = useCityMinutes(timezone);
  const rain = useRain();
  // An event being played has its own time.
  const played = useUiStore((s) => (s.procession?.live ? undefined : s.procession?.time?.minute));
  // A storm closes the sky at any hour, and so does all rain but the one in sunshine.
  if (wind === 'storm' || (rain && rain !== 'sunshower')) return MOODS.covered;
  const at = { month, minutes: played ?? (time === 'live' ? now : minutesOf(time)) };
  // Only a wind drives them over it.
  if (wind !== 'calm' && !rain && cloudPours(mountain, at) > POURS)
    return { short: 'Clouds pour over', note: 'Clouds pour over its ridge.' };
  const mood = cloudMood(mountain, at);
  if (mood !== 'few') return MOODS[mood];
  // Whoever finds only a few of them learns when to come back.
  const [hour] = mountain.clouds.hours.reduce((a, b) => (b[1] > a[1] ? b : a));
  if (cloudMood(mountain, { month, minutes: hour * 60 }) === 'few') return MOODS.few;
  return {
    ...MOODS.few,
    note: `${MOODS.few.note} Most come at about ${hour < 10 ? '0' : ''}${Math.floor(hour)}:00.`,
  };
}

/** Whether the map is close up on that river, where there is nothing left to tell or show of it. */
export function useAtRiver({ view }: River): boolean {
  return useAtlasStore(({ camera }) => {
    if (!camera || camera.zoom < view.zoom - 2) return false;
    const degrees = Math.hypot(camera.lat - view.lat, camera.lng - view.lng);
    // CSS px from the middle of the map.
    return (degrees / 360) * 512 * 2 ** camera.zoom < 400;
  });
}

/** Fly to a place that the water from the mountain comes by: its falls, or a river. */
export function goToWater({ view }: Pick<River, 'view'>) {
  // A tour waits, as it does for a place that was searched for.
  tourControls.grab();
  timelineControls.toPresent();
  selectPlace(null);
  useAtlasInstance.getState().atlas?.flyTo(view);
}

/** Why it can't rain there for as long as something lasts, if it can't. */
function useNoRain(): string | undefined {
  const reduced = useReducedMotion();
  const onRiver = useUiStore(
    ({ procession, processions }) =>
      processions.find(({ id }) => id === procession?.id)?.kind === 'fluvial',
  );
  if (reduced) return 'No rain while your system asks for reduced motion.';
  return onRiver ? 'No rain while the procession is on the river.' : undefined;
}

/**
 * The next thing to do about the rain on the mountain, always in the same place: have it rain, and
 * once it does, see what comes of it in the city.
 */
function RainButton({
  river,
  rain,
  storm,
  never,
  goThere,
  onLeave,
}: {
  river: River;
  rain: MountainRain | null;
  storm: boolean;
  never: string | undefined;
  goThere: (event: MouseEvent) => void;
  /** The map is on its way. */
  onLeave: () => void;
}) {
  const can = useCanRain();
  const rains = rain !== null && rain !== 'darkening';
  const off = rains
    ? undefined
    : (never ??
      (storm
        ? 'The storm brings rain by itself.'
        : rain
          ? 'It is about to rain there.'
          : can
            ? undefined
            : 'Its clouds have not loaded.'));
  return (
    <button
      type="button"
      className={styles.action}
      // Not `disabled`: it goes off at the press, and the keyboard would lose its place.
      aria-disabled={off !== undefined}
      title={
        off ??
        (rains
          ? `Fly to the ${river.name.en}`
          : 'Have it rain on the slopes, and then see the river rise in the city')
      }
      onClick={(event) => {
        if (off) return;
        if (rains) goToWater(river);
        else {
          goThere(event);
          useAtlasInstance.getState().atlas?.rainOnMountain();
        }
        onLeave();
      }}
    >
      {rains ? 'See the river' : 'Let it rain'}
    </button>
  );
}

/** While the river in the city carries the mountain's mud. */
const MUDDY: readonly MountainRain[] = ['rising', 'high', 'sinking'];

function WaterButton({
  place,
  title,
  onLeave,
  children,
}: {
  place: Pick<River, 'view'>;
  title: string;
  onLeave: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      className={styles.action}
      title={title}
      onClick={() => {
        goToWater(place);
        onLeave();
      }}
    >
      {children}
    </button>
  );
}

/**
 * The mountain that makes its own clouds: what they do now, the way there, the way to its falls, and
 * for a pack with `climate.mountain.rain` the rain on its slopes and what comes of it.
 */
export function MountainRow({
  mountain,
  climate,
  seasons,
  timezone,
}: {
  mountain: MountainConfig;
  climate: ClimateConfig;
  seasons: readonly RuntimeSeasonConfig[] | undefined;
  timezone: string | undefined;
}) {
  const noteId = useId();
  const small = useSmallScreen();
  const { month } = useShownDay({ seasons, timezone });
  const wind = useLifeStore((s) =>
    s.wind === 'live' ? seasonalWind(climate, month).strength : s.wind,
  );
  const storm = wind === 'storm';
  const clouds = useCloudNote(mountain, month, timezone, wind);
  const rain = useMountainRain();
  const never = useNoRain();
  const { river, meets } = mountain.rain ?? {};
  const { falls = [] } = mountain;
  const place = mountainEntry(mountain);
  const goThere = (event: MouseEvent) =>
    goToEntry(place, event.detail === 0 ? 'keyboard' : 'pointer');
  // On phones the menu would cover where the map goes.
  const makeWay = () => {
    if (small) menuControls.hide();
  };
  return (
    <MenuRow label={place.name} value={river && rain ? RAINS_SHORT[rain] : clouds.short} told>
      <div
        role="group"
        className={styles.options}
        aria-label={place.name}
        aria-describedby={noteId}
      >
        <button
          type="button"
          className={styles.action}
          title="Fly there, to see its clouds from above"
          onClick={(event) => {
            goThere(event);
            makeWay();
          }}
        >
          Go there
        </button>
        {river && <RainButton {...{ river, rain, storm, never, goThere }} onLeave={makeWay} />}
        {falls.map((fall) => (
          <WaterButton
            key={fall.name.en}
            place={fall}
            title={`Fly to ${fall.name.en}: little water in the dry months, a roar after rain up there`}
            onLeave={makeWay}
          >
            {falls.length > 1 ? `See ${fall.name.en}` : 'See the falls'}
          </WaterButton>
        ))}
        {river && meets && rain && MUDDY.includes(rain) && (
          <WaterButton
            place={meets}
            title={`Fly to where the brown ${river.name.en} runs into the ${meets.name.en}`}
            onLeave={makeWay}
          >
            See the rivers mix
          </WaterButton>
        )}
        <p id={noteId} className={styles.note}>
          {river && rain ? RAINS[rain](river.name.en!) : clouds.note}
          {/* Touch screens don't show the button's title. */}
          {river && !rain && never ? ` ${never}` : ''}
        </p>
      </div>
    </MenuRow>
  );
}
