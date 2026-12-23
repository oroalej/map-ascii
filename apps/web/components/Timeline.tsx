'use client';

import type { HistoryStop } from '@atlas/shared';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useShortScreen, useSmallScreen } from '@/lib/screen';
import {
  fitted,
  gapsAfter,
  momentsAt,
  PRESENT_YEAR,
  stopIndex,
  stopLabel,
  tickLabels,
  yearlyRuns,
} from '@/lib/timeline';
import { usePlayStore } from '@/state/play';
import { useAtlasStore } from '@/state/store';
import { timelineControls, useTimelineStore } from '@/state/timeline';
import { useUiStore } from '@/state/ui';
import { HistoryFacts, originOf } from './HistoryFacts';
import { MomentPins } from './MomentPins';
import styles from './Timeline.module.css';

/** The bar's height and the space above it, for the panels it lifts (the HUD, the tour card). */
const HEIGHT_VAR = '--timeline-height';
const SPACE_ABOVE = 8;
/** One character of the 11px labels, in px. */
const LABEL_CHAR = 6.7;
const GAP_TEXT = 'no map yet';

/** The year timeline (SPEC.md §7), open along the bottom of the map. */
export function Timeline() {
  const small = useSmallScreen();
  const short = useShortScreen();
  const factsVisible = useUiStore((s) => s.factsVisible);
  const touring = useAtlasStore((s) => s.tour !== null);
  const playing = usePlayStore((s) => s.kind !== null);
  // The tour card and the facts sheet take the bottom of the screen on phones, and the pad and the
  // chip of whoever plays (PlayLayer.tsx) on short ones.
  const covered = (small && (touring || factsVisible)) || (short && playing);
  return (
    <>
      {!touring && (
        <>
          <MomentPins />
          <HistoryFacts />
        </>
      )}
      {covered ? <FloatingYear /> : <Bar />}
    </>
  );
}

function useShownStop() {
  const stops = useTimelineStore((s) => s.history?.stops);
  const year = useAtlasStore((s) => s.year);
  const index = stops ? stopIndex(stops, year) : 0;
  return { stops, index, stop: stops?.[index], past: year < PRESENT_YEAR };
}

function FloatingYear() {
  const { stop, past } = useShownStop();
  return stop && past ? <p className={styles.floating}>{stopLabel(stop)}</p> : null;
}

function Bar() {
  const { stops, index, stop } = useShownStop();
  const selectedId = useAtlasStore((s) => s.selectedId);
  const failed = useTimelineStore((s) => s.status === 'error');
  const mapReady = useTimelineStore((s) => s.mapReady);
  const playing = useAtlasStore((s) => s.playing);
  const story = useTimelineStore((s) => s.history?.moments.find((m) => m.id === selectedId));
  const ref = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const bar = ref.current;
    if (!bar) return;
    const root = document.documentElement.style;
    const publish = () => root.setProperty(HEIGHT_VAR, `${bar.offsetHeight + SPACE_ABOVE}px`);
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(bar);
    return () => {
      observer.disconnect();
      root.removeProperty(HEIGHT_VAR);
      // However it closes, the keyboard goes back to the map rather than nowhere.
      if (bar.contains(document.activeElement))
        document
          .querySelector<HTMLCanvasElement>('canvas[tabindex="0"]')
          ?.focus({ preventScroll: true });
    };
  }, []);

  return (
    <section
      ref={ref}
      className={styles.bar}
      aria-label="Timeline"
      data-timeline-bar
      data-speech-obstacle
    >
      <p className={styles.year} data-ready={mapReady}>
        {stop && stopLabel(stop)}
      </p>
      <div className={styles.head}>
        {!stop &&
          (failed ? (
            <button type="button" className={styles.button} onClick={timelineControls.load}>
              Retry loading the timeline
            </button>
          ) : (
            <p className={styles.title} role="status">
              Loading the timeline…
            </p>
          ))}
        {stop && (
          <>
            <h2 className={styles.title}>{stop.title}</h2>
            {stop.approximate && <span className={styles.badge}>Approximate</span>}
            <Sources sources={stop.sources} />
          </>
        )}
      </div>
      <button
        type="button"
        className={styles.close}
        aria-label="Close the timeline and return to the present"
        onClick={timelineControls.close}
      >
        ×
      </button>
      {stops && stop && (
        <>
          <div className={styles.about} role="region" aria-label="About this year" tabIndex={0}>
            {stop.approximate && (
              <p className={styles.dim}>
                Dimmed buildings are illustration or estimates, and so are the trees, grass and old
                streets. The people, animals, boats and traffic are made up too.
              </p>
            )}
            <p>{stop.note}</p>
          </div>
          <button
            type="button"
            className={styles.play}
            aria-keyshortcuts="Space"
            disabled={stops.length < 2}
            onClick={timelineControls.togglePlay}
          >
            {playing ? 'Pause' : '▶ Play'}
          </button>
          <Events index={index} />
          <Scale stops={stops} index={index} />
          <p className={styles.visuallyHidden} role="status">
            {playing ? `${stopLabel(stop)}: ${story?.title ?? stop.title}` : ''}
          </p>
        </>
      )}
    </section>
  );
}

function Sources({ sources }: { sources: HistoryStop['sources'] }) {
  if (!sources.length) return null;
  return (
    <details className={styles.sources}>
      <summary>Sources ({sources.length})</summary>
      <ul>
        {sources.map((source, i) => (
          <li key={i}>
            {source.url ? (
              <a href={source.url} target="_blank" rel="noreferrer">
                {source.title}
              </a>
            ) : (
              source.title
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

/** The stop's moments, numbered as on the map, and whether playback visits them. */
function Events({ index }: { index: number }) {
  const history = useTimelineStore((s) => s.history)!;
  const visiting = useTimelineStore((s) => s.visiting);
  const selectedId = useAtlasStore((s) => s.selectedId);
  const list = useRef<HTMLOListElement>(null);
  const moments = momentsAt(history, index);

  // Playback moves along the list.
  useEffect(() => {
    const row = list.current;
    const current = row?.querySelector<HTMLElement>('[aria-current="true"]')?.parentElement;
    if (row && current) row.scrollLeft = current.offsetLeft - row.clientWidth / 4;
    else if (row) row.scrollLeft = 0;
  }, [selectedId, index]);

  return (
    <div className={styles.events}>
      <label className={styles.visiting}>
        <input
          type="checkbox"
          checked={visiting}
          onChange={(e) => timelineControls.setVisiting(e.target.checked)}
        />
        Stop at events
      </label>
      {moments.length ? (
        <ol ref={list} className={styles.moments} aria-label="Events">
          {moments.map((moment, i) => (
            <li key={moment.id}>
              <button
                type="button"
                className={styles.moment}
                aria-current={moment.id === selectedId}
                onClick={(event) => timelineControls.toMoment(moment.id, originOf(event))}
              >
                <span aria-hidden="true">[{i + 1}]</span> {moment.title}
              </button>
            </li>
          ))}
        </ol>
      ) : (
        <p className={styles.dim}>No events written for these years yet.</p>
      )}
    </div>
  );
}

/** The slider over the stops, their ticks, and the marks where nothing is known between two. */
function Scale({ stops, index }: { stops: readonly HistoryStop[]; index: number }) {
  const slider = useRef<HTMLInputElement>(null);
  const marks = useRef<HTMLDivElement>(null);
  const focusSlider = useTimelineStore((s) => s.focusSlider);
  const gapsId = useId();
  const [width, setWidth] = useState(0);

  useLayoutEffect(() => {
    const element = marks.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!focusSlider) return;
    slider.current?.focus({ preventScroll: true });
    useTimelineStore.setState({ focusSlider: false });
  }, [focusSlider]);

  const segments = Math.max(1, stops.length - 1);
  const at = (i: number) => `${(i / segments) * 100}%`;
  const runs = yearlyRuns(stops);
  const gaps = gapsAfter(stops);
  const gapTexts = new Set(
    fitted(
      gaps
        .map((i) => ({
          i,
          center: ((i + 0.5) / segments) * width,
          width: GAP_TEXT.length * LABEL_CHAR,
        }))
        // Without room for all, the latest gap says so.
        .reverse(),
    ).map((text) => text.i),
  );
  const stop = stops[index]!;

  return (
    <div className={styles.scale}>
      <input
        ref={slider}
        type="range"
        className={styles.slider}
        min={0}
        max={stops.length - 1}
        step={1}
        value={index}
        aria-label="Year"
        aria-valuetext={`${stopLabel(stop)}: ${stop.title}`}
        aria-describedby={gaps.length ? gapsId : undefined}
        onChange={(e) => timelineControls.toStop(Number(e.target.value))}
      />
      <div ref={marks} className={styles.marks} aria-hidden="true">
        {gaps.map((i) => (
          <span key={`gap-${i}`} className={styles.gap} style={{ left: at(i + 0.5) }}>
            {gapTexts.has(i) && <span className={styles.gapText}>{GAP_TEXT}</span>}
            {'//'}
          </span>
        ))}
        {runs.map(([from, to]) => (
          <span
            key={`run-${from}`}
            className={styles.run}
            style={{ left: at(from), width: at(to - from) }}
          />
        ))}
        {stops.map((s, i) => (
          <span
            key={s.year}
            className={styles.tick}
            data-minor={runs.some(([from, to]) => i > from && i < to)}
            data-current={i === index}
            style={{ left: at(i) }}
          />
        ))}
        {tickLabels(stops, width, LABEL_CHAR).map(({ from, to, text }) => (
          <span
            key={`label-${from}`}
            className={styles.label}
            data-current={index >= from && index <= to}
            style={{ left: at((from + to) / 2) }}
          >
            {text}
          </span>
        ))}
      </div>
      {gaps.length > 0 && (
        <p id={gapsId} className={styles.visuallyHidden}>
          {gaps
            .map(
              (i) => `No map yet between ${stopLabel(stops[i]!)} and ${stopLabel(stops[i + 1]!)}.`,
            )
            .join(' ')}
        </p>
      )}
    </div>
  );
}
