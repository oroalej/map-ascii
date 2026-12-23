/**
 * The timeline's arithmetic (SPEC.md §7): which stop a year shows, what happened there, and what
 * fits beside the slider's ticks. Stops are spaced evenly, whatever the years between them.
 */
import {
  shownIn,
  stopFor,
  type CameraState,
  type CityHistory,
  type HistoryFeature,
  type HistoryGeometry,
  type HistoryMoment,
  type HistoryPosition,
  type HistoryStop,
  type HistoryView,
} from '@atlas/shared';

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

/** The events and buildings a stop tells about, in the order playback visits them. */
export const momentsAt = (history: CityHistory, index: number): readonly HistoryMoment[] =>
  history.moments.filter((moment) => moment.stop === history.stops[index]?.year);

/** Whether a selection is a moment or an old place, which only exist on the timeline. */
export const isPastId = (id: string | null) => /^(moment|history)\//.test(id ?? '');

/** An old place with an information dialog. Water has none: there is too much of it to click. */
export const hasPage = (feature: HistoryFeature) =>
  feature.about !== undefined && !feature.class.startsWith('water_');

/** What a selection means at a stop: one of its moments, or an old place that stands there. */
export function pastEntry(history: CityHistory, index: number, id: string | null) {
  const moment = momentsAt(history, index).find((m) => m.id === id);
  if (moment) return { moment };
  const place = history.features.find((f) => f.id === id && hasPage(f));
  const year = history.stops[index]?.year;
  return place && year !== undefined && shownIn(place, year) ? { place } : null;
}

/** The middle of an outline or a line, for a dialog that no click placed. */
export function middleOf({ type, coordinates }: HistoryGeometry): HistoryPosition {
  if (type === 'Point') return coordinates;
  const line =
    type === 'LineString'
      ? coordinates
      : type === 'Polygon'
        ? coordinates[0]!
        : coordinates[0]![0]!;
  if (type === 'LineString') return line[line.length >> 1]!;
  const middle = (axis: 0 | 1) => {
    const values = line.map((p) => p[axis]);
    return (Math.min(...values) + Math.max(...values)) / 2;
  };
  return [middle(0), middle(1)];
}

/** How long playback stays with a story: long enough to read it. */
export const storyMs = ({ title, text }: Pick<HistoryMoment, 'title' | 'text'>) =>
  Math.min(16_000, 3000 + (title.length + text.length) * 38);

/** CSS px around the world at zoom 0: the renderer's 512-px tiles. */
const WORLD = 512;

const lngPerPixel = (zoom: number) => 360 / (WORLD * 2 ** zoom);

/** The camera that shows a view's middle this many px left of and above the screen's. */
export function cameraFor(
  { at: [lng, lat], zoom }: HistoryView,
  { left = 0, up = 0 }: { left?: number; up?: number } = {},
): CameraState {
  const perPixel = lngPerPixel(zoom);
  const flat = Math.cos((lat * Math.PI) / 180);
  return { lng: lng + left * perPixel, lat: lat - up * perPixel * flat, zoom };
}

/** Room left for a place whose outline isn't known here, and the least and most for one that is. */
const BESIDE = { unknown: 110, least: 50, most: 240 };

/** Where a moment's dialog points, east of the building it is about rather than on top of it. */
export function besideMoment(history: CityHistory, moment: HistoryMoment): HistoryPosition {
  const [lng, lat] = moment.at;
  const outline = history.features.find((f) => f.id === moment.feature)?.geometry;
  const perPixel = lngPerPixel(moment.zoom);
  const east =
    outline?.type === 'Polygon'
      ? (Math.max(...outline.coordinates[0]!.map((p) => p[0])) - lng) / perPixel
      : BESIDE.unknown;
  return [lng + Math.min(BESIDE.most, Math.max(BESIDE.least, east)) * perPixel, lat];
}

/** Whether the camera already stands there, so a flight would show nothing. */
export function isThere(from: CameraState | null, to: CameraState) {
  if (!from || Math.abs(from.zoom - to.zoom) > 0.05) return false;
  const close = 20 * lngPerPixel(to.zoom);
  return Math.abs(from.lng - to.lng) < close && Math.abs(from.lat - to.lat) < close;
}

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
