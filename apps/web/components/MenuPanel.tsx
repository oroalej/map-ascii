'use client';

import type { WindChoice } from '@atlas/renderer';
import {
  FLASHLIGHT_ZOOM,
  seasonalWind,
  windArrow,
  type ClimateConfig,
  type RuntimeDialogueCatalog,
  type RuntimeSeasonConfig,
  type RuntimeStreetWorks,
} from '@atlas/shared';
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { useFocusReturn } from '@/lib/focus';
import { useReducedMotion } from '@/lib/motion';
import { useMouse } from '@/lib/screen';
import { flashlightNear, toggleFlashlight, useFlashlightStore } from '@/state/flashlight';
import { minutesOf, TIME_CHOICES, useLifeStore, WIND_CHOICES, type TimeChoice } from '@/state/life';
import { useMenuStore } from '@/state/menu';
import { QUALITY_CHOICES, useQualityStore } from '@/state/quality';
import { useAtlasInstance, useAtlasStore } from '@/state/store';
import { usePastShown } from '@/state/timeline';
import { useUiStore } from '@/state/ui';
import { currentUrl } from '@/state/useUrlSync';
import { EventStatus } from './EventStatus';
import { LifeControls } from './LifeControls';
import { capitalize, Choices, MenuSection, Toggle } from './MenuControls';
import { EVENT_SETS, MonthControl } from './MonthControl';
import { SeasonControl, SeasonEvents, useShownDay } from './SeasonControl';
import styles from './MenuPanel.module.css';

export function timeLabel(time: TimeChoice) {
  if (time === 'live') return 'Live';
  const minutes = minutesOf(time);
  return [Math.floor(minutes / 60), minutes % 60].map((n) => String(n).padStart(2, '0')).join(':');
}
const inOrder = (time: TimeChoice) => (time === 'live' ? -1 : minutesOf(time));

const TIME_TITLES = {
  live: 'The time of day in the city now',
  fixed: 'A fixed time of day in the city: its light and its traffic',
};

const WIND_TITLES: Record<WindChoice, string> = {
  live: "The season's wind in the city",
  calm: 'A calm day',
  breeze: 'A breeze',
  gusty: 'Gusty',
  storm: 'A storm, with lightning',
};

/**
 * The time of day in the city, its light and its traffic. The hour that a season has set is one more
 * choice for as long as it is the chosen one. An event being played has its own clock, which stands
 * where it moves none of the others as it runs.
 */
function TimeControl() {
  const time = useLifeStore((s) => s.time);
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
    title: why ?? TIME_TITLES[choice === 'live' ? 'live' : 'fixed'],
  }));
  if (clock) options.splice(1, 0, { value: 'event', label: clock, title: EVENT_SETS });
  return (
    <Choices
      label="Time"
      layout={styles.times}
      value={clock ? 'event' : String(time)}
      title={why}
      options={options}
      disabled={replaying}
      onChoose={(next) =>
        useLifeStore.setState({ time: times.find((choice) => String(choice) === next)! })
      }
    />
  );
}

/** Whether a shower that came by itself is raining on the map. */
function useShowering() {
  const atlas = useAtlasInstance((s) => s.atlas);
  return useSyncExternalStore(
    (change) => atlas?.on('showerchange', change) ?? (() => {}),
    () => atlas?.isShowering() ?? false,
    () => false,
  );
}

/**
 * The wind over grass, trees and water, with an arrow the way the season's wind blows. The live
 * wind also says when a shower passes.
 */
function WindControl({
  climate,
  seasons,
  timezone,
}: Pick<MenuPanelProps, 'climate' | 'seasons' | 'timezone'>) {
  const wind = useLifeStore((s) => s.wind);
  const reduced = useReducedMotion();
  const { month } = useShownDay({ seasons, timezone });
  const shower = useShowering();
  return (
    <Choices
      label="Wind"
      mark={windArrow(seasonalWind(climate, month).from)}
      value={wind}
      options={WIND_CHOICES.map((value) => ({
        value,
        label: capitalize(value),
        title: WIND_TITLES[value],
      }))}
      disabled={reduced}
      note={
        reduced
          ? 'Still while your system asks for reduced motion.'
          : shower && wind === 'live'
            ? 'A shower is passing.'
            : undefined
      }
      onChoose={(next) => useLifeStore.setState({ wind: next })}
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
        ? `The flashlight shines after dark, for example at ${timeLabel('night')}.`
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
        <WindControl climate={climate} seasons={seasons} timezone={timezone} />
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
        <MapToggles />
      </MenuSection>
    </div>
  );
}
