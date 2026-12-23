import type { CityHistory } from '@atlas/shared';
import { create } from 'zustand';
import { loadHistory } from '@/lib/content';
import { PRESENT_YEAR, stopIndex } from '@/lib/timeline';
import { useAtlasStore } from './store';
import { tourControls } from './tour';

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
  focusSlider: false,
};

export const useTimelineStore = create<TimelineStoreState>()(() => ({ ...initial }));

const currentStop = (history: CityHistory) =>
  stopIndex(history.stops, useAtlasStore.getState().year);

/** Show a stop. The last one is the present, which the URL leaves out. */
function showStop(history: CityHistory, index: number, playing: boolean) {
  const last = history.stops.length - 1;
  const at = Math.min(Math.max(0, index), last);
  useTimelineStore.setState({ animate: true });
  useAtlasStore.setState({
    year: at === last ? PRESENT_YEAR : history.stops[at]!.year,
    playing: playing && at !== last,
  });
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
    showStop(history, index, false);
  },
  /** The next stop, while playing. */
  advance: () => {
    const { history } = useTimelineStore.getState();
    if (history) showStop(history, currentStop(history) + 1, true);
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
    showStop(history, at === history.stops.length - 1 ? 0 : at, true);
  },
  toggle: () => {
    if (!useTimelineStore.getState().hasHistory) return;
    if (useAtlasStore.getState().timelineOpen) {
      timelineControls.close();
      return;
    }
    useTimelineStore.setState({ focusSlider: true });
    useAtlasStore.setState({ timelineOpen: true });
    timelineControls.load();
  },
  /** Closing returns to the present. */
  close: () => {
    if (useAtlasStore.getState().year !== PRESENT_YEAR) tourControls.grab();
    timelineControls.toPresent();
    useAtlasStore.setState({ timelineOpen: false });
  },
};

/** Whether the map shows a year before the present-day map begins, so nothing modern is on it. */
export const pastShown = (history: CityHistory | null, year: number) =>
  history !== null && history.stops[stopIndex(history.stops, year)]!.year < history.mapFrom;

export function usePastShown() {
  const history = useTimelineStore((s) => s.history);
  return useAtlasStore((s) => pastShown(history, s.year));
}
