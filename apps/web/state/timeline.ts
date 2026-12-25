import type { CityHistory, HistoryView } from '@atlas/shared';
import { create } from 'zustand';
import { loadHistory } from '@/lib/content';
import { SMALL_SCREEN } from '@/lib/screen';
import { cameraFor, isPastId, isThere, momentsAt, PRESENT_YEAR, stopIndex } from '@/lib/timeline';
import { momentShown, setMoment, useLifeStore } from './life';
import { menuControls } from './menu';
import { selectPlace } from './selection';
import { useAtlasInstance, useAtlasStore } from './store';
import { tourControls } from './tour';
import type { SelectionOrigin } from './ui';

/**
 * The year timeline (SPEC.md §7). The year, whether the timeline is open and whether it plays
 * are in the atlas store, and so in the URL; this keeps the city's history, which loads the
 * first time a year other than the present is wanted. `useTimeline` hands the year to the map.
 */
export type TimelineStoreState = {
  city: string | null;
  hasHistory: boolean;
  status: 'unloaded' | 'loading' | 'ready' | 'error';
  history: CityHistory | null;
  /** The map on screen shows the year asked for. */
  mapReady: boolean;
  /** Whether the latest change of year may animate. */
  animate: boolean;
  /** Playback visits the moments of each stop, rather than only turning the years. */
  visiting: boolean;
  /** The moment last shown, as an index in its stop's; -1 is the town as a whole. */
  visit: { stop: number; moment: number };
  /** The camera is on its way there. */
  flying: boolean;
  /** The visitor opened the timeline, so the slider takes keyboard focus once it is there. */
  focusSlider: boolean;
};

const initial: TimelineStoreState = {
  city: null,
  hasHistory: false,
  status: 'unloaded',
  history: null,
  mapReady: true,
  animate: true,
  visiting: true,
  visit: { stop: 0, moment: -1 },
  flying: false,
  focusSlider: false,
};

export const useTimelineStore = create<TimelineStoreState>()(() => ({ ...initial }));

const currentStop = (history: CityHistory) =>
  stopIndex(history.stops, useAtlasStore.getState().year);

const isLast = (history: CityHistory, index: number) => index >= history.stops.length - 1;

/** Show a stop. The last one is the present, which the URL leaves out. */
function showStop(history: CityHistory, index: number, playing: boolean) {
  const year = isLast(history, index) ? PRESENT_YEAR : history.stops[Math.max(0, index)]!.year;
  useTimelineStore.setState({ animate: true });
  useAtlasStore.setState({ year, playing });
}

/** Where playback stands in the stop on the map: at the open moment, or the last one shown. */
export function currentMoment(history: CityHistory) {
  const at = currentStop(history);
  const { selectedId } = useAtlasStore.getState();
  const open = momentsAt(history, at).findIndex((moment) => moment.id === selectedId);
  if (open >= 0) return open;
  const { visit } = useTimelineStore.getState();
  return visit.stop === at ? visit.moment : -1;
}

/** A phone's sheet leaves the upper part of the screen: a moment moves up this much of it. */
const SHEET_UP = 0.18;
/** On phones the whole town needs a view from further away, and so does what a story shows. */
const PHONE_ZOOM_OUT = { town: 0.7, story: 0.5 };
/** Elsewhere the story stands on the right, and a moment in the middle of what is left (px). */
const STORY_LEFT = 248;
/** The search and the buttons under it keep this much of the top for themselves (px). */
const CONTROLS = 64;

/** The camera for a view in the part of the screen that the timeline and the dialog leave free. */
function framed({ at, zoom }: HistoryView, story: boolean) {
  const phone = window.matchMedia(SMALL_SCREEN).matches;
  const bar = document.querySelector<HTMLElement>('[data-timeline-bar]')?.offsetHeight ?? 0;
  if (!story)
    return cameraFor({ at, zoom: phone ? zoom - PHONE_ZOOM_OUT.town : zoom }, { up: bar / 2 });
  return cameraFor(
    { at, zoom: phone ? zoom - PHONE_ZOOM_OUT.story : zoom },
    phone ? { up: window.innerHeight * SHEET_UP } : { up: (bar - CONTROLS) / 2, left: STORY_LEFT },
  );
}

/** Turn to a stop and fly to one of its moments, or to where all of it is in view (-1). */
function visit(
  history: CityHistory,
  index: number,
  moment: number,
  playing: boolean,
  origin: SelectionOrigin = 'programmatic',
) {
  const moments = momentsAt(history, index);
  const story = moments[moment];
  const view = story ?? history.stops[index]!.view;
  const goesOn = playing && (!isLast(history, index) || moment + 1 < moments.length);
  useTimelineStore.setState({ visit: { stop: index, moment: story ? moment : -1 } });
  // Set first, so that the URL replaces the last selection instead of keeping it for Back.
  useAtlasStore.setState({ playing: goesOn });
  if (useAtlasStore.getState().selectedId !== (story?.id ?? null))
    selectPlace(story?.id ?? null, { origin });
  showStop(history, index, goesOn);
  const { atlas } = useAtlasInstance.getState();
  if (!view || !atlas) return;
  const camera = framed(view, story !== undefined);
  const flying = !isThere(atlas.getCamera(), camera);
  useTimelineStore.setState({ flying });
  if (flying) atlas.flyTo(camera);
}

export const timelineControls = {
  configure: (city: string | null, hasHistory: boolean) => {
    useTimelineStore.setState({ ...initial, city, hasHistory });
    useAtlasStore.setState({ year: PRESENT_YEAR, timelineOpen: false, playing: false });
  },
  load: () => {
    const { city, hasHistory, status } = useTimelineStore.getState();
    if (!city || !hasHistory || status === 'loading' || status === 'ready') return;
    useTimelineStore.setState({ status: 'loading' });
    const settle = (state: Partial<TimelineStoreState>) => {
      if (useTimelineStore.getState().city === city) useTimelineStore.setState(state);
    };
    void loadHistory(city).then(
      (history) => settle({ history, status: 'ready' }),
      () => settle({ status: 'error' }),
    );
  },
  /** The year from the URL, a tour step, or a place picked in the present. Ends playback. */
  setYear: (year: number, { animate = true }: { animate?: boolean } = {}) => {
    const past = year < PRESENT_YEAR;
    useTimelineStore.setState({ animate });
    useAtlasStore.setState((s) => ({
      year: past ? year : PRESENT_YEAR,
      playing: false,
      timelineOpen: s.timelineOpen || (past && useTimelineStore.getState().hasHistory),
    }));
    if (past) timelineControls.load();
  },
  /** Today's places may not stand in an earlier year, so picking one leaves it. */
  toPresent: () => timelineControls.setYear(PRESENT_YEAR),
  /** The visitor moved the slider: a tour under way pauses, as when they take the camera. */
  toStop: (index: number) => {
    const { history } = useTimelineStore.getState();
    if (!history) return;
    tourControls.grab();
    useTimelineStore.setState({ visit: { stop: index, moment: -1 }, flying: false });
    showStop(history, index, false);
  },
  /** The visitor goes to a moment, from the timeline, the map or another moment. */
  toMoment: (id: string, origin: SelectionOrigin = 'pointer') => {
    const { history, visiting } = useTimelineStore.getState();
    const moment = history?.moments.find((m) => m.id === id);
    if (!history || !moment) return;
    tourControls.grab();
    const index = stopIndex(history.stops, moment.stop);
    const at = momentsAt(history, index).indexOf(moment);
    visit(history, index, at, useAtlasStore.getState().playing && visiting, origin);
  },
  /** The next moment or the next stop, while playing. */
  advance: () => {
    const { history, visiting } = useTimelineStore.getState();
    if (!history) return;
    const at = currentStop(history);
    if (!visiting) {
      showStop(history, at + 1, !isLast(history, at + 1));
      return;
    }
    const next = currentMoment(history) + 1;
    if (next < momentsAt(history, at).length) visit(history, at, next, true);
    else if (!isLast(history, at)) visit(history, at + 1, -1, true);
    else useAtlasStore.setState({ playing: false });
  },
  togglePlay: () => {
    const { history } = useTimelineStore.getState();
    if (!history || history.stops.length < 2) return;
    if (useAtlasStore.getState().playing) {
      useAtlasStore.setState({ playing: false });
      return;
    }
    tourControls.grab();
    const at = currentStop(history);
    const { visiting } = useTimelineStore.getState();
    const moment = visiting ? currentMoment(history) : -1;
    // From the present it starts over, unless it was paused among the moments there.
    const over =
      isLast(history, at) && (moment < 0 || moment === momentsAt(history, at).length - 1);
    if (visiting) visit(history, over ? 0 : at, over ? -1 : moment, true);
    else showStop(history, over ? 0 : at, true);
  },
  /** Switch between visiting the moments and only turning the years. */
  setVisiting: (visiting: boolean) => useTimelineStore.setState({ visiting }),
  /** A link leads to a moment or an old place: open the timeline it is on. */
  open: () => {
    if (!useTimelineStore.getState().hasHistory) return;
    useAtlasStore.setState({ timelineOpen: true });
    timelineControls.load();
  },
  toggle: () => {
    if (!useTimelineStore.getState().hasHistory) return;
    if (useAtlasStore.getState().timelineOpen) {
      timelineControls.close();
      return;
    }
    useTimelineStore.setState({ focusSlider: true });
    timelineControls.open();
  },
  /** Closing returns to the present. */
  close: () => {
    const { year, selectedId } = useAtlasStore.getState();
    if (year !== PRESENT_YEAR) tourControls.grab();
    timelineControls.toPresent();
    if (isPastId(selectedId)) selectPlace(null);
    useAtlasStore.setState({ timelineOpen: false });
    // It made way for a story (MapMenu.tsx).
    menuControls.load();
  },
};

/** Whether the map shows a year before the present-day map begins, so nothing modern is on it. */
export const pastShown = (history: CityHistory | null, year: number) =>
  history !== null && history.stops[stopIndex(history.stops, year)]!.year < history.mapFrom;

export const isPastShown = () =>
  pastShown(useTimelineStore.getState().history, useAtlasStore.getState().year);

/** The time and the month that the map shows, and what sets them by hand. */
export function useMoment() {
  const past = usePastShown();
  return {
    time: useLifeStore((s) => momentShown(s, past).time),
    month: useLifeStore((s) => momentShown(s, past).month),
    set: (moment: Partial<ReturnType<typeof momentShown>>) =>
      useLifeStore.setState((s) => setMoment(s, past, moment)),
  };
}

export function usePastShown() {
  const history = useTimelineStore((s) => s.history);
  return useAtlasStore((s) => pastShown(history, s.year));
}

/** Whether the map shows the last stop, today's city: no other has street works. */
export function useTodayShown() {
  const history = useTimelineStore((s) => s.history);
  return useAtlasStore((s) => !history || isLast(history, stopIndex(history.stops, s.year)));
}
