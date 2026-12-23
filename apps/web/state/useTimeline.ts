'use client';

import { useEffect } from 'react';
import { spacePresses, typingInField } from '@/lib/dom';
import { prefersReducedMotion } from '@/lib/motion';
import { mapYear, stopIndex } from '@/lib/timeline';
import { useAtlasInstance, useAtlasStore } from './store';
import { timelineControls, usePastShown, useTimelineStore } from './timeline';
import { useTourStore } from './tour';
import { useUiStore } from './ui';

/** How long playback holds each stop, from when the map shows it. */
export const PLAY_STEP_MS = 2600;

/**
 * Run the city's timeline (SPEC.md §7) against the live atlas:
 * - the year in the store, wherever it came from, drives the renderer's;
 * - playback moves to the next stop once the map has shown this one for a while;
 * - `Y` opens and closes the timeline, and Space plays or pauses it while no tour is open.
 */
export function useTimeline(city: string, hasHistory: boolean) {
  const atlas = useAtlasInstance((s) => s.atlas);
  const history = useTimelineStore((s) => s.history);
  const mapReady = useTimelineStore((s) => s.mapReady);
  const playing = useAtlasStore((s) => s.playing);
  const year = useAtlasStore((s) => s.year);
  const past = usePastShown();

  useEffect(() => {
    timelineControls.configure(city, hasHistory);
    return () => timelineControls.configure(null, false);
  }, [city, hasHistory]);

  useEffect(() => {
    if (!atlas || !history) return;
    const { stops } = history;
    const show = (animate: boolean) =>
      atlas.setYear(mapYear(stops, useAtlasStore.getState().year), {
        animate: animate && !prefersReducedMotion(),
      });
    useTimelineStore.setState({ mapReady: true });
    const offYear = atlas.on('yearchange', (change) => {
      // A year since left may still report that it is drawn.
      if (stopIndex(stops, change.year) !== stopIndex(stops, useAtlasStore.getState().year)) return;
      useTimelineStore.setState({ mapReady: change.ready });
    });
    atlas.setHistory(history);
    show(false);
    const offStore = useAtlasStore.subscribe((s, prev) => {
      if (s.year !== prev.year) show(useTimelineStore.getState().animate);
    });
    return () => {
      offYear();
      offStore();
    };
  }, [atlas, history]);

  useEffect(() => {
    if (!playing || !mapReady) return;
    const timer = window.setTimeout(timelineControls.advance, PLAY_STEP_MS);
    return () => window.clearTimeout(timer);
  }, [playing, mapReady, year]);

  useEffect(() => {
    const run = useUiStore.getState().procession;
    if (past && run && !run.live) atlas?.stopProcession();
  }, [past, atlas]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || typingInField()) return;
      if (e.key === 'y' || e.key === 'Y') {
        if (!useTimelineStore.getState().hasHistory) return;
        e.preventDefault();
        timelineControls.toggle();
      } else if (e.key === ' ' && useAtlasStore.getState().timelineOpen) {
        // An open tour keeps Space (useTourPlayer.ts), and a focused button is pressed instead.
        if (useTourStore.getState().active || spacePresses()) return;
        e.preventDefault();
        timelineControls.togglePlay();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
