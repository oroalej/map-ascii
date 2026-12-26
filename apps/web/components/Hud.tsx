'use client';

import { legendEntries, legendGroup } from '@atlas/renderer/hud';
import { type Atlas, type FixtureVisibility, type InView, type RenderClass } from '@atlas/renderer';
import {
  zoomLevel,
  type ClimateConfig,
  type RuntimeCityLife,
  type SubdivisionArea,
} from '@atlas/shared';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { areaAt, scaleBar } from '@/lib/geo';
import { scheduleAutomaticJson } from '@/lib/startup';
import { isSubdivisionAreas } from '@/lib/guards';
import { useSmallScreen } from '@/lib/screen';
import { useEmojiStore } from '@/state/emoji';
import { useMenuStore } from '@/state/menu';
import { useAtlasInstance, useAtlasStore } from '@/state/store';
import { usePastShown, useTimelineStore } from '@/state/timeline';
import { useUiStore } from '@/state/ui';
import styles from './Hud.module.css';
import { useSeasonState } from './SeasonControl';
import { Soundscape } from './Soundscape';
import { useLifeShown } from './useProcessionPlayback';

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A camera value rounded to `step`, so a component re-renders only when what it shows moves. */
const round = (value: number, step: number) => Math.round(value / step) * step;

/** Load `<city>.subdivisions.json` and keep the subdivision under the view's center current. */
const EMPTY_AREAS: readonly SubdivisionArea[] = [];
function useSubdivisionTracking(city: string) {
  const [loaded, setAreas] = useState<{ city: string; areas: readonly SubdivisionArea[] } | null>(
    null,
  );
  const areas = loaded?.city === city ? loaded.areas : EMPTY_AREAS;
  // To about 10 m: the name under the center doesn't need looking up every frame of a pan.
  const center = useAtlasStore((s) =>
    s.camera ? `${round(s.camera.lng, 1e-4)},${round(s.camera.lat, 1e-4)}` : null,
  );

  useEffect(() => {
    let cancelled = false;
    const off = scheduleAutomaticJson(city, 'subdivisions', () => {
      void fetch(`/tiles/${city}.subdivisions.json`)
        .then((r) => (r.ok ? r.json() : []))
        .then((json: unknown) => {
          if (!cancelled && isSubdivisionAreas(json)) setAreas({ city, areas: json });
        })
        .catch(() => {});
    });
    return () => {
      off();
      cancelled = true;
    };
  }, [city]);

  // The map paints tricycles by the area they are from.
  const atlas = useAtlasInstance((s) => s.atlas);
  useEffect(() => {
    if (areas.length) atlas?.setAreas(areas);
  }, [areas, atlas]);

  useEffect(() => {
    if (!center) return;
    const [lng, lat] = center.split(',').map(Number) as [number, number];
    const area = areaAt(areas, lng, lat);
    const next = area ? { name: area.name, approximate: area.approximate } : null;
    const current = useUiStore.getState().subdivision;
    if (current?.name !== next?.name || current?.approximate !== next?.approximate) {
      useUiStore.setState({ subdivision: next });
    }
  }, [areas, center]);
}

const NO_CLASSES: RenderClass[] = [];
const NOTHING: InView = { seen: [], installations: [] };
function LegendControls({
  subdivisionLabel,
  sidewalksDerived,
  hidden,
  climate,
  roofColors = false,
}: {
  subdivisionLabel: string;
  sidewalksDerived: boolean;
  hidden: boolean;
  climate?: ClimateConfig | undefined;
  roofColors?: boolean | undefined;
}) {
  // The legend changes only at band edges; round so it isn't rebuilt every frame of a zoom.
  const rounded = useAtlasStore((s) => round(s.camera?.zoom ?? 0, 0.05));
  const lat = useAtlasStore((s) => Math.round(s.camera?.lat ?? 0));
  const theme = useAtlasStore((s) => s.theme);
  const atlas = useAtlasInstance((s) => s.atlas);
  const life = useLifeShown();
  const focused = useUiStore((s) => s.legendFocus);
  const summary = useRef<HTMLElement>(null);
  const header = useRef<HTMLDivElement>(null);
  // What is on screen, as the renderer last reported it: nothing until it does.
  const [present, setPresent] = useState<{ atlas: Atlas; classes: RenderClass[] } | null>(null);
  useEffect(() => atlas?.on('classeschange', (classes) => setPresent({ atlas, classes })), [atlas]);
  const onScreen = present?.atlas === atlas ? present.classes : NO_CLASSES;
  const [looked, setLooked] = useState<{ atlas: Atlas; view: InView } | null>(null);
  useEffect(() => atlas?.on('inviewchange', (view) => setLooked({ atlas, view })), [atlas]);
  const inView = looked?.atlas === atlas ? looked.view : NOTHING;
  // Whether the streetlights are lit, as the renderer last reported (none reported yet: not).
  const [lit, setLit] = useState<{ atlas: Atlas; on: boolean } | null>(null);
  useEffect(() => atlas?.on('lightschange', (on) => setLit({ atlas, on })), [atlas]);
  const lights = lit?.atlas === atlas && lit.on;
  const [hardware, setHardware] = useState<{ atlas: Atlas; fixtures: FixtureVisibility } | null>(
    null,
  );
  useEffect(
    () => atlas?.on('fixtureschange', (fixtures) => setHardware({ atlas, fixtures })),
    [atlas],
  );
  const fixtures = hardware?.atlas === atlas ? hardware.fixtures : undefined;
  const [haunted, setHaunted] = useState<{ atlas: Atlas; on: boolean } | null>(null);
  useEffect(() => atlas?.on('folklorechange', (on) => setHaunted({ atlas, on })), [atlas]);
  const folklore = haunted?.atlas === atlas && haunted.on;
  const season = useSeasonState();
  // No moods show over a year of the past.
  const past = usePastShown();
  const emoji = useEmojiStore((s) => s.enabled) && !past;
  const entries = useMemo(
    () =>
      legendEntries(theme, rounded, onScreen, {
        life,
        lights,
        sidewalksDerived,
        fixtures,
        season,
        emoji,
        folklore,
        riceCalendar: Boolean(climate?.crops?.rice),
        // Of a year long ago nobody knows them.
        roofColors: roofColors && !past,
        lat,
        inView,
        focused,
      }),
    [
      theme,
      rounded,
      onScreen,
      life,
      lights,
      sidewalksDerived,
      fixtures,
      season,
      emoji,
      folklore,
      climate,
      roofColors,
      past,
      lat,
      inView,
      focused,
    ],
  );
  // Replacements start clean; cleanup touches only the instance it belongs to.
  useEffect(() => {
    useUiStore.setState({ legendFocus: null });
    return () => atlas?.setFocus(null);
  }, [atlas]);
  const selected = entries.find((entry) => entry.id === focused && entry.focus);
  useEffect(() => {
    atlas?.setFocus(selected?.focus ?? null);
    if (focused && !selected) useUiStore.setState({ legendFocus: null });
  }, [atlas, selected, focused]);
  const hasFocus = selected !== undefined;
  useLayoutEffect(() => {
    const element = header.current;
    if (!element) return;
    const style = document.documentElement.style;
    const publish = () => {
      const bottom = `${element.getBoundingClientRect().bottom}px`;
      style.setProperty('--hud-header-bottom', bottom);
      if (hasFocus) style.setProperty('--focus-header-bottom', bottom);
      else style.removeProperty('--focus-header-bottom');
    };
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(element);
    window.addEventListener('resize', publish);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', publish);
      style.removeProperty('--hud-header-bottom');
      style.removeProperty('--focus-header-bottom');
    };
  }, [hasFocus]);
  const displayLabel = (entry: (typeof entries)[number]) =>
    entry.id === 'class:admin_subdivision'
      ? `${capitalize(subdivisionLabel)} boundary`
      : legendGroup(entry) === 'Simulated'
        ? entry.label.replace(/ \(simulated\)$/, '')
        : entry.label;
  /** Where the keyboard goes on from once what it was on is gone. */
  const goOn = useCallback(() => {
    const target = !hidden
      ? summary.current
      : document.querySelector<HTMLCanvasElement>('canvas[tabindex="0"]');
    target?.focus({ preventScroll: true });
  }, [hidden]);
  const clearFocus = () => {
    useUiStore.setState({ legendFocus: null });
    goOn();
  };
  // The row the keyboard is on goes when the last bird it stands for flies off.
  const row = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!row.current || row.current.isConnected) return;
    row.current = null;
    if (document.activeElement === document.body) goOn();
  }, [entries, goOn]);
  // Open on wide screens and collapsed on phones (SPEC.md §8), until the visitor toggles it.
  const wide = !useSmallScreen();
  const [toggled, setToggled] = useState<boolean | null>(null);
  const open = toggled ?? wide;

  return (
    <>
      <div className={`${styles.row} ${styles.header}`} ref={header}>
        <ZoomReadout />
        {selected && (
          <button
            type="button"
            className={`${styles.button} ${styles.focusClear}`}
            aria-label={`Clear legend focus: ${displayLabel(selected)}`}
            title={`Clear legend focus: ${displayLabel(selected)}`}
            onClick={clearFocus}
          >
            <span className={styles.focusLabel}>Focus: {displayLabel(selected)}</span>
            <span aria-hidden="true">×</span>
          </button>
        )}
      </div>
      <details
        className={styles.legend}
        hidden={hidden}
        open={open}
        onToggle={(e) => {
          const next = (e.target as HTMLDetailsElement).open;
          if (next !== open) setToggled(next);
        }}
      >
        <summary ref={summary}>Legend</summary>
        {(['Map', 'Simulated'] as const).map((group) => {
          const grouped = entries.filter((entry) => legendGroup(entry) === group);
          if (!grouped.length) return null;
          return (
            <section key={group} className={styles.legendGroup} aria-label={group}>
              <h3>{group}</h3>
              <ul aria-label={`${group} glyphs on screen`}>
                {grouped.map((entry) => {
                  const content = (
                    <>
                      <span
                        className={`${styles.glyphs} ${entry.id === 'info:emoji' ? styles.emojiGlyphs : ''}`}
                        style={{ color: entry.color }}
                        aria-hidden="true"
                      >
                        {entry.colors
                          ? entry.colors.map((color, i) => (
                              <span key={i} style={{ color }}>
                                {entry.glyphs[i]}
                              </span>
                            ))
                          : entry.glyphs}
                      </span>
                      <span className={styles.legendLabel}>{displayLabel(entry)}</span>
                    </>
                  );
                  return (
                    <li key={entry.id}>
                      {entry.focus ? (
                        <button
                          type="button"
                          className={styles.legendEntry}
                          aria-pressed={focused === entry.id}
                          onFocus={(e) => {
                            row.current = e.currentTarget;
                          }}
                          onBlur={() => {
                            row.current = null;
                          }}
                          onClick={() =>
                            useUiStore.setState({
                              legendFocus: focused === entry.id ? null : entry.id,
                            })
                          }
                        >
                          {content}
                        </button>
                      ) : (
                        content
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </details>
    </>
  );
}

function ZoomReadout() {
  const zoom = useAtlasStore((s) => (s.camera?.zoom ?? 0).toFixed(1));
  const level = useAtlasStore((s) => zoomLevel(s.camera?.zoom ?? 0));
  return (
    <p className={styles.zoom} aria-label="Zoom">
      z {zoom} · {level}
    </p>
  );
}

function ScaleBar() {
  const lat = useAtlasStore((s) => round(s.camera?.lat ?? 0, 1e-3));
  const zoom = useAtlasStore((s) => round(s.camera?.zoom ?? 0, 0.01));
  const bar = scaleBar(lat, zoom);
  return (
    <div className={styles.scale} aria-label={`Scale: ${bar.label}`}>
      <span className={styles.bar} style={{ width: `${bar.pixels}px` }} />
      <span>{bar.label}</span>
    </div>
  );
}

/** The view center's position, for as long as the menu asks for it. */
function Coordinates() {
  const lat = useAtlasStore((s) => s.camera?.lat ?? 0);
  const lng = useAtlasStore((s) => s.camera?.lng ?? 0);
  return (
    <p className={styles.line} aria-label="Coordinates">
      {lat.toFixed(5)}, {lng.toFixed(5)}
    </p>
  );
}

function SubdivisionTracker({ city }: { city: string }) {
  useSubdivisionTracking(city);
  return null;
}

/**
 * The HUD (SPEC.md §5): the zoom and its level, and the legend top right; the scale bar, the
 * subdivision under the center, and its coordinates bottom left. The controls are in MapMenu.tsx.
 */
export function Hud({
  city,
  subdivisionLabel,
  climate,
  sidewalksDerived = true,
  roofColors,
  cityLife,
}: {
  city: string;
  subdivisionLabel: string;
  climate?: ClimateConfig | undefined;
  sidewalksDerived?: boolean;
  /** Whether its roofs have the colors they have been measured to have. */
  roofColors?: boolean | undefined;
  /** The pack's bells, roosters and service times, for the sound. */
  cityLife?: Pick<RuntimeCityLife, 'sounds' | 'schedules' | 'peddlers'> | undefined;
}) {
  const hasCamera = useAtlasStore((s) => s.camera !== null);
  const factsVisible = useUiStore((s) => s.factsVisible);
  const touring = useAtlasStore((s) => s.tour !== null);
  const subdivision = useUiStore((s) => s.subdivision);
  const timeline = useAtlasStore((s) => s.timelineOpen);
  const coordinates = useMenuStore((s) => s.coordinates);
  const past = usePastShown();
  // Before its subdivisions had their present names, a year says which one the place is in now.
  const now = useTimelineStore((s) => s.history?.subdivisionsFrom ?? Infinity);
  const renamed = useAtlasStore((s) => s.year < now) && past;
  if (!hasCamera) return <SubdivisionTracker city={city} />;

  return (
    <>
      <SubdivisionTracker city={city} />
      <Soundscape city={city} life={cityLife} />
      <div className={styles.topRight} data-speech-obstacle>
        <LegendControls
          subdivisionLabel={subdivisionLabel}
          sidewalksDerived={sidewalksDerived}
          hidden={factsVisible}
          climate={climate}
          roofColors={roofColors}
        />
      </div>
      <div
        className={styles.bottomLeft}
        data-touring={touring || factsVisible}
        data-timeline={timeline}
        data-speech-obstacle
        data-follow-obstacle
      >
        <ScaleBar />
        {subdivision && (
          <p className={styles.line}>
            {renamed ? `Now ${subdivisionLabel}` : capitalize(subdivisionLabel)}{' '}
            <span title={subdivision.approximate ? 'Approximate: no mapped boundary' : undefined}>
              {subdivision.approximate ? '≈ ' : ''}
              {subdivision.name}
            </span>
          </p>
        )}
        {coordinates && <Coordinates />}
      </div>
    </>
  );
}
