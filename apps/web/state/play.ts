import type { PlayKind } from '@atlas/renderer';
import { create } from 'zustand';
import { typingInField } from '@/lib/dom';
import { mapCanvas } from '@/lib/focus';
import { prefersReducedMotion, useReducedMotion } from '@/lib/motion';
import { useLifeStore } from './life';
import { selectPlace } from './selection';
import { useAtlasInstance, useAtlasStore } from './store';
import { pastShown, usePastShown, useTimelineStore } from './timeline';
import { tourControls } from './tour';

/**
 * Being someone in the city (SPEC.md §3 "Playing"). `kind` is who the visitor chose to be, and is
 * in the URL: the play layer (PlayLayer.tsx) loads for it, starts it on the map and clears it when
 * the map says it is over. `perched` is whether their bird sits, as the map says.
 */
export type PlayStore = { kind: PlayKind | null; perched: boolean };
export const usePlayStore = create<PlayStore>()(() => ({ kind: null, perched: false }));

/** The menu's choices, and what the URL may say. */
export const PLAY_CHOICES: readonly PlayKind[] = ['person', 'car', 'bird'];

/** Why nobody (`all`), or no car, can be chosen now: a line for the menu. */
export type PlayBlock = { all?: string; car?: string };

const blockWhile = (now: { life: boolean; reduced: boolean; past: boolean }): PlayBlock => ({
  ...(now.reduced
    ? { all: 'Off while your system asks for reduced motion.' }
    : !now.life && { all: 'This needs Life on.' }),
  ...(now.past && { car: 'Cars belong to the present-day city.' }),
});

export const usePlayBlock = (): PlayBlock =>
  blockWhile({
    life: useLifeStore((s) => s.enabled),
    reduced: useReducedMotion(),
    past: usePastShown(),
  });

export const playBlocked = (block: PlayBlock, kind: PlayKind) =>
  block.all !== undefined || (kind === 'car' && block.car !== undefined);

/** Whether the visitor can be this now, for those outside React. */
export const canPlay = (kind: PlayKind) =>
  !playBlocked(
    blockWhile({
      life: useLifeStore.getState().enabled,
      reduced: prefersReducedMotion(),
      past: pastShown(useTimelineStore.getState().history, useAtlasStore.getState().year),
    }),
    kind,
  );

const become = (kind: PlayKind | null) => {
  if (usePlayStore.getState().kind !== kind) usePlayStore.setState({ kind, perched: false });
};

export const playControls = {
  /** The visitor chose who to be: whatever else has the camera or the arrow keys lets go. */
  start: (kind: PlayKind) => {
    tourControls.grab();
    // A timeline that visits its moments would fly off with the camera, or is on its way now.
    if (useTimelineStore.getState().visiting) useAtlasStore.setState({ playing: false });
    useTimelineStore.setState({ flying: false });
    useAtlasInstance.getState().atlas?.stopFollowing();
    if (useAtlasStore.getState().selectedId !== null) selectPlace(null);
    if (!typingInField()) mapCanvas()?.focus({ preventScroll: true });
    become(kind);
  },
  stop: () => become(null),
  /** Whoever a link names, if they can be now. It may name a place too, whose facts stay open. */
  restoreFromUrl: (kind: PlayKind | null) => become(kind && canPlay(kind) ? kind : null),
};
