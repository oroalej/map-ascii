'use client';

import {
  FLASHLIGHT_ZOOM,
  type ClimateConfig,
  type RuntimeDialogueCatalog,
  type RuntimeSeasonConfig,
  type RuntimeStreetWorks,
} from '@atlas/shared';
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentType,
  type KeyboardEvent,
} from 'react';
import { useFocusReturn } from '@/lib/focus';
import { useMouse } from '@/lib/screen';
import { flashlightNear, toggleFlashlight, useFlashlightStore } from '@/state/flashlight';
import { useLifeStore } from '@/state/life';
import { menuControls, useMenuStore, type MenuTab } from '@/state/menu';
import { QUALITY_CHOICES, useQualityStore } from '@/state/quality';
import { useAtlasInstance, useAtlasStore } from '@/state/store';
import { chooseTilt, TILT, useTiltStore } from '@/state/tilt';
import { usePastShown } from '@/state/timeline';
import { useUiStore } from '@/state/ui';
import { currentUrl } from '@/state/useUrlSync';
import { EventStatus } from './EventStatus';
import { Happenings } from './Happenings';
import { LifeControls } from './LifeControls';
import { capitalize, Choices, Toggle, Toggles } from './MenuControls';
import { useChanged, type ChangedProps } from './menu-changes';
import { MonthControl } from './MonthControl';
import { MountainRow } from './MountainRow';
import { SeasonControl, SeasonEvents } from './SeasonControl';
import { RainControl, TimeControl, WindControl } from './SkyControls';
import { TideRow } from './TideRow';
import { ToolStatus } from './ToolStatus';
import styles from './MenuPanel.module.css';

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
      value={choice ? 'on' : 'off'}
      options={[
        { value: 'off', label: 'Off' },
        { value: 'on', label: 'On' },
      ]}
      onChoose={(next) => chooseTilt(TILT[next])}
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

/** The readouts and the light of the map itself. */
function MapToggles() {
  const noteId = useId();
  const coordinates = useMenuStore((s) => s.coordinates);
  const flashlight = useFlashlightStore((s) => s.enabled);
  const near = useAtlasStore((s) => flashlightNear(s.camera?.zoom));
  const mouse = useMouse();
  const dark = useDark();
  const note = !mouse
    ? undefined
    : !near
      ? `Zoom in to z ${FLASHLIGHT_ZOOM} for the flashlight.`
      : flashlight && !dark
        ? 'The flashlight shines after dark.'
        : undefined;
  return (
    <>
      <Toggles>
        <Toggle
          label="Coordinates"
          on={coordinates}
          title="The position of the middle of the view, by the scale"
          onToggle={() => useMenuStore.setState({ coordinates: !coordinates })}
        />
        {/* Not for a finger, which has nothing to carry it with. */}
        {mouse && (
          <Toggle
            label="Flashlight"
            on={flashlight}
            disabled={!near}
            title="After dark your mouse lights up the street"
            describedBy={note && noteId}
            shortcut="F"
            onToggle={toggleFlashlight}
          />
        )}
      </Toggles>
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
    <div data-menu-line>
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
    </div>
  );
}

/** What takes the focus when the menu closes around it. */
const menuButton = () => document.querySelector<HTMLElement>('button[aria-keyshortcuts="M"]');
/** What takes it when "Back to live" goes, having done its work. */
const chosenTab = () => document.querySelector<HTMLElement>('[role=tab][aria-selected=true]');

export type MenuPanelProps = {
  dialogue?: RuntimeDialogueCatalog | undefined;
  seasons?: readonly RuntimeSeasonConfig[] | undefined;
  climate?: ClimateConfig | undefined;
  /** What the city does on its streets (the pack's `life.works`). */
  streetWorks?: RuntimeStreetWorks | undefined;
  timezone?: string | undefined;
};

/** Everything that isn't live, back in one click. */
function BackToLive(props: ChangedProps) {
  const { labels, live } = useChanged(props);
  const replaying = useUiStore((s) => s.procession?.live === false);
  return labels.length && !replaying ? (
    <BackButton onLive={() => useLifeStore.setState(live)} />
  ) : null;
}

function BackButton({ onLive }: { onLive: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusReturn(ref, chosenTab);
  return (
    <div ref={ref}>
      <button type="button" className={styles.action} onClick={onLive}>
        Back to live
      </button>
    </div>
  );
}

/** When it is on the map: the hour, the weather and the time of the year. */
function TimeTab({ climate, seasons, timezone, streetWorks }: MenuPanelProps) {
  // Seasons, events and conversations belong to the present-day city.
  const past = usePastShown();
  return (
    <>
      <TimeControl />
      <WindControl {...{ climate, seasons, timezone }} />
      <RainControl showers={!!climate?.showers} />
      <MonthControl {...{ climate, streetWorks, timezone, seasons }} />
      {past ? (
        <p className={styles.note}>
          Seasons, events, speech, emoji and brownouts belong to the city today.
        </p>
      ) : (
        <>
          <SeasonControl {...{ seasons, timezone }} />
          <SeasonEvents {...{ seasons, timezone }} />
        </>
      )}
      <BackToLive {...{ climate, seasons, streetWorks }} />
    </>
  );
}

/** Where to go, and what to have happen there. */
function ExploreTab({ climate, seasons, timezone }: MenuPanelProps) {
  return (
    <>
      {climate?.mountain && (
        <MountainRow {...{ mountain: climate.mountain, climate, seasons, timezone }} />
      )}
      {climate?.rivers?.tide && <TideRow tide={climate.rivers.tide} />}
      <Happenings />
    </>
  );
}

function MapTab() {
  return (
    <>
      <QualityControl />
      <TiltControl />
      <MapToggles />
      <CopyLink />
    </>
  );
}

/** The parts of the menu, one on show at a time. SPEC.md §5 "Menu standard" says what goes where. */
const TABS: readonly {
  id: MenuTab;
  label: string;
  Content: ComponentType<MenuPanelProps>;
  /** Only in the city of today. */
  today?: boolean;
}[] = [
  { id: 'time', label: 'Time & sky', Content: TimeTab },
  { id: 'life', label: 'Life & sound', Content: LifeControls },
  { id: 'explore', label: 'Explore', Content: ExploreTab, today: true },
  { id: 'map', label: 'Map', Content: MapTab },
];

/**
 * The map's settings (SPEC.md §5). It comes and goes with the menu, and each part with its tab, so
 * nothing in it may own what has to outlive it (see Soundscape.tsx).
 */
export function MenuPanel({ id, ...props }: MenuPanelProps & { id: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusReturn(ref, menuButton);
  const past = usePastShown();
  const tab = useMenuStore((s) => s.tab);
  const tabs = TABS.filter(({ today }) => !(today && past));
  const at = Math.max(
    0,
    tabs.findIndex((t) => t.id === tab),
  );
  const { id: shown, Content } = tabs[at]!;
  // What was left out for a year of the past doesn't come back by itself with today.
  useEffect(() => menuControls.turnTo(shown), [shown, tab]);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = {
      ArrowRight: (at + 1) % tabs.length,
      ArrowLeft: (at + tabs.length - 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    menuControls.turnTo(tabs[next]!.id);
    e.currentTarget.querySelectorAll<HTMLElement>('[role=tab]')[next]?.focus();
  };
  return (
    <div ref={ref} id={id} className={styles.panel}>
      <div role="tablist" aria-label="Menu" className={styles.tabs} onKeyDown={onKeyDown}>
        {tabs.map(({ id: tabId, label }, i) => (
          <button
            key={tabId}
            type="button"
            role="tab"
            id={`${id}-${tabId}`}
            className={styles.tab}
            aria-selected={i === at}
            aria-controls={`${id}-part`}
            tabIndex={i === at ? 0 : -1}
            onClick={() => menuControls.turnTo(tabId)}
          >
            {label}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id={`${id}-part`}
        className={shown === 'life' ? `${styles.part} ${styles.wide}` : styles.part}
        aria-labelledby={`${id}-${tabs[at]!.id}`}
      >
        <Content {...props} />
      </div>
      {/* On show in every part, and last: starting something moves nothing above it. */}
      <EventStatus />
      <ToolStatus />
    </div>
  );
}
