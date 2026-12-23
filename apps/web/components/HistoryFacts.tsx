'use client';

import type { CityHistory, HistoryFeature, HistoryMoment, HistorySource } from '@atlas/shared';
import { useEffect, useId, useMemo, useRef } from 'react';
import { useSmallScreen } from '@/lib/screen';
import { middleOf, momentsAt, pastEntry, stopIndex, stopLabel } from '@/lib/timeline';
import { selectPlace } from '@/state/selection';
import { useAtlasStore } from '@/state/store';
import { timelineControls, useTimelineStore } from '@/state/timeline';
import { useUiStore, type SelectionOrigin } from '@/state/ui';
import { focusFacts, publishFactsVisible } from './facts-visibility';
import { LandmarkPopover, type FactsShellProps } from './LandmarkPopover';
import { LandmarkSheet } from './LandmarkSheet';
import details from './LandmarkDetails.module.css';
import shells from './LandmarkFacts.module.css';
import styles from './HistoryFacts.module.css';

/** A button pressed from the keyboard sends focus on to what it opens. */
export const originOf = (event: { detail: number }): SelectionOrigin =>
  event.detail === 0 ? 'keyboard' : 'pointer';

/** The dialog of a moment on the timeline, or of an old place on the map of its year (SPEC.md §7). */
export function HistoryFacts() {
  const history = useTimelineStore((s) => s.history);
  const flying = useTimelineStore((s) => s.flying);
  const id = useAtlasStore((s) => s.selectedId);
  const year = useAtlasStore((s) => s.year);
  const selection = useUiStore((s) => s.selection);
  const clicked = useUiStore((s) => s.anchor);
  const small = useSmallScreen();
  const headingId = useId();
  const entry = useMemo(
    () => history && pastEntry(history, stopIndex(history.stops, year), id),
    [history, year, id],
  );
  const anchor = useMemo(() => {
    if (clicked && clicked.id === id && clicked.sequence === selection?.sequence)
      return clicked.lngLat;
    return entry?.place ? middleOf(entry.place.geometry) : null;
  }, [clicked, id, selection, entry]);
  // A story opens once the camera is there.
  if (!history || !entry || selection?.id !== id || (entry.moment && flying)) return null;
  const shell = {
    headingId,
    sequence: selection.sequence,
    children: entry.moment ? (
      <Moment history={history} moment={entry.moment} headingId={headingId} />
    ) : (
      <Place history={history} place={entry.place} headingId={headingId} />
    ),
  };
  if (small) return <LandmarkSheet key={shell.sequence} {...shell} />;
  if (entry.moment) return <StoryPanel key={shell.sequence} {...shell} />;
  return <LandmarkPopover key={shell.sequence} {...shell} anchor={anchor} />;
}

/** The shell of a story on a desktop: it stays on the right, clear of what plays on the map. */
function StoryPanel({ headingId, sequence, children }: FactsShellProps) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    publishFactsVisible(sequence, true);
    if (ref.current) focusFacts(ref.current, sequence);
    return () => publishFactsVisible(sequence, false);
  }, [sequence]);
  return (
    <div
      ref={ref}
      className={shells.story}
      role="dialog"
      aria-modal="false"
      aria-labelledby={headingId}
      data-speech-obstacle
    >
      {children}
    </div>
  );
}

function Close() {
  return (
    <button
      type="button"
      className={details.close}
      aria-label="Close"
      onClick={() => selectPlace(null)}
    >
      ×
    </button>
  );
}

function Moment({
  history,
  moment,
  headingId,
}: {
  history: CityHistory;
  moment: HistoryMoment;
  headingId: string;
}) {
  const playing = useAtlasStore((s) => s.playing);
  const index = stopIndex(history.stops, moment.stop);
  const here = momentsAt(history, index);
  const at = history.moments.indexOf(moment);
  const place = pastEntry(history, index, moment.feature ?? null)?.place;
  const step = (by: -1 | 1) => {
    const next = history.moments[at + by];
    const word = by < 0 ? 'Previous' : 'Next';
    return (
      <button
        type="button"
        className={styles.step}
        aria-label={next ? `${word}: ${next.title}` : word}
        disabled={!next}
        onClick={(event) => next && timelineControls.toMoment(next.id, originOf(event))}
      >
        {by < 0 ? '‹' : '›'}
      </button>
    );
  };
  return (
    <>
      <header className={details.header}>
        <p className={details.type}>
          <span className={styles.mapOf}>Map of </span>
          {stopLabel(history.stops[index]!)}
          {here.length > 1 && ` · ${here.indexOf(moment) + 1} of ${here.length}`}
        </p>
        <div className={styles.controls}>
          {step(-1)}
          <button type="button" className={styles.step} onClick={timelineControls.togglePlay}>
            {playing ? 'Pause' : '▶ Play'}
          </button>
          {step(1)}
          <Close />
        </div>
      </header>
      <h2 id={headingId} tabIndex={-1} className={details.name}>
        {moment.title}
      </h2>
      <p className={details.meta}>
        {moment.when}
        {moment.circa && <span className={details.badge}>circa</span>}
      </p>
      <p className={styles.text}>{moment.text}</p>
      {moment.scene && (
        <p className={details.meta}>What moves on the map is an illustration of this story.</p>
      )}
      {place && (
        <p className={styles.text}>
          <button
            type="button"
            className={styles.link}
            onClick={(event) => selectPlace(place.id, { origin: originOf(event) })}
          >
            About {place.name}
          </button>
        </p>
      )}
      <details className={styles.sources}>
        <summary>Sources ({moment.sources.length})</summary>
        <SourceNotes sources={moment.sources} />
      </details>
    </>
  );
}

/** OpenStreetMap's words for a place, where a plainer one says more. */
const KIND_NAMES: Record<string, string> = {
  marketplace: 'Market',
  townhall: 'Public building',
  square: 'Plaza',
  rail: 'Railway',
  disused: 'Railway',
};

function kindName({ kind = '', class: className }: HistoryFeature) {
  if (className.startsWith('road_') || className === 'path') return 'Street';
  const word = kind.slice(kind.indexOf('=') + 1).replaceAll('_', ' ') || 'place';
  return KIND_NAMES[word] ?? word.charAt(0).toUpperCase() + word.slice(1);
}

function Place({
  history,
  place,
  headingId,
}: {
  history: CityHistory;
  place: HistoryFeature;
  headingId: string;
}) {
  const { name, about, start_year: from, end_year: to, id } = place;
  const moments = history.moments.filter((moment) => moment.feature === id);
  return (
    <>
      <header className={details.header}>
        <p className={details.type}>{kindName(place)}</p>
        <Close />
      </header>
      <h2 id={headingId} tabIndex={-1} className={details.name}>
        {name}
      </h2>
      <p className={details.meta}>
        {/* Where the present-day map takes over is no end. */}
        {to !== undefined && to < history.mapFrom
          ? `On this map from ${from} to ${to}`
          : `On this map since ${from}`}
        {about?.circa && <span className={details.badge}>circa</span>}
      </p>
      {about?.placed && <p className={details.meta}>Its spot or outline is an estimate.</p>}
      {moments.length > 0 && (
        <>
          <h3 className={styles.heading}>What happened here</h3>
          <ul className={styles.list}>
            {moments.map((moment) => (
              <li key={moment.id}>
                <button
                  type="button"
                  className={styles.link}
                  onClick={(event) => timelineControls.toMoment(moment.id, originOf(event))}
                >
                  {moment.title}
                </button>{' '}
                <span className={details.note}>{moment.when}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <h3 className={styles.heading}>What the sources say</h3>
      <SourceNotes sources={about?.sources ?? []} />
    </>
  );
}

function SourceNotes({ sources }: { sources: readonly HistorySource[] }) {
  return (
    <ul className={styles.list}>
      {sources.map(({ title, url, note }, i) => (
        <li key={i}>
          {note && `${note} `}
          <span className={details.note}>
            {url ? (
              <a href={url} target="_blank" rel="noreferrer">
                {title}
              </a>
            ) : (
              title
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}
