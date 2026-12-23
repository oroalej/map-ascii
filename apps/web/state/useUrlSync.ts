'use client';

import { useEffect } from 'react';
import { isPastId, PRESENT_YEAR } from '@/lib/timeline';
import { useAtlasInstance, useAtlasStore } from './store';
import { timelineControls } from './timeline';
import { tourControls, useTourStore } from './tour';
import { parseViewParams, serializeViewParams } from './url';
import { selectPlace } from './selection';

/** Camera changes settle this long before the URL follows (ARCHITECTURE.md §6). */
const REPLACE_DELAY_MS = 250;

/** The URL for the current store state, or null before there is a camera. */
export function currentUrl(): string | null {
  const s = useAtlasStore.getState();
  if (!s.camera) return null;
  const query = serializeViewParams({
    camera: s.camera,
    year: s.year,
    defaultYear: PRESENT_YEAR,
    sel: s.selectedId,
    tour:
      s.tour ??
      (useTourStore.getState().pending
        ? { ...useTourStore.getState().pending!, paused: true }
        : null),
  });
  return `${window.location.pathname}?${query}${window.location.hash}`;
}

function restoreSelection(sel: string | null = null) {
  selectPlace(sel);
  if (isPastId(sel)) timelineControls.open();
}

const here = () => `${window.location.pathname}${window.location.search}${window.location.hash}`;

/**
 * Mirror the view in the URL (ARCHITECTURE.md §6):
 * - on load, the selection and year come from the URL (the camera is read when the atlas is
 *   created, since it needs the city's meta as a fallback);
 * - camera, year, and tour changes `replaceState`, debounced;
 * - a new selection or a tour start `pushState`s, so Back returns to the previous one (during a
 *   tour, and while the timeline plays, selections replace instead, so each is one entry);
 * - Back and Forward apply the URL to the store, the tour player, and the atlas.
 */
export function attachUrlSync() {
  const initial = parseViewParams(window.location.search);
  tourControls.restoreFromUrl(initial.tour ?? null, initial.step ?? 0);
  restoreSelection(initial.sel);
  if (initial.year !== undefined) timelineControls.setYear(initial.year, { animate: false });

  let timer: number | undefined;
  /** Set while applying Back/Forward, so that doesn't push a new entry. */
  let fromHistory = false;

  const unsubscribe = useAtlasStore.subscribe((s, prev) => {
    if (fromHistory) return;
    const tourStarted =
      s.tour !== null &&
      s.tour.id !== prev.tour?.id &&
      // A tour reopened from the URL is already there.
      new URLSearchParams(window.location.search).get('tour') !== s.tour.id;
    const newSelection =
      s.selectedId !== prev.selectedId &&
      s.tour === null &&
      prev.tour === null &&
      !s.playing &&
      !prev.playing;
    if (tourStarted || newSelection) {
      window.clearTimeout(timer);
      const next = currentUrl();
      if (next && next !== here()) window.history.pushState(null, '', next);
      return;
    }
    if (
      s.camera !== prev.camera ||
      s.year !== prev.year ||
      s.tour !== prev.tour ||
      s.selectedId !== prev.selectedId
    ) {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const next = currentUrl();
        if (next && next !== here()) window.history.replaceState(null, '', next);
      }, REPLACE_DELAY_MS);
    }
  });

  const offPending = useTourStore.subscribe((state, previous) => {
    if (fromHistory || state.pending === previous.pending) return;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      const next = currentUrl();
      if (next && next !== here()) window.history.replaceState(null, '', next);
    }, REPLACE_DELAY_MS);
  });

  const onPopState = () => {
    window.clearTimeout(timer);
    const params = parseViewParams(window.location.search);
    fromHistory = true;
    try {
      const atlas = useAtlasInstance.getState().atlas;
      // Even an empty camera update stops a flight from the history entry just left.
      atlas?.setCamera(params.camera);
      atlas?.setHighlighted([]);
      tourControls.restoreFromUrl(params.tour ?? null, params.step ?? 0);
      restoreSelection(params.sel);
      timelineControls.setYear(params.year ?? PRESENT_YEAR, { animate: false });
    } finally {
      fromHistory = false;
    }
  };
  window.addEventListener('popstate', onPopState);

  return () => {
    window.clearTimeout(timer);
    unsubscribe();
    offPending();
    window.removeEventListener('popstate', onPopState);
  };
}

export function useUrlSync() {
  useEffect(attachUrlSync, []);
}
