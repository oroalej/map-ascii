'use client';

import type { RainChoice, TiltChoice, WindChoice } from '@atlas/renderer';
import {
  FLASHLIGHT_ZOOM,
  seasonalWind,
  windArrow,
  windName,
  type ClimateConfig,
  type RainKind,
  type RuntimeDialogueCatalog,
  type RuntimeSeasonConfig,
  type RuntimeStreetWorks,
} from '@atlas/shared';
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { useFocusReturn } from '@/lib/focus';
import { useReducedMotion } from '@/lib/motion';
import { useMouse } from '@/lib/screen';
import { flashlightNear, toggleFlashlight, useFlashlightStore } from '@/state/flashlight';
import {
  RAIN_CHOICES,
  TIME_CHOICES,
  useLifeStore,
  WIND_CHOICES,
  type TimeChoice,
} from '@/state/life';
import { useMenuStore } from '@/state/menu';
import { QUALITY_CHOICES, useQualityStore } from '@/state/quality';
import { useAtlasInstance, useAtlasStore } from '@/state/store';
import { chooseTilt, TILT_CHOICES, useTiltStore } from '@/state/tilt';
import { usePastShown } from '@/state/timeline';
import { useUiStore } from '@/state/ui';
import { currentUrl } from '@/state/useUrlSync';
import { useRain } from '@/state/weather';
import { EventStatus } from './EventStatus';
import { LifeControls } from './LifeControls';
import { capitalize, Choices, MenuSection, Toggle } from './MenuControls';
import { MonthControl } from './MonthControl';
import { MountainRow } from './MountainRow';
import { SeasonControl, SeasonEvents, useCityToday } from './SeasonControl';
import styles from './MenuPanel.module.css';

export const TIME_LABELS: Record<TimeChoice, string> = {
  live: 'Live',
  dawn: '06:00',
  sunrise: 'Sunrise',
  morning: '08:00',
  noon: '12:00',
  afternoon: '15:00',
  sunset: 'Sunset',
  dusk: '18:00',
  night: '22:00',
};

const FIXED_TITLE = 'A fixed time of day in the city: its light and its traffic';
const TIME_TITLES: Partial<Record<TimeChoice, string>> = {
  live: 'The time of day in the city now',
  sunrise: 'Watch the sun come up over the city. Pick it again to see it again.',
  sunset: 'Watch the sun go down over the city. Pick it again to see it again.',
};

const WIND_TITLES: Record<WindChoice, string> = {
  live: "The season's wind in the city",
  calm: 'A calm day',
  breeze: 'A breeze',
  gusty: 'Gusty',
  storm: 'A storm, with lightning',
};

export const RAIN_LABELS: Record<RainChoice, string> = {
  live: 'Live',
  none: 'None',
  drizzle: 'Drizzle',
  steady: 'Steady',
  downpour: 'Downpour',
  sunshower: 'In sunshine',
};

const RAIN_TITLES: Record<RainChoice, string> = {
  live: 'Showers that come and go by themselves, as often as in the city that month',
  none: 'No rain',
  drizzle: 'Fine drops from a low gray sky',
  steady: 'Rain that goes on evenly',
  downpour: 'A cloudburst: water runs down the streets',
  sunshower: 'Rain while the sun shines',
};

/** What the menu says while one of the live showers falls. */
const PASSING: Record<RainKind, string> = {
  drizzle: 'It drizzles now.',
  steady: 'It rains now.',
  downpour: 'It pours now.',
  sunshower: 'It rains in the sunshine now.',
};

/** The time of day in the city, its light and its traffic. An event being played has its own. */
function TimeControl() {
  const time = useLifeStore((s) => s.time);
  const replaying = useUiStore((s) => s.procession?.live === false);
  // Not a note: its line would move the events from under the pointer that starts one.
  const why = replaying ? 'The event sets the time while it plays.' : undefined;
  const pick = (next: TimeChoice) =>
    useLifeStore.setState(({ picked = 0 }) => ({ time: next, picked: picked + 1 }));
  return (
    <Choices
      label="Time"
      layout={styles.times}
      value={time}
      title={why}
      options={TIME_CHOICES.map((value) => ({
        value,
        label: TIME_LABELS[value],
        title: why ?? TIME_TITLES[value] ?? FIXED_TITLE,
      }))}
      disabled={replaying}
      onChoose={pick}
      onAgain={time === 'sunrise' || time === 'sunset' ? pick : undefined}
    />
  );
}

/**
 * The wind over grass, trees and water, with an arrow the way the season's wind blows and what that
 * is called in the city.
 */
function WindControl({
  climate,
  timezone,
}: {
  climate: ClimateConfig | undefined;
  timezone: string | undefined;
}) {
  const wind = useLifeStore((s) => s.wind);
  const reduced = useReducedMotion();
  const today = useCityToday(timezone).month;
  // A month that is picked brings its own wind.
  const month = useLifeStore((s) => s.month) ?? today;
  const name = windName(climate, month);
  return (
    <Choices
      label="Wind"
      mark={`${windArrow(seasonalWind(climate, month).from)}${name ? ` ${name}` : ''}`}
      value={wind}
      options={WIND_CHOICES.map((value) => ({
        value,
        label: capitalize(value),
        title: WIND_TITLES[value],
      }))}
      disabled={reduced}
      note={reduced ? 'Still while your system asks for reduced motion.' : undefined}
      onChoose={(next) => useLifeStore.setState({ wind: next })}
    />
  );
}

/** What falls. The live rain also says what is falling. */
function RainControl({ showers }: { showers: boolean }) {
  const rain = useLifeStore((s) => s.rain) ?? 'live';
  const wind = useLifeStore((s) => s.wind);
  const reduced = useReducedMotion();
  const falls = useRain();
  const note = reduced
    ? 'None while your system asks for reduced motion.'
    : wind === 'storm'
      ? 'The storm brings its own.'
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
      options={RAIN_CHOICES.map((value) => ({
        value,
        label: RAIN_LABELS[value],
        title: RAIN_TITLES[value],
      }))}
      disabled={reduced || wind === 'storm'}
      note={note}
      onChoose={(next) => useLifeStore.setState({ rain: next })}
    />
  );
}

function QualityControl() {
  const choice = useQualityStore((s) => s.choice);
  const atlas = useAtlasInstance((s) => s.atlas);
  const lowered = useSyncExternalStore(
    (change) => atlas?.on('qualitychange', change) ?? (() => {}),
    () => (atlas?.getStats().quality.tier ?? 0) > 0,
    () => false,
  );
  return (
    <Choices
      label="Quality"
      value={choice}
      options={QUALITY_CHOICES.map((value) => ({ value, label: capitalize(value) }))}
      note={choice === 'auto' && lowered ? 'Drawing less now, to stay smooth.' : undefined}
      onChoose={(next) => useQualityStore.setState({ choice: next })}
    />
  );
}

function TiltControl() {
  const choice = useTiltStore((s) => s.choice);
  return (
    <Choices
      label="Tilt"
      title="Buildings and tall trees lean away from the middle of the screen, from close up"
      value={String(choice)}
      options={TILT_CHOICES.map((value) => ({
        value: String(value),
        label: value ? `${value}%` : 'Off',
      }))}
      onChoose={(next) => chooseTilt(Number(next) as TiltChoice)}
    />
  );
}

/** Whether it is dark on the map. */
function useDark() {
  const atlas = useAtlasInstance((s) => s.atlas);
  return useSyncExternalStore(
    (change) => atlas?.on('darkchange', change) ?? (() => {}),
    () => atlas?.isDark() ?? true,
    () => true,
  );
}

/** The readouts and the light of the map itself, and the link to it. */
function MapToggles() {
  const noteId = useId();
  const coordinates = useMenuStore((s) => s.coordinates);
  const flashlight = useFlashlightStore((s) => s.enabled);
  const near = useAtlasStore((s) => flashlightNear(s.camera?.zoom));
  const mouse = useMouse();
  const dark = useDark();
  const usable = mouse && near;
  const note = !mouse
    ? 'The flashlight needs a mouse.'
    : !near
      ? `Zoom in to z ${FLASHLIGHT_ZOOM} for the flashlight.`
      : flashlight && !dark
        ? `The flashlight shines after dark, for example at ${TIME_LABELS.night}.`
        : undefined;
  return (
    <>
      <div className={styles.toggles}>
        <Toggle
          label="Coordinates"
          on={coordinates}
          title="The position of the middle of the view, by the scale"
          onToggle={() => useMenuStore.setState({ coordinates: !coordinates })}
        />
        <Toggle
          label="Flashlight"
          on={flashlight}
          disabled={!usable}
          title="After dark your mouse lights up the street"
          describedBy={note && noteId}
          shortcut="F"
          onToggle={toggleFlashlight}
        />
        <CopyLink />
      </div>
      {note && (
        <p id={noteId} className={styles.note}>
          {note}
        </p>
      )}
    </>
  );
}

function CopyLink() {
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => {
    if (status === 'idle') return;
    const timer = window.setTimeout(() => setStatus('idle'), 2000);
    return () => window.clearTimeout(timer);
  }, [status]);

  const copy = async () => {
    try {
      // The address bar follows the camera only once it settles.
      const { href } = new URL(currentUrl() ?? '', window.location.href);
      // Missing where the page isn't served securely.
      await navigator.clipboard.writeText(href);
      setStatus('copied');
    } catch {
      setStatus('failed');
    }
  };
  return (
    <button type="button" className={styles.action} onClick={() => void copy()}>
      {status === 'copied'
        ? 'Link copied'
        : status === 'failed'
          ? 'Copy failed'
          : 'Copy link to this view'}
      <span className={styles.visuallyHidden} role="status">
        {status === 'copied' ? 'Link to this view copied' : ''}
      </span>
    </button>
  );
}

/** What takes the focus when the menu closes around it. */
const menuButton = () => document.querySelector<HTMLElement>('button[aria-keyshortcuts="M"]');

export type MenuPanelProps = {
  dialogue?: RuntimeDialogueCatalog | undefined;
  seasons?: readonly RuntimeSeasonConfig[] | undefined;
  climate?: ClimateConfig | undefined;
  /** What the city does on its streets (the pack's `life.works`). */
  streetWorks?: RuntimeStreetWorks | undefined;
  timezone?: string | undefined;
};

/**
 * The map's settings (SPEC.md §5), every choice on show. It comes and goes with the menu, so
 * nothing in it may own what has to outlive it (see Soundscape.tsx).
 */
export function MenuPanel({
  id,
  dialogue,
  seasons,
  climate,
  streetWorks,
  timezone,
}: MenuPanelProps & { id: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusReturn(ref, menuButton);
  // Seasons, events and conversations belong to the present-day city.
  const past = usePastShown();
  return (
    <div ref={ref} id={id} className={styles.panel}>
      <MenuSection title="Sky and season">
        <TimeControl />
        <WindControl climate={climate} timezone={timezone} />
        <RainControl showers={!!climate?.showers} />
        {!past && climate?.mountain && (
          <MountainRow mountain={climate.mountain} climate={climate} timezone={timezone} />
        )}
        <MonthControl climate={climate} streetWorks={streetWorks} timezone={timezone} />
        {past ? (
          <p className={styles.note}>Seasons, events, speech and emoji belong to the city today.</p>
        ) : (
          <>
            <SeasonControl seasons={seasons} timezone={timezone} />
            <SeasonEvents seasons={seasons} timezone={timezone} />
            <EventStatus />
          </>
        )}
      </MenuSection>
      <LifeControls dialogue={dialogue} />
      <MenuSection title="Map">
        <QualityControl />
        <TiltControl />
        <MapToggles />
      </MenuSection>
    </div>
  );
}
