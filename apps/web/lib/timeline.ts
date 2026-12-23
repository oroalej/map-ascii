/**
 * The timeline's arithmetic (SPEC.md §7): which stop a year shows, and what fits beside the
 * slider's ticks. Stops are spaced evenly, whatever the years between them.
 */
import { stopFor, type HistoryStop } from '@atlas/shared';

/** The year a view shows when nothing asks for another; the last stop stands for it. */
export const PRESENT_YEAR = new Date().getFullYear();
/** Neighboring stops further apart than this are marked as a gap in what is known. */
export const GAP_YEARS = 60;
/** This many stops a year apart are drawn as one group. */
const RUN_LENGTH = 3;

type Stops = readonly HistoryStop[];

export const stopLabel = (stop: Pick<HistoryStop, 'year' | 'label'>) =>
  stop.label ?? String(stop.year);

/** The year to ask the map for: the present is the last stop, whatever this device's clock says. */
export const mapYear = (stops: Stops, year: number) =>
  year >= PRESENT_YEAR ? Math.max(year, stops.at(-1)?.year ?? year) : year;

export const stopIndex = (stops: Stops, year: number) => {
  const stop = stopFor(stops, mapYear(stops, year));
  return stop ? stops.indexOf(stop) : 0;
};

/** The indices of the stops that a long gap follows. */
export const gapsAfter = (stops: Stops) =>
  stops.flatMap((stop, i) => {
    const next = stops[i + 1];
    return next && next.year - stop.year > GAP_YEARS ? [i] : [];
  });

/** Stops a year apart, as [first, last] indices. */
export function yearlyRuns(stops: Stops): [number, number][] {
  const runs: [number, number][] = [];
  let from = 0;
  stops.forEach((stop, i) => {
    if (stops[i + 1]?.year === stop.year + 1) return;
    if (i - from + 1 >= RUN_LENGTH) runs.push([from, i]);
    from = i + 1;
  });
  return runs;
}

const LABEL_GAP = 8;

/** Keep the texts that fit on one line, the first ones first. Centers and widths are in px. */
export function fitted<T extends { center: number; width: number }>(texts: readonly T[]) {
  const kept: T[] = [];
  for (const text of texts) {
    const clear = (k: T) =>
      Math.abs(k.center - text.center) >= (k.width + text.width) / 2 + LABEL_GAP;
    if (kept.every(clear)) kept.push(text);
  }
  return kept;
}

/**
 * The labels under a slider `width` px wide, each over the stops `from` to `to`. A yearly run
 * too tight for its own labels gets one, e.g. "2016–23". The ends and these come first.
 */
export function tickLabels(stops: Stops, width: number, charWidth: number) {
  const last = stops.length - 1;
  const segment = width / Math.max(1, last);
  const label = (from: number, to: number, text: string) => ({
    from,
    to,
    text,
    center: ((from + to) / 2) * segment,
    width: text.length * charWidth,
    first: from === 0 || to === last || to > from,
  });
  const tight = yearlyRuns(stops).filter(([from, to]) =>
    stops
      .slice(from, to + 1)
      .some((stop) => stopLabel(stop).length * charWidth + LABEL_GAP > segment),
  );
  const labels = [
    ...tight.map(([from, to]) => {
      const [start, end] = [stopLabel(stops[from]!), stopLabel(stops[to]!)];
      const century = start.slice(0, 2) === end.slice(0, 2);
      return label(from, to, `${start}–${century ? end.slice(2) : end}`);
    }),
    ...stops.flatMap((stop, i) =>
      tight.some(([from, to]) => i >= from && i <= to) ? [] : [label(i, i, stopLabel(stop))],
    ),
  ];
  return fitted(labels.sort((a, b) => Number(b.first) - Number(a.first)));
}
