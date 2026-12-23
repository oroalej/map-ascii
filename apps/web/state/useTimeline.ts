'use client';

import { useEffect } from 'react';
import { spacePresses, typingInField } from '@/lib/dom';
import { prefersReducedMotion } from '@/lib/motion';
import {
  hasPage,
  isPastId,
  mapYear,
  momentsAt,
  pastEntry,
  stopIndex,
  storyMs,
} from '@/lib/timeline';
import { selectPlace } from './selection';
import { useAtlasInstance, useAtlasStore } from './store';
import { currentMoment, timelineControls, usePastShown, useTimelineStore } from './timeline';
import { useTourStore } from './tour';
import { useUiStore } from './ui';

/** How long playback holds each stop, from when the map shows it. */
export const PLAY_STEP_MS = 2600;
/** The same for a town whose moments it goes on to visit. */
export const OVERVIEW_MS = 4000;

/**
 * Run the city's timeline (SPEC.md §7) against the live atlas:
 * - the year in the store, wherever it came from, drives the renderer's;
 * - what happened at the open moment plays on the map;
 * - playback moves on once the map has shown a stop, or the story of a moment, for a while;
 * - moving the camera, or selecting something else, pauses a playback that visits the moments;
 * - a moment or an old place is let go in a year it doesn't belong to;
 * - `Y` opens and closes the timeline, and Space plays or pauses it while no tour is open.
 */
export function useTimeline(city: string, hasHistory: boolean) {
  const atlas = useAtlasInstance((s) => s.atlas);
  const history = useTimelineStore((s) => s.history);
  const waiting = useTimelineStore((s) => !s.mapReady || s.flying);
  const visiting = useTimelineStore((s) => s.visiting);
  const visit = useTimelineStore((s) => s.visit);
  const playing = useAtlasStore((s) => s.playing);
  const year = useAtlasStore((s) => s.year);
  const selectedId = useAtlasStore((s) => s.selectedId);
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
    const offFlight = atlas.on('flyend', () => useTimelineStore.setState({ flying: false }));
    const pause = () => {
      if (useTimelineStore.getState().visiting && useAtlasStore.getState().playing)
        useAtlasStore.setState({ playing: false });
    };
    const offInput = atlas.on('input', () => {
      useTimelineStore.setState({ flying: false });
      pause();
    });
    atlas.setHistory(history);
    useUiStore.setState({
      oldPlaces: new Set(history.features.filter(hasPage).map((feature) => feature.id)),
    });
    // A link to a moment needs no year.
    const linked = history.moments.find((m) => m.id === useAtlasStore.getState().selectedId);
    if (linked) timelineControls.setYear(linked.stop, { animate: false });
    show(false);
    const stay = () => {
      const { selectedId, year: now } = useAtlasStore.getState();
      if (isPastId(selectedId) && !pastEntry(history, stopIndex(stops, now), selectedId))
        selectPlace(null);
    };
    stay();
    const offStore = useAtlasStore.subscribe((s, prev) => {
      if (s.year !== prev.year) {
        show(useTimelineStore.getState().animate);
        stay();
      } else if (s.selectedId !== prev.selectedId) {
        const { visit: at } = useTimelineStore.getState();
        if (s.selectedId === (momentsAt(history, at.stop)[at.moment]?.id ?? null)) return;
        // Not playback's doing.
        useTimelineStore.setState({ flying: false });
        pause();
      }
    });
    return () => {
      offYear();
      offFlight();
      offInput();
      offStore();
      useUiStore.setState({ oldPlaces: new Set() });
    };
  }, [atlas, history]);

  // It starts once the visitor is there, and ends when they leave the story.
  const scene = history?.moments.find((moment) => moment.id === selectedId)?.scene;
  useEffect(() => {
    if (history) atlas?.setScene((!waiting && scene) || null);
  }, [atlas, history, scene, waiting]);

  useEffect(() => {
    if (!playing || waiting || !history) return;
    const moments = visiting ? momentsAt(history, stopIndex(history.stops, year)) : [];
    const story = moments[currentMoment(history)];
    const ms = story ? storyMs(story) : moments.length ? OVERVIEW_MS : PLAY_STEP_MS;
    const timer = window.setTimeout(timelineControls.advance, ms);
    return () => window.clearTimeout(timer);
  }, [playing, waiting, year, history, visiting, visit]);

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
