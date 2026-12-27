'use client';

import { useEffect } from 'react';
import { useAtlasInstance, useAtlasStore } from './store';
import { isPickable, useUiStore } from './ui';
import { selectPlace } from './selection';
import { isMomentId, isPastId } from '@/lib/timeline';
import { timelineControls, useTimelineStore } from './timeline';
import { cloudChanged, toolChanged, useToolStore } from './tools';
import { tourControls } from './tour';

/** Search and Places in view approach a landmark at least this close. */
export const PLACE_ZOOM = 17.5;

/**
 * Connect the renderer to the app (ARCHITECTURE.md §2: the app owns state, the renderer emits
 * events):
 * - landmarks with facts and the timeline's old places respond to hover and click; clicks keep the current camera;
 * - the selection in the store (from clicks, search, or the URL) drives the renderer's;
 * - following someone pauses a tour and clears the selection;
 * - Esc gets off a ride, or puts away what clicks set off, or else cancels a flight and closes the facts dialog.
 */
export function useAtlasEvents() {
  const atlas = useAtlasInstance((s) => s.atlas);

  useEffect(() => {
    useUiStore.setState({ lifeHover: null, hover: null, following: null, ready: false });
    if (!atlas) return;
    const mapSelection = (id: string | null) => {
      if (isMomentId(id))
        return (
          useTimelineStore.getState().history?.moments.find((m) => m.id === id)?.feature ?? null
        );
      return id?.startsWith('dish/') ? null : id;
    };
    const offReady = atlas.on('ready', () => useUiStore.setState({ ready: true }));
    const offLost = atlas.on('contextlost', () => useUiStore.setState({ ready: false }));
    useUiStore.setState({ ready: atlas.getStats().readyMs !== null });
    atlas.setSelected(mapSelection(useAtlasStore.getState().selectedId));
    const offHover = atlas.on('hover', ({ feature, point }) => {
      const hover = isPickable(feature, useUiStore.getState()) && point ? { feature, point } : null;
      useUiStore.setState({ hover });
      useAtlasStore.getState().setHover(hover?.feature.id ?? null);
    });
    const offClick = atlas.on('click', ({ feature, lngLat }) => {
      if (!isPickable(feature, useUiStore.getState())) {
        selectPlace(null);
        return;
      }
      tourControls.grab();
      atlas.setCamera(atlas.getCamera());
      // The dialog of a present-day place describes it as it is now.
      if (!isPastId(feature.id)) timelineControls.toPresent();
      selectPlace(feature.id, { origin: 'pointer', anchor: lngLat, picked: feature });
    });
    const offLifeHover = atlas.on('lifehover', (hover) => {
      useUiStore.setState({ lifeHover: hover.label === null ? null : hover });
    });
    const offFollow = atlas.on('followchange', ({ label, reason }) => {
      if (label !== null) {
        tourControls.grab();
        if (useAtlasStore.getState().selectedId !== null) selectPlace(null);
        useUiStore.setState({ following: { label } });
        return;
      }
      const last = useUiStore.getState().following;
      useUiStore.setState({
        following: reason === 'lost' && last ? { label: last.label, lost: true } : null,
      });
    });
    const offSelection = useAtlasStore.subscribe((s, prev) => {
      if (s.selectedId === prev.selectedId) return;
      atlas.setSelected(mapSelection(s.selectedId));
      atlas.setHighlighted([]);
    });
    const offTool = atlas.on('toolchange', toolChanged);
    const offCloud = atlas.on('cloudchange', cloudChanged);
    return () => {
      offTool();
      toolChanged({ on: null });
      offCloud();
      cloudChanged(false);
      offReady();
      offLost();
      useUiStore.setState({ ready: false, following: null });
      offHover();
      offLifeHover();
      offFollow();
      offClick();
      offSelection();
    };
  }, [atlas]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const current = useAtlasInstance.getState().atlas;
      const { following } = useUiStore.getState();
      if (current && following && !following.lost) {
        // The first press only gets off the ride; useTourPlayer.ts leaves it alone too.
        e.preventDefault();
        current.stopFollowing();
        return;
      }
      if (current && useToolStore.getState().on) {
        // Nor does this close what is open: the map answers clicks as ever again.
        e.preventDefault();
        current.setTool(null);
        return;
      }
      // A non-animated camera update ends any flight where it is.
      if (current) current.setCamera(current.getCamera());
      selectPlace(null);
      useUiStore.setState({ legendFocus: null });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
